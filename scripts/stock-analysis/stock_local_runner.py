#!/usr/bin/env python3
"""Local-mode stock analysis runner using headless `gemini` CLI (zero Gemini REST API billing).

Reuses the exact same `functions-stock/stock_pipeline.py` prompts, 3-gate + 100-point parser,
Firestore writes, and FCM push alerts, swapping only the LLM transport to local `gemini` CLI.
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parents[1]
FUNCTIONS_STOCK_DIR = REPO_ROOT / "functions-stock"

for p in (str(SCRIPT_DIR), str(FUNCTIONS_STOCK_DIR)):
    if p not in sys.path:
        sys.path.insert(0, p)

from firestore_store import fetch_usd_jpy_rate, load_active_scenarios  # noqa: E402
from market_calendar import should_skip_scheduled_run  # noqa: E402
from stock_pipeline import run_daily, run_friday_scenario_review, run_weekly  # noqa: E402
from youtube_local_sync import init_firestore_local, resolve_binary  # noqa: E402

DEFAULT_LOCAL_ACTION_MODEL = "gemini-4-neon"
DEFAULT_LOCAL_WEEKLY_MODEL = "gemini-4-neon"


def extract_cli_response(raw_stdout: str) -> str:
    """Extract the `response` text from `gemini -o json` output, tolerating leading warning lines."""
    text = (raw_stdout or "").strip()
    if not text:
        return ""

    # Try full JSON first
    try:
        obj = json.loads(text)
        if isinstance(obj, dict) and isinstance(obj.get("response"), str):
            return obj["response"].strip()
    except json.JSONDecodeError:
        pass

    # Skip leading CLI warning lines before the JSON object
    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end > start:
        try:
            obj = json.loads(text[start : end + 1])
            if isinstance(obj, dict) and isinstance(obj.get("response"), str):
                return obj["response"].strip()
        except json.JSONDecodeError:
            pass

    return text


class GeminiCliClient:
    """Drop-in replacement for `GeminiClient` backed by local headless `gemini` CLI."""

    def __init__(
        self,
        model: str = DEFAULT_LOCAL_ACTION_MODEL,
        gemini_bin: str | None = None,
        node_bin: str | None = None,
        timeout_sec: int = 420,
    ) -> None:
        self.model = (model or DEFAULT_LOCAL_ACTION_MODEL).strip()
        self.gemini_bin = gemini_bin
        self.node_bin = node_bin
        self.timeout_sec = timeout_sec

    def generate(self, system_prompt: str, user_prompt: str) -> tuple[str, dict[str, Any]]:
        agy = self.gemini_bin or resolve_binary(
            [
                Path.home() / ".local" / "bin" / "agy",
                "/opt/homebrew/bin/agy",
                "/usr/local/bin/agy",
                "agy",
            ]
        )
        if not agy:
            raise RuntimeError("agy CLI not found. Install Antigravity CLI from https://antigravity.google")

        env = os.environ.copy()
        local_bin = str(Path.home() / ".local" / "bin")
        if local_bin not in env.get("PATH", ""):
            env["PATH"] = f"{local_bin}:{env.get('PATH', '')}"

        combined_prompt = (
            "## System Instructions\n"
            f"{system_prompt.strip()}\n\n"
            "---\n\n"
            "## User Task\n"
            f"{user_prompt.strip()}\n\n"
            "必要に応じてWeb検索を使って最新の一次情報を確認したうえで回答してください。\n"
        )

        cmd = [
            agy,
            "--output-format",
            "json",
            "--effort",
            "medium",
            "--dangerously-skip-permissions",
            "--disable-slash-commands",
        ]
        if self.model:
            cmd.extend(["--model", self.model])
        cmd.extend(["--print", combined_prompt])

        with tempfile.TemporaryDirectory(prefix="hibi_stock_local_") as empty_cwd:
            res = subprocess.run(
                cmd,
                cwd=empty_cwd,
                env=env,
                capture_output=True,
                text=True,
                timeout=self.timeout_sec,
            )

        if res.returncode != 0:
            err_hint = (res.stderr or res.stdout or "").strip()[:400]
            raise RuntimeError(f"agy CLI exited {res.returncode}: {err_hint}")

        answer = extract_cli_response(res.stdout)
        if not answer:
            raise RuntimeError("agy CLI returned an empty response.")

        # Leave usageMetadata empty so REST API billing tracker records $0.00 for local CLI runs.
        return answer, {
            "usageMetadata": {},
            "modelVersion": f"{self.model} (local-agy)",
            "finishReason": "STOP",
        }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Run Hibi stock analysis locally via `gemini` CLI (zero REST API cost)."
    )
    parser.add_argument("--mode", choices=["daily", "weekly", "review", "all"], default="daily")
    parser.add_argument(
        "--market",
        choices=["all", "jp", "us"],
        default="all",
        help="Target market filter for daily mode: 'jp' (Tokyo), 'us' (US), or 'all' (default: all)",
    )
    parser.add_argument(
        "--action-model",
        default=os.environ.get("HIBI_LOCAL_ACTION_MODEL", DEFAULT_LOCAL_ACTION_MODEL),
        help="Gemini CLI model for daily stock action check (default: gemini-4-neon)",
    )
    parser.add_argument(
        "--weekly-model",
        default=os.environ.get("HIBI_LOCAL_WEEKLY_MODEL", DEFAULT_LOCAL_WEEKLY_MODEL),
        help="Gemini CLI model for weekly discovery (default: gemini-4-neon)",
    )
    parser.add_argument(
        "--timeout",
        type=int,
        default=420,
        help="Timeout in seconds per Gemini CLI invocation (default: 420)",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Verify Firestore access and active scenario count without invoking Gemini CLI or writing.",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Run even if the target exchange is closed for a holiday.",
    )
    args = parser.parse_args(argv)

    run_daily_job = args.mode in ("daily", "all")
    run_weekly_job = args.mode in ("weekly", "all")
    run_review_job = args.mode == "review"

    if not args.force:
        if run_daily_job:
            skip_daily, reason_daily = should_skip_scheduled_run("daily", market_filter=args.market)
            if skip_daily:
                print(f"[SKIP] mode=daily market={args.market}: {reason_daily}")
                run_daily_job = False
        if run_weekly_job:
            skip_weekly, reason_weekly = should_skip_scheduled_run("weekly")
            if skip_weekly:
                print(f"[SKIP] mode=weekly: {reason_weekly}")
                run_weekly_job = False
        if run_review_job:
            skip_review, reason_review = should_skip_scheduled_run("review")
            if skip_review:
                print(f"[SKIP] mode=review: {reason_review}")
                run_review_job = False

    if not (run_daily_job or run_weekly_job or run_review_job):
        return 0

    db = init_firestore_local()
    fx_rate = fetch_usd_jpy_rate()

    if args.dry_run:
        ctx = load_active_scenarios(db, market_filter=args.market, include_market_data=False)
        print(
            f"[DRY-RUN] mode={args.mode} market={args.market} active={ctx['active_count']} "
            f"(holding={len(ctx['holding_lines'])}, watch={len(ctx['watch_lines'])}) "
            f"fx={fx_rate} action_model={args.action_model} weekly_model={args.weekly_model}"
        )
        return 0

    if run_daily_job:
        action_client = GeminiCliClient(model=args.action_model, timeout_sec=args.timeout)
        run_daily(db, action_client, usd_to_jpy=fx_rate, market_filter=args.market)

    if run_weekly_job:
        weekly_client = GeminiCliClient(model=args.weekly_model, timeout_sec=args.timeout)
        run_weekly(db, weekly_client, usd_to_jpy=fx_rate)

    if run_review_job:
        review_client = GeminiCliClient(model=args.weekly_model, timeout_sec=args.timeout)
        run_friday_scenario_review(db, review_client, usd_to_jpy=fx_rate)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
