import { useEffect, useMemo, useRef, useState } from 'react';
import { ListExportButton } from './ListExportButton';
import type { ListColumn } from '../../shared/listExport';
import { PlainSearch, matches, useQueryFacts } from './PlainSearch';
import type { BuildingQuery } from '../../shared/buildingQuery';
import type { Building } from '../../shared/records/types';
import { DEFAULT_CONVERSION_WEIGHTS, screenConversion, type ConversionScreen, type ConversionWeights } from '../../shared/conversionScreen';
import { CONVERSION_INPUT_META, conversionInputs, conversionSensitivity, underwriteConversion, type ConversionUnderwriteInputs } from '../../shared/conversionUnderwrite';
import { RULES_AS_OF, SCREENING_RULE_LABEL, ALL_RULES, m467Benefit } from '../../shared/conversionRules';
import { checkNumbersGrounded } from '../../shared/grounding';
import { fmtDate, fmtInt, fmtMoney, fmtMoneyShort } from '../../shared/format';
import { Badge, Button, Card, Note, cx } from '../components/ui';
import type { RecordsData } from './useRecordsData';
import { RecordsMap } from './RecordsMap';
import { usePref } from './prefs';
import { ASSET_TEXT, gsf } from './text';

export interface ConvRow {
  b: Building;
  s: ConversionScreen;
  occ: number | null;
  filed: { status: string; homes: number | null; source: string } | null;
}

function normWeights(raw: unknown, f: ConversionWeights): ConversionWeights {
  if (!raw || typeof raw !== 'object') return f;
  const out = { ...f };
  for (const k of Object.keys(f) as (keyof ConversionWeights)[]) {
    const v = (raw as Record<string, unknown>)[k];
    if (typeof v === 'number' && v >= 0 && v <= 100) out[k] = v;
  }
  return out;
}

const CONVERSION_COLUMNS: ListColumn<ConvRow>[] = [
  { header: 'Physical score (0-100)', value: (r) => r.s.score, fmt: 'int' },
  { header: 'Address', value: (r) => r.b.address, width: 30 },
  { header: 'BBL', value: (r) => r.b.bbl, width: 12 },
  { header: 'Class', value: (r) => ASSET_TEXT(r.b) },
  { header: 'Zoning', value: (r) => r.b.zoning },
  { header: 'Gross SF (city record)', value: (r) => r.b.grossSf || null, fmt: 'int' },
  { header: 'Year built', value: (r) => r.b.yearBuilt || null },
  { header: '467-m area', value: (r) => (r.s.south96 ? SOUTH_TEXT[r.s.south96] : null) },
  { header: 'Occupancy % (self-reported)', value: (r) => r.occ },
  { header: 'Already filed', value: (r) => (r.filed ? `${r.filed.status}${r.filed.homes ? `, ${r.filed.homes} homes` : ''} (${r.filed.source})` : 'No filing on record'), width: 30 },
  { header: 'Flags', value: (r) => [...r.s.flags, ...r.s.unknowns].join(' ') || 'None', width: 50 },
];

export function useConversionRows(data: RecordsData, weights: ConversionWeights): ConvRow[] {
  return useMemo(() => {
    const out: ConvRow[] = [];
    for (const b of data.buildings) {
      const s = screenConversion(b, weights);
      if (!s.eligible) continue;
      const h = data.housingByBbl.get(b.bbl)?.[0];
      const f = data.filingsByBbl.get(b.bbl)?.find((x) => x.conversion);
      out.push({
        b,
        s,
        occ: data.reportsByBbl.get(b.bbl)?.[0]?.occupancy ?? null,
        filed: h ? { status: h.status, homes: h.unitsProposed, source: 'Housing Database' } : f ? { status: f.status ?? 'Filed', homes: null, source: 'Job filing' } : null,
      });
    }
    return out.sort((a, b) => b.s.score - a.s.score);
  }, [data, weights]);
}

const SOUTH_TEXT = { south: 'South of 96th St', north: 'North of 96th St', boundary: 'Boundary. Check.' } as const;

export function ConversionsTab({ data, onOpen, selected, onUnderwrite }: { data: RecordsData; onOpen: (bbl: string) => void; selected: string | null; onUnderwrite: (b: Building) => void }) {
  const [weights, setWeights] = usePref<ConversionWeights>('conversion-weights', DEFAULT_CONVERSION_WEIGHTS, normWeights);
  const [editW, setEditW] = useState(false);
  const [view, setView] = useState<'ranked' | 'filed'>('ranked');
  const [minScore, setMinScore] = useState('');
  const [minSf, setMinSf] = useState('');
  const [south, setSouth] = useState(false);
  const [hideFiled, setHideFiled] = useState(false);
  const [maxOcc, setMaxOcc] = useState('');
  const [zoning, setZoning] = useState('');
  const [area, setArea] = useState('');
  const [shown, setShown] = useState(50);
  const all = useConversionRows(data, weights);
  const areas = useMemo(() => [...new Set(data.buildings.map((b) => b.submarket).filter(Boolean) as string[])].sort(), [data.buildings]);
  const [pq, setPq] = useState<BuildingQuery | null>(null);
  const facts = useQueryFacts(data);
  const rows = all.filter(
    (r) =>
      matches(facts(r.b, null, true), pq) &&
      (!minScore || r.s.score >= Number(minScore)) &&
      (!minSf || (r.b.grossSf ?? 0) >= Number(minSf)) &&
      (!south || r.s.south96 === 'south') &&
      (!hideFiled || !r.filed) &&
      (!maxOcc || (r.occ != null && r.occ <= Number(maxOcc))) &&
      (!zoning || (r.b.zoning ?? '').toUpperCase().startsWith(zoning.toUpperCase())) &&
      (!area || r.b.submarket === area),
  );
  const points = useMemo(() => rows.map((r) => ({ id: r.b.bbl, lat: r.b.lat, lng: r.b.lng, color: r.filed ? '#d18e12' : r.s.score >= 70 ? '#1b3e33' : '#8bb5a2', label: `${r.b.address} · score ${r.s.score}${r.filed ? ' · already filed' : ''}` })), [rows]);
  const inp = 'h-8 rounded-md bg-white px-2 text-[12px] ring-1 ring-slate-300';

  return (
    <div className="space-y-3">
      <PlainSearch
        submarkets={areas}
        query={pq}
        onQuery={setPq}
        where="Conversions"
        examples={['Over 150,000 SF built before 1970', 'Under 60% occupied in Midtown South', 'Last mortgage before 2016']}
      />
      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white px-3 py-2 ring-1 ring-slate-200">
        <div className="inline-flex rounded-lg bg-slate-100 p-0.5" role="radiogroup" aria-label="View">
          {(['ranked', 'filed'] as const).map((v) => (
            <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => setView(v)} className={cx('rounded-md px-2.5 py-1.5 text-[12.5px] font-semibold', view === v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600')}>
              {v === 'ranked' ? 'Eligible buildings' : 'Conversions filed since 2015'}
            </button>
          ))}
        </div>
        <span className="text-[11.5px] text-slate-500">
          {SCREENING_RULE_LABEL} Rules as of {fmtDate(RULES_AS_OF)}.
        </span>
        <Button size="sm" variant="secondary" className="ml-auto" onClick={() => setEditW((v) => !v)} aria-expanded={editW}>
          Screening assumptions
        </Button>
      </div>
      {editW && <WeightsEditor weights={weights} onSave={(w) => (setWeights(w, JSON.stringify(w)), setEditW(false))} />}

      {view === 'filed' ? (
        <FiledView data={data} onOpen={onOpen} />
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-2 rounded-xl bg-white px-3 py-2 ring-1 ring-slate-200">
            <input aria-label="Minimum score" placeholder="Min score" value={minScore} onChange={(e) => setMinScore(e.target.value.replace(/\D/g, ''))} className={cx(inp, 'w-24')} />
            <input aria-label="Minimum gross SF" placeholder="Min gross SF" value={minSf} onChange={(e) => setMinSf(e.target.value.replace(/\D/g, ''))} className={cx(inp, 'w-28')} />
            <input aria-label="Maximum reported occupancy %" placeholder="Occ. ≤ %" value={maxOcc} onChange={(e) => setMaxOcc(e.target.value.replace(/\D/g, ''))} className={cx(inp, 'w-24')} />
            <input aria-label="Zoning starts with" placeholder="Zoning" value={zoning} onChange={(e) => setZoning(e.target.value)} className={cx(inp, 'w-20')} />
            <select aria-label="Area" value={area} onChange={(e) => setArea(e.target.value)} className={inp}>
              <option value="">All areas</option>
              {areas.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
            <label className="flex items-center gap-1.5 text-[12px] text-slate-700">
              <input type="checkbox" checked={south} onChange={(e) => setSouth(e.target.checked)} /> South of 96th St
            </label>
            <label className="flex items-center gap-1.5 text-[12px] text-slate-700">
              <input type="checkbox" checked={hideFiled} onChange={(e) => setHideFiled(e.target.checked)} /> Hide already filed
            </label>
          </div>
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            <Card
              actions={<ListExportButton list="Conversions" columns={CONVERSION_COLUMNS} rows={rows.slice(0, shown)} sources={['pluto', 'benchmarking', 'housing', 'filings']} />}
              title={`${fmtInt(rows.length)} eligible buildings`} subtitle="Built 1990 or earlier, 10% or less residential today, in a district that permits housing. Ranked by the physical score from city-record fields." bodyClassName="px-0 py-0">
              {rows.length === 0 ? (
                <p className="px-5 py-6 text-[13px] text-slate-600">No eligible building matches these filters.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-[12.5px]">
                    <thead className="bg-slate-50 text-left text-[11px] text-slate-500 uppercase">
                      <tr>
                        <th className="px-3 py-2 font-medium">Score</th>
                        <th className="px-3 py-2 font-medium">Building</th>
                        <th className="px-3 py-2 text-right font-medium">Gross SF</th>
                        <th className="px-3 py-2 text-right font-medium">Built</th>
                        <th className="px-3 py-2 font-medium">467-m area</th>
                        <th className="px-3 py-2 font-medium" />
                      </tr>
                    </thead>
                    <tbody className="tnum">
                      {rows.slice(0, shown).map((r) => (
                        <tr key={r.b.bbl} className={cx('border-t border-slate-100', selected === r.b.bbl && 'bg-ink-50/60')}>
                          <td className="px-3 py-1.5 font-bold text-slate-900">{r.s.score}</td>
                          <td className="px-3 py-1.5">
                            <button type="button" className="text-left font-semibold text-slate-900 hover:underline" onClick={() => onOpen(r.b.bbl)}>
                              {r.b.address}
                            </button>
                            <div className="text-[11px] text-slate-500">
                              {ASSET_TEXT(r.b)} · {r.b.zoning} {r.occ != null ? `· occ. ${r.occ}% reported` : ''}
                              {r.s.unknowns.length || r.s.flags.length ? ' · flagged' : ''}
                            </div>
                            {r.filed && (
                              <Badge tone="warn" className="mt-0.5">
                                Already filed: {r.filed.status}
                                {r.filed.homes ? `, ${r.filed.homes} homes` : ''} ({r.filed.source})
                              </Badge>
                            )}
                          </td>
                          <td className="px-3 py-1.5 text-right">{r.b.grossSf ? fmtInt(r.b.grossSf) : 'Unknown'}</td>
                          <td className="px-3 py-1.5 text-right">{r.b.yearBuilt ?? 'Unknown'}</td>
                          <td className="px-3 py-1.5">{r.s.south96 ? SOUTH_TEXT[r.s.south96] : 'Unknown'}</td>
                          <td className="px-3 py-1.5 text-right">
                            <Button size="sm" variant="secondary" onClick={() => onUnderwrite(r.b)}>
                              Underwrite
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {rows.length > shown && (
                    <div className="border-t border-slate-100 px-4 py-2">
                      <Button size="sm" variant="ghost" onClick={() => setShown((n) => n + 100)}>
                        Show more ({fmtInt(rows.length - shown)} left)
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </Card>
            <div className="h-[360px] xl:sticky xl:top-20 xl:h-[560px]">
              <RecordsMap points={points} selectedId={selected} onSelect={onOpen} legend={[{ color: '#1b3e33', label: 'Score 70+' }, { color: '#8bb5a2', label: 'Under 70' }, { color: '#d18e12', label: 'Already filed' }]} />
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function WeightsEditor({ weights, onSave }: { weights: ConversionWeights; onSave: (w: ConversionWeights) => void }) {
  const [w, setW] = useState(weights);
  const labels: Record<keyof ConversionWeights, string> = {
    typicalFloor: 'Typical floor (gross SF ÷ floors)',
    windows: 'Distance to windows (half the smaller of frontage and depth)',
    lightAir: 'Light and air (lot type)',
    scale: 'Scale (gross SF)',
    approvals: 'Approvals (landmark, historic district)',
  };
  return (
    <Card title="Screening assumptions" subtitle="Points per factor. Saved for you and logged.">
      <div className="grid gap-2 sm:grid-cols-2">
        {(Object.keys(w) as (keyof ConversionWeights)[]).map((k) => (
          <label key={k} className="flex items-center justify-between gap-3 text-[12.5px] text-slate-700">
            {labels[k] ?? k}
            <input type="number" min={0} max={100} value={w[k]} onChange={(e) => setW({ ...w, [k]: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} className="h-8 w-16 rounded-md px-2 text-right ring-1 ring-slate-300" />
          </label>
        ))}
      </div>
      <div className="mt-3 flex gap-2">
        <Button size="sm" variant="primary" onClick={() => onSave(w)}>
          Save
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setW(DEFAULT_CONVERSION_WEIGHTS)}>
          Reset
        </Button>
      </div>
    </Card>
  );
}

function FiledView({ data, onOpen }: { data: RecordsData; onOpen: (bbl: string) => void }) {
  const rows = useMemo(() => [...data.housing].sort((a, b) => (b.filed ?? '').localeCompare(a.filed ?? '')), [data.housing]);
  const [shown, setShown] = useState(100);
  if (!data.loaded.has('housing')) return <Note tone="warn">The Housing Database has not loaded yet. See the Data page.</Note>;
  return (
    <Card title={`${fmtInt(rows.length)} conversions filed since 2015`} subtitle="Building-department jobs that turn a non-residential Manhattan building into 20 or more homes, at any status. From the city's Housing Database." bodyClassName="px-0 py-0">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-[12.5px]">
          <thead className="bg-slate-50 text-left text-[11px] text-slate-500 uppercase">
            <tr>
              <th className="px-3 py-2 font-medium">Address</th>
              <th className="px-3 py-2 text-right font-medium">Homes</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium">Filed</th>
              <th className="px-3 py-2 font-medium">Completed</th>
            </tr>
          </thead>
          <tbody className="tnum">
            {rows.slice(0, shown).map((h) => (
              <tr key={h.job} className="cursor-pointer border-t border-slate-100 hover:bg-ink-50/40" onClick={() => onOpen(h.bbl)}>
                <td className="px-3 py-1.5 font-semibold text-slate-900">
                  {h.address}
                  <div className="text-[11px] font-normal text-slate-500">
                    {h.occInitial ?? '?'} → {h.occProposed ?? '?'} · job {h.job}
                  </div>
                </td>
                <td className="px-3 py-1.5 text-right">{h.unitsProposed ?? '—'}</td>
                <td className="px-3 py-1.5">{h.status}</td>
                <td className="px-3 py-1.5">{fmtDate(h.filed)}</td>
                <td className="px-3 py-1.5">{fmtDate(h.completed)}</td>
              </tr>
            ))}
          </tbody>
        </table>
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

const pct = (x: number | null | undefined, d = 1) => (x == null ? '—' : `${(x * 100).toFixed(d)}%`);

/** The screening memo: a fixed template filled only from computed figures. */
export function conversionMemo(b: Building, s: ConversionScreen, i: ConversionUnderwriteInputs, u: ReturnType<typeof underwriteConversion>): string {
  const lines = [
    `CONVERSION SCREENING MEMO: ${b.address}`,
    ``,
    `Building: ${gsf(b.grossSf)} gross (city record), built ${b.yearBuilt ?? 'unknown'}, ${b.floors ?? 'unknown'} floors, zoning ${b.zoning ?? 'unknown'}.`,
    `Screen: ${s.eligible ? 'passes' : 'does not pass'} the City of Yes conversion screen; physical score ${s.score} of 100.${s.flags.length ? ` Flags: ${s.flags.join(' ')}` : ''}`,
    ``,
    `Program: ${u.homes} homes (${u.homesMarket} market, ${u.homesAffordable} affordable) at ${fmtInt(i.avgHomeNetSf)} net SF average.`,
    `Cost: ${u.totalCost != null ? fmtMoney(Math.round(u.totalCost)) : `${fmtMoney(Math.round(u.developmentCost))} before purchase`}${u.costPerHome != null ? `, ${fmtMoney(Math.round(u.costPerHome))} per home` : ''}.`,
    `Income: stabilized NOI ${fmtMoney(Math.round(u.noiWithExemption))} with the 467-m exemption (${fmtMoney(Math.round(u.noiWithoutExemption))} without); yearly tax saving ${fmtMoney(Math.round(u.yearlyTaxSaving))}.`,
    `Yield on cost: ${pct(u.yieldOnCost, 2)}. Stabilized value at a ${pct(i.exitCap, 2)} exit cap: ${fmtMoney(Math.round(u.stabilizedValue))}.`,
    u.profit != null ? `Profit: ${fmtMoney(Math.round(u.profit))}, margin ${pct(u.margin)}.` : `Enter a purchase price to see profit and margin.`,
    u.maxPurchasePrice != null ? `Highest purchase price that still reaches a ${pct(i.targetYieldOnCost, 2)} yield on cost: ${fmtMoney(u.maxPurchasePrice)}.` : '',
    ``,
    `Every input other than the city record is an assumption to be replaced. Screening rules as of ${RULES_AS_OF}; confirm with counsel.`,
  ];
  return lines.filter((l, n) => l !== '' || n > 0).join('\n');
}

export function ConversionUnderwritePanel({ b, onClose, onAdd, inPipeline }: { b: Building; onClose: () => void; onAdd: (b: Building, price: number | null) => void; inPipeline: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const s = useMemo(() => screenConversion(b), [b]);
  const area = s.south96 === 'south' ? 'prime' : s.south96 === 'north' ? 'elsewhere' : null;
  const [i, setI] = useState<ConversionUnderwriteInputs>(() => conversionInputs(b.grossSf ?? 0, area));
  const [memo, setMemo] = useState<string | null>(null);
  useEffect(() => {
    ref.current?.focus();
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);
  const u = useMemo(() => underwriteConversion(i), [i]);
  const sens = useMemo(() => conversionSensitivity(i), [i]);
  const benefit = useMemo(() => {
    try {
      return m467Benefit(i.constructionStart, i.area ?? 'elsewhere', 3);
    } catch {
      return null;
    }
  }, [i.constructionStart, i.area]);
  const grounding = memo ? checkNumbersGrounded(memo, { b, s, i, u }) : null;
  const numKeys: (keyof ConversionUnderwriteInputs)[] = ['closingCostPct', 'hardCostPsf', 'softCostPct', 'contingencyPct', 'constructionLtc', 'constructionRate', 'constructionMonths', 'avgDrawPct', 'efficiency', 'avgHomeNetSf', 'marketRentPsf', 'affordableShare', 'affordableRentPct', 'vacancy', 'opexPerHome', 'taxPsf', 'exitCap', 'targetYieldOnCost'];
  const isPct = (k: string) => /Pct|Ltc|Rate|efficiency|Share|vacancy|exitCap|YieldOnCost/.test(k);

  return (
    <div className="fixed inset-0 z-[70] flex justify-end" role="dialog" aria-modal="true" aria-label={`Conversion underwrite for ${b.address}`}>
      <button type="button" aria-label="Close" className="absolute inset-0 bg-ink-950/30" onClick={onClose} />
      <div ref={ref} tabIndex={-1} className="relative h-full w-full max-w-[760px] overflow-y-auto bg-slate-50 shadow-2xl outline-none">
        <header className="sticky top-0 z-10 flex items-start gap-3 border-b border-slate-200 bg-white px-4 py-3">
          <div className="min-w-0 flex-1">
            <div className="flex gap-1.5">
              <Badge tone="info">Conversion</Badge>
              <Badge>{s.eligible ? `Eligible · score ${s.score}` : 'Not eligible'}</Badge>
            </div>
            <h3 className="mt-1 text-[16px] font-bold text-slate-900">{b.address}</h3>
            <p className="text-[12px] text-slate-500">{gsf(b.grossSf)} gross (city record) · {SCREENING_RULE_LABEL}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Close">
            ✕
          </button>
        </header>
        <div className="space-y-3 p-3 sm:p-4">
          <Card title="Screen" subtitle="Each factor shows its value, the city-record field and its points.">
            {!s.eligible && <Note tone="warn">{s.failed.join(' ') || 'Eligibility could not be confirmed from the city record.'}</Note>}
            <table className="mt-1 w-full text-[12.5px]">
              <tbody className="tnum">
                {s.factors.map((f) => (
                  <tr key={f.key} className="border-t border-slate-100">
                    <td className="py-1 pr-2 font-semibold text-slate-800">{f.label}</td>
                    <td className="py-1 pr-2 text-slate-700">{f.value}</td>
                    <td className="py-1 pr-2 font-mono text-[11px] text-slate-500">{f.field}</td>
                    <td className="py-1 text-right font-semibold">
                      {Math.round(f.points * 10) / 10}/{f.max}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {[...s.flags, ...s.unknowns].length > 0 && <p className="mt-2 text-[12px] text-amber-800">{[...s.flags, ...s.unknowns].join(' ')}</p>}
            <details className="mt-2 text-[12px] text-slate-600">
              <summary className="cursor-pointer font-semibold">Rules and sources</summary>
              <ul className="mt-1 list-disc space-y-1 pl-4">
                {ALL_RULES.map((r) => (
                  <li key={r.id}>
                    {r.text}{' '}
                    <a className="text-ink-700 underline" href={r.sourceUrl} target="_blank" rel="noreferrer">
                      source
                    </a>{' '}
                    (as of {r.asOf})
                  </li>
                ))}
              </ul>
            </details>
          </Card>

          <Card title="Inputs" subtitle="Every default is an assumption. Replace it with your number.">
            <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
              <label className="text-[12px] text-slate-700">
                Purchase price
                <input inputMode="numeric" placeholder="Enter a price" value={i.purchasePrice ?? ''} onChange={(e) => setI({ ...i, purchasePrice: e.target.value.trim() ? Number(e.target.value.replace(/[^0-9.]/g, '')) : null })} className="mt-0.5 h-8 w-full rounded-md px-2 ring-1 ring-slate-300" />
              </label>
              <label className="text-[12px] text-slate-700">
                Construction start <span className="text-amber-700">Assumption</span>
                <input type="date" value={i.constructionStart} onChange={(e) => setI({ ...i, constructionStart: e.target.value })} className="mt-0.5 h-8 w-full rounded-md px-2 ring-1 ring-slate-300" />
              </label>
              {numKeys.map((k) => (
                <label key={k} className="text-[12px] text-slate-700">
                  {CONVERSION_INPUT_META[k].label}
                  {isPct(k) ? ' (%)' : ''} {CONVERSION_INPUT_META[k].assumption && <span className="text-amber-700">Assumption</span>}
                  <input
                    type="number"
                    step="any"
                    value={isPct(k) ? Math.round((i[k] as number) * 10000) / 100 : (i[k] as number)}
                    onChange={(e) => setI({ ...i, [k]: isPct(k) ? Number(e.target.value) / 100 : Number(e.target.value) })}
                    className="mt-0.5 h-8 w-full rounded-md px-2 ring-1 ring-slate-300"
                  />
                </label>
              ))}
            </div>
            <p className="mt-2 text-[12px] text-slate-600">
              467-m: {i.area === 'prime' ? 'Manhattan prime development area (90%, stepping down in the last five years)' : i.area === 'elsewhere' ? 'outside the prime area (65%, stepping down)' : 'area unknown; the lower rate is used'}.{' '}
              {benefit ? `${benefit.tier ? `Benefit term for this start date: ${benefit.tier.years} years after construction.` : 'No benefit tier for this start date.'}` : ''}
            </p>
          </Card>

          <Card title="Results">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
              {[
                ['Homes', `${u.homes} (${u.homesMarket} market, ${u.homesAffordable} affordable)`],
                ['Total cost', u.totalCost != null ? fmtMoneyShort(u.totalCost) : `${fmtMoneyShort(u.developmentCost)} + price`],
                ['Cost per home', u.costPerHome != null ? fmtMoney(Math.round(u.costPerHome)) : '—'],
                ['Cost per gross SF', u.costPerGsf != null ? fmtMoney(Math.round(u.costPerGsf)) : '—'],
                ['NOI with exemption', fmtMoneyShort(u.noiWithExemption)],
                ['NOI without', fmtMoneyShort(u.noiWithoutExemption)],
                ['Yearly tax saving', fmtMoneyShort(u.yearlyTaxSaving)],
                ['Yield on cost', pct(u.yieldOnCost, 2)],
                ['Stabilized value', fmtMoneyShort(u.stabilizedValue)],
                ['Profit', u.profit != null ? fmtMoneyShort(u.profit) : 'Enter a price'],
                ['Margin', pct(u.margin)],
                [`Max price for ${pct(i.targetYieldOnCost, 1)} YOC`, u.maxPurchasePrice != null ? fmtMoneyShort(u.maxPurchasePrice) : '—'],
              ].map(([l, v]) => (
                <div key={l}>
                  <dt className="text-[11px] text-slate-500 uppercase">{l}</dt>
                  <dd className="tnum text-[14px] font-semibold text-slate-900">{v}</dd>
                </div>
              ))}
            </dl>
            {u.notes.length > 0 && <p className="mt-2 text-[11.5px] text-slate-500">{u.notes.join(' ')}</p>}
          </Card>

          <Card title="Sensitivity: yield on cost" subtitle="Hard cost per gross SF across, market rent down.">
            <div className="overflow-x-auto">
              <table className="tnum w-full text-[12px]">
                <thead>
                  <tr>
                    <th />
                    {sens.hardCosts.map((h) => (
                      <th key={h.delta} className="px-2 py-1 text-right font-semibold text-slate-600">
                        ${h.hardCostPsf}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sens.rents.map((r, ri) => (
                    <tr key={r.delta} className="border-t border-slate-100">
                      <th className="px-2 py-1 text-left font-semibold text-slate-600">${r.marketRentPsf.toFixed(0)}</th>
                      {sens.cells[ri].map((c, ci) => (
                        <td key={ci} className={cx('px-2 py-1 text-right', ri === 2 && ci === 2 && 'font-bold text-ink-800')}>
                          {pct(c.yieldOnCost, 2)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => onAdd(b, i.purchasePrice)} disabled={inPipeline}>
              {inPipeline ? 'In pipeline ✓' : 'Add to pipeline as Conversion'}
            </Button>
            <Button variant="secondary" onClick={() => setMemo(conversionMemo(b, s, i, u))}>
              Draft screening memo
            </Button>
          </div>
          {memo && (
            <Card
              title="Conversion screening memo"
              actions={grounding && (grounding.ungrounded.length === 0 ? <Badge tone="ok">Numbers checked</Badge> : <Badge tone="warn">Check: {grounding.ungrounded.slice(0, 3).join(', ')}</Badge>)}
            >
              <pre className="font-sans text-[12.5px] leading-relaxed whitespace-pre-wrap text-slate-800">{memo}</pre>
              <Button size="sm" variant="ghost" className="mt-2" onClick={() => window.print()}>
                Print
              </Button>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
