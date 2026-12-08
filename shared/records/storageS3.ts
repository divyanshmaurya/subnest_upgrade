/**
 * S3 Storage for the hourly job: every object is gzip-compressed with Content-Encoding gzip and
 * its real content type, so CloudFront serves it compressed whatever its size. Node-only.
 */
import { gunzipSync, gzipSync } from 'node:zlib';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { Storage } from './storage.js';

export class S3Storage implements Storage {
  readonly bucket: string;
  readonly client: S3Client;

  constructor(opts: { bucket: string; client?: S3Client }) {
    this.bucket = opts.bucket;
    this.client = opts.client ?? new S3Client({});
  }

  async get(key: string): Promise<string | null> {
    try {
      const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      if (!res.Body) return null;
      const bytes = Buffer.from(await res.Body.transformToByteArray());
      const gz = res.ContentEncoding === 'gzip' || (bytes[0] === 0x1f && bytes[1] === 0x8b);
      return (gz ? gunzipSync(bytes) : bytes).toString('utf8');
    } catch (err) {
      const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (e.name === 'NoSuchKey' || e.$metadata?.httpStatusCode === 404) return null;
      throw err;
    }
  }

  async put(key: string, body: string, opts: { contentType: string; cacheControl?: string }): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: gzipSync(Buffer.from(body, 'utf8')),
        ContentType: opts.contentType,
        ContentEncoding: 'gzip',
        CacheControl: opts.cacheControl,
      }),
    );
  }

  async list(prefix: string): Promise<{ key: string; lastModified?: Date }[]> {
    const out: { key: string; lastModified?: Date }[] = [];
    let token: string | undefined;
    do {
      const res = await this.client.send(
        new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix, ContinuationToken: token }),
      );
      for (const o of res.Contents ?? []) if (o.Key) out.push({ key: o.Key, lastModified: o.LastModified });
      token = res.IsTruncated ? res.NextContinuationToken : undefined;
    } while (token);
    return out;
  }

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}
