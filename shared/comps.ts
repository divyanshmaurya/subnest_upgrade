/**
 * Nearby comparable sales for one building, from the recorded sales (annualized sales, matched
 * to ACRIS where possible). Pure: the profile and the building memo both call it.
 *
 * Rules: same broad class (the PLUTO asset class of the sold lot); within 0.5 mile of the subject,
 * widened to 1 mile when fewer than 3 sales qualify; sold in the last 3 years; price of $1M or
 * more; gross SF known (the sale's own figure, else the city record for the lot). Transfers marked
 * not arm's length are left out. Up to 10, newest first; the median $/SF covers every sale that
 * qualifies within the radius used.
 */
import { distanceKm } from './marketGeo.js';
import type { Building, RecordedSale } from './records/types.js';

export const COMPS_RADII_MILES = [0.5, 1] as const;
export const COMPS_MIN_COUNT = 3;
export const COMPS_YEARS = 3;
export const COMPS_MIN_PRICE = 1_000_000;
export const COMPS_MAX = 10;
const KM_PER_MILE = 1.609344;

export interface CompSale {
  bbl: string;
  address: string;
  date: string;
  price: number;
  grossSf: number;
  /** Where the gross SF came from. */
  sfSource: 'sale' | 'city record';
  ppsf: number;
  miles: number;
  acrisMatch: string | null;
}

export interface CompsResult {
  comps: CompSale[];
  /** Sales that qualify within the radius used (the median's count). */
  count: number;
  medianPpsf: number | null;
  radiusMiles: number;
  /** ISO date: sales on or after this day count. */
  since: string;
  /** Sales left out because they are marked not arm's length. */
  excludedNotArmsLength: number;
  /** One line on the arm's-length rule, for the screen. */
  armsLengthNote: string;
}

/** Optional flag some sale records carry; the current sales file has none. */
type MaybeArmsLength = RecordedSale & { armsLength?: boolean | null };

export function median(ns: number[]): number | null {
  if (!ns.length) return null;
  const s = [...ns].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function yearsBefore(iso: string, years: number): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() - years);
  return d.toISOString().slice(0, 10);
}

export function nearbyComps(subject: Building, sales: RecordedSale[], byBbl: Map<string, Building>, now: string): CompsResult {
  const since = yearsBefore(now, COMPS_YEARS);
  let excluded = 0;
  const seen = new Set<string>();
  const pool: CompSale[] = [];
  const hasPoint = Number.isFinite(subject.lat) && Number.isFinite(subject.lng) && (subject.lat !== 0 || subject.lng !== 0);
  if (hasPoint) {
    for (const s of sales as MaybeArmsLength[]) {
      if (s.bbl === subject.bbl) continue;
      if (!s.date || s.date.slice(0, 10) < since || s.date.slice(0, 10) > now.slice(0, 10)) continue;
      if (!(s.price >= COMPS_MIN_PRICE)) continue;
      const lot = byBbl.get(s.bbl);
      if (!lot || lot.assetClass !== subject.assetClass) continue;
      if (!Number.isFinite(lot.lat) || !Number.isFinite(lot.lng) || (lot.lat === 0 && lot.lng === 0)) continue;
      const sf = s.grossSf && s.grossSf > 0 ? s.grossSf : lot.grossSf && lot.grossSf > 0 ? lot.grossSf : null;
      if (!sf) continue;
      const miles = distanceKm(subject.lat, subject.lng, lot.lat, lot.lng) / KM_PER_MILE;
      if (miles > COMPS_RADII_MILES[COMPS_RADII_MILES.length - 1]) continue;
      if (s.armsLength === false) {
        excluded++;
        continue;
      }
      const key = `${s.bbl}|${s.date.slice(0, 10)}|${s.price}`;
      if (seen.has(key)) continue;
      seen.add(key);
      pool.push({
        bbl: s.bbl,
        address: s.address || lot.address,
        date: s.date.slice(0, 10),
        price: s.price,
        grossSf: sf,
        sfSource: s.grossSf && s.grossSf > 0 ? 'sale' : 'city record',
        ppsf: s.price / sf,
        miles: Math.round(miles * 100) / 100,
        acrisMatch: s.acrisMatch,
      });
    }
  }
  let radius: number = COMPS_RADII_MILES[0];
  let within = pool.filter((c) => c.miles <= radius);
  if (within.length < COMPS_MIN_COUNT) {
    radius = COMPS_RADII_MILES[1];
    within = pool;
  }
  const sorted = [...within].sort((a, b) => b.date.localeCompare(a.date) || a.miles - b.miles);
  return {
    comps: sorted.slice(0, COMPS_MAX),
    count: within.length,
    medianPpsf: median(within.map((c) => c.ppsf)),
    radiusMiles: radius,
    since,
    excludedNotArmsLength: excluded,
    armsLengthNote: excluded
      ? `${excluded} transfer${excluded === 1 ? '' : 's'} marked not arm's length left out.`
      : "Transfers marked not arm's length are left out; none in range carry that mark.",
  };
}
