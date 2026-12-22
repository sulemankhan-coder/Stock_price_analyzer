"""
Phase 5B: FastAPI application (Stock_price_analyzer).

Run from the repository root:
    uvicorn backend.main:app --reload --port 8000
Swagger UI: http://127.0.0.1:8000/docs

Endpoints
---------
GET /api/health               Service, model, MongoDB and FinBERT status
GET /api/stocks               5 supported tickers + winning model metrics
GET /api/predict/{ticker}     Live next-day price forecast only (fast, no FinBERT)
GET /api/sentiment/{ticker}   Finnhub + FinBERT news sentiment only
GET /api/analyze/{ticker}     Unified forecast + sentiment + risk + Buy/Hold/Sell (saved to MongoDB)
GET /api/history/{ticker}     Past analyses from MongoDB, scored against actual closes
GET /api/news/{ticker}        Archive of FinBERT-scored headlines from MongoDB
"""

from __future__ import annotations

from contextlib import asynccontextmanager
from datetime import datetime, timezone
import logging
import os
import threading
from typing import Any

from fastapi import FastAPI, HTTPException, Path, Query
from fastapi.middleware.cors import CORSMiddleware

from backend import (
    agent_rules,
    backtest_service,
    config,
    portfolio_service,
    predict_service,
    risk_service,
    sentiment_service,
)
from backend.database import database, serialize_doc
from backend.schemas import (
    AnalysisResponse,
    BacktestResponse,
    HealthResponse,
    HistoryResponse,
    NewsArchiveResponse,
    PortfolioResponse,
    PredictionResponse,
    SentimentResponse,
    StocksResponse,
    TradeExecutionResponse,
    TradeRequest,
)

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("backend.main")

TICKER_PATH = Path(..., description="One of AAPL, MSFT, NVDA, GOOGL, TSLA", examples=["AAPL"])


def _preload_finbert() -> None:
    try:
        sentiment_service.get_finbert_pipeline()
        logger.info("FinBERT pipeline preloaded.")
    except Exception as exc:  # pragma: no cover - network/model download issues
        logger.warning("FinBERT preload failed (will retry on first request): %s", exc)


@asynccontextmanager
async def lifespan(_: FastAPI):
    database.connect()
    models = predict_service.check_models()
    logger.info("Models loadable: %s", models)
    if config.PRELOAD_FINBERT:
        threading.Thread(target=_preload_finbert, name="finbert-preload", daemon=True).start()
    yield
    database.close()


app = FastAPI(
    title="Stock_price_analyzer API (MarketMind AI)",
    description=(
        "Phase 5 backend: live next-day price estimates (Phase 3 models), FinBERT news "
        "sentiment and a 0-100 risk score (Phase 4), combined into a transparent "
        "Buy/Hold/Sell signal. Results are persisted in MongoDB. "
        "Educational project - not financial advice."
    ),
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=config.CORS_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def _validate_ticker(ticker: str) -> str:
    try:
        return predict_service.normalize_ticker(ticker)
    except predict_service.UnsupportedTickerError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


def _finnhub_key_configured() -> bool:
    sentiment_service.load_dotenv(dotenv_path=sentiment_service.ENV_PATH)
    key = (os.getenv("FINNHUB_API_KEY") or "").strip().lower()
    return bool(key) and key not in sentiment_service._PLACEHOLDER_KEYS and not key.startswith("your_")


def _run_prediction(symbol: str, force_refresh: bool) -> dict[str, Any]:
    try:
        return predict_service.predict_next_close(symbol, force_refresh=force_refresh)
    except predict_service.PriceDataUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


def _run_sentiment(symbol: str, force_refresh: bool) -> dict[str, Any]:
    """Phase 4 sentiment with a last-resort guard (e.g. FinBERT download failure)."""
    try:
        return sentiment_service.analyze_stock_sentiment(symbol, force_refresh=force_refresh)
    except Exception as exc:
        logger.exception("Sentiment analysis failed for %s", symbol)
        return sentiment_service._build_fallback_sentiment(
            symbol=symbol,
            status="error",
            warning=f"Sentiment engine error: {exc}. Using neutral fallback.",
        )


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------
@app.get("/", include_in_schema=False)
def root() -> dict[str, str]:
    return {"message": "Stock_price_analyzer API is running. See /docs for Swagger UI."}


@app.get("/api/health", response_model=HealthResponse, tags=["System"])
def health() -> dict[str, Any]:
    models = predict_service.check_models()
    db_status = database.status()
    return {
        "status": "ok" if all(models.values()) else "degraded",
        "supported_tickers": config.SUPPORTED_TICKERS,
        "models_loaded": models,
        "database": db_status,
        "database_error": database.last_error if db_status != "connected" else None,
        "finbert_loaded": sentiment_service._finbert_pipeline is not None,
        "finnhub_key_configured": _finnhub_key_configured(),
    }


@app.get("/api/stocks", response_model=StocksResponse, tags=["Stocks"])
def list_stocks() -> dict[str, Any]:
    stocks = []
    for symbol in config.SUPPORTED_TICKERS:
        m = predict_service.get_ticker_metrics(symbol)
        stocks.append(
            {
                "ticker": symbol,
                "company_name": config.COMPANY_NAMES.get(symbol, symbol),
                "model_name": m.get("best_model", "Unknown"),
                "metrics": {
                    "test_rmse": m.get("test_rmse"),
                    "test_mae": m.get("test_mae"),
                    "test_r2": m.get("test_r2"),
                    "directional_accuracy": m.get("directional_accuracy"),
                },
            }
        )
    return {
        "count": len(stocks),
        "feature_columns": predict_service.get_feature_columns(),
        "stocks": stocks,
    }


@app.get("/api/predict/{ticker}", response_model=PredictionResponse, tags=["Analysis"])
def predict(
    ticker: str = TICKER_PATH,
    refresh: bool = Query(False, description="Bypass the 5-minute price cache"),
) -> dict[str, Any]:
    symbol = _validate_ticker(ticker)
    return _run_prediction(symbol, refresh)


@app.get("/api/sentiment/{ticker}", response_model=SentimentResponse, tags=["Analysis"])
def sentiment(
    ticker: str = TICKER_PATH,
    refresh: bool = Query(False, description="Bypass the 15-minute sentiment cache"),
) -> dict[str, Any]:
    symbol = _validate_ticker(ticker)
    result = _run_sentiment(symbol, refresh)
    if result.get("status") == "ok" and not result.get("cached"):
        database.upsert_articles(symbol, result.get("articles", []))
    return result


@app.get("/api/analyze/{ticker}", response_model=AnalysisResponse, tags=["Analysis"])
def analyze(
    ticker: str = TICKER_PATH,
    refresh: bool = Query(False, description="Bypass price and sentiment caches"),
) -> dict[str, Any]:
    symbol = _validate_ticker(ticker)

    prediction = _run_prediction(symbol, refresh)
    sent = _run_sentiment(symbol, refresh)

    risk = risk_service.calculate_risk_profile(
        daily_returns=prediction["daily_returns"],
        sentiment_score=float(sent["average_score"]),
        sentiment_dispersion=float(sent["sentiment_dispersion"]),
        predicted_change_pct=float(prediction["predicted_change_pct"]),
        news_status=str(sent["status"]),
    )
    signal = agent_rules.generate_trading_signal(
        predicted_change_pct=float(prediction["predicted_change_pct"]),
        sentiment_score=float(sent["average_score"]),
        risk_level=risk["risk_level"],
        news_status=str(sent["status"]),
    )

    generated_at = datetime.now(timezone.utc)
    analysis_id = database.save_analysis(
        {
            "ticker": symbol,
            "created_at": generated_at,
            "as_of_date": prediction["as_of_date"],
            "target_date": prediction["target_date"],
            "model_name": prediction["model_name"],
            "data_source": prediction["data_source"],
            "current_close": prediction["current_close"],
            "predicted_close": prediction["predicted_close"],
            "predicted_change_pct": prediction["predicted_change_pct"],
            "direction": prediction["direction"],
            "signal": signal["signal"],
            "risk_score": risk["risk_score"],
            "risk_level": risk["risk_level"],
            "risk_breakdown": risk["breakdown"],
            "sentiment_score": sent["average_score"],
            "overall_sentiment": sent["overall_sentiment"],
            "news_status": sent["status"],
            "article_count": sent["article_count"],
        }
    )
    if sent.get("status") == "ok" and not sent.get("cached"):
        database.upsert_articles(symbol, sent.get("articles", []))

    return {
        "ticker": symbol,
        "generated_at": generated_at.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "analysis_id": analysis_id,
        "database": "connected" if analysis_id else "unavailable",
        "prediction": prediction,
        "sentiment": sent,
        "risk": risk,
        "trading_signal": signal,
    }


def _score_outcomes(symbol: str, records: list[dict[str, Any]]) -> None:
    """Fill `outcome` for past predictions whose next trading day has now closed."""
    pending = [r for r in records if not r.get("outcome") and r.get("as_of_date")]
    if not pending:
        return
    try:
        closes = predict_service.get_close_by_date(symbol)
    except Exception as exc:
        logger.warning("Could not load closes to score history for %s: %s", symbol, exc)
        return
    dates = sorted(closes)
    for rec in pending:
        later = [d for d in dates if d > rec["as_of_date"]]
        if not later:
            continue
        actual = closes[later[0]]  # first real trading day after the forecast date
        base = float(rec["current_close"])
        actual_pct = (actual - base) / base * 100.0 if base else 0.0
        predicted_pct = float(rec["predicted_change_pct"])
        outcome = {
            "actual_close": round(actual, 4),
            "actual_change_pct": round(actual_pct, 4),
            "abs_error": round(abs(actual - float(rec["predicted_close"])), 4),
            "direction_correct": (actual_pct >= 0) == (predicted_pct >= 0),
        }
        rec["outcome"] = outcome
        database.set_actual_outcome(rec["_id"], outcome)


@app.get("/api/history/{ticker}", response_model=HistoryResponse, tags=["History"])
def history(
    ticker: str = TICKER_PATH,
    limit: int = Query(20, ge=1, le=200, description="Most recent N analyses"),
) -> dict[str, Any]:
    symbol = _validate_ticker(ticker)
    db_status = database.status()
    records = database.get_analyses(symbol, limit)
    _score_outcomes(symbol, records)

    evaluated = [r["outcome"] for r in records if r.get("outcome")]
    hit_rate = (
        round(100.0 * sum(o["direction_correct"] for o in evaluated) / len(evaluated), 2)
        if evaluated
        else None
    )
    mae = round(sum(o["abs_error"] for o in evaluated) / len(evaluated), 4) if evaluated else None

    return {
        "ticker": symbol,
        "database": db_status,
        "count": len(records),
        "evaluated_count": len(evaluated),
        "direction_hit_rate_pct": hit_rate,
        "mean_abs_error": mae,
        "records": [serialize_doc(r) for r in records],
    }


@app.get("/api/news/{ticker}", response_model=NewsArchiveResponse, tags=["History"])
def news_archive(
    ticker: str = TICKER_PATH,
    limit: int = Query(50, ge=1, le=500),
) -> dict[str, Any]:
    symbol = _validate_ticker(ticker)
    articles = [serialize_doc(a) for a in database.get_articles(symbol, limit)]
    return {
        "ticker": symbol,
        "database": database.status(),
        "count": len(articles),
        "articles": articles,
    }


# ---------------------------------------------------------------------------
# Strategy Backtesting (Equity Curve)
# ---------------------------------------------------------------------------
@app.get("/api/backtest/{ticker}", response_model=BacktestResponse, tags=["Backtesting"])
def backtest(
    ticker: str = TICKER_PATH,
    days: int = Query(60, ge=15, le=180, description="Number of past trading days to simulate"),
    initial_capital: float = Query(10000.0, ge=100.0, le=1_000_000.0),
    refresh: bool = Query(False, description="Bypass backtest price cache"),
) -> dict[str, Any]:
    symbol = _validate_ticker(ticker)
    try:
        return backtest_service.run_strategy_backtest(
            symbol,
            days=days,
            initial_capital=initial_capital,
            force_refresh=refresh,
        )
    except predict_service.PriceDataUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


# ---------------------------------------------------------------------------
# Virtual Paper Trading Portfolio ($10,000 Demo Wallet)
# ---------------------------------------------------------------------------
@app.get("/api/portfolio", response_model=PortfolioResponse, tags=["Paper Trading"])
def get_portfolio() -> dict[str, Any]:
    return portfolio_service.get_portfolio_snapshot(database)


@app.post("/api/portfolio/trade", response_model=TradeExecutionResponse, tags=["Paper Trading"])
def place_paper_trade(payload: TradeRequest) -> dict[str, Any]:
    symbol = _validate_ticker(payload.ticker)
    try:
        return portfolio_service.execute_paper_trade(
            database,
            ticker=symbol,
            side=payload.side,
            shares=payload.shares,
            amount_usd=payload.amount_usd,
            note=payload.note,
        )
    except portfolio_service.PaperTradeError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except predict_service.PriceDataUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/api/portfolio/reset", response_model=PortfolioResponse, tags=["Paper Trading"])
def reset_portfolio() -> dict[str, Any]:
    return portfolio_service.reset_paper_portfolio(database)
