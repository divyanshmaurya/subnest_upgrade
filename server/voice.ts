// Voice for the chat assistant: speech to text (Gemini reads the recorded clip) and text to
// speech (a Gemini speech model). The browser records and plays; the key stays here.

import { MAX_AUDIO_CHARS, MAX_SPEAK_CHARS, type SpeakOutput } from '../shared/aiContract.js';
import { generate, generateWithFallback } from './gemini.js';
import { TRANSCRIBE_PROMPT } from './prompts.js';
import { modelsOf, TaskInputError, TaskOutputError, type TaskContext } from './tasks.js';

export const DEFAULT_TTS_MODEL = 'gemini-3.8-flash-tts';
/** Kore: Gemini's firm, clear female voice. Directed below to an American professional delivery. */
export const DEFAULT_VOICE = 'Kore';
/** Female prebuilt voices the client may pick from. */
export const VOICES = ['Kore', 'Sulafat', 'Erinome', 'Aoede', 'Zephyr', 'Leda'];
/** Style direction for the speech model. */
export const VOICE_STYLE =
  'Read this aloud as a female American professional: a commercial real estate advisor briefing a client. General American accent, calm, confident and warm, measured pace, crisp on numbers. Read only the text after the colon';

/** One model's time limit for a transcription. */
const ATTEMPT_MS = 9_000;

const AUDIO_TYPES = ['audio/wav', 'audio/webm', 'audio/ogg', 'audio/mp3', 'audio/mpeg', 'audio/aac', 'audio/flac', 'audio/m4a', 'audio/mp4'];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

export async function runTranscribe(input: unknown, ctx: TaskContext): Promise<{ text: string }> {
  if (!isObj(input) || typeof input.audio !== 'string' || !input.audio) throw new TaskInputError('input.audio must be base64 audio');
  if (input.audio.length > MAX_AUDIO_CHARS) throw new TaskInputError('The recording is too long');
  if (!/^[A-Za-z0-9+/]+=*$/.test(input.audio)) throw new TaskInputError('input.audio is not base64');
  const mime = typeof input.mimeType === 'string' ? input.mimeType.split(';')[0].trim().toLowerCase() : '';
  if (!AUDIO_TYPES.includes(mime)) throw new TaskInputError('Unsupported audio type');
  const r = await generateWithFallback({
    apiKey: ctx.apiKey,
    contents: [{ role: 'user', parts: [{ inlineData: { mimeType: mime === 'audio/mp4' ? 'audio/m4a' : mime, data: input.audio } }, { text: TRANSCRIBE_PROMPT }] }],
    maxOutputTokens: 1_000,
    thinkingLevel: 'low',
    signal: ctx.signal,
    fetchImpl: ctx.fetchImpl,
    baseUrl: ctx.baseUrl,
  }, { models: modelsOf(ctx), attemptMs: ATTEMPT_MS });
  const text = r.text.trim().replace(/^["“]|["”]$/g, '').trim();
  return { text: text.slice(0, 600) };
}

export async function runSpeak(input: unknown, ctx: TaskContext): Promise<SpeakOutput> {
  if (!isObj(input) || typeof input.text !== 'string' || !input.text.trim()) throw new TaskInputError('input.text must be a non-empty string');
  const text = input.text.trim().slice(0, MAX_SPEAK_CHARS);
  const voice = typeof input.voice === 'string' && VOICES.includes(input.voice) ? input.voice : DEFAULT_VOICE;
  const r = await generate({
    apiKey: ctx.apiKey,
    model: ctx.ttsModel ?? DEFAULT_TTS_MODEL,
    contents: [{ role: 'user', parts: [{ text: `${VOICE_STYLE}: ${text}` }] }],
    maxOutputTokens: 8_000,
    speech: { voiceName: voice },
    signal: ctx.signal,
    fetchImpl: ctx.fetchImpl,
    baseUrl: ctx.baseUrl,
  });
  if (!r.audio) throw new TaskOutputError('No audio returned');
  return { audio: toWav(r.audio.mimeType, r.audio.data), mimeType: 'audio/wav' };
}

/**
 * Speech models return either a WAV file or raw 16-bit PCM (audio/L16 or audio/pcm with a
 * rate parameter, 24 kHz mono by default). Browsers play WAV, so raw PCM gets a header.
 */
export function toWav(mimeType: string, base64: string): string {
  const pcm = Buffer.from(base64, 'base64');
  if (/wav/i.test(mimeType) || pcm.subarray(0, 4).toString('ascii') === 'RIFF') return base64;
  const rate = Number(/rate=(\d+)/i.exec(mimeType)?.[1] ?? 24_000);
  const channels = Number(/channels=(\d+)/i.exec(mimeType)?.[1] ?? 1);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * channels * 2, 28);
  header.writeUInt16LE(channels * 2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]).toString('base64');
}
