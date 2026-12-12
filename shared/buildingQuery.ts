// Plain-English search over the public-record buildings. The AI (or the rule parser when the AI
// is unavailable) returns only this filter object; it is validated here, shown as chips the user
// can remove, and applied by code. No model ever writes a query.

import type { Building, RecordAssetClass } from './records/types.js';
import type { SignalKey } from './targetSignals.js';

export const QUERY_CLASSES: RecordAssetClass[] = ['office', 'retail', 'mixed_use', 'hotel', 'multifamily', 'industrial'];

export const QUERY_SIGNALS: Record<SignalKey, string> = {
  loanDue: 'loan coming due',
  weakCoverage: 'weak coverage or special servicing',
  refinanceGap: 'refinance gap',
  lowOccupancy: 'low occupancy',
  tenantRollover: 'largest tenant rolling',
  olderMortgage: 'older large mortgage',
  loanAssigned: 'loan changed hands',
  cityCharges: 'unpaid city charges',
  vacantStorefronts: 'vacant storefronts',
  unsafeFacade: 'unsafe facade',
  conversionFit: 'conversion fit',
  unusedFar: 'unused floor area',
};

export interface BuildingQuery {
  classes: RecordAssetClass[];
  /** Submarket names, exactly as in the context list. */
  submarkets: string[];
  minSf: number | null;
  maxSf: number | null;
  minYear: number | null;
  maxYear: number | null;
  minFloors: number | null;
  /** Reported occupancy, percent 0–100. */
  minOcc: number | null;
  maxOcc: number | null;
  /** Last recorded sale (deed) in or after this year. */
  saleSince: number | null;
  /** Last recorded mortgage in or before this year. */
  mortgageBefore: number | null;
  /** A securitized loan matures within this many months. */
  loanDueMonths: number | null;
  /** Every listed signal must have fired (Targets only knows signals). */
  signals: SignalKey[];
  conversionEligible: boolean | null;
}

export interface BuildingQueryParse {
  query: BuildingQuery;
  /** Parts of the question no field can express. */
  unmatched: string[];
}

export interface BuildingQueryContext {
  submarkets: string[];
}

export const EMPTY_QUERY: BuildingQuery = {
  classes: [],
  submarkets: [],
  minSf: null,
  maxSf: null,
  minYear: null,
  maxYear: null,
  minFloors: null,
  minOcc: null,
  maxOcc: null,
  saleSince: null,
  mortgageBefore: null,
  loanDueMonths: null,
  signals: [],
  conversionEligible: null,
};

// ------------------------------------------------------------ validation

const n = (v: unknown, lo: number, hi: number): number | null => {
  const x = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v.replace(/[,\s$]/g, '')) : NaN;
  return Number.isFinite(x) && x >= lo && x <= hi ? x : null;
};

/** Keeps only known values, in range. Anything else from the model is dropped, never trusted. */
export function normalizeBuildingQuery(raw: unknown, ctx: BuildingQueryContext): BuildingQueryParse {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const q = (r.query && typeof r.query === 'object' ? r.query : r) as Record<string, unknown>;
  const arr = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  const subs = new Map(ctx.submarkets.map((s) => [s.toLowerCase(), s]));
  const year = (v: unknown) => n(v, 1700, 2100);
  const out: BuildingQuery = {
    classes: [...new Set(arr(q.classes).map((c) => c.toLowerCase().replace(/[\s-]+/g, '_')).filter((c): c is RecordAssetClass => (QUERY_CLASSES as string[]).includes(c)))],
    submarkets: [...new Set(arr(q.submarkets).map((s) => subs.get(s.toLowerCase())).filter((s): s is string => !!s))],
    minSf: n(q.minSf, 1, 1e8),
    maxSf: n(q.maxSf, 1, 1e8),
    minYear: year(q.minYear),
    maxYear: year(q.maxYear),
    minFloors: n(q.minFloors, 1, 200),
    minOcc: n(q.minOcc, 0, 100),
    maxOcc: n(q.maxOcc, 0, 100),
    saleSince: year(q.saleSince),
    mortgageBefore: year(q.mortgageBefore),
    loanDueMonths: n(q.loanDueMonths, 1, 240),
    signals: [...new Set(arr(q.signals).filter((s): s is SignalKey => s in QUERY_SIGNALS))],
    conversionEligible: typeof q.conversionEligible === 'boolean' ? q.conversionEligible : null,
  };
  if (out.minSf != null && out.maxSf != null && out.minSf > out.maxSf) [out.minSf, out.maxSf] = [out.maxSf, out.minSf];
  if (out.minYear != null && out.maxYear != null && out.minYear > out.maxYear) [out.minYear, out.maxYear] = [out.maxYear, out.minYear];
  if (out.minOcc != null && out.maxOcc != null && out.minOcc > out.maxOcc) [out.minOcc, out.maxOcc] = [out.maxOcc, out.minOcc];
  const unmatched = arr(r.unmatched).map((s) => s.slice(0, 80)).slice(0, 5);
  return { query: out, unmatched };
}

export function isEmptyQuery(q: BuildingQuery): boolean {
  return JSON.stringify(q) === JSON.stringify(EMPTY_QUERY);
}

// ------------------------------------------------------------ rule parser

/** "200,000", "200k", "1.2m", "1.2 million" → number. */
function amount(s: string): number | null {
  const m = /^\$?\s*([\d.,]+)\s*(k|thousand|m|mm|million)?$/i.exec(s.trim());
  if (!m) return null;
  const v = Number(m[1]!.replace(/,/g, ''));
  if (!Number.isFinite(v)) return null;
  const u = (m[2] ?? '').toLowerCase();
  return u === 'k' || u === 'thousand' ? v * 1e3 : u === 'm' || u === 'mm' || u === 'million' ? v * 1e6 : v;
}

const NUM = String.raw`\$?\s*[\d.,]+\s*(?:k|thousand|mm|m|million)?`;
const SF = String.raw`(?:sf|sq\.?\s*ft|square\s+feet|feet)`;

/** Offline parser for when the AI is unavailable. Covers the common phrasings; the chips show what it understood. */
export function parseBuildingQueryRules(text: string, ctx: BuildingQueryContext): BuildingQueryParse {
  const t = ` ${text.toLowerCase().replace(/\s+/g, ' ')} `;
  const q: BuildingQuery = { ...EMPTY_QUERY, classes: [], submarkets: [], signals: [] };
  const cls: [RegExp, RecordAssetClass][] = [
    [/\boffices?\b/, 'office'],
    [/\bretail\b|\bstores?\b|\bshops?\b/, 'retail'],
    [/\bmixed[- ]use\b/, 'mixed_use'],
    [/\bhotels?\b/, 'hotel'],
    [/\bmulti-?family\b|\bapartments?\b|\brental buildings?\b|\bresidential\b/, 'multifamily'],
    [/\bindustrial\b|\bwarehouses?\b/, 'industrial'],
  ];
  const conversionWords = /\bconver(t|sion|sions|ted)\b/.test(t);
  for (const [re, c] of cls) if (re.test(t) && !(c === 'multifamily' && conversionWords)) q.classes.push(c);
  // Longest names first, each match blanked out, so "Midtown South" does not also match "Midtown".
  let rest = t;
  for (const s of [...ctx.submarkets].sort((x, y) => y.length - x.length)) {
    const re = new RegExp(`(^|[^a-z])${s.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=[^a-z]|$)`);
    if (re.test(rest)) {
      q.submarkets.push(s);
      rest = rest.replace(re, '$1 ');
    }
  }

  let m: RegExpExecArray | null;
  if ((m = new RegExp(String.raw`between (${NUM}) and (${NUM}) ?${SF}`).exec(t))) {
    q.minSf = amount(m[1]!);
    q.maxSf = amount(m[2]!);
  } else {
    if ((m = new RegExp(String.raw`(?:over|above|more than|at least|bigger than|larger than|>=?) ?(${NUM}) ?${SF}`).exec(t))) q.minSf = amount(m[1]!);
    if ((m = new RegExp(String.raw`(?:under|below|less than|at most|smaller than|<=?) ?(${NUM}) ?${SF}`).exec(t))) q.maxSf = amount(m[1]!);
  }
  if (/\bpre-?war\b/.test(t)) q.maxYear = 1945;
  if ((m = /built (?:before|prior to|until) (\d{4})/.exec(t))) q.maxYear = Number(m[1]) - 1;
  if ((m = /built (?:after|since) (\d{4})/.exec(t))) q.minYear = Number(m[1]) + (/after/.test(m[0]) ? 1 : 0);
  if ((m = /(?:at least|over|more than|minimum) (\d{1,3}) (?:floors|stories|storeys)/.exec(t)) || (m = /(\d{1,3})\+ (?:floors|stories|storeys)/.exec(t))) q.minFloors = Number(m[1]) + (/over|more than/.test(m[0]) ? 1 : 0);
  if ((m = /(?:under|below|less than|at most) (\d{1,3}) ?(?:%|percent) (?:occupied|occupancy|leased)/.exec(t)) || (m = /(?:occupancy|occupied|leased) (?:under|below|less than|at most) (\d{1,3}) ?(?:%|percent)/.exec(t))) q.maxOcc = Number(m[1]);
  if ((m = /(?:over|above|more than|at least) (\d{1,3}) ?(?:%|percent) (?:occupied|occupancy|leased)/.exec(t))) q.minOcc = Number(m[1]);
  if ((m = /(?:sold|bought|traded|changed hands) (?:since|after|in or after) (\d{4})/.exec(t))) q.saleSince = Number(m[1]);
  if ((m = /(?:mortgage|financed|refinanced|loan) (?:before|prior to|in or before) (\d{4})/.exec(t))) q.mortgageBefore = Number(m[1]);

  const due = /\b(loans?|debt|cmbs|mortgages?) (?:coming due|maturing|matures|due)\b|\bmaturing (?:loans?|debt)\b|\bmaturit(y|ies)\b/.test(t);
  if (due) {
    if ((m = /(?:within|in|next) (\d{1,3}) (months?|years?)/.exec(t))) q.loanDueMonths = Number(m[1]) * (m[2]!.startsWith('year') ? 12 : 1);
    else if (/next year|this year/.test(t)) q.loanDueMonths = 12;
    else q.signals.push('loanDue');
  }
  const sig: [RegExp, SignalKey][] = [
    [/special servic|weak coverage|\bdscr\b|delinquen|distress/, 'weakCoverage'],
    [/refinanc(e|ing) (gap|risk|trouble)|can'?t refinance|refi gap/, 'refinanceGap'],
    [/low occupancy|half[- ]empty|mostly vacant|high vacancy/, 'lowOccupancy'],
    [/rollover|leases? expir|tenant leaving|largest tenant/, 'tenantRollover'],
    [/old(er)? (large )?mortgage|no refinanc/, 'olderMortgage'],
    [/assign(ed|ment)|loan (sold|changed hands|traded)/, 'loanAssigned'],
    [/\bliens?\b|unpaid (city |property )?(charges|taxes)|tax lien|owes the city/, 'cityCharges'],
    [/vacant storefronts?|empty storefronts?|vacant retail/, 'vacantStorefronts'],
    [/unsafe facade|facade/, 'unsafeFacade'],
    [/air rights|unused (floor area|far|development rights)|development rights|underbuilt/, 'unusedFar'],
  ];
  for (const [re, k] of sig) if (re.test(t)) q.signals.push(k);
  if (conversionWords) q.conversionEligible = true;
  return normalizeBuildingQuery({ query: q, unmatched: [] }, ctx);
}

/**
 * The filter in a chat question. A short follow-up ("and in Midtown?", "what about hotels?") keeps
 * the earlier question's filters and replaces only the ones it mentions. Null when there is none.
 */
export function chatBuildingQuery(question: string, earlier: string | null, ctx: BuildingQueryContext): BuildingQuery | null {
  const q = parseBuildingQueryRules(question, ctx).query;
  if (isEmptyQuery(q)) return null;
  if (!earlier || !/^\s*(and|what about|how about|only|just|same)\b/i.test(question)) return q;
  const base = parseBuildingQueryRules(earlier, ctx).query;
  const set = Object.entries(q).filter(([, v]) => (Array.isArray(v) ? v.length > 0 : v != null));
  return { ...base, ...Object.fromEntries(set) };
}

// ------------------------------------------------------------ chips

export interface QueryChip {
  key: string;
  label: string;
}

const fmtN = (x: number) => Math.round(x).toLocaleString('en-US');
const CLASS_LABEL: Record<string, string> = { office: 'Office', retail: 'Retail', mixed_use: 'Mixed use', hotel: 'Hotel', multifamily: 'Multifamily', industrial: 'Industrial' };

export function queryChips(q: BuildingQuery): QueryChip[] {
  const c: QueryChip[] = [];
  for (const x of q.classes) c.push({ key: `class:${x}`, label: CLASS_LABEL[x] ?? x });
  for (const s of q.submarkets) c.push({ key: `sub:${s}`, label: s });
  if (q.minSf != null) c.push({ key: 'minSf', label: `${fmtN(q.minSf)} SF or more` });
  if (q.maxSf != null) c.push({ key: 'maxSf', label: `${fmtN(q.maxSf)} SF or less` });
  if (q.minYear != null) c.push({ key: 'minYear', label: `Built ${q.minYear} or later` });
  if (q.maxYear != null) c.push({ key: 'maxYear', label: `Built ${q.maxYear} or earlier` });
  if (q.minFloors != null) c.push({ key: 'minFloors', label: `${q.minFloors}+ floors` });
  if (q.minOcc != null) c.push({ key: 'minOcc', label: `Occupancy ${q.minOcc}% or more` });
  if (q.maxOcc != null) c.push({ key: 'maxOcc', label: `Occupancy ${q.maxOcc}% or less` });
  if (q.saleSince != null) c.push({ key: 'saleSince', label: `Sold in ${q.saleSince} or later` });
  if (q.mortgageBefore != null) c.push({ key: 'mortgageBefore', label: `Last mortgage ${q.mortgageBefore} or earlier` });
  if (q.loanDueMonths != null) c.push({ key: 'loanDueMonths', label: `Securitized loan due within ${q.loanDueMonths} months` });
  for (const s of q.signals) c.push({ key: `sig:${s}`, label: `Signal: ${QUERY_SIGNALS[s]}` });
  if (q.conversionEligible != null) c.push({ key: 'conversionEligible', label: q.conversionEligible ? 'Conversion-eligible' : 'Not conversion-eligible' });
  return c;
}

export function removeChip(q: BuildingQuery, key: string): BuildingQuery {
  const [kind, val] = key.includes(':') ? [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)] : [key, ''];
  if (kind === 'class') return { ...q, classes: q.classes.filter((x) => x !== val) };
  if (kind === 'sub') return { ...q, submarkets: q.submarkets.filter((x) => x !== val) };
  if (kind === 'sig') return { ...q, signals: q.signals.filter((x) => x !== val) };
  if (kind === 'conversionEligible') return { ...q, conversionEligible: null };
  return { ...q, [kind]: null };
}

// ------------------------------------------------------------ matching

export interface QueryFacts {
  b: Pick<Building, 'assetClass' | 'submarket' | 'grossSf' | 'yearBuilt' | 'floors'>;
  /** Latest reported occupancy, percent. */
  occ: number | null;
  lastSaleYear: number | null;
  lastMortgageYear: number | null;
  /** Earliest maturity of a securitized loan on the building (ISO date). */
  loanMaturity: string | null;
  /** Signals that fired, when known (Targets). Null means unknown, and signal conditions fail. */
  signals: ReadonlySet<SignalKey> | null;
  conversionEligible: boolean | null;
}

/** True when the building meets every condition. A missing fact never passes a condition on it. */
export function matchesBuildingQuery(f: QueryFacts, q: BuildingQuery, today: string): boolean {
  const b = f.b;
  if (q.classes.length && !q.classes.includes(b.assetClass)) return false;
  if (q.submarkets.length && !q.submarkets.includes(b.submarket ?? '')) return false;
  if (q.minSf != null && (b.grossSf == null || b.grossSf < q.minSf)) return false;
  if (q.maxSf != null && (b.grossSf == null || b.grossSf > q.maxSf)) return false;
  if (q.minYear != null && (b.yearBuilt == null || b.yearBuilt < q.minYear)) return false;
  if (q.maxYear != null && (b.yearBuilt == null || b.yearBuilt > q.maxYear)) return false;
  if (q.minFloors != null && (b.floors == null || b.floors < q.minFloors)) return false;
  if (q.minOcc != null && (f.occ == null || f.occ < q.minOcc)) return false;
  if (q.maxOcc != null && (f.occ == null || f.occ > q.maxOcc)) return false;
  if (q.saleSince != null && (f.lastSaleYear == null || f.lastSaleYear < q.saleSince)) return false;
  if (q.mortgageBefore != null && (f.lastMortgageYear == null || f.lastMortgageYear > q.mortgageBefore)) return false;
  if (q.loanDueMonths != null) {
    const end = new Date(`${today}T00:00:00Z`);
    end.setUTCMonth(end.getUTCMonth() + q.loanDueMonths);
    if (!f.loanMaturity || f.loanMaturity < today || f.loanMaturity > end.toISOString().slice(0, 10)) return false;
  }
  if (q.signals.length && (!f.signals || q.signals.some((s) => !f.signals!.has(s)))) return false;
  if (q.conversionEligible != null && f.conversionEligible !== q.conversionEligible) return false;
  return true;
}
