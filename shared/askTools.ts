// Tools for Ask SubNest. The model never does arithmetic: it calls these functions, which run
// the same tested calculators the Deal Desk and Leasing tabs use, over the structured data the
// browser sent (never the raw document). Each tool returns its result plus the rows, inquiries,
// quotes and formulas it drew on, so the answer can list its sources.

import {
  annualRent,
  computeDealMetrics,
  expirationsByYear,
  financing,
  isLeased,
  metricLines,
  numField,
  pricePerSf,
  rentRollTotals,
  strField,
} from './deal.js';
import { isIsoDate, toUtcMs } from './dates.js';
import { fmtDate, fmtMoney, fmtPct, fmtPctPoints, fmtPsf, fmtRatio, fmtSf } from './format.js';
import {
  matchSuites,
  requirementOf,
  routeLead,
  scoreLead,
  stageOf,
  type Requirement,
  type SuiteMatch,
} from './leasing.js';
import { toIsoDate, toNumber } from './normalize.js';
import { analyzeReturns, DEFAULT_RETURNS, type ReturnsAssumptions } from './returns.js';
import type {
  Building,
  DealFields,
  FieldKey,
  FinancingInputs,
  Inquiry,
  InquiryExtraction,
  MemoExtraction,
  RentRollRow,
  SourceRef,
  Suite,
} from './types.js';
import { FIELD_DEFS } from './types.js';
import { RECORDS_TOOLS, type AskRecords } from './recordsAskTools.js';

// ------------------------------------------------------------------ data

export interface AskInquiry {
  inquiry: Pick<Inquiry, 'id' | 'channel' | 'from' | 'receivedAt' | 'subject'>;
  /** Null when the inquiry has not been analyzed yet. */
  extraction: InquiryExtraction | null;
  sent: boolean;
}

export interface AskData {
  today: string;
  deal: { extraction: MemoExtraction; financing: FinancingInputs; returns?: ReturnsAssumptions } | null;
  buildings: Building[];
  suites: Suite[];
  inquiries: AskInquiry[];
  /** The firm's acquisitions pipeline (optional: the chat assistant sends it). */
  pipeline?: AskPipelineDeal[];
  /** A digest of the public records the screens computed (optional): enables the records tools. */
  records?: AskRecords;
}

export interface AskPipelineDeal {
  name: string;
  stage: string;
  submarket: string | null;
  assetType: string;
  owner: string;
  price: number | null;
  noi: number | null;
  rsf: number | null;
  occupancy: number | null;
  leveredIrr: number | null;
  holdYears: number | null;
  approval?: string | null;
}

export interface AskTurn {
  question: string;
  answer: string;
}

export interface AskInput {
  question: string;
  /** The last few turns, so follow-ups like "and at $105M?" make sense. */
  history: AskTurn[];
  data: AskData;
}

export interface ToolOutput {
  result: unknown;
  sources: SourceRef[];
}

/** Same shape as a Gemini function declaration (OpenAPI-style schema). */
export interface ToolDeclaration {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

// ------------------------------------------------------------- helpers

type Args = Record<string, unknown>;

const NO_DEAL = { error: 'No offering memo is loaded in Deal Desk, so there is no deal data.' };

function num(args: Args, key: string): number | null {
  const v = args[key];
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  return typeof v === 'string' ? toNumber(v) : null;
}

function str(args: Args, key: string): string | null {
  const v = args[key];
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

function date(args: Args, key: string): string | null {
  const v = str(args, key);
  if (!v) return null;
  if (isIsoDate(v)) return v;
  if (/^\d{4}$/.test(v)) return `${v}-01-01`;
  return toIsoDate(v);
}

/** A rate given as 6.75 means 6.75%; as 0.0675 it is already a ratio. */
function ratio(args: Args, key: string): number | null {
  const n = num(args, key);
  if (n == null) return null;
  return n > 1 ? n / 100 : n;
}

/** "14-15" → [14, 15]; "2-3" → [2, 3]; "R1" → []. */
export function floorsOf(floor: string): number[] {
  const m = /^(\d+)\s*[-–]\s*(\d+)$/.exec(floor.trim());
  if (m) {
    const out: number[] = [];
    for (let f = Number(m[1]); f <= Number(m[2]) && out.length < 60; f++) out.push(f);
    return out;
  }
  return /^\d+$/.test(floor.trim()) ? [Number(floor.trim())] : [];
}

const fieldLabel = (k: FieldKey) => FIELD_DEFS.find((d) => d.key === k)?.label ?? k;

function quoteSource(fields: DealFields, k: FieldKey): SourceRef | null {
  const f = fields[k];
  if (!f || f.value == null || f.value === '') return null;
  return {
    kind: 'quote',
    id: `field:${k}`,
    label: fieldLabel(k),
    detail: f.edited ? `Edited by a reviewer (was: ${f.quote || 'no quote'})` : f.quote || 'No source quote',
  };
}

function rowSource(r: RentRollRow): SourceRef {
  return {
    kind: 'rentRoll',
    id: `row:${r.id}`,
    label: `Rent roll · Suite ${r.suite} · ${r.tenant}`,
    detail: r.edited ? 'Edited by a reviewer' : r.quote || 'No source quote',
  };
}

function formulaSource(id: string, label: string, detail: string): SourceRef {
  return { kind: 'formula', id: `calc:${id}`, label, detail };
}

function suiteSource(s: Suite, b: Building | undefined): SourceRef {
  return {
    kind: 'suite',
    id: `suite:${s.id}`,
    label: `${b?.name ?? 'Building'} · Suite ${s.suite}`,
    detail: `Floor ${s.floor}, ${fmtSf(s.sf)}, asking ${fmtPsf(s.askingRent)}, available ${fmtDate(s.availableDate)}`,
  };
}

function inquirySource(q: AskInquiry): SourceRef {
  return {
    kind: 'inquiry',
    id: `inq:${q.inquiry.id}`,
    label: `Inquiry · ${q.inquiry.from.replace(/\s*<.*>$/, '')}`,
    detail: q.extraction?.summary || q.inquiry.subject,
  };
}

function compact<T>(xs: (T | null | undefined)[]): T[] {
  return xs.filter((x): x is T => x != null);
}

function rowView(r: RentRollRow) {
  return {
    suite: r.suite,
    floor: r.floor,
    tenant: r.tenant,
    vacant: r.vacant,
    sf: r.sf,
    sfDisplay: fmtSf(r.sf),
    rentPsf: r.rentPsf,
    annualRent: isLeased(r) ? annualRent(r) : 0,
    annualRentDisplay: isLeased(r) ? fmtMoney(annualRent(r)) : '—',
    leaseEnd: r.leaseEnd,
    leaseEndDisplay: r.leaseEnd ? fmtDate(r.leaseEnd) : '—',
    ...(r.note ? { reviewerNote: r.note } : {}),
  };
}

function scored(q: AskInquiry, data: AskData) {
  if (!q.extraction) return null;
  const req = requirementOf(q.extraction);
  const matches = matchSuites(req, data.suites, data.buildings);
  const score = scoreLead(q.extraction, matches, data.today);
  return { req, matches, score, routing: routeLead(score.band), stage: stageOf(score.band, q.sent) };
}

function matchView(m: SuiteMatch) {
  return {
    building: m.building.name,
    suite: m.suite.suite,
    floor: m.suite.floor,
    sf: m.suite.sf,
    askingRentPsf: m.suite.askingRent,
    availableDate: m.suite.availableDate,
    fit: m.fit,
    size: m.size.text,
    budget: m.budget.text,
    availability: m.availability.text,
  };
}

// ---------------------------------------------------------------- tools

type Runner = (args: Args, data: AskData) => ToolOutput;

const TOOLS: Record<string, { decl: ToolDeclaration; run: Runner }> = {
  getDealMetrics: {
    decl: {
      name: 'getDealMetrics',
      description:
        'Headline figures for the loaded offering memo: stated figures with their source quotes, computed metrics with formulas (price/SF, cap rate, rent-roll occupancy, WALT, 24-month rollover, tenant concentration, financing), cross-checks between stated and computed figures, and items flagged for review.',
      parameters: { type: 'object', properties: {} },
    },
    run: (_args, data) => {
      if (!data.deal) return { result: NO_DEAL, sources: [] };
      const { extraction: ex, financing: fin } = data.deal;
      const m = computeDealMetrics(ex, fin, data.today);
      const lines = metricLines(m, fin);
      const statedKeys: FieldKey[] = ['askingPrice', 'rentableSf', 'statedNoi', 'grossRent', 'operatingExpenses', 'statedOccupancy'];
      const stated = Object.fromEntries(
        statedKeys.map((k) => {
          const v = ex.fields[k]?.value ?? null;
          const display =
            v == null ? 'not stated' : k === 'statedOccupancy' ? fmtPctPoints(Number(v)) : k === 'rentableSf' ? fmtSf(Number(v)) : fmtMoney(Number(v));
          return [k, { value: v, display }];
        }),
      );
      const notes = ex.rentRoll.filter((r) => r.note && !r.edited);
      const result = {
        property: {
          name: strField(ex.fields.propertyName),
          address: strField(ex.fields.address),
          submarket: strField(ex.fields.submarket),
          buildingClass: strField(ex.fields.buildingClass),
          stories: numField(ex.fields.stories),
        },
        asOf: m.asOf,
        asOfDisplay: fmtDate(m.asOf),
        stated,
        metrics: lines.map((l) => ({ key: l.key, label: l.label, display: l.display, formula: l.formula, calculation: l.calc })),
        rollover24Months: {
          through: fmtDate(m.rollover.horizon),
          rentShare: fmtPct(m.rollover.rentShare, 1),
          sfShare: fmtPct(m.rollover.sfShare, 1),
          sf: fmtSf(m.rollover.sf),
          rent: fmtMoney(m.rollover.rent),
          leases: [...m.rollover.rows]
            .sort((a, b) => (a.leaseEnd ?? '').localeCompare(b.leaseEnd ?? ''))
            .map((r) => `${r.tenant} (Suite ${r.suite}, ${fmtSf(r.sf)}, ends ${fmtDate(r.leaseEnd)})`),
        },
        topTenantsByRent: m.concentration.byTenant.slice(0, 3).map((t) => ({ tenant: t.tenant, shareOfRent: fmtPct(t.share, 1), rent: fmtMoney(t.rent), sf: fmtSf(t.sf) })),
        crossChecks: m.checks.map((c) => ({ check: c.label, stated: c.statedDisplay, computed: c.computedDisplay, difference: c.diffDisplay, status: c.status })),
        rentRollNotes: notes.map((r) => ({ suite: r.suite, tenant: r.tenant, note: r.note })),
        vacantSuites: ex.rentRoll.filter((r) => r.vacant).map((r) => `Suite ${r.suite} (floor ${r.floor}, ${fmtSf(r.sf)})`),
      };
      const sources = [
        ...compact(statedKeys.map((k) => quoteSource(ex.fields, k))),
        ...lines.filter((l) => l.value != null).map((l) => formulaSource(l.key, l.label, `${l.formula}: ${l.calc}`)),
        ...m.checks.filter((c) => c.status === 'mismatch').map((c) => formulaSource(`check:${c.key}`, `Cross-check: ${c.label}`, c.explanation)),
        ...notes.map(rowSource),
        ...ex.rentRoll.filter((r) => r.vacant).map(rowSource),
      ];
      return { result, sources };
    },
  },

  filterRentRoll: {
    decl: {
      name: 'filterRentRoll',
      description:
        'Rows of the rent roll that match all given filters, with totals and their share of leased SF and in-place rent. Dates are ISO (YYYY-MM-DD). Omit a filter to ignore it.',
      parameters: {
        type: 'object',
        properties: {
          tenant: { type: 'string', description: 'Case-insensitive part of the tenant name' },
          expiresBefore: { type: 'string', description: 'Lease ends strictly before this date' },
          expiresOnOrAfter: { type: 'string', description: 'Lease ends on or after this date' },
          floor: { type: 'integer', description: 'Floor number; matches suites spanning several floors' },
          vacant: { type: 'boolean', description: 'true for vacant suites only, false for leased only' },
          minSf: { type: 'number' },
        },
      },
    },
    run: (args, data) => {
      if (!data.deal) return { result: NO_DEAL, sources: [] };
      const rows = data.deal.extraction.rentRoll;
      const tenant = str(args, 'tenant')?.toLowerCase() ?? null;
      const before = date(args, 'expiresBefore');
      const after = date(args, 'expiresOnOrAfter');
      const floor = num(args, 'floor');
      const vacant = typeof args.vacant === 'boolean' ? args.vacant : null;
      const minSf = num(args, 'minSf');
      const hit = rows.filter((r) => {
        if (tenant && !r.tenant.toLowerCase().includes(tenant)) return false;
        if (vacant != null && r.vacant !== vacant) return false;
        if (floor != null && !floorsOf(r.floor).includes(floor)) return false;
        if (minSf != null && (r.sf ?? 0) < minSf) return false;
        if (before || after) {
          if (!r.leaseEnd || !isIsoDate(r.leaseEnd) || r.vacant) return false;
          if (before && toUtcMs(r.leaseEnd) >= toUtcMs(before)) return false;
          if (after && toUtcMs(r.leaseEnd) < toUtcMs(after)) return false;
        }
        return true;
      });
      const all = rentRollTotals(rows);
      const sf = hit.reduce((s, r) => s + (r.sf ?? 0), 0);
      const leasedSf = hit.filter(isLeased).reduce((s, r) => s + (r.sf ?? 0), 0);
      const rent = hit.filter(isLeased).reduce((s, r) => s + annualRent(r), 0);
      const sorted = [...hit].sort((a, b) => (a.leaseEnd ?? '9999').localeCompare(b.leaseEnd ?? '9999'));
      const others = rows.filter((r) => r.note && !hit.includes(r));
      const result = {
        filters: { tenant, expiresBefore: before, expiresOnOrAfter: after, floor, vacant, minSf },
        count: hit.length,
        rows: sorted.slice(0, 40).map(rowView),
        totals: {
          sf: fmtSf(sf),
          annualRent: fmtMoney(rent),
          shareOfLeasedSf: all.leasedSf > 0 ? fmtPct(leasedSf / all.leasedSf, 1) : '—',
          shareOfInPlaceRent: all.annualRent > 0 ? fmtPct(rent / all.annualRent, 1) : '—',
        },
        otherRowsWithReviewerNotes: others.map((r) => ({ suite: r.suite, tenant: r.tenant, leaseEnd: fmtDate(r.leaseEnd), note: r.note })),
      };
      return { result, sources: [...sorted.slice(0, 40).map(rowSource), ...others.map(rowSource)] };
    },
  },

  leaseExpirationsByYear: {
    decl: {
      name: 'leaseExpirationsByYear',
      description: 'Leased SF and in-place rent expiring in each calendar year, with the tenants, from the rent roll.',
      parameters: { type: 'object', properties: {} },
    },
    run: (_args, data) => {
      if (!data.deal) return { result: NO_DEAL, sources: [] };
      const ex = data.deal.extraction;
      const m = computeDealMetrics(ex, data.deal.financing, data.today);
      const years = expirationsByYear(ex.rentRoll, m.asOf);
      const t = m.totals;
      return {
        result: years.map((y) => ({
          year: y.year,
          sf: fmtSf(y.sf),
          rent: fmtMoney(y.rent),
          shareOfLeasedSf: t.leasedSf > 0 ? fmtPct(y.sf / t.leasedSf, 1) : '—',
          tenants: y.tenants,
        })),
        sources: [formulaSource('expirations', 'Lease expirations by year', `Leased rows grouped by lease-end year, as of ${fmtDate(m.asOf)}`)],
      };
    },
  },

  capRateAtPrice: {
    decl: {
      name: 'capRateAtPrice',
      description: 'Going-in cap rate (stated NOI ÷ price) and price per SF at a given purchase price, compared with the asking price.',
      parameters: {
        type: 'object',
        properties: { price: { type: 'number', description: 'Purchase price in dollars, e.g. 110000000' } },
        required: ['price'],
      },
    },
    run: (args, data) => {
      if (!data.deal) return { result: NO_DEAL, sources: [] };
      const f = data.deal.extraction.fields;
      const price = num(args, 'price');
      const noi = numField(f.statedNoi);
      const asking = numField(f.askingPrice);
      const rsf = numField(f.rentableSf);
      if (price == null || price <= 0) return { result: { error: 'price must be a positive number of dollars' }, sources: [] };
      if (noi == null) return { result: { error: 'The memo has no stated NOI' }, sources: [] };
      const cap = noi / price;
      const result = {
        price: fmtMoney(price),
        noi: fmtMoney(noi),
        capRate: fmtPct(cap),
        pricePerSf: fmtPsf(pricePerSf(price, rsf)),
        asking: asking ? { price: fmtMoney(asking), capRate: fmtPct(noi / asking), discountToAsking: fmtPct((asking - price) / asking, 1) } : null,
      };
      return {
        result,
        sources: compact([
          quoteSource(f, 'statedNoi'),
          quoteSource(f, 'askingPrice'),
          formulaSource('capAtPrice', 'Cap rate at price', `Stated NOI ÷ price: ${fmtMoney(noi)} ÷ ${fmtMoney(price)} = ${fmtPct(cap)}`),
        ]),
      };
    },
  },

  financingAtTerms: {
    decl: {
      name: 'financingAtTerms',
      description:
        'Loan amount, annual debt service, DSCR (NOI ÷ debt service) and cash-on-cash at given loan terms. Defaults: the asking price and the amortization set in Deal Desk.',
      parameters: {
        type: 'object',
        properties: {
          ltv: { type: 'number', description: 'Loan-to-value, e.g. 0.65 for 65%' },
          rate: { type: 'number', description: 'Annual interest rate, e.g. 0.0675 for 6.75%' },
          amortYears: { type: 'number', description: 'Amortization in years; 0 = interest-only' },
          price: { type: 'number', description: 'Purchase price in dollars' },
        },
        required: ['ltv', 'rate'],
      },
    },
    run: (args, data) => {
      if (!data.deal) return { result: NO_DEAL, sources: [] };
      const f = data.deal.extraction.fields;
      const ltv = ratio(args, 'ltv');
      const rate = ratio(args, 'rate');
      const amort = num(args, 'amortYears') ?? data.deal.financing.amortYears;
      const price = num(args, 'price') ?? numField(f.askingPrice);
      const noi = numField(f.statedNoi);
      if (ltv == null || rate == null || ltv < 0 || ltv > 0.95 || rate < 0 || rate > 0.3) {
        return { result: { error: 'ltv must be 0–0.95 and rate 0–0.30 (as ratios)' }, sources: [] };
      }
      const r = financing(price, noi, { ltv, rate, amortYears: amort });
      if (!r) return { result: { error: 'Price or NOI missing from the memo' }, sources: [] };
      const terms = `${fmtPct(ltv, 0)} LTV, ${fmtPct(rate)} rate, ${amort > 0 ? `${amort}-year amortization` : 'interest-only'}`;
      return {
        result: {
          terms,
          price: fmtMoney(r.price),
          loan: fmtMoney(r.loan),
          equity: fmtMoney(r.equity),
          annualDebtService: fmtMoney(r.debtService),
          noi: fmtMoney(noi),
          dscr: fmtRatio(r.dscr),
          cashFlowAfterDebt: fmtMoney(r.cashFlow),
          cashOnCash: fmtPct(r.cashOnCash),
        },
        sources: compact([
          quoteSource(f, 'statedNoi'),
          args.price == null ? quoteSource(f, 'askingPrice') : null,
          formulaSource('financingAtTerms', `Financing at ${terms}`, `Debt service on ${fmtMoney(r.loan)}; DSCR = ${fmtMoney(noi)} ÷ ${fmtMoney(r.debtService)} = ${fmtRatio(r.dscr)}`),
        ]),
      };
    },
  },

  projectReturns: {
    decl: {
      name: 'projectReturns',
      description:
        'Hold-period returns for the memo building: levered and unlevered IRR, equity multiple, average cash-on-cash, exit value, a year-by-year cash flow, and the highest price that still earns a target levered IRR. Projected lease by lease from the rent roll. Defaults: the assumptions and loan terms set in Deal Desk (Returns view). Pass only what the question changes.',
      parameters: {
        type: 'object',
        properties: {
          holdYears: { type: 'number', description: 'Hold period in years, 1-15' },
          exitCap: { type: 'number', description: 'Exit cap rate, e.g. 0.07 for 7%' },
          price: { type: 'number', description: 'Purchase price in dollars' },
          marketRentPsf: { type: 'number', description: 'Market rent, $ per SF per year' },
          marketRentGrowth: { type: 'number', description: 'Annual market rent growth, e.g. 0.03' },
          renewalProb: { type: 'number', description: 'Renewal probability, e.g. 0.65' },
          downtimeMonths: { type: 'number', description: 'Months a suite sits empty before a new tenant pays' },
          targetLeveredIrr: { type: 'number', description: 'Target levered IRR for the maximum-price answer, e.g. 0.15' },
          ltv: { type: 'number', description: 'Loan-to-value, e.g. 0.65' },
          rate: { type: 'number', description: 'Loan interest rate, e.g. 0.0675' },
        },
      },
    },
    run: (args, data) => {
      if (!data.deal) return { result: NO_DEAL, sources: [] };
      const ex = data.deal.extraction;
      const f = ex.fields;
      const base: ReturnsAssumptions = { ...DEFAULT_RETURNS, ...(data.deal.returns ?? {}) };
      const a: ReturnsAssumptions = { ...base };
      const hold = num(args, 'holdYears');
      if (hold != null) a.holdYears = Math.min(Math.max(Math.round(hold), 1), 15);
      for (const k of ['exitCap', 'marketRentGrowth', 'renewalProb', 'targetLeveredIrr'] as const) {
        const v = ratio(args, k);
        if (v != null) a[k] = v;
      }
      const mr = num(args, 'marketRentPsf');
      if (mr != null && mr > 0) a.marketRentPsf = mr;
      const dt = num(args, 'downtimeMonths');
      if (dt != null && dt >= 0) a.downtimeMonths = dt;
      const fin = { ...data.deal.financing };
      const ltv = ratio(args, 'ltv');
      const rate = ratio(args, 'rate');
      if (ltv != null) fin.ltv = Math.min(Math.max(ltv, 0), 0.95);
      if (rate != null) fin.rate = rate;
      const asOf = computeDealMetrics(ex, fin, data.today).asOf;
      const res = analyzeReturns(ex, asOf, fin, a, num(args, 'price') ?? undefined);
      if ('error' in res) return { result: { error: res.error }, sources: [] };
      const r = res.base;
      const ra = res.ops.assumptions;
      const h = ra.holdYears;
      const assumptions = [
        `${h}-year hold`,
        `${fmtPct(ra.exitCap)} exit cap${ra.exitCapDerived ? ' (going-in + 25 bps)' : ''}`,
        `market rent ${fmtPsf(ra.marketRentPsf)}/SF${ra.marketRentDerived ? ' (rent roll average)' : ''} growing ${fmtPct(ra.marketRentGrowth, 1)} a year`,
        `${fmtPct(ra.renewalProb, 0)} renewal probability`,
        `${ra.downtimeMonths} months downtime`,
        `${fmtPct(fin.ltv, 0)} LTV at ${fmtPct(fin.rate)}`,
      ].join(', ');
      return {
        result: {
          assumptions,
          price: fmtMoney(r.price),
          equity: fmtMoney(r.equity),
          leveredIrr: fmtPct(r.leveredIrr, 1),
          unleveredIrr: fmtPct(r.unleveredIrr, 1),
          equityMultiple: fmtRatio(r.equityMultiple),
          averageCashOnCash: fmtPct(r.avgCashOnCash, 1),
          exitValue: fmtMoney(r.exitValue),
          exitNoi: fmtMoney(r.exitNoi),
          profit: fmtMoney(r.profit),
          targetLeveredIrr: fmtPct(ra.targetLeveredIrr, 1),
          maxPriceForTarget: res.maxPrice == null ? 'not reachable at any price from 30% to 200% of asking' : fmtMoney(res.maxPrice),
          years: res.ops.years.slice(0, h).map((y, i) => ({
            year: y.year,
            period: y.period,
            noi: fmtMoney(y.noi),
            leasingCosts: fmtMoney(y.leasingCosts),
            cashFlowAfterDebt: fmtMoney(r.years[i].leveredCashFlow),
          })),
        },
        sources: compact([
          args.price == null ? quoteSource(f, 'askingPrice') : null,
          quoteSource(f, 'operatingExpenses'),
          formulaSource('projectReturns', `Returns, ${h}-year hold`, `Lease-by-lease projection from ${ex.rentRoll.length} rent-roll rows: ${assumptions}. Levered IRR ${fmtPct(r.leveredIrr, 1)}, unlevered ${fmtPct(r.unleveredIrr, 1)}.`),
        ]),
      };
    },
  },

  listVacantSuites: {
    decl: {
      name: 'listVacantSuites',
      description: 'Vacant suites in the leasing portfolio (not the memo building), optionally filtered by building name or floor.',
      parameters: {
        type: 'object',
        properties: { buildingName: { type: 'string' }, floor: { type: 'integer' } },
      },
    },
    run: (args, data) => {
      const name = str(args, 'buildingName')?.toLowerCase() ?? null;
      const floor = num(args, 'floor');
      const suites = data.suites.filter((s) => {
        const b = data.buildings.find((x) => x.id === s.buildingId);
        if (name && !b?.name.toLowerCase().includes(name)) return false;
        if (floor != null && s.floor !== floor) return false;
        return true;
      });
      const by = (s: Suite) => data.buildings.find((b) => b.id === s.buildingId);
      return {
        result: suites.map((s) => ({
          building: by(s)?.name,
          submarket: by(s)?.submarket,
          suite: s.suite,
          floor: s.floor,
          sf: fmtSf(s.sf),
          askingRent: fmtPsf(s.askingRent),
          available: fmtDate(s.availableDate),
          features: s.features,
        })),
        sources: suites.map((s) => suiteSource(s, by(s))),
      };
    },
  },

  matchSuites: {
    decl: {
      name: 'matchSuites',
      description:
        'Portfolio suites that fit a requirement: size within ±20% of the range, asking rent within budget ($/SF/yr), available by the move-in date. Returns full and partial fits with the reason for each check.',
      parameters: {
        type: 'object',
        properties: {
          sfMin: { type: 'number' },
          sfMax: { type: 'number' },
          budgetPsf: { type: 'number', description: 'Budget in $ per SF per year' },
          moveInDate: { type: 'string', description: 'ISO date' },
        },
        required: ['sfMin'],
      },
    },
    run: (args, data) => {
      const min = num(args, 'sfMin');
      if (min == null || min <= 0) return { result: { error: 'sfMin must be a positive number' }, sources: [] };
      const req: Requirement = { sfMin: min, sfMax: num(args, 'sfMax') ?? min, budgetPsf: num(args, 'budgetPsf'), moveInDate: date(args, 'moveInDate') };
      const matches = matchSuites(req, data.suites, data.buildings);
      return { result: { requirement: req, matches: matches.map(matchView) }, sources: matches.map((m) => suiteSource(m.suite, m.building)) };
    },
  },

  listInquiries: {
    decl: {
      name: 'listInquiries',
      description:
        'Leasing inquiries with the extracted requirement, computed lead score (0–100), band, routing and pipeline stage. Optionally filter by stage (New, Hot, Warm, Cold, Spam, Replied) or minimum score.',
      parameters: {
        type: 'object',
        properties: { stage: { type: 'string' }, minScore: { type: 'number' } },
      },
    },
    run: (args, data) => {
      const stage = str(args, 'stage')?.toLowerCase() ?? null;
      const minScore = num(args, 'minScore');
      const rows = data.inquiries
        .map((q) => ({ q, s: scored(q, data) }))
        .filter(({ q, s }) => {
          const st = s ? s.stage : q.sent ? 'Replied' : 'New';
          if (stage && st.toLowerCase() !== stage) return false;
          if (minScore != null && (s?.score.score ?? -1) < minScore) return false;
          return true;
        });
      return {
        result: rows.map(({ q, s }) => ({
          id: q.inquiry.id,
          from: q.inquiry.from.replace(/\s*<.*>$/, ''),
          channel: q.inquiry.channel,
          subject: q.inquiry.subject,
          analyzed: !!q.extraction,
          ...(q.extraction
            ? {
                summary: q.extraction.summary,
                company: q.extraction.company.value,
                language: q.extraction.language.name,
                spam: q.extraction.isSpam,
                sfRange: s && s.req.sfMin ? `${fmtSf(s.req.sfMin)}${s.req.sfMax && s.req.sfMax !== s.req.sfMin ? `–${fmtSf(s.req.sfMax)}` : ''}` : 'not stated',
                budget: s?.req.budgetPsf != null ? `${fmtPsf(s.req.budgetPsf)}/yr` : 'not stated',
                moveIn: s?.req.moveInDate ? fmtDate(s.req.moveInDate) : 'not stated',
              }
            : {}),
          score: s?.score.score ?? null,
          band: s?.score.band ?? null,
          stage: s ? s.stage : q.sent ? 'Replied' : 'New',
          routing: s?.routing.action ?? null,
          bestMatches: s ? s.matches.slice(0, 2).map((m) => `${m.building.name} Suite ${m.suite.suite} (${m.fit} fit)`) : [],
        })),
        sources: rows.map(({ q }) => inquirySource(q)),
      };
    },
  },

  listPipelineDeals: {
    decl: {
      name: 'listPipelineDeals',
      description:
        "The firm's acquisitions pipeline: each deal's stage, submarket, asset type, owner, asking price, NOI, size, occupancy, computed going-in cap rate and price per SF, levered IRR if underwritten, and IC approval status. Also totals for open deals (Screening, Underwriting, IC review, LOI). Optionally filter by stage or by a name fragment.",
      parameters: {
        type: 'object',
        properties: { stage: { type: 'string' }, name: { type: 'string' } },
      },
    },
    run: (args, data) => {
      const all = data.pipeline ?? [];
      if (!all.length) return { result: { error: 'No pipeline data is available.' }, sources: [] };
      const stage = str(args, 'stage')?.toLowerCase() ?? null;
      const name = str(args, 'name')?.toLowerCase() ?? null;
      const rows = all.filter((d) => (!stage || d.stage.toLowerCase() === stage) && (!name || d.name.toLowerCase().includes(name)));
      const OPEN = ['screening', 'underwriting', 'ic review', 'loi'];
      const open = all.filter((d) => OPEN.includes(d.stage.toLowerCase()));
      const priced = open.filter((d) => d.price && d.noi != null);
      const px = priced.reduce((s, d) => s + d.price!, 0);
      return {
        result: {
          totals: {
            openDeals: open.length,
            openVolume: fmtMoney(open.reduce((s, d) => s + (d.price ?? 0), 0)),
            priceWeightedCapRate: px > 0 ? fmtPct(priced.reduce((s, d) => s + d.noi!, 0) / px) : 'not available',
          },
          deals: rows.map((d) => ({
            name: d.name,
            stage: d.stage,
            submarket: d.submarket ?? 'not stated',
            assetType: d.assetType,
            owner: d.owner,
            askingPrice: fmtMoney(d.price),
            noi: fmtMoney(d.noi),
            size: d.rsf != null ? fmtSf(d.rsf) : 'not stated',
            occupancy: d.occupancy != null ? fmtPct(d.occupancy) : 'not stated',
            capRate: d.noi != null && d.price ? fmtPct(d.noi / d.price) : 'not available',
            pricePerSf: d.price && d.rsf ? fmtPsf(pricePerSf(d.price, d.rsf)) : 'not available',
            leveredIrr: d.leveredIrr != null ? `${fmtPct(d.leveredIrr)} over ${d.holdYears ?? '?'} years` : 'not underwritten',
            icApproval: d.approval ?? 'none',
          })),
        },
        sources: [
          ...rows.slice(0, 12).map((d) => ({
            kind: 'pipeline' as const,
            id: `pipeline-${d.name}`,
            label: d.name,
            detail: `${d.stage} · ${fmtMoney(d.price)} · NOI ${fmtMoney(d.noi)}`,
          })),
          { kind: 'formula' as const, id: 'formula-pipeline-cap', label: 'Cap rate', detail: 'Going-in cap rate = NOI ÷ asking price; open-pipeline cap rate is weighted by price.' },
        ],
      };
    },
  },

  inquiriesForSpace: {
    decl: {
      name: 'inquiriesForSpace',
      description:
        'Which analyzed, non-spam inquiries fit a given portfolio space (by building name, floor and/or suite), using the same size, budget and availability checks as the Leasing tab.',
      parameters: {
        type: 'object',
        properties: { buildingName: { type: 'string' }, floor: { type: 'integer' }, suite: { type: 'string' } },
      },
    },
    run: (args, data) => {
      const name = str(args, 'buildingName')?.toLowerCase() ?? null;
      const floor = num(args, 'floor');
      const suite = str(args, 'suite');
      const space = data.suites.filter((s) => {
        const b = data.buildings.find((x) => x.id === s.buildingId);
        if (name && !b?.name.toLowerCase().includes(name)) return false;
        if (floor != null && s.floor !== floor) return false;
        if (suite && s.suite !== suite) return false;
        return true;
      });
      if (space.length === 0) {
        return { result: { error: 'No vacant portfolio suite matches that building, floor or suite.', vacantFloors: data.suites.map((s) => s.floor) }, sources: [] };
      }
      const fits: { q: AskInquiry; matches: SuiteMatch[]; score: number }[] = [];
      const notAnalyzed = data.inquiries.filter((q) => !q.extraction).length;
      for (const q of data.inquiries) {
        if (!q.extraction || q.extraction.isSpam) continue;
        const matches = matchSuites(requirementOf(q.extraction), space, data.buildings);
        if (matches.length) fits.push({ q, matches, score: scored(q, data)?.score.score ?? 0 });
      }
      fits.sort((a, b) => b.score - a.score);
      const by = (s: Suite) => data.buildings.find((b) => b.id === s.buildingId);
      return {
        result: {
          space: space.map((s) => `${by(s)?.name} Suite ${s.suite}, floor ${s.floor}, ${fmtSf(s.sf)}, asking ${fmtPsf(s.askingRent)}, available ${fmtDate(s.availableDate)}`),
          inquiriesNotYetAnalyzed: notAnalyzed,
          fits: fits.map(({ q, matches, score }) => ({
            from: q.inquiry.from.replace(/\s*<.*>$/, ''),
            company: q.extraction?.company.value ?? null,
            score,
            matches: matches.map(matchView),
          })),
        },
        sources: [...space.map((s) => suiteSource(s, by(s))), ...fits.map(({ q }) => inquirySource(q))],
      };
    },
  },
};

Object.assign(TOOLS, RECORDS_TOOLS);

export const ASK_TOOL_DECLARATIONS: ToolDeclaration[] = Object.values(TOOLS).map((t) => t.decl);
export const ASK_TOOL_NAMES = Object.keys(TOOLS);

export function runAskTool(name: string, args: Record<string, unknown> | undefined, data: AskData): ToolOutput {
  const tool = TOOLS[name];
  if (!tool) return { result: { error: `Unknown tool ${name}` }, sources: [] };
  try {
    return tool.run(args ?? {}, data);
  } catch {
    return { result: { error: `${name} could not run on this data` }, sources: [] };
  }
}

/** One line per data set, so the model knows what it can ask the tools about. */
export function describeAskData(data: AskData): string {
  const lines = [`Today: ${data.today}.`];
  if (data.deal) {
    const f = data.deal.extraction.fields;
    lines.push(
      `Deal Desk: offering memo for ${strField(f.propertyName) ?? 'an unnamed property'} (${strField(f.submarket) ?? 'submarket not stated'}), ${data.deal.extraction.rentRoll.length} rent-roll rows.`,
    );
  } else {
    lines.push('Deal Desk: no offering memo loaded.');
  }
  lines.push(
    `Leasing portfolio (separate from the memo building): ${data.buildings.map((b) => b.name).join(', ')}; ${data.suites.length} vacant suites.`,
    `Leasing inbox: ${data.inquiries.length} inquiries, ${data.inquiries.filter((q) => q.extraction).length} analyzed.`,
  );
  if (data.pipeline?.length) lines.push(`Acquisitions pipeline: ${data.pipeline.length} deals (listPipelineDeals).`);
  if (data.records)
    lines.push(
      `Public records: ${data.records.buildingCount.toLocaleString('en-US')} Manhattan commercial buildings from city, county and SEC filings${data.records.checkedAt ? `, checked ${data.records.checkedAt.slice(0, 10)}` : ''}; ${data.records.named.length} named in the conversation or open on screen (findBuilding, searchBuildings, topTargets, conversionCandidates, loansComingDue, portfolioSummary).`,
    );
  return lines.join('\n');
}
