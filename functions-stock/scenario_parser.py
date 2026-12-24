"""Scenario normalization, schedule fallback, and trailing JSON payload recovery."""

from __future__ import annotations

import datetime as dt
import json
import re
from typing import Any

JST = dt.timezone(dt.timedelta(hours=9))
VALID_VERDICTS = {"BUY", "ADD", "HOLD", "WATCH", "TRIM", "SELL", "DROP", "GO", "WAIT", "ABORT"}

AI_KNOWLEDGE_TAG = "AI自動振り返り"
MAX_INJECTED_KNOWLEDGE_ITEMS = 12
MAX_INJECTED_KNOWLEDGE_CHARS = 1800
MAX_AI_LESSONS = 8
ALLOWED_KNOWLEDGE_CATEGORIES = (
    "チャート・テクニカル",
    "ファンダメンタル",
    "リスク管理",
    "マクロ・指標",
    "その他",
)


def now_jst() -> dt.datetime:
    """Return the current datetime in Asia/Tokyo (JST)."""
    return dt.datetime.now(JST)


def effective_scenario_status(doc_dict: dict[str, Any]) -> str:
    """Resolve effective HOLDING/WATCH/ARCHIVED status from explicit status or done steps."""
    raw = str(doc_dict.get("status") or "").upper().strip()
    if raw == "ARCHIVED":
        return "ARCHIVED"
    steps = doc_dict.get("steps") or []
    has_done = any(bool(s.get("isDone")) for s in steps if isinstance(s, dict))
    if raw == "HOLDING" or has_done:
        return "HOLDING"
    return "WATCH"


SCORE_AXIS_MAX: dict[str, int] = {
    "price": 30,
    "timing": 15,
    "technical": 20,
    "event": 15,
    "fundamental": 20,
}


def _clamp_int(val: Any, low: int, high: int) -> int | None:
    try:
        num = int(round(float(val)))
        return max(low, min(high, num))
    except (TypeError, ValueError):
        return None


def normalize_score_breakdown(raw_breakdown: Any) -> dict[str, int] | None:
    """Normalize the 5-axis buy-timing breakdown dict into bounded integers."""
    if not isinstance(raw_breakdown, dict):
        return None
    normalized: dict[str, int] = {}
    for key, max_val in SCORE_AXIS_MAX.items():
        if key in raw_breakdown:
            clamped = _clamp_int(raw_breakdown.get(key), 0, max_val)
            if clamped is not None:
                normalized[key] = clamped
    return normalized if len(normalized) >= 3 else None


def extract_current_price(raw_price: Any, one_liner: str = "") -> str:
    """Return currentPrice if provided, otherwise extract '現在...' snippet from oneLiner."""
    cleaned = str(raw_price or "").strip()
    if cleaned:
        return cleaned[:40]
    m = re.search(
        r"現在(?:値|株価)?[:：]?\s*([¥$]?[0-9,]+(?:\.[0-9]+)?\s*(?:円|ドル|USD)?(?:\s*\([+-]?[0-9.]+%\))?)",
        one_liner or "",
    )
    return m.group(1).strip()[:40] if m else ""


VALID_GATE_STATES = {"OK", "NG"}
VALID_PRICE_ZONES = {"IN_ZONE", "NEAR_ZONE", "ABOVE_ZONE"}


def normalize_gates(raw_gates: Any) -> dict[str, str] | None:
    """Normalize the 3-gate status dict: premise, event, knife -> 'OK' | 'NG'."""
    if not isinstance(raw_gates, dict):
        return None
    normalized: dict[str, str] = {}
    for key in ("premise", "event", "knife"):
        if key in raw_gates:
            val = str(raw_gates.get(key) or "").upper().strip()
            if val in VALID_GATE_STATES:
                normalized[key] = val
            elif val in {"PASS", "TRUE", "CLEAR"}:
                normalized[key] = "OK"
            elif val in {"FAIL", "BLOCK", "BLOCKED", "FALSE"}:
                normalized[key] = "NG"
    return normalized if len(normalized) == 3 else None


def normalize_price_zone(raw_zone: Any, price_diff_pct: float | None = None) -> str | None:
    """Normalize price zone classification against target buy upper bound."""
    z = str(raw_zone or "").upper().strip()
    if z in VALID_PRICE_ZONES:
        return z
    if price_diff_pct is not None:
        if price_diff_pct <= 0.0:
            return "IN_ZONE"
        if price_diff_pct <= 3.0:
            return "NEAR_ZONE"
        return "ABOVE_ZONE"
    return None


def _safe_float_opt(val: Any) -> float | None:
    try:
        if val is None or val == "":
            return None
        return round(float(val), 2)
    except (TypeError, ValueError):
        return None


def evaluate_simple_gates_and_zone(
    verdict: str,
    status: str,
    gates: dict[str, str],
    price_zone: str | None,
    price_diff_pct: float | None = None,
    fear_bypass: bool = False,
    fear_bypass_reason: str = "",
) -> dict[str, Any]:
    """Enforce the 3-gate + price-zone model (no 100-point score)."""
    is_holding = status == "HOLDING" or verdict in {"ADD", "HOLD", "TRIM", "SELL"}
    gate_reasons: list[str] = []
    fear_bypass_applied = False

    if gates.get("premise") == "NG":
        gate_reasons.append("前提崩壊")
    if gates.get("event") == "NG":
        gate_reasons.append("イベント直前(3営業日以内)")

    resolved_zone = normalize_price_zone(price_zone, price_diff_pct)
    if price_diff_pct is not None:
        # Enforce numeric consistency if priceDiffPct contradicts priceZone
        if price_diff_pct > 3.0:
            resolved_zone = "ABOVE_ZONE"
        elif price_diff_pct <= 0.0:
            resolved_zone = "IN_ZONE"
        else:
            resolved_zone = "NEAR_ZONE"

    if gates.get("knife") == "NG":
        can_bypass = (
            bool(fear_bypass)
            and not gate_reasons
            and resolved_zone == "IN_ZONE"
        )
        if can_bypass:
            fear_bypass_applied = True
        else:
            gate_reasons.append("落ちるナイフ(下げ止まり未確認)")

    resolved_verdict = verdict
    if gate_reasons:
        if gates.get("premise") == "NG":
            resolved_verdict = "SELL" if is_holding else "DROP"
        elif resolved_verdict in {"BUY", "GO"}:
            resolved_verdict = "WATCH"
        elif resolved_verdict == "ADD":
            resolved_verdict = "HOLD"
        return {
            "verdict": resolved_verdict,
            "score": None,
            "gates": gates,
            "priceZone": resolved_zone,
            "priceDiffPct": price_diff_pct,
            "gateBlocked": True,
            "gateReasons": gate_reasons,
            "entryTier": "BLOCKED",
            "fearBypass": False,
            "fearBypassReason": "",
        }

    # All 3 gates passed -> decide strictly by priceZone (keep TRIM/SELL/DROP if explicitly set)
    if resolved_verdict in {"TRIM", "SELL", "DROP"}:
        tier = "WAIT"
    elif resolved_zone == "ABOVE_ZONE":
        if resolved_verdict in {"BUY", "GO"}:
            resolved_verdict = "WATCH"
        elif resolved_verdict == "ADD":
            resolved_verdict = "HOLD"
        tier = "WAIT"
    elif resolved_zone == "IN_ZONE":
        if resolved_verdict in {"HOLD", "WATCH", "WAIT"}:
            resolved_verdict = "ADD" if is_holding else "BUY"
        tier = "FULL"
    elif resolved_zone == "NEAR_ZONE":
        if resolved_verdict in {"HOLD", "WATCH", "WAIT"}:
            resolved_verdict = "ADD" if is_holding else "BUY"
        tier = "TRIAL"
    else:
        tier = "FULL" if resolved_verdict in {"BUY", "ADD", "GO"} else "WAIT"

    return {
        "verdict": resolved_verdict,
        "score": None,
        "gates": gates,
        "priceZone": resolved_zone,
        "priceDiffPct": price_diff_pct,
        "gateBlocked": False,
        "gateReasons": [],
        "entryTier": tier,
        "fearBypass": fear_bypass_applied,
        "fearBypassReason": fear_bypass_reason.strip() if fear_bypass_applied else "",
    }


def compute_action_suggestion(
    verdict: str,
    gates: dict[str, str] | None,
    price_zone: str | None,
    gate_blocked: bool = False,
    gate_reasons: list[str] | None = None,
    technical_signals: list[dict[str, str]] | None = None,
    all_steps_done: bool = False,
    schedule_early: bool = False,
    next_step_notify_date: str = "",
    recent_buy_cooldown: bool = False,
    last_buy_date: str = "",
    days_since_last_buy: int | None = None,
) -> str:
    """Compute a concrete per-stock action suggestion from 3 gates + price zone + technical signals + schedule timing."""
    v = (verdict or "").upper().strip()
    sigs = technical_signals or []
    has_bull = any(str(s.get("kind", "")).upper() == "BULL" for s in sigs)
    has_bear = any(str(s.get("kind", "")).upper() == "BEAR" for s in sigs)
    has_neutral = any(str(s.get("kind", "")).upper() == "NEUTRAL" for s in sigs)

    if gate_blocked or (gate_reasons and len(gate_reasons) > 0):
        if gates and gates.get("premise") == "NG":
            return "🚨 前提崩壊：買わずに撤退／除外を検討"
        reasons_s = "・".join(gate_reasons or ["ゲートNG"])
        return f"🚫 ゲートNG見送り（{reasons_s}）"

    if v == "TRIM":
        return "💰 目標到達・過熱：一部利確・縮小を検討"
    if v == "SELL":
        return "🚨 撤退売り推奨"
    if v == "DROP":
        return "🗑️ Watch除外を検討"

    if all_steps_done and v == "HOLD":
        return "✅ 予定枠(100%)購入完了済み：保有継続（さらに買い増すなら追加ステップを作成）"

    if recent_buy_cooldown and v == "HOLD":
        mmdd = last_buy_date[5:10].replace("-", "/") if len(last_buy_date) >= 10 else last_buy_date
        days_part = f"から{days_since_last_buy}日" if days_since_last_buy is not None else ""
        date_part = f"前回 {mmdd} 購入{days_part}" if mmdd else "直近購入直後"
        return f"⏳ クールダウン待機（{date_part}・14日未満のため連続買い見送り）"

    zone = (price_zone or "").upper().strip()
    date_hint = f"予定 {next_step_notify_date}" if next_step_notify_date else "予定時期前"
    if schedule_early:
        if zone == "IN_ZONE":
            if has_bear and not has_bull:
                return f"🗓️ 時期前（{date_hint}）＋警戒サイン：1段下げて少額打診、または予定時期まで待機"
            return f"🗓️ 時期前（{date_hint}）のため1段下げ：少額打診(50%目安)、本玉は予定時期まで温存"
        if zone == "NEAR_ZONE":
            return f"🗓️ 時期前（{date_hint}）のため1段下げ：見送り（予定時期・買いたい金額まで待機）"
        if zone == "ABOVE_ZONE":
            return f"✋ 買わない（高値圏＋時期前：{date_hint}・買いたい金額まで待機）"

    if zone == "IN_ZONE":
        if has_bear and not has_bull:
            return "⚖️ 予定枠の半分(50%)で少額打診、または少し下に指値"
        if has_bull:
            return "🚀 予定枠フル(100%)で本買い好機（強気サインあり）"
        if has_neutral:
            return "🎯 予定枠どおり(80〜100%)で仕込み好機（収縮・節目）"
        return "🎯 予定枠どおり(80〜100%)で本買い"

    if zone == "NEAR_ZONE":
        if has_bear and not has_bull:
            return "✋ 警戒サインありのため見送り（買いたい金額まで待つ）"
        if has_bull:
            return "🌱 半分(50%)で今乗る＋残りは買いたい金額に指値"
        return "📝 飛びつかず買いたい金額に指値して待つ"

    if zone == "ABOVE_ZONE":
        if has_bear:
            return "✋ 高値圏＋警戒サイン：買わない（保有中なら過熱注意）"
        if has_bull:
            return "✋ 買わない（高値追い禁止・保有継続の安心材料）"
        return "✋ 買わない（買いたい金額まで押し目待ち）"

    return ""


def apply_schedule_early_downgrade(
    verdict_item: dict[str, Any],
    existing_steps: list[dict[str, Any]] | None,
    base_date: dt.date,
    is_holding: bool,
    early_threshold_days: int = 7,
    cooldown_days: int = 14,
) -> dict[str, Any]:
    """Enforce post-purchase cooldown (<14d -> HOLD) and schedule-early 1-tier downgrade (>7d).

    - Cooldown (HOLDING only): if last purchased step (`doneAt` or `notifyDate`) was <14 days ago,
      force BUY/ADD -> HOLD (WAIT) to prevent buying the same stock back-to-back.
    - Schedule-early: if next unpurchased step's `notifyDate` is >7 days away:
      FULL (BUY/ADD) -> TRIAL (BUY/ADD), TRIAL (BUY/ADD) -> WAIT (HOLD/WATCH).
    """
    last_done_date: dt.date | None = None
    last_done_str = ""
    next_notify_str = ""
    is_early = False

    for step in existing_steps or []:
        if not isinstance(step, dict):
            continue
        if step.get("isDone"):
            raw_done = str(step.get("doneAt") or step.get("notifyDate") or "").strip()
            if raw_done:
                try:
                    d_parsed = dt.date.fromisoformat(raw_done[:10])
                    if last_done_date is None or d_parsed > last_done_date:
                        last_done_date = d_parsed
                        last_done_str = raw_done[:10]
                except ValueError:
                    pass
            continue
        if not next_notify_str:
            nd = str(step.get("notifyDate") or "").strip()
            if nd:
                next_notify_str = nd
                try:
                    nd_date = dt.date.fromisoformat(nd[:10])
                    if (nd_date - base_date).days > early_threshold_days:
                        is_early = True
                except ValueError:
                    pass

    days_since_last: int | None = None
    in_cooldown = False
    if is_holding and last_done_date is not None:
        days_since_last = (base_date - last_done_date).days
        if 0 <= days_since_last < cooldown_days:
            in_cooldown = True

    verdict_item["recentBuyCooldown"] = in_cooldown
    verdict_item["lastBuyDate"] = last_done_str
    verdict_item["daysSinceLastBuy"] = days_since_last
    verdict_item["scheduleEarly"] = is_early
    verdict_item["nextStepNotifyDate"] = next_notify_str

    if verdict_item.get("gateBlocked"):
        return verdict_item

    v = str(verdict_item.get("verdict") or "").upper().strip()
    if in_cooldown and v in {"BUY", "ADD", "GO"}:
        verdict_item["verdict"] = "HOLD"
        verdict_item["entryTier"] = "WAIT"
        return verdict_item

    if not is_early:
        return verdict_item

    tier = str(verdict_item.get("entryTier") or "").upper().strip()
    if v in {"BUY", "ADD", "GO"}:
        if tier == "FULL":
            verdict_item["entryTier"] = "TRIAL"
        elif tier == "TRIAL":
            verdict_item["entryTier"] = "WAIT"
            verdict_item["verdict"] = "HOLD" if is_holding else "WATCH"
    return verdict_item


def evaluate_gate_and_tier(
    verdict: str,
    score: int | None,
    breakdown: dict[str, int] | None,
    fear_bypass: bool = False,
    fear_bypass_reason: str = "",
) -> dict[str, Any]:
    """Enforce pre-scoring gate rules (with Extreme Fear contrarian chart bypass) and classify tiers."""
    gate_reasons: list[str] = []
    fear_bypass_applied = False
    if breakdown:
        fund = breakdown.get("fundamental")
        ev = breakdown.get("event")
        tech = breakdown.get("technical")
        price = breakdown.get("price")

        if fund is not None and fund <= 10:
            gate_reasons.append(f"前提崩壊 (前提 {fund}/20)")
        if ev is not None and ev <= 5:
            gate_reasons.append(f"重要イベント直前 (イベント {ev}/15)")
        if tech is not None and tech <= 9:
            can_bypass_chart = (
                bool(fear_bypass)
                and not gate_reasons
                and fund is not None
                and fund >= 16
                and price is not None
                and price >= 24
            )
            if can_bypass_chart:
                fear_bypass_applied = True
            else:
                gate_reasons.append(f"下げ止まり未確認 (チャート {tech}/20)")

    resolved_verdict = verdict
    resolved_score = score
    if gate_reasons:
        if resolved_verdict in {"BUY", "GO"}:
            resolved_verdict = "WATCH"
        elif resolved_verdict == "ADD":
            resolved_verdict = "HOLD"
        if resolved_score is not None:
            resolved_score = min(resolved_score, 59)
        return {
            "verdict": resolved_verdict,
            "score": resolved_score,
            "gateBlocked": True,
            "gateReasons": gate_reasons,
            "entryTier": "BLOCKED",
            "fearBypass": False,
            "fearBypassReason": "",
        }

    if resolved_score is not None and resolved_score < 60:
        if resolved_verdict in {"BUY", "GO"}:
            resolved_verdict = "WATCH"
        elif resolved_verdict == "ADD":
            resolved_verdict = "HOLD"
        return {
            "verdict": resolved_verdict,
            "score": resolved_score,
            "gateBlocked": False,
            "gateReasons": [],
            "entryTier": "WAIT",
            "fearBypass": fear_bypass_applied,
            "fearBypassReason": fear_bypass_reason.strip() if fear_bypass_applied else "",
        }

    if resolved_verdict in {"BUY", "ADD", "GO"}:
        tier = "FULL" if (resolved_score is None or resolved_score >= 70) else "TRIAL"
    else:
        tier = "WAIT"

    return {
        "verdict": resolved_verdict,
        "score": resolved_score,
        "gateBlocked": False,
        "gateReasons": [],
        "entryTier": tier,
        "fearBypass": fear_bypass_applied,
        "fearBypassReason": fear_bypass_reason.strip() if fear_bypass_applied else "",
    }


def _resolve_notify_date(raw_date: str, offset_days: int, base_date: dt.date) -> str:
    cleaned = raw_date.strip()
    if re.match(r"^\d{4}-\d{2}-\d{2}$", cleaned):
        return cleaned
    return (base_date + dt.timedelta(days=offset_days)).strftime("%Y-%m-%d")


def normalize_steps(
    raw_steps: Any,
    start_index: int = 1,
    base_date: dt.date | None = None,
) -> list[dict[str, Any]]:
    """Normalize step objects into the Firestore BuyStep schema (always unpurchased)."""
    if not isinstance(raw_steps, list):
        return []
    ref_date = base_date or now_jst().date()
    steps: list[dict[str, Any]] = []
    idx = start_index
    for item in raw_steps:
        if not isinstance(item, dict):
            continue
        period = str(item.get("period", "")).strip()
        raw_notify = str(item.get("notifyDate", "")).strip()
        ratio = str(item.get("ratio", "")).strip()
        aim = str(item.get("aim", "")).strip()
        condition = str(item.get("condition", "")).strip()
        if not (aim or condition or period):
            continue
        offset = max(1, idx - start_index + 1) * 14 - 7
        notify_date = _resolve_notify_date(raw_notify, offset_days=offset, base_date=ref_date)
        steps.append(
            {
                "step": idx,
                "period": period or f"{notify_date} 頃（目安チェック）",
                "notifyDate": notify_date,
                "ratio": ratio or "33%",
                "aim": aim or condition or period,
                "condition": condition or aim or period,
                "isNotified": False,
                "isDone": False,
            }
        )
        idx += 1
    return steps


def default_split_steps(
    reason: str,
    target_horizon: str,
    base_date: dt.date | None = None,
) -> list[dict[str, Any]]:
    """Fallback 2-tranche schedule with concrete notification dates when AI omits steps."""
    ref_date = base_date or now_jst().date()
    d1 = (ref_date + dt.timedelta(days=7)).strftime("%Y-%m-%d")
    d2 = (ref_date + dt.timedelta(days=30)).strftime("%Y-%m-%d")
    cond = target_horizon or "支持帯での下げ止まり確認"
    return [
        {
            "step": 1,
            "period": f"{ref_date.strftime('%Y年%m月')}（1週間後チェック）",
            "notifyDate": d1,
            "ratio": "40%",
            "aim": reason or "地合い連動の初回打診エントリー",
            "condition": cond,
            "isNotified": False,
            "isDone": False,
        },
        {
            "step": 2,
            "period": f"{(ref_date + dt.timedelta(days=30)).strftime('%Y年%m月')}（決算・トレンド確認後）",
            "notifyDate": d2,
            "ratio": "60%",
            "aim": "業績モメンタム確認後の本玉追加",
            "condition": cond,
            "isNotified": False,
            "isDone": False,
        },
    ]


def _parse_ratio_int(raw: Any) -> int:
    m = re.search(r"(\d+(?:\.\d+)?)", str(raw or ""))
    return int(round(float(m.group(1)))) if m else 0


def merge_updated_steps(
    existing_steps: Any,
    raw_updated_steps: Any,
    base_date: dt.date | None = None,
) -> list[dict[str, Any]] | None:
    """Preserve already-purchased steps (isDone=True), replace pending steps, and enforce 100% total ratio."""
    done_steps: list[dict[str, Any]] = []
    for s in existing_steps or []:
        if isinstance(s, dict) and s.get("isDone"):
            copied = dict(s)
            copied["step"] = len(done_steps) + 1
            done_steps.append(copied)

    done_total = sum(_parse_ratio_int(s.get("ratio")) for s in done_steps)
    remaining = max(0, 100 - done_total)
    if remaining <= 0:
        return None

    pending = normalize_steps(raw_updated_steps, start_index=len(done_steps) + 1, base_date=base_date)
    if not pending:
        return None

    pending_vals = [_parse_ratio_int(s.get("ratio")) for s in pending]
    pending_total = sum(pending_vals)
    if pending_total != remaining:
        if pending_total > 0:
            scaled = [max(5, int(round(v * remaining / pending_total))) for v in pending_vals]
        else:
            base_each = max(5, remaining // len(pending))
            scaled = [base_each for _ in pending]
        diff = remaining - sum(scaled)
        scaled[-1] = max(5, scaled[-1] + diff)
        for s, val in zip(pending, scaled):
            s["ratio"] = f"{val}%"

    return done_steps + pending


def ensure_concrete_schedule(
    existing_steps: Any,
    target_horizon: str,
    reason: str,
    base_date: dt.date | None = None,
) -> list[dict[str, Any]] | None:
    """Guarantee >=2 steps and valid YYYY-MM-DD notifyDate when AI omits updatedSteps."""
    ref_date = base_date or now_jst().date()
    steps = [dict(s) for s in (existing_steps or []) if isinstance(s, dict)]
    if len(steps) <= 1:
        if len(steps) == 1 and steps[0].get("isDone"):
            done = dict(steps[0])
            done["step"] = 1
            extra = default_split_steps(reason, target_horizon, base_date=ref_date)[1]
            extra["step"] = 2
            return [done, extra]
        return default_split_steps(reason, target_horizon, base_date=ref_date)

    changed = False
    for idx, s in enumerate(steps):
        raw_notify = str(s.get("notifyDate") or "").strip()
        if not s.get("isDone") and not re.match(r"^\d{4}-\d{2}-\d{2}$", raw_notify):
            s["notifyDate"] = _resolve_notify_date(raw_notify, offset_days=(idx + 1) * 14 - 7, base_date=ref_date)
            changed = True
    return steps if changed else None


def normalize_symbol_key(raw: str) -> str:
    """Normalize ticker representations like '8766:TYO', '8766.T', or 'Vertiv (VRT)'."""
    s = (raw or "").strip().upper()
    if not s:
        return ""
    paren = re.search(r"\(([A-Z0-9._:-]+)\)", s)
    if paren:
        s = paren.group(1)
    s = s.split(":", 1)[0].strip()
    s = re.sub(r"\.(T|TYO|JP|US)$", "", s)
    return s


def _recover_partial_actions(raw_json: str) -> list[dict[str, Any]]:
    """Recover complete action objects from a truncated JSON payload if possible."""
    m = re.search(r'"actions"\s*:\s*\[', raw_json)
    if not m:
        return []
    pos = m.end()
    decoder = json.JSONDecoder()
    recovered: list[dict[str, Any]] = []
    n = len(raw_json)
    while pos < n:
        while pos < n and raw_json[pos] in " \t\r\n,":
            pos += 1
        if pos >= n or raw_json[pos] == "]":
            break
        try:
            obj, next_pos = decoder.raw_decode(raw_json, pos)
            if isinstance(obj, dict):
                recovered.append(obj)
            pos = next_pos
        except json.JSONDecodeError:
            break
    return recovered


def _extract_trailing_json_obj(text: str) -> Any:
    """Extract and parse the trailing JSON object/list from markdown output."""
    matches = list(re.finditer(r"```(?:json)?\s*(\{.*?\}|\[.*?\])\s*```", text, flags=re.DOTALL | re.IGNORECASE))
    for m in reversed(matches):
        candidate_json = re.sub(r",\s*([}\]])", r"\1", m.group(1))
        try:
            obj = json.loads(candidate_json)
            if isinstance(obj, (list, dict)):
                return obj
        except Exception:
            continue

    unclosed = re.search(r"```(?:json)?\s*(\{.*|\[.*)$", text, flags=re.DOTALL | re.IGNORECASE)
    raw_tail = unclosed.group(1) if unclosed else ""
    if not raw_tail:
        unfenced = re.search(r'(\{\s*"(?:actions|newWatchCandidates|learnedKnowledge|reviews)"\s*:.*)', text, flags=re.DOTALL)
        raw_tail = unfenced.group(1) if unfenced else ""
    if raw_tail:
        cleaned_tail = re.sub(r",\s*([}\]])", r"\1", raw_tail.strip())
        try:
            obj = json.loads(cleaned_tail)
            if isinstance(obj, (list, dict)):
                return obj
        except Exception:
            partial_actions = _recover_partial_actions(cleaned_tail)
            if partial_actions:
                return {"actions": partial_actions, "newWatchCandidates": []}
    return None


def parse_action_payload(
    text: str,
    base_date: dt.date | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Extract trailing JSON action/candidate payload from markdown output."""
    parsed = _extract_trailing_json_obj(text)
    if parsed is None:
        return ([], [])

    if isinstance(parsed, list):
        raw_actions = parsed
        raw_candidates: list[Any] = []
    elif isinstance(parsed, dict):
        raw_actions = parsed.get("actions") if isinstance(parsed.get("actions"), list) else []
        raw_candidates = (
            parsed.get("newWatchCandidates") if isinstance(parsed.get("newWatchCandidates"), list) else []
        )
    else:
        return ([], [])

    actions: list[dict[str, Any]] = []
    for item in raw_actions:
        if not isinstance(item, dict):
            continue
        verdict = str(item.get("verdict", "")).upper().strip()
        if verdict in VALID_VERDICTS:
            one_liner = str(item.get("oneLiner", "")).strip()
            status_str = str(item.get("status", "")).upper().strip()
            gates = normalize_gates(item.get("gates"))
            price_diff_pct = _safe_float_opt(item.get("priceDiffPct"))
            target_buy_upper = str(item.get("targetBuyUpper", "")).strip()[:40]
            raw_fear_bypass = bool(item.get("fearBypass"))
            raw_fear_reason = str(item.get("fearBypassReason", "")).strip()[:160]

            if gates is not None:
                gated = evaluate_simple_gates_and_zone(
                    verdict=verdict,
                    status=status_str,
                    gates=gates,
                    price_zone=item.get("priceZone"),
                    price_diff_pct=price_diff_pct,
                    fear_bypass=raw_fear_bypass,
                    fear_bypass_reason=raw_fear_reason,
                )
                breakdown = None
            else:
                breakdown = normalize_score_breakdown(item.get("scoreBreakdown"))
                raw_score = _clamp_int(item.get("score"), 0, 100)
                if breakdown is not None and raw_score is None:
                    raw_score = min(100, sum(breakdown.values()))
                gated = evaluate_gate_and_tier(
                    verdict,
                    raw_score,
                    breakdown,
                    fear_bypass=raw_fear_bypass,
                    fear_bypass_reason=raw_fear_reason,
                )

            action_entry: dict[str, Any] = {
                "symbol": str(item.get("symbol", "")).strip(),
                "status": status_str,
                "verdict": gated["verdict"],
                "oneLiner": one_liner,
                "gateBlocked": gated["gateBlocked"],
                "entryTier": gated["entryTier"],
                "fearBypass": gated["fearBypass"],
            }
            if gates is not None:
                action_entry["gates"] = gated["gates"]
                if gated.get("priceZone"):
                    action_entry["priceZone"] = gated["priceZone"]
                if gated.get("priceDiffPct") is not None:
                    action_entry["priceDiffPct"] = gated["priceDiffPct"]
                if target_buy_upper:
                    action_entry["targetBuyUpper"] = target_buy_upper
            if gated["fearBypassReason"]:
                action_entry["fearBypassReason"] = gated["fearBypassReason"]
            if gated["gateReasons"]:
                action_entry["gateReasons"] = gated["gateReasons"]
            cur_price = extract_current_price(item.get("currentPrice"), one_liner)
            if cur_price:
                action_entry["currentPrice"] = cur_price
            if breakdown is not None:
                action_entry["scoreBreakdown"] = breakdown
            if gated["score"] is not None:
                action_entry["score"] = gated["score"]
            target_price = str(item.get("targetPrice", "")).strip()[:80]
            if target_price:
                action_entry["targetPrice"] = target_price
            growth_scenario = str(item.get("growthScenario", "")).strip()[:300]
            if growth_scenario:
                action_entry["growthScenario"] = growth_scenario
            updated_steps = normalize_steps(item.get("updatedSteps"), base_date=base_date)
            if updated_steps:
                action_entry["updatedSteps"] = updated_steps
            actions.append(action_entry)

    candidates: list[dict[str, Any]] = []
    for item in raw_candidates:
        if not isinstance(item, dict):
            continue
        sym = str(item.get("symbol", "")).strip().upper()
        if not sym:
            continue
        target_horizon = str(item.get("targetHorizon", "")).strip()
        target_price = str(item.get("targetPrice", "")).strip()[:80]
        growth_scenario = str(item.get("growthScenario", "")).strip()[:300]
        reason = str(item.get("reason", "")).strip()
        steps = normalize_steps(item.get("steps"), base_date=base_date) or default_split_steps(
            reason, target_horizon, base_date=base_date
        )
        cand_obj: dict[str, Any] = {
            "symbol": sym,
            "market": (str(item.get("market", "NASDAQ")).strip() or "NASDAQ").upper(),
            "name": str(item.get("name", sym)).strip() or sym,
            "targetHorizon": target_horizon,
            "reason": reason,
            "steps": steps,
        }
        if target_price:
            cand_obj["targetPrice"] = target_price
        if growth_scenario:
            cand_obj["growthScenario"] = growth_scenario
        candidates.append(cand_obj)

    return (actions, candidates)


def parse_scenario_review_payload(
    text: str,
    base_date: dt.date | None = None,
) -> list[dict[str, Any]]:
    """Parse Friday weekly scenario review JSON payload: `{"reviews": [...]}`."""
    obj = _extract_trailing_json_obj(text)
    if not isinstance(obj, dict):
        return []
    raw_reviews = obj.get("reviews")
    if not isinstance(raw_reviews, list):
        return []

    reviews: list[dict[str, Any]] = []
    for item in raw_reviews:
        if not isinstance(item, dict):
            continue
        sym = str(item.get("symbol") or "").strip().upper()
        if not sym:
            continue
        rec: dict[str, Any] = {
            "symbol": sym,
            "needsUpdate": bool(item.get("needsUpdate", False)),
            "changeSummary": str(item.get("changeSummary") or "").strip(),
        }
        tp = str(item.get("targetPrice") or "").strip()
        if tp:
            rec["targetPrice"] = tp
        gs = str(item.get("growthScenario") or "").strip()
        if gs:
            rec["growthScenario"] = gs
        th = str(item.get("targetHorizon") or "").strip()
        if th:
            rec["targetHorizon"] = th
        raw_steps = item.get("updatedSteps")
        if isinstance(raw_steps, list) and raw_steps:
            norm_steps = normalize_steps(raw_steps, base_date=base_date)
            if norm_steps:
                rec["updatedSteps"] = norm_steps
        reviews.append(rec)
    return reviews


def parse_verdicts_json(text: str) -> list[dict[str, Any]]:
    """Backward-compatible wrapper returning parsed actions list."""
    actions, _ = parse_action_payload(text)
    return actions


def normalize_learned_knowledge(raw_lessons: Any, max_items: int = 2) -> list[dict[str, str]]:
    """Normalize AI-distilled investment lessons into safe bounded StockKnowledge entries."""
    if not isinstance(raw_lessons, list):
        return []
    lessons: list[dict[str, str]] = []
    for item in raw_lessons:
        if not isinstance(item, dict):
            continue
        title = str(item.get("title", "")).strip()[:80]
        content = str(item.get("content", "")).strip()[:300]
        if not (title and content):
            continue
        cat_raw = str(item.get("category", "")).strip()
        category = cat_raw if cat_raw in ALLOWED_KNOWLEDGE_CATEGORIES else "その他"
        lessons.append({"title": title, "category": category, "content": content})
        if len(lessons) >= max_items:
            break
    return lessons


def parse_learned_knowledge(text: str) -> list[dict[str, str]]:
    """Extract optional learnedKnowledge array from trailing JSON payload."""
    parsed = _extract_trailing_json_obj(text)
    if not isinstance(parsed, dict):
        return []
    return normalize_learned_knowledge(parsed.get("learnedKnowledge"))


def strip_verdicts_block(text: str) -> str:
    """Remove trailing JSON block from markdown before persisting report content."""
    cleaned = re.sub(r"\n*```(?:json)?\s*(?:\{.*?\}|\[.*?\])\s*```\s*$", "", text, flags=re.DOTALL | re.IGNORECASE)
    cleaned = re.sub(r"\n*```(?:json)?\s*(?:\{|\[).*$", "", cleaned, flags=re.DOTALL | re.IGNORECASE)
    return cleaned.strip()
