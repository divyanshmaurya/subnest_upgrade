// Public-record tools for the assistant. The browser sends a small digest of what the screens
// already computed (buildings named in the question, the top targets, the conversion screen,
// securitized loans coming due and the portfolio rollup); these tools only pick from it, so a
// number in the chat is the number on screen. Nothing here is sample data.

import type { AskData, ToolDeclaration, ToolOutput } from './askTools.js';
import type { SourceRef } from './types.js';

/** One building as the screens show it. Money in dollars, occupancy 0–100, rate a fraction. */
export interface AskBuilding {
  bbl: string;
  address: string;
  assetClass: string;
  submarket: string | null;
  grossSf: number | null;
  floors: number | null;
  yearBuilt: number | null;
  /** Only when it is an entity name, as recorded. */
  owner: string | null;
  /** Latest reported occupancy (city benchmarking), percent, with its year. */
  occupancy: { pct: number; year: number } | null;
  lastSale: { date: string | null; amount: number | null } | null;
  lastMortgage: { date: string | null; amount: number | null; lender?: string | null } | null;
  securitizedLoan: { balance: number | null; rate: number | null; maturity: string | null; status: string | null } | null;
  conversion: { eligible: boolean; score: number } | null;
  target: { score: number; signals: string[]; names?: string[] } | null;
  /** Only for buildings named in the question or open on screen. Null: none in the loaded records. */
  violations?: { open: number; hazardous: number; balanceDue: number; latest: string | null } | null;
  /** Other buildings with the same owner of record (a name match only). */
  sameOwner?: { count: number; buildings: { address: string; assetClass: string; grossSf: number | null }[] } | null;
  /** Only for named buildings: the screening appraisal, debt, basis and alerts. */
  valuation?: {
    value: number | null;
    low: number | null;
    high: number | null;
    comps: number | null;
    income: number | null;
    replacement: number | null;
    debt: number | null;
    debtSource: string | null;
    ltv: number | null;
    basis: number | null;
    alerts: string[];
    owner: { name: string; buildings: number } | null;
  };
}

/** The buildings that match the filters read from the question, counted over every loaded building. */
export interface AskSearch {
  /** Signals are only worked out for buildings inside the buy box. */
  buyBoxOnly?: boolean;
  filters: string[];
  count: number;
  totalSf: number;
  /** Largest first. */
  buildings: AskBuilding[];
}

export interface AskLoanDue {
  bbl: string | null;
  address: string;
  balance: number | null;
  rate: number | null;
  maturity: string;
  status: string | null;
}

export interface AskRecords {
  checkedAt: string | null;
  buildingCount: number;
  /** Buildings matched to addresses in the question, then the open and watched ones. */
  named: AskBuilding[];
  /** Absent when the question contains no filter. */
  search?: AskSearch | null;
  topTargets: AskBuilding[];
  targetFunnel: { total: number; inBox: number; withSignal: number } | null;
  conversions: AskBuilding[];
  conversionEligible: number;
  loansDue: AskLoanDue[];
  portfolio: {
    buildings: number;
    grossSf: number;
    occupancy: number | null;
    noi: number | null;
    debt: number;
    weightedRate: number | null;
    maturing24: number;
    assets: { name: string; address: string | null; loans: number; maturities: string[] }[];
  } | null;
}

type Args = Record<string, unknown>;
type Runner = (args: Args, data: AskData) => ToolOutput;

const NO_RECORDS: ToolOutput = { result: { error: 'The public records have not loaded in the browser yet.' }, sources: [] };
const money = (n: number | null | undefined) => (n == null ? 'not recorded' : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${Math.round(n).toLocaleString('en-US')}`);
const lim = (args: Args, d: number, max: number) => {
  const v = typeof args.limit === 'number' ? Math.round(args.limit) : d;
  return Math.max(1, Math.min(max, v));
};

export function buildingView(b: AskBuilding) {
  return {
    bbl: b.bbl,
    address: b.address,
    type: b.assetClass,
    area: b.submarket ?? 'not stated',
    grossSf: b.grossSf ?? 'not recorded',
    floors: b.floors ?? 'not recorded',
    yearBuilt: b.yearBuilt ?? 'not recorded',
    ownerAsRecorded: b.owner ?? 'not an entity name in the record',
    reportedOccupancy: b.occupancy ? `${b.occupancy.pct}% (${b.occupancy.year} benchmarking)` : 'not reported',
    lastSale: b.lastSale ? `${money(b.lastSale.amount)} on ${b.lastSale.date ?? 'an unrecorded date'}` : 'none in the loaded deeds',
    lastMortgage: b.lastMortgage ? `${money(b.lastMortgage.amount)} on ${b.lastMortgage.date ?? 'an unrecorded date'}${b.lastMortgage.lender ? `, lender as recorded ${b.lastMortgage.lender}` : ''}` : 'none in the loaded mortgages',
    securitizedLoan: b.securitizedLoan
      ? `${money(b.securitizedLoan.balance)} at ${b.securitizedLoan.rate != null ? `${(b.securitizedLoan.rate * 100).toFixed(2)}%` : 'an unreported rate'}, maturing ${b.securitizedLoan.maturity ?? 'not reported'}${b.securitizedLoan.status ? `, ${b.securitizedLoan.status}` : ''}`
      : 'none found in loaded SEC filings',
    conversionScreen: b.conversion ? (b.conversion.eligible ? `eligible, score ${b.conversion.score} of 100` : 'not eligible') : 'not screened',
    targetScore: b.target ? `${b.target.score} points: ${b.target.signals.join('; ') || 'no signals'}` : 'outside the buy box or no signal',
    signalsFired: b.target?.names ?? [],
    ...(b.violations !== undefined
      ? {
          buildingViolations: b.violations
            ? `${b.violations.open} open, ${b.violations.hazardous} of them class 1 (immediately hazardous), ${money(b.violations.balanceDue)} in penalties due${b.violations.latest ? `, latest ${b.violations.latest}` : ''}`
            : 'none in the loaded city violation records',
        }
      : {}),
    ...(b.sameOwner !== undefined
      ? {
          sameOwnerOfRecord: b.sameOwner?.count
            ? { otherBuildings: b.sameOwner.count, largest: b.sameOwner.buildings.map((x) => `${x.address} (${x.assetClass}${x.grossSf ? `, ${x.grossSf.toLocaleString('en-US')} SF` : ''})`), note: 'Matched by recorded name only; one owner can use many entities.' }
            : 'no other loaded building has the same recorded owner name; one owner can use many entities',
        }
      : {}),
    ...(b.valuation
      ? {
          screeningAppraisal: b.valuation.value != null
            ? `${money(b.valuation.value)} blended (range ${money(b.valuation.low)} to ${money(b.valuation.high)}); comparable sales ${b.valuation.comps != null ? money(b.valuation.comps) : 'not graded'}, income ${b.valuation.income != null ? money(b.valuation.income) : 'not graded'}, replacement cost ${b.valuation.replacement != null ? money(b.valuation.replacement) : 'not graded'}. A screening value from public data, not an appraisal report.`
            : 'not graded: the inputs are missing',
          debt: b.valuation.debt != null ? `${money(b.valuation.debt)} (${b.valuation.debtSource})${b.valuation.ltv != null ? `, loan to value ${Math.round(b.valuation.ltv * 100)}%` : ''}` : 'none current in the record',
          basis: b.valuation.basis != null ? `${money(b.valuation.basis)}, the latest recorded deed` : 'no large deed since 2021 in the record',
          alerts: b.valuation.alerts.length ? b.valuation.alerts : 'none',
          ownerGroup: b.valuation.owner ? `${b.valuation.owner.name}, ${b.valuation.owner.buildings} building${b.valuation.owner.buildings === 1 ? '' : 's'} in Manhattan (linked by name, shared mailing address or by a user)` : 'not a company',
        }
      : {}),
  };
}

const src = (b: { bbl: string | null; address: string }, detail: string): SourceRef => ({ kind: 'formula', id: b.bbl ?? b.address, label: b.address, detail });

const findBuilding: Runner = (args, data) => {
  const r = data.records;
  if (!r) return NO_RECORDS;
  const q = typeof args.address === 'string' ? args.address.trim().toUpperCase() : '';
  const pool = [...r.named, ...r.topTargets, ...r.conversions];
  const seen = new Set<string>();
  const hits = pool.filter((b) => {
    if (seen.has(b.bbl)) return false;
    seen.add(b.bbl);
    return !q || b.address.toUpperCase().includes(q) || b.bbl === q || q.includes(b.address.toUpperCase());
  });
  if (!hits.length)
    return { result: { error: `No building matching "${q}" was sent. Ask the user to open it on the Buildings tab, or to give the street number and street.` }, sources: [] };
  const out = hits.slice(0, 5);
  return { result: { buildings: out.map(buildingView) }, sources: out.map((b) => src(b, `BBL ${b.bbl} · public record`)) };
};

const searchBuildings: Runner = (args, data) => {
  const r = data.records;
  if (!r) return NO_RECORDS;
  const s = r.search;
  if (!s)
    return {
      result: { error: 'No filter could be read from the question. Filters: property type, Manhattan neighborhood, square feet, year built, floors, reported occupancy, year last sold, year of last mortgage, loan due within months, or a signal such as unsafe facade or unpaid city charges.' },
      sources: [],
    };
  const out = s.buildings.slice(0, lim(args, 5, 10));
  return {
    result: {
      filtersApplied: s.filters,
      matchingBuildings: s.count,
      totalGrossSf: s.totalSf,
      searched: s.buyBoxOnly
        ? `only the ${r.targetFunnel?.inBox.toLocaleString('en-US') ?? ''} buildings inside the user's buy box, because signals are worked out there`
        : `${r.buildingCount.toLocaleString('en-US')} Manhattan commercial buildings`,
      largest: out.map(buildingView),
      note: 'A building with no record for a filter is not counted. Tell the user which filters were applied, and any part of the question they leave out.',
    },
    sources: out.map((b) => src(b, `${b.grossSf ? `${b.grossSf.toLocaleString('en-US')} SF` : 'Size not recorded'} · BBL ${b.bbl}`)),
  };
};

const topTargets: Runner = (args, data) => {
  const r = data.records;
  if (!r) return NO_RECORDS;
  const out = r.topTargets.slice(0, lim(args, 5, 10));
  return {
    result: {
      funnel: r.targetFunnel ? `${r.targetFunnel.total} buildings, ${r.targetFunnel.inBox} in the buy box, ${r.targetFunnel.withSignal} with at least one signal` : 'not computed',
      targets: out.map((b, i) => ({ rank: i + 1, ...buildingView(b) })),
    },
    sources: out.map((b) => src(b, `Target score ${b.target?.score ?? 0} · BBL ${b.bbl}`)),
  };
};

const conversionCandidates: Runner = (args, data) => {
  const r = data.records;
  if (!r) return NO_RECORDS;
  const out = r.conversions.slice(0, lim(args, 5, 10));
  return {
    result: { eligibleBuildings: r.conversionEligible, highestScores: out.map(buildingView), rules: 'Office buildings that pass the city conversion eligibility rules, scored 0–100 on floor plate, light, age and size.' },
    sources: out.map((b) => src(b, `Conversion score ${b.conversion?.score ?? 0} · BBL ${b.bbl}`)),
  };
};

const loansComingDue: Runner = (args, data) => {
  const r = data.records;
  if (!r) return NO_RECORDS;
  const months = typeof args.months === 'number' && args.months > 0 ? Math.min(120, args.months) : 24;
  const end = new Date(`${data.today}T00:00:00Z`);
  end.setUTCMonth(end.getUTCMonth() + months);
  const cut = end.toISOString().slice(0, 10);
  const out = r.loansDue.filter((l) => l.maturity <= cut);
  const total = out.reduce((s, l) => s + (l.balance ?? 0), 0);
  return {
    result: {
      window: `${data.today} to ${cut}`,
      count: out.length,
      totalBalance: money(total),
      loans: out.slice(0, 10).map((l) => ({ address: l.address, bbl: l.bbl, balance: money(l.balance), rate: l.rate != null ? `${(l.rate * 100).toFixed(2)}%` : 'not reported', maturity: l.maturity, status: l.status ?? 'not reported' })),
      source: 'Securitized loans in SEC asset-level filings, matched to buildings by address.',
    },
    sources: out.slice(0, 10).map((l) => src(l, `${money(l.balance)} due ${l.maturity}`)),
  };
};

const portfolioSummary: Runner = (_args, data) => {
  const p = data.records?.portfolio;
  if (!p) return { result: { error: 'The portfolio is empty or not loaded. Buildings are added from the Buildings tab.' }, sources: [] };
  return {
    result: {
      buildings: p.buildings,
      grossSf: p.grossSf,
      occupancy: p.occupancy != null ? `${(p.occupancy * 100).toFixed(1)}%` : 'no rent rolls entered',
      noi: p.noi != null ? money(p.noi) : 'not entered',
      debt: money(p.debt),
      weightedRate: p.weightedRate != null ? `${(p.weightedRate * 100).toFixed(2)}%` : 'not entered',
      maturingWithin24Months: money(p.maturing24),
      assets: p.assets,
    },
    sources: p.assets.map((a) => ({ kind: 'formula', id: a.name, label: a.name, detail: 'Portfolio asset' })),
  };
};

export const RECORDS_TOOLS: Record<string, { decl: ToolDeclaration; run: Runner }> = {
  findBuilding: {
    decl: {
      name: 'findBuilding',
      description:
        'Public-record facts for a Manhattan building named by address: type, size, year built, owner as recorded and other buildings under the same owner name, reported occupancy, last sale, last mortgage and its lender, open city violations, any securitized loan, the conversion screen and the target score. Only buildings named in the question or open on screen are available.',
      parameters: { type: 'object', properties: { address: { type: 'string', description: 'Street address, e.g. "350 Fifth Avenue", or a 10-digit BBL' } } },
    },
    run: findBuilding,
  },
  searchBuildings: {
    decl: {
      name: 'searchBuildings',
      description:
        'Counts and lists Manhattan buildings that match filters: property type, neighborhood, square feet, year built, floors, occupancy, last sale or mortgage year, loans coming due, or a signal (unsafe facade, unpaid city charges, vacant storefronts, low occupancy, unused floor area). Use it for "how many", "which buildings", "largest" and "show me" questions. Returns the filters that were applied, the exact count and the largest matches.',
      parameters: {
        type: 'object',
        properties: {
          filters: { type: 'string', description: 'The filters in plain words, e.g. "office buildings in Midtown over 500,000 square feet built before 1960"' },
          limit: { type: 'number', description: 'How many to list, 1–10 (default 5)' },
        },
        required: ['filters'],
      },
    },
    run: searchBuildings,
  },
  topTargets: {
    decl: {
      name: 'topTargets',
      description: "Today's top acquisition targets: buildings in the user's buy box ranked by public-record signals (loan maturity, special servicing, liens, vacancy, distress filings), with the signals that fired.",
      parameters: { type: 'object', properties: { limit: { type: 'number', description: 'How many, 1–10 (default 5)' } } },
    },
    run: topTargets,
  },
  conversionCandidates: {
    decl: {
      name: 'conversionCandidates',
      description: 'Office buildings that pass the office-to-residential conversion eligibility screen, highest score first.',
      parameters: { type: 'object', properties: { limit: { type: 'number', description: 'How many, 1–10 (default 5)' } } },
    },
    run: conversionCandidates,
  },
  loansComingDue: {
    decl: {
      name: 'loansComingDue',
      description: 'Securitized (CMBS) loans on Manhattan buildings maturing within a number of months, from SEC filings, with balance, rate and payment status.',
      parameters: { type: 'object', properties: { months: { type: 'number', description: 'Window in months (default 24)' } } },
    },
    run: loansComingDue,
  },
  portfolioSummary: {
    decl: {
      name: 'portfolioSummary',
      description: "The user's own portfolio: buildings, square feet, occupancy from entered rent rolls, NOI, debt, weighted rate and debt maturing within 24 months.",
      parameters: { type: 'object', properties: {} },
    },
    run: portfolioSummary,
  },
};
