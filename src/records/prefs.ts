import { useCallback, useEffect, useState } from 'react';
import { useWorkspace } from '../state/Workspace';

// Per-user settings for the public-record screens (watch list, building buy box, signal and
// conversion weights, today's debt terms), kept in this browser like the listing buy box.

const keyFor = (userId: string, name: string) => `subnest.records.${name}.v1.${userId}`;

export function usePref<T>(name: string, fallback: T, normalize: (raw: unknown, fallback: T) => T = (r, f) => (r == null ? f : (r as T))): [T, (v: T, logDetail?: string) => void] {
  const ws = useWorkspace();
  const key = keyFor(ws.user.id, name);
  const read = useCallback((): T => {
    try {
      return normalize(JSON.parse(localStorage.getItem(key) ?? 'null'), fallback);
    } catch {
      return fallback;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const [value, setValue] = useState<T>(read);
  useEffect(() => {
    setValue(read());
    const onStore = (e: StorageEvent) => e.key === key && setValue(read());
    const onLocal = (e: Event) => (e as CustomEvent<string>).detail === key && setValue(read());
    window.addEventListener('storage', onStore);
    window.addEventListener('subnest:pref', onLocal);
    return () => {
      window.removeEventListener('storage', onStore);
      window.removeEventListener('subnest:pref', onLocal);
    };
  }, [key, read]);
  const save = useCallback(
    (v: T, logDetail?: string) => {
      setValue(v);
      try {
        localStorage.setItem(key, JSON.stringify(v));
      } catch {
        /* storage full */
      }
      window.dispatchEvent(new CustomEvent('subnest:pref', { detail: key }));
      if (logDetail) ws.log('market', `Saved ${name.replace(/-/g, ' ')}`, name, logDetail);
    },
    [key, name, ws],
  );
  return [value, save];
}

export function useWatchlist(): { watched: Set<string>; toggle: (bbl: string, label: string) => void } {
  const ws = useWorkspace();
  const [list, save] = usePref<string[]>('watch', [], (r, f) => (Array.isArray(r) ? r.filter((x) => typeof x === 'string') : f));
  const toggle = (bbl: string, label: string) => {
    const on = list.includes(bbl);
    save(on ? list.filter((x) => x !== bbl) : [...list, bbl]);
    ws.log('market', on ? 'Stopped watching' : 'Watching', label, `BBL ${bbl}`);
  };
  return { watched: new Set(list), toggle };
}
