import { useMemo, useState } from 'react';
import { ListExportButton } from './ListExportButton';
import type { ListColumn } from '../../shared/listExport';
import { PlainSearch, matches, useQueryFacts } from './PlainSearch';
import type { BuildingQuery } from '../../shared/buildingQuery';
import { screenConversion } from '../../shared/conversionScreen';
import type { Building, RecordedDocument, RecordedSale } from '../../shared/records/types';
import { fmtDate, fmtInt, fmtMoney, fmtMoneyShort } from '../../shared/format';
import { buildAddressIndex, searchBuildings } from '../../shared/addressMatch';
import { Button, Card, cx } from '../components/ui';
import type { RecordsData } from './useRecordsData';
import { RecordsMap } from './RecordsMap';
import { ASSET_TEXT, bblText, CLASS_COLORS, gsf, unknown } from './text';
import { useRecords } from './RecordsState';

export interface BuildingFilter {
  q: string;
  classes: string[];
  minSf: string;
  maxSf: string;
  minYear: string;
  maxYear: string;
  minFloors: string;
  zoning: string;
  maxFarUsed: string;
  maxOcc: string;
  saleMin: string;
  saleSince: string;
  mtgMin: string;
  mtgBefore: string;
}

export const EMPTY_BUILDING_FILTER: BuildingFilter = { q: '', classes: [], minSf: '', maxSf: '', minYear: '', maxYear: '', minFloors: '', zoning: '', maxFarUsed: '', maxOcc: '', saleMin: '', saleSince: '', mtgMin: '', mtgBefore: '' };

const CLASSES = ['office', 'mixed_use', 'retail', 'hotel', 'multifamily', 'industrial', 'other'] as const;

type SortKey = 'address' | 'grossSf' | 'yearBuilt' | 'floors' | 'occ' | 'sale' | 'mtg';

export interface BuildingRow {
  b: Building;
  occ: number | null;
  lastSale: RecordedDocument | null;
  lastMtg: RecordedDocument | null;
  farUsed: number | null;
}

export function lastDoc(docs: RecordedDocument[] | undefined, cls: RecordedDocument['docClass']): RecordedDocument | null {
  let best: RecordedDocument | null = null;
  for (const d of docs ?? []) if (d.docClass === cls && (!best || (d.recordedOn ?? '') > (best.recordedOn ?? ''))) best = d;
  return best;
}

export function farUsed(b: Building): number | null {
  const max = Math.max(b.residFar ?? 0, b.commFar ?? 0, b.facilFar ?? 0);
  return max > 0 && b.builtFar != null ? b.builtFar / max : null;
}

const num = (s: string) => (s.trim() === '' ? null : Number(s.replace(/[,$\s]/g, '')));

export function useBuildingRows(data: RecordsData): BuildingRow[] {
  return useMemo(
    () =>
      data.buildings.map((b) => {
        const docs = data.docsByBbl.get(b.bbl);
        return { b, occ: data.reportsByBbl.get(b.bbl)?.[0]?.occupancy ?? null, lastSale: lastDoc(docs, 'deed'), lastMtg: lastDoc(docs, 'mortgage'), farUsed: farUsed(b) };
      }),
    [data],
  );
}

export function filterBuildings(rows: BuildingRow[], f: BuildingFilter, hits: Set<string> | null): BuildingRow[] {
  const minSf = num(f.minSf),
    maxSf = num(f.maxSf),
    minY = num(f.minYear),
    maxY = num(f.maxYear),
    minFl = num(f.minFloors),
    far = num(f.maxFarUsed),
    occ = num(f.maxOcc),
    saleMin = num(f.saleMin),
    saleSince = num(f.saleSince),
    mtgMin = num(f.mtgMin),
    mtgBefore = num(f.mtgBefore);
  const zoning = f.zoning.trim().toUpperCase();
  return rows.filter((r) => {
    const b = r.b;
    if (hits && !hits.has(b.bbl)) return false;
    if (f.classes.length && !f.classes.includes(b.assetClass)) return false;
    if (minSf != null && (b.grossSf ?? 0) < minSf) return false;
    if (maxSf != null && (b.grossSf ?? Infinity) > maxSf) return false;
    if (minY != null && (b.yearBuilt == null || b.yearBuilt < minY)) return false;
    if (maxY != null && (b.yearBuilt == null || b.yearBuilt > maxY)) return false;
    if (minFl != null && (b.floors == null || b.floors < minFl)) return false;
    if (zoning && !(b.zoning ?? '').toUpperCase().startsWith(zoning)) return false;
    if (far != null && (r.farUsed == null || r.farUsed * 100 > far)) return false;
    if (occ != null && (r.occ == null || r.occ > occ)) return false;
    if (saleMin != null && (!r.lastSale || (r.lastSale.amount ?? 0) < saleMin)) return false;
    if (saleSince != null && (!r.lastSale || Number((r.lastSale.recordedOn ?? '').slice(0, 4)) < saleSince)) return false;
    if (mtgMin != null && (!r.lastMtg || (r.lastMtg.amount ?? 0) < mtgMin)) return false;
    if (mtgBefore != null && (!r.lastMtg || Number((r.lastMtg.recordedOn ?? '').slice(0, 4)) > mtgBefore)) return false;
    return true;
  });
}

function Input({ label, value, onChange, placeholder, w = 'w-full' }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; w?: string }) {
  return (
    <label className={cx('block text-[11.5px] font-medium text-slate-600', w)}>
      {label}
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} inputMode="numeric" className="mt-0.5 h-8 w-full rounded-md bg-white px-2 text-[12.5px] text-slate-900 ring-1 ring-slate-300 focus:ring-2 focus:ring-ink-500 focus:outline-none" />
    </label>
  );
}

function Pair({ label, a, b, onA, onB, pa, pb }: { label: string; a: string; b: string; onA: (v: string) => void; onB: (v: string) => void; pa: string; pb: string }) {
  return (
    <fieldset>
      <legend className="text-[11.5px] font-medium text-slate-600">{label}</legend>
      <div className="mt-0.5 grid grid-cols-2 gap-1.5">
        <input aria-label={`${label} from`} value={a} onChange={(e) => onA(e.target.value)} placeholder={pa} inputMode="numeric" className="h-8 rounded-md bg-white px-2 text-[12.5px] ring-1 ring-slate-300 focus:ring-2 focus:ring-ink-500 focus:outline-none" />
        <input aria-label={`${label} to`} value={b} onChange={(e) => onB(e.target.value)} placeholder={pb} inputMode="numeric" className="h-8 rounded-md bg-white px-2 text-[12.5px] ring-1 ring-slate-300 focus:ring-2 focus:ring-ink-500 focus:outline-none" />
      </div>
    </fieldset>
  );
}

const BUILDING_COLUMNS: ListColumn<BuildingRow>[] = [
  { header: 'Address', value: (r) => r.b.address, width: 30 },
  { header: 'BBL', value: (r) => r.b.bbl, width: 12 },
  { header: 'Owner as recorded', value: (r) => r.b.owner, width: 30 },
  { header: 'Class', value: (r) => ASSET_TEXT(r.b) },
  { header: 'Gross SF (city record)', value: (r) => r.b.grossSf || null, fmt: 'int' },
  { header: 'Year built', value: (r) => r.b.yearBuilt || null },
  { header: 'Floors', value: (r) => r.b.floors || null },
  { header: 'Occupancy % (self-reported)', value: (r) => r.occ },
  { header: 'Last recorded sale', value: (r) => r.lastSale?.amount || null, fmt: 'money' },
  { header: 'Sale recorded on', value: (r) => r.lastSale?.recordedOn ?? r.lastSale?.documentDate },
  { header: 'Last recorded mortgage', value: (r) => r.lastMtg?.amount || null, fmt: 'money' },
  { header: 'Mortgage recorded on', value: (r) => r.lastMtg?.recordedOn ?? r.lastMtg?.documentDate },
];

export function SnapshotNote() {
  const r = useRecords();
  const s = r.source('acris');
  return <p className="text-[11.5px] leading-snug text-slate-500">Sale and mortgage filters read the snapshot: {s?.thresholds ?? 'large documents from recent years only'}. "No sale in the snapshot" does not mean "never sold".</p>;
}

export function BuildingsTab({ data, onOpen, selected }: { data: RecordsData; onOpen: (bbl: string) => void; selected: string | null }) {
  const [f, setF] = useState<BuildingFilter>(EMPTY_BUILDING_FILTER);
  const [view, setView] = useState<'buildings' | 'sales'>('buildings');
  const [sort, setSort] = useState<{ k: SortKey; dir: 1 | -1 }>({ k: 'grossSf', dir: -1 });
  const [shown, setShown] = useState(100);
  const [showFilters, setShowFilters] = useState(false);
  const rows = useBuildingRows(data);
  const idx = useMemo(() => buildAddressIndex(data.buildings), [data.buildings]);
  const hits = useMemo(() => {
    const q = f.q.trim();
    if (!q) return null;
    const out = new Set<string>();
    const digits = q.replace(/[^0-9]/g, '');
    if (/^\d[-\s]?\d{1,5}[-\s]\d{1,4}$/.test(q) || (digits.length === 10 && /^\d+$/.test(q))) {
      const parts = q.split(/[-\s]/);
      const bbl = parts.length === 3 ? `${parts[0]}${parts[1].padStart(5, '0')}${parts[2].padStart(4, '0')}` : digits;
      out.add(bbl);
    }
    for (const h of searchBuildings(idx, q, 200)) out.add(h.bbl);
    const up = q.toUpperCase();
    if (up.length >= 3) for (const b of data.buildings) if (b.owner?.toUpperCase().includes(up)) out.add(b.bbl);
    return out;
  }, [f.q, idx, data.buildings]);
  const [pq, setPq] = useState<BuildingQuery | null>(null);
  const facts = useQueryFacts(data);
  const areas = useMemo(() => [...new Set(data.buildings.map((b) => b.submarket).filter(Boolean) as string[])].sort(), [data.buildings]);
  const filtered = useMemo(
    () => filterBuildings(rows, f, hits).filter((r) => matches(facts(r.b, null, pq?.conversionEligible == null ? null : r.b.assetClass === 'office' && screenConversion(r.b).eligible), pq)),
    [rows, f, hits, pq, facts],
  );
  const sorted = useMemo(() => {
    const val = (r: BuildingRow): number | string => {
      switch (sort.k) {
        case 'address':
          return r.b.address;
        case 'grossSf':
          return r.b.grossSf ?? -1;
        case 'yearBuilt':
          return r.b.yearBuilt ?? -1;
        case 'floors':
          return r.b.floors ?? -1;
        case 'occ':
          return r.occ ?? -1;
        case 'sale':
          return r.lastSale?.amount ?? -1;
        case 'mtg':
          return r.lastMtg?.amount ?? -1;
      }
    };
    return [...filtered].sort((a, b) => {
      const x = val(a),
        y = val(b);
      return (typeof x === 'string' ? x.localeCompare(y as string) : x - (y as number)) * sort.dir;
    });
  }, [filtered, sort]);
  const points = useMemo(() => filtered.map((r) => ({ id: r.b.bbl, lat: r.b.lat, lng: r.b.lng, color: CLASS_COLORS[r.b.assetClass] ?? '#888', label: `${r.b.address} · ${gsf(r.b.grossSf)}` })), [filtered]);
  const set = (k: keyof BuildingFilter) => (v: string) => {
    setF((x) => ({ ...x, [k]: v }));
    setShown(100);
  };
  const th = (k: SortKey, label: string, right = true) => (
    <th scope="col" className={cx('px-2 py-2 font-medium', right && 'text-right')} aria-sort={sort.k === k ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="hover:text-slate-900" onClick={() => setSort((s) => ({ k, dir: s.k === k && s.dir === -1 ? 1 : -1 }))}>
        {label}
        {sort.k === k ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}
      </button>
    </th>
  );

  return (
    <div className="space-y-3">
      <PlainSearch
        submarkets={areas}
        query={pq}
        onQuery={setPq}
        where="Buildings"
        examples={['Offices over 300,000 SF built before 1960', 'Sold since 2021 in Midtown', 'Under 75% occupied with 20+ floors']}
      />
      <div className="flex flex-wrap items-end gap-2 rounded-xl bg-white px-3 py-2.5 ring-1 ring-slate-200">
        <label className="min-w-[220px] flex-1 text-[11.5px] font-medium text-slate-600">
          Search address, owner name or BBL
          <input
            type="search"
            value={f.q}
            onChange={(e) => set('q')(e.target.value)}
            placeholder="529 Fifth Avenue · 1-1277-1"
            className="mt-0.5 h-9 w-full rounded-md bg-white px-2.5 text-[13.5px] ring-1 ring-slate-300 focus:ring-2 focus:ring-ink-500 focus:outline-none"
          />
        </label>
        <div className="inline-flex rounded-lg bg-slate-100 p-0.5" role="radiogroup" aria-label="View">
          {(['buildings', 'sales'] as const).map((v) => (
            <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => setView(v)} className={cx('rounded-md px-2.5 py-1.5 text-[12.5px] font-semibold', view === v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600')}>
              {v === 'buildings' ? 'Buildings' : 'Recorded sales'}
            </button>
          ))}
        </div>
        <Button size="sm" variant="secondary" className="lg:hidden" onClick={() => setShowFilters((s) => !s)} aria-expanded={showFilters}>
          {showFilters ? 'Hide filters' : 'Filters'}
        </Button>
      </div>

      {view === 'sales' ? (
        <SalesView data={data} onOpen={onOpen} />
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-[240px_minmax(0,1fr)]">
          <aside className={cx('space-y-2.5 rounded-xl bg-white px-3.5 py-3 ring-1 ring-slate-200 lg:block', showFilters ? 'block' : 'hidden')} aria-label="Building filters">
            <fieldset>
              <legend className="text-[11.5px] font-medium text-slate-600">Asset class</legend>
              <div className="mt-1 flex flex-wrap gap-1">
                {CLASSES.map((c) => {
                  const on = f.classes.includes(c);
                  return (
                    <button key={c} type="button" aria-pressed={on} onClick={() => setF((x) => ({ ...x, classes: on ? x.classes.filter((y) => y !== c) : [...x.classes, c] }))} className={cx('rounded-full px-2 py-0.5 text-[11.5px] font-semibold ring-1', on ? 'bg-ink-800 text-white ring-ink-800' : 'bg-white text-slate-700 ring-slate-300')}>
                      {ASSET_TEXT({ assetClass: c, subtype: null })}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <Pair label="Gross SF (city record)" a={f.minSf} b={f.maxSf} onA={set('minSf')} onB={set('maxSf')} pa="50,000" pb="800,000" />
            <Pair label="Year built" a={f.minYear} b={f.maxYear} onA={set('minYear')} onB={set('maxYear')} pa="1900" pb="1990" />
            <div className="grid grid-cols-2 gap-1.5">
              <Input label="Floors, at least" value={f.minFloors} onChange={set('minFloors')} placeholder="8" />
              <Input label="Zoning starts with" value={f.zoning} onChange={set('zoning')} placeholder="C6" />
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <Input label="Allowed FAR used ≤ %" value={f.maxFarUsed} onChange={set('maxFarUsed')} placeholder="70" />
              <Input label="Occupancy ≤ %" value={f.maxOcc} onChange={set('maxOcc')} placeholder="75" />
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <Input label="Last sale ≥ $" value={f.saleMin} onChange={set('saleMin')} placeholder="50000000" />
              <Input label="Sold in or after" value={f.saleSince} onChange={set('saleSince')} placeholder="2021" />
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <Input label="Last mortgage ≥ $" value={f.mtgMin} onChange={set('mtgMin')} placeholder="25000000" />
              <Input label="Mortgage in or before" value={f.mtgBefore} onChange={set('mtgBefore')} placeholder="2019" />
            </div>
            <SnapshotNote />
            <Button size="sm" variant="ghost" onClick={() => setF(EMPTY_BUILDING_FILTER)}>
              Clear filters
            </Button>
          </aside>
          <div className="min-w-0 space-y-3">
            <div className="h-[300px] sm:h-[380px]">
              <RecordsMap points={points} selectedId={selected} onSelect={onOpen} legend={CLASSES.slice(0, 4).map((c) => ({ color: CLASS_COLORS[c], label: ASSET_TEXT({ assetClass: c, subtype: null }) }))} />
            </div>
            <Card
              title={`${fmtInt(filtered.length)} of ${fmtInt(rows.length)} buildings`}
              actions={<ListExportButton list="Buildings" columns={BUILDING_COLUMNS} rows={sorted.slice(0, shown)} sources={['pluto', 'acris', 'benchmarking']} />}
              subtitle="Manhattan lots of 20,000 gross SF or more, as recorded by the city. Click a row for the building's public record."
              bodyClassName="px-0 py-0"
            >
              {sorted.length === 0 ? (
                <p className="px-5 py-6 text-[13px] text-slate-600">No buildings match these filters. Clear a filter or widen a range.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-[12.5px]">
                    <thead className="bg-slate-50 text-left text-[11px] text-slate-500 uppercase">
                      <tr>
                        {th('address', 'Address', false)}
                        <th scope="col" className="px-2 py-2 font-medium">Class</th>
                        {th('grossSf', 'Gross SF')}
                        {th('yearBuilt', 'Built')}
                        {th('floors', 'Floors')}
                        {th('occ', 'Occ. (reported)')}
                        {th('sale', 'Last recorded sale')}
                        {th('mtg', 'Last recorded mortgage')}
                      </tr>
                    </thead>
                    <tbody className="tnum">
                      {sorted.slice(0, shown).map((r) => (
                        <tr key={r.b.bbl} className={cx('cursor-pointer border-t border-slate-100 hover:bg-ink-50/40', selected === r.b.bbl && 'bg-ink-50')} onClick={() => onOpen(r.b.bbl)}>
                          <td className="px-2 py-1.5">
                            <button type="button" className="text-left font-semibold text-slate-900 hover:underline" onClick={(e) => (e.stopPropagation(), onOpen(r.b.bbl))}>
                              {r.b.address}
                            </button>
                            <div className="text-[11px] text-slate-500">
                              {bblText(r.b.bbl)} · {r.b.owner ?? unknown}
                            </div>
                          </td>
                          <td className="px-2 py-1.5 text-slate-700">{ASSET_TEXT(r.b)}</td>
                          <td className="px-2 py-1.5 text-right">{r.b.grossSf ? fmtInt(r.b.grossSf) : unknown}</td>
                          <td className="px-2 py-1.5 text-right">{r.b.yearBuilt ?? unknown}</td>
                          <td className="px-2 py-1.5 text-right">{r.b.floors ?? unknown}</td>
                          <td className="px-2 py-1.5 text-right">{r.occ != null ? `${r.occ}%` : '—'}</td>
                          <td className="px-2 py-1.5 text-right">{r.lastSale ? `${fmtMoneyShort(r.lastSale.amount)} · ${(r.lastSale.recordedOn ?? '').slice(0, 4)}` : '—'}</td>
                          <td className="px-2 py-1.5 text-right">{r.lastMtg ? `${fmtMoneyShort(r.lastMtg.amount)} · ${(r.lastMtg.recordedOn ?? '').slice(0, 4)}` : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {sorted.length > shown && (
                    <div className="border-t border-slate-100 px-4 py-2">
                      <Button size="sm" variant="ghost" onClick={() => setShown((n) => n + 200)}>
                        Show more ({fmtInt(sorted.length - shown)} left)
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

export interface CompSale {
  bbl: string;
  address: string;
  date: string;
  price: number;
  grossSf: number | null;
  assetClass: string | null;
  source: 'ACRIS deed' | 'Annualized sales';
  ref: string | null;
}

/** Recorded sales: ACRIS deeds in the snapshot plus the city's annualized sales (deduplicated). */
export function compSales(data: RecordsData): CompSale[] {
  const out: CompSale[] = [];
  for (const d of data.documents) {
    if (d.docClass !== 'deed' || !d.amount) continue;
    const b = data.byBbl.get(d.bbl);
    out.push({ bbl: d.bbl, address: b?.address ?? bblText(d.bbl), date: d.recordedOn ?? d.documentDate ?? '', price: d.amount, grossSf: b?.grossSf ?? null, assetClass: b?.assetClass ?? null, source: 'ACRIS deed', ref: d.id });
  }
  for (const s of data.sales as RecordedSale[]) {
    if (s.acrisMatch) continue;
    const b = data.byBbl.get(s.bbl);
    out.push({ bbl: s.bbl, address: b?.address ?? s.address, date: s.date, price: s.price, grossSf: s.grossSf ?? b?.grossSf ?? null, assetClass: b?.assetClass ?? null, source: 'Annualized sales', ref: null });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

function SalesView({ data, onOpen }: { data: RecordsData; onOpen: (bbl: string) => void }) {
  const all = useMemo(() => compSales(data), [data]);
  const [cls, setCls] = useState<string>('');
  const [minSf, setMinSf] = useState('');
  const [sub, setSub] = useState('');
  const [shown, setShown] = useState(100);
  const subs = useMemo(() => [...new Set(data.buildings.map((b) => b.submarket).filter(Boolean) as string[])].sort(), [data.buildings]);
  const rows = all.filter((s) => (!cls || s.assetClass === cls) && (!minSf || (s.grossSf ?? 0) >= Number(minSf)) && (!sub || data.byBbl.get(s.bbl)?.submarket === sub));
  return (
    <Card
      title={`${fmtInt(rows.length)} recorded sales`}
      subtitle="Deeds in the ACRIS snapshot and the city's annualized sales file. Price per SF uses gross SF from the city record, not rentable area."
      actions={
        <div className="flex flex-wrap gap-1.5">
          <select aria-label="Asset class" value={cls} onChange={(e) => setCls(e.target.value)} className="h-8 rounded-md bg-white px-1.5 text-[12px] ring-1 ring-slate-300">
            <option value="">All classes</option>
            {CLASSES.map((c) => (
              <option key={c} value={c}>
                {ASSET_TEXT({ assetClass: c, subtype: null })}
              </option>
            ))}
          </select>
          <select aria-label="Area" value={sub} onChange={(e) => setSub(e.target.value)} className="h-8 rounded-md bg-white px-1.5 text-[12px] ring-1 ring-slate-300">
            <option value="">All areas</option>
            {subs.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <input aria-label="Minimum gross SF" value={minSf} onChange={(e) => setMinSf(e.target.value.replace(/[^0-9]/g, ''))} placeholder="Min gross SF" className="h-8 w-28 rounded-md bg-white px-2 text-[12px] ring-1 ring-slate-300" />
        </div>
      }
      bodyClassName="px-0 py-0"
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[680px] text-[12.5px]">
          <thead className="bg-slate-50 text-left text-[11px] text-slate-500 uppercase">
            <tr>
              <th className="px-3 py-2 font-medium">Recorded</th>
              <th className="px-3 py-2 font-medium">Address</th>
              <th className="px-3 py-2 text-right font-medium">Price</th>
              <th className="px-3 py-2 text-right font-medium">Gross SF</th>
              <th className="px-3 py-2 text-right font-medium">$ / gross SF</th>
              <th className="px-3 py-2 font-medium">Source</th>
            </tr>
          </thead>
          <tbody className="tnum">
            {rows.slice(0, shown).map((s, i) => (
              <tr key={`${s.bbl}-${s.date}-${i}`} className="cursor-pointer border-t border-slate-100 hover:bg-ink-50/40" onClick={() => onOpen(s.bbl)}>
                <td className="px-3 py-1.5">{fmtDate(s.date)}</td>
                <td className="px-3 py-1.5 font-semibold text-slate-900">{s.address}</td>
                <td className="px-3 py-1.5 text-right">{fmtMoneyShort(s.price)}</td>
                <td className="px-3 py-1.5 text-right">{s.grossSf ? fmtInt(s.grossSf) : unknown}</td>
                <td className="px-3 py-1.5 text-right">{s.grossSf ? fmtMoney(Math.round(s.price / s.grossSf)) : '—'}</td>
                <td className="px-3 py-1.5 text-slate-600">{s.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="px-5 py-6 text-[13px] text-slate-600">No recorded sales match. Clear a filter.</p>}
        {rows.length > shown && (
          <div className="border-t border-slate-100 px-4 py-2">
            <Button size="sm" variant="ghost" onClick={() => setShown((n) => n + 200)}>
              Show more
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}
