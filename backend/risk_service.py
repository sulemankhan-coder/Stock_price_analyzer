"""
Phase 4: Deterministic 0-100 Risk Analysis Engine (Stock_price_analyzer)

Combines three transparent, viva-explainable risk dimensions into a 0-100 score:
1. Historical Volatility Risk (0-50 pts): Annualized std dev of daily returns.
2. News Sentiment Risk       (0-30 pts): Bearish sentiment + headline dispersion.
3. Predicted Move Risk       (0-20 pts): Magnitude of projected 1-day % move.
"""

from __future__ import annotations

import math
import statistics
from typing import Any


def _clamp(value: float, low: float, high: float) -> float:
    """Clamp `value` symmetrically within `[low, high]`."""
    return min(high, max(low, value))


def calculate_risk_profile(
    daily_returns: list[float],
    sentiment_score: float,
    sentiment_dispersion: float = 0.0,
    predicted_change_pct: float = 0.0,
    news_status: str = "ok",
) -> dict[str, Any]:
    """
    Compute a deterministic 0-100 risk score, risk tier, component breakdown,
    and plain-English data-backed explanations.

    Component Formulas:
    - Volatility Risk (0-50 pts):
        annualized_vol = std(daily_returns) * sqrt(252)
        Linear mapping from 0.15 (15% -> 0 pts) to 0.65 (65%+ -> 50 pts).
    - Sentiment Risk (0-30 pts):
        negative_penalty   = max(0.0, -sentiment_score) * 20.0   (0-20 pts)
        dispersion_penalty = min(10.0, sentiment_dispersion * 15.0) (0-10 pts)
    - Predicted Move Risk (0-20 pts):
        Linear mapping of abs(predicted_change_pct) from 0.0% (0 pts) to 5.0%+ (20 pts).
    """
    reasons: list[str] = []

    # ------------------------------------------------------------------
    # 1. Volatility Risk (0 - 50 points)
    # ------------------------------------------------------------------
    clean_returns = [
        float(r)
        for r in (daily_returns or [])
        if r is not None and math.isfinite(float(r))
    ]

    if len(clean_returns) >= 2:
        daily_std = float(statistics.stdev(clean_returns))
        annualized_vol = daily_std * math.sqrt(252.0)
        vol_fallback_used = False
    else:
        # Safe fallback (30% annualized baseline) if fewer than 2 return observations exist
        annualized_vol = 0.30
        vol_fallback_used = True

    raw_vol_pts = ((annualized_vol - 0.15) / (0.65 - 0.15)) * 50.0
    volatility_risk = round(_clamp(raw_vol_pts, 0.0, 50.0), 2)
    annualized_vol_pct = round(annualized_vol * 100.0, 2)

    if vol_fallback_used:
        reasons.append(
            f"Insufficient recent return history (<2 days); applied baseline "
            f"{annualized_vol_pct:.1f}% annualized volatility ({volatility_risk:.1f}/50 risk pts)."
        )
    elif annualized_vol >= 0.45:
        reasons.append(
            f"Elevated {len(clean_returns)}-day annualized volatility of {annualized_vol_pct:.1f}% "
            f"indicates wide recent price swings ({volatility_risk:.1f}/50 risk pts)."
        )
    elif annualized_vol >= 0.25:
        reasons.append(
            f"Moderate {len(clean_returns)}-day annualized volatility of {annualized_vol_pct:.1f}% "
            f"reflects normal equity market fluctuations ({volatility_risk:.1f}/50 risk pts)."
        )
    else:
        reasons.append(
            f"Low {len(clean_returns)}-day annualized volatility of {annualized_vol_pct:.1f}% "
            f"signals steady recent price action ({volatility_risk:.1f}/50 risk pts)."
        )

    # ------------------------------------------------------------------
    # 2. News Sentiment Risk (0 - 30 points)
    # ------------------------------------------------------------------
    safe_sent_score = _clamp(float(sentiment_score), -1.0, 1.0)
    safe_dispersion = max(0.0, float(sentiment_dispersion))

    neg_news_penalty = max(0.0, -safe_sent_score) * 20.0
    split_news_penalty = min(10.0, safe_dispersion * 15.0)
    sentiment_risk = round(_clamp(neg_news_penalty + split_news_penalty, 0.0, 30.0), 2)

    if news_status != "ok":
        reasons.append(
            f"Live news sentiment unavailable (status: '{news_status}'); "
            f"sentiment risk evaluated on neutral fallback ({sentiment_risk:.1f}/30 risk pts)."
        )
    else:
        if safe_sent_score < -0.15:
            reasons.append(
                f"Bearish FinBERT news mood (score {safe_sent_score:+.2f}, dispersion {safe_dispersion:.2f}) "
                f"adds downside headline risk ({sentiment_risk:.1f}/30 risk pts)."
            )
        elif safe_sent_score > 0.15:
            reasons.append(
                f"Supportive FinBERT news mood (score {safe_sent_score:+.2f}, dispersion {safe_dispersion:.2f}) "
                f"keeps bearish sentiment penalty at zero ({sentiment_risk:.1f}/30 risk pts)."
            )
        else:
            reasons.append(
                f"Neutral FinBERT news mood (score {safe_sent_score:+.2f}, dispersion {safe_dispersion:.2f}) "
                f"contributes minimal headline risk ({sentiment_risk:.1f}/30 risk pts)."
            )

        if safe_dispersion >= 0.45:
            reasons.append(
                f"High headline sentiment dispersion ({safe_dispersion:.2f}) indicates conflicting "
                f"positive and negative news coverage."
            )

    # ------------------------------------------------------------------
    # 3. Predicted Move Risk (0 - 20 points)
    # ------------------------------------------------------------------
    abs_move_pct = abs(float(predicted_change_pct))
    raw_move_pts = (abs_move_pct / 5.0) * 20.0
    move_risk = round(_clamp(raw_move_pts, 0.0, 20.0), 2)

    if abs_move_pct >= 2.5:
        reasons.append(
            f"Large projected next-day move of {predicted_change_pct:+.2f}% increases "
            f"short-term forecast uncertainty ({move_risk:.1f}/20 risk pts)."
        )
    else:
        reasons.append(
            f"Projected next-day move of {predicted_change_pct:+.2f}% is within a typical "
            f"daily trading band ({move_risk:.1f}/20 risk pts)."
        )

    # ------------------------------------------------------------------
    # Total Risk Score (0 - 100) & Risk Tier
    # ------------------------------------------------------------------
    risk_score = int(_clamp(round(volatility_risk + sentiment_risk + move_risk), 0, 100))

    if risk_score <= 34:
        risk_level = "Low"
    elif risk_score <= 64:
        risk_level = "Medium"
    else:
        risk_level = "High"

    return {
        "risk_score": risk_score,
        "risk_level": risk_level,
        "annualized_volatility_pct": annualized_vol_pct,
        "breakdown": {
            "volatility_risk": volatility_risk,
            "sentiment_risk": sentiment_risk,
            "move_risk": move_risk,
        },
        "reasons": reasons[:4],
    }
