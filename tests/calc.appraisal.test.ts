import { describe, expect, it } from 'vitest';
import {
  DEFAULT_APPRAISAL,
  annualNoi,
  appraisalContext,
  appraise,
  blend,
  buildCompPool,
  capRateFor,
  capRateIndex,
  compsAppraisal,
  incomeAppraisal,
  incomeFormula,
  normalizeAssumptions,
  percentile,
  replacementAppraisal,
  type MethodResult,
  type NoiPoint,
} from '../shared/appraisal';
import type { Building, RecordedDocument, RecordedSale, SecLoan, SecLoanProperty } from '../shared/records/types';

const MILE = 1 / 69;
const NOW = '2026-12-14';
const B = (bbl: string, dLat: number, over: Partial<Building> = {}): Building =>
  ({ bbl, address: `${Number(bbl.slice(-3))} TEST STREET`, lat: 40.75 + dLat, lng: -73.98, assetClass: 'office', grossSf: 100_000, assessedTotal: 20_000_000, ...over }) as Building;
const deed = (id: string, bbl: string, date: string, amount: number, over: Partial<RecordedDocument> = {}): RecordedDocument => ({
  id,
  bbl,
  docType: 'DEED',
  docLabel: 'Deed',
  docClass: 'deed',
  documentDate: date,
  recordedOn: date,
  amount,
  party1: ['SELLER EXAMPLE LLC'],
  party2: ['BUYER EXAMPLE LLC'],
  roles: ['Grantor/Seller', 'Grantee/Buyer'],
  goodThrough: '2026-12-01',
  ...over,
});
const sale = (bbl: string, date: string, price: number, over: Partial<RecordedSale> = {}): RecordedSale => ({ bbl, address: bbl, price, date, grossSf: 100_000, buildingClass: 'O4', source: 'annualized_sales', acrisMatch: null, ...over });
const prop = (over: Partial<SecLoanProperty>): SecLoanProperty => ({ name: 'Example Tower', address: '1 TEST STREET', city: 'New York', zip: '10001', typeCode: 'OF', bbl: null, rentableSf: null, occupancy: null, noi: null, dscr: null, valuation: null, valuationDate: null, financialsDate: null, tenants: [], ...over }) as SecLoanProperty;
const loan = (id: string, properties: SecLoanProperty[], over: Partial<SecLoan> = {}): SecLoan => ({ id, trust: 'EXAMPLE TRUST 2020-C1', assetNumber: '1', filingUrl: '', balance: 50_000_000, originalAmount: 50_000_000, rate: 0.05, maturity: '2030-01-01', paymentStatus: null, servicer: null, specialServicingDate: null, periodEnd: '2026-11-01', properties, ...over }) as SecLoan;

describe('percentile', () => {
  it('interpolates and is null for no data', () => {
    expect(percentile([], 0.5)).toBeNull();
    expect(percentile([10, 20, 30, 40], 0.5)).toBe(25);
    expect(percentile([10, 20, 30, 40], 0.25)).toBe(17.5);
  });
});

describe('comp pool', () => {
  const a = B('1000000001', 0);
  const b = B('1000000002', 0.1 * MILE, { grossSf: 50_000 });
  const c = B('1000000003', 0.1 * MILE, { grossSf: 50_000 });
  const byBbl = new Map([a, b, c].map((x) => [x.bbl, x]));

  it('counts a deed over several lots once, with their SF added, and drops a sale already in the deeds', () => {
    const docs = [deed('D1', b.bbl, '2026-06-01', 30_000_000), deed('D1', c.bbl, '2026-06-01', 30_000_000), deed('D2', a.bbl, '2026-05-01', 500_000)];
    const sales = [sale(b.bbl, '2026-06-01', 30_000_000, { acrisMatch: 'D1' }), sale(a.bbl, '2026-02-01', 40_000_000)];
    const pool = buildCompPool(byBbl, docs, sales);
    expect(pool).toHaveLength(2);
    const d1 = pool.find((p) => p.key === 'D1')!;
    expect(d1.sf).toBe(100_000);
    expect(d1.ppsf).toBe(300);
    expect(d1.bbls.sort()).toEqual([b.bbl, c.bbl]);
    expect(pool.find((p) => p.source === 'sale')!.ppsf).toBe(400);
  });

  it('drops a multi-lot deed when a lot is outside the snapshot (its SF is unknown)', () => {
    const docs = [deed('D1', b.bbl, '2026-06-01', 30_000_000), deed('D1', '1009999999', '2026-06-01', 30_000_000)];
    expect(buildCompPool(byBbl, docs, [])).toHaveLength(0);
  });

  it('treats an unmatched annualized sale near a deed of the same lot and price as the same sale', () => {
    const docs = [deed('D1', b.bbl, '2026-06-01', 30_000_000)];
    const pool = buildCompPool(byBbl, docs, [sale(b.bbl, '2026-07-15', 30_100_000)]);
    expect(pool).toHaveLength(1);
  });
});

describe('comparable sales', () => {
  const subject = B('1000000001', 0, { assessedTotal: 20_000_000 });
  const near = Array.from({ length: 12 }, (_, i) => B(`10000001${String(i).padStart(2, '0')}`, (0.05 + i * 0.03) * MILE));
  const far = [
    B('1000000201', 2 * MILE, { assessedTotal: 21_000_000 }), // similar income profile (+5%)
    B('1000000202', 2 * MILE, { assessedTotal: 40_000_000 }), // not similar (+100%)
    B('1000000203', 0.1 * MILE, { assetClass: 'multifamily' }), // other class
  ];
  const all = [subject, ...near, ...far];
  const byBbl = new Map(all.map((x) => [x.bbl, x]));

  it('takes the 10 newest like-kind sales in the neighborhood in the last year', () => {
    const docs = near.map((b, i) => deed(`N${i}`, b.bbl, `2026-${String(12 - i < 1 ? 1 : 12 - i).padStart(2, '0')}-01`, (300 + i * 10) * 100_000));
    const pool = buildCompPool(byBbl, docs, []);
    const r = compsAppraisal(subject, pool, DEFAULT_APPRAISAL, NOW);
    expect(r.comps).toHaveLength(10);
    expect(r.comps.every((c) => c.why === 'neighborhood')).toBe(true);
    expect(r.comps.every((c) => c.date >= '2025-12-14')).toBe(true);
    expect(r.grade).toBe('full');
    expect(r.value).toBe(r.medianPpsf! * 100_000);
    expect(r.low!).toBeLessThan(r.value!);
    expect(r.high!).toBeGreaterThan(r.value!);
  });

  it('adds sales from outside the neighborhood only when their assessed value per SF is within 25%', () => {
    const docs = [
      ...near.slice(0, 3).map((b, i) => deed(`N${i}`, b.bbl, '2026-06-01', 40_000_000)),
      deed('F1', far[0].bbl, '2026-06-01', 50_000_000),
      deed('F2', far[1].bbl, '2026-06-01', 90_000_000),
      deed('F3', far[2].bbl, '2026-06-01', 90_000_000),
      deed('S', subject.bbl, '2026-06-01', 99_000_000),
    ];
    const r = compsAppraisal(subject, buildCompPool(byBbl, docs, []), DEFAULT_APPRAISAL, NOW);
    expect(r.comps.map((c) => c.key).sort()).toEqual(['F1', 'N0', 'N1', 'N2']);
    expect(r.comps.find((c) => c.key === 'F1')!.why).toBe('similar income profile');
    expect(r.grade).toBe('thin');
    expect(r.notes.join(' ')).toMatch(/outside the neighborhood/);
  });

  it('widens the window a year at a time when under 3 sales, and is not graded when still short', () => {
    const two = [deed('O1', near[0].bbl, '2025-03-01', 40_000_000), deed('O2', near[1].bbl, '2024-08-01', 40_000_000), deed('O3', near[2].bbl, '2025-01-01', 40_000_000)];
    const r = compsAppraisal(subject, buildCompPool(byBbl, two, []), DEFAULT_APPRAISAL, NOW);
    expect(r.years).toBe(3);
    expect(r.comps).toHaveLength(3);
    expect(r.value).not.toBeNull();
    const short = compsAppraisal(subject, buildCompPool(byBbl, two.slice(0, 1), []), DEFAULT_APPRAISAL, NOW);
    expect(short.value).toBeNull();
    expect(short.grade).toBe('not graded');
  });

  it('is not graded without gross SF, never zero', () => {
    const r = compsAppraisal(B('1000000009', 0, { grossSf: null }), [], DEFAULT_APPRAISAL, NOW);
    expect(r.value).toBeNull();
    expect(r.summary).toMatch(/gross SF/);
  });
});

describe('income', () => {
  it('annualizes a part-year NOI from its period, or from the coverage ratio', () => {
    const l = loan('L', []);
    expect(annualNoi(prop({ noi: 3_000_000, financialsStart: '2026-01-01', financialsDate: '2026-06-30' }), l)!.amount).toBe(6_000_000);
    expect(annualNoi(prop({ noi: 6_000_000, financialsStart: '2025-01-01', financialsDate: '2025-12-31' }), l)!.how).toBe('full year');
    // Coverage 2.0 × $50M × 5% = $5M a year; $1.25M reported is a quarter.
    const q = annualNoi(prop({ noi: 1_250_000, dscr: 2 }), loan('L', [prop({})]));
    expect(q!.amount).toBe(5_000_000);
    expect(q!.months).toBe(3);
    expect(annualNoi(prop({ noi: 4_000_000, dscr: 2 }), loan('L', [prop({})]))!.how).toBe('as reported');
  });

  it('builds the cap-rate index from SEC NOI ÷ valuation, by class when there are 5, leaving out the implausible', () => {
    const bs = Array.from({ length: 7 }, (_, i) => B(`10000003${String(i).padStart(2, '0')}`, 0));
    const byBbl = new Map(bs.map((b) => [b.bbl, b]));
    const caps = [0.04, 0.045, 0.05, 0.055, 0.06, 0.3, 0.005];
    const loans = bs.map((b, i) => loan(`L${i}`, [prop({ bbl: b.bbl, noi: caps[i] * 100_000_000, valuation: 100_000_000, valuationDate: '2024-01-01' })]));
    const idx = capRateIndex([...loans, loans[0]], byBbl);
    expect(idx.excluded).toBe(2);
    expect(idx.byClass.get('office')!.n).toBe(5);
    expect(capRateFor(idx, 'office', 'mid')!.rate).toBeCloseTo(0.05);
    expect(capRateFor(idx, 'office', 'conservative')!.rate).toBeCloseTo(0.055);
    expect(capRateFor(idx, 'office', 'aggressive')!.rate).toBeCloseTo(0.045);
    expect(capRateFor(idx, 'hotel', 'mid')!.scope).toBe('all');
  });

  it('fits NOI ÷ assessed value by class and measures its error leaving each building out', () => {
    const pts: NoiPoint[] = [0.18, 0.2, 0.2, 0.22, 0.2, 0.19].map((r, i) => ({ bbl: `b${i}`, assetClass: 'office', noi: r * 10_000_000, assessed: 10_000_000, occupancy: i < 3 ? 95 : 60, source: 'sec' }));
    const f = incomeFormula(pts);
    expect(f.byClass.get('office')!.ratio).toBeCloseTo(0.2);
    expect(f.overall.n).toBe(6);
    expect(f.overall.medianError!).toBeGreaterThan(0);
    expect(f.overall.medianError!).toBeLessThan(0.11);
    expect(f.byVacancy.map((r) => r.label)).toEqual(['Occupancy 90% or more', 'Occupancy under 75%']);
  });

  it('values the building from the best NOI, and widens an estimate by the measured error', () => {
    const b = B('1000000001', 0, { assessedTotal: 10_000_000 });
    const idx = capRateIndex(
      Array.from({ length: 5 }, (_, i) => loan(`L${i}`, [prop({ bbl: `10000004${i}0`, noi: 5_000_000, valuation: 100_000_000 })])),
      new Map(Array.from({ length: 5 }, (_, i) => [`10000004${i}0`, B(`10000004${i}0`, 0)])),
    );
    const f = incomeFormula([0.2, 0.2, 0.2, 0.2, 0.2, 0.3].map((r, i) => ({ bbl: `b${i}`, assetClass: 'office', noi: r * 1e7, assessed: 1e7, occupancy: null, source: 'sec' })));
    const reported = incomeAppraisal(b, { amount: 6_000_000, source: 'sec', asOf: '2026-06-30', label: 'Reported' }, f, idx, DEFAULT_APPRAISAL);
    expect(reported.value).toBeCloseTo(120_000_000);
    expect(reported.grade).toBe('partial');
    const est = incomeAppraisal(b, null, f, idx, DEFAULT_APPRAISAL);
    expect(est.noi!.source).toBe('estimate');
    expect(est.noi!.amount).toBeCloseTo(2_000_000);
    expect(est.grade).toBe('estimate');
    expect(est.value).toBeCloseTo(40_000_000);
    const none = incomeAppraisal(B('1000000002', 0, { assessedTotal: null }), null, f, idx, DEFAULT_APPRAISAL);
    expect(none.value).toBeNull();
    expect(none.grade).toBe('not graded');
  });
});

describe('replacement cost', () => {
  const r = DEFAULT_APPRAISAL.replacement;
  it('adds each part at its cost less wear, plus land at allowed FAR including unused air rights', () => {
    const b = B('1000000001', 0, { grossSf: 100_000, officeSf: 80_000, retailSf: 10_000, resSf: 0, yearBuilt: 1996, yearAltered: null, lotArea: 10_000, builtFar: 10, commFar: 15, residFar: 10, facilFar: 0 });
    const v = replacementAppraisal(b, r, 2026);
    // Office 80k × 650 + retail 10k × 550 + other 10k × 450 = 62M new; 30 of 60 years worn.
    expect(v.remaining).toBe(0.5);
    expect(v.land).toBe(10_000 * 15 * 300);
    expect(v.airRightsSf).toBe(50_000);
    expect(v.value).toBe(62_000_000 * 0.5 + 45_000_000);
    expect(v.grade).toBe('assumption');
  });
  it('never wears a building below the floor, uses the mid-point year when altered, and needs a year built', () => {
    const old = replacementAppraisal(B('1000000001', 0, { yearBuilt: 1900, lotArea: 5000, builtFar: 5 }), r, 2026);
    expect(old.remaining).toBe(0.3);
    const alt = replacementAppraisal(B('1000000001', 0, { yearBuilt: 1970, yearAltered: 2010, lotArea: 5000, builtFar: 5 }), r, 2026);
    expect(alt.remaining).toBeCloseTo(1 - 36 / 60);
    expect(replacementAppraisal(B('1000000001', 0, { yearBuilt: null, lotArea: 5000 }), r, 2026).grade).toBe('not graded');
  });
});

describe('blend', () => {
  const m = (method: 'comps' | 'income' | 'replacement', value: number | null): MethodResult => ({ method, value, low: value && value * 0.9, high: value && value * 1.1, grade: value ? 'full' : 'not graded', summary: '', inputs: [], notes: [] });
  it('weights the graded methods and rescales when one is missing', () => {
    expect(blend([m('comps', 100), m('income', 200), m('replacement', 50)], DEFAULT_APPRAISAL.weights).value).toBeCloseTo(130);
    const two = blend([m('comps', 100), m('income', null), m('replacement', 50)], DEFAULT_APPRAISAL.weights);
    expect(two.weights).toEqual({ comps: 2 / 3, replacement: 1 / 3 });
    expect(two.value).toBeCloseTo(250 / 3);
    expect(blend([m('comps', null)], DEFAULT_APPRAISAL.weights).value).toBeNull();
  });
});

describe('the whole appraisal', () => {
  it('runs on a small market and keeps a firm setup ahead of SEC figures', () => {
    const bs = Array.from({ length: 8 }, (_, i) => B(`10000005${String(i).padStart(2, '0')}`, i * 0.02 * MILE, { yearBuilt: 1980, lotArea: 10_000, builtFar: 10, commFar: 10 }));
    const byBbl = new Map(bs.map((b) => [b.bbl, b]));
    const docs = bs.slice(1).map((b, i) => deed(`D${i}`, b.bbl, '2026-05-01', 40_000_000 + i * 1_000_000));
    const loans = bs.slice(1, 7).map((b, i) => loan(`L${i}`, [prop({ bbl: b.bbl, noi: 2_000_000, valuation: 40_000_000 })]));
    const ctx = appraisalContext({ buildings: bs, byBbl, documents: docs, sales: [], loans, now: NOW, setups: [{ id: 'x', bbl: bs[0].bbl, address: '', year: 2025, revenue: 5_000_000, expenses: 2_000_000, occupancy: 90, note: '' }] });
    const a = appraise(bs[0], ctx);
    expect(a.income.noi).toMatchObject({ source: 'firm', amount: 3_000_000 });
    expect(a.comps.value).not.toBeNull();
    expect(a.value).not.toBeNull();
    expect(Object.values(a.weights).reduce((s, w) => s + w!, 0)).toBeCloseTo(1);
    expect(appraise(bs[1], ctx).reported).toEqual({ amount: 40_000_000, date: null });
  });

  it('reads stored assumptions back safely', () => {
    expect(normalizeAssumptions(null)).toEqual(DEFAULT_APPRAISAL);
    const n = normalizeAssumptions({ compsTarget: 1000, capView: 'conservative', replacement: { officePsf: -5, landPerBuildableSf: 500 } });
    expect(n.compsTarget).toBe(DEFAULT_APPRAISAL.compsTarget);
    expect(n.capView).toBe('conservative');
    expect(n.replacement.officePsf).toBe(650);
    expect(n.replacement.landPerBuildableSf).toBe(500);
  });
});
