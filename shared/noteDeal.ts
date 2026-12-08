// Loan purchase calculator: buy a mortgage loan at a discount, then either the borrower pays off
// at par in month N, or title comes by deed in lieu and the basis becomes the purchase price in
// the existing returns model (analyzeReturns(…, priceOverride)).

import { irr } from './returns.js';

export type AreaBasis = 'gross_city' | 'rentable_sec' | 'rentable_user';

export const AREA_BASIS_LABEL: Record<AreaBasis, string> = {
  gross_city: 'Gross SF (city record)',
  rentable_sec: 'Rentable SF (SEC filing)',
  rentable_user: 'Rentable SF (entered by user)',
};

export interface NoteDealInputs {
  unpaidBalance: number;
  /** Purchase price as a share of the unpaid balance, 0..1+ */
  pricePct: number;
  /** Legal and closing costs, $ */
  legalClosingCosts: number;
  monthsToResolution: number;
  /** $ per month until resolution (servicing, legal, protective advances). */
  monthlyCarry: number;
  areaSf: number | null;
  areaBasis: AreaBasis;
  lastSale: { price: number; date: string } | null;
  /** Reported NOI with its period, e.g. from the servicer report. */
  reportedNoi: number | null;
}

export interface NoteDealResult {
  purchasePrice: number;
  /** Purchase + legal and closing + carry through resolution. */
  basis: number;
  basisPerSf: number | null;
  basisLabel: string;
  /** 1 − basis ÷ last recorded sale price. Positive = below the last sale. */
  discountToLastSale: number | null;
  lastSaleDate: string | null;
  /** Reported NOI ÷ basis. */
  capRateAtBasis: number | null;
  payoff: PayoffOutcome;
  deedInLieu: DeedInLieuOutcome;
}

export interface PayoffOutcome {
  month: number;
  /** Monthly flows, month 0 first. */
  flows: number[];
  /** Annualized: (1 + monthly IRR)^12 − 1. */
  irr: number | null;
  multiple: number | null;
  profit: number;
  note: string;
}

export interface DeedInLieuOutcome {
  month: number;
  basis: number;
  /** Pass this as priceOverride to analyzeReturns. */
  priceOverride: number;
  note: string;
}

/** Borrower repays the unpaid balance (par) in month N. Accrued and default interest are left out. */
export function payoffAtPar(i: NoteDealInputs, month: number = i.monthsToResolution): PayoffOutcome {
  const n = Math.max(1, Math.round(month));
  const price = i.unpaidBalance * i.pricePct;
  const flows = new Array<number>(n + 1).fill(0);
  flows[0] = -(price + i.legalClosingCosts);
  for (let t = 1; t <= n; t++) flows[t] -= i.monthlyCarry;
  flows[n] += i.unpaidBalance;
  const monthly = irr(flows);
  // Multiple = par received ÷ everything put in (price, legal and closing, carry).
  const outflows = price + i.legalClosingCosts + i.monthlyCarry * n;
  const inflows = i.unpaidBalance;
  return {
    month: n,
    flows,
    irr: monthly == null ? null : Math.pow(1 + monthly, 12) - 1,
    multiple: outflows > 0 ? inflows / outflows : null,
    profit: inflows - outflows,
    note: 'Payoff at par of the unpaid balance. Accrued and default interest are not counted.',
  };
}

export function deedInLieu(i: NoteDealInputs, month: number = i.monthsToResolution): DeedInLieuOutcome {
  const n = Math.max(0, Math.round(month));
  const basis = i.unpaidBalance * i.pricePct + i.legalClosingCosts + i.monthlyCarry * n;
  return {
    month: n,
    basis,
    priceOverride: basis,
    note: `Title by deed in lieu in month ${n}: the basis becomes the purchase price in the returns model.`,
  };
}

export function analyzeNoteDeal(i: NoteDealInputs): NoteDealResult {
  const purchasePrice = i.unpaidBalance * i.pricePct;
  const basis = purchasePrice + i.legalClosingCosts + i.monthlyCarry * Math.max(0, Math.round(i.monthsToResolution));
  const sf = i.areaSf != null && i.areaSf > 0 ? i.areaSf : null;
  const lastPrice = i.lastSale && i.lastSale.price > 0 ? i.lastSale.price : null;
  return {
    purchasePrice,
    basis,
    basisPerSf: sf ? basis / sf : null,
    basisLabel: `per ${AREA_BASIS_LABEL[i.areaBasis]}`,
    discountToLastSale: lastPrice ? 1 - basis / lastPrice : null,
    lastSaleDate: lastPrice ? i.lastSale!.date : null,
    capRateAtBasis: i.reportedNoi != null && basis > 0 ? i.reportedNoi / basis : null,
    payoff: payoffAtPar(i),
    deedInLieu: deedInLieu(i),
  };
}
