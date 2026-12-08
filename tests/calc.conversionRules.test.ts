import { describe, expect, it } from 'vitest';
import {
  ALL_RULES,
  cityOfYesChecks,
  m467Benefit,
  m467Eligibility,
  m467Tier,
  mdlFarFlag,
  south96,
  zoningPermitsResidential,
  type M467Input,
} from '../shared/conversionRules.js';

describe('rules file', () => {
  it('every rule has an id, text, an official source link and the as-of date', () => {
    expect(ALL_RULES.length).toBeGreaterThan(10);
    for (const r of ALL_RULES) {
      expect(r.id).toBeTruthy();
      expect(r.text.length).toBeGreaterThan(10);
      expect(r.sourceUrl).toMatch(/^https:\/\/(www\.)?(nyc\.gov|nysenate\.gov)\//);
      expect(r.asOf).toBe('2026-12-07');
    }
  });
});

describe('zoning', () => {
  it.each([
    ['R8', true],
    ['C6-4', true],
    ['C5-2A', true],
    ['C1-9', true],
    ['M1-6/R10', true],
    ['M1-5/R7X', true],
    ['M1-6', false],
    ['M2-4', false],
    ['C7', false],
    ['C8-4', false],
    ['', null],
    [null, null],
  ])('%s → %s', (z, want) => expect(zoningPermitsResidential(z as string | null)).toBe(want));
});

describe('City of Yes checks', () => {
  it('passes an older commercial building in a residential-permitting district', () => {
    const c = cityOfYesChecks({ yearBuilt: 1925, resSf: 0, grossSf: 200_000, zoning: 'C5-3' });
    expect(c.every((x) => x.pass === true)).toBe(true);
  });
  it('fails in plain words', () => {
    const c = cityOfYesChecks({ yearBuilt: 2001, resSf: 50_000, grossSf: 200_000, zoning: 'M1-6' });
    expect(c.map((x) => x.pass)).toEqual([false, false, false]);
    expect(c[0].detail).toBe('Built in 2001, after 1990.');
    expect(c[1].detail).toContain('25%');
  });
  it('1990 passes, 10% residential passes, unknowns are null', () => {
    const c = cityOfYesChecks({ yearBuilt: 1990, resSf: 10_000, grossSf: 100_000, zoning: null });
    expect(c.map((x) => x.pass)).toEqual([true, true, null]);
    expect(cityOfYesChecks({ yearBuilt: 0, resSf: null, grossSf: 0, zoning: 'R10' }).map((x) => x.pass)).toEqual([null, null, true]);
  });
});

describe('MDL 12 FAR flag', () => {
  it('flags 1977 or later above 12 FAR only', () => {
    expect(mdlFarFlag(1977, 12.5)?.flag).toBe(true);
    expect(mdlFarFlag(1976, 15)?.flag).toBe(false);
    expect(mdlFarFlag(1985, 12)?.flag).toBe(false);
    expect(mdlFarFlag(0, 15)).toBeNull();
  });
});

describe('467-m', () => {
  const ok: M467Input = {
    nonResidential: true,
    hotel: false,
    rental: true,
    homes: 100,
    affordableShare: 0.25,
    weightedAvgAmi: 0.8,
    shareAt40: 0.05,
    incomeBands: 3,
    maxBandAmi: 1,
    existingAreaShare: 0.6,
    otherExemption: false,
    constructionStart: '2027-03-01',
    completion: '2030-01-01',
  };
  it('eligible at the limits', () => expect(m467Eligibility(ok)).toEqual({ eligible: true, failed: [] }));
  it('fails each rule', () => {
    const r = m467Eligibility({ ...ok, hotel: true, homes: 5, affordableShare: 0.2, incomeBands: 4, existingAreaShare: 0.4, otherExemption: true, completion: '2040-01-01' });
    expect(r.eligible).toBe(false);
    expect(r.failed.map((f) => f.rule.id)).toEqual(['467m_use', '467m_homes', '467m_affordability', '467m_existing_area', '467m_no_other_exemption', '467m_dates']);
  });
  it('tiers by construction start', () => {
    expect(m467Tier('2022-12-31')).toBeNull();
    expect(m467Tier('2026-06-30')).toMatchObject({ years: 35, closed: true });
    expect(m467Tier('2026-07-01')?.years).toBe(30);
    expect(m467Tier('2028-06-30')?.years).toBe(30);
    expect(m467Tier('2031-06-30')?.years).toBe(25);
    expect(m467Tier('2031-07-01')).toBeNull();
  });
  it('prime schedule: construction at 100% (max 3 years), then 90% stepping down in the last five', () => {
    const b = m467Benefit('2027-01-01', 'prime', 4);
    expect(b.constructionYears).toBe(3);
    expect(b.schedule).toHaveLength(3 + 30);
    expect(b.schedule.slice(0, 3).every((s) => s.pct === 1)).toBe(true);
    expect(b.schedule[3].pct).toBe(0.9);
    expect(b.schedule.slice(-5).map((s) => s.pct)).toEqual([0.8, 0.7, 0.6, 0.5, 0.4]);
    expect(b.schedule[b.schedule.length - 6].pct).toBe(0.9);
  });
  it('elsewhere schedule', () => {
    const b = m467Benefit('2030-01-01', 'elsewhere', 2);
    expect(b.schedule).toHaveLength(2 + 25);
    expect(b.schedule[2].pct).toBe(0.65);
    expect(b.schedule.slice(-5).map((s) => s.pct)).toEqual([0.5, 0.4, 0.3, 0.2, 0.1]);
  });
  it('outside the window: empty schedule', () => {
    expect(m467Benefit('2032-01-01', 'prime', 2).schedule).toEqual([]);
  });
});

describe('south of 96th Street', () => {
  it('Times Square side is south', () => {
    expect(south96(40.758, -73.9855)).toBe('south');
    expect(south96(40.7484, -73.9857)).toBe('south'); // Midtown
    expect(south96(40.7075, -74.0113)).toBe('south'); // Financial District
  });
  it('Harlem is north', () => {
    expect(south96(40.8116, -73.9465)).toBe('north');
  });
  it('near the line is boundary', () => {
    // Midpoint of the line.
    expect(south96(40.7885, -73.95875)).toBe('boundary');
  });
  it('no coordinates → null', () => {
    expect(south96(null, null)).toBeNull();
    expect(south96(0, 0)).toBeNull();
  });
});
