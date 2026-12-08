import { describe, expect, it } from 'vitest';
import { buildAddressIndex, matchAddress, normalizeAddress, normalizeBbl, parseBbl, searchBuildings } from '../shared/addressMatch.js';

// Synthetic index in the city's style. BBLs are made up.
const CITY = [
  { bbl: '1000000001', address: '529 5 AVENUE' },
  { bbl: '1000000002', address: '350 5 AVENUE' },
  { bbl: '1000000003', address: '200 PARK AVENUE' },
  { bbl: '1000000004', address: '30 ROCKEFELLER PLAZA' },
  { bbl: '1000000005', address: '250 WEST 57 STREET' },
  { bbl: '1000000006', address: '830 3 AVENUE' },
  { bbl: '1000000007', address: '1330 AVENUE OF THE AMERICAS' },
  { bbl: '1000000008', address: '261 CANAL STREET' },
  { bbl: '1000000009', address: '1-11 WEST 34 STREET' },
  { bbl: '1000000010', address: '100 6 AVENUE' },
  { bbl: '1000000011', address: '10 ST MARKS PLACE' },
  { bbl: '1000000012', address: '225 PARK AVENUE SOUTH' },
  { bbl: '1000000013', address: '1 PENN PLAZA' },
  { bbl: '1000000014', address: '500 WEST 125 STREET' },
];
const idx = buildAddressIndex(CITY);
const hit = (q: string) => matchAddress(idx, q)?.bbl ?? null;

describe('normalizeAddress', () => {
  it('canonicalizes typed forms to the city style', () => {
    expect(normalizeAddress('529 Fifth Avenue')).toBe('529 5 AVENUE');
    expect(normalizeAddress('529 5th Ave.')).toBe('529 5 AVENUE');
    expect(normalizeAddress('250 W. 57th St., Suite 1200, New York, NY 10107')).toBe('250 WEST 57 STREET');
    expect(normalizeAddress('250 West Fifty-Seventh Street')).toBe('250 WEST 57 STREET');
    expect(normalizeAddress('1330 Avenue of the Americas')).toBe('1330 6 AVENUE');
    expect(normalizeAddress('1330 Sixth Ave')).toBe('1330 6 AVENUE');
    expect(normalizeAddress('1330 6 AVENUE')).toBe('1330 6 AVENUE');
    expect(normalizeAddress('500 W One Hundred Twenty-Fifth St')).toBe('500 WEST 125 STREET');
    expect(normalizeAddress('10 St. Marks Pl')).toBe('10 ST MARKS PLACE');
    expect(normalizeAddress('225 Park Ave S')).toBe('225 PARK AVENUE SOUTH');
    expect(normalizeAddress('One Penn Plaza')).toBe('1 PENN PLAZA');
    expect(normalizeAddress('200 Park Avenue Floor 12 New York NY 10166')).toBe('200 PARK AVENUE');
    expect(normalizeAddress('1-11 W 34th St')).toBe('1-11 WEST 34 STREET');
    expect(normalizeAddress('')).toBe('');
  });
});

describe('matchAddress', () => {
  it('resolves the well-known addresses from the spec', () => {
    expect(hit('350 Fifth Avenue')).toBe('1000000002');
    expect(hit('200 Park Avenue')).toBe('1000000003');
    expect(hit('30 Rockefeller Plaza')).toBe('1000000004');
    expect(hit('30 Rockefeller Center')).toBe('1000000004');
    expect(hit('529 Fifth Avenue')).toBe('1000000001');
    expect(hit('250 West 57th Street')).toBe('1000000005');
    expect(hit('830 Third Avenue')).toBe('1000000006');
    expect(hit('1330 Avenue of the Americas')).toBe('1000000007');
    expect(hit('1330 6th Ave')).toBe('1000000007');
    expect(hit('261 Canal St, New York, NY 10013')).toBe('1000000008');
  });
  it('scores exact matches 1', () => {
    expect(matchAddress(idx, '529 5 AVENUE')).toEqual({ bbl: '1000000001', score: 1 });
  });
  it('matches any number inside a recorded range', () => {
    const m = matchAddress(idx, '7 West 34th Street');
    expect(m?.bbl).toBe('1000000009');
    expect(m!.score).toBeCloseTo(0.9);
  });
  it('treats Sixth Avenue and Avenue of the Americas as one street', () => {
    expect(hit('100 Avenue of the Americas')).toBe('1000000010');
  });
  it('finds a street typed without its type word', () => {
    const m = matchAddress(idx, '529 Fifth');
    expect(m?.bbl).toBe('1000000001');
    expect(m!.score).toBeLessThan(1);
  });
  it('allows a nearby same-side number with a lower score', () => {
    const m = matchAddress(idx, '527 Fifth Ave');
    expect(m?.bbl).toBe('1000000001');
    expect(m!.score).toBeLessThan(0.8);
    expect(hit('528 Fifth Ave')).toBeNull(); // other side of the street
  });
  it('returns null when nothing fits', () => {
    expect(hit('999 Nowhere Street')).toBeNull();
    expect(hit('Fifth Avenue')).toBeNull();
  });
});

describe('searchBuildings', () => {
  it('prefix-matches the normalized address first', () => {
    const r = searchBuildings(idx, '529 fifth', 5);
    expect(r[0].bbl).toBe('1000000001');
  });
  it('contains-matches', () => {
    const r = searchBuildings(idx, 'canal', 5);
    expect(r.map((x) => x.bbl)).toContain('1000000008');
  });
  it('matches a BBL prefix', () => {
    expect(searchBuildings(idx, '1000000003', 5)[0].bbl).toBe('1000000003');
  });
  it('respects the limit', () => {
    expect(searchBuildings(idx, 'avenue', 2)).toHaveLength(2);
  });
});

describe('BBL', () => {
  it('normalizes borough, block and lot', () => {
    expect(normalizeBbl(1, 1234, 56)).toBe('1012340056');
    expect(normalizeBbl('MN', '00835', '0041')).toBe('1008350041');
    expect(normalizeBbl(6, 1, 1)).toBeNull();
    expect(normalizeBbl(1, 0, 1)).toBeNull();
  });
  it('parses common forms', () => {
    expect(parseBbl('1012340056')).toEqual({ borough: 1, block: 1234, lot: 56, bbl: '1012340056' });
    expect(parseBbl('1-01234-0056')?.bbl).toBe('1012340056');
    expect(parseBbl('1/1234/56')?.bbl).toBe('1012340056');
    expect(parseBbl('abc')).toBeNull();
  });
});
