// Quick underwrite of a market listing with the app's existing calculators: cap rate, loan
// sizing (the smallest of the LTV, DSCR and debt-yield limits, shared/debt.ts) and a simple
// five-year returns case, plus the one-page screening memo built only from those numbers.

import { annualDebtService } from './deal.js';
import { DEFAULT_SIZING, sizeLoan, type SizingResult } from './debt.js';
import { irr, loanBalance } from './returns.js';
import type { ListingAnalysis } from './marketAnalytics.js';
import type { FitScore } from './marketScore.js';
import { ASSET_LABEL, OWNER_LABEL } from './marketTypes.js';
import { area, money, moneyShort, perArea, type UnitView } from './marketUnits.js';
import { fmtDate } from './format.js';
import type { PipelineDeal } from './pipeline.js';
import { SAMPLE_FX_TO_USD, SF_PER_SQM } from './marketConfig.js';

export interface UnderwriteAssumptions {
  holdYears: number;
  noiGrowth: number;
  /** Added to the exit cap's starting point. */
  exitCapSpread: number;
  closingCosts: number;
  sellingCosts: number;
  rate: number;
  amortYears: number;
  /** Occupancy a value-add plan leases up to. */
  stabilizedOccupancy: number;
  /** Years to reach stabilized NOI in the value-add case. */
  leaseUpYears: number;
  /** Leasing and capital cost per dollar of annual NOI added. */
  capexPerNoiDollar: number;
}

export const DEFAULT_UNDERWRITE: UnderwriteAssumptions = {
  holdYears: 5,
  noiGrowth: 0.03,
  exitCapSpread: 0.0025,
  closingCosts: 0.02,
  sellingCosts: 0.02,
  rate: 0.065,
  amortYears: 30,
  stabilizedOccupancy: 0.92,
  leaseUpYears: 3,
  capexPerNoiDollar: 1.5,
};

export interface ReturnsCase {
  name: string;
  noiByYear: number[];
  exitCap: number;
  exitValue: number;
  capex: number;
  equity: number;
  unleveredIrr: number | null;
  leveredIrr: number | null;
  equityMultiple: number | null;
  formula: string;
}

export interface QuickUnderwrite {
  listingId: string;
  price: number;
  noi: number | null;
  capRate: number | null;
  pricePerArea: number;
  sizing: SizingResult | null;
  /** Exit cap starts from the higher of the going-in cap and the comps’ weighted cap. */
  exitCapBase: number | null;
  inPlace: ReturnsCase | null;
  valueAdd: ReturnsCase | null;
  stabilizedNoi: number | null;
  assumptions: UnderwriteAssumptions;
  note: string | null;
}

function runCase(name: string, price: number, noiByYear: number[], exitNoi: number, exitCap: number, capex: number, sizing: SizingResult | null, a: UnderwriteAssumptions, formula: string): ReturnsCase {
  const n = a.holdYears;
  const exitValue = exitNoi / exitCap;
  const net = exitValue * (1 - a.sellingCosts);
  const capexByYear = noiByYear.map((_, i) => (i < a.leaseUpYears ? capex / a.leaseUpYears : 0));
  const unlev = [-price * (1 + a.closingCosts), ...noiByYear.map((v, i) => v - (capexByYear[i] ?? 0) + (i === n - 1 ? net : 0))];
  const loan = sizing?.maxLoan ?? 0;
  const ds = loan > 0 ? annualDebtService(loan, a.rate, a.amortYears) : 0;
  const bal = loan > 0 ? loanBalance(loan, a.rate, a.amortYears, n) : 0;
  const equity0 = price * (1 + a.closingCosts) - loan;
  const lev = [-equity0, ...noiByYear.map((v, i) => v - (capexByYear[i] ?? 0) - ds + (i === n - 1 ? net - bal : 0))];
  // Capital spending is funded with equity: distributions before it = levered flows + capex.
  const distributions = lev.slice(1).reduce((s, x) => s + x, 0) + capex;
  const equity = equity0 + capex;
  return {
    name,
    noiByYear,
    exitCap,
    exitValue,
    capex,
    equity,
    unleveredIrr: irr(unlev),
    leveredIrr: loan > 0 ? irr(lev) : null,
    equityMultiple: equity > 0 ? distributions / equity : null,
    formula,
  };
}

export function quickUnderwrite(x: ListingAnalysis, a: UnderwriteAssumptions = DEFAULT_UNDERWRITE): QuickUnderwrite {
  const f = x.fact;
  const l = f.listing;
  const price = l.askingPrice;
  const noi = l.noiInPlace;
  const base: QuickUnderwrite = {
    listingId: f.id,
    price,
    noi,
    capRate: f.capRate,
    pricePerArea: f.pricePerArea,
    sizing: null,
    exitCapBase: null,
    inPlace: null,
    valueAdd: null,
    stabilizedNoi: null,
    assumptions: a,
    note: null,
  };
  if (noi == null || noi <= 0) {
    return { ...base, note: 'Development site: no operating income, so the screen covers price per buildable area and comps only.' };
  }
  const sizing = sizeLoan({ price, noi, rate: a.rate, amortYears: a.amortYears, ...DEFAULT_SIZING });
  const goingIn = noi / price;
  const exitCapBase = Math.max(goingIn, x.comps?.weightedCapRate ?? goingIn);
  const exitCap = Math.round((exitCapBase + a.exitCapSpread) * 2000) / 2000;
  const n = a.holdYears;

  const grow = (start: number) => Array.from({ length: n }, (_, i) => start * (1 + a.noiGrowth) ** i);
  const inPlaceNoi = grow(noi);
  const inPlace = runCase('In place', price, inPlaceNoi, noi * (1 + a.noiGrowth) ** n, exitCap, 0, sizing, a, 'NOI grows 3% a year from today; sale at year-6 NOI ÷ exit cap');

  // Value-add: lease up to the stabilized occupancy and roll rents to market over the lease-up.
  const occ = l.occupancy ?? a.stabilizedOccupancy;
  const occLift = Math.max(1, a.stabilizedOccupancy / Math.max(occ, 0.05));
  const rentLift = l.inPlaceRent && l.marketRent ? Math.max(1, l.marketRent / l.inPlaceRent) : 1;
  const stabilized = noi * occLift * rentLift;
  let valueAdd: ReturnsCase | null = null;
  if (stabilized > noi * 1.02) {
    const capex = (stabilized - noi) * a.capexPerNoiDollar;
    const path = Array.from({ length: n }, (_, i) => {
      const t = Math.min(1, (i + 1) / a.leaseUpYears);
      return (noi + (stabilized - noi) * t) * (1 + a.noiGrowth) ** i;
    });
    valueAdd = runCase(
      'Value-add',
      price,
      path,
      stabilized * (1 + a.noiGrowth) ** n,
      exitCap,
      capex,
      sizing,
      a,
      `Stabilized NOI = in-place NOI × max(1, ${Math.round(a.stabilizedOccupancy * 100)}% ÷ occupancy) × max(1, market rent ÷ in-place rent), reached over ${a.leaseUpYears} years; leasing and capital cost = ${a.capexPerNoiDollar} × the NOI added`,
    );
  }
  return { ...base, sizing, exitCapBase, inPlace, valueAdd, stabilizedNoi: valueAdd ? stabilized : null };
}

// ------------------------------------------------------------------ screening memo

const pct = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? 'n/a' : `${(x * 100).toFixed(d)}%`);
const mult = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? 'n/a' : `${x.toFixed(2)}x`);

/** Every figure the memo may print, already formatted. The memo is grounded against this. */
export function memoFacts(x: ListingAnalysis, fit: FitScore, u: QuickUnderwrite, units: UnitView): Record<string, string> {
  const f = x.fact;
  const out: Record<string, string> = {
    id: f.id,
    scale: '100',
    name: f.property.buildingName ?? f.property.address,
    address: f.property.address,
    submarket: `${f.submarket.name}, ${f.submarket.district}`,
    assetClass: ASSET_LABEL[f.property.assetClass],
    asking: money(u.price, units),
    askingShort: moneyShort(u.price, units),
    pricePerArea: perArea(u.pricePerArea, units),
    grossArea: area(f.property.grossArea, units),
    occupancy: pct(f.listing.occupancy),
    noi: money(u.noi, units),
    capRate: pct(u.capRate, 2),
    fit: String(fit.score),
    daysOnMarket: String(f.daysOnMarket),
    owner: `${f.owner.name} (${OWNER_LABEL[f.owner.ownerType]})`,
    listedOn: fmtDate(f.listing.listedOn),
  };
  if (x.comps) {
    out.compsCount = String(x.comps.comps.length);
    out.compsPpa = perArea(x.comps.weightedPricePerArea, units);
    out.compsGap = `${pct(Math.abs(x.comps.gap))} ${x.comps.gap <= 0 ? 'below' : 'above'}`;
    out.impliedRange = `${moneyShort(x.comps.impliedLow, units)} to ${moneyShort(x.comps.impliedHigh, units)}`;
    out.compsCap = pct(x.comps.weightedCapRate, 2);
  }
  if (u.sizing) {
    out.maxLoan = moneyShort(u.sizing.maxLoan, units);
    out.ltv = pct(u.sizing.impliedLtv);
    out.binding = u.sizing.limits.find((l) => l.key === u.sizing!.binding)!.label;
    out.dscr = u.sizing.dscrAtMax != null ? `${u.sizing.dscrAtMax.toFixed(2)}x` : 'n/a';
    out.debtYield = pct(u.sizing.debtYieldAtMax);
    out.rate = pct(u.assumptions.rate, 2);
  }
  if (u.exitCapBase != null) out.exitCap = pct(u.exitCapBase + u.assumptions.exitCapSpread, 2);
  for (const [k, c] of [['inPlace', u.inPlace], ['valueAdd', u.valueAdd]] as const) {
    if (!c) continue;
    out[`${k}Unlev`] = pct(c.unleveredIrr);
    out[`${k}Lev`] = pct(c.leveredIrr);
    out[`${k}Em`] = mult(c.equityMultiple);
    out[`${k}Exit`] = moneyShort(c.exitValue, units);
  }
  if (u.valueAdd) {
    out.stabilizedNoi = money(u.stabilizedNoi, units);
    out.capex = moneyShort(u.valueAdd.capex, units);
  }
  out.hold = String(u.assumptions.holdYears);
  for (const h of x.signals) out[`signal_${h.key}`] = `${h.label}: ${h.value}`;
  return out;
}

export function screeningMemo(x: ListingAnalysis, fit: FitScore, u: QuickUnderwrite, facts: Record<string, string>): string {
  const f = x.fact;
  const L: string[] = [];
  L.push(`# Screening memo: ${facts.name}`);
  L.push(`${facts.assetClass} · ${facts.submarket} · listing ${f.id} · fit score ${facts.fit} of 100${fit.inBuyBox ? ', inside the buy box' : ', outside the buy box'}`);
  L.push('');
  L.push('## The opportunity');
  L.push(
    `${facts.address} is offered at ${facts.asking} (${facts.pricePerArea}) for ${facts.grossArea}, ${facts.occupancy} occupied, after ${facts.daysOnMarket} days on the market (listed ${facts.listedOn}). Seller: ${facts.owner}.`,
  );
  if (u.noi != null) L.push(`In-place NOI is ${facts.noi}, a going-in cap rate of ${facts.capRate}.`);
  L.push('');
  L.push('## Why it screens');
  if (x.signals.length === 0) L.push('- No signals fired; it scores on mandate and pricing alone.');
  for (const s of x.signals) L.push(`- ${s.label}: ${s.value}.`);
  L.push('');
  if (x.comps) {
    L.push('## Pricing against comps');
    L.push(
      `- ${facts.compsCount} closed sales weighted by similarity put value at ${facts.compsPpa}, an implied ${facts.impliedRange}. The ask is ${facts.compsGap} comps.`,
    );
    if (x.comps.weightedCapRate != null) L.push(`- The comps traded at a weighted ${facts.compsCap} cap rate.`);
    L.push('');
  }
  if (u.note) {
    L.push('## Underwriting');
    L.push(u.note);
  } else {
    L.push('## Debt');
    if (u.sizing) L.push(`- At ${facts.rate} the loan sizes to ${facts.maxLoan} (${facts.ltv} LTV), limited by ${facts.binding.toLowerCase()}; DSCR ${facts.dscr}, debt yield ${facts.debtYield}.`);
    L.push('');
    L.push(`## Returns (${facts.hold}-year hold, exit cap ${facts.exitCap})`);
    if (u.inPlace) L.push(`- In place: unlevered IRR ${facts.inPlaceUnlev}, levered IRR ${facts.inPlaceLev}, equity multiple ${facts.inPlaceEm}, exit value ${facts.inPlaceExit}.`);
    if (u.valueAdd)
      L.push(
        `- Value-add: stabilized NOI ${facts.stabilizedNoi} after ${facts.capex} of leasing and capital; unlevered IRR ${facts.valueAddUnlev}, levered IRR ${facts.valueAddLev}, equity multiple ${facts.valueAddEm}, exit value ${facts.valueAddExit}.`,
      );
  }
  L.push('');
  L.push('## To verify before underwriting');
  L.push('- Rent roll, operating statements and the loan documents behind these listing figures.');
  if (x.signals.some((s) => s.key === 'loan_maturity')) L.push('- The lender’s position on extension, and the seller’s refinancing options.');
  if (x.signals.some((s) => s.key === 'unused_far')) L.push('- Zoning analysis to confirm the unused floor area can be built.');
  L.push('');
  L.push('Every figure above was computed by SubNest’s code from the listing, its comps and its loan record. Fictional sample data; not investment advice.');
  return L.join('\n');
}

/**
 * A pipeline entry at the Screening stage, linked back to the listing. The pipeline reports in
 * USD and square feet, so other markets are converted at the sample FX rate (noted on the deal).
 */
export function pipelineDealFromListing(x: ListingAnalysis, fit: FitScore, u: QuickUnderwrite, o: { owner: string; now: string; marketId: string; currency: string; areaUnit: 'sf' | 'sqm' }): PipelineDeal {
  const f = x.fact;
  const fx = SAMPLE_FX_TO_USD[o.currency] ?? 1;
  const af = o.areaUnit === 'sqm' ? SF_PER_SQM : 1;
  const conv = fx !== 1 || af !== 1;
  return {
    id: `deal-mkt-${f.id.toLowerCase()}`,
    name: f.property.buildingName ?? f.property.address,
    submarket: f.submarket.name,
    assetType: ASSET_LABEL[f.property.assetClass],
    stage: 'Screening',
    owner: o.owner,
    price: Math.round(u.price * fx),
    noi: u.noi == null ? null : Math.round(u.noi * fx),
    rsf: Math.round(f.property.grossArea * af),
    occupancy: f.listing.occupancy,
    leveredIrr: (u.valueAdd ?? u.inPlace)?.leveredIrr ?? null,
    holdYears: u.inPlace ? u.assumptions.holdYears : null,
    hasMemo: false,
    source: 'market',
    updatedAt: o.now,
    note: `From Market listing ${f.id}: fit ${fit.score}, ${x.signals.length} signal${x.signals.length === 1 ? '' : 's'}.${u.valueAdd ? ' IRR is the value-add case.' : ''}${conv ? ` Converted from ${o.currency} at sample FX ${fx}.` : ''}`,
    marketListingId: f.id,
    marketId: o.marketId,
    fitScore: fit.score,
    signals: x.signals.map((s) => s.key),
  };
}

/** One-line summary for the audit trail. */
export function underwriteSummary(u: QuickUnderwrite): string {
  const p = (x: number | null) => (x == null ? 'n/a' : `${(x * 100).toFixed(1)}%`);
  if (!u.inPlace) return 'Development site: sizing note only';
  return `Levered IRR ${p(u.inPlace.leveredIrr)} in place${u.valueAdd ? `, ${p(u.valueAdd.leveredIrr)} value-add` : ''}`;
}

/**
 * Quick underwrite of a building from the public record: the user enters the price; NOI and
 * occupancy come from a securitized loan's latest report when there is one, or from the user.
 * Same cases and math as the listing version; no comps' cap rate, so the exit cap starts at the going-in cap.
 */
export function quickUnderwriteBuilding(i: { id: string; price: number; noi: number | null; occupancy: number | null; grossSf: number | null }, a: UnderwriteAssumptions = DEFAULT_UNDERWRITE): QuickUnderwrite {
  const x = {
    fact: {
      id: i.id,
      capRate: i.noi != null && i.price > 0 ? i.noi / i.price : null,
      pricePerArea: i.grossSf ? i.price / i.grossSf : 0,
      listing: { askingPrice: i.price, noiInPlace: i.noi, occupancy: i.occupancy, inPlaceRent: null, marketRent: null },
    },
    comps: null,
  } as unknown as ListingAnalysis;
  return quickUnderwrite(x, a);
}
