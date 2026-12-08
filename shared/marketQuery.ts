// Listing search: one validated filter object, two executors that must agree.
// - buildListingSql: parameterized SQL over the listing_facts view (run on Postgres/PGlite).
// - filterListings: the same rules over the in-memory rows (instant, works offline).
// The AI may only produce a ListingFilter; it never writes SQL.

import type { ScoredListing } from './marketAnalytics.js';
import { SIGNAL_KEYS, type SignalKey } from './marketSignals.js';
import { ASSET_CLASSES, type AssetClass, type MarketId } from './marketTypes.js';

export const SORT_KEYS = ['fit', 'price', 'capRate', 'pricePerArea', 'daysOnMarket', 'occupancy', 'area', 'gapToComps'] as const;
export type SortKey = (typeof SORT_KEYS)[number];

export interface ListingFilter {
  districts: string[];
  submarketIds: string[];
  assetClasses: AssetClass[];
  priceMin: number | null;
  priceMax: number | null;
  areaMin: number | null;
  areaMax: number | null;
  /** Ratios: 0.06 = 6%. */
  capMin: number | null;
  capMax: number | null;
  ppaMin: number | null;
  ppaMax: number | null;
  occMin: number | null;
  occMax: number | null;
  yearBuiltMin: number | null;
  yearBuiltMax: number | null;
  domMin: number | null;
  domMax: number | null;
  /** Every listed signal must fire. */
  signals: SignalKey[];
  /** ISO dates: earliest loan matures within [from, to]. */
  loanMaturesFrom: string | null;
  loanMaturesTo: string | null;
  inBuyBoxOnly: boolean;
  minFit: number | null;
  sort: SortKey;
  sortDir: 'asc' | 'desc';
}

export const EMPTY_FILTER: ListingFilter = {
  districts: [],
  submarketIds: [],
  assetClasses: [],
  priceMin: null,
  priceMax: null,
  areaMin: null,
  areaMax: null,
  capMin: null,
  capMax: null,
  ppaMin: null,
  ppaMax: null,
  occMin: null,
  occMax: null,
  yearBuiltMin: null,
  yearBuiltMax: null,
  domMin: null,
  domMax: null,
  signals: [],
  loanMaturesFrom: null,
  loanMaturesTo: null,
  inBuyBoxOnly: false,
  minFit: null,
  sort: 'fit',
  sortDir: 'desc',
};

const NUM_KEYS = ['priceMin', 'priceMax', 'areaMin', 'areaMax', 'capMin', 'capMax', 'ppaMin', 'ppaMax', 'occMin', 'occMax', 'yearBuiltMin', 'yearBuiltMax', 'domMin', 'domMax', 'minFit'] as const;

/** Accepts anything (the AI, a saved search, a URL) and returns a valid filter, dropping what is not. */
export function normalizeFilter(raw: unknown, known?: { districts: string[]; submarketIds: string[] }): ListingFilter {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const strs = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string'))] : []);
  const date = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const out: ListingFilter = { ...EMPTY_FILTER };
  for (const k of NUM_KEYS) {
    const v = o[k];
    out[k] = typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
  }
  // Rates and occupancy given as 6.5 or 75 mean percent.
  for (const k of ['capMin', 'capMax', 'occMin', 'occMax'] as const) if (out[k] != null && out[k]! > 1) out[k] = out[k]! / 100;
  out.districts = strs(o.districts).filter((d) => !known || known.districts.includes(d));
  out.submarketIds = strs(o.submarketIds).filter((d) => !known || known.submarketIds.includes(d));
  out.assetClasses = strs(o.assetClasses).filter((c): c is AssetClass => (ASSET_CLASSES as readonly string[]).includes(c));
  out.signals = strs(o.signals).filter((c): c is SignalKey => (SIGNAL_KEYS as readonly string[]).includes(c));
  out.loanMaturesFrom = date(o.loanMaturesFrom);
  out.loanMaturesTo = date(o.loanMaturesTo);
  out.inBuyBoxOnly = o.inBuyBoxOnly === true;
  out.sort = (SORT_KEYS as readonly string[]).includes(o.sort as string) ? (o.sort as SortKey) : 'fit';
  out.sortDir = o.sortDir === 'asc' ? 'asc' : 'desc';
  return out;
}

// ------------------------------------------------------------------ in memory

const between = (x: number | null, lo: number | null, hi: number | null) => (lo == null || (x != null && x >= lo)) && (hi == null || (x != null && x <= hi));

export function matchesFilter(s: ScoredListing, f: ListingFilter): boolean {
  const x = s.fact;
  const p = x.property;
  if (f.districts.length && !f.districts.includes(x.submarket.district)) return false;
  if (f.submarketIds.length && !f.submarketIds.includes(x.submarket.id)) return false;
  if (f.assetClasses.length && !f.assetClasses.includes(p.assetClass)) return false;
  if (!between(x.listing.askingPrice, f.priceMin, f.priceMax)) return false;
  if (!between(p.grossArea, f.areaMin, f.areaMax)) return false;
  if (!between(x.capRate, f.capMin, f.capMax)) return false;
  if (!between(x.pricePerArea, f.ppaMin, f.ppaMax)) return false;
  if (!between(x.listing.occupancy, f.occMin, f.occMax)) return false;
  if (!between(p.yearBuilt, f.yearBuiltMin, f.yearBuiltMax)) return false;
  if (!between(x.daysOnMarket, f.domMin, f.domMax)) return false;
  if (f.signals.some((k) => !s.signals.some((h) => h.key === k))) return false;
  if (f.loanMaturesFrom || f.loanMaturesTo) {
    const m = x.loan?.maturityDate ?? null;
    if (!m || (f.loanMaturesFrom && m < f.loanMaturesFrom) || (f.loanMaturesTo && m > f.loanMaturesTo)) return false;
  }
  if (f.inBuyBoxOnly && !s.fit.inBuyBox) return false;
  if (f.minFit != null && s.fit.score < f.minFit) return false;
  return true;
}

function sortValue(s: ScoredListing, k: SortKey): number {
  switch (k) {
    case 'fit':
      return s.fit.score;
    case 'price':
      return s.fact.listing.askingPrice;
    case 'capRate':
      return s.fact.capRate ?? -1;
    case 'pricePerArea':
      return s.fact.pricePerArea;
    case 'daysOnMarket':
      return s.fact.daysOnMarket;
    case 'occupancy':
      return s.fact.listing.occupancy ?? -1;
    case 'area':
      return s.fact.property.grossArea;
    case 'gapToComps':
      return s.comps?.gap ?? 9;
  }
}

export function filterListings(rows: ScoredListing[], f: ListingFilter): ScoredListing[] {
  const dir = f.sortDir === 'asc' ? 1 : -1;
  return rows
    .filter((s) => matchesFilter(s, f))
    .sort((a, b) => dir * (sortValue(a, f.sort) - sortValue(b, f.sort)) || a.fact.id.localeCompare(b.fact.id));
}

// ------------------------------------------------------------------ SQL

const SORT_SQL: Record<SortKey, string> = {
  fit: 's.fit_score',
  price: 'f.asking_price',
  capRate: 'COALESCE(f.cap_rate, -1)',
  pricePerArea: 'f.price_per_area',
  daysOnMarket: 'f.days_on_market',
  occupancy: 'COALESCE(f.occupancy, -1)',
  area: 'f.gross_area',
  gapToComps: 'COALESCE(s.gap_to_comps, 9)',
};

export interface SqlQuery {
  sql: string;
  params: (string | number | string[])[];
}

/** Parameterized SQL for a filter. Values never go into the SQL text. */
export function buildListingSql(marketId: MarketId, f: ListingFilter, opts: { limit?: number; count?: boolean } = {}): SqlQuery {
  const params: SqlQuery['params'] = [marketId];
  const p = (v: string | number | string[]) => {
    params.push(v);
    return `$${params.length}`;
  };
  const where = ['f.market_id = $1', `f.status = 'active'`];
  if (f.districts.length) where.push(`f.borough = ANY(${p(f.districts)})`);
  if (f.submarketIds.length) where.push(`f.submarket_id = ANY(${p(f.submarketIds)})`);
  if (f.assetClasses.length) where.push(`f.asset_class = ANY(${p(f.assetClasses)})`);
  const range = (col: string, lo: number | null, hi: number | null) => {
    if (lo != null) where.push(`${col} >= ${p(lo)}`);
    if (hi != null) where.push(`${col} <= ${p(hi)}`);
  };
  range('f.asking_price', f.priceMin, f.priceMax);
  range('f.gross_area', f.areaMin, f.areaMax);
  range('f.cap_rate', f.capMin, f.capMax);
  range('f.price_per_area', f.ppaMin, f.ppaMax);
  range('f.occupancy', f.occMin, f.occMax);
  range('f.year_built', f.yearBuiltMin, f.yearBuiltMax);
  range('f.days_on_market', f.domMin, f.domMax);
  for (const k of f.signals) where.push(`${p(k)} = ANY(s.signals)`);
  if (f.loanMaturesFrom) where.push(`f.loan_maturity >= ${p(f.loanMaturesFrom)}`);
  if (f.loanMaturesTo) where.push(`f.loan_maturity <= ${p(f.loanMaturesTo)}`);
  if (f.inBuyBoxOnly) where.push('s.in_buy_box');
  if (f.minFit != null) where.push(`s.fit_score >= ${p(f.minFit)}`);
  const from = 'FROM listing_facts f\nJOIN listing_scores s ON s.listing_id = f.id';
  const cond = `WHERE ${where.join('\n  AND ')}`;
  if (opts.count) return { sql: `SELECT count(*)::int AS n\n${from}\n${cond}`, params };
  const sql = [
    'SELECT f.id, f.address, f.submarket, f.asset_class, f.asking_price, f.cap_rate,',
    '       f.price_per_area, f.occupancy, f.days_on_market, s.fit_score, s.signals',
    from,
    cond,
    `ORDER BY ${SORT_SQL[f.sort]} ${f.sortDir === 'asc' ? 'ASC' : 'DESC'}, f.id`,
    `LIMIT ${Math.max(1, Math.min(5000, Math.floor(opts.limit ?? 200)))}`,
  ].join('\n');
  return { sql, params };
}

/** For display: the SQL with its parameters listed underneath. */
export function sqlWithParams(q: SqlQuery): string {
  if (q.params.length === 0) return q.sql;
  return `${q.sql}\n\n-- parameters\n${q.params.map((v, i) => `-- $${i + 1} = ${Array.isArray(v) ? `{${v.join(', ')}}` : typeof v === 'string' ? `'${v}'` : v}`).join('\n')}`;
}

// ------------------------------------------------------------------ saved queries

export interface SavedQuery {
  id: string;
  title: string;
  why: string;
  sql: string;
}

export const SAVED_QUERIES: SavedQuery[] = [
  {
    id: 'pr-older-office',
    title: 'Older Manhattan office buildings with a large mortgage from 2015 to 2019 and none since',
    why: 'Loans from those years are coming due into a higher-rate market.',
    sql: `SELECT p.address, p.parcel_id AS bbl, p.year_built, p.gross_area AS gross_sf_city_record,
       d.recorded_on AS mortgage_recorded, round(d.amount / 1e6, 1) AS mortgage_millions
FROM properties p
JOIN recorded_documents d ON d.property_id = p.id AND d.doc_class = 'mortgage'
WHERE p.record_kind = 'public_record' AND p.asset_class = 'office' AND p.year_built <= 1990
  AND d.recorded_on BETWEEN DATE '2015-01-01' AND DATE '2019-12-31'
  AND NOT EXISTS (SELECT 1 FROM recorded_documents x WHERE x.property_id = p.id
                  AND x.doc_class = 'mortgage' AND x.recorded_on > DATE '2019-12-31')
ORDER BY d.amount DESC
LIMIT 50;`,
  },
  {
    id: 'pr-occupancy',
    title: 'Buildings reporting 75% occupancy or less in the latest benchmarking year',
    why: 'Self-reported to the city; a starting point for a conversation, not a conclusion.',
    sql: `SELECT p.address, p.asset_class, r.report_year, r.occupancy AS occupancy_pct_reported,
       p.gross_area AS gross_sf_city_record
FROM building_reports r
JOIN properties p ON p.id = r.property_id
WHERE r.report_year = (SELECT max(report_year) FROM building_reports)
  AND r.occupancy <= 75
ORDER BY p.gross_area DESC NULLS LAST
LIMIT 50;`,
  },
  {
    id: 'pr-cmbs-due',
    title: 'Securitized loans on Manhattan buildings maturing within 24 months',
    why: 'From servicer reports filed with the SEC; covers loans in public CMBS trusts only.',
    sql: `SELECT p.address, l.trust, l.maturity_date, round(l.balance / 1e6, 1) AS balance_millions,
       l.rate, sp.dscr, sp.occupancy
FROM securitized_loans l
JOIN securitized_loan_properties sp ON sp.loan_id = l.id
JOIN properties p ON p.id = sp.property_id
WHERE l.maturity_date <= CURRENT_DATE + INTERVAL '24 months'
ORDER BY l.maturity_date
LIMIT 50;`,
  },
  {
    id: 'inventory',
    title: 'Active inventory by borough and asset class',
    why: 'How much is for sale, where, and at what price per area.',
    sql: `SELECT borough, asset_class, count(*) AS listings,
       round(percentile_cont(0.5) WITHIN GROUP (ORDER BY price_per_area)::numeric, 0) AS median_price_per_area,
       round(sum(asking_price) / 1e6, 1) AS total_asking_millions
FROM listing_facts
WHERE market_id = 'nyc' AND status = 'active'
GROUP BY borough, asset_class
ORDER BY borough, listings DESC;`,
  },
  {
    id: 'maturing',
    title: 'Loans maturing within 12 months on buildings under 75% occupied',
    why: 'Owners who must refinance a half-empty building are often ready to sell.',
    sql: `SELECT f.id, f.address, f.submarket, f.asset_class, n.lender_type,
       n.maturity_date, round(n.balance / 1e6, 1) AS balance_millions,
       round(f.occupancy * 100, 1) AS occupancy_pct
FROM listing_facts f
JOIN loans n ON n.property_id = f.property_id
WHERE f.status = 'active'
  AND n.maturity_date BETWEEN DATE '2026-12-07' AND DATE '2027-12-07'
  AND f.occupancy < 0.75
ORDER BY n.maturity_date;`,
  },
  {
    id: 'cuts',
    title: 'Listings with two or more price cuts',
    why: 'Repeated cuts signal a seller who is listening.',
    sql: `SELECT l.id, p.address, p.asset_class, count(h.*) AS cuts,
       max(h.old_price) AS original_ask, l.asking_price,
       round((1 - l.asking_price / max(h.old_price)) * 100, 1) AS total_cut_pct
FROM listings l
JOIN properties p ON p.id = l.property_id
JOIN price_history h ON h.listing_id = l.id AND h.new_price < h.old_price
WHERE l.status = 'active'
GROUP BY l.id, p.address, p.asset_class, l.asking_price
HAVING count(h.*) >= 2
ORDER BY total_cut_pct DESC;`,
  },
  {
    id: 'caprates',
    title: 'Cap rates from closed sales, last 12 months, by submarket',
    why: 'What buyers actually paid, from public records, not asking prices.',
    sql: `SELECT sm.district, sm.name AS submarket, count(*) AS sales,
       round((percentile_cont(0.5) WITHIN GROUP (ORDER BY s.cap_rate) * 100)::numeric, 2) AS median_cap_pct
FROM sales s
JOIN properties p ON p.id = s.property_id
JOIN submarkets sm ON sm.id = p.submarket_id
WHERE s.closed_on > DATE '2025-12-07' AND s.cap_rate IS NOT NULL AND p.market_id = 'nyc'
GROUP BY sm.district, sm.name
HAVING count(*) >= 5
ORDER BY median_cap_pct DESC;`,
  },
  {
    id: 'fit',
    title: 'Top fit scores inside the buy box',
    why: 'The shortlist. Scores are written to listing_scores by the scoring code, never typed in.',
    sql: `SELECT f.id, f.address, f.submarket, f.asset_class,
       round(f.asking_price / 1e6, 1) AS asking_millions, s.fit_score, s.signals
FROM listing_scores s
JOIN listing_facts f ON f.id = s.listing_id
WHERE s.in_buy_box AND f.market_id = 'nyc'
ORDER BY s.fit_score DESC, f.id
LIMIT 12;`,
  },
  {
    id: 'ingest',
    title: 'Ingest report: rows merged or quarantined, by rule',
    why: 'Every raw feed row is accounted for.',
    sql: `SELECT src.name AS source, i.action, i.rule, count(*) AS rows
FROM ingest_issues i
JOIN sources src ON src.id = i.source_id
GROUP BY src.name, i.action, i.rule
ORDER BY rows DESC;`,
  },
];

/** Read-only guard for the SQL console: a single SELECT or WITH statement. */
export function isReadOnlySql(sql: string): boolean {
  const s = sql
    .replace(/--[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .trim()
    .replace(/;\s*$/, '');
  if (!/^(select|with)\b/i.test(s)) return false;
  if (s.includes(';')) return false;
  return !/\b(insert|update|delete|drop|alter|create|truncate|grant|revoke|copy|vacuum|call|do|set|reset|lock|listen|notify|prepare|execute)\b/i.test(s.replace(/'[^']*'/g, "''"));
}
