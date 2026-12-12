// Ask SubNest on the server: a Gemini function-calling loop over the shared tools.
// The model decides which tools to call; the tools compute every number with the shared
// calculators; the answer lists the rows, inquiries, quotes and formulas the tools returned.

import { MAX_OUTPUT_TOKENS } from '../shared/aiContract.js';
import { ASK_TOOL_DECLARATIONS, describeAskData, runAskTool, type AskData, type AskInput, type AskTurn } from '../shared/askTools.js';
import { dedupeSources } from '../shared/askScript.js';
import { checkNumbersGrounded } from '../shared/grounding.js';
import type { AskAnswer, SourceRef, ToolCallTrace } from '../shared/types.js';
import { generateWithFallback, isModelFailure, type GeminiContent, type GeminiPart } from './gemini.js';
import { ASK_SYSTEM, CHAT_SYSTEM, CHAT_VOICE_RULES } from './prompts.js';
import { modelsOf, TaskInputError, TaskOutputError, type TaskContext } from './tasks.js';

/** Model turns allowed per question (each may call several tools). */
export const MAX_ASK_ROUNDS = 5;
const MAX_CALLS_PER_ROUND = 6;
/** One model's time limit for one step of an answer. */
export const ATTEMPT_MS = 9_000;
/** Chat never fails on an odd reply: it asks for the question again. */
export const REPHRASE = 'I could not put together an answer to that. Could you say it another way, or ask about one building or one topic?';
const MAX_QUESTION_CHARS = 600;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

export function parseAskInput(input: unknown, maxTurns = 3): AskInput {
  if (!isObj(input)) throw new TaskInputError('input must be an object');
  const question = typeof input.question === 'string' ? input.question.trim() : '';
  if (!question) throw new TaskInputError('input.question must be a non-empty string');
  if (question.length > MAX_QUESTION_CHARS) throw new TaskInputError(`input.question is over ${MAX_QUESTION_CHARS} characters`);
  const d = input.data;
  if (!isObj(d) || !Array.isArray(d.buildings) || !Array.isArray(d.suites) || !Array.isArray(d.inquiries) || typeof d.today !== 'string') {
    throw new TaskInputError('input.data is missing buildings, suites, inquiries or today');
  }
  if (d.deal != null && (!isObj(d.deal) || !isObj(d.deal.extraction) || !isObj(d.deal.financing))) {
    throw new TaskInputError('input.data.deal is malformed');
  }
  const history: AskTurn[] = Array.isArray(input.history)
    ? input.history
        .filter((t): t is Obj => isObj(t) && typeof t.question === 'string' && typeof t.answer === 'string')
        .slice(-maxTurns)
        .map((t) => ({ question: String(t.question).slice(0, MAX_QUESTION_CHARS), answer: String(t.answer).slice(0, 1200) }))
    : [];
  return { question, history, data: d as unknown as AskData };
}

function userPrompt(i: AskInput): string {
  const parts = [`Data available through the tools:\n${describeAskData(i.data)}`];
  if (i.history.length) {
    // Earlier answers are context only; tool results are the source of numbers.
    parts.push(`Earlier in this conversation:\n${i.history.map((t) => `Q: ${t.question}\nA: ${t.answer}`).join('\n\n')}`);
  }
  parts.push(`Question: ${i.question}`);
  return parts.join('\n\n');
}

export interface LoopOptions {
  system: string;
  /** Ask refuses answers that used no tool; chat allows them (greetings, definitions). */
  requireTools: boolean;
  maxTurns: number;
}

export function runAsk(input: unknown, ctx: TaskContext): Promise<AskAnswer> {
  return runToolLoop(input, ctx, { system: ASK_SYSTEM, requireTools: true, maxTurns: 3 });
}

export function runChat(input: unknown, ctx: TaskContext): Promise<AskAnswer> {
  const voice = isObj(input) && input.voice === true;
  return runToolLoop(input, ctx, { system: voice ? CHAT_SYSTEM + CHAT_VOICE_RULES : CHAT_SYSTEM, requireTools: false, maxTurns: 8 });
}

async function runToolLoop(input: unknown, ctx: TaskContext, opt: LoopOptions): Promise<AskAnswer> {
  const ask = parseAskInput(input, opt.maxTurns);
  const pin: { model?: string } = {};
  try {
    return await answerOnce(ask, ctx, opt, pin);
  } catch (err) {
    // A model that fails after its tool calls cannot hand over: the thought signatures in the
    // conversation are its own. Start the question again; the failed model is now last in line.
    if (!pin.model || ctx.signal.aborted || !isModelFailure(err)) throw err;
    return answerOnce(ask, ctx, opt, {});
  }
}

async function answerOnce(ask: AskInput, ctx: TaskContext, opt: LoopOptions, pin: { model?: string }): Promise<AskAnswer> {
  const contents: GeminiContent[] = [{ role: 'user', parts: [{ text: userPrompt(ask) }] }];
  const sources: SourceRef[] = [];
  const toolCalls: ToolCallTrace[] = [];
  const results: unknown[] = [];

  for (let round = 0; round < MAX_ASK_ROUNDS; round++) {
    const r = await generateWithFallback({
      apiKey: ctx.apiKey,
      system: opt.system,
      contents,
      tools: ASK_TOOL_DECLARATIONS,
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      thinkingLevel: 'low',
      signal: ctx.signal,
      fetchImpl: ctx.fetchImpl,
      baseUrl: ctx.baseUrl,
    }, { models: pin.model ? [pin.model] : modelsOf(ctx), attemptMs: ATTEMPT_MS });
    pin.model = r.model;

    if (r.functionCalls.length === 0) {
      const answer = r.text.trim();
      if (!answer && !opt.requireTools) return rephrase(toolCalls);
      if (r.finishReason === 'MAX_TOKENS') throw new TaskOutputError('The answer hit the output limit');
      if (!answer) throw new TaskOutputError('Empty answer');
      // An answer with no tool call cannot be grounded in the data, unless it says the data lacks it.
      const declined = /doesn['’]t contain|does not contain|no offering memo|not in the (app'?s )?data/i.test(answer);
      if (opt.requireTools && toolCalls.length === 0 && !declined) throw new TaskOutputError('Answered without using the data');
      return {
        answer,
        answered: !declined,
        sources: dedupeSources(sources),
        toolCalls,
        grounding: checkNumbersGrounded(answer, { question: ask.question, history: ask.history, results }),
      };
    }

    // Send the model's turn back unchanged (it carries thought signatures), then the results.
    contents.push(r.content);
    const responses: GeminiPart[] = r.functionCalls.slice(0, MAX_CALLS_PER_ROUND).map((call) => {
      const out = runAskTool(call.name, call.args, ask.data);
      toolCalls.push({ name: call.name, args: call.args });
      sources.push(...out.sources);
      results.push(out.result);
      return { functionResponse: { ...(call.id ? { id: call.id } : {}), name: call.name, response: { result: out.result } } };
    });
    contents.push({ role: 'user', parts: responses });
  }
  if (!opt.requireTools) return rephrase(toolCalls);
  throw new TaskOutputError('Too many tool calls');
}

const rephrase = (toolCalls: ToolCallTrace[]): AskAnswer => ({ answer: REPHRASE, answered: false, sources: [], toolCalls, grounding: { checked: 0, ungrounded: [] } });
