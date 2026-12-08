import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BUILDING_BUYBOX,
  DEFAULT_SIGNAL_POINTS,
  SIGNALS,
  inBuyBox,
  scoreTargets,
  type TargetInput,
} from '../shared/targetSignals.js';
import type { Building, RecordSourceId, RecordedDocument, SecLoan, SecLoanProperty } from '../shared/records/types.js';

const NOW = '2026-12-08';
const ALL: RecordSourceId[] = ['pluto', 'acris', 'benchmarking', 'sec', 'rates', 'liens', 'charges', 'storefronts', 'facades'];

function bldg(bbl: string, p: Partial<Building> = {}): Building {
  return {
    bbl, address: `${bbl.slice(-3)} TEST STREET`, zip: null, lat: 40.75, lng: -73.99,
    assetClass: 'office', subtype: null, bldgClass: 'O4', landUse: '05', submarket: 'Midtown',
    zoning: 'M1-6', overlay: null, specialDistrict: null, owner: null, lotArea: 10_000,
    grossSf: 200_000, comSf: 200_000, officeSf: 200_000, retailSf: 0, resSf: 0,
    floors: 20, unitsRes: 0, unitsTotal: 1, lotFront: 100, lotDepth: 100, bldgFront: 100, bldgDepth: 100,
    lotType: '5', yearBuilt: 2005, yearAltered: null, historicDistrict: null, landmark: null,
    builtFar: 15, residFar: 0, commFar: 15, facilFar: 10, assessedTotal: null, exemptTotal: null, condoNo: null,
    ...p,
  };
}
function prop(bbl: string, p: Partial<SecLoanProperty> = {}): SecLoanProperty {
  return { name: null, address: null, city: 'New York', zip: null, typeCode: 'OF', bbl, rentableSf: null, occupancy: null, noi: null, dscr: null, valuation: null, valuationDate: null, financialsDate: null, tenants: [], ...p };
}
function loan(bbl: string, p: Partial<SecLoan> = {}, pp: Partial<SecLoanProperty> = {}): SecLoan {
  return { id: `L-${bbl}`, trust: 'Test Trust', cik: '1', filingUrl: 'https://example.invalid', assetNumber: '1', balance: 100_000_000, originalAmount: null, rate: 0.04, maturity: '2032-01-01', paymentStatus: '0', paymentStatusLabel: 'Current', servicer: null, specialServicingDate: null, periodEnd: '2026-09-30', properties: [prop(bbl, pp)], ...p };
}
function doc(bbl: string, id: string, docClass: RecordedDocument['docClass'], recordedOn: string, amount: number | null): RecordedDocument {
  return { id, bbl, docType: 'X', docLabel: 'x', docClass, documentDate: recordedOn, recordedOn, amount, party1: ['A'], party2: ['B'], roles: ['Borrower', 'Lender'], goodThrough: null };
}
function input(p: Partial<TargetInput> = {}): TargetInput {
  return {
    buildings: [], documents: [], reports: [], loans: [], liens: [], charges: [], storefronts: [], facades: [],
    rates: { sofr: null, t5: null, t10: { rate: 0.042, date: '2026-12-04' } },
    now: NOW, loaded: new Set(ALL), ...p,
  };
}
const keys = (r: ReturnType<typeof scoreTargets>, bbl: string) => r.ranked.find((x) => x.bbl === bbl)?.signals.map((s) => s.key).sort() ?? [];

describe('buy box', () => {
  it('defaults: office, mixed use, retail, hotel; 50k to 800k gross SF', () => {
    expect(DEFAULT_BUILDING_BUYBOX.assetClasses).toEqual(['office', 'mixed_use', 'retail', 'hotel']);
    expect(inBuyBox(bldg('1'), DEFAULT_BUILDING_BUYBOX)).toBe(true);
    expect(inBuyBox(bldg('1', { subtype: 'loft' }), DEFAULT_BUILDING_BUYBOX)).toBe(true);
    expect(inBuyBox(bldg('1', { assetClass: 'industrial' }), DEFAULT_BUILDING_BUYBOX)).toBe(false);
    expect(inBuyBox(bldg('1', { grossSf: 40_000 }), DEFAULT_BUILDING_BUYBOX)).toBe(false);
    expect(inBuyBox(bldg('1', { grossSf: 900_000 }), DEFAULT_BUILDING_BUYBOX)).toBe(false);
    expect(inBuyBox(bldg('1', { grossSf: null }), DEFAULT_BUILDING_BUYBOX)).toBe(false);
  });
  it('the 12 signals with the spec points', () => {
    expect(SIGNALS).toHaveLength(12);
    expect(Object.values(DEFAULT_SIGNAL_POINTS).reduce((s, n) => s + n, 0)).toBe(100);
  });
});

describe('scoreTargets', () => {
  it('fires each signal on its threshold', () => {
    const r = scoreTargets(
      input({
        buildings: [
          bldg('1000000001'),
          bldg('1000000002'),
          bldg('1000000003'),
          bldg('1000000004', { yearBuilt: 1925, zoning: 'C5-3', lotType: '3', bldgFront: 60, floors: 20 }),
          bldg('1000000005', { builtFar: 7, commFar: 10 }),
        ],
        loans: [
          loan('1000000001', { maturity: '2028-06-01', specialServicingDate: '2026-05-01' }, { noi: 5_000_000, dscr: 1.1, tenants: [{ name: 'T', sf: 50_000, leaseEnd: '2027-12-31' }, { name: 'S', sf: 5_000, leaseEnd: '2026-12-31' }] }),
          loan('1000000002', { maturity: '2029-06-01', paymentStatus: '3', paymentStatusLabel: '90+ days' }, { noi: 9_000_000, dscr: 2.0 }),
        ],
        reports: [
          { bbl: '1000000002', year: 2023, occupancy: 60, reportedGfa: null, largestUse: null, energyStar: null, siteEui: null, emissions: null },
          { bbl: '1000000002', year: 2024, occupancy: 75, reportedGfa: null, largestUse: null, energyStar: null, siteEui: null, emissions: null },
          { bbl: '1000000003', year: 2024, occupancy: 76, reportedGfa: null, largestUse: null, energyStar: null, siteEui: null, emissions: null },
        ],
        documents: [
          doc('1000000003', 'd1', 'mortgage', '2017-03-01', 30_000_000),
          doc('1000000003', 'd2', 'assignment', '2026-03-01', null),
          doc('1000000002', 'd3', 'mortgage', '2018-03-01', 30_000_000),
          doc('1000000002', 'd4', 'mortgage', '2021-03-01', 1_000_000),
          doc('1000000002', 'd5', 'assignment', '2025-11-01', null),
        ],
        liens: [
          { bbl: '1000000003', month: '2026-04', cycle: 'A', buildingClass: null, waterOnly: false },
          { bbl: '1000000002', month: '2025-04', cycle: 'A', buildingClass: null, waterOnly: false },
          { bbl: '1000000001', month: '2026-04', cycle: 'A', buildingClass: null, waterOnly: true },
          { bbl: '1000000009', month: '2025-10', cycle: 'A', buildingClass: null, waterOnly: false },
        ],
        charges: [{ bbl: '1000000004', pastDue: 50_000, extractDate: '2026-11-01', paymentPlan: true }],
        storefronts: [
          { bbl: '1000000004', year: 2025, storefronts: 3, vacant: 1, activities: [], soonestLeaseExpiration: null },
          { bbl: '1000000005', year: 2024, storefronts: 3, vacant: 2, activities: [], soonestLeaseExpiration: null },
        ],
        facades: [
          { bbl: '1000000005', cycle: '9', filed: '2024-01-01', status: 'UNSAFE' },
          { bbl: '1000000004', cycle: '9', filed: '2024-01-01', status: 'SWARMP' },
        ],
      }),
    );
    // 1: due in 18 months, special servicing + DSCR 1.1, refi gap (100M vs ~50M on 5M NOI), largest tenant ends 2027-12
    expect(keys(r, '1000000001')).toEqual(['loanDue', 'refinanceGap', 'tenantRollover', 'weakCoverage']);
    // 2: not current, occupancy 75% latest year, no older-mortgage (one since 2019), assignment 13 months ago doesn't fire
    expect(keys(r, '1000000002')).toEqual(['lowOccupancy', 'refinanceGap', 'weakCoverage']);
    // 3: older large mortgage, assignment in 12 months, on latest lien list; 76% occupancy doesn't fire
    expect(keys(r, '1000000003')).toEqual(['cityCharges', 'loanAssigned', 'olderMortgage']);
    // 4: conversion fit (eligible, score ≥ 70), $50k past due, vacant storefront in latest year
    expect(keys(r, '1000000004')).toEqual(['cityCharges', 'conversionFit', 'vacantStorefronts']);
    // 5: unsafe facade, unused FAR; its vacant storefront is from an older year
    expect(keys(r, '1000000005')).toEqual(['unsafeFacade', 'unusedFar']);

    const one = r.ranked.find((x) => x.bbl === '1000000001')!;
    expect(one.score).toBe(15 + 15 + 10 + 7);
    expect(r.ranked[0].bbl).toBe('1000000001');
    for (const row of r.ranked) for (const s of row.signals) {
      expect(s.threshold).toBeTruthy();
      expect(s.source).toBeTruthy();
      expect(s.refs.length).toBeGreaterThan(0);
      expect(s.detail.toLowerCase()).not.toContain('distress');
    }
    expect(r.funnel).toEqual({ total: 5, inBox: 5, withSignal: 5, top: 5 });
    expect(r.skipped).toEqual([]);
  });

  it('caps the score at 100 with heavy weights', () => {
    const w = { ...DEFAULT_SIGNAL_POINTS, unusedFar: 500 };
    const r = scoreTargets(input({ buildings: [bldg('1000000005', { builtFar: 5 })] }), DEFAULT_BUILDING_BUYBOX, w);
    expect(r.ranked[0].score).toBe(100);
  });

  it('leaves out signals whose source did not load, and says which', () => {
    const r = scoreTargets(
      input({
        buildings: [bldg('1000000001', { builtFar: 5 })],
        loans: [loan('1000000001', { maturity: '2027-01-01' })],
        loaded: new Set<RecordSourceId>(['pluto', 'charges']),
      }),
    );
    expect(keys(r, '1000000001')).toEqual(['unusedFar']);
    const skipped = r.skipped.map((s) => s.key);
    expect(skipped).toContain('loanDue');
    expect(skipped).toContain('lowOccupancy');
    expect(skipped).not.toContain('cityCharges'); // charges loaded, liens not: runs on what loaded
    expect(r.skipped.find((s) => s.key === 'refinanceGap')!.source).toContain('SEC');
  });

  it('skips the refinance gap without rates', () => {
    const r = scoreTargets(input({ rates: null, buildings: [bldg('1000000001')] }));
    expect(r.skipped.map((s) => s.key)).toEqual(['refinanceGap']);
  });

  it('funnel counts buildings outside the box and without signals', () => {
    const r = scoreTargets(input({ buildings: [bldg('1000000001'), bldg('1000000002', { assetClass: 'industrial', builtFar: 1 })] }));
    expect(r.funnel).toEqual({ total: 2, inBox: 1, withSignal: 0, top: 0 });
  });

  it('uses a provided conversion map', () => {
    const conversion = new Map([['1000000001', { eligible: true, score: 70 }]]);
    const r = scoreTargets(input({ buildings: [bldg('1000000001')], conversion }));
    expect(keys(r, '1000000001')).toEqual(['conversionFit']);
  });
});
