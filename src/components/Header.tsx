import { useEffect, useRef, useState, type ReactNode } from 'react';
import { setPreferDemo, useAIMode } from '../lib/askAI';
import { cx } from './ui';

export function Logo({ className = 'h-8 w-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cx('shrink-0', className)} aria-hidden="true">
      <rect width="32" height="32" rx="6" fill="#c09a5c" />
      <path d="M8 13.5c2.4 5.2 13.6 5.2 16 0" fill="none" stroke="#13233d" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M10.5 19c2.1 3.1 8.9 3.1 11 0" fill="none" stroke="#13233d" strokeWidth="2.2" strokeLinecap="round" strokeOpacity="0.55" />
      <rect x="13" y="6.5" width="6" height="7.5" rx="0.75" fill="#13233d" />
    </svg>
  );
}

type Tint = 'light' | 'dark';

export function ModeBadge({ tint = 'light' }: { tint?: Tint }) {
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
  const look =
    tint === 'dark'
      ? mode.isLive
        ? 'bg-emerald-400/10 text-emerald-100 ring-emerald-300/30 hover:bg-emerald-400/15'
        : 'bg-white/[0.06] text-ink-100 ring-white/20 hover:bg-white/10'
      : mode.isLive
        ? 'bg-emerald-50 text-emerald-800 ring-emerald-200 hover:bg-emerald-100/70'
        : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50';
  const dot = mode.isLive ? (tint === 'dark' ? 'bg-emerald-400' : 'bg-emerald-600') : mode.status === 'checking' ? 'animate-pulse bg-slate-400' : tint === 'dark' ? 'bg-ink-300' : 'bg-slate-400';

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="true"
        className={cx('inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12px] font-medium ring-1 transition-colors ring-inset', look)}
      >
        <span className={cx('h-1.5 w-1.5 rounded-full', dot)} aria-hidden="true" />
        {label}
        <svg viewBox="0 0 12 12" className="h-3 w-3 opacity-60" aria-hidden="true">
          <path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-72 rounded-lg border border-slate-200 bg-white p-1.5 text-[13px] text-slate-900 shadow-[0_12px_32px_-8px_rgba(19,35,61,0.25)]">
          <div className="px-3 pt-1.5 pb-1 text-[10.5px] font-semibold tracking-[0.12em] text-slate-500 uppercase">AI source</div>
          <button
            type="button"
            disabled={mode.status !== 'live'}
            onClick={() => {
              setPreferDemo(false);
              setOpen(false);
            }}
            className={cx('w-full rounded-md px-3 py-2 text-left hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60', mode.isLive && 'bg-slate-50')}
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
            className={cx('mt-0.5 w-full rounded-md px-3 py-2 text-left hover:bg-slate-50', !mode.isLive && mode.status !== 'checking' && 'bg-slate-50')}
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

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

const ICONS: Record<TabKey | 'how', ReactNode> = {
  deal: (
    <>
      <path d="M4 1.75h5.25l2.75 2.75v9.75H4z" {...stroke} />
      <path d="M9.25 1.75V4.5H12M6.25 8h3.5M6.25 10.5h3.5" {...stroke} />
    </>
  ),
  leasing: (
    <>
      <path d="M2.75 14.25h10.5M4 14.25V2.75h5.5v11.5M9.5 6.25h2.5v8" {...stroke} />
      <path d="M5.75 5h2M5.75 7.5h2M5.75 10h2" {...stroke} />
    </>
  ),
  ask: (
    <>
      <path d="M2.75 3.75a1 1 0 0 1 1-1h8.5a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1H7l-2.75 2.25v-2.25h-.5a1 1 0 0 1-1-1z" {...stroke} />
      <path d="M5.5 6.25h5M5.5 8.5h3" {...stroke} />
    </>
  ),
  how: (
    <>
      <circle cx="8" cy="8" r="6.25" {...stroke} />
      <path d="M8 7.25v3.5" {...stroke} />
      <circle cx="8" cy="5" r="0.85" fill="currentColor" />
    </>
  ),
};

function Icon({ name, className = 'size-4' }: { name: keyof typeof ICONS; className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={cx('shrink-0', className)} aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

export function PrototypeTag() {
  return (
    <span className="inline-flex h-7 items-center gap-1.5 rounded-md bg-brass-50 px-2.5 text-[12px] font-medium text-brass-700 ring-1 ring-brass-200 ring-inset">
      <span className="h-1.5 w-1.5 rotate-45 bg-brass-500" aria-hidden="true" />
      Prototype · sample data
    </span>
  );
}

/**
 * Navigation. One element for both layouts: a fixed navy sidebar from `lg`, and a sticky navy
 * bar with horizontal tabs below it.
 */
export function Sidebar({ tab, onTab, onHow, howOpen }: { tab: TabKey; onTab: (t: TabKey) => void; onHow: () => void; howOpen: boolean }) {
  return (
    <aside className="sticky top-0 z-30 bg-ink-900 text-white shadow-[0_1px_0_rgba(0,0,0,0.2)] lg:fixed lg:inset-y-0 lg:left-0 lg:flex lg:w-60 lg:flex-col lg:shadow-none">
      <div className="flex h-13 items-center justify-between gap-3 px-3.5 sm:px-6 lg:h-[68px] lg:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <Logo className="h-7 w-7 lg:h-8 lg:w-8" />
          <div className="min-w-0 leading-none">
            <h1 className="font-serif text-[18px] font-semibold tracking-[-0.01em] text-white lg:text-[19px]">
              SubNest<span className="sr-only"> — AI for commercial real estate</span>
            </h1>
            <div className="mt-1 hidden text-[9.5px] font-semibold tracking-[0.16em] whitespace-nowrap text-brass-300 uppercase sm:block" aria-hidden="true">
              AI for CRE
            </div>
          </div>
        </div>
        <div className="lg:hidden">
          <ModeBadge tint="dark" />
        </div>
      </div>

      <nav aria-label="Sections" className="flex items-center justify-between gap-1 border-t border-white/10 px-1.5 sm:px-4 lg:mt-3 lg:block lg:border-0 lg:px-3">
        <div className="hidden px-2.5 pb-2 text-[10.5px] font-semibold tracking-[0.14em] text-ink-300 uppercase lg:block">Workspace</div>
        <div role="tablist" className="flex min-w-0 overflow-x-auto lg:flex-col lg:gap-0.5 lg:overflow-visible">
          {TABS.map((t) => {
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                role="tab"
                type="button"
                id={`tab-${t.key}`}
                aria-selected={active}
                aria-controls={`panel-${t.key}`}
                onClick={() => onTab(t.key)}
                className={cx(
                  'relative flex items-center gap-2.5 px-2.5 py-3 text-[13.5px] font-medium whitespace-nowrap transition-colors sm:px-3',
                  'lg:w-full lg:rounded-md lg:px-2.5 lg:py-2',
                  active ? 'text-white lg:bg-white/[0.08]' : 'text-ink-200 hover:text-white lg:hover:bg-white/[0.04]',
                )}
              >
                <Icon name={t.key} className={cx('hidden size-4 lg:block', active ? 'text-brass-300' : 'text-ink-300')} />
                {t.label}
                {active && (
                  <span
                    className="absolute inset-x-2.5 bottom-0 h-0.5 bg-brass-400 sm:inset-x-3 lg:inset-x-auto lg:inset-y-2 lg:left-0 lg:h-auto lg:w-0.5 lg:rounded-full"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={onHow}
          aria-expanded={howOpen}
          aria-controls="how-it-works"
          aria-label="How it works"
          className="flex shrink-0 items-center rounded-md p-2 text-ink-200 hover:bg-white/[0.06] hover:text-white lg:hidden"
        >
          <Icon name="how" />
        </button>
      </nav>

      <div className="mt-7 hidden px-3 lg:block">
        <div className="px-2.5 pb-2 text-[10.5px] font-semibold tracking-[0.14em] text-ink-300 uppercase">Method</div>
        <button
          type="button"
          onClick={onHow}
          aria-expanded={howOpen}
          aria-controls="how-it-works"
          className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-[13.5px] font-medium text-ink-200 transition-colors hover:bg-white/[0.04] hover:text-white"
        >
          <Icon name="how" className="size-4 text-ink-300" />
          How it works
        </button>
      </div>

      <div className="mt-auto hidden border-t border-white/10 px-5 py-4 text-[11.5px] leading-relaxed text-ink-300 lg:block">
        <div className="font-medium text-ink-100">Sample data only</div>
        All names, buildings and figures are fictional. Not investment advice.
      </div>
    </aside>
  );
}

/** Desktop top bar: where you are, the prototype label and the AI mode. */
export function TopBar({ tab }: { tab: TabKey }) {
  const label = TABS.find((t) => t.key === tab)?.label;
  return (
    <div className="sticky top-0 z-20 hidden h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white/90 px-8 backdrop-blur supports-[backdrop-filter]:bg-white/80 lg:flex">
      <div className="flex items-center gap-2 text-[13px]" aria-hidden="true">
        <span className="text-slate-500">SubNest</span>
        <span className="text-slate-300">/</span>
        <span className="font-medium text-slate-900">{label}</span>
      </div>
      <div className="flex items-center gap-2">
        <PrototypeTag />
        <ModeBadge />
      </div>
    </div>
  );
}

/** Phones and tablets: the prototype label as a thin strip above the navy bar. */
export function PrototypeStrip() {
  return (
    <div className="border-b border-brass-200 bg-brass-100 px-3 py-1 text-center text-[11px] font-medium text-brass-800 lg:hidden">
      Prototype · sample data. Names and figures are fictional.
    </div>
  );
}
