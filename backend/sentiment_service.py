"""
Phase 4: Finnhub News Fetcher & FinBERT Sentiment Engine (Stock_price_analyzer)

Academic License Notice:
    This module uses the pretrained `ProsusAI/finbert` model strictly for
    academic, educational, and non-commercial research purposes as part of the
    CSL325 AI Capstone Project, in compliance with the CC BY-NC-SA 4.0 license.
"""

from __future__ import annotations

import copy
from datetime import datetime, timedelta, timezone
import os
from pathlib import Path
import statistics
import threading
import time
from typing import Any

from dotenv import load_dotenv
import requests

# Resolve repository root .env reliably regardless of current working directory
PROJECT_ROOT = Path(__file__).resolve().parent.parent
ENV_PATH = PROJECT_ROOT / ".env"

FINNHUB_NEWS_URL = "https://finnhub.io/api/v1/company-news"
FINBERT_MODEL_NAME = "ProsusAI/finbert"

# 15-minute (900s) TTL cache to protect Finnhub's free-tier quota (60 req/min)
# and avoid redundant CPU inference on repeated stock lookups.
CACHE_TTL_SECONDS = 900

# Module-level lazy singleton for ProsusAI/finbert (~438 MB weights)
_finbert_pipeline: Any = None
# Guards the one-time model load when FastAPI serves concurrent requests in threads
_finbert_lock = threading.Lock()

# In-memory TTL cache: {(ticker, days, max_headlines): (cached_epoch_sec, result_dict)}
_sentiment_cache: dict[tuple[str, int, int], tuple[float, dict[str, Any]]] = {}

# Common placeholder values treated as unconfigured API keys
_PLACEHOLDER_KEYS = {
    "",
    "your_finnhub_api_key_here",
    "your_api_key_here",
    "changeme",
    "none",
    "null",
}


def get_finbert_pipeline() -> Any:
    """
    Lazy singleton loader for `ProsusAI/finbert` (used strictly for academic /
    non-commercial coursework under CC BY-NC-SA 4.0).

    Loads the ~438 MB transformer weights once on first invocation and keeps
    the pipeline resident in RAM across subsequent requests.
    """
    global _finbert_pipeline
    if _finbert_pipeline is None:
        with _finbert_lock:
            if _finbert_pipeline is None:
                import torch
                from transformers import pipeline

                device = 0 if torch.cuda.is_available() else -1
                _finbert_pipeline = pipeline(
                    "text-classification",
                    model=FINBERT_MODEL_NAME,
                    top_k=None,
                    device=device,
                )
    return _finbert_pipeline


def score_headlines_batch(headlines: list[str]) -> list[dict[str, Any]]:
    """
    Run `ProsusAI/finbert` in a single batch call over a list of headlines.

    For each headline, extracts positive, negative, and neutral probabilities:
        score = round(p_positive - p_negative, 4)   (continuous range [-1.0, +1.0])
        label = argmax class ("positive", "negative", or "neutral")
        confidence = highest class probability rounded to 4 decimals
    """
    if not headlines:
        return []

    classifier = get_finbert_pipeline()
    raw_outputs = classifier(
        headlines,
        truncation=True,
        max_length=512,
    )

    # Normalize shape so both single-headline and multi-headline batches yield list[list[dict]]
    if raw_outputs and isinstance(raw_outputs[0], dict):
        batch_distributions: list[list[dict[str, Any]]] = [raw_outputs]
    else:
        batch_distributions = raw_outputs

    scored: list[dict[str, Any]] = []
    for text, dist in zip(headlines, batch_distributions):
        probs = {str(item["label"]).lower(): float(item["score"]) for item in dist}
        p_pos = probs.get("positive", 0.0)
        p_neg = probs.get("negative", 0.0)
        p_neu = probs.get("neutral", 0.0)

        probs_normalized = {
            "positive": p_pos,
            "negative": p_neg,
            "neutral": p_neu,
        }
        top_label = max(probs_normalized, key=lambda lbl: probs_normalized[lbl])
        confidence = round(probs_normalized[top_label], 4)
        net_score = round(p_pos - p_neg, 4)

        scored.append(
            {
                "headline": text,
                "label": top_label,
                "confidence": confidence,
                "score": net_score,
            }
        )

    return scored


def fetch_company_news(
    ticker: str,
    days: int = 7,
    max_headlines: int = 12,
) -> dict[str, Any]:
    """
    Fetch recent company news headlines from Finnhub for `ticker` over the last `days`.

    Safeguards:
    - Loads `FINNHUB_API_KEY` from `.env` without hardcoding secrets.
    - Filters blank headlines, sorts newest-first by Unix timestamp, deduplicates
      case-insensitively, and slices strictly to `max_headlines` (default 12).
    - Never raises unhandled exceptions; returns structured `status` and `warning`.
    """
    symbol = ticker.strip().upper()
    load_dotenv(dotenv_path=ENV_PATH)
    raw_key = (os.getenv("FINNHUB_API_KEY") or "").strip()

    if raw_key.lower() in _PLACEHOLDER_KEYS or raw_key.lower().startswith("your_"):
        return {
            "status": "missing_api_key",
            "articles": [],
            "warning": (
                "FINNHUB_API_KEY is not configured in .env. "
                "Returning safe neutral sentiment fallback."
            ),
        }

    today_utc = datetime.now(timezone.utc).date()
    start_utc = today_utc - timedelta(days=max(1, int(days)))
    params = {
        "symbol": symbol,
        "from": start_utc.strftime("%Y-%m-%d"),
        "to": today_utc.strftime("%Y-%m-%d"),
        "token": raw_key,
    }

    try:
        response = requests.get(FINNHUB_NEWS_URL, params=params, timeout=10)
    except requests.Timeout:
        return {
            "status": "error",
            "articles": [],
            "warning": f"Finnhub request timed out after 10s for {symbol}.",
        }
    except requests.RequestException as exc:
        return {
            "status": "error",
            "articles": [],
            "warning": f"Network error while querying Finnhub for {symbol}: {exc}",
        }

    if response.status_code == 429:
        return {
            "status": "rate_limited",
            "articles": [],
            "warning": "Finnhub free-tier rate limit reached (HTTP 429). Please retry shortly.",
        }

    if response.status_code != 200:
        return {
            "status": "error",
            "articles": [],
            "warning": f"Finnhub API returned HTTP {response.status_code} for {symbol}.",
        }

    try:
        payload = response.json()
    except ValueError:
        return {
            "status": "error",
            "articles": [],
            "warning": f"Finnhub returned invalid JSON for {symbol}.",
        }

    if not isinstance(payload, list) or not payload:
        return {
            "status": "no_news",
            "articles": [],
            "warning": f"No Finnhub news articles found for {symbol} over the past {days} days.",
        }

    # Filter out blank headlines and sort newest-first by Unix timestamp
    valid_items = [
        item
        for item in payload
        if isinstance(item, dict) and str(item.get("headline") or "").strip()
    ]
    valid_items.sort(key=lambda item: int(item.get("datetime") or 0), reverse=True)

    # Deduplicate by case-insensitive stripped headline while preserving newest-first order
    seen_headlines: set[str] = set()
    cleaned_articles: list[dict[str, Any]] = []
    cap = max(1, int(max_headlines))

    for item in valid_items:
        headline_clean = str(item.get("headline", "")).strip()
        dedup_key = headline_clean.lower()
        if dedup_key in seen_headlines:
            continue
        seen_headlines.add(dedup_key)

        unix_ts = int(item.get("datetime") or 0)
        if unix_ts > 0:
            published_iso = datetime.fromtimestamp(unix_ts, tz=timezone.utc).strftime(
                "%Y-%m-%dT%H:%M:%SZ"
            )
        else:
            published_iso = ""

        cleaned_articles.append(
            {
                "headline": headline_clean,
                "source": str(item.get("source") or "Unknown").strip(),
                "url": str(item.get("url") or "").strip(),
                "published_at": published_iso,
            }
        )

        if len(cleaned_articles) >= cap:
            break

    if not cleaned_articles:
        return {
            "status": "no_news",
            "articles": [],
            "warning": f"No valid non-empty news headlines found for {symbol}.",
        }

    return {
        "status": "ok",
        "articles": cleaned_articles,
        "warning": None,
    }


def _build_fallback_sentiment(
    symbol: str,
    status: str,
    warning: str | None,
    cached: bool = False,
) -> dict[str, Any]:
    """Construct a safe zeroed/neutral sentiment payload when news cannot be scored."""
    return {
        "ticker": symbol,
        "average_score": 0.0,
        "overall_sentiment": "Neutral",
        "sentiment_dispersion": 0.0,
        "article_count": 0,
        "counts": {"positive": 0, "negative": 0, "neutral": 0},
        "articles": [],
        "status": status,
        "warning": warning,
        "cached": cached,
    }


def analyze_stock_sentiment(
    ticker: str,
    days: int = 7,
    max_headlines: int = 12,
    force_refresh: bool = False,
) -> dict[str, Any]:
    """
    Fetch recent Finnhub headlines for `ticker`, score them in a single batch
    with `ProsusAI/finbert`, and return aggregated sentiment metrics.

    Uses a 15-minute (900s) in-memory TTL cache keyed by `(ticker, days, max_headlines)`
    unless `force_refresh=True`.
    """
    symbol = ticker.strip().upper()
    days_int = max(1, int(days))
    cap_int = max(1, int(max_headlines))
    cache_key = (symbol, days_int, cap_int)

    if not force_refresh and cache_key in _sentiment_cache:
        cached_at, cached_payload = _sentiment_cache[cache_key]
        if (time.time() - cached_at) < CACHE_TTL_SECONDS:
            hit_copy = copy.deepcopy(cached_payload)
            hit_copy["cached"] = True
            return hit_copy

    news_result = fetch_company_news(
        ticker=symbol,
        days=days_int,
        max_headlines=cap_int,
    )
    status = news_result["status"]
    raw_articles = news_result["articles"]

    if status != "ok" or not raw_articles:
        fallback = _build_fallback_sentiment(
            symbol=symbol,
            status=status,
            warning=news_result.get("warning"),
            cached=False,
        )
        # Cache legitimate empty-news windows, but do not lock in transient errors/missing key
        if status == "no_news":
            _sentiment_cache[cache_key] = (time.time(), copy.deepcopy(fallback))
        return fallback

    headlines = [article["headline"] for article in raw_articles]
    finbert_scores = score_headlines_batch(headlines)

    scored_articles: list[dict[str, Any]] = []
    counts = {"positive": 0, "negative": 0, "neutral": 0}
    scores_list: list[float] = []

    for meta, scored in zip(raw_articles, finbert_scores):
        lbl = scored["label"]
        scr = float(scored["score"])
        counts[lbl] = counts.get(lbl, 0) + 1
        scores_list.append(scr)

        scored_articles.append(
            {
                "headline": meta["headline"],
                "source": meta["source"],
                "url": meta["url"],
                "published_at": meta["published_at"],
                "label": lbl,
                "confidence": scored["confidence"],
                "score": scr,
            }
        )

    avg_score = round(sum(scores_list) / len(scores_list), 4)
    if avg_score > 0.15:
        overall_sentiment = "Positive"
    elif avg_score < -0.15:
        overall_sentiment = "Negative"
    else:
        overall_sentiment = "Neutral"

    # Standard deviation across article scores captures conflicting/split news coverage
    dispersion = (
        round(float(statistics.stdev(scores_list)), 4)
        if len(scores_list) >= 2
        else 0.0
    )

    result: dict[str, Any] = {
        "ticker": symbol,
        "average_score": avg_score,
        "overall_sentiment": overall_sentiment,
        "sentiment_dispersion": dispersion,
        "article_count": len(scored_articles),
        "counts": counts,
        "articles": scored_articles,
        "status": "ok",
        "warning": None,
        "cached": False,
    }

    _sentiment_cache[cache_key] = (time.time(), copy.deepcopy(result))
    return result
