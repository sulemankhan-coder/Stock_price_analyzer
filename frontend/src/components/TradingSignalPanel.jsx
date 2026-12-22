import { formatSignedPct, formatSignedScore, getToneVars } from '../utils/formatters';

function getSignalTone(signal) {
  if (signal === 'Buy') return 'bull';
  if (signal === 'Sell') return 'bear';
  return 'warn';
}

const STANCES = ['Sell', 'Hold', 'Buy'];

export default function TradingSignalPanel({ tradingSignal, prediction, sentiment, risk, loading }) {
  if (loading && !tradingSignal) {
    return (
      <section aria-label="Loading trading signal" className="space-y-2.5">
        <div className="skeleton h-4 w-28" />
        <div className="skeleton h-36 w-full" />
      </section>
    );
  }

  if (!tradingSignal) return null;

  const tone = getToneVars(getSignalTone(tradingSignal.signal));
  const activeIdx = Math.max(0, STANCES.indexOf(tradingSignal.signal));

  return (
    <section aria-labelledby="signal-panel-title" className="animate-panel-enter space-y-2.5">
      <div className="flex items-center justify-between">
        <h2 id="signal-panel-title" className="section-title text-[13px] font-semibold">
          Trading Signal
        </h2>
        <span
          className="inline-flex items-center gap-1.5 text-xs font-medium"
          style={{ color: tone.color }}
        >
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: tone.color }}
          />
          {tradingSignal.signal}
        </span>
      </div>

      <div className="surface-card space-y-3.5 p-4">
        {/* Animated Sliding Sell / Hold / Buy Consensus Bar */}
        <div
          className="relative grid grid-cols-3 rounded-md p-1"
          style={{ backgroundColor: 'var(--bg-panel)', border: '1px solid var(--border-hairline)' }}
          role="img"
          aria-label={`Trading signal: ${tradingSignal.signal}`}
        >
          {/* Smooth sliding highlight */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1 bottom-1 left-1 rounded transition-transform duration-500 ease-out"
            style={{
              width: 'calc((100% - 8px) / 3)',
              transform: `translateX(${activeIdx * 100}%)`,
              backgroundColor: tone.bg,
              border: `1px solid ${tone.border}`,
            }}
          />
          {STANCES.map((stance) => {
            const active = tradingSignal.signal === stance;
            return (
              <div
                key={stance}
                className="relative z-1 py-1.5 text-center text-xs font-semibold transition-colors duration-300"
                style={{
                  color: active ? tone.color : 'var(--text-muted)',
                }}
              >
                {stance}
              </div>
            );
          })}
        </div>

        {/* 3 Compact Live Input Chips */}
        {(prediction || sentiment || risk) && (
          <div
            className="tnum grid grid-cols-3 gap-px overflow-hidden rounded-md border text-center"
            style={{
              backgroundColor: 'var(--border-hairline)',
              borderColor: 'var(--border-hairline)',
            }}
          >
            <div className="px-2 py-2" style={{ backgroundColor: 'var(--bg-panel)' }}>
              <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                Forecast
              </div>
              <div
                className="mt-0.5 text-xs font-semibold"
                style={{
                  color:
                    (prediction?.predicted_change_pct ?? 0) > 0.5
                      ? 'var(--pos-text)'
                      : (prediction?.predicted_change_pct ?? 0) < -0.5
                        ? 'var(--neg-text)'
                        : 'var(--text-primary)',
                }}
              >
                {prediction ? formatSignedPct(prediction.predicted_change_pct) : '—'}
              </div>
            </div>
            <div className="px-2 py-2" style={{ backgroundColor: 'var(--bg-panel)' }}>
              <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                Sentiment
              </div>
              <div
                className="mt-0.5 text-xs font-semibold"
                style={{
                  color:
                    (sentiment?.average_score ?? 0) > 0.15
                      ? 'var(--pos-text)'
                      : (sentiment?.average_score ?? 0) < -0.15
                        ? 'var(--neg-text)'
                        : 'var(--text-primary)',
                }}
              >
                {sentiment ? formatSignedScore(sentiment.average_score, 2) : '—'}
              </div>
            </div>
            <div className="px-2 py-2" style={{ backgroundColor: 'var(--bg-panel)' }}>
              <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                Risk
              </div>
              <div className="mt-0.5 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                {risk?.risk_level || '—'}
              </div>
            </div>
          </div>
        )}

        <p
          className="m-0 border-t pt-3 text-xs leading-relaxed"
          style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
        >
          {tradingSignal.rationale}
        </p>
      </div>
    </section>
  );
}
