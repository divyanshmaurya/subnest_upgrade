import { useEffect, useState, type ReactNode } from 'react';
import { EMPTY_FILTER, type ListingFilter } from '../../shared/marketQuery';
import { SIGNAL_DEFS, SIGNAL_KEYS } from '../../shared/marketSignals';
import { ASSET_CLASSES, ASSET_LABEL } from '../../shared/marketTypes';
import type { MarketDataset } from '../../shared/marketDataset';
import { AREA_LABEL } from '../../shared/marketUnits';
import { cx } from '../components/ui';
import { CLASS_COLOR } from './MarketMap';
import { SIGNAL_SHORT } from './bits';

function Section({ title, children, count }: { title: string; children: ReactNode; count?: number }) {
  return (
    <details open className="group border-b border-slate-100 py-2.5 last:border-0">
      <summary className="flex cursor-pointer list-none items-center justify-between text-[11px] font-bold tracking-[0.08em] text-slate-500 uppercase">
        <span>
          {title}
          {count ? <span className="ml-1.5 rounded-full bg-ink-700 px-1.5 text-[10px] text-white">{count}</span> : null}
        </span>
        <svg viewBox="0 0 12 12" className="h-3 w-3 transition-transform group-open:rotate-180" aria-hidden="true">
          <path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </summary>
      <div className="mt-2">{children}</div>
    </details>
  );
}

/** A number box that commits on blur or Enter, so typing does not refilter on every key. */
function NumBox({ value, onChange, placeholder, scale = 1, label }: { value: number | null; onChange: (v: number | null) => void; placeholder: string; scale?: number; label: string }) {
  const shown = value == null ? '' : String(Math.round((value / scale) * 1000) / 1000);
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  const commit = () => {
    const t = text.replace(/[,\s$£%]/g, '');
    if (t === '') return onChange(null);
    const n = Number(t);
    if (Number.isFinite(n) && n >= 0) onChange(n * scale);
    else setText(shown);
  };
  return (
    <input
      inputMode="decimal"
      aria-label={label}
      value={text}
      placeholder={placeholder}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
      className="tnum h-8 w-full min-w-0 rounded-md bg-white px-2 text-[12.5px] text-slate-900 ring-1 ring-slate-300 outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-ink-500"
    />
  );
}

function Range({ label, lo, hi, onLo, onHi, scale, unit }: { label: string; lo: number | null; hi: number | null; onLo: (v: number | null) => void; onHi: (v: number | null) => void; scale?: number; unit?: string }) {
  return (
    <div className="mb-2 last:mb-0">
      <div className="mb-1 text-[12px] font-medium text-slate-700">
        {label} {unit && <span className="font-normal text-slate-500">({unit})</span>}
      </div>
      <div className="flex items-center gap-1.5">
        <NumBox value={lo} onChange={onLo} placeholder="Min" scale={scale} label={`${label} minimum`} />
        <span className="text-slate-400">–</span>
        <NumBox value={hi} onChange={onHi} placeholder="Max" scale={scale} label={`${label} maximum`} />
      </div>
    </div>
  );
}

function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-[12.5px] text-slate-700 hover:bg-slate-50">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="accent-ink-700" />
      {children}
    </label>
  );
}

function toggle<T>(xs: T[], x: T, on: boolean): T[] {
  return on ? [...new Set([...xs, x])] : xs.filter((y) => y !== x);
}

export function Filters({ ds, filter, onChange }: { ds: MarketDataset; filter: ListingFilter; onChange: (f: ListingFilter) => void }) {
  const set = (p: Partial<ListingFilter>) => onChange({ ...filter, ...p });
  const districts = [...new Set(ds.tables.submarkets.map((s) => s.district))];
  const subs = ds.tables.submarkets.filter((s) => !filter.districts.length || filter.districts.includes(s.district));
  const cur = ds.market.currency === 'USD' ? '$' : '£';
  const unit = AREA_LABEL[ds.market.areaUnit];
  const active = JSON.stringify({ ...filter, sort: 'fit', sortDir: 'desc' }) !== JSON.stringify(EMPTY_FILTER);

  return (
    <div className="text-[13px]">
      <div className="flex items-center justify-between pb-1">
        <h3 className="text-[13.5px] font-bold text-slate-900">Filters</h3>
        {active && (
          <button type="button" onClick={() => onChange({ ...EMPTY_FILTER, sort: filter.sort, sortDir: filter.sortDir })} className="text-[12px] font-semibold text-ink-700 hover:underline">
            Clear all
          </button>
        )}
      </div>

      <Section title="Shortlist">
        <Check checked={filter.inBuyBoxOnly} onChange={(v) => set({ inBuyBoxOnly: v })}>
          Only inside my buy box
        </Check>
        <div className="mt-1.5">
          <Range label="Fit score" lo={filter.minFit} hi={null} onLo={(v) => set({ minFit: v })} onHi={() => undefined} />
        </div>
      </Section>

      <Section title={ds.id === 'nyc' ? 'Borough' : 'District'} count={filter.districts.length}>
        <div className="grid grid-cols-1 gap-0.5">
          {districts.map((d) => (
            <Check key={d} checked={filter.districts.includes(d)} onChange={(v) => set({ districts: toggle(filter.districts, d, v), submarketIds: [] })}>
              {d}
            </Check>
          ))}
        </div>
      </Section>

      <Section title="Submarket" count={filter.submarketIds.length}>
        <select
          multiple
          aria-label="Submarkets"
          value={filter.submarketIds}
          onChange={(e) => set({ submarketIds: [...e.target.selectedOptions].map((o) => o.value) })}
          className="h-28 w-full rounded-md bg-white px-1 py-1 text-[12.5px] ring-1 ring-slate-300 outline-none focus:ring-2 focus:ring-ink-500"
        >
          {subs.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <p className="mt-1 text-[11px] text-slate-500">Ctrl/⌘-click to pick several.</p>
      </Section>

      <Section title="Asset class" count={filter.assetClasses.length}>
        <div className="grid grid-cols-1 gap-0.5">
          {ASSET_CLASSES.map((c) => (
            <Check key={c} checked={filter.assetClasses.includes(c)} onChange={(v) => set({ assetClasses: toggle(filter.assetClasses, c, v) })}>
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: CLASS_COLOR[c] }} aria-hidden="true" />
              {ASSET_LABEL[c]}
            </Check>
          ))}
        </div>
      </Section>

      <Section title="Pricing">
        <Range label="Asking price" unit={`${cur}M`} lo={filter.priceMin} hi={filter.priceMax} onLo={(v) => set({ priceMin: v })} onHi={(v) => set({ priceMax: v })} scale={1e6} />
        <Range label="Cap rate" unit="%" lo={filter.capMin} hi={filter.capMax} onLo={(v) => set({ capMin: v })} onHi={(v) => set({ capMax: v })} scale={0.01} />
        <Range label="Price per area" unit={`${cur}/${unit}`} lo={filter.ppaMin} hi={filter.ppaMax} onLo={(v) => set({ ppaMin: v })} onHi={(v) => set({ ppaMax: v })} />
      </Section>

      <Section title="Building">
        <Range label="Size" unit={unit} lo={filter.areaMin} hi={filter.areaMax} onLo={(v) => set({ areaMin: v })} onHi={(v) => set({ areaMax: v })} />
        <Range label="Occupancy" unit="%" lo={filter.occMin} hi={filter.occMax} onLo={(v) => set({ occMin: v })} onHi={(v) => set({ occMax: v })} scale={0.01} />
        <Range label="Year built" lo={filter.yearBuiltMin} hi={filter.yearBuiltMax} onLo={(v) => set({ yearBuiltMin: v })} onHi={(v) => set({ yearBuiltMax: v })} />
        <Range label="Days on market" lo={filter.domMin} hi={filter.domMax} onLo={(v) => set({ domMin: v })} onHi={(v) => set({ domMax: v })} />
      </Section>

      <Section title="Signals (all must fire)" count={filter.signals.length}>
        <div className="grid grid-cols-1 gap-0.5">
          {SIGNAL_KEYS.map((k) => (
            <label key={k} title={`${SIGNAL_DEFS[k].formula}. Threshold: ${SIGNAL_DEFS[k].threshold}.`} className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-[12.5px] text-slate-700 hover:bg-slate-50">
              <input type="checkbox" checked={filter.signals.includes(k)} onChange={(e) => set({ signals: toggle(filter.signals, k, e.target.checked) })} className="accent-ink-700" />
              {SIGNAL_SHORT[k]}
            </label>
          ))}
        </div>
      </Section>

      <Section title="Loan maturity">
        <div className="flex items-center gap-1.5">
          <input
            type="date"
            aria-label="Loan matures from"
            value={filter.loanMaturesFrom ?? ''}
            onChange={(e) => set({ loanMaturesFrom: e.target.value || null })}
            className={cx('h-8 w-full min-w-0 rounded-md bg-white px-1.5 text-[12px] ring-1 ring-slate-300')}
          />
          <span className="text-slate-400">–</span>
          <input
            type="date"
            aria-label="Loan matures by"
            value={filter.loanMaturesTo ?? ''}
            onChange={(e) => set({ loanMaturesTo: e.target.value || null })}
            className="h-8 w-full min-w-0 rounded-md bg-white px-1.5 text-[12px] ring-1 ring-slate-300"
          />
        </div>
      </Section>
    </div>
  );
}
