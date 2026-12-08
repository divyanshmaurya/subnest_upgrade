import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Changes, Manifest, ManifestSource, RecordFile, RecordSourceId } from '../../shared/records/types';
import { pickManifest, type ManifestOrigin, type SourceOrigin } from '../../shared/records/pickManifest';

// Public records: the manifest is read once per page load. For each source, the synced copy on AWS
// is used when it loaded and is at least as fresh as the copy bundled with the site; otherwise the
// bundled copy is (see pickManifest). Data never swaps in the middle of a session.

/** The public data address (CloudFront in front of SubNest's S3 bucket). Not a secret. */
export const DEFAULT_RECORDS_URL = '';
export const RECORDS_URL = ((import.meta.env.VITE_RECORDS_URL as string | undefined) || DEFAULT_RECORDS_URL).replace(/\/$/, '');
const BUNDLED_BASE = '/data/records/';

export type RecordsOrigin = ManifestOrigin;

interface RecordsValue {
  status: 'loading' | 'ready' | 'error';
  manifest: Manifest | null;
  origin: RecordsOrigin | null;
  /** Why the AWS copy wasn't used, when it wasn't. */
  awsNote: string | null;
  source: (id: RecordSourceId | string) => ManifestSource | null;
  loaded: (id: RecordSourceId | string) => boolean;
  /** Loads one source's rows (once per session). Null when the source isn't loaded. */
  file: <T>(id: RecordSourceId) => Promise<RecordFile<T> | null>;
  /** What is new in the public record since the previous sync (records/changes.json). */
  changes: () => Promise<Changes | null>;
}

const Ctx = createContext<RecordsValue | null>(null);

async function getJson<T>(url: string, ms = 8000): Promise<T> {
  const ctl = new AbortController();
  const t = window.setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error(`${r.status}`);
    return (await r.json()) as T;
  } finally {
    window.clearTimeout(t);
  }
}

export function RecordsProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ status: RecordsValue['status']; manifest: Manifest | null; origin: RecordsOrigin | null; awsNote: string | null; from: Record<string, SourceOrigin> }>({
    status: 'loading',
    manifest: null,
    origin: null,
    awsNote: null,
    from: {},
  });
  const files = useRef(new Map<string, Promise<RecordFile<unknown> | null>>());

  useEffect(() => {
    let live = true;
    const bundled = getJson<Manifest>(`${BUNDLED_BASE}manifest.json`).catch(() => null);
    const aws = RECORDS_URL ? getJson<Manifest>(`${RECORDS_URL}/records/manifest.json`, 5000).catch(() => null) : Promise.resolve(null);
    void Promise.all([bundled, aws]).then(([b, a]) => {
      if (!live) return;
      const pick = pickManifest(b, a);
      const awsNote = !RECORDS_URL ? 'No AWS data address is configured for this build.' : !a ? 'The AWS copy could not be reached.' : pick.awsNote;
      setState({ status: pick.manifest ? 'ready' : 'error', manifest: pick.manifest, origin: pick.origin, awsNote, from: pick.from });
    });
    return () => {
      live = false;
    };
  }, []);

  const source = useCallback((id: string) => state.manifest?.sources.find((s) => s.id === id) ?? null, [state.manifest]);
  const loaded = useCallback((id: string) => {
    const s = state.manifest?.sources.find((x) => x.id === id);
    return !!s && s.file != null && s.rows > 0 && (s.state === 'loaded' || s.state === 'skipped' || s.state === 'failed');
  }, [state.manifest]);

  const file = useCallback(
    <T,>(id: RecordSourceId): Promise<RecordFile<T> | null> => {
      const s = state.manifest?.sources.find((x) => x.id === id);
      if (!s || !s.file) return Promise.resolve(null);
      const base = state.from[id] === 'aws' ? `${RECORDS_URL}/records/` : BUNDLED_BASE;
      const url = base + s.file;
      let p = files.current.get(url);
      if (!p) {
        p = getJson<RecordFile<unknown>>(url, 30000).catch(() => null);
        files.current.set(url, p);
      }
      return p as Promise<RecordFile<T> | null>;
    },
    [state.manifest, state.from],
  );

  const changes = useCallback((): Promise<Changes | null> => {
    if (!state.manifest) return Promise.resolve(null);
    const url = (state.origin === 'aws' ? `${RECORDS_URL}/records/` : BUNDLED_BASE) + 'changes.json';
    let p = files.current.get(url) as Promise<Changes | null> | undefined;
    if (!p) {
      p = getJson<Changes>(url, 8000).catch(() => null);
      files.current.set(url, p as never);
    }
    return p;
  }, [state.manifest, state.origin]);

  const value = useMemo<RecordsValue>(() => ({ status: state.status, manifest: state.manifest, origin: state.origin, awsNote: state.awsNote, source, loaded, file, changes }), [state, source, loaded, file, changes]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useRecords(): RecordsValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useRecords outside RecordsProvider');
  return v;
}

/** One source's rows, loaded the first time a screen asks. */
export function useRecordRows<T>(id: RecordSourceId): { rows: T[] | null; status: 'loading' | 'ready' | 'missing'; stamp: RecordFile<T>['stamp'] | null } {
  const r = useRecords();
  const [out, setOut] = useState<{ rows: T[] | null; status: 'loading' | 'ready' | 'missing'; stamp: RecordFile<T>['stamp'] | null }>({ rows: null, status: 'loading', stamp: null });
  useEffect(() => {
    if (r.status === 'loading') return;
    let live = true;
    void r.file<T>(id).then((f) => {
      if (live) setOut(f ? { rows: f.rows, status: 'ready', stamp: f.stamp } : { rows: [], status: 'missing', stamp: null });
    });
    return () => {
      live = false;
    };
  }, [r, id]);
  return out;
}
