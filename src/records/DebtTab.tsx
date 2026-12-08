import { useEffect, useMemo, useRef, useState } from 'react';
import { ListExportButton } from './ListExportButton';
import type { ListColumn } from '../../shared/listExport';
import type { Building, RecordedDocument, SecLoan } from '../../shared/records/types';
import { belowMarketRateValue, DEFAULT_TERMS, groupLoansByBuilding, monthsToMaturity, refinanceTest, todaysRate, ASSUMPTION_NOTE, type DebtTerms } from '../../shared/marketDebt';
import { analyzeNoteDeal, AREA_BASIS_LABEL, type NoteDealInputs } from '../../shared/noteDeal';
import { lenderActivity } from '../../shared/lenderActivity';
import { fmtDate, fmtInt, fmtMoney, fmtMoneyShort } from '../../shared/format';
import { Badge, Button, Card, Note, cx } from '../components/ui';
import type { RecordsData } from './useRecordsData';
import { RecordsMap } from './RecordsMap';
import { usePref } from './prefs';
import { bblText } from './text';
import { lastDoc } from './BuildingsTab';

const pct = (x: number | null | undefined, d = 2) => (x == null ? '—' : `${(x * 100).toFixed(d)}%`);

function normTerms(raw: unknown, f: DebtTerms): DebtTerms {
  if (!raw || typeof raw !== 'object') return f;
  const r = raw as Partial<DebtTerms>;
  const n = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d);
  return { spread: n(r.spread, f.spread), index: r.index === 't5' || r.index === 'sofr' || r.index === 't10' ? r.index : f.index, amortYears: n(r.amortYears, f.amortYears), maxLtv: n(r.maxLtv, f.maxLtv), minDscr: n(r.minDscr, f.minDscr), minDebtYield: n(r.minDebtYield, f.minDebtYield) };
}

export function useDebtTerms() {
  return usePref<DebtTerms>('debt-terms', DEFAULT_TERMS, normTerms);
}

export interface LoanRow {
  bbl: string | null;
  building: Building | null;
  loan: SecLoan;
  months: number | null;
  noi: number | null;
  dscr: number | null;
  occupancy: number | null;
  valuation: number | null;
  tenant: { name: string; leaseEnd: string | null } | null;
  gap: ReturnType<typeof refinanceTest>;
  rateValue: ReturnType<typeof belowMarketRateValue> | null;
}

const DEBT_COLUMNS: ListColumn<LoanRow>[] = [
  { header: 'Building or property', value: (r) => r.building?.address ?? r.loan.properties[0]?.address ?? r.loan.properties[0]?.name, width: 30 },
  { header: 'BBL', value: (r) => r.bbl ?? 'Not matched to a building', width: 14 },
  { header: 'Trust', value: (r) => r.loan.trust, width: 30 },
  { header: 'Loan', value: (r) => r.loan.assetNumber },
  { header: 'Balance in this trust', value: (r) => r.loan.balance, fmt: 'money' },
  { header: 'Rate', value: (r) => r.loan.rate, fmt: 'pct' },
  { header: 'Maturity', value: (r) => r.loan.maturity },
  { header: 'Months to maturity', value: (r) => r.months },
  { header: 'Payment status', value: (r) => r.loan.paymentStatusLabel ?? r.loan.paymentStatus },
  { header: 'Special servicing since', value: (r) => r.loan.specialServicingDate },
  { header: 'Occupancy (reported)', value: (r) => r.occupancy, fmt: 'pct1' },
  { header: 'NOI (reported)', value: (r) => r.noi, fmt: 'money' },
  { header: 'DSCR', value: (r) => r.dscr, fmt: 'ratio' },
  { header: 'Refinance gap', value: (r) => (r.gap ? Math.max(0, r.gap.gap) : null), fmt: 'money' },
  { header: 'Largest tenant', value: (r) => r.tenant?.name, width: 26 },
  { header: 'Lease ends', value: (r) => r.tenant?.leaseEnd },
  { header: 'Reporting period ending', value: (r) => r.loan.periodEnd },
  { header: 'Filing', value: (r) => r.loan.filingUrl, width: 50 },
];

export function useLoanRows(data: RecordsData, terms: DebtTerms): { rows: LoanRow[]; rate: ReturnType<typeof todaysRate> } {
  return useMemo(() => {
    const rate = todaysRate(data.rates, terms);
    const now = new Date().toISOString().slice(0, 10);
    const rows: LoanRow[] = [];
    for (const l of data.loans) {
      const p = l.properties.find((x) => x.bbl) ?? l.properties[0];
      const bbl = p?.bbl ?? null;
      const months = monthsToMaturity(l.maturity, now);
      const gap = rate && l.balance ? refinanceTest(l.balance, p?.noi ?? null, p?.valuation ?? null, terms, rate.rate) : null;
      rows.push({
        bbl,
        building: bbl ? (data.byBbl.get(bbl) ?? null) : null,
        loan: l,
        months,
        noi: p?.noi ?? null,
        dscr: p?.dscr ?? null,
        occupancy: p?.occupancy ?? null,
        valuation: p?.valuation ?? null,
        tenant: p?.tenants[0] ? { name: p.tenants[0].name, leaseEnd: p.tenants[0].leaseEnd } : null,
        gap,
        rateValue: rate && l.balance && l.rate != null && months != null && months > 0 ? belowMarketRateValue(l.balance, l.rate, rate.rate, months) : null,
      });
    }
    return { rows: rows.sort((a, b) => (a.loan.maturity ?? '9999').localeCompare(b.loan.maturity ?? '9999')), rate };
  }, [data, terms]);
}

function TermsPanel({ terms, onSave }: { terms: DebtTerms; onSave: (t: DebtTerms) => void }) {
  const [t, setT] = useState(terms);
  const f = (k: keyof DebtTerms, label: string, scale = 100) => (
    <label className="text-[12px] text-slate-700">
      {label}
      <input type="number" step="any" value={Math.round((t[k] as number) * scale * 100) / 100} onChange={(e) => setT({ ...t, [k]: Number(e.target.value) / scale })} className="mt-0.5 h-8 w-full rounded-md px-2 ring-1 ring-slate-300" />
    </label>
  );
  return (
    <Card title="Today's terms" subtitle="Saved for you and logged. The spread is an assumption.">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
        <label className="text-[12px] text-slate-700">
          Index
          <select value={t.index} onChange={(e) => setT({ ...t, index: e.target.value as DebtTerms['index'] })} className="mt-0.5 h-8 w-full rounded-md px-1 ring-1 ring-slate-300">
            <option value="t10">10-year Treasury</option>
            <option value="t5">5-year Treasury</option>
            <option value="sofr">SOFR</option>
          </select>
        </label>
        {f('spread', 'Spread (points)')}
        {f('amortYears', 'Amortization (years)', 1)}
        {f('maxLtv', 'Max LTV %')}
        {f('minDscr', 'Min DSCR (x)', 1)}
        {f('minDebtYield', 'Min debt yield %')}
      </div>
      <div className="mt-2 flex gap-2">
        <Button size="sm" variant="primary" onClick={() => onSave(t)}>
          Save terms
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setT(DEFAULT_TERMS)}>
          Reset
        </Button>
      </div>
    </Card>
  );
}

export function DebtTab({ data, onOpen, selected, onLoanPurchase }: { data: RecordsData; onOpen: (bbl: string) => void; selected: string | null; onLoanPurchase: (seed: LoanPurchaseSeed) => void }) {
  const [terms, setTerms] = useDebtTerms();
  const [editTerms, setEditTerms] = useState(false);
  const [view, setView] = useState<'sec' | 'recorded' | 'lenders'>('sec');
  const { rows, rate } = useLoanRows(data, terms);
  const [win, setWin] = useState('');
  const [maxDscr, setMaxDscr] = useState('');
  const [status, setStatus] = useState<'all' | 'notcurrent' | 'special'>('all');
  const [unmatched, setUnmatched] = useState(true);
  const [shown, setShown] = useState(100);
  const groups = useMemo(() => groupLoansByBuilding(data.loans), [data.loans]);
  const filtered = rows.filter(
    (r) =>
      (!win || (r.months != null && r.months <= Number(win))) &&
      (!maxDscr || (r.dscr != null && r.dscr < Number(maxDscr))) &&
      (status === 'all' || (status === 'special' ? !!r.loan.specialServicingDate : r.loan.paymentStatus != null && !/^0$|current/i.test(r.loan.paymentStatus))) &&
      (unmatched || r.bbl),
  );
  const points = useMemo(() => filtered.filter((r) => r.building).map((r) => ({ id: r.bbl!, lat: r.building!.lat, lng: r.building!.lng, color: r.months != null && r.months <= 24 ? '#c8364d' : '#1f5fa8', label: `${r.building!.address} · ${fmtMoneyShort(r.loan.balance)} due ${fmtDate(r.loan.maturity)}` })), [filtered]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white px-3 py-2 text-[12.5px] ring-1 ring-slate-200">
        <div className="inline-flex rounded-lg bg-slate-100 p-0.5" role="radiogroup" aria-label="View">
          {(
            [
              ['sec', 'Securitized loans'],
              ['recorded', 'Recorded mortgages'],
              ['lenders', 'Lender activity'],
            ] as const
          ).map(([v, l]) => (
            <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => setView(v)} className={cx('rounded-md px-2.5 py-1.5 text-[12.5px] font-semibold', view === v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600')}>
              {l}
            </button>
          ))}
        </div>
        <span className="text-slate-600">{rate ? `Today's rate: ${rate.label}` : 'Today’s rate: the Treasury rate has not loaded.'}</span>
        <span className="ml-auto flex gap-2">
          <Button size="sm" variant="secondary" onClick={() => setEditTerms((v) => !v)} aria-expanded={editTerms}>
            Today's terms
          </Button>
          <Button size="sm" variant="secondary" onClick={() => onLoanPurchase({ balance: null, building: null, label: 'Blank loan purchase' })}>
            Loan purchase calculator
          </Button>
        </span>
      </div>
      {editTerms && (
        <TermsPanel
          terms={terms}
          onSave={(t) => {
            setTerms(t, JSON.stringify(t));
            setEditTerms(false);
          }}
        />
      )}

      {view === 'recorded' ? (
        <RecordedMortgages data={data} onOpen={onOpen} />
      ) : view === 'lenders' ? (
        <LenderActivity docs={data.documents} />
      ) : !data.loaded.has('sec') ? (
        <Note tone="warn">Securitized loans (SEC Form ABS-EE) have not loaded into this copy yet. The hourly job on AWS loads them; see the Data page.</Note>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-2 rounded-xl bg-white px-3 py-2 ring-1 ring-slate-200">
            <select aria-label="Maturity window" value={win} onChange={(e) => setWin(e.target.value)} className="h-8 rounded-md px-1.5 text-[12px] ring-1 ring-slate-300">
              <option value="">Any maturity</option>
              <option value="12">Within 12 months</option>
              <option value="24">Within 24 months</option>
              <option value="36">Within 36 months</option>
            </select>
            <select aria-label="Coverage" value={maxDscr} onChange={(e) => setMaxDscr(e.target.value)} className="h-8 rounded-md px-1.5 text-[12px] ring-1 ring-slate-300">
              <option value="">Any coverage</option>
              <option value="1.2">Coverage under 1.20</option>
              <option value="1">Coverage under 1.00</option>
            </select>
            <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="h-8 rounded-md px-1.5 text-[12px] ring-1 ring-slate-300">
              <option value="all">Any status</option>
              <option value="notcurrent">Payment not current</option>
              <option value="special">With the special servicer</option>
            </select>
            <label className="flex items-center gap-1.5 text-[12px] text-slate-700">
              <input type="checkbox" checked={unmatched} onChange={(e) => setUnmatched(e.target.checked)} /> Include properties not matched to a building
            </label>
            <span className="ml-auto text-[11.5px] text-slate-500">
              {fmtInt(groups.buildings.length)} buildings matched · {fmtInt(groups.unmatched.length)} loans not matched
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <Card
              actions={<ListExportButton list="Debt" columns={DEBT_COLUMNS} rows={filtered.slice(0, shown)} sources={['sec', 'pluto', 'rates']} />}
              title={`${fmtInt(filtered.length)} securitized loans on New York City properties`} subtitle="From servicer reports filed with the SEC. Covers loans in public CMBS trusts only; one loan can be split across several trusts." bodyClassName="px-0 py-0">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[900px] text-[12px]">
                  <thead className="bg-slate-50 text-left text-[10.5px] text-slate-500 uppercase">
                    <tr>
                      <th className="px-3 py-2 font-medium">Building</th>
                      <th className="px-2 py-2 text-right font-medium">Balance</th>
                      <th className="px-2 py-2 text-right font-medium">Rate</th>
                      <th className="px-2 py-2 font-medium">Maturity</th>
                      <th className="px-2 py-2 font-medium">Status</th>
                      <th className="px-2 py-2 text-right font-medium">Occ. · NOI · DSCR</th>
                      <th className="px-2 py-2 text-right font-medium">Refinance gap</th>
                      <th className="px-2 py-2 font-medium">Largest tenant</th>
                      <th className="px-2 py-2" />
                    </tr>
                  </thead>
                  <tbody className="tnum">
                    {filtered.slice(0, shown).map((r) => (
                      <tr key={r.loan.id} className={cx('border-t border-slate-100 align-top', selected && selected === r.bbl && 'bg-ink-50/60')}>
                        <td className="px-3 py-1.5">
                          {r.building ? (
                            <button type="button" className="text-left font-semibold text-slate-900 hover:underline" onClick={() => onOpen(r.bbl!)}>
                              {r.building.address}
                            </button>
                          ) : (
                            <span className="font-semibold text-slate-700">{r.loan.properties[0]?.address ?? r.loan.properties[0]?.name ?? 'Property'}</span>
                          )}
                          <div className="text-[10.5px] text-slate-500">
                            {r.building ? '' : 'Not matched to a building · '}
                            {r.loan.trust}
                          </div>
                        </td>
                        <td className="px-2 py-1.5 text-right">{fmtMoneyShort(r.loan.balance)}</td>
                        <td className="px-2 py-1.5 text-right">{pct(r.loan.rate)}</td>
                        <td className={cx('px-2 py-1.5', r.months != null && r.months <= 24 && 'font-semibold text-rose-800')}>
                          {fmtDate(r.loan.maturity)}
                          {r.months != null && <div className="text-[10.5px] text-slate-500">{r.months} months</div>}
                        </td>
                        <td className="px-2 py-1.5">
                          {r.loan.paymentStatusLabel ?? r.loan.paymentStatus ?? '—'}
                          {r.loan.specialServicingDate && <div className="text-[10.5px] text-amber-800">Special servicing since {fmtDate(r.loan.specialServicingDate)}</div>}
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          {r.occupancy != null ? `${Math.round(r.occupancy * 100)}%` : '—'} · {fmtMoneyShort(r.noi)} · {r.dscr != null ? `${r.dscr.toFixed(2)}x` : '—'}
                        </td>
                        <td className={cx('px-2 py-1.5 text-right', r.gap && r.gap.gap > 0 && 'font-semibold text-rose-800')} title={r.gap?.notes.join(' ')}>
                          {r.gap ? (r.gap.gap > 0 ? fmtMoneyShort(r.gap.gap) : 'None') : '—'}
                          {r.gap && <div className="text-[10.5px] font-normal text-slate-500">{r.gap.bindingLabel} binds</div>}
                        </td>
                        <td className="max-w-[150px] px-2 py-1.5">
                          {r.tenant ? (
                            <>
                              <div className="truncate">{r.tenant.name}</div>
                              <div className="text-[10.5px] text-slate-500">ends {fmtDate(r.tenant.leaseEnd)}</div>
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-2 py-1.5">
                          <Button size="sm" variant="ghost" onClick={() => onLoanPurchase({ balance: r.loan.balance, building: r.building, label: r.building?.address ?? r.loan.trust, noi: r.noi, rentableSf: r.loan.properties[0]?.rentableSf ?? null, lastSale: r.building ? lastDoc(data.docsByBbl.get(r.building.bbl), 'deed') : null })}>
                            Loan purchase
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {filtered.length === 0 && <p className="px-5 py-6 text-[13px] text-slate-600">No loans match these filters.</p>}
                {filtered.length > shown && (
                  <div className="border-t border-slate-100 px-4 py-2">
                    <Button size="sm" variant="ghost" onClick={() => setShown((n) => n + 200)}>
                      Show more
                    </Button>
                  </div>
                )}
              </div>
              <p className="border-t border-slate-100 px-4 py-2 text-[11.5px] text-slate-500">
                Refinance gap = balance in this trust − the largest new loan today's terms allow on the reported NOI (and the reported valuation, when there is one). It can be understated when part of the loan sits outside public trusts. {ASSUMPTION_NOTE}
              </p>
            </Card>
            <div className="h-[360px] xl:sticky xl:top-20 xl:h-[560px]">
              <RecordsMap points={points} selectedId={selected} onSelect={onOpen} legend={[{ color: '#c8364d', label: 'Matures within 24 months' }, { color: '#1f5fa8', label: 'Later' }]} />
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function RecordedMortgages({ data, onOpen }: { data: RecordsData; onOpen: (bbl: string) => void }) {
  const { older, assignments } = useMemo(() => {
    const cut = new Date();
    cut.setMonth(cut.getMonth() - 12);
    const c = cut.toISOString().slice(0, 10);
    const older: RecordedDocument[] = [];
    const assignments: RecordedDocument[] = [];
    for (const [, docs] of data.docsByBbl) {
      const mtgs = docs.filter((d) => d.docClass === 'mortgage' && (d.amount ?? 0) >= 25_000_000);
      const recent = mtgs.some((d) => (d.recordedOn ?? '') >= '2020-01-01');
      const old = mtgs.filter((d) => (d.recordedOn ?? '') >= '2015-01-01' && (d.recordedOn ?? '') <= '2019-12-31');
      if (!recent && old.length) older.push(old.sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0))[0]);
      for (const d of docs) if (d.docClass === 'assignment' && (d.recordedOn ?? '') >= c) assignments.push(d);
    }
    return { older: older.sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0)), assignments: assignments.sort((a, b) => (b.recordedOn ?? '').localeCompare(a.recordedOn ?? '')) };
  }, [data]);
  const table = (rows: RecordedDocument[], empty: string) =>
    rows.length === 0 ? (
      <p className="px-5 py-4 text-[12.5px] text-slate-600">{empty}</p>
    ) : (
      <div className="max-h-[520px] overflow-auto">
        <table className="w-full min-w-[560px] text-[12px]">
          <thead className="sticky top-0 bg-slate-50 text-left text-[10.5px] text-slate-500 uppercase">
            <tr>
              <th className="px-3 py-1.5 font-medium">Building</th>
              <th className="px-2 py-1.5 text-right font-medium">Amount</th>
              <th className="px-2 py-1.5 font-medium">Lender as recorded</th>
              <th className="px-2 py-1.5 font-medium">Recorded</th>
            </tr>
          </thead>
          <tbody className="tnum">
            {rows.map((d) => (
              <tr key={d.id} className="cursor-pointer border-t border-slate-100 hover:bg-ink-50/40" onClick={() => onOpen(d.bbl)}>
                <td className="px-3 py-1.5 font-semibold text-slate-900">{data.byBbl.get(d.bbl)?.address ?? bblText(d.bbl)}</td>
                <td className="px-2 py-1.5 text-right">{d.amount ? fmtMoneyShort(d.amount) : 'No amount'}</td>
                <td className="max-w-[220px] truncate px-2 py-1.5">{d.party2.join('; ') || '—'}</td>
                <td className="px-2 py-1.5">{fmtDate(d.recordedOn)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Card title={`${fmtInt(older.length)} large mortgages from 2015 to 2019, none since`} subtitle="$25M or more, from the city's recorded documents. Recorded documents do not state a maturity date." bodyClassName="px-0 py-0">
        {table(older, 'None in the snapshot.')}
      </Card>
      <Card title={`${fmtInt(assignments.length)} mortgage assignments in the last 12 months`} subtitle="Often part of a refinancing, sometimes a loan sale." bodyClassName="px-0 py-0">
        {table(assignments, 'No assignments in the snapshot for the last 12 months.')}
      </Card>
    </div>
  );
}

function LenderActivity({ docs }: { docs: RecordedDocument[] }) {
  const r = useMemo(() => lenderActivity(docs, 25_000_000), [docs]);
  const [shown, setShown] = useState(25);
  return (
    <Card title="Lender activity" subtitle={r.note} bodyClassName="px-0 py-0">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-[12px]">
          <thead className="bg-slate-50 text-left text-[10.5px] text-slate-500 uppercase">
            <tr>
              <th className="px-3 py-1.5 font-medium">Lender as recorded</th>
              <th className="px-2 py-1.5 text-right font-medium">Mortgages</th>
              <th className="px-2 py-1.5 text-right font-medium">Total</th>
              <th className="px-2 py-1.5 text-right font-medium">Median</th>
              <th className="px-3 py-1.5 font-medium">By year</th>
            </tr>
          </thead>
          <tbody className="tnum">
            {r.lenders.slice(0, shown).map((l) => (
              <tr key={l.lender} className="border-t border-slate-100">
                <td className="px-3 py-1.5 font-semibold text-slate-900">{l.lender}</td>
                <td className="px-2 py-1.5 text-right">{l.count}</td>
                <td className="px-2 py-1.5 text-right">{fmtMoneyShort(l.total)}</td>
                <td className="px-2 py-1.5 text-right">{fmtMoneyShort(l.median)}</td>
                <td className="px-3 py-1.5 text-[11px] text-slate-600">{l.years.map((y) => `${y.year}: ${y.count}`).join(' · ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {r.lenders.length > shown && (
        <button type="button" className="px-4 py-2 text-[12px] font-semibold text-ink-700 hover:underline" onClick={() => setShown((n) => n + 50)}>
          Show more
        </button>
      )}
    </Card>
  );
}

export interface LoanPurchaseSeed {
  balance: number | null;
  building: Building | null;
  label: string;
  noi?: number | null;
  rentableSf?: number | null;
  lastSale?: RecordedDocument | null;
}

export function LoanPurchasePanel({ seed, onClose, onAdd }: { seed: LoanPurchaseSeed; onClose: () => void; onAdd: (b: Building, price: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);
  const useRentable = !!seed.rentableSf;
  const [i, setI] = useState<NoteDealInputs>({
    unpaidBalance: seed.balance ?? 0,
    pricePct: 0.7,
    legalClosingCosts: 500_000,
    monthsToResolution: 18,
    monthlyCarry: 50_000,
    areaSf: useRentable ? seed.rentableSf! : (seed.building?.grossSf ?? null),
    areaBasis: useRentable ? 'rentable_sec' : 'gross_city',
    lastSale: seed.lastSale?.amount ? { price: seed.lastSale.amount, date: seed.lastSale.recordedOn ?? seed.lastSale.documentDate ?? '' } : null,
    reportedNoi: seed.noi ?? null,
  });
  const r = useMemo(() => (i.unpaidBalance > 0 ? analyzeNoteDeal(i) : null), [i]);
  const num = (k: keyof NoteDealInputs, label: string, scale = 1, assumption = true) => (
    <label className="text-[12px] text-slate-700">
      {label} {assumption && <span className="text-amber-700">Assumption</span>}
      <input type="number" step="any" value={Math.round(((i[k] as number) ?? 0) * scale * 100) / 100} onChange={(e) => setI({ ...i, [k]: Number(e.target.value) / scale })} className="mt-0.5 h-8 w-full rounded-md px-2 ring-1 ring-slate-300" />
    </label>
  );
  return (
    <div className="fixed inset-0 z-[70] flex justify-end" role="dialog" aria-modal="true" aria-label="Loan purchase calculator">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-ink-950/30" onClick={onClose} />
      <div ref={ref} tabIndex={-1} className="relative h-full w-full max-w-[620px] overflow-y-auto bg-slate-50 shadow-2xl outline-none">
        <header className="sticky top-0 z-10 flex items-start gap-3 border-b border-slate-200 bg-white px-4 py-3">
          <div className="min-w-0 flex-1">
            <Badge tone="info">Loan purchase</Badge>
            <h3 className="mt-1 text-[16px] font-bold text-slate-900">{seed.label}</h3>
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Close">
            ✕
          </button>
        </header>
        <div className="space-y-3 p-3 sm:p-4">
          <Card title="Inputs">
            <div className="grid grid-cols-2 gap-2">
              {num('unpaidBalance', 'Unpaid balance', 1, false)}
              {num('pricePct', 'Price, % of balance', 100)}
              {num('legalClosingCosts', 'Legal and closing costs')}
              {num('monthsToResolution', 'Months to resolution')}
              {num('monthlyCarry', 'Monthly carry')}
              {num('reportedNoi', 'NOI (reported)', 1, false)}
            </div>
            <p className="mt-2 text-[11.5px] text-slate-500">Area basis: {AREA_BASIS_LABEL[i.areaBasis]} ({i.areaSf ? `${fmtInt(i.areaSf)} SF` : 'unknown'}).</p>
          </Card>
          {!r ? (
            <Note>Enter the unpaid balance.</Note>
          ) : (
            <>
              <Card title="Basis">
                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <div>
                    <dt className="text-[11px] text-slate-500 uppercase">Purchase price</dt>
                    <dd className="tnum font-semibold">{fmtMoneyShort(r.purchasePrice)}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-500 uppercase">All-in basis</dt>
                    <dd className="tnum font-semibold">{fmtMoneyShort(r.basis)}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-500 uppercase">Basis per SF</dt>
                    <dd className="tnum font-semibold">{r.basisPerSf ? fmtMoney(Math.round(r.basisPerSf)) : '—'}</dd>
                    <dd className="text-[11px] text-slate-500">{r.basisLabel}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-500 uppercase">Discount to last recorded sale</dt>
                    <dd className="tnum font-semibold">{r.discountToLastSale != null ? pct(r.discountToLastSale, 1) : '—'}</dd>
                    {r.lastSaleDate && <dd className="text-[11px] text-slate-500">sale recorded {fmtDate(r.lastSaleDate)}</dd>}
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-500 uppercase">Cap rate at basis</dt>
                    <dd className="tnum font-semibold">{pct(r.capRateAtBasis)}</dd>
                  </div>
                </dl>
              </Card>
              <div className="grid gap-3 sm:grid-cols-2">
                <Card title={`Paid off at par, month ${r.payoff.month}`}>
                  <p className="tnum text-[13px]">
                    IRR <b>{pct(r.payoff.irr, 1)}</b> · multiple <b>{r.payoff.multiple != null ? `${r.payoff.multiple.toFixed(2)}x` : '—'}</b> · profit <b>{fmtMoneyShort(r.payoff.profit)}</b>
                  </p>
                  <p className="mt-1 text-[11.5px] text-slate-500">{r.payoff.note}</p>
                </Card>
                <Card title="Title by deed in lieu">
                  <p className="tnum text-[13px]">
                    Basis handed to the returns model: <b>{fmtMoneyShort(r.deedInLieu.priceOverride)}</b>
                  </p>
                  <p className="mt-1 text-[11.5px] text-slate-500">{r.deedInLieu.note}</p>
                </Card>
              </div>
              {seed.building && (
                <Button variant="primary" onClick={() => onAdd(seed.building!, r.purchasePrice)}>
                  Add to pipeline as Loan purchase
                </Button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
