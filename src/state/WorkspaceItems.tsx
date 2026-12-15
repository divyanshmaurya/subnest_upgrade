import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { FirmSetup } from '../../shared/appraisal';
import { normalizeSetup } from '../../shared/firmSetups';
import type { OwnerLink } from '../../shared/ownerGroups';
import { supabase } from '../lib/supabase';
import { useWorkspace } from './Workspace';

// The firm's private records beside the public record: its own building setups (income and
// expenses by year) and its owner links. Stored in the Supabase `workspace_items` table, one JSON
// document per item, members read and write, admins delete. Until that table exists (or with no
// sign-in configured) they are kept in this browser instead, and the screens say so.

type Kind = 'setup' | 'owner_link';

export interface WorkspaceItemsValue {
  status: 'idle' | 'loading' | 'ready' | 'error';
  /** True when items are kept in this browser only (the table is not there yet). */
  local: boolean;
  setups: FirmSetup[];
  links: OwnerLink[];
  error: string | null;
  saveSetups: (rows: FirmSetup[]) => Promise<string | null>;
  removeSetup: (id: string) => Promise<string | null>;
  saveLink: (link: OwnerLink) => Promise<string | null>;
  removeLink: (id: string) => Promise<string | null>;
}

const Ctx = createContext<WorkspaceItemsValue | null>(null);

const missing = (e: { code?: string; message?: string } | null | undefined) => !!e && (e.code === '42P01' || e.code === 'PGRST205' || /workspace_items/i.test(e.message ?? ''));

export function normalizeLink(raw: unknown): OwnerLink | null {
  const o = raw as Partial<OwnerLink> | null;
  if (!o || typeof o !== 'object' || typeof o.id !== 'string' || typeof o.a !== 'string') return null;
  if (o.kind !== 'merge' && o.kind !== 'separate') return null;
  if (o.kind === 'merge' && typeof o.b !== 'string') return null;
  return { id: o.id, kind: o.kind, a: o.a, b: o.kind === 'merge' ? (o.b as string) : null, note: typeof o.note === 'string' ? o.note : '', by: typeof o.by === 'string' ? o.by : '', at: typeof o.at === 'string' ? o.at : '' };
}

export function WorkspaceItemsProvider({ children }: { children: ReactNode }) {
  const ws = useWorkspace();
  const wsId = ws.workspace?.id ?? null;
  const localKey = `subnest.items.v1.${wsId ?? ws.user.id}`;
  const [status, setStatus] = useState<WorkspaceItemsValue['status']>('idle');
  const [local, setLocal] = useState(!supabase);
  const [setups, setSetups] = useState<FirmSetup[]>([]);
  const [links, setLinks] = useState<OwnerLink[]>([]);
  const [error, setError] = useState<string | null>(null);
  const state = useRef({ setups, links });
  state.current = { setups, links };

  const readLocal = useCallback(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(localKey) ?? '{}') as { setups?: unknown[]; links?: unknown[] };
      setSetups((raw.setups ?? []).map(normalizeSetup).filter((x): x is FirmSetup => !!x));
      setLinks((raw.links ?? []).map(normalizeLink).filter((x): x is OwnerLink => !!x));
    } catch {
      setSetups([]);
      setLinks([]);
    }
  }, [localKey]);
  const writeLocal = useCallback(
    (s: FirmSetup[], l: OwnerLink[]) => {
      try {
        localStorage.setItem(localKey, JSON.stringify({ setups: s, links: l }));
      } catch {
        /* storage full */
      }
    },
    [localKey],
  );

  useEffect(() => {
    let live = true;
    (async () => {
      if (!supabase || !wsId) {
        setLocal(true);
        readLocal();
        setStatus('ready');
        return;
      }
      setStatus('loading');
      const { data, error: e } = await supabase.from('workspace_items').select('kind, data').eq('workspace_id', wsId);
      if (!live) return;
      if (e) {
        if (missing(e)) {
          setLocal(true);
          readLocal();
          setStatus('ready');
        } else {
          setError('We couldn’t load the firm’s setups and owner links.');
          setStatus('error');
        }
        return;
      }
      setLocal(false);
      const rows = (data ?? []) as { kind: Kind; data: unknown }[];
      setSetups(rows.filter((r) => r.kind === 'setup').map((r) => normalizeSetup(r.data)).filter((x): x is FirmSetup => !!x));
      setLinks(rows.filter((r) => r.kind === 'owner_link').map((r) => normalizeLink(r.data)).filter((x): x is OwnerLink => !!x));
      setStatus('ready');
    })();
    return () => {
      live = false;
    };
  }, [wsId, readLocal]);

  const put = useCallback(
    async (kind: Kind, items: { id: string }[]): Promise<string | null> => {
      if (local || !supabase || !wsId) return null;
      const now = new Date().toISOString();
      const { error: e } = await supabase.from('workspace_items').upsert(items.map((it) => ({ workspace_id: wsId, kind, id: it.id, data: it, updated_at: now })));
      if (e) return /row-level security|permission/i.test(e.message) ? 'You don’t have permission to do that.' : 'It wasn’t saved. Refresh and try again.';
      return null;
    },
    [local, wsId],
  );
  const drop = useCallback(
    async (kind: Kind, id: string): Promise<string | null> => {
      if (local || !supabase || !wsId) return null;
      if (!ws.user.isAdmin) return 'Only an admin can remove it.';
      const { error: e } = await supabase.from('workspace_items').delete().eq('workspace_id', wsId).eq('kind', kind).eq('id', id);
      return e ? 'It wasn’t removed. Refresh and try again.' : null;
    },
    [local, wsId, ws.user.isAdmin],
  );

  const saveSetups = useCallback<WorkspaceItemsValue['saveSetups']>(
    async (rows) => {
      if (!rows.length) return null;
      const err = await put('setup', rows);
      if (err) return err;
      const ids = new Set(rows.map((r) => r.id));
      const next = [...state.current.setups.filter((s) => !ids.has(s.id)), ...rows].sort((a, b) => a.address.localeCompare(b.address) || b.year - a.year);
      setSetups(next);
      if (local) writeLocal(next, state.current.links);
      ws.log('market', 'Saved building setups', `${rows.length} setup${rows.length === 1 ? '' : 's'}`, rows.slice(0, 5).map((r) => `${r.address} ${r.year}`).join('; ') + (rows.length > 5 ? '; …' : ''));
      return null;
    },
    [put, local, writeLocal, ws],
  );
  const removeSetup = useCallback<WorkspaceItemsValue['removeSetup']>(
    async (id) => {
      const s = state.current.setups.find((x) => x.id === id);
      const err = await drop('setup', id);
      if (err) return err;
      const next = state.current.setups.filter((x) => x.id !== id);
      setSetups(next);
      if (local) writeLocal(next, state.current.links);
      ws.log('market', 'Removed building setup', s ? `${s.address} ${s.year}` : id, '');
      return null;
    },
    [drop, local, writeLocal, ws],
  );
  const saveLink = useCallback<WorkspaceItemsValue['saveLink']>(
    async (link) => {
      const err = await put('owner_link', [link]);
      if (err) return err;
      const next = [...state.current.links.filter((l) => l.id !== link.id), link];
      setLinks(next);
      if (local) writeLocal(state.current.setups, next);
      ws.log('market', link.kind === 'merge' ? 'Linked owners' : 'Marked owner as separate', link.kind === 'merge' ? `${link.a} + ${link.b}` : link.a, link.note || 'Manual owner resolution');
      return null;
    },
    [put, local, writeLocal, ws],
  );
  const removeLink = useCallback<WorkspaceItemsValue['removeLink']>(
    async (id) => {
      const l = state.current.links.find((x) => x.id === id);
      const err = await drop('owner_link', id);
      if (err) return err;
      const next = state.current.links.filter((x) => x.id !== id);
      setLinks(next);
      if (local) writeLocal(state.current.setups, next);
      ws.log('market', 'Removed owner link', l ? (l.kind === 'merge' ? `${l.a} + ${l.b}` : l.a) : id, '');
      return null;
    },
    [drop, local, writeLocal, ws],
  );

  const value = useMemo<WorkspaceItemsValue>(() => ({ status, local, setups, links, error, saveSetups, removeSetup, saveLink, removeLink }), [status, local, setups, links, error, saveSetups, removeSetup, saveLink, removeLink]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

const EMPTY: WorkspaceItemsValue = {
  status: 'idle',
  local: true,
  setups: [],
  links: [],
  error: null,
  saveSetups: async () => 'Not available here.',
  removeSetup: async () => 'Not available here.',
  saveLink: async () => 'Not available here.',
  removeLink: async () => 'Not available here.',
};

/** The firm's setups and owner links; outside the provider, an empty read-only set. */
export function useWorkspaceItems(): WorkspaceItemsValue {
  return useContext(Ctx) ?? EMPTY;
}
