// One runner per AI task. Each builds the prompt from its server-side template, calls Gemini,
// and normalizes the output before it goes back to the browser.

import type { AITask } from '../shared/aiContract.js';
import { MAX_OUTPUT_TOKENS } from '../shared/aiContract.js';
import { normalizeInquiryExtraction, normalizeMemoExtraction } from '../shared/normalize.js';
import { generateWithFallback, parseJsonText, type FunctionDeclaration, type GeminiContent } from './gemini.js';
import {
  DRAFT_MEMO_SCHEMA,
  DRAFT_MEMO_SYSTEM,
  DRAFT_REPLY_SCHEMA,
  DRAFT_REPLY_SYSTEM,
  EXTRACT_INQUIRY_SCHEMA,
  EXTRACT_INQUIRY_SYSTEM,
  EXTRACT_MEMO_SCHEMA,
  EXTRACT_MEMO_SYSTEM,
  PARSE_BUILDING_QUERY_SCHEMA,
  PARSE_BUILDING_QUERY_SYSTEM,
} from './prompts.js';
import { normalizeBuildingQuery } from '../shared/buildingQuery.js';

export interface TaskContext {
  apiKey: string;
  /** The main model. */
  model: string;
  /** Tried in order when the main model is overloaded, slow or out of quota. */
  fallbackModels?: string[];
  signal: AbortSignal;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
  /** Speech model for the speak task. */
  ttsModel?: string;
  /** Model for live voice sessions. */
  liveModel?: string;
}

export const modelsOf = (ctx: TaskContext): string[] => [ctx.model, ...(ctx.fallbackModels ?? [])];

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
  const r = await generateWithFallback({
    apiKey: ctx.apiKey,
    system,
    contents,
    jsonSchema: schema,
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    thinkingLevel: 'low',
    signal: ctx.signal,
    fetchImpl: ctx.fetchImpl,
    baseUrl: ctx.baseUrl,
  }, { models: modelsOf(ctx) });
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

  extractInquiry: async (input, ctx) => {
    const text = requireString(input, 'text');
    const raw = await jsonTask(ctx, EXTRACT_INQUIRY_SYSTEM, `Inquiry:\n<<<\n${text}\n>>>`, EXTRACT_INQUIRY_SCHEMA);
    return normalizeInquiryExtraction(raw);
  },

  parseBuildingQuery: async (input, ctx) => {
    const data = requireObject(input);
    const text = requireString(data, 'text');
    if (text.length > 500) throw new TaskInputError('input.text is too long');
    const c = requireObject(data.context);
    if (!Array.isArray(c.submarkets)) throw new TaskInputError('input.context must list submarkets');
    const submarkets = c.submarkets.filter((x): x is string => typeof x === 'string').slice(0, 200);
    const raw = await jsonTask(ctx, PARSE_BUILDING_QUERY_SYSTEM, `Context:\n${JSON.stringify({ submarkets })}\n\nQuestion:\n<<<\n${text}\n>>>`, PARSE_BUILDING_QUERY_SCHEMA);
    return normalizeBuildingQuery(raw, { submarkets });
  },

  ask: (input, ctx) => import('./ask.js').then((m) => m.runAsk(input, ctx)),
  chat: (input, ctx) => import('./ask.js').then((m) => m.runChat(input, ctx)),
  transcribe: (input, ctx) => import('./voice.js').then((m) => m.runTranscribe(input, ctx)),
  liveToken: (input, ctx) => import('./live.js').then((m) => m.runLiveToken(input, ctx)),
  speak: (input, ctx) => import('./voice.js').then((m) => m.runSpeak(input, ctx)),

  draftReply: async (input, ctx) => {
    const data = requireObject(input);
    const languageCode = typeof data.languageCode === 'string' ? data.languageCode : 'en';
    const raw = await jsonTask(ctx, DRAFT_REPLY_SYSTEM, `Input JSON:\n${JSON.stringify(data, null, 1)}`, DRAFT_REPLY_SCHEMA);
    if (!isObj(raw) || typeof raw.reply !== 'string' || !raw.reply.trim()) throw new TaskOutputError('Empty reply');
    const reply = raw.reply.trim();
    const replyEnglish = typeof raw.replyEnglish === 'string' && raw.replyEnglish.trim() ? raw.replyEnglish.trim() : reply;
    return { subject: typeof raw.subject === 'string' ? raw.subject.trim() : '', reply, replyEnglish, languageCode };
  },
};

export type { FunctionDeclaration };
