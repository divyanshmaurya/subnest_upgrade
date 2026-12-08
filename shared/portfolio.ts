// Portfolio: the buildings a workspace owns. Each asset keeps what the user entered (rent roll,
// loans, partners, quarterly cash flows) apart from what the public record says (facts, reported
// occupancy, securitized loans shown for reference). Everything here is pure arithmetic on those
// inputs; nothing is invented. Stored as JSON in the Supabase `assets` table.

import { annualDebtService, annualRent, isLeased, rentRollTotals, remainingTermYears } from './deal.js';
import { addMonths, isIsoDate, toUtcMs, yearOf } from './dates.js';
import { toIsoDate, toNumber } from './normalize.js';
import type { PipelineDeal } from './pipeline.js';
import type { Building, BuildingReport, RecordedDocument, SecLoan, StorefrontSummary } from './records/types.js';
import type { RentRollRow } from './types.js';
import type { WaterfallTier } from './waterfall.js';

// ------------------------------------------------------------------ types

export type RentableSfSource = 'user' | 'sec' | 'pipeline';

export const RENTABLE_SF_SOURCE_LABEL: Record<RentableSfSource, string> = {
  user: 'Entered by your team',
  sec: 'Reported in an SEC loan filing',
  pipeline: 'From the pipeline underwriting',
};

export interface AssetLoan {
  id: string;
  lender: string;
  /** Outstanding balance. */
  balance: number | null;
  /** Annual interest rate, 0..1. */
  rate: number | null;
  /** ISO date. */
  maturity: string | null;
  /** 0 or null = interest-only. */
  amortYears: number | null;
  /** Interest-only months from origination. */
  ioMonths: number | null;
  /** ISO date; with ioMonths, tells when amortization starts. */
  originated?: string | null;
}

export interface PartnerContribution {
  date: string;
  amount: number;
}

export interface Partner {
  id: string;
  name: string;
  role: 'LP' | 'GP';
  contributions: PartnerContribution[];
}

export interface AssetPeriod {
  id: string;
  /** e.g. "Q3 2026". */
  label: string;
  /** Quarter end, ISO. */
  date: string;
  noi: number | null;
  collections: number | null;
  /** Cash distributed to partners in the period (runs through the waterfall). */
  distributions: number | null;
  opex?: number | null;
}

export interface AssetBaseline {
  fromDealId: string;
  /** 0..1 */
  occupancy: number | null;
  noi: number | null;
  price: number | null;
}

/** A securitized loan on the building in public filings. Reference only, never counted as debt. */
export interface SecuritizedLoanRef {
  id: string;
  trust: string;
  filingUrl: string;
  balance: number | null;
  rate: number | null;
  maturity: string | null;
  periodEnd: string | null;
  paymentStatus: string | null;
  reportedOccupancy: number | null;
  reportedNoi: number | null;
  financialsDate: string | null;
  reportedDscr: number | null;
  rentableSf: number | null;
  valuation: number | null;
  valuationDate: string | null;
}

export interface AssetPublicRecord {
  /** When the snapshot was taken from the public record (ISO). */
  takenAt: string;
  yearBuilt: number | null;
  floors: number | null;
  bldgClass: string | null;
  zoning: string | null;
  /** City benchmarking, self-reported, 0..1. */
  reportedOccupancy: { value: number; year: number; source: string } | null;
  securitizedLoans: SecuritizedLoanRef[];
  lastDeed: { date: string | null; amount: number | null; docId: string } | null;
  lastMortgage: { date: string | null; amount: number | null; docId: string } | null;
  storefronts: { year: number; storefronts: number; vacant: number } | null;
}

export interface SuiteListing {
  published: boolean;
  askingRent: number | null;
  features: string;
}

export interface Asset {
  id: string;
  bbl: string | null;
  address: string;
  name: string;
  assetClass: string;
  submarket: string | null;
  /** Gross SF (city record). Never overwritten by rentable SF. */
  grossSf: number | null;
  rentableSf: number | null;
  rentableSfSource: RentableSfSource | null;
  purchasePrice: number | null;
  acquiredOn: string | null;
  /** Value the team carries the asset at, for LTV. Null = use the purchase price. */
  currentValue?: number | null;
  rentRoll: RentRollRow[];
  /** Rent roll as-of date (ISO). */
  rentRollDate?: string | null;
  loans: AssetLoan[];
  partners: Partner[];
  periods: AssetPeriod[];
  waterfall: { prefRate: number; tiers: WaterfallTier[] };
  baseline?: AssetBaseline;
  publicRecord?: AssetPublicRecord | null;
  /** Leasing settings per rent-roll row: publish switch, asking rent (null = upon request), features. */
  availability?: Record<string, SuiteListing>;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

// ------------------------------------------------------------------ ids and constructors

let seq = 0;
export function newPortfolioId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function emptyAsset(o: { id: string; name: string; address?: string; now: string }): Asset {
  return {
    id: o.id,
    bbl: null,
    address: o.address ?? '',
    name: o.name,
    assetClass: '',
    submarket: null,
    grossSf: null,
    rentableSf: null,
    rentableSfSource: null,
    purchasePrice: null,
    acquiredOn: null,
    currentValue: null,
    rentRoll: [],
    rentRollDate: null,
    loans: [],
    partners: [],
    periods: [],
    waterfall: { prefRate: 0, tiers: [] },
    publicRecord: null,
    notes: '',
    createdAt: o.now,
    updatedAt: o.now,
  };
}

const ASSET_CLASS_TEXT: Record<string, string> = {
  office: 'Office',
  retail: 'Retail',
  mixed_use: 'Mixed use',
  hotel: 'Hotel',
  multifamily: 'Multifamily',
  industrial: 'Industrial',
  other: 'Other',
};

/** The public-record tables a building's page reads, keyed by BBL (RecordsData fits this shape). */
export interface BuildingRecords {
  reportsByBbl?: Map<string, BuildingReport[]>;
  loansByBbl?: Map<string, SecLoan[]>;
  docsByBbl?: Map<string, RecordedDocument[]>;
  storefrontsByBbl?: Map<string, StorefrontSummary>;
}

function latestDoc(docs: RecordedDocument[], cls: RecordedDocument['docClass']) {
  const d = docs
    .filter((x) => x.docClass === cls)
    .sort((a, b) => (b.recordedOn ?? b.documentDate ?? '').localeCompare(a.recordedOn ?? a.documentDate ?? ''))[0];
  return d ? { date: d.recordedOn ?? d.documentDate, amount: d.amount, docId: d.id } : null;
}

export function securitizedRef(l: SecLoan, bbl: string): SecuritizedLoanRef {
  const p = l.properties.find((x) => x.bbl === bbl) ?? l.properties[0];
  return {
    id: l.id,
    trust: l.trust,
    filingUrl: l.filingUrl,
    balance: l.balance,
    rate: l.rate,
    maturity: l.maturity,
    periodEnd: l.periodEnd,
    paymentStatus: l.paymentStatusLabel ?? l.paymentStatus,
    reportedOccupancy: p?.occupancy ?? null,
    reportedNoi: p?.noi ?? null,
    financialsDate: p?.financialsDate ?? null,
    reportedDscr: p?.dscr ?? null,
    rentableSf: p?.rentableSf ?? null,
    valuation: p?.valuation ?? null,
    valuationDate: p?.valuationDate ?? null,
  };
}

/**
 * A new asset from a building in the public record. Facts, reported occupancy, recorded deeds and
 * mortgages, storefronts and any securitized loan (as a reference, not as the asset's debt) fill
 * in; financials stay blank until the user enters them.
 */
export function assetFromBuilding(b: Building, records: BuildingRecords | null | undefined, o: { id: string; now: string }): Asset {
  const reports = records?.reportsByBbl?.get(b.bbl) ?? [];
  const latestReport = [...reports].filter((r) => r.occupancy != null).sort((x, y) => y.year - x.year)[0];
  const loans = records?.loansByBbl?.get(b.bbl) ?? [];
  const docs = records?.docsByBbl?.get(b.bbl) ?? [];
  const store = records?.storefrontsByBbl?.get(b.bbl) ?? null;
  const refs = loans.map((l) => securitizedRef(l, b.bbl));
  const secRsf = refs.map((r) => r.rentableSf).find((x): x is number => x != null && x > 0) ?? null;
  const a = emptyAsset({ id: o.id, name: b.address, address: b.address, now: o.now });
  return {
    ...a,
    bbl: b.bbl,
    assetClass: ASSET_CLASS_TEXT[b.assetClass] ?? b.assetClass,
    submarket: b.submarket,
    grossSf: b.grossSf != null && b.grossSf > 0 ? b.grossSf : null,
    rentableSf: secRsf,
    rentableSfSource: secRsf != null ? 'sec' : null,
    publicRecord: {
      takenAt: o.now,
      yearBuilt: b.yearBuilt && b.yearBuilt > 0 ? b.yearBuilt : null,
      floors: b.floors && b.floors > 0 ? b.floors : null,
      bldgClass: b.bldgClass || null,
      zoning: b.zoning,
      reportedOccupancy: latestReport
        ? { value: (latestReport.occupancy as number) / 100, year: latestReport.year, source: 'City energy benchmarking (Local Law 84), self-reported' }
        : null,
      securitizedLoans: refs,
      lastDeed: latestDoc(docs, 'deed'),
      lastMortgage: latestDoc(docs, 'mortgage'),
      storefronts: store ? { year: store.year, storefronts: store.storefronts, vacant: store.vacant } : null,
    },
  };
}

/** A closed pipeline deal moved to the portfolio, carrying its underwriting as the baseline. */
export function assetFromDeal(deal: PipelineDeal, o: { id: string; now: string }): Asset {
  const a = emptyAsset({ id: o.id, name: deal.name, address: deal.name, now: o.now });
  return {
    ...a,
    bbl: deal.bbl ?? null,
    assetClass: deal.assetType,
    submarket: deal.submarket,
    grossSf: deal.grossSf != null && deal.grossSf > 0 ? deal.grossSf : null,
    rentableSf: deal.rsf != null && deal.rsf > 0 ? deal.rsf : null,
    rentableSfSource: deal.rsf != null && deal.rsf > 0 ? 'pipeline' : null,
    purchasePrice: deal.price,
    baseline: { fromDealId: deal.id, occupancy: deal.occupancy, noi: deal.noi, price: deal.price },
  };
}

// ------------------------------------------------------------------ per-asset figures

export type NoiSource = 'period' | 'rentRoll';

export interface AssetFigures {
  /** Leased SF ÷ rent-roll SF, 0..1; null without a rent roll. */
  occupancy: number | null;
  rentRollSf: number;
  leasedSf: number;
  annualRent: number;
  /** Annual in-place NOI. */
  noi: number | null;
  noiSource: NoiSource | null;
  noiNote: string | null;
  debt: number;
  annualDebtService: number;
  /** Value used for LTV (current value, else purchase price). */
  value: number | null;
  valueSource: 'current' | 'purchase' | null;
}

export function latestPeriod(a: Pick<Asset, 'periods'>, asOf?: string): AssetPeriod | null {
  const ps = a.periods.filter((p) => isIsoDate(p.date) && (!asOf || p.date <= asOf)).sort((x, y) => y.date.localeCompare(x.date));
  return ps[0] ?? null;
}

/** True while the loan is interest-only at the date. */
export function isInterestOnly(l: AssetLoan, asOf: string): boolean {
  if (!l.amortYears || l.amortYears <= 0) return true;
  if (!l.ioMonths || l.ioMonths <= 0) return false;
  if (!l.originated || !isIsoDate(l.originated)) return true;
  return asOf < addMonths(l.originated, l.ioMonths);
}

export function loanDebtService(l: AssetLoan, asOf: string): number {
  if (!l.balance || l.balance <= 0 || l.rate == null) return 0;
  return annualDebtService(l.balance, l.rate, isInterestOnly(l, asOf) ? 0 : (l.amortYears ?? 0));
}

export function assetFigures(a: Asset, asOf: string): AssetFigures {
  const t = rentRollTotals(a.rentRoll);
  const p = latestPeriod(a, asOf);
  let noi: number | null = null;
  let noiSource: NoiSource | null = null;
  let noiNote: string | null = null;
  if (p && p.noi != null) {
    noi = p.noi * 4;
    noiSource = 'period';
    noiNote = `${p.label || p.date} NOI × 4`;
  } else if (t.annualRent > 0) {
    noi = t.annualRent;
    noiSource = 'rentRoll';
    noiNote = 'Annual base rent on the rent roll; no operating expenses entered yet';
  }
  const debt = a.loans.reduce((s, l) => s + Math.max(0, l.balance ?? 0), 0);
  const value = a.currentValue != null && a.currentValue > 0 ? a.currentValue : a.purchasePrice != null && a.purchasePrice > 0 ? a.purchasePrice : null;
  return {
    occupancy: t.totalSf > 0 ? t.leasedSf / t.totalSf : null,
    rentRollSf: t.totalSf,
    leasedSf: t.leasedSf,
    annualRent: t.annualRent,
    noi,
    noiSource,
    noiNote,
    debt,
    annualDebtService: a.loans.reduce((s, l) => s + loanDebtService(l, asOf), 0),
    value,
    valueSource: value == null ? null : a.currentValue != null && a.currentValue > 0 ? 'current' : 'purchase',
  };
}

export interface DebtMetrics {
  dscr: number | null;
  debtYield: number | null;
  ltv: number | null;
}

export function debtMetrics(f: AssetFigures): DebtMetrics {
  return {
    dscr: f.noi != null && f.annualDebtService > 0 ? f.noi / f.annualDebtService : null,
    debtYield: f.noi != null && f.debt > 0 ? f.noi / f.debt : null,
    ltv: f.value != null && f.value > 0 && f.debt > 0 ? f.debt / f.value : null,
  };
}

// ------------------------------------------------------------------ rollup

export interface PortfolioRollup {
  buildings: number;
  /** Gross SF (city record), summed where known. */
  grossSf: number;
  /** Rentable SF, summed where known (any source). */
  rentableSf: number;
  /** Leased SF ÷ rent-roll SF across assets with a rent roll. */
  occupancy: number | null;
  occupancyAssets: number;
  /** Annual in-place NOI across assets that have one. */
  noi: number | null;
  noiAssets: number;
  /** Remaining lease term weighted by annual rent, years. */
  walt: number | null;
  debt: number;
  /** Balance-weighted interest rate across loans with a balance and a rate. */
  weightedRate: number | null;
  /** Balance maturing on or before as-of + 24 months (including any already past maturity). */
  maturing24: number;
  maturing24Loans: number;
}

export function portfolioRollup(assets: Asset[], asOf: string): PortfolioRollup {
  let grossSf = 0;
  let rentableSf = 0;
  let rrSf = 0;
  let leased = 0;
  let occAssets = 0;
  let noi = 0;
  let noiAssets = 0;
  let debt = 0;
  let rateNum = 0;
  let rateDen = 0;
  let maturing24 = 0;
  let maturing24Loans = 0;
  let wNum = 0;
  let wDen = 0;
  const horizon = addMonths(asOf, 24);
  for (const a of assets) {
    const f = assetFigures(a, asOf);
    grossSf += a.grossSf ?? 0;
    rentableSf += a.rentableSf ?? 0;
    if (f.rentRollSf > 0) {
      rrSf += f.rentRollSf;
      leased += f.leasedSf;
      occAssets += 1;
    }
    if (f.noi != null) {
      noi += f.noi;
      noiAssets += 1;
    }
    for (const r of a.rentRoll) {
      if (!isLeased(r)) continue;
      const y = remainingTermYears(r, asOf);
      const w = annualRent(r);
      if (y == null || w <= 0) continue;
      wNum += y * w;
      wDen += w;
    }
    for (const l of a.loans) {
      const bal = Math.max(0, l.balance ?? 0);
      debt += bal;
      if (bal > 0 && l.rate != null) {
        rateNum += bal * l.rate;
        rateDen += bal;
      }
      if (bal > 0 && l.maturity && isIsoDate(l.maturity) && l.maturity <= horizon) {
        maturing24 += bal;
        maturing24Loans += 1;
      }
    }
  }
  return {
    buildings: assets.length,
    grossSf,
    rentableSf,
    occupancy: rrSf > 0 ? leased / rrSf : null,
    occupancyAssets: occAssets,
    noi: noiAssets > 0 ? noi : null,
    noiAssets,
    walt: wDen > 0 ? wNum / wDen : null,
    debt,
    weightedRate: rateDen > 0 ? rateNum / rateDen : null,
    maturing24,
    maturing24Loans,
  };
}

export interface ExpirationBucket {
  year: number;
  sf: number;
  rent: number;
  leases: number;
}

/** Leased SF and rent expiring per calendar year across assets; past-due expiries count in the as-of year. */
export function leaseExpirationsByYear(assets: Pick<Asset, 'rentRoll'>[], asOf: string): ExpirationBucket[] {
  const start = yearOf(asOf);
  const map = new Map<number, ExpirationBucket>();
  for (const a of assets)
    for (const r of a.rentRoll) {
      if (!isLeased(r) || !r.leaseEnd || !isIsoDate(r.leaseEnd)) continue;
      const y = Math.max(start, yearOf(r.leaseEnd));
      const b = map.get(y) ?? { year: y, sf: 0, rent: 0, leases: 0 };
      b.sf += r.sf ?? 0;
      b.rent += annualRent(r);
      b.leases += 1;
      map.set(y, b);
    }
  if (map.size === 0) return [];
  const last = Math.max(...map.keys());
  const out: ExpirationBucket[] = [];
  for (let y = start; y <= last; y++) out.push(map.get(y) ?? { year: y, sf: 0, rent: 0, leases: 0 });
  return out;
}

export interface MaturityRung {
  year: number;
  balance: number;
  loans: { assetId: string; assetName: string; lender: string; balance: number; maturity: string; rate: number | null }[];
}

/** Loan balances by maturity year; loans already past maturity fall in the as-of year. */
export function debtMaturityLadder(assets: Pick<Asset, 'id' | 'name' | 'loans'>[], asOf: string): MaturityRung[] {
  const start = yearOf(asOf);
  const map = new Map<number, MaturityRung>();
  for (const a of assets)
    for (const l of a.loans) {
      const bal = Math.max(0, l.balance ?? 0);
      if (bal <= 0 || !l.maturity || !isIsoDate(l.maturity)) continue;
      const y = Math.max(start, yearOf(l.maturity));
      const r = map.get(y) ?? { year: y, balance: 0, loans: [] };
      r.balance += bal;
      r.loans.push({ assetId: a.id, assetName: a.name, lender: l.lender, balance: bal, maturity: l.maturity, rate: l.rate });
      map.set(y, r);
    }
  return [...map.values()].sort((a, b) => a.year - b.year);
}

export interface TopTenant {
  tenant: string;
  rent: number;
  sf: number;
  /** Share of portfolio in-place rent, 0..1. */
  share: number;
  assets: string[];
}

/** Tenants by share of in-place rent across the portfolio (same name in several buildings combined). */
export function topTenants(assets: Pick<Asset, 'name' | 'rentRoll'>[], limit = 10): TopTenant[] {
  const map = new Map<string, TopTenant>();
  let total = 0;
  for (const a of assets)
    for (const r of a.rentRoll) {
      if (!isLeased(r)) continue;
      const rent = annualRent(r);
      if (rent <= 0) continue;
      total += rent;
      const key = r.tenant.trim().toLowerCase();
      const t = map.get(key) ?? { tenant: r.tenant.trim(), rent: 0, sf: 0, share: 0, assets: [] };
      t.rent += rent;
      t.sf += r.sf ?? 0;
      if (!t.assets.includes(a.name)) t.assets.push(a.name);
      map.set(key, t);
    }
  if (total <= 0) return [];
  return [...map.values()]
    .map((t) => ({ ...t, share: t.rent / total }))
    .sort((a, b) => b.rent - a.rent)
    .slice(0, limit);
}

// ------------------------------------------------------------------ rent-roll paste

export interface RowError {
  /** 1-based line number in the pasted text. */
  line: number;
  message: string;
  text: string;
}

export interface RentRollParse {
  rows: RentRollRow[];
  errors: RowError[];
  /** Column found for each field, or null. */
  columns: Record<RentRollColumn, number | null>;
  delimiter: 'tab' | 'comma' | null;
}

export type RentRollColumn = 'suite' | 'floor' | 'tenant' | 'sf' | 'rentPsf' | 'leaseStart' | 'leaseEnd';

const HEADER_WORDS: Record<RentRollColumn, RegExp> = {
  suite: /^(suite|unit|space|suite\s*#|unit\s*#|suite\s*no\.?)$/,
  floor: /^(floor|fl\.?|flr|level)$/,
  tenant: /^(tenant|tenant\s*name|lessee|occupant|name)$/,
  sf: /^(sf|rsf|nrsf|square\s*feet|sq\.?\s*ft\.?|area|size|rentable\s*sf|leased\s*sf|area\s*\(sf\))$/,
  rentPsf: /^(rent\s*(per|\/)\s*sf|rent\s*psf|\$\s*\/\s*sf|psf|base\s*rent\s*(psf|\/\s*sf|per\s*sf)|rent\s*\(\$\/sf\)|rate|rent\/sf\/yr|annual\s*rent\s*psf)$/,
  leaseStart: /^(start|lease\s*start|commencement|commencement\s*date|start\s*date|lease\s*commencement)$/,
  leaseEnd: /^(end|lease\s*end|expiration|expiry|expiration\s*date|end\s*date|lease\s*expiration|expires)$/,
};

const VACANT_RE = /^(vacant|available|-|—|–)?$/i;

/** Splits one CSV line, honoring double quotes. */
function splitCsv(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

const normHeader = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ').replace(/[:*]$/, '');

/** Dates as Excel or CSV writes them: ISO, M/D/YYYY, M/D/YY, YYYY-MM. */
function parseDate(s: string): string | null {
  return toIsoDate(s.trim());
}

export interface RowCheck {
  row: RentRollRow | null;
  errors: string[];
}

/**
 * Validates one rent-roll row (from a paste or from the AI) and returns a clean row or the reasons
 * it was refused. A row is vacant when the tenant is blank or says Vacant/Available.
 */
export function validateRentRollRow(
  raw: { suite?: unknown; floor?: unknown; tenant?: unknown; sf?: unknown; rentPsf?: unknown; leaseStart?: unknown; leaseEnd?: unknown; vacant?: unknown },
  id: string,
  quote: string,
): RowCheck {
  const errors: string[] = [];
  const s = (v: unknown) => (v == null ? '' : String(v).trim());
  const tenantRaw = s(raw.tenant);
  const vacant = raw.vacant === true || VACANT_RE.test(tenantRaw) || /^(vacant|available)\b/i.test(tenantRaw);
  const sf = typeof raw.sf === 'number' ? raw.sf : toNumber(s(raw.sf));
  if (sf == null) errors.push('SF is missing or not a number');
  else if (sf <= 0) errors.push('SF must be more than 0');
  else if (sf > 5_000_000) errors.push('SF is larger than any single lease');
  let rentPsf: number | null = null;
  let leaseStart: string | null = null;
  let leaseEnd: string | null = null;
  if (!vacant) {
    rentPsf = typeof raw.rentPsf === 'number' ? raw.rentPsf : toNumber(s(raw.rentPsf));
    if (rentPsf == null) errors.push('Rent per SF is missing or not a number');
    else if (rentPsf < 0) errors.push('Rent per SF is negative');
    else if (rentPsf > 2_000) errors.push('Rent per SF looks like annual rent, not rent per SF');
    const st = s(raw.leaseStart);
    const en = s(raw.leaseEnd);
    if (st) {
      leaseStart = parseDate(st);
      if (!leaseStart) errors.push(`Start date "${st}" is not a date (use YYYY-MM-DD or M/D/YYYY)`);
    }
    if (en) {
      leaseEnd = parseDate(en);
      if (!leaseEnd) errors.push(`End date "${en}" is not a date (use YYYY-MM-DD or M/D/YYYY)`);
    } else errors.push('End date is missing');
    if (leaseStart && leaseEnd && toUtcMs(leaseEnd) <= toUtcMs(leaseStart)) errors.push('End date is not after the start date');
  }
  if (errors.length) return { row: null, errors };
  return {
    row: {
      id,
      suite: s(raw.suite),
      floor: s(raw.floor),
      tenant: vacant ? 'Vacant' : tenantRaw,
      vacant,
      sf,
      rentPsf,
      leaseStart,
      leaseEnd,
      quote,
      confidence: 'high',
    },
    errors: [],
  };
}

/**
 * Parses rows pasted from Excel (tab-separated) or a CSV file (comma-separated) with a header
 * row: suite, floor, tenant, SF, rent per SF, start, end. Every row is validated; rows with a
 * problem are left out and listed with their line number.
 */
export function parseRentRollPaste(text: string, idPrefix = 'rr'): RentRollParse {
  const columns: Record<RentRollColumn, number | null> = { suite: null, floor: null, tenant: null, sf: null, rentPsf: null, leaseStart: null, leaseEnd: null };
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const first = lines.findIndex((l) => l.trim() !== '');
  if (first < 0) return { rows: [], errors: [{ line: 1, message: 'Nothing was pasted', text: '' }], columns, delimiter: null };
  const delimiter: 'tab' | 'comma' = lines[first].includes('\t') ? 'tab' : 'comma';
  const split = (l: string) => (delimiter === 'tab' ? l.split('\t').map((x) => x.trim()) : splitCsv(l));
  const header = split(lines[first]).map(normHeader);
  (Object.keys(HEADER_WORDS) as RentRollColumn[]).forEach((k) => {
    const i = header.findIndex((h) => HEADER_WORDS[k].test(h));
    columns[k] = i >= 0 ? i : null;
  });
  const errors: RowError[] = [];
  const missing = (['tenant', 'sf', 'rentPsf', 'leaseEnd'] as RentRollColumn[]).filter((k) => columns[k] == null);
  if (missing.length) {
    const names: Record<RentRollColumn, string> = { suite: 'Suite', floor: 'Floor', tenant: 'Tenant', sf: 'SF', rentPsf: 'Rent per SF', leaseStart: 'Start', leaseEnd: 'End' };
    errors.push({
      line: first + 1,
      message: `The header row needs these columns: ${missing.map((k) => names[k]).join(', ')}. Expected: Suite, Floor, Tenant, SF, Rent per SF, Start, End.`,
      text: lines[first],
    });
    return { rows: [], errors, columns, delimiter };
  }
  const rows: RentRollRow[] = [];
  const get = (cells: string[], k: RentRollColumn) => (columns[k] == null ? '' : (cells[columns[k] as number] ?? ''));
  for (let i = first + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || split(line).every((c) => !c)) continue;
    const cells = split(line);
    const tenantCell = get(cells, 'tenant');
    if (/^(total|totals|subtotal)\b/i.test(tenantCell) || /^(total|totals|subtotal)\b/i.test(cells[0] ?? '')) continue;
    const check = validateRentRollRow(
      {
        suite: get(cells, 'suite'),
        floor: get(cells, 'floor'),
        tenant: tenantCell,
        sf: get(cells, 'sf'),
        rentPsf: get(cells, 'rentPsf'),
        leaseStart: get(cells, 'leaseStart'),
        leaseEnd: get(cells, 'leaseEnd'),
      },
      `${idPrefix}-${i + 1}`,
      line.trim(),
    );
    if (check.row) rows.push(check.row);
    else errors.push({ line: i + 1, message: check.errors.join('; '), text: line.trim() });
  }
  if (rows.length === 0 && errors.length === 0) errors.push({ line: first + 2, message: 'The header row was found but no rows followed it', text: '' });
  return { rows, errors, columns, delimiter };
}

// ------------------------------------------------------------------ Supabase helpers

/** True when Supabase says the `assets` table has not been created yet. */
export function isMissingTableError(e: { code?: string; message?: string } | null | undefined): boolean {
  if (!e) return false;
  if (e.code === '42P01' || e.code === 'PGRST205') return true;
  const m = e.message ?? '';
  return /relation .*assets.* does not exist/i.test(m) || /could not find the table .*assets/i.test(m) || /relation "?public\.assets"? does not exist/i.test(m);
}

/** Coerces a stored row back into an Asset, filling fields older versions did not have. */
export function normalizeAsset(raw: unknown): Asset | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<Asset>;
  if (typeof r.id !== 'string' || !r.id) return null;
  const now = typeof r.updatedAt === 'string' ? r.updatedAt : new Date(0).toISOString();
  const base = emptyAsset({ id: r.id, name: typeof r.name === 'string' ? r.name : 'Untitled asset', now });
  return {
    ...base,
    ...r,
    rentRoll: Array.isArray(r.rentRoll) ? r.rentRoll : [],
    loans: Array.isArray(r.loans) ? r.loans : [],
    partners: Array.isArray(r.partners) ? r.partners.map((p) => ({ ...p, contributions: Array.isArray(p.contributions) ? p.contributions : [] })) : [],
    periods: Array.isArray(r.periods) ? r.periods : [],
    waterfall: r.waterfall && typeof r.waterfall === 'object' ? { prefRate: Number(r.waterfall.prefRate) || 0, tiers: Array.isArray(r.waterfall.tiers) ? r.waterfall.tiers : [] } : base.waterfall,
    notes: typeof r.notes === 'string' ? r.notes : '',
    createdAt: typeof r.createdAt === 'string' ? r.createdAt : now,
    updatedAt: now,
  } as Asset;
}
