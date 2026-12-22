"""
Phase 5A: Live Next-Day Price Inference Service (Stock_price_analyzer).

Responsibilities
----------------
1. Load `saved_models/model_metrics.json` and each `{TICKER}_model.joblib` once
   (thread-safe in-memory cache). Models are NEVER retrained at runtime.
2. Fetch a short live OHLCV window from Yahoo Finance (`yfinance`) and rebuild the
   locked 9-feature contract with formulas identical to
   `training/01_preprocessing.ipynb`:
       MA_5         = Close.rolling(5).mean()
       MA_10        = Close.rolling(10).mean()
       Daily_Return = Close.pct_change()
       Volatility_5 = Daily_Return.rolling(5).std()
3. If Yahoo Finance fails / returns too few rows, fall back to the offline
   snapshot in `data/all_prices.csv` and flag `data_source = "cached_csv"`.
4. Predict tomorrow's close from the LATEST complete trading day only and return
   chart history + recent daily returns for the risk engine.
"""

from __future__ import annotations

import json
import logging
import math
import threading
import time
import warnings
from datetime import datetime, time as dt_time, timezone
from typing import Any

import joblib
import pandas as pd
import requests

from backend import config

logger = logging.getLogger(__name__)

MIN_ROWS_FOR_FEATURES = 15  # MA_10 needs 10 rows; keep a small safety margin
FALLBACK_CSV_ROWS = 60
US_MARKET_CLOSE = dt_time(16, 15)  # 16:00 ET close + 15 min for Yahoo to settle the bar

_models: dict[str, Any] = {}
_metrics: dict[str, Any] | None = None
_model_lock = threading.RLock()

# {ticker: (cached_epoch_sec, ohlcv_df, data_source, warning, excluded_intraday, live_quote)}
_price_cache: dict[
    str, tuple[float, pd.DataFrame, str, str | None, bool, dict[str, Any] | None]
] = {}
_price_lock = threading.Lock()


class UnsupportedTickerError(ValueError):
    """Raised when a ticker has no trained Phase 3 model."""


class PriceDataUnavailableError(RuntimeError):
    """Raised when neither live nor cached price data is available."""


# ---------------------------------------------------------------------------
# Model / metrics loading
# ---------------------------------------------------------------------------
def normalize_ticker(ticker: str) -> str:
    symbol = (ticker or "").strip().upper()
    if symbol not in config.SUPPORTED_TICKERS:
        raise UnsupportedTickerError(
            f"Unsupported ticker '{ticker}'. Supported: {', '.join(config.SUPPORTED_TICKERS)}"
        )
    return symbol


def load_metrics() -> dict[str, Any]:
    """Load (once) the Phase 3 metrics file containing the locked feature order."""
    global _metrics
    if _metrics is None:
        with _model_lock:
            if _metrics is None:
                with open(config.METRICS_PATH, encoding="utf-8") as fh:
                    _metrics = json.load(fh)
    return _metrics


def get_feature_columns() -> list[str]:
    return list(load_metrics()["feature_columns"])


def get_ticker_metrics(ticker: str) -> dict[str, Any]:
    symbol = normalize_ticker(ticker)
    info = load_metrics()["tickers"].get(symbol)
    if info is None:
        raise UnsupportedTickerError(f"No metrics found for {symbol} in model_metrics.json")
    return info


def get_model(ticker: str) -> Any:
    """Return the cached Phase 3 winning model for `ticker` (loaded once)."""
    symbol = normalize_ticker(ticker)
    if symbol not in _models:
        with _model_lock:
            if symbol not in _models:
                model_file = get_ticker_metrics(symbol)["model_file"]
                with warnings.catch_warnings(record=True) as caught:
                    warnings.simplefilter("always")
                    model = joblib.load(config.SAVED_MODELS_DIR / model_file)
                for w in caught:
                    # LinearRegression pickles are stable across sklearn versions
                    # (predict = X @ coef_ + intercept_); log instead of spamming.
                    logger.info("%s: %s", model_file, str(w.message).split(".")[0])

                # Safety net: if the estimator remembers its training feature names,
                # they must match the locked contract exactly (same names, same order).
                trained_names = getattr(model, "feature_names_in_", None)
                if trained_names is not None and list(trained_names) != get_feature_columns():
                    raise RuntimeError(
                        f"{model_file} was trained on {list(trained_names)}, which does not "
                        f"match model_metrics.json feature_columns {get_feature_columns()}"
                    )
                _models[symbol] = model
    return _models[symbol]


def check_models() -> dict[str, bool]:
    """Try loading every model; returns {ticker: loadable}."""
    status: dict[str, bool] = {}
    for symbol in config.SUPPORTED_TICKERS:
        try:
            get_model(symbol)
            status[symbol] = True
        except Exception as exc:  # pragma: no cover - reported via /api/health
            logger.error("Model for %s failed to load: %s", symbol, exc)
            status[symbol] = False
    return status


# ---------------------------------------------------------------------------
# Price data (live yfinance with offline CSV fallback)
# ---------------------------------------------------------------------------
def _normalize_yf_history(raw: pd.DataFrame) -> tuple[pd.DataFrame, bool]:
    """
    Convert a `yf.Ticker().history()` frame into Date/Open/High/Low/Close/Volume.

    Drops today's bar while the US session is still open: training used only
    completed daily candles, so a half-day Volume/Close would break parity.
    Returns (frame, excluded_intraday_bar).
    """
    df = raw.copy()
    excluded = False
    idx = df.index
    if isinstance(idx, pd.DatetimeIndex) and len(df) > 0:
        tz = idx.tz or "America/New_York"
        now_market = pd.Timestamp.now(tz=tz)
        last_bar = idx[-1]
        last_bar_date = (last_bar.tz_convert(tz) if last_bar.tzinfo else last_bar).date()
        if last_bar_date == now_market.date() and now_market.time() < US_MARKET_CLOSE:
            df = df.iloc[:-1]
            excluded = True
        if df.index.tz is not None:
            df.index = df.index.tz_localize(None)

    df.index.name = "Date"
    df = df.reset_index()
    df["Date"] = pd.to_datetime(df["Date"]).dt.strftime("%Y-%m-%d")
    df = df[["Date", "Open", "High", "Low", "Close", "Volume"]]
    df = df.dropna(subset=["Open", "High", "Low", "Close", "Volume"])
    df = df.drop_duplicates(subset=["Date"], keep="last").sort_values("Date")
    return df.reset_index(drop=True), excluded


YAHOO_CHART_URLS = (
    "https://query1.finance.yahoo.com/v8/finance/chart/{symbol}",
    "https://query2.finance.yahoo.com/v8/finance/chart/{symbol}",
)
YAHOO_HEADERS = {"User-Agent": "Mozilla/5.0"}


def _determine_market_state(meta: dict[str, Any], now_epoch: float | None = None) -> str:
    """Classify US market state ('REGULAR', 'PRE', 'POST', 'CLOSED') from Yahoo trading periods."""
    now = time.time() if now_epoch is None else float(now_epoch)
    periods = meta.get("currentTradingPeriod") if isinstance(meta, dict) else None
    if isinstance(periods, dict):
        for key, label in (("regular", "REGULAR"), ("pre", "PRE"), ("post", "POST")):
            block = periods.get(key)
            if isinstance(block, dict):
                start, end = block.get("start"), block.get("end")
                if isinstance(start, (int, float)) and isinstance(end, (int, float)):
                    if start <= now < end:
                        return label
        return "CLOSED"

    now_et = pd.Timestamp.now(tz="America/New_York")
    if now_et.weekday() >= 5:
        return "CLOSED"
    t = now_et.time()
    if dt_time(9, 30) <= t < dt_time(16, 0):
        return "REGULAR"
    if dt_time(4, 0) <= t < dt_time(9, 30):
        return "PRE"
    if dt_time(16, 0) <= t < dt_time(20, 0):
        return "POST"
    return "CLOSED"


def _build_live_quote(
    *,
    price: Any,
    df: pd.DataFrame,
    excluded: bool,
    market_state: str,
    quoted_at: str | None = None,
    quote_date_et: str | None = None,
    day_high: Any = None,
    day_low: Any = None,
    volume: Any = None,
) -> dict[str, Any] | None:
    """Build a structured real-time quote without touching the settled daily candle frame."""
    clean_price = _round(price, 4)
    if clean_price is None or clean_price <= 0:
        return None

    last_settled_date = str(df["Date"].iloc[-1]) if len(df) > 0 else None
    is_intraday = bool(
        excluded
        or (
            quote_date_et is not None
            and last_settled_date is not None
            and quote_date_et > last_settled_date
        )
    )

    ref_close: float | None = None
    if is_intraday and len(df) >= 1:
        ref_close = float(df["Close"].iloc[-1])
    elif not is_intraday and len(df) >= 2:
        ref_close = float(df["Close"].iloc[-2])

    change = None
    change_pct = None
    if ref_close is not None and math.isfinite(ref_close) and ref_close != 0:
        diff = clean_price - ref_close
        change = _round(diff, 4)
        change_pct = _round((diff / ref_close) * 100.0, 4)

    clean_vol: int | None = None
    try:
        if volume is not None and pd.notna(volume):
            v = int(volume)
            if v >= 0:
                clean_vol = v
    except (TypeError, ValueError):
        clean_vol = None

    return {
        "price": clean_price,
        "change": change,
        "change_pct": change_pct,
        "day_high": _round(day_high, 4),
        "day_low": _round(day_low, 4),
        "volume": clean_vol,
        "quoted_at": quoted_at,
        "market_state": market_state,
        "is_intraday": is_intraday,
    }


def _extract_yahoo_meta_quote(
    meta: dict[str, Any], df: pd.DataFrame, excluded: bool
) -> dict[str, Any] | None:
    """Extract live intraday quote fields from Yahoo v8 chart `meta` payload."""
    if not isinstance(meta, dict):
        return None

    tz_name = meta.get("exchangeTimezoneName") or "America/New_York"
    raw_ts = meta.get("regularMarketTime")
    quoted_at: str | None = None
    quote_date_et: str | None = None
    if isinstance(raw_ts, (int, float)) and raw_ts > 0:
        dt_utc = datetime.fromtimestamp(float(raw_ts), tz=timezone.utc)
        quoted_at = dt_utc.strftime("%Y-%m-%dT%H:%M:%SZ")
        try:
            quote_date_et = pd.Timestamp(dt_utc).tz_convert(tz_name).strftime("%Y-%m-%d")
        except Exception:
            quote_date_et = dt_utc.strftime("%Y-%m-%d")

    return _build_live_quote(
        price=meta.get("regularMarketPrice"),
        df=df,
        excluded=excluded,
        market_state=_determine_market_state(meta),
        quoted_at=quoted_at,
        quote_date_et=quote_date_et,
        day_high=meta.get("regularMarketDayHigh"),
        day_low=meta.get("regularMarketDayLow"),
        volume=meta.get("regularMarketVolume"),
    )


def _fetch_yahoo_chart_v8(
    symbol: str, timeout_s: float
) -> tuple[pd.DataFrame, bool, dict[str, Any] | None]:
    """
    Fetch daily OHLCV + live quote directly from Yahoo Finance's v8 chart endpoint.

    Uses the exact same underlying Yahoo Finance dataset as `yfinance` (with
    adjclose/close auto-adjustment) without hanging on `fc.yahoo.com` consent
    cookie requests. Also extracts `meta.regularMarketPrice` so the UI can show
    the real-time intraday quote while keeping the ML daily bars clean.
    """
    last_err: Exception | None = None
    for template in YAHOO_CHART_URLS:
        try:
            resp = requests.get(
                template.format(symbol=symbol),
                params={"range": config.LIVE_PRICE_PERIOD, "interval": "1d"},
                headers=YAHOO_HEADERS,
                timeout=timeout_s,
            )
            resp.raise_for_status()
            payload = resp.json()
            results = (payload.get("chart") or {}).get("result") or []
            if not results:
                raise PriceDataUnavailableError(f"Yahoo chart API returned no data for {symbol}")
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
                raise PriceDataUnavailableError(f"Yahoo chart API returned empty bars for {symbol}")
            clean_df, excluded = _normalize_yf_history(df)
            live_quote = _extract_yahoo_meta_quote(meta, clean_df, excluded)
            return clean_df, excluded, live_quote
        except Exception as exc:
            last_err = exc
    raise PriceDataUnavailableError(f"Yahoo chart API failed for {symbol}: {last_err}")


def _fetch_live_history(symbol: str) -> tuple[pd.DataFrame, bool, dict[str, Any] | None]:
    """
    Fetch live daily OHLCV + intraday quote from Yahoo Finance with a strict wall-clock timeout.

    Tries Yahoo Finance's direct v8 chart API first (~1.5s, avoids fc.yahoo.com
    cookie hangs), then falls back to `yfinance.Ticker().history()`.
    """
    timeout_s = max(1.0, float(config.LIVE_PRICE_TIMEOUT_SECONDS))
    try:
        return _fetch_yahoo_chart_v8(symbol, timeout_s=min(6.0, timeout_s))
    except Exception as chart_exc:
        logger.info("Yahoo v8 chart fetch failed for %s (%s); trying yfinance.", symbol, chart_exc)

    import yfinance as yf  # imported lazily so tests / offline mode stay fast

    per_req_timeout = min(5.0, timeout_s)
    box: dict[str, Any] = {}

    def _worker() -> None:
        try:
            box["raw"] = yf.Ticker(symbol).history(
                period=config.LIVE_PRICE_PERIOD, interval="1d", timeout=per_req_timeout
            )
        except Exception as exc:
            box["error"] = exc

    thread = threading.Thread(target=_worker, name=f"yf-{symbol}", daemon=True)
    thread.start()
    thread.join(timeout=timeout_s)
    if thread.is_alive():
        raise PriceDataUnavailableError(
            f"yfinance timed out after {timeout_s:.0f}s for {symbol}"
        )
    if "error" in box:
        raise box["error"]
    raw = box.get("raw")
    if raw is None or raw.empty:
        raise PriceDataUnavailableError(f"yfinance returned no rows for {symbol}")
    clean_df, excluded = _normalize_yf_history(raw)
    live_quote: dict[str, Any] | None = None
    if excluded and len(raw) > 0:
        last_bar = raw.iloc[-1]
        live_quote = _build_live_quote(
            price=last_bar.get("Close"),
            df=clean_df,
            excluded=True,
            market_state=_determine_market_state({}),
            quoted_at=datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            day_high=last_bar.get("High"),
            day_low=last_bar.get("Low"),
            volume=last_bar.get("Volume"),
        )
    return clean_df, excluded, live_quote


def _load_csv_history(symbol: str, rows: int = FALLBACK_CSV_ROWS) -> pd.DataFrame:
    if not config.RAW_PRICES_CSV.exists():
        raise PriceDataUnavailableError(f"Offline snapshot missing: {config.RAW_PRICES_CSV}")
    df = pd.read_csv(config.RAW_PRICES_CSV)
    df = df[df["Ticker"].astype(str).str.upper() == symbol].copy()
    if df.empty:
        raise PriceDataUnavailableError(f"No rows for {symbol} in {config.RAW_PRICES_CSV.name}")
    df["Date"] = pd.to_datetime(df["Date"]).dt.strftime("%Y-%m-%d")
    df = df.drop_duplicates(subset=["Date"], keep="last").sort_values("Date")
    return df[["Date", "Open", "High", "Low", "Close", "Volume"]].tail(rows).reset_index(drop=True)


def get_price_history(ticker: str, force_refresh: bool = False) -> dict[str, Any]:
    """
    Return recent daily OHLCV rows for `ticker`, preferring live Yahoo Finance data.

    Result keys: df, data_source ("live_yfinance" | "cached_csv"), warning,
    excluded_intraday_bar, live_quote. Cached in memory for PRICE_CACHE_TTL_SECONDS.
    """
    symbol = normalize_ticker(ticker)

    with _price_lock:
        hit = _price_cache.get(symbol)
        if hit and not force_refresh and (time.time() - hit[0]) < config.PRICE_CACHE_TTL_SECONDS:
            _, df, source, warning, excluded, live_quote = hit
            return {
                "df": df.copy(),
                "data_source": source,
                "warning": warning,
                "excluded_intraday_bar": excluded,
                "live_quote": dict(live_quote) if live_quote else None,
            }

    warning: str | None = None
    excluded = False
    live_quote: dict[str, Any] | None = None
    try:
        fetched = _fetch_live_history(symbol)
        if len(fetched) == 3:
            df, excluded, live_quote = fetched
        else:
            df, excluded = fetched  # backwards compatibility with 2-tuple mocks
            live_quote = None
        if len(df) < MIN_ROWS_FOR_FEATURES:
            raise PriceDataUnavailableError(
                f"yfinance returned only {len(df)} complete rows for {symbol}"
            )
        source = "live_yfinance"
    except Exception as exc:
        logger.warning("Live price fetch failed for %s (%s); using CSV snapshot.", symbol, exc)
        df = _load_csv_history(symbol)
        source = "cached_csv"
        excluded = False
        live_quote = None
        warning = (
            f"Live Yahoo Finance data unavailable ({exc}). Using offline snapshot "
            f"data/all_prices.csv ending {df['Date'].iloc[-1]}; prediction may be stale."
        )

    with _price_lock:
        _price_cache[symbol] = (
            time.time(),
            df.copy(),
            source,
            warning,
            excluded,
            dict(live_quote) if live_quote else None,
        )
    return {
        "df": df,
        "data_source": source,
        "warning": warning,
        "excluded_intraday_bar": excluded,
        "live_quote": live_quote,
    }


# ---------------------------------------------------------------------------
# Feature engineering (must mirror training/01_preprocessing.ipynb exactly)
# ---------------------------------------------------------------------------
def build_features(ohlcv: pd.DataFrame) -> pd.DataFrame:
    df = ohlcv.sort_values("Date").reset_index(drop=True).copy()
    df["MA_5"] = df["Close"].rolling(window=5).mean()
    df["MA_10"] = df["Close"].rolling(window=10).mean()
    df["Daily_Return"] = df["Close"].pct_change()
    df["Volatility_5"] = df["Daily_Return"].rolling(window=5).std()
    return df


def _next_business_day(date_str: str) -> str:
    """Next weekday after `date_str` (US exchange holidays are not modelled)."""
    return (pd.Timestamp(date_str) + pd.offsets.BDay(1)).strftime("%Y-%m-%d")


def _round(value: Any, digits: int = 4) -> float | None:
    try:
        f = float(value)
    except (TypeError, ValueError):
        return None
    return round(f, digits) if math.isfinite(f) else None


def classify_direction(change_pct: float, threshold: float | None = None) -> str:
    thr = config.DIRECTION_THRESHOLD_PCT if threshold is None else threshold
    if change_pct > thr:
        return "Bullish"
    if change_pct < -thr:
        return "Bearish"
    return "Neutral"


# ---------------------------------------------------------------------------
# Public inference entry point
# ---------------------------------------------------------------------------
def predict_next_close(ticker: str, force_refresh: bool = False) -> dict[str, Any]:
    """Run live next-day inference for `ticker` and return a JSON-serialisable dict."""
    symbol = normalize_ticker(ticker)
    model = get_model(symbol)
    metrics = get_ticker_metrics(symbol)
    feature_cols = get_feature_columns()

    prices = get_price_history(symbol, force_refresh=force_refresh)
    feats = build_features(prices["df"])

    complete = feats.dropna(subset=feature_cols)
    if complete.empty:
        raise PriceDataUnavailableError(
            f"Not enough price history to compute features for {symbol}"
        )

    latest = complete.iloc[[-1]]
    X_latest = latest[feature_cols].astype(float)  # exact locked 9-column order
    predicted_close = float(model.predict(X_latest)[0])
    current_close = float(latest["Close"].iloc[0])
    change = predicted_close - current_close
    change_pct = (change / current_close) * 100.0 if current_close else 0.0
    as_of_date = str(latest["Date"].iloc[0])

    test_rmse = float(metrics.get("test_rmse", 0.0))
    daily_returns = (
        feats["Daily_Return"].dropna().tail(config.RISK_RETURN_WINDOW).astype(float).tolist()
    )

    history_rows = feats.tail(config.CHART_HISTORY_DAYS)
    history = [
        {
            "date": str(row.Date),
            "open": _round(row.Open),
            "high": _round(row.High),
            "low": _round(row.Low),
            "close": _round(row.Close),
            "volume": int(row.Volume) if pd.notna(row.Volume) else None,
            "ma_5": _round(row.MA_5),
            "ma_10": _round(row.MA_10),
        }
        for row in history_rows.itertuples(index=False)
    ]

    return {
        "ticker": symbol,
        "company_name": config.COMPANY_NAMES.get(symbol, symbol),
        "model_name": metrics.get("best_model", "Unknown"),
        "data_source": prices["data_source"],
        "data_warning": prices["warning"],
        "excluded_intraday_bar": prices["excluded_intraday_bar"],
        "as_of_date": as_of_date,
        "target_date": _next_business_day(as_of_date),
        "current_close": round(current_close, 4),
        "live_quote": prices.get("live_quote"),
        "predicted_close": round(predicted_close, 4),
        "predicted_change": round(change, 4),
        "predicted_change_pct": round(change_pct, 4),
        "direction": classify_direction(change_pct),
        # +/- one test-set RMSE: communicates the forecast as an estimate, not a promise
        "estimate_range": {
            "low": round(predicted_close - test_rmse, 4),
            "high": round(predicted_close + test_rmse, 4),
            "basis": "predicted_close +/- test RMSE",
        },
        "latest_features": {col: _round(X_latest[col].iloc[0], 6) for col in feature_cols},
        "model_metrics": {
            "test_rmse": metrics.get("test_rmse"),
            "test_mae": metrics.get("test_mae"),
            "test_r2": metrics.get("test_r2"),
            "directional_accuracy": metrics.get("directional_accuracy"),
        },
        "daily_returns": [round(r, 6) for r in daily_returns],
        "history": history,
    }


def get_close_by_date(ticker: str) -> dict[str, float]:
    """{YYYY-MM-DD: close} for the recent price window (used to score past predictions)."""
    df = get_price_history(ticker)["df"]
    return {str(d): float(c) for d, c in zip(df["Date"], df["Close"])}
