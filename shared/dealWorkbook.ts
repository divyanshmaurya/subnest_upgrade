// The Excel export of a Deal Desk underwriting: summary, extracted fields with their quotes,
// rent roll, annual cash flow and the sensitivity grid. Every number comes from the same
// calculators the screen uses.

import { annualRent, isLeased, metricLines, remainingTermYears, strField, type DealMetrics, type ReviewFlags } from './deal.js';
import { fmtDate, fmtPct } from './format.js';
import type { ReturnsAnalysis } from './returns.js';
import { FIELD_DEFS, type FinancingInputs, type MemoExtraction } from './types.js';
import type { Cell, NumFmt, Sheet } from './xlsx.js';

const B = (v: string | number | null): Cell => ({ v, bold: true });
const N = (v: number | null, fmt: NumFmt, bold = false): Cell => ({ v, fmt, bold });

const METRIC_FMT: Record<string, NumFmt> = {
  pricePerSf: 'psf',
  capRate: 'pct',
  occupancy: 'pct1',
  waltSf: 'years',
  waltRent: 'years',
  rollover24: 'pct1',
  topTenant: 'pct1',
  inPlaceRent: 'money',
  avgRentPsf: 'psf',
  loan: 'money',
  debtService: 'money',
  dscr: 'ratio',
  cashOnCash: 'pct',
};

export function dealWorkbook(o: {
  extraction: MemoExtraction;
  metrics: DealMetrics;
  financing: FinancingInputs;
  review: ReviewFlags | null;
  returns: ReturnsAnalysis | { error: string } | null;
  sourceLabel: string;
  generatedOn: string;
}): Sheet[] {
  const { extraction: ex, metrics: m, financing: fin } = o;
  const name = strField(ex.fields.propertyName) ?? 'Extracted deal';
  const r = o.returns && !('error' in o.returns) ? o.returns : null;

  // ------------------------------------------------------------- summary
  const summary: Cell[][] = [
    [{ v: `${name} — underwriting summary`, title: true }],
    [`Source: ${o.sourceLabel || 'offering memo'}. Rent roll as of ${fmtDate(m.asOf)}. Exported ${fmtDate(o.generatedOn)}.`],
    ['Figures were extracted by AI with source quotes and computed by SubNest in code. Prototype; sample data; not investment advice.'],
    [],
    [B('Property')],
    ...FIELD_DEFS.filter((d) => d.group === 'property').map((d) => [d.label, strField(ex.fields[d.key]) ?? '—'] as Cell[]),
    [],
    [B('Metric'), B('Value'), B('Formula'), B('Calculation')],
    ['Asking price', N(m.price, 'money'), 'From the memo', ''],
    ...metricLines(m, fin).map((l) => [l.label, N(l.value, METRIC_FMT[l.key] ?? 'general'), l.formula, l.calc] as Cell[]),
  ];
  if (r) {
    const b = r.base;
    summary.push(
      [],
      [B(`Returns (${r.ops.assumptions.holdYears}-year hold)`)],
      ['Levered IRR', N(b.leveredIrr, 'pct')],
      ['Unlevered IRR', N(b.unleveredIrr, 'pct')],
      ['Equity multiple', N(b.equityMultiple, 'ratio')],
      ['Average cash-on-cash', N(b.avgCashOnCash, 'pct')],
      ['Exit value', N(b.exitValue, 'money')],
      [`Max price for ${fmtPct(r.ops.assumptions.targetLeveredIrr, 1)} levered IRR`, N(r.maxPrice, 'money')],
    );
  }
  summary.push([], [B('Cross-check'), B('Stated'), B('Computed'), B('Difference'), B('Status')]);
  for (const c of m.checks) summary.push([c.label, c.statedDisplay, c.computedDisplay, c.diffDisplay, c.status === 'ok' ? 'OK' : c.status === 'mismatch' ? 'Needs review' : 'Missing']);

  // -------------------------------------------------------------- fields
  const fields: Cell[][] = [[B('Field'), B('Value'), B('Confidence'), B('Source quote'), B('Edited'), B('Review notes')]];
  for (const d of FIELD_DEFS) {
    const f = ex.fields[d.key];
    const kind = d.kind as string;
    const fmt: NumFmt = kind === 'money' ? 'money' : kind === 'sf' || kind === 'int' ? 'int' : 'general';
    const v = f.value == null || f.value === '' ? null : kind === 'percent' ? Number(f.value) / 100 : f.value;
    fields.push([
      d.label,
      typeof v === 'number' ? N(v, kind === 'percent' ? 'pct1' : fmt) : (v as string | null),
      f.confidence,
      f.quote,
      f.edited ? 'Yes' : '',
      (o.review?.fields[d.key] ?? []).join('; '),
    ]);
  }

  // ------------------------------------------------------------ rent roll
  const rent: Cell[][] = [
    [B('Suite'), B('Floor'), B('Tenant'), B('SF'), B('Rent / SF'), B('Annual rent'), B('Lease start'), B('Lease end'), B('Years remaining'), B('Confidence'), B('Source row'), B('Review notes')],
  ];
  for (const row of ex.rentRoll) {
    rent.push([
      row.suite,
      row.floor,
      row.tenant,
      N(row.sf, 'int'),
      isLeased(row) ? N(row.rentPsf, 'psf') : null,
      isLeased(row) ? N(annualRent(row), 'money') : null,
      row.leaseStart,
      row.leaseEnd,
      isLeased(row) ? N(remainingTermYears(row, m.asOf), 'years') : null,
      row.confidence,
      row.quote,
      [...(o.review?.rows[row.id] ?? []), row.note ?? ''].filter(Boolean).join('; '),
    ]);
  }
  rent.push(['Total', '', '', N(m.totals.totalSf, 'int', true), N(m.totals.avgRentPsf, 'psf', true), N(m.totals.annualRent, 'money', true)]);

  const sheets: Sheet[] = [
    { name: 'Summary', rows: summary, widths: [38, 18, 52, 60, 14] },
    { name: 'Extracted fields', rows: fields, widths: [24, 22, 12, 70, 8, 50], freezeRows: 1 },
    { name: 'Rent roll', rows: rent, widths: [8, 8, 30, 10, 10, 14, 12, 12, 10, 11, 80, 50], freezeRows: 1 },
  ];

  // ------------------------------------------------------------ cash flow
  if (r) {
    const a = r.ops.assumptions;
    const b = r.base;
    const h = a.holdYears;
    const yrs = r.ops.years.slice(0, h);
    const line = (label: string, vals: (number | null)[], bold = false): Cell[] => [bold ? B(label) : label, ...vals.map((v) => (v == null ? null : N(v, 'money', bold)))];
    const atExit = (v: number) => [...new Array<number | null>(h - 1).fill(null), v];
    const cf: Cell[][] = [
      [B('Annual cash flow'), ...yrs.map((y) => B(`Year ${y.year}`))],
      ['', ...yrs.map((y) => y.period)],
      line('In-place rent', yrs.map((y) => y.inPlaceRent)),
      line('Renewals and re-leasing', yrs.map((y) => y.marketRent)),
      line('Rental revenue', yrs.map((y) => y.revenue), true),
      line('Operating expenses', yrs.map((y) => -y.expenses)),
      line('Net operating income', yrs.map((y) => y.noi), true),
      line('TI and leasing commissions', yrs.map((y) => -y.leasingCosts)),
      line('Cash flow before debt', yrs.map((y) => y.cashFlow), true),
      line('Debt service', b.years.map((y) => -y.debtService)),
      line('Cash flow after debt', b.years.map((y) => y.leveredCashFlow), true),
      line(`Sale: year ${h + 1} NOI ${Math.round(b.exitNoi).toLocaleString('en-US')} ÷ exit cap`, atExit(b.exitValue)),
      line('Selling costs', atExit(-b.sellingCosts)),
      line('Loan payoff', atExit(-b.loanBalanceAtExit)),
      line('Equity cash flow', b.leveredFlows.slice(1), true),
      [],
      [B('Equity at closing'), N(-b.equity, 'money')],
      [B('Levered IRR'), N(b.leveredIrr, 'pct')],
      [B('Unlevered IRR'), N(b.unleveredIrr, 'pct')],
      [B('Equity multiple'), N(b.equityMultiple, 'ratio')],
      [],
      [B('Assumptions')],
      ['Hold period (years)', h],
      ['Market rent ($/SF/yr)', N(a.marketRentPsf, 'psf'), a.marketRentDerived ? 'Rent roll average, rounded' : 'Set by user'],
      ['Market rent growth', N(a.marketRentGrowth, 'pct')],
      ['Expense growth', N(a.expenseGrowth, 'pct')],
      ['Renewal probability', N(a.renewalProb, 'pct1')],
      ['Downtime (months)', a.downtimeMonths],
      ['TI + commissions, new ($/SF)', N(a.leasingCostNewPsf, 'psf')],
      ['TI + commissions, renewal ($/SF)', N(a.leasingCostRenewalPsf, 'psf')],
      ['Exit cap rate', N(a.exitCap, 'pct'), a.exitCapDerived ? 'Going-in cap + 25 bps' : 'Set by user'],
      ['Selling costs', N(a.sellingCosts, 'pct')],
      ['Loan', `${fmtPct(fin.ltv, 0)} LTV, ${fmtPct(fin.rate)} rate, ${fin.amortYears > 0 ? `${fin.amortYears}-year amortization` : 'interest-only'}`],
      [],
      ['In-place leases pay rent-roll rent to expiry (no bumps listed). At expiry, revenue blends renewal at market rent (renewal probability) with re-leasing after the downtime. Before acquisition costs, reserves, free rent and taxes.'],
    ];
    sheets.push({ name: 'Cash flow', rows: cf, widths: [40, ...yrs.map(() => 22)] });

    const g = r.grid;
    const grid = (title: string, pick: (c: (typeof g.cells)[0][0]) => number | null): Cell[][] => [
      [B(title)],
      [B('Exit cap \\ Price'), ...g.prices.map((p) => N(p.price, 'money', true))],
      ...g.exitCaps.map((ec, i) => [N(ec.exitCap, 'pct', true), ...g.cells[i].map((c) => N(pick(c), 'pct1'))] as Cell[]),
    ];
    sheets.push({
      name: 'Sensitivity',
      rows: [...grid(`Levered IRR, ${h}-year hold`, (c) => c.leveredIrr), [], ...grid(`Unlevered IRR, ${h}-year hold`, (c) => c.unleveredIrr)],
      widths: [18, 16, 16, 16, 16, 16],
    });
  }
  return sheets;
}

export function workbookFileName(propertyName: string | null): string {
  const base = (propertyName ?? 'Deal').replace(/[^\w .&'-]+/g, '').trim() || 'Deal';
  return `${base} - SubNest underwriting.xlsx`;
}
