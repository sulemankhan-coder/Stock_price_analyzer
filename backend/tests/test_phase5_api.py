"""Phase 5 API + service tests.  Run: .venv\\Scripts\\python -m pytest backend/tests -q"""

from __future__ import annotations

from datetime import datetime, timezone

import pandas as pd
import pytest

from backend import agent_rules, config, predict_service, sentiment_service
from backend.risk_service import calculate_risk_profile


# ---------------------------------------------------------------------------
# Feature parity with training/01_preprocessing.ipynb
# ---------------------------------------------------------------------------
@pytest.mark.parametrize("ticker", config.SUPPORTED_TICKERS)
def test_live_features_match_training_dataset(ticker):
    """build_features() on raw OHLCV must reproduce processed_stocks.csv exactly."""
    raw = pd.read_csv(config.RAW_PRICES_CSV)
    raw = raw[raw["Ticker"] == ticker][["Date", "Open", "High", "Low", "Close", "Volume"]]
    build = predict_service.build_features(raw).dropna()

    processed = pd.read_csv(config.DATA_DIR / "processed_stocks.csv")
    processed = processed[processed["Ticker"] == ticker]

    merged = processed.merge(build, on="Date", suffixes=("_train", "_live"))
    assert len(merged) == len(processed)  # every training row reproducible
    for col in predict_service.get_feature_columns():
        assert (merged[f"{col}_train"] - merged[f"{col}_live"]).abs().max() < 1e-9, col


def test_check_models_from_cold_state():
    """Calling check_models() before load_metrics() must not deadlock on _model_lock."""
    predict_service._models.clear()
    predict_service._metrics = None
    status = predict_service.check_models()
    assert len(status) == len(config.SUPPORTED_TICKERS) and all(status.values())


def test_model_feature_contract_and_prediction():
    import numpy as np

    processed = pd.read_csv(config.DATA_DIR / "processed_stocks.csv")
    cols = predict_service.get_feature_columns()
    for ticker in config.SUPPORTED_TICKERS:
        model = predict_service.get_model(ticker)
        names = getattr(model, "feature_names_in_", None)
        if names is not None:
            assert list(names) == cols
        # Unpickled model must behave exactly like its linear equation
        X = processed[processed["Ticker"] == ticker][cols].tail(5).astype(float)
        manual = X.to_numpy() @ np.asarray(model.coef_) + float(model.intercept_)
        assert np.allclose(model.predict(X), manual)


def test_predict_uses_latest_row_with_csv_fallback(offline_prices):
    result = predict_service.predict_next_close("nvda")
    assert result["ticker"] == "NVDA"
    assert result["data_source"] == "cached_csv"
    assert result["data_warning"]
    raw = pd.read_csv(config.RAW_PRICES_CSV)
    last_date = raw[raw["Ticker"] == "NVDA"]["Date"].max()
    assert result["as_of_date"] == last_date
    assert len(result["daily_returns"]) == config.RISK_RETURN_WINDOW
    assert len(result["history"]) == config.CHART_HISTORY_DAYS
    assert result["direction"] in {"Bullish", "Bearish", "Neutral"}
    expected_pct = (result["predicted_close"] - result["current_close"]) / result["current_close"] * 100
    assert abs(expected_pct - result["predicted_change_pct"]) < 1e-3


def test_intraday_bar_is_dropped_while_market_open():
    tz = "America/New_York"
    now = pd.Timestamp.now(tz=tz)
    idx = pd.date_range(end=now.normalize(), periods=3, freq="D", tz=tz)
    raw = pd.DataFrame(
        {"Open": [1, 2, 3], "High": [1, 2, 3], "Low": [1, 2, 3], "Close": [1, 2, 3], "Volume": [10, 20, 30]},
        index=idx,
    )
    df, excluded = predict_service._normalize_yf_history(raw)
    if now.time() < predict_service.US_MARKET_CLOSE:
        assert excluded and len(df) == 2
    else:
        assert not excluded and len(df) == 3


def test_live_quote_extraction_intraday_and_closed():
    df = pd.DataFrame(
        {
            "Date": ["2026-12-18", "2026-12-21"],
            "Open": [195.0, 198.0],
            "High": [201.0, 202.0],
            "Low": [194.0, 197.0],
            "Close": [200.0, 205.0],
            "Volume": [1_000_000, 1_100_000],
        }
    )
    # 2026-12-22 15:00 UTC = 10:00 AM EST (during regular US trading hours)
    ts_open = int(datetime(2026, 12, 22, 15, 0, tzinfo=timezone.utc).timestamp())
    meta_open = {
        "exchangeTimezoneName": "America/New_York",
        "regularMarketPrice": 209.10,
        "regularMarketTime": ts_open,
        "regularMarketDayHigh": 210.0,
        "regularMarketDayLow": 204.5,
        "regularMarketVolume": 500_000,
        "currentTradingPeriod": {
            "pre": {"start": ts_open - 10_000, "end": ts_open - 1_800},
            "regular": {"start": ts_open - 1_800, "end": ts_open + 20_000},
            "post": {"start": ts_open + 20_000, "end": ts_open + 34_000},
        },
    }
    state_open = predict_service._determine_market_state(meta_open, now_epoch=ts_open)
    assert state_open == "REGULAR"

    quote_open = predict_service._build_live_quote(
        price=meta_open["regularMarketPrice"],
        df=df,
        excluded=True,
        market_state=state_open,
        quoted_at="2026-12-22T15:00:00Z",
        quote_date_et="2026-12-22",
        day_high=210.0,
        day_low=204.5,
        volume=500_000,
    )
    assert quote_open is not None
    assert quote_open["is_intraday"] is True
    assert quote_open["price"] == 209.1
    # Change is measured vs last settled close (205.0), NOT 200.0
    assert quote_open["change"] == pytest.approx(4.1, abs=1e-4)
    assert quote_open["change_pct"] == pytest.approx(2.0, abs=1e-3)

    # After close, today's bar is settled in `df` (excluded=False, same date)
    quote_closed = predict_service._build_live_quote(
        price=205.0,
        df=df,
        excluded=False,
        market_state="CLOSED",
        quoted_at="2026-12-21T21:00:00Z",
        quote_date_et="2026-12-21",
    )
    assert quote_closed is not None
    assert quote_closed["is_intraday"] is False
    # Change is measured vs prior day's settled close (200.0)
    assert quote_closed["change"] == pytest.approx(5.0, abs=1e-4)
    assert quote_closed["change_pct"] == pytest.approx(2.5, abs=1e-3)


def test_predict_includes_live_quote_without_altering_ml_basis(monkeypatch, client):
    raw = pd.read_csv(config.RAW_PRICES_CSV)
    aapl = (
        raw[raw["Ticker"] == "AAPL"][["Date", "Open", "High", "Low", "Close", "Volume"]]
        .sort_values("Date")
        .tail(40)
        .reset_index(drop=True)
    )
    settled_close = float(aapl["Close"].iloc[-1])
    fake_live = {
        "price": round(settled_close + 3.25, 4),
        "change": 3.25,
        "change_pct": round((3.25 / settled_close) * 100.0, 4),
        "day_high": round(settled_close + 4.0, 4),
        "day_low": round(settled_close - 1.0, 4),
        "volume": 12_345_678,
        "quoted_at": "2026-12-22T15:30:00Z",
        "market_state": "REGULAR",
        "is_intraday": True,
    }
    monkeypatch.setattr(
        predict_service,
        "_fetch_live_history",
        lambda sym: (aapl.copy(), True, dict(fake_live)),
    )
    predict_service._price_cache.clear()
    res = client.get("/api/predict/AAPL?refresh=true")
    assert res.status_code == 200
    body = res.json()
    assert body["data_source"] == "live_yfinance"
    assert body["excluded_intraday_bar"] is True
    assert body["current_close"] == pytest.approx(settled_close, abs=1e-4)
    assert body["live_quote"]["price"] == pytest.approx(fake_live["price"], abs=1e-4)
    assert body["live_quote"]["is_intraday"] is True
    assert body["live_quote"]["market_state"] == "REGULAR"
    # Forecast % change remains anchored strictly to the settled ML input close
    expected_pct = (body["predicted_close"] - body["current_close"]) / body["current_close"] * 100
    assert abs(expected_pct - body["predicted_change_pct"]) < 1e-3


def test_unsupported_ticker_rejected():
    with pytest.raises(predict_service.UnsupportedTickerError):
        predict_service.normalize_ticker("AMZN")


# ---------------------------------------------------------------------------
# Trading signal rules
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "change,sent,risk,expected",
    [
        (1.2, 0.3, "Low", "Buy"),
        (1.2, 0.0, "Medium", "Buy"),
        (1.2, -0.4, "Low", "Hold"),     # bearish news contradicts upside
        (1.2, 0.3, "High", "Hold"),     # upside but too risky
        (-1.0, 0.0, "Low", "Sell"),
        (-1.0, 0.5, "Low", "Hold"),     # positive news contradicts downside
        (-0.2, -0.5, "High", "Sell"),   # bearish news + high risk
        (0.2, 0.0, "Low", "Hold"),
    ],
)
def test_trading_signal_rules(change, sent, risk, expected):
    out = agent_rules.generate_trading_signal(change, sent, risk)
    assert out["signal"] == expected
    assert out["rationale"] and len(out["factors"]) == 3


# ---------------------------------------------------------------------------
# Phase 4 regression checks (no network / no FinBERT download)
# ---------------------------------------------------------------------------
class _FakeResponse:
    def __init__(self, status_code, payload):
        self.status_code = status_code
        self._payload = payload

    def json(self):
        return self._payload


def test_fetch_company_news_dedup_sort_cap(monkeypatch):
    monkeypatch.setenv("FINNHUB_API_KEY", "real_looking_key_123")
    monkeypatch.setattr(sentiment_service, "load_dotenv", lambda **_: None)
    payload = [
        {"headline": "Old news", "datetime": 100, "source": "A", "url": "u1"},
        {"headline": "Newest news", "datetime": 300, "source": "B", "url": "u2"},
        {"headline": "  newest NEWS ", "datetime": 250, "source": "C", "url": "u3"},  # duplicate
        {"headline": "   ", "datetime": 400, "source": "D", "url": "u4"},  # blank
        {"headline": "Middle news", "datetime": 200, "source": "E", "url": "u5"},
    ]
    monkeypatch.setattr(sentiment_service.requests, "get", lambda *a, **k: _FakeResponse(200, payload))
    out = sentiment_service.fetch_company_news("aapl", max_headlines=2)
    assert out["status"] == "ok"
    assert [a["headline"] for a in out["articles"]] == ["Newest news", "Middle news"]


@pytest.mark.parametrize("code,status", [(429, "rate_limited"), (401, "error"), (500, "error")])
def test_fetch_company_news_http_errors(monkeypatch, code, status):
    monkeypatch.setenv("FINNHUB_API_KEY", "real_looking_key_123")
    monkeypatch.setattr(sentiment_service, "load_dotenv", lambda **_: None)
    monkeypatch.setattr(sentiment_service.requests, "get", lambda *a, **k: _FakeResponse(code, {}))
    assert sentiment_service.fetch_company_news("AAPL")["status"] == status


def test_missing_key_returns_neutral_fallback(monkeypatch):
    monkeypatch.setenv("FINNHUB_API_KEY", "your_finnhub_api_key_here")
    monkeypatch.setattr(sentiment_service, "load_dotenv", lambda **_: None)
    out = sentiment_service.analyze_stock_sentiment("TSLA", force_refresh=True)
    assert out["status"] == "missing_api_key"
    assert out["average_score"] == 0.0 and out["overall_sentiment"] == "Neutral"


def test_sentiment_aggregation(monkeypatch):
    monkeypatch.setattr(
        sentiment_service,
        "fetch_company_news",
        lambda **_: {
            "status": "ok",
            "warning": None,
            "articles": [
                {"headline": h, "source": "S", "url": f"u{i}", "published_at": ""}
                for i, h in enumerate(["good", "bad", "meh"])
            ],
        },
    )
    monkeypatch.setattr(
        sentiment_service,
        "score_headlines_batch",
        lambda hs: [
            {"headline": "good", "label": "positive", "confidence": 0.9, "score": 0.8},
            {"headline": "bad", "label": "negative", "confidence": 0.9, "score": -0.6},
            {"headline": "meh", "label": "neutral", "confidence": 0.9, "score": 0.1},
        ],
    )
    out = sentiment_service.analyze_stock_sentiment("MSFT", force_refresh=True)
    assert out["average_score"] == pytest.approx(0.1, abs=1e-4)
    assert out["overall_sentiment"] == "Neutral"
    assert out["counts"] == {"positive": 1, "negative": 1, "neutral": 1}
    assert out["sentiment_dispersion"] > 0.5
    sentiment_service._sentiment_cache.clear()


def test_risk_profile_bounds():
    calm = calculate_risk_profile([0.001, -0.001] * 10, 0.5, 0.0, 0.1)
    wild = calculate_risk_profile([0.08, -0.08] * 10, -1.0, 1.0, 6.0)
    assert calm["risk_level"] == "Low" and calm["risk_score"] < 10
    assert wild["risk_level"] == "High" and wild["risk_score"] == 100


# ---------------------------------------------------------------------------
# FastAPI endpoints (offline prices, fake sentiment, mongomock)
# ---------------------------------------------------------------------------
def test_health(client):
    body = client.get("/api/health").json()
    assert body["status"] == "ok"
    assert all(body["models_loaded"].values())
    assert body["database"] == "connected"


def test_stocks(client):
    body = client.get("/api/stocks").json()
    assert body["count"] == 5
    assert [s["ticker"] for s in body["stocks"]] == config.SUPPORTED_TICKERS
    assert len(body["feature_columns"]) == 9


def test_predict_endpoint(client):
    res = client.get("/api/predict/aapl")
    assert res.status_code == 200
    assert res.json()["ticker"] == "AAPL"


def test_bad_ticker_404(client):
    assert client.get("/api/analyze/AMZN").status_code == 404


def test_analyze_saves_to_mongo_and_history(client, mongo):
    res = client.get("/api/analyze/MSFT")
    assert res.status_code == 200
    body = res.json()
    assert body["analysis_id"] and body["database"] == "connected"
    assert body["trading_signal"]["signal"] in {"Buy", "Hold", "Sell"}
    assert body["risk"]["risk_level"] in {"Low", "Medium", "High"}
    assert body["sentiment"]["overall_sentiment"] == "Positive"
    assert mongo.db.analyses.count_documents({"ticker": "MSFT"}) == 1
    assert mongo.db.news_articles.count_documents({"ticker": "MSFT"}) == 2

    # A past prediction whose next trading day already exists in the price window gets scored
    raw = pd.read_csv(config.RAW_PRICES_CSV)
    msft = raw[raw["Ticker"] == "MSFT"].sort_values("Date")
    as_of, next_day = msft["Date"].iloc[-3], msft["Date"].iloc[-2]
    base, actual = float(msft["Close"].iloc[-3]), float(msft["Close"].iloc[-2])
    mongo.db.analyses.insert_one(
        {
            "ticker": "MSFT",
            "created_at": datetime(2020, 1, 1, tzinfo=timezone.utc),
            "as_of_date": as_of,
            "target_date": next_day,
            "current_close": base,
            "predicted_close": base * 1.01,
            "predicted_change_pct": 1.0,
            "direction": "Bullish",
            "signal": "Buy",
            "risk_score": 30,
            "risk_level": "Low",
            "sentiment_score": 0.2,
            "overall_sentiment": "Positive",
            "news_status": "ok",
            "article_count": 3,
        }
    )
    hist = client.get("/api/history/MSFT").json()
    assert hist["count"] == 2
    assert hist["evaluated_count"] == 1
    scored = [r for r in hist["records"] if r.get("outcome")][0]
    assert scored["outcome"]["actual_close"] == pytest.approx(actual, abs=1e-3)
    assert scored["outcome"]["direction_correct"] == (actual >= base)

    news = client.get("/api/news/MSFT").json()
    assert news["count"] == 2


def test_api_works_without_mongo(offline_prices, fake_sentiment):
    from fastapi.testclient import TestClient

    from backend.database import Database
    import backend.main as main_module

    dead = Database("mongodb://127.0.0.1:1", "x", 200)
    original = main_module.database
    main_module.database = dead
    try:
        with TestClient(main_module.app) as c:
            body = c.get("/api/analyze/TSLA").json()
            assert body["analysis_id"] is None and body["database"] == "unavailable"
            assert c.get("/api/history/TSLA").json()["records"] == []
            # Paper trading still functions gracefully in memory when MongoDB is offline
            p = c.get("/api/portfolio").json()
            assert p["storage"] == "memory" and p["cash_balance"] == 10000.0
            tr = c.post(
                "/api/portfolio/trade",
                json={"ticker": "AAPL", "side": "BUY", "amount_usd": 1000.0},
            )
            assert tr.status_code == 200
            assert tr.json()["portfolio"]["storage"] == "memory"
            assert tr.json()["portfolio"]["cash_balance"] == pytest.approx(9000.0, abs=0.05)
    finally:
        main_module.database = original


# ---------------------------------------------------------------------------
# Strategy Backtesting (Equity Curve)
# ---------------------------------------------------------------------------
def test_backtest_endpoint_returns_equity_curve(client):
    res = client.get("/api/backtest/NVDA?days=60&initial_capital=10000")
    assert res.status_code == 200
    body = res.json()
    assert body["ticker"] == "NVDA"
    assert body["data_source"] == "cached_csv"
    assert body["trading_days"] == 60
    assert len(body["equity_curve"]) == 61
    assert body["equity_curve"][0]["agent_equity"] == pytest.approx(10000.0, abs=1e-2)
    assert body["equity_curve"][0]["buy_hold_equity"] == pytest.approx(10000.0, abs=1e-2)
    assert body["alpha_pct"] == pytest.approx(
        body["agent_return_pct"] - body["buy_hold_return_pct"], abs=0.05
    )
    assert body["agent_max_drawdown_pct"] <= 0.0
    assert body["buy_hold_max_drawdown_pct"] <= 0.0
    assert sum(body["signal_counts"].values()) == body["trading_days"]
    assert body["current_position"] in {"LONG", "CASH"}


def test_backtest_invalid_ticker_404(client):
    assert client.get("/api/backtest/AMZN").status_code == 404


# ---------------------------------------------------------------------------
# Virtual Paper Trading Portfolio ($10,000 Demo Wallet)
# ---------------------------------------------------------------------------
def test_paper_trading_full_lifecycle_in_mongo(client, mongo):
    # 1. Starts with $10,000 cash and zero positions
    init = client.get("/api/portfolio").json()
    assert init["initial_cash"] == 10000.0
    assert init["cash_balance"] == 10000.0
    assert init["total_equity"] == 10000.0
    assert init["positions"] == []
    assert init["storage"] == "mongodb"

    # 2. Buy $2,500 worth of NVDA
    buy1 = client.post(
        "/api/portfolio/trade",
        json={"ticker": "NVDA", "side": "BUY", "amount_usd": 2500.0},
    )
    assert buy1.status_code == 200
    b1 = buy1.json()
    assert b1["trade"]["side"] == "BUY"
    assert b1["trade"]["ticker"] == "NVDA"
    assert b1["portfolio"]["cash_balance"] == pytest.approx(7500.0, abs=0.05)
    assert len(b1["portfolio"]["positions"]) == 1
    assert mongo.db.paper_trades.count_documents({}) == 1

    # 3. Reject overspending beyond available cash
    too_big = client.post(
        "/api/portfolio/trade",
        json={"ticker": "AAPL", "side": "BUY", "amount_usd": 50000.0},
    )
    assert too_big.status_code == 400

    # 4. Reject selling a stock we don't hold
    no_pos = client.post(
        "/api/portfolio/trade",
        json={"ticker": "TSLA", "side": "SELL", "shares": 1.0},
    )
    assert no_pos.status_code == 400

    # 5. Sell half of NVDA shares, then sell remaining half
    held_shares = b1["portfolio"]["positions"][0]["shares"]
    sell_half = client.post(
        "/api/portfolio/trade",
        json={"ticker": "NVDA", "side": "SELL", "shares": held_shares / 2.0},
    )
    assert sell_half.status_code == 200
    assert sell_half.json()["trade"]["realized_pnl"] == pytest.approx(0.0, abs=0.05)
    assert len(sell_half.json()["portfolio"]["positions"]) == 1

    remaining_shares = sell_half.json()["portfolio"]["positions"][0]["shares"]
    sell_rest = client.post(
        "/api/portfolio/trade",
        json={"ticker": "NVDA", "side": "SELL", "shares": remaining_shares},
    )
    assert sell_rest.status_code == 200
    assert sell_rest.json()["portfolio"]["positions"] == []
    assert sell_rest.json()["portfolio"]["cash_balance"] == pytest.approx(10000.0, abs=0.05)
    assert mongo.db.paper_trades.count_documents({}) == 3

    # 6. Reset wallet clears trade history & restores $10,000
    reset = client.post("/api/portfolio/reset")
    assert reset.status_code == 200
    rbody = reset.json()
    assert rbody["cash_balance"] == 10000.0
    assert rbody["positions"] == []
    assert rbody["recent_trades"] == []
    assert mongo.db.paper_trades.count_documents({}) == 0
