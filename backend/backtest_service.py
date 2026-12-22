"""
Strategy Backtesting Engine (Stock_price_analyzer).

Simulates following the AI Trading Agent's Buy / Hold / Sell rules over the past
N trading days (default 60) starting from a configurable virtual capital (default
$10,000) and compares the resulting equity curve against a passive Buy-and-Hold
benchmark.

Strict zero-look-ahead design:
- On day t, only OHLCV features and rolling 20-day volatility up through day t
  are fed into the trained Phase 3 model, Phase 4 risk engine, and Phase 5
  trading-signal rules.
- Historical Finnhub news archives are not available for arbitrary past dates,
  so historical news sentiment is held neutral (0.0) and disclosed transparently.
- Long-only cash/equity switching:
    * BUY  when in cash -> allocate 100% of cash into shares at close_t
    * SELL when long    -> liquidate 100% of shares into cash at close_t
    * HOLD              -> maintain current position
"""

from __future__ import annotations

import logging
import math
import threading
import time
from typing import Any

import pandas as pd
import requests

from backend import agent_rules, config, predict_service, risk_service

logger = logging.getLogger(__name__)

BACKTEST_CACHE_TTL_SECONDS = 300
WARMUP_EXTRA_ROWS = 35  # MA_10 (10) + rolling 20-day volatility + safety margin

# {(ticker, range_key): (cached_epoch, df, data_source, warning)}
_backtest_price_cache: dict[tuple[str, str], tuple[float, pd.DataFrame, str, str | None]] = {}
_backtest_lock = threading.Lock()


def _fetch_extended_yahoo_history(symbol: str, range_key: str, timeout_s: float) -> pd.DataFrame:
    """Fetch extended daily OHLCV (6mo / 1y) from Yahoo Finance's v8 chart endpoint."""
    last_err: Exception | None = None
    for template in predict_service.YAHOO_CHART_URLS:
        try:
            resp = requests.get(
                template.format(symbol=symbol),
                params={"range": range_key, "interval": "1d"},
                headers=predict_service.YAHOO_HEADERS,
                timeout=timeout_s,
            )
            resp.raise_for_status()
            payload = resp.json()
            results = (payload.get("chart") or {}).get("result") or []
            if not results:
                raise predict_service.PriceDataUnavailableError(
                    f"Yahoo chart API returned no data for {symbol}"
                )
            res = results[0]
            meta = res.get("meta") or {}
            timestamps = res.get("timestamp") or []
            quote = ((res.get("indicators") or {}).get("quote") or [{}])[0]
            adj_list = ((res.get("indicators") or {}).get("adjclose") or [{}])[0].get("adjclose")
            tz_name = meta.get("exchangeTimezoneName") or "America/New_York"

            idx = pd.to_datetime(timestamps, unit="s", utc=True).tz_convert(tz_name)
            df = pd.DataFrame(
                {
                    "Open": quote.get("open"),
                    "High": quote.get("high"),
                    "Low": quote.get("low"),
                    "Close": quote.get("close"),
                    "Volume": quote.get("volume"),
                },
                index=idx,
            )
            if adj_list is not None and len(adj_list) == len(df):
                adj = pd.Series(adj_list, index=idx, dtype="float64")
                ratio = (adj / df["Close"]).where(df["Close"].notna() & (df["Close"] != 0), 1.0)
                ratio = ratio.fillna(1.0)
                for col in ("Open", "High", "Low", "Close"):
                    df[col] = df[col] * ratio

            if df.dropna().empty:
                raise predict_service.PriceDataUnavailableError(
                    f"Yahoo chart API returned empty bars for {symbol}"
                )
            clean_df, _ = predict_service._normalize_yf_history(df)
            return clean_df
        except Exception as exc:
            last_err = exc
    raise predict_service.PriceDataUnavailableError(
        f"Extended Yahoo chart fetch failed for {symbol}: {last_err}"
    )


def _get_backtest_history(
    symbol: str, days: int, force_refresh: bool = False
) -> tuple[pd.DataFrame, str, str | None]:
    """Return enough settled daily bars to run a `days`-session backtest with warm-up."""
    range_key = "1y" if days > 80 else "6mo"
    cache_key = (symbol, range_key)
    needed = days + WARMUP_EXTRA_ROWS

    with _backtest_lock:
        hit = _backtest_price_cache.get(cache_key)
        if hit and not force_refresh and (time.time() - hit[0]) < BACKTEST_CACHE_TTL_SECONDS:
            _, df, source, warning = hit
            return df.copy(), source, warning

    warning: str | None = None
    try:
        df = _fetch_extended_yahoo_history(
            symbol, range_key=range_key, timeout_s=min(8.0, float(config.LIVE_PRICE_TIMEOUT_SECONDS))
        )
        if len(df) < days + 15:
            raise predict_service.PriceDataUnavailableError(
                f"Insufficient live bars ({len(df)}) for {days}-day backtest on {symbol}"
            )
        source = "live_yfinance"
    except Exception as exc:
        logger.warning("Extended live fetch failed for %s (%s); falling back to CSV.", symbol, exc)
        df = predict_service._load_csv_history(symbol, rows=max(needed + 20, 160))
        source = "cached_csv"
        warning = (
            f"Live extended history unavailable ({exc}). Simulated on offline snapshot "
            f"data/all_prices.csv ending {df['Date'].iloc[-1]}."
        )

    with _backtest_lock:
        _backtest_price_cache[cache_key] = (time.time(), df.copy(), source, warning)
    return df, source, warning


def _max_drawdown_pct(equities: list[float]) -> float:
    """Largest peak-to-trough percentage decline (returned as a non-positive % or 0.0)."""
    if not equities:
        return 0.0
    peak = equities[0]
    worst = 0.0
    for eq in equities:
        if eq > peak:
            peak = eq
        if peak > 0:
            dd = ((eq - peak) / peak) * 100.0
            if dd < worst:
                worst = dd
    return round(worst, 2)


def _annualized_sharpe(equities: list[float]) -> float:
    """Annualized Sharpe ratio (rf = 0) from daily equity values."""
    if len(equities) < 3:
        return 0.0
    rets = []
    for i in range(1, len(equities)):
        prev = equities[i - 1]
        if prev > 0:
            rets.append((equities[i] - prev) / prev)
    if len(rets) < 2:
        return 0.0
    mean_r = sum(rets) / len(rets)
    variance = sum((r - mean_r) ** 2 for r in rets) / (len(rets) - 1)
    std_r = math.sqrt(variance)
    if std_r <= 1e-12:
        return 0.0
    return round((mean_r / std_r) * math.sqrt(252.0), 2)


def run_strategy_backtest(
    ticker: str,
    days: int = 60,
    initial_capital: float = 10000.0,
    force_refresh: bool = False,
) -> dict[str, Any]:
    """
    Backtest the AI Trading Agent vs Buy-and-Hold over the past `days` trading sessions.
    """
    symbol = predict_service.normalize_ticker(ticker)
    days = max(15, min(180, int(days)))
    initial_capital = max(100.0, float(initial_capital))

    model = predict_service.get_model(symbol)
    metrics = predict_service.get_ticker_metrics(symbol)
    feature_cols = predict_service.get_feature_columns()

    raw_df, data_source, data_warning = _get_backtest_history(
        symbol, days=days, force_refresh=force_refresh
    )
    feats = predict_service.build_features(raw_df)
    valid = feats.dropna(subset=feature_cols).reset_index(drop=True)
    if len(valid) < 10:
        raise predict_service.PriceDataUnavailableError(
            f"Not enough complete trading days ({len(valid)}) to backtest {symbol}"
        )

    # We want `actual_days` transitions -> `actual_days + 1` valid rows
    window_len = min(len(valid), days + 1)
    start_idx = len(valid) - window_len
    window = valid.iloc[start_idx:].reset_index(drop=True)
    actual_days = len(window) - 1

    # Batch-predict all rows in the window once for speed (zero look-ahead: row i only uses row i features)
    X_window = window[feature_cols].astype(float)
    predicted_closes = [float(v) for v in model.predict(X_window)]

    # Pre-extract daily returns array aligned to `valid` for rolling 20-day volatility lookback
    all_returns = valid["Daily_Return"].tolist()

    first_close = float(window["Close"].iloc[0])
    cash = initial_capital
    shares = 0.0
    entry_price: float | None = None
    entry_cost: float | None = None

    equity_curve: list[dict[str, Any]] = []
    trades: list[dict[str, Any]] = []
    signal_counts = {"Buy": 0, "Hold": 0, "Sell": 0}
    days_long = 0
    completed_round_trips = 0
    winning_round_trips = 0

    for i in range(len(window)):
        row = window.iloc[i]
        date_str = str(row["Date"])
        close_price = float(row["Close"])

        # Mark-to-market at day i close BEFORE evaluating end-of-day signal
        agent_equity = cash + shares * close_price
        buy_hold_equity = initial_capital * (close_price / first_close) if first_close else initial_capital

        signal_label = "Hold"
        trade_action: str | None = None
        pred_change_pct = 0.0
        risk_level = "Medium"

        # Evaluate trading decision on days 0 .. len(window)-2 (day `len-1` is the final mark-to-market day)
        if i < len(window) - 1:
            pred_close = predicted_closes[i]
            pred_change_pct = ((pred_close - close_price) / close_price) * 100.0 if close_price else 0.0

            global_idx = start_idx + i
            ret_start = max(0, global_idx - config.RISK_RETURN_WINDOW + 1)
            rolling_rets = [
                float(r)
                for r in all_returns[ret_start : global_idx + 1]
                if r is not None and math.isfinite(float(r))
            ]
            risk = risk_service.calculate_risk_profile(
                daily_returns=rolling_rets,
                sentiment_score=0.0,
                sentiment_dispersion=0.0,
                predicted_change_pct=pred_change_pct,
                news_status="ok",
            )
            risk_level = risk["risk_level"]
            sig = agent_rules.generate_trading_signal(
                predicted_change_pct=pred_change_pct,
                sentiment_score=0.0,
                risk_level=risk_level,
                news_status="ok",
            )
            signal_label = sig["signal"]
            signal_counts[signal_label] = signal_counts.get(signal_label, 0) + 1

            # Execute at day i close
            if signal_label == "Buy" and shares == 0.0 and close_price > 0:
                shares = cash / close_price
                entry_price = close_price
                entry_cost = cash
                trade_value = cash
                cash = 0.0
                trade_action = "BUY"
                trades.append(
                    {
                        "date": date_str,
                        "action": "BUY",
                        "price": round(close_price, 4),
                        "shares": round(shares, 6),
                        "value": round(trade_value, 2),
                        "signal": signal_label,
                        "predicted_change_pct": round(pred_change_pct, 2),
                        "risk_level": risk_level,
                        "pnl": None,
                        "pnl_pct": None,
                    }
                )
            elif signal_label == "Sell" and shares > 0.0:
                proceeds = shares * close_price
                pnl = proceeds - (entry_cost or proceeds)
                pnl_pct = (pnl / entry_cost * 100.0) if entry_cost else 0.0
                sold_shares = shares
                cash = proceeds
                shares = 0.0
                entry_price = None
                entry_cost = None
                trade_action = "SELL"
                completed_round_trips += 1
                if pnl > 0:
                    winning_round_trips += 1
                trades.append(
                    {
                        "date": date_str,
                        "action": "SELL",
                        "price": round(close_price, 4),
                        "shares": round(sold_shares, 6),
                        "value": round(proceeds, 2),
                        "signal": signal_label,
                        "predicted_change_pct": round(pred_change_pct, 2),
                        "risk_level": risk_level,
                        "pnl": round(pnl, 2),
                        "pnl_pct": round(pnl_pct, 2),
                    }
                )

            if shares > 0.0:
                days_long += 1

        position = "LONG" if shares > 0.0 else "CASH"
        equity_curve.append(
            {
                "date": date_str,
                "close": round(close_price, 4),
                "agent_equity": round(agent_equity, 2),
                "buy_hold_equity": round(buy_hold_equity, 2),
                "agent_return_pct": round(((agent_equity - initial_capital) / initial_capital) * 100.0, 2),
                "buy_hold_return_pct": round(
                    ((buy_hold_equity - initial_capital) / initial_capital) * 100.0, 2
                ),
                "signal": signal_label,
                "position": position,
                "trade_action": trade_action,
            }
        )

    agent_equities = [pt["agent_equity"] for pt in equity_curve]
    bh_equities = [pt["buy_hold_equity"] for pt in equity_curve]
    agent_final = agent_equities[-1]
    bh_final = bh_equities[-1]
    agent_pnl = round(agent_final - initial_capital, 2)
    bh_pnl = round(bh_final - initial_capital, 2)
    agent_ret_pct = round((agent_pnl / initial_capital) * 100.0, 2)
    bh_ret_pct = round((bh_pnl / initial_capital) * 100.0, 2)
    alpha_pct = round(agent_ret_pct - bh_ret_pct, 2)

    # Include open mark-to-market position in win-rate only if there were no closed round-trips
    eval_trips = completed_round_trips
    eval_wins = winning_round_trips
    if eval_trips == 0 and shares > 0.0 and entry_price is not None:
        eval_trips = 1
        eval_wins = 1 if float(window["Close"].iloc[-1]) > entry_price else 0
    win_rate_pct = round((eval_wins / eval_trips) * 100.0, 1) if eval_trips > 0 else None

    time_in_market_pct = round((days_long / actual_days) * 100.0, 1) if actual_days > 0 else 0.0

    return {
        "ticker": symbol,
        "company_name": config.COMPANY_NAMES.get(symbol, symbol),
        "model_name": metrics.get("best_model", "Unknown"),
        "data_source": data_source,
        "data_warning": data_warning,
        "days_requested": days,
        "trading_days": actual_days,
        "start_date": equity_curve[0]["date"],
        "end_date": equity_curve[-1]["date"],
        "initial_capital": round(initial_capital, 2),
        "agent_final_equity": round(agent_final, 2),
        "agent_pnl": agent_pnl,
        "agent_return_pct": agent_ret_pct,
        "buy_hold_final_equity": round(bh_final, 2),
        "buy_hold_pnl": bh_pnl,
        "buy_hold_return_pct": bh_ret_pct,
        "alpha_pct": alpha_pct,
        "agent_max_drawdown_pct": _max_drawdown_pct(agent_equities),
        "buy_hold_max_drawdown_pct": _max_drawdown_pct(bh_equities),
        "agent_sharpe": _annualized_sharpe(agent_equities),
        "buy_hold_sharpe": _annualized_sharpe(bh_equities),
        "total_trades": len(trades),
        "completed_round_trips": completed_round_trips,
        "win_rate_pct": win_rate_pct,
        "time_in_market_pct": time_in_market_pct,
        "current_position": equity_curve[-1]["position"],
        "signal_counts": signal_counts,
        "equity_curve": equity_curve,
        "trades": list(reversed(trades)),  # newest first for the trade log table
        "methodology_note": (
            "Zero-look-ahead daily close simulation using the trained price model, rolling 20-day "
            "volatility risk, and Buy/Hold/Sell rules (long-only cash/equity switching, zero "
            "commissions). Historical news sentiment is held neutral (0.0) because past Finnhub "
            "news windows are not archived retroactively."
        ),
    }
