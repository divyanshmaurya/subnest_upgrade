import { useEffect, useRef, useState } from 'react';
import { setPreferDemo, useAIMode } from '../lib/askAI';
import { cx } from './ui';

export function Logo() {
  return (
    <svg viewBox="0 0 32 32" className="h-8 w-8 shrink-0" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="#0f172a" />
      <path d="M8 13.5c2.4 5.2 13.6 5.2 16 0" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
      <path d="M10 18.5c2.2 3.4 9.8 3.4 12 0" fill="none" stroke="#7fb3ee" strokeWidth="2" strokeLinecap="round" />
      <rect x="13" y="7" width="6" height="7" rx="1" fill="#ffffff" />
    </svg>
  );
}

function ModeBadge() {
  const mode = useAIMode();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const label = mode.status === 'checking' ? 'Checking AI…' : mode.isLive ? 'Live AI' : 'Demo mode';

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="true"
        className={cx(
          'inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium ring-1 ring-inset',
          mode.isLive ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : 'bg-slate-100 text-slate-700 ring-slate-300',
        )}
      >
        <span
          className={cx('h-2 w-2 rounded-full', mode.isLive ? 'bg-emerald-600' : mode.status === 'checking' ? 'animate-pulse bg-slate-400' : 'bg-slate-500')}
          aria-hidden="true"
        />
        {label}
        <svg viewBox="0 0 12 12" className="h-3 w-3 opacity-60" aria-hidden="true">
          <path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-72 rounded-xl border border-slate-200 bg-white p-2 text-[13px] shadow-lg">
          <button
            type="button"
            disabled={mode.status !== 'live'}
            onClick={() => {
              setPreferDemo(false);
              setOpen(false);
            }}
            className={cx('w-full rounded-lg px-3 py-2 text-left hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60', mode.isLive && 'bg-slate-50')}
          >
            <span className="flex items-center justify-between font-medium text-slate-900">
              Live AI {mode.isLive && <span aria-hidden="true">✓</span>}
            </span>
            <span className="block text-[12px] text-slate-500">
              {mode.status === 'live'
                ? `Gemini (${mode.model ?? 'configured'}) via /api/ai`
                : mode.status === 'checking'
                  ? 'Checking the AI endpoint…'
                  : 'Not available here (no /api/ai or no API key).'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setPreferDemo(true);
              setOpen(false);
            }}
            className={cx('mt-1 w-full rounded-lg px-3 py-2 text-left hover:bg-slate-50', !mode.isLive && mode.status !== 'checking' && 'bg-slate-50')}
          >
            <span className="flex items-center justify-between font-medium text-slate-900">
              Demo mode {!mode.isLive && mode.status !== 'checking' && <span aria-hidden="true">✓</span>}
            </span>
            <span className="block text-[12px] text-slate-500">Bundled results for the sample data. Works with no network.</span>
          </button>
        </div>
      )}
    </div>
  );
}

export type TabKey = 'deal' | 'leasing' | 'ask';

export const TABS: { key: TabKey; label: string }[] = [
  { key: 'deal', label: 'Deal Desk' },
  { key: 'leasing', label: 'Leasing' },
  { key: 'ask', label: 'Ask SubNest' },
];

export function Header({
  tab,
  onTab,
  howOpen,
  onToggleHow,
}: {
  tab: TabKey;
  onTab: (t: TabKey) => void;
  howOpen: boolean;
  onToggleHow: () => void;
}) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/85">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 pt-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <Logo />
          <h1 className="min-w-0 text-[15px] leading-tight font-semibold text-slate-900 sm:text-[17px]">
            SubNest <span className="font-normal text-slate-500">— AI for commercial real estate</span>
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex h-7 items-center rounded-full bg-amber-50 px-2.5 text-[12px] font-medium text-amber-900 ring-1 ring-amber-200 ring-inset">
            Prototype · sample data
          </span>
          <ModeBadge />
        </div>
      </div>
      <nav className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-2 sm:px-4" aria-label="Sections">
        <div role="tablist" className="flex min-w-0 overflow-x-auto">
          {TABS.map((t) => (
            <button
              key={t.key}
              role="tab"
              type="button"
              id={`tab-${t.key}`}
              aria-selected={tab === t.key}
              aria-controls={`panel-${t.key}`}
              onClick={() => onTab(t.key)}
              className={cx(
                'relative px-2.5 py-3 text-[14px] font-medium whitespace-nowrap transition-colors sm:px-3',
                tab === t.key ? 'text-slate-900' : 'text-slate-500 hover:text-slate-800',
              )}
            >
              {t.label}
              {tab === t.key && <span className="absolute inset-x-2.5 bottom-0 sm:inset-x-3 h-0.5 rounded-full bg-slate-900" aria-hidden="true" />}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onToggleHow}
          aria-expanded={howOpen}
          aria-controls="how-it-works"
          aria-label="How it works"
          className="flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1.5 text-[13px] font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
        >
          <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true">
            <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
            <path d="M8 7.25v3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            <circle cx="8" cy="5" r="0.9" fill="currentColor" />
          </svg>
          <span className="hidden sm:inline">How it works</span>
        </button>
      </nav>
    </header>
  );
}
