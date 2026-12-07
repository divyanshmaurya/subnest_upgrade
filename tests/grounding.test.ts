import { describe, expect, it } from 'vitest';
import { checkNumbersGrounded, extractNumbers, quoteAppearsIn } from '../shared/grounding.js';
import { SAMPLE_EXTRACTION } from '../src/data/sampleExtraction.js';
import { SAMPLE_MEMO_TEXT } from '../src/data/sampleMemo.js';
import { buildMemoInput, templateMemo } from '../shared/memo.js';
import { analyzeReturns, DEFAULT_RETURNS } from '../shared/returns.js';
import { computeDealMetrics, crossChecks, reviewFlags } from '../shared/deal.js';

describe('quoteAppearsIn', () => {
  it('ignores whitespace, case and quote styles', () => {
    expect(quoteAppearsIn('asking  price: $118,000,000', 'Asking Price: $118,000,000')).toBe(true);
    expect(quoteAppearsIn('12 months’ prior', "on 12 months' prior written notice")).toBe(true);
    expect(quoteAppearsIn('Asking Price: $120,000,000', SAMPLE_MEMO_TEXT)).toBe(false);
    expect(quoteAppearsIn('', SAMPLE_MEMO_TEXT)).toBe(false);
  });

  it('every quote in the bundled sample extraction is verbatim in the memo', () => {
    for (const [key, f] of Object.entries(SAMPLE_EXTRACTION.fields)) {
      expect(quoteAppearsIn(f.quote, SAMPLE_MEMO_TEXT), key).toBe(true);
      expect(SAMPLE_MEMO_TEXT.includes(f.quote), key).toBe(true);
    }
    for (const r of SAMPLE_EXTRACTION.rentRoll) {
      expect(SAMPLE_MEMO_TEXT.includes(r.quote), r.id).toBe(true);
    }
  });
});

describe('extractNumbers', () => {
  it('reads money, percents, multiples and abbreviations', () => {
    const vals = extractNumbers('Price $118.0M, cap 6.43%, DSCR 1.45x, rent $19,514,750, 24 months').map((t) => t.value);
    expect(vals[0]).toBeCloseTo(118e6, 0);
    expect(vals[1]).toBeCloseTo(0.0643, 6);
    expect(vals[2]).toBeCloseTo(1.45, 6);
    expect(vals[3]).toBe(19_514_750);
    expect(vals[4]).toBe(24);
  });
});

describe('checkNumbersGrounded', () => {
  const input = { capRate: '6.43%', price: '$118,000,000', noi: '$7,589,750', ratio: 0.921 };

  it('accepts numbers from the input, including rounded forms', () => {
    const r = checkNumbersGrounded('Priced at $118M ($118,000,000), a 6.4% cap rate on $7.59 million of NOI; 92.1% occupied.', input);
    expect(r.ungrounded).toEqual([]);
  });

  it('flags numbers that are not in the input', () => {
    const r = checkNumbersGrounded('Cap rate 6.43% with a 7.25% exit cap and $125M value.', input);
    expect(r.ungrounded).toEqual(['7.25%', '$125M']);
  });

  it('allows small counting numbers', () => {
    expect(checkNumbersGrounded('Three items: 1, 2 and 3.', input).ungrounded).toEqual([]);
  });

  it('the template memo uses only numbers from its input', () => {
    const fin = { ltv: 0.6, rate: 0.0625, amortYears: 30 };
    const m = computeDealMetrics(SAMPLE_EXTRACTION, fin, '2026-12-06');
    const review = reviewFlags(SAMPLE_EXTRACTION, crossChecks(SAMPLE_EXTRACTION), SAMPLE_MEMO_TEXT);
    const input = buildMemoInput(SAMPLE_EXTRACTION, m, fin, review);
    const memo = templateMemo(input);
    expect(checkNumbersGrounded(memo, input).ungrounded).toEqual([]);
    expect(memo).toContain('6.43%');
    expect(memo).toContain('Stated occupancy vs. rent roll');
  });

  it('the template memo with returns stays grounded', () => {
    const fin = { ltv: 0.6, rate: 0.0625, amortYears: 30 };
    const m = computeDealMetrics(SAMPLE_EXTRACTION, fin, '2026-12-06');
    const review = reviewFlags(SAMPLE_EXTRACTION, crossChecks(SAMPLE_EXTRACTION), SAMPLE_MEMO_TEXT);
    const input = buildMemoInput(SAMPLE_EXTRACTION, m, fin, review, analyzeReturns(SAMPLE_EXTRACTION, m.asOf, fin, DEFAULT_RETURNS));
    const memo = templateMemo(input);
    expect(memo).toContain('## Returns');
    expect(memo).toContain(input.returns!.leveredIrr);
    expect(checkNumbersGrounded(memo, input).ungrounded).toEqual([]);
  });
});
