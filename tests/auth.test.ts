import { describe, expect, it, vi } from 'vitest';
import { handleAIRequest, type AIRequest } from '../server/core.js';
import { RateLimiter } from '../server/guards.js';
import { bearerToken } from '../server/auth.js';
import { DEFAULT_VOICE, VOICE_STYLE, VOICES } from '../server/voice.js';
import { initialsOf } from '../src/state/Workspace.js';

const ENV = { GEMINI_API_KEY: 'k', SUPABASE_URL: 'https://proj.supabase.co/', SUPABASE_ANON_KEY: 'anon' };
const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1MSJ9.sig-' + Math.random().toString(36).slice(2);
const req = (body: unknown, auth?: string): AIRequest => ({
  method: 'POST',
  headers: { host: 'subnest.ai', origin: 'https://subnest.ai', ...(auth ? { authorization: auth } : {}) },
  body,
  ip: '9.9.9.9',
});
const ok = (parts: unknown[]) => new Response(JSON.stringify({ candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP' }] }), { status: 200 });
const deps = (authFetch: typeof fetch, fetchImpl?: typeof fetch) => ({ limiter: new RateLimiter(100, 60_000), log: vi.fn(), authFetch, fetchImpl });

describe('AI endpoint sign-in', () => {
  it('ping works signed out (it only says whether AI is set up)', async () => {
    const authFetch = vi.fn();
    const r = await handleAIRequest(req({ task: 'ping', input: {} }), ENV, deps(authFetch));
    expect(r.status).toBe(200);
    expect(authFetch).not.toHaveBeenCalled();
  });

  it('refuses AI tasks without a session token', async () => {
    const r = await handleAIRequest(req({ task: 'speak', input: { text: 'hi' } }), ENV, deps(vi.fn()));
    expect(r.status).toBe(401);
  });

  it('refuses a token Supabase rejects', async () => {
    const authFetch = vi.fn().mockResolvedValue(new Response('{}', { status: 401 }));
    const r = await handleAIRequest(req({ task: 'speak', input: { text: 'hi' } }, `Bearer ${TOKEN}x`), ENV, deps(authFetch));
    expect(r.status).toBe(401);
  });

  it('accepts a valid token, checks it with Supabase once, then caches it', async () => {
    const authFetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: 'user-1' }), { status: 200 }));
    const fetchImpl = vi.fn().mockImplementation(async () => ok([{ inlineData: { mimeType: 'audio/L16;rate=24000', data: Buffer.alloc(48).toString('base64') } }]));
    for (let i = 0; i < 2; i++) {
      const r = await handleAIRequest(req({ task: 'speak', input: { text: 'hi' } }, `Bearer ${TOKEN}`), ENV, deps(authFetch, fetchImpl));
      expect(r.status).toBe(200);
    }
    expect(authFetch).toHaveBeenCalledTimes(1);
    const [url, init] = authFetch.mock.calls[0];
    expect(url).toBe('https://proj.supabase.co/auth/v1/user');
    expect(init.headers).toMatchObject({ apikey: 'anon', Authorization: `Bearer ${TOKEN}` });
  });

  it('needs no token when Supabase is not configured', async () => {
    const fetchImpl = vi.fn().mockImplementation(async () => ok([{ inlineData: { mimeType: 'audio/wav', data: Buffer.from('RIFF0000').toString('base64') } }]));
    const r = await handleAIRequest(req({ task: 'speak', input: { text: 'hi' } }), { GEMINI_API_KEY: 'k' }, deps(vi.fn(), fetchImpl));
    expect(r.status).toBe(200);
  });

  it('parses only well-formed bearer headers', () => {
    expect(bearerToken({ authorization: `Bearer ${TOKEN}` })).toBe(TOKEN);
    expect(bearerToken({ authorization: 'Basic abc' })).toBeNull();
    expect(bearerToken({ authorization: 'Bearer short' })).toBeNull();
    expect(bearerToken({})).toBeNull();
  });
});

describe('assistant voice', () => {
  it('is a female voice directed to an American professional delivery', async () => {
    expect(DEFAULT_VOICE).toBe('Kore');
    expect(VOICES).not.toContain('Puck');
    expect(VOICE_STYLE).toMatch(/female American professional/);
    const fetchImpl = vi.fn().mockImplementation(async () => ok([{ inlineData: { mimeType: 'audio/wav', data: Buffer.from('RIFF0000').toString('base64') } }]));
    await handleAIRequest(req({ task: 'speak', input: { text: 'Cap rate is 6.1%.', voice: 'Charon' } }), { GEMINI_API_KEY: 'k' }, deps(vi.fn(), fetchImpl));
    const sent = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(sent.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe('Kore');
    expect(sent.contents[0].parts[0].text).toContain('General American accent');
    expect(sent.contents[0].parts[0].text).toMatch(/Cap rate is 6\.1%\.$/);
  });
});

describe('initials', () => {
  it('uses first and last names, or the email', () => {
    expect(initialsOf('Jordan Lee Park')).toBe('JP');
    expect(initialsOf('Sam')).toBe('SA');
    expect(initialsOf('', 'kim@firm.com')).toBe('K');
  });
});
