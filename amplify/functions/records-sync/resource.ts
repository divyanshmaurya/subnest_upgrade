// The hourly public-records sync on AWS: the same runner as `npm run records:sync`, writing
// to SubNest's own S3 bucket (created beside this function in backend.ts) instead of a folder.
import { defineFunction } from '@aws-amplify/backend';

const env = (k: string) => process.env[k]?.trim() ?? '';

export const recordsSync = defineFunction({
  name: 'subnest-records-sync',
  entry: './handler.ts',
  runtime: 22,
  timeoutSeconds: 900,
  memoryMB: 2048,
  // Amplify creates the EventBridge rule.
  schedule: 'every 1h',
  environment: {
    // Read from the Amplify app's environment variables, like ALLOWED_ORIGINS. When it is
    // missing, the SEC source is skipped and the manifest says so.
    SEC_USER_AGENT: env('SEC_USER_AGENT'),
    SOCRATA_APP_TOKEN: env('SOCRATA_APP_TOKEN'),
    // First run: seed the bucket from the copy committed in the repo.
    RECORDS_SEED_URL: env('RECORDS_SEED_URL') || 'https://raw.githubusercontent.com/divyanshmaurya/subnest_upgrade/main/public/data/records/',
  },
});
