// One runner per AI task. Each builds the prompt from its server-side template, calls Gemini,
// and normalizes the output before it goes back to the browser.

import type { AITask } from '../shared/aiContract.js';
import { MAX_OUTPUT_TOKENS } from '../shared/aiContract.js';
import { normalizeMemoExtraction } from '../shared/normalize.js';
import { generate, parseJsonText, type FunctionDeclaration, type GeminiContent } from './gemini.js';
import { DRAFT_MEMO_SCHEMA, DRAFT_MEMO_SYSTEM, EXTRACT_MEMO_SCHEMA, EXTRACT_MEMO_SYSTEM } from './prompts.js';

export interface TaskContext {
  apiKey: string;
  model: string;
  signal: AbortSignal;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
}

/** The input was malformed: a 400, not an upstream failure. */
export class TaskInputError extends Error {}
/** The model answered, but not with something usable. */
export class TaskOutputError extends Error {}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

function requireString(input: unknown, key: string): string {
  if (!isObj(input) || typeof input[key] !== 'string' || !(input[key] as string).trim()) {
    throw new TaskInputError(`input.${key} must be a non-empty string`);
  }
  return input[key] as string;
}

function requireObject(input: unknown): Obj {
  if (!isObj(input)) throw new TaskInputError('input must be an object');
  return input;
}

export async function jsonTask(
  ctx: TaskContext,
  system: string,
  userText: string,
  schema: Record<string, unknown>,
): Promise<unknown> {
  const contents: GeminiContent[] = [{ role: 'user', parts: [{ text: userText }] }];
  const r = await generate({
    apiKey: ctx.apiKey,
    model: ctx.model,
    system,
    contents,
    jsonSchema: schema,
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    thinkingLevel: 'low',
    signal: ctx.signal,
    fetchImpl: ctx.fetchImpl,
    baseUrl: ctx.baseUrl,
  });
  if (r.finishReason === 'MAX_TOKENS') throw new TaskOutputError('The answer hit the output limit');
  try {
    return parseJsonText(r.text);
  } catch {
    throw new TaskOutputError('The model did not return valid JSON');
  }
}

export type TaskRunner = (input: unknown, ctx: TaskContext) => Promise<unknown>;

export const RUNNERS: Partial<Record<AITask, TaskRunner>> = {
  extractMemo: async (input, ctx) => {
    const text = requireString(input, 'text');
    const raw = await jsonTask(ctx, EXTRACT_MEMO_SYSTEM, `Offering memorandum text:\n<<<\n${text}\n>>>`, EXTRACT_MEMO_SCHEMA);
    return normalizeMemoExtraction(raw);
  },

  draftMemo: async (input, ctx) => {
    const data = requireObject(input);
    const raw = await jsonTask(ctx, DRAFT_MEMO_SYSTEM, `Input JSON:\n${JSON.stringify(data, null, 1)}`, DRAFT_MEMO_SCHEMA);
    const memo = isObj(raw) && typeof raw.memo === 'string' ? raw.memo.trim() : '';
    if (!memo) throw new TaskOutputError('Empty memo');
    return { memo };
  },
};

export type { FunctionDeclaration };
