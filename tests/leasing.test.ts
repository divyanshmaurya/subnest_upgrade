import { describe, expect, it } from 'vitest';
import {
  budgetPsf,
  formatSlot,
  matchSuites,
  pipelineByStage,
  requirementOf,
  routeLead,
  scoreLead,
  sizeFits,
  tourSlots,
  vacancyByBuilding,
} from '../shared/leasing.js';
import { heuristicExtract, templateReply } from '../shared/leasingFallback.js';
import { quoteAppearsIn } from '../shared/grounding.js';
import type { InquiryExtraction } from '../shared/types.js';
import { BUILDINGS, SUITES } from '../src/data/portfolio.js';
import { SAMPLE_INQUIRIES } from '../src/data/inquiries.js';
import { SAMPLE_INQUIRY_EXTRACTIONS as EX } from '../src/data/inquiryExtractions.js';

const TODAY = '2026-12-07';
const analyze = (id: string) => {
  const ex = EX[id];
  const matches = matchSuites(requirementOf(ex), SUITES, BUILDINGS);
  return { ex, matches, score: scoreLead(ex, matches, TODAY) };
};

describe('suite matching', () => {
  it('uses an inclusive ±20% size band', () => {
    expect(sizeFits(9_600, 8_000, 8_000)).toBe(true); // exactly +20%
    expect(sizeFits(9_601, 8_000, 8_000)).toBe(false);
    expect(sizeFits(6_400, 8_000, 8_000)).toBe(true); // exactly -20%
    expect(sizeFits(6_399, 8_000, 8_000)).toBe(false);
    expect(sizeFits(14_400, 10_000, 12_000)).toBe(true); // +20% of the top of a range
  });

  it('finds two full fits for the broker requirement', () => {
    const { matches } = analyze('inq-broker');
    expect(matches.map((m) => [m.suite.id, m.fit])).toEqual([
      ['s-corvane-1400', 'full'],
      ['s-tillford-300', 'full'],
    ]);
  });

  it('marks an over-budget suite as a partial fit', () => {
    const { matches } = analyze('inq-web-pt');
    expect(matches).toHaveLength(1);
    expect(matches[0].suite.id).toBe('s-tillford-801');
    expect(matches[0].fit).toBe('partial');
    expect(matches[0].budget.ok).toBe(false);
  });

  it('treats a suite available after move-in as partial', () => {
    const ex: InquiryExtraction = { ...EX['inq-broker'], moveInDate: { value: '2027-01-01', quote: '', confidence: 'high' } };
    const m = matchSuites(requirementOf(ex), SUITES, BUILDINGS);
    expect(m.every((x) => x.fit === 'partial')).toBe(true);
    expect(m[0].availability.ok).toBe(false);
  });

  it('returns nothing without a size', () => {
    expect(analyze('inq-vague').matches).toEqual([]);
  });
});

describe('budget normalization', () => {
  const base = EX['inq-broker'];
  it('converts annual and monthly budgets to $/SF/yr using the size midpoint', () => {
    expect(budgetPsf({ ...base, budgetAmount: { value: 825_000, quote: '', confidence: 'high' }, budgetUnit: 'per_year' })).toBeCloseTo(75, 6);
    expect(budgetPsf({ ...base, budgetAmount: { value: 68_750, quote: '', confidence: 'high' }, budgetUnit: 'per_month' })).toBeCloseTo(75, 6);
    expect(budgetPsf({ ...base, sfMin: { value: null, quote: '', confidence: 'low' }, sfMax: { value: null, quote: '', confidence: 'low' }, budgetUnit: 'per_year' })).toBeNull();
  });
});

describe('lead score and routing', () => {
  it('scores the sample inquiries', () => {
    expect(analyze('inq-broker').score).toMatchObject({ score: 100, band: 'hot' });
    expect(analyze('inq-web-wealth').score).toMatchObject({ score: 90, band: 'hot' });
    expect(analyze('inq-web-pt').score).toMatchObject({ score: 75, band: 'warm' });
    expect(analyze('inq-vague').score).toMatchObject({ score: 0, band: 'cold' });
    expect(analyze('inq-spam').score).toMatchObject({ score: 0, band: 'spam' });
    expect(analyze('inq-es').score).toMatchObject({ score: 100, band: 'hot' });
  });

  it('explains every point', () => {
    const s = analyze('inq-web-pt').score;
    expect(s.reasons.reduce((a, r) => a + r.points, 0)).toBe(s.score);
    expect(s.reasons.reduce((a, r) => a + r.max, 0)).toBe(100);
  });

  it('only counts a move-in within 12 months as imminent', () => {
    const far: InquiryExtraction = { ...EX['inq-broker'], moveInDate: { value: '2028-06-01', quote: '', confidence: 'high' } };
    const s = scoreLead(far, matchSuites(requirementOf(far), SUITES, BUILDINGS), TODAY);
    expect(s.reasons.find((r) => r.label === 'Move-in within 12 months')?.points).toBe(0);
  });

  it('routes by band', () => {
    expect(routeLead('hot').action).toMatch(/broker/i);
    expect(routeLead('warm').action).toBe('Nurture');
    expect(routeLead('cold').action).toBe('Archive');
    expect(routeLead('spam').action).toMatch(/spam/i);
  });
});

describe('tours, dashboard and fallbacks', () => {
  it('offers three business-day tour slots', () => {
    const slots = tourSlots('2026-12-04'); // a Friday
    expect(slots.map((s) => s.date)).toEqual(['2026-12-07', '2026-12-08', '2026-12-09']);
    expect(formatSlot(slots[0], 'en-US')).toBe('Monday, December 7 at 10:00 AM');
    expect(formatSlot(slots[0], 'es')).toContain('lunes');
  });

  it('computes vacancy by building and pipeline by stage', () => {
    const v = vacancyByBuilding(BUILDINGS, SUITES);
    expect(v.find((r) => r.building.id === 'b-tillford')?.vacantSf).toBe(12_500);
    expect(v.find((r) => r.building.id === 'b-tillford')?.vacancy).toBeCloseTo(12_500 / 96_000, 10);
    const p = pipelineByStage([
      { band: 'hot', sent: false },
      { band: 'hot', sent: true },
      { band: null, sent: false },
      { band: 'spam', sent: false },
    ]);
    expect(p).toMatchObject({ Hot: 1, Replied: 1, New: 1, Spam: 1, Warm: 0, Cold: 0 });
  });

  it('bundled inquiry quotes appear verbatim in the inquiries', () => {
    for (const inq of SAMPLE_INQUIRIES) {
      const ex = EX[inq.id];
      expect(ex, inq.id).toBeTruthy();
      for (const key of ['contactName', 'company', 'industry', 'headcount', 'sfMin', 'sfMax', 'budgetAmount', 'moveInDate', 'termYears'] as const) {
        const f = ex[key];
        if (f.value != null) expect(quoteAppearsIn(f.quote, inq.body + '\n' + inq.from), `${inq.id}.${key}`).toBe(true);
      }
    }
  });

  it('the offline parser reads a simple inquiry and flags spam', () => {
    const ex = heuristicExtract('Company: Brightline Studio\nWe need 3,000 - 4,000 sq ft, budget $65/sf, moving in May 2027 for a 5 year lease, 25 people.');
    expect(ex.company.value).toBe('Brightline Studio');
    expect([ex.sfMin.value, ex.sfMax.value]).toEqual([3000, 4000]);
    expect(ex.budgetAmount.value).toBe(65);
    expect(ex.moveInDate.value).toBe('2027-05-01');
    expect(ex.termYears.value).toBe(5);
    expect(ex.headcount.value).toBe(25);
    expect(heuristicExtract('Click here for guaranteed SEO results').isSpam).toBe(true);
  });

  it('the offline parser reads free-form company, contact and headcount', () => {
    const text = "Hello, we're Quintessa Health, a 30-person digital health startup. We need 6,000 to 7,000 square feet.\n- Priyanka Dutta-Moreau";
    const ex = heuristicExtract(text);
    expect(ex.company.value).toBe('Quintessa Health');
    expect(ex.contactName.value).toBe('Priyanka Dutta-Moreau');
    expect(ex.headcount.value).toBe(30);
    for (const f of [ex.company, ex.contactName, ex.headcount]) expect(quoteAppearsIn(f.quote, text)).toBe(true);
    expect(heuristicExtract('Soy Lucía Barrenechea, directora de operaciones.').contactName.value).toBe('Lucía Barrenechea');
  });

  it('the template reply includes the suites and tour times in Spanish with an English translation', () => {
    const slots = tourSlots(TODAY);
    const r = templateReply({
      inquiryId: 'inq-es',
      inquiryText: '',
      languageCode: 'es',
      languageName: 'Spanish',
      contactName: 'Lucía Barrenechea',
      company: 'Andavia Logística S.A. de C.V.',
      routing: 'hot',
      suites: ['Suite 300 (English)'],
      suitesLocal: ['Suite 300 (español)'],
      tourSlotsEnglish: slots.map((s) => formatSlot(s, 'en-US')),
      tourSlotsLocal: slots.map((s) => formatSlot(s, 'es')),
      missingInfo: [],
      senderName: 'The Leasing Team',
    });
    expect(r.languageCode).toBe('es');
    expect(r.reply).toContain('Suite 300 (español)');
    expect(r.reply).toContain(formatSlot(slots[0], 'es'));
    expect(r.replyEnglish).toContain(formatSlot(slots[0], 'en-US'));
    // A company name ending in an abbreviation must not produce "C.V.."
    expect(r.reply).not.toContain('..');
    expect(r.replyEnglish).not.toContain('..');
  });
});
