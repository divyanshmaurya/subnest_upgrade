import { describe, expect, it, vi } from 'vitest';
import { handleAIRequest, type AIRequest } from '../server/core.js';
import { RateLimiter, isSameOrigin } from '../server/guards.js';
import { MAX_INPUT_CHARS } from '../shared/aiContract.js';
import { SAMPLE_MEMO_TEXT } from './fixtures/sampleMemo.js';

const ENV = { GEMINI_API_KEY: 'test-key' };
const HEADERS = { host: 'subnest.ai', origin: 'https://subnest.ai' };

function post(body: unknown, headers: Record<string, string> = HEADERS): AIRequest {
  return { method: 'POST', headers, body, ip: '1.2.3.4' };
}

function geminiReply(obj: unknown, finishReason = 'STOP') {
  return new Response(
    JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(obj) }] }, finishReason }] }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

const fresh = () => ({ limiter: new RateLimiter(100, 60_000), log: vi.fn() });

describe('request guards', () => {
  it('accepts POST only', async () => {
    const r = await handleAIRequest({ ...post({ task: 'ping' }), method: 'GET' }, ENV, fresh());
    expect(r.status).toBe(405);
    expect(r.headers.Allow).toBe('POST');
  });

  it('rejects cross-origin and origin-less requests', async () => {
    expect((await handleAIRequest(post({ task: 'ping' }, { host: 'subnest.ai', origin: 'https://evil.example' }), ENV, fresh())).status).toBe(403);
    expect((await handleAIRequest(post({ task: 'ping' }, { host: 'subnest.ai' }), ENV, fresh())).status).toBe(403);
    expect(isSameOrigin({ host: 'subnest.ai', 'sec-fetch-site': 'same-origin' })).toBe(true);
    expect(isSameOrigin({ host: 'x.vercel.app', origin: 'https://subnest.ai' }, ['https://subnest.ai'])).toBe(true);
  });

  it('caps input size', async () => {
    const r = await handleAIRequest(post({ task: 'extractMemo', input: { text: 'x'.repeat(MAX_INPUT_CHARS + 1) } }), ENV, fresh());
    expect(r.status).toBe(413);
  });

  it('rate-limits per IP', async () => {
    const deps = { limiter: new RateLimiter(2, 60_000), log: vi.fn(), now: () => 1_000 };
    expect((await handleAIRequest(post({ task: 'ping' }), ENV, deps)).status).toBe(200);
    expect((await handleAIRequest(post({ task: 'ping' }), ENV, deps)).status).toBe(200);
    const third = await handleAIRequest(post({ task: 'ping' }), ENV, deps);
    expect(third.status).toBe(429);
    expect(Number(third.headers['Retry-After'])).toBeGreaterThan(0);
  });

  it('rejects unknown tasks', async () => {
    expect((await handleAIRequest(post({ task: 'deleteEverything' }), ENV, fresh())).status).toBe(400);
  });
});

describe('ping and configuration', () => {
  it('reports live false without a key, and does not call Gemini', async () => {
    const fetchImpl = vi.fn();
    const r = await handleAIRequest(post({ task: 'ping', input: {} }), {}, { ...fresh(), fetchImpl });
    expect(r.body).toEqual({ ok: true, data: { live: false, model: 'gemini-3.8-flash' } });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('honours GEMINI_MODEL', async () => {
    const r = await handleAIRequest(post({ task: 'ping' }), { ...ENV, GEMINI_MODEL: 'gemini-x' }, fresh());
    expect((r.body.data as { model: string }).model).toBe('gemini-x');
  });

  it('returns 503 for real tasks without a key', async () => {
    const r = await handleAIRequest(post({ task: 'extractMemo', input: { text: 'hello' } }), {}, fresh());
    expect(r.status).toBe(503);
  });
});

describe('extractMemo via Gemini', () => {
  it('sends a JSON-schema request with the key in a header, no sampling params, capped output', async () => {
    const fetchImpl = vi.fn(async () =>
      geminiReply({
        fields: { askingPrice: { value: '$118,000,000', quote: 'Asking Price: $118,000,000', confidence: 'high' } },
        rentRoll: [{ suite: '600', floor: '6', tenant: 'Vacant', vacant: true, sf: '14,500', rentPsf: null, leaseStart: null, leaseEnd: null, quote: '600 | 6 | Vacant', confidence: 'high' }],
      }),
    );
    const r = await handleAIRequest(post({ task: 'extractMemo', input: { text: SAMPLE_MEMO_TEXT } }), ENV, { ...fresh(), fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(r.status).toBe(200);
    const data = r.body.data as { fields: Record<string, { value: unknown }>; rentRoll: { sf: number; vacant: boolean }[] };
    expect(data.fields.askingPrice.value).toBe(118_000_000);
    expect(data.fields.statedNoi.value).toBeNull();
    expect(data.rentRoll[0]).toMatchObject({ sf: 14_500, vacant: true });

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/models/gemini-3.8-flash:generateContent');
    expect(url).not.toContain('test-key');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('test-key');
    const sent = JSON.parse(init.body as string);
    expect(sent.generationConfig.maxOutputTokens).toBeLessThanOrEqual(4096);
    expect(sent.generationConfig.responseMimeType).toBe('application/json');
    expect(sent.generationConfig.responseJsonSchema).toBeTruthy();
    expect(sent.generationConfig.temperature).toBeUndefined();
    expect(sent.generationConfig.topP).toBeUndefined();
    expect(sent.generationConfig.topK).toBeUndefined();
    expect(sent.systemInstruction.parts[0].text).toContain('copied exactly');
  });

  it('retries once with a minimal config when the model rejects a field', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { status: 'INVALID_ARGUMENT' } }), { status: 400 }))
      .mockResolvedValueOnce(geminiReply({ fields: {}, rentRoll: [] }));
    const r = await handleAIRequest(post({ task: 'extractMemo', input: { text: 'doc' } }), ENV, { ...fresh(), fetchImpl });
    expect(r.status).toBe(200);
    const second = JSON.parse((fetchImpl.mock.calls[1][1] as RequestInit).body as string);
    expect(second.generationConfig.responseJsonSchema).toBeUndefined();
    expect(second.generationConfig.thinkingConfig).toBeUndefined();
  });

  it('maps upstream errors to 502 and never logs the document', async () => {
    const log = vi.fn();
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ error: { status: 'INTERNAL' } }), { status: 500 }));
    const r = await handleAIRequest(post({ task: 'extractMemo', input: { text: 'SECRET DEAL TEXT' } }), ENV, {
      limiter: new RateLimiter(100, 60_000),
      log,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(r.status).toBe(502);
    expect(r.body.error).toBe('AI request failed (INTERNAL)');
    expect(log).toHaveBeenCalled();
    for (const call of log.mock.calls) expect(String(call[0])).not.toContain('SECRET');
  });

  it('keeps 503 from the model so the client retries, and names a rejected key', async () => {
    const busy = vi.fn(async () => new Response(JSON.stringify({ error: { status: 'UNAVAILABLE' } }), { status: 503 }));
    const r1 = await handleAIRequest(post({ task: 'extractMemo', input: { text: 'doc' } }), ENV, { ...fresh(), fetchImpl: busy as unknown as typeof fetch });
    expect(r1.status).toBe(503);
    const denied = vi.fn(async () => new Response(JSON.stringify({ error: { status: 'PERMISSION_DENIED', message: 'echo SECRET' } }), { status: 403 }));
    const r2 = await handleAIRequest(post({ task: 'extractMemo', input: { text: 'doc' } }), ENV, { ...fresh(), fetchImpl: denied as unknown as typeof fetch });
    expect(r2.status).toBe(502);
    expect(r2.body.error).toBe('AI request failed (PERMISSION_DENIED)');
    expect(r2.body.error).not.toContain('SECRET');
  });

  it('treats a truncated answer as unusable', async () => {
    const fetchImpl = vi.fn(async () => geminiReply({ fields: {} }, 'MAX_TOKENS'));
    const r = await handleAIRequest(post({ task: 'extractMemo', input: { text: 'doc' } }), ENV, { ...fresh(), fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(r.status).toBe(502);
  });

  it('times out with 504', async () => {
    const fetchImpl = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_, reject) => {
          init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        }),
    );
    const r = await handleAIRequest(post({ task: 'extractMemo', input: { text: 'doc' } }), ENV, {
      ...fresh(),
      fetchImpl: fetchImpl as unknown as typeof fetch,
      deadlineMs: 20,
    });
    expect(r.status).toBe(504);
  });
});

describe('network failures', () => {
  it('reports an unreachable AI host as 502, not an internal error', async () => {
    const log = vi.fn();
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
    const r = await handleAIRequest(post({ task: 'extractInquiry', input: { id: 'x', text: 'We need 5,000 SF' } }), ENV, { limiter: new RateLimiter(100, 60_000), log, fetchImpl });
    expect(r.status).toBe(502);
    expect(log.mock.calls[0][0]).toContain('error=unreachable');
    expect(log.mock.calls[0][0]).not.toContain('5,000');
  });
});
