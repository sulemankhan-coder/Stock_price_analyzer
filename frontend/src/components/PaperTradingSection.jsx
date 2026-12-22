import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Database,
  RefreshCw,
  RotateCcw,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import StockBadge from './StockBadge';
import { fetchPortfolio, placePaperTrade, resetPaperPortfolio } from '../services/api';
import {
  formatCurrency,
  formatSignedCurrency,
  formatSignedPct,
  formatTimestamp,
  getDisplayQuote,
} from '../utils/formatters';

const ALLOC_COLORS = {
  CASH: '#64748b',
  AAPL: '#4c8bf5',
  MSFT: '#34c38f',
  NVDA: '#8b5cf6',
  GOOGL: '#f59e0b',
  TSLA: '#f0656a',
};

export default function PaperTradingSection({
  stocks,
  selectedTicker,
  onSelectTicker,
  analysesCache,
  quotesMap,
  onOpenStockDashboard,
}) {
  const [portfolio, setPortfolio] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const [orderTicker, setOrderTicker] = useState(selectedTicker || 'NVDA');
  const [side, setSide] = useState('BUY');
  const [inputMode, setInputMode] = useState('usd'); // 'usd' | 'shares'
  const [inputValue, setInputValue] = useState('1000');

  const [feedback, setFeedback] = useState(null); // { type: 'success' | 'error', text: string }

  useEffect(() => {
    if (selectedTicker) setOrderTicker(selectedTicker);
  }, [selectedTicker]);

  const loadPortfolio = useCallback(async ({ signal } = {}) => {
    setLoading(true);
    try {
      const res = await fetchPortfolio({ signal });
      setPortfolio(res);
    } catch (err) {
      if (err.name !== 'AbortError') {
        setFeedback({ type: 'error', text: err.message || 'Failed to load paper portfolio.' });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadPortfolio({ signal: controller.signal });
    return () => controller.abort();
  }, [loadPortfolio]);

  const activePred = analysesCache[orderTicker]?.prediction || quotesMap?.[orderTicker];
  const activeQuote = getDisplayQuote(activePred);
  const activeSignal = analysesCache[orderTicker]?.trading_signal;
  const activeRisk = analysesCache[orderTicker]?.risk;

  const heldPosition = useMemo(
    () => portfolio?.positions?.find((p) => p.ticker === orderTicker) || null,
    [portfolio, orderTicker]
  );

  const execPrice = activeQuote.price ?? heldPosition?.current_price ?? null;
  const parsedVal = Number(inputValue);
  const validNum = Number.isFinite(parsedVal) && parsedVal > 0;

  const estShares = useMemo(() => {
    if (!validNum || !execPrice || execPrice <= 0) return 0;
    return inputMode === 'shares' ? parsedVal : parsedVal / execPrice;
  }, [validNum, execPrice, inputMode, parsedVal]);

  const estOrderTotal = useMemo(() => {
    if (!validNum || !execPrice || execPrice <= 0) return 0;
    return inputMode === 'usd' ? parsedVal : parsedVal * execPrice;
  }, [validNum, execPrice, inputMode, parsedVal]);

  const cashBalance = portfolio?.cash_balance ?? 0;
  const ownedShares = heldPosition?.shares ?? 0;
  const ownedValue = heldPosition?.market_value ?? 0;

  const cashAfterOrder =
    side === 'BUY' ? cashBalance - estOrderTotal : cashBalance + estOrderTotal;

  const canSubmit =
    !submitting &&
    Boolean(portfolio) &&
    Boolean(execPrice && execPrice > 0) &&
    validNum &&
    (side === 'BUY'
      ? estOrderTotal <= cashBalance + 0.01
      : ownedShares > 0 && estShares <= ownedShares + 1e-4);

  const handleSubmitOrder = async (e) => {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await placePaperTrade({
        ticker: orderTicker,
        side,
        shares: inputMode === 'shares' ? parsedVal : undefined,
        amount_usd: inputMode === 'usd' ? parsedVal : undefined,
      });
      setPortfolio(res.portfolio);
      const tr = res.trade;
      const pnlSuffix =
        tr.realized_pnl != null
          ? ` · Realized P&L ${formatSignedCurrency(tr.realized_pnl)} (${formatSignedPct(tr.realized_pnl_pct)})`
          : '';
      setFeedback({
        type: 'success',
        text: `${tr.side} ${Number(tr.shares).toFixed(4)} ${tr.ticker} @ ${formatCurrency(tr.price)} (${formatCurrency(tr.total_value)})${pnlSuffix}`,
      });
      if (side === 'SELL' && (!res.portfolio.positions.find((p) => p.ticker === orderTicker))) {
        setSide('BUY');
        setInputMode('usd');
        setInputValue('1000');
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Trade execution failed.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetWallet = async () => {
    setResetting(true);
    setFeedback(null);
    try {
      const fresh = await resetPaperPortfolio();
      setPortfolio(fresh);
      setConfirmReset(false);
      setSide('BUY');
      setInputMode('usd');
      setInputValue('1000');
      setFeedback({
        type: 'success',
        text: 'Demo wallet reset to $10,000.00 cash. All positions and trade history cleared.',
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Failed to reset wallet.' });
    } finally {
      setResetting(false);
    }
  };

  const allocationSegments = useMemo(() => {
    if (!portfolio || portfolio.total_equity <= 0) return [];
    const total = portfolio.total_equity;
    const list = [
      {
        key: 'CASH',
        label: 'Cash',
        value: portfolio.cash_balance,
        pct: (portfolio.cash_balance / total) * 100,
        color: ALLOC_COLORS.CASH,
      },
      ...(portfolio.positions || []).map((p) => ({
        key: p.ticker,
        label: p.ticker,
        value: p.market_value,
        pct: p.allocation_pct,
        color: ALLOC_COLORS[p.ticker] || '#4c8bf5',
      })),
    ];
    return list.filter((s) => s.pct > 0.05);
  }, [portfolio]);

  return (
    <section aria-labelledby="paper-trading-heading" className="animate-panel-enter space-y-5">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1
            id="paper-trading-heading"
            className="m-0 flex flex-wrap items-center gap-2.5 text-lg font-semibold tracking-tight"
            style={{ color: 'var(--text-primary)' }}
          >
            <Wallet size={19} style={{ color: 'var(--blue-text)' }} />
            <span>Virtual Paper Trading Portfolio</span>
            <span
              className="rounded-md px-2 py-0.5 text-[11px] font-medium"
              style={{
                backgroundColor: 'var(--blue-bg)',
                border: '1px solid var(--blue-border)',
                color: 'var(--blue-text)',
              }}
            >
              $10,000 Demo Wallet
            </span>
          </h1>
          <p className="mt-0.5 mb-0 text-xs" style={{ color: 'var(--text-muted)' }}>
            Practice buying and selling live-quoted stocks risk-free and track real-time unrealized &amp; realized P&amp;L
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {portfolio && (
            <span
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium"
              style={{
                backgroundColor: portfolio.storage === 'mongodb' ? 'var(--pos-bg)' : 'var(--neu-bg)',
                border: `1px solid ${portfolio.storage === 'mongodb' ? 'var(--pos-border)' : 'var(--neu-border)'}`,
                color: portfolio.storage === 'mongodb' ? 'var(--pos-text)' : 'var(--neu-text)',
              }}
            >
              <Database size={11} />
              {portfolio.storage === 'mongodb' ? 'MongoDB Persisted' : 'Session Memory (DB Offline)'}
            </span>
          )}

          <button
            type="button"
            onClick={() => loadPortfolio()}
            disabled={loading}
            className="topbar-control flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium disabled:opacity-50"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
            Sync P&amp;L
          </button>

          {confirmReset ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleResetWallet}
                disabled={resetting}
                className="cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--neg-bg)',
                  border: '1px solid var(--neg-border)',
                  color: 'var(--neg-text)',
                }}
              >
                {resetting ? 'Resetting…' : 'Confirm Reset ($10k)'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="topbar-control cursor-pointer rounded-lg px-2.5 py-1.5 text-xs"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="topbar-control flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium"
            >
              <RotateCcw size={12} />
              Reset Wallet
            </button>
          )}
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className="flex items-center justify-between gap-2 rounded-lg px-3.5 py-2.5 text-xs font-medium"
          style={{
            backgroundColor: feedback.type === 'success' ? 'var(--pos-bg)' : 'var(--neg-bg)',
            border: `1px solid ${feedback.type === 'success' ? 'var(--pos-border)' : 'var(--neg-border)'}`,
            color: feedback.type === 'success' ? 'var(--pos-text)' : 'var(--neg-text)',
          }}
        >
          <span className="flex items-center gap-2">
            {feedback.type === 'success' && <CheckCircle2 size={14} />}
            {feedback.text}
          </span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="cursor-pointer border-0 bg-transparent text-xs opacity-75 hover:opacity-100"
            style={{ color: 'inherit' }}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Top 4 Portfolio KPI Cards */}
      {loading && !portfolio ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="skeleton h-26" />
          ))}
        </div>
      ) : (
        portfolio && (
          <>
            <div className="tnum grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {/* Total Portfolio Equity */}
              <div className="surface-card p-4">
                <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                  Total Portfolio Equity
                </div>
                <div className="mt-1.5 text-2xl font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
                  {formatCurrency(portfolio.total_equity)}
                </div>
                <div
                  className="mt-1 flex items-center gap-1 text-xs font-medium"
                  style={{ color: portfolio.total_pnl >= 0 ? 'var(--pos-text)' : 'var(--neg-text)' }}
                >
                  {portfolio.total_pnl >= 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
                  {formatSignedCurrency(portfolio.total_pnl)} ({formatSignedPct(portfolio.total_pnl_pct)})
                </div>
              </div>

              {/* Cash Balance */}
              <div className="surface-card p-4">
                <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                  Available Buying Power
                </div>
                <div className="mt-1.5 text-2xl font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
                  {formatCurrency(portfolio.cash_balance)}
                </div>
                <div className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                  {portfolio.total_equity > 0
                    ? `${((portfolio.cash_balance / portfolio.total_equity) * 100).toFixed(1)}% cash reserve`
                    : '100% cash'}
                </div>
              </div>

              {/* Invested Holdings & Unrealized P&L */}
              <div className="surface-card p-4">
                <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                  Invested Holdings ({portfolio.open_positions_count})
                </div>
                <div className="mt-1.5 text-2xl font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
                  {formatCurrency(portfolio.holdings_value)}
                </div>
                <div
                  className="mt-1 text-xs font-medium"
                  style={{
                    color:
                      portfolio.unrealized_pnl > 0
                        ? 'var(--pos-text)'
                        : portfolio.unrealized_pnl < 0
                          ? 'var(--neg-text)'
                          : 'var(--text-muted)',
                  }}
                >
                  Unrealized: {formatSignedCurrency(portfolio.unrealized_pnl)}
                </div>
              </div>

              {/* Realized P&L */}
              <div className="surface-card p-4">
                <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                  Locked Realized P&amp;L
                </div>
                <div
                  className="mt-1.5 text-2xl font-semibold tracking-tight"
                  style={{
                    color:
                      portfolio.realized_pnl > 0
                        ? 'var(--pos-text)'
                        : portfolio.realized_pnl < 0
                          ? 'var(--neg-text)'
                          : 'var(--text-primary)',
                  }}
                >
                  {formatSignedCurrency(portfolio.realized_pnl)}
                </div>
                <div className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                  {portfolio.recent_trades.length} trade{portfolio.recent_trades.length === 1 ? '' : 's'} logged
                </div>
              </div>
            </div>

            {/* Main 2-Column Trading Desk: Order Ticket + Holdings */}
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-[340px_minmax(0,1fr)]">
              {/* Left: Order Ticket */}
              <form
                onSubmit={handleSubmitOrder}
                className="surface-card flex flex-col justify-between space-y-4 p-4"
              >
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between">
                    <h2 className="section-title text-[13.5px] font-semibold">Order Ticket</h2>
                    <span className="tnum text-[11px]" style={{ color: activeQuote.isIntraday ? 'var(--pos-text)' : 'var(--text-muted)' }}>
                      {activeQuote.isIntraday ? '● Live intraday fill' : 'Settled close fill'}
                    </span>
                  </div>

                  {/* Ticker Selector Pills */}
                  <div className="grid grid-cols-5 gap-1.5">
                    {stocks.map((st) => {
                      const active = st.ticker === orderTicker;
                      return (
                        <button
                          key={st.ticker}
                          type="button"
                          onClick={() => {
                            setOrderTicker(st.ticker);
                            onSelectTicker(st.ticker);
                          }}
                          className="cursor-pointer rounded-md py-1.5 text-center text-xs font-semibold transition-colors"
                          style={{
                            backgroundColor: active ? 'var(--blue-bg)' : 'var(--bg-control)',
                            border: `1px solid ${active ? 'var(--blue-border)' : 'var(--border-hairline)'}`,
                            color: active ? 'var(--blue-text)' : 'var(--text-secondary)',
                          }}
                        >
                          {st.ticker}
                        </button>
                      );
                    })}
                  </div>

                  {/* BUY / SELL Segmented Toggle */}
                  <div
                    className="grid grid-cols-2 gap-1.5 rounded-lg p-1"
                    style={{ backgroundColor: 'var(--bg-control)', border: '1px solid var(--border-hairline)' }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSide('BUY');
                        setInputMode('usd');
                        setInputValue('1000');
                      }}
                      className="flex cursor-pointer items-center justify-center gap-1.5 rounded-md border-0 py-2 text-xs font-bold transition-colors"
                      style={{
                        backgroundColor: side === 'BUY' ? 'var(--pos)' : 'transparent',
                        color: side === 'BUY' ? '#ffffff' : 'var(--text-secondary)',
                      }}
                    >
                      <TrendingUp size={13} />
                      BUY
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSide('SELL');
                        if (ownedShares > 0) {
                          setInputMode('shares');
                          setInputValue(String(Number(ownedShares.toFixed(4))));
                        }
                      }}
                      className="flex cursor-pointer items-center justify-center gap-1.5 rounded-md border-0 py-2 text-xs font-bold transition-colors"
                      style={{
                        backgroundColor: side === 'SELL' ? 'var(--neg)' : 'transparent',
                        color: side === 'SELL' ? '#ffffff' : 'var(--text-secondary)',
                      }}
                    >
                      <TrendingDown size={13} />
                      SELL
                    </button>
                  </div>

                  {/* Input Mode: Dollars vs Shares */}
                  <div>
                    <div className="mb-1.5 flex items-center justify-between text-[11.5px]">
                      <span style={{ color: 'var(--text-secondary)' }}>
                        Order Size ({inputMode === 'usd' ? 'USD' : 'Shares'})
                      </span>
                      <div className="segmented">
                        <button
                          type="button"
                          aria-pressed={inputMode === 'usd'}
                          onClick={() => setInputMode('usd')}
                          className="segmented-btn"
                        >
                          Dollars ($)
                        </button>
                        <button
                          type="button"
                          aria-pressed={inputMode === 'shares'}
                          onClick={() => setInputMode('shares')}
                          className="segmented-btn"
                        >
                          Shares
                        </button>
                      </div>
                    </div>

                    <div
                      className="flex h-10 items-center rounded-lg px-3"
                      style={{
                        backgroundColor: 'var(--bg-panel)',
                        border: '1px solid var(--border-subtle)',
                      }}
                    >
                      {inputMode === 'usd' && (
                        <span className="mr-1.5 text-sm font-semibold" style={{ color: 'var(--text-muted)' }}>
                          $
                        </span>
                      )}
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={inputValue}
                        onChange={(e) => setInputValue(e.target.value)}
                        placeholder={inputMode === 'usd' ? '1000.00' : '5'}
                        aria-label={inputMode === 'usd' ? 'Order dollar amount' : 'Number of shares'}
                        className="tnum w-full border-0 bg-transparent text-sm font-semibold focus:outline-none"
                        style={{ color: 'var(--text-primary)' }}
                      />
                      <span className="ml-2 text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                        {inputMode === 'usd' ? 'USD' : orderTicker}
                      </span>
                    </div>

                    {/* Quick Presets */}
                    <div className="mt-2 grid grid-cols-4 gap-1.5">
                      {side === 'BUY'
                        ? [
                            { label: '$500', fn: () => { setInputMode('usd'); setInputValue('500'); } },
                            { label: '$1,000', fn: () => { setInputMode('usd'); setInputValue('1000'); } },
                            { label: '25%', fn: () => { setInputMode('usd'); setInputValue((cashBalance * 0.25).toFixed(2)); } },
                            { label: 'Max', fn: () => { setInputMode('usd'); setInputValue(cashBalance.toFixed(2)); } },
                          ].map((p) => (
                            <button
                              key={p.label}
                              type="button"
                              onClick={p.fn}
                              className="topbar-control tnum cursor-pointer rounded py-1 text-[11px] font-medium"
                            >
                              {p.label}
                            </button>
                          ))
                        : [
                            { label: '25%', fn: () => { setInputMode('shares'); setInputValue((ownedShares * 0.25).toFixed(4)); } },
                            { label: '50%', fn: () => { setInputMode('shares'); setInputValue((ownedShares * 0.5).toFixed(4)); } },
                            { label: '75%', fn: () => { setInputMode('shares'); setInputValue((ownedShares * 0.75).toFixed(4)); } },
                            { label: 'All', fn: () => { setInputMode('shares'); setInputValue(ownedShares.toFixed(6)); } },
                          ].map((p) => (
                            <button
                              key={p.label}
                              type="button"
                              disabled={ownedShares <= 0}
                              onClick={p.fn}
                              className="topbar-control tnum cursor-pointer rounded py-1 text-[11px] font-medium disabled:opacity-40"
                            >
                              {p.label}
                            </button>
                          ))}
                    </div>
                  </div>

                  {/* Order Summary Preview */}
                  <div
                    className="tnum space-y-1.5 rounded-lg p-3 text-xs"
                    style={{ backgroundColor: 'var(--bg-panel)', border: '1px solid var(--border-hairline)' }}
                  >
                    <div className="flex justify-between">
                      <span style={{ color: 'var(--text-muted)' }}>Market Price ({orderTicker})</span>
                      <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {execPrice != null ? formatCurrency(execPrice) : 'Loading…'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span style={{ color: 'var(--text-muted)' }}>Estimated Shares</span>
                      <span style={{ color: 'var(--text-primary)' }}>{estShares.toFixed(4)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span style={{ color: 'var(--text-muted)' }}>Order Value</span>
                      <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {formatCurrency(estOrderTotal)}
                      </span>
                    </div>
                    <div
                      className="flex justify-between border-t pt-1.5"
                      style={{ borderColor: 'var(--border-hairline)' }}
                    >
                      <span style={{ color: 'var(--text-muted)' }}>
                        {side === 'BUY' ? 'Cash After Order' : `Owned ${orderTicker}`}
                      </span>
                      <span
                        className="font-medium"
                        style={{
                          color:
                            side === 'BUY' && cashAfterOrder < -0.01
                              ? 'var(--neg-text)'
                              : 'var(--text-secondary)',
                        }}
                      >
                        {side === 'BUY'
                          ? formatCurrency(Math.max(0, cashAfterOrder))
                          : `${ownedShares.toFixed(4)} sh (${formatCurrency(ownedValue)})`}
                      </span>
                    </div>
                  </div>

                  {/* Optional AI Signal Hint */}
                  {activeSignal && (
                    <div
                      className="flex items-center justify-between rounded-md px-3 py-2 text-[11.5px]"
                      style={{
                        backgroundColor: 'var(--bg-control)',
                        border: '1px solid var(--border-hairline)',
                      }}
                    >
                      <span style={{ color: 'var(--text-muted)' }}>AI Agent View:</span>
                      <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {activeSignal.signal}
                        {activeRisk ? ` · ${activeRisk.risk_level} Risk (${activeRisk.risk_score})` : ''}
                      </span>
                    </div>
                  )}
                </div>

                {/* Submit Button */}
                <div className="space-y-1.5">
                  <button
                    type="submit"
                    disabled={!canSubmit}
                    className="w-full cursor-pointer rounded-lg border-0 py-2.5 text-sm font-bold text-white transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-45"
                    style={{
                      backgroundColor: side === 'BUY' ? 'var(--pos)' : 'var(--neg)',
                    }}
                  >
                    {submitting
                      ? 'Executing Order…'
                      : side === 'BUY'
                        ? `Buy ${orderTicker} (${formatCurrency(estOrderTotal)})`
                        : `Sell ${orderTicker} (${estShares.toFixed(4)} sh)`}
                  </button>
                  {side === 'SELL' && ownedShares <= 0 && (
                    <p className="m-0 text-center text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      You don&apos;t own any {orderTicker} shares yet.
                    </p>
                  )}
                  {side === 'BUY' && validNum && estOrderTotal > cashBalance + 0.01 && (
                    <p className="m-0 text-center text-[11px]" style={{ color: 'var(--neg-text)' }}>
                      Exceeds available buying power ({formatCurrency(cashBalance)}).
                    </p>
                  )}
                </div>
              </form>

              {/* Right: Allocation + Open Holdings */}
              <div className="space-y-4">
                {/* Allocation Bar */}
                <div className="surface-card p-4">
                  <div className="mb-2.5 flex items-center justify-between">
                    <h2 className="section-title text-[13px] font-semibold">Portfolio Allocation</h2>
                    <span className="tnum text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                      Total {formatCurrency(portfolio.total_equity)}
                    </span>
                  </div>

                  <div
                    className="flex h-3 w-full overflow-hidden rounded-full"
                    style={{ backgroundColor: 'var(--bg-control)' }}
                  >
                    {allocationSegments.map((seg) => (
                      <div
                        key={seg.key}
                        title={`${seg.label}: ${formatCurrency(seg.value)} (${seg.pct.toFixed(1)}%)`}
                        style={{
                          width: `${seg.pct}%`,
                          backgroundColor: seg.color,
                        }}
                      />
                    ))}
                  </div>

                  <div className="tnum mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11.5px]">
                    {allocationSegments.map((seg) => (
                      <span key={seg.key} className="flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: seg.color }} />
                        <strong style={{ color: 'var(--text-primary)' }}>{seg.label}</strong>
                        <span>{seg.pct.toFixed(1)}%</span>
                      </span>
                    ))}
                  </div>
                </div>

                {/* Open Holdings Table */}
                <div className="surface-card overflow-hidden p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="section-title text-[13px] font-semibold">
                      Open Positions ({portfolio.positions.length})
                    </h2>
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Marked to live market price
                    </span>
                  </div>

                  {portfolio.positions.length === 0 ? (
                    <div
                      className="rounded-lg px-4 py-8 text-center text-xs"
                      style={{ backgroundColor: 'var(--bg-panel)', color: 'var(--text-muted)' }}
                    >
                      No open stock positions yet. Use the Order Ticket on the left to place your first virtual Buy order!
                    </div>
                  ) : (
                    <div
                      className="table-wrapper rounded-md"
                      style={{ border: '1px solid var(--border-hairline)' }}
                    >
                      <table className="fin-table">
                        <thead>
                          <tr>
                            <th scope="col">Stock</th>
                            <th scope="col" className="col-num">Shares</th>
                            <th scope="col" className="col-num">Avg Cost</th>
                            <th scope="col" className="col-num">Live Price</th>
                            <th scope="col" className="col-num">Market Value</th>
                            <th scope="col" className="col-num">Unrealized P&amp;L</th>
                            <th scope="col" className="col-num">Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {portfolio.positions.map((pos) => {
                            const up = pos.unrealized_pnl >= 0;
                            return (
                              <tr key={pos.ticker}>
                                <td>
                                  <button
                                    type="button"
                                    onClick={() => onOpenStockDashboard(pos.ticker)}
                                    className="flex cursor-pointer items-center gap-2 border-0 bg-transparent p-0 text-left hover:underline"
                                  >
                                    <StockBadge ticker={pos.ticker} size="xs" />
                                    <span className="font-semibold" style={{ color: 'var(--blue-text)' }}>
                                      {pos.ticker}
                                    </span>
                                  </button>
                                </td>
                                <td className="col-num">{Number(pos.shares).toFixed(4)}</td>
                                <td className="col-num">{formatCurrency(pos.avg_cost)}</td>
                                <td className="col-num">
                                  <span>{formatCurrency(pos.current_price)}</span>
                                  {pos.price_source === 'live_intraday' && (
                                    <span
                                      title="Live intraday quote"
                                      className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full"
                                      style={{ backgroundColor: 'var(--pos)' }}
                                    />
                                  )}
                                </td>
                                <td className="col-num font-semibold">{formatCurrency(pos.market_value)}</td>
                                <td
                                  className="col-num font-medium"
                                  style={{ color: up ? 'var(--pos-text)' : 'var(--neg-text)' }}
                                >
                                  {formatSignedCurrency(pos.unrealized_pnl)} ({formatSignedPct(pos.unrealized_pnl_pct)})
                                </td>
                                <td className="col-num">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOrderTicker(pos.ticker);
                                      onSelectTicker(pos.ticker);
                                      setSide('SELL');
                                      setInputMode('shares');
                                      setInputValue(String(Number(pos.shares.toFixed(6))));
                                    }}
                                    className="cursor-pointer rounded px-2 py-0.5 text-[11px] font-semibold"
                                    style={{
                                      backgroundColor: 'var(--neg-bg)',
                                      border: '1px solid var(--neg-border)',
                                      color: 'var(--neg-text)',
                                    }}
                                  >
                                    Sell
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Bottom: Trade Execution Ledger */}
            <div className="surface-card overflow-hidden p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="section-title text-[13px] font-semibold">
                  Trade Execution History ({portfolio.recent_trades.length})
                </h2>
                <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Latest 50 demo executions
                </span>
              </div>

              {portfolio.recent_trades.length === 0 ? (
                <div
                  className="rounded-md px-4 py-5 text-center text-xs"
                  style={{ backgroundColor: 'var(--bg-panel)', color: 'var(--text-muted)' }}
                >
                  No virtual trades executed yet.
                </div>
              ) : (
                <div
                  className="table-wrapper rounded-md"
                  style={{ border: '1px solid var(--border-hairline)' }}
                >
                  <table className="fin-table">
                    <thead>
                      <tr>
                        <th scope="col">Time</th>
                        <th scope="col">Ticker</th>
                        <th scope="col">Side</th>
                        <th scope="col" className="col-num">Shares</th>
                        <th scope="col" className="col-num">Price</th>
                        <th scope="col" className="col-num">Total Value</th>
                        <th scope="col" className="col-num">Realized P&amp;L</th>
                        <th scope="col">Price Feed</th>
                      </tr>
                    </thead>
                    <tbody>
                      {portfolio.recent_trades.map((tr) => {
                        const isBuy = tr.side === 'BUY';
                        const pnlColor =
                          tr.realized_pnl == null
                            ? 'var(--text-muted)'
                            : tr.realized_pnl >= 0
                              ? 'var(--pos-text)'
                              : 'var(--neg-text)';
                        return (
                          <tr key={tr.id}>
                            <td style={{ color: 'var(--text-secondary)' }}>{formatTimestamp(tr.executed_at)}</td>
                            <td className="font-semibold">{tr.ticker}</td>
                            <td>
                              <span
                                className="inline-block rounded px-2 py-0.5 text-[11px] font-semibold"
                                style={{
                                  backgroundColor: isBuy ? 'var(--pos-bg)' : 'var(--neg-bg)',
                                  color: isBuy ? 'var(--pos-text)' : 'var(--neg-text)',
                                }}
                              >
                                {tr.side}
                              </span>
                            </td>
                            <td className="col-num">{Number(tr.shares).toFixed(4)}</td>
                            <td className="col-num">{formatCurrency(tr.price)}</td>
                            <td className="col-num font-medium">{formatCurrency(tr.total_value)}</td>
                            <td className="col-num font-medium" style={{ color: pnlColor }}>
                              {tr.realized_pnl != null
                                ? `${formatSignedCurrency(tr.realized_pnl)} (${formatSignedPct(tr.realized_pnl_pct)})`
                                : '—'}
                            </td>
                            <td style={{ color: 'var(--text-muted)' }}>
                              {tr.price_source === 'live_intraday' ? 'Live intraday' : 'Settled close'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )
      )}
    </section>
  );
}
