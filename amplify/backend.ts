// SubNest on AWS Amplify (Gen 2). Amplify Hosting builds the Vite site from GitHub on every
// push to main; this backend adds:
//  - the AI endpoint, a Lambda with a function URL (CORS limited to the site's origins);
//  - the hourly public-records sync, a scheduled Lambda writing to a private S3 bucket, served
//    read-only through CloudFront (records/ only, never state/).
// Every resource is tagged Project=SubNest.
import { defineBackend } from '@aws-amplify/backend';
import { Duration, RemovalPolicy, Stack, Tags } from 'aws-cdk-lib';
import { FunctionUrlAuthType, HttpMethod } from 'aws-cdk-lib/aws-lambda';
import { BlockPublicAccess, Bucket, BucketEncryption, HttpMethods } from 'aws-cdk-lib/aws-s3';
import { CacheHeaderBehavior, CachePolicy, Distribution, Function as CfFunction, FunctionCode, FunctionEventType, HttpVersion, PriceClass, ResponseHeadersPolicy, ViewerProtocolPolicy, AllowedMethods } from 'aws-cdk-lib/aws-cloudfront';
import { S3BucketOrigin } from 'aws-cdk-lib/aws-cloudfront-origins';
import { aiFunction } from './functions/ai/resource';
import { recordsSync } from './functions/records-sync/resource';

const backend = defineBackend({ aiFunction, recordsSync });

// ---------------------------------------------------------------- AI endpoint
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

// ---------------------------------------------------------------- Public records store
// Created in the sync function's own stack, so no two stacks depend on each other.
const syncLambda = backend.recordsSync.resources.lambda;
const syncStack = Stack.of(syncLambda);

const bucket = new Bucket(syncStack, 'SubNestRecords', {
  blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
  encryption: BucketEncryption.S3_MANAGED,
  enforceSSL: true,
  // The data can always be rebuilt from the public sources: no orphans after a failed deploy.
  removalPolicy: RemovalPolicy.DESTROY,
  autoDeleteObjects: true,
  // Browsers read the records cross-origin. S3 sends the CORS header itself, so it does not
  // depend on CloudFront adding it at the edge (browsers did not receive the edge-added one).
  cors: [{ allowedMethods: [HttpMethods.GET, HttpMethods.HEAD], allowedOrigins: ['*'], maxAge: 3600 }],
});
// Read and write on this bucket, nothing more.
bucket.grantReadWrite(syncLambda);
backend.recordsSync.addEnvironment('RECORDS_BUCKET', bucket.bucketName);

// Serve records/ only: anything else (state/, the lock) is a 404 at the edge.
const onlyRecords = new CfFunction(syncStack, 'SubNestRecordsOnly', {
  code: FunctionCode.fromInline(
    "function handler(event) { var u = event.request.uri; if (u.indexOf('/records/') === 0) return event.request; return { statusCode: 404, statusDescription: 'Not Found' }; }",
  ),
});

const distribution = new Distribution(syncStack, 'SubNestRecordsCdn', {
  comment: 'SubNest public records (read-only)',
  // HTTP/2 only: over HTTP/3, browsers received the records without the CORS header and fell
  // back to the bundled copy, while HTTP/2 clients got it.
  httpVersion: HttpVersion.HTTP2,
  priceClass: PriceClass.PRICE_CLASS_100,
  defaultBehavior: {
    origin: S3BucketOrigin.withOriginAccessControl(bucket),
    viewerProtocolPolicy: ViewerProtocolPolicy.HTTPS_ONLY,
    allowedMethods: AllowedMethods.ALLOW_GET_HEAD_OPTIONS,
    // Objects carry their own Cache-Control (5 minutes for the manifest, a year for hashed files).
    cachePolicy: new CachePolicy(syncStack, 'SubNestRecordsCache', {
      minTtl: Duration.seconds(0),
      defaultTtl: Duration.minutes(5),
      maxTtl: Duration.days(365),
      enableAcceptEncodingGzip: true,
      enableAcceptEncodingBrotli: true,
      // Origin is forwarded to S3 (so it answers with its CORS header) and kept in the cache key,
      // so a copy cached without the header is never served to a browser.
      headerBehavior: CacheHeaderBehavior.allowList('Origin'),
    }),
    // Public record: CORS open for GET. Kept as a fallback; S3's own header is used when present.
    responseHeadersPolicy: ResponseHeadersPolicy.CORS_ALLOW_ALL_ORIGINS,
    functionAssociations: [{ function: onlyRecords, eventType: FunctionEventType.VIEWER_REQUEST }],
  },
});

backend.addOutput({ custom: { aiUrl: url.url, recordsUrl: `https://${distribution.distributionDomainName}`, recordsBucket: bucket.bucketName } });
Tags.of(backend.stack).add('Project', 'SubNest');
