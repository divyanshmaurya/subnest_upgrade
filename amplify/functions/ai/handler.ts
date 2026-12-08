// Lambda function URL adapter for POST /api/ai. All logic lives in server/core.ts, shared
// with the Vercel function and the dev server.
import { handleAIRequest } from '../../../server/core.js';

interface UrlEvent {
  headers?: Record<string, string | undefined>;
  body?: string;
  isBase64Encoded?: boolean;
  requestContext?: { http?: { method?: string; sourceIp?: string } };
}

export const handler = async (event: UrlEvent) => {
  const raw = event.body ? (event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body) : '';
  const result = await handleAIRequest(
    { method: event.requestContext?.http?.method ?? 'GET', headers: event.headers ?? {}, body: raw, ip: event.requestContext?.http?.sourceIp ?? 'unknown' },
    {
      GEMINI_API_KEY: process.env.GEMINI_API_KEY,
      GEMINI_MODEL: process.env.GEMINI_MODEL || undefined,
      GEMINI_TTS_MODEL: process.env.GEMINI_TTS_MODEL || undefined,
      ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,
      SUPABASE_URL: process.env.SUPABASE_URL || undefined,
      SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY || undefined,
    },
  );
  return { statusCode: result.status, headers: result.headers, body: JSON.stringify(result.body) };
};
