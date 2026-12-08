// The ingest pipeline: raw feed rows in, clean properties and listings out, plus a report of
// every row that was merged or set aside and the rule that decided it. Pure and deterministic.

import { distanceKm } from './marketGeo.js';
import type { IngestIssue, Listing, Market, Property } from './marketTypes.js';

export interface RawFeedRow {
  rawId: string;
  sourceId: string;
  property: Property;
  listing: Listing;
}

export interface IngestContext {
  market: Market;
  asOf: string;
  submarketIds: Set<string>;
  /** Lower number wins when the same building arrives from two feeds. */
  sourcePriority: Record<string, number>;
}

export interface IngestResult {
  properties: Property[];
  listings: Listing[];
  issues: IngestIssue[];
  received: number;
}

export const INGEST_RULES = {
  asking_price_missing: 'Asking price is missing or zero',
  area_not_positive: 'Building area is zero or negative',
  coordinates_outside_market: 'Coordinates fall outside the market boundary',
  occupancy_out_of_range: 'Occupancy is above 100% or below 0%',
  listed_on_in_future: 'Listing date is after the as-of date',
  submarket_unknown: 'Submarket is not in the submarkets table',
  price_per_area_implausible: 'Price per area is under a tenth or over five times the median for its asset class',
  duplicate_building: 'Same building from two feeds (normalized address, or within 25 m with area within 5%)',
} as const;
export type IngestRule = keyof typeof INGEST_RULES;

const SUFFIX: Record<string, string> = { street: 'st', avenue: 'ave', place: 'pl', lane: 'ln', road: 'rd', square: 'sq', row: 'row', yard: 'yd' };

/** "412 THORNHOLT ST." and "412 Thornholt Street" normalize to the same key. */
export function normalizeAddress(a: string): string {
  return a
    .toLowerCase()
    .replace(/,.*$/, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => SUFFIX[w] ?? w)
    .join(' ');
}

function validate(r: RawFeedRow, ctx: IngestContext): IngestRule | null {
  const { property: p, listing: l } = r;
  const [s, w, n, e] = ctx.market.bbox;
  if (!(l.askingPrice > 0)) return 'asking_price_missing';
  if (!(p.grossArea > 0)) return 'area_not_positive';
  if (!(p.lat >= s && p.lat <= n && p.lng >= w && p.lng <= e)) return 'coordinates_outside_market';
  if (l.occupancy != null && (l.occupancy < 0 || l.occupancy > 1)) return 'occupancy_out_of_range';
  if (l.listedOn > ctx.asOf) return 'listed_on_in_future';
  if (!ctx.submarketIds.has(p.submarketId)) return 'submarket_unknown';
  return null;
}

function median(xs: number[]): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const pct = (a: number, b: number) => Math.abs(a / b - 1);

export function ingest(rows: RawFeedRow[], ctx: IngestContext): IngestResult {
  const issues: IngestIssue[] = [];
  const quarantine = (r: RawFeedRow, rule: IngestRule, detail: string) =>
    issues.push({
      id: `iss-${r.rawId}`,
      sourceId: r.sourceId,
      rawId: r.rawId,
      action: 'quarantined',
      rule,
      detail,
      listingId: null,
      raw: JSON.stringify({ ...r.property, ...r.listing, id: r.rawId }),
    });

  // Pass 1: field rules.
  const valid: RawFeedRow[] = [];
  for (const r of rows) {
    const rule = validate(r, ctx);
    if (rule) quarantine(r, rule, INGEST_RULES[rule]);
    else valid.push(r);
  }

  // Pass 2: price per area against the median for the asset class (needs the valid set).
  const byClass = new Map<string, number[]>();
  for (const r of valid) {
    const k = r.property.assetClass;
    byClass.set(k, [...(byClass.get(k) ?? []), r.listing.askingPrice / r.property.grossArea]);
  }
  const med = new Map([...byClass].map(([k, v]) => [k, median(v)]));
  const plausible: RawFeedRow[] = [];
  for (const r of valid) {
    const ppa = r.listing.askingPrice / r.property.grossArea;
    const m = med.get(r.property.assetClass)!;
    if (ppa < m * 0.1 || ppa > m * 5) quarantine(r, 'price_per_area_implausible', `${INGEST_RULES.price_per_area_implausible} (${Math.round(ppa)} vs median ${Math.round(m)})`);
    else plausible.push(r);
  }

  // Pass 3: de-duplicate. Higher-priority feeds go first, so the survivor is deterministic.
  const ordered = plausible
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (ctx.sourcePriority[a.r.sourceId] ?? 9) - (ctx.sourcePriority[b.r.sourceId] ?? 9) || a.i - b.i)
    .map((x) => x.r);
  const byAddress = new Map<string, RawFeedRow>();
  // Coarse grid for the distance test: ~110 m cells.
  const grid = new Map<string, RawFeedRow[]>();
  const cell = (lat: number, lng: number) => `${Math.floor(lat * 1000)}:${Math.floor(lng * 1000)}`;
  const kept: RawFeedRow[] = [];
  for (const r of ordered) {
    const key = `${r.property.submarketId}|${normalizeAddress(r.property.address)}`;
    let twin = byAddress.get(key) ?? null;
    if (!twin) {
      const [la, ln] = [Math.floor(r.property.lat * 1000), Math.floor(r.property.lng * 1000)];
      outer: for (let a = -1; a <= 1; a++)
        for (let b = -1; b <= 1; b++)
          for (const o of grid.get(`${la + a}:${ln + b}`) ?? []) {
            if (
              o.property.assetClass === r.property.assetClass &&
              distanceKm(o.property.lat, o.property.lng, r.property.lat, r.property.lng) <= 0.025 &&
              pct(o.property.grossArea, r.property.grossArea) <= 0.05
            ) {
              twin = o;
              break outer;
            }
          }
    }
    if (twin) {
      const diffs = [
        `price ${(pct(r.listing.askingPrice, twin.listing.askingPrice) * 100).toFixed(1)}% apart`,
        `area ${(pct(r.property.grossArea, twin.property.grossArea) * 100).toFixed(1)}% apart`,
      ];
      issues.push({
        id: `iss-${r.rawId}`,
        sourceId: r.sourceId,
        rawId: r.rawId,
        action: 'merged_duplicate',
        rule: 'duplicate_building',
        detail: `Same building as ${twin.listing.id} from a higher-priority feed; ${diffs.join(', ')}. Kept the higher-priority row.`,
        listingId: twin.listing.id,
        raw: JSON.stringify({ ...r.property, ...r.listing, id: r.rawId }),
      });
      continue;
    }
    byAddress.set(key, r);
    const c = cell(r.property.lat, r.property.lng);
    grid.set(c, [...(grid.get(c) ?? []), r]);
    kept.push(r);
  }

  // Restore feed order so ids stay in sequence.
  const keptSet = new Set(kept);
  const final = rows.filter((r) => keptSet.has(r));
  return {
    properties: final.map((r) => r.property),
    listings: final.map((r) => r.listing),
    issues,
    received: rows.length,
  };
}
