import { describe, expect, it } from 'vitest';
import { median, nearbyComps } from '../shared/comps';
import type { Building, RecordedSale } from '../shared/records/types';

// One degree of latitude is about 69 miles.
const MILE = 1 / 69;
const B = (bbl: string, dLat: number, over: Partial<Building> = {}): Building =>
  ({ bbl, address: `${bbl} TEST STREET`, lat: 40.75 + dLat, lng: -73.98, assetClass: 'office', grossSf: 200_000, ...over }) as Building;
const S = (bbl: string, date: string, price: number, over: Partial<RecordedSale> = {}): RecordedSale => ({
  bbl,
  address: `${bbl} TEST STREET`,
  price,
  date,
  grossSf: 100_000,
  buildingClass: 'O4',
  source: 'annualized_sales',
  acrisMatch: null,
  ...over,
});
const NOW = '2026-12-08';

describe('nearbyComps', () => {
  const subject = B('1000000001', 0);
  const lots = [
    subject,
    B('1000000002', 0.2 * MILE),
    B('1000000003', 0.3 * MILE),
    B('1000000004', 0.4 * MILE),
    B('1000000005', 0.8 * MILE),
    B('1000000006', 0.1 * MILE, { assetClass: 'multifamily' }),
    B('1000000007', 1.5 * MILE),
  ];
  const byBbl = new Map(lots.map((b) => [b.bbl, b]));

  it('keeps same-class sales within half a mile, in the last 3 years, $1M+, newest first', () => {
    const sales = [
      S('1000000002', '2025-06-01', 50_000_000),
      S('1000000003', '2024-01-15', 80_000_000),
      S('1000000004', '2026-03-01', 30_000_000),
      S('1000000005', '2025-01-01', 40_000_000), // 0.8 mi: not needed, 3 within 0.5
      S('1000000006', '2025-01-01', 40_000_000), // other class
      S('1000000002', '2022-01-01', 40_000_000), // older than 3 years
      S('1000000003', '2025-01-01', 900_000), // under $1M
      S('1000000001', '2025-01-01', 90_000_000), // the subject itself
    ];
    const r = nearbyComps(subject, sales, byBbl, NOW);
    expect(r.radiusMiles).toBe(0.5);
    expect(r.comps.map((c) => c.bbl)).toEqual(['1000000004', '1000000002', '1000000003']);
    expect(r.count).toBe(3);
    expect(r.medianPpsf).toBe(500);
    expect(r.comps[0].ppsf).toBe(300);
  });

  it('widens to 1 mile when fewer than 3 qualify, never past it', () => {
    const sales = [S('1000000002', '2025-06-01', 50_000_000), S('1000000005', '2025-01-01', 40_000_000), S('1000000007', '2025-01-01', 40_000_000)];
    const r = nearbyComps(subject, sales, byBbl, NOW);
    expect(r.radiusMiles).toBe(1);
    expect(r.comps.map((c) => c.bbl)).toEqual(['1000000002', '1000000005']);
  });

  it('needs gross SF (the sale or the city record), and falls back to the city record', () => {
    const noSf = new Map(byBbl);
    noSf.set('1000000003', { ...byBbl.get('1000000003')!, grossSf: null });
    const sales = [S('1000000002', '2025-06-01', 50_000_000, { grossSf: null }), S('1000000003', '2025-06-01', 50_000_000, { grossSf: null })];
    const r = nearbyComps(subject, sales, noSf, NOW);
    expect(r.comps).toHaveLength(1);
    expect(r.comps[0]).toMatchObject({ bbl: '1000000002', grossSf: 200_000, sfSource: 'city record' });
  });

  it("leaves out transfers marked not arm's length and says so", () => {
    const sales = [S('1000000002', '2025-06-01', 50_000_000), { ...S('1000000003', '2025-06-01', 50_000_000), armsLength: false } as RecordedSale];
    const r = nearbyComps(subject, sales, byBbl, NOW);
    expect(r.excludedNotArmsLength).toBe(1);
    expect(r.armsLengthNote).toMatch(/1 transfer marked not arm's length left out/);
    expect(r.comps.map((c) => c.bbl)).toEqual(['1000000002']);
  });

  it('caps the list at 10 and reports an honest empty result', () => {
    const many = Array.from({ length: 14 }, (_, i) => S('1000000002', `2025-0${(i % 9) + 1}-1${i % 10}`, 10_000_000 + i));
    expect(nearbyComps(subject, many, byBbl, NOW).comps).toHaveLength(10);
    const none = nearbyComps(subject, [], byBbl, NOW);
    expect(none).toMatchObject({ comps: [], count: 0, medianPpsf: null, radiusMiles: 1 });
  });

  it('median', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});
