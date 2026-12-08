import { describe, expect, it } from 'vitest';
import { DEFAULT_CONVERSION_WEIGHTS, screenConversion } from '../shared/conversionScreen.js';
import type { Building } from '../shared/records/types.js';

function bldg(p: Partial<Building> = {}): Building {
  return {
    bbl: '1000000001', address: '1 TEST STREET', zip: null, lat: 40.75, lng: -73.99,
    assetClass: 'office', subtype: null, bldgClass: 'O4', landUse: '05', submarket: null,
    zoning: 'C5-3', overlay: null, specialDistrict: null, owner: null, lotArea: 10_000,
    grossSf: 200_000, comSf: 200_000, officeSf: 190_000, retailSf: 10_000, resSf: 0,
    floors: 20, unitsRes: 0, unitsTotal: 1, lotFront: 100, lotDepth: 100, bldgFront: 60, bldgDepth: 100,
    lotType: '3', yearBuilt: 1928, yearAltered: null, historicDistrict: null, landmark: null,
    builtFar: 20, residFar: 10, commFar: 15, facilFar: 15, assessedTotal: null, exemptTotal: null, condoNo: null,
    ...p,
  };
}

describe('screenConversion', () => {
  it('scores a strong candidate at 100', () => {
    const s = screenConversion(bldg({ grossSf: 200_000, floors: 20 }));
    expect(s.eligible).toBe(true);
    expect(s.failed).toEqual([]);
    expect(s.factors.map((f) => f.key)).toEqual(['typicalFloor', 'windows', 'lightAir', 'scale', 'approvals']);
    // 10,000 SF floors, 30 ft to windows, corner, 200k SF, no landmark
    expect(s.score).toBe(100);
    expect(s.south96).toBe('south');
  });
  it('tapers typical floor and window distance', () => {
    const s = screenConversion(bldg({ grossSf: 235_000, floors: 10, bldgFront: 100, bldgDepth: 200 }));
    const f = (k: string) => s.factors.find((x) => x.key === k)!;
    expect(f('typicalFloor').points).toBe(15); // 23,500 SF: halfway between 12,000 and 35,000
    expect(f('typicalFloor').field).toBe('bldgarea ÷ numfloors');
    expect(f('windows').points).toBe(15); // 50 ft: halfway between 35 and 65
    expect(s.score).toBe(70);
  });
  it('light and air by PLUTO lot type', () => {
    const pts = (lotType: string | null) => screenConversion(bldg({ lotType })).factors.find((x) => x.key === 'lightAir')!.points;
    expect(pts('3')).toBe(15);
    expect(pts('4')).toBe(15);
    expect(pts('7')).toBe(15);
    expect(pts('5')).toBe(6);
    expect(pts('1')).toBe(3);
    expect(pts(null)).toBe(3);
  });
  it('scale tapers outside 60k to 400k', () => {
    const pts = (grossSf: number) => screenConversion(bldg({ grossSf, floors: Math.max(1, Math.round(grossSf / 10_000)) })).factors.find((x) => x.key === 'scale')!.points;
    expect(pts(60_000)).toBe(15);
    expect(pts(400_000)).toBe(15);
    expect(pts(30_000)).toBe(7.5);
    expect(pts(700_000)).toBe(7.5);
  });
  it('approvals: landmark 0, historic district 4, neither 10', () => {
    const pts = (p: Partial<Building>) => screenConversion(bldg(p)).factors.find((x) => x.key === 'approvals')!.points;
    expect(pts({})).toBe(10);
    expect(pts({ historicDistrict: 'Ladies Mile' })).toBe(4);
    expect(pts({ landmark: 'INDIVIDUAL LANDMARK', historicDistrict: 'X' })).toBe(0);
  });
  it('missing dimensions get half points and a flag; zero means unknown', () => {
    const s = screenConversion(bldg({ bldgFront: 0, bldgDepth: null, floors: 0 }));
    expect(s.factors.find((x) => x.key === 'windows')!.points).toBe(15);
    expect(s.factors.find((x) => x.key === 'typicalFloor')!.points).toBe(15);
    expect(s.flags.some((f) => f.includes('Distance to windows'))).toBe(true);
    expect(s.unknowns).toContain('Floor count is unknown.');
  });
  it('fails eligibility in plain words', () => {
    const s = screenConversion(bldg({ yearBuilt: 1999, zoning: 'M1-6' }));
    expect(s.eligible).toBe(false);
    expect(s.failed).toEqual(['Built in 1999, after 1990.', 'Zoning M1-6 does not permit residential use.']);
  });
  it('unknown year is not eligible but is not a failure', () => {
    const s = screenConversion(bldg({ yearBuilt: 0 }));
    expect(s.eligible).toBe(false);
    expect(s.failed).toEqual([]);
    expect(s.unknowns).toContain('Year built is unknown.');
  });
  it('flags MDL 12 FAR and hotels', () => {
    const s = screenConversion(bldg({ yearBuilt: 1980, builtFar: 14, assetClass: 'hotel' }));
    expect(s.flags.some((f) => f.includes('Multiple Dwelling Law'))).toBe(true);
    expect(s.flags.some((f) => f.includes('Hotels'))).toBe(true);
  });
  it('uses custom weights and scales to 100', () => {
    const w = { ...DEFAULT_CONVERSION_WEIGHTS, approvals: 0 };
    const s = screenConversion(bldg({ landmark: 'L' }), w);
    expect(s.score).toBe(100);
    expect(screenConversion(bldg({ landmark: 'L' })).score).toBe(90);
  });
  it('north of 96th Street', () => {
    expect(screenConversion(bldg({ lat: 40.81, lng: -73.95 })).south96).toBe('north');
  });
});
