// Acquisition signals. Each one is a plain rule with a formula, a threshold and the rows it
// read, so a person can check why it fired.

import { daysBetween } from './dates.js';
import type { CompsResult } from './marketComps.js';
import type { ListingFact } from './marketDataset.js';
import type { OwnerType } from './marketTypes.js';

export const SIGNAL_KEYS = ['below_comps', 'price_cuts', 'stale', 'loan_maturity', 'occupancy_rollover', 'below_market_rent', 'unused_far', 'motivated_seller'] as const;
export type SignalKey = (typeof SIGNAL_KEYS)[number];

export const SIGNAL_DEFS: Record<SignalKey, { label: string; formula: string; threshold: string }> = {
  below_comps: {
    label: 'Priced below comps',
    formula: 'Asking price per area ÷ similarity-weighted comps price per area − 1',
    threshold: '15% or more below comps',
  },
  price_cuts: { label: 'Repeated price cuts', formula: 'Count of price_history rows where new_price < old_price', threshold: '2 or more cuts' },
  stale: {
    label: 'Long time on market',
    formula: 'Days on market ÷ median days on market for active listings of the same class in the submarket',
    threshold: '2× the median and at least 240 days',
  },
  loan_maturity: { label: 'Loan maturing within 12 months', formula: 'Earliest loan maturity date − as-of date', threshold: '365 days or less' },
  occupancy_rollover: {
    label: 'Low occupancy or heavy rollover',
    formula: 'Occupancy, and the share of rent expiring in the next 24 months',
    threshold: 'Occupancy under 75% (hotels under 62%), or 40%+ rolling within 24 months',
  },
  below_market_rent: {
    label: 'In-place rent below market',
    formula: 'In-place rent ÷ market rent − 1 (mark-to-market upside)',
    threshold: '20% or more below market',
  },
  unused_far: {
    label: 'Unused development rights',
    formula: '(Allowed FAR − built FAR) × lot area',
    threshold: 'At least 15,000 SF (1,400 sq m) and 25% of the existing building',
  },
  motivated_seller: {
    label: 'Motivated seller',
    formula: 'Owner type from the owners table',
    threshold: 'Lender-owned (REO), an estate, or a fund at the end of its life',
  },
};

export const MOTIVATED_OWNERS: OwnerType[] = ['lender_reo', 'estate', 'fund_end_of_life'];

export interface SignalSource {
  table: 'listings' | 'properties' | 'price_history' | 'loans' | 'sales' | 'owners';
  id: string;
  label: string;
}

export interface SignalHit {
  key: SignalKey;
  label: string;
  /** The measured value, formatted, e.g. "-18.4% vs comps". */
  value: string;
  formula: string;
  threshold: string;
  sources: SignalSource[];
}

export interface SignalContext {
  asOf: string;
  comps: CompsResult | null;
  /** Median days on market for active listings of the same class in the same submarket. */
  medianDom: number | null;
  /** 'sf' or 'sqm', for the unused-FAR floor. */
  areaUnit: 'sf' | 'sqm';
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

export function signalsFor(f: ListingFact, ctx: SignalContext): SignalHit[] {
  const out: SignalHit[] = [];
  const hit = (key: SignalKey, value: string, sources: SignalSource[]) => out.push({ key, label: SIGNAL_DEFS[key].label, value, formula: SIGNAL_DEFS[key].formula, threshold: SIGNAL_DEFS[key].threshold, sources });
  const L = (label: string): SignalSource => ({ table: 'listings', id: f.id, label });
  const P = (label: string): SignalSource => ({ table: 'properties', id: f.property.id, label });

  if (ctx.comps && ctx.comps.gap <= -0.15) {
    hit('below_comps', `${pct(-ctx.comps.gap)} below comps`, [L('Asking price'), ...ctx.comps.comps.map((c) => ({ table: 'sales' as const, id: c.sale.sale.id, label: `Comp sale ${c.sale.sale.closedOn}` }))]);
  }
  if (f.priceCuts.length >= 2) {
    const first = f.priceCuts[0].oldPrice;
    hit('price_cuts', `${f.priceCuts.length} cuts, ${pct(1 - f.listing.askingPrice / first)} off the original ask`, f.priceCuts.map((h) => ({ table: 'price_history' as const, id: h.id, label: `Cut on ${h.changedOn}` })));
  }
  if (ctx.medianDom && f.daysOnMarket >= 240 && f.daysOnMarket >= 2 * ctx.medianDom) {
    hit('stale', `${f.daysOnMarket} days vs submarket median ${Math.round(ctx.medianDom)}`, [L(`Listed on ${f.listing.listedOn}`)]);
  }
  if (f.loan) {
    const days = daysBetween(ctx.asOf, f.loan.maturityDate);
    if (days >= 0 && days <= 365) hit('loan_maturity', `Matures ${f.loan.maturityDate} (${days} days)`, [{ table: 'loans', id: f.loan.id, label: `Loan maturing ${f.loan.maturityDate}` }]);
  }
  const occ = f.listing.occupancy;
  const roll = f.listing.rollover24mShare;
  const lowOcc = occ != null && occ < (f.property.assetClass === 'hotel' ? 0.62 : 0.75);
  const heavyRoll = roll != null && roll >= 0.4;
  if (lowOcc || heavyRoll) {
    const parts = [lowOcc ? `${pct(occ!)} occupied` : null, heavyRoll ? `${pct(roll!)} rolling in 24 months` : null].filter(Boolean);
    hit('occupancy_rollover', parts.join('; '), [L('Occupancy and rollover')]);
  }
  if (f.listing.inPlaceRent != null && f.listing.marketRent) {
    const g = f.listing.inPlaceRent / f.listing.marketRent - 1;
    if (g <= -0.2) hit('below_market_rent', `In-place rent ${pct(-g)} below market`, [L('In-place and market rent')]);
  }
  const floor = ctx.areaUnit === 'sqm' ? 1_400 : 15_000;
  if (f.unusedBuildable >= floor && f.unusedBuildable >= 0.25 * f.property.grossArea) {
    hit('unused_far', `${Math.round(f.unusedBuildable).toLocaleString('en-US')} ${ctx.areaUnit === 'sqm' ? 'sq m' : 'SF'} unbuilt (FAR ${f.property.builtFar} of ${f.property.allowedFar})`, [P(`Zoning ${f.property.zoning}`)]);
  }
  if (MOTIVATED_OWNERS.includes(f.owner.ownerType)) {
    hit('motivated_seller', f.owner.name, [{ table: 'owners', id: f.owner.id, label: f.owner.name }]);
  }
  return out;
}
