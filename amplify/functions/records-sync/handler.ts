// Scheduled every hour (and runnable by hand with `aws lambda invoke --invocation-type Event`).
// A thin wrapper: all logic lives in shared/records/runner.ts, shared with the command line.
import { runSync } from '../../../shared/records/runner.js';
import { S3Storage } from '../../../shared/records/storageS3.js';

export const handler = async () => {
  const bucket = process.env.RECORDS_BUCKET;
  if (!bucket) throw new Error('RECORDS_BUCKET is not set');
  const started = Date.now();
  // Leave a minute of the 15 for writing the manifest and the run log.
  const budgetMs = 14 * 60_000;
  const result = await runSync({
    storage: new S3Storage({ bucket }),
    budgetMs,
    env: process.env,
    mode: 'hashed',
    log: (m) => console.log(m),
  });
  console.log(JSON.stringify({ ok: result.ok, ran: result.ran, skipped: result.skipped, ms: Date.now() - started }));
  return { ok: result.ok, ran: result.ran, skipped: result.skipped };
};
