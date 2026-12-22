/** Financial formatting helpers (USD, compact volume, signed %, dates, live daily move). */

const usdFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const compactNumFormatter = new Intl.NumberFormat('en-US', {
  notation: 'compact',
  maximumFractionDigits: 2,
});

export function formatCurrency(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  return usdFormatter.format(Number(value));
}

export function formatSignedCurrency(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  const num = Number(value);
  const sign = num > 0 ? '+' : num < 0 ? '-' : '';
  return `${sign}${usdFormatter.format(Math.abs(num))}`;
}

export function formatSignedPct(value, digits = 2) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  const num = Number(value);
  const sign = num > 0 ? '+' : '';
  return `${sign}${num.toFixed(digits)}%`;
}

export function formatSignedScore(value, digits = 3) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  const num = Number(value);
  const sign = num > 0 ? '+' : '';
  return `${sign}${num.toFixed(digits)}`;
}

export function formatVolume(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  return compactNumFormatter.format(Number(value));
}

export function formatShortDate(isoDate) {
  if (!isoDate) return '—';
  const parts = String(isoDate).slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function formatFullDate(isoDate) {
  if (!isoDate) return '—';
  const parts = String(isoDate).slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function formatTimestamp(isoTs) {
  if (!isoTs) return '—';
  const dt = new Date(isoTs);
  if (Number.isNaN(dt.getTime())) return isoTs;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(dt);
}

export function formatQuoteTime(isoTs) {
  if (!isoTs) return '';
  const dt = new Date(isoTs);
  if (Number.isNaN(dt.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(dt);
}

export function formatMarketStateLabel(marketState, isIntraday) {
  if (marketState === 'REGULAR') return 'Live · US Market Open';
  if (marketState === 'PRE') return isIntraday ? 'Live · Pre-Market' : 'Pre-Market';
  if (marketState === 'POST') return isIntraday ? 'Live · After Hours' : 'After Hours';
  return isIntraday ? 'Live · Session Settling' : 'Market Closed';
}

export function formatRelativeTime(isoTs) {
  if (!isoTs) return '';
  const dt = new Date(isoTs);
  if (Number.isNaN(dt.getTime())) return '';
  const diffSec = Math.round((dt.getTime() - Date.now()) / 1000);
  const abs = Math.abs(diffSec);
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  if (abs < 60) return 'just now';
  if (abs < 3600) return rtf.format(Math.round(diffSec / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diffSec / 3600), 'hour');
  return rtf.format(Math.round(diffSec / 86400), 'day');
}

/**
 * Computes real latest-session dollar change and % change directly from the
 * backend's historical closes / daily_returns vector (never hardcoded).
 */
export function getLatestDailyStats(prediction) {
  if (!prediction) return { dailyChange: null, dailyChangePct: null };
  const hist = prediction.history || [];
  if (hist.length >= 2) {
    const last = Number(hist[hist.length - 1]?.close);
    const prev = Number(hist[hist.length - 2]?.close);
    if (Number.isFinite(last) && Number.isFinite(prev) && prev !== 0) {
      const diff = last - prev;
      return {
        dailyChange: diff,
        dailyChangePct: (diff / prev) * 100,
      };
    }
  }
  const rets = prediction.daily_returns || [];
  if (rets.length >= 1) {
    const lastRet = Number(rets[rets.length - 1]);
    if (Number.isFinite(lastRet)) {
      const pct = lastRet * 100;
      const close = Number(prediction.current_close);
      const prev = Number.isFinite(close) ? close / (1 + lastRet) : null;
      return {
        dailyChange: prev != null ? close - prev : null,
        dailyChangePct: pct,
      };
    }
  }
  return { dailyChange: null, dailyChangePct: null };
}

/**
 * Resolves the primary display quote for a prediction payload:
 * - While US markets are open / unsettled (`live_quote.is_intraday === true`),
 *   returns the real-time intraday price and intraday change while preserving
 *   `settledClose` (`current_close`, the clean daily bar fed to the ML model).
 * - Otherwise falls back to the settled `current_close` and 1D close-to-close change.
 */
export function getDisplayQuote(prediction) {
  if (!prediction) {
    return {
      price: null,
      change: null,
      changePct: null,
      isIntraday: false,
      marketState: 'CLOSED',
      quotedAt: null,
      settledClose: null,
      dayHigh: null,
      dayLow: null,
      volume: null,
    };
  }

  const lq = prediction.live_quote;
  const settledClose = prediction.current_close != null ? Number(prediction.current_close) : null;
  if (lq && lq.is_intraday && lq.price != null) {
    return {
      price: Number(lq.price),
      change: lq.change != null ? Number(lq.change) : null,
      changePct: lq.change_pct != null ? Number(lq.change_pct) : null,
      isIntraday: true,
      marketState: lq.market_state || 'REGULAR',
      quotedAt: lq.quoted_at || null,
      settledClose,
      dayHigh: lq.day_high != null ? Number(lq.day_high) : null,
      dayLow: lq.day_low != null ? Number(lq.day_low) : null,
      volume: lq.volume != null ? Number(lq.volume) : null,
    };
  }

  const { dailyChange, dailyChangePct } = getLatestDailyStats(prediction);
  return {
    price: settledClose,
    change: dailyChange,
    changePct: dailyChangePct,
    isIntraday: false,
    marketState: lq?.market_state || 'CLOSED',
    quotedAt: lq?.quoted_at || null,
    settledClose,
    dayHigh: null,
    dayLow: null,
    volume: null,
  };
}

export function getToneVars(tone) {
  if (tone === 'bull' || tone === 'pos') {
    return { color: 'var(--pos-text)', bg: 'var(--pos-bg)', border: 'var(--pos-border)' };
  }
  if (tone === 'bear' || tone === 'neg') {
    return { color: 'var(--neg-text)', bg: 'var(--neg-bg)', border: 'var(--neg-border)' };
  }
  if (tone === 'warn' || tone === 'neu') {
    return { color: 'var(--neu-text)', bg: 'var(--neu-bg)', border: 'var(--neu-border)' };
  }
  if (tone === 'blue') {
    return { color: 'var(--blue-text)', bg: 'var(--blue-bg)', border: 'var(--blue-border)' };
  }
  return {
    color: 'var(--text-secondary)',
    bg: 'var(--bg-control)',
    border: 'var(--border-hairline)',
  };
}
