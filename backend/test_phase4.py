"""
Phase 4 Standalone Verification Script (`python backend/test_phase4.py`)

Runs three end-to-end checks before Phase 5 (FastAPI) integration:
1. Offline FinBERT singleton & batch scoring test (compares 1st vs. 2nd call speed).
2. Live Finnhub news sentiment + TTL cache test (or graceful missing_api_key fallback).
3. Deterministic 0-100 Risk Engine test using NVDA's last 20 Daily_Return values.
"""

from __future__ import annotations

import json
from pathlib import Path
import sys
import time

import pandas as pd

# Ensure repository root is importable regardless of current working directory
PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from backend.risk_service import calculate_risk_profile  # noqa: E402
from backend.sentiment_service import (  # noqa: E402
    analyze_stock_sentiment,
    score_headlines_batch,
)


def run_check_1_finbert_singleton() -> None:
    """Check 1: Score 3 sample headlines twice to verify FinBERT accuracy & singleton caching."""
    print("=" * 76)
    print("CHECK 1: FinBERT Singleton & Offline Batch Scoring Test")
    print("=" * 76)

    sample_headlines = [
        "NVIDIA reports record quarterly data center revenue and raises full-year guidance",
        "Company faces federal antitrust lawsuit as quarterly earnings miss Wall Street estimates",
        "Board of directors schedules annual shareholder meeting for next month",
    ]

    t0 = time.perf_counter()
    first_pass = score_headlines_batch(sample_headlines)
    first_elapsed = time.perf_counter() - t0

    t1 = time.perf_counter()
    second_pass = score_headlines_batch(sample_headlines)
    second_elapsed = time.perf_counter() - t1

    speedup = first_elapsed / max(second_elapsed, 1e-6)
    print(f"First call  (loads ProsusAI/finbert + batch inference) : {first_elapsed:.3f}s")
    print(f"Second call (reuses RAM singleton + batch inference)   : {second_elapsed:.3f}s")
    print(f"Singleton speedup factor                               : {speedup:.1f}x faster\n")

    for item in second_pass:
        print(
            f"  [{item['label'].upper():<8} | score={item['score']:+.4f} | "
            f"conf={item['confidence']:.4f}] {item['headline']}"
        )

    assert len(second_pass) == 3, "Expected 3 scored headlines."
    assert second_pass[0]["label"] == "positive" and second_pass[0]["score"] > 0.0
    assert second_pass[1]["label"] == "negative" and second_pass[1]["score"] < 0.0
    assert second_pass[2]["label"] == "neutral"
    assert first_pass == second_pass, "Deterministic FinBERT outputs differed across calls!"
    print("\n[PASS] Check 1 succeeded: FinBERT singleton stayed in RAM and classified all 3 tones accurately.\n")


def run_check_2_finnhub_sentiment() -> dict:
    """Check 2: Query live Finnhub sentiment for NVDA (or verify graceful missing_api_key fallback)."""
    print("=" * 76)
    print("CHECK 2: Live Finnhub News Fetcher + TTL Cache / Fallback Test (NVDA)")
    print("=" * 76)

    sentiment = analyze_stock_sentiment("NVDA", days=7, max_headlines=12)
    print(f"Status               : {sentiment['status']}")
    print(f"Cached               : {sentiment['cached']}")
    print(f"Article Count        : {sentiment['article_count']}")
    print(f"Average Score        : {sentiment['average_score']:+.4f}")
    print(f"Overall Sentiment    : {sentiment['overall_sentiment']}")
    print(f"Sentiment Dispersion : {sentiment['sentiment_dispersion']:.4f}")
    print(f"Label Counts         : {sentiment['counts']}")
    if sentiment.get("warning"):
        print(f"Warning              : {sentiment['warning']}")

    if sentiment["status"] == "ok":
        print("\nTop 3 Scored NVDA Headlines:")
        for idx, art in enumerate(sentiment["articles"][:3], start=1):
            print(
                f"  {idx}. [{art['label'].upper():<8} | {art['score']:+.4f}] "
                f"({art['published_at']} - {art['source']}) {art['headline']}"
            )

        # Verify second immediate lookup hits the 15-minute in-memory TTL cache
        t_cache = time.perf_counter()
        cached_sentiment = analyze_stock_sentiment("NVDA", days=7, max_headlines=12)
        cache_ms = (time.perf_counter() - t_cache) * 1000.0
        assert cached_sentiment["cached"] is True, "Expected second lookup to hit TTL cache!"
        print(f"\nSecond NVDA lookup served from 15-min TTL cache in {cache_ms:.2f} ms (cached=True).")
    else:
        # Verify safe fallback contract when API key is missing or Finnhub is unreachable
        assert sentiment["average_score"] == 0.0
        assert sentiment["overall_sentiment"] == "Neutral"
        assert sentiment["article_count"] == 0
        assert sentiment["articles"] == []

    print("\n[PASS] Check 2 succeeded without unhandled exceptions.\n")
    return sentiment


def run_check_3_risk_engine(sentiment: dict) -> None:
    """Check 3: Combine NVDA's last 20 Daily_Return values with sentiment into a 0-100 Risk Profile."""
    print("=" * 76)
    print("CHECK 3: Deterministic 0-100 Risk Analysis Engine Test (NVDA)")
    print("=" * 76)

    processed_csv = PROJECT_ROOT / "data" / "processed_stocks.csv"
    if not processed_csv.exists():
        raise FileNotFoundError(f"Missing Phase 2 dataset at {processed_csv}")

    df = pd.read_csv(processed_csv)
    nvda_df = df[df["Ticker"] == "NVDA"].sort_values("Date", ascending=True)
    last_20_returns = nvda_df["Daily_Return"].tail(20).astype(float).tolist()
    assert len(last_20_returns) == 20, f"Expected 20 NVDA daily returns, got {len(last_20_returns)}"

    sample_predicted_change_pct = 1.8
    risk_profile = calculate_risk_profile(
        daily_returns=last_20_returns,
        sentiment_score=float(sentiment["average_score"]),
        sentiment_dispersion=float(sentiment["sentiment_dispersion"]),
        predicted_change_pct=sample_predicted_change_pct,
        news_status=str(sentiment["status"]),
    )

    print(json.dumps(risk_profile, indent=2))

    assert 0 <= risk_profile["risk_score"] <= 100
    assert risk_profile["risk_level"] in {"Low", "Medium", "High"}
    assert 2 <= len(risk_profile["reasons"]) <= 4
    print("\n[PASS] Check 3 succeeded: Risk Profile JSON validated cleanly.")
    print("=" * 76)


if __name__ == "__main__":
    run_check_1_finbert_singleton()
    nvda_sentiment = run_check_2_finnhub_sentiment()
    run_check_3_risk_engine(nvda_sentiment)
