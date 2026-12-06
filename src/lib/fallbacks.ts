// Bundled and scripted results used when live AI is off or failing.
// - extractMemo: the pre-computed extraction of the sample memo
// - draftMemo: a template memo built only from the computed metrics
// Anything else returns null, and the UI says live AI is needed.

import type { AITask, TaskInput, TaskOutput } from '../../shared/aiContract';
import { templateMemo } from '../../shared/memo';
import { looksLikeSampleMemo } from '../data/sampleMemo';
import { SAMPLE_EXTRACTION } from '../data/sampleExtraction';

type Handler<K extends AITask> = (input: TaskInput<K>) => TaskOutput<K> | null;

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

const handlers: { [K in AITask]?: Handler<K> } = {
  ping: () => ({ live: false, model: '' }),
  extractMemo: (input) => (looksLikeSampleMemo(input.text) ? clone(SAMPLE_EXTRACTION) : null),
  draftMemo: (input) => ({ memo: templateMemo(input) }),
};

export function registerFallback<K extends AITask>(task: K, handler: Handler<K>) {
  (handlers as Record<string, unknown>)[task] = handler;
}

export function getFallback<K extends AITask>(task: K, input: TaskInput<K>): TaskOutput<K> | null {
  const h = handlers[task] as Handler<K> | undefined;
  return h ? h(input) : null;
}
