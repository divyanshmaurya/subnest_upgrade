import { useState, type ReactNode } from 'react';
import { MARKET_CONFIGS, MARKET_IDS, SAMPLE_FX_TO_USD } from '../../shared/marketConfig';
import { SIGNAL_DEFS, type SignalKey } from '../../shared/marketSignals';
import { cx } from '../components/ui';
import { useEngineStatus } from './engine';
import { useMarket } from './MarketState';

export function MarketSwitcher() {
  const m = useMarket();
  return (
    <div className="inline-flex rounded-lg bg-white p-0.5 ring-1 ring-slate-200" role="radiogroup" aria-label="Market">
      {MARKET_IDS.map((id) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={m.marketId === id}
          onClick={() => m.marketId !== id && m.setMarketId(id)}
          className={cx('rounded-md px-3 py-1.5 text-[12.5px] font-semibold', m.marketId === id ? 'bg-ink-800 text-white' : 'text-slate-600 hover:bg-slate-100')}
        >
          {MARKET_CONFIGS[id].market.name}
        </button>
      ))}
    </div>
  );
}

export function UnitToggle() {
  const m = useMarket();
  const local = MARKET_CONFIGS[m.marketId].market;
  if (local.currency === 'USD' && local.areaUnit === 'sf') return null;
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-white px-2.5 py-1.5 text-[12.5px] font-semibold text-slate-700 ring-1 ring-slate-200" title={`Sample rate: 1 ${local.currency} = ${SAMPLE_FX_TO_USD[local.currency]} USD; 1 sq m = 10.7639 SF`}>
      <input type="checkbox" checked={m.normalize} onChange={(e) => m.setNormalize(e.target.checked)} className="accent-ink-700" />
      Show in USD and SF
      <span className="font-normal text-slate-500">(sample FX {SAMPLE_FX_TO_USD[local.currency]})</span>
    </label>
  );
}

const SIGNAL_TONE: Record<SignalKey, string> = {
  below_comps: 'bg-ink-50 text-ink-800 ring-ink-200',
  price_cuts: 'bg-brass-50 text-brass-800 ring-brass-200',
  stale: 'bg-slate-100 text-slate-700 ring-slate-200',
  loan_maturity: 'bg-rose-50 text-rose-800 ring-rose-200',
  occupancy_rollover: 'bg-amber-50 text-amber-900 ring-amber-200',
  below_market_rent: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  unused_far: 'bg-blue-50 text-blue-800 ring-blue-200',
  motivated_seller: 'bg-violet-50 text-violet-800 ring-violet-200',
};

export const SIGNAL_SHORT: Record<SignalKey, string> = {
  below_comps: 'Below comps',
  price_cuts: 'Price cuts',
  stale: 'Stale',
  loan_maturity: 'Loan matures',
  occupancy_rollover: 'Vacancy / rollover',
  below_market_rent: 'Below-market rent',
  unused_far: 'Unused FAR',
  motivated_seller: 'Motivated seller',
};

export function SignalChip({ k, title }: { k: SignalKey; title?: string }) {
  return (
    <span title={title ?? SIGNAL_DEFS[k].label} className={cx('inline-flex items-center whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] leading-4 font-semibold ring-1 ring-inset', SIGNAL_TONE[k])}>
      {SIGNAL_SHORT[k]}
    </span>
  );
}

export function FitBadge({ score, size = 'md' }: { score: number; size?: 'sm' | 'md' }) {
  const tone = score >= 70 ? 'bg-ink-800 text-white' : score >= 50 ? 'bg-ink-100 text-ink-900' : 'bg-slate-100 text-slate-600';
  return (
    <span className={cx('tnum inline-flex items-center justify-center rounded-md font-bold', tone, size === 'sm' ? 'h-6 min-w-8 px-1.5 text-[12px]' : 'h-8 min-w-10 px-2 text-[14px]')} title="Fit score, 0–100">
      {score}
    </span>
  );
}

/** Tiny line chart; gaps where a quarter had no sales. */
export function Sparkline({ values, className }: { values: (number | null)[]; className?: string }) {
  const nums = values.filter((v): v is number => v != null);
  if (nums.length < 2) return <span className="text-[11px] text-slate-400">—</span>;
  const lo = Math.min(...nums);
  const hi = Math.max(...nums);
  const w = 72;
  const h = 20;
  const x = (i: number) => (i / (values.length - 1)) * (w - 4) + 2;
  const y = (v: number) => (hi === lo ? h / 2 : h - 3 - ((v - lo) / (hi - lo)) * (h - 6));
  const pts = values.map((v, i) => (v == null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`)).filter(Boolean);
  const last = values.map((v, i) => [v, i] as const).filter(([v]) => v != null).pop()!;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className={cx('h-5 w-[72px]', className)} aria-hidden="true">
      <polyline points={pts.join(' ')} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" className="text-ink-600" />
      <circle cx={x(last[1])} cy={y(last[0]!)} r="2" className="fill-ink-800" />
    </svg>
  );
}

export function EngineBadge() {
  const e = useEngineStatus();
  const label =
    e.status === 'ready'
      ? `Postgres (PGlite) ready${e.loadMs ? ` · loaded in ${(e.loadMs / 1000).toFixed(1)} s` : ''}`
      : e.status === 'loading'
        ? 'Loading Postgres in the browser…'
        : e.status === 'error'
          ? 'SQL engine unavailable; using in-memory queries'
          : 'SQL engine not loaded yet';
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px] text-slate-500">
      <span
        className={cx('h-1.5 w-1.5 rounded-full', e.status === 'ready' ? 'bg-emerald-600' : e.status === 'loading' ? 'animate-pulse bg-amber-500' : e.status === 'error' ? 'bg-rose-500' : 'bg-slate-300')}
        aria-hidden="true"
      />
      {label}
    </span>
  );
}

export function SqlBlock({ sql, title = 'SQL', defaultOpen = false, extra }: { sql: string; title?: string; defaultOpen?: boolean; extra?: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-lg bg-slate-50 ring-1 ring-slate-200">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-[12.5px] font-semibold text-slate-700">
        <span className="flex items-center gap-2">
          <svg viewBox="0 0 12 12" className={cx('h-3 w-3 transition-transform', open && 'rotate-90')} aria-hidden="true">
            <path d="M4.5 3l3 3-3 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          {title}
        </span>
        {extra}
      </button>
      {open && <pre className="max-h-80 overflow-auto border-t border-slate-200 px-3 py-2.5 font-mono text-[11.5px] leading-relaxed whitespace-pre text-slate-800">{sql}</pre>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('animate-pulse rounded-lg bg-slate-200/70', className)} />;
}

export function formatCell(v: unknown): string {
  if (v == null) return '—';
  if (typeof v === 'number') return Number.isInteger(v) ? v.toLocaleString('en-US') : v.toLocaleString('en-US', { maximumFractionDigits: 4 });
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (Array.isArray(v)) return v.join(', ');
  if (typeof v === 'object') return JSON.stringify(v);
  const s = String(v);
  return /^-?\d+\.\d{5,}$/.test(s) ? Number(s).toLocaleString('en-US', { maximumFractionDigits: 4 }) : s;
}
