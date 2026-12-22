"""
Virtual Paper Trading Portfolio Service (Stock_price_analyzer).

Manages a $10,000 demo wallet persisted in MongoDB (`paper_portfolio` and
`paper_trades` collections), with a thread-safe in-memory fallback when MongoDB
is unavailable.

All BUY and SELL orders execute server-side at the latest verified market price
(real-time intraday quote when the US session is active, otherwise last settled
closing price) so client tampering is impossible and live P&L stays accurate.
"""

from __future__ import annotations

from datetime import datetime, timezone
import threading
from typing import Any

from backend import config, predict_service
from backend.database import Database, serialize_doc

DEFAULT_INITIAL_CASH = 10000.0
MIN_SHARE_EPS = 1e-6

_trade_lock = threading.RLock()


class PaperTradeError(ValueError):
    """Raised on invalid trade parameters (insufficient funds, shorting, etc.)."""


def _get_execution_price(symbol: str, force_refresh: bool = False) -> tuple[float, str]:
    """Return `(price, price_source)` using live intraday quote if active else settled close."""
    pred = predict_service.predict_next_close(symbol, force_refresh=force_refresh)
    lq = pred.get("live_quote")
    if lq and lq.get("is_intraday") and lq.get("price") is not None:
        return float(lq["price"]), "live_intraday"
    return float(pred["current_close"]), "settled_close"


def _build_portfolio_response(
    db: Database,
    doc: dict[str, Any],
    storage: str,
    price_overrides: dict[str, tuple[float, str]] | None = None,
) -> dict[str, Any]:
    initial_cash = float(doc.get("initial_cash", DEFAULT_INITIAL_CASH))
    cash_balance = round(float(doc.get("cash_balance", initial_cash)), 2)
    realized_pnl = round(float(doc.get("realized_pnl", 0.0)), 2)
    raw_positions: dict[str, Any] = doc.get("positions") or {}

    enriched_positions: list[dict[str, Any]] = []
    holdings_value = 0.0
    total_cost_basis = 0.0

    for ticker, pos in sorted(raw_positions.items()):
        shares = float(pos.get("shares", 0.0))
        if shares <= MIN_SHARE_EPS:
            continue
        avg_cost = float(pos.get("avg_cost", 0.0))
        if price_overrides and ticker in price_overrides:
            curr_price, price_source = price_overrides[ticker]
        else:
            try:
                curr_price, price_source = _get_execution_price(ticker, force_refresh=False)
            except Exception:
                curr_price, price_source = avg_cost, "avg_cost_fallback"

        market_value = shares * curr_price
        cost_basis = shares * avg_cost
        unrealized = market_value - cost_basis
        unrealized_pct = (unrealized / cost_basis * 100.0) if cost_basis > 0 else 0.0

        holdings_value += market_value
        total_cost_basis += cost_basis

        enriched_positions.append(
            {
                "ticker": ticker,
                "company_name": config.COMPANY_NAMES.get(ticker, ticker),
                "shares": round(shares, 6),
                "avg_cost": round(avg_cost, 4),
                "current_price": round(curr_price, 4),
                "price_source": price_source,
                "cost_basis": round(cost_basis, 2),
                "market_value": round(market_value, 2),
                "unrealized_pnl": round(unrealized, 2),
                "unrealized_pnl_pct": round(unrealized_pct, 2),
                "allocation_pct": 0.0,  # populated below once total_equity is known
            }
        )

    total_equity = cash_balance + holdings_value
    for p in enriched_positions:
        p["allocation_pct"] = (
            round((p["market_value"] / total_equity) * 100.0, 2) if total_equity > 0 else 0.0
        )
    enriched_positions.sort(key=lambda item: item["market_value"], reverse=True)

    unrealized_pnl = round(holdings_value - total_cost_basis, 2)
    total_pnl = round(total_equity - initial_cash, 2)
    total_pnl_pct = round((total_pnl / initial_cash) * 100.0, 2) if initial_cash > 0 else 0.0

    trades = [serialize_doc(t) for t in db.get_paper_trades(limit=50)]
    updated_at = doc.get("updated_at") or datetime.now(timezone.utc)
    if isinstance(updated_at, datetime):
        aware = updated_at if updated_at.tzinfo else updated_at.replace(tzinfo=timezone.utc)
        updated_iso = aware.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    else:
        updated_iso = str(updated_at)

    return {
        "initial_cash": round(initial_cash, 2),
        "cash_balance": cash_balance,
        "holdings_value": round(holdings_value, 2),
        "total_equity": round(total_equity, 2),
        "total_pnl": total_pnl,
        "total_pnl_pct": total_pnl_pct,
        "unrealized_pnl": unrealized_pnl,
        "realized_pnl": realized_pnl,
        "open_positions_count": len(enriched_positions),
        "positions": enriched_positions,
        "recent_trades": trades,
        "database": db.status(),
        "storage": storage,
        "updated_at": updated_iso,
    }


def get_portfolio_snapshot(db: Database) -> dict[str, Any]:
    """Load the paper wallet and value all open positions at current market prices."""
    with _trade_lock:
        doc, storage = db.get_or_create_portfolio(DEFAULT_INITIAL_CASH)
    return _build_portfolio_response(db, doc, storage)


def execute_paper_trade(
    db: Database,
    *,
    ticker: str,
    side: str,
    shares: float | None = None,
    amount_usd: float | None = None,
    note: str | None = None,
) -> dict[str, Any]:
    """
    Execute a simulated BUY or SELL order at the current verified market price.

    Accepts either `shares` or `amount_usd` (not both empty). Returns
    `{"trade": ..., "portfolio": ...}`.
    """
    symbol = predict_service.normalize_ticker(ticker)
    action = (side or "").strip().upper()
    if action not in {"BUY", "SELL"}:
        raise PaperTradeError("Trade side must be 'BUY' or 'SELL'.")

    if shares is None and amount_usd is None:
        raise PaperTradeError("Provide either 'shares' or 'amount_usd'.")
    if shares is not None and shares <= 0:
        raise PaperTradeError("Shares must be greater than 0.")
    if amount_usd is not None and amount_usd <= 0:
        raise PaperTradeError("Dollar amount must be greater than 0.")

    exec_price, price_source = _get_execution_price(symbol, force_refresh=False)
    if exec_price <= 0:
        raise PaperTradeError(f"Invalid execution price for {symbol}.")

    with _trade_lock:
        doc, _ = db.get_or_create_portfolio(DEFAULT_INITIAL_CASH)
        cash = float(doc.get("cash_balance", DEFAULT_INITIAL_CASH))
        realized_total = float(doc.get("realized_pnl", 0.0))
        positions: dict[str, dict[str, Any]] = {
            k: dict(v) for k, v in (doc.get("positions") or {}).items()
        }

        qty = float(shares) if shares is not None else float(amount_usd) / exec_price
        if qty <= MIN_SHARE_EPS:
            raise PaperTradeError("Computed order quantity is too small.")

        trade_realized_pnl: float | None = None
        trade_realized_pct: float | None = None

        if action == "BUY":
            order_cost = qty * exec_price
            # Allow tiny floating-point rounding tolerance when investing 100% of remaining cash
            if order_cost > cash + 0.01:
                raise PaperTradeError(
                    f"Insufficient cash balance (${cash:,.2f} available, order requires ${order_cost:,.2f})."
                )
            if order_cost > cash:
                order_cost = cash
                qty = cash / exec_price

            existing = positions.get(symbol)
            if existing and float(existing.get("shares", 0.0)) > MIN_SHARE_EPS:
                old_shares = float(existing["shares"])
                old_avg = float(existing["avg_cost"])
                new_shares = old_shares + qty
                new_avg = ((old_shares * old_avg) + (qty * exec_price)) / new_shares
            else:
                new_shares = qty
                new_avg = exec_price

            positions[symbol] = {
                "ticker": symbol,
                "shares": round(new_shares, 6),
                "avg_cost": round(new_avg, 4),
            }
            cash = max(0.0, cash - order_cost)
            total_value = order_cost
        else:
            existing = positions.get(symbol)
            owned = float(existing.get("shares", 0.0)) if existing else 0.0
            if owned <= MIN_SHARE_EPS:
                raise PaperTradeError(f"You do not hold any shares of {symbol} to sell.")
            # If user attempts to sell slightly over due to rounding (e.g. Max button), clamp cleanly
            if qty > owned + 1e-4:
                raise PaperTradeError(
                    f"Cannot sell {qty:.4f} shares of {symbol}; only {owned:.4f} shares held."
                )
            if qty > owned:
                qty = owned

            avg_cost = float(existing["avg_cost"])
            proceeds = qty * exec_price
            cost_sold = qty * avg_cost
            trade_realized_pnl = round(proceeds - cost_sold, 2)
            trade_realized_pct = round((trade_realized_pnl / cost_sold) * 100.0, 2) if cost_sold > 0 else 0.0

            remaining = owned - qty
            if remaining <= MIN_SHARE_EPS:
                positions.pop(symbol, None)
            else:
                positions[symbol] = {
                    "ticker": symbol,
                    "shares": round(remaining, 6),
                    "avg_cost": round(avg_cost, 4),
                }

            cash += proceeds
            realized_total += trade_realized_pnl
            total_value = proceeds

        updated_doc = {
            "_id": "default",
            "initial_cash": float(doc.get("initial_cash", DEFAULT_INITIAL_CASH)),
            "cash_balance": round(cash, 2),
            "realized_pnl": round(realized_total, 2),
            "positions": positions,
            "created_at": doc.get("created_at") or datetime.now(timezone.utc),
            "updated_at": datetime.now(timezone.utc),
        }
        storage = db.save_portfolio(updated_doc)

        trade_doc, _ = db.record_paper_trade(
            {
                "ticker": symbol,
                "side": action,
                "shares": round(qty, 6),
                "price": round(exec_price, 4),
                "total_value": round(total_value, 2),
                "realized_pnl": trade_realized_pnl,
                "realized_pnl_pct": trade_realized_pct,
                "price_source": price_source,
                "note": (note or "").strip()[:160] or None,
                "executed_at": datetime.now(timezone.utc),
            }
        )

    portfolio = _build_portfolio_response(
        db, updated_doc, storage, price_overrides={symbol: (exec_price, price_source)}
    )
    return {
        "trade": serialize_doc(trade_doc),
        "portfolio": portfolio,
    }


def reset_paper_portfolio(db: Database, initial_cash: float = DEFAULT_INITIAL_CASH) -> dict[str, Any]:
    """Reset the demo wallet back to $10,000 cash and clear positions + trade history."""
    with _trade_lock:
        doc, storage = db.reset_portfolio(initial_cash=float(initial_cash))
    return _build_portfolio_response(db, doc, storage)
