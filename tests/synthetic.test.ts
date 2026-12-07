import { describe, expect, it } from 'vitest';
import { buildSyntheticDeal } from '../shared/synthetic.js';
import { computeDealMetrics, rentRollTotals } from '../shared/deal.js';
import { quoteAppearsIn } from '../shared/grounding.js';
import { SYNTHETIC_DEALS, SYNTHETIC_SPECS, findSyntheticMemo } from '../src/data/syntheticDeals.js';
import { SAMPLE_PIPELINE } from '../src/data/pipeline.js';
import { AUDIT_SEED } from '../src/data/auditSeed.js';
import { checkDemoLogin, DEMO_ACCOUNTS } from '../src/data/demoAccounts.js';
import { SAMPLE_MEMO_TEXT } from '../src/data/sampleMemo.js';
import { slug } from '../shared/pipeline.js';

const FIN = { ltv: 0.6, rate: 0.0625, amortYears: 30 };

describe('synthetic memos', () => {
  it('are deterministic', () => {
    for (const s of SYNTHETIC_SPECS) expect(buildSyntheticDeal(s).text).toBe(SYNTHETIC_DEALS.find((d) => d.spec.id === s.id)!.text);
  });

  it('carry every quote verbatim and a rent roll that adds up', () => {
    for (const d of SYNTHETIC_DEALS) {
      for (const [k, f] of Object.entries(d.extraction.fields)) expect(d.text.includes(f.quote), `${d.spec.name} ${k}`).toBe(true);
      for (const r of d.extraction.rentRoll) expect(quoteAppearsIn(r.quote, d.text), `${d.spec.name} ${r.suite}`).toBe(true);
      const t = rentRollTotals(d.extraction.rentRoll);
      expect(t.totalSf).toBe(d.extraction.fields.rentableSf.value);
      expect(d.text).toContain(`Total | | | ${t.totalSf.toLocaleString('en-US')} | | $${Math.round(t.annualRent).toLocaleString('en-US')}`);
      for (const r of d.extraction.rentRoll) if (!r.vacant) expect(r.leaseEnd! > '2026-12-01').toBe(true);
      expect(slug(d.spec.name)).toBe(d.spec.id.replace(/^deal-/, ''));
    }
  });

  it('each has the intended issues for review, and only those', () => {
    const status = (id: string) =>
      Object.fromEntries(computeDealMetrics(SYNTHETIC_DEALS.find((d) => d.spec.id === id)!.extraction, FIN, '2026-12-01').checks.map((c) => [c.key, c.status]));
    expect(status('deal-marlowe-yard')).toEqual({ rentableSf: 'ok', grossRent: 'ok', occupancy: 'ok', noi: 'ok' });
    expect(status('deal-14-ostler-street')).toEqual({ rentableSf: 'ok', grossRent: 'ok', occupancy: 'ok', noi: 'mismatch' });
    expect(status('deal-the-ashgrove')).toEqual({ rentableSf: 'ok', grossRent: 'mismatch', occupancy: 'mismatch', noi: 'ok' });
  });

  it('are recognized for Demo mode, and the Calloway sample is not mistaken for one', () => {
    for (const d of SYNTHETIC_DEALS) expect(findSyntheticMemo(d.text)?.spec.id).toBe(d.spec.id);
    expect(findSyntheticMemo(SAMPLE_MEMO_TEXT)).toBeUndefined();
  });

  it('feed the pipeline with the memo figures', () => {
    for (const d of SYNTHETIC_DEALS) {
      const p = SAMPLE_PIPELINE.find((x) => x.id === d.spec.id)!;
      expect(p.hasMemo).toBe(true);
      expect(p.price).toBe(d.extraction.fields.askingPrice.value);
      expect(p.noi).toBe(d.extraction.fields.statedNoi.value);
    }
    expect(new Set(SAMPLE_PIPELINE.map((d) => d.id)).size).toBe(SAMPLE_PIPELINE.length);
  });
});

describe('demo accounts', () => {
  it('sign in with the listed credentials only', () => {
    for (const a of DEMO_ACCOUNTS) expect(checkDemoLogin(` ${a.email.toUpperCase()} `, a.password)?.userId).toBe(a.userId);
    expect(checkDemoLogin(DEMO_ACCOUNTS[0].email, 'wrong')).toBeNull();
    expect(checkDemoLogin('', '')).toBeNull();
  });

  it('seeded audit history is newest first', () => {
    const times = AUDIT_SEED.map((e) => Date.parse(e.at));
    expect([...times].sort((a, b) => b - a)).toEqual(times);
  });
});
