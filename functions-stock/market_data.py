"""Market data fetcher & deterministic technical analyzer backed by yfinance.

Provides ground-truth OHLCV, moving averages, RSI(14), candlestick stabilization
signals, volume dry-up ratios, and fundamental verification snapshots for both
US stocks and Tokyo Stock Exchange (.T) equities, with graceful fallback when a
ticker is unavailable.
"""

from __future__ import annotations

import math
import re
from typing import Any

JP_MARKET_HINTS = {"TYO", "TSE", "JP", "JPX", "東証"}


def classify_market(symbol: str, market: str = "") -> str:
    """Return 'jp' for Tokyo/Japanese equities and 'us' otherwise."""
    m = (market or "").upper().strip()
    s = (symbol or "").upper().strip()
    if any(h in m for h in JP_MARKET_HINTS):
        return "jp"
    if s.endswith(".T"):
        return "jp"
    # TSE numeric or 4-char alphanumeric codes (e.g. 7011, 6506, 581A)
    if re.fullmatch(r"\d{4}", s) or re.fullmatch(r"\d{3}[A-Z]", s):
        return "jp"
    return "us"


def to_yfinance_ticker(symbol: str, market: str = "") -> str:
    """Convert hibi symbol + market into a yfinance ticker symbol."""
    s = (symbol or "").strip().upper()
    if not s:
        return ""
    # Strip trailing exchange suffix like "6506:TYO" or "MU:NASDAQ"
    if ":" in s:
        s = s.split(":", 1)[0].strip()
    if classify_market(s, market) == "jp":
        return s if s.endswith(".T") else f"{s}.T"
    return s


def _safe_float(val: Any) -> float | None:
    try:
        if val is None:
            return None
        f = float(val)
        return None if (math.isnan(f) or math.isinf(f)) else f
    except (TypeError, ValueError):
        return None


def compute_rsi(closes: list[float], period: int = 14) -> list[float | None]:
    """Compute Wilder's RSI series for a sequence of closing prices."""
    n = len(closes)
    result: list[float | None] = [None] * n
    if n <= period:
        return result

    gains: list[float] = []
    losses: list[float] = []
    for i in range(1, period + 1):
        delta = closes[i] - closes[i - 1]
        gains.append(max(delta, 0.0))
        losses.append(max(-delta, 0.0))

    avg_gain = sum(gains) / period
    avg_loss = sum(losses) / period

    def _to_rsi(g: float, l: float) -> float:
        if l == 0.0:
            return 100.0 if g > 0.0 else 50.0
        rs = g / l
        return 100.0 - (100.0 / (1.0 + rs))

    result[period] = _to_rsi(avg_gain, avg_loss)
    for i in range(period + 1, n):
        delta = closes[i] - closes[i - 1]
        gain = max(delta, 0.0)
        loss = max(-delta, 0.0)
        avg_gain = (avg_gain * (period - 1) + gain) / period
        avg_loss = (avg_loss * (period - 1) + loss) / period
        result[i] = _to_rsi(avg_gain, avg_loss)
    return result


def analyze_ohlcv_rows(rows: list[dict[str, float]], currency: str = "USD") -> dict[str, Any] | None:
    """Compute deterministic technical & falling-knife metrics from daily OHLCV rows.

    Each row must have keys: date (str), open, high, low, close, volume.
    Rows must be ordered oldest -> newest.
    """
    if len(rows) < 2:
        return None

    closes = [r["close"] for r in rows]
    lows = [r["low"] for r in rows]
    highs = [r["high"] for r in rows]
    opens = [r["open"] for r in rows]
    vols = [r["volume"] for r in rows]

    latest = rows[-1]
    prev = rows[-2]
    close = latest["close"]
    prev_close = prev["close"]
    change_pct = ((close - prev_close) / prev_close * 100.0) if prev_close else 0.0

    def _sma(period: int) -> float | None:
        if len(closes) < period:
            return None
        return sum(closes[-period:]) / period

    dma5 = _sma(5)
    dma20 = _sma(20)
    dma50 = _sma(50)
    dma200 = _sma(200)

    rsi_series = compute_rsi(closes, period=14)
    rsi14 = rsi_series[-1]
    rsi14_prev = rsi_series[-2] if len(rsi_series) >= 2 else None
    rsi_rising = (
        rsi14 is not None and rsi14_prev is not None and rsi14 > rsi14_prev
    )

    # Candlestick patterns on latest bar
    body = abs(latest["close"] - latest["open"])
    total_range = max(latest["high"] - latest["low"], 1e-9)
    lower_wick = min(latest["open"], latest["close"]) - latest["low"]
    is_bullish_candle = latest["close"] > latest["open"]
    has_long_lower_wick = (lower_wick >= body * 1.5) and (lower_wick / total_range >= 0.40)
    is_inside_bar = (latest["high"] <= prev["high"]) and (latest["low"] >= prev["low"])
    is_heavy_drop = (change_pct <= -3.0) and (latest["close"] < latest["open"])

    # Consecutive trading days without making a new low vs the prior 10-day low
    lookback = lows[-10:] if len(lows) >= 10 else lows
    min_low = min(lookback)
    min_idx_from_end = 0
    for offset in range(len(lookback)):
        if lookback[-(offset + 1)] <= min_low * 1.0001:
            min_idx_from_end = offset
            break
    # min_idx_from_end == 0 means today made the 10-day low; >= 2 means 2+ consecutive days held above it
    made_new_low_today = min_idx_from_end == 0
    no_new_low_days = min_idx_from_end

    # Volume ratio vs prior 5-day average (excluding today)
    prev_vols = [v for v in vols[-6:-1] if v > 0]
    avg_vol_5d = (sum(prev_vols) / len(prev_vols)) if prev_vols else None
    volume_ratio_5d = (latest["volume"] / avg_vol_5d) if (avg_vol_5d and latest["volume"] > 0) else None
    is_volume_dryup = volume_ratio_5d is not None and volume_ratio_5d <= 0.80
    is_volume_spike = volume_ratio_5d is not None and volume_ratio_5d >= 1.40

    # Deterministic falling-knife classification
    stabilization_signals: list[str] = []
    if no_new_low_days >= 2:
        stabilization_signals.append(f"{no_new_low_days}営業日連続で直近安値({min_low:.2f})不更新")
    if has_long_lower_wick:
        stabilization_signals.append("長い下ヒゲ（買い支え）")
    if is_inside_bar:
        stabilization_signals.append("ハラミ足（下落一服）")
    if is_bullish_candle and not made_new_low_today:
        stabilization_signals.append("安値不更新の陽線")
    if is_volume_dryup and not is_heavy_drop:
        stabilization_signals.append(f"出来高減（5日平均比{volume_ratio_5d:.2f}倍・売り枯れ傾向）")
    if rsi_rising and rsi14 is not None:
        stabilization_signals.append(f"RSI上向き反転({rsi14_prev:.1f}→{rsi14:.1f})")

    # Falling knife = actively breaking recent lows with downward momentum & no stabilization
    is_falling_knife = (
        made_new_low_today
        and not has_long_lower_wick
        and not is_bullish_candle
        and (is_heavy_drop or is_volume_spike or (dma5 is not None and close < dma5 and change_pct <= -1.5))
    )
    if is_falling_knife:
        knife_status = "FALLING_KNIFE"
    elif stabilization_signals:
        knife_status = "STABILIZED"
    else:
        knife_status = "NEUTRAL"

    return {
        "asOfDate": latest.get("date", ""),
        "currency": currency,
        "close": round(close, 2),
        "prevClose": round(prev_close, 2),
        "changePct": round(change_pct, 2),
        "open": round(latest["open"], 2),
        "high": round(latest["high"], 2),
        "low": round(latest["low"], 2),
        "volume": int(latest["volume"]),
        "dma5": round(dma5, 2) if dma5 is not None else None,
        "dma20": round(dma20, 2) if dma20 is not None else None,
        "dma50": round(dma50, 2) if dma50 is not None else None,
        "dma200": round(dma200, 2) if dma200 is not None else None,
        "rsi14": round(rsi14, 1) if rsi14 is not None else None,
        "rsi14Prev": round(rsi14_prev, 1) if rsi14_prev is not None else None,
        "rsiRising": rsi_rising,
        "recent10dLow": round(min_low, 2),
        "madeNewLowToday": made_new_low_today,
        "noNewLowDays": no_new_low_days,
        "isBullishCandle": is_bullish_candle,
        "hasLongLowerWick": has_long_lower_wick,
        "isInsideBar": is_inside_bar,
        "isHeavyDrop": is_heavy_drop,
        "volumeRatio5d": round(volume_ratio_5d, 2) if volume_ratio_5d is not None else None,
        "knifeStatus": knife_status,
        "stabilizationSignals": stabilization_signals,
    }


def fetch_daily_snapshot(symbol: str, market: str = "") -> dict[str, Any] | None:
    """Fetch daily OHLCV (and US pre-market quote if available) via yfinance."""
    try:
        import yfinance as yf
    except ImportError:
        return None

    yf_ticker = to_yfinance_ticker(symbol, market)
    if not yf_ticker:
        return None

    try:
        tk = yf.Ticker(yf_ticker)
        hist = tk.history(period="6mo", interval="1d", auto_adjust=False)
        if hist is None or hist.empty or len(hist) < 2:
            return None

        rows: list[dict[str, Any]] = []
        for idx, row in hist.iterrows():
            c = _safe_float(row.get("Close"))
            o = _safe_float(row.get("Open"))
            h = _safe_float(row.get("High"))
            l = _safe_float(row.get("Low"))
            v = _safe_float(row.get("Volume")) or 0.0
            if None in (c, o, h, l):
                continue
            date_s = idx.strftime("%Y-%m-%d") if hasattr(idx, "strftime") else str(idx)[:10]
            rows.append({"date": date_s, "open": o, "high": h, "low": l, "close": c, "volume": v})

        currency = "JPY" if classify_market(symbol, market) == "jp" else "USD"
        snap = analyze_ohlcv_rows(rows, currency=currency)
        if not snap:
            return None
        snap["yfTicker"] = yf_ticker

        # Optionally include US pre-market quote when available
        if currency == "USD":
            try:
                info = tk.info or {}
                pre_p = _safe_float(info.get("preMarketPrice"))
                if pre_p is not None and snap["close"] > 0:
                    snap["preMarketPrice"] = round(pre_p, 2)
                    snap["preMarketChangePct"] = round((pre_p - snap["close"]) / snap["close"] * 100.0, 2)
            except Exception:
                pass
        return snap
    except Exception:
        return None


def format_price(val: float, currency: str) -> str:
    if currency == "JPY":
        return f"{val:,.0f}円"
    return f"${val:,.2f}"


def format_daily_snapshot_text(snap: dict[str, Any]) -> str:
    """Render a compact deterministic market-data block for LLM prompt injection."""
    cur = snap.get("currency", "USD")
    p_str = format_price(snap["close"], cur)
    chg = snap["changePct"]
    sign = "+" if chg >= 0 else ""
    parts = [f"確定終値({snap['asOfDate']}): {p_str} ({sign}{chg:.2f}%)"]

    if snap.get("preMarketPrice") is not None:
        pre_s = format_price(snap["preMarketPrice"], cur)
        pre_c = snap.get("preMarketChangePct")
        pre_c_s = f" ({'+' if pre_c >= 0 else ''}{pre_c:.2f}%)" if pre_c is not None else ""
        parts.append(f"時間外/プレ: {pre_s}{pre_c_s}")

    ma_parts = []
    for label, key in (("5DMA", "dma5"), ("20DMA", "dma20"), ("50DMA", "dma50"), ("200DMA", "dma200")):
        if snap.get(key) is not None:
            ma_parts.append(f"{label}={format_price(snap[key], cur)}")
    if snap.get("rsi14") is not None:
        arrow = "↗" if snap.get("rsiRising") else "↘"
        ma_parts.append(f"RSI(14)={snap['rsi14']}{arrow}")
    if snap.get("volumeRatio5d") is not None:
        ma_parts.append(f"出来高5日比={snap['volumeRatio5d']}x")

    knife_map = {
        "FALLING_KNIFE": "🚫 落ちるナイフ警戒（安値更新＋下落モメンタム継続）",
        "STABILIZED": "✅ 下げ止まりサインあり",
        "NEUTRAL": "➖ ナイフ該当なし（通常推移）",
    }
    knife_label = knife_map.get(snap.get("knifeStatus", "NEUTRAL"), "➖ 通常推移")
    sig_text = " / ".join(snap.get("stabilizationSignals") or [])
    knife_line = f"{knife_label}" + (f" [{sig_text}]" if sig_text else "")

    lines = [
        f"- 【yfinance確定データ ({snap.get('yfTicker', '')})】 " + " | ".join(parts),
        f"  - 指標: " + ", ".join(ma_parts),
        f"  - ナイフ判定ヒント: {knife_line}",
    ]
    return "\n".join(lines)


def fetch_fundamental_snapshot(symbol: str, market: str = "") -> dict[str, Any] | None:
    """Fetch ground-truth price, 52w range, PE, margins, and growth for weekly verification."""
    try:
        import yfinance as yf
    except ImportError:
        return None

    yf_ticker = to_yfinance_ticker(symbol, market)
    if not yf_ticker:
        return None

    try:
        tk = yf.Ticker(yf_ticker)
        info = tk.info or {}
        price = _safe_float(info.get("currentPrice") or info.get("regularMarketPrice"))
        if price is None:
            hist = tk.history(period="5d", interval="1d")
            if hist is not None and not hist.empty:
                price = _safe_float(hist["Close"].iloc[-1])
        if price is None:
            return None

        currency = "JPY" if classify_market(symbol, market) == "jp" else str(info.get("currency") or "USD")
        return {
            "yfTicker": yf_ticker,
            "currency": currency,
            "currentPrice": round(price, 2),
            "fiftyTwoWeekHigh": _safe_float(info.get("fiftyTwoWeekHigh")),
            "fiftyTwoWeekLow": _safe_float(info.get("fiftyTwoWeekLow")),
            "forwardPE": _safe_float(info.get("forwardPE")),
            "trailingPE": _safe_float(info.get("trailingPE")),
            "priceToBook": _safe_float(info.get("priceToBook")),
            "grossMargins": _safe_float(info.get("grossMargins")),
            "operatingMargins": _safe_float(info.get("operatingMargins")),
            "revenueGrowth": _safe_float(info.get("revenueGrowth")),
            "earningsGrowth": _safe_float(info.get("earningsGrowth")),
            "marketCap": _safe_float(info.get("marketCap")),
            "sector": str(info.get("sector") or ""),
            "industry": str(info.get("industry") or ""),
        }
    except Exception:
        return None


def format_fundamental_snapshot_text(symbol: str, snap: dict[str, Any] | None) -> str:
    """Format fundamental verification data for the weekly self-critique pass."""
    if not snap:
        return f"- {symbol}: yfinance取得不可（Web検索の一次データで必ず現在値・PER・業績を再検証すること）"
    cur = snap.get("currency", "USD")
    p = format_price(snap["currentPrice"], cur)
    bits = [f"確定現在値={p}"]
    if snap.get("fiftyTwoWeekLow") and snap.get("fiftyTwoWeekHigh"):
        bits.append(
            f"52週レンジ={format_price(snap['fiftyTwoWeekLow'], cur)}〜{format_price(snap['fiftyTwoWeekHigh'], cur)}"
        )
    if snap.get("forwardPE") is not None:
        bits.append(f"予想PER={snap['forwardPE']:.1f}倍")
    if snap.get("trailingPE") is not None:
        bits.append(f"実績PER={snap['trailingPE']:.1f}倍")
    if snap.get("grossMargins") is not None:
        bits.append(f"粗利率={snap['grossMargins']*100:.1f}%")
    if snap.get("operatingMargins") is not None:
        bits.append(f"営業利益率={snap['operatingMargins']*100:.1f}%")
    if snap.get("revenueGrowth") is not None:
        bits.append(f"売上成長率={snap['revenueGrowth']*100:.1f}%")
    if snap.get("sector") or snap.get("industry"):
        bits.append(f"業種={snap.get('sector')}/{snap.get('industry')}")
    return f"- {symbol} ({snap['yfTicker']}): " + " | ".join(bits)
