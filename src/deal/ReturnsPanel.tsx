import { useEffect, useState } from 'react';
import { useDeal } from '../state/DealState';
import {
  DEFAULT_RETURNS,
  HOLD_CHOICES,
  defaultExitCap,
  defaultMarketRent,
  type ReturnsAnalysis,
  type ReturnsAssumptions,
} from '../../shared/returns';
import { capRate, numField } from '../../shared/deal';
import { fmtMoney, fmtMoneyShort, fmtPct, fmtPsf, fmtRatio } from '../../shared/format';
import { Button, Card, Note, cx } from '../components/ui';
import { Num, type Provenance } from '../components/Provenance';

// ------------------------------------------------------------------ inputs

function NumberField({
  id,
  label,
  value,
  onChange,
  prefix,
  suffix,
  step = 1,
  min,
  max,
  hint,
}: {
  id: string;
  label: string;
  value: number;
  onChange: (v: number) => void;
  prefix?: string;
  suffix?: string;
  step?: number;
  min?: number;
  max?: number;
  hint?: React.ReactNode;
}) {
  const shown = String(Math.round(value * 1000) / 1000);
  const [draft, setDraft] = useState(shown);
  useEffect(() => setDraft(shown), [shown]);
  const commit = (raw: string) => {
    const n = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(n)) return setDraft(shown);
    const clamped = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));
    onChange(clamped);
    setDraft(String(clamped));
  };
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="block truncate text-[12px] text-slate-600">
        {label}
      </label>
      <div className="mt-1 flex h-8 items-center rounded-md border border-slate-300 bg-white text-[13px] focus-within:border-ink-600 focus-within:ring-1 focus-within:ring-ink-600">
        {prefix && <span className="pl-2 text-slate-500">{prefix}</span>}
        <input
          id={id}
          type="number"
          inputMode="decimal"
          step={step}
          min={min}
          max={max}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            const n = Number(e.target.value);
            if (e.target.value.trim() !== '' && Number.isFinite(n) && (min == null || n >= min) && (max == null || n <= max)) onChange(n);
          }}
          onBlur={(e) => commit(e.target.value)}
          className="tnum h-full w-full min-w-0 bg-transparent px-2 text-right font-medium text-slate-900 outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
        />
        {suffix && <span className="pr-2 text-slate-500">{suffix}</span>}
      </div>
      {hint && <div className="mt-0.5 truncate text-[11px] text-slate-500">{hint}</div>}
    </div>
  );
}

/** Percent input: shows 3.0 for 0.03. */
function PctField(p: Omit<Parameters<typeof NumberField>[0], 'value' | 'onChange' | 'suffix'> & { value: number; onChange: (v: number) => void }) {
  return <NumberField {...p} suffix="%" value={p.value * 100} onChange={(v) => p.onChange(v / 100)} />;
}

function Assumptions() {
  const d = useDeal();
  const a = d.returnsAssumptions;
  const set = (patch: Partial<ReturnsAssumptions>) => d.setReturnsAssumptions({ ...a, ...patch });
  const ex = d.extraction!;
  const goingIn = capRate(numField(ex.fields.statedNoi), numField(ex.fields.askingPrice));
  const mrDefault = defaultMarketRent(ex);
  const ecDefault = defaultExitCap(goingIn);
  const fin = d.financing;
  const changed = JSON.stringify(a) !== JSON.stringify(DEFAULT_RETURNS);

  return (
    <Card
      title="Assumptions"
      subtitle="Underwriting inputs, not figures from the memo. Change any of them; everything recomputes."
      actions={
        changed ? (
          <Button size="sm" variant="ghost" onClick={() => d.setReturnsAssumptions(DEFAULT_RETURNS)}>
            Reset
          </Button>
        ) : undefined
      }
    >
      <div>
        <span className="block text-[12px] text-slate-600">Hold period</span>
        <div className="mt-1 inline-flex rounded-md border border-slate-200 p-0.5 text-[12px]" role="radiogroup" aria-label="Hold period">
          {HOLD_CHOICES.map((y) => (
            <button
              key={y}
              type="button"
              role="radio"
              aria-checked={a.holdYears === y}
              onClick={() => set({ holdYears: y })}
              className={cx('rounded px-2.5 py-1 font-medium', a.holdYears === y ? 'bg-ink-800 text-white' : 'text-slate-600 hover:bg-slate-100')}
            >
              {y} years
            </button>
          ))}
        </div>
      </div>

      <fieldset className="mt-4">
        <legend className="text-[11px] font-semibold tracking-[0.06em] text-slate-500 uppercase">Leasing</legend>
        <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-3">
          <NumberField
            id="ra-market-rent"
            label="Market rent"
            prefix="$"
            suffix="/SF"
            step={0.5}
            min={0}
            max={1000}
            value={a.marketRentPsf ?? mrDefault ?? 0}
            onChange={(v) => set({ marketRentPsf: v })}
            hint={
              a.marketRentPsf == null ? (
                'Rent roll average'
              ) : (
                <button type="button" className="underline underline-offset-2 hover:text-slate-800" onClick={() => set({ marketRentPsf: null })}>
                  Use rent roll average
                </button>
              )
            }
          />
          <PctField id="ra-rent-growth" label="Market rent growth" step={0.25} min={-10} max={15} value={a.marketRentGrowth} onChange={(v) => set({ marketRentGrowth: v })} hint="Per year" />
          <PctField id="ra-renewal" label="Renewal probability" step={5} min={0} max={100} value={a.renewalProb} onChange={(v) => set({ renewalProb: v })} />
          <NumberField id="ra-downtime" label="Downtime" suffix="months" step={1} min={0} max={36} value={a.downtimeMonths} onChange={(v) => set({ downtimeMonths: v })} hint="Before a new tenant pays" />
          <NumberField id="ra-ti-new" label="TI + commissions, new" prefix="$" suffix="/SF" step={5} min={0} max={500} value={a.leasingCostNewPsf} onChange={(v) => set({ leasingCostNewPsf: v })} />
          <NumberField id="ra-ti-renew" label="TI + commissions, renewal" prefix="$" suffix="/SF" step={5} min={0} max={500} value={a.leasingCostRenewalPsf} onChange={(v) => set({ leasingCostRenewalPsf: v })} />
        </div>
      </fieldset>

      <fieldset className="mt-4">
        <legend className="text-[11px] font-semibold tracking-[0.06em] text-slate-500 uppercase">Expenses and sale</legend>
        <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-3">
          <PctField id="ra-exp-growth" label="Expense growth" step={0.25} min={-10} max={15} value={a.expenseGrowth} onChange={(v) => set({ expenseGrowth: v })} hint="Per year" />
          <PctField
            id="ra-exit-cap"
            label="Exit cap rate"
            step={0.05}
            min={1}
            max={20}
            value={a.exitCap ?? ecDefault}
            onChange={(v) => set({ exitCap: v })}
            hint={
              a.exitCap == null ? (
                'Going-in + 25 bps'
              ) : (
                <button type="button" className="underline underline-offset-2 hover:text-slate-800" onClick={() => set({ exitCap: null })}>
                  Use going-in + 25 bps
                </button>
              )
            }
          />
          <PctField id="ra-selling" label="Selling costs" step={0.25} min={0} max={10} value={a.sellingCosts} onChange={(v) => set({ sellingCosts: v })} hint="Of sale price" />
          <PctField id="ra-target" label="Target levered IRR" step={0.5} min={0} max={50} value={a.targetLeveredIrr} onChange={(v) => set({ targetLeveredIrr: v })} />
        </div>
      </fieldset>

      <p className="mt-4 border-t border-slate-200 pt-3 text-[12px] leading-relaxed text-slate-500">
        Loan terms come from Financing on the Overview: {fmtPct(fin.ltv, 0)} LTV, {fmtPct(fin.rate)} rate,{' '}
        {fin.amortYears > 0 ? `${fin.amortYears}-year amortization` : 'interest-only'}.
      </p>
    </Card>
  );
}

// ----------------------------------------------------------------- outputs

function Headline({ r }: { r: ReturnsAnalysis }) {
  const b = r.base;
  const a = r.ops.assumptions;
  const h = a.holdYears;
  const flows = (xs: number[]) => xs.map((x) => fmtMoneyShort(x)).join(', ');
  const tiles: { label: string; value: string; sub: string; prov: Provenance; strong?: boolean }[] = [
    {
      label: 'Levered IRR',
      value: fmtPct(b.leveredIrr, 1),
      sub: `${h}-year hold`,
      strong: true,
      prov: {
        kind: 'formula',
        label: 'Levered IRR',
        formula: 'Discount rate at which the equity cash flows sum to zero: equity in, cash flow after debt service each year, and sale proceeds less the loan payoff at exit.',
        calc: `Flows: ${flows(b.leveredFlows)} → ${fmtPct(b.leveredIrr, 2)}`,
      },
    },
    {
      label: 'Unlevered IRR',
      value: fmtPct(b.unleveredIrr, 1),
      sub: 'All-cash',
      prov: {
        kind: 'formula',
        label: 'Unlevered IRR',
        formula: 'IRR of: purchase price in, NOI less leasing costs each year, net sale proceeds at exit.',
        calc: `Flows: ${flows(b.unleveredFlows)} → ${fmtPct(b.unleveredIrr, 2)}`,
      },
    },
    {
      label: 'Equity multiple',
      value: fmtRatio(b.equityMultiple),
      sub: `Profit ${fmtMoneyShort(b.profit)}`,
      prov: {
        kind: 'formula',
        label: 'Equity multiple',
        formula: 'Total levered distributions (including sale) ÷ equity invested',
        calc: `${fmtMoney(b.profit + b.equity)} ÷ ${fmtMoney(b.equity)} = ${fmtRatio(b.equityMultiple)}`,
      },
    },
    {
      label: 'Avg cash-on-cash',
      value: fmtPct(b.avgCashOnCash, 1),
      sub: 'Before the sale',
      prov: {
        kind: 'formula',
        label: 'Average cash-on-cash',
        formula: 'Average yearly cash flow after debt service ÷ equity',
        calc: `${b.years.map((y) => fmtMoneyShort(y.leveredCashFlow)).join(', ')} averaged ÷ ${fmtMoney(b.equity)} = ${fmtPct(b.avgCashOnCash, 2)}`,
      },
    },
    {
      label: 'Exit value',
      value: fmtMoneyShort(b.exitValue),
      sub: `${fmtPct(b.exitCap, 2)} exit cap`,
      prov: {
        kind: 'formula',
        label: `Sale at end of year ${h}`,
        formula: `Year ${h + 1} NOI ÷ exit cap rate`,
        calc: `${fmtMoney(b.exitNoi)} ÷ ${fmtPct(b.exitCap, 2)} = ${fmtMoney(b.exitValue)}; less ${fmtPct(a.sellingCosts, 1)} selling costs = ${fmtMoney(b.netSale)}`,
      },
    },
    {
      label: `Max price at ${fmtPct(a.targetLeveredIrr, 1)}`,
      value: r.maxPrice == null ? 'Not reachable' : fmtMoneyShort(r.maxPrice),
      sub: r.maxPrice == null ? 'Even at 30% of asking' : `${fmtPct(r.maxPrice / b.price - 1, 1)} vs. asking`,
      prov: {
        kind: 'formula',
        label: 'Highest price for the target IRR',
        formula: `Highest purchase price (rounded down to $10,000) whose levered IRR is at least ${fmtPct(a.targetLeveredIrr, 1)}, holding the same LTV and assumptions. Found by bisection.`,
        calc: r.maxPrice == null ? 'Target not reached at any price from 30% to 200% of asking.' : `${fmtMoney(r.maxPrice)} vs. asking ${fmtMoney(b.price)}`,
      },
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200 sm:grid-cols-3">
      {tiles.map((t) => (
        <div key={t.label} className={cx('min-w-0 px-4 py-3.5', t.strong ? 'bg-ink-900 text-white' : 'bg-white')}>
          <div className={cx('truncate text-[10.5px] font-semibold tracking-[0.08em] uppercase', t.strong ? 'text-brass-300' : 'text-slate-500')}>{t.label}</div>
          <div className={cx('tnum mt-1 text-[22px] leading-tight font-semibold', t.strong ? 'text-white' : 'text-slate-900')}>
            <Num prov={t.prov} className={t.strong ? 'decoration-white/50 hover:decoration-white' : undefined}>
              {t.value}
            </Num>
          </div>
          <div className={cx('mt-0.5 truncate text-[12px]', t.strong ? 'text-ink-200' : 'text-slate-500')}>{t.sub}</div>
        </div>
      ))}
    </div>
  );
}

type GridMetric = 'leveredIrr' | 'unleveredIrr';

function Sensitivity({ r }: { r: ReturnsAnalysis }) {
  const [metric, setMetric] = useState<GridMetric>('leveredIrr');
  const g = r.grid;
  const target = r.ops.assumptions.targetLeveredIrr;
  const values = g.cells.flat().map((c) => c[metric]).filter((v): v is number => v != null);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  // Sequential single-hue shading: light = lower, darker = higher. Text stays dark.
  const SHADES = ['bg-white', 'bg-ink-50', 'bg-ink-100', 'bg-ink-200', 'bg-ink-300/80'];
  const shade = (v: number | null) => (v == null || hi === lo ? 'bg-white' : SHADES[Math.min(4, Math.floor(((v - lo) / (hi - lo)) * 5))]);

  return (
    <Card
      title="Sensitivity"
      subtitle={`${metric === 'leveredIrr' ? 'Levered' : 'Unlevered'} IRR by purchase price and exit cap rate, ${r.ops.assumptions.holdYears}-year hold`}
      actions={
        <div className="inline-flex rounded-md border border-slate-200 p-0.5 text-[12px]" role="radiogroup" aria-label="Metric">
          {(['leveredIrr', 'unleveredIrr'] as GridMetric[]).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={metric === m}
              onClick={() => setMetric(m)}
              className={cx('rounded px-2.5 py-1 font-medium', metric === m ? 'bg-ink-800 text-white' : 'text-slate-600 hover:bg-slate-100')}
            >
              {m === 'leveredIrr' ? 'Levered' : 'Unlevered'}
            </button>
          ))}
        </div>
      }
    >
      <div className="-mx-4 overflow-x-auto px-4 sm:-mx-5 sm:px-5">
        <table className="w-full min-w-[460px] border-separate border-spacing-0 text-[13px]">
          <thead>
            <tr>
              <th scope="col" className="pb-2 text-left">
                Exit cap ↓ / Price →
              </th>
              {g.prices.map((p) => (
                <th key={p.delta} scope="col" className="pb-2 text-right">
                  <span className="block text-slate-700 normal-case tracking-normal text-[12px] font-semibold tnum">{fmtMoneyShort(p.price)}</span>
                  <span className="block font-medium normal-case tracking-normal">{p.delta === 0 ? 'Asking' : `${p.delta > 0 ? '+' : '−'}${Math.abs(p.delta * 100)}%`}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {g.exitCaps.map((ec, i) => (
              <tr key={ec.delta}>
                <th scope="row" className="border-t border-slate-100 py-2 pr-3 text-left text-[12.5px] font-medium text-slate-700 normal-case tracking-normal tnum">
                  {fmtPct(ec.exitCap, 2)}
                  {ec.delta === 0 && <span className="ml-1 text-[11px] font-normal text-slate-500">base</span>}
                </th>
                {g.cells[i].map((c, j) => {
                  const v = c[metric];
                  const base = ec.delta === 0 && g.prices[j].delta === 0;
                  const meets = metric === 'leveredIrr' && v != null && v >= target;
                  return (
                    <td
                      key={j}
                      className={cx(
                        'tnum border-t border-l border-white px-2 py-2 text-right text-slate-900',
                        shade(v),
                        base && 'outline-2 -outline-offset-2 outline-brass-500',
                        meets ? 'font-semibold' : 'font-normal',
                      )}
                    >
                      {fmtPct(v, 1)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-[12px] leading-relaxed text-slate-500">
        Darker cells are higher returns. The outlined cell is the asking price at the base exit cap.
        {metric === 'leveredIrr' && <> Bold cells meet the {fmtPct(target, 1)} target.</>} Loan stays at the same LTV of each price.
      </p>
    </Card>
  );
}

function CashFlowTable({ r }: { r: ReturnsAnalysis }) {
  const ops = r.ops;
  const b = r.base;
  const h = ops.assumptions.holdYears;
  const yrs = ops.years.slice(0, h);
  const cell = 'px-3 py-1.5 text-right tnum whitespace-nowrap';
  const label = 'sticky left-0 z-[1] bg-white py-1.5 pr-3 pl-4 text-left whitespace-nowrap sm:pl-5';
  const neg = (n: number) => (n < 0 ? `(${fmtMoney(-n)})` : fmtMoney(n));

  const Row = ({ name, values, strong, muted, prov }: { name: string; values: (number | null)[]; strong?: boolean; muted?: boolean; prov?: Provenance }) => (
    <tr className={cx('border-t border-slate-100', strong && 'bg-slate-50/70 font-semibold text-slate-900', muted && 'text-slate-500')}>
      <th scope="row" className={cx(label, 'text-[13px] normal-case tracking-normal', strong ? 'bg-slate-50 font-semibold text-slate-900' : 'font-normal text-slate-700')}>
        {prov ? <Num prov={prov}>{name}</Num> : name}
      </th>
      {values.map((v, i) => (
        <td key={i} className={cell}>
          {v == null ? '' : neg(v)}
        </td>
      ))}
    </tr>
  );

  const sale = (v: number) => [...new Array(h - 1).fill(null), v];

  return (
    <Card
      title="Annual cash flow"
      subtitle={`Lease by lease from the rent roll, month by month, summed by year from ${ops.years[0].period.split(' – ')[0]}. Expected values: each expiry is weighted by the renewal probability.`}
      bodyClassName="px-0 py-0"
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-[13px] text-slate-800">
          <thead>
            <tr>
              <th scope="col" className={cx(label, 'pt-3 pb-2')}>
                <span className="sr-only">Line</span>
              </th>
              {yrs.map((y) => (
                <th key={y.year} scope="col" className="px-3 pt-3 pb-2 text-right">
                  Year {y.year}
                  <span className="block text-[10.5px] font-medium tracking-normal normal-case">{y.period}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <Row
              name="In-place rent"
              values={yrs.map((y) => y.inPlaceRent)}
              prov={{ kind: 'formula', label: 'In-place rent', formula: 'Rent-roll rent (SF × rent/SF ÷ 12) for each month before the lease expires. The rent roll lists no bumps, so rents are held flat.' }}
            />
            <Row
              name="Renewals and re-leasing"
              values={yrs.map((y) => y.marketRent)}
              prov={{
                kind: 'formula',
                label: 'Renewals and re-leasing',
                formula: `After expiry: renewal probability × market rent, plus (1 − renewal probability) × market rent once the ${ops.assumptions.downtimeMonths}-month downtime ends. Vacant suites lease up after the downtime. Market rent ${fmtPsf(ops.assumptions.marketRentPsf)}/SF, growing ${fmtPct(ops.assumptions.marketRentGrowth, 1)} a year.`,
              }}
            />
            <Row name="Rental revenue" values={yrs.map((y) => y.revenue)} strong />
            <Row
              name="Operating expenses"
              values={yrs.map((y) => -y.expenses)}
              prov={{ kind: 'formula', label: 'Operating expenses', formula: `Memo operating expenses, growing ${fmtPct(ops.assumptions.expenseGrowth, 1)} a year. Expense recoveries over base years are excluded, as in the memo.` }}
            />
            <Row name="Net operating income" values={yrs.map((y) => y.noi)} strong />
            <Row
              name="TI and leasing commissions"
              values={yrs.map((y) => -y.leasingCosts)}
              prov={{
                kind: 'formula',
                label: 'TI and leasing commissions',
                formula: `Renewals: ${fmtPsf(ops.assumptions.leasingCostRenewalPsf)}/SF × renewal probability, at expiry. New leases: ${fmtPsf(ops.assumptions.leasingCostNewPsf)}/SF × (1 − renewal probability), when the new tenant starts.`,
              }}
            />
            <Row name="Cash flow before debt" values={yrs.map((y) => y.cashFlow)} strong />
            <Row name="Debt service" values={b.years.map((y) => -y.debtService)} />
            <Row name="Cash flow after debt" values={b.years.map((y) => y.leveredCashFlow)} strong />
            <Row
              name={`Sale: year ${h + 1} NOI ÷ ${fmtPct(b.exitCap, 2)}`}
              values={sale(b.exitValue)}
              muted
              prov={{ kind: 'formula', label: 'Exit value', formula: `Year ${h + 1} NOI ÷ exit cap`, calc: `${fmtMoney(b.exitNoi)} ÷ ${fmtPct(b.exitCap, 2)} = ${fmtMoney(b.exitValue)}` }}
            />
            <Row name="Selling costs" values={sale(-b.sellingCosts)} muted />
            <Row name="Loan payoff" values={sale(-b.loanBalanceAtExit)} muted />
            <Row name="Equity cash flow" values={b.leveredFlows.slice(1)} strong />
          </tbody>
        </table>
      </div>
      <p className="border-t border-slate-200 px-4 py-3 text-[12px] leading-relaxed text-slate-500 sm:px-5">
        Equity in at closing: {fmtMoney(b.equity)} ({fmtMoney(b.price)} price less a {fmtMoney(b.loan)} loan). Before acquisition costs, capital reserves, free rent and taxes.
        {ops.rowsWithoutExpiry.length > 0 && <> Held at in-place rent throughout (no expiry on the rent roll): {ops.rowsWithoutExpiry.join(', ')}.</>}
      </p>
    </Card>
  );
}

export function ReturnsView() {
  const d = useDeal();
  if (!d.extraction || !d.metrics) return null;
  const r = d.returns;
  return (
    <div className="grid grid-cols-1 gap-4 sm:gap-5 xl:grid-cols-[360px_minmax(0,1fr)]">
      <div className="order-2 min-w-0 xl:order-none">
        <Assumptions />
      </div>
      {!r || 'error' in r ? (
        <Note tone="warn">{r && 'error' in r ? r.error : 'Returns are not available.'}</Note>
      ) : (
        <>
          <div className="order-1 min-w-0 space-y-4 sm:space-y-5 xl:order-none">
            <Headline r={r} />
            <Sensitivity r={r} />
          </div>
          <div className="order-3 min-w-0 xl:order-none xl:col-span-2">
            <CashFlowTable r={r} />
          </div>
        </>
      )}
    </div>
  );
}
