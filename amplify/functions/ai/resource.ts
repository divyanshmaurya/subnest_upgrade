// The AI endpoint on AWS: one Lambda (Node 22) running the same handler as api/ai.ts on
// Vercel. GEMINI_API_KEY is an Amplify secret (set in the Amplify console, resolved at
// runtime); the Supabase URL and anon key come from the app's build environment.
import { defineFunction, secret } from '@aws-amplify/backend';

const env = (k: string) => process.env[k]?.trim() ?? '';

/** Origins allowed to call the function URL: the site, plus this Amplify branch's own domain. */
function allowedOrigins(): string {
  const list = env('ALLOWED_ORIGINS')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const branch = env('AWS_BRANCH');
  const appId = env('AWS_APP_ID');
  if (branch && appId) list.push(`https://${branch.replace(/[^a-zA-Z0-9-]/g, '-')}.${appId}.amplifyapp.com`);
  return [...new Set(list)].join(',');
}

export const aiFunction = defineFunction({
  name: 'subnest-ai',
  entry: './handler.ts',
  runtime: 22,
  timeoutSeconds: 30,
  memoryMB: 1024,
  environment: {
    GEMINI_API_KEY: secret('GEMINI_API_KEY'),
    GEMINI_MODEL: env('GEMINI_MODEL'),
    GEMINI_TTS_MODEL: env('GEMINI_TTS_MODEL'),
    SUPABASE_URL: env('VITE_SUPABASE_URL'),
    SUPABASE_ANON_KEY: env('VITE_SUPABASE_ANON_KEY'),
    ALLOWED_ORIGINS: allowedOrigins(),
  },
});
