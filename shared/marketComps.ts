// Comps engine. For a listing: the closed sales most like it (same asset class, same or a
// nearby submarket, similar size, recent), a similarity-weighted price per area and cap rate,
// an implied value range, and how far the asking price sits from the comps.

import { daysBetween } from './dates.js';
import { distanceKm } from './marketGeo.js';
import type { ListingFact, MarketDataset, SaleFact } from './marketDataset.js';

/** Submarkets in the same borough or district whose centroids are within this distance count as adjacent. */
export const ADJACENT_KM = 3.5;
export const COMP_RULES = { sizeBand: 0.3, months: 24, min: 5, max: 8 } as const;

export interface Comp {
  sale: SaleFact;
  similarity: number;
  distanceKm: number;
  /** Comp area ÷ subject area. */
  sizeRatio: number;
  monthsAgo: number;
  sameSubmarket: boolean;
  /** Comp price per area × subject location index ÷ comp location index. */
  adjustedPricePerArea: number;
  /** Subject location index ÷ comp location index (1 = same submarket). */
  locationAdj: number;
}

export interface CompsResult {
  comps: Comp[];
  /** Σ(similarity × location-adjusted comp price per area) ÷ Σ similarity. */
  weightedPricePerArea: number;
  weightedCapRate: number | null;
  /** Implied value for the subject at the comps' price per area, with a dispersion band. */
  impliedValue: number;
  impliedLow: number;
  impliedHigh: number;
  /** Asking price per area ÷ weighted comps price per area − 1 (negative = below comps). */
  gap: number;
  /** True when the rules had to be relaxed to find at least five comps. */
  relaxed: boolean;
  formula: string;
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Location index per submarket: the median, over the submarket's closed sales, of
 * (sale price per area ÷ the market-wide median for its asset class). 1.0 = a typical
 * submarket; 1.2 = sales there trade 20% above the market for the same kind of building.
 */
export function locationIndex(sales: SaleFact[]): Map<string, number> {
  const byClass = new Map<string, number[]>();
  for (const s of sales) byClass.set(s.property.assetClass, [...(byClass.get(s.property.assetClass) ?? []), s.pricePerArea]);
  const classMed = new Map([...byClass].map(([k, v]) => [k, median(v)]));
  const bySm = new Map<string, number[]>();
  for (const s of sales) bySm.set(s.submarket.id, [...(bySm.get(s.submarket.id) ?? []), s.pricePerArea / classMed.get(s.property.assetClass)!]);
  return new Map([...bySm].map(([k, v]) => [k, v.length >= 5 ? median(v) : 1]));
}

const locCache = new WeakMap<object, Map<string, number>>();
function locFor(sales: SaleFact[]): Map<string, number> {
  let m = locCache.get(sales);
  if (!m) {
    m = locationIndex(sales);
    locCache.set(sales, m);
  }
  return m;
}

export function similarity(subject: ListingFact, s: SaleFact, asOf: string, loc?: Map<string, number>): Comp {
  const d = distanceKm(subject.submarket.lat, subject.submarket.lng, s.submarket.lat, s.submarket.lng);
  const ratio = s.valueArea / subject.valueArea;
  const months = daysBetween(s.sale.closedOn, asOf) / 30.44;
  const sizeTerm = Math.min(1, Math.abs(Math.log(ratio)) / Math.log(1 + COMP_RULES.sizeBand));
  const classTerm = subject.property.buildingClass && s.property.buildingClass && subject.property.buildingClass !== s.property.buildingClass ? 1 : 0;
  const sim = 1 - 0.35 * Math.min(1, d / ADJACENT_KM) - 0.25 * sizeTerm - 0.2 * Math.min(1, months / COMP_RULES.months) - 0.15 * classTerm;
  const adj = loc ? (loc.get(subject.submarket.id) ?? 1) / (loc.get(s.submarket.id) ?? 1) : 1;
  return {
    sale: s,
    similarity: Math.max(0.05, Math.round(sim * 1000) / 1000),
    distanceKm: d,
    sizeRatio: ratio,
    monthsAgo: months,
    sameSubmarket: s.submarket.id === subject.submarket.id,
    adjustedPricePerArea: s.pricePerArea * adj,
    locationAdj: adj,
  };
}

function candidates(subject: ListingFact, pool: SaleFact[], asOf: string, sizeBand: number, months: number, km: number, sameClass: boolean, loc: Map<string, number>): Comp[] {
  const out: Comp[] = [];
  for (const s of pool) {
    if (s.property.assetClass !== subject.property.assetClass) continue;
    if (sameClass && s.property.buildingClass !== subject.property.buildingClass) continue;
    const ratio = s.valueArea / subject.valueArea;
    if (ratio < 1 - sizeBand || ratio > 1 + sizeBand) continue;
    if (daysBetween(s.sale.closedOn, asOf) > months * 30.44) continue;
    if (s.submarket.id !== subject.submarket.id && s.submarket.district !== subject.submarket.district && km <= ADJACENT_KM) continue;
    if (s.submarket.id !== subject.submarket.id && distanceKm(subject.submarket.lat, subject.submarket.lng, s.submarket.lat, s.submarket.lng) > km) continue;
    out.push(similarity(subject, s, asOf, loc));
  }
  return out;
}

export function compsFor(subject: ListingFact, ds: Pick<MarketDataset, 'sales' | 'asOf'>, salesByClass?: Map<string, SaleFact[]>): CompsResult | null {
  const pool = salesByClass?.get(subject.property.assetClass) ?? ds.sales;
  const loc = locFor(ds.sales);
  // Same building class first; then any class; then wider size, time and distance bands.
  let found = candidates(subject, pool, ds.asOf, COMP_RULES.sizeBand, COMP_RULES.months, ADJACENT_KM, true, loc);
  if (found.length < COMP_RULES.min) found = candidates(subject, pool, ds.asOf, COMP_RULES.sizeBand, COMP_RULES.months, ADJACENT_KM, false, loc);
  let relaxed = false;
  if (found.length < COMP_RULES.min) {
    relaxed = true;
    found = candidates(subject, pool, ds.asOf, 0.5, 36, ADJACENT_KM * 1.6, false, loc);
  }
  if (found.length < 3) return null;
  const comps = found.sort((a, b) => b.similarity - a.similarity || a.sale.sale.id.localeCompare(b.sale.sale.id)).slice(0, COMP_RULES.max);
  const wSum = comps.reduce((s, c) => s + c.similarity, 0);
  const wPpa = comps.reduce((s, c) => s + c.similarity * c.adjustedPricePerArea, 0) / wSum;
  const capped = comps.filter((c) => c.sale.sale.capRate != null);
  const cw = capped.reduce((s, c) => s + c.similarity, 0);
  const wCap = cw > 0 ? capped.reduce((s, c) => s + c.similarity * c.sale.sale.capRate!, 0) / cw : null;
  // Dispersion: similarity-weighted standard deviation of price per area, as a share, 5–20%.
  const variance = comps.reduce((s, c) => s + c.similarity * (c.adjustedPricePerArea - wPpa) ** 2, 0) / wSum;
  const band = Math.min(0.2, Math.max(0.05, Math.sqrt(variance) / wPpa));
  const implied = wPpa * subject.valueArea;
  return {
    comps,
    weightedPricePerArea: wPpa,
    weightedCapRate: wCap,
    impliedValue: implied,
    impliedLow: implied * (1 - band),
    impliedHigh: implied * (1 + band),
    gap: subject.pricePerArea / wPpa - 1,
    relaxed,
    formula: `Weighted price per area = Σ(similarity × location-adjusted comp price per area) ÷ Σ similarity over ${comps.length} comps; gap = asking per area ÷ weighted comps − 1`,
  };
}

export function salesByAssetClass(sales: SaleFact[]): Map<string, SaleFact[]> {
  const m = new Map<string, SaleFact[]>();
  for (const s of sales) m.set(s.property.assetClass, [...(m.get(s.property.assetClass) ?? []), s]);
  return m;
}
