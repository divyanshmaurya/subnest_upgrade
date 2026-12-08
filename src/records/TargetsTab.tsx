import { useMemo, useState } from 'react';
import { ListExportButton } from './ListExportButton';
import type { ListColumn } from '../../shared/listExport';
import { PlainSearch, matches, useQueryFacts } from './PlainSearch';
import type { BuildingQuery } from '../../shared/buildingQuery';
import { screenConversion } from '../../shared/conversionScreen';
import type { Building, RecordAssetClass } from '../../shared/records/types';
import { DEFAULT_BUILDING_BUYBOX, DEFAULT_SIGNAL_POINTS, scoreTargets, SIGNALS, TOP_N, type BuildingBuyBox, type SignalWeights, type TargetRow } from '../../shared/targetSignals';
import { DEFAULT_TERMS, type DebtTerms } from '../../shared/marketDebt';
import { fmtDate, fmtInt } from '../../shared/format';
import { Badge, Button, Card, Note, cx } from '../components/ui';
import type { RecordsData } from './useRecordsData';
import { RecordsMap } from './RecordsMap';
import { usePref } from './prefs';
import { ASSET_TEXT, gsf } from './text';

const CLASS_OPTS: RecordAssetClass[] = ['office', 'mixed_use', 'retail', 'hotel', 'multifamily', 'industrial', 'other'];

export function normBuyBox(raw: unknown, f: BuildingBuyBox): BuildingBuyBox {
  if (!raw || typeof raw !== 'object') return f;
  const r = raw as Partial<BuildingBuyBox>;
  const n = (v: unknown, d: number | null) => (v === null ? null : typeof v === 'number' && Number.isFinite(v) ? v : d);
  return {
    assetClasses: Array.isArray(r.assetClasses) ? (r.assetClasses.filter((c) => CLASS_OPTS.includes(c)) as RecordAssetClass[]) : f.assetClasses,
    areas: Array.isArray(r.areas) ? r.areas.filter((a) => typeof a === 'string') : f.areas,
    minSf: n(r.minSf, f.minSf),
    maxSf: n(r.maxSf, f.maxSf),
    yearBuiltMin: n(r.yearBuiltMin, f.yearBuiltMin),
    yearBuiltMax: n(r.yearBuiltMax, f.yearBuiltMax),
  };
}

export function normWeights(raw: unknown, f: SignalWeights): SignalWeights {
  if (!raw || typeof raw !== 'object') return f;
  const out = { ...f };
  for (const k of Object.keys(f) as (keyof SignalWeights)[]) {
    const v = (raw as Record<string, unknown>)[k];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100) out[k] = v;
  }
  return out;
}

export function useTargets(data: RecordsData) {
  const [box, setBox] = usePref<BuildingBuyBox>('building-buy-box', DEFAULT_BUILDING_BUYBOX, normBuyBox);
  const [weights, setWeights] = usePref<SignalWeights>('signal-weights', DEFAULT_SIGNAL_POINTS, normWeights);
  const [terms] = usePref<DebtTerms>('debt-terms', DEFAULT_TERMS);
  const result = useMemo(
    () =>
      scoreTargets(
        {
          buildings: data.buildings,
          documents: data.documents,
          reports: data.reports,
          loans: data.loans,
          liens: data.liens,
          charges: data.charges,
          storefronts: data.storefronts,
          facades: data.facades,
          rates: data.rates,
          terms,
          now: new Date().toISOString(),
          loaded: data.loaded,
        },
        box,
        weights,
      ),
    [data, box, weights, terms],
  );
  return { box, setBox, weights, setWeights, result };
}

function BuyBoxPanel({ box, areas, onSave, onClose }: { box: BuildingBuyBox; areas: string[]; onSave: (b: BuildingBuyBox) => void; onClose: () => void }) {
  const [b, setB] = useState(box);
  const num = (s: string) => (s.trim() === '' ? null : Number(s.replace(/[^0-9.]/g, '')));
  return (
    <Card title="Buy box for buildings" subtitle="Saved for you and logged. Targets outside it are not scored." actions={<Button size="sm" variant="ghost" onClick={onClose}>Close</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <fieldset>
          <legend className="text-[12px] font-semibold text-slate-700">Asset classes</legend>
          <div className="mt-1 flex flex-wrap gap-1">
            {CLASS_OPTS.map((c) => {
              const on = b.assetClasses.includes(c);
              return (
                <button key={c} type="button" aria-pressed={on} onClick={() => setB({ ...b, assetClasses: on ? b.assetClasses.filter((x) => x !== c) : [...b.assetClasses, c] })} className={cx('rounded-full px-2.5 py-1 text-[12px] font-semibold ring-1', on ? 'bg-ink-800 text-white ring-ink-800' : 'bg-white text-slate-700 ring-slate-300')}>
                  {ASSET_TEXT({ assetClass: c, subtype: null })}
                </button>
              );
            })}
          </div>
          <p className="mt-1 text-[11.5px] text-slate-500">Office includes lofts.</p>
        </fieldset>
        <label className="text-[12px] font-semibold text-slate-700">
          Areas (none = all of Manhattan)
          <select multiple value={b.areas} onChange={(e) => setB({ ...b, areas: [...e.target.selectedOptions].map((o) => o.value) })} className="mt-1 h-24 w-full rounded-md bg-white px-1 text-[12.5px] ring-1 ring-slate-300">
            {areas.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-[12px] font-semibold text-slate-700">
            Gross SF from
            <input defaultValue={b.minSf ?? ''} onChange={(e) => setB({ ...b, minSf: num(e.target.value) })} className="mt-1 h-8 w-full rounded-md px-2 text-[12.5px] ring-1 ring-slate-300" inputMode="numeric" />
          </label>
          <label className="text-[12px] font-semibold text-slate-700">
            to
            <input defaultValue={b.maxSf ?? ''} onChange={(e) => setB({ ...b, maxSf: num(e.target.value) })} className="mt-1 h-8 w-full rounded-md px-2 text-[12.5px] ring-1 ring-slate-300" inputMode="numeric" />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-[12px] font-semibold text-slate-700">
            Built from (year)
            <input defaultValue={b.yearBuiltMin ?? ''} onChange={(e) => setB({ ...b, yearBuiltMin: num(e.target.value) })} className="mt-1 h-8 w-full rounded-md px-2 text-[12.5px] ring-1 ring-slate-300" inputMode="numeric" />
          </label>
          <label className="text-[12px] font-semibold text-slate-700">
            to
            <input defaultValue={b.yearBuiltMax ?? ''} onChange={(e) => setB({ ...b, yearBuiltMax: num(e.target.value) })} className="mt-1 h-8 w-full rounded-md px-2 text-[12.5px] ring-1 ring-slate-300" inputMode="numeric" />
          </label>
        </div>
      </div>
      <div className="mt-3 flex gap-2">
        <Button variant="primary" size="sm" onClick={() => onSave(b)}>
          Save buy box
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setB(DEFAULT_BUILDING_BUYBOX)}>
          Reset to default
        </Button>
      </div>
    </Card>
  );
}

function WeightsPanel({ weights, onSave, onClose }: { weights: SignalWeights; onSave: (w: SignalWeights) => void; onClose: () => void }) {
  const [w, setW] = useState(weights);
  return (
    <Card title="Signal points" subtitle="The score is the sum of the points of the signals that fired, capped at 100. Saved for you and logged." actions={<Button size="sm" variant="ghost" onClick={onClose}>Close</Button>}>
      <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
        {SIGNALS.map((s) => (
          <label key={s.key} className="flex items-center justify-between gap-3 text-[12.5px]">
            <span>
              <b className="text-slate-800">{s.label}</b>
              <span className="block text-[11.5px] text-slate-500">{s.threshold}</span>
            </span>
            <input type="number" min={0} max={100} value={w[s.key]} onChange={(e) => setW({ ...w, [s.key]: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} className="h-8 w-16 shrink-0 rounded-md px-2 text-right text-[12.5px] ring-1 ring-slate-300" aria-label={`${s.label} points`} />
          </label>
        ))}
      </div>
      <div className="mt-3 flex gap-2">
        <Button variant="primary" size="sm" onClick={() => onSave(w)}>
          Save points
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setW(DEFAULT_SIGNAL_POINTS)}>
          Reset to default
        </Button>
      </div>
    </Card>
  );
}

const TARGET_COLUMNS: ListColumn<TargetRow>[] = [
  { header: 'Address', value: (r) => r.address, width: 30 },
  { header: 'BBL', value: (r) => r.bbl, width: 12 },
  { header: 'Target score (0-100)', value: (r) => r.score, fmt: 'int' },
  { header: 'Class', value: (r) => ASSET_TEXT(r.building) },
  { header: 'Gross SF (city record)', value: (r) => r.building.grossSf || null, fmt: 'int' },
  { header: 'Year built', value: (r) => r.building.yearBuilt || null },
  { header: 'Submarket (approx.)', value: (r) => r.building.submarket },
  { header: 'Signals', value: (r) => r.signals.map((s) => `${s.label} +${s.points}`).join('; '), width: 50 },
  { header: 'Facts, sources and dates', value: (r) => r.signals.map((s) => `${s.detail} (${s.source}${s.date ? `, ${s.date}` : ''})`).join(' | '), width: 90 },
];

export function SignalList({ row }: { row: TargetRow }) {
  return (
    <ul className="space-y-1.5">
      {row.signals.map((s) => (
        <li key={s.key} className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-[12px] ring-1 ring-slate-200">
          <div className="flex justify-between gap-3">
            <b className="text-slate-900">{s.label}</b>
            <span className="tnum font-semibold text-ink-800">+{s.points}</span>
          </div>
          <div className="text-slate-700">{s.detail}</div>
          <div className="text-[11px] text-slate-500">
            {s.date ? `${fmtDate(s.date)} · ` : ''}
            {s.source} · test: {s.threshold}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function TargetsTab({ data, onOpen, selected, onAdd, inPipeline }: { data: RecordsData; onOpen: (bbl: string) => void; selected: string | null; onAdd: (b: Building) => void; inPipeline: Set<string> }) {
  const { box, setBox, weights, setWeights, result } = useTargets(data);
  const [panel, setPanel] = useState<'box' | 'weights' | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const areas = useMemo(() => [...new Set(data.buildings.map((b) => b.submarket).filter(Boolean) as string[])].sort(), [data.buildings]);
  const [pq, setPq] = useState<BuildingQuery | null>(null);
  const facts = useQueryFacts(data);
  const ranked = useMemo(
    () => (pq ? result.ranked.filter((r) => matches(facts(r.building, new Set(r.signals.map((s) => s.key)), pq.conversionEligible == null ? null : screenConversion(r.building).eligible), pq)) : result.ranked),
    [result.ranked, pq, facts],
  );
  const rows = showAll ? ranked.slice(0, 200) : ranked.slice(0, TOP_N);
  const points = useMemo(() => ranked.slice(0, 200).map((r) => ({ id: r.bbl, lat: r.building.lat, lng: r.building.lng, color: r.score >= 30 ? '#1b3e33' : r.score >= 15 ? '#5f957f' : '#b8d3c6', label: `${r.address} · score ${r.score}` })), [ranked]);
  const f = result.funnel;
  const boxText = `${box.assetClasses.map((c) => ASSET_TEXT({ assetClass: c, subtype: null })).join(', ') || 'All classes'} · ${box.areas.length ? box.areas.join(', ') : 'Manhattan'} · ${box.minSf ? fmtInt(box.minSf) : '0'}–${box.maxSf ? fmtInt(box.maxSf) : 'any'} gross SF${box.yearBuiltMin || box.yearBuiltMax ? ` · built ${box.yearBuiltMin ?? '…'}–${box.yearBuiltMax ?? '…'}` : ''}`;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          ['Buildings in the database', f.total],
          ['Inside the buy box', f.inBox],
          ['With at least one signal', f.withSignal],
          ['Top targets', f.top],
        ].map(([l, n], i) => (
          <div key={l as string} className={cx('rounded-xl px-3.5 py-3 ring-1', i === 3 ? 'bg-ink-900 text-white ring-ink-900' : 'bg-white ring-slate-200')}>
            <div className={cx('text-[11.5px] font-medium', i === 3 ? 'text-ink-200' : 'text-slate-500')}>{l}</div>
            <div className="tnum mt-0.5 text-[22px] font-bold">{fmtInt(n as number)}</div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white px-3 py-2 text-[12.5px] ring-1 ring-slate-200">
        <span className="text-slate-500">Buy box:</span>
        <span className="font-semibold text-slate-800">{boxText}</span>
        <span className="ml-auto flex gap-2">
          <Button size="sm" variant="secondary" onClick={() => setPanel(panel === 'box' ? null : 'box')} aria-expanded={panel === 'box'}>
            Edit buy box
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setPanel(panel === 'weights' ? null : 'weights')} aria-expanded={panel === 'weights'}>
            Signal points
          </Button>
        </span>
      </div>
      {panel === 'box' && (
        <BuyBoxPanel
          box={box}
          areas={areas}
          onClose={() => setPanel(null)}
          onSave={(b) => {
            setBox(b, JSON.stringify(b));
            setPanel(null);
          }}
        />
      )}
      {panel === 'weights' && (
        <WeightsPanel
          weights={weights}
          onClose={() => setPanel(null)}
          onSave={(w) => {
            setWeights(w, JSON.stringify(w));
            setPanel(null);
          }}
        />
      )}
      <PlainSearch
        submarkets={areas}
        query={pq}
        onQuery={setPq}
        where="Targets"
        examples={['Office over 200,000 SF with a loan coming due', 'Pre-war buildings under 70% occupied', 'Unsafe facade and unpaid city charges in Midtown']}
      />
      {pq && <p className="px-1 text-[12.5px] text-slate-600">{ranked.length.toLocaleString('en-US')} of {result.ranked.length.toLocaleString('en-US')} ranked targets match.</p>}
      {result.skipped.length > 0 && (
        <Note tone="warn">
          Left out because their source has not loaded: {result.skipped.map((s) => `${s.label} (${s.source})`).join('; ')}.
        </Note>
      )}

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <Card
          title={showAll ? `Top ${rows.length} targets` : `Top ${TOP_N} targets`}
          subtitle="Real buildings in your buy box ranked by the points of the public-record signals that fired. Every point is explained: open a row."
          actions={
            <span className="flex items-center gap-1">
              <ListExportButton list="Targets" columns={TARGET_COLUMNS} rows={rows} sources={['pluto', 'acris', 'benchmarking', 'sec', 'liens', 'charges', 'storefronts', 'facades', 'rates']} />
              <Button size="sm" variant="ghost" onClick={() => setShowAll((s) => !s)}>
                {showAll ? `Show top ${TOP_N}` : 'Show 200'}
              </Button>
            </span>
          }
          bodyClassName="px-0 py-0"
        >
          {rows.length === 0 ? (
            <p className="px-5 py-6 text-[13px] text-slate-600">No building in the buy box shows a signal. Widen the buy box, or check the Data page for sources that have not loaded.</p>
          ) : (
            <ol className="divide-y divide-slate-100">
              {rows.map((r, i) => (
                <li key={r.bbl} className={cx('px-4 py-2.5', selected === r.bbl && 'bg-ink-50/60')}>
                  <div className="flex items-start gap-3">
                    <span className="tnum w-6 shrink-0 pt-0.5 text-right text-[12px] text-slate-400">{i + 1}</span>
                    <span className="tnum grid h-9 w-10 shrink-0 place-items-center rounded-lg bg-ink-900 text-[14px] font-bold text-white" title="Target score, 0 to 100">
                      {r.score}
                    </span>
                    <div className="min-w-0 flex-1">
                      <button type="button" onClick={() => onOpen(r.bbl)} className="text-left text-[13.5px] font-semibold text-slate-900 hover:underline">
                        {r.address}
                      </button>
                      <div className="text-[11.5px] text-slate-500">
                        {ASSET_TEXT(r.building)} · {gsf(r.building.grossSf)} · built {r.building.yearBuilt ?? 'unknown'} · {r.building.submarket ?? 'Manhattan'}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {r.signals.map((s) => (
                          <Badge key={s.key} tone="neutral">
                            {s.label} +{s.points}
                          </Badge>
                        ))}
                      </div>
                      {expanded === r.bbl && (
                        <div className="mt-2">
                          <SignalList row={r} />
                        </div>
                      )}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <Button size="sm" variant="secondary" onClick={() => onAdd(r.building)} disabled={inPipeline.has(r.bbl)}>
                        {inPipeline.has(r.bbl) ? 'In pipeline ✓' : 'Add to pipeline'}
                      </Button>
                      <button type="button" className="text-[12px] font-semibold text-ink-700 hover:underline" onClick={() => setExpanded(expanded === r.bbl ? null : r.bbl)} aria-expanded={expanded === r.bbl}>
                        {expanded === r.bbl ? 'Hide points' : 'Why these points'}
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Card>
        <div className="space-y-3">
          <div className="h-[360px] xl:h-[520px]">
            <RecordsMap points={points} selectedId={selected} onSelect={onOpen} legend={[{ color: '#1b3e33', label: 'Score 30+' }, { color: '#5f957f', label: '15–29' }, { color: '#b8d3c6', label: 'Under 15' }]} />
          </div>
          <Card title="Limits">
            <ul className="list-disc space-y-1 pl-4 text-[12px] text-slate-600">
              {result.limits.map((l) => (
                <li key={l}>{l}</li>
              ))}
              <li>A signal is a dated public fact and the test it met, not a judgment about the owner.</li>
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
