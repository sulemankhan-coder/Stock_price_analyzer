import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Globe,
  LayoutDashboard,
  LineChart,
  Newspaper,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import brandLogo from '../assets/brand-logo.jpg';
import StockBadge from './StockBadge';
import { formatCurrency, formatSignedPct, getDisplayQuote } from '../utils/formatters';

function BrandMark({ onHome }) {
  return (
    <button
      type="button"
      onClick={onHome}
      className="brand-trigger flex cursor-pointer items-center gap-3.5 border-0 bg-transparent p-0 text-left select-none"
      aria-label="Stock Price Analyzer — Go to Dashboard"
    >
      <div className="brand-logo-frame relative h-11 w-11 shrink-0 overflow-hidden rounded-xl">
        <img src={brandLogo} alt="" className="h-full w-full object-cover" />
      </div>
      <div className="flex flex-col leading-none">
        <div className="flex items-center gap-2">
          <span
            className="text-[18px] font-bold tracking-tight sm:text-[20px]"
            style={{ color: '#f3f7fc' }}
          >
            Stock Price Analyzer
          </span>
          <span
            className="hidden items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold tracking-wider uppercase sm:inline-flex"
            style={{
              backgroundColor: 'var(--blue-bg)',
              border: '1px solid var(--blue-border)',
              color: 'var(--blue-text)',
            }}
          >
            <Sparkles size={10} aria-hidden="true" />
            AI
          </span>
        </div>
        <span
          className="mt-1 text-[11px] font-medium tracking-wider uppercase"
          style={{ color: 'var(--text-muted)' }}
        >
          Market Intelligence &amp; Sentiment Terminal
        </span>
      </div>
    </button>
  );
}

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'overview', label: 'Market Overview', icon: Globe },
  { id: 'analysis', label: 'Stock Analysis', icon: LineChart },
  { id: 'backtest', label: 'Backtesting', icon: Activity },
  { id: 'portfolio', label: 'Paper Trading', icon: Wallet },
  { id: 'news', label: 'News & Sentiment', icon: Newspaper },
];

export default function TopBar({
  stocks,
  selectedTicker,
  onSelectTicker,
  activeSection,
  onSelectSection,
  analysesCache,
  quotesMap,
  searchQuery,
  onSearchChange,
  loading,
  onRefresh,
  health,
  onOpenSettings,
}) {
  const [searchFocused, setSearchFocused] = useState(false);
  const searchWrapRef = useRef(null);
  const inputRef = useRef(null);

  const apiUp = health?.status === 'ok';
  const dbUp = health?.database === 'connected';
  const hasLiveIntraday = useMemo(
    () =>
      stocks.some((st) => {
        const pred = analysesCache[st.ticker]?.prediction || quotesMap?.[st.ticker];
        return Boolean(pred?.live_quote?.is_intraday);
      }),
    [stocks, analysesCache, quotesMap]
  );

  useEffect(() => {
    const onDocClick = (event) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(event.target)) {
        setSearchFocused(false);
      }
    };
    const onKey = (event) => {
      if (event.key === '/' && document.activeElement !== inputRef.current) {
        const tag = document.activeElement?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA') {
          event.preventDefault();
          inputRef.current?.focus();
        }
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return stocks;
    return stocks.filter(
      (s) =>
        s.ticker.toLowerCase().includes(q) ||
        (s.company_name || '').toLowerCase().includes(q)
    );
  }, [stocks, searchQuery]);

  return (
    <header
      className="topbar-header sticky top-0 z-30 border-b"
      style={{
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* Primary Navigation Bar */}
      <div className="flex min-h-[76px] flex-wrap items-center justify-between gap-3 px-5 py-3.5 lg:px-6">
        <div className="flex flex-wrap items-center gap-5">
          <BrandMark onHome={() => onSelectSection('dashboard')} />

          <div
            aria-hidden="true"
            className="hidden h-9 w-px 2xl:block"
            style={{ backgroundColor: 'var(--border-subtle)' }}
          />

          <nav
            aria-label="Primary navigation"
            className="nav-dock flex items-center gap-1 overflow-x-auto rounded-xl p-1.5"
          >
            {NAV_ITEMS.map((item) => {
              const isActive = activeSection === item.id;
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => onSelectSection(item.id)}
                  className={`nav-pill flex cursor-pointer items-center gap-2 rounded-lg border-0 px-3.5 py-2.5 text-[13.5px] font-semibold tracking-tight whitespace-nowrap ${
                    isActive ? 'nav-pill-active' : ''
                  }`}
                >
                  <Icon
                    size={16}
                    strokeWidth={isActive ? 2.25 : 1.9}
                    aria-hidden="true"
                    style={{ opacity: isActive ? 1 : 0.8 }}
                  />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Right Controls: Search + Refresh + System Settings */}
        <div className="flex items-center gap-2.5">
          <div ref={searchWrapRef} className="relative">
            <div
              className={`flex h-10 w-52 items-center gap-2.5 rounded-xl px-3.5 transition-all sm:w-64 ${
                searchFocused ? 'topbar-search-focused' : ''
              }`}
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <Search
                size={15}
                aria-hidden="true"
                style={{ color: searchFocused ? 'var(--blue-text)' : 'var(--text-muted)' }}
              />
              <label htmlFor="stock-search-input" className="visually-hidden">
                Search stocks
              </label>
              <input
                ref={inputRef}
                id="stock-search-input"
                type="text"
                value={searchQuery}
                onFocus={() => setSearchFocused(true)}
                onChange={(e) => onSearchChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && searchMatches.length > 0) {
                    onSelectTicker(searchMatches[0].ticker);
                    onSearchChange('');
                    setSearchFocused(false);
                    inputRef.current?.blur();
                  } else if (e.key === 'Escape') {
                    onSearchChange('');
                    setSearchFocused(false);
                    inputRef.current?.blur();
                  }
                }}
                placeholder="Search stocks…"
                className="w-full border-0 bg-transparent text-[13.5px] focus:outline-none"
                style={{ color: 'var(--text-primary)' }}
                autoComplete="off"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  className="cursor-pointer border-0 bg-transparent p-0"
                  style={{ color: 'var(--text-muted)' }}
                  aria-label="Clear search"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              ) : (
                <kbd
                  aria-hidden="true"
                  className="hidden rounded-md px-1.5 py-0.5 text-[11px] font-medium sm:inline"
                  style={{
                    color: 'var(--text-muted)',
                    backgroundColor: 'var(--bg-panel)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  /
                </kbd>
              )}
            </div>

            {searchFocused && (
              <div
                className="absolute right-0 z-40 mt-2 w-72 overflow-hidden rounded-xl py-1.5 shadow-2xl"
                style={{
                  backgroundColor: 'var(--bg-card)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                {searchMatches.length === 0 ? (
                  <div className="px-3.5 py-3 text-xs" style={{ color: 'var(--text-muted)' }}>
                    No matching symbol
                  </div>
                ) : (
                  searchMatches.map((st) => {
                    const pred = analysesCache[st.ticker]?.prediction || quotesMap?.[st.ticker];
                    const quote = getDisplayQuote(pred);
                    return (
                      <button
                        key={st.ticker}
                        type="button"
                        onClick={() => {
                          onSelectTicker(st.ticker);
                          onSearchChange('');
                          setSearchFocused(false);
                        }}
                        className="flex w-full cursor-pointer items-center justify-between gap-2 border-0 bg-transparent px-3.5 py-2.5 text-left transition-colors hover:bg-white/5"
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <StockBadge ticker={st.ticker} size="xs" />
                          <span className="min-w-0">
                            <span
                              className="block text-[13.5px] font-semibold"
                              style={{ color: 'var(--text-primary)' }}
                            >
                              {st.ticker}
                            </span>
                            <span
                              className="block max-w-36 truncate text-xs"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {st.company_name}
                            </span>
                          </span>
                        </span>
                        <span className="tnum text-right">
                          <span
                            className="block text-[13.5px] font-medium"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {quote.price != null ? formatCurrency(quote.price) : '—'}
                          </span>
                          {quote.changePct != null && (
                            <span
                              className="block text-[11.5px] font-medium"
                              style={{ color: quote.changePct >= 0 ? 'var(--pos-text)' : 'var(--neg-text)' }}
                            >
                              {formatSignedPct(quote.changePct)}
                            </span>
                          )}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="topbar-control flex h-10 cursor-pointer items-center gap-2 rounded-xl px-3.5 text-[13px] font-medium disabled:cursor-not-allowed disabled:opacity-55"
            aria-label={`Refresh live data for ${selectedTicker}`}
          >
            <RefreshCw size={14} aria-hidden="true" className={loading ? 'animate-spin' : ''} />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className="topbar-control flex h-10 cursor-pointer items-center gap-2 rounded-xl px-3.5 text-[13px] font-medium"
            aria-label="Open platform settings and status"
          >
            <span
              aria-hidden="true"
              className={`h-2 w-2 rounded-full ${apiUp && dbUp ? 'live-beacon' : ''}`}
              style={{
                backgroundColor: !health
                  ? 'var(--text-muted)'
                  : apiUp && dbUp
                    ? 'var(--pos)'
                    : 'var(--neu)',
              }}
            />
            <SlidersHorizontal size={14} aria-hidden="true" />
            <span className="hidden sm:inline">Settings</span>
          </button>
        </div>
      </div>

      {/* Live Scrolling Exchange Ticker Tape (Seamless Infinite Marquee, Pauses on Hover) */}
      <div
        className="flex items-center border-t"
        style={{
          backgroundColor: 'var(--bg-app)',
          borderColor: 'var(--border-hairline)',
        }}
        aria-label="Live market ticker tape"
      >
        {/* Pinned Live Tape Label */}
        <div
          className="flex shrink-0 items-center gap-2 border-r px-4 py-2.5 lg:px-5"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <span
            aria-hidden="true"
            className="live-beacon inline-block h-2 w-2 rounded-full"
            style={{ backgroundColor: 'var(--pos)' }}
          />
          <span
            className="ticker-font text-[11px] font-semibold tracking-wide"
            style={{ color: hasLiveIntraday ? 'var(--pos-text)' : 'var(--text-secondary)' }}
          >
            {hasLiveIntraday ? 'LIVE' : 'MARKETS'}
          </span>
        </div>

        {/* Continuous Marquee Viewport */}
        <div className="ticker-tape-viewport py-2">
          <div className="ticker-tape-track">
            {/* Two identical halves so translate3d(-50%) loops with zero jump */}
            {[0, 1].map((halfIdx) => (
              <div
                key={halfIdx}
                aria-hidden={halfIdx === 1 ? 'true' : undefined}
                className="flex shrink-0 items-center"
              >
                {[0, 1].map((repIdx) =>
                  stocks.map((st) => {
                    const pred = analysesCache[st.ticker]?.prediction || quotesMap?.[st.ticker];
                    const quote = getDisplayQuote(pred);
                    const isSelected = st.ticker === selectedTicker;
                    const isUp = (quote.changePct ?? 0) >= 0;
                    const pctColor =
                      quote.changePct == null
                        ? 'var(--text-muted)'
                        : isUp
                          ? 'var(--pos-text)'
                          : 'var(--neg-text)';
                    const isDuplicate = halfIdx === 1 || repIdx === 1;

                    return (
                      <div
                        key={`${halfIdx}-${repIdx}-${st.ticker}`}
                        className="flex shrink-0 items-center"
                      >
                        <button
                          type="button"
                          tabIndex={isDuplicate ? -1 : 0}
                          onClick={() => onSelectTicker(st.ticker)}
                          title={
                            quote.isIntraday && quote.settledClose != null
                              ? `${st.ticker} Live: ${formatCurrency(quote.price)} · Last close: ${formatCurrency(quote.settledClose)}`
                              : undefined
                          }
                          className="ticker-font flex cursor-pointer items-center gap-2.5 rounded-md border-0 px-3.5 py-1 transition-all duration-150 hover:bg-white/5"
                          style={{
                            backgroundColor: isSelected ? 'var(--bg-card)' : 'transparent',
                          }}
                        >
                          <StockBadge ticker={st.ticker} size="xs" />
                          <span
                            className="text-[13px] font-semibold tracking-tight"
                            style={{ color: isSelected ? '#ffffff' : 'var(--text-primary)' }}
                          >
                            {st.ticker}
                          </span>
                          <span
                            className="text-[13px] font-medium"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {quote.price != null ? formatCurrency(quote.price) : '—'}
                          </span>
                          {quote.changePct != null && (
                            <span
                              className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-xs font-medium"
                              style={{
                                color: pctColor,
                                backgroundColor: isUp ? 'var(--pos-bg)' : 'var(--neg-bg)',
                              }}
                            >
                              <span aria-hidden="true" className="text-[9px]">
                                {isUp ? '▲' : '▼'}
                              </span>
                              {formatSignedPct(quote.changePct)}
                            </span>
                          )}
                        </button>
                        <span
                          aria-hidden="true"
                          className="mx-1.5 h-3.5 w-px shrink-0"
                          style={{ backgroundColor: 'var(--border-hairline)' }}
                        />
                      </div>
                    );
                  })
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </header>
  );
}
