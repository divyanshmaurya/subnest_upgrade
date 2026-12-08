// Plain-English listing search. The AI (or, offline, the rule parser below) turns a question
// into a ListingFilter and nothing else; code validates it with normalizeFilter and builds the
// parameterized SQL. Six suggested questions ship with bundled parses so the demo works offline.

import { EMPTY_FILTER, normalizeFilter, type ListingFilter, type SortKey } from './marketQuery.js';
import { SIGNAL_DEFS, type SignalKey } from './marketSignals.js';
import { ASSET_LABEL, type AssetClass, type MarketId } from './marketTypes.js';
import type { MarketDataset } from './marketDataset.js';

export interface MarketParseContext {
  marketId: MarketId;
  currency: string;
  areaUnit: 'sf' | 'sqm';
  /** The data's as-of date, YYYY-MM-DD: "the next 12 months" counts from here. */
  asOf: string;
  districts: string[];
  submarkets: { id: string; name: string; district: string }[];
}

export interface MarketQueryInput {
  text: string;
  context: MarketParseContext;
}

export interface MarketQueryParse {
  filter: ListingFilter;
  /** Words the parser could not use. Shown so nothing is silently ignored. */
  unmatched: string[];
}

export function parseContextFor(ds: MarketDataset): MarketParseContext {
  return {
    marketId: ds.id,
    currency: ds.market.currency,
    areaUnit: ds.market.areaUnit,
    asOf: ds.asOf,
    districts: [...new Set(ds.tables.submarkets.map((s) => s.district))],
    submarkets: ds.tables.submarkets.map((s) => ({ id: s.id, name: s.name, district: s.district })),
  };
}

/** Validates any parse (the AI's, a cached one) against the market's districts and submarkets. */
export function normalizeParse(raw: unknown, ctx: MarketParseContext): MarketQueryParse {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const filter = normalizeFilter(o.filter, { districts: ctx.districts, submarketIds: ctx.submarkets.map((s) => s.id) });
  const unmatched = Array.isArray(o.unmatched) ? o.unmatched.filter((x): x is string => typeof x === 'string').slice(0, 12) : [];
  return { filter, unmatched };
}

// ------------------------------------------------------------------ suggested questions

export interface SuggestedQuery {
  text: string;
  market: MarketId;
  /** The bundled parse: what the rule parser returns, checked by a test. */
  filter: Partial<ListingFilter>;
}

export const SUGGESTED_QUERIES: SuggestedQuery[] = [
  { text: 'Office in Manhattan with a loan maturing in the next 12 months', market: 'nyc', filter: { assetClasses: ['office'], districts: ['Manhattan'], loanMaturesFrom: '2026-12-07', loanMaturesTo: '2027-12-07' } },
  { text: 'Retail in Brooklyn under $30M priced below comps', market: 'nyc', filter: { assetClasses: ['retail'], districts: ['Brooklyn'], priceMax: 30_000_000, signals: ['below_comps'] } },
  { text: 'Mixed-use under 75% occupied with price cuts', market: 'nyc', filter: { assetClasses: ['mixed_use'], occMax: 0.75, signals: ['price_cuts'] } },
  { text: 'Best value-add office deals in Brooklyn', market: 'nyc', filter: { assetClasses: ['office'], districts: ['Brooklyn'], occMax: 0.8, sort: 'fit' } },
  { text: 'Buildings with unused air rights in Queens over 50,000 SF', market: 'nyc', filter: { districts: ['Queens'], areaMin: 50_000, signals: ['unused_far'] } },
  { text: 'Motivated sellers in my buy box, highest cap rate first', market: 'nyc', filter: { signals: ['motivated_seller'], inBuyBoxOnly: true, sort: 'capRate' } },
  { text: 'Office in the City of London under £100M', market: 'london', filter: { assetClasses: ['office'], districts: ['City of London'], priceMax: 100_000_000 } },
  { text: 'Office in Canary Wharf with a loan maturing in the next 12 months', market: 'london', filter: { assetClasses: ['office'], submarketIds: ['london-sm-canary-wharf'], loanMaturesFrom: '2026-12-07', loanMaturesTo: '2027-12-07' } },
  { text: 'Motivated sellers in my buy box, highest cap rate first', market: 'london', filter: { signals: ['motivated_seller'], inBuyBoxOnly: true, sort: 'capRate' } },
];

export function bundledParse(text: string, ctx: MarketParseContext): MarketQueryParse | null {
  const q = SUGGESTED_QUERIES.find((s) => s.market === ctx.marketId && s.text.toLowerCase() === text.trim().toLowerCase());
  return q ? { filter: { ...EMPTY_FILTER, ...q.filter }, unmatched: [] } : null;
}

// ------------------------------------------------------------------ rule-based parser

const CLASS_WORDS: [RegExp, AssetClass][] = [
  [/\boffices?\b/, 'office'],
  [/\b(retail|storefronts?|shops?)\b/, 'retail'],
  [/\b(multifamily|multi-family|apartments?|residential|rentals?)\b/, 'multifamily'],
  [/\b(mixed[- ]use)\b/, 'mixed_use'],
  [/\b(hotels?|hospitality)\b/, 'hotel'],
  [/\b(industrial|warehouses?|logistics|flex)\b/, 'industrial'],
  [/\b(development sites?|dev sites?|land|sites?)\b/, 'development'],
];

const SIGNAL_WORDS: [RegExp, SignalKey][] = [
  [/\b(priced below comps|below comps|under comps|underpriced|discount to comps|cheap vs comps|below market value)\b/, 'below_comps'],
  [/\b(price cuts?|price reductions?|reduced|cut the price|cut their price|price drops?)\b/, 'price_cuts'],
  [/\b(stale|sitting|long time on (the )?market|been on the market a long time)\b/, 'stale'],
  [/\b(maturing loans?|loans? maturing|loan maturit(y|ies)|debt maturit(y|ies)|refinanc(e|ing) risk)\b/, 'loan_maturity'],
  [/\b(low occupancy|vacancy|heavy rollover|lease rollover|rollover)\b/, 'occupancy_rollover'],
  [/\b(below[- ]market rents?|under[- ]rented|rents? below market)\b/, 'below_market_rent'],
  [/\b(air rights|unused far|unused development rights|development rights|excess far)\b/, 'unused_far'],
  [/\b(motivated sellers?|distressed|reo|lender[- ]owned|estate sales?|forced sellers?)\b/, 'motivated_seller'],
];

const SORT_WORDS: [RegExp, SortKey, 'asc' | 'desc'][] = [
  [/\b(highest cap( rates?)?|best yield|highest yield)( first)?\b/, 'capRate', 'desc'],
  [/\b(cheapest|lowest price per (sf|square foot|sqm|area))( first)?\b/, 'pricePerArea', 'asc'],
  [/\b(biggest discount|deepest discount|most below comps)( first)?\b/, 'gapToComps', 'asc'],
  [/\b(largest|biggest)( buildings?)?( first)?\b/, 'area', 'desc'],
  [/\b(newest listings?|most recent)( first)?\b/, 'daysOnMarket', 'asc'],
  [/\b(best|top|strongest|highest fit)\b/, 'fit', 'desc'],
];

const STOP = new Set(
  'anything something a an the in on of with and or for to at by from that are is be all any me show find list give get which what where who whose than then my our buildings building properties property deals deal listings listing assets asset opportunities opportunity first please there here ones one some near around nyc new york city london market'.split(' '),
);

const MONEY = String.raw`[$£€]?\s*(\d[\d,]*(?:\.\d+)?)\s*(million|billion|mm|mn|bn|k|m|b)?\b`;

function moneyValue(num: string, unit: string | undefined, context: 'price' | 'other'): number {
  const v = Number(num.replace(/,/g, ''));
  const u = (unit ?? '').toLowerCase();
  if (u === 'k') return v * 1e3;
  if (u === 'm' || u === 'mm' || u === 'mn' || u === 'million') return v * 1e6;
  if (u === 'b' || u === 'bn' || u === 'billion') return v * 1e9;
  // "under 30" or "under $30" said of a price means millions.
  if (context === 'price' && v < 1000) return v * 1e6;
  return v;
}

function addMonths(iso: string, months: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

export function parseMarketQueryRules(text: string, ctx: MarketParseContext): MarketQueryParse {
  const bundled = bundledParse(text, ctx);
  if (bundled) return bundled;
  const f: ListingFilter = { ...EMPTY_FILTER, districts: [], submarketIds: [], assetClasses: [], signals: [] };
  let t = ` ${text.toLowerCase().replace(/[“”"?!]/g, ' ').replace(/\s+/g, ' ')} `;
  const eat = (re: RegExp, fn: (m: RegExpMatchArray) => void) => {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    t = t.replace(g, (...args) => {
      const m = args.slice(0, -2) as unknown as RegExpMatchArray;
      fn(m);
      return ' ';
    });
  };
  const OVER = String.raw`(?:over|above|more than|greater than|at least|min(?:imum)?|>=?|north of|from)`;
  const UNDER = String.raw`(?:under|below|less than|up to|at most|max(?:imum)?|<=?|south of|no more than)`;
  const AREA = String.raw`(?:sf|sq\.? ?ft|square feet|sqft|feet|sqm|sq\.? ?m|square met(?:er|re)s|m2)`;
  const PER_AREA = String.raw`(?:\/\s*(?:sf|sq ?ft|sqm|sq ?m|m2)|psf|psm|per (?:sf|square foot|foot|sqm|square met(?:er|re)))`;

  // Submarkets before districts, longest names first ("Midtown South" before "Midtown").
  for (const s of [...ctx.submarkets].sort((a, b) => b.name.length - a.name.length)) {
    const re = new RegExp(String.raw`\b${s.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\b`);
    if (re.test(t) && !(s.name === s.district)) eat(re, () => f.submarketIds.push(s.id));
  }
  for (const d of [...ctx.districts].sort((a, b) => b.length - a.length)) {
    const re = new RegExp(String.raw`\b(the )?${d.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\b`);
    eat(re, () => f.districts.push(d));
  }

  // Loan maturity windows.
  eat(/\bloans? (?:that )?(?:matur(?:es|ing|e)|coming due|due) (?:in|within) (?:the next )?(\d+) (months?|years?)\b/, (m) => {
    const n = Number(m[1]) * (m[2]!.startsWith('year') ? 12 : 1);
    f.loanMaturesFrom = ctx.asOf;
    f.loanMaturesTo = addMonths(ctx.asOf, n);
  });
  eat(/\bloans? (?:that )?(?:matur(?:es|ing|e)|coming due|due) in (20\d\d)\b/, (m) => {
    f.loanMaturesFrom = `${m[1]}-01-01`;
    f.loanMaturesTo = `${m[1]}-12-31`;
  });

  // Days on market.
  eat(new RegExp(String.raw`\b(?:on (?:the )?market (?:for )?)?${OVER}\s*(\d+)\s*days(?: on (?:the )?market)?`), (m) => (f.domMin = Number(m[1])));
  eat(/\b(?:listed|new) (?:in the last|this|within) (\d+)? ?(days?|week|month)\b/, (m) => (f.domMax = m[2]!.startsWith('week') ? 7 : m[2]!.startsWith('month') ? 30 : Number(m[1] ?? 7)));
  eat(/\b(new today|listed today|new since yesterday|new listings?)\b/, () => (f.domMax = 1));

  // Price per area, then area, then price.
  eat(new RegExp(String.raw`\b${UNDER}\s*${MONEY}\s*${PER_AREA}`), (m) => (f.ppaMax = moneyValue(m[1]!, m[2], 'other')));
  eat(new RegExp(String.raw`\b${OVER}\s*${MONEY}\s*${PER_AREA}`), (m) => (f.ppaMin = moneyValue(m[1]!, m[2], 'other')));
  eat(new RegExp(String.raw`\b${OVER}\s*(\d[\d,]*)\s*(k)?\s*${AREA}`), (m) => (f.areaMin = Number(m[1]!.replace(/,/g, '')) * (m[2] ? 1000 : 1)));
  eat(new RegExp(String.raw`\b${UNDER}\s*(\d[\d,]*)\s*(k)?\s*${AREA}`), (m) => (f.areaMax = Number(m[1]!.replace(/,/g, '')) * (m[2] ? 1000 : 1)));
  eat(new RegExp(String.raw`\bbetween\s*${MONEY}\s*(?:and|-|to)\s*${MONEY}`), (m) => {
    const hi = moneyValue(m[3]!, m[4], 'price');
    f.priceMin = moneyValue(m[1]!, m[2] ?? m[4], 'price');
    f.priceMax = hi;
  });
  eat(new RegExp(String.raw`\b${UNDER}\s*${MONEY}(?!\s*%)`), (m) => (f.priceMax = moneyValue(m[1]!, m[2], 'price')));
  eat(new RegExp(String.raw`\b${OVER}\s*${MONEY}(?!\s*%)(?!\s*(?:days|cap))`), (m) => (f.priceMin = moneyValue(m[1]!, m[2], 'price')));

  // Cap rates: "above a 6 cap", "cap rate over 6%", "6%+ cap".
  eat(new RegExp(String.raw`\b(?:cap(?: rates?)?\s*${OVER}\s*(\d+(?:\.\d+)?)\s*%?|${OVER}\s*(?:an? )?(\d+(?:\.\d+)?)\s*%?\s*cap(?: rates?)?|(\d+(?:\.\d+)?)\s*%?\s*\+\s*cap(?: rates?)?)`), (m) => (f.capMin = Number(m[1] ?? m[2] ?? m[3]) / 100));
  eat(new RegExp(String.raw`\b(?:cap(?: rates?)?\s*${UNDER}\s*(\d+(?:\.\d+)?)\s*%?|${UNDER}\s*(?:an? )?(\d+(?:\.\d+)?)\s*%?\s*cap(?: rates?)?)`), (m) => (f.capMax = Number(m[1] ?? m[2]) / 100));

  // Occupancy.
  eat(new RegExp(String.raw`\b${UNDER}\s*(\d+)\s*%\s*(?:occupied|occupancy|leased)|(?:occupancy|leased)\s*${UNDER}\s*(\d+)\s*%`), (m) => (f.occMax = Number(m[1] ?? m[2]) / 100));
  eat(new RegExp(String.raw`\b${OVER}\s*(\d+)\s*%\s*(?:occupied|occupancy|leased)|(?:occupancy|leased)\s*${OVER}\s*(\d+)\s*%`), (m) => (f.occMin = Number(m[1] ?? m[2]) / 100));
  eat(/\b(half[- ]empty|mostly vacant|largely vacant)\b/, () => (f.occMax = 0.6));
  eat(/\b(fully (?:leased|occupied)|stabili[sz]ed)\b/, () => (f.occMin = 0.9));
  eat(/\bvalue[- ]add\b/, () => (f.occMax = f.occMax ?? 0.8));

  // Year built.
  eat(/\b(?:built )?(?:before|pre-?)\s*(\d{4})\b/, (m) => (f.yearBuiltMax = Number(m[1]) - 1));
  eat(/\b(?:built )?(?:after|since|post-?)\s*(\d{4})\b/, (m) => (f.yearBuiltMin = Number(m[1]) + 1));
  eat(/\bpre-?war\b/, () => (f.yearBuiltMax = 1939));

  // Signals, classes, shortlist, sort.
  for (const [re, k] of SIGNAL_WORDS) eat(re, () => f.signals.includes(k) || f.signals.push(k));
  for (const [re, c] of CLASS_WORDS) eat(re, () => f.assetClasses.includes(c) || f.assetClasses.push(c));
  eat(/\b(in|inside|within|fit|fits|match(?:es|ing)?) (?:my |our |the )?(buy ?box|mandate|criteria)\b|\b(buy ?box|mandate)\b/, () => (f.inBuyBoxOnly = true));
  for (const [re, k, dir] of SORT_WORDS) {
    let hit = false;
    eat(re, () => (hit = true));
    if (hit && (f.sort === 'fit' || k !== 'fit')) {
      f.sort = k;
      f.sortDir = dir;
    }
  }

  const unmatched = t
    .split(/[\s,.;:()]+/)
    .map((w) => w.trim())
    .filter((w) => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w));
  return { filter: normalizeFilter(f, { districts: ctx.districts, submarketIds: ctx.submarkets.map((s) => s.id) }), unmatched: [...new Set(unmatched)] };
}

// ------------------------------------------------------------------ chips

export interface FilterChip {
  key: string;
  label: string;
  /** The filter without this condition. */
  without: (f: ListingFilter) => ListingFilter;
}

export function filterChips(f: ListingFilter, ctx: MarketParseContext, fmt: { money: (n: number) => string; perArea: (n: number) => string; area: (n: number) => string }): FilterChip[] {
  const chips: FilterChip[] = [];
  const pct = (x: number) => `${+(x * 100).toFixed(2)}%`;
  const range = (lo: number | null, hi: number | null, fmtV: (n: number) => string) => (lo != null && hi != null ? `${fmtV(lo)}–${fmtV(hi)}` : lo != null ? `≥ ${fmtV(lo)}` : `≤ ${fmtV(hi!)}`);
  if (f.inBuyBoxOnly) chips.push({ key: 'box', label: 'In my buy box', without: (x) => ({ ...x, inBuyBoxOnly: false }) });
  if (f.minFit != null) chips.push({ key: 'fit', label: `Fit ≥ ${f.minFit}`, without: (x) => ({ ...x, minFit: null }) });
  for (const c of f.assetClasses) chips.push({ key: `c:${c}`, label: ASSET_LABEL[c], without: (x) => ({ ...x, assetClasses: x.assetClasses.filter((y) => y !== c) }) });
  for (const d of f.districts) chips.push({ key: `d:${d}`, label: d, without: (x) => ({ ...x, districts: x.districts.filter((y) => y !== d) }) });
  for (const id of f.submarketIds) chips.push({ key: `s:${id}`, label: ctx.submarkets.find((s) => s.id === id)?.name ?? id, without: (x) => ({ ...x, submarketIds: x.submarketIds.filter((y) => y !== id) }) });
  const num = (k: string, label: string, lo: number | null, hi: number | null, fv: (n: number) => string, clear: (x: ListingFilter) => ListingFilter) => {
    if (lo != null || hi != null) chips.push({ key: k, label: `${label} ${range(lo, hi, fv)}`, without: clear });
  };
  num('price', 'Price', f.priceMin, f.priceMax, fmt.money, (x) => ({ ...x, priceMin: null, priceMax: null }));
  num('cap', 'Cap rate', f.capMin, f.capMax, pct, (x) => ({ ...x, capMin: null, capMax: null }));
  num('ppa', 'Price per area', f.ppaMin, f.ppaMax, fmt.perArea, (x) => ({ ...x, ppaMin: null, ppaMax: null }));
  num('area', 'Size', f.areaMin, f.areaMax, fmt.area, (x) => ({ ...x, areaMin: null, areaMax: null }));
  num('occ', 'Occupancy', f.occMin, f.occMax, (n) => `${Math.round(n * 100)}%`, (x) => ({ ...x, occMin: null, occMax: null }));
  num('year', 'Built', f.yearBuiltMin, f.yearBuiltMax, String, (x) => ({ ...x, yearBuiltMin: null, yearBuiltMax: null }));
  num('dom', 'Days on market', f.domMin, f.domMax, String, (x) => ({ ...x, domMin: null, domMax: null }));
  if (f.loanMaturesFrom || f.loanMaturesTo)
    chips.push({ key: 'loan', label: `Loan matures ${f.loanMaturesFrom ?? '…'} to ${f.loanMaturesTo ?? '…'}`, without: (x) => ({ ...x, loanMaturesFrom: null, loanMaturesTo: null }) });
  for (const k of f.signals) chips.push({ key: `g:${k}`, label: SIGNAL_DEFS[k].label, without: (x) => ({ ...x, signals: x.signals.filter((y) => y !== k) }) });
  return chips;
}

export const SORT_LABEL: Record<SortKey, string> = {
  fit: 'fit score',
  price: 'asking price',
  capRate: 'cap rate',
  pricePerArea: 'price per area',
  daysOnMarket: 'days on market',
  occupancy: 'occupancy',
  area: 'size',
  gapToComps: 'discount to comps',
};
