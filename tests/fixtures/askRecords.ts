// A small public-record digest for the assistant tool tests. Addresses are made up for tests only.
import type { AskBuilding, AskRecords } from '../../shared/recordsAskTools.js';

const b = (o: Partial<AskBuilding> & Pick<AskBuilding, 'bbl' | 'address'>): AskBuilding => ({
  assetClass: 'Office',
  submarket: 'Midtown',
  grossSf: 250_000,
  floors: 20,
  yearBuilt: 1930,
  owner: null,
  occupancy: null,
  lastSale: null,
  lastMortgage: null,
  securitizedLoan: null,
  conversion: null,
  target: null,
  ...o,
});

export const ASK_RECORDS: AskRecords = {
  checkedAt: '2026-12-08T05:00:00Z',
  buildingCount: 10_887,
  named: [b({ bbl: '1000000001', address: '100 TEST STREET', occupancy: { pct: 82, year: 2024 }, lastSale: { date: '2015-06-01', amount: 120_000_000 } })],
  topTargets: [
    b({ bbl: '1000000002', address: '200 SAMPLE AVENUE', target: { score: 55, signals: ['Loan maturing (due 2027-03-01)'] } }),
    b({ bbl: '1000000003', address: '300 EXAMPLE PLACE', target: { score: 40, signals: ['Lien notice (2026-05)'] } }),
  ],
  targetFunnel: { total: 10_887, inBox: 1_200, withSignal: 140 },
  conversions: [b({ bbl: '1000000004', address: '400 TRIAL STREET', conversion: { eligible: true, score: 78 } })],
  conversionEligible: 312,
  loansDue: [
    { bbl: '1000000002', address: '200 SAMPLE AVENUE', balance: 85_000_000, rate: 0.0412, maturity: '2027-03-01', status: 'Current' },
    { bbl: null, address: '500 LATER ROAD', balance: 40_000_000, rate: 0.05, maturity: '2031-01-01', status: 'Current' },
  ],
  portfolio: null,
};
