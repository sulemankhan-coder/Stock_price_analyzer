import { useId, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  YAxis,
} from 'recharts';
import { DollarSign, TrendingDown, TrendingUp } from 'lucide-react';
import {
  formatCurrency,
  formatShortDate,
  formatSignedPct,
  getDisplayQuote,
} from '../utils/formatters';

function InteractiveSparkCard({
  icon,
  title,
  primaryValue,
  deltaPct,
  positive,
  series,
  baseline,
  fallbackSubtitle,
}) {
  const gradId = useId();
  const [hovered, setHovered] = useState(null);

  const stroke = positive ? 'var(--pos)' : 'var(--neg)';
  const deltaColor = positive ? 'var(--pos-text)' : 'var(--neg-text)';

  const domain = useMemo(() => {
    const vals = series.map((d) => d.value).filter(Number.isFinite);
    if (!vals.length) return ['auto', 'auto'];
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const pad = Math.max((max - min) * 0.14, max * 0.004);
    return [min - pad, max + pad];
  }, [series]);

  const shownValue = hovered ? hovered.value : primaryValue;
  const shownSubtitle = hovered ? hovered.label : fallbackSubtitle;

  return (
    <div className="surface-card-interactive flex flex-col justify-between overflow-hidden pt-3">
      <div className="px-3">
        <div className="flex items-center justify-between gap-1">
          <span
            aria-hidden="true"
            className="flex h-6 w-6 items-center justify-center rounded-full"
            style={{ backgroundColor: 'var(--bg-control)', color: 'var(--text-secondary)' }}
          >
            {icon}
          </span>
          {deltaPct != null && (
            <span
              className="tnum inline-flex items-center gap-0.5 text-[11px] font-medium"
              style={{ color: deltaColor }}
            >
              {positive ? <TrendingUp size={11} /> : <TrendingDown size={11} />}
              {formatSignedPct(deltaPct)}
            </span>
          )}
        </div>

        <div className="mt-2.5 flex items-baseline justify-between gap-1">
          <span className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
            {title}
          </span>
          <span className="tnum text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
            {shownSubtitle}
          </span>
        </div>

        <div
          className="tnum mt-0.5 text-[17px] font-semibold tracking-tight"
          style={{ color: 'var(--text-primary)' }}
        >
          {formatCurrency(shownValue)}
        </div>
      </div>

      {/* Interactive Recharts Mini Sparkline */}
      <div className="mt-2 h-14 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={series}
            margin={{ top: 4, right: 0, left: 0, bottom: 0 }}
            onMouseMove={(st) => {
              const p = st?.activePayload?.[0]?.payload;
              if (p) setHovered(p);
            }}
            onMouseLeave={() => setHovered(null)}
          >
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={stroke} stopOpacity={0.28} />
                <stop offset="100%" stopColor={stroke} stopOpacity={0.0} />
              </linearGradient>
            </defs>
            <YAxis hide domain={domain} />
            {baseline != null && (
              <ReferenceLine
                y={baseline}
                stroke="rgba(255,255,255,0.1)"
                strokeDasharray="2 3"
                strokeWidth={1}
              />
            )}
            <Tooltip
              content={() => null}
              cursor={{ stroke: 'rgba(255,255,255,0.2)', strokeWidth: 1, strokeDasharray: '2 2' }}
            />
            <Area
              type="monotone"
              dataKey="value"
              stroke={stroke}
              strokeWidth={1.6}
              fill={`url(#${gradId})`}
              dot={false}
              activeDot={{ r: 3.5, fill: stroke, stroke: 'var(--bg-card)', strokeWidth: 1.5 }}
              animationDuration={550}
              animationEasing="ease-out"
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function ForecastRangeBar({ current, predicted, low, high, isIntraday }) {
  if (low == null || high == null || high <= low) return null;
  const span = high - low;
  const toPct = (v) => Math.max(3, Math.min(97, ((v - low) / span) * 100));
  const curPct = toPct(current);
  const predPct = toPct(predicted);
  const expUp = predicted >= current;

  return (
    <div className="space-y-2">
      <div className="tnum flex items-center justify-between text-xs">
        <span style={{ color: 'var(--text-secondary)' }}>Forecast Corridor (±1 RMSE)</span>
        <span className="font-medium" style={{ color: expUp ? 'var(--pos-text)' : 'var(--neg-text)' }}>
          {formatCurrency(predicted)}
        </span>
      </div>

      <div className="relative flex h-5 items-center">
        <div
          className="h-1.5 w-full rounded-full"
          style={{ backgroundColor: 'var(--bg-control)' }}
        />
        <div
          className="bar-fill absolute h-1.5 rounded-full"
          style={{
            left: `${Math.min(curPct, predPct)}%`,
            width: `${Math.max(2, Math.abs(predPct - curPct))}%`,
            backgroundColor: expUp ? 'var(--pos)' : 'var(--neg)',
            opacity: 0.88,
          }}
        />
        {/* Current close tick */}
        <span
          title={`Last close: ${formatCurrency(current)}`}
          className="absolute h-3.5 w-0.5 -translate-x-1/2 rounded-full transition-all duration-500"
          style={{ left: `${curPct}%`, backgroundColor: 'var(--text-secondary)' }}
        />
        {/* Predicted close dot */}
        <span
          title={`Predicted close: ${formatCurrency(predicted)}`}
          className="absolute h-3 w-3 -translate-x-1/2 rounded-full transition-all duration-500"
          style={{
            left: `${predPct}%`,
            backgroundColor: expUp ? 'var(--pos-text)' : 'var(--neg-text)',
            border: '2px solid var(--bg-card)',
          }}
        />
      </div>

      <div className="tnum flex items-center justify-between text-[11px]" style={{ color: 'var(--text-muted)' }}>
        <span>Low {formatCurrency(low)}</span>
        <span>
          {isIntraday ? 'Settled' : 'Current'} {formatCurrency(current)}
        </span>
        <span>High {formatCurrency(high)}</span>
      </div>
    </div>
  );
}

export default function PerformanceSummaryCard({ prediction, loading }) {
  const quote = useMemo(() => getDisplayQuote(prediction), [prediction]);

  const { currentSeries, forecastSeries } = useMemo(() => {
    if (!prediction?.history?.length) return { currentSeries: [], forecastSeries: [] };
    const recent = prediction.history.slice(-15).map((b) => ({
      label: formatShortDate(b.date),
      value: Number(b.close),
    }));
    const liveSeries =
      quote.isIntraday && quote.price != null
        ? [...recent.slice(-14), { label: 'Live', value: quote.price }]
        : recent;
    const withForecast = [
      ...recent.slice(-14),
      {
        label: `${formatShortDate(prediction.target_date)} (Est)`,
        value: Number(prediction.predicted_close),
      },
    ];
    return { currentSeries: liveSeries, forecastSeries: withForecast };
  }, [prediction, quote.isIntraday, quote.price]);

  if (loading && !prediction) {
    return (
      <section aria-label="Loading performance summary" className="space-y-3">
        <div className="skeleton h-4 w-36" />
        <div className="grid grid-cols-2 gap-2.5">
          <div className="skeleton h-36" />
          <div className="skeleton h-36" />
        </div>
        <div className="skeleton h-32" />
      </section>
    );
  }

  if (!prediction) return null;

  const dailyUp = (quote.changePct ?? 0) >= 0;
  const expUp = (prediction.predicted_change_pct ?? 0) >= 0;
  const metrics = prediction.model_metrics || {};
  const modelLabel =
    prediction.model_name === 'LinearRegression' ? 'Linear Regression' : prediction.model_name;

  return (
    <section
      key={prediction.ticker}
      aria-labelledby="perf-summary-heading"
      className="animate-panel-enter space-y-3"
    >
      <div className="flex items-center justify-between">
        <h2 id="perf-summary-heading" className="section-title text-[13px] font-semibold">
          Performance Summary
        </h2>
        <span className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
          {modelLabel}
        </span>
      </div>

      {/* Interactive Sparkline KPI Cards */}
      <div className="grid grid-cols-2 gap-2.5">
        <InteractiveSparkCard
          icon={<DollarSign size={11} />}
          title={quote.isIntraday ? 'Live Price' : 'Current Price'}
          primaryValue={quote.price}
          deltaPct={quote.changePct}
          positive={dailyUp}
          series={currentSeries}
          baseline={quote.isIntraday ? prediction.current_close : currentSeries[0]?.value}
          fallbackSubtitle={quote.isIntraday ? 'Live' : '15D'}
        />

        <InteractiveSparkCard
          icon={expUp ? <TrendingUp size={11} /> : <TrendingDown size={11} />}
          title="Predicted Close"
          primaryValue={prediction.predicted_close}
          deltaPct={prediction.predicted_change_pct}
          positive={expUp}
          series={forecastSeries}
          baseline={prediction.current_close}
          fallbackSubtitle={formatShortDate(prediction.target_date)}
        />
      </div>

      {/* Forecast Corridor + 2x2 Model Diagnostics */}
      <div className="surface-card space-y-3.5 p-3.5">
        <ForecastRangeBar
          current={prediction.current_close}
          predicted={prediction.predicted_close}
          low={prediction.estimate_range?.low}
          high={prediction.estimate_range?.high}
          isIntraday={quote.isIntraday}
        />

        <div
          className="tnum grid grid-cols-2 gap-px overflow-hidden rounded-md border"
          style={{
            backgroundColor: 'var(--border-hairline)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          {[
            {
              label: 'Model Fit (R²)',
              value: metrics.test_r2 != null ? `${(metrics.test_r2 * 100).toFixed(1)}%` : '—',
            },
            {
              label: 'Dir. Accuracy',
              value:
                metrics.directional_accuracy != null
                  ? `${metrics.directional_accuracy.toFixed(1)}%`
                  : '—',
            },
            {
              label: 'Test RMSE',
              value: metrics.test_rmse != null ? formatCurrency(metrics.test_rmse) : '—',
            },
            {
              label: 'Test MAE',
              value: metrics.test_mae != null ? formatCurrency(metrics.test_mae) : '—',
            },
          ].map((stat) => (
            <div
              key={stat.label}
              className="px-3 py-2.5"
              style={{ backgroundColor: 'var(--bg-panel)' }}
            >
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {stat.label}
              </div>
              <div
                className="mt-0.5 text-[13px] font-semibold"
                style={{ color: 'var(--text-primary)' }}
              >
                {stat.value}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
