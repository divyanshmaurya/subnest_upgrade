// Vercel serverless adapter for POST /api/ai. All logic lives in server/core.ts.
// GEMINI_API_KEY is read from the environment here and never sent to the browser.

import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleAIRequest } from '../server/core.js';
import { clientIp } from '../server/guards.js';

type VercelRequest = IncomingMessage & { body?: unknown };

export default async function handler(req: VercelRequest, res: ServerResponse): Promise<void> {
  let body: unknown;
  try {
    // Vercel parses JSON bodies lazily; a malformed body throws on access.
    body = req.body;
  } catch {
    body = '';
  }
  const result = await handleAIRequest(
    { method: req.method ?? 'GET', headers: req.headers, body, ip: clientIp(req.headers, req.socket?.remoteAddress) },
    {
      GEMINI_API_KEY: process.env.GEMINI_API_KEY,
      GEMINI_MODEL: process.env.GEMINI_MODEL, GEMINI_TTS_MODEL: process.env.GEMINI_TTS_MODEL,
      ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,
      GEMINI_BASE_URL: process.env.GEMINI_BASE_URL,
      SUPABASE_URL: process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL,
      SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY,
    },
  );
  res.statusCode = result.status;
  for (const [k, v] of Object.entries(result.headers)) res.setHeader(k, v);
  res.end(JSON.stringify(result.body));
}
