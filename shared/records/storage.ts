/**
 * Where the records sync keeps its output. The command line writes a local folder
 * (storageLocal.ts); the hourly job on AWS writes S3 (storageS3.ts). Keys look like
 * 'records/manifest.json' or 'state/lock.json'. Bodies are text (JSON).
 */
export interface Storage {
  get(key: string): Promise<string | null>;
  put(key: string, body: string, opts: { contentType: string; cacheControl?: string }): Promise<void>;
  list(prefix: string): Promise<{ key: string; lastModified?: Date }[]>;
  delete(key: string): Promise<void>;
}

/** In-memory storage, for tests and dry runs. */
export class MemoryStorage implements Storage {
  readonly files = new Map<string, { body: string; contentType: string; cacheControl?: string; lastModified: Date }>();
  async get(key: string): Promise<string | null> {
    return this.files.get(key)?.body ?? null;
  }
  async put(key: string, body: string, opts: { contentType: string; cacheControl?: string }): Promise<void> {
    this.files.set(key, { body, contentType: opts.contentType, cacheControl: opts.cacheControl, lastModified: new Date() });
  }
  async list(prefix: string): Promise<{ key: string; lastModified?: Date }[]> {
    return [...this.files.entries()].filter(([k]) => k.startsWith(prefix)).map(([key, v]) => ({ key, lastModified: v.lastModified }));
  }
  async delete(key: string): Promise<void> {
    this.files.delete(key);
  }
}

/** 8 hex characters of a 53-bit string hash (cyrb53). Content names only; not a security hash. */
export function hash8(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const n = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return n.toString(16).padStart(14, '0').slice(-8);
}
