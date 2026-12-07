// Deal Desk calculators. Pure functions only: the model never does arithmetic,
// every number on screen (and every number handed to the model) comes from here.

import type { DealFields, FieldKey, FieldValue, FinancingInputs, MemoExtraction, RentRollRow, Sourced } from './types.js';
import { addMonths, isIsoDate, toUtcMs, yearOf, yearsBetween } from './dates.js';
import {
  fmtDate,
  fmtMoney,
  fmtPct,
  fmtPctPoints,
  fmtPsf,
  fmtRatio,
  fmtSf,
  fmtYears,
  plural,
} from './format.js';
import { quoteAppearsIn } from './grounding.js';

/** Flag a cross-check when stated and computed differ by more than this. */
export const MISMATCH_THRESHOLD = 0.02;

// ------------------------------------------------------------ field access

export function numField(f: Sourced<FieldValue> | undefined): number | null {
  if (!f || f.value == null || f.value === '') return null;
  const n = typeof f.value === 'number' ? f.value : Number(String(f.value).replace(/[$,%\s]/g, ''));
  return Number.isFinite(n) ? n : null;
}

export function strField(f: Sourced<FieldValue> | undefined): string | null {
  if (!f || f.value == null || f.value === '') return null;
  return String(f.value);
}

// --------------------------------------------------------------- rent roll

export function annualRent(row: RentRollRow): number {
  if (row.vacant || row.sf == null || row.rentPsf == null) return 0;
  return row.sf * row.rentPsf;
}

export function isLeased(row: RentRollRow): boolean {
  return !row.vacant && (row.sf ?? 0) > 0;
}

export interface RentRollTotals {
  totalSf: number;
  leasedSf: number;
  vacantSf: number;
  annualRent: number;
  leasedCount: number;
  vacantCount: number;
  /** Average in-place rent per leased SF */
  avgRentPsf: number | null;
}

export function rentRollTotals(rows: RentRollRow[]): RentRollTotals {
  let totalSf = 0;
  let leasedSf = 0;
  let rent = 0;
  let leasedCount = 0;
  let vacantCount = 0;
  for (const r of rows) {
    const sf = r.sf ?? 0;
    totalSf += sf;
    if (isLeased(r)) {
      leasedSf += sf;
      rent += annualRent(r);
      leasedCount += 1;
    } else {
      vacantCount += 1;
    }
  }
  return {
    totalSf,
    leasedSf,
    vacantSf: totalSf - leasedSf,
    annualRent: rent,
    leasedCount,
    vacantCount,
    avgRentPsf: leasedSf > 0 ? rent / leasedSf : null,
  };
}

/** Leased SF / total SF on the rent roll, as a ratio 0..1. */
export function occupancyFromRentRoll(rows: RentRollRow[]): number | null {
  const t = rentRollTotals(rows);
  return t.totalSf > 0 ? t.leasedSf / t.totalSf : null;
}

export function pricePerSf(price: number | null, sf: number | null): number | null {
  if (price == null || sf == null || sf <= 0) return null;
  return price / sf;
}

/** Going-in cap rate = NOI / price, as a ratio. */
export function capRate(noi: number | null, price: number | null): number | null {
  if (noi == null || price == null || price <= 0) return null;
  return noi / price;
}

/** Years left on a lease at the as-of date (0 if already expired). */
export function remainingTermYears(row: RentRollRow, asOf: string): number | null {
  if (!row.leaseEnd || !isIsoDate(row.leaseEnd)) return null;
  return Math.max(0, yearsBetween(asOf, row.leaseEnd));
}

/**
 * Weighted average lease term (remaining), in years.
 * weight 'sf' weights each lease by its square feet, 'rent' by its annual rent.
 */
export function walt(rows: RentRollRow[], asOf: string, weight: 'sf' | 'rent'): number | null {
  let num = 0;
  let den = 0;
  for (const r of rows) {
    if (!isLeased(r)) continue;
    const yrs = remainingTermYears(r, asOf);
    if (yrs == null) continue;
    const w = weight === 'sf' ? (r.sf ?? 0) : annualRent(r);
    if (w <= 0) continue;
    num += yrs * w;
    den += w;
  }
  return den > 0 ? num / den : null;
}

export interface Rollover {
  months: number;
  horizon: string;
  rent: number;
  sf: number;
  /** Share of in-place annual rent expiring within the window, 0..1 */
  rentShare: number | null;
  sfShare: number | null;
  rows: RentRollRow[];
}

/** Leases ending on or before as-of + N months (including holdovers already past expiry). */
export function rollover(rows: RentRollRow[], asOf: string, months = 24): Rollover {
  const horizon = addMonths(asOf, months);
  const h = toUtcMs(horizon);
  const totals = rentRollTotals(rows);
  const hits = rows.filter((r) => isLeased(r) && r.leaseEnd && isIsoDate(r.leaseEnd) && toUtcMs(r.leaseEnd) <= h);
  const rent = hits.reduce((s, r) => s + annualRent(r), 0);
  const sf = hits.reduce((s, r) => s + (r.sf ?? 0), 0);
  return {
    months,
    horizon,
    rent,
    sf,
    rentShare: totals.annualRent > 0 ? rent / totals.annualRent : null,
    sfShare: totals.leasedSf > 0 ? sf / totals.leasedSf : null,
    rows: hits,
  };
}

export interface TenantShare {
  tenant: string;
  rent: number;
  sf: number;
  share: number;
}

export interface Concentration {
  top: TenantShare | null;
  top3Share: number | null;
  byTenant: TenantShare[];
}

/** Share of in-place rent by tenant (tenants with several suites are combined). */
export function tenantConcentration(rows: RentRollRow[]): Concentration {
  const map = new Map<string, { rent: number; sf: number }>();
  for (const r of rows) {
    if (!isLeased(r)) continue;
    const key = r.tenant.trim();
    const cur = map.get(key) ?? { rent: 0, sf: 0 };
    cur.rent += annualRent(r);
    cur.sf += r.sf ?? 0;
    map.set(key, cur);
  }
  const total = [...map.values()].reduce((s, v) => s + v.rent, 0);
  if (total <= 0) return { top: null, top3Share: null, byTenant: [] };
  const byTenant = [...map.entries()]
    .map(([tenant, v]) => ({ tenant, rent: v.rent, sf: v.sf, share: v.rent / total }))
    .sort((a, b) => b.rent - a.rent);
  return {
    top: byTenant[0] ?? null,
    top3Share: byTenant.slice(0, 3).reduce((s, t) => s + t.share, 0),
    byTenant,
  };
}

export interface ExpirationYear {
  year: number;
  sf: number;
  rent: number;
  tenants: string[];
}

/** SF and rent expiring per calendar year, from the as-of year to the last expiry. */
export function expirationsByYear(rows: RentRollRow[], asOf: string): ExpirationYear[] {
  const startYear = yearOf(asOf);
  const leased = rows.filter((r) => isLeased(r) && r.leaseEnd && isIsoDate(r.leaseEnd));
  if (leased.length === 0) return [];
  const lastYear = Math.max(startYear, ...leased.map((r) => yearOf(r.leaseEnd as string)));
  const out: ExpirationYear[] = [];
  for (let y = startYear; y <= lastYear; y++) out.push({ year: y, sf: 0, rent: 0, tenants: [] });
  for (const r of leased) {
    const y = Math.max(startYear, yearOf(r.leaseEnd as string));
    const bucket = out[y - startYear];
    bucket.sf += r.sf ?? 0;
    bucket.rent += annualRent(r);
    if (!bucket.tenants.includes(r.tenant)) bucket.tenants.push(r.tenant);
  }
  return out;
}

// --------------------------------------------------------------- financing

/** Annual debt service. amortYears = 0 means interest-only. */
export function annualDebtService(loan: number, rate: number, amortYears: number): number {
  if (loan <= 0) return 0;
  if (amortYears <= 0) return loan * rate;
  const n = Math.round(amortYears * 12);
  const r = rate / 12;
  if (r === 0) return loan / amortYears;
  const monthly = (loan * r) / (1 - Math.pow(1 + r, -n));
  return monthly * 12;
}

export interface FinancingResult {
  price: number;
  loan: number;
  equity: number;
  debtService: number;
  dscr: number | null;
  cashFlow: number;
  cashOnCash: number | null;
}

export function financing(price: number | null, noi: number | null, inputs: FinancingInputs): FinancingResult | null {
  if (price == null || noi == null || price <= 0) return null;
  const ltv = Math.min(Math.max(inputs.ltv, 0), 0.95);
  const loan = price * ltv;
  const equity = price - loan;
  const debtService = annualDebtService(loan, inputs.rate, inputs.amortYears);
  const cashFlow = noi - debtService;
  return {
    price,
    loan,
    equity,
    debtService,
    dscr: debtService > 0 ? noi / debtService : null,
    cashFlow,
    cashOnCash: equity > 0 ? cashFlow / equity : null,
  };
}

export interface SensitivityRow {
  delta: number;
  price: number;
  capRate: number | null;
  pricePerSf: number | null;
}

export function capSensitivity(
  price: number | null,
  noi: number | null,
  rsf: number | null,
  deltas: number[] = [-0.1, 0, 0.1],
): SensitivityRow[] {
  if (price == null) return [];
  return deltas.map((delta) => {
    const p = price * (1 + delta);
    return { delta, price: p, capRate: capRate(noi, p), pricePerSf: pricePerSf(p, rsf) };
  });
}

// ------------------------------------------------------------ cross-checks

export type CheckStatus = 'ok' | 'mismatch' | 'missing';

export interface CrossCheck {
  key: 'rentableSf' | 'grossRent' | 'occupancy' | 'noi';
  label: string;
  stated: number | null;
  computed: number | null;
  statedDisplay: string;
  computedDisplay: string;
  /** Relative difference (0.031 = 3.1%) or, for occupancy, percentage points / 100. */
  diff: number | null;
  diffDisplay: string;
  status: CheckStatus;
  fields: FieldKey[];
  explanation: string;
}

function relDiff(stated: number, computed: number): number {
  const base = Math.abs(computed) > 0 ? Math.abs(computed) : Math.abs(stated);
  return base > 0 ? Math.abs(stated - computed) / base : 0;
}

export function crossChecks(ex: MemoExtraction): CrossCheck[] {
  const f = ex.fields;
  const t = rentRollTotals(ex.rentRoll);
  const out: CrossCheck[] = [];

  const rsf = numField(f.rentableSf);
  out.push(
    makeCheck({
      key: 'rentableSf',
      label: 'Rentable SF vs. rent roll total',
      stated: rsf,
      computed: ex.rentRoll.length ? t.totalSf : null,
      fmt: fmtSf,
      fields: ['rentableSf'],
      formula: 'Sum of SF for every rent roll row (leased and vacant)',
    }),
  );

  const gross = numField(f.grossRent);
  out.push(
    makeCheck({
      key: 'grossRent',
      label: 'Gross rent vs. rent roll total',
      stated: gross,
      computed: ex.rentRoll.length ? t.annualRent : null,
      fmt: fmtMoney,
      fields: ['grossRent'],
      formula: 'Sum of SF × rent/SF for every leased row',
    }),
  );

  const occStated = numField(f.statedOccupancy); // percent points
  const occComputed = t.totalSf > 0 ? (t.leasedSf / t.totalSf) * 100 : null;
  {
    const missing = occStated == null || occComputed == null;
    const diffPts = missing ? null : Math.abs(occStated - occComputed);
    const status: CheckStatus = missing ? 'missing' : (diffPts as number) / 100 > MISMATCH_THRESHOLD ? 'mismatch' : 'ok';
    out.push({
      key: 'occupancy',
      label: 'Stated occupancy vs. rent roll',
      stated: occStated,
      computed: occComputed,
      statedDisplay: fmtPctPoints(occStated),
      computedDisplay: fmtPctPoints(occComputed),
      diff: diffPts == null ? null : diffPts / 100,
      diffDisplay: diffPts == null ? '—' : `${diffPts.toFixed(1)} pts`,
      status,
      fields: ['statedOccupancy'],
      explanation:
        status === 'missing'
          ? 'Needs both a stated occupancy and a rent roll.'
          : `Rent roll occupancy = leased SF ÷ total SF = ${fmtSf(t.leasedSf)} ÷ ${fmtSf(t.totalSf)}. ` +
            (status === 'mismatch'
              ? `Stated figure is ${diffPts!.toFixed(1)} points ${occStated! > occComputed! ? 'higher' : 'lower'} than the rent roll shows.`
              : 'Within 2 points.'),
    });
  }

  const noi = numField(f.statedNoi);
  const opex = numField(f.operatingExpenses);
  out.push(
    makeCheck({
      key: 'noi',
      label: 'Stated NOI vs. gross rent − expenses',
      stated: noi,
      computed: gross != null && opex != null ? gross - opex : null,
      fmt: fmtMoney,
      fields: ['statedNoi', 'grossRent', 'operatingExpenses'],
      formula: `Stated gross rent − stated operating expenses = ${fmtMoney(gross)} − ${fmtMoney(opex)}`,
    }),
  );

  return out;
}

function makeCheck(o: {
  key: CrossCheck['key'];
  label: string;
  stated: number | null;
  computed: number | null;
  fmt: (n: number | null) => string;
  fields: FieldKey[];
  formula: string;
}): CrossCheck {
  const missing = o.stated == null || o.computed == null;
  const diff = missing ? null : relDiff(o.stated as number, o.computed as number);
  const status: CheckStatus = missing ? 'missing' : (diff as number) > MISMATCH_THRESHOLD ? 'mismatch' : 'ok';
  return {
    key: o.key,
    label: o.label,
    stated: o.stated,
    computed: o.computed,
    statedDisplay: o.fmt(o.stated),
    computedDisplay: o.fmt(o.computed),
    diff,
    diffDisplay: diff == null ? '—' : fmtPct(diff, 1),
    status,
    fields: o.fields,
    explanation:
      status === 'missing'
        ? 'A value needed for this check is missing.'
        : `${o.formula}. ${status === 'mismatch' ? `Differs by ${fmtPct(diff, 1)} (more than 2%).` : 'Within 2%.'}`,
  };
}

// ----------------------------------------------------------- review flags

export interface ReviewFlags {
  fields: Partial<Record<FieldKey, string[]>>;
  rows: Record<string, string[]>;
}

const REQUIRED_FIELDS: FieldKey[] = ['askingPrice', 'rentableSf', 'statedNoi', 'grossRent', 'operatingExpenses', 'statedOccupancy'];

/**
 * Which fields and rows a person should look at: low confidence, quote not found in the
 * document, missing values, or part of a cross-check that does not reconcile.
 */
export function reviewFlags(ex: MemoExtraction, checks: CrossCheck[], sourceText?: string): ReviewFlags {
  const fields: ReviewFlags['fields'] = {};
  const add = (k: FieldKey, reason: string) => {
    (fields[k] ??= []).push(reason);
  };
  for (const [k, f] of Object.entries(ex.fields) as [FieldKey, Sourced<FieldValue>][]) {
    if (f.confidence === 'low' && !f.edited) add(k, f.note ? `Low confidence: ${f.note}` : 'Low confidence');
    if (f.value == null || f.value === '') {
      if (REQUIRED_FIELDS.includes(k)) add(k, 'Not found in the document');
    } else if (sourceText && !f.edited && f.quote && !quoteAppearsIn(f.quote, sourceText)) {
      add(k, 'Quote not found in the document');
    } else if (!f.edited && !f.quote) {
      add(k, 'No source quote');
    }
  }
  for (const c of checks) {
    if (c.status !== 'mismatch') continue;
    // Flag the stated field that the check is about (first field), not every input.
    add(c.fields[0], `Doesn't reconcile: ${c.label} (${c.diffDisplay})`);
  }
  const rows: ReviewFlags['rows'] = {};
  for (const r of ex.rentRoll) {
    const reasons: string[] = [];
    if (r.confidence === 'low' && !r.edited) reasons.push(r.note ? `Low confidence: ${r.note}` : 'Low confidence');
    if (sourceText && !r.edited && r.quote && !quoteAppearsIn(r.quote, sourceText)) reasons.push('Quote not found in the document');
    if (!r.vacant && (r.sf == null || r.rentPsf == null || !r.leaseEnd)) reasons.push('Missing SF, rent or expiration');
    if (reasons.length) rows[r.id] = reasons;
  }
  return { fields, rows };
}

// ------------------------------------------------------------ all metrics

export interface DealMetrics {
  asOf: string;
  price: number | null;
  rsf: number | null;
  noi: number | null;
  totals: RentRollTotals;
  occupancy: number | null;
  pricePerSf: number | null;
  capRate: number | null;
  waltSf: number | null;
  waltRent: number | null;
  rollover: Rollover;
  concentration: Concentration;
  expirations: ExpirationYear[];
  financing: FinancingResult | null;
  sensitivity: SensitivityRow[];
  checks: CrossCheck[];
}

export function resolveAsOf(fields: DealFields, fallback: string): string {
  const v = strField(fields.rentRollDate);
  return v && isIsoDate(v) ? v : fallback;
}

export function computeDealMetrics(ex: MemoExtraction, fin: FinancingInputs, fallbackAsOf: string): DealMetrics {
  const asOf = resolveAsOf(ex.fields, fallbackAsOf);
  const price = numField(ex.fields.askingPrice);
  const rsf = numField(ex.fields.rentableSf);
  const noi = numField(ex.fields.statedNoi);
  return {
    asOf,
    price,
    rsf,
    noi,
    totals: rentRollTotals(ex.rentRoll),
    occupancy: occupancyFromRentRoll(ex.rentRoll),
    pricePerSf: pricePerSf(price, rsf),
    capRate: capRate(noi, price),
    waltSf: walt(ex.rentRoll, asOf, 'sf'),
    waltRent: walt(ex.rentRoll, asOf, 'rent'),
    rollover: rollover(ex.rentRoll, asOf, 24),
    concentration: tenantConcentration(ex.rentRoll),
    expirations: expirationsByYear(ex.rentRoll, asOf),
    financing: financing(price, noi, fin),
    sensitivity: capSensitivity(price, noi, rsf),
    checks: crossChecks(ex),
  };
}

// ------------------------------------------------------ provenance lines

export interface MetricLine {
  key: string;
  label: string;
  value: number | null;
  display: string;
  /** Formula in words */
  formula: string;
  /** Formula with the actual inputs substituted */
  calc: string;
}

/** Headline metrics with their formulas, for tooltips, the memo draft and the assistant. */
export function metricLines(m: DealMetrics, fin: FinancingInputs): MetricLine[] {
  const t = m.totals;
  const lines: MetricLine[] = [
    {
      key: 'pricePerSf',
      label: 'Price per SF',
      value: m.pricePerSf,
      display: fmtPsf(m.pricePerSf),
      formula: 'Asking price ÷ rentable SF',
      calc: `${fmtMoney(m.price)} ÷ ${fmtSf(m.rsf)} = ${fmtPsf(m.pricePerSf)}`,
    },
    {
      key: 'capRate',
      label: 'Going-in cap rate',
      value: m.capRate,
      display: fmtPct(m.capRate),
      formula: 'Stated NOI ÷ asking price',
      calc: `${fmtMoney(m.noi)} ÷ ${fmtMoney(m.price)} = ${fmtPct(m.capRate)}`,
    },
    {
      key: 'occupancy',
      label: 'Occupancy (rent roll)',
      value: m.occupancy,
      display: fmtPct(m.occupancy, 1),
      formula: 'Leased SF ÷ total SF on the rent roll',
      calc: `${fmtSf(t.leasedSf)} ÷ ${fmtSf(t.totalSf)} = ${fmtPct(m.occupancy, 1)}`,
    },
    {
      key: 'waltSf',
      label: 'WALT (by SF)',
      value: m.waltSf,
      display: fmtYears(m.waltSf),
      formula: `Σ(remaining years × SF) ÷ Σ SF, leased rows, as of ${fmtDate(m.asOf)}`,
      calc: `${plural(t.leasedCount, 'lease')}, ${fmtSf(t.leasedSf)} = ${fmtYears(m.waltSf)}`,
    },
    {
      key: 'waltRent',
      label: 'WALT (by rent)',
      value: m.waltRent,
      display: fmtYears(m.waltRent),
      formula: `Σ(remaining years × annual rent) ÷ Σ annual rent, as of ${fmtDate(m.asOf)}`,
      calc: `${plural(t.leasedCount, 'lease')}, ${fmtMoney(t.annualRent)} = ${fmtYears(m.waltRent)}`,
    },
    {
      key: 'rollover24',
      label: 'Rent expiring in 24 months',
      value: m.rollover.rentShare,
      display: fmtPct(m.rollover.rentShare, 1),
      formula: `Annual rent of leases ending by ${fmtDate(m.rollover.horizon)} ÷ total in-place rent`,
      calc: `${fmtMoney(m.rollover.rent)} ÷ ${fmtMoney(t.annualRent)} = ${fmtPct(m.rollover.rentShare, 1)} (${plural(m.rollover.rows.length, 'lease')})`,
    },
    {
      key: 'topTenant',
      label: 'Top-tenant share of rent',
      value: m.concentration.top?.share ?? null,
      display: fmtPct(m.concentration.top?.share ?? null, 1),
      formula: 'Largest tenant annual rent ÷ total in-place rent',
      calc: m.concentration.top
        ? `${m.concentration.top.tenant}: ${fmtMoney(m.concentration.top.rent)} ÷ ${fmtMoney(t.annualRent)} = ${fmtPct(m.concentration.top.share, 1)}`
        : 'No leased rows',
    },
    {
      key: 'inPlaceRent',
      label: 'In-place rent (rent roll)',
      value: t.annualRent,
      display: fmtMoney(t.annualRent),
      formula: 'Σ SF × rent/SF, leased rows',
      calc: `${plural(t.leasedCount, 'lease')} = ${fmtMoney(t.annualRent)}`,
    },
    {
      key: 'avgRentPsf',
      label: 'Average in-place rent / SF',
      value: t.avgRentPsf,
      display: fmtPsf(t.avgRentPsf),
      formula: 'In-place rent ÷ leased SF',
      calc: `${fmtMoney(t.annualRent)} ÷ ${fmtSf(t.leasedSf)} = ${fmtPsf(t.avgRentPsf)}`,
    },
  ];
  const fz = m.financing;
  if (fz) {
    const loanTerms = `${fmtPct(fin.ltv, 0)} LTV, ${fmtPct(fin.rate)} rate, ${fin.amortYears > 0 ? `${fin.amortYears}-yr amortization` : 'interest-only'}`;
    lines.push(
      {
        key: 'loan',
        label: 'Loan amount',
        value: fz.loan,
        display: fmtMoney(fz.loan),
        formula: 'Price × LTV',
        calc: `${fmtMoney(fz.price)} × ${fmtPct(fin.ltv, 0)} = ${fmtMoney(fz.loan)}`,
      },
      {
        key: 'debtService',
        label: 'Annual debt service',
        value: fz.debtService,
        display: fmtMoney(fz.debtService),
        formula: fin.amortYears > 0 ? 'Monthly mortgage payment × 12' : 'Loan × interest rate (interest-only)',
        calc: `${loanTerms} → ${fmtMoney(fz.debtService)}`,
      },
      {
        key: 'dscr',
        label: 'DSCR',
        value: fz.dscr,
        display: fmtRatio(fz.dscr),
        formula: 'NOI ÷ annual debt service',
        calc: `${fmtMoney(m.noi)} ÷ ${fmtMoney(fz.debtService)} = ${fmtRatio(fz.dscr)}`,
      },
      {
        key: 'cashOnCash',
        label: 'Cash-on-cash (year 1)',
        value: fz.cashOnCash,
        display: fmtPct(fz.cashOnCash),
        formula: '(NOI − debt service) ÷ equity',
        calc: `(${fmtMoney(m.noi)} − ${fmtMoney(fz.debtService)}) ÷ ${fmtMoney(fz.equity)} = ${fmtPct(fz.cashOnCash)}`,
      },
    );
  }
  return lines;
}
