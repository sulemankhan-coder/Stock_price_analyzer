import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatCurrency, formatSignedPct, formatVolume } from '../utils/formatters';

function formatFeatureValue(name, val) {
  if (val === null || val === undefined) return '—';
  if (['Open', 'High', 'Low', 'Close', 'MA_5', 'MA_10'].includes(name)) {
    return formatCurrency(val);
  }
  if (name === 'Volume') return formatVolume(val);
  if (name === 'Daily_Return') return formatSignedPct(Number(val) * 100, 3);
  if (name === 'Volatility_5') return `${(Number(val) * 100).toFixed(3)}%`;
  return String(val);
}

const FEATURE_LABELS = {
  Open: { title: 'Open', desc: 'Session opening price' },
  High: { title: 'High', desc: 'Intraday session high' },
  Low: { title: 'Low', desc: 'Intraday session low' },
  Close: { title: 'Close', desc: 'Completed closing price' },
  Volume: { title: 'Volume', desc: 'Total shares traded' },
  MA_5: { title: '5-day MA', desc: '5-day rolling close mean' },
  MA_10: { title: '10-day MA', desc: '10-day rolling close mean' },
  Daily_Return: { title: 'Daily return', desc: '1-day percentage return' },
  Volatility_5: { title: '5-day volatility', desc: '5-day rolling return std dev' },
};

export default function ModelInsightsTab({ prediction }) {
  if (!prediction) return null;

  const returnBars = (prediction.daily_returns || []).map((r, i) => ({
    day: `D-${prediction.daily_returns.length - i}`,
    pct: Number((r * 100).toFixed(2)),
  }));

  const features = prediction.latest_features || {};

  return (
    <section className="surface-card space-y-5 p-4" aria-label="Model features and return diagnostics">
      <div>
        <div className="mb-2 flex items-baseline justify-between">
          <div>
            <h3 className="section-title">20-day daily returns</h3>
            <p className="m-0 text-xs" style={{ color: 'var(--text-muted)' }}>
              Recent return window used to compute annualized volatility
            </p>
          </div>
          <span className="tnum text-xs" style={{ color: 'var(--text-muted)' }}>
            {returnBars.length} sessions
          </span>
        </div>

        <div
          className="h-36 w-full rounded-md p-2"
          style={{ backgroundColor: 'var(--bg-panel)', border: '1px solid var(--border-hairline)' }}
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={returnBars} margin={{ top: 6, right: 8, left: -12, bottom: 0 }}>
              <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="1 0" vertical={false} />
              <XAxis
                dataKey="day"
                tick={{ fill: 'var(--chart-axis)', fontSize: 10.5, fontFamily: 'var(--font-sans)' }}
                axisLine={{ stroke: 'var(--border-hairline)' }}
                tickLine={false}
                interval={2}
              />
              <YAxis
                tick={{ fill: 'var(--chart-axis)', fontSize: 10.5, fontFamily: 'var(--font-sans)' }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v) => `${v}%`}
              />
              <ReferenceLine y={0} stroke="var(--border-subtle)" />
              <Tooltip
                cursor={{ fill: 'rgba(255,255,255,0.03)' }}
                contentStyle={{
                  backgroundColor: 'var(--bg-panel)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: '6px',
                  fontSize: '12px',
                  fontFamily: 'var(--font-sans)',
                }}
                formatter={(val) => [formatSignedPct(val), 'Daily return']}
              />
              <Bar dataKey="pct" radius={[1.5, 1.5, 0, 0]} isAnimationActive={false} maxBarSize={16}>
                {returnBars.map((entry, idx) => (
                  <Cell
                    key={idx}
                    fill={entry.pct >= 0 ? 'var(--pos)' : 'var(--neg)'}
                    fillOpacity={0.85}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div>
        <div className="mb-2.5 flex items-baseline justify-between">
          <h3 className="section-title">Model input features ({prediction.as_of_date})</h3>
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {prediction.model_name}
          </span>
        </div>

        <div className="tnum grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {Object.entries(features).map(([col, val]) => {
            const meta = FEATURE_LABELS[col] || { title: col, desc: '' };
            return (
              <div
                key={col}
                className="rounded-md px-3 py-2.5"
                style={{ backgroundColor: 'var(--bg-panel)', border: '1px solid var(--border-hairline)' }}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {meta.title}
                  </span>
                  <span className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {formatFeatureValue(col, val)}
                  </span>
                </div>
                <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {meta.desc}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
