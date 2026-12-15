/**
 * Three appraisals for one building, each shown on its own, and a blended value:
 *
 * 1. Comparable sales. Up to 10 like-kind sales (same asset class) from the last year, nearest
 *    neighborhood first (within half a mile). When the neighborhood has fewer than 10, sales
 *    anywhere in Manhattan with a similar income profile are added: the city's assessed value per
 *    square foot, which the city sets from income, within 25% of the subject's. With fewer than 3
 *    sales the window widens a year at a time, to at most 3 years, and the result says so.
 *    Value = median price per gross SF × the subject's gross SF.
 *
 * 2. Income. NOI ÷ a cap rate. The NOI is the firm's own figure for the building when it has
 *    one, else the NOI reported in SEC filings, else an estimate from the city's assessed value
 *    (the city values commercial buildings from income, so the assessment carries it). The
 *    estimate's ratio is fitted, by asset class, on every building that has both a reported NOI
 *    and an assessment, and its error is measured by leaving each building out in turn. The cap
 *    rates are the NOI ÷ appraised value pairs reported in SEC filings, by asset class:
 *    conservative is the 75th percentile, mid the median, aggressive the 25th percentile.
 *
 * 3. Replacement cost. Each part of the building (office, retail, residential, other) at a cost
 *    per SF, less wear by age, plus the land at a value per buildable SF (allowed FAR × lot area),
 *    which includes the unused air rights. Every input is a screening assumption the user edits.
 *
 * The blended value weights the methods that could be graded (40 / 40 / 20 by default). A method
 * without its inputs is "Not graded", never zero. Pure functions: every screen and test uses them.
 */
import { distanceKm } from './marketGeo.js';
import type { Building, RecordAssetClass, RecordedDocument, RecordedSale, SecLoan } from './records/types.js';

export type AppraisalMethod = 'comps' | 'income' | 'replacement';
export type Grade = 'full' | 'partial' | 'thin' | 'estimate' | 'assumption' | 'not graded';
export type CapView = 'conservative' | 'mid' | 'aggressive';

export interface ReplacementAssumptions {
  officePsf: number;
  retailPsf: number;
  residentialPsf: number;
  otherPsf: number;
  /** Land value per buildable SF (allowed FAR × lot area). */
  landPerBuildableSf: number;
  /** Useful life of a building, years. */
  lifeYears: number;
  /** Wear never takes the building below this share of its new cost. */
  minRemaining: number;
}

export interface AppraisalAssumptions {
  weights: Record<AppraisalMethod, number>;
  compsTarget: number;
  compsYears: number;
  neighborhoodMiles: number;
  /** "Similar income profile": assessed value per SF within this share of the subject's. */
  incomeBand: number;
  capView: CapView;
  replacement: ReplacementAssumptions;
}

export const DEFAULT_APPRAISAL: AppraisalAssumptions = {
  weights: { comps: 0.4, income: 0.4, replacement: 0.2 },
  compsTarget: 10,
  compsYears: 1,
  neighborhoodMiles: 0.5,
  incomeBand: 0.25,
  capView: 'mid',
  replacement: { officePsf: 650, retailPsf: 550, residentialPsf: 600, otherPsf: 450, landPerBuildableSf: 300, lifeYears: 60, minRemaining: 0.3 },
};

export const METHOD_LABEL: Record<AppraisalMethod, string> = {
  comps: 'Comparable sales',
  income: 'Income (cap rate)',
  replacement: 'Replacement cost',
};

export const GRADE_LABEL: Record<Grade, string> = {
  full: 'Full',
  partial: 'Partial',
  thin: 'Thin',
  estimate: 'Estimate',
  assumption: 'Assumption-based',
  'not graded': 'Not graded',
};

/** Fewest sales a comps value is shown with. */
export const MIN_COMPS = 3;
const MAX_COMPS_YEARS = 3;
export const COMP_MIN_PRICE = 1_000_000;
/** Reported cap rates outside this range are left out of the index as likely data errors. */
export const CAP_RANGE = [0.02, 0.15] as const;
/** Fewest points for a class of its own in the cap-rate index or the income formula. */
export const MIN_CLASS_POINTS = 5;
/** Error band used when the income formula has not been measured. */
const DEFAULT_ESTIMATE_ERROR = 0.2;
const KM_PER_MILE = 1.609344;

// ---------------------------------------------------------------- helpers

/** Linear-interpolated percentile (p in 0..1). Null for an empty list. */
export function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const i = (s.length - 1) * p;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
}

const median = (xs: number[]) => percentile(xs, 0.5);

function yearsBefore(iso: string, years: number): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() - years);
  return d.toISOString().slice(0, 10);
}

const hasPoint = (b: Pick<Building, 'lat' | 'lng'>) => Number.isFinite(b.lat) && Number.isFinite(b.lng) && (b.lat !== 0 || b.lng !== 0);

export const docDate = (d: Pick<RecordedDocument, 'documentDate' | 'recordedOn'>) => (d.documentDate ?? d.recordedOn ?? '').slice(0, 10);

/**
 * Each recorded document's share for each lot it covers, by gross SF (a deed or mortgage over
 * several lots is one transaction). Lots outside the building snapshot have no SF, so a document
 * that covers one gets null: its split cannot be worked out.
 */
export function lotShares(docs: RecordedDocument[], byBbl: Map<string, Building>): Map<string, Map<string, number> | null> {
  const lots = new Map<string, Set<string>>();
  for (const d of docs) {
    const s = lots.get(d.id) ?? new Set<string>();
    s.add(d.bbl);
    lots.set(d.id, s);
  }
  const out = new Map<string, Map<string, number> | null>();
  for (const [id, set] of lots) {
    if (set.size === 1) {
      out.set(id, new Map([[[...set][0], 1]]));
      continue;
    }
    const sfs = [...set].map((bbl) => [bbl, byBbl.get(bbl)?.grossSf ?? 0] as const);
    const total = sfs.reduce((s, [, sf]) => s + sf, 0);
    out.set(id, sfs.every(([, sf]) => sf > 0) && total > 0 ? new Map(sfs.map(([bbl, sf]) => [bbl, sf / total])) : null);
  }
  return out;
}

// ---------------------------------------------------------------- 1. comparable sales

export interface CompPoolItem {
  /** The ACRIS document id, or the sale's own key. */
  key: string;
  /** The largest lot of the sale (where it is placed on the map). */
  bbl: string;
  bbls: string[];
  address: string;
  date: string;
  price: number;
  sf: number;
  ppsf: number;
  assetClass: RecordAssetClass;
  lat: number;
  lng: number;
  /** City assessed value per gross SF of the lots sold (the income-profile measure). */
  avPsf: number | null;
  source: 'deed' | 'sale';
  /** ACRIS document id when there is one. */
  ref: string | null;
}

/**
 * Every sale a comp can come from: recorded deeds (ACRIS, current to the last few days) and the
 * city's annualized sales (which end with the last full year). A sale in both is kept once. A deed
 * over several lots is one sale, with the lots' SF added together; it is left out when one of its
 * lots is outside the snapshot (its SF is unknown).
 */
export function buildCompPool(byBbl: Map<string, Building>, docs: RecordedDocument[], sales: RecordedSale[]): CompPoolItem[] {
  const pool: CompPoolItem[] = [];
  const deeds = new Map<string, RecordedDocument[]>();
  for (const d of docs) {
    if (d.docClass !== 'deed' || !(d.amount != null && d.amount >= COMP_MIN_PRICE)) continue;
    deeds.set(d.id, [...(deeds.get(d.id) ?? []), d]);
  }
  for (const [id, rows] of deeds) {
    const lots = [...new Set(rows.map((r) => r.bbl))].map((bbl) => byBbl.get(bbl));
    if (lots.some((b) => !b || !(b.grossSf && b.grossSf > 0))) continue;
    const bs = lots as Building[];
    const main = [...bs].sort((a, b) => (b.grossSf ?? 0) - (a.grossSf ?? 0))[0];
    if (!hasPoint(main)) continue;
    const date = docDate(rows[0]);
    if (!date) continue;
    const sf = bs.reduce((s, b) => s + (b.grossSf ?? 0), 0);
    const av = bs.every((b) => b.assessedTotal && b.assessedTotal > 0) ? bs.reduce((s, b) => s + (b.assessedTotal ?? 0), 0) / sf : null;
    pool.push({ key: id, bbl: main.bbl, bbls: bs.map((b) => b.bbl), address: main.address, date, price: rows[0].amount!, sf, ppsf: rows[0].amount! / sf, assetClass: main.assetClass, lat: main.lat, lng: main.lng, avPsf: av, source: 'deed', ref: id });
  }
  const deedsByBbl = new Map<string, CompPoolItem[]>();
  for (const c of pool) for (const bbl of c.bbls) deedsByBbl.set(bbl, [...(deedsByBbl.get(bbl) ?? []), c]);
  const dayMs = 86_400_000;
  for (const s of sales as (RecordedSale & { armsLength?: boolean | null })[]) {
    if (!(s.price >= COMP_MIN_PRICE) || s.armsLength === false || !s.date) continue;
    if (s.acrisMatch && deeds.has(s.acrisMatch)) continue;
    const date = s.date.slice(0, 10);
    const same = (deedsByBbl.get(s.bbl) ?? []).some((c) => Math.abs(Date.parse(c.date) - Date.parse(date)) <= 120 * dayMs && Math.abs(c.price - s.price) <= 0.01 * s.price);
    if (same) continue;
    const lot = byBbl.get(s.bbl);
    if (!lot || !hasPoint(lot)) continue;
    const sf = s.grossSf && s.grossSf > 0 ? s.grossSf : lot.grossSf && lot.grossSf > 0 ? lot.grossSf : null;
    if (!sf) continue;
    pool.push({
      key: `sale:${s.bbl}:${date}:${s.price}`,
      bbl: s.bbl,
      bbls: [s.bbl],
      address: s.address || lot.address,
      date,
      price: s.price,
      sf,
      ppsf: s.price / sf,
      assetClass: lot.assetClass,
      lat: lot.lat,
      lng: lot.lng,
      avPsf: lot.assessedTotal && lot.grossSf ? lot.assessedTotal / lot.grossSf : null,
      source: 'sale',
      ref: s.acrisMatch,
    });
  }
  return pool.sort((a, b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key));
}

export interface ChosenComp extends CompPoolItem {
  miles: number;
  /** Why it was picked. */
  why: 'neighborhood' | 'similar income profile';
}

export interface MethodResult {
  method: AppraisalMethod;
  value: number | null;
  low: number | null;
  high: number | null;
  grade: Grade;
  /** One line: what the value rests on, or why it could not be graded. */
  summary: string;
  inputs: { label: string; value: string }[];
  notes: string[];
}

export interface CompsMethod extends MethodResult {
  method: 'comps';
  comps: ChosenComp[];
  medianPpsf: number | null;
  years: number;
  since: string;
}

const money = (n: number) => '$' + Math.round(n).toLocaleString('en-US');
const psf = (n: number) => `$${Math.round(n).toLocaleString('en-US')}/SF`;
const pct = (r: number, d = 1) => `${(r * 100).toFixed(d)}%`;

export function compsAppraisal(subject: Building, pool: CompPoolItem[], a: AppraisalAssumptions, now: string): CompsMethod {
  const today = now.slice(0, 10);
  const sf = subject.grossSf && subject.grossSf > 0 ? subject.grossSf : null;
  const subjAv = sf && subject.assessedTotal && subject.assessedTotal > 0 ? subject.assessedTotal / sf : null;
  const base = { method: 'comps' as const, comps: [] as ChosenComp[], medianPpsf: null, years: a.compsYears, since: yearsBefore(today, a.compsYears) };
  if (!sf || !hasPoint(subject)) {
    return { ...base, value: null, low: null, high: null, grade: 'not graded', summary: sf ? 'No map location in the city record.' : 'No gross SF in the city record.', inputs: [], notes: [] };
  }
  const target = Math.max(1, Math.round(a.compsTarget));
  const pick = (years: number) => {
    const since = yearsBefore(today, years);
    const like = pool
      .filter((c) => c.assetClass === subject.assetClass && !c.bbls.includes(subject.bbl) && c.date >= since && c.date <= today)
      .map((c) => ({ ...c, miles: Math.round((distanceKm(subject.lat, subject.lng, c.lat, c.lng) / KM_PER_MILE) * 100) / 100 }));
    const chosen: ChosenComp[] = like
      .filter((c) => c.miles <= a.neighborhoodMiles)
      .sort((x, y) => y.date.localeCompare(x.date) || x.miles - y.miles)
      .slice(0, target)
      .map((c) => ({ ...c, why: 'neighborhood' as const }));
    if (chosen.length < target && subjAv) {
      const similar = like
        .filter((c) => c.miles > a.neighborhoodMiles && c.avPsf != null && Math.abs(c.avPsf / subjAv - 1) <= a.incomeBand)
        .sort((x, y) => Math.abs(x.avPsf! / subjAv - 1) - Math.abs(y.avPsf! / subjAv - 1) || x.miles - y.miles);
      chosen.push(...similar.slice(0, target - chosen.length).map((c) => ({ ...c, why: 'similar income profile' as const })));
    }
    return { chosen, since };
  };
  let years = Math.max(1, Math.round(a.compsYears));
  let r = pick(years);
  while (r.chosen.length < MIN_COMPS && years < MAX_COMPS_YEARS) {
    years += 1;
    r = pick(years);
  }
  const ppsfs = r.chosen.map((c) => c.ppsf);
  const med = median(ppsfs);
  const n = r.chosen.length;
  const inputs = [
    { label: 'Sales used', value: `${n} of ${target} wanted` },
    { label: 'Window', value: `${years} year${years === 1 ? '' : 's'} (since ${r.since})` },
    { label: 'Subject gross SF', value: `${Math.round(sf).toLocaleString('en-US')} SF (city record)` },
  ];
  if (med != null) inputs.push({ label: 'Median price', value: psf(med) });
  const notes: string[] = [];
  const near = r.chosen.filter((c) => c.why === 'neighborhood').length;
  if (n > near) notes.push(`${n - near} sale${n - near === 1 ? '' : 's'} from outside the neighborhood with a similar income profile (city assessed value per SF within ${Math.round(a.incomeBand * 100)}% of this building's).`);
  if (years > a.compsYears) notes.push(`Fewer than ${MIN_COMPS} like-kind sales in ${a.compsYears} year${a.compsYears === 1 ? '' : 's'}, so the window was widened to ${years} years.`);
  notes.push('Price per gross SF uses the city record\'s gross area, not rentable area. A deed can include more than the building (a portfolio, a partial interest).');
  if (n < MIN_COMPS || med == null) {
    return { ...base, comps: r.chosen, years, since: r.since, value: null, low: null, high: null, grade: 'not graded', summary: `Only ${n} like-kind sale${n === 1 ? '' : 's'} in ${years} years.`, inputs, notes };
  }
  const lo = n >= 4 ? percentile(ppsfs, 0.25)! : Math.min(...ppsfs);
  const hi = n >= 4 ? percentile(ppsfs, 0.75)! : Math.max(...ppsfs);
  const grade: Grade = n >= target && years === a.compsYears ? 'full' : n >= 5 ? 'partial' : 'thin';
  return {
    ...base,
    comps: r.chosen,
    years,
    since: r.since,
    medianPpsf: med,
    value: med * sf,
    low: lo * sf,
    high: hi * sf,
    grade,
    summary: `${n} like-kind sale${n === 1 ? '' : 's'}, median ${psf(med)} × ${Math.round(sf).toLocaleString('en-US')} SF.`,
    inputs,
    notes,
  };
}

// ---------------------------------------------------------------- 2. income

export interface CapStats {
  n: number;
  p25: number;
  median: number;
  p75: number;
}

export interface CapIndex {
  byClass: Map<RecordAssetClass, CapStats>;
  all: CapStats | null;
  /** Pairs left out as outside the plausible range. */
  excluded: number;
  /** Earliest and latest valuation dates used. */
  from: string | null;
  to: string | null;
}

function stats(xs: number[]): CapStats | null {
  if (!xs.length) return null;
  return { n: xs.length, p25: percentile(xs, 0.25)!, median: percentile(xs, 0.5)!, p75: percentile(xs, 0.75)! };
}

/** Cap rates implied by SEC filings: reported NOI ÷ reported appraised value, one per building and valuation. */
export function capRateIndex(loans: SecLoan[], byBbl: Map<string, Building>): CapIndex {
  const seen = new Set<string>();
  const by = new Map<RecordAssetClass, number[]>();
  const all: number[] = [];
  let excluded = 0;
  let from: string | null = null;
  let to: string | null = null;
  for (const l of loans) {
    for (const p of l.properties) {
      if (!p.bbl || !(p.noi && p.noi > 0) || !(p.valuation && p.valuation > 0)) continue;
      const b = byBbl.get(p.bbl);
      if (!b) continue;
      const key = `${p.bbl}|${p.valuation}|${p.valuationDate ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const cap = annualNoi(p, l)!.amount / p.valuation;
      if (cap < CAP_RANGE[0] || cap > CAP_RANGE[1]) {
        excluded++;
        continue;
      }
      all.push(cap);
      by.set(b.assetClass, [...(by.get(b.assetClass) ?? []), cap]);
      if (p.valuationDate) {
        if (!from || p.valuationDate < from) from = p.valuationDate;
        if (!to || p.valuationDate > to) to = p.valuationDate;
      }
    }
  }
  const byClass = new Map<RecordAssetClass, CapStats>();
  for (const [cls, xs] of by) if (xs.length >= MIN_CLASS_POINTS) byClass.set(cls, stats(xs)!);
  return { byClass, all: stats(all), excluded, from, to };
}

export function capRateFor(index: CapIndex, cls: RecordAssetClass, view: CapView): { rate: number; stats: CapStats; scope: 'class' | 'all' } | null {
  const own = index.byClass.get(cls);
  const s = own ?? index.all;
  if (!s) return null;
  const rate = view === 'conservative' ? s.p75 : view === 'aggressive' ? s.p25 : s.median;
  return { rate, stats: s, scope: own ? 'class' : 'all' };
}

export interface AnnualNoi {
  amount: number;
  /** Months the reported figure covers, when known. */
  months: number | null;
  how: 'full year' | 'annualized from the reported period' | 'annualized, period read from the coverage ratio' | 'as reported';
}

/**
 * SEC filings report the most recent NOI, which is often a quarter or half year to date. It is
 * annualized from its reported period when the filing gives the start date. Older snapshots lack
 * it: then, for a loan on one property, the coverage ratio (which does not depend on the period)
 * times the yearly interest gives the yearly NOI, and a reported figure close to a half or a
 * quarter of that (within 12%) is scaled up. Otherwise the figure is used as reported.
 */
export function annualNoi(p: SecLoan['properties'][number], l: Pick<SecLoan, 'balance' | 'rate' | 'properties'>): AnnualNoi | null {
  if (!(p.noi && p.noi > 0)) return null;
  if (p.financialsStart && p.financialsDate) {
    const months = Math.round((Date.parse(p.financialsDate) - Date.parse(p.financialsStart)) / (30.4375 * 86_400_000));
    if (months >= 11 && months <= 13) return { amount: p.noi, months: 12, how: 'full year' };
    if (months >= 1 && months < 11) return { amount: (p.noi * 12) / months, months, how: 'annualized from the reported period' };
  }
  if (p.dscr && p.dscr > 0 && l.balance && l.balance > 0 && l.rate && l.rate > 0 && l.properties.length === 1) {
    const r = (p.dscr * l.balance * l.rate) / p.noi;
    for (const k of [2, 4]) {
      if (Math.abs(r / k - 1) <= 0.12) return { amount: p.noi * k, months: Math.round(12 / k), how: 'annualized, period read from the coverage ratio' };
    }
  }
  return { amount: p.noi, months: null, how: 'as reported' };
}

export interface NoiPoint {
  bbl: string;
  assetClass: RecordAssetClass;
  noi: number;
  assessed: number;
  /** Occupancy 0–100 when known (for the error by vacancy). */
  occupancy: number | null;
  source: 'sec' | 'firm';
}

export interface CalibrationRow {
  label: string;
  n: number;
  /** Median of |estimate − actual| ÷ actual. */
  medianError: number | null;
  /** Share of estimates within 20% of the actual. */
  within20: number | null;
}

export interface IncomeFormula {
  /** NOI ÷ assessed value, by class (median). */
  byClass: Map<RecordAssetClass, { n: number; ratio: number }>;
  all: { n: number; ratio: number } | null;
  /** Error measured by leaving each building out of the fit in turn. */
  overall: CalibrationRow;
  bySource: CalibrationRow[];
  byVacancy: CalibrationRow[];
}

const VACANCY_BANDS: { label: string; test: (occ: number | null) => boolean }[] = [
  { label: 'Occupancy 90% or more', test: (o) => o != null && o >= 90 },
  { label: 'Occupancy 75% to 90%', test: (o) => o != null && o >= 75 && o < 90 },
  { label: 'Occupancy under 75%', test: (o) => o != null && o < 75 },
  { label: 'Occupancy not reported', test: (o) => o == null },
];

function calRow(label: string, errs: number[]): CalibrationRow {
  return { label, n: errs.length, medianError: median(errs), within20: errs.length ? errs.filter((e) => e <= 0.2).length / errs.length : null };
}

/**
 * The income-from-assessment formula: Estimated NOI = assessed value × the median NOI ÷ assessed
 * ratio of the building's asset class (all classes when it has under 5 points). Fitted on every
 * point given, then tested by predicting each point from the others.
 */
export function incomeFormula(points: NoiPoint[]): IncomeFormula {
  const ok = points.filter((p) => p.noi > 0 && p.assessed > 0);
  const ratios = new Map<RecordAssetClass, number[]>();
  for (const p of ok) ratios.set(p.assetClass, [...(ratios.get(p.assetClass) ?? []), p.noi / p.assessed]);
  const allR = ok.map((p) => p.noi / p.assessed);
  const byClass = new Map<RecordAssetClass, { n: number; ratio: number }>();
  for (const [cls, xs] of ratios) if (xs.length >= MIN_CLASS_POINTS) byClass.set(cls, { n: xs.length, ratio: median(xs)! });
  const all = allR.length ? { n: allR.length, ratio: median(allR)! } : null;
  const errs: { p: NoiPoint; err: number }[] = [];
  for (const p of ok) {
    // Leave this point out: drop one copy of its ratio, then predict it from the rest.
    const mine = p.noi / p.assessed;
    const cls = [...(ratios.get(p.assetClass) ?? [])];
    cls.splice(cls.indexOf(mine), 1);
    const rest = [...allR];
    rest.splice(rest.indexOf(mine), 1);
    const r = cls.length >= MIN_CLASS_POINTS ? median(cls) : median(rest);
    if (r == null) continue;
    errs.push({ p, err: Math.abs(p.assessed * r - p.noi) / p.noi });
  }
  const bySource: CalibrationRow[] = [];
  for (const [src, label] of [
    ['sec', 'NOI reported in SEC filings'],
    ['firm', "The firm's own setups"],
  ] as const) {
    const e = errs.filter((x) => x.p.source === src).map((x) => x.err);
    if (e.length) bySource.push(calRow(label, e));
  }
  const byVacancy = VACANCY_BANDS.map((b) => calRow(b.label, errs.filter((x) => b.test(x.p.occupancy)).map((x) => x.err))).filter((r) => r.n > 0);
  return { byClass, all, overall: calRow('All buildings', errs.map((x) => x.err)), bySource, byVacancy };
}

export interface NoiFact {
  amount: number;
  source: 'firm' | 'sec' | 'estimate';
  /** Year or date of the figure. */
  asOf: string | null;
  label: string;
}

/** A firm's own operating figures for one building and year (private to the workspace). */
export interface FirmSetup {
  id: string;
  bbl: string;
  address: string;
  year: number;
  revenue: number;
  expenses: number;
  /** Percent 0–100. */
  occupancy: number | null;
  note: string;
}

export const setupNoi = (s: Pick<FirmSetup, 'revenue' | 'expenses'>) => s.revenue - s.expenses;

export interface IncomeMethod extends MethodResult {
  method: 'income';
  noi: NoiFact | null;
  capRate: number | null;
}

export function incomeAppraisal(subject: Building, noiFact: NoiFact | null, formula: IncomeFormula, index: CapIndex, a: AppraisalAssumptions): IncomeMethod {
  let noi = noiFact;
  if (!noi && subject.assessedTotal && subject.assessedTotal > 0) {
    const f = formula.byClass.get(subject.assetClass) ?? formula.all;
    if (f) noi = { amount: subject.assessedTotal * f.ratio, source: 'estimate', asOf: null, label: `Estimated from the city's assessed value (${money(subject.assessedTotal)} × ${f.ratio.toFixed(3)}, the median NOI ÷ assessed value of ${f.n} buildings)` };
  }
  const cap = capRateFor(index, subject.assetClass, a.capView);
  const base = { method: 'income' as const, noi, capRate: cap?.rate ?? null };
  if (!noi || !(noi.amount > 0)) {
    const why = !(subject.assessedTotal && subject.assessedTotal > 0)
      ? 'No NOI: none reported, and no assessed value to estimate one from.'
      : 'No NOI: none reported, and no reported NOIs are loaded to fit the estimate on (SEC filings or the firm’s setups).';
    return { ...base, value: null, low: null, high: null, grade: 'not graded', summary: why, inputs: [], notes: [] };
  }
  if (!cap) {
    return { ...base, value: null, low: null, high: null, grade: 'not graded', summary: 'No cap rates: no SEC filings with NOI and appraised value are loaded.', inputs: [], notes: [] };
  }
  const err = noi.source === 'estimate' ? (formula.overall.medianError ?? DEFAULT_ESTIMATE_ERROR) : 0;
  const value = noi.amount / cap.rate;
  const low = (noi.amount / cap.stats.p75) * (1 - err);
  const high = (noi.amount / cap.stats.p25) * (1 + err);
  const inputs = [
    { label: 'NOI', value: `${money(noi.amount)}${noi.asOf ? ` (${noi.asOf})` : ''}` },
    { label: 'NOI source', value: noi.label },
    { label: `Cap rate (${a.capView})`, value: `${pct(cap.rate, 2)}, from ${cap.stats.n} ${cap.scope === 'class' ? 'buildings of this type' : 'buildings of all types'}` },
    { label: 'Cap-rate range', value: `${pct(cap.stats.p25, 2)} (aggressive) to ${pct(cap.stats.p75, 2)} (conservative)` },
  ];
  const notes = ['Cap rates are NOI ÷ appraised value as reported in SEC filings, mostly at the loan\'s origination, not today\'s market.'];
  if (noi.source === 'estimate') notes.push(`The NOI is an estimate. Tested on buildings with reported NOI, the formula's median error is ${pct(err, 0)}; the range is widened by that much.`);
  return {
    ...base,
    value,
    low,
    high,
    grade: noi.source === 'estimate' ? 'estimate' : cap.stats.n >= 10 ? 'full' : 'partial',
    summary: `${money(noi.amount)} NOI ÷ ${pct(cap.rate, 2)} cap rate.`,
    inputs,
    notes,
  };
}

// ---------------------------------------------------------------- 3. replacement cost

export interface ReplacementMethod extends MethodResult {
  method: 'replacement';
  parts: { label: string; sf: number; psf: number; cost: number }[];
  remaining: number | null;
  land: number | null;
  airRightsSf: number | null;
  airRightsValue: number | null;
}

export function replacementAppraisal(b: Building, r: ReplacementAssumptions, year: number): ReplacementMethod {
  const base = { method: 'replacement' as const, parts: [] as ReplacementMethod['parts'], remaining: null, land: null, airRightsSf: null, airRightsValue: null };
  const gross = b.grossSf && b.grossSf > 0 ? b.grossSf : null;
  if (!gross) return { ...base, value: null, low: null, high: null, grade: 'not graded', summary: 'No gross SF in the city record.', inputs: [], notes: [] };
  if (!b.yearBuilt) return { ...base, value: null, low: null, high: null, grade: 'not graded', summary: 'No year built in the city record, so wear cannot be worked out.', inputs: [], notes: [] };
  if (!(b.lotArea && b.lotArea > 0)) return { ...base, value: null, low: null, high: null, grade: 'not graded', summary: 'No lot area in the city record, so the land cannot be valued.', inputs: [], notes: [] };
  let office = Math.max(0, b.officeSf ?? 0);
  let retail = Math.max(0, b.retailSf ?? 0);
  let res = Math.max(0, b.resSf ?? 0);
  const named = office + retail + res;
  if (named > gross) {
    const k = gross / named;
    office *= k;
    retail *= k;
    res *= k;
  }
  const other = Math.max(0, gross - office - retail - res);
  const parts = [
    { label: 'Office', sf: office, psf: r.officePsf },
    { label: 'Retail', sf: retail, psf: r.retailPsf },
    { label: 'Residential', sf: res, psf: r.residentialPsf },
    { label: 'Other', sf: other, psf: r.otherPsf },
  ]
    .filter((p) => p.sf > 0)
    .map((p) => ({ ...p, cost: p.sf * p.psf }));
  const newCost = parts.reduce((s, p) => s + p.cost, 0);
  const effYear = b.yearAltered && b.yearAltered > b.yearBuilt ? Math.round((b.yearBuilt + b.yearAltered) / 2) : b.yearBuilt;
  const age = Math.max(0, year - effYear);
  const remaining = Math.max(r.minRemaining, 1 - age / r.lifeYears);
  const building = newCost * remaining;
  const allowed = Math.max(b.residFar ?? 0, b.commFar ?? 0, b.facilFar ?? 0);
  const far = allowed > 0 ? allowed : (b.builtFar ?? 0);
  const land = b.lotArea * far * r.landPerBuildableSf;
  const airRightsSf = allowed > 0 && b.builtFar != null ? Math.max(0, (allowed - b.builtFar) * b.lotArea) : null;
  const airRightsValue = airRightsSf != null ? airRightsSf * r.landPerBuildableSf : null;
  const value = land + building;
  return {
    ...base,
    parts,
    remaining,
    land,
    airRightsSf,
    airRightsValue,
    value,
    low: value * 0.75,
    high: value * 1.25,
    grade: 'assumption',
    summary: `Building ${money(building)} after wear, plus land ${money(land)}.`,
    inputs: [
      ...parts.map((p) => ({ label: `${p.label} ${Math.round(p.sf).toLocaleString('en-US')} SF`, value: `${money(p.cost)} new at ${psf(p.psf)}` })),
      { label: 'Wear', value: `${Math.round((1 - remaining) * 100)}% (effective age ${age} years of ${r.lifeYears}${effYear !== b.yearBuilt ? `, built ${b.yearBuilt}, altered ${b.yearAltered}` : ''})` },
      { label: 'Land', value: `${Math.round(b.lotArea).toLocaleString('en-US')} SF lot × FAR ${far} × ${psf(r.landPerBuildableSf)} buildable` },
      ...(airRightsSf ? [{ label: 'Of which unused air rights', value: `${Math.round(airRightsSf).toLocaleString('en-US')} SF, ${money(airRightsValue!)}` }] : []),
    ],
    notes: ['Every cost here is a screening assumption: edit them on Market → Appraisal setup. The range is ±25%.'],
  };
}

// ---------------------------------------------------------------- blend

export interface Appraisal {
  bbl: string;
  comps: CompsMethod;
  income: IncomeMethod;
  replacement: ReplacementMethod;
  value: number | null;
  low: number | null;
  high: number | null;
  /** The weights actually used (methods not graded drop out; the rest are rescaled to 100%). */
  weights: Partial<Record<AppraisalMethod, number>>;
  /** Plain words on what the blend rests on. */
  summary: string;
  /** The lender's appraisal reported in SEC filings, for reference (not part of the blend). */
  reported: { amount: number; date: string | null } | null;
}

export function blend(methods: MethodResult[], weights: Record<AppraisalMethod, number>): Pick<Appraisal, 'value' | 'low' | 'high' | 'weights' | 'summary'> {
  const used = methods.filter((m) => m.value != null && m.value > 0 && (weights[m.method] ?? 0) > 0);
  const sum = used.reduce((s, m) => s + weights[m.method], 0);
  if (!used.length || sum <= 0) return { value: null, low: null, high: null, weights: {}, summary: 'Not graded: no method had the inputs it needs.' };
  const w = Object.fromEntries(used.map((m) => [m.method, weights[m.method] / sum])) as Partial<Record<AppraisalMethod, number>>;
  const mix = (f: (m: MethodResult) => number) => used.reduce((s, m) => s + w[m.method]! * f(m), 0);
  return {
    value: mix((m) => m.value!),
    low: mix((m) => m.low ?? m.value!),
    high: mix((m) => m.high ?? m.value!),
    weights: w,
    summary: used.map((m) => `${METHOD_LABEL[m.method]} ${Math.round(w[m.method]! * 100)}%`).join(' · '),
  };
}

export interface AppraisalContext {
  pool: CompPoolItem[];
  capIndex: CapIndex;
  formula: IncomeFormula;
  /** The best NOI for each building: the firm's own, else SEC. */
  noiByBbl: Map<string, NoiFact>;
  /** The latest appraised value in SEC filings, per building (one-property loans only). */
  reportedByBbl: Map<string, { amount: number; date: string | null }>;
  assumptions: AppraisalAssumptions;
  now: string;
}

export interface AppraisalInput {
  buildings: Building[];
  byBbl: Map<string, Building>;
  documents: RecordedDocument[];
  sales: RecordedSale[];
  loans: SecLoan[];
  /** Latest reported occupancy (0–100) by building, for the formula's error by vacancy. */
  occupancyByBbl?: Map<string, number>;
  setups?: FirmSetup[];
  assumptions?: AppraisalAssumptions;
  now: string;
}

/** Everything the per-building appraisal shares: the comp pool, the cap-rate index, the formula and the NOIs. */
export function appraisalContext(i: AppraisalInput): AppraisalContext {
  const a = i.assumptions ?? DEFAULT_APPRAISAL;
  const points: NoiPoint[] = [];
  const noiByBbl = new Map<string, NoiFact>();
  // SEC: the latest reported NOI per building.
  const secBest = new Map<string, { noi: AnnualNoi; asOf: string; occ: number | null }>();
  for (const l of i.loans) {
    for (const p of l.properties) {
      if (!p.bbl || !(p.noi && p.noi > 0) || !i.byBbl.has(p.bbl)) continue;
      const asOf = p.financialsDate ?? l.periodEnd ?? '';
      const cur = secBest.get(p.bbl);
      if (!cur || asOf > cur.asOf) secBest.set(p.bbl, { noi: annualNoi(p, l)!, asOf, occ: p.occupancy != null ? p.occupancy * 100 : null });
    }
  }
  for (const [bbl, s] of secBest) {
    const b = i.byBbl.get(bbl)!;
    const how = s.noi.how === 'full year' || s.noi.how === 'as reported' ? '' : ` (${s.noi.months}-month figure ${s.noi.how})`;
    noiByBbl.set(bbl, { amount: s.noi.amount, source: 'sec', asOf: s.asOf || null, label: `Reported in SEC filings${how}` });
    if (b.assessedTotal && b.assessedTotal > 0) points.push({ bbl, assetClass: b.assetClass, noi: s.noi.amount, assessed: b.assessedTotal, occupancy: s.occ ?? i.occupancyByBbl?.get(bbl) ?? null, source: 'sec' });
  }
  // The firm's own: the latest year per building wins over SEC.
  const firmBest = new Map<string, FirmSetup>();
  for (const s of i.setups ?? []) {
    if (!i.byBbl.has(s.bbl) || !(setupNoi(s) > 0)) continue;
    const cur = firmBest.get(s.bbl);
    if (!cur || s.year > cur.year) firmBest.set(s.bbl, s);
    const b = i.byBbl.get(s.bbl)!;
    if (b.assessedTotal && b.assessedTotal > 0) points.push({ bbl: s.bbl, assetClass: b.assetClass, noi: setupNoi(s), assessed: b.assessedTotal, occupancy: s.occupancy ?? i.occupancyByBbl?.get(s.bbl) ?? null, source: 'firm' });
  }
  for (const [bbl, s] of firmBest) noiByBbl.set(bbl, { amount: setupNoi(s), source: 'firm', asOf: String(s.year), label: "The firm's own setup" });
  const reportedByBbl = new Map<string, { amount: number; date: string | null }>();
  for (const l of i.loans) {
    if (l.properties.length !== 1) continue;
    const p = l.properties[0];
    if (!p.bbl || !(p.valuation && p.valuation > 0)) continue;
    const cur = reportedByBbl.get(p.bbl);
    if (!cur || (p.valuationDate ?? '') > (cur.date ?? '')) reportedByBbl.set(p.bbl, { amount: p.valuation, date: p.valuationDate });
  }
  return {
    reportedByBbl,
    pool: buildCompPool(i.byBbl, i.documents, i.sales),
    capIndex: capRateIndex(i.loans, i.byBbl),
    formula: incomeFormula(points),
    noiByBbl,
    assumptions: a,
    now: i.now,
  };
}

export function appraise(b: Building, ctx: AppraisalContext): Appraisal {
  const a = ctx.assumptions;
  const comps = compsAppraisal(b, ctx.pool, a, ctx.now);
  const income = incomeAppraisal(b, ctx.noiByBbl.get(b.bbl) ?? null, ctx.formula, ctx.capIndex, a);
  const replacement = replacementAppraisal(b, a.replacement, Number(ctx.now.slice(0, 4)));
  return { bbl: b.bbl, comps, income, replacement, ...blend([comps, income, replacement], a.weights), reported: ctx.reportedByBbl.get(b.bbl) ?? null };
}

/** Assumptions read back from storage: anything missing or out of range falls back to the default. */
export function normalizeAssumptions(raw: unknown): AppraisalAssumptions {
  const d = DEFAULT_APPRAISAL;
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<AppraisalAssumptions>;
  const n = (v: unknown, f: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : f);
  const w = (o.weights ?? {}) as Partial<Record<AppraisalMethod, number>>;
  const r = (o.replacement ?? {}) as Partial<ReplacementAssumptions>;
  return {
    weights: { comps: n(w.comps, d.weights.comps, 0, 1), income: n(w.income, d.weights.income, 0, 1), replacement: n(w.replacement, d.weights.replacement, 0, 1) },
    compsTarget: Math.round(n(o.compsTarget, d.compsTarget, 3, 30)),
    compsYears: Math.round(n(o.compsYears, d.compsYears, 1, 3)),
    neighborhoodMiles: n(o.neighborhoodMiles, d.neighborhoodMiles, 0.1, 3),
    incomeBand: n(o.incomeBand, d.incomeBand, 0.05, 1),
    capView: o.capView === 'conservative' || o.capView === 'aggressive' ? o.capView : 'mid',
    replacement: {
      officePsf: n(r.officePsf, d.replacement.officePsf, 50, 5000),
      retailPsf: n(r.retailPsf, d.replacement.retailPsf, 50, 5000),
      residentialPsf: n(r.residentialPsf, d.replacement.residentialPsf, 50, 5000),
      otherPsf: n(r.otherPsf, d.replacement.otherPsf, 50, 5000),
      landPerBuildableSf: n(r.landPerBuildableSf, d.replacement.landPerBuildableSf, 0, 10000),
      lifeYears: n(r.lifeYears, d.replacement.lifeYears, 10, 200),
      minRemaining: n(r.minRemaining, d.replacement.minRemaining, 0, 1),
    },
  };
}
