// Scripted answers for the suggested questions, so Ask SubNest still works when
// AI is unavailable. Each script calls the same tools the live model would call, over the same
// data, and writes the answer from their results with a fixed template. Nothing is hard-coded:
// edit a figure in Deal Desk and the scripted answer changes with it.

import { checkNumbersGrounded } from './grounding.js';
import { runAskTool, type AskInput, type ToolOutput } from './askTools.js';
import type { AskAnswer, SourceRef, ToolCallTrace } from './types.js';

interface Call {
  name: string;
  args: Record<string, unknown>;
}

export interface SuggestedQuestion {
  id: string;
  question: string;
  /** Typed variants that mean the same thing, with the same parameters. */
  match: RegExp;
  calls: Call[];
  write: (results: unknown[]) => { answer: string; answered: boolean };
  /** Keep only the sources the written answer refers to. */
  pick?: (s: SourceRef) => boolean;
}

type Obj = Record<string, any>;

const err = (r: unknown): string | null => (r && typeof r === 'object' && 'error' in r ? String((r as Obj).error) : null);

const NEEDS_MEMO = 'No offering memo is loaded, so there is no deal data to answer from. Load the sample memo in Deal Desk (or use the button above), then ask again.';

export const SUGGESTED_QUESTIONS: SuggestedQuestion[] = [
  {
    id: 'expiring',
    question: 'Which leases expire before 2029?',
    match: /\b(lease|leases|expir\w*)\b.*\b(before|prior to|until)\b.*\b2029\b/i,
    calls: [{ name: 'filterRentRoll', args: { expiresBefore: '2029-01-01' } }],
    write: ([r]) => {
      if (err(r)) return { answer: NEEDS_MEMO, answered: false };
      const x = r as Obj;
      if (x.count === 0) return { answer: 'No lease on the rent roll expires before 2029.', answered: true };
      const lines = [
        `**${x.count} leases** expire before 2029, covering ${x.totals.sf} (${x.totals.shareOfLeasedSf} of leased SF) and ${x.totals.annualRent} of annual rent (${x.totals.shareOfInPlaceRent} of in-place rent):`,
        ...x.rows.map((row: Obj) => `- ${row.tenant}, Suite ${row.suite}: ${row.sfDisplay}, ends ${row.leaseEndDisplay}`),
      ];
      for (const n of x.otherRowsWithReviewerNotes as Obj[]) {
        lines.push('', `Also check ${n.tenant} (Suite ${n.suite}, ends ${n.leaseEnd}): ${n.note}`);
      }
      return { answer: lines.join('\n'), answered: true };
    },
  },
  {
    id: 'cap110',
    question: 'What is the cap rate if we pay $110M?',
    match: /\bcap\s*rate\b.*\$?\s*110\s*(m|mm|million)?\b/i,
    calls: [{ name: 'capRateAtPrice', args: { price: 110_000_000 } }],
    write: ([r]) => {
      if (err(r)) return { answer: err(r) === 'The memo has no stated NOI' ? 'The memo has no stated NOI, so the cap rate cannot be computed.' : NEEDS_MEMO, answered: false };
      const x = r as Obj;
      const lines = [`At ${x.price}, the going-in cap rate is **${x.capRate}** (stated NOI of ${x.noi} ÷ ${x.price}), or ${x.pricePerSf}/SF.`];
      if (x.asking) lines.push('', `At the asking price of ${x.asking.price} it is ${x.asking.capRate}, so this price is ${x.asking.discountToAsking} below asking.`);
      return { answer: lines.join('\n'), answered: true };
    },
  },
  {
    id: 'floor14',
    question: 'Which inquiries fit the 14th-floor suite at The Corvane Building?',
    match: /\binquir\w*\b.*\b14(th)?\b.*\bfloor\b/i,
    calls: [{ name: 'inquiriesForSpace', args: { buildingName: 'Corvane', floor: 14 } }],
    write: ([r]) => {
      if (err(r)) return { answer: 'There is no vacant 14th-floor suite at The Corvane Building in the portfolio data.', answered: false };
      const x = r as Obj;
      const lines = [`The space: ${x.space.join('; ')}.`];
      if (x.fits.length === 0) {
        lines.push('', 'No analyzed inquiry fits it on size, budget and timing.');
      } else {
        lines.push('', `**${x.fits.length} ${x.fits.length === 1 ? 'inquiry fits' : 'inquiries fit'}:**`);
        for (const f of x.fits as Obj[]) {
          const m = f.matches[0] as Obj;
          lines.push(`- ${f.from}${f.company ? ` (${f.company})` : ''}, lead score ${f.score}: ${m.fit} fit. ${m.size}; ${m.budget}; ${m.availability}.`);
        }
      }
      if (x.inquiriesNotYetAnalyzed > 0) lines.push('', `${x.inquiriesNotYetAnalyzed} inquiries are not analyzed yet, so they are not included.`);
      return { answer: lines.join('\n'), answered: true };
    },
  },
  {
    id: 'risks',
    question: 'What are the biggest risks in this deal?',
    match: /\b(risk|risks|risky|red flags?|concerns?)\b/i,
    calls: [{ name: 'getDealMetrics', args: {} }],
    pick: (s) => /^(calc:check:|calc:rollover24|calc:topTenant|field:statedOccupancy|calc:occupancy$|row:)/.test(s.id),
    write: ([r]) => {
      if (err(r)) return { answer: NEEDS_MEMO, answered: false };
      const x = r as Obj;
      const lines = ['From the memo and rent roll, the items to look at first:'];
      for (const c of (x.crossChecks as Obj[]).filter((c) => c.status === 'mismatch')) {
        lines.push(`- **${c.check} doesn't reconcile:** the memo states ${c.stated}; the rent roll gives ${c.computed} (${c.difference}).`);
      }
      const ro = x.rollover24Months;
      if (ro.leases.length) lines.push(`- **Near-term rollover:** ${ro.rentShare} of in-place rent (${ro.sf}) expires by ${ro.through}: ${ro.leases.join('; ')}.`);
      for (const n of x.rentRollNotes as Obj[]) lines.push(`- **${n.tenant} (Suite ${n.suite}):** ${n.note}`);
      const top = (x.topTenantsByRent as Obj[])[0];
      if (top) lines.push(`- **Largest tenant:** ${top.tenant} pays ${top.shareOfRent} of in-place rent (${top.rent}).`);
      if (x.vacantSuites.length) lines.push(`- **Vacancy:** ${x.vacantSuites.join(', ')}.`);
      lines.push('', 'This lists what the data shows. It is not investment advice.');
      return { answer: lines.join('\n'), answered: true };
    },
  },
  {
    id: 'irr5',
    question: 'What is the 5-year levered IRR at a 7% exit cap?',
    match: /\birr\b.*\b7(\.0+)?\s*%?\s*(exit|cap)|\bexit\s*cap\b.*\b7(\.0+)?\s*%.*\birr\b/i,
    calls: [{ name: 'projectReturns', args: { holdYears: 5, exitCap: 0.07 } }],
    write: ([r]) => {
      if (err(r)) return { answer: err(r)?.startsWith('No offering memo') ? NEEDS_MEMO : `The app could not compute this: ${err(r)}.`, answered: false };
      const x = r as Obj;
      return {
        answer: [
          `Buying at ${x.price} and selling after 5 years at a 7% exit cap, the levered IRR is **${x.leveredIrr}** (unlevered ${x.unleveredIrr}), with a ${x.equityMultiple} equity multiple on ${x.equity} of equity.`,
          '',
          `- Exit value: ${x.exitValue}, on year-6 NOI of ${x.exitNoi}.`,
          `- Average cash-on-cash before the sale: ${x.averageCashOnCash}.`,
          `- Highest price for a ${x.targetLeveredIrr} levered IRR: ${x.maxPriceForTarget}.`,
          '',
          `Assumptions: ${x.assumptions}. These are underwriting inputs set in Deal Desk, not figures from the memo.`,
        ].join('\n'),
        answered: true,
      };
    },
  },
  {
    id: 'dscr65',
    question: 'What is the DSCR at 65% LTV and a 6.75% rate?',
    match: /\bdscr\b.*\b65\s*%?.*\b6\.75\s*%?/i,
    calls: [{ name: 'financingAtTerms', args: { ltv: 0.65, rate: 0.0675 } }],
    write: ([r]) => {
      if (err(r)) return { answer: err(r)?.startsWith('No offering memo') ? NEEDS_MEMO : `The app could not compute this: ${err(r)}.`, answered: false };
      const x = r as Obj;
      return {
        answer: [
          `At ${x.terms}, the loan is ${x.loan} and annual debt service is ${x.annualDebtService}.`,
          '',
          `DSCR = NOI ${x.noi} ÷ ${x.annualDebtService} = **${x.dscr}**. Cash flow after debt service is ${x.cashFlowAfterDebt}, a cash-on-cash return of ${x.cashOnCash} on ${x.equity} of equity.`,
        ].join('\n'),
        answered: true,
      };
    },
  },
];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9.%$]+/g, ' ').trim();

export function findSuggested(question: string): SuggestedQuestion | null {
  const q = norm(question);
  return SUGGESTED_QUESTIONS.find((s) => norm(s.question) === q) ?? SUGGESTED_QUESTIONS.find((s) => s.match.test(question)) ?? null;
}

export function dedupeSources(sources: SourceRef[]): SourceRef[] {
  const seen = new Set<string>();
  return sources.filter((s) => (seen.has(s.id) ? false : (seen.add(s.id), true)));
}

/** Runs a suggested question's script. Null if the question is not one of the suggested ones. */
export function scriptedAnswer(input: AskInput): AskAnswer | null {
  const s = findSuggested(input.question);
  if (!s) return null;
  const outputs: ToolOutput[] = s.calls.map((c) => runAskTool(c.name, c.args, input.data));
  const { answer, answered } = s.write(outputs.map((o) => o.result));
  const toolCalls: ToolCallTrace[] = s.calls.map((c) => ({ name: c.name, args: c.args }));
  return {
    answer,
    answered,
    sources: answered ? dedupeSources(outputs.flatMap((o) => o.sources)).filter((x) => !s.pick || s.pick(x)) : [],
    toolCalls,
    grounding: checkNumbersGrounded(answer, { question: input.question, results: outputs.map((o) => o.result) }),
  };
}

/** What Ask says, with the AI service down, for a question it has no built-in answer for. */
export function unscriptedAnswer(): AskAnswer {
  return {
    answer:
      'The AI service is unavailable right now, so Ask SubNest can only answer the suggested questions, computed from your data with the same tools the AI uses. Try again in a minute.',
    answered: false,
    sources: [],
    toolCalls: [],
    grounding: { checked: 0, ungrounded: [] },
  };
}
