"""
Phase 5: Pydantic response schemas (Stock_price_analyzer).

These models document the JSON contract in Swagger UI (/docs) and give the
Phase 6 React frontend a stable, typed payload shape.
"""

from __future__ import annotations

from typing import Optional

from pydantic import BaseModel, Field


class ModelMetrics(BaseModel):
    test_rmse: Optional[float] = None
    test_mae: Optional[float] = None
    test_r2: Optional[float] = None
    directional_accuracy: Optional[float] = Field(None, description="% of test days with correct up/down call")


class StockInfo(BaseModel):
    ticker: str
    company_name: str
    model_name: str
    metrics: ModelMetrics


class StocksResponse(BaseModel):
    count: int
    feature_columns: list[str]
    stocks: list[StockInfo]


class HealthResponse(BaseModel):
    status: str = Field(..., description="'ok' when all models load, else 'degraded'")
    supported_tickers: list[str]
    models_loaded: dict[str, bool]
    database: str = Field(..., description="'connected' or 'unavailable'")
    database_error: Optional[str] = None
    finbert_loaded: bool
    finnhub_key_configured: bool


class HistoryPoint(BaseModel):
    date: str
    open: Optional[float] = None
    high: Optional[float] = None
    low: Optional[float] = None
    close: Optional[float] = None
    volume: Optional[int] = None
    ma_5: Optional[float] = None
    ma_10: Optional[float] = None


class EstimateRange(BaseModel):
    low: float
    high: float
    basis: str


class LiveQuote(BaseModel):
    price: float = Field(
        ...,
        description="Latest market trade price (real-time intraday while US market is open)",
    )
    change: Optional[float] = Field(
        None, description="Dollar change vs previous settled closing price"
    )
    change_pct: Optional[float] = Field(
        None, description="Percentage change vs previous settled closing price"
    )
    day_high: Optional[float] = None
    day_low: Optional[float] = None
    volume: Optional[int] = None
    quoted_at: Optional[str] = Field(None, description="ISO-8601 UTC timestamp of the live quote")
    market_state: str = Field(..., description="'REGULAR', 'PRE', 'POST', or 'CLOSED'")
    is_intraday: bool = Field(
        ...,
        description="True when live quote reflects an active/unsettled session ahead of current_close",
    )


class PredictionResponse(BaseModel):
    ticker: str
    company_name: str
    model_name: str
    data_source: str = Field(..., description="'live_yfinance' or 'cached_csv'")
    data_warning: Optional[str] = None
    excluded_intraday_bar: bool = Field(..., description="True if today's unfinished candle was ignored")
    as_of_date: str
    target_date: str = Field(..., description="Estimated next trading day (weekends skipped)")
    current_close: float = Field(..., description="Last settled daily closing price (ML model input)")
    live_quote: Optional[LiveQuote] = Field(
        None,
        description="Real-time intraday quote shown alongside current_close; never fed to the daily ML model",
    )
    predicted_close: float
    predicted_change: float
    predicted_change_pct: float
    direction: str = Field(..., description="Bullish / Bearish / Neutral (+/-0.5% threshold)")
    estimate_range: EstimateRange
    latest_features: dict[str, Optional[float]]
    model_metrics: ModelMetrics
    daily_returns: list[float]
    history: list[HistoryPoint]


class ScoredArticle(BaseModel):
    headline: str
    source: Optional[str] = None
    url: Optional[str] = None
    published_at: Optional[str] = None
    label: Optional[str] = None
    confidence: Optional[float] = None
    score: Optional[float] = None


class SentimentCounts(BaseModel):
    positive: int = 0
    negative: int = 0
    neutral: int = 0


class SentimentResponse(BaseModel):
    ticker: str
    average_score: float
    overall_sentiment: str
    sentiment_dispersion: float
    article_count: int
    counts: SentimentCounts
    articles: list[ScoredArticle]
    status: str
    warning: Optional[str] = None
    cached: bool


class RiskBreakdown(BaseModel):
    volatility_risk: float
    sentiment_risk: float
    move_risk: float


class RiskProfile(BaseModel):
    risk_score: int
    risk_level: str
    annualized_volatility_pct: float
    breakdown: RiskBreakdown
    reasons: list[str]


class TradingSignal(BaseModel):
    signal: str = Field(..., description="Buy / Hold / Sell")
    rationale: str
    rule_triggered: str
    factors: list[str]
    disclaimer: str


class AnalysisResponse(BaseModel):
    ticker: str
    generated_at: str
    analysis_id: Optional[str] = Field(None, description="MongoDB id (null if DB unavailable)")
    database: str
    prediction: PredictionResponse
    sentiment: SentimentResponse
    risk: RiskProfile
    trading_signal: TradingSignal


class Outcome(BaseModel):
    actual_close: float
    actual_change_pct: float
    abs_error: float
    direction_correct: bool


class AnalysisRecord(BaseModel):
    id: str
    ticker: str
    created_at: str
    as_of_date: str
    target_date: str
    model_name: Optional[str] = None
    data_source: Optional[str] = None
    current_close: float
    predicted_close: float
    predicted_change_pct: float
    direction: str
    signal: str
    risk_score: int
    risk_level: str
    sentiment_score: float
    overall_sentiment: str
    news_status: str
    article_count: int
    outcome: Optional[Outcome] = None


class HistoryResponse(BaseModel):
    ticker: str
    database: str
    count: int
    evaluated_count: int
    direction_hit_rate_pct: Optional[float] = None
    mean_abs_error: Optional[float] = None
    records: list[AnalysisRecord]


class NewsArchiveResponse(BaseModel):
    ticker: str
    database: str
    count: int
    articles: list[ScoredArticle]


# ---------------------------------------------------------------------------
# Strategy Backtesting (Equity Curve)
# ---------------------------------------------------------------------------
class BacktestPoint(BaseModel):
    date: str
    close: float
    agent_equity: float
    buy_hold_equity: float
    agent_return_pct: float
    buy_hold_return_pct: float
    signal: str
    position: str = Field(..., description="'LONG' or 'CASH'")
    trade_action: Optional[str] = Field(None, description="'BUY', 'SELL', or null")


class BacktestTrade(BaseModel):
    date: str
    action: str = Field(..., description="'BUY' or 'SELL'")
    price: float
    shares: float
    value: float
    signal: str
    predicted_change_pct: float
    risk_level: str
    pnl: Optional[float] = None
    pnl_pct: Optional[float] = None


class BacktestResponse(BaseModel):
    ticker: str
    company_name: str
    model_name: str
    data_source: str
    data_warning: Optional[str] = None
    days_requested: int
    trading_days: int
    start_date: str
    end_date: str
    initial_capital: float
    agent_final_equity: float
    agent_pnl: float
    agent_return_pct: float
    buy_hold_final_equity: float
    buy_hold_pnl: float
    buy_hold_return_pct: float
    alpha_pct: float
    agent_max_drawdown_pct: float
    buy_hold_max_drawdown_pct: float
    agent_sharpe: float
    buy_hold_sharpe: float
    total_trades: int
    completed_round_trips: int
    win_rate_pct: Optional[float] = None
    time_in_market_pct: float
    current_position: str
    signal_counts: dict[str, int]
    equity_curve: list[BacktestPoint]
    trades: list[BacktestTrade]
    methodology_note: str


# ---------------------------------------------------------------------------
# Virtual Paper Trading Portfolio ($10,000 Demo Wallet)
# ---------------------------------------------------------------------------
class PortfolioPosition(BaseModel):
    ticker: str
    company_name: str
    shares: float
    avg_cost: float
    current_price: float
    price_source: str
    cost_basis: float
    market_value: float
    unrealized_pnl: float
    unrealized_pnl_pct: float
    allocation_pct: float


class PaperTradeRecord(BaseModel):
    id: str
    ticker: str
    side: str = Field(..., description="'BUY' or 'SELL'")
    shares: float
    price: float
    total_value: float
    realized_pnl: Optional[float] = None
    realized_pnl_pct: Optional[float] = None
    price_source: str
    note: Optional[str] = None
    executed_at: str


class PortfolioResponse(BaseModel):
    initial_cash: float
    cash_balance: float
    holdings_value: float
    total_equity: float
    total_pnl: float
    total_pnl_pct: float
    unrealized_pnl: float
    realized_pnl: float
    open_positions_count: int
    positions: list[PortfolioPosition]
    recent_trades: list[PaperTradeRecord]
    database: str
    storage: str = Field(..., description="'mongodb' or 'memory'")
    updated_at: str


class TradeRequest(BaseModel):
    ticker: str = Field(..., description="One of AAPL, MSFT, NVDA, GOOGL, TSLA")
    side: str = Field(..., description="'BUY' or 'SELL'")
    shares: Optional[float] = Field(None, gt=0, description="Share quantity (whole or fractional)")
    amount_usd: Optional[float] = Field(None, gt=0, description="Dollar amount to buy or sell")
    note: Optional[str] = Field(None, max_length=160)


class TradeExecutionResponse(BaseModel):
    trade: PaperTradeRecord
    portfolio: PortfolioResponse
