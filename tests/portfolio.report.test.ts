import { describe, expect, it } from 'vitest';
import { buildPartnerReport, capitalAccounts, commentaryFacts, lastCompletedQuarterEnd, partnerReportSheets, priorQuarterEnd, quarterEndOf, quarterLabel, templateCommentary } from '../shared/partnerReport.js';
import { emptyAsset, type Asset } from '../shared/portfolio.js';
import { checkNumbersGrounded } from '../shared/grounding.js';
import { buildXlsx } from '../shared/xlsx.js';
import type { RentRollRow } from '../shared/types.js';

// Synthetic inputs only.
const NOW = '2026-12-08T12:00:00.000Z';

function row(id: string, tenant: string, sf: number, rentPsf: number | null, start: string | null, end: string | null): RentRollRow {
  const vacant = tenant === 'Vacant';
  return { id, suite: id, floor: '1', tenant, vacant, sf, rentPsf, leaseStart: start, leaseEnd: end, quote: '', confidence: 'high' };
}

const asset: Asset = {
  ...emptyAsset({ id: 'a', name: 'Asset A', now: NOW }),
  rentRoll: [
    row('1', 'Tenant One', 10_000, 50, '2020-01-01', '2027-06-30'),
    row('2', 'Tenant Two', 5_000, 40, '2026-08-01', '2034-07-31'),
    row('3', 'Vacant', 5_000, null, null, null),
  ],
  loans: [{ id: 'l', lender: 'Lender A', balance: 10_000_000, rate: 0.06, maturity: '2029-03-01', amortYears: 0, ioMonths: null }],
  partners: [
    { id: 'lp1', name: 'Investor One', role: 'LP', contributions: [{ date: '2025-01-01', amount: 6_000_000 }] },
    { id: 'lp2', name: 'Investor Two', role: 'LP', contributions: [{ date: '2025-01-01', amount: 3_000_000 }] },
    { id: 'gp', name: 'Sponsor', role: 'GP', contributions: [{ date: '2025-01-01', amount: 1_000_000 }] },
  ],
  periods: [
    { id: 'p2', label: 'Q2 2026', date: '2026-06-30', noi: 200_000, collections: 210_000, distributions: 100_000 },
    { id: 'p3', label: 'Q3 2026', date: '2026-09-30', noi: 250_000, collections: 240_000, distributions: 150_000 },
  ],
};

describe('quarters', () => {
  it('quarter end, prior and label', () => {
    expect(quarterEndOf('2026-08-15')).toBe('2026-09-30');
    expect(quarterEndOf('2026-02-01')).toBe('2026-03-31');
    expect(priorQuarterEnd('2026-03-31')).toBe('2025-12-31');
    expect(priorQuarterEnd('2026-09-30')).toBe('2026-06-30');
    expect(quarterLabel('2026-09-30')).toBe('Q3 2026');
    expect(lastCompletedQuarterEnd('2026-12-08')).toBe('2026-09-30');
    expect(lastCompletedQuarterEnd('2026-12-31')).toBe('2026-12-31');
  });
});

describe('partner report', () => {
  const r = buildPartnerReport([asset], '2026-09-30');
  it('current against prior quarter', () => {
    expect(r.scope).toBe('asset');
    expect(r.quarterLabel).toBe('Q3 2026');
    expect(r.priorLabel).toBe('Q2 2026');
    expect(r.current.noi).toBe(250_000);
    expect(r.prior.noi).toBe(200_000);
    expect(r.current.distributions).toBe(150_000);
    expect(r.current.occupancy).toBeCloseTo(15_000 / 20_000, 10);
    expect(r.prior.occupancy).toBeCloseTo(10_000 / 20_000, 10); // Tenant Two started after Q2
  });
  it('leasing activity and expirations', () => {
    expect(r.leasing.map((l) => l.tenant)).toEqual(['Tenant Two']);
    expect(r.leasingSf).toBe(5_000);
    expect(r.expirations.map((l) => l.tenant)).toEqual(['Tenant One']);
    expect(r.expiringRentShare).toBeCloseTo(500_000 / 700_000, 10);
  });
  it('debt summary', () => {
    expect(r.debt.balance).toBe(10_000_000);
    expect(r.debt.annualDebtService).toBeCloseTo(600_000, 6);
    expect(r.debt.dscr).toBeCloseTo(1_000_000 / 600_000, 10);
    expect(r.debt.nextMaturity?.lender).toBe('Lender A');
  });
  it('capital accounts add up to the distributions', () => {
    const total = r.capital.reduce((s, c) => s + c.distributed, 0);
    expect(total).toBeCloseTo(250_000, 6);
    const one = r.capital.find((c) => c.partner === 'Investor One')!;
    const two = r.capital.find((c) => c.partner === 'Investor Two')!;
    expect(one.distributed / two.distributed).toBeCloseTo(2, 10);
    // No pref and no tiers: everything is return of capital while capital is outstanding.
    expect(one.returnOfCapital).toBeCloseTo(one.distributed, 6);
    expect(one.unreturned).toBeCloseTo(6_000_000 - one.distributed, 6);
  });
  it('capital accounts only count flows through the quarter', () => {
    const c = capitalAccounts(asset, '2026-06-30');
    expect(c.accounts.reduce((s, x) => s + x.distributed, 0)).toBeCloseTo(100_000, 6);
  });
  it('commentary uses only computed figures (grounding check passes)', () => {
    const text = templateCommentary(r);
    expect(text).toMatch(/Q3 2026/);
    expect(text).toMatch(/75\.0%/);
    const g = checkNumbersGrounded(text, commentaryFacts(r));
    expect(g.ungrounded).toEqual([]);
    expect(g.checked).toBeGreaterThan(5);
  });
  it('lists what to add when nothing is entered', () => {
    const empty = buildPartnerReport([emptyAsset({ id: 'e', name: 'Empty', now: NOW })], '2026-09-30');
    expect(empty.missing.length).toBe(4);
    expect(templateCommentary(empty)).toMatch(/No figures/);
    expect(checkNumbersGrounded(templateCommentary(empty), commentaryFacts(empty)).ungrounded).toEqual([]);
  });
  it('portfolio scope sums assets', () => {
    const b: Asset = { ...asset, id: 'b', name: 'Asset B' };
    const p = buildPartnerReport([asset, b], '2026-09-30');
    expect(p.scope).toBe('portfolio');
    expect(p.current.noi).toBe(500_000);
    expect(p.debt.balance).toBe(20_000_000);
    expect(p.capital).toHaveLength(6);
    expect(checkNumbersGrounded(templateCommentary(p), commentaryFacts(p)).ungrounded).toEqual([]);
  });
  it('builds an Excel workbook', () => {
    const sheets = partnerReportSheets(r, templateCommentary(r));
    expect(sheets.map((s) => s.name)).toContain('Capital accounts');
    const bytes = buildXlsx(sheets);
    expect(bytes.length).toBeGreaterThan(1000);
  });
});
