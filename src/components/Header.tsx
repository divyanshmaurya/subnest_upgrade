import { useEffect, useRef, useState, type ReactNode } from 'react';
import { setPreferDemo, useAIMode } from '../lib/askAI';
import { cx } from './ui';
import { USERS, WORKSPACE_NAME, useWorkspace } from '../state/Workspace';

export function Logo({ className = 'h-8 w-8', tone = 'dark' }: { className?: string; tone?: 'dark' | 'light' }) {
  const bg = tone === 'dark' ? '#1b3e33' : '#f0ede6';
  const fg = tone === 'dark' ? '#f0ede6' : '#1b3e33';
  return (
    <svg viewBox="0 0 32 32" className={cx('shrink-0', className)} aria-hidden="true">
      <rect width="32" height="32" rx="7" fill={bg} />
      <path d="M9 25V12.5l7-5 7 5V25" fill="none" stroke={fg} strokeWidth="2" strokeLinejoin="round" />
      <path d="M13 25v-5.5h6V25" fill="none" stroke="#d28659" strokeWidth="2" strokeLinejoin="round" />
      <path d="M13 14.5h6" stroke={fg} strokeWidth="2" strokeLinecap="round" opacity="0.6" />
    </svg>
  );
}

/** Wordmark: the building mark plus "SubNest" in the display serif. */
export function Wordmark({ size = 'md', tone = 'onLight' }: { size?: 'md' | 'lg'; tone?: 'onLight' | 'onDark' }) {
  return (
    <span className="flex items-center gap-2.5">
      <Logo className={size === 'lg' ? 'h-9 w-9' : 'h-8 w-8'} tone={tone === 'onDark' ? 'light' : 'dark'} />
      <span className={cx('font-serif font-semibold tracking-[-0.015em]', tone === 'onDark' ? 'text-white' : 'text-slate-900', size === 'lg' ? 'text-[22px]' : 'text-[19px]')}>
        SubNest
      </span>
    </span>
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
        className={cx('inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-semibold ring-1 transition-colors ring-inset', look)}
      >
        <span className={cx('h-1.5 w-1.5 rounded-full', dot)} aria-hidden="true" />
        {label}
        <svg viewBox="0 0 12 12" className="h-3 w-3 opacity-60" aria-hidden="true">
          <path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-72 animate-panel-in rounded-xl bg-white p-1.5 text-[13px] text-slate-900 shadow-[0_16px_40px_-12px_rgba(15,23,42,0.3)] ring-1 ring-slate-200">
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

export type TabKey = 'market' | 'pipeline' | 'deal' | 'leasing' | 'ask' | 'data' | 'activity';

export const TABS: { key: TabKey; label: string; group: 'work' | 'admin' }[] = [
  { key: 'market', label: 'Market', group: 'work' },
  { key: 'pipeline', label: 'Pipeline', group: 'work' },
  { key: 'deal', label: 'Deal Desk', group: 'work' },
  { key: 'leasing', label: 'Leasing', group: 'work' },
  { key: 'ask', label: 'Ask SubNest', group: 'work' },
  { key: 'data', label: 'Data', group: 'admin' },
  { key: 'activity', label: 'Audit trail', group: 'admin' },
];

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

const ICONS: Record<TabKey | 'how' | 'home', ReactNode> = {
  market: (
    <>
      <path d="M8 14.25s-4.5-4.1-4.5-7.5a4.5 4.5 0 0 1 9 0c0 3.4-4.5 7.5-4.5 7.5z" {...stroke} />
      <circle cx="8" cy="6.75" r="1.6" {...stroke} />
    </>
  ),
  data: (
    <>
      <ellipse cx="8" cy="3.75" rx="5" ry="1.75" {...stroke} />
      <path d="M3 3.75v8.5c0 1 2.25 1.75 5 1.75s5-.75 5-1.75v-8.5M3 8c0 1 2.25 1.75 5 1.75S13 9 13 8" {...stroke} />
    </>
  ),
  pipeline: (
    <>
      <rect x="2.25" y="2.75" width="3.25" height="10.5" rx="0.75" {...stroke} />
      <rect x="6.4" y="2.75" width="3.25" height="7.5" rx="0.75" {...stroke} />
      <rect x="10.55" y="2.75" width="3.25" height="4.5" rx="0.75" {...stroke} />
    </>
  ),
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
  activity: (
    <>
      <path d="M8 1.75l5 2v4c0 3-2.2 5.3-5 6.5-2.8-1.2-5-3.5-5-6.5v-4z" {...stroke} />
      <path d="M5.75 8l1.6 1.6 3-3.2" {...stroke} />
    </>
  ),
  how: (
    <>
      <circle cx="8" cy="8" r="6.25" {...stroke} />
      <path d="M8 7.25v3.5" {...stroke} />
      <circle cx="8" cy="5" r="0.85" fill="currentColor" />
    </>
  ),
  home: (
    <>
      <path d="M10 3.5L5.5 8l4.5 4.5" {...stroke} />
    </>
  ),
};

export function Icon({ name, className = 'size-4' }: { name: keyof typeof ICONS; className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={cx('shrink-0', className)} aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

export function PrototypeTag() {
  return (
    <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-brass-50 px-2.5 text-[11.5px] font-semibold text-brass-700 ring-1 ring-brass-200 ring-inset">
      <span className="h-1.5 w-1.5 rounded-full bg-brass-500" aria-hidden="true" />
      Demo workspace · sample data
    </span>
  );
}

/** The signed-in person. In the demo a role switcher stands in for single sign-on. */
export function UserMenu({ compact = false }: { compact?: boolean }) {
  // Lives on the dark evergreen bar in both layouts.
  const ws = useWorkspace();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={`Signed in as ${ws.user.name}, ${ws.user.role}. Switch user`}
        className={cx('flex items-center gap-2.5 rounded-lg text-left hover:bg-white/[0.06]', compact ? 'p-1' : 'w-full px-2 py-1.5')}
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brass-400 text-[11.5px] font-bold text-ink-950">{ws.user.initials}</span>
        {!compact && (
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-[13px] font-semibold text-white">{ws.user.name}</span>
            <span className="block truncate text-[11.5px] text-ink-300">{ws.user.role}</span>
          </span>
        )}
        {!compact && (
          <svg viewBox="0 0 12 12" className="h-3 w-3 text-ink-300" aria-hidden="true">
            <path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        )}
      </button>
      {open && (
        <div className={cx('absolute z-50 w-72 animate-panel-in rounded-xl bg-white p-1.5 shadow-[0_16px_40px_-12px_rgba(15,23,42,0.3)] ring-1 ring-slate-200', compact ? 'right-0 top-11' : 'bottom-12 left-0')}>
          <div className="px-3 pt-1.5 pb-1 text-[11px] font-semibold text-slate-500">Switch demo account</div>
          {USERS.map((u) => (
            <button
              key={u.id}
              type="button"
              role="menuitemradio"
              aria-checked={u.id === ws.user.id}
              onClick={() => {
                if (u.id !== ws.user.id) ws.setUserId(u.id);
                setOpen(false);
              }}
              className={cx('flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-slate-50', u.id === ws.user.id && 'bg-slate-50')}
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[11px] font-semibold text-slate-700">{u.initials}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-semibold text-slate-900">{u.name}</span>
                <span className="block text-[11.5px] text-slate-500">{u.title}</span>
              </span>
              {u.id === ws.user.id && <span className="text-[12px] font-semibold text-ink-600">✓</span>}
            </button>
          ))}
          <div className="mt-1 border-t border-slate-100 px-3 pt-2 pb-1 text-[11.5px] leading-snug text-slate-500">
            Principals approve investment memos; analysts submit them. Every switch is recorded in the audit trail.
          </div>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              ws.signOut();
            }}
            className="mt-1 w-full rounded-lg px-3 py-2 text-left text-[13px] font-semibold text-slate-700 hover:bg-slate-50"
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Navigation. A deep evergreen sidebar from `lg`, and a sticky evergreen bar with horizontal
 * tabs below it.
 */
export function Sidebar({ tab, onTab, onHow, howOpen }: { tab: TabKey; onTab: (t: TabKey) => void; onHow: () => void; howOpen: boolean }) {
  const groups: { key: 'work' | 'admin'; label: string }[] = [
    { key: 'work', label: 'Workspace' },
    { key: 'admin', label: 'Governance' },
  ];
  return (
    <aside className="sticky top-0 z-30 bg-ink-950 text-white lg:fixed lg:inset-y-0 lg:left-0 lg:flex lg:w-60 lg:flex-col">
      <div className="flex h-14 items-center justify-between gap-3 px-3.5 sm:px-6 lg:h-[72px] lg:px-5">
        <a href="/" className="min-w-0 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass-300" aria-label="SubNest home">
          <Wordmark tone="onDark" />
        </a>
        <div className="flex items-center gap-1.5 lg:hidden">
          <ModeBadge tint="dark" />
          <UserMenu compact />
        </div>
      </div>
      <div className="hidden px-4 pb-3 lg:block">
        <div className="rounded-lg bg-white/[0.05] px-3 py-2.5 ring-1 ring-white/10">
          <div className="truncate text-[12.5px] font-semibold text-white">{WORKSPACE_NAME}</div>
          <div className="mt-0.5 text-[11px] text-ink-300">Demo workspace · sample data</div>
        </div>
      </div>

      <nav aria-label="Sections" className="flex items-center gap-1 border-t border-white/10 px-1.5 sm:px-4 lg:mt-3 lg:block lg:border-0 lg:px-3">
        <div role="tablist" className="flex min-w-0 flex-1 overflow-x-auto lg:block lg:overflow-visible">
          {groups.map((g) => (
            <div key={g.key} className="flex lg:mb-5 lg:block">
              <div className="hidden px-3 pb-2 text-[10.5px] font-bold tracking-[0.14em] text-ink-400 uppercase lg:block">{g.label}</div>
              {TABS.filter((t) => t.group === g.key).map((t) => {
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
                      'relative flex shrink-0 items-center gap-2.5 px-2.5 py-3 text-[13.5px] font-semibold whitespace-nowrap transition-colors sm:px-3',
                      'lg:mb-0.5 lg:w-full lg:rounded-lg lg:px-3 lg:py-2',
                      active ? 'text-white lg:bg-white/[0.08]' : 'text-ink-200 hover:text-white lg:hover:bg-white/[0.04]',
                    )}
                  >
                    <Icon name={t.key} className={cx('hidden size-4 lg:block', active ? 'text-brass-300' : 'text-ink-400')} />
                    {t.label}
                    {active && (
                      <span
                        className="absolute inset-x-2.5 bottom-0 h-0.5 rounded-full bg-brass-400 sm:inset-x-3 lg:inset-x-auto lg:inset-y-2 lg:left-0 lg:h-auto lg:w-[3px]"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          ))}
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

      <div className="hidden px-3 lg:block">
        <button
          type="button"
          onClick={onHow}
          aria-expanded={howOpen}
          aria-controls="how-it-works"
          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] font-semibold text-ink-200 transition-colors hover:bg-white/[0.04] hover:text-white"
        >
          <Icon name="how" className="size-4 text-ink-400" />
          How it works
        </button>
      </div>

      <div className="mt-auto hidden border-t border-white/10 px-3 py-3 lg:block">
        <UserMenu />
      </div>
    </aside>
  );
}

/** Desktop top bar: where you are, the demo label and the AI mode. */
export function TopBar({ tab }: { tab: TabKey }) {
  const label = TABS.find((t) => t.key === tab)?.label;
  return (
    <div className="sticky top-0 z-20 hidden h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/90 px-8 backdrop-blur supports-[backdrop-filter]:bg-white/80 lg:flex">
      <div className="flex items-center gap-2 text-[13px]" aria-hidden="true">
        <span className="text-slate-500">{WORKSPACE_NAME}</span>
        <span className="text-slate-300">/</span>
        <span className="font-bold text-slate-900">{label}</span>
      </div>
      <div className="flex items-center gap-2">
        <PrototypeTag />
        <ModeBadge />
      </div>
    </div>
  );
}

/** Phones and tablets: the demo label as a thin strip above the bar. */
export function PrototypeStrip() {
  return (
    <div className="bg-brass-100 px-3 py-1 text-center text-[11px] font-semibold text-brass-800 lg:hidden">
      Demo workspace · sample data. Names and figures are fictional.
    </div>
  );
}
