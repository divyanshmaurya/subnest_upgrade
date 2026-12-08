import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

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
  plugins: [react(), tailwindcss(), devApi()],
  // PGlite ships its own WebAssembly and data files; pre-bundling would break their URLs.
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
});
