import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import TopBar from './components/TopBar';
import WatchlistSidebar from './components/WatchlistSidebar';
import QuoteHeader from './components/QuoteHeader';
import PriceChart from './components/PriceChart';
import PerformanceSummaryCard from './components/PerformanceSummaryCard';
import RiskProfilePanel from './components/RiskProfilePanel';
import TradingSignalPanel from './components/TradingSignalPanel';
import NewsFeedSection from './components/NewsFeedSection';
import MarketOverviewSection from './components/MarketOverviewSection';
import BacktestSection from './components/BacktestSection';
import PaperTradingSection from './components/PaperTradingSection';
import ModelInsightsTab from './components/ModelInsightsTab';
import HistoryArchiveTab from './components/HistoryArchiveTab';
import SystemHealthDialog from './components/SystemHealthDialog';
import {
  fetchAnalysis,
  fetchHealth,
  fetchHistory,
  fetchNewsArchive,
  fetchPredict,
  fetchStocks,
} from './services/api';
import { formatCurrency, formatSignedPct, getDisplayQuote } from './utils/formatters';

const DEFAULT_STOCKS = [
  { ticker: 'AAPL', company_name: 'Apple Inc.', model_name: 'LinearRegression', metrics: {} },
  { ticker: 'MSFT', company_name: 'Microsoft Corporation', model_name: 'LinearRegression', metrics: {} },
  { ticker: 'NVDA', company_name: 'NVIDIA Corporation', model_name: 'LinearRegression', metrics: {} },
  { ticker: 'GOOGL', company_name: 'Alphabet Inc. (Google)', model_name: 'LinearRegression', metrics: {} },
  { ticker: 'TSLA', company_name: 'Tesla, Inc.', model_name: 'LinearRegression', metrics: {} },
];

export default function App() {
  const [stocks, setStocks] = useState(DEFAULT_STOCKS);
  const [selectedTicker, setSelectedTicker] = useState('NVDA');
  const [activeSection, setActiveSection] = useState('dashboard');
  const [searchQuery, setSearchQuery] = useState('');

  const [analysesCache, setAnalysesCache] = useState({});
  const [quotesMap, setQuotesMap] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [health, setHealth] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [historyData, setHistoryData] = useState(null);
  const [newsArchive, setNewsArchive] = useState(null);
  const [historyLoading, setHistoryLoading] = useState(false);

  const abortRef = useRef(null);
  const currentAnalysis = analysesCache[selectedTicker] || null;

  const loadHealth = useCallback(async () => {
    try {
      const data = await fetchHealth();
      setHealth(data);
    } catch {
      setHealth(null);
    }
  }, []);

  useEffect(() => {
    let active = true;
    loadHealth();
    fetchStocks()
      .then((res) => {
        if (!active || !res?.stocks?.length) return;
        setStocks(res.stocks);
        Promise.allSettled(
          res.stocks.map((s) =>
            fetchPredict(s.ticker).then((pred) => {
              if (active && pred?.ticker) {
                setQuotesMap((prev) => ({ ...prev, [pred.ticker]: pred }));
              }
            })
          )
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [loadHealth]);

  const loadHistoryBundle = useCallback(async (ticker, signal) => {
    setHistoryLoading(true);
    try {
      const [hist, news] = await Promise.all([
        fetchHistory(ticker, { limit: 25, signal }),
        fetchNewsArchive(ticker, { limit: 40, signal }),
      ]);
      setHistoryData(hist);
      setNewsArchive(news);
    } catch (err) {
      if (err.name !== 'AbortError') {
        setHistoryData(null);
        setNewsArchive(null);
      }
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  const loadTicker = useCallback(
    async (ticker, { refresh = false } = {}) => {
      if (abortRef.current) abortRef.current.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      setError(null);
      try {
        const result = await fetchAnalysis(ticker, { refresh, signal: controller.signal });
        setAnalysesCache((prev) => ({ ...prev, [ticker]: result }));
        if (result?.prediction) {
          setQuotesMap((prev) => ({ ...prev, [ticker]: result.prediction }));
        }
        loadHistoryBundle(ticker, controller.signal);
      } catch (err) {
        if (err.name !== 'AbortError') {
          setError(err.message || 'Failed to fetch stock analysis.');
        }
      } finally {
        if (abortRef.current === controller) {
          setLoading(false);
        }
      }
    },
    [loadHistoryBundle]
  );

  useEffect(() => {
    if (analysesCache[selectedTicker]) {
      setError(null);
      setLoading(false);
      loadHistoryBundle(selectedTicker);
      return;
    }
    loadTicker(selectedTicker, { refresh: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTicker]);

  useEffect(() => {
    if (currentAnalysis?.prediction) {
      const { ticker, predicted_change_pct } = currentAnalysis.prediction;
      const quote = getDisplayQuote(currentAnalysis.prediction);
      const shownPct = quote.isIntraday && quote.changePct != null ? quote.changePct : predicted_change_pct;
      document.title = `${ticker} ${formatCurrency(quote.price)} (${formatSignedPct(shownPct)}) — Stock Price Analyzer`;
    } else {
      document.title = `${selectedTicker} — Stock Price Analyzer`;
    }
  }, [currentAnalysis, selectedTicker]);

  // Lightweight 60s live-quote refresh during active US market sessions
  // (calls fast /api/predict without re-running FinBERT or writing MongoDB records)
  const hasActiveSession = Object.values(quotesMap).some(
    (q) => q?.live_quote?.is_intraday || q?.live_quote?.market_state === 'REGULAR'
  );

  useEffect(() => {
    if (!hasActiveSession || !stocks.length) return undefined;
    let cancelled = false;

    const pollLiveQuotes = async () => {
      if (document.visibilityState !== 'visible') return;
      await Promise.allSettled(
        stocks.map((s) =>
          fetchPredict(s.ticker, { refresh: true }).then((pred) => {
            if (cancelled || !pred?.ticker) return;
            setQuotesMap((prev) => ({ ...prev, [pred.ticker]: pred }));
            setAnalysesCache((prev) =>
              prev[pred.ticker]
                ? { ...prev, [pred.ticker]: { ...prev[pred.ticker], prediction: pred } }
                : prev
            );
          })
        )
      );
    };

    const timerId = window.setInterval(pollLiveQuotes, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timerId);
    };
  }, [hasActiveSession, stocks]);

  const warnings = [];
  if (currentAnalysis?.prediction?.data_source === 'cached_csv') {
    warnings.push(
      currentAnalysis.prediction.data_warning ||
        'Live Yahoo Finance feed unavailable — displaying offline snapshot data/all_prices.csv.'
    );
  }
  if (currentAnalysis?.sentiment && currentAnalysis.sentiment.status !== 'ok') {
    warnings.push(
      currentAnalysis.sentiment.warning ||
        `News sentiment fallback active (status: ${currentAnalysis.sentiment.status}).`
    );
  }
  if (currentAnalysis && currentAnalysis.database !== 'connected') {
    warnings.push('MongoDB is offline — live analysis is shown without history persistence.');
  }

  return (
    <div className="flex min-h-screen flex-col" style={{ backgroundColor: 'var(--bg-app)' }}>
      <a href="#main-content" className="skip-link visually-hidden">
        Skip to main content
      </a>

      <TopBar
        stocks={stocks}
        selectedTicker={selectedTicker}
        onSelectTicker={(sym) => setSelectedTicker(sym)}
        activeSection={activeSection}
        onSelectSection={(sec) => setActiveSection(sec)}
        analysesCache={analysesCache}
        quotesMap={quotesMap}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        loading={loading}
        onRefresh={() => {
          loadHealth();
          loadTicker(selectedTicker, { refresh: true });
        }}
        health={health}
        onOpenSettings={() => {
          loadHealth();
          setSettingsOpen(true);
        }}
      />

      {/* Three-Column Layout: Left Watchlist | Center Chart & News | Right Analytics */}
      <div className="grid flex-1 grid-cols-1 lg:grid-cols-[264px_minmax(0,1fr)] xl:grid-cols-[276px_minmax(0,1fr)_364px]">
        <WatchlistSidebar
          stocks={stocks}
          selectedTicker={selectedTicker}
          onSelectTicker={(sym) => {
            setSelectedTicker(sym);
            if (activeSection === 'overview') setActiveSection('dashboard');
          }}
          analysesCache={analysesCache}
          quotesMap={quotesMap}
          searchQuery={searchQuery}
        />

        <main className="min-w-0 space-y-5 p-4 sm:p-6">
          {loading && (
            <div
              role="progressbar"
              aria-label={`Analyzing ${selectedTicker}`}
              className="flex items-center justify-between gap-3 rounded-md px-3.5 py-2 text-xs"
              style={{
                backgroundColor: 'var(--bg-card)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
            >
              <span className="flex items-center gap-2">
                <RefreshCw size={12} aria-hidden="true" className="animate-spin" />
                <span>
                  Updating forecast and news sentiment for{' '}
                  <strong className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {selectedTicker}
                  </strong>
                  …
                </span>
              </span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-md px-4 py-2.5 text-xs"
              style={{
                backgroundColor: 'var(--neg-bg)',
                border: '1px solid var(--neg-border)',
                color: 'var(--neg-text)',
              }}
            >
              <span>{error}</span>
              <button
                type="button"
                onClick={() => loadTicker(selectedTicker, { refresh: true })}
                className="cursor-pointer rounded-md px-3 py-1 text-xs font-medium"
                style={{
                  backgroundColor: 'var(--bg-card)',
                  border: '1px solid var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                Retry
              </button>
            </div>
          )}

          {warnings.length > 0 && (
            <div
              role="status"
              className="space-y-1 rounded-md px-3.5 py-2 text-xs"
              style={{
                backgroundColor: 'var(--neu-bg)',
                border: '1px solid var(--neu-border)',
                color: 'var(--neu-text)',
              }}
            >
              {warnings.map((w, idx) => (
                <div key={idx}>{w}</div>
              ))}
            </div>
          )}

          {activeSection === 'overview' ? (
            <MarketOverviewSection
              stocks={stocks}
              analysesCache={analysesCache}
              quotesMap={quotesMap}
              selectedTicker={selectedTicker}
              onSelectStockToDashboard={(sym) => {
                setSelectedTicker(sym);
                setActiveSection('dashboard');
              }}
            />
          ) : activeSection === 'backtest' ? (
            <BacktestSection
              ticker={selectedTicker}
              stocks={stocks}
              onSelectTicker={(sym) => setSelectedTicker(sym)}
              onOpenPaperTrading={() => setActiveSection('portfolio')}
            />
          ) : activeSection === 'portfolio' ? (
            <PaperTradingSection
              stocks={stocks}
              selectedTicker={selectedTicker}
              onSelectTicker={(sym) => setSelectedTicker(sym)}
              analysesCache={analysesCache}
              quotesMap={quotesMap}
              onOpenStockDashboard={(sym) => {
                setSelectedTicker(sym);
                setActiveSection('dashboard');
              }}
            />
          ) : activeSection === 'analysis' ? (
            <>
              <QuoteHeader analysis={currentAnalysis} loading={loading} />
              <PriceChart prediction={currentAnalysis?.prediction} loading={loading} />
              <ModelInsightsTab prediction={currentAnalysis?.prediction} />
              <HistoryArchiveTab
                historyData={historyData}
                newsArchive={newsArchive}
                loading={historyLoading}
              />
            </>
          ) : activeSection === 'news' ? (
            <>
              <QuoteHeader analysis={currentAnalysis} loading={loading} />
              <NewsFeedSection
                sentiment={currentAnalysis?.sentiment}
                loading={loading}
                defaultExpanded
              />
              <HistoryArchiveTab
                historyData={historyData}
                newsArchive={newsArchive}
                loading={historyLoading}
              />
            </>
          ) : (
            <>
              <QuoteHeader analysis={currentAnalysis} loading={loading} />
              <PriceChart prediction={currentAnalysis?.prediction} loading={loading} />
              <NewsFeedSection sentiment={currentAnalysis?.sentiment} loading={loading} />
            </>
          )}
        </main>

        {/* Right Analytics Rail — Spacious Interactive Financial Cards */}
        <aside
          aria-label="Performance, risk, and trading analytics"
          className="space-y-5 border-t p-4 sm:p-5 lg:col-span-2 xl:col-span-1 xl:border-t-0 xl:border-l"
          style={{
            backgroundColor: 'var(--bg-panel)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <PerformanceSummaryCard prediction={currentAnalysis?.prediction} loading={loading} />
          <RiskProfilePanel
            risk={currentAnalysis?.risk}
            history={currentAnalysis?.prediction?.history}
            dailyReturns={currentAnalysis?.prediction?.daily_returns}
            loading={loading}
          />
          <TradingSignalPanel
            tradingSignal={currentAnalysis?.trading_signal}
            prediction={currentAnalysis?.prediction}
            sentiment={currentAnalysis?.sentiment}
            risk={currentAnalysis?.risk}
            loading={loading}
          />
        </aside>
      </div>

      <SystemHealthDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        health={health}
        onRefreshHealth={loadHealth}
      />
    </div>
  );
}
