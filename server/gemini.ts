// Minimal Gemini REST client (generateContent). No SDK, so it runs on any host with fetch.
// Notes from Google's current docs:
// - temperature / topP / topK are ignored or rejected by recent models, so they are never sent.
// - Thinking is controlled with generationConfig.thinkingConfig.thinkingLevel; thought tokens
//   count against maxOutputTokens.
// - For function calling, the model's turn must be sent back unchanged (it carries thought
//   signatures), and each functionResponse echoes the call's id.

export const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';

export interface GeminiPart {
  text?: string;
  thought?: boolean;
  /** Audio or other media, base64. Requests send it; speech models return it. */
  inlineData?: { mimeType: string; data: string };
  thoughtSignature?: string;
  functionCall?: { id?: string; name: string; args?: Record<string, unknown> };
  functionResponse?: { id?: string; name: string; response: Record<string, unknown> };
}

export interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

export interface FunctionDeclaration {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface GeminiRequest {
  apiKey: string;
  model: string;
  /** Omitted for speech models, which do not take a system instruction. */
  system?: string;
  contents: GeminiContent[];
  maxOutputTokens: number;
  /** JSON Schema for structured output; omit for free text. */
  jsonSchema?: Record<string, unknown>;
  tools?: FunctionDeclaration[];
  thinkingLevel?: 'low' | 'medium' | 'high';
  /** Speech synthesis: ask for audio in a prebuilt voice. */
  speech?: { voiceName: string };
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  /** Override the API base URL (testing or a proxy). */
  baseUrl?: string;
}

export interface GeminiResult {
  content: GeminiContent;
  text: string;
  functionCalls: { id?: string; name: string; args: Record<string, unknown> }[];
  finishReason: string;
  /** The first media part of the answer (speech models). */
  audio: { mimeType: string; data: string } | null;
}

export class GeminiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
  }
}

function buildBody(req: GeminiRequest, compat: boolean): Record<string, unknown> {
  const generationConfig: Record<string, unknown> = { maxOutputTokens: req.maxOutputTokens };
  if (req.jsonSchema) {
    generationConfig.responseMimeType = 'application/json';
    if (!compat) generationConfig.responseJsonSchema = req.jsonSchema;
  }
  if (!compat && req.thinkingLevel) generationConfig.thinkingConfig = { thinkingLevel: req.thinkingLevel };
  if (req.speech) {
    generationConfig.responseModalities = ['AUDIO'];
    generationConfig.speechConfig = { voiceConfig: { prebuiltVoiceConfig: { voiceName: req.speech.voiceName } } };
  }
  const body: Record<string, unknown> = { contents: req.contents, generationConfig };
  if (req.system) body.systemInstruction = { parts: [{ text: req.system }] };
  if (req.tools?.length) body.tools = [{ functionDeclarations: req.tools }];
  return body;
}

async function post(req: GeminiRequest, compat: boolean): Promise<Response> {
  const f = req.fetchImpl ?? fetch;
  return f(`${req.baseUrl || GEMINI_ENDPOINT}/${encodeURIComponent(req.model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': req.apiKey },
    body: JSON.stringify(buildBody(req, compat)),
    signal: req.signal,
  });
}

async function errorFrom(res: Response): Promise<GeminiError> {
  let code = `HTTP_${res.status}`;
  try {
    const j = (await res.json()) as { error?: { status?: string } };
    if (j.error?.status) code = j.error.status;
  } catch {
    /* ignore */
  }
  // The message deliberately excludes the upstream body, which could echo user content.
  return new GeminiError(`Gemini request failed (${code})`, res.status, code);
}

export async function generate(req: GeminiRequest): Promise<GeminiResult> {
  let res = await post(req, false);
  // If a model rejects newer config fields (schema or thinking level), retry once with the
  // smallest config: JSON mime type only, the schema still described in the prompt.
  if (res.status === 400) res = await post(req, true);
  if (!res.ok) throw await errorFrom(res);

  const json = (await res.json()) as {
    candidates?: { content?: GeminiContent; finishReason?: string }[];
    promptFeedback?: { blockReason?: string };
  };
  const cand = json.candidates?.[0];
  if (!cand?.content) {
    throw new GeminiError('Gemini returned no content', 502, json.promptFeedback?.blockReason ?? 'NO_CONTENT');
  }
  const parts = cand.content.parts ?? [];
  const text = parts
    .filter((p) => typeof p.text === 'string' && !p.thought)
    .map((p) => p.text)
    .join('');
  const functionCalls = parts
    .filter((p) => p.functionCall)
    .map((p) => ({ id: p.functionCall!.id, name: p.functionCall!.name, args: p.functionCall!.args ?? {} }));
  const media = parts.find((p) => p.inlineData?.data)?.inlineData ?? null;
  return {
    content: { role: 'model', parts },
    text,
    functionCalls,
    finishReason: cand.finishReason ?? 'UNKNOWN',
    audio: media,
  };
}

// ------------------------------------------------------------------ model fallback

/** A model that just failed goes to the back of the list for this long. */
export const COOL_DOWN_MS = 120_000;
const coolUntil = new Map<string, number>();

/** Tests only. */
export function __resetCoolDown() {
  coolUntil.clear();
}

/** The models to try, in order: any that failed in the last two minutes go last. */
export function modelOrder(models: string[], now = Date.now()): string[] {
  const list = [...new Set(models.filter(Boolean))];
  const cool = (m: string) => (coolUntil.get(m) ?? 0) > now;
  return [...list.filter((m) => !cool(m)), ...list.filter(cool)];
}

/** Worth trying another model: overloaded, over quota, slow, retired, unreachable or an empty reply. */
export function isModelFailure(err: unknown): boolean {
  if (err instanceof GeminiError) return err.status === 429 || err.status === 404 || err.status >= 500;
  return err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError' || err instanceof TypeError);
}

/**
 * generate() across a list of models. Each attempt may have its own time limit, so one slow
 * model cannot use up the whole request. Throws the first error when every model fails.
 */
export async function generateWithFallback(
  req: Omit<GeminiRequest, 'model'>,
  opt: { models: string[]; attemptMs?: number },
): Promise<GeminiResult & { model: string }> {
  let first: unknown;
  for (const model of modelOrder(opt.models)) {
    const limit = opt.attemptMs ? AbortSignal.timeout(opt.attemptMs) : null;
    const signal = limit ? (req.signal ? AbortSignal.any([req.signal, limit]) : limit) : req.signal;
    try {
      return { ...(await generate({ ...req, model, signal })), model };
    } catch (err) {
      first ??= err;
      if (req.signal?.aborted || !isModelFailure(err)) throw err;
      coolUntil.set(model, Date.now() + COOL_DOWN_MS);
    }
  }
  if (first instanceof Error && !(first instanceof GeminiError) && /Abort|Timeout/.test(first.name)) throw new GeminiError('The model took too long', 503, 'TIMEOUT');
  throw first ?? new GeminiError('No model configured', 503, 'NO_MODEL');
}

/** Parse a JSON answer, tolerating a ```json fence. */
export function parseJsonText(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  return JSON.parse(t);
}
