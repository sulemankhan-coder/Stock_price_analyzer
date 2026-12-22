import StockBadge from './StockBadge';
import { formatCurrency, formatSignedPct, getDisplayQuote } from '../utils/formatters';

export default function WatchlistSidebar({
  stocks,
  selectedTicker,
  onSelectTicker,
  analysesCache,
  quotesMap,
  searchQuery,
}) {
  const query = (searchQuery || '').trim().toLowerCase();
  const visibleStocks = query
    ? stocks.filter(
        (s) =>
          s.ticker.toLowerCase().includes(query) ||
          (s.company_name || '').toLowerCase().includes(query)
      )
    : stocks;

  const anyIntraday = visibleStocks.some((s) => {
    const p = analysesCache[s.ticker]?.prediction || quotesMap?.[s.ticker];
    return Boolean(p?.live_quote?.is_intraday);
  });

  return (
    <aside
      aria-label="Stock watchlist"
      className="flex flex-col border-b lg:border-r lg:border-b-0"
      style={{
        backgroundColor: 'var(--bg-panel)',
        borderColor: 'var(--border-hairline)',
      }}
    >
      <div
        className="flex items-center justify-between border-b px-4 py-3"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
          Watchlist
        </span>
        <span
          className="inline-flex items-center gap-1.5 text-[11px]"
          style={{ color: anyIntraday ? 'var(--pos-text)' : 'var(--text-muted)' }}
        >
          {anyIntraday && (
            <span
              aria-hidden="true"
              className="live-beacon inline-block h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: 'var(--pos)' }}
            />
          )}
          {anyIntraday ? 'Live / 1D' : 'Last / 1D'}
        </span>
      </div>

      <ul
        role="list"
        className="m-0 flex list-none divide-x overflow-x-auto p-0 lg:flex-col lg:divide-x-0 lg:divide-y lg:overflow-x-visible"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        {visibleStocks.map((stock) => {
          const isSelected = stock.ticker === selectedTicker;
          const analysis = analysesCache[stock.ticker];
          const prediction = analysis?.prediction || quotesMap?.[stock.ticker];
          const quote = getDisplayQuote(prediction);

          const changeColor =
            quote.changePct == null
              ? 'var(--text-muted)'
              : quote.changePct >= 0
                ? 'var(--pos-text)'
                : 'var(--neg-text)';

          return (
            <li
              key={stock.ticker}
              className="min-w-52 shrink-0 lg:min-w-0"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              <button
                type="button"
                aria-current={isSelected ? 'true' : undefined}
                onClick={() => onSelectTicker(stock.ticker)}
                title={
                  quote.isIntraday && quote.settledClose != null
                    ? `${stock.ticker} Live: ${formatCurrency(quote.price)} · Last settled close: ${formatCurrency(quote.settledClose)}`
                    : undefined
                }
                className="relative flex w-full cursor-pointer items-center justify-between gap-3 border-0 px-4 py-4 text-left transition-colors hover:bg-white/3"
                style={{
                  backgroundColor: isSelected ? 'var(--bg-card)' : 'transparent',
                }}
              >
                {isSelected && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-0.5 lg:inset-y-0 lg:right-auto lg:left-0 lg:h-auto lg:w-0.5"
                    style={{ backgroundColor: 'var(--blue)' }}
                  />
                )}

                <div className="flex min-w-0 items-center gap-3">
                  <StockBadge ticker={stock.ticker} size="md" />
                  <div className="min-w-0">
                    <div
                      className="text-sm font-semibold leading-snug"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {stock.ticker}
                    </div>
                    <div className="truncate text-xs" style={{ color: 'var(--text-muted)' }}>
                      {stock.company_name}
                    </div>
                  </div>
                </div>

                <div className="tnum shrink-0 text-right">
                  {quote.price != null ? (
                    <>
                      <div
                        className="text-sm font-semibold leading-snug"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {formatCurrency(quote.price)}
                      </div>
                      <div className="text-xs font-medium" style={{ color: changeColor }}>
                        {quote.changePct != null ? formatSignedPct(quote.changePct) : '—'}
                      </div>
                    </>
                  ) : (
                    <div className="space-y-1">
                      <div className="skeleton ml-auto h-3.5 w-14" />
                      <div className="skeleton ml-auto h-3 w-10" />
                    </div>
                  )}
                </div>
              </button>
            </li>
          );
        })}

        {visibleStocks.length === 0 && (
          <li className="px-4 py-6 text-xs" style={{ color: 'var(--text-muted)' }}>
            No matches for &ldquo;{searchQuery}&rdquo;
          </li>
        )}
      </ul>
    </aside>
  );
}
