// The buy box and the 0–100 fit score. Every point is itemized so the score explains itself.

import type { CompsResult } from './marketComps.js';
import type { ListingFact } from './marketDataset.js';
import { SIGNAL_DEFS, SIGNAL_KEYS, type SignalHit, type SignalKey } from './marketSignals.js';
import { ASSET_CLASSES, type AssetClass, type MarketId } from './marketTypes.js';

export interface BuyBox {
  assetClasses: AssetClass[];
  /** Boroughs or districts; empty means anywhere in the market. */
  districts: string[];
  /** Submarket ids; empty means every submarket in the chosen districts. */
  submarketIds: string[];
  priceMin: number | null;
  priceMax: number | null;
  /** Going-in cap rate, as a ratio. */
  minCapRate: number | null;
  /** In the market's own currency per area unit. */
  maxPricePerArea: number | null;
  /** Which signals add points. */
  signals: SignalKey[];
}

export const DEFAULT_BUY_BOX: Record<MarketId, BuyBox> = {
  nyc: {
    assetClasses: ['office', 'retail', 'mixed_use'],
    districts: ['Manhattan', 'Brooklyn', 'Queens'],
    submarketIds: [],
    priceMin: 10_000_000,
    priceMax: 150_000_000,
    minCapRate: 0.05,
    maxPricePerArea: 1_100,
    signals: [...SIGNAL_KEYS],
  },
  london: {
    assetClasses: ['office', 'retail', 'mixed_use'],
    districts: [],
    submarketIds: [],
    priceMin: 8_000_000,
    priceMax: 120_000_000,
    minCapRate: 0.045,
    maxPricePerArea: 9_000,
    signals: [...SIGNAL_KEYS],
  },
};

/** Points each signal adds when it fires and the buy box cares about it (capped at 45 in total). */
export const SIGNAL_POINTS: Record<SignalKey, number> = {
  loan_maturity: 10,
  price_cuts: 8,
  below_market_rent: 8,
  occupancy_rollover: 7,
  motivated_seller: 7,
  unused_far: 6,
  below_comps: 5,
  stale: 4,
};
export const SIGNAL_CAP = 45;

export interface ScoreLine {
  group: 'Mandate' | 'Pricing' | 'Signals';
  label: string;
  points: number;
  max: number;
  detail: string;
}

export interface FitScore {
  score: number;
  inBuyBox: boolean;
  lines: ScoreLine[];
}

function inRange(x: number, lo: number | null, hi: number | null) {
  return (lo == null || x >= lo) && (hi == null || x <= hi);
}

export function inBuyBox(f: ListingFact, b: BuyBox): boolean {
  return (
    b.assetClasses.includes(f.property.assetClass) &&
    (b.districts.length === 0 || b.districts.includes(f.submarket.district)) &&
    (b.submarketIds.length === 0 || b.submarketIds.includes(f.submarket.id)) &&
    inRange(f.listing.askingPrice, b.priceMin, b.priceMax)
  );
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const r1 = (x: number) => Math.round(x * 10) / 10;

export function fitScore(f: ListingFact, comps: CompsResult | null, signals: SignalHit[], b: BuyBox): FitScore {
  const lines: ScoreLine[] = [];
  const add = (group: ScoreLine['group'], label: string, points: number, max: number, detail: string) => lines.push({ group, label, points: r1(points), max, detail });

  // Mandate: 30
  const clsOk = b.assetClasses.includes(f.property.assetClass);
  add('Mandate', 'Asset class', clsOk ? 10 : 0, 10, clsOk ? 'In the buy box' : 'Not a target asset class');
  const locOk = (b.districts.length === 0 || b.districts.includes(f.submarket.district)) && (b.submarketIds.length === 0 || b.submarketIds.includes(f.submarket.id));
  add('Mandate', 'Location', locOk ? 10 : 0, 10, locOk ? `${f.submarket.name}, ${f.submarket.district}` : 'Outside the target areas');
  const p = f.listing.askingPrice;
  let pricePts = 0;
  if (inRange(p, b.priceMin, b.priceMax)) pricePts = 10;
  else if (inRange(p, b.priceMin != null ? b.priceMin * 0.75 : null, b.priceMax != null ? b.priceMax * 1.25 : null)) pricePts = 5;
  add('Mandate', 'Deal size', pricePts, 10, pricePts === 10 ? 'Within the price range' : pricePts === 5 ? 'Within 25% of the price range' : 'Outside the price range');

  // Pricing: 25
  if (b.minCapRate != null && f.capRate != null) {
    const pts = f.capRate >= b.minCapRate ? 8 : Math.max(0, 8 * (1 - (b.minCapRate - f.capRate) / 0.015));
    add('Pricing', 'Going-in cap rate', pts, 8, `${pct(f.capRate)} vs minimum ${pct(b.minCapRate)}`);
  } else {
    add('Pricing', 'Going-in cap rate', b.minCapRate == null ? 8 : 0, 8, f.capRate == null ? 'No operating income' : 'No minimum set');
  }
  if (b.maxPricePerArea != null) {
    const ppa = f.pricePerArea;
    const pts = ppa <= b.maxPricePerArea ? 7 : Math.max(0, 7 * (1 - (ppa / b.maxPricePerArea - 1) / 0.2));
    add('Pricing', 'Price per area', pts, 7, `${Math.round(ppa).toLocaleString('en-US')} vs maximum ${b.maxPricePerArea.toLocaleString('en-US')}`);
  } else add('Pricing', 'Price per area', 7, 7, 'No maximum set');
  if (comps) {
    const pts = 10 * Math.min(1, Math.max(0, -comps.gap / 0.2));
    add('Pricing', 'Versus comps', pts, 10, `${comps.gap <= 0 ? pct(-comps.gap) + ' below' : pct(comps.gap) + ' above'} ${comps.comps.length} comps (full points at 20% below)`);
  } else add('Pricing', 'Versus comps', 0, 10, 'Not enough comps');

  // Signals: up to 45
  let sig = 0;
  for (const k of SIGNAL_KEYS) {
    if (!b.signals.includes(k)) continue;
    const h = signals.find((s) => s.key === k);
    if (!h) continue;
    const pts = Math.min(SIGNAL_POINTS[k], SIGNAL_CAP - sig);
    sig += pts;
    add('Signals', SIGNAL_DEFS[k].label, pts, SIGNAL_POINTS[k], h.value);
  }

  const score = Math.max(0, Math.min(100, Math.round(lines.reduce((s, l) => s + l.points, 0))));
  return { score, inBuyBox: inBuyBox(f, b), lines };
}

/** Accepts anything (localStorage, the AI) and returns a valid buy box. */
export function normalizeBuyBox(raw: unknown, fallback: BuyBox): BuyBox {
  if (!raw || typeof raw !== 'object') return fallback;
  const o = raw as Record<string, unknown>;
  const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : null);
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
  const classes = strs(o.assetClasses)?.filter((c): c is AssetClass => (ASSET_CLASSES as readonly string[]).includes(c));
  const sigs = strs(o.signals)?.filter((c): c is SignalKey => (SIGNAL_KEYS as readonly string[]).includes(c));
  return {
    assetClasses: classes?.length ? classes : fallback.assetClasses,
    districts: strs(o.districts) ?? fallback.districts,
    submarketIds: strs(o.submarketIds) ?? fallback.submarketIds,
    priceMin: 'priceMin' in o ? num(o.priceMin) : fallback.priceMin,
    priceMax: 'priceMax' in o ? num(o.priceMax) : fallback.priceMax,
    minCapRate: 'minCapRate' in o ? num(o.minCapRate) : fallback.minCapRate,
    maxPricePerArea: 'maxPricePerArea' in o ? num(o.maxPricePerArea) : fallback.maxPricePerArea,
    signals: sigs ?? fallback.signals,
  };
}
