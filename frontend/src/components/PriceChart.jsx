import { useMemo, useState } from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  formatCurrency,
  formatFullDate,
  formatShortDate,
  formatSignedPct,
  formatVolume,
} from '../utils/formatters';

function CandleShape(props) {
  const { x, y, width, height, payload } = props;
  if (!payload || x === undefined || y === undefined || !Number.isFinite(height)) return null;

  const topY = height >= 0 ? y : y + height;
  const boxH = Math.abs(height);

  if (payload.isForecast) {
    const low = payload.estimateLow;
    const high = payload.estimateHigh;
    const pred = payload.predictedClose;
    if (low == null || high == null || pred == null) return null;
    const span = high - low;
    const cx = x + width / 2;
    const predY = span > 0 ? topY + ((high - pred) / span) * boxH : topY + boxH / 2;
    const color = payload.forecastChangePct >= 0 ? 'var(--pos-text)' : 'var(--neg-text)';
    const capW = Math.min(10, Math.max(6, width * 0.42));

    return (
      <g>
        <line
          x1={cx}
          y1={topY}
          x2={cx}
          y2={topY + boxH}
          stroke={color}
          strokeWidth={1.25}
          strokeDasharray="3 2"
          opacity={0.7}
        />
        <line x1={cx - capW / 2} y1={topY} x2={cx + capW / 2} y2={topY} stroke={color} strokeWidth={1.25} />
        <line
          x1={cx - capW / 2}
          y1={topY + boxH}
          x2={cx + capW / 2}
          y2={topY + boxH}
          stroke={color}
          strokeWidth={1.25}
        />
        <circle cx={cx} cy={predY} r={7} fill={color} fillOpacity={0.18} />
        <circle cx={cx} cy={predY} r={3.75} fill={color} stroke="var(--bg-card)" strokeWidth={1.5} />
      </g>
    );
  }

  const { open, high, low, close } = payload;
  if (open == null || high == null || low == null || close == null) return null;

  const isUp = close >= open;
  const color = isUp ? 'var(--candle-up)' : 'var(--candle-down)';
  const cx = x + width / 2;
  const span = high - low;

  if (span <= 0 || boxH <= 0) {
    return <line x1={x + 2} y1={topY} x2={x + width - 2} y2={topY} stroke={color} strokeWidth={1.5} />;
  }

  const priceToY = (price) => topY + ((high - price) / span) * boxH;
  const openY = priceToY(open);
  const closeY = priceToY(close);
  const bodyTop = Math.min(openY, closeY);
  const bodyHeight = Math.max(2, Math.abs(closeY - openY));
  const bodyWidth = Math.max(4.5, Math.min(12, width * 0.54));
  const bodyX = cx - bodyWidth / 2;

  return (
    <g>
      <line x1={cx} y1={topY} x2={cx} y2={topY + boxH} stroke={color} strokeWidth={1.2} opacity={0.85} />
      <rect x={bodyX} y={bodyTop} width={bodyWidth} height={bodyHeight} rx={1} fill={color} />
    </g>
  );
}

function ForecastBandShape(props) {
  const { x, y, width, height, payload } = props;
  if (!payload?.isForecast || x === undefined || y === undefined || !Number.isFinite(height)) {
    return null;
  }
  const topY = height >= 0 ? y : y + height;
  const boxH = Math.abs(height);
  const cx = x + width / 2;
  const color = payload.forecastChangePct >= 0 ? 'var(--pos-text)' : 'var(--neg-text)';
  const capW = Math.min(12, Math.max(7, width * 0.45));
  return (
    <g>
      <rect
        x={cx - capW / 2}
        y={topY}
        width={capW}
        height={Math.max(2, boxH)}
        rx={2}
        fill={color}
        fillOpacity={0.12}
        stroke={color}
        strokeOpacity={0.4}
        strokeDasharray="3 2"
      />
      <line x1={cx - capW / 2} y1={topY} x2={cx + capW / 2} y2={topY} stroke={color} strokeWidth={1.25} />
      <line
        x1={cx - capW / 2}
        y1={topY + boxH}
        x2={cx + capW / 2}
        y2={topY + boxH}
        stroke={color}
        strokeWidth={1.25}
      />
    </g>
  );
}

function ChartTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  return (
    <div
      className="tnum min-w-52 rounded-lg px-3 py-2.5 text-xs shadow-xl"
      style={{
        backgroundColor: 'var(--bg-panel)',
        border: '1px solid var(--border-subtle)',
        color: 'var(--text-primary)',
      }}
    >
      <div
        className="mb-1.5 flex items-center justify-between gap-3 border-b pb-1.5"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <span className="font-medium">{formatFullDate(row.date)}</span>
        {row.isForecast ? (
          <span className="text-[11px] font-medium" style={{ color: 'var(--blue-text)' }}>
            Forecast
          </span>
        ) : (
          <span
            className="font-medium"
            style={{
              color:
                row.dayChangePct > 0
                  ? 'var(--pos-text)'
                  : row.dayChangePct < 0
                    ? 'var(--neg-text)'
                    : 'var(--text-secondary)',
            }}
          >
            {row.dayChangePct !== null ? formatSignedPct(row.dayChangePct) : '—'}
          </span>
        )}
      </div>

      {row.isForecast ? (
        <dl className="m-0 space-y-1">
          <div className="flex justify-between gap-4">
            <dt style={{ color: 'var(--text-secondary)' }}>Predicted close</dt>
            <dd className="m-0 font-semibold">{formatCurrency(row.predictedClose)}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt style={{ color: 'var(--text-secondary)' }}>Expected change</dt>
            <dd
              className="m-0 font-medium"
              style={{
                color: row.forecastChangePct >= 0 ? 'var(--pos-text)' : 'var(--neg-text)',
              }}
            >
              {formatSignedPct(row.forecastChangePct)}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt style={{ color: 'var(--text-secondary)' }}>RMSE band</dt>
            <dd className="m-0" style={{ color: 'var(--text-secondary)' }}>
              {formatCurrency(row.estimateLow)} – {formatCurrency(row.estimateHigh)}
            </dd>
          </div>
        </dl>
      ) : (
        <dl className="m-0 space-y-1">
          <div className="grid grid-cols-2 gap-x-4 gap-y-1">
            <div className="flex justify-between gap-2">
              <dt style={{ color: 'var(--text-muted)' }}>Open</dt>
              <dd className="m-0">{formatCurrency(row.open)}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt style={{ color: 'var(--text-muted)' }}>High</dt>
              <dd className="m-0">{formatCurrency(row.high)}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt style={{ color: 'var(--text-muted)' }}>Low</dt>
              <dd className="m-0">{formatCurrency(row.low)}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt style={{ color: 'var(--text-muted)' }}>Close</dt>
              <dd className="m-0 font-semibold">{formatCurrency(row.close)}</dd>
            </div>
          </div>
          <div
            className="flex justify-between gap-4 border-t pt-1"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <dt style={{ color: 'var(--text-secondary)' }}>Volume</dt>
            <dd className="m-0">{formatVolume(row.volume)}</dd>
          </div>
          {row.ma_5 != null && (
            <div className="flex justify-between gap-4">
              <dt style={{ color: 'var(--line-ma5)' }}>5-day MA</dt>
              <dd className="m-0">{formatCurrency(row.ma_5)}</dd>
            </div>
          )}
          {row.ma_10 != null && (
            <div className="flex justify-between gap-4">
              <dt style={{ color: 'var(--line-ma10)' }}>10-day MA</dt>
              <dd className="m-0">{formatCurrency(row.ma_10)}</dd>
            </div>
          )}
        </dl>
      )}
    </div>
  );
}

const TIME_RANGES = [
  { days: 5, label: '1W' },
  { days: 10, label: '2W' },
  { days: 20, label: '1M' },
  { days: 30, label: '30D' },
];

export default function PriceChart({ prediction, loading }) {
  const [chartMode, setChartMode] = useState('candles');
  const [rangeDays, setRangeDays] = useState(30);
  const [showMA5, setShowMA5] = useState(true);
  const [showMA10, setShowMA10] = useState(true);
  const [showBand, setShowBand] = useState(true);
  const [showVolume, setShowVolume] = useState(false);
  const [hoveredRow, setHoveredRow] = useState(null);

  const { chartData, yDomain, forecastColor, latestRow } = useMemo(() => {
    if (!prediction?.history?.length) {
      return {
        chartData: [],
        yDomain: ['auto', 'auto'],
        forecastColor: 'var(--pos-text)',
        latestRow: null,
      };
    }

    const full = prediction.history;
    const sliced = full.slice(-rangeDays);

    const rows = sliced.map((bar, idx) => {
      const prevClose = idx > 0 ? sliced[idx - 1].close : null;
      const dayChangePct =
        prevClose && bar.close != null ? ((bar.close - prevClose) / prevClose) * 100 : null;
      const isLastActual = idx === sliced.length - 1;
      return {
        ...bar,
        label: formatShortDate(bar.date),
        dayChangePct,
        isUp: bar.close >= bar.open,
        candleRange: bar.low != null && bar.high != null ? [bar.low, bar.high] : null,
        forecastConnector: isLastActual ? bar.close : null,
        estimateBand: null,
        isForecast: false,
      };
    });

    const fColor =
      (prediction.predicted_change_pct ?? 0) >= 0 ? 'var(--pos-text)' : 'var(--neg-text)';
    const estLow = prediction.estimate_range?.low ?? prediction.predicted_close;
    const estHigh = prediction.estimate_range?.high ?? prediction.predicted_close;

    rows.push({
      date: prediction.target_date,
      label: `${formatShortDate(prediction.target_date)} (Est)`,
      open: null,
      high: null,
      low: null,
      close: null,
      volume: 0,
      ma_5: null,
      ma_10: null,
      dayChangePct: null,
      isUp: (prediction.predicted_change_pct ?? 0) >= 0,
      isForecast: true,
      predictedClose: prediction.predicted_close,
      forecastChangePct: prediction.predicted_change_pct,
      forecastDirection: prediction.direction,
      estimateLow: estLow,
      estimateHigh: estHigh,
      forecastConnector: prediction.predicted_close,
      candleRange: showBand
        ? [estLow, estHigh]
        : [prediction.predicted_close, prediction.predicted_close],
      estimateBand: showBand ? [estLow, estHigh] : null,
    });

    const values = [];
    for (const r of rows) {
      if (!r.isForecast) {
        if (chartMode === 'candles') {
          if (r.low != null) values.push(r.low);
          if (r.high != null) values.push(r.high);
        }
        if (r.close != null) values.push(r.close);
        if (showMA5 && r.ma_5 != null) values.push(r.ma_5);
        if (showMA10 && r.ma_10 != null) values.push(r.ma_10);
      } else {
        values.push(r.predictedClose);
        if (showBand) values.push(r.estimateLow, r.estimateHigh);
      }
    }

    if (prediction.live_quote?.is_intraday && prediction.live_quote.price != null) {
      values.push(Number(prediction.live_quote.price));
    }

    const minVal = Math.min(...values);
    const maxVal = Math.max(...values);
    const pad = Math.max((maxVal - minVal) * 0.08, maxVal * 0.008);

    return {
      chartData: rows,
      yDomain: [Math.max(0, Number((minVal - pad).toFixed(2))), Number((maxVal + pad).toFixed(2))],
      forecastColor: fColor,
      latestRow: rows[rows.length - 2] || null,
    };
  }, [prediction, rangeDays, chartMode, showMA5, showMA10, showBand]);

  if (loading && !prediction) {
    return (
      <div className="surface-card p-4" aria-label="Loading stock chart">
        <div className="mb-3 flex justify-between gap-2">
          <div className="skeleton h-7 w-44" />
          <div className="skeleton h-7 w-48" />
        </div>
        <div className="skeleton h-88 w-full" />
      </div>
    );
  }

  if (!prediction || !chartData.length) return null;

  const activeBar = hoveredRow || latestRow;
  const gradientId = `priceArea-${prediction.ticker}`;
  const axisTickStyle = {
    fill: 'var(--chart-axis)',
    fontSize: 11.5,
    fontFamily: 'var(--font-sans)',
    fontVariantNumeric: 'tabular-nums',
  };

  return (
    <figure className="surface-card m-0 overflow-hidden">
      {/* Toolbar */}
      <div
        className="flex flex-wrap items-center justify-between gap-2.5 border-b px-4 py-2.5"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <div className="segmented" role="group" aria-label="Chart mode">
            <button
              type="button"
              aria-pressed={chartMode === 'candles'}
              onClick={() => setChartMode('candles')}
              className="segmented-btn"
            >
              Candles
            </button>
            <button
              type="button"
              aria-pressed={chartMode === 'price'}
              onClick={() => setChartMode('price')}
              className="segmented-btn"
            >
              Line
            </button>
          </div>

          <div className="segmented" role="group" aria-label="Time range">
            {TIME_RANGES.map((tr) => (
              <button
                key={tr.days}
                type="button"
                aria-pressed={rangeDays === tr.days}
                onClick={() => setRangeDays(tr.days)}
                className="segmented-btn tnum"
              >
                {tr.label}
              </button>
            ))}
          </div>
        </div>

        {/* Clean Indicator Toggles */}
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { label: 'MA 5', active: showMA5, toggle: () => setShowMA5((v) => !v), dot: 'var(--line-ma5)' },
            { label: 'MA 10', active: showMA10, toggle: () => setShowMA10((v) => !v), dot: 'var(--line-ma10)' },
            { label: 'RMSE band', active: showBand, toggle: () => setShowBand((v) => !v), dot: forecastColor },
            { label: 'Volume', active: showVolume, toggle: () => setShowVolume((v) => !v), dot: 'var(--text-muted)' },
          ].map((item) => (
            <button
              key={item.label}
              type="button"
              aria-pressed={item.active}
              onClick={item.toggle}
              className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors"
              style={{
                backgroundColor: item.active ? 'var(--bg-control)' : 'transparent',
                border: `1px solid ${item.active ? 'var(--border-subtle)' : 'var(--border-hairline)'}`,
                color: item.active ? 'var(--text-primary)' : 'var(--text-muted)',
              }}
            >
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: item.dot }} />
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Live OHLC Readout Bar */}
      {activeBar && (
        <div
          className="tnum flex flex-wrap items-center justify-between gap-2 border-b px-4 py-1.5 text-xs"
          style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-panel)' }}
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
              {formatFullDate(activeBar.date)}
              {activeBar.isForecast ? ' · Forecast' : ''}
            </span>
            {activeBar.isForecast ? (
              <>
                <span>
                  <span style={{ color: 'var(--text-muted)' }}>Estimate </span>
                  <strong className="font-semibold" style={{ color: forecastColor }}>
                    {formatCurrency(activeBar.predictedClose)}
                  </strong>
                </span>
                <span>
                  <span style={{ color: 'var(--text-muted)' }}>Expected </span>
                  <span style={{ color: forecastColor }}>
                    {formatSignedPct(activeBar.forecastChangePct)}
                  </span>
                </span>
                <span>
                  <span style={{ color: 'var(--text-muted)' }}>Band </span>
                  <span style={{ color: 'var(--text-secondary)' }}>
                    {formatCurrency(activeBar.estimateLow)} – {formatCurrency(activeBar.estimateHigh)}
                  </span>
                </span>
              </>
            ) : (
              <>
                <span>
                  <span style={{ color: 'var(--text-muted)' }}>O </span>
                  {formatCurrency(activeBar.open)}
                </span>
                <span>
                  <span style={{ color: 'var(--text-muted)' }}>H </span>
                  {formatCurrency(activeBar.high)}
                </span>
                <span>
                  <span style={{ color: 'var(--text-muted)' }}>L </span>
                  {formatCurrency(activeBar.low)}
                </span>
                <span>
                  <span style={{ color: 'var(--text-muted)' }}>C </span>
                  <span
                    className="font-medium"
                    style={{ color: activeBar.isUp ? 'var(--pos-text)' : 'var(--neg-text)' }}
                  >
                    {formatCurrency(activeBar.close)}
                  </span>
                </span>
                {showMA5 && activeBar.ma_5 != null && (
                  <span>
                    <span style={{ color: 'var(--line-ma5)' }}>MA 5 </span>
                    {formatCurrency(activeBar.ma_5)}
                  </span>
                )}
                {showMA10 && activeBar.ma_10 != null && (
                  <span>
                    <span style={{ color: 'var(--line-ma10)' }}>MA 10 </span>
                    {formatCurrency(activeBar.ma_10)}
                  </span>
                )}
              </>
            )}
          </div>

          <span style={{ color: 'var(--text-muted)' }}>
            Next close{' '}
            <strong className="font-medium" style={{ color: 'var(--text-primary)' }}>
              {formatCurrency(prediction.predicted_close)}
            </strong>
          </span>
        </div>
      )}

      {/* Main Chart Canvas */}
      <div className="px-2 pt-3 pb-2 sm:px-3">
        <div className="h-84 w-full sm:h-94">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={chartData}
              syncId="spa-chart-sync"
              margin={{ top: 8, right: 4, left: 0, bottom: 4 }}
              onMouseMove={(state) => {
                const p = state?.activePayload?.[0]?.payload;
                if (p) setHoveredRow(p);
              }}
              onMouseLeave={() => setHoveredRow(null)}
            >
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#4c8bf5" stopOpacity={0.18} />
                  <stop offset="95%" stopColor="#4c8bf5" stopOpacity={0.0} />
                </linearGradient>
              </defs>

              <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="1 0" />

              <XAxis
                dataKey="label"
                tick={axisTickStyle}
                axisLine={{ stroke: 'var(--border-hairline)' }}
                tickLine={false}
                minTickGap={26}
                hide={showVolume}
              />

              <YAxis
                orientation="right"
                domain={yDomain}
                tick={axisTickStyle}
                axisLine={false}
                tickLine={false}
                width={66}
                tickFormatter={(v) => `$${Number(v).toFixed(2)}`}
              />

              <Tooltip
                content={<ChartTooltip />}
                cursor={{ stroke: 'rgba(255, 255, 255, 0.16)', strokeWidth: 1, strokeDasharray: '3 3' }}
              />

              <ReferenceLine
                y={prediction.current_close}
                stroke="rgba(255, 255, 255, 0.12)"
                strokeDasharray="3 3"
              />

              {prediction.live_quote?.is_intraday && prediction.live_quote.price != null && (
                <ReferenceLine
                  y={prediction.live_quote.price}
                  stroke={
                    (prediction.live_quote.change_pct ?? 0) >= 0
                      ? 'var(--pos-text)'
                      : 'var(--neg-text)'
                  }
                  strokeOpacity={0.65}
                  strokeDasharray="4 3"
                  label={{
                    value: `Live ${formatCurrency(prediction.live_quote.price)}`,
                    position: 'insideTopRight',
                    fill:
                      (prediction.live_quote.change_pct ?? 0) >= 0
                        ? 'var(--pos-text)'
                        : 'var(--neg-text)',
                    fontSize: 10.5,
                    fontWeight: 600,
                  }}
                />
              )}

              {chartMode === 'price' ? (
                <>
                  <Area
                    type="monotone"
                    dataKey="close"
                    stroke="var(--line-close)"
                    strokeWidth={1.85}
                    fill={`url(#${gradientId})`}
                    dot={false}
                    activeDot={{ r: 4, fill: '#4c8bf5', stroke: 'var(--bg-card)', strokeWidth: 1.5 }}
                    isAnimationActive={false}
                    connectNulls={false}
                  />
                  {showBand && (
                    <Bar
                      dataKey="estimateBand"
                      shape={<ForecastBandShape />}
                      isAnimationActive={false}
                      barSize={16}
                    />
                  )}
                </>
              ) : (
                <Bar
                  dataKey="candleRange"
                  shape={<CandleShape />}
                  isAnimationActive={false}
                  barSize={15}
                />
              )}

              {showMA5 && (
                <Line
                  type="monotone"
                  dataKey="ma_5"
                  stroke="var(--line-ma5)"
                  strokeWidth={1.4}
                  dot={false}
                  isAnimationActive={false}
                />
              )}

              {showMA10 && (
                <Line
                  type="monotone"
                  dataKey="ma_10"
                  stroke="var(--line-ma10)"
                  strokeWidth={1.4}
                  dot={false}
                  isAnimationActive={false}
                />
              )}

              {/* Predicted Next-Day Price Point */}
              <Line
                type="linear"
                dataKey="forecastConnector"
                stroke={forecastColor}
                strokeWidth={1.6}
                strokeDasharray="4 3"
                isAnimationActive={false}
                dot={(dotProps) => {
                  if (!dotProps.payload?.isForecast || dotProps.cx == null || dotProps.cy == null) {
                    return null;
                  }
                  return (
                    <g key={`pred-node-${dotProps.index}`}>
                      <circle cx={dotProps.cx} cy={dotProps.cy} r={7.5} fill={forecastColor} fillOpacity={0.18} />
                      <circle
                        cx={dotProps.cx}
                        cy={dotProps.cy}
                        r={4}
                        fill={forecastColor}
                        stroke="var(--bg-card)"
                        strokeWidth={1.5}
                      />
                    </g>
                  );
                }}
                activeDot={{ r: 5.5, fill: forecastColor, stroke: 'var(--bg-card)', strokeWidth: 1.5 }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>

        {showVolume && (
          <div className="mt-2 border-t pt-2" style={{ borderColor: 'var(--border-hairline)' }}>
            <div className="h-18 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={chartData}
                  syncId="spa-chart-sync"
                  margin={{ top: 2, right: 4, left: 0, bottom: 0 }}
                >
                  <XAxis
                    dataKey="label"
                    tick={{ ...axisTickStyle, fontSize: 10.5 }}
                    axisLine={{ stroke: 'var(--border-hairline)' }}
                    tickLine={false}
                    minTickGap={26}
                  />
                  <YAxis
                    orientation="right"
                    tick={{ ...axisTickStyle, fontSize: 10.5 }}
                    axisLine={false}
                    tickLine={false}
                    width={66}
                    tickCount={2}
                    tickFormatter={(v) => (v > 0 ? formatVolume(v) : '')}
                  />
                  <Tooltip content={() => null} cursor={{ fill: 'rgba(255,255,255,0.025)' }} />
                  <Bar dataKey="volume" isAnimationActive={false} radius={[1.5, 1.5, 0, 0]} maxBarSize={13}>
                    {chartData.map((entry, index) => (
                      <Cell
                        key={`v-${index}`}
                        fill={
                          entry.isForecast
                            ? 'transparent'
                            : entry.isUp
                              ? 'var(--candle-up)'
                              : 'var(--candle-down)'
                        }
                        fillOpacity={0.35}
                      />
                    ))}
                  </Bar>
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </div>

      <figcaption
        className="tnum flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2 text-xs"
        style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}
      >
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: 'var(--line-close)' }} />
            Closing price
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: 'var(--line-ma5)' }} />
            5-day MA
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: 'var(--line-ma10)' }} />
            10-day MA
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: forecastColor }} />
            Predicted close ({formatShortDate(prediction.target_date)})
          </span>
        </div>
        <span>
          {prediction.model_name} · ±{formatCurrency(prediction.model_metrics?.test_rmse)} RMSE
        </span>
      </figcaption>
    </figure>
  );
}
