#!/usr/bin/env python3
"""Always-on local Mac Firestore listener for on-demand realtime stock reanalysis.

Listens to `stock_analysis_requests` where `status == 'PENDING'`, runs the exact same
yfinance + 19 technical signals + local `gemini-4-neon` CLI analysis for that single stock,
and APPENDS the result to `stock_scenarios/{id}.realtimeAnalyses` without overwriting
the scheduled daily `latest*` analysis.
"""

from __future__ import annotations

import argparse
import datetime as dt
import os
import queue
import signal
import socket
import sys
import threading
import time
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parents[1]
FUNCTIONS_STOCK_DIR = REPO_ROOT / "functions-stock"

for p in (str(SCRIPT_DIR), str(FUNCTIONS_STOCK_DIR)):
    if p not in sys.path:
        sys.path.insert(0, p)

from firestore_store import fetch_usd_jpy_rate  # noqa: E402
from stock_local_runner import DEFAULT_LOCAL_ACTION_MODEL, GeminiCliClient  # noqa: E402
from stock_pipeline import run_single_symbol_realtime  # noqa: E402
from youtube_local_sync import init_firestore_local  # noqa: E402

COLLECTION_REQUESTS = "stock_analysis_requests"


def _utc_now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat()


def process_request_doc(
    db: Any,
    req_id: str,
    model: str = DEFAULT_LOCAL_ACTION_MODEL,
    timeout_sec: int = 300,
) -> bool:
    """Process one PENDING request document. Returns True if processed."""
    req_ref = db.collection(COLLECTION_REQUESTS).document(req_id)
    snap = req_ref.get()
    if not snap.exists:
        return False
    data = snap.to_dict() or {}
    if str(data.get("status", "")).upper() != "PENDING":
        return False

    symbol = str(data.get("symbol", "")).strip()
    scenario_id = str(data.get("scenarioId", "")).strip() or None
    requested_at = str(data.get("requestedAt", "")).strip() or None
    if not symbol:
        req_ref.update(
            {
                "status": "ERROR",
                "error": "symbol is empty",
                "completedAt": _utc_now_iso(),
            }
        )
        return True

    req_ref.update(
        {
            "status": "RUNNING",
            "startedAt": _utc_now_iso(),
            "workerHost": socket.gethostname(),
            "model": f"{model} (local-cli)",
        }
    )
    print(f"[INFO] Processing realtime request {req_id} for {symbol} (model={model})...", flush=True)

    try:
        fx_rate = fetch_usd_jpy_rate()
        client = GeminiCliClient(model=model, timeout_sec=timeout_sec)
        entry = run_single_symbol_realtime(
            db=db,
            action_gemini=client,
            symbol=symbol,
            scenario_id=scenario_id,
            requested_at=requested_at,
            usd_to_jpy=fx_rate,
            include_market_data=True,
        )
        req_ref.update(
            {
                "status": "DONE",
                "completedAt": _utc_now_iso(),
                "resultId": entry.get("id", ""),
                "resultVerdict": entry.get("verdict", ""),
                "resultPrice": entry.get("currentPrice", ""),
                "resultOneLiner": entry.get("oneLiner", ""),
                "error": "",
            }
        )
        print(f"[OK] Finished realtime request {req_id} ({symbol} -> {entry.get('verdict')})", flush=True)
    except Exception as exc:
        err_msg = f"{type(exc).__name__}: {exc}"[:400]
        print(f"[ERROR] Realtime request {req_id} ({symbol}) failed: {err_msg}", file=sys.stderr, flush=True)
        try:
            req_ref.update(
                {
                    "status": "ERROR",
                    "completedAt": _utc_now_iso(),
                    "error": err_msg,
                }
            )
        except Exception:
            pass
    return True


def _enqueue_pending_scan(
    db: Any,
    work_q: queue.Queue[str],
    seen_lock: threading.Lock,
    enqueued: set[str],
) -> int:
    from google.cloud.firestore_v1.base_query import FieldFilter

    added = 0
    try:
        snaps = (
            db.collection(COLLECTION_REQUESTS)
            .where(filter=FieldFilter("status", "==", "PENDING"))
            .stream()
        )
        for s in snaps:
            with seen_lock:
                if s.id not in enqueued:
                    enqueued.add(s.id)
                    work_q.put(s.id)
                    added += 1
    except Exception as exc:
        print(f"[WARN] Pending scan failed: {exc}", file=sys.stderr, flush=True)
    return added


def run_worker(model: str, timeout_sec: int, once: bool = False) -> int:
    from google.cloud.firestore_v1.base_query import FieldFilter

    db = init_firestore_local()
    work_q: queue.Queue[str] = queue.Queue()
    seen_lock = threading.Lock()
    enqueued: set[str] = set()
    stop_event = threading.Event()

    def _handle_sig(_signum: int, _frame: Any) -> None:
        print("[INFO] Stopping realtime stock worker...", flush=True)
        stop_event.set()

    signal.signal(signal.SIGTERM, _handle_sig)
    signal.signal(signal.SIGINT, _handle_sig)

    if once:
        _enqueue_pending_scan(db, work_q, seen_lock, enqueued)
        processed = 0
        while not work_q.empty():
            req_id = work_q.get_nowait()
            try:
                if process_request_doc(db, req_id, model=model, timeout_sec=timeout_sec):
                    processed += 1
            finally:
                with seen_lock:
                    enqueued.discard(req_id)
        print(f"[DONE] Processed {processed} pending request(s).", flush=True)
        return 0

    def on_snapshot(col_snapshot: Any, _changes: Any, _read_time: Any) -> None:
        for doc_snap in col_snapshot:
            with seen_lock:
                if doc_snap.id not in enqueued:
                    enqueued.add(doc_snap.id)
                    work_q.put(doc_snap.id)

    query_ref = db.collection(COLLECTION_REQUESTS).where(filter=FieldFilter("status", "==", "PENDING"))
    watch = query_ref.on_snapshot(on_snapshot)
    print(f"[INFO] Listening for PENDING requests on {COLLECTION_REQUESTS} (model={model})...", flush=True)

    last_fallback_scan = time.monotonic()
    try:
        while not stop_event.is_set():
            try:
                req_id = work_q.get(timeout=2.0)
            except queue.Empty:
                # Periodic lightweight safety scan (handles Mac sleep/wake reconnects)
                if time.monotonic() - last_fallback_scan >= 30.0:
                    _enqueue_pending_scan(db, work_q, seen_lock, enqueued)
                    last_fallback_scan = time.monotonic()
                continue
            try:
                process_request_doc(db, req_id, model=model, timeout_sec=timeout_sec)
            finally:
                with seen_lock:
                    enqueued.discard(req_id)
    finally:
        try:
            watch.unsubscribe()
        except Exception:
            pass
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Local Mac Firestore listener for realtime stock reanalysis")
    parser.add_argument(
        "--model",
        default=os.environ.get("HIBI_LOCAL_ACTION_MODEL", DEFAULT_LOCAL_ACTION_MODEL),
        help="Gemini CLI model (default: gemini-4-neon)",
    )
    parser.add_argument("--timeout", type=int, default=300, help="Timeout per Gemini CLI run (default: 300s)")
    parser.add_argument("--once", action="store_true", help="Process currently PENDING requests and exit")
    args = parser.parse_args(argv)
    return run_worker(model=args.model, timeout_sec=args.timeout, once=args.once)


if __name__ == "__main__":
    raise SystemExit(main())
