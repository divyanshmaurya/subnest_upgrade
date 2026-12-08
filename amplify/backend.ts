// SubNest on AWS Amplify (Gen 2). Amplify Hosting builds the Vite site from GitHub on every
// push to main; this backend adds the AI endpoint as a Lambda with a function URL (CORS
// limited to the site's origins). Every resource is tagged Project=SubNest.
import { defineBackend } from '@aws-amplify/backend';
import { Tags } from 'aws-cdk-lib';
import { FunctionUrlAuthType, HttpMethod } from 'aws-cdk-lib/aws-lambda';
import { aiFunction } from './functions/ai/resource';

const backend = defineBackend({ aiFunction });

const origins = (process.env.ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
if (process.env.AWS_BRANCH && process.env.AWS_APP_ID) {
  origins.push(`https://${process.env.AWS_BRANCH.replace(/[^a-zA-Z0-9-]/g, '-')}.${process.env.AWS_APP_ID}.amplifyapp.com`);
}

const url = backend.aiFunction.resources.lambda.addFunctionUrl({
  authType: FunctionUrlAuthType.NONE,
  cors: {
    allowedOrigins: origins.length ? [...new Set(origins)] : ['*'],
    allowedMethods: [HttpMethod.POST],
    allowedHeaders: ['content-type', 'authorization'],
  },
});

backend.addOutput({ custom: { aiUrl: url.url } });
Tags.of(backend.stack).add('Project', 'SubNest');
