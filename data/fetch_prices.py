"""
Phase 1: Stock Market Data Collection (Stock_price_analyzer)

Fetches 3 years of daily historical OHLCV market data for 5 target US equities
using yfinance and saves a clean, timezone-naive dataset to data/all_prices.csv.
Also provides `fetch_recent_prices()` with an automatic offline CSV fallback
for the Phase 5 FastAPI hybrid runtime architecture.
"""

import os
import sys
import time
import pandas as pd
import yfinance as yf

# Target US stock tickers for the capstone project
TICKERS = ["AAPL", "MSFT", "NVDA", "GOOGL", "TSLA"]

# Exact column schema and order required by downstream phases
COLUMNS = ["Date", "Ticker", "Open", "High", "Low", "Close", "Volume"]

# Path-independent output location (always points to Stock_price_analyzer/data/all_prices.csv)
DATA_DIR = os.path.dirname(os.path.abspath(__file__))
OUTPUT_CSV = os.path.join(DATA_DIR, "all_prices.csv")


def _format_history_df(raw_df: pd.DataFrame, symbol: str) -> pd.DataFrame:
    """
    Normalize a raw yfinance history DataFrame into the canonical project schema:
    - Columns in exact order: ["Date", "Ticker", "Open", "High", "Low", "Close", "Volume"]
    - Timezone-naive "YYYY-MM-DD" strings in the Date column
    - Deduplicated and sorted chronologically by Ticker and Date
    """
    df = raw_df.copy()

    # Strip exchange timezone on the DatetimeIndex before resetting index
    # so NYSE trading calendar dates stay intact without UTC date-shifting.
    if "Date" not in df.columns:
        if isinstance(df.index, pd.DatetimeIndex) and df.index.tz is not None:
            df.index = df.index.tz_localize(None)
        df.index.name = "Date"
        df = df.reset_index()

    # Convert Date to timezone-naive YYYY-MM-DD strings
    dates = pd.to_datetime(df["Date"])
    if getattr(dates.dt, "tz", None) is not None:
        dates = dates.dt.tz_localize(None)
    df["Date"] = dates.dt.strftime("%Y-%m-%d")

    # Tag company ticker and verify required columns exist
    df["Ticker"] = symbol.strip().upper()
    missing_cols = [col for col in COLUMNS if col not in df.columns]
    if missing_cols:
        raise KeyError(f"Missing expected columns for {symbol}: {missing_cols}")

    # Keep only required columns in exact order, deduplicate, and sort chronologically
    df = df[COLUMNS]
    df = df.drop_duplicates(subset=["Ticker", "Date"], keep="last")
    df = df.sort_values(by=["Ticker", "Date"]).reset_index(drop=True)
    return df


def fetch_recent_prices(ticker: str, period: str = "15d") -> pd.DataFrame:
    """
    Fetch the latest trading days for a single ticker from Yahoo Finance.

    Hybrid Runtime Fallback (for Phase 5 FastAPI backend):
    If Yahoo Finance raises an error or returns empty data (e.g., network outage
    or API rate limit), automatically fall back to the last 15 rows for `ticker`
    stored in `data/all_prices.csv`.
    """
    symbol = ticker.strip().upper()

    try:
        recent_raw = yf.Ticker(symbol).history(period=period, interval="1d")
        if recent_raw is not None and not recent_raw.empty:
            return _format_history_df(recent_raw, symbol)
        print(
            f"[WARNING] Live yfinance fetch returned empty data for {symbol}. "
            f"Falling back to last 15 rows from {OUTPUT_CSV}."
        )
    except Exception as exc:
        print(
            f"[WARNING] Live yfinance fetch failed for {symbol} ({exc}). "
            f"Falling back to last 15 rows from {OUTPUT_CSV}."
        )

    # Offline fallback to local CSV snapshot
    if not os.path.exists(OUTPUT_CSV):
        print(f"[ERROR] Fallback dataset not found at {OUTPUT_CSV}.")
        return pd.DataFrame(columns=COLUMNS)

    cached_df = pd.read_csv(OUTPUT_CSV)
    ticker_df = cached_df[cached_df["Ticker"].astype(str).str.upper() == symbol].copy()
    if ticker_df.empty:
        print(f"[WARNING] No fallback rows found for {symbol} in {OUTPUT_CSV}.")
        return pd.DataFrame(columns=COLUMNS)

    ticker_df["Date"] = pd.to_datetime(ticker_df["Date"]).dt.strftime("%Y-%m-%d")
    ticker_df = (
        ticker_df[COLUMNS]
        .sort_values(by=["Ticker", "Date"])
        .tail(15)
        .reset_index(drop=True)
    )
    return ticker_df


def print_verification_summary(df: pd.DataFrame, output_path: str) -> None:
    """
    Print a per-ticker verification summary showing row count, start date,
    end date, and null-value count.
    """
    print("\n" + "=" * 72)
    print("PHASE 1 DATA VERIFICATION SUMMARY")
    print("=" * 72)
    print(f"{'Ticker':<8} {'Rows':<8} {'Start Date':<14} {'End Date':<14} {'Null Values':<12}")
    print("-" * 72)

    for symbol in TICKERS:
        sub_df = df[df["Ticker"] == symbol]
        if sub_df.empty:
            print(f"{symbol:<8} {0:<8} {'MISSING':<14} {'MISSING':<14} {'N/A':<12}")
        else:
            row_count = len(sub_df)
            start_date = sub_df["Date"].min()
            end_date = sub_df["Date"].max()
            null_count = int(sub_df.isna().sum().sum())
            print(
                f"{symbol:<8} {row_count:<8} {start_date:<14} {end_date:<14} {null_count:<12}"
            )

    total_nulls = int(df.isna().sum().sum())
    print("-" * 72)
    print(f"TOTAL: {len(df)} rows across {df['Ticker'].nunique()} tickers | Total Nulls: {total_nulls}")
    print(f"Saved dataset to: {output_path}")
    print("=" * 72)


def fetch_all_prices() -> pd.DataFrame:
    """
    Fetch 3 years of daily historical prices sequentially across TICKERS
    with per-company error handling and a 1-second delay between requests.
    """
    print(f"Starting Phase 1 historical price collection for: {', '.join(TICKERS)}")
    all_frames: list[pd.DataFrame] = []

    for index, symbol in enumerate(TICKERS):
        try:
            print(f"[{index + 1}/{len(TICKERS)}] Fetching 3y daily history for {symbol}...")
            # Use Ticker.history() sequentially instead of yf.download() to avoid multithreading hangs
            raw_df = yf.Ticker(symbol).history(period="3y", interval="1d")

            if raw_df is None or raw_df.empty:
                print(f"  [WARNING] Yahoo Finance returned empty data for {symbol}. Skipping.")
            else:
                clean_df = _format_history_df(raw_df, symbol)
                all_frames.append(clean_df)
                print(
                    f"  -> Collected {len(clean_df)} rows "
                    f"({clean_df['Date'].min()} to {clean_df['Date'].max()})."
                )
        except Exception as exc:
            print(f"  [WARNING] Error fetching {symbol}: {exc}. Continuing with remaining tickers.")
        finally:
            # Pause 1 second between tickers to respect Yahoo Finance rate limits
            if index < len(TICKERS) - 1:
                time.sleep(1)

    if not all_frames:
        print("[ERROR] Failed to collect data for all tickers. Dataset was not overwritten.")
        sys.exit(1)

    # Combine, deduplicate, and sort chronologically by Ticker and Date
    combined_df = pd.concat(all_frames, ignore_index=True)
    combined_df = combined_df.drop_duplicates(subset=["Ticker", "Date"], keep="last")
    combined_df = (
        combined_df[COLUMNS]
        .sort_values(by=["Ticker", "Date"])
        .reset_index(drop=True)
    )

    # Ensure output folder exists and write CSV regardless of caller's working directory
    os.makedirs(DATA_DIR, exist_ok=True)
    combined_df.to_csv(OUTPUT_CSV, index=False)

    print_verification_summary(combined_df, OUTPUT_CSV)
    return combined_df


if __name__ == "__main__":
    fetch_all_prices()
