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


def _sma_series(values: list[float], period: int) -> list[float | None]:
    n = len(values)
    out: list[float | None] = [None] * n
    if n < period:
        return out
    running = sum(values[:period])
    out[period - 1] = running / period
    for i in range(period, n):
        running += values[i] - values[i - period]
        out[i] = running / period
    return out


def _ema_series(values: list[float], period: int) -> list[float | None]:
    n = len(values)
    out: list[float | None] = [None] * n
    if n < period:
        return out
    k = 2.0 / (period + 1)
    ema = sum(values[:period]) / period
    out[period - 1] = ema
    for i in range(period, n):
        ema = values[i] * k + ema * (1.0 - k)
        out[i] = ema
    return out


def detect_technical_signals(rows: list[dict[str, float]]) -> list[dict[str, str]]:
    """Deterministically detect GC/DC, Sakata 5 patterns, BB, MACD, VCP, OBV, Fibonacci, and Double Bottom/Top."""
    signals: list[dict[str, str]] = []
    seen: set[str] = set()

    def _add(name: str, kind: str, category: str) -> None:
        if name not in seen:
            seen.add(name)
            signals.append({"name": name, "kind": kind, "category": category})

    n = len(rows)
    if n < 3:
        return signals

    closes = [r["close"] for r in rows]
    opens = [r["open"] for r in rows]
    highs = [r["high"] for r in rows]
    lows = [r["low"] for r in rows]
    vols = [r["volume"] for r in rows]

    # --- 1. Moving Average Crosses (Golden Cross / Dead Cross / Perfect Order) ---
    sma5 = _sma_series(closes, 5)
    sma20 = _sma_series(closes, 20)
    sma25 = _sma_series(closes, 25)
    sma50 = _sma_series(closes, 50)
    sma200 = _sma_series(closes, 200)

    def _check_cross(fast: list[float | None], slow: list[float | None], label: str, lookback: int = 3) -> None:
        for offset in range(1, min(lookback + 1, n)):
            idx = n - offset
            prev_idx = idx - 1
            if prev_idx < 0:
                break
            f_cur, s_cur = fast[idx], slow[idx]
            f_prev, s_prev = fast[prev_idx], slow[prev_idx]
            if None in (f_cur, s_cur, f_prev, s_prev):
                continue
            if f_prev <= s_prev and f_cur > s_cur:
                _add(f"ゴールデンクロス({label})", "BULL", "MA")
                return
            if f_prev >= s_prev and f_cur < s_cur:
                _add(f"デッドクロス({label})", "BEAR", "MA")
                return

    _check_cross(sma5, sma25, "5/25日", lookback=3)
    _check_cross(sma50, sma200, "50/200日", lookback=5)

    if None not in (sma5[-1], sma20[-1], sma50[-1]):
        if sma5[-1] > sma20[-1] > sma50[-1] and closes[-1] > sma5[-1]:
            _add("パーフェクトオーダー(上昇)", "BULL", "MA")
        elif sma5[-1] < sma20[-1] < sma50[-1] and closes[-1] < sma5[-1]:
            _add("パーフェクトオーダー(下降)", "BEAR", "MA")

    # --- 2. Sakata Five Methods (酒田五法) ---
    r0, r1, r2 = rows[-1], rows[-2], rows[-3]
    b0 = abs(r0["close"] - r0["open"])
    b1 = abs(r1["close"] - r1["open"])
    b2 = abs(r2["close"] - r2["open"])
    rng0 = max(r0["high"] - r0["low"], 1e-9)
    rng1 = max(r1["high"] - r1["low"], 1e-9)
    rng2 = max(r2["high"] - r2["low"], 1e-9)

    bull0, bull1, bull2 = r0["close"] > r0["open"], r1["close"] > r1["open"], r2["close"] > r2["open"]
    bear0, bear1, bear2 = r0["close"] < r0["open"], r1["close"] < r1["open"], r2["close"] < r2["open"]

    # 赤三兵 / 黒三兵（三羽烏）
    if bull0 and bull1 and bull2 and r0["close"] > r1["close"] > r2["close"] and r0["low"] >= r1["low"] >= r2["low"]:
        _add("赤三兵(酒田)", "BULL", "SAKATA")
    if bear0 and bear1 and bear2 and r0["close"] < r1["close"] < r2["close"] and r0["high"] <= r1["high"] <= r2["high"]:
        _add("黒三兵/三羽烏(酒田)", "BEAR", "SAKATA")

    # 三川明けの明星 / 三川宵の明星
    mid_small = (b1 / rng1) <= 0.35 and (b1 < b2 * 0.5)
    if bear2 and (b2 / rng2 >= 0.45) and mid_small and bull0 and (b0 / rng0 >= 0.45) and r0["close"] >= (r2["open"] + r2["close"]) / 2.0:
        _add("三川明けの明星(酒田)", "BULL", "SAKATA")
    if bull2 and (b2 / rng2 >= 0.45) and mid_small and bear0 and (b0 / rng0 >= 0.45) and r0["close"] <= (r2["open"] + r2["close"]) / 2.0:
        _add("三川宵の明星(酒田)", "BEAR", "SAKATA")

    # 三空叩き込み / 三空踏み上げ (3 consecutive gaps)
    if n >= 4:
        r3 = rows[-4]
        if r2["high"] < r3["low"] and r1["high"] < r2["low"] and r0["high"] < r1["low"]:
            _add("三空叩き込み(酒田・反発警戒)", "BULL", "SAKATA")
        if r2["low"] > r3["high"] and r1["low"] > r2["high"] and r0["low"] > r1["high"]:
            _add("三空踏み上げ(酒田・過熱警戒)", "BEAR", "SAKATA")

    # 包み足 (Engulfing) / ハラミ足 (Inside Bar) / ピンバー (下ヒゲ・上ヒゲ)
    if bear1 and bull0 and r0["open"] <= r1["close"] and r0["close"] >= r1["open"] and b0 > b1:
        _add("陽の包み足", "BULL", "SAKATA")
    elif bull1 and bear0 and r0["open"] >= r1["close"] and r0["close"] <= r1["open"] and b0 > b1:
        _add("陰の包み足", "BEAR", "SAKATA")

    if r0["high"] <= r1["high"] and r0["low"] >= r1["low"]:
        _add("ハラミ足(勢い一服)", "NEUTRAL", "SAKATA")

    lower_wick = min(r0["open"], r0["close"]) - r0["low"]
    upper_wick = r0["high"] - max(r0["open"], r0["close"])
    if lower_wick >= b0 * 1.5 and (lower_wick / rng0) >= 0.45:
        _add("長い下ヒゲ(買い支え)", "BULL", "SAKATA")
    elif upper_wick >= b0 * 1.5 and (upper_wick / rng0) >= 0.45:
        _add("長い上ヒゲ(上値重い)", "BEAR", "SAKATA")

    # --- 3. Bollinger Bands (20-day +/-2sigma) ---
    if n >= 21:
        def _bb(end_idx: int) -> tuple[float, float, float]:
            window = closes[end_idx - 19 : end_idx + 1]
            mean = sum(window) / 20.0
            var = sum((x - mean) ** 2 for x in window) / 20.0
            sd = math.sqrt(var)
            return mean - 2.0 * sd, mean, mean + 2.0 * sd

        low_cur, mid_cur, up_cur = _bb(n - 1)
        low_prev, _, up_prev = _bb(n - 2)
        if closes[-2] < low_prev and closes[-1] >= low_cur:
            _add("ボリバン-2σ内復帰", "BULL", "BB")
        elif closes[-1] > up_cur:
            _add("ボリバン+2σ突破(過熱)", "BEAR", "BB")
        # Squeeze check: current bandwidth <= 85% of min over prior 15 days
        if n >= 36 and mid_cur > 0:
            bw_cur = (up_cur - low_cur) / mid_cur
            prev_bws = []
            for idx in range(n - 16, n - 1):
                l_i, m_i, u_i = _bb(idx)
                if m_i > 0:
                    prev_bws.append((u_i - l_i) / m_i)
            if prev_bws and bw_cur <= min(prev_bws) * 1.02 and bw_cur < 0.12:
                _add("ボリバンスクイーズ(エネルギー蓄積)", "NEUTRAL", "BB")

    # --- 4. MACD (12, 26, 9) Cross ---
    if n >= 36:
        ema12 = _ema_series(closes, 12)
        ema26 = _ema_series(closes, 26)
        macd_line = [
            (ema12[i] - ema26[i]) if (ema12[i] is not None and ema26[i] is not None) else None
            for i in range(n)
        ]
        valid_macd = [v for v in macd_line if v is not None]
        if len(valid_macd) >= 11:
            sig_valid = _ema_series(valid_macd, 9)
            if sig_valid[-1] is not None and sig_valid[-2] is not None:
                m_cur, m_prev = valid_macd[-1], valid_macd[-2]
                s_cur, s_prev = sig_valid[-1], sig_valid[-2]
                if m_prev <= s_prev and m_cur > s_cur:
                    _add("MACD買いクロス", "BULL", "MACD")
                elif m_prev >= s_prev and m_cur < s_cur:
                    _add("MACD売りクロス", "BEAR", "MACD")

    # --- 5. VCP (Volatility & Volume Contraction) ---
    if n >= 25:
        rng_5 = sum((highs[i] - lows[i]) / max(closes[i], 1e-9) for i in range(n - 5, n)) / 5.0
        rng_20 = sum((highs[i] - lows[i]) / max(closes[i], 1e-9) for i in range(n - 20, n)) / 20.0
        vol_5 = sum(vols[n - 5 : n]) / 5.0
        vol_20 = sum(vols[n - 20 : n]) / 20.0
        if rng_20 > 0 and vol_20 > 0 and rng_5 <= rng_20 * 0.72 and vol_5 <= vol_20 * 0.78:
            _add("VCP収縮(値幅・出来高減)", "NEUTRAL", "PATTERN")

    # --- 6. Double Bottom / Double Top (W / M pattern in last 50 bars) ---
    if n >= 30:
        win_l = lows[-45:] if n >= 45 else lows
        win_h = highs[-45:] if n >= 45 else highs
        half = len(win_l) // 2
        if half >= 8:
            l1, l2 = min(win_l[:half]), min(win_l[half:])
            mid_peak = max(win_h[half - 3 : half + 4])
            is_db = l1 > 0 and abs(l2 - l1) / l1 <= 0.03 and mid_peak > l1 * 1.05 and closes[-1] > l2 * 1.02
            h1, h2 = max(win_h[:half]), max(win_h[half:])
            mid_trough = min(win_l[half - 3 : half + 4])
            is_dt = h1 > 0 and abs(h2 - h1) / h1 <= 0.03 and mid_trough < h1 * 0.95 and closes[-1] < h2 * 0.98
            # Suppress simultaneous W + M hits (sideways range noise)
            if is_db and not is_dt:
                _add("ダブルボトム形成(W字)", "BULL", "PATTERN")
            elif is_dt and not is_db:
                _add("ダブルトップ警戒(M字)", "BEAR", "PATTERN")

    # --- 7. OBV Bullish Divergence (price near 20d low while OBV rises) ---
    if n >= 22:
        obv = [0.0] * n
        for i in range(1, n):
            if closes[i] > closes[i - 1]:
                obv[i] = obv[i - 1] + vols[i]
            elif closes[i] < closes[i - 1]:
                obv[i] = obv[i - 1] - vols[i]
            else:
                obv[i] = obv[i - 1]
        if closes[-1] <= min(closes[-20:-5]) * 1.01 and obv[-1] > max(obv[-20:-5]):
            _add("OBV強気ダイバージェンス(大口買い集め)", "BULL", "VOLUME")

    # --- 8. Fibonacci Retracement Zones (60-day swing high/low) ---
    if n >= 30:
        swing_h = max(highs[-60:] if n >= 60 else highs)
        swing_l = min(lows[-60:] if n >= 60 else lows)
        if swing_h > swing_l * 1.10:
            retrace = (swing_h - closes[-1]) / (swing_h - swing_l)
            for lvl, lbl in ((0.382, "38.2%"), (0.500, "50.0%"), (0.618, "61.8%")):
                if abs(retrace - lvl) <= 0.025:
                    _add(f"フィボナッチ{lbl}押し圏", "NEUTRAL", "FIBO")
                    break

    return signals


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

    technical_signals = detect_technical_signals(rows)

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
        "technicalSignals": technical_signals,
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
        hist = tk.history(period="1y", interval="1d", auto_adjust=False)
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
    tech_sigs = snap.get("technicalSignals") or []
    if tech_sigs:
        sig_labels = []
        for s in tech_sigs:
            icon = "📈" if s.get("kind") == "BULL" else ("⚠️" if s.get("kind") == "BEAR" else "🔎")
            sig_labels.append(f"{icon}{s.get('name')}")
        lines.append("  - 検出テクニカルサイン: " + " / ".join(sig_labels))
    else:
        lines.append("  - 検出テクニカルサイン: 特段のサインなし")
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

        return_3y_pct: float | None = None
        try:
            hist_3y = tk.history(period="3y", interval="1mo")
            if hist_3y is not None and len(hist_3y) >= 12:
                first_close = _safe_float(hist_3y["Close"].iloc[0])
                if first_close and first_close > 0:
                    return_3y_pct = round(((price / first_close) - 1.0) * 100.0, 1)
        except Exception:
            return_3y_pct = None

        currency = "JPY" if classify_market(symbol, market) == "jp" else str(info.get("currency") or "USD")
        return {
            "yfTicker": yf_ticker,
            "currency": currency,
            "currentPrice": round(price, 2),
            "fiftyTwoWeekHigh": _safe_float(info.get("fiftyTwoWeekHigh")),
            "fiftyTwoWeekLow": _safe_float(info.get("fiftyTwoWeekLow")),
            "return3yPct": return_3y_pct,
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
    if snap.get("return3yPct") is not None:
        r3y = snap["return3yPct"]
        flag = "⚠️大相場済み" if r3y >= 150.0 else ""
        bits.append(f"3年騰落率={r3y:+.1f}%{flag}")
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
