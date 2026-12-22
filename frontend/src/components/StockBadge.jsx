/**
 * Crisp inline vector company logos for AAPL, MSFT, NVDA, GOOGL, and TSLA.
 * Self-contained SVGs so logos stay sharp at every DPI and never break offline.
 */

const LOGO_CONTAINER = {
  AAPL: { bg: '#161b24', border: 'rgba(255, 255, 255, 0.12)' },
  MSFT: { bg: '#141a24', border: 'rgba(255, 255, 255, 0.10)' },
  NVDA: { bg: '#142012', border: 'rgba(118, 185, 0, 0.30)' },
  GOOGL: { bg: '#161b26', border: 'rgba(255, 255, 255, 0.10)' },
  TSLA: { bg: '#221216', border: 'rgba(232, 33, 39, 0.30)' },
};

function CompanyLogoSvg({ ticker }) {
  switch (ticker) {
    case 'AAPL':
      return (
        <svg viewBox="0 0 24 24" className="h-[58%] w-[58%]" fill="#f1f5f9">
          <path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45z" />
        </svg>
      );

    case 'MSFT':
      return (
        <svg viewBox="0 0 24 24" className="h-[54%] w-[54%]" fill="none">
          <rect x="2" y="2" width="9.2" height="9.2" rx="1" fill="#F25022" />
          <rect x="12.8" y="2" width="9.2" height="9.2" rx="1" fill="#7FBA00" />
          <rect x="2" y="12.8" width="9.2" height="9.2" rx="1" fill="#00A4EF" />
          <rect x="12.8" y="12.8" width="9.2" height="9.2" rx="1" fill="#FFB900" />
        </svg>
      );

    case 'NVDA':
      return (
        <svg viewBox="0 0 24 24" className="h-[64%] w-[64%]" fill="none">
          <path
            d="M2.2 12.2C4.5 7.9 8.6 5.8 13.5 6.3C17.2 6.7 20.1 8.8 21.8 11.9C19.5 16.1 15.2 18.2 10.3 17.6C6.7 17.1 3.9 15.1 2.2 12.2Z"
            stroke="#76B900"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <path
            d="M6.4 12.1C7.9 9.7 10.3 8.7 13.1 9.1C15.1 9.4 16.7 10.5 17.6 12C16.1 14.3 13.6 15.3 10.9 14.9C8.9 14.6 7.4 13.6 6.4 12.1Z"
            stroke="#76B900"
            strokeWidth="1.6"
          />
          <circle cx="12.1" cy="12" r="2.2" fill="#76B900" />
        </svg>
      );

    case 'GOOGL':
      return (
        <svg viewBox="0 0 24 24" className="h-[58%] w-[58%]" fill="none">
          <path
            d="M21.8 12.23c0-.72-.06-1.41-.18-2.08H12v3.94h5.5c-.24 1.27-.96 2.35-2.04 3.07v2.56h3.3c1.93-1.78 3.04-4.4 3.04-7.49z"
            fill="#4285F4"
          />
          <path
            d="M12 22c2.76 0 5.08-.91 6.77-2.48l-3.3-2.56c-.91.61-2.08.98-3.47.98-2.67 0-4.93-1.8-5.74-4.22H2.85v2.64C4.53 19.7 7.99 22 12 22z"
            fill="#34A853"
          />
          <path
            d="M6.26 13.72A5.99 5.99 0 0 1 5.94 12c0-.6.11-1.18.32-1.72V7.64H2.85A9.98 9.98 0 0 0 2 12c0 1.61.39 3.14 1.07 4.48l3.19-2.76z"
            fill="#FBBC05"
          />
          <path
            d="M12 6.06c1.5 0 2.85.52 3.91 1.53l2.93-2.93C17.07 3 14.76 2 12 2 7.99 2 4.53 4.3 2.85 7.64l3.41 2.64C7.07 7.86 9.33 6.06 12 6.06z"
            fill="#EA4335"
          />
        </svg>
      );

    case 'TSLA':
      return (
        <svg viewBox="0 0 24 24" className="h-[60%] w-[60%]" fill="#E82127">
          <path d="M12 5.4c2.8 0 5.6.5 8 1.5l-.8 1.8c-1.8-.6-3.7-.9-5.6-1l-1.6 1.9-1.6-1.9c-1.9.1-3.8.4-5.6 1L4 6.9c2.4-1 5.2-1.5 8-1.5zm0-2.4c3.6 0 7.1.7 10 2l-.6 1.2C18.6 5.1 15.4 4.5 12 4.5S5.4 5.1 2.6 6.2L2 5c2.9-1.3 6.4-2 10-2zm-1.4 6.3h2.8L12 21.5 10.6 9.3z" />
        </svg>
      );

    default:
      return (
        <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
          {ticker.slice(0, 2)}
        </span>
      );
  }
}

export default function StockBadge({ ticker, size = 'md' }) {
  const sym = String(ticker || '').toUpperCase();
  const style = LOGO_CONTAINER[sym] || {
    bg: 'var(--bg-control)',
    border: 'var(--border-hairline)',
  };

  const dims =
    size === 'xs'
      ? 'h-5 w-5 rounded'
      : size === 'sm'
        ? 'h-7 w-7 rounded-md'
        : size === 'lg'
          ? 'h-10 w-10 rounded-lg'
          : 'h-9 w-9 rounded-lg';

  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center select-none ${dims}`}
      style={{
        backgroundColor: style.bg,
        border: `1px solid ${style.border}`,
      }}
    >
      <CompanyLogoSvg ticker={sym} />
    </span>
  );
}
