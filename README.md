# Stock Price Analyzer — AI Market Intelligence & Paper Trading Terminal

A full-stack AI stock analysis, next-day price forecasting, FinBERT news sentiment, risk scoring, strategy backtesting, and virtual paper trading platform for **AAPL, MSFT, NVDA, GOOGL, and TSLA**.

> **Disclaimer:** This is an educational/academic AI project and is **not financial advice**. Stock markets are uncertain and no forecast accuracy is guaranteed.

---

## Key Features

- **Real-Time Intraday Quotes + Settled ML Parity:** Fetches live Yahoo Finance intraday quotes (`regularMarketPrice`, day range, volume, and US market session state) for display while keeping the ML models strictly fed by completed daily candles.
- **Next-Day Price Forecasting:** Trains and compares `LinearRegression`, `DecisionTree`, and `XGBoost` across 9 OHLCV and technical features (`Open`, `High`, `Low`, `Close`, `Volume`, `MA_5`, `MA_10`, `Daily_Return`, `Volatility_5`), displaying predicted next close and a `±1 RMSE` estimate corridor.
- **FinBERT News Sentiment Engine:** Pulls live company headlines from **Finnhub** and scores them in batches with **ProsusAI/FinBERT** (`[-1.0, +1.0]` continuous sentiment score + headline dispersion).
- **Deterministic 0–100 Risk Engine:** Combines 20-day annualized historical volatility (`0–50 pts`), news sentiment risk (`0–30 pts`), and projected move magnitude (`0–20 pts`) into a transparent **Low / Medium / High** risk profile.
- **Explainable Trading Agent:** Synthesizes price forecast, FinBERT sentiment, and risk tier into an explainable **Buy / Hold / Sell** recommendation with plain-English rationale.
- **Strategy Backtesting (Equity Curve):** Zero-look-ahead simulation over `30D / 60D / 90D` comparing the AI Agent's Buy/Hold/Sell equity curve against a passive **Buy & Hold** benchmark (Alpha, Max Drawdown, Sharpe Ratio, Win Rate, and trade execution log).
- **Virtual Paper Trading Portfolio ($10,000 Demo Wallet):** Buy and sell supported stocks (by dollars or shares) at live market prices, track real-time unrealized & locked realized P&L, view portfolio allocation, and persist trades in **MongoDB** (with automatic in-memory fallback if MongoDB is offline).
- **Prediction History & Accuracy Tracking:** Archives past analyses and news in MongoDB and automatically scores past predictions against actual next-day closing prices.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, Vite 8, Tailwind CSS v4, Recharts, Lucide Icons |
| **Backend** | Python 3.10+, FastAPI, Uvicorn, Pydantic |
| **ML & NLP** | scikit-learn, XGBoost, PyTorch, HuggingFace Transformers (`ProsusAI/finbert`), pandas, NumPy |
| **Market Data** | Yahoo Finance (`v8` chart API / `yfinance`), Finnhub Company News API |
| **Database** | MongoDB (PyMongo — local or Atlas; optional at runtime) |
| **Testing** | pytest, httpx, mongomock |

---

## Project Structure

```text
Stock_price_analyzer/
├── backend/
│   ├── main.py                # FastAPI app & REST endpoints
│   ├── config.py              # Environment-driven configuration
│   ├── schemas.py             # Pydantic request/response contracts
│   ├── predict_service.py     # Live Yahoo Finance quotes + ML inference
│   ├── sentiment_service.py   # Finnhub news fetcher + FinBERT scorer
│   ├── risk_service.py        # 0–100 volatility/sentiment/move risk engine
│   ├── agent_rules.py         # Transparent Buy / Hold / Sell rules
│   ├── backtest_service.py    # Historical strategy backtesting engine
│   ├── portfolio_service.py   # $10,000 virtual paper trading wallet
│   ├── database.py            # MongoDB persistence (+ memory fallback)
│   ├── saved_models/          # Trained .joblib models & model_metrics.json
│   └── tests/                 # Automated pytest suite
├── frontend/
│   ├── src/
│   │   ├── App.jsx            # Main terminal layout & live quote polling
│   │   ├── components/        # Dashboard, Charts, Backtesting, Paper Trading UI
│   │   ├── services/api.js    # Backend REST client
│   │   └── utils/formatters.js
│   └── package.json
├── data/                      # Historical CSV snapshots & data fetcher
├── training/                  # Preprocessing & model training notebooks
├── requirements.txt
└── .env.example
```

---

## Prerequisites

- **Python 3.10+**
- **Node.js 18+** & **npm**
- **Finnhub API Key** (free tier at https://finnhub.io/register) — optional; neutral fallback is used if omitted
- **MongoDB** (local `mongodb://localhost:27017` or MongoDB Atlas) — optional; history & paper trading degrade gracefully if offline

---

## How to Run the Project

### 1. Clone the Repository
```bash
git clone https://github.com/<your-username>/Stock_price_analyzer.git
cd Stock_price_analyzer
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env` in the repository root and add your values:

**Windows (PowerShell):**
```powershell
Copy-Item .env.example .env
```

**macOS / Linux:**
```bash
cp .env.example .env
```

Update `.env`:
```env
FINNHUB_API_KEY=your_finnhub_api_key_here
MONGODB_URI=mongodb://localhost:27017
MONGODB_DB_NAME=stock_price_analyzer
CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,http://127.0.0.1:3000
PRELOAD_FINBERT=true
```

### 3. Set Up & Start the Backend (Terminal 1)

**Windows (PowerShell):**
```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn backend.main:app --reload --port 8000
```

**macOS / Linux:**
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn backend.main:app --reload --port 8000
```

> **Note:** Always run `uvicorn` from the **repository root** (not inside `backend/`). On first startup, `ProsusAI/finbert` (~438 MB) downloads once into your HuggingFace cache.
>
> - Swagger API Docs: http://127.0.0.1:8000/docs
> - Health Check: http://127.0.0.1:8000/api/health

### 4. Set Up & Start the Frontend (Terminal 2)

Open a **second terminal** from the repository root:
```bash
cd frontend
npm install
npm run dev
```

Open the app in your browser at **http://localhost:5173**.

---

## API Endpoints Overview

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Service, ML models, MongoDB, and FinBERT status |
| `GET` | `/api/stocks` | Supported tickers and out-of-sample model benchmarks |
| `GET` | `/api/predict/{ticker}` | Live intraday quote + next-day ML price forecast |
| `GET` | `/api/sentiment/{ticker}` | Finnhub news + FinBERT sentiment breakdown |
| `GET` | `/api/analyze/{ticker}` | Unified forecast + sentiment + risk + Buy/Hold/Sell (saved to MongoDB) |
| `GET` | `/api/history/{ticker}` | Past analyses scored against actual next-day closes |
| `GET` | `/api/news/{ticker}` | Archived FinBERT-scored headlines |
| `GET` | `/api/backtest/{ticker}` | Historical AI Agent vs Buy & Hold equity curve (`days`, `initial_capital`) |
| `GET` | `/api/portfolio` | Virtual paper trading wallet, open positions & live P&L |
| `POST` | `/api/portfolio/trade` | Execute a simulated `BUY` or `SELL` order at live market price |
| `POST` | `/api/portfolio/reset` | Reset demo wallet back to `$10,000.00` cash |

---

## Running Tests

From the repository root (with `.venv` activated):

```bash
python -m pytest backend/tests -v
```

To verify the frontend production build:
```bash
cd frontend
npm run build
```

---

## Academic License Notice

This project uses the pretrained `ProsusAI/finbert` model for educational and non-commercial research purposes in compliance with the **CC BY-NC-SA 4.0** license.
