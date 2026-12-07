// Loan sizing the way a lender does it: the loan is the smallest of what the LTV, DSCR and
// debt-yield tests allow. Debt service is linear in the loan amount, so the DSCR limit is
// NOI ÷ minimum DSCR ÷ the annual debt constant.

import { annualDebtService } from './deal.js';

export interface SizingInputs {
  price: number | null;
  noi: number | null;
  rate: number;
  amortYears: number;
  maxLtv: number;
  minDscr: number;
  minDebtYield: number;
}

export type Constraint = 'ltv' | 'dscr' | 'debtYield';

export interface SizingResult {
  /** Annual debt service per dollar of loan. */
  constant: number;
  limits: { key: Constraint; label: string; loan: number; formula: string }[];
  maxLoan: number;
  binding: Constraint;
  /** Max loan ÷ price. */
  impliedLtv: number;
  dscrAtMax: number | null;
  debtYieldAtMax: number;
}

export const DEFAULT_SIZING = { maxLtv: 0.65, minDscr: 1.25, minDebtYield: 0.09 };

export function sizeLoan(i: SizingInputs): SizingResult | null {
  if (!i.price || i.price <= 0 || i.noi == null || i.noi <= 0) return null;
  if (i.maxLtv <= 0 || i.minDscr <= 0 || i.minDebtYield <= 0) return null;
  const constant = annualDebtService(1_000_000, i.rate, i.amortYears) / 1_000_000;
  const limits: SizingResult['limits'] = [
    { key: 'ltv', label: 'Loan-to-value', loan: i.price * i.maxLtv, formula: 'Price × max LTV' },
    { key: 'dscr', label: 'Debt service coverage', loan: constant > 0 ? i.noi / i.minDscr / constant : Infinity, formula: 'NOI ÷ min DSCR ÷ debt constant' },
    { key: 'debtYield', label: 'Debt yield', loan: i.noi / i.minDebtYield, formula: 'NOI ÷ min debt yield' },
  ];
  const bind = limits.reduce((m, l) => (l.loan < m.loan ? l : m));
  const maxLoan = Math.max(0, Math.floor(bind.loan / 10_000) * 10_000);
  const ds = maxLoan * constant;
  return {
    constant,
    limits,
    maxLoan,
    binding: bind.key,
    impliedLtv: maxLoan / i.price,
    dscrAtMax: ds > 0 ? i.noi / ds : null,
    debtYieldAtMax: maxLoan > 0 ? i.noi / maxLoan : 0,
  };
}
