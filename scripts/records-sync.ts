/**
 * npm run records:sync — run the public-records sync from the command line and write the
 * bundled copy to public/data/records/ (stable, unhashed names). Raw responses are cached in
 * the git-ignored .records-cache/ (with the cursors), so a re-run costs nothing.
 *
 * Options: --only=pluto,acris   run only these sources
 *          --budget=<minutes>   time budget (default 60)
 * Environment: SOCRATA_APP_TOKEN (optional), SEC_USER_AGENT (the SEC source is skipped without it).
 */
import { resolve } from 'node:path';
import { runSync } from '../shared/records/runner.js';
import { FolderCache, LocalStorage } from '../shared/records/storageLocal.js';
import type { RecordSourceId } from '../shared/records/types.js';

const args = new Map(process.argv.slice(2).map((a) => {
  const [k, v] = a.replace(/^--/, '').split('=');
  return [k, v ?? 'true'] as const;
}));
const root = process.cwd();
const only = args.get('only')?.split(',').map((s) => s.trim()) as RecordSourceId[] | undefined;
const budgetMin = Number(args.get('budget') ?? 60);

const result = await runSync({
  storage: new LocalStorage(resolve(root, 'public/data')),
  stateStorage: new LocalStorage(resolve(root, '.records-cache')),
  cache: new FolderCache(resolve(root, '.records-cache')),
  budgetMs: budgetMin * 60_000,
  env: process.env,
  mode: 'bundled',
  only,
  log: (m) => console.log(`${new Date().toISOString().slice(11, 19)} ${m}`),
});

for (const s of result.manifest.sources) {
  console.log(`${s.id.padEnd(13)} ${s.state.padEnd(10)} ${String(s.rows).padStart(7)}  ${s.note ?? ''}`);
}
process.exitCode = result.ok ? 0 : 1;
