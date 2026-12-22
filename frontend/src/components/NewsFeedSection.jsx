import { useMemo, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import {
  formatRelativeTime,
  formatSignedScore,
  formatTimestamp,
  getToneVars,
} from '../utils/formatters';

function getSentimentMeta(label) {
  const norm = String(label || '').toLowerCase();
  if (norm === 'positive') {
    return { text: 'Positive', tone: getToneVars('bull') };
  }
  if (norm === 'negative') {
    return { text: 'Negative', tone: getToneVars('bear') };
  }
  return { text: 'Neutral', tone: getToneVars('neutral') };
}

export default function NewsFeedSection({ sentiment, loading, defaultExpanded = false }) {
  const [filter, setFilter] = useState('all');
  const [expanded, setExpanded] = useState(defaultExpanded);

  const articles = sentiment?.articles || [];
  const counts = sentiment?.counts || { positive: 0, negative: 0, neutral: 0 };

  const filtered = useMemo(() => {
    if (filter === 'all') return articles;
    return articles.filter((a) => String(a.label || '').toLowerCase() === filter);
  }, [articles, filter]);

  if (loading && !sentiment) {
    return (
      <section aria-label="Loading financial news" className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="skeleton h-5 w-44" />
          <div className="skeleton h-7 w-56" />
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="skeleton h-36" />
          ))}
        </div>
      </section>
    );
  }

  const visibleArticles = expanded ? filtered : filtered.slice(0, 6);
  const overallMood = sentiment?.overall_sentiment || 'Neutral';
  const overallColor =
    overallMood === 'Positive'
      ? 'var(--pos-text)'
      : overallMood === 'Negative'
        ? 'var(--neg-text)'
        : 'var(--text-secondary)';

  return (
    <section aria-labelledby="ai-news-heading" className="space-y-3">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h2 id="ai-news-heading" className="section-title text-[13px]">
            Recent News &amp; Sentiment
          </h2>
          {sentiment && (
            <span className="tnum text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {overallMood}{' '}
              <span style={{ color: overallColor }}>
                ({formatSignedScore(sentiment.average_score, 2)})
              </span>
            </span>
          )}
        </div>

        {/* Clean Segmented Sentiment Summary & Filter */}
        <div className="segmented tnum" role="group" aria-label="Filter news by sentiment">
          {[
            { id: 'all', label: `All ${articles.length}`, dot: null },
            { id: 'positive', label: `Positive ${counts.positive}`, dot: 'var(--pos)' },
            { id: 'neutral', label: `Neutral ${counts.neutral}`, dot: 'var(--text-muted)' },
            { id: 'negative', label: `Negative ${counts.negative}`, dot: 'var(--neg)' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-pressed={filter === tab.id}
              onClick={() => setFilter(tab.id)}
              className="segmented-btn inline-flex items-center gap-1.5"
            >
              {tab.dot && (
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: tab.dot }} />
              )}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>
      </div>

      {visibleArticles.length === 0 ? (
        <div className="surface-card px-4 py-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
          {sentiment?.status !== 'ok'
            ? sentiment?.warning || 'Live financial headlines are currently unavailable.'
            : 'No headlines match the selected filter.'}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
            {visibleArticles.map((art, idx) => {
              const { text, tone } = getSentimentMeta(art.label);
              const confPct = art.confidence != null ? (Number(art.confidence) * 100).toFixed(1) : null;
              const relTime = formatRelativeTime(art.published_at);
              const absDate = formatTimestamp(art.published_at);

              return (
                <article
                  key={`${art.url || art.headline}-${idx}`}
                  className="surface-card-interactive flex flex-col justify-between p-3.5"
                >
                  <div className="space-y-2">
                    {/* Metadata Row */}
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex min-w-0 items-center gap-1.5 truncate">
                        <span className="truncate font-medium" style={{ color: 'var(--text-secondary)' }}>
                          {art.source || 'News wire'}
                        </span>
                        <span style={{ color: 'var(--text-muted)' }}>·</span>
                        <time
                          dateTime={art.published_at || undefined}
                          title={absDate}
                          className="shrink-0"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {relTime || absDate}
                        </time>
                      </div>

                      <span
                        className="shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-medium"
                        style={{
                          color: tone.color,
                          backgroundColor: tone.bg,
                        }}
                      >
                        {text}
                      </span>
                    </div>

                    {/* Headline */}
                    {art.url ? (
                      <a
                        href={art.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group block text-[12.5px] font-normal leading-relaxed no-underline"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <span className="line-clamp-3 group-hover:underline">{art.headline}</span>
                      </a>
                    ) : (
                      <p
                        className="m-0 line-clamp-3 text-[12.5px] font-normal leading-relaxed"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {art.headline}
                      </p>
                    )}
                  </div>

                  {/* Footer: FinBERT Confidence + Link */}
                  <div
                    className="tnum mt-3 flex items-center justify-between gap-2 border-t pt-2 text-[11px]"
                    style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}
                  >
                    <span>
                      Confidence{' '}
                      <span style={{ color: 'var(--text-secondary)' }}>
                        {confPct != null ? `${confPct}%` : '—'}
                      </span>
                    </span>

                    {art.url ? (
                      <a
                        href={art.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-0.5 text-[11px] font-medium no-underline hover:underline"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        Read
                        <ArrowUpRight size={11} aria-hidden="true" />
                      </a>
                    ) : (
                      <span>{absDate}</span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          {filtered.length > 6 && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium transition-colors hover:bg-white/5"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                {expanded ? 'Show fewer headlines' : `Show all ${filtered.length} headlines`}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
