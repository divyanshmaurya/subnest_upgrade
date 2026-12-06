import { describe, expect, it } from 'vitest';
import {
  annualDebtService,
  capRate,
  capSensitivity,
  computeDealMetrics,
  crossChecks,
  expirationsByYear,
  financing,
  occupancyFromRentRoll,
  pricePerSf,
  reviewFlags,
  rollover,
  tenantConcentration,
  walt,
} from '../shared/deal.js';
import type { MemoExtraction, RentRollRow } from '../shared/types.js';
import { SAMPLE_EXTRACTION } from '../src/data/sampleExtraction.js';
import { SAMPLE_MEMO_TEXT } from '../src/data/sampleMemo.js';

function row(p: Partial<RentRollRow> & { id: string }): RentRollRow {
  return {
    suite: p.id,
    floor: '1',
    tenant: 'Tenant ' + p.id,
    vacant: false,
    sf: 1000,
    rentPsf: 50,
    leaseStart: '2020-01-01',
    leaseEnd: '2030-01-01',
    quote: '',
    confidence: 'high',
    ...p,
  };
}

const clone = (e: MemoExtraction): MemoExtraction => JSON.parse(JSON.stringify(e));
const FIN = { ltv: 0.6, rate: 0.0625, amortYears: 30 };

describe('cap rate and price per SF', () => {
  it('computes going-in cap rate as NOI / price', () => {
    expect(capRate(7_589_750, 118_000_000)).toBeCloseTo(0.06432, 5);
    expect(capRate(1_000_000, 0)).toBeNull();
    expect(capRate(null, 100)).toBeNull();
  });

  it('computes price per SF', () => {
    expect(pricePerSf(118_000_000, 310_000)).toBeCloseTo(380.645, 3);
    expect(pricePerSf(1, 0)).toBeNull();
  });

  it('builds a ±10% price sensitivity', () => {
    const s = capSensitivity(100, 7, 10);
    expect(s.map((r) => r.price)).toEqual([90, 100, 110.00000000000001]);
    expect(s[0].capRate).toBeCloseTo(7 / 90, 10);
    expect(s[2].capRate).toBeCloseTo(7 / 110, 10);
  });
});

describe('weighted average lease term', () => {
  const asOf = '2026-01-01';
  const rows = [
    row({ id: 'a', sf: 1000, rentPsf: 10, leaseEnd: '2028-01-01' }), // ~2 yrs, rent 10,000
    row({ id: 'b', sf: 3000, rentPsf: 50, leaseEnd: '2036-01-01' }), // ~10 yrs, rent 150,000
    row({ id: 'v', vacant: true, tenant: 'Vacant', sf: 5000, rentPsf: null, leaseEnd: null }),
  ];

  it('weights by square feet and ignores vacant rows', () => {
    // (2*1000 + 10*3000) / 4000 = 8 (approximately, using 365.25-day years)
    expect(walt(rows, asOf, 'sf')).toBeCloseTo(8, 1);
  });

  it('weights by annual rent', () => {
    // (2*10,000 + 10*150,000) / 160,000 = 9.5
    expect(walt(rows, asOf, 'rent')).toBeCloseTo(9.5, 1);
  });

  it('counts expired leases as zero remaining term', () => {
    const r = [row({ id: 'x', leaseEnd: '2025-06-30' }), row({ id: 'y', leaseEnd: '2027-01-01' })];
    expect(walt(r, asOf, 'sf')).toBeCloseTo(0.5, 1);
  });

  it('returns null with no leased rows', () => {
    expect(walt([rows[2]], asOf, 'sf')).toBeNull();
  });
});

describe('rollover', () => {
  it('sums rent of leases ending within 24 months, including the boundary', () => {
    const rows = [
      row({ id: 'a', sf: 1000, rentPsf: 100, leaseEnd: '2027-06-30' }), // inside
      row({ id: 'b', sf: 1000, rentPsf: 100, leaseEnd: '2028-01-01' }), // exactly at horizon
      row({ id: 'c', sf: 2000, rentPsf: 100, leaseEnd: '2028-01-02' }), // just outside
    ];
    const r = rollover(rows, '2026-01-01', 24);
    expect(r.horizon).toBe('2028-01-01');
    expect(r.rent).toBe(200_000);
    expect(r.rentShare).toBeCloseTo(0.5, 10);
    expect(r.rows.map((x) => x.id)).toEqual(['a', 'b']);
  });

  it('on the sample memo, 5 leases and 34.5% of rent roll within 24 months', () => {
    const r = rollover(SAMPLE_EXTRACTION.rentRoll, '2026-12-01', 24);
    expect(r.rows.map((x) => x.tenant).sort()).toEqual(
      ['Lisle & Mabry LLP', 'Northvane Architects PC', 'Ostwyn Structural Engineers', 'Quarrystone Apparel Inc.', 'Saltreed Health Advisors'].sort(),
    );
    expect(r.rent).toBe(6_738_250);
    expect(r.rentShare).toBeCloseTo(6_738_250 / 19_514_750, 10);
  });
});

describe('concentration and expirations', () => {
  it('combines suites of the same tenant', () => {
    const rows = [
      row({ id: 'a', tenant: 'Acme', sf: 1000, rentPsf: 10 }),
      row({ id: 'b', tenant: 'Acme', sf: 1000, rentPsf: 10 }),
      row({ id: 'c', tenant: 'Beta', sf: 1000, rentPsf: 10 }),
    ];
    const c = tenantConcentration(rows);
    expect(c.top?.tenant).toBe('Acme');
    expect(c.top?.share).toBeCloseTo(2 / 3, 10);
  });

  it('buckets expirations by year, with empty years included', () => {
    const rows = [row({ id: 'a', leaseEnd: '2027-03-31', sf: 100 }), row({ id: 'b', leaseEnd: '2029-12-31', sf: 200 })];
    const e = expirationsByYear(rows, '2026-12-01');
    expect(e.map((y) => [y.year, y.sf])).toEqual([
      [2026, 0],
      [2027, 100],
      [2028, 0],
      [2029, 200],
    ]);
  });
});

describe('financing', () => {
  it('computes amortizing debt service', () => {
    // $1,000,000 at 6% over 30 years: $5,995.51/month
    expect(annualDebtService(1_000_000, 0.06, 30)).toBeCloseTo(5995.51 * 12, 0);
  });

  it('computes interest-only debt service', () => {
    expect(annualDebtService(1_000_000, 0.06, 0)).toBe(60_000);
  });

  it('computes DSCR and cash-on-cash', () => {
    const f = financing(10_000_000, 700_000, { ltv: 0.5, rate: 0.06, amortYears: 0 })!;
    expect(f.loan).toBe(5_000_000);
    expect(f.debtService).toBe(300_000);
    expect(f.dscr).toBeCloseTo(700_000 / 300_000, 10);
    expect(f.cashOnCash).toBeCloseTo(400_000 / 5_000_000, 10);
  });

  it('handles 0% LTV (all equity)', () => {
    const f = financing(10_000_000, 700_000, { ltv: 0, rate: 0.06, amortYears: 30 })!;
    expect(f.debtService).toBe(0);
    expect(f.dscr).toBeNull();
    expect(f.cashOnCash).toBeCloseTo(0.07, 10);
  });
});

describe('cross-checks', () => {
  it('the sample memo reconciles except the stated occupancy', () => {
    const checks = crossChecks(SAMPLE_EXTRACTION);
    const byKey = Object.fromEntries(checks.map((c) => [c.key, c]));
    expect(byKey.rentableSf.status).toBe('ok');
    expect(byKey.rentableSf.computed).toBe(310_000);
    expect(byKey.grossRent.status).toBe('ok');
    expect(byKey.grossRent.computed).toBe(19_514_750);
    expect(byKey.noi.status).toBe('ok');
    expect(byKey.occupancy.status).toBe('mismatch');
    expect(byKey.occupancy.computed).toBeCloseTo((285_500 / 310_000) * 100, 6);
    expect(occupancyFromRentRoll(SAMPLE_EXTRACTION.rentRoll)).toBeCloseTo(0.92097, 4);
  });

  it('flags a difference just over 2% and passes one just under', () => {
    const over = clone(SAMPLE_EXTRACTION);
    over.fields.rentableSf.value = 310_000 * 1.021;
    expect(crossChecks(over).find((c) => c.key === 'rentableSf')!.status).toBe('mismatch');
    const under = clone(SAMPLE_EXTRACTION);
    under.fields.rentableSf.value = 310_000 * 1.019;
    expect(crossChecks(under).find((c) => c.key === 'rentableSf')!.status).toBe('ok');
  });

  it('uses percentage points for occupancy', () => {
    const e = clone(SAMPLE_EXTRACTION);
    e.fields.statedOccupancy.value = 93.5; // 1.4 pts above 92.1%
    expect(crossChecks(e).find((c) => c.key === 'occupancy')!.status).toBe('ok');
  });

  it('reports missing when a stated value is absent', () => {
    const e = clone(SAMPLE_EXTRACTION);
    e.fields.grossRent.value = null;
    expect(crossChecks(e).find((c) => c.key === 'grossRent')!.status).toBe('missing');
  });
});

describe('review flags', () => {
  it('marks mismatched and low-confidence items as needing review', () => {
    const checks = crossChecks(SAMPLE_EXTRACTION);
    const flags = reviewFlags(SAMPLE_EXTRACTION, checks, SAMPLE_MEMO_TEXT);
    expect(Object.keys(flags.fields)).toEqual(['statedOccupancy']);
    const halcyra = SAMPLE_EXTRACTION.rentRoll.find((r) => r.tenant.startsWith('Halcyra'))!;
    expect(Object.keys(flags.rows)).toEqual([halcyra.id]);
  });

  it('flags a quote that is not in the document', () => {
    const e = clone(SAMPLE_EXTRACTION);
    e.fields.askingPrice.quote = 'Asking Price: $120,000,000';
    const flags = reviewFlags(e, crossChecks(e), SAMPLE_MEMO_TEXT);
    expect(flags.fields.askingPrice).toContain('Quote not found in the document');
  });

  it('clears low-confidence flags once a person edits the value', () => {
    const e = clone(SAMPLE_EXTRACTION);
    const r = e.rentRoll.find((x) => x.tenant.startsWith('Halcyra'))!;
    r.leaseEnd = '2027-12-31';
    r.edited = true;
    const flags = reviewFlags(e, crossChecks(e), SAMPLE_MEMO_TEXT);
    expect(flags.rows[r.id]).toBeUndefined();
  });
});

describe('sample memo metrics', () => {
  it('computes the headline numbers', () => {
    const m = computeDealMetrics(SAMPLE_EXTRACTION, FIN, '2026-12-06');
    expect(m.asOf).toBe('2026-12-01');
    expect(m.totals.totalSf).toBe(310_000);
    expect(m.totals.leasedSf).toBe(285_500);
    expect(m.totals.annualRent).toBe(19_514_750);
    expect(m.capRate).toBeCloseTo(0.0643, 4);
    expect(m.concentration.top?.tenant).toBe('Marrowgate Capital LLC');
    expect(m.concentration.top?.share).toBeCloseTo(3_393_000 / 19_514_750, 10);
    expect(m.expirations[0].year).toBe(2026);
    expect(m.expirations.at(-1)!.year).toBe(2035);
    expect(m.financing!.dscr).toBeGreaterThan(1.3);
    expect(m.financing!.dscr).toBeLessThan(1.6);
  });
});
