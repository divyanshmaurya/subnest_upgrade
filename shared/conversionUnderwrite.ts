// Conversion underwriting for one building: office (or other non-residential) to rental homes.
// Every default is a placeholder assumption ("Assumption. Replace with your number"); the 467-m
// exemption comes from the rules file. Purchase price starts blank: outputs that need it are null
// until the user enters one, and the panel still shows the most it could pay for a target yield.

import { M467_RATES, m467Tier, type M467Area } from './conversionRules.js';

export const ASSUMPTION_NOTE = 'Assumption. Replace with your number';

export interface ConversionUnderwriteInputs {
  /** Gross SF (city record). */
  grossSf: number;
  /** Null until the user enters one. */
  purchasePrice: number | null;
  closingCostPct: number;
  hardCostPsf: number;
  /** Share of hard cost. */
  softCostPct: number;
  /** Share of hard + soft. */
  contingencyPct: number;
  /** Construction loan as a share of cost. */
  constructionLtc: number;
  constructionRate: number;
  constructionMonths: number;
  /** Average share of the loan drawn over the build. */
  avgDrawPct: number;
  /** Net ÷ gross. */
  efficiency: number;
  avgHomeNetSf: number;
  /** $ per net SF per year. */
  marketRentPsf: number;
  affordableShare: number;
  /** Affordable rent as a share of market rent. */
  affordableRentPct: number;
  vacancy: number;
  opexPerHome: number;
  /** Before the exemption, $ per gross SF per year. */
  taxPsf: number;
  exitCap: number;
  /** ISO date. */
  constructionStart: string;
  /** 467-m area. Null = not known (the boundary case): the lower "elsewhere" rate is used. */
  area: M467Area | null;
  targetYieldOnCost: number;
}

export const DEFAULT_CONVERSION_INPUTS: Omit<ConversionUnderwriteInputs, 'grossSf' | 'area'> = {
  purchasePrice: null,
  closingCostPct: 0.03,
  hardCostPsf: 400,
  softCostPct: 0.2,
  contingencyPct: 0.05,
  constructionLtc: 0.6,
  constructionRate: 0.08,
  constructionMonths: 24,
  avgDrawPct: 0.5,
  efficiency: 0.8,
  avgHomeNetSf: 625,
  marketRentPsf: 90,
  affordableShare: 0.25,
  affordableRentPct: 0.4,
  vacancy: 0.05,
  opexPerHome: 12_000,
  taxPsf: 14,
  exitCap: 0.05,
  constructionStart: '2027-07-01',
  targetYieldOnCost: 0.065,
};

/** Each input with its label and whether its default is a placeholder assumption. */
export const CONVERSION_INPUT_META: Record<keyof ConversionUnderwriteInputs, { label: string; assumption: boolean }> = {
  grossSf: { label: 'Gross SF (city record)', assumption: false },
  purchasePrice: { label: 'Purchase price', assumption: false },
  closingCostPct: { label: 'Closing costs', assumption: true },
  hardCostPsf: { label: 'Hard cost per gross SF', assumption: true },
  softCostPct: { label: 'Soft costs, share of hard', assumption: true },
  contingencyPct: { label: 'Contingency', assumption: true },
  constructionLtc: { label: 'Construction loan, share of cost', assumption: true },
  constructionRate: { label: 'Construction loan rate', assumption: true },
  constructionMonths: { label: 'Construction months', assumption: true },
  avgDrawPct: { label: 'Average share drawn', assumption: true },
  efficiency: { label: 'Efficiency (net ÷ gross)', assumption: true },
  avgHomeNetSf: { label: 'Average home, net SF', assumption: true },
  marketRentPsf: { label: 'Market rent per net SF a year', assumption: true },
  affordableShare: { label: 'Affordable share of homes', assumption: true },
  affordableRentPct: { label: 'Affordable rent, share of market', assumption: true },
  vacancy: { label: 'Vacancy', assumption: true },
  opexPerHome: { label: 'Operating cost per home a year', assumption: true },
  taxPsf: { label: 'Property tax before exemption, per gross SF', assumption: true },
  exitCap: { label: 'Exit cap rate', assumption: true },
  constructionStart: { label: 'Construction start', assumption: true },
  area: { label: '467-m area', assumption: false },
  targetYieldOnCost: { label: 'Target yield on cost', assumption: true },
};

export function conversionInputs(grossSf: number, area: M467Area | null, over: Partial<ConversionUnderwriteInputs> = {}): ConversionUnderwriteInputs {
  return { ...DEFAULT_CONVERSION_INPUTS, grossSf, area, ...over };
}

export interface ConversionUnderwrite {
  homes: number;
  homesMarket: number;
  homesAffordable: number;
  netSf: number;
  hardCost: number;
  softCost: number;
  contingency: number;
  /** Hard + soft + contingency, plus construction interest on them. Known without a price. */
  developmentCost: number;
  /** Purchase + closing + development + construction interest. Null without a price. */
  totalCost: number | null;
  constructionInterest: number | null;
  costPerHome: number | null;
  costPerGsf: number | null;
  grossRent: number;
  effectiveRent: number;
  opex: number;
  taxBeforeExemption: number;
  /** Stabilized exemption share used (0 when no 467-m tier applies). */
  exemptionPct: number;
  yearlyTaxSaving: number;
  noiWithoutExemption: number;
  noiWithExemption: number;
  yieldOnCost: number | null;
  yieldOnCostWithoutExemption: number | null;
  stabilizedValue: number;
  profit: number | null;
  margin: number | null;
  /** Highest purchase price that still reaches the target yield on cost. Null if none does. */
  maxPurchasePrice: number | null;
  notes: string[];
}

const HARD_STEPS = [-100, -50, 0, 50, 100];
const RENT_STEPS = [-0.1, -0.05, 0, 0.05, 0.1];

/** Construction-interest multiplier on cost: LTC × rate × years × average draw. */
function interestFactor(i: ConversionUnderwriteInputs): number {
  return i.constructionLtc * i.constructionRate * (i.constructionMonths / 12) * i.avgDrawPct;
}

export function underwriteConversion(i: ConversionUnderwriteInputs): ConversionUnderwrite {
  const notes: string[] = [];
  const netSf = i.grossSf * i.efficiency;
  const homes = i.avgHomeNetSf > 0 ? Math.floor(netSf / i.avgHomeNetSf) : 0;
  const homesAffordable = Math.ceil(homes * i.affordableShare - 1e-9);
  const homesMarket = homes - homesAffordable;

  const hardCost = i.grossSf * i.hardCostPsf;
  const softCost = hardCost * i.softCostPct;
  const contingency = (hardCost + softCost) * i.contingencyPct;
  const k = interestFactor(i);
  const devBase = hardCost + softCost + contingency;
  const developmentCost = devBase * (1 + k);

  const price = i.purchasePrice != null && i.purchasePrice > 0 ? i.purchasePrice : null;
  const acq = price != null ? price * (1 + i.closingCostPct) : null;
  const totalCost = acq != null ? (acq + devBase) * (1 + k) : null;
  const constructionInterest = acq != null ? (acq + devBase) * k : null;
  if (price == null) notes.push('Enter a purchase price to see total cost, yield on cost and profit.');

  const homeRent = i.avgHomeNetSf * i.marketRentPsf;
  const grossRent = homesMarket * homeRent + homesAffordable * homeRent * i.affordableRentPct;
  const effectiveRent = grossRent * (1 - i.vacancy);
  const opex = homes * i.opexPerHome;
  const taxBeforeExemption = i.grossSf * i.taxPsf;

  const tier = m467Tier(i.constructionStart);
  const area: M467Area = i.area ?? 'elsewhere';
  if (i.area == null) notes.push('467-m area unknown (near the 96th Street line or no coordinates): the lower rate for elsewhere is used.');
  let exemptionPct = 0;
  if (!tier) notes.push(`A construction start of ${i.constructionStart} is outside the 467-m window: no exemption.`);
  else if (homes < 6) notes.push('Fewer than 6 homes: 467-m does not apply.');
  else if (i.affordableShare < 0.25 - 1e-9) notes.push('Less than 25% affordable: 467-m does not apply.');
  else {
    exemptionPct = M467_RATES[area].full;
    if (tier.closed) notes.push(`The ${tier.years}-year tier has closed for new starts.`);
  }
  const yearlyTaxSaving = taxBeforeExemption * exemptionPct;
  const noiWithoutExemption = effectiveRent - opex - taxBeforeExemption;
  const noiWithExemption = noiWithoutExemption + yearlyTaxSaving;

  const stabilizedValue = i.exitCap > 0 ? noiWithExemption / i.exitCap : 0;
  const profit = totalCost != null ? stabilizedValue - totalCost : null;
  const maxPurchasePrice = maxPriceForYield(noiWithExemption, devBase, k, i.closingCostPct, i.targetYieldOnCost);

  return {
    homes,
    homesMarket,
    homesAffordable,
    netSf,
    hardCost,
    softCost,
    contingency,
    developmentCost,
    totalCost,
    constructionInterest,
    costPerHome: totalCost != null && homes > 0 ? totalCost / homes : null,
    costPerGsf: totalCost != null && i.grossSf > 0 ? totalCost / i.grossSf : null,
    grossRent,
    effectiveRent,
    opex,
    taxBeforeExemption,
    exemptionPct,
    yearlyTaxSaving,
    noiWithoutExemption,
    noiWithExemption,
    yieldOnCost: totalCost ? noiWithExemption / totalCost : null,
    yieldOnCostWithoutExemption: totalCost ? noiWithoutExemption / totalCost : null,
    stabilizedValue,
    profit,
    margin: profit != null && totalCost ? profit / totalCost : null,
    maxPurchasePrice,
    notes,
  };
}

/** Solve NOI ÷ ((P(1+c) + D)(1+k)) = target for P. */
function maxPriceForYield(noi: number, devBase: number, k: number, closing: number, target: number): number | null {
  if (!(target > 0) || noi <= 0) return null;
  const p = (noi / target / (1 + k) - devBase) / (1 + closing);
  return p > 0 ? Math.floor(p / 10_000) * 10_000 : null;
}

export interface ConversionSensitivity {
  hardCosts: { delta: number; hardCostPsf: number }[];
  rents: { delta: number; marketRentPsf: number }[];
  /** cells[rentIndex][hardCostIndex] */
  cells: { yieldOnCost: number | null; margin: number | null; maxPurchasePrice: number | null }[][];
}

export function conversionSensitivity(i: ConversionUnderwriteInputs): ConversionSensitivity {
  const hardCosts = HARD_STEPS.map((delta) => ({ delta, hardCostPsf: Math.max(0, i.hardCostPsf + delta) }));
  const rents = RENT_STEPS.map((delta) => ({ delta, marketRentPsf: i.marketRentPsf * (1 + delta) }));
  const cells = rents.map((r) =>
    hardCosts.map((h) => {
      const u = underwriteConversion({ ...i, hardCostPsf: h.hardCostPsf, marketRentPsf: r.marketRentPsf });
      return { yieldOnCost: u.yieldOnCost, margin: u.margin, maxPurchasePrice: u.maxPurchasePrice };
    }),
  );
  return { hardCosts, rents, cells };
}
