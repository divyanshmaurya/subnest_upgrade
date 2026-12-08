import { afterEach, describe, expect, it } from 'vitest';
import { handler } from '../amplify/functions/ai/handler.js';

const ev = (body: unknown, headers: Record<string, string> = {}, b64 = false) => {
  const raw = JSON.stringify(body);
  return {
    headers: { host: 'abc.lambda-url.us-east-1.on.aws', origin: 'https://subnest.ai', 'content-type': 'application/json', ...headers },
    body: b64 ? Buffer.from(raw).toString('base64') : raw,
    isBase64Encoded: b64,
    requestContext: { http: { method: 'POST', sourceIp: '7.7.7.7' } },
  };
};

describe('AWS Lambda adapter', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('answers the ping from an allowed origin, including base64 bodies', async () => {
    process.env.ALLOWED_ORIGINS = 'https://subnest.ai';
    const r = await handler(ev({ task: 'ping', input: {} }, {}, true));
    expect(r.statusCode).toBe(200);
    expect(JSON.parse(r.body)).toMatchObject({ ok: true, data: { live: false } });
  });

  it('refuses other origins and unsigned AI calls', async () => {
    process.env.ALLOWED_ORIGINS = 'https://subnest.ai';
    process.env.SUPABASE_URL = 'https://x.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'anon';
    expect((await handler(ev({ task: 'ping', input: {} }, { origin: 'https://evil.example' }))).statusCode).toBe(403);
    expect((await handler(ev({ task: 'chat', input: {} }))).statusCode).toBe(401);
  });
});
