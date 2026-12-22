import { useEffect, useRef } from 'react';
import { ArrowUpRight, X } from 'lucide-react';

function StatusTag({ ok, trueLabel = 'Ready', falseLabel = 'Unavailable' }) {
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-medium"
      style={{
        backgroundColor: ok ? 'var(--pos-bg)' : 'var(--neu-bg)',
        color: ok ? 'var(--pos-text)' : 'var(--neu-text)',
      }}
    >
      <span
        aria-hidden="true"
        className="h-1.5 w-1.5 rounded-full"
        style={{ backgroundColor: ok ? 'var(--pos)' : 'var(--neu)' }}
      />
      {ok ? trueLabel : falseLabel}
    </span>
  );
}

export default function SystemHealthDialog({ open, onClose, health, onRefreshHealth }) {
  const dialogRef = useRef(null);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className="terminal-dialog"
      aria-labelledby="health-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <div
        className="flex items-center justify-between border-b px-4 py-3"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <div>
          <h2 id="health-dialog-title" className="m-0 text-sm font-semibold">
            Platform settings &amp; status
          </h2>
          <p className="m-0 text-xs" style={{ color: 'var(--text-muted)' }}>
            Backend API, ML models, FinBERT engine, and MongoDB connection
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="flex min-h-7 min-w-7 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent hover:bg-white/5"
          style={{ color: 'var(--text-secondary)' }}
          aria-label="Close dialog"
        >
          <X size={15} aria-hidden="true" />
        </button>
      </div>

      <div className="space-y-4 p-4">
        {!health ? (
          <p className="m-0 text-xs" style={{ color: 'var(--text-secondary)' }}>
            Could not reach FastAPI at <code>/api/health</code>. Verify uvicorn is running on port 8000.
          </p>
        ) : (
          <>
            <div className="divide-y rounded-md border" style={{ borderColor: 'var(--border-hairline)' }}>
              {[
                { label: 'FastAPI service', ok: health.status === 'ok', t: 'Online', f: 'Degraded' },
                { label: 'MongoDB persistence', ok: health.database === 'connected', t: 'Connected', f: 'Offline' },
                { label: 'FinBERT sentiment model', ok: health.finbert_loaded, t: 'Loaded', f: 'On demand' },
                { label: 'Finnhub API credentials', ok: health.finnhub_key_configured, t: 'Configured', f: 'Missing' },
              ].map((item) => (
                <div
                  key={item.label}
                  className="flex items-center justify-between px-3.5 py-2.5"
                  style={{ borderColor: 'var(--border-hairline)' }}
                >
                  <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {item.label}
                  </span>
                  <StatusTag ok={item.ok} trueLabel={item.t} falseLabel={item.f} />
                </div>
              ))}
            </div>

            {health.database_error && (
              <p
                className="m-0 rounded-md px-3 py-2 text-xs"
                style={{
                  backgroundColor: 'var(--neu-bg)',
                  color: 'var(--neu-text)',
                }}
              >
                MongoDB notice: {health.database_error}
              </p>
            )}

            <div>
              <div className="mb-2 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Trained stock models
              </div>
              <div className="grid grid-cols-5 gap-2">
                {Object.entries(health.models_loaded || {}).map(([sym, ok]) => (
                  <div
                    key={sym}
                    className="rounded-md py-2 text-center"
                    style={{
                      backgroundColor: 'var(--bg-panel)',
                      border: '1px solid var(--border-hairline)',
                    }}
                  >
                    <div className="text-xs font-semibold">{sym}</div>
                    <div
                      className="text-[11px]"
                      style={{ color: ok ? 'var(--pos-text)' : 'var(--neg-text)' }}
                    >
                      {ok ? 'Ready' : 'Error'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        <div
          className="flex items-center justify-between border-t pt-3"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <a
            href="http://127.0.0.1:8000/docs"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium no-underline hover:underline"
            style={{ color: 'var(--blue-text)' }}
          >
            API documentation
            <ArrowUpRight size={12} aria-hidden="true" />
          </a>
          <button
            type="button"
            onClick={onRefreshHealth}
            className="cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          >
            Refresh status
          </button>
        </div>
      </div>
    </dialog>
  );
}
