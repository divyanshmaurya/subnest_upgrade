import { describe, expect, it } from 'vitest';
import { runWaterfall, xirr, type WaterfallInput } from '../shared/waterfall.js';

const TIERS = [
  { hurdle: 0.08, lpSplit: 0.8 },
  { hurdle: 0.12, lpSplit: 0.7 },
  { hurdle: 0.18, lpSplit: 0.6 },
];
const base: WaterfallInput = {
  contributions: [{ date: '2025-01-01', lp: 9_000_000, gp: 1_000_000 }],
  periods: [
    { date: '2026-01-01', cash: 500_000 },
    { date: '2027-01-01', cash: 700_000 },
    { date: '2028-01-01', cash: 16_000_000 },
  ],
  prefRate: 0.08,
  tiers: TIERS,
};

describe('xirr', () => {
  it('one year at 10%', () => {
    expect(xirr([{ date: '2025-01-01', amount: -100 }, { date: '2026-01-01', amount: 110 }])).toBeCloseTo(0.1, 9);
  });
});

describe('runWaterfall', () => {
  it('distributes every dollar exactly once', () => {
    const r = runWaterfall(base);
    for (const p of r.periods) {
      expect(p.lp + p.gp).toBeCloseTo(p.cash, 6);
      expect(p.tiers.reduce((s, t) => s + t.lp + t.gp, 0)).toBeCloseTo(p.cash, 6);
    }
    const total = base.periods.reduce((s, p) => s + p.cash, 0);
    expect(r.totals.lp + r.totals.gp).toBeCloseTo(total, 6);
    expect(r.totals.byTier.map((t) => t.tier)).toEqual(['Return of capital', 'Preferred return', 'Tier 1', 'Tier 2', 'Tier 3']);
    expect(r.lpIrr!).toBeGreaterThan(0.18);
  });

  it('with no promote the result is pro rata', () => {
    const r = runWaterfall({ ...base, tiers: [] });
    for (const p of r.periods) expect(p.lp / p.cash).toBeCloseTo(0.9, 10);
    const flat = runWaterfall({ ...base, tiers: [{ hurdle: 0.08, lpSplit: 0.9 }, { hurdle: 0.15, lpSplit: 0.9 }] });
    for (const p of flat.periods) expect(p.lp / p.cash).toBeCloseTo(0.9, 10);
    expect(flat.lpIrr!).toBeCloseTo(flat.gpIrr!, 8);
  });

  it('cash exactly reaching a hurdle gives an LP IRR equal to it (one period)', () => {
    // LP needs 9,000,000 × 1.12 = 10,080,000 a year later. ROC 10,000,000 (LP 9,000,000),
    // pref 800,000 (LP 720,000), then tier 1 at 80%: 360,000 more to the LP = 450,000 of cash.
    const r = runWaterfall({ ...base, periods: [{ date: '2026-01-01', cash: 11_250_000 }] });
    expect(r.periods[0].lp).toBeCloseTo(10_080_000, 4);
    expect(r.lpIrr!).toBeCloseTo(0.12, 6);
    expect(Math.abs(r.lpIrr! - 0.12)).toBeLessThan(1e-6);
  });

  it('cash exactly reaching each hurdle gives that LP IRR (several dated periods)', () => {
    const big = runWaterfall(base);
    const last = big.periods[2];
    const upTo = (names: string[]) => last.tiers.filter((t) => names.includes(t.tier)).reduce((s, t) => s + t.lp + t.gp, 0);
    const cases: [string[], number][] = [
      [['Return of capital', 'Preferred return'], 0.08],
      [['Return of capital', 'Preferred return', 'Pro rata', 'Tier 1'], 0.12],
      [['Return of capital', 'Preferred return', 'Pro rata', 'Tier 1', 'Tier 2'], 0.18],
    ];
    for (const [names, hurdle] of cases) {
      const cash = upTo(names);
      const r = runWaterfall({ ...base, periods: [...base.periods.slice(0, 2), { date: '2028-01-01', cash }] });
      expect(Math.abs(r.lpIrr! - hurdle)).toBeLessThan(1e-6);
    }
  });

  it('first tier hurdle above the pref: pro rata in between', () => {
    const r = runWaterfall({ ...base, tiers: [{ hurdle: 0.1, lpSplit: 0.7 }], periods: [{ date: '2026-01-01', cash: 20_000_000 }] });
    const names = r.periods[0].tiers.map((t) => t.tier);
    expect(names).toEqual(['Return of capital', 'Preferred return', 'Pro rata', 'Tier 1']);
    const pr = r.periods[0].tiers[2];
    expect(pr.lp / (pr.lp + pr.gp)).toBeCloseTo(0.9, 10);
  });

  it('a short period pays capital back first', () => {
    const r = runWaterfall({ ...base, periods: [{ date: '2026-01-01', cash: 1_000_000 }] });
    expect(r.periods[0].tiers).toEqual([{ tier: 'Return of capital', lp: 900_000, gp: 100_000 }]);
  });
});
