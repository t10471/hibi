"""JP (TSE/XTKS) and US (NYSE/NASDAQ) market holiday calendar (standard library only).

Used by scheduled stock analysis jobs to skip execution on exchange holidays
without relying on heavy native calendar dependencies.
"""

from __future__ import annotations

import datetime as dt
from functools import lru_cache

from scenario_parser import now_jst

# Optional one-off unscheduled closures (e.g., national day of mourning / system halt).
EXTRA_JP_CLOSED_DATES: dict[dt.date, str] = {}
EXTRA_US_CLOSED_DATES: dict[dt.date, str] = {}


def _nth_weekday(year: int, month: int, weekday: int, n: int) -> dt.date:
    """Return the n-th occurrence (1-indexed) of `weekday` (0=Mon..6=Sun) in month."""
    first = dt.date(year, month, 1)
    offset = (weekday - first.weekday()) % 7
    return first + dt.timedelta(days=offset + (n - 1) * 7)


def _last_weekday(year: int, month: int, weekday: int) -> dt.date:
    """Return the last occurrence of `weekday` (0=Mon..6=Sun) in month."""
    next_month = dt.date(year + (month // 12), (month % 12) + 1, 1)
    last_day = next_month - dt.timedelta(days=1)
    offset = (last_day.weekday() - weekday) % 7
    return last_day - dt.timedelta(days=offset)


def _easter_sunday(year: int) -> dt.date:
    """Gregorian Easter Sunday (Meeus/Jones/Butcher algorithm)."""
    a = year % 19
    b = year // 100
    c = year % 100
    d = b // 4
    e = b % 4
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i = c // 4
    k = c % 4
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    month = (h + l - 7 * m + 114) // 31
    day = ((h + l - 7 * m + 114) % 31) + 1
    return dt.date(year, month, day)


def _vernal_equinox_day(year: int) -> int:
    """Approximate Vernal Equinox Day in Japan (accurate for 1980-2099)."""
    return int(20.8431 + 0.242194 * (year - 1980) - int((year - 1980) / 4))


def _autumnal_equinox_day(year: int) -> int:
    """Approximate Autumnal Equinox Day in Japan (accurate for 1980-2099)."""
    return int(23.2488 + 0.242194 * (year - 1980) - int((year - 1980) / 4))


def _observe_us_fixed_holiday(day: dt.date, *, observe_saturday_prev_year: bool = True) -> dt.date | None:
    """Apply NYSE weekend observation rule (Sat -> Fri, Sun -> Mon)."""
    wd = day.weekday()
    if wd == 5:  # Saturday
        if not observe_saturday_prev_year and day.month == 1 and day.day == 1:
            # Per NYSE Rule 7.2, when Jan 1 falls on Saturday, the preceding Dec 31 is NOT closed.
            return None
        return day - dt.timedelta(days=1)
    if wd == 6:  # Sunday
        return day + dt.timedelta(days=1)
    return day


@lru_cache(maxsize=32)
def jp_holidays_for_year(year: int) -> dict[dt.date, str]:
    """Return Japanese national holidays + TSE year-end/New Year closures for `year`."""
    base: dict[dt.date, str] = {
        dt.date(year, 1, 1): "元日",
        _nth_weekday(year, 1, 0, 2): "成人の日",
        dt.date(year, 2, 11): "建国記念の日",
        dt.date(year, 2, 23): "天皇誕生日",
        dt.date(year, 3, _vernal_equinox_day(year)): "春分の日",
        dt.date(year, 4, 29): "昭和の日",
        dt.date(year, 5, 3): "憲法記念日",
        dt.date(year, 5, 4): "みどりの日",
        dt.date(year, 5, 5): "こどもの日",
        _nth_weekday(year, 7, 0, 3): "海の日",
        dt.date(year, 8, 11): "山の日",
        _nth_weekday(year, 9, 0, 3): "敬老の日",
        dt.date(year, 9, _autumnal_equinox_day(year)): "秋分の日",
        _nth_weekday(year, 10, 0, 2): "スポーツの日",
        dt.date(year, 11, 3): "文化の日",
        dt.date(year, 11, 23): "勤労感謝の日",
    }

    holidays = dict(base)

    # 振替休日 (Substitute Holiday): if a national holiday falls on Sunday,
    # the next non-holiday weekday becomes a holiday.
    for h_date, h_name in sorted(base.items()):
        if h_date.weekday() == 6:  # Sunday
            sub = h_date + dt.timedelta(days=1)
            while sub in holidays:
                sub += dt.timedelta(days=1)
            holidays[sub] = f"振替休日（{h_name}）"

    # 国民の休日 (Citizens' Holiday): a non-Sunday weekday sandwiched between two national holidays.
    sorted_national = sorted(base.keys())
    for idx in range(len(sorted_national) - 1):
        d1, d2 = sorted_national[idx], sorted_national[idx + 1]
        if (d2 - d1).days == 2:
            mid = d1 + dt.timedelta(days=1)
            if mid.weekday() != 6 and mid not in holidays:
                holidays[mid] = "国民の休日"

    # 東証固有の年末年始休場 (12/31, 1/2, 1/3)
    holidays.setdefault(dt.date(year, 1, 2), "年始休場（東証）")
    holidays.setdefault(dt.date(year, 1, 3), "年始休場（東証）")
    holidays.setdefault(dt.date(year, 12, 31), "大晦日休場（東証）")

    return holidays


@lru_cache(maxsize=32)
def us_holidays_for_year(year: int) -> dict[dt.date, str]:
    """Return NYSE/NASDAQ full-day market holidays for `year`."""
    holidays: dict[dt.date, str] = {}

    nyd = _observe_us_fixed_holiday(dt.date(year, 1, 1), observe_saturday_prev_year=False)
    if nyd is not None:
        holidays[nyd] = "New Year's Day"

    holidays[_nth_weekday(year, 1, 0, 3)] = "Martin Luther King, Jr. Day"
    holidays[_nth_weekday(year, 2, 0, 3)] = "Washington's Birthday"
    holidays[_easter_sunday(year) - dt.timedelta(days=2)] = "Good Friday"
    holidays[_last_weekday(year, 5, 0)] = "Memorial Day"

    juneteenth = _observe_us_fixed_holiday(dt.date(year, 6, 19))
    if juneteenth is not None:
        holidays[juneteenth] = "Juneteenth National Independence Day"

    independence = _observe_us_fixed_holiday(dt.date(year, 7, 4))
    if independence is not None:
        holidays[independence] = "Independence Day"

    holidays[_nth_weekday(year, 9, 0, 1)] = "Labor Day"
    holidays[_nth_weekday(year, 11, 3, 4)] = "Thanksgiving Day"

    christmas = _observe_us_fixed_holiday(dt.date(year, 12, 25))
    if christmas is not None:
        holidays[christmas] = "Christmas Day"

    return holidays


def jp_market_holiday_reason(day: dt.date) -> str | None:
    """Return non-empty reason if TSE is closed on `day`, else None."""
    if day in EXTRA_JP_CLOSED_DATES:
        return EXTRA_JP_CLOSED_DATES[day]
    if day.weekday() >= 5:
        return "土日休場"
    return jp_holidays_for_year(day.year).get(day)


def us_market_holiday_reason(day: dt.date) -> str | None:
    """Return non-empty reason if NYSE/NASDAQ is closed on `day`, else None."""
    if day in EXTRA_US_CLOSED_DATES:
        return EXTRA_US_CLOSED_DATES[day]
    if day.weekday() >= 5:
        return "Weekend"
    return us_holidays_for_year(day.year).get(day)


def should_skip_scheduled_run(
    mode: str,
    market_filter: str = "all",
    target_date: dt.date | None = None,
) -> tuple[bool, str]:
    """Decide whether a scheduled job should be skipped due to exchange holidays.

    Note: The US daily job runs at 22:00 JST, which corresponds to 08:00/09:00 ET
    on the exact same calendar date, so JST date matches the US trading date.
    """
    day = target_date or now_jst().date()
    mode_norm = (mode or "daily").strip().lower()
    market_norm = (market_filter or "all").strip().lower()

    if mode_norm == "review":
        return False, ""

    jp_reason = jp_market_holiday_reason(day)
    us_reason = us_market_holiday_reason(day)

    if mode_norm == "daily":
        if market_norm == "jp":
            if jp_reason:
                return True, f"東証休場日 ({day.isoformat()}: {jp_reason})"
            return False, ""
        if market_norm == "us":
            if us_reason:
                return True, f"米国市場休場日 ({day.isoformat()}: {us_reason})"
            return False, ""
        if jp_reason and us_reason:
            return True, f"日米とも休場日 ({day.isoformat()}: JP={jp_reason} / US={us_reason})"
        return False, ""

    if mode_norm == "weekly":
        if jp_reason and us_reason:
            return True, f"日米とも休場日 ({day.isoformat()}: JP={jp_reason} / US={us_reason})"
        return False, ""

    return False, ""
