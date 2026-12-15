/**
 * Building finances, alerts, and the owner and bank scorecards built on them.
 *
 * Per building, from the public record:
 *   - debt: the balance in SEC filings (a loan on several properties is split by their reported
 *     values, else evenly); else the latest recorded mortgage(s) as originated. Mortgages recorded
 *     the same day are added together, except that a consolidation's total replaces the rest.
 *     Financing recorded before the last sale belongs to the previous owner and is not counted.
 *   - basis: the price on the latest recorded deed.
 *   - equity invested: that price less the mortgages recorded with the purchase (7 days before to
 *     45 days after); unknown when none is in the record.
 *   - vacancy: 100% less the latest reported occupancy.
 * A deed or mortgage over several lots is split between them by gross SF.
 *
 * Alerts: high vacancy (occupancy 75% or less), appraisal below basis, and appraisal below debt,
 * which counts double. A building sold in the last 12 months gets no appraisal alert: its price is
 * better evidence of value than a screening appraisal.
 */
import { appraise, docDate, lotShares, type Appraisal, type AppraisalContext } from './appraisal.js';
import { isLenderName } from './entityName.js';
import { normalizeOwnerName } from './sameOwner.js';
import type { OwnerGroup } from './ownerGroups.js';
import type { Building, BuildingReport, RecordedDocument, SecLoan } from './records/types.js';

export const ALERT_RULES = {
  maxOccupancyPct: 75,
  /** A sale this recent is better evidence of value than a screening appraisal: no appraisal alerts. */
  recentSaleDays: 365,
} as const;

const DAY = 86_400_000;
const money = (n: number) => '$' + Math.round(n).toLocaleString('en-US');

export interface DebtFact {
  amount: number;
  source: 'sec' | 'recorded';
  /** Date of the balance (SEC reporting period) or of the recording. */
  asOf: string | null;
  /** Lender names as recorded (recorded mortgages only). */
  lenders: string[];
  /** Loan ids or ACRIS document ids. */
  refs: string[];
  /** Part of a loan or document that covers other properties too. */
  shared: boolean;
  maturity: string | null;
  label: string;
}

export interface BasisFact {
  amount: number;
  date: string;
  ref: string;
  buyers: string[];
  sellers: string[];
  shared: boolean;
}

export interface BuildingAlert {
  key: 'highVacancy' | 'belowBasis' | 'belowDebt';
  label: string;
  severity: 1 | 2;
  detail: string;
  /** For the appraisal alerts: even the high end of the appraisal range is below the line. */
  clear: boolean;
}

export interface BuildingFinance {
  bbl: string;
  building: Building;
  appraisal: Appraisal;
  debt: DebtFact | null;
  basis: BasisFact | null;
  equityInvested: { amount: number | null; note: string } | null;
  /** Vacancy, percent of floor area, from the latest reported occupancy. */
  vacancy: { pct: number; year: number } | null;
  ltv: number | null;
  equityValue: number | null;
  alerts: BuildingAlert[];
  severity: number;
  /** Sold in the last 12 months: the appraisal alerts are off. */
  recentSale: boolean;
}

export interface FinanceInput {
  byBbl: Map<string, Building>;
  documents: RecordedDocument[];
  docsByBbl: Map<string, RecordedDocument[]>;
  loansByBbl: Map<string, SecLoan[]>;
  reportsByBbl: Map<string, BuildingReport[]>;
  appraisal: AppraisalContext;
}

export interface FinanceContext extends FinanceInput {
  shares: Map<string, Map<string, number> | null>;
}

export function financeContext(i: FinanceInput): FinanceContext {
  return { ...i, shares: lotShares(i.documents, i.byBbl) };
}

const share = (ctx: FinanceContext, id: string, bbl: string): { k: number; shared: boolean } => {
  const m = ctx.shares.get(id);
  if (m === undefined) return { k: 1, shared: false };
  if (m === null) return { k: 1, shared: true };
  const k = m.get(bbl) ?? 1;
  return { k, shared: k < 1 };
};

const byRecorded = (x: RecordedDocument, y: RecordedDocument) => (y.recordedOn ?? '').localeCompare(x.recordedOn ?? '') || y.id.localeCompare(x.id);
const latestDeed = (docs: RecordedDocument[]) => docs.filter((d) => d.docClass === 'deed').sort((x, y) => docDate(y).localeCompare(docDate(x)) || y.id.localeCompare(x.id))[0];

export function debtOf(bbl: string, ctx: FinanceContext): DebtFact | null {
  // 1. SEC filings: today's balance. A loan split into notes held by several trusts is reported
  // once per trust, each with its own note's balance: those are added. Several records in one
  // trust with the same maturity are views of one loan there: the largest is kept.
  let amount = 0;
  let asOf: string | null = null;
  let maturity: string | null = null;
  let shared = false;
  const refs: string[] = [];
  const perTrust = new Map<string, { balance: number; id: string }>();
  for (const l of ctx.loansByBbl.get(bbl) ?? []) {
    if (!(l.balance && l.balance > 0)) continue;
    const mine = l.properties.filter((p) => p.bbl === bbl);
    if (!mine.length) continue;
    let k = 1;
    if (l.properties.length > 1) {
      shared = true;
      const vals = l.properties.map((p) => p.valuation ?? 0);
      k = vals.every((v) => v > 0) ? mine.reduce((s, p) => s + (p.valuation ?? 0), 0) / vals.reduce((s, v) => s + v, 0) : mine.length / l.properties.length;
    }
    const key = `${l.trust}|${l.maturity ?? l.id}`;
    const cur = perTrust.get(key);
    if (!cur || l.balance * k > cur.balance) perTrust.set(key, { balance: l.balance * k, id: l.id });
    if (l.periodEnd && (!asOf || l.periodEnd > asOf)) asOf = l.periodEnd;
    if (l.maturity && (!maturity || l.maturity < maturity)) maturity = l.maturity;
  }
  for (const v of perTrust.values()) {
    amount += v.balance;
    refs.push(v.id);
  }
  if (amount > 0) {
    return { amount, source: 'sec', asOf, lenders: [], refs, shared, maturity, label: shared ? 'Balance in SEC filings (this building\'s share of a loan on several properties)' : 'Balance in SEC filings' };
  }
  // 2. The latest recorded mortgage(s), as originated.
  const docs = ctx.docsByBbl.get(bbl) ?? [];
  const morts = docs.filter((d) => d.docClass === 'mortgage' && d.amount != null && d.amount > 0 && d.recordedOn).sort(byRecorded);
  if (!morts.length) return null;
  const day = morts[0].recordedOn!;
  const deed = latestDeed(docs);
  const deedDay = deed ? (deed.recordedOn ?? docDate(deed)) : null;
  if (deedDay && Date.parse(day) < Date.parse(deedDay) - 30 * DAY) return null;
  const seen = new Set<string>();
  const group = morts.filter((d) => d.recordedOn === day && !seen.has(d.id) && (seen.add(d.id), true));
  const parts = group.map((d) => ({ d, ...share(ctx, d.id, d.bbl) }));
  const cons = parts.filter((p) => /CON|CONSOLID/i.test(`${p.d.docType} ${p.d.docLabel}`));
  const total = cons.length ? Math.max(...cons.map((p) => p.d.amount! * p.k)) : parts.reduce((s, p) => s + p.d.amount! * p.k, 0);
  return {
    amount: total,
    source: 'recorded',
    asOf: day,
    lenders: [...new Set(group.flatMap((d) => d.party2))],
    refs: group.map((d) => d.id),
    shared: parts.some((p) => p.shared),
    maturity: null,
    label: 'Latest recorded mortgage, as originated (not the current balance)',
  };
}

export function basisOf(bbl: string, ctx: FinanceContext): BasisFact | null {
  const deed = latestDeed(ctx.docsByBbl.get(bbl) ?? []);
  if (!deed || !(deed.amount && deed.amount > 0)) return null;
  const s = share(ctx, deed.id, bbl);
  return { amount: deed.amount * s.k, date: docDate(deed), ref: deed.id, buyers: deed.party2, sellers: deed.party1, shared: s.shared };
}

export function equityInvestedOf(bbl: string, basis: BasisFact | null, ctx: FinanceContext): BuildingFinance['equityInvested'] {
  if (!basis) return null;
  const deed = (ctx.docsByBbl.get(bbl) ?? []).find((d) => d.id === basis.ref);
  const day = Date.parse(deed?.recordedOn ?? basis.date);
  const seen = new Set<string>();
  const loans = (ctx.docsByBbl.get(bbl) ?? []).filter((d) => {
    if (d.docClass !== 'mortgage' || !(d.amount && d.amount > 0) || !d.recordedOn || seen.has(d.id)) return false;
    const t = Date.parse(d.recordedOn);
    if (t < day - 7 * DAY || t > day + 45 * DAY) return false;
    seen.add(d.id);
    return true;
  });
  if (!loans.length) return { amount: null, note: 'No mortgage recorded with the purchase in the snapshot (it may be under $25M, or the purchase was all cash).' };
  const debt = loans.reduce((s, d) => s + d.amount! * share(ctx, d.id, bbl).k, 0);
  if (debt >= basis.amount) return { amount: null, note: `The purchase mortgages (${money(debt)}) are as large as the price, so equity cannot be read from the record.` };
  return { amount: basis.amount - debt, note: `Price ${money(basis.amount)} less ${money(debt)} of mortgages recorded with the purchase.` };
}

export function vacancyOf(reports: BuildingReport[] | undefined): BuildingFinance['vacancy'] {
  const r = [...(reports ?? [])].filter((x) => x.occupancy != null).sort((a, b) => b.year - a.year)[0];
  return r ? { pct: Math.max(0, 100 - r.occupancy!), year: r.year } : null;
}

export const isRecentSale = (basis: BasisFact | null, now: string) => !!basis && Date.parse(basis.date) >= Date.parse(now.slice(0, 10)) - ALERT_RULES.recentSaleDays * DAY;

export function alertsFor(f: Pick<BuildingFinance, 'appraisal' | 'debt' | 'basis' | 'vacancy'>, now: string): BuildingAlert[] {
  const out: BuildingAlert[] = [];
  const occ = f.vacancy ? 100 - f.vacancy.pct : null;
  if (occ != null && occ <= ALERT_RULES.maxOccupancyPct) {
    out.push({ key: 'highVacancy', label: 'High vacancy', severity: 1, detail: `Reported occupancy ${Math.round(occ)}% in ${f.vacancy!.year}`, clear: true });
  }
  if (isRecentSale(f.basis, now)) return out;
  const v = f.appraisal.value;
  const hi = f.appraisal.high ?? v;
  if (v != null && f.basis && v < f.basis.amount) {
    const clear = hi != null && hi < f.basis.amount;
    out.push({ key: 'belowBasis', label: 'Appraisal below basis', severity: 1, detail: `Appraisal ${money(v)} is below the ${money(f.basis.amount)} paid on ${f.basis.date}${clear ? '; so is the top of its range' : ''}`, clear });
  }
  if (v != null && f.debt && v < f.debt.amount) {
    const clear = hi != null && hi < f.debt.amount;
    out.push({ key: 'belowDebt', label: 'Appraisal below debt', severity: 2, detail: `Appraisal ${money(v)} is below the ${money(f.debt.amount)} of debt (${f.debt.source === 'sec' ? 'SEC filings' : 'recorded mortgage, as originated'})${clear ? '; so is the top of its range' : ''}`, clear });
  }
  return out;
}

export function buildingFinance(b: Building, ctx: FinanceContext): BuildingFinance {
  const appraisal = appraise(b, ctx.appraisal);
  const debt = debtOf(b.bbl, ctx);
  const basis = basisOf(b.bbl, ctx);
  const vacancy = vacancyOf(ctx.reportsByBbl.get(b.bbl));
  const alerts = alertsFor({ appraisal, debt, basis, vacancy }, ctx.appraisal.now);
  const v = appraisal.value;
  return {
    bbl: b.bbl,
    building: b,
    appraisal,
    debt,
    basis,
    equityInvested: equityInvestedOf(b.bbl, basis, ctx),
    vacancy,
    ltv: v && debt ? debt.amount / v : null,
    equityValue: v != null && debt ? v - debt.amount : null,
    alerts,
    severity: alerts.reduce((s, a) => s + a.severity, 0),
    recentSale: isRecentSale(basis, ctx.appraisal.now),
  };
}

/** Buildings with at least one alert, most severe first, then the largest shortfall against debt. */
export function callList(rows: BuildingFinance[]): BuildingFinance[] {
  const gap = (f: BuildingFinance) => (f.debt && f.appraisal.value != null ? f.debt.amount - f.appraisal.value : -Infinity);
  const clear = (f: BuildingFinance) => f.alerts.filter((a) => a.clear && a.key !== 'highVacancy').length;
  return rows.filter((f) => f.severity > 0).sort((x, y) => y.severity - x.severity || clear(y) - clear(x) || gap(y) - gap(x) || (y.vacancy?.pct ?? 0) - (x.vacancy?.pct ?? 0) || x.building.address.localeCompare(y.building.address));
}

// ---------------------------------------------------------------- owner scorecard

export interface Total {
  total: number;
  /** Buildings the total covers. */
  known: number;
}

export interface TrackRow {
  ref: string;
  date: string;
  role: 'bought' | 'sold';
  amount: number | null;
  bbls: string[];
  counterparty: string[];
  /** For a sale: when the same group bought the building, the years held and the price change. */
  heldYears: number | null;
  gain: number | null;
}

export interface OwnerScorecard {
  group: OwnerGroup;
  rows: BuildingFinance[];
  buildings: number;
  sf: number;
  debt: Total;
  debtPsf: number | null;
  appraisal: Total;
  /** Debt ÷ appraisal over the buildings that have both. */
  ltv: number | null;
  basis: Total;
  /** Reported NOI (SEC filings or the firm's own setups), not estimates. */
  noi: Total;
  /** Floor-area-weighted vacancy over the buildings that report occupancy. */
  vacancy: { pct: number; sf: number } | null;
  equityValue: Total;
  equityInvested: Total;
  alerts: Record<BuildingAlert['key'], number>;
  track: TrackRow[];
}

const tot = (rows: BuildingFinance[], f: (r: BuildingFinance) => number | null | undefined): Total => {
  let total = 0;
  let known = 0;
  for (const r of rows) {
    const v = f(r);
    if (v != null && Number.isFinite(v)) {
      total += v;
      known++;
    }
  }
  return { total, known };
};

export function trackRecord(group: Pick<OwnerGroup, 'companies'>, documents: RecordedDocument[]): TrackRow[] {
  const names = new Set(group.companies.map((c) => c.name));
  const deeds = new Map<string, RecordedDocument[]>();
  for (const d of documents) if (d.docClass === 'deed') deeds.set(d.id, [...(deeds.get(d.id) ?? []), d]);
  const rows: TrackRow[] = [];
  for (const [id, ds] of deeds) {
    const d = ds[0];
    const sold = d.party1.some((p) => names.has(normalizeOwnerName(p) ?? ''));
    const bought = d.party2.some((p) => names.has(normalizeOwnerName(p) ?? ''));
    if (!sold && !bought) continue;
    rows.push({ ref: id, date: docDate(d), role: sold ? 'sold' : 'bought', amount: d.amount, bbls: [...new Set(ds.map((x) => x.bbl))], counterparty: sold ? d.party2 : d.party1, heldYears: null, gain: null });
  }
  for (const r of rows) {
    if (r.role !== 'sold') continue;
    const buy = rows.filter((x) => x.role === 'bought' && x.date < r.date && x.bbls.some((b) => r.bbls.includes(b))).sort((x, y) => y.date.localeCompare(x.date))[0];
    if (!buy) continue;
    r.heldYears = Math.round(((Date.parse(r.date) - Date.parse(buy.date)) / (365.25 * DAY)) * 10) / 10;
    r.gain = r.amount != null && buy.amount != null ? r.amount - buy.amount : null;
  }
  return rows.sort((x, y) => y.date.localeCompare(x.date) || x.ref.localeCompare(y.ref));
}

export function ownerScorecard(group: OwnerGroup, financeOf: (bbl: string) => BuildingFinance | null, documents: RecordedDocument[]): OwnerScorecard {
  const rows = group.bbls.map(financeOf).filter((f): f is BuildingFinance => !!f);
  const sf = rows.reduce((s, r) => s + (r.building.grossSf ?? 0), 0);
  const debt = tot(rows, (r) => r.debt?.amount);
  const debtSf = rows.filter((r) => r.debt).reduce((s, r) => s + (r.building.grossSf ?? 0), 0);
  const both = rows.filter((r) => r.debt && r.appraisal.value != null);
  const bothDebt = both.reduce((s, r) => s + r.debt!.amount, 0);
  const bothValue = both.reduce((s, r) => s + r.appraisal.value!, 0);
  const occ = rows.filter((r) => r.vacancy && r.building.grossSf);
  const occSf = occ.reduce((s, r) => s + r.building.grossSf!, 0);
  const alerts = { highVacancy: 0, belowBasis: 0, belowDebt: 0 };
  for (const r of rows) for (const a of r.alerts) alerts[a.key]++;
  return {
    group,
    rows: rows.sort((x, y) => y.severity - x.severity || (y.building.grossSf ?? 0) - (x.building.grossSf ?? 0)),
    buildings: rows.length,
    sf,
    debt,
    debtPsf: debtSf > 0 ? debt.total / debtSf : null,
    appraisal: tot(rows, (r) => r.appraisal.value),
    ltv: bothValue > 0 ? bothDebt / bothValue : null,
    basis: tot(rows, (r) => r.basis?.amount),
    noi: tot(rows, (r) => (r.appraisal.income.noi && r.appraisal.income.noi.source !== 'estimate' ? r.appraisal.income.noi.amount : null)),
    vacancy: occSf > 0 ? { pct: occ.reduce((s, r) => s + r.vacancy!.pct * r.building.grossSf!, 0) / occSf, sf: occSf } : null,
    equityValue: tot(rows, (r) => r.equityValue),
    equityInvested: tot(rows, (r) => r.equityInvested?.amount),
    alerts,
    track: trackRecord(group, documents),
  };
}

// ---------------------------------------------------------------- bank scorecard

const LENDER_PHRASES = [
  /,?\s*(ITS|THEIR) SUCCESSORS?.*$/,
  /\bISAOA\b.*$/,
  /\bATIMA\b.*$/,
  /\bAS (ADMINISTRATIVE |COLLATERAL |PAYING )?AGENT\b.*$/,
  /\bAS (A )?LENDER\b.*$/,
  /\bAS TRUSTEE\b.*$/,
  /\b(NEW YORK|NY) BRANCH\b/,
];
const LENDER_SUFFIX = new Set(['NATIONAL', 'ASSOCIATION', 'NA', 'N', 'A', 'FSB', 'LLC', 'INC', 'CORP', 'CORPORATION', 'CO', 'COMPANY', 'LTD', 'LIMITED', 'LP', 'PLC', 'AG', 'SA', 'THE', 'OF', 'AND']);

/** The parent a recorded lender name rolls up to: legal suffixes and agency wording removed. */
export function lenderParent(name: string): string {
  let n = ` ${name.toUpperCase().replace(/&/g, ' AND ')} `;
  n = n.replace(/\bN\s*\.\s*A\s*\.?/g, ' NA ');
  for (const re of LENDER_PHRASES) n = n.replace(re, ' ');
  const words = n.replace(/[^A-Z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);
  while (words.length > 1 && LENDER_SUFFIX.has(words[words.length - 1])) words.pop();
  while (words.length > 1 && words[0] === 'THE') words.shift();
  return words.join(' ');
}

export interface LenderCard {
  key: string;
  /** Recorded names that roll up to this lender. */
  names: string[];
  /** Every mortgage in the snapshot naming this lender, each document once at its full amount. */
  originated: Total;
  /** Buildings whose latest recorded mortgage is from this lender. */
  rows: BuildingFinance[];
  exposure: number;
  /** Exposure ÷ appraisal over the buildings that have an appraisal. */
  ltv: number | null;
  alerts: Record<BuildingAlert['key'], number>;
  withAlerts: number;
}

export function lenderScorecards(documents: RecordedDocument[], rows: BuildingFinance[]): LenderCard[] {
  const cards = new Map<string, LenderCard>();
  const card = (key: string) => {
    let c = cards.get(key);
    if (!c) {
      c = { key, names: [], originated: { total: 0, known: 0 }, rows: [], exposure: 0, ltv: null, alerts: { highVacancy: 0, belowBasis: 0, belowDebt: 0 }, withAlerts: 0 };
      cards.set(key, c);
    }
    return c;
  };
  const seen = new Set<string>();
  for (const d of documents) {
    if (d.docClass !== 'mortgage' || !(d.amount && d.amount > 0) || seen.has(d.id)) continue;
    seen.add(d.id);
    // Only institutions get a lender row: a person who lent money is never listed by name.
    const lenders = d.party2.filter((n) => isLenderName(n));
    for (const key of new Set(lenders.map(lenderParent).filter(Boolean))) {
      const c = card(key);
      c.originated.total += d.amount;
      c.originated.known++;
    }
    for (const n of lenders) {
      const c = card(lenderParent(n));
      if (!c.names.includes(n)) c.names.push(n);
    }
  }
  for (const r of rows) {
    if (r.debt?.source !== 'recorded') continue;
    for (const key of new Set(r.debt.lenders.filter((n) => isLenderName(n)).map(lenderParent).filter(Boolean))) {
      const c = card(key);
      c.rows.push(r);
      c.exposure += r.debt.amount;
      for (const a of r.alerts) c.alerts[a.key]++;
      if (r.alerts.length) c.withAlerts++;
    }
  }
  for (const c of cards.values()) {
    const both = c.rows.filter((r) => r.appraisal.value != null);
    const v = both.reduce((s, r) => s + r.appraisal.value!, 0);
    c.ltv = v > 0 ? both.reduce((s, r) => s + r.debt!.amount, 0) / v : null;
    c.rows.sort((x, y) => y.severity - x.severity || y.debt!.amount - x.debt!.amount);
    c.names.sort();
  }
  return [...cards.values()].filter((c) => c.key).sort((x, y) => y.exposure - x.exposure || y.originated.total - x.originated.total || x.key.localeCompare(y.key));
}

// ---------------------------------------------------------------- test against real sales

export interface BacktestRow {
  method: 'comps' | 'income' | 'replacement' | 'blend';
  n: number;
  /** Appraisal ÷ price: median and middle half. */
  median: number | null;
  p25: number | null;
  p75: number | null;
  /** Share of appraisals within 25% of the price. */
  within25: number | null;
}

/**
 * Each method against what buildings actually sold for: every building whose latest deed (one
 * building, not a portfolio) is on or after `since`. A building's own sale is never one of its
 * comps. The appraisal is today's, so a market move since the sale shows up as error.
 */
export function backtestAgainstSales(rows: BuildingFinance[], since: string): BacktestRow[] {
  const sold = rows.filter((f) => f.basis && !f.basis.shared && f.basis.date >= since);
  const q = (xs: number[], p: number) => {
    if (!xs.length) return null;
    const s = [...xs].sort((a, b) => a - b);
    const i = (s.length - 1) * p;
    return s[Math.floor(i)] + (s[Math.ceil(i)] - s[Math.floor(i)]) * (i - Math.floor(i));
  };
  return (['comps', 'income', 'replacement', 'blend'] as const).map((method) => {
    const r = sold
      .map((f) => (method === 'blend' ? f.appraisal.value : f.appraisal[method].value))
      .map((v, i) => (v != null && v > 0 ? v / sold[i].basis!.amount : null))
      .filter((x): x is number => x != null);
    return { method, n: r.length, median: q(r, 0.5), p25: q(r, 0.25), p75: q(r, 0.75), within25: r.length ? r.filter((x) => Math.abs(x - 1) <= 0.25).length / r.length : null };
  });
}
