/**
 * Local-folder Storage for the command line (plain JSON, no compression), plus a folder-backed
 * raw-response cache. Node-only: never import this from browser code.
 */
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import { createHash } from 'node:crypto';
import type { Storage } from './storage.js';
import type { ResponseCache } from './http.js';

export class LocalStorage implements Storage {
  constructor(readonly dir: string) {}

  private path(key: string): string {
    if (key.includes('..')) throw new Error(`Bad key: ${key}`);
    return join(this.dir, ...key.split('/'));
  }

  async get(key: string): Promise<string | null> {
    try {
      return await readFile(this.path(key), 'utf8');
    } catch {
      return null;
    }
  }

  async put(key: string, body: string, _opts: { contentType: string; cacheControl?: string }): Promise<void> {
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, body);
  }

  async list(prefix: string): Promise<{ key: string; lastModified?: Date }[]> {
    const out: { key: string; lastModified?: Date }[] = [];
    const walk = async (d: string): Promise<void> => {
      let entries: string[];
      try {
        entries = await readdir(d);
      } catch {
        return;
      }
      for (const name of entries) {
        const p = join(d, name);
        const s = await stat(p);
        if (s.isDirectory()) await walk(p);
        else {
          const key = relative(this.dir, p).split(sep).join('/');
          if (key.startsWith(prefix)) out.push({ key, lastModified: s.mtime });
        }
      }
    };
    await walk(this.dir);
    return out.sort((a, b) => a.key.localeCompare(b.key));
  }

  async delete(key: string): Promise<void> {
    await rm(this.path(key), { force: true });
  }
}

/** Raw-response cache in a folder (the CLI uses the git-ignored `.records-cache/`). */
export class FolderCache implements ResponseCache {
  constructor(readonly dir: string) {}
  private path(key: string): string {
    return join(this.dir, 'http', createHash('sha256').update(key).digest('hex').slice(0, 32) + '.txt');
  }
  async get(key: string): Promise<string | null> {
    try {
      return await readFile(this.path(key), 'utf8');
    } catch {
      return null;
    }
  }
  async set(key: string, body: string): Promise<void> {
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, body);
  }
}
