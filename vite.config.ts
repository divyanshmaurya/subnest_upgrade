import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { execSync } from 'node:child_process';

/**
 * Build stamp: writes version.json into the site root so anyone can see which commit a host is
 * serving, who built it and which public AWS addresses it was given. Calls nothing outside.
 */
function buildStamp(): Plugin {
  return {
    name: 'subnest-build-stamp',
    apply: 'build',
    generateBundle() {
      const env = process.env;
      let commit = env.AWS_COMMIT_ID || env.VERCEL_GIT_COMMIT_SHA || '';
      if (!commit || commit === 'HEAD') {
        try {
          commit = execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
        } catch {
          commit = 'unknown';
        }
      }
      const host = env.AWS_APP_ID ? 'aws-amplify' : env.VERCEL ? 'vercel' : 'local';
      const stamp = {
        commit,
        builtAt: new Date().toISOString(),
        host,
        branch: env.AWS_BRANCH || env.VERCEL_GIT_COMMIT_REF || null,
        aiUrl: env.VITE_AI_URL || null,
        recordsUrl: env.VITE_RECORDS_URL || null,
        recordsProxyUrl: env.VITE_RECORDS_PROXY_URL || null,
      };
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify(stamp, null, 2) + '\n' });
    },
  };
}

/**
 * Serves POST /api/ai during `npm run dev` with the same framework-agnostic handler that
 * api/ai.ts wraps on Vercel. GEMINI_API_KEY comes from .env (never exposed to the client:
 * only VITE_-prefixed variables reach the browser bundle).
 */
function devApi(): Plugin {
  return {
    name: 'subnest-dev-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/ai', async (req, res) => {
        try {
          const env = loadEnv(server.config.mode, process.cwd(), '');
          const { handleAIRequest } = await server.ssrLoadModule('/server/core.ts');
          let raw = '';
          for await (const chunk of req) raw += chunk;
          const result = await handleAIRequest(
            { method: req.method ?? 'GET', headers: req.headers, body: raw, ip: req.socket.remoteAddress ?? 'local' },
            {
              GEMINI_API_KEY: env.GEMINI_API_KEY,
              GEMINI_MODEL: env.GEMINI_MODEL, GEMINI_TTS_MODEL: env.GEMINI_TTS_MODEL,
              ALLOWED_ORIGINS: env.ALLOWED_ORIGINS,
              GEMINI_BASE_URL: env.GEMINI_BASE_URL,
              SUPABASE_URL: env.SUPABASE_URL || env.VITE_SUPABASE_URL,
              SUPABASE_ANON_KEY: env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY,
            },
          );
          res.statusCode = result.status;
          for (const [k, v] of Object.entries(result.headers as Record<string, string>)) res.setHeader(k, v);
          res.end(JSON.stringify(result.body));
        } catch (err) {
          // A client that disconnects mid-request must not crash the dev server.
          if (!res.headersSent && !res.writableEnded) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: 'Dev server error' }));
          }
          server.config.logger.warn(`[api/ai] ${err instanceof Error ? err.message : 'error'}`);
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), devApi(), buildStamp()],
  // PGlite ships its own WebAssembly and data files; pre-bundling would break their URLs.
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
});
