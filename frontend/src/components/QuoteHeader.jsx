import StockBadge from './StockBadge';
import {
  formatCurrency,
  formatFullDate,
  formatMarketStateLabel,
  formatQuoteTime,
  formatShortDate,
  formatSignedCurrency,
  formatSignedPct,
  formatVolume,
  getDisplayQuote,
} from '../utils/formatters';

export default function QuoteHeader({ analysis, loading }) {
  if (loading && !analysis) {
    return (
      <div className="space-y-3 pb-1" aria-label="Loading stock header">
        <div className="skeleton h-5 w-52" />
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="skeleton h-9 w-64" />
          <div className="skeleton h-12 w-56" />
        </div>
      </div>
    );
  }

  if (!analysis?.prediction) return null;

  const { prediction } = analysis;
  const quote = getDisplayQuote(prediction);
  const dailyIsUp = (quote.changePct ?? 0) >= 0;
  const dailyColor =
    quote.changePct == null
      ? 'var(--text-secondary)'
      : dailyIsUp
        ? 'var(--pos-text)'
        : 'var(--neg-text)';

  const expPct = prediction.predicted_change_pct ?? 0;
  const expColor =
    expPct > 0 ? 'var(--pos-text)' : expPct < 0 ? 'var(--neg-text)' : 'var(--text-secondary)';
  const isLiveFeed = prediction.data_source === 'live_yfinance';
  const quoteTime = formatQuoteTime(quote.quotedAt);
  const marketLabel = formatMarketStateLabel(quote.marketState, quote.isIntraday);

  return (
    <div className="space-y-2.5">
      {/* Title & Feed Meta */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <StockBadge ticker={prediction.ticker} size="md" />
          <h1
            id="main-content"
            tabIndex={-1}
            className="m-0 flex flex-wrap items-baseline gap-2 text-[17px] font-semibold tracking-tight"
            style={{ color: 'var(--text-primary)' }}
          >
            <span>{prediction.company_name}</span>
            <span className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
              NASDAQ:{prediction.ticker}
            </span>
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {isLiveFeed && quote.isIntraday ? (
            <>
              <span
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: 'var(--pos-bg)',
                  border: '1px solid var(--pos-border)',
                  color: 'var(--pos-text)',
                }}
              >
                <span
                  aria-hidden="true"
                  className="live-beacon inline-block h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: 'var(--pos)' }}
                />
                {marketLabel}
              </span>
              {quoteTime && <span>Updated {quoteTime}</span>}
            </>
          ) : (
            <>
              <span
                aria-hidden="true"
                className="inline-block h-1.5 w-1.5 rounded-full"
                style={{
                  backgroundColor: isLiveFeed ? 'var(--pos)' : 'var(--neu)',
                }}
              />
              <span>
                {isLiveFeed ? `${marketLabel} · ` : 'Offline snapshot · '}
                {formatFullDate(prediction.as_of_date)}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Price & Next-Day Forecast Strip */}
      <div
        className="flex flex-col gap-3 border-b pb-3.5 sm:flex-row sm:items-end sm:justify-between"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <div className="space-y-1.5">
          <div className="tnum flex flex-wrap items-baseline gap-2.5">
            <span
              className="text-[28px] font-semibold tracking-tight leading-none"
              style={{ color: 'var(--text-primary)', letterSpacing: '-0.025em' }}
            >
              {formatCurrency(quote.price)}
            </span>

            {quote.changePct != null && (
              <span className="text-xs font-medium" style={{ color: dailyColor }}>
                {quote.change != null ? `${formatSignedCurrency(quote.change)} ` : ''}
                ({formatSignedPct(quote.changePct)})
              </span>
            )}
            <span
              className="text-[11px] font-medium"
              style={{ color: quote.isIntraday ? 'var(--pos-text)' : 'var(--text-muted)' }}
            >
              {quote.isIntraday ? 'Live intraday' : 'Last close'}
            </span>
          </div>

          {quote.isIntraday && quote.settledClose != null && (
            <div
              className="tnum flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px]"
              style={{ color: 'var(--text-muted)' }}
            >
              <span>
                Last settled close (ML basis):{' '}
                <strong className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  {formatCurrency(quote.settledClose)}
                </strong>{' '}
                <span>({formatShortDate(prediction.as_of_date)})</span>
              </span>
              {quote.dayLow != null && quote.dayHigh != null && (
                <span>
                  Day range:{' '}
                  <strong className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {formatCurrency(quote.dayLow)} – {formatCurrency(quote.dayHigh)}
                  </strong>
                </span>
              )}
              {quote.volume != null && (
                <span>
                  Vol:{' '}
                  <strong className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {formatVolume(quote.volume)}
                  </strong>
                </span>
              )}
            </div>
          )}
        </div>

        {/* Clean Next-Day Forecast Readout */}
        <div
          className="sm:border-l sm:pl-5"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            Predicted close ({formatShortDate(prediction.target_date)})
            {quote.isIntraday ? ` · vs ${formatShortDate(prediction.as_of_date)} close` : ''}
          </div>
          <div className="tnum mt-0.5 flex flex-wrap items-baseline gap-2">
            <span
              className="text-lg font-semibold tracking-tight leading-none"
              style={{ color: 'var(--text-primary)', letterSpacing: '-0.015em' }}
            >
              {formatCurrency(prediction.predicted_close)}
            </span>
            <span className="text-xs font-medium" style={{ color: expColor }}>
              {formatSignedCurrency(prediction.predicted_change)} ({formatSignedPct(prediction.predicted_change_pct)})
            </span>
          </div>
          {prediction.estimate_range && (
            <div className="tnum mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Range {formatCurrency(prediction.estimate_range.low)} –{' '}
              {formatCurrency(prediction.estimate_range.high)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
