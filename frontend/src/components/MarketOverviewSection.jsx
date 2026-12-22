import StockBadge from './StockBadge';
import {
  formatCurrency,
  formatShortDate,
  formatSignedPct,
  getDisplayQuote,
} from '../utils/formatters';

export default function MarketOverviewSection({
  stocks,
  analysesCache,
  quotesMap,
  selectedTicker,
  onSelectStockToDashboard,
}) {
  return (
    <section aria-labelledby="market-overview-heading" className="space-y-4">
      <div>
        <h2
          id="market-overview-heading"
          className="m-0 text-base font-semibold"
          style={{ color: 'var(--text-primary)' }}
        >
          Market overview
        </h2>
        <p className="mt-0.5 mb-0 text-xs" style={{ color: 'var(--text-muted)' }}>
          Live quotes, settled closing prices, next-session estimates, and out-of-sample model benchmarks
        </p>
      </div>

      {/* Auto-fit responsive grid: each card always keeps generous room with zero overflow */}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(195px,1fr))] gap-3">
        {stocks.map((st) => {
          const analysis = analysesCache[st.ticker];
          const pred = analysis?.prediction || quotesMap?.[st.ticker];
          const quote = getDisplayQuote(pred);
          const expPct = pred?.predicted_change_pct;
          const isSelected = st.ticker === selectedTicker;

          const dailyUp = (quote.changePct ?? 0) >= 0;
          const expUp = (expPct ?? 0) >= 0;

          return (
            <button
              key={st.ticker}
              type="button"
              onClick={() => onSelectStockToDashboard(st.ticker)}
              className="surface-card-interactive tnum flex min-w-0 cursor-pointer flex-col justify-between overflow-hidden p-4 text-left"
              style={{
                borderColor: isSelected ? 'var(--border-strong)' : undefined,
              }}
            >
              <div className="min-w-0">
                <div className="flex min-w-0 items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <StockBadge ticker={st.ticker} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div
                        className="truncate text-[13.5px] font-semibold leading-snug"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {st.ticker}
                      </div>
                      <div className="truncate text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                        {st.company_name}
                      </div>
                    </div>
                  </div>
                  {quote.changePct != null && (
                    <span
                      className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium"
                      style={{
                        color: dailyUp ? 'var(--pos-text)' : 'var(--neg-text)',
                        backgroundColor: dailyUp ? 'var(--pos-bg)' : 'var(--neg-bg)',
                      }}
                    >
                      {formatSignedPct(quote.changePct)}
                    </span>
                  )}
                </div>

                <div className="mt-3.5">
                  <div
                    className="inline-flex items-center gap-1.5 text-[11px]"
                    style={{ color: quote.isIntraday ? 'var(--pos-text)' : 'var(--text-muted)' }}
                  >
                    {quote.isIntraday && (
                      <span
                        aria-hidden="true"
                        className="live-beacon inline-block h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: 'var(--pos)' }}
                      />
                    )}
                    {quote.isIntraday ? 'Live intraday' : 'Last close'}
                  </div>
                  <div
                    className="mt-0.5 text-lg font-semibold tracking-tight"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {quote.price != null ? formatCurrency(quote.price) : 'Loading…'}
                  </div>
                  {quote.isIntraday && quote.settledClose != null && (
                    <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Settled close {formatCurrency(quote.settledClose)}
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-3.5 border-t pt-2.5" style={{ borderColor: 'var(--border-hairline)' }}>
                <div className="flex items-center justify-between gap-2 text-[11.5px]">
                  <span className="truncate" style={{ color: 'var(--text-muted)' }}>
                    Est. {pred?.target_date ? formatShortDate(pred.target_date) : 'Next'}
                  </span>
                  {expPct != null && (
                    <span
                      className="shrink-0 font-medium"
                      style={{ color: expUp ? 'var(--pos-text)' : 'var(--neg-text)' }}
                    >
                      {formatSignedPct(expPct)}
                    </span>
                  )}
                </div>
                <div
                  className="mt-0.5 text-sm font-semibold"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {pred?.predicted_close != null ? formatCurrency(pred.predicted_close) : '—'}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Benchmark Table */}
      <div className="surface-card overflow-hidden p-4">
        <h3 id="overview-bench-caption" className="section-title mb-3 text-[13px] font-semibold">
          Out-of-sample model benchmarks
        </h3>
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="overview-bench-caption"
          className="table-wrapper rounded-md"
          style={{ border: '1px solid var(--border-hairline)' }}
        >
          <table className="fin-table">
            <caption className="visually-hidden">
              Model performance metrics across all supported stocks
            </caption>
            <thead>
              <tr>
                <th scope="col">Ticker</th>
                <th scope="col">Company</th>
                <th scope="col">Model</th>
                <th scope="col" className="col-num">Test R²</th>
                <th scope="col" className="col-num">Test RMSE</th>
                <th scope="col" className="col-num">Test MAE</th>
                <th scope="col" className="col-num">Directional accuracy</th>
              </tr>
            </thead>
            <tbody>
              {stocks.map((st) => (
                <tr key={st.ticker}>
                  <th scope="row" className="font-semibold">
                    <button
                      type="button"
                      onClick={() => onSelectStockToDashboard(st.ticker)}
                      className="cursor-pointer border-0 bg-transparent p-0 text-[12.5px] font-semibold hover:underline"
                      style={{ color: 'var(--blue-text)' }}
                    >
                      {st.ticker}
                    </button>
                  </th>
                  <td style={{ color: 'var(--text-secondary)' }}>{st.company_name}</td>
                  <td>
                    {st.model_name === 'LinearRegression' ? 'Linear Regression' : st.model_name}
                  </td>
                  <td className="col-num font-medium" style={{ color: 'var(--pos-text)' }}>
                    {st.metrics?.test_r2?.toFixed(4) ?? '—'}
                  </td>
                  <td className="col-num">{formatCurrency(st.metrics?.test_rmse)}</td>
                  <td className="col-num">{formatCurrency(st.metrics?.test_mae)}</td>
                  <td className="col-num">
                    {st.metrics?.directional_accuracy != null
                      ? `${st.metrics.directional_accuracy.toFixed(2)}%`
                      : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
