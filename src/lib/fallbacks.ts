// Bundled and scripted results used when live AI is off or failing.
// - extractMemo: the pre-computed extraction of the sample memo
// - draftMemo: a template memo built only from the computed metrics
// - extractInquiry: the pre-computed extraction of each sample inquiry; a basic offline
//   parser (clearly labeled) for anything else
// - draftReply: a template reply built from the matched suites and tour times
// - ask: scripted answers for the suggested questions, run through the same tools
// Anything without a fallback returns null and the UI says live AI is needed.

import type { AITask, TaskInput, TaskOutput } from '../../shared/aiContract';
import { templateMemo } from '../../shared/memo';
import { heuristicExtract, templateReply } from '../../shared/leasingFallback';
import { scriptedAnswer, unscriptedAnswer } from '../../shared/askScript';
import { looksLikeSampleMemo } from '../data/sampleMemo';
import { SAMPLE_EXTRACTION } from '../data/sampleExtraction';
import { findSyntheticMemo } from '../data/syntheticDeals';
import { SAMPLE_INQUIRY_EXTRACTIONS } from '../data/inquiryExtractions';
import { SAMPLE_INQUIRIES } from '../data/inquiries';
import { chatFallback } from './chatFallback';
import { bundledParse, parseMarketQueryRules } from '../../shared/marketParse';

export interface Fallback<T> {
  data: T;
  /** Overrides the default "showing sample result" note. */
  note?: string;
}

type Handler<K extends AITask> = (input: TaskInput<K>) => Fallback<TaskOutput<K>> | null;

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

const handlers: { [K in AITask]?: Handler<K> } = {
  extractMemo: (input) => {
    if (looksLikeSampleMemo(input.text)) return { data: clone(SAMPLE_EXTRACTION) };
    const syn = findSyntheticMemo(input.text);
    return syn ? { data: clone(syn.extraction), note: `prepared result for the synthetic ${syn.spec.name} memo` } : null;
  },
  draftMemo: (input) => ({ data: { memo: templateMemo(input) }, note: 'template draft from the computed metrics' }),
  extractInquiry: (input) => {
    const sample = SAMPLE_INQUIRIES.find((q) => q.id === input.id);
    if (sample && input.text.includes(sample.body.slice(0, 60)) && SAMPLE_INQUIRY_EXTRACTIONS[sample.id]) {
      return { data: clone(SAMPLE_INQUIRY_EXTRACTIONS[sample.id]) };
    }
    return { data: heuristicExtract(input.text), note: 'offline rule-based parser, not AI. Check every value' };
  },
  draftReply: (input) => ({ data: templateReply(input), note: 'template reply from the matched suites' }),
  ask: (input) => {
    const scripted = scriptedAnswer(input);
    return scripted
      ? { data: scripted, note: 'scripted answer from the same tools and data' }
      : { data: unscriptedAnswer(), note: 'a notice: free-form questions need the AI service' };
  },
  chat: (input) => chatFallback(input),
  parseMarketQuery: (input) => {
    const b = bundledParse(input.text, input.context);
    if (b) return { data: b, note: 'the bundled parse of a suggested question' };
    return { data: parseMarketQueryRules(input.text, input.context), note: 'the offline rule-based parser, not AI. Check the filters below' };
  },
};

export function registerFallback<K extends AITask>(task: K, handler: Handler<K>) {
  (handlers as Record<string, unknown>)[task] = handler;
}

export function getFallback<K extends AITask>(task: K, input: TaskInput<K>): Fallback<TaskOutput<K>> | null {
  const h = handlers[task] as Handler<K> | undefined;
  return h ? h(input) : null;
}
