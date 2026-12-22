/**
 * API client for the Phase 5 FastAPI backend.
 *
 * Uses VITE_API_BASE_URL if provided; otherwise defaults to relative `/api`
 * (handled by the Vite dev proxy to http://127.0.0.1:8000) or direct localhost
 * when built without a reverse proxy.
 */

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

async function request(path, { method = 'GET', body: payload, signal } = {}) {
  const url = `${API_BASE}${path}`;
  const headers = { Accept: 'application/json' };
  const init = { method, headers, signal };
  if (payload !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(payload);
  }

  let response;
  try {
    response = await fetch(url, init);
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new Error(
      'Unable to reach the FastAPI backend (http://127.0.0.1:8000). Verify uvicorn is running.'
    );
  }

  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (!response.ok) {
    const detail = body?.detail || `Request failed with HTTP ${response.status}`;
    throw new Error(detail);
  }

  return body;
}

export function fetchHealth(opts) {
  return request('/api/health', opts);
}

export function fetchStocks(opts) {
  return request('/api/stocks', opts);
}

export function fetchPredict(ticker, { refresh = false, signal } = {}) {
  const q = refresh ? '?refresh=true' : '';
  return request(`/api/predict/${encodeURIComponent(ticker)}${q}`, { signal });
}

export function fetchAnalysis(ticker, { refresh = false, signal } = {}) {
  const q = refresh ? '?refresh=true' : '';
  return request(`/api/analyze/${encodeURIComponent(ticker)}${q}`, { signal });
}

export function fetchHistory(ticker, { limit = 25, signal } = {}) {
  return request(`/api/history/${encodeURIComponent(ticker)}?limit=${limit}`, { signal });
}

export function fetchNewsArchive(ticker, { limit = 40, signal } = {}) {
  return request(`/api/news/${encodeURIComponent(ticker)}?limit=${limit}`, { signal });
}

export function fetchBacktest(
  ticker,
  { days = 60, initialCapital = 10000, refresh = false, signal } = {}
) {
  const params = new URLSearchParams({
    days: String(days),
    initial_capital: String(initialCapital),
  });
  if (refresh) params.set('refresh', 'true');
  return request(`/api/backtest/${encodeURIComponent(ticker)}?${params.toString()}`, { signal });
}

export function fetchPortfolio(opts) {
  return request('/api/portfolio', opts);
}

export function placePaperTrade({ ticker, side, shares, amount_usd, note }, opts = {}) {
  const payload = { ticker, side };
  if (shares != null) payload.shares = Number(shares);
  if (amount_usd != null) payload.amount_usd = Number(amount_usd);
  if (note) payload.note = note;
  return request('/api/portfolio/trade', { method: 'POST', body: payload, ...opts });
}

export function resetPaperPortfolio(opts = {}) {
  return request('/api/portfolio/reset', { method: 'POST', ...opts });
}
