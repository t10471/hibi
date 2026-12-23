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
        gemini = self.gemini_bin or resolve_binary(
            [
                Path.home() / ".local" / "share" / "mise" / "installs" / "node" / "24" / "bin" / "gemini",
                "/opt/homebrew/bin/gemini",
                "/usr/local/bin/gemini",
                "gemini",
            ]
        )
        if not gemini:
            raise RuntimeError("gemini CLI not found. Install with: npm install -g @google/gemini-cli")

        node = self.node_bin or resolve_binary(
            [
                Path.home() / ".local" / "share" / "mise" / "installs" / "node" / "24" / "bin" / "node",
                "/opt/homebrew/bin/node",
                "/usr/local/bin/node",
                "node",
            ]
        )
        env = os.environ.copy()
        if node:
            node_dir = str(Path(node).parent)
            env["PATH"] = f"{node_dir}:{env.get('PATH', '')}"

        combined_prompt = (
            "## System Instructions\n"
            f"{system_prompt.strip()}\n\n"
            "---\n\n"
            "## User Task\n"
            f"{user_prompt.strip()}\n"
        )

        cmd = [
            gemini,
            "-p",
            "標準入力で与えられた System Instructions と User Task に厳密に従い、必要に応じてWeb検索を使って最新の一次情報を確認したうえで回答してください。",
            "-o",
            "json",
            "--approval-mode",
            "yolo",
            "--skip-trust",
        ]
        if self.model:
            cmd.extend(["-m", self.model])

        with tempfile.TemporaryDirectory(prefix="hibi_stock_local_") as empty_cwd:
            res = subprocess.run(
                cmd,
                input=combined_prompt,
                cwd=empty_cwd,
                env=env,
                capture_output=True,
                text=True,
                timeout=self.timeout_sec,
            )

        if res.returncode != 0:
            err_hint = (res.stderr or res.stdout or "").strip()[:400]
            raise RuntimeError(f"gemini CLI exited {res.returncode}: {err_hint}")

        answer = extract_cli_response(res.stdout)
        if not answer:
            raise RuntimeError("gemini CLI returned an empty response.")

        # Leave usageMetadata empty so REST API billing tracker records $0.00 for local CLI runs.
        return answer, {
            "usageMetadata": {},
            "modelVersion": f"{self.model} (local-cli)",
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
    args = parser.parse_args(argv)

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

    if args.mode in ("daily", "all"):
        action_client = GeminiCliClient(model=args.action_model, timeout_sec=args.timeout)
        run_daily(db, action_client, usd_to_jpy=fx_rate, market_filter=args.market)

    if args.mode in ("weekly", "all"):
        weekly_client = GeminiCliClient(model=args.weekly_model, timeout_sec=args.timeout)
        run_weekly(db, weekly_client, usd_to_jpy=fx_rate)

    if args.mode == "review":
        review_client = GeminiCliClient(model=args.weekly_model, timeout_sec=args.timeout)
        run_friday_scenario_review(db, review_client, usd_to_jpy=fx_rate)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
