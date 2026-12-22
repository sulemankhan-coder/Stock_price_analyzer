import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, ArrowDownRight, ArrowUpRight, Info, RefreshCw, ShieldAlert, TrendingUp } from 'lucide-react';
import StockBadge from './StockBadge';
import { fetchBacktest } from '../services/api';
import {
  formatCurrency,
  formatFullDate,
  formatShortDate,
  formatSignedCurrency,
  formatSignedPct,
} from '../utils/formatters';

const DAY_OPTIONS = [
  { label: '30D', value: 30 },
  { label: '60D', value: 60 },
  { label: '90D', value: 90 },
];

const CAPITAL_OPTIONS = [
  { label: '$1K', value: 1000 },
  { label: '$10K', value: 10000 },
  { label: '$25K', value: 25000 },
];

function TradeMarkerDot(props) {
  const { cx, cy, payload } = props;
  if (!payload?.trade_action || cx == null || cy == null) return null;
  const isBuy = payload.trade_action === 'BUY';
  const fill = isBuy ? '#34c38f' : '#f0656a';
  const points = isBuy
    ? `${cx},${cy - 7} ${cx - 5.5},${cy + 4} ${cx + 5.5},${cy + 4}`
    : `${cx},${cy + 7} ${cx - 5.5},${cy - 4} ${cx + 5.5},${cy - 4}`;
  return (
    <g>
      <circle cx={cx} cy={cy} r={9} fill={fill} fillOpacity={0.16} />
      <polygon points={points} fill={fill} stroke="#0a0e15" strokeWidth={1.2} />
    </g>
  );
}

function EquityTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  const agentColor = pt.agent_return_pct >= 0 ? 'var(--pos-text)' : 'var(--neg-text)';
  const bhColor = pt.buy_hold_return_pct >= 0 ? 'var(--pos-text)' : 'var(--neg-text)';

  return (
    <div
      className="tnum min-w-56 rounded-lg p-3 text-xs shadow-2xl"
      style={{
        backgroundColor: 'var(--bg-card)',
        border: '1px solid var(--border-strong)',
      }}
    >
      <div className="mb-2 flex items-center justify-between gap-3 border-b pb-1.5" style={{ borderColor: 'var(--border-hairline)' }}>
        <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
          {formatFullDate(pt.date)}
        </span>
        <span style={{ color: 'var(--text-muted)' }}>Close {formatCurrency(pt.close)}</span>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--line-close)' }} />
            AI Agent
          </span>
          <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
            {formatCurrency(pt.agent_equity)}{' '}
            <span style={{ color: agentColor }}>({formatSignedPct(pt.agent_return_pct)})</span>
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--line-ma5)' }} />
            Buy &amp; Hold
          </span>
          <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
            {formatCurrency(pt.buy_hold_equity)}{' '}
            <span style={{ color: bhColor }}>({formatSignedPct(pt.buy_hold_return_pct)})</span>
          </span>
        </div>

        <div
          className="mt-2 flex items-center justify-between gap-2 border-t pt-1.5 text-[11px]"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <span style={{ color: 'var(--text-muted)' }}>
            Signal:{' '}
            <strong style={{ color: 'var(--text-primary)' }}>{pt.signal}</strong> · Position:{' '}
            <strong style={{ color: pt.position === 'LONG' ? 'var(--pos-text)' : 'var(--text-secondary)' }}>
              {pt.position}
            </strong>
          </span>
          {pt.trade_action && (
            <span
              className="rounded px-1.5 py-0.5 text-[10px] font-bold"
              style={{
                backgroundColor: pt.trade_action === 'BUY' ? 'var(--pos-bg)' : 'var(--neg-bg)',
                color: pt.trade_action === 'BUY' ? 'var(--pos-text)' : 'var(--neg-text)',
              }}
            >
              {pt.trade_action}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

export default function BacktestSection({
  ticker,
  stocks,
  onSelectTicker,
  onOpenPaperTrading,
}) {
  const gradId = useId();
  const [days, setDays] = useState(60);
  const [capital, setCapital] = useState(10000);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadBacktest = useCallback(
    async ({ refresh = false, signal } = {}) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetchBacktest(ticker, {
          days,
          initialCapital: capital,
          refresh,
          signal,
        });
        setData(res);
      } catch (err) {
        if (err.name !== 'AbortError') {
          setError(err.message || 'Failed to run strategy backtest.');
        }
      } finally {
        setLoading(false);
      }
    },
    [ticker, days, capital]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadBacktest({ signal: controller.signal });
    return () => controller.abort();
  }, [loadBacktest]);

  const { chartRows, yDomain } = useMemo(() => {
    if (!data?.equity_curve?.length) return { chartRows: [], yDomain: ['auto', 'auto'] };
    const rows = data.equity_curve.map((pt) => ({
      ...pt,
      label: formatShortDate(pt.date),
    }));
    const vals = [];
    for (const r of rows) {
      vals.push(r.agent_equity, r.buy_hold_equity);
    }
    const minVal = Math.min(...vals);
    const maxVal = Math.max(...vals);
    const pad = Math.max((maxVal - minVal) * 0.1, maxVal * 0.01);
    return {
      chartRows: rows,
      yDomain: [Math.max(0, Math.floor(minVal - pad)), Math.ceil(maxVal + pad)],
    };
  }, [data]);

  const totalSignals = data
    ? (data.signal_counts?.Buy || 0) +
      (data.signal_counts?.Hold || 0) +
      (data.signal_counts?.Sell || 0)
    : 0;

  return (
    <section aria-labelledby="backtest-heading" className="animate-panel-enter space-y-5">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <StockBadge ticker={ticker} size="md" />
          <div>
            <h1
              id="backtest-heading"
              className="m-0 flex flex-wrap items-center gap-2 text-lg font-semibold tracking-tight"
              style={{ color: 'var(--text-primary)' }}
            >
              <span>Strategy Backtesting — {ticker}</span>
              <span
                className="rounded-md px-2 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: 'var(--blue-bg)',
                  border: '1px solid var(--blue-border)',
                  color: 'var(--blue-text)',
                }}
              >
                AI Agent vs Buy &amp; Hold
              </span>
            </h1>
            <p className="mt-0.5 mb-0 text-xs" style={{ color: 'var(--text-muted)' }}>
              {data
                ? `Simulated ${data.trading_days} trading sessions (${formatFullDate(data.start_date)} – ${formatFullDate(data.end_date)}) with ${formatCurrency(data.initial_capital)} starting capital`
                : 'Simulating historical AI Agent Buy / Hold / Sell equity curve against Buy & Hold'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="segmented" role="group" aria-label="Lookback period">
            {DAY_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={days === opt.value}
                onClick={() => setDays(opt.value)}
                className="segmented-btn tnum"
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="segmented" role="group" aria-label="Starting capital">
            {CAPITAL_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={capital === opt.value}
                onClick={() => setCapital(opt.value)}
                className="segmented-btn tnum"
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => loadBacktest({ refresh: true })}
            disabled={loading}
            className="topbar-control flex h-7.5 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs font-medium disabled:opacity-50"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
            Re-run
          </button>
        </div>
      </div>

      {/* Quick Ticker Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {stocks.map((st) => {
            const active = st.ticker === ticker;
            return (
              <button
                key={st.ticker}
                type="button"
                onClick={() => onSelectTicker(st.ticker)}
                className="flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors"
                style={{
                  backgroundColor: active ? 'var(--blue-bg)' : 'var(--bg-card)',
                  border: `1px solid ${active ? 'var(--blue-border)' : 'var(--border-hairline)'}`,
                  color: active ? 'var(--blue-text)' : 'var(--text-secondary)',
                }}
              >
                <StockBadge ticker={st.ticker} size="xs" />
                {st.ticker}
              </button>
            );
          })}
        </div>

        {onOpenPaperTrading && (
          <button
            type="button"
            onClick={onOpenPaperTrading}
            className="cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors"
            style={{
              backgroundColor: 'var(--pos-bg)',
              border: '1px solid var(--pos-border)',
              color: 'var(--pos-text)',
            }}
          >
            Trade {ticker} in Paper Wallet →
          </button>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg px-4 py-3 text-xs"
          style={{
            backgroundColor: 'var(--neg-bg)',
            border: '1px solid var(--neg-border)',
            color: 'var(--neg-text)',
          }}
        >
          {error}
        </div>
      )}

      {data?.data_warning && (
        <div
          className="rounded-lg px-3.5 py-2 text-xs"
          style={{
            backgroundColor: 'var(--neu-bg)',
            border: '1px solid var(--neu-border)',
            color: 'var(--neu-text)',
          }}
        >
          {data.data_warning}
        </div>
      )}

      {/* KPI Summary Cards */}
      {loading && !data ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="skeleton h-28" />
          ))}
        </div>
      ) : (
        data && (
          <>
            <div className="tnum grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {/* Card 1: AI Agent Final Equity */}
              <div className="surface-card p-4">
                <div className="flex items-center justify-between text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--line-close)' }} />
                    AI Agent Strategy
                  </span>
                  <Activity size={13} style={{ color: 'var(--blue-text)' }} />
                </div>
                <div className="mt-2 text-2xl font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
                  {formatCurrency(data.agent_final_equity)}
                </div>
                <div
                  className="mt-1 flex items-center gap-1 text-xs font-medium"
                  style={{ color: data.agent_pnl >= 0 ? 'var(--pos-text)' : 'var(--neg-text)' }}
                >
                  {data.agent_pnl >= 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
                  {formatSignedCurrency(data.agent_pnl)} ({formatSignedPct(data.agent_return_pct)})
                </div>
                <div className="mt-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Max DD {data.agent_max_drawdown_pct.toFixed(2)}% · Sharpe {data.agent_sharpe.toFixed(2)}
                </div>
              </div>

              {/* Card 2: Buy & Hold Benchmark */}
              <div className="surface-card p-4">
                <div className="flex items-center justify-between text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--line-ma5)' }} />
                    Buy &amp; Hold Benchmark
                  </span>
                  <TrendingUp size={13} style={{ color: 'var(--line-ma5)' }} />
                </div>
                <div className="mt-2 text-2xl font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
                  {formatCurrency(data.buy_hold_final_equity)}
                </div>
                <div
                  className="mt-1 flex items-center gap-1 text-xs font-medium"
                  style={{ color: data.buy_hold_pnl >= 0 ? 'var(--pos-text)' : 'var(--neg-text)' }}
                >
                  {data.buy_hold_pnl >= 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
                  {formatSignedCurrency(data.buy_hold_pnl)} ({formatSignedPct(data.buy_hold_return_pct)})
                </div>
                <div className="mt-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Max DD {data.buy_hold_max_drawdown_pct.toFixed(2)}% · Sharpe {data.buy_hold_sharpe.toFixed(2)}
                </div>
              </div>

              {/* Card 3: Strategy Alpha */}
              <div className="surface-card p-4">
                <div className="flex items-center justify-between text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                  <span>Relative Alpha (vs B&amp;H)</span>
                  <ShieldAlert size={13} style={{ color: 'var(--text-muted)' }} />
                </div>
                <div
                  className="mt-2 text-2xl font-semibold tracking-tight"
                  style={{ color: data.alpha_pct >= 0 ? 'var(--pos-text)' : 'var(--neg-text)' }}
                >
                  {formatSignedPct(data.alpha_pct)}
                </div>
                <div className="mt-1 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  {data.alpha_pct > 0
                    ? 'AI Agent outperformed Buy & Hold'
                    : data.alpha_pct < 0
                      ? 'Buy & Hold outperformed AI Agent'
                      : 'Matched Buy & Hold performance'}
                </div>
                <div className="mt-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Ending state: <strong style={{ color: 'var(--text-primary)' }}>{data.current_position}</strong>
                </div>
              </div>

              {/* Card 4: Execution & Exposure */}
              <div className="surface-card p-4">
                <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                  Trade Activity &amp; Exposure
                </div>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="text-2xl font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
                    {data.total_trades}
                  </span>
                  <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    executions ({data.completed_round_trips} closed)
                  </span>
                </div>
                <div className="mt-1 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Win rate:{' '}
                  <strong style={{ color: 'var(--text-primary)' }}>
                    {data.win_rate_pct != null ? `${data.win_rate_pct.toFixed(1)}%` : 'N/A'}
                  </strong>
                </div>
                <div className="mt-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Time in market: <strong style={{ color: 'var(--text-primary)' }}>{data.time_in_market_pct.toFixed(1)}%</strong>
                </div>
              </div>
            </div>

            {/* Interactive Equity Curve Chart */}
            <div className="surface-card overflow-hidden">
              <div
                className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <div>
                  <h2 className="section-title text-[13.5px] font-semibold">
                    Portfolio Equity Curve ({formatCurrency(data.initial_capital)} Initial Capital)
                  </h2>
                  <p className="mt-0.5 mb-0 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                    Hover any session to inspect daily equity, position state, and executed Buy/Sell signals
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--line-close)' }} />
                    AI Agent
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-0.5 w-3.5" style={{ backgroundColor: 'var(--line-ma5)' }} />
                    Buy &amp; Hold
                  </span>
                  <span className="flex items-center gap-1">
                    <span style={{ color: 'var(--pos-text)' }}>▲</span> Buy
                  </span>
                  <span className="flex items-center gap-1">
                    <span style={{ color: 'var(--neg-text)' }}>▼</span> Sell
                  </span>
                </div>
              </div>

              <div className="h-84 w-full px-2 pt-4 pb-2 sm:px-4">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartRows} margin={{ top: 10, right: 10, left: 4, bottom: 4 }}>
                    <defs>
                      <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#4c8bf5" stopOpacity={0.28} />
                        <stop offset="100%" stopColor="#4c8bf5" stopOpacity={0.01} />
                      </linearGradient>
                    </defs>

                    <CartesianGrid stroke="var(--chart-grid)" vertical={false} />

                    <XAxis
                      dataKey="label"
                      tick={{ fill: '#7c889b', fontSize: 11 }}
                      axisLine={{ stroke: 'var(--border-hairline)' }}
                      tickLine={false}
                      minTickGap={28}
                    />

                    <YAxis
                      orientation="right"
                      domain={yDomain}
                      tick={{ fill: '#7c889b', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={74}
                      tickFormatter={(v) => `$${Number(v).toLocaleString('en-US')}`}
                    />

                    <Tooltip
                      content={<EquityTooltip />}
                      cursor={{ stroke: 'rgba(255, 255, 255, 0.16)', strokeWidth: 1, strokeDasharray: '3 3' }}
                    />

                    <ReferenceLine
                      y={data.initial_capital}
                      stroke="rgba(255, 255, 255, 0.16)"
                      strokeDasharray="3 3"
                    />

                    <Line
                      type="monotone"
                      dataKey="buy_hold_equity"
                      name="Buy & Hold"
                      stroke="var(--line-ma5)"
                      strokeWidth={1.75}
                      strokeDasharray="5 4"
                      dot={false}
                      activeDot={{ r: 3.5, fill: '#d4943a', stroke: '#0a0e15', strokeWidth: 1.5 }}
                      isAnimationActive={false}
                    />

                    <Area
                      type="monotone"
                      dataKey="agent_equity"
                      name="AI Agent"
                      stroke="var(--line-close)"
                      strokeWidth={2.2}
                      fill={`url(#${gradId})`}
                      dot={<TradeMarkerDot />}
                      activeDot={{ r: 4.5, fill: '#4c8bf5', stroke: '#0a0e15', strokeWidth: 1.5 }}
                      isAnimationActive={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>

              {/* Signal Distribution Strip */}
              {totalSignals > 0 && (
                <div
                  className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-2.5 text-xs"
                  style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-panel)' }}
                >
                  <span style={{ color: 'var(--text-muted)' }}>Daily Signal Breakdown ({totalSignals} days):</span>
                  <div className="tnum flex flex-wrap items-center gap-4">
                    <span style={{ color: 'var(--pos-text)' }}>
                      Buy: <strong>{data.signal_counts?.Buy || 0}</strong>
                    </span>
                    <span style={{ color: 'var(--neu-text)' }}>
                      Hold: <strong>{data.signal_counts?.Hold || 0}</strong>
                    </span>
                    <span style={{ color: 'var(--neg-text)' }}>
                      Sell: <strong>{data.signal_counts?.Sell || 0}</strong>
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Executed Trades Table */}
            <div className="surface-card overflow-hidden p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="section-title text-[13px] font-semibold">
                  Simulated Trade Executions ({data.trades.length})
                </h3>
                <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  100% cash/equity switching at daily close
                </span>
              </div>

              {data.trades.length === 0 ? (
                <div
                  className="rounded-md px-4 py-5 text-center text-xs"
                  style={{ backgroundColor: 'var(--bg-panel)', color: 'var(--text-muted)' }}
                >
                  The AI Agent issued Hold signals or remained in cash throughout this {data.trading_days}-day window — zero trades were executed. Try switching to 90D or another ticker.
                </div>
              ) : (
                <div
                  className="table-wrapper rounded-md"
                  style={{ border: '1px solid var(--border-hairline)' }}
                >
                  <table className="fin-table">
                    <thead>
                      <tr>
                        <th scope="col">Date</th>
                        <th scope="col">Action</th>
                        <th scope="col" className="col-num">Price</th>
                        <th scope="col" className="col-num">Shares</th>
                        <th scope="col" className="col-num">Trade Value</th>
                        <th scope="col" className="col-num">Forecast Move</th>
                        <th scope="col">Risk Tier</th>
                        <th scope="col" className="col-num">Realized P&amp;L</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.trades.map((tr, idx) => {
                        const isBuy = tr.action === 'BUY';
                        const pnlColor =
                          tr.pnl == null
                            ? 'var(--text-muted)'
                            : tr.pnl >= 0
                              ? 'var(--pos-text)'
                              : 'var(--neg-text)';
                        return (
                          <tr key={`${tr.date}-${tr.action}-${idx}`}>
                            <td>{formatFullDate(tr.date)}</td>
                            <td>
                              <span
                                className="inline-block rounded px-2 py-0.5 text-[11px] font-semibold"
                                style={{
                                  backgroundColor: isBuy ? 'var(--pos-bg)' : 'var(--neg-bg)',
                                  color: isBuy ? 'var(--pos-text)' : 'var(--neg-text)',
                                }}
                              >
                                {tr.action}
                              </span>
                            </td>
                            <td className="col-num">{formatCurrency(tr.price)}</td>
                            <td className="col-num">{Number(tr.shares).toFixed(4)}</td>
                            <td className="col-num">{formatCurrency(tr.value)}</td>
                            <td
                              className="col-num"
                              style={{
                                color: tr.predicted_change_pct >= 0 ? 'var(--pos-text)' : 'var(--neg-text)',
                              }}
                            >
                              {formatSignedPct(tr.predicted_change_pct)}
                            </td>
                            <td style={{ color: 'var(--text-secondary)' }}>{tr.risk_level}</td>
                            <td className="col-num font-medium" style={{ color: pnlColor }}>
                              {tr.pnl != null
                                ? `${formatSignedCurrency(tr.pnl)} (${formatSignedPct(tr.pnl_pct)})`
                                : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Methodology Callout */}
            <div
              className="flex items-start gap-2.5 rounded-lg px-3.5 py-2.5 text-[11.5px]"
              style={{
                backgroundColor: 'var(--bg-card)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-muted)',
              }}
            >
              <Info size={14} className="mt-0.5 shrink-0" style={{ color: 'var(--blue-text)' }} />
              <span>{data.methodology_note}</span>
            </div>
          </>
        )
      )}
    </section>
  );
}
