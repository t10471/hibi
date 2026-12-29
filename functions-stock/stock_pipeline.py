#!/usr/bin/env python3
"""Automated Stock Analysis Pipeline for Hibi.

Reads Agent Skills from `.agents/skills/*/SKILL.md`, invokes Gemini with optional
Google Search grounding, persists daily/weekly reports and schedule updates to
Firestore, and dispatches FCM alerts when BUY/ADD/GO triggers occur.

Security note (for Public repository execution):
Never print ticker symbols, scenario contents, API responses, or secrets to
stdout/stderr so CI/Cloud logs remain free of sensitive portfolio data.
"""

from __future__ import annotations

import argparse
import datetime as dt
import os
import re
import sys
from pathlib import Path
from typing import Any

from firestore_store import (
    check_automation_guard,
    fetch_usd_jpy_rate,
    format_knowledge_for_prompt,
    init_firestore,
    load_active_knowledge,
    load_active_scenarios,
    load_recent_reports_summary,
    record_usage_to_firestore,
    save_learned_knowledge,
    send_go_alert_push,
    send_review_summary_push,
    should_run_automation,
)
from gemini_client import (
    DEFAULT_ACTION_MODEL,
    DEFAULT_MARKET_MODEL,
    DEFAULT_MODEL,
    DEFAULT_MONTHLY_BUDGET_JPY,
    DEFAULT_USD_TO_JPY,
    FALLBACK_MODEL,
    GeminiClient,
    calculate_cost_usd,
    extract_answer_text,
    get_model_rates_usd_per_million,
)
from scenario_parser import (
    AI_KNOWLEDGE_TAG,
    ALLOWED_KNOWLEDGE_CATEGORIES,
    JST,
    MAX_AI_LESSONS,
    MAX_INJECTED_KNOWLEDGE_CHARS,
    MAX_INJECTED_KNOWLEDGE_ITEMS,
    VALID_VERDICTS,
    apply_schedule_early_downgrade,
    compute_action_suggestion,
    default_split_steps,
    effective_scenario_status,
    ensure_concrete_schedule,
    merge_updated_steps,
    normalize_learned_knowledge,
    normalize_steps,
    normalize_symbol_key,
    parse_action_payload,
    parse_learned_knowledge,
    parse_scenario_review_payload,
    parse_verdicts_json,
    strip_verdicts_block,
)
from scenario_parser import (
    now_jst as _parser_now_jst,
)
from youtube_channel import load_recent_channel_briefs

REPO_ROOT = Path(__file__).resolve().parents[1]
_BUNDLED_SKILLS_DIR = Path(__file__).resolve().parent / "skills"
SKILLS_DIR = (
    _BUNDLED_SKILLS_DIR
    if (_BUNDLED_SKILLS_DIR / "stock-market-analyzer" / "SKILL.md").exists()
    else (REPO_ROOT / ".agents" / "skills")
)


def now_jst() -> dt.datetime:
    return _parser_now_jst()


def load_skill_prompt(skill_name: str, skills_dir: Path = SKILLS_DIR) -> str:
    """Load SKILL.md markdown body with YAML frontmatter stripped."""
    skill_path = skills_dir / skill_name / "SKILL.md"
    if not skill_path.exists():
        raise FileNotFoundError(f"Skill file not found: {skill_path}")
    raw = skill_path.read_text(encoding="utf-8")
    if raw.startswith("---"):
        match = re.match(r"^---\s*\n.*?\n---\s*\n?", raw, flags=re.DOTALL)
        if match:
            return raw[match.end():].strip()
    return raw.strip()


def run_daily(
    db: Any,
    action_gemini: GeminiClient,
    usd_to_jpy: float = DEFAULT_USD_TO_JPY,
    market_filter: str = "all",
    include_market_data: bool = True,
) -> None:
    """Market-aware daily check using 3 exclusion gates + target buy price zone (no 100-pt score)."""
    now = now_jst()
    date_str = now.strftime("%Y-%m-%d")
    ts_label = now.strftime("%Y年%m月%d日 (%a) %H:%M JST")
    utc_now = dt.datetime.now(dt.timezone.utc).isoformat()
    mkt = (market_filter or "all").lower().strip()

    ctx = load_active_scenarios(db, market_filter=mkt, include_market_data=include_market_data)
    active_count: int = ctx["active_count"]
    holding_lines: list[str] = ctx["holding_lines"]
    watch_lines: list[str] = ctx["watch_lines"]
    symbol_to_doc_ref: dict[str, Any] = ctx["symbol_to_doc_ref"]
    symbol_to_existing_steps: dict[str, list[dict[str, Any]]] = ctx["symbol_to_existing_steps"]
    symbol_to_horizon: dict[str, str] = ctx["symbol_to_horizon"]
    symbol_to_status: dict[str, str] = ctx.get("symbol_to_status", {})
    symbol_to_target_price: dict[str, str] = ctx.get("symbol_to_target_price", {})
    symbol_to_growth_scenario: dict[str, str] = ctx.get("symbol_to_growth_scenario", {})
    symbol_to_snapshot: dict[str, dict[str, Any]] = ctx.get("symbol_to_snapshot", {})
    symbol_to_all_steps_done: dict[str, bool] = ctx.get("symbol_to_all_steps_done", {})

    if active_count == 0:
        print(f"[INFO] No active HOLDING/WATCH scenarios for market={mkt}; skipping daily action check.")
        return

    print(
        f"[INFO] Running daily portfolio action check (market={mkt}, holding={len(holding_lines)}, watch={len(watch_lines)})..."
    )
    gatekeeper_skill = load_skill_prompt("stock-risk-gatekeeper")
    knowledge_text, _ = load_active_knowledge(db)
    knowledge_section = (
        f"## 投資原則・蓄積ナレッジ（判定時に必ず考慮すること）\n{knowledge_text}\n\n"
        if knowledge_text
        else ""
    )
    channel_briefs = load_recent_channel_briefs(db, max_age_hours=72)
    channel_section = (
        "## 参考YouTubeチャンネルの最新解説（補助参考・警戒テーマ確認用）\n"
        "※あくまで補助参考です。一次情報（決算・ニュース・yfinance確定データ）を最優先し、YouTubeの言及だけで買い推奨や後付けシナリオを作らないこと。\n"
        "※『⚠️ 非推奨・ボラ大・警戒』に該当する銘柄は、一次情報で前提毀損の有無を慎重に点検してください。\n"
        f"{channel_briefs}\n\n"
        if channel_briefs
        else ""
    )

    holdings_section = "\n\n".join(holding_lines) if holding_lines else "（現在、対象市場に保有中銘柄はありません）"
    watch_section = "\n\n".join(watch_lines) if watch_lines else "（現在、対象市場に注目中銘柄はありません）"

    market_scope_label = {
        "jp": "日本株（東証・日本相場前チェック）",
        "us": "米国株（NYSE/NASDAQ・米国相場前チェック）",
    }.get(mkt, "日米全市場")

    action_prompt = (
        f"本日の基準日時: {ts_label}\n"
        f"対象市場セッション: {market_scope_label}\n\n"
        "各銘柄に付与された【yfinance確定データ】を最優先の一次数値（確定終値・移動平均線・RSI・出来高・直近安値・時間外気配）として採用し、"
        "Web検索では最新の決算・ガイダンス・悪材料・3営業日以内の個別イベント（および米国相場前なら当日プレマーケットのニュース）を確認して、"
        "「保有中の買い増し/保有/縮小/撤退」と「Watch銘柄の購入開始/監視継続/除外提案」を判定してください。\n"
        "※本ジョブでは新規候補の発掘は不要です（週次レポートで実施します）。\n"
        "※100点スコア制は廃止しました。点数は計算・出力せず、以下の『3つの除外ゲート × 買いたい金額との比較』のみで判定してください。\n\n"
        f"{knowledge_section}"
        f"{channel_section}"
        f"## 1. 💼 保有中銘柄（ADD / HOLD / TRIM / SELL を判定）\n{holdings_section}\n\n"
        f"## 2. 👀 注目中（WATCH）銘柄（BUY / WATCH / DROP を判定）\n{watch_section}\n\n"
        "## 出力ルール（3ゲート × 買いたい金額）\n"
        "- 0) 冒頭に『本日の地合いサマリー（日米指数・金利・為替・直近イベント）』を3〜4行で簡潔にまとめてください。\n"
        "- 1) **【第1段階：3つの除外ゲート（各 OK / NG）】** いずれか1つでも `NG` なら無条件で買わない：\n"
        "  - `premise`（前提ゲート・バイパス不可）: 業績悪化・通期ガイダンス下方修正・不祥事等で当初シナリオ崩壊なら `NG`（保有中=`SELL` / 未保有=`DROP`）。維持なら `OK`。\n"
        "  - `event`（イベントゲート・バイパス不可）: **3営業日以内**に個別決算・大型ロックアップ解除・公募増資等があるなら `NG`（`HOLD` / `WATCH`）。FOMC・CPI・雇用統計等の定例マクロのみでは `NG` にしない。\n"
        "  - `knife`（落ちるナイフゲート）: 直近安値を割り込み大陰線や出来高急増で続落中なら `NG`（`HOLD` / `WATCH`）。**5日線完全上抜けは待たず**、「2営業日連続の安値不更新」「長い下ヒゲ・ハラミ足・安値不更新の陽線」「出来高減少（売り枯れ）」「RSI(14)上向き反転」のいずれかを確認できれば `OK`（解除）とする。\n"
        "    - 例外（Extreme Fear 連れ安バイパス）: 市場全体が Extreme Fear（Fear & Greed 25以下等のパニック売り）かつ対象企業の業績に無関係な連れ安で、`premise=OK`・`event=OK`・`priceZone=IN_ZONE` の場合のみ `knife=NG` を解除可（`fearBypass: true`）。\n"
        "- 2) **【第2段階：買いたい金額との比較（3ゲート全通過時）】** 対象銘柄の次回未購入ステップの押し目上限（未設定なら狙い目上限）を `targetBuyUpper` とし、現在株価との乖離率 `priceDiffPct`（%）だけで決定する：\n"
        "  - `IN_ZONE`（`priceDiffPct <= 0.0`：買いたい金額以下）→ **`BUY` / `ADD`**（本買い・予定枠フル）\n"
        "  - `NEAR_ZONE`（`0.0 < priceDiffPct <= 3.0`：買いたい金額の少し上）→ **`BUY` / `ADD`**（お試し・少額／指値引き付け）\n"
        "  - `ABOVE_ZONE`（`priceDiffPct > 3.0`：買いたい金額より明らかに上）→ **`HOLD` / `WATCH`**（高値追いしない・押し目待ち）\n"
        "  - ※保有中の過熱・目標株価到達による一部利確は `TRIM`。\n"
        "  - ※前回購入からの経過日数（時間分散）はゲートで弾かず、必要なら `oneLiner` に参考情報として添えるだけにする。\n"
        "- 3) 各銘柄の `oneLiner` は **『現在株価（買いたい金額上限比 ±X.X%）｜3ゲート状態と具体的な次アクション（検出テクニカルサインがあれば簡潔に触れる）』** を1〜2文で簡潔に書いてください。\n"
        "- 4) **目標価格・押し目帯の毎日見直し（乗り遅れ防止＋高値追い防止）**: 既存の未購入ステップの押し目帯が現在値から大きく下に乖離（例: `+5%超`）して新しい支持線（20DMA/50DMA・直近の押し目ベース）が切り上がっている場合や、決算・業績見通しの変化がある場合は、**毎日見直して `updatedSteps`（未購入ステップのみ）と `targetPrice` を現実的な新押し目帯へ更新出力**してください。ただし RSI 70超やボリバン+2σ突破の過熱日に「今日の高値そのまま」へ吊り上げる高値追いは禁止し、必ず20DMA〜50DMAや直近支持線など『次の押し目で拾える現実的な水準』を基準にすること。また **『✅ 予定枠100%購入完了済み』の銘柄は原則 `HOLD`（保有継続）** とし、`updatedSteps` は省略すること（購入済みステップと合計100%はシステム側で自動保護します）。\n"
        "- 5) `targetPrice` と `growthScenario` は未設定銘柄の補完に加え、決算・バリュエーション変化で見直しが必要な場合も最新値を出力してください。\n"
        "- ※本文は「本日の地合いサマリー」＋「全銘柄サマリー表（現在値・買いたい金額比・3ゲート 前/イ/ナ・判定・一言結論）」＋「BUY / ADD / SELL / TRIM 銘柄の補足（各2行）」で簡潔にまとめ、末尾の ```json ... ``` ブロックを必ず閉じてください。Markdownテーブルは行間に空行を入れないでください。\n\n"
        "出力の最後に必ず以下のJSON形式で1つだけブロックを含めてください：\n"
        "```json\n"
        "{\n"
        '  "actions": [\n'
        '    {\n'
        '      "symbol": "ティッカー",\n'
        '      "status": "HOLDING または WATCH",\n'
        '      "verdict": "ADD または HOLD または TRIM または SELL または BUY または WATCH または DROP",\n'
        '      "currentPrice": "$417.49 (+1.77%) や 4,412円 (+7.85%)",\n'
        '      "targetBuyUpper": "$405 や 4,000円",\n'
        '      "priceDiffPct": 3.08,\n'
        '      "priceZone": "IN_ZONE または NEAR_ZONE または ABOVE_ZONE",\n'
        '      "gates": {"premise": "OK", "event": "OK", "knife": "OK"},\n'
        '      "fearBypass": false,\n'
        '      "fearBypassReason": "",\n'
        '      "targetPrice": "※未設定銘柄のみ補完",\n'
        '      "growthScenario": "※未設定銘柄のみ補完",\n'
        '      "oneLiner": "現在$417.49（目標上限$405比+3.1%）｜3ゲート通過も高値圏のため押し目待ち（$405以下で本買い）"\n'
        '    }\n'
        "  ]\n"
        "}\n"
        "```"
    )

    action_raw, action_meta = action_gemini.generate(gatekeeper_skill, action_prompt)
    record_usage_to_firestore(db, action_meta, usd_to_jpy=usd_to_jpy)

    verdicts, extra_candidates = parse_action_payload(action_raw, base_date=now.date())
    # Attach deterministic yfinance technical signals, enforce 100%-done rule, and compute action suggestion
    for v in verdicts:
        sym_u = normalize_symbol_key(v["symbol"])
        snap = symbol_to_snapshot.get(sym_u)
        if snap and "technicalSignals" in snap:
            v["technicalSignals"] = snap["technicalSignals"]
        all_done = bool(symbol_to_all_steps_done.get(sym_u, False))
        has_new_steps = bool(v.get("updatedSteps"))
        if all_done and not has_new_steps and v.get("verdict") in {"BUY", "ADD", "GO"}:
            v["verdict"] = "HOLD"
            v["entryTier"] = "WAIT"
        apply_schedule_early_downgrade(
            v,
            existing_steps=symbol_to_existing_steps.get(sym_u),
            base_date=now.date(),
            is_holding=(symbol_to_status.get(sym_u) == "HOLDING"),
        )
        if "gates" in v:
            suggestion = compute_action_suggestion(
                verdict=v["verdict"],
                gates=v.get("gates"),
                price_zone=v.get("priceZone"),
                gate_blocked=bool(v.get("gateBlocked")),
                gate_reasons=v.get("gateReasons"),
                technical_signals=v.get("technicalSignals"),
                all_steps_done=(all_done and not has_new_steps),
                schedule_early=bool(v.get("scheduleEarly")),
                next_step_notify_date=str(v.get("nextStepNotifyDate") or ""),
                recent_buy_cooldown=bool(v.get("recentBuyCooldown")),
                last_buy_date=str(v.get("lastBuyDate") or ""),
                days_since_last_buy=v.get("daysSinceLastBuy"),
            )
            if suggestion:
                v["actionSuggestion"] = suggestion

    action_clean_md = strip_verdicts_block(action_raw)
    report_verdicts = [
        {
            k: v[k]
            for k in (
                "symbol",
                "status",
                "verdict",
                "currentPrice",
                "oneLiner",
                "gates",
                "priceZone",
                "priceDiffPct",
                "targetBuyUpper",
                "technicalSignals",
                "actionSuggestion",
                "scheduleEarly",
                "nextStepNotifyDate",
                "recentBuyCooldown",
                "lastBuyDate",
                "daysSinceLastBuy",
                "score",
                "scoreBreakdown",
                "gateBlocked",
                "gateReasons",
                "entryTier",
                "fearBypass",
                "fearBypassReason",
                "targetPrice",
                "growthScenario",
            )
            if k in v
        }
        for v in verdicts
    ]

    go_count = sum(1 for v in verdicts if v["verdict"] in {"BUY", "ADD", "GO"})
    sell_count = sum(1 for v in verdicts if v["verdict"] in {"SELL", "ABORT"})
    trim_count = sum(1 for v in verdicts if v["verdict"] == "TRIM")
    report_doc_id = f"action_{date_str}_{mkt}" if mkt in ("jp", "us") else f"action_{date_str}"
    report_title = {
        "jp": f"🇯🇵 日本相場前チェック ({date_str})",
        "us": f"🇺🇸 米国相場前チェック ({date_str})",
    }.get(mkt, f"🎯 本日の売買・買い増し＆Watch入替 ({date_str})")

    db.collection("stock_reports").document(report_doc_id).set(
        {
            "id": report_doc_id,
            "type": "daily_action",
            "marketScope": mkt,
            "date": date_str,
            "title": report_title,
            "content": action_clean_md,
            "verdicts": report_verdicts,
            "newWatchCandidates": extra_candidates,
            "goCount": go_count,
            "sellCount": sell_count,
            "trimCount": trim_count,
            "scenarioCount": active_count,
            "model": action_meta.get("modelVersion", ""),
            "createdAt": utc_now,
            "updatedAt": utc_now,
        }
    )

    matched_count = 0
    steps_updated_count = 0
    handled_syms: set[str] = set()
    for v in verdicts:
        sym_u = normalize_symbol_key(v["symbol"])
        ref = symbol_to_doc_ref.get(sym_u)
        if ref is not None:
            matched_count += 1
            handled_syms.add(sym_u)
            patch: dict[str, Any] = {
                "latestVerdict": v["verdict"],
                "latestVerdictReason": v["oneLiner"],
                "latestCheckedAt": date_str,
                "realtimeAnalyses": [],
            }
            if symbol_to_status.get(sym_u) == "HOLDING":
                patch["status"] = "HOLDING"
            if "gates" in v:
                patch["latestGates"] = v["gates"]
                patch["latestScore"] = None
                patch["latestScoreBreakdown"] = None
            else:
                if "score" in v:
                    patch["latestScore"] = v["score"]
                if "scoreBreakdown" in v:
                    patch["latestScoreBreakdown"] = v["scoreBreakdown"]
            if "priceZone" in v:
                patch["latestPriceZone"] = v["priceZone"]
            if "priceDiffPct" in v:
                patch["latestPriceDiffPct"] = v["priceDiffPct"]
            if "targetBuyUpper" in v:
                patch["latestTargetBuyUpper"] = v["targetBuyUpper"]
            if "technicalSignals" in v:
                patch["latestTechnicalSignals"] = v["technicalSignals"]
            if "actionSuggestion" in v:
                patch["latestActionSuggestion"] = v["actionSuggestion"]
            if "scheduleEarly" in v:
                patch["latestScheduleEarly"] = bool(v["scheduleEarly"])
            if "nextStepNotifyDate" in v:
                patch["latestNextStepNotifyDate"] = str(v["nextStepNotifyDate"] or "")
            if "recentBuyCooldown" in v:
                patch["latestRecentBuyCooldown"] = bool(v["recentBuyCooldown"])
            if "lastBuyDate" in v:
                patch["latestLastBuyDate"] = str(v["lastBuyDate"] or "")
            if "daysSinceLastBuy" in v:
                patch["latestDaysSinceLastBuy"] = v["daysSinceLastBuy"]
            if "currentPrice" in v:
                patch["latestPrice"] = v["currentPrice"]
            if "gateBlocked" in v:
                patch["latestGateBlocked"] = v["gateBlocked"]
            if "gateReasons" in v:
                patch["latestGateReasons"] = v["gateReasons"]
            elif v.get("gateBlocked") is False:
                patch["latestGateReasons"] = []
            if "entryTier" in v:
                patch["latestEntryTier"] = v["entryTier"]
            if "fearBypass" in v:
                patch["latestFearBypass"] = bool(v["fearBypass"])
            if "fearBypassReason" in v:
                patch["latestFearBypassReason"] = v["fearBypassReason"]
            elif not v.get("fearBypass"):
                patch["latestFearBypassReason"] = ""
            if v.get("targetPrice"):
                patch["targetPrice"] = v["targetPrice"]
            if v.get("growthScenario"):
                patch["growthScenario"] = v["growthScenario"]
            if v["verdict"] != "DROP":
                existing_steps = symbol_to_existing_steps.get(sym_u)
                merged = (
                    merge_updated_steps(existing_steps, v["updatedSteps"], base_date=now.date())
                    if v.get("updatedSteps")
                    else None
                )
                if merged is None:
                    merged = ensure_concrete_schedule(
                        existing_steps,
                        symbol_to_horizon.get(sym_u, ""),
                        v["oneLiner"],
                        base_date=now.date(),
                    )
                if merged:
                    patch["steps"] = merged
                    steps_updated_count += 1
            ref.update(patch)

    # Backfill concrete schedule/notifyDate on any active scenario omitted from verdicts
    for sym_u, ref in symbol_to_doc_ref.items():
        if sym_u in handled_syms:
            continue
        ensured = ensure_concrete_schedule(
            symbol_to_existing_steps.get(sym_u),
            symbol_to_horizon.get(sym_u, ""),
            "",
            base_date=now.date(),
        )
        if ensured:
            ref.update({"steps": ensured})
            steps_updated_count += 1

    print(
        f"[OK] Saved daily action report (doc={report_doc_id}, market={mkt}, checked={active_count}, "
        f"verdicts={len(verdicts)}, matched={matched_count}, steps_updated={steps_updated_count}, "
        f"go={go_count}, sell={sell_count}, trim={trim_count}, extra_candidates={len(extra_candidates)})."
    )
    send_go_alert_push(db, go_count, sell_count=sell_count, trim_count=trim_count)


def run_single_symbol_realtime(
    db: Any,
    action_gemini: GeminiClient,
    symbol: str,
    scenario_id: str | None = None,
    requested_at: str | None = None,
    usd_to_jpy: float = DEFAULT_USD_TO_JPY,
    include_market_data: bool = True,
) -> dict[str, Any]:
    """Run on-demand single-symbol 3-gate + price-zone + technical analysis and APPEND to realtimeAnalyses.

    Does NOT overwrite existing scheduled `latest*` fields; scheduled `run_daily` clears `realtimeAnalyses`.
    """
    now = now_jst()
    ts_label = now.strftime("%Y年%m月%d日 (%a) %H:%M JST")
    utc_now = dt.datetime.now(dt.timezone.utc).isoformat()
    sym_u = normalize_symbol_key(symbol)
    if not sym_u:
        raise ValueError("symbol is required for realtime analysis")

    ctx = load_active_scenarios(
        db,
        market_filter="all",
        include_market_data=include_market_data,
        symbol_filter=sym_u,
    )
    holding_lines: list[str] = ctx["holding_lines"]
    watch_lines: list[str] = ctx["watch_lines"]
    symbol_to_doc_ref: dict[str, Any] = ctx["symbol_to_doc_ref"]
    symbol_to_snapshot: dict[str, dict[str, Any]] = ctx.get("symbol_to_snapshot", {})
    symbol_to_all_steps_done: dict[str, bool] = ctx.get("symbol_to_all_steps_done", {})

    ref = symbol_to_doc_ref.get(sym_u)
    if ref is None and scenario_id:
        ref = db.collection("stock_scenarios").document(scenario_id)
    if ref is None or (not holding_lines and not watch_lines):
        raise ValueError(f"Active scenario not found for symbol={sym_u}")

    gatekeeper_skill = load_skill_prompt("stock-risk-gatekeeper")
    knowledge_text, _ = load_active_knowledge(db)
    knowledge_section = (
        f"## 投資原則・蓄積ナレッジ（判定時に必ず考慮すること）\n{knowledge_text}\n\n"
        if knowledge_text
        else ""
    )
    channel_briefs = load_recent_channel_briefs(db, max_age_hours=72, max_items=3, max_chars=1200)
    channel_section = (
        "## 参考YouTubeチャンネルの最新解説（補助参考）\n"
        f"{channel_briefs}\n\n"
        if channel_briefs
        else ""
    )
    target_block = "\n\n".join(holding_lines + watch_lines)
    is_holding = bool(holding_lines)

    prompt = (
        f"リアルタイム再分析の基準日時: {ts_label}\n"
        f"対象銘柄: {sym_u}（{'保有中' if is_holding else '注目中 / WATCH'}）\n\n"
        "付与された【yfinance確定データ】を最優先の一次数値として採用し、"
        "Web検索で最新の決算・ガイダンス・悪材料・3営業日以内の個別イベント・直近ニュースを確認して、"
        "『3つの除外ゲート（前提・イベント・落ちるナイフ） × 買いたい金額との比較』で現在のリアルタイム判定を行ってください。\n"
        "※100点スコア制は廃止済みです。点数は出力せず、簡潔な結論＋末尾の ```json ... ``` ブロックのみ出力してください。\n\n"
        f"{knowledge_section}"
        f"{channel_section}"
        f"## 対象銘柄シナリオ\n{target_block}\n\n"
        "## 出力ルール\n"
        "- 1) 3つの除外ゲート（`premise` / `event` / `knife`）を `OK` / `NG` で判定。いずれか1つでも `NG` なら買わない（`premise=NG` は保有中=`SELL`/未保有=`DROP`、`event` または `knife` の `NG` は `HOLD`/`WATCH`）。\n"
        "- 2) 3ゲート全通過時、`targetBuyUpper` との乖離率 `priceDiffPct` で `IN_ZONE` (<=0% → BUY/ADD) / `NEAR_ZONE` (0〜+3% → BUY/ADD) / `ABOVE_ZONE` (>+3% → HOLD/WATCH) を決定。\n"
        "- 3) `oneLiner` に **『現在株価（買いたい金額上限比 ±X.X%）｜3ゲート状態・検出シグナルと具体的な今すぐのアクション』** を1〜2文で記載。\n\n"
        "出力の最後に必ず以下のJSON形式で1つだけブロックを含めてください：\n"
        "```json\n"
        "{\n"
        '  "actions": [\n'
        "    {\n"
        f'      "symbol": "{sym_u}",\n'
        f'      "status": "{"HOLDING" if is_holding else "WATCH"}",\n'
        '      "verdict": "ADD または HOLD または TRIM または SELL または BUY または WATCH または DROP",\n'
        '      "currentPrice": "例: 4,412円 (+7.85%)",\n'
        '      "targetBuyUpper": "例: 3,900円",\n'
        '      "priceDiffPct": 13.13,\n'
        '      "priceZone": "IN_ZONE または NEAR_ZONE または ABOVE_ZONE",\n'
        '      "gates": {"premise": "OK", "event": "OK", "knife": "OK"},\n'
        '      "fearBypass": false,\n'
        '      "fearBypassReason": "",\n'
        '      "oneLiner": "簡潔な結論"\n'
        "    }\n"
        "  ]\n"
        "}\n"
        "```"
    )

    raw_text, meta = action_gemini.generate(gatekeeper_skill, prompt)
    record_usage_to_firestore(db, meta, usd_to_jpy=usd_to_jpy)

    verdicts, _ = parse_action_payload(raw_text, base_date=now.date())
    matched = None
    for v in verdicts:
        if normalize_symbol_key(v["symbol"]) == sym_u:
            matched = v
            break
    if matched is None and verdicts:
        matched = verdicts[0]
    if matched is None:
        raise RuntimeError(f"Failed to parse realtime analysis JSON for {sym_u}")

    snap = symbol_to_snapshot.get(sym_u)
    if snap and "technicalSignals" in snap:
        matched["technicalSignals"] = snap["technicalSignals"]
    all_done = bool(symbol_to_all_steps_done.get(sym_u, False))
    if all_done and matched.get("verdict") in {"BUY", "ADD", "GO"}:
        matched["verdict"] = "HOLD"
        matched["entryTier"] = "WAIT"
    apply_schedule_early_downgrade(
        matched,
        existing_steps=ctx["symbol_to_existing_steps"].get(sym_u),
        base_date=now.date(),
        is_holding=is_holding,
    )
    if "gates" in matched:
        suggestion = compute_action_suggestion(
            verdict=matched["verdict"],
            gates=matched.get("gates"),
            price_zone=matched.get("priceZone"),
            gate_blocked=bool(matched.get("gateBlocked")),
            gate_reasons=matched.get("gateReasons"),
            technical_signals=matched.get("technicalSignals"),
            all_steps_done=all_done,
            schedule_early=bool(matched.get("scheduleEarly")),
            next_step_notify_date=str(matched.get("nextStepNotifyDate") or ""),
            recent_buy_cooldown=bool(matched.get("recentBuyCooldown")),
            last_buy_date=str(matched.get("lastBuyDate") or ""),
            days_since_last_buy=matched.get("daysSinceLastBuy"),
        )
        if suggestion:
            matched["actionSuggestion"] = suggestion

    entry: dict[str, Any] = {
        "id": f"rt_{now.strftime('%Y%m%d_%H%M%S')}",
        "analyzedAt": utc_now,
        "analyzedAtLabel": now.strftime("%m/%d %H:%M"),
        "requestedAt": requested_at or utc_now,
        "verdict": matched["verdict"],
        "oneLiner": matched.get("oneLiner", ""),
        "currentPrice": matched.get("currentPrice", ""),
        "targetBuyUpper": matched.get("targetBuyUpper", ""),
        "priceDiffPct": matched.get("priceDiffPct"),
        "priceZone": matched.get("priceZone", ""),
        "gates": matched.get("gates"),
        "gateBlocked": bool(matched.get("gateBlocked", False)),
        "gateReasons": matched.get("gateReasons") or [],
        "entryTier": matched.get("entryTier", ""),
        "fearBypass": bool(matched.get("fearBypass", False)),
        "fearBypassReason": matched.get("fearBypassReason", ""),
        "technicalSignals": matched.get("technicalSignals") or [],
        "actionSuggestion": matched.get("actionSuggestion", ""),
        "scheduleEarly": bool(matched.get("scheduleEarly", False)),
        "nextStepNotifyDate": str(matched.get("nextStepNotifyDate") or ""),
        "recentBuyCooldown": bool(matched.get("recentBuyCooldown", False)),
        "lastBuyDate": str(matched.get("lastBuyDate") or ""),
        "daysSinceLastBuy": matched.get("daysSinceLastBuy"),
        "model": meta.get("modelVersion", ""),
    }

    existing_doc = ref.get().to_dict() or {}
    existing_list = [x for x in (existing_doc.get("realtimeAnalyses") or []) if isinstance(x, dict)]
    updated_list = (existing_list + [entry])[-10:]
    ref.update({"realtimeAnalyses": updated_list})
    print(
        f"[OK] Appended realtime analysis for {sym_u} (verdict={entry['verdict']}, "
        f"price={entry['currentPrice']}, total_appended={len(updated_list)})."
    )
    return entry


def run_weekly(
    db: Any,
    weekly_gemini: GeminiClient,
    usd_to_jpy: float = DEFAULT_USD_TO_JPY,
    enable_self_critique: bool = True,
) -> None:
    """Two-pass weekly discovery with portfolio gap analysis, yfinance fact-check, and Devil's Advocate self-critique."""
    from market_data import fetch_fundamental_snapshot, format_fundamental_snapshot_text

    now = now_jst()
    date_str = now.strftime("%Y-%m-%d")
    ts_label = now.strftime("%Y年%m月%d日 (%a) %H:%M JST")
    utc_now = dt.datetime.now(dt.timezone.utc).isoformat()

    ctx = load_active_scenarios(db)
    existing_symbols: list[str] = ctx["existing_symbols"]
    existing_list_text = ", ".join(existing_symbols) if existing_symbols else "なし"
    portfolio_summary_lines: list[str] = ctx.get("portfolio_summary_lines") or []
    portfolio_section = (
        "## 現在の保有・Watchポートフォリオ構成（偏り・重複を必ず診断すること）\n"
        + "\n".join(portfolio_summary_lines)
        + "\n\n"
        if portfolio_summary_lines
        else ""
    )
    knowledge_text, existing_knowledge_titles = load_active_knowledge(db)
    recent_history = load_recent_reports_summary(db, base_date=now.date())
    channel_briefs = load_recent_channel_briefs(db, max_age_hours=168, max_items=6, max_chars=2800)

    knowledge_section = (
        f"## 投資原則・蓄積ナレッジ（必ず踏まえること / 重複タイトルは除外）\n{knowledge_text}\n\n"
        if knowledge_text
        else ""
    )
    channel_section = (
        "## 参考YouTubeチャンネルの解説（補助参考・マクロ観と警戒テーマの確認用）\n"
        "※これは**補助参考のみ**です。YouTubeで言及された銘柄・テーマを優先採用したり、そこから逆算して後付けの成長シナリオを作文することを**固く禁止**します。\n"
        "※『⚠️ 非推奨・ボラ大・警戒』に挙げられた銘柄・テーマは一次データでリスクを再点検し、原則として新規候補から除外してください。\n"
        f"{channel_briefs}\n\n"
        if channel_briefs
        else ""
    )
    history_section = (
        f"## 過去1〜4週間の提案・判定履歴（答え合わせ対象）\n{recent_history}\n\n"
        if recent_history
        else ""
    )
    existing_titles_text = ", ".join(existing_knowledge_titles) if existing_knowledge_titles else "なし"

    print(f"[INFO] Running weekly sector rotation + Watch candidate screener ({date_str})...")
    market_skill = load_skill_prompt("stock-market-analyzer")
    sector_skill = load_skill_prompt("sector-analyzer")
    screener_skill = load_skill_prompt("stock-screener")
    weekly_system = f"{market_skill}\n\n---\n\n{sector_skill}\n\n---\n\n{screener_skill}"

    weekly_prompt = (
        f"本日の基準日時: {ts_label}\n"
        "対象市場: 米国株および日本株の両方 / 投資スパン: 6ヶ月〜2〜3年の中長期（押し目分割買い）\n"
        f"現在すでに登録済みの保有/Watch銘柄（重複候補は除外すること）: {existing_list_text}\n"
        f"既存のナレッジタイトル（重複作成禁止）: {existing_titles_text}\n\n"
        f"{portfolio_section}"
        f"{knowledge_section}"
        f"{channel_section}"
        f"{history_section}"
        "最新データを検索・確認し、短期的な値動きやYouTubeの話題に引きずられない中長期視点で以下をまとめてください：\n"
        "1. **マクロ環境とポートフォリオ偏り診断**: 金利・為替・業績モメンタムを踏まえた追い風/逆風セクターと、現在の保有ポートフォリオに偏っているリスク・不足している成長軸を明確に診断してください。\n"
        "2. **過去提案の振り返り（該当履歴がある場合）**: 過去1〜4週間の Watch 候補や判定がその後どう推移したかを現在値で確認し、学びや反省を簡潔に整理してください。\n"
        "3. **下落・調整銘柄から探す次期 Watch 候補（0〜2銘柄 ※無理に枠を埋めない・該当なしなら0件OK）**:\n"
        "   - **【厳守①：下落・調整銘柄を先に探す（Pullback-First）＋ ブーム一巡株の除外】**: 高値圏・急騰直後の銘柄は候補にせず、**まず直近で下落・調整している銘柄（直近高値から -5%〜-25% 調整、50DMA/200DMA付近、RSI売られすぎ、一時的なマクロ連れ安や決算の過剰反応で下げた銘柄等）をスクリーニング**してください。ただし、**過去2〜3年で既に2.5倍以上（+150%超）の大相場を終えた人気一巡株・超大型コンセンサス株（ブーム後半の浅い調整や割高プレミアム剥落局面）は原則除外**し、まだ大相場前の底練り・構造転換局面にある銘柄を優先してください。\n"
        "   - **【厳守②：成長の『底打ち→再加速』とピン留めナレッジの次期テーマを優先】**: 来期〜再来期の売上・EPS成長率が今期より大きく鈍化する『成長ピークアウト型』は避け、不採算撤退・在庫調整一巡・新製品立ち上がり等で**業績モメンタムが上向きに転じる銘柄**を選んでください。また、上記『📌 固定原則』の投資ナレッジに記載された**次期注目テーマ（AI推論・独自ASIC、DC電源・電池、フィジカルAI、量子等）**を起点に、まだ過熱していない銘柄を優先的に探索してください。\n"
        "   - **【厳守③：既存ポートフォリオとの実質重複を排除】**: ティッカーだけでなく、同業・同一景気サイクル・同一AI設備投資チェーンの重複を排除し、ポートフォリオに新しい成長軸を加える銘柄を選ぶこと。\n"
        "   - **【厳守④：バックミラー外挿・織り込み済み禁止】**: 過去の高成長率をそのまま将来に外挿せず、来期〜再来期のコンセンサス成長率と予想PERが本当に見合うかを確認すること。YouTubeの話題から後付けでシナリオを作らないこと。\n"
        "   - **【厳守⑤：基準を満たす下落・押し目候補がなければ 0〜1 銘柄でよい】**: 無理に2銘柄を出さず、本当に狙える押し目候補がある日だけ出してください。\n"
        "※Markdownテーブルを書く場合は行間に空行を入れないでください。\n\n"
        "出力の最後に必ず以下のJSON形式で1つだけブロックを含めてください（`newWatchCandidates` は基準を満たす 0〜2銘柄、`learnedKnowledge` は新しい教訓がある場合のみ 0〜2件）：\n"
        "```json\n"
        "{\n"
        '  "newWatchCandidates": [\n'
        '    {\n'
        '      "symbol": "ティッカー",\n'
        '      "market": "NASDAQ や NYSE や TYO など",\n'
        '      "name": "企業名",\n'
        '      "targetHorizon": "現在値$xxx / 狙い目$yyy〜zzz（期間目安）",\n'
        '      "targetPrice": "目標株価$aaa〜$bbb（現在値比+XX% / 2〜3年）",\n'
        '      "growthScenario": "今後2〜3年で何がどう伸びて目標株価に到達するかの具体的な成長ドライバー・フォワードEPS/売上筋書き（1〜2文）",\n'
        '      "reason": "既存ポートフォリオにない新軸と、フォワード予想から見た優位性の要約（1〜2行）",\n'
        '      "steps": [\n'
        '        {"step": 1, "period": "例: 2026年12月上旬（直近押し目）", "notifyDate": "YYYY-MM-DD（1〜2週間後のチェック日）", "ratio": "30%", "aim": "初回打診エントリー", "condition": "例: 現在$185→$172以下または25日線タッチ"},\n'
        '        {"step": 2, "period": "例: 2026年12月中旬〜1月（決算・イベント通過後）", "notifyDate": "YYYY-MM-DD（次イベント目安日）", "ratio": "40%", "aim": "本玉追加", "condition": "例: $165〜$170支持確認またはガイダンス維持"}\n'
        '      ]\n'
        '    }\n'
        "  ],\n"
        '  "learnedKnowledge": [\n'
        '    {"title": "短い教訓タイトル（既存と重複しないこと）", "category": "チャート・テクニカル / ファンダメンタル / リスク管理 / マクロ・指標 / その他", "content": "今後の銘柄判定・選定に活かせる具体的な教訓（1〜2文）"}\n'
        "  ]\n"
        "}\n"
        "```"
    )

    draft_raw, draft_meta = weekly_gemini.generate(weekly_system, weekly_prompt)
    record_usage_to_firestore(db, draft_meta, usd_to_jpy=usd_to_jpy)

    _, draft_candidates = parse_action_payload(draft_raw, base_date=now.date())

    final_raw = draft_raw
    final_meta = draft_meta

    # Pass 2: yfinance fact-check + Devil's Advocate self-critique loop
    if enable_self_critique and draft_candidates:
        print(f"[INFO] Running weekly self-critique pass on {len(draft_candidates)} draft candidates...")
        verify_lines = []
        for cand in draft_candidates:
            snap = fetch_fundamental_snapshot(cand["symbol"], cand.get("market", ""))
            verify_lines.append(format_fundamental_snapshot_text(cand["symbol"], snap))
        verify_block = "\n".join(verify_lines)

        critique_system = (
            "あなたは冷徹な投資委員会の反証アナリスト（Devil's Advocate）です。"
            "一次案の投資提案を一切忖度せずに検証し、数値誤認・後付けシナリオ・バックミラー外挿・時間軸ズレ・ポートフォリオ重複を見抜いて、"
            "本当に納得できる候補だけを残し、弱い候補は容赦なく却下・修正した最終版レポートとJSONを出力してください。"
        )
        critique_prompt = (
            f"本日の基準日時: {ts_label}\n\n"
            f"{portfolio_section}"
            "## 【yfinance 機械検証データ（一次案候補の確定数値）】\n"
            f"{verify_block}\n\n"
            "## 一次案レポート（これから厳格に反証・精査する対象）\n"
            f"{draft_raw}\n\n"
            "## 自己批判・反証チェックリスト（全候補に必ず適用すること）\n"
            "1. **数値ハルシネーション検査**: 上記 `yfinance` 確定数値（現在値・52週レンジ・予想PER・粗利率・売上成長率）と矛盾する記述が一次案にあれば即座に訂正し、前提が崩れるなら却下すること。\n"
            "2. **後付け・ロジックすり替え検査**: YouTube解説のキーワードに飛びついて後付けで成長シナリオを作文していないか？例：銀行の理屈（逆イールド解消）を証券株に当てはめるような不正確なロジックがないか？\n"
            "3. **バックミラー検査**: 過去の高成長率（例：直近の口座増+35%や過去の好業績）をそのまま来期に外挿していないか？Web検索で**来期〜再来期（フォワード）のコンセンサス売上・EPS成長率**を確認し、予想PERに見合うか厳しく判定すること。\n"
            "4. **時間軸ズレ・織り込み済み検査**: テーマ（例：フィジカルAI、利上げ）は本物でも、業績に本格貢献するのが2〜3年先だったり、すでに急反発後・織り込み済みではないか？\n"
            "5. **既存ポートフォリオとの実質重複検査**: 現在の保有株と同じ景気サイクル・AI設備投資・相場活況にリスクが偏っていないか？\n"
            "6. **ブーム一巡・成長ピークアウト検査**: 上記 `yfinance` 確定数値の `3年騰落率` が **+150%以上（⚠️大相場済み）** の人気一巡株、または今期が絶頂で来期〜再来期の成長率が明確に鈍化する『成長ピークアウト型』は、優良企業であっても二番煎じ・マルチプル調整リスクが高いため**原則却下**すること（まだ大相場前の構造転換・再加速銘柄だけを残す）。\n\n"
            "## 最終出力ルール\n"
            "- 一次案の「1. マクロ環境とポートフォリオ偏り診断」「2. 過去提案の振り返り」を活かしつつ、**「3. 🔍 自己批判・反証チェック（残した候補の反証耐性／却下した候補の理由）」** セクションを必ず追加してください。\n"
            "- 厳格な反証に耐え抜いた候補だけを末尾JSONの `newWatchCandidates` に残してください（**0〜3銘柄。全部弱ければ 0 銘柄でOK**）。残した候補の `targetHorizon` / `targetPrice` / `growthScenario` / `reason` は必ず `yfinance` 確定数値とフォワード予想に整合するよう書き直してください。\n"
            "- 末尾に一次案と同一スキーマの ```json ... ``` ブロックを必ず1つだけ閉じて出力してください。"
        )
        critique_raw, critique_meta = weekly_gemini.generate(critique_system, critique_prompt)
        record_usage_to_firestore(db, critique_meta, usd_to_jpy=usd_to_jpy)
        if critique_raw and critique_raw.strip():
            final_raw = critique_raw
            final_meta = critique_meta

    _, weekly_candidates = parse_action_payload(final_raw, base_date=now.date())
    lessons = parse_learned_knowledge(final_raw)
    k_stats = save_learned_knowledge(db, lessons) if lessons else {"added": 0, "pruned": 0}
    weekly_clean_md = strip_verdicts_block(final_raw)

    db.collection("stock_reports").document(f"weekly_{date_str}").set(
        {
            "id": f"weekly_{date_str}",
            "type": "weekly_screener",
            "date": date_str,
            "title": f"🔭 週次セクター＆次期 Watch 候補 ({date_str})",
            "content": weekly_clean_md,
            "newWatchCandidates": weekly_candidates,
            "selfCritiqued": bool(enable_self_critique and draft_candidates),
            "model": final_meta.get("modelVersion", ""),
            "createdAt": utc_now,
            "updatedAt": utc_now,
        }
    )
    print(
        f"[OK] Saved weekly screener report (doc=weekly_{date_str}, candidates={len(weekly_candidates)}, "
        f"self_critiqued={bool(enable_self_critique and draft_candidates)}, "
        f"knowledge_added={k_stats['added']}, knowledge_pruned={k_stats['pruned']})."
    )


def run_friday_scenario_review(
    db: Any,
    review_gemini: GeminiClient,
    usd_to_jpy: float = DEFAULT_USD_TO_JPY,
    include_market_data: bool = True,
) -> dict[str, Any]:
    """Weekly Friday review of all active HOLDING/WATCH scenarios with automatic safe updates.

    - Strictly preserves purchased (`isDone=True`) steps and 100% total ratio via `merge_updated_steps`.
    - Skips step changes on 100%-purchased holdings (`all_steps_done`).
    - Saves a full review report (`stock_reports/review_{date}`) and sends an FCM summary push.
    """
    now = now_jst()
    date_str = now.strftime("%Y-%m-%d")
    ts_label = now.strftime("%Y年%m月%d日 (%a) %H:%M JST")
    utc_now = dt.datetime.now(dt.timezone.utc).isoformat()

    ctx = load_active_scenarios(db, market_filter="all", include_market_data=include_market_data)
    active_count: int = ctx["active_count"]
    holding_lines: list[str] = ctx["holding_lines"]
    watch_lines: list[str] = ctx["watch_lines"]
    symbol_to_doc_ref: dict[str, Any] = ctx["symbol_to_doc_ref"]
    symbol_to_existing_steps: dict[str, list[dict[str, Any]]] = ctx["symbol_to_existing_steps"]
    symbol_to_all_steps_done: dict[str, bool] = ctx.get("symbol_to_all_steps_done", {})

    if active_count == 0:
        print("[INFO] No active HOLDING/WATCH scenarios for Friday review; skipping.")
        return {"checked": 0, "updated": []}

    print(f"[INFO] Running Friday weekly scenario review (active={active_count})...")
    planner_skill = load_skill_prompt("midterm-stock-planner")
    knowledge_text, _ = load_active_knowledge(db)
    knowledge_section = (
        f"## 投資原則・蓄積ナレッジ（必ず踏まえること）\n{knowledge_text}\n\n"
        if knowledge_text
        else ""
    )
    channel_briefs = load_recent_channel_briefs(db, max_age_hours=168, max_items=6, max_chars=2400)
    channel_section = (
        "## 参考YouTubeチャンネルの直近1週間の解説（後田泰孝のマーケット解説）\n"
        f"{channel_briefs}\n\n"
        if channel_briefs
        else ""
    )
    holdings_section = "\n\n".join(holding_lines) if holding_lines else "（保有中銘柄なし）"
    watch_section = "\n\n".join(watch_lines) if watch_lines else "（注目中銘柄なし）"

    prompt = (
        f"金曜シナリオ週次見直しの基準日時: {ts_label}\n\n"
        "登録済みの全アクティブ銘柄（保有中・注目中）について、付与された【yfinance確定データ】と"
        "Web検索による直近1週間の決算・ニュース・セクター動向を照合し、**『シナリオ・未購入ステップ・押し目価格帯・成長シナリオの見直し』**を行ってください。\n\n"
        f"{knowledge_section}"
        f"{channel_section}"
        f"## 1. 💼 保有中銘柄\n{holdings_section}\n\n"
        f"## 2. 👀 注目中（WATCH）銘柄\n{watch_section}\n\n"
        "## 見直し・自動更新の厳守ルール\n"
        "1. **見直しが必要な銘柄だけ `needsUpdate: true` にすること**（妥当な銘柄は無理に変えず `needsUpdate: false`）。\n"
        "2. **以下に該当する場合は積極的に見直すこと**：\n"
        "   - 未購入ステップの条件に、過去の急落時や古い日付の移動平均線（例: 古い5DMA・50DMA）や既に通過したイベントが残っている\n"
        "   - 未購入ステップに具体的な押し目価格帯が書かれていない、または通知日（`notifyDate`）が過去日のまま放置されている\n"
        "   - 既に突破済みの順張りブレイクアウト条件（例: 「XX円超定着」）が残っている → 現実的な**押し目価格帯**に整理する\n"
        "   - 直近決算・ガイダンス・重大ニュースにより `targetPrice` や `growthScenario` の更新が必要\n"
        "3. **高値追い禁止**: 現在値が急騰しているという理由だけで押し目価格帯を安易に吊り上げないこと（平均取得単価や妥当バリュエーション・主要支持線を基準にする）。\n"
        "4. **購入済みステップ保護**: `updatedSteps` には **未購入ステップのみ** を出力してください（購入済みステップはシステム側で自動保護し、残余比率も合計100%へ自動整合します）。『✅ 予定枠100%購入完了済み』の銘柄は `updatedSteps` を省略してください。\n"
        "5. 本文は「今週の全体総括（2〜3行）」＋「全銘柄の見直し結果一覧表（銘柄・更新有無・変更内容または現状維持理由）」で簡潔にまとめ、末尾に ```json ... ``` を必ず閉じて出力してください。\n\n"
        "出力の最後に必ず以下のJSON形式で1つだけブロックを含めてください：\n"
        "```json\n"
        "{\n"
        '  "reviews": [\n'
        "    {\n"
        '      "symbol": "ティッカー",\n'
        '      "needsUpdate": true,\n'
        '      "changeSummary": "古い5DMA($267)を現実的な押し目帯$275〜$285へ更新",\n'
        '      "targetPrice": "※変更が必要な場合のみ記載（不要なら省略）",\n'
        '      "growthScenario": "※変更が必要な場合のみ記載（不要なら省略）",\n'
        '      "updatedSteps": [\n'
        '        {"step": 2, "period": "2027年1月上旬（押し目確認後）", "notifyDate": "YYYY-MM-DD", "ratio": "30%", "aim": "押し目での買い増し", "condition": "$275〜$285帯への押し目で下値支持を確認"}\n'
        "      ]\n"
        "    }\n"
        "  ]\n"
        "}\n"
        "```"
    )

    raw_text, meta = review_gemini.generate(planner_skill, prompt)
    record_usage_to_firestore(db, meta, usd_to_jpy=usd_to_jpy)

    reviews = parse_scenario_review_payload(raw_text, base_date=now.date())
    updated_symbols: list[str] = []
    change_log_lines: list[str] = []

    for r in reviews:
        if not r.get("needsUpdate"):
            continue
        sym_u = normalize_symbol_key(r["symbol"])
        ref = symbol_to_doc_ref.get(sym_u)
        if ref is None:
            continue

        patch: dict[str, Any] = {}
        if r.get("targetPrice"):
            patch["targetPrice"] = r["targetPrice"]
        if r.get("growthScenario"):
            patch["growthScenario"] = r["growthScenario"]
        if r.get("targetHorizon"):
            patch["targetHorizon"] = r["targetHorizon"]

        all_done = bool(symbol_to_all_steps_done.get(sym_u, False))
        if not all_done and r.get("updatedSteps"):
            merged = merge_updated_steps(
                symbol_to_existing_steps.get(sym_u),
                r["updatedSteps"],
                base_date=now.date(),
            )
            if merged:
                patch["steps"] = merged

        if patch:
            ref.update(patch)
            updated_symbols.append(sym_u)
            fields_label = ", ".join(patch.keys())
            summary_txt = r.get("changeSummary") or f"{fields_label} を更新"
            change_log_lines.append(f"- **{sym_u}** (`{fields_label}`): {summary_txt}")

    clean_md = strip_verdicts_block(raw_text)
    applied_section = (
        "\n\n---\n\n### ✅ 自動反映ログ（Firestore 更新済み）\n" + "\n".join(change_log_lines)
        if change_log_lines
        else "\n\n---\n\n### ✅ 自動反映ログ\n- 今回は自動更新が必要な銘柄はありませんでした（全銘柄現状維持）。"
    )

    report_doc_id = f"review_{date_str}"
    db.collection("stock_reports").document(report_doc_id).set(
        {
            "type": "weekly_review",
            "date": date_str,
            "title": f"🔄 金曜シナリオ週次見直し ({date_str})",
            "content": clean_md + applied_section,
            "verdicts": [],
            "newWatchCandidates": [],
            "updatedSymbols": updated_symbols,
            "updatedCount": len(updated_symbols),
            "scenarioCount": active_count,
            "model": meta.get("modelVersion", ""),
            "createdAt": utc_now,
            "updatedAt": utc_now,
        }
    )
    print(
        f"[OK] Saved Friday scenario review (doc={report_doc_id}, checked={active_count}, "
        f"updated={len(updated_symbols)}: {updated_symbols})."
    )
    send_review_summary_push(db, updated_symbols=updated_symbols, total_count=active_count)
    return {"checked": active_count, "updated": updated_symbols}


def main() -> int:
    parser = argparse.ArgumentParser(description="Hibi Stock Analysis Pipeline")
    parser.add_argument("--mode", choices=["daily", "weekly", "all"], default="daily")
    parser.add_argument("--market", choices=["all", "jp", "us"], default="all")
    parser.add_argument("--model", default=os.environ.get("GEMINI_MODEL", ""))
    parser.add_argument("--weekly-model", "--market-model", dest="weekly_model", default=os.environ.get("GEMINI_MARKET_MODEL", DEFAULT_MARKET_MODEL))
    parser.add_argument("--action-model", default=os.environ.get("GEMINI_ACTION_MODEL", DEFAULT_ACTION_MODEL))
    args = parser.parse_args()

    gemini_key = os.environ.get("GEMINI_API_KEY", "").strip()
    sa_json = os.environ.get("FIREBASE_SERVICE_ACCOUNT_JSON", "").strip()
    use_search = os.environ.get("USE_GOOGLE_SEARCH", "true").lower() != "false"

    if not gemini_key:
        print("[ERROR] GEMINI_API_KEY is not set.", file=sys.stderr)
        return 1
    if not sa_json:
        print("[ERROR] FIREBASE_SERVICE_ACCOUNT_JSON is not set.", file=sys.stderr)
        return 1

    db = init_firestore(sa_json)
    fx_rate = fetch_usd_jpy_rate()
    allowed, reason = check_automation_guard(db, usd_to_jpy=fx_rate)
    if not allowed:
        print(f"[SKIP] {reason}")
        return 0

    override_model = args.model.strip()
    weekly_model = override_model or args.weekly_model.strip() or DEFAULT_MARKET_MODEL
    action_model = override_model or args.action_model.strip() or DEFAULT_ACTION_MODEL

    if args.mode in ("weekly", "all"):
        weekly_gemini = GeminiClient(api_key=gemini_key, model=weekly_model, use_google_search=use_search)
        run_weekly(db, weekly_gemini=weekly_gemini, usd_to_jpy=fx_rate)

    if args.mode in ("daily", "all"):
        if args.mode == "all":
            allowed, reason = check_automation_guard(db, usd_to_jpy=fx_rate)
            if not allowed:
                print(f"[SKIP] {reason}")
                return 0
        action_gemini = GeminiClient(api_key=gemini_key, model=action_model, use_google_search=use_search)
        run_daily(db, action_gemini=action_gemini, usd_to_jpy=fx_rate, market_filter=args.market)

    print("[DONE] Stock analysis pipeline completed.")
    return 0


__all__ = [
    "AI_KNOWLEDGE_TAG",
    "ALLOWED_KNOWLEDGE_CATEGORIES",
    "DEFAULT_ACTION_MODEL",
    "DEFAULT_MARKET_MODEL",
    "DEFAULT_MODEL",
    "DEFAULT_MONTHLY_BUDGET_JPY",
    "DEFAULT_USD_TO_JPY",
    "FALLBACK_MODEL",
    "GeminiClient",
    "JST",
    "MAX_AI_LESSONS",
    "MAX_INJECTED_KNOWLEDGE_CHARS",
    "MAX_INJECTED_KNOWLEDGE_ITEMS",
    "REPO_ROOT",
    "SKILLS_DIR",
    "VALID_VERDICTS",
    "calculate_cost_usd",
    "check_automation_guard",
    "default_split_steps",
    "effective_scenario_status",
    "ensure_concrete_schedule",
    "extract_answer_text",
    "fetch_usd_jpy_rate",
    "format_knowledge_for_prompt",
    "get_model_rates_usd_per_million",
    "init_firestore",
    "load_active_knowledge",
    "load_active_scenarios",
    "load_recent_reports_summary",
    "load_skill_prompt",
    "main",
    "merge_updated_steps",
    "normalize_learned_knowledge",
    "normalize_steps",
    "normalize_symbol_key",
    "now_jst",
    "parse_action_payload",
    "parse_learned_knowledge",
    "parse_scenario_review_payload",
    "parse_verdicts_json",
    "record_usage_to_firestore",
    "run_daily",
    "run_friday_scenario_review",
    "run_single_symbol_realtime",
    "run_weekly",
    "save_learned_knowledge",
    "send_go_alert_push",
    "send_review_summary_push",
    "should_run_automation",
    "strip_verdicts_block",
]


if __name__ == "__main__":
    raise SystemExit(main())
