// Targets: real buildings inside a buy box, ranked by dated facts in the public record. Each
// signal is a fact with its source rows, its threshold and its date; the score is the sum of the
// points of the signals that fired, 0 to 100. A signal whose source did not load is left out and
// listed, so the screen can say which. The wording stays factual: show the fact and the test.

import { addMonths } from './dates.js';
import { screenConversion } from './conversionScreen.js';
import { DEFAULT_TERMS, refinanceTest, todaysRate, type DebtTerms } from './marketDebt.js';
import type {
  Building,
  FacadeFiling,
  LienNotice,
  MarketRates,
  PropertyCharge,
  RecordAssetClass,
  RecordSourceId,
  RecordedDocument,
  BuildingReport,
  SecLoan,
  StorefrontSummary,
} from './records/types.js';

// ------------------------------------------------------------------ buy box

export interface BuildingBuyBox {
  assetClasses: RecordAssetClass[];
  /** Submarket names; empty = all of Manhattan. */
  areas: string[];
  minSf: number | null;
  maxSf: number | null;
  yearBuiltMin: number | null;
  yearBuiltMax: number | null;
}

/** Manhattan; office (lofts included, as subtype of office), mixed use, retail, hotel; 50k–800k gross SF. */
export const DEFAULT_BUILDING_BUYBOX: BuildingBuyBox = {
  assetClasses: ['office', 'mixed_use', 'retail', 'hotel'],
  areas: [],
  minSf: 50_000,
  maxSf: 800_000,
  yearBuiltMin: null,
  yearBuiltMax: null,
};

export function inBuyBox(b: Building, box: BuildingBuyBox): boolean {
  if (box.assetClasses.length && !box.assetClasses.includes(b.assetClass)) return false;
  if (box.areas.length && (!b.submarket || !box.areas.includes(b.submarket))) return false;
  const sf = b.grossSf && b.grossSf > 0 ? b.grossSf : null;
  if ((box.minSf != null || box.maxSf != null) && sf == null) return false;
  if (sf != null && box.minSf != null && sf < box.minSf) return false;
  if (sf != null && box.maxSf != null && sf > box.maxSf) return false;
  const yb = b.yearBuilt && b.yearBuilt > 0 ? b.yearBuilt : null;
  if ((box.yearBuiltMin != null || box.yearBuiltMax != null) && yb == null) return false;
  if (yb != null && box.yearBuiltMin != null && yb < box.yearBuiltMin) return false;
  if (yb != null && box.yearBuiltMax != null && yb > box.yearBuiltMax) return false;
  return true;
}

// ------------------------------------------------------------------ signals

export type SignalKey =
  | 'loanDue'
  | 'weakCoverage'
  | 'refinanceGap'
  | 'lowOccupancy'
  | 'tenantRollover'
  | 'olderMortgage'
  | 'loanAssigned'
  | 'cityCharges'
  | 'vacantStorefronts'
  | 'unsafeFacade'
  | 'conversionFit'
  | 'unusedFar';

export type SignalWeights = Record<SignalKey, number>;

export const DEFAULT_SIGNAL_POINTS: SignalWeights = {
  loanDue: 15,
  weakCoverage: 15,
  refinanceGap: 10,
  lowOccupancy: 15,
  tenantRollover: 7,
  olderMortgage: 8,
  loanAssigned: 4,
  cityCharges: 7,
  vacantStorefronts: 3,
  unsafeFacade: 4,
  conversionFit: 10,
  unusedFar: 2,
};

export const SIGNAL_THRESHOLDS = {
  loanDueMonths: 24,
  minCoverage: 1.2,
  maxOccupancyPct: 75,
  tenantRolloverMonths: 24,
  olderMortgageMin: 25_000_000,
  olderMortgageFrom: 2015,
  olderMortgageTo: 2019,
  assignmentMonths: 12,
  pastDueMin: 50_000,
  latestLienLists: 2,
  conversionScoreMin: 70,
  unusedFarShare: 0.7,
} as const;

export interface SignalDef {
  key: SignalKey;
  label: string;
  /** Sources the signal reads. `any` = it runs if at least one loaded. */
  sources: RecordSourceId[];
  mode: 'all' | 'any';
  threshold: string;
}

const T = SIGNAL_THRESHOLDS;
const money = (n: number) => '$' + Math.round(n).toLocaleString('en-US');

export const SIGNALS: SignalDef[] = [
  { key: 'loanDue', label: 'Loan coming due', sources: ['sec'], mode: 'all', threshold: `A securitized loan matures within ${T.loanDueMonths} months` },
  {
    key: 'weakCoverage',
    label: 'Weak coverage',
    sources: ['sec'],
    mode: 'all',
    threshold: `Latest coverage under ${T.minCoverage.toFixed(2)}, or with the special servicer, or payment status not current`,
  },
  {
    key: 'refinanceGap',
    label: 'Refinance gap',
    sources: ['sec', 'rates'],
    mode: 'all',
    threshold: "The balance in public filings exceeds the largest loan today's terms allow on the reported NOI",
  },
  { key: 'lowOccupancy', label: 'Low occupancy', sources: ['benchmarking'], mode: 'all', threshold: `Reported occupancy ${T.maxOccupancyPct}% or less in the latest report year` },
  { key: 'tenantRollover', label: 'Tenant rollover', sources: ['sec'], mode: 'all', threshold: `The largest tenant's lease ends within ${T.tenantRolloverMonths} months` },
  {
    key: 'olderMortgage',
    label: 'Older large mortgage',
    sources: ['acris'],
    mode: 'all',
    threshold: `A mortgage of ${money(T.olderMortgageMin)} or more recorded in ${T.olderMortgageFrom} to ${T.olderMortgageTo}, and none recorded since`,
  },
  { key: 'loanAssigned', label: 'Loan changed hands', sources: ['acris'], mode: 'all', threshold: `A mortgage assignment recorded in the last ${T.assignmentMonths} months` },
  {
    key: 'cityCharges',
    label: 'Unpaid city charges',
    sources: ['liens', 'charges'],
    mode: 'any',
    threshold: `On one of the two latest lien sale notice lists (not for water debt only), or ${money(T.pastDueMin)} or more past due in the latest charges snapshot`,
  },
  { key: 'vacantStorefronts', label: 'Vacant storefronts', sources: ['storefronts'], mode: 'all', threshold: 'One or more storefronts reported vacant in the latest year' },
  { key: 'unsafeFacade', label: 'Unsafe facade', sources: ['facades'], mode: 'all', threshold: "The building's latest facade filing is Unsafe" },
  { key: 'conversionFit', label: 'Conversion fit', sources: ['pluto'], mode: 'all', threshold: `Eligible, with a conversion score of ${T.conversionScoreMin} or more` },
  { key: 'unusedFar', label: 'Unused floor area', sources: ['pluto'], mode: 'all', threshold: `Built FAR is ${T.unusedFarShare * 100}% or less of the largest allowed FAR` },
];

const SOURCE_NAME: Record<string, string> = {
  sec: 'SEC filings (CMBS)',
  benchmarking: 'Benchmarking (self-reported)',
  acris: 'ACRIS snapshot',
  liens: 'Lien sale lists',
  charges: 'Property Charges Balance',
  storefronts: 'Storefront registry',
  facades: 'Facade filings',
  pluto: 'PLUTO and the rules file',
  rates: 'Treasury rates',
};

export const TARGET_LIMITS = [
  'SEC data covers only loans in public CMBS trusts.',
  'Benchmarking is self-reported once a year.',
  'The ACRIS snapshot holds large documents from recent years only: no document in the snapshot does not mean none was recorded.',
];

export interface FiredSignal {
  key: SignalKey;
  label: string;
  points: number;
  /** The date of the fact (ISO, or a year). */
  date: string | null;
  source: string;
  threshold: string;
  detail: string;
  /** Source row ids: document ids, loan ids, filing URLs, report years. */
  refs: string[];
}

export interface TargetRow {
  bbl: string;
  address: string;
  building: Building;
  score: number;
  signals: FiredSignal[];
}

export interface TargetInput {
  buildings: Building[];
  documents: RecordedDocument[];
  reports: BuildingReport[];
  loans: SecLoan[];
  liens: LienNotice[];
  charges: PropertyCharge[];
  storefronts: StorefrontSummary[];
  facades: FacadeFiling[];
  /** Precomputed conversion screens by BBL; computed here when absent. */
  conversion?: Map<string, { eligible: boolean; score: number }>;
  rates: MarketRates | null;
  terms?: DebtTerms;
  /** ISO date. */
  now: string;
  loaded: Set<RecordSourceId>;
}

export interface TargetResult {
  ranked: TargetRow[];
  funnel: { total: number; inBox: number; withSignal: number; top: number };
  skipped: { key: SignalKey; label: string; source: string; reason: string }[];
  limits: string[];
}

export const TOP_N = 25;

// ------------------------------------------------------------------ helpers

function groupBy<T>(rows: T[], key: (r: T) => string | null | undefined): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    if (!k) continue;
    const list = m.get(k);
    if (list) list.push(r);
    else m.set(k, [r]);
  }
  return m;
}

const isoDay = (s: string | null | undefined): string | null => {
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  if (/^\d{4}-\d{2}$/.test(s)) return `${s}-01`;
  return null;
};

const docDate = (d: RecordedDocument) => isoDay(d.recordedOn) ?? isoDay(d.documentDate);

/** Payment status counts as current when the code is 0 or the label says current. */
function isCurrent(l: SecLoan): boolean | null {
  if (l.paymentStatus == null && l.paymentStatusLabel == null) return null;
  if (l.paymentStatus != null && /^0$|^current$/i.test(l.paymentStatus.trim())) return true;
  if (l.paymentStatusLabel && /\bcurrent\b/i.test(l.paymentStatusLabel) && !/not current/i.test(l.paymentStatusLabel)) return true;
  return false;
}

/** Benchmarking occupancy is a percentage; values at or below 1 are read as shares. */
const occPct = (v: number) => (v <= 1 ? v * 100 : v);

function sum(ns: (number | null)[]): number | null {
  const v = ns.filter((n): n is number => n != null && Number.isFinite(n));
  return v.length ? v.reduce((s, n) => s + n, 0) : null;
}

// ------------------------------------------------------------------ scoring

export function scoreTargets(
  input: TargetInput,
  buybox: BuildingBuyBox = DEFAULT_BUILDING_BUYBOX,
  weights: SignalWeights = DEFAULT_SIGNAL_POINTS,
): TargetResult {
  const now = input.now.slice(0, 10);
  const terms = input.terms ?? DEFAULT_TERMS;
  const rate = todaysRate(input.rates, terms);

  // Which signals can run.
  const skipped: TargetResult['skipped'] = [];
  const active = new Set<SignalKey>();
  for (const s of SIGNALS) {
    const ok = s.mode === 'all' ? s.sources.every((x) => input.loaded.has(x)) : s.sources.some((x) => input.loaded.has(x));
    const missing = s.sources.filter((x) => !input.loaded.has(x));
    if (!ok) {
      skipped.push({ key: s.key, label: s.label, source: missing.map((m) => SOURCE_NAME[m] ?? m).join(', '), reason: 'Source did not load.' });
      continue;
    }
    if (s.key === 'refinanceGap' && !rate) {
      skipped.push({ key: s.key, label: s.label, source: SOURCE_NAME.rates, reason: "Today's rate is unavailable." });
      continue;
    }
    active.add(s.key);
  }
  const def = new Map(SIGNALS.map((s) => [s.key, s]));

  // Indexes by BBL.
  const docsBy = groupBy(input.documents, (d) => d.bbl);
  const reportsBy = groupBy(input.reports, (r) => r.bbl);
  const loansBy = new Map<string, SecLoan[]>();
  for (const l of input.loans) {
    for (const bbl of new Set(l.properties.map((p) => p.bbl).filter(Boolean) as string[])) {
      const list = loansBy.get(bbl) ?? [];
      list.push(l);
      loansBy.set(bbl, list);
    }
  }
  const lienMonths = [...new Set(input.liens.map((l) => l.month))].sort().reverse().slice(0, T.latestLienLists);
  const liensBy = groupBy(
    input.liens.filter((l) => lienMonths.includes(l.month) && !l.waterOnly),
    (l) => l.bbl,
  );
  const chargesBy = groupBy(input.charges, (c) => c.bbl);
  const latestStoreYear = input.storefronts.reduce((m, s) => Math.max(m, s.year), 0);
  const storeBy = groupBy(
    input.storefronts.filter((s) => s.year === latestStoreYear),
    (s) => s.bbl,
  );
  const facadeBy = groupBy(input.facades, (f) => f.bbl);

  const total = input.buildings.length;
  const boxed = input.buildings.filter((b) => inBuyBox(b, buybox));
  const rows: TargetRow[] = [];

  for (const b of boxed) {
    const fired: FiredSignal[] = [];
    const fire = (key: SignalKey, date: string | null, detail: string, refs: string[]) => {
      const d = def.get(key)!;
      fired.push({
        key,
        label: d.label,
        points: weights[key] ?? 0,
        date,
        source: d.sources.map((s) => SOURCE_NAME[s] ?? s).join(' + '),
        threshold: d.threshold,
        detail,
        refs,
      });
    };

    // --- SEC
    const loans = loansBy.get(b.bbl) ?? [];
    if (loans.length) {
      const horizon = addMonths(now, T.loanDueMonths);
      if (active.has('loanDue')) {
        const due = loans
          .map((l) => ({ l, m: isoDay(l.maturity) }))
          .filter((x): x is { l: SecLoan; m: string } => x.m != null && x.m <= horizon)
          .sort((a, b2) => a.m.localeCompare(b2.m));
        if (due.length) {
          const first = due[0];
          const past = first.m < now;
          fire(
            'loanDue',
            first.m,
            `${past ? 'Matured' : 'Matures'} ${first.m}${first.l.balance != null ? `; balance in public filings ${money(first.l.balance)}` : ''} (${first.l.trust}).`,
            due.map((x) => x.l.id),
          );
        }
      }
      if (active.has('weakCoverage')) {
        const hits: { l: SecLoan; why: string[] }[] = [];
        for (const l of loans) {
          const why: string[] = [];
          const dscrs = l.properties.map((p) => p.dscr).filter((x): x is number => x != null && x > 0);
          const cov = dscrs.length ? Math.min(...dscrs) : null;
          if (cov != null && cov < T.minCoverage) why.push(`coverage ${cov.toFixed(2)} for the period ending ${l.periodEnd ?? 'unknown'}`);
          if (l.specialServicingDate) why.push(`with the special servicer since ${l.specialServicingDate}`);
          if (isCurrent(l) === false) why.push(`payment status: ${l.paymentStatusLabel ?? l.paymentStatus}`);
          if (why.length) hits.push({ l, why });
        }
        if (hits.length) {
          const h = hits[0];
          fire('weakCoverage', h.l.periodEnd, `${cap(h.why.join('; '))} (servicer report filed with the SEC, ${h.l.trust}).`, hits.map((x) => x.l.id));
        }
      }
      if (active.has('refinanceGap') && rate) {
        for (const l of loans) {
          if (l.balance == null || !(l.balance > 0)) continue;
          const noi = sum(l.properties.map((p) => p.noi));
          const val = l.properties.every((p) => p.valuation != null && p.valuation > 0) ? sum(l.properties.map((p) => p.valuation)) : null;
          const t = refinanceTest(l.balance, noi, val, terms, rate.rate);
          if (t && t.gap > 0) {
            fire(
              'refinanceGap',
              l.periodEnd,
              `Balance in public filings ${money(l.balance)} vs. largest new loan ${money(t.maxLoan)} at ${(rate.rate * 100).toFixed(2)}% (${t.bindingLabel} test binds): gap ${money(t.gap)}.${t.ltvSkipped ? ' No reported valuation, so the loan-to-value test was skipped.' : ''} Assumptions: today's terms.`,
              [l.id],
            );
            break;
          }
        }
      }
      if (active.has('tenantRollover')) {
        for (const l of loans) {
          const p = l.properties.find((x) => x.bbl === b.bbl) ?? l.properties[0];
          if (!p || !p.tenants.length) continue;
          const largest = [...p.tenants].sort((a, b2) => (b2.sf ?? 0) - (a.sf ?? 0))[0];
          const end = isoDay(largest.leaseEnd);
          if (end && end >= now && end <= addMonths(now, T.tenantRolloverMonths)) {
            fire('tenantRollover', end, `Largest tenant's lease ends ${end}${largest.sf ? ` (${Math.round(largest.sf).toLocaleString('en-US')} SF)` : ''}, per the SEC filing.`, [l.id]);
            break;
          }
        }
      }
    }

    // --- benchmarking
    if (active.has('lowOccupancy')) {
      const reps = (reportsBy.get(b.bbl) ?? []).slice().sort((a, b2) => b2.year - a.year);
      const latest = reps[0];
      if (latest && latest.occupancy != null && occPct(latest.occupancy) <= T.maxOccupancyPct) {
        fire('lowOccupancy', String(latest.year), `Occupancy ${Math.round(occPct(latest.occupancy))}%, self-reported for ${latest.year} (city benchmarking).`, [`${b.bbl}:${latest.year}`]);
      }
    }

    // --- ACRIS
    const docs = docsBy.get(b.bbl) ?? [];
    if (active.has('olderMortgage')) {
      const morts = docs.filter((d) => d.docClass === 'mortgage');
      const big = morts.filter((d) => {
        const y = Number(docDate(d)?.slice(0, 4));
        return (d.amount ?? 0) >= T.olderMortgageMin && y >= T.olderMortgageFrom && y <= T.olderMortgageTo;
      });
      const since = morts.some((d) => Number(docDate(d)?.slice(0, 4)) > T.olderMortgageTo);
      if (big.length && !since) {
        const last = big.sort((a, b2) => (docDate(b2) ?? '').localeCompare(docDate(a) ?? ''))[0];
        fire('olderMortgage', docDate(last), `Mortgage of ${money(last.amount ?? 0)} recorded ${docDate(last)}; none in the snapshot since.`, big.map((d) => d.id));
      }
    }
    if (active.has('loanAssigned')) {
      const from = addMonths(now, -T.assignmentMonths);
      const asg = docs.filter((d) => d.docClass === 'assignment' && (docDate(d) ?? '') >= from && (docDate(d) ?? '') <= now);
      if (asg.length) {
        const last = asg.sort((a, b2) => (docDate(b2) ?? '').localeCompare(docDate(a) ?? ''))[0];
        fire('loanAssigned', docDate(last), `Mortgage assignment recorded ${docDate(last)} (often part of a refinancing, sometimes a loan sale).`, asg.map((d) => d.id));
      }
    }

    // --- city charges
    if (active.has('cityCharges')) {
      const parts: string[] = [];
      const refs: string[] = [];
      let date: string | null = null;
      if (input.loaded.has('liens')) {
        const ls = liensBy.get(b.bbl) ?? [];
        if (ls.length) {
          const m = ls.map((l) => l.month).sort().reverse()[0];
          parts.push(`On the lien sale notice list of ${m}`);
          refs.push(...ls.map((l) => `lien:${l.month}:${l.cycle}`));
          date = m;
        }
      }
      if (input.loaded.has('charges')) {
        const cs = (chargesBy.get(b.bbl) ?? []).filter((c) => c.pastDue >= T.pastDueMin);
        if (cs.length) {
          const c = cs.sort((a, b2) => b2.pastDue - a.pastDue)[0];
          parts.push(`${money(c.pastDue)} past due as of ${c.extractDate ?? 'the latest extract'}${c.paymentPlan ? '; a payment plan is active' : ''}`);
          refs.push(`charges:${b.bbl}`);
          date = date && c.extractDate && date > c.extractDate ? date : (c.extractDate ?? date);
        }
      }
      if (parts.length) fire('cityCharges', date, parts.join('. ') + '.', refs);
    }

    if (active.has('vacantStorefronts')) {
      const s = (storeBy.get(b.bbl) ?? []).find((x) => x.vacant >= 1);
      if (s) fire('vacantStorefronts', String(s.year), `${s.vacant} of ${s.storefronts} storefronts reported vacant for ${s.year}.`, [`storefronts:${b.bbl}:${s.year}`]);
    }

    if (active.has('unsafeFacade')) {
      const f = (facadeBy.get(b.bbl) ?? []).sort((a, b2) => (b2.filed ?? '').localeCompare(a.filed ?? ''))[0];
      if (f && /^unsafe/i.test(f.status.trim())) {
        fire('unsafeFacade', f.filed, `Latest facade filing${f.cycle ? ` (cycle ${f.cycle})` : ''} is ${f.status}.`, [`facade:${b.bbl}:${f.cycle ?? ''}`]);
      }
    }

    // --- PLUTO
    if (active.has('conversionFit')) {
      const c = input.conversion?.get(b.bbl) ?? (input.conversion ? null : screenConversion(b));
      if (c && c.eligible && c.score >= T.conversionScoreMin) {
        fire('conversionFit', null, `Eligible under the screening rules, with a conversion score of ${c.score}.`, [`pluto:${b.bbl}`]);
      }
    }
    if (active.has('unusedFar')) {
      const built = b.builtFar && b.builtFar > 0 ? b.builtFar : null;
      const maxFar = Math.max(b.residFar ?? 0, b.commFar ?? 0, b.facilFar ?? 0);
      if (built != null && maxFar > 0 && built <= maxFar * T.unusedFarShare) {
        fire('unusedFar', null, `Built FAR ${built.toFixed(2)} is ${Math.round((built / maxFar) * 100)}% of the largest allowed FAR ${maxFar.toFixed(2)}.`, [`pluto:${b.bbl}`]);
      }
    }

    if (fired.length) {
      const score = Math.max(0, Math.min(100, Math.round(fired.reduce((s, f) => s + f.points, 0))));
      rows.push({ bbl: b.bbl, address: b.address, building: b, score, signals: fired.sort((a, b2) => b2.points - a.points) });
    }
  }

  rows.sort((a, b) => b.score - a.score || (b.building.grossSf ?? 0) - (a.building.grossSf ?? 0) || a.bbl.localeCompare(b.bbl));
  return {
    ranked: rows,
    funnel: { total, inBox: boxed.length, withSignal: rows.length, top: Math.min(TOP_N, rows.length) },
    skipped,
    limits: TARGET_LIMITS,
  };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
