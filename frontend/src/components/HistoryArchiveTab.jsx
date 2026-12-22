import { useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import {
  formatCurrency,
  formatShortDate,
  formatSignedPct,
  formatSignedScore,
  formatTimestamp,
  getToneVars,
} from '../utils/formatters';

function badgeTone(signal) {
  const s = String(signal || '');
  if (s === 'Buy' || s.toLowerCase() === 'positive') return getToneVars('bull');
  if (s === 'Sell' || s.toLowerCase() === 'negative') return getToneVars('bear');
  return getToneVars('neutral');
}

export default function HistoryArchiveTab({ historyData, newsArchive, loading }) {
  const [view, setView] = useState('analyses');

  if (loading && !historyData) {
    return (
      <div className="surface-card space-y-3 p-4">
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="skeleton h-14 w-full" />
          ))}
        </div>
        <div className="skeleton h-48 w-full" />
      </div>
    );
  }

  const records = historyData?.records || [];
  const archivedNews = newsArchive?.articles || [];

  return (
    <section className="surface-card space-y-4 p-4" aria-label="Prediction history and news archive">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="segmented" role="group" aria-label="Archive view">
          <button
            type="button"
            aria-pressed={view === 'analyses'}
            onClick={() => setView('analyses')}
            className="segmented-btn tnum"
          >
            Prediction history ({records.length})
          </button>
          <button
            type="button"
            aria-pressed={view === 'news'}
            onClick={() => setView('news')}
            className="segmented-btn tnum"
          >
            Archived headlines ({archivedNews.length})
          </button>
        </div>
      </div>

      {view === 'analyses' && (
        <div className="tnum grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {[
            { label: 'Logged runs', value: String(historyData?.count ?? 0) },
            { label: 'Scored outcomes', value: String(historyData?.evaluated_count ?? 0) },
            {
              label: 'Direction hit rate',
              value:
                historyData?.direction_hit_rate_pct != null
                  ? `${historyData.direction_hit_rate_pct.toFixed(1)}%`
                  : 'Pending close',
            },
            {
              label: 'Mean abs error',
              value:
                historyData?.mean_abs_error != null
                  ? formatCurrency(historyData.mean_abs_error)
                  : 'Pending close',
            },
          ].map((kpi) => (
            <div
              key={kpi.label}
              className="rounded-md px-3 py-2.5"
              style={{ backgroundColor: 'var(--bg-panel)', border: '1px solid var(--border-hairline)' }}
            >
              <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {kpi.label}
              </div>
              <div className="mt-0.5 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                {kpi.value}
              </div>
            </div>
          ))}
        </div>
      )}

      {view === 'analyses' ? (
        records.length === 0 ? (
          <div
            className="rounded-md py-8 text-center text-xs"
            style={{
              backgroundColor: 'var(--bg-panel)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-muted)',
            }}
          >
            No persisted analysis runs found for this symbol yet.
          </div>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="history-table-caption"
            className="table-wrapper rounded-md"
            style={{ border: '1px solid var(--border-hairline)' }}
          >
            <table className="fin-table tnum">
              <caption id="history-table-caption" className="visually-hidden">
                Historical predictions logged in MongoDB with actual next-day outcomes
              </caption>
              <thead>
                <tr>
                  <th scope="col">Timestamp</th>
                  <th scope="col">Session → Target</th>
                  <th scope="col" className="col-num">Close</th>
                  <th scope="col" className="col-num">Predicted</th>
                  <th scope="col" className="col-num">Expected</th>
                  <th scope="col">Signal</th>
                  <th scope="col" className="col-num">Risk</th>
                  <th scope="col" className="col-num">Sentiment</th>
                  <th scope="col">Actual outcome</th>
                </tr>
              </thead>
              <tbody>
                {records.map((rec) => {
                  const sig = badgeTone(rec.signal);
                  const pctColor =
                    rec.predicted_change_pct > 0
                      ? 'var(--pos-text)'
                      : rec.predicted_change_pct < 0
                        ? 'var(--neg-text)'
                        : 'var(--text-secondary)';

                  return (
                    <tr key={rec.id}>
                      <td style={{ color: 'var(--text-secondary)' }}>
                        {formatTimestamp(rec.created_at)}
                      </td>
                      <td>
                        {formatShortDate(rec.as_of_date)} → {formatShortDate(rec.target_date)}
                      </td>
                      <td className="col-num">{formatCurrency(rec.current_close)}</td>
                      <td className="col-num font-medium">{formatCurrency(rec.predicted_close)}</td>
                      <td className="col-num font-medium" style={{ color: pctColor }}>
                        {formatSignedPct(rec.predicted_change_pct)}
                      </td>
                      <td>
                        <span
                          className="rounded px-1.5 py-0.5 text-[11px] font-medium"
                          style={{ color: sig.color, backgroundColor: sig.bg }}
                        >
                          {rec.signal}
                        </span>
                      </td>
                      <td className="col-num">
                        {rec.risk_score}{' '}
                        <span style={{ color: 'var(--text-muted)' }}>({rec.risk_level})</span>
                      </td>
                      <td className="col-num">{formatSignedScore(rec.sentiment_score, 2)}</td>
                      <td>
                        {rec.outcome ? (
                          <span
                            style={{
                              color: rec.outcome.direction_correct
                                ? 'var(--pos-text)'
                                : 'var(--neg-text)',
                            }}
                          >
                            {formatCurrency(rec.outcome.actual_close)} (err{' '}
                            {formatCurrency(rec.outcome.abs_error)})
                          </span>
                        ) : (
                          <span style={{ color: 'var(--text-muted)' }}>Pending close</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : archivedNews.length === 0 ? (
        <div
          className="rounded-md py-8 text-center text-xs"
          style={{
            backgroundColor: 'var(--bg-panel)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--text-muted)',
          }}
        >
          No FinBERT-scored articles archived in MongoDB yet.
        </div>
      ) : (
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="news-archive-caption"
          className="table-wrapper rounded-md"
          style={{ border: '1px solid var(--border-hairline)' }}
        >
          <table className="fin-table tnum">
            <caption id="news-archive-caption" className="visually-hidden">
              MongoDB archive of deduplicated FinBERT-scored financial headlines
            </caption>
            <thead>
              <tr>
                <th scope="col">Published</th>
                <th scope="col">Source</th>
                <th scope="col">Headline</th>
                <th scope="col">Sentiment</th>
                <th scope="col" className="col-num">Score</th>
              </tr>
            </thead>
            <tbody>
              {archivedNews.map((art, i) => {
                const t = badgeTone(art.label);
                return (
                  <tr key={`${art.url || art.headline}-${i}`}>
                    <td style={{ color: 'var(--text-secondary)' }}>
                      {formatTimestamp(art.published_at)}
                    </td>
                    <td style={{ color: 'var(--text-secondary)' }}>{art.source || '—'}</td>
                    <td className="max-w-95 truncate">
                      {art.url ? (
                        <a
                          href={art.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 no-underline hover:underline"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          <span className="truncate">{art.headline}</span>
                          <ArrowUpRight size={12} aria-hidden="true" className="shrink-0 opacity-50" />
                        </a>
                      ) : (
                        art.headline
                      )}
                    </td>
                    <td>
                      <span
                        className="rounded px-1.5 py-0.5 text-[11px] font-medium capitalize"
                        style={{ color: t.color, backgroundColor: t.bg }}
                      >
                        {art.label || 'neutral'}
                      </span>
                    </td>
                    <td className="col-num font-medium" style={{ color: t.color }}>
                      {formatSignedScore(art.score)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
