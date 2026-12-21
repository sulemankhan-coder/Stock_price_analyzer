"""
Phase 5: Centralised runtime configuration (Stock_price_analyzer).

All settings are read from environment variables (optionally loaded from the
repository-root `.env`) so no secrets are ever hard-coded.
"""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parent.parent
BACKEND_DIR = PROJECT_ROOT / "backend"
DATA_DIR = PROJECT_ROOT / "data"
SAVED_MODELS_DIR = BACKEND_DIR / "saved_models"
METRICS_PATH = SAVED_MODELS_DIR / "model_metrics.json"
RAW_PRICES_CSV = DATA_DIR / "all_prices.csv"

load_dotenv(dotenv_path=PROJECT_ROOT / ".env")


def _env_bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _env_list(name: str, default: list[str]) -> list[str]:
    raw = os.getenv(name)
    if not raw:
        return default
    return [item.strip() for item in raw.split(",") if item.strip()]


# The 5 tickers the Phase 3 models were trained on (order used by the UI selector)
SUPPORTED_TICKERS: list[str] = ["AAPL", "MSFT", "NVDA", "GOOGL", "TSLA"]

COMPANY_NAMES: dict[str, str] = {
    "AAPL": "Apple Inc.",
    "MSFT": "Microsoft Corporation",
    "NVDA": "NVIDIA Corporation",
    "GOOGL": "Alphabet Inc. (Google)",
    "TSLA": "Tesla, Inc.",
}

# --- MongoDB (local MongoDB or MongoDB Atlas connection string) ---------------
MONGODB_URI: str = os.getenv("MONGODB_URI", "mongodb://localhost:27017")
MONGODB_DB_NAME: str = os.getenv("MONGODB_DB_NAME", "stock_price_analyzer")
MONGODB_TIMEOUT_MS: int = int(os.getenv("MONGODB_TIMEOUT_MS", "2000"))

# --- Live price window ---------------------------------------------------------
# 3 months (~60 trading days) gives MA_10 warm-up + 20 risk returns + 30 chart rows.
LIVE_PRICE_PERIOD: str = os.getenv("LIVE_PRICE_PERIOD", "3mo")
LIVE_PRICE_TIMEOUT_SECONDS: float = float(os.getenv("LIVE_PRICE_TIMEOUT_SECONDS", "8"))
CHART_HISTORY_DAYS: int = int(os.getenv("CHART_HISTORY_DAYS", "30"))
RISK_RETURN_WINDOW: int = 20
PRICE_CACHE_TTL_SECONDS: int = int(os.getenv("PRICE_CACHE_TTL_SECONDS", "300"))

# --- Signal thresholds -------------------------------------------------------
# +/-0.5% predicted move is the boundary between Bullish/Neutral/Bearish.
DIRECTION_THRESHOLD_PCT: float = float(os.getenv("DIRECTION_THRESHOLD_PCT", "0.5"))

# --- Web / CORS ----------------------------------------------------------------
CORS_ORIGINS: list[str] = _env_list(
    "CORS_ORIGINS",
    [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
)

# Warm FinBERT in a background thread at startup so the first /analyze is fast.
PRELOAD_FINBERT: bool = _env_bool("PRELOAD_FINBERT", True)
