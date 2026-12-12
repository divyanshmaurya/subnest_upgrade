// Live voice: a spoken conversation that streams both ways between the browser and the speech
// model. The browser never sees the API key. It gets a single-use token that expires, with the
// model, the prompt, the voice and the tools locked in. The tools run in the browser, over the
// same data and code as the typed chat.

import { MAX_LIVE_CONTEXT_CHARS, type LiveToken } from '../shared/aiContract.js';
import { ASK_TOOL_DECLARATIONS } from '../shared/askTools.js';
import { GeminiError } from './gemini.js';
import { CHAT_SYSTEM, CHAT_VOICE_RULES } from './prompts.js';
import { TaskInputError, TaskOutputError, type TaskContext } from './tasks.js';
import { DEFAULT_VOICE } from './voice.js';

export const DEFAULT_LIVE_MODEL = 'gemini-4-live';
const API = 'https://generativelanguage.googleapis.com/v1beta';
export const LIVE_SOCKET = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained';
/** How long one conversation may last, and how long the browser has to open it. */
const SESSION_MS = 15 * 60_000;
const OPEN_MS = 60_000;

export async function runLiveToken(input: unknown, ctx: TaskContext): Promise<LiveToken> {
  const context = (input as { context?: unknown } | null)?.context;
  if (typeof context !== 'string') throw new TaskInputError('input.context must be a string');
  const model = ctx.liveModel ?? DEFAULT_LIVE_MODEL;
  const now = Date.now();
  const res = await (ctx.fetchImpl ?? fetch)(`${API}/auth_tokens`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': ctx.apiKey },
    body: JSON.stringify({
      uses: 1,
      expireTime: new Date(now + SESSION_MS).toISOString(),
      newSessionExpireTime: new Date(now + OPEN_MS).toISOString(),
      bidiGenerateContentSetup: {
        model: `models/${model}`,
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: DEFAULT_VOICE } } },
        },
        systemInstruction: { parts: [{ text: `${CHAT_SYSTEM}${CHAT_VOICE_RULES}\n\nData available through the tools:\n${context.slice(0, MAX_LIVE_CONTEXT_CHARS)}` }] },
        tools: [{ functionDeclarations: ASK_TOOL_DECLARATIONS }],
        inputAudioTranscription: {},
        outputAudioTranscription: {},
      },
    }),
    signal: ctx.signal,
  });
  if (!res.ok) {
    const j = (await res.json().catch(() => null)) as { error?: { status?: string } } | null;
    throw new GeminiError('Live token refused', res.status, j?.error?.status ?? `HTTP_${res.status}`);
  }
  const j = (await res.json()) as { name?: string };
  if (!j.name) throw new TaskOutputError('No live token returned');
  return { token: j.name, model, url: LIVE_SOCKET };
}
