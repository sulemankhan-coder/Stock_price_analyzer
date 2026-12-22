import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, ShieldCheck } from 'lucide-react';
import { formatShortDate, getToneVars } from '../utils/formatters';

function getRiskTone(level) {
  if (level === 'Low') return 'bull';
  if (level === 'High') return 'bear';
  return 'warn';
}

/** Smoothly animates a number toward `target` (respecting prefers-reduced-motion). */
function useAnimatedNumber(target, duration = 620) {
  const [display, setDisplay] = useState(target);
  const prevRef = useRef(target);

  useEffect(() => {
    const startVal = prevRef.current;
    prevRef.current = target;

    if (
      typeof window === 'undefined' ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ||
      startVal === target
    ) {
      setDisplay(target);
      return;
    }

    let frameId;
    const startTime = performance.now();

    const step = (now) => {
      const progress = Math.min(1, (now - startTime) / duration);
      // Cubic ease-out
      const eased = 1 - (1 - progress) ** 3;
      setDisplay(startVal + (target - startVal) * eased);
      if (progress < 1) {
        frameId = requestAnimationFrame(step);
      }
    };

    frameId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frameId);
  }, [target, duration]);

  return display;
}

function PrecisionRiskDial({ score, level, color }) {
  const clamped = Math.max(0, Math.min(100, Number(score) || 0));
  const animatedScore = useAnimatedNumber(clamped, 650);

  const size = 114;
  const cx = size / 2;
  const cy = size / 2;
  const r = 45;
  const sweepDeg = 250;
  const startDeg = 145;
  const fullCirc = 2 * Math.PI * r;
  const arcSpan = fullCirc * (sweepDeg / 360);
  const progressLen = arcSpan * (animatedScore / 100);
  const dashOffset = arcSpan - progressLen;

  // Tip dot coordinates along the active arc
  const tipAngleRad = ((startDeg + (animatedScore / 100) * sweepDeg) * Math.PI) / 180;
  const tipX = cx + r * Math.cos(tipAngleRad);
  const tipY = cy + r * Math.sin(tipAngleRad);

  const ticks = useMemo(() => {
    return Array.from({ length: 21 }, (_, idx) => {
      const deg = startDeg + (idx / 20) * sweepDeg;
      const rad = (deg * Math.PI) / 180;
      const isMajor = idx % 5 === 0;
      const inner = r - (isMajor ? 9.5 : 7);
      const outer = r - 4.5;
      return {
        x1: cx + inner * Math.cos(rad),
        y1: cy + inner * Math.sin(rad),
        x2: cx + outer * Math.cos(rad),
        y2: cy + outer * Math.sin(rad),
        major: isMajor,
      };
    });
  }, []);

  return (
    <div className="relative flex h-28 w-28.5 shrink-0 items-center justify-center">
      <svg
        role="img"
        aria-label={`Risk score ${clamped} out of 100, ${level} risk`}
        viewBox={`0 0 ${size} ${size}`}
        className="h-full w-full"
      >
        <title>{`Risk score: ${clamped}/100 (${level})`}</title>

        {/* Subtle outer guide hairline */}
        <circle
          cx={cx}
          cy={cy}
          r={r + 6}
          fill="none"
          stroke="rgba(255,255,255,0.04)"
          strokeWidth="1"
          strokeDasharray={`${(2 * Math.PI * (r + 6)) * (sweepDeg / 360)} ${2 * Math.PI * (r + 6)}`}
          transform={`rotate(${startDeg} ${cx} ${cy})`}
        />

        {/* Precision scale ticks */}
        {ticks.map((t, idx) => (
          <line
            key={idx}
            x1={t.x1}
            y1={t.y1}
            x2={t.x2}
            y2={t.y2}
            stroke={t.major ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.09)'}
            strokeWidth={t.major ? '1.2' : '0.9'}
          />
        ))}

        {/* Track arc */}
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill="none"
          stroke="var(--bg-control)"
          strokeWidth="5.5"
          strokeLinecap="round"
          strokeDasharray={`${arcSpan} ${fullCirc}`}
          transform={`rotate(${startDeg} ${cx} ${cy})`}
        />

        {/* Active animated arc */}
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="5.5"
          strokeLinecap="round"
          strokeDasharray={`${arcSpan} ${fullCirc}`}
          strokeDashoffset={dashOffset}
          transform={`rotate(${startDeg} ${cx} ${cy})`}
        />

        {/* Crisp dial needle dot */}
        <circle cx={tipX} cy={tipY} r="3.5" fill={color} stroke="var(--bg-card)" strokeWidth="1.5" />
      </svg>

      <div className="tnum pointer-events-none absolute inset-0 flex flex-col items-center justify-center pt-1.5">
        <span className="text-[24px] font-semibold leading-none" style={{ color: 'var(--text-primary)' }}>
          {Math.round(animatedScore)}
        </span>
        <span className="mt-1 text-[10.5px] font-medium" style={{ color }}>
          {level}
        </span>
        <span className="text-[9.5px]" style={{ color: 'var(--text-muted)' }}>
          0 – 100
        </span>
      </div>
    </div>
  );
}

function RiskDimensionBar({ label, value, max, barColor }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const pct = Math.max(0, Math.min(100, (Number(value) / max) * 100));

  return (
    <div className="space-y-1.5">
      <div className="tnum flex items-center justify-between text-xs">
        <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
        <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
          {Number(value).toFixed(1)}
          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {' '}/ {max}
          </span>
        </span>
      </div>
      <div
        className="h-1.5 w-full overflow-hidden rounded-full"
        style={{ backgroundColor: 'var(--bg-control)' }}
      >
        <div
          className="bar-fill h-full rounded-full"
          style={{
            width: mounted ? `${pct}%` : '0%',
            backgroundColor: barColor,
          }}
        />
      </div>
    </div>
  );
}

function VolTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload;
  if (!row) return null;
  return (
    <div
      className="tnum rounded-md px-2.5 py-1.5 text-[11px] shadow-lg"
      style={{
        backgroundColor: 'var(--bg-panel)',
        border: '1px solid var(--border-subtle)',
        color: 'var(--text-primary)',
      }}
    >
      <div style={{ color: 'var(--text-muted)' }}>{row.label}</div>
      <div className="font-semibold">5D Ann. Vol: {row.vol.toFixed(1)}%</div>
    </div>
  );
}

function RollingVolatilityChart({ dailyReturns, history, strokeColor }) {
  const gradId = useId();

  const { data, rangeLabel } = useMemo(() => {
    const clean = (dailyReturns || []).map(Number).filter(Number.isFinite);
    if (clean.length < 6) return { data: [], rangeLabel: '' };

    const win = 5;
    const recentDates = (history || []).slice(-clean.length).map((h) => formatShortDate(h.date));
    const points = [];

    for (let i = win; i <= clean.length; i++) {
      const slice = clean.slice(i - win, i);
      const mean = slice.reduce((a, b) => a + b, 0) / slice.length;
      const variance = slice.reduce((a, b) => a + (b - mean) ** 2, 0) / (slice.length - 1);
      const annVol = Math.sqrt(variance) * Math.sqrt(252) * 100;
      points.push({
        label: recentDates[i - 1] || `T-${clean.length - i + 1}`,
        vol: Number(annVol.toFixed(1)),
      });
    }

    const vols = points.map((p) => p.vol);
    return {
      data: points,
      rangeLabel: `${Math.min(...vols).toFixed(0)}% – ${Math.max(...vols).toFixed(0)}%`,
    };
  }, [dailyReturns, history]);

  if (!data.length) return null;

  return (
    <div className="border-t pt-3" style={{ borderColor: 'var(--border-hairline)' }}>
      <div className="tnum mb-2 flex items-center justify-between text-[11.5px]">
        <span style={{ color: 'var(--text-secondary)' }}>Rolling 5D Volatility Profile</span>
        <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {rangeLabel}
        </span>
      </div>

      <div
        className="h-24 w-full rounded-md pt-2 pr-1 pb-0.5 pl-1"
        style={{ backgroundColor: 'var(--bg-panel)', border: '1px solid var(--border-hairline)' }}
      >
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 4, right: 2, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={strokeColor} stopOpacity={0.32} />
                <stop offset="100%" stopColor={strokeColor} stopOpacity={0.0} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="1 0" vertical={false} />
            <XAxis
              dataKey="label"
              tick={{ fill: 'var(--chart-axis)', fontSize: 10, fontFamily: 'var(--font-sans)' }}
              axisLine={false}
              tickLine={false}
              interval="preserveStartEnd"
              minTickGap={30}
            />
            <YAxis
              orientation="right"
              width={36}
              tick={{ fill: 'var(--chart-axis)', fontSize: 10, fontFamily: 'var(--font-sans)' }}
              axisLine={false}
              tickLine={false}
              tickCount={3}
              tickFormatter={(v) => `${Math.round(v)}%`}
            />
            <Tooltip
              content={<VolTooltip />}
              cursor={{ stroke: 'rgba(255,255,255,0.18)', strokeWidth: 1, strokeDasharray: '2 2' }}
            />
            <Area
              type="monotone"
              dataKey="vol"
              stroke={strokeColor}
              strokeWidth={1.6}
              fill={`url(#${gradId})`}
              dot={false}
              activeDot={{ r: 3.5, fill: strokeColor, stroke: 'var(--bg-panel)', strokeWidth: 1.5 }}
              animationDuration={650}
              animationEasing="ease-out"
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export default function RiskProfilePanel({ risk, history, dailyReturns, loading }) {
  if (loading && !risk) {
    return (
      <section aria-label="Loading risk analysis" className="space-y-2.5">
        <div className="skeleton h-4 w-28" />
        <div className="skeleton h-64 w-full" />
      </section>
    );
  }

  if (!risk) return null;

  const tone = getToneVars(getRiskTone(risk.risk_level));
  const { breakdown } = risk;

  return (
    <section aria-labelledby="risk-panel-title" className="animate-panel-enter space-y-2.5">
      <div className="flex items-center justify-between">
        <h2 id="risk-panel-title" className="section-title text-[13px] font-semibold">
          Risk Analysis
        </h2>
        <span
          className="inline-flex items-center gap-1.5 text-xs font-medium"
          style={{ color: tone.color }}
        >
          {risk.risk_level === 'Low' ? (
            <ShieldCheck size={13} aria-hidden="true" />
          ) : (
            <AlertTriangle size={13} aria-hidden="true" />
          )}
          {risk.risk_level} Risk
        </span>
      </div>

      <div className="surface-card space-y-4 p-4">
        {/* Precision Animated Dial + Key Risk Metrics */}
        <div className="flex items-center gap-4">
          <PrecisionRiskDial score={risk.risk_score} level={risk.risk_level} color={tone.color} />

          <dl className="tnum m-0 flex-1 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <dt style={{ color: 'var(--text-secondary)' }}>Volatility (20d)</dt>
              <dd className="m-0 font-semibold" style={{ color: 'var(--text-primary)' }}>
                {risk.annualized_volatility_pct.toFixed(1)}%
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt style={{ color: 'var(--text-secondary)' }}>Risk Tier</dt>
              <dd className="m-0 font-semibold" style={{ color: tone.color }}>
                {risk.risk_level}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt style={{ color: 'var(--text-secondary)' }}>Composite</dt>
              <dd className="m-0 font-medium" style={{ color: 'var(--text-primary)' }}>
                {risk.risk_score} / 100
              </dd>
            </div>
          </dl>
        </div>

        {/* Smooth Animated Component Breakdown Bars */}
        <div
          className="space-y-3 border-t pt-3.5"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <RiskDimensionBar
            label="Volatility Risk"
            value={breakdown.volatility_risk}
            max={50}
            barColor="#94a3b8"
          />
          <RiskDimensionBar
            label="Sentiment Risk"
            value={breakdown.sentiment_risk}
            max={30}
            barColor="#c8963e"
          />
          <RiskDimensionBar
            label="Predicted Move"
            value={breakdown.move_risk}
            max={20}
            barColor="#5b9cf6"
          />
        </div>

        {/* Interactive Rolling 5-Day Volatility Graph */}
        <RollingVolatilityChart
          dailyReturns={dailyReturns}
          history={history}
          strokeColor={tone.color}
        />
      </div>
    </section>
  );
}
