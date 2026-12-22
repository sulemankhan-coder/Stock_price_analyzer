"""Shared pytest fixtures for the Phase 5 backend (offline, no FinBERT download, no real MongoDB)."""

from __future__ import annotations

import os
from pathlib import Path
import sys

import pytest

# Must be set before backend.config is imported
os.environ["PRELOAD_FINBERT"] = "false"

PROJECT_ROOT = Path(__file__).resolve().parents[2]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

import mongomock  # noqa: E402

from backend import backtest_service, predict_service, sentiment_service  # noqa: E402
from backend.database import database  # noqa: E402

FAKE_SENTIMENT = {
    "ticker": "AAPL",
    "average_score": 0.42,
    "overall_sentiment": "Positive",
    "sentiment_dispersion": 0.31,
    "article_count": 2,
    "counts": {"positive": 2, "negative": 0, "neutral": 0},
    "articles": [
        {
            "headline": "Apple beats earnings expectations",
            "source": "Reuters",
            "url": "https://example.com/a",
            "published_at": "2026-12-18T14:00:00Z",
            "label": "positive",
            "confidence": 0.95,
            "score": 0.93,
        },
        {
            "headline": "Apple expands buyback program",
            "source": "CNBC",
            "url": "https://example.com/b",
            "published_at": "2026-12-17T14:00:00Z",
            "label": "positive",
            "confidence": 0.7,
            "score": 0.5,
        },
    ],
    "status": "ok",
    "warning": None,
    "cached": False,
}


@pytest.fixture()
def offline_prices(monkeypatch):
    """Force the CSV fallback path so tests are deterministic and need no network."""

    def _no_network(*args, **kwargs):
        raise RuntimeError("network disabled in tests")

    monkeypatch.setattr(predict_service, "_fetch_live_history", _no_network)
    monkeypatch.setattr(backtest_service, "_fetch_extended_yahoo_history", _no_network)
    predict_service._price_cache.clear()
    backtest_service._backtest_price_cache.clear()
    yield
    predict_service._price_cache.clear()
    backtest_service._backtest_price_cache.clear()


@pytest.fixture()
def fake_sentiment(monkeypatch):
    def _fake(ticker, days=7, max_headlines=12, force_refresh=False):
        data = dict(FAKE_SENTIMENT)
        data["ticker"] = ticker
        return data

    monkeypatch.setattr(sentiment_service, "analyze_stock_sentiment", _fake)


@pytest.fixture()
def mongo():
    database.use_client(mongomock.MongoClient())
    yield database
    database.close()


@pytest.fixture()
def client(offline_prices, fake_sentiment, mongo):
    from fastapi.testclient import TestClient

    from backend.main import app

    with TestClient(app) as test_client:
        yield test_client
