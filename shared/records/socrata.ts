/**
 * Socrata SODA client for NYC Open Data: rows at /resource/<id>.json queried with $select,
 * $where, $group, $having, $order, $limit and $offset; metadata (rowsUpdatedAt, columns) at
 * /api/views/<id>.json. At most 3 requests at a time, backoff on 429 and 5xx (http.ts), the
 * SOCRATA_APP_TOKEN header when set, and raw responses cached by URL + the dataset's
 * rowsUpdatedAt so a re-run of unchanged data costs nothing.
 */
import { HttpClient, Limiter, type FetchLike, type ResponseCache } from './http.js';

export const NYC_DOMAIN = 'https://data.cityofnewyork.us';

export interface SocrataQuery {
  select?: string;
  where?: string;
  group?: string;
  having?: string;
  order?: string;
  limit?: number;
  offset?: number;
}

export interface DatasetMeta {
  id: string;
  name: string;
  /** Publisher's last row update, ISO. */
  rowsUpdatedAt: string | null;
  columns: string[];
}

export function socrataUrl(domain: string, dataset: string, q: SocrataQuery): string {
  const p = new URLSearchParams();
  if (q.select) p.set('$select', q.select);
  if (q.where) p.set('$where', q.where);
  if (q.group) p.set('$group', q.group);
  if (q.having) p.set('$having', q.having);
  if (q.order) p.set('$order', q.order);
  if (q.limit != null) p.set('$limit', String(q.limit));
  if (q.offset) p.set('$offset', String(q.offset));
  return `${domain}/resource/${dataset}.json?${p.toString()}`;
}

/** Quote a SoQL string literal. */
export function soqlString(v: string): string {
  return `'${v.replace(/'/g, "''")}'`;
}

export class SocrataClient {
  readonly http: HttpClient;
  readonly domain: string;
  private metaCache = new Map<string, DatasetMeta>();

  constructor(opts: {
    fetchImpl: FetchLike;
    appToken?: string | null;
    cache?: ResponseCache | null;
    maxRequests?: number;
    domain?: string;
    backoffMs?: number;
    timeoutMs?: number;
  }) {
    this.domain = opts.domain ?? NYC_DOMAIN;
    this.http = new HttpClient({
      fetchImpl: opts.fetchImpl,
      // Without an app token Socrata throttles by IP: fewer requests at once, spaced out.
      limiter: new Limiter(opts.appToken ? { concurrency: 3 } : { concurrency: 2, minSpacingMs: 1000 }),
      headers: { Accept: 'application/json', ...(opts.appToken ? { 'X-App-Token': opts.appToken } : {}) },
      cache: opts.cache ?? null,
      maxRequests: opts.maxRequests,
      backoffMs: opts.backoffMs ?? 3000,
      attempts: 8,
      timeoutMs: opts.timeoutMs ?? 150_000,
    });
  }

  get requests(): number {
    return this.http.requests;
  }

  async metadata(dataset: string): Promise<DatasetMeta> {
    const hit = this.metaCache.get(dataset);
    if (hit) return hit;
    const raw = await this.http.getJson<{
      id: string;
      name: string;
      rowsUpdatedAt?: number;
      columns?: { fieldName: string }[];
    }>(`${this.domain}/api/views/${dataset}.json`);
    const meta: DatasetMeta = {
      id: raw.id,
      name: raw.name,
      rowsUpdatedAt: raw.rowsUpdatedAt ? new Date(raw.rowsUpdatedAt * 1000).toISOString() : null,
      columns: (raw.columns ?? []).map((c) => c.fieldName),
    };
    this.metaCache.set(dataset, meta);
    return meta;
  }

  /** One query. `version` (usually rowsUpdatedAt) goes into the cache key. */
  async query<T = Record<string, string>>(
    dataset: string,
    q: SocrataQuery,
    opts: { version?: string | null; timeoutMs?: number; noCache?: boolean; attempts?: number; retryTimeouts?: boolean } = {},
  ): Promise<T[]> {
    const url = socrataUrl(this.domain, dataset, q);
    const key = opts.noCache ? null : `${url}#${opts.version ?? ''}`;
    return this.http.getJson<T[]>(url, { cacheKey: key, timeoutMs: opts.timeoutMs, attempts: opts.attempts, retryTimeouts: opts.retryTimeouts });
  }

  /** Page through a query with $limit/$offset until a short page. Needs a stable $order. */
  async queryAll<T = Record<string, string>>(
    dataset: string,
    q: SocrataQuery,
    opts: { version?: string | null; pageSize?: number; maxRows?: number; timeoutMs?: number } = {},
  ): Promise<T[]> {
    const pageSize = opts.pageSize ?? 50_000;
    const out: T[] = [];
    for (let offset = 0; ; offset += pageSize) {
      const page = await this.query<T>(dataset, { ...q, limit: pageSize, offset }, opts);
      out.push(...page);
      if (page.length < pageSize) break;
      if (opts.maxRows != null && out.length >= opts.maxRows) break;
    }
    return out;
  }

  /**
   * Run a query once per batch of values, as `<field> IN (...)`, and concatenate. Batches run in
   * parallel (the limiter keeps it at 3 in flight).
   */
  async queryIn<T = Record<string, string>>(
    dataset: string,
    field: string,
    values: string[],
    q: SocrataQuery,
    opts: { version?: string | null; batch?: number } = {},
  ): Promise<T[]> {
    const size = opts.batch ?? 150;
    const batches: string[][] = [];
    for (let i = 0; i < values.length; i += size) batches.push(values.slice(i, i + size));
    const results = await Promise.all(
      batches.map((b) => {
        const inList = `${field} IN (${b.map(soqlString).join(',')})`;
        return this.queryAll<T>(dataset, { ...q, where: q.where ? `(${q.where}) AND ${inList}` : inList }, { version: opts.version });
      }),
    );
    return results.flat();
  }
}
