import { describe, expect, it, vi } from 'vitest';
import { handleAIRequest, type AIRequest } from '../server/core.js';
import { RateLimiter } from '../server/guards.js';
import { toWav } from '../server/voice.js';
import { MAX_AUDIO_CHARS } from '../shared/aiContract.js';
import { runAskTool, type AskData } from '../shared/askTools.js';
import { chatFallback } from '../src/lib/chatFallback.js';
import { downsample, toSpeech } from '../src/lib/voice.js';
import { BUILDINGS, SUITES } from './fixtures/portfolio.js';
import { SAMPLE_PIPELINE } from './fixtures/pipeline.js';

const ENV = { GEMINI_API_KEY: 'test-key', GEMINI_TTS_MODEL: 'tts-model' };
const post = (body: unknown): AIRequest => ({ method: 'POST', headers: { host: 'subnest.ai', origin: 'https://subnest.ai' }, body, ip: '1.2.3.4' });
const deps = (fetchImpl?: typeof fetch) => ({ limiter: new RateLimiter(100, 60_000), log: vi.fn(), fetchImpl });
const gemini = (parts: unknown[]) =>
  new Response(JSON.stringify({ candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });

const data = (): AskData => ({ today: '2026-12-01', deal: null, buildings: BUILDINGS, suites: SUITES, inquiries: [], pipeline: SAMPLE_PIPELINE.map((d) => ({ ...d, approval: null })) });

describe('chat task', () => {
  it('allows a conversational answer without a tool call, and uses the voice rules', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(gemini([{ text: 'Debt yield is NOI divided by the loan amount.' }]));
    const r = await handleAIRequest(post({ task: 'chat', input: { question: 'What is debt yield?', history: [], data: data(), voice: true } }), ENV, deps(fetchImpl));
    expect(r.status).toBe(200);
    expect((r.body.data as { answer: string }).answer).toContain('Debt yield');
    const sent = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(sent.systemInstruction.parts[0].text).toContain('read aloud');
    expect(sent.tools[0].functionDeclarations.some((d: { name: string }) => d.name === 'listPipelineDeals')).toBe(true);
  });

  it('keeps up to six earlier turns', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(gemini([{ text: 'Sure.' }]));
    const history = Array.from({ length: 9 }, (_, i) => ({ question: `q${i}`, answer: `a${i}` }));
    await handleAIRequest(post({ task: 'chat', input: { question: 'And?', history, data: data() } }), ENV, deps(fetchImpl));
    const prompt = JSON.parse(fetchImpl.mock.calls[0][1].body).contents[0].parts[0].text as string;
    expect(prompt).toContain('Q: q8');
    expect(prompt).not.toContain('Q: q0');
  });
});

describe('pipeline tool', () => {
  it('computes cap rates and open totals from the deals', () => {
    const out = runAskTool('listPipelineDeals', {}, data()).result as { totals: { openDeals: number; openVolume: string }; deals: { capRate: string }[] };
    expect(out.totals.openDeals).toBe(SAMPLE_PIPELINE.filter((d) => ['Screening', 'Underwriting', 'IC review', 'LOI'].includes(d.stage)).length);
    expect(out.deals).toHaveLength(SAMPLE_PIPELINE.length);
    expect(out.deals[0].capRate).toMatch(/%$/);
    expect(runAskTool('listPipelineDeals', {}, { ...data(), pipeline: [] }).result).toHaveProperty('error');
  });

  it('answers pipeline questions in Demo mode with checked numbers', () => {
    const fb = chatFallback({ question: 'How is the pipeline looking?', history: [], data: data() });
    expect(fb.data.answered).toBe(true);
    expect(fb.data.grounding.ungrounded).toEqual([]);
    expect(chatFallback({ question: 'Write me a poem', history: [], data: data() }).data.answered).toBe(false);
  });
});

describe('voice tasks', () => {
  it('transcribes a clip sent as inline audio', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(gemini([{ text: ' "What is the cap rate?" ' }]));
    const r = await handleAIRequest(post({ task: 'transcribe', input: { audio: 'UklGRg==', mimeType: 'audio/wav' } }), ENV, deps(fetchImpl));
    expect(r.body.data).toEqual({ text: 'What is the cap rate?' });
    const part = JSON.parse(fetchImpl.mock.calls[0][1].body).contents[0].parts[0];
    expect(part.inlineData).toEqual({ mimeType: 'audio/wav', data: 'UklGRg==' });
  });

  it('accepts clips larger than the text cap but refuses oversized or bad audio', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(gemini([{ text: 'hi' }]));
    const big = 'A'.repeat(200_000);
    expect((await handleAIRequest(post({ task: 'transcribe', input: { audio: big, mimeType: 'audio/wav' } }), ENV, deps(fetchImpl))).status).toBe(200);
    expect((await handleAIRequest(post({ task: 'transcribe', input: { audio: 'A'.repeat(MAX_AUDIO_CHARS + 3_000), mimeType: 'audio/wav' } }), ENV, deps(fetchImpl))).status).toBe(413);
    expect((await handleAIRequest(post({ task: 'transcribe', input: { audio: 'AAAA', mimeType: 'video/mp4' } }), ENV, deps(fetchImpl))).status).toBe(400);
    expect((await handleAIRequest(post({ task: 'chat', input: { question: 'x'.repeat(110_000), history: [], data: data() } }), ENV, deps(fetchImpl))).status).toBe(413);
  });

  it('speaks with the speech model and returns WAV', async () => {
    const pcm = Buffer.alloc(480).toString('base64');
    const fetchImpl = vi.fn().mockResolvedValue(gemini([{ inlineData: { mimeType: 'audio/L16;codec=pcm;rate=24000', data: pcm } }]));
    const r = await handleAIRequest(post({ task: 'speak', input: { text: 'Hello there', voice: 'Sulafat' } }), ENV, deps(fetchImpl));
    expect(r.status).toBe(200);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toContain('/tts-model:generateContent');
    const sent = JSON.parse(init.body);
    expect(sent.generationConfig.responseModalities).toEqual(['AUDIO']);
    expect(sent.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe('Sulafat');
    expect(sent.systemInstruction).toBeUndefined();
    // Anything else in the text would be read out.
    expect(sent.contents[0].parts).toEqual([{ text: 'Hello there' }]);
    const wav = Buffer.from((r.body.data as { audio: string }).audio, 'base64');
    expect(wav.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(wav.readUInt32LE(24)).toBe(24_000);
    expect(wav.length).toBe(44 + 480);
  });

  it('passes WAV through unchanged and reports a missing voice as a bad answer', async () => {
    const riff = Buffer.from('RIFFxxxxWAVE').toString('base64');
    expect(toWav('audio/wav', riff)).toBe(riff);
    const fetchImpl = vi.fn().mockResolvedValue(gemini([{ text: 'no audio' }]));
    expect((await handleAIRequest(post({ task: 'speak', input: { text: 'Hi' } }), ENV, deps(fetchImpl))).status).toBe(502);
  });
});

describe('voice helpers', () => {
  it('downsamples and turns markdown into speakable text', () => {
    expect(downsample(new Float32Array([1, 1, 1, 0, 0, 0]), 48_000, 16_000)).toEqual(new Float32Array([1, 0]));
    expect(toSpeech('The cap rate is **6.43%**.\n- one\n- two')).toBe('The cap rate is 6.43%. one. two.');
  });
});
