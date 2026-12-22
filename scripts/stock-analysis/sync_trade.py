#!/usr/bin/env python3
"""Helper CLI for Antigravity to record executed trades into Firestore `stock_trades`
and automatically recompute `holdingQuantity` and `averageCost` on `stock_scenarios`.

Usage:
  .venv/bin/python sync_trade.py --date 2026-12-21 --symbol 8766 --qty 100 --price 571 --market TYO --note "第2回"
"""

from __future__ import annotations

import argparse
import datetime as dt
import sys
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parents[1]
FUNCTIONS_STOCK_DIR = REPO_ROOT / "functions-stock"
for p in (str(SCRIPT_DIR), str(FUNCTIONS_STOCK_DIR)):
    if p not in sys.path:
        sys.path.insert(0, p)

from market_data import classify_market  # noqa: E402
from scenario_parser import normalize_symbol_key  # noqa: E402
from youtube_local_sync import init_firestore_local  # noqa: E402


def recompute_holding_from_trades(db: Any, symbol: str) -> dict[str, Any] | None:
    """Recompute net holding quantity & weighted average buy cost for a symbol from `stock_trades`."""
    sym_key = normalize_symbol_key(symbol)
    trades = []
    for doc in db.collection("stock_trades").stream():
        d = doc.to_dict() or {}
        if normalize_symbol_key(str(d.get("symbol", ""))) == sym_key:
            trades.append(d)
    if not trades:
        return None

    trades.sort(key=lambda x: (str(x.get("tradeDate") or ""), str(x.get("createdAt") or "")))
    net_qty = 0.0
    total_cost = 0.0
    currency = "USD"
    for t in trades:
        currency = str(t.get("currency") or currency).upper()
        qty = float(t.get("quantity") or 0.0)
        price = float(t.get("unitPrice") or 0.0)
        side = str(t.get("side") or "BUY").upper()
        if side == "SELL":
            if net_qty > 0:
                avg = total_cost / net_qty
                sell_q = min(qty, net_qty)
                net_qty -= sell_q
                total_cost -= avg * sell_q
        else:
            net_qty += qty
            total_cost += qty * price

    avg_cost = (total_cost / net_qty) if net_qty > 0 else 0.0
    qty_str = f"{int(net_qty)}株" if abs(net_qty - round(net_qty)) < 1e-6 else f"{net_qty:g}株"
    avg_str = f"{avg_cost:,.2f}円" if currency == "JPY" else f"${avg_cost:,.4f}"

    # Sync back to matching stock_scenarios doc
    for doc in db.collection("stock_scenarios").stream():
        d = doc.to_dict() or {}
        if normalize_symbol_key(str(d.get("symbol", ""))) == sym_key:
            patch: dict[str, Any] = {
                "holdingQuantity": qty_str if net_qty > 0 else "",
                "averageCost": avg_str if net_qty > 0 else "",
            }
            if net_qty > 0 and str(d.get("status") or "").upper() != "ARCHIVED":
                patch["status"] = "HOLDING"
            doc.reference.update(patch)
            return {"symbol": sym_key, "holdingQuantity": qty_str, "averageCost": avg_str, "trades": len(trades)}
    return {"symbol": sym_key, "holdingQuantity": qty_str, "averageCost": avg_str, "trades": len(trades)}


def main() -> int:
    parser = argparse.ArgumentParser(description="Record a trade into stock_trades and sync scenario holdings.")
    parser.add_argument("--date", required=True, help="Trade date YYYY-MM-DD")
    parser.add_argument("--symbol", required=True, help="Ticker symbol (e.g. VRT, 8766)")
    parser.add_argument("--market", default="", help="Market (NASDAQ, NYSE, TYO)")
    parser.add_argument("--name", default="", help="Company name (auto-filled from scenario if omitted)")
    parser.add_argument("--side", choices=["BUY", "SELL"], default="BUY")
    parser.add_argument("--qty", type=float, required=True, help="Executed quantity")
    parser.add_argument("--price", type=float, required=True, help="Executed unit price")
    parser.add_argument("--broker", default="", help="Broker name (optional)")
    parser.add_argument("--note", default="", help="Note (optional)")
    parser.add_argument("--no-sync-holding", action="store_true", help="Do not overwrite scenario holdingQuantity/averageCost")
    args = parser.parse_args()

    db = init_firestore_local()
    sym_u = normalize_symbol_key(args.symbol)
    market = args.market.upper().strip()
    name = args.name.strip()

    # Fill market/name from stock_scenarios if omitted
    for doc in db.collection("stock_scenarios").stream():
        d = doc.to_dict() or {}
        if normalize_symbol_key(str(d.get("symbol", ""))) == sym_u:
            if not market:
                market = str(d.get("market") or "").upper()
            if not name:
                name = str(d.get("name") or "")
            break

    is_jp = classify_market(sym_u, market) == "jp"
    currency = "JPY" if is_jp else "USD"
    total_amount = round(args.qty * args.price, 2)
    utc_now = dt.datetime.now(dt.timezone.utc).isoformat()

    payload = {
        "tradeDate": args.date.strip(),
        "symbol": sym_u,
        "market": market or ("TYO" if is_jp else "NASDAQ"),
        "name": name or sym_u,
        "side": args.side,
        "quantity": args.qty,
        "unitPrice": args.price,
        "currency": currency,
        "totalAmount": total_amount,
        "broker": args.broker.strip(),
        "note": args.note.strip(),
        "createdAt": utc_now,
    }
    db.collection("stock_trades").add(payload)
    print(f"[OK] Added stock_trade: {args.date} {sym_u} {args.side} {args.qty} x {args.price} ({currency}) = {total_amount}")

    if not args.no_sync_holding:
        synced = recompute_holding_from_trades(db, sym_u)
        print(f"[OK] Synced holding: {synced}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
