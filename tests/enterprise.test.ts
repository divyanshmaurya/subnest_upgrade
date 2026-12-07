import { describe, expect, it } from 'vitest';
import { sizeLoan } from '../shared/debt.js';
import { annualDebtService, computeDealMetrics } from '../shared/deal.js';
import { appendAudit, auditCsv, COALESCE_MS, type AuditEntry } from '../shared/audit.js';
import { dealFromDesk, pipelineTotals, stageSummary, upsertDeal, withMetrics, type PipelineDeal } from '../shared/pipeline.js';
import { analyzeReturns, DEFAULT_RETURNS } from '../shared/returns.js';
import { SAMPLE_EXTRACTION } from '../src/data/sampleExtraction.js';
import { SAMPLE_DEAL_ID, SAMPLE_PIPELINE } from '../src/data/pipeline.js';

describe('debt sizing', () => {
  const base = { price: 100_000_000, noi: 6_000_000, rate: 0.07, amortYears: 30, maxLtv: 0.65, minDscr: 1.25, minDebtYield: 0.09 };

  it('takes the smallest of the three limits', () => {
    const r = sizeLoan(base)!;
    const constant = annualDebtService(1_000_000, 0.07, 30) / 1_000_000;
    expect(r.limits.find((l) => l.key === 'ltv')!.loan).toBe(65_000_000);
    expect(r.limits.find((l) => l.key === 'debtYield')!.loan).toBeCloseTo(66_666_666.67, 0);
    expect(r.limits.find((l) => l.key === 'dscr')!.loan).toBeCloseTo(6_000_000 / 1.25 / constant, 2);
    expect(r.binding).toBe('dscr');
    expect(r.maxLoan % 10_000).toBe(0);
    expect(r.dscrAtMax!).toBeGreaterThanOrEqual(1.25);
    expect(r.debtYieldAtMax).toBeGreaterThanOrEqual(0.09);
    expect(r.impliedLtv).toBeLessThanOrEqual(0.65);
  });

  it('binds on LTV when the debt tests are loose, and on debt yield when it is strict', () => {
    expect(sizeLoan({ ...base, minDscr: 1.0, minDebtYield: 0.05 })!.binding).toBe('ltv');
    expect(sizeLoan({ ...base, minDebtYield: 0.12 })!.binding).toBe('debtYield');
  });

  it('interest-only uses the rate as the constant', () => {
    expect(sizeLoan({ ...base, amortYears: 0 })!.constant).toBeCloseTo(0.07, 10);
  });

  it('needs a price and positive NOI', () => {
    expect(sizeLoan({ ...base, price: null })).toBeNull();
    expect(sizeLoan({ ...base, noi: -1 })).toBeNull();
  });
});

describe('audit trail', () => {
  const e = (at: number, over: Partial<AuditEntry> = {}): AuditEntry => ({
    id: String(at),
    at: new Date(at).toISOString(),
    userId: 'u1',
    userName: 'Avery Chen',
    role: 'Analyst',
    category: 'deal',
    action: 'Edited field',
    target: 'Calloway',
    detail: `d${at}`,
    ...over,
  });

  it('folds repeated edits within the window and keeps the latest detail', () => {
    let log = appendAudit([], e(0), true);
    log = appendAudit(log, e(1000), true);
    expect(log).toHaveLength(1);
    expect(log[0].count).toBe(2);
    expect(log[0].detail).toBe('d1000');
    log = appendAudit(log, e(1000 + COALESCE_MS + 1), true);
    expect(log).toHaveLength(2);
  });

  it('never folds across people or when not asked', () => {
    let log = appendAudit([], e(0), true);
    log = appendAudit(log, e(10, { userId: 'u2', userName: 'Morgan Ellis' }), true);
    log = appendAudit(log, e(20, { userId: 'u2', userName: 'Morgan Ellis' }));
    expect(log).toHaveLength(3);
  });

  it('writes CSV that is quoted and safe from formula injection', () => {
    const csv = auditCsv([e(0, { detail: '=HYPERLINK("x")', target: 'A, B' })]);
    const line = csv.split('\r\n')[1];
    expect(line).toContain(`"'=HYPERLINK(""x"")"`);
    expect(line).toContain('"A, B"');
  });
});

describe('pipeline', () => {
  it('computes cap rate and price per SF instead of storing them', () => {
    const d = withMetrics(SAMPLE_PIPELINE.find((x) => x.id === 'deal-pellridge-commons')!);
    expect(d.capRate).toBeCloseTo(2_910_000 / 48_500_000, 10);
    expect(d.pricePerSf).toBeCloseTo(48_500_000 / 212_000, 8);
  });

  it('rolls up stages and open totals', () => {
    const t = pipelineTotals(SAMPLE_PIPELINE);
    const open = SAMPLE_PIPELINE.filter((d) => !['Closed', 'Passed'].includes(d.stage));
    expect(t.openCount).toBe(open.length);
    expect(t.openVolume).toBe(open.reduce((s, d) => s + d.price!, 0));
    expect(t.weightedCap).toBeCloseTo(open.reduce((s, d) => s + d.noi!, 0) / t.openVolume, 12);
    expect(stageSummary(SAMPLE_PIPELINE).reduce((s, x) => s + x.count, 0)).toBe(SAMPLE_PIPELINE.length);
  });

  it('saving from Deal Desk replaces the sample entry, keeps its stage and adds the IRR', () => {
    const fin = { ltv: 0.6, rate: 0.0625, amortYears: 30 };
    const m = computeDealMetrics(SAMPLE_EXTRACTION, fin, '2026-12-01');
    const r = analyzeReturns(SAMPLE_EXTRACTION, m.asOf, fin, DEFAULT_RETURNS);
    const d = dealFromDesk(SAMPLE_EXTRACTION, m, r, { owner: 'Avery Chen', now: '2026-12-07T00:00:00Z', stage: 'Screening' });
    expect(d.id).toBe(SAMPLE_DEAL_ID);
    const moved: PipelineDeal[] = SAMPLE_PIPELINE.map((x) => (x.id === SAMPLE_DEAL_ID ? { ...x, stage: 'IC review' } : x));
    const next = upsertDeal(moved, d);
    expect(next).toHaveLength(SAMPLE_PIPELINE.length);
    const saved = next.find((x) => x.id === SAMPLE_DEAL_ID)!;
    expect(saved.stage).toBe('IC review');
    expect(saved.leveredIrr).toBeCloseTo((r as { base: { leveredIrr: number } }).base.leveredIrr, 12);
    expect(saved.price).toBe(m.price);
  });
});
