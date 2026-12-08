import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { PipelineDeal } from '../../shared/pipeline';
import type { Building } from '../../shared/records/types';
import { assetFromBuilding, assetFromDeal, isMissingTableError, newPortfolioId, normalizeAsset, type Asset, type BuildingRecords } from '../../shared/portfolio';
import { supabase } from '../lib/supabase';
import { useWorkspace } from './Workspace';

// The workspace's portfolio, stored in the Supabase `assets` table (one JSON document per
// building, members read and write, admins delete). Like the pipeline, the screen updates at
// once and the write runs in the background. If the table has not been created yet, the
// provider says so (missingTable) and everything else keeps working.

export type PortfolioStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface PortfolioValue {
  status: PortfolioStatus;
  assets: Asset[];
  /** True when the `assets` table does not exist yet (run the updated supabase/schema.sql). */
  missingTable: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  getAsset: (id: string) => Asset | undefined;
  findByBbl: (bbl: string) => Asset | undefined;
  findByDeal: (dealId: string) => Asset | undefined;
  /** Saves an asset; `action` and `detail` go to the audit trail. Returns an error message or null. */
  saveAsset: (a: Asset, action?: string, detail?: string, opts?: { coalesce?: boolean }) => Promise<string | null>;
  /** Admins only. */
  deleteAsset: (id: string) => Promise<string | null>;
  /** Adds a building from the public record (or returns the asset already on file for that BBL). */
  addFromBuilding: (b: Building, records?: BuildingRecords | null) => Promise<Asset | null>;
  /** Moves a Closed pipeline deal to the portfolio, carrying its underwriting as the baseline. */
  addFromDeal: (deal: PipelineDeal) => Promise<Asset | null>;
}

const Ctx = createContext<PortfolioValue | null>(null);

const friendly = (e: { message?: string } | null | undefined, fallback: string): string => {
  const m = e?.message ?? '';
  if (/row-level security|permission|not allowed/i.test(m)) return 'You don’t have permission to do that.';
  if (/fetch|network/i.test(m)) return 'Couldn’t reach the server. Check your connection and try again.';
  return fallback;
};

export function PortfolioProvider({ children }: { children: ReactNode }) {
  const ws = useWorkspace();
  const wsId = ws.workspace?.id ?? null;
  const [status, setStatus] = useState<PortfolioStatus>('idle');
  const [assets, setAssets] = useState<Asset[]>([]);
  const [missingTable, setMissingTable] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const assetsRef = useRef(assets);
  assetsRef.current = assets;

  const load = useCallback(
    async (quiet = false) => {
      if (!supabase || !wsId) {
        setAssets([]);
        setStatus('idle');
        return;
      }
      if (!quiet) setStatus('loading');
      const { data, error: e } = await supabase.from('assets').select('data').eq('workspace_id', wsId);
      if (e) {
        if (isMissingTableError(e)) {
          setMissingTable(true);
          setAssets([]);
          setStatus('ready');
          return;
        }
        if (!quiet) {
          setError(friendly(e, 'We couldn’t load the portfolio.'));
          setStatus('error');
        }
        return;
      }
      setMissingTable(false);
      setError(null);
      const list = ((data ?? []) as { data: unknown }[])
        .map((r) => normalizeAsset(r.data))
        .filter((a): a is Asset => !!a)
        .sort((x, y) => x.name.localeCompare(y.name));
      setAssets(list);
      setStatus('ready');
    },
    [wsId],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const refresh = useCallback(() => load(true), [load]);

  const saveAsset = useCallback<PortfolioValue['saveAsset']>(
    async (a, action, detail, opts) => {
      if (!supabase || !wsId) return 'Not signed in.';
      if (missingTable) return 'Run the updated supabase/schema.sql in Supabase to turn on Portfolio.';
      const next = { ...a, updatedAt: new Date().toISOString() };
      const prev = assetsRef.current;
      const list = prev.some((x) => x.id === a.id) ? prev.map((x) => (x.id === a.id ? next : x)) : [...prev, next].sort((x, y) => x.name.localeCompare(y.name));
      assetsRef.current = list;
      setAssets(list);
      const { error: e } = await supabase.from('assets').upsert({ workspace_id: wsId, id: next.id, data: next, updated_at: next.updatedAt });
      if (e) {
        if (isMissingTableError(e)) setMissingTable(true);
        assetsRef.current = prev;
        setAssets(prev);
        return friendly(e, 'The asset wasn’t saved. Refresh to see the latest data.');
      }
      if (action) ws.log('workspace', action, next.name, detail ?? '', opts);
      return null;
    },
    [wsId, missingTable, ws],
  );

  const deleteAsset = useCallback<PortfolioValue['deleteAsset']>(
    async (id) => {
      if (!supabase || !wsId) return 'Not signed in.';
      if (!ws.user.isAdmin) return 'Only an admin can remove an asset.';
      const a = assetsRef.current.find((x) => x.id === id);
      const { error: e } = await supabase.from('assets').delete().eq('workspace_id', wsId).eq('id', id);
      if (e) return friendly(e, 'Couldn’t remove the asset.');
      const list = assetsRef.current.filter((x) => x.id !== id);
      assetsRef.current = list;
      setAssets(list);
      ws.log('workspace', 'Removed asset from portfolio', a?.name ?? id, a?.bbl ? `BBL ${a.bbl}` : '');
      return null;
    },
    [wsId, ws],
  );

  const getAsset = useCallback((id: string) => assets.find((a) => a.id === id), [assets]);
  const findByBbl = useCallback((bbl: string) => assets.find((a) => a.bbl === bbl), [assets]);
  const findByDeal = useCallback((dealId: string) => assets.find((a) => a.baseline?.fromDealId === dealId), [assets]);

  const addFromBuilding = useCallback<PortfolioValue['addFromBuilding']>(
    async (b, records) => {
      const existing = assetsRef.current.find((a) => a.bbl === b.bbl);
      if (existing) return existing;
      const a = assetFromBuilding(b, records ?? null, { id: newPortfolioId('asset'), now: new Date().toISOString() });
      const err = await saveAsset(a, 'Added building to portfolio', `From the public record, BBL ${b.bbl}`);
      return err ? null : a;
    },
    [saveAsset],
  );

  const addFromDeal = useCallback<PortfolioValue['addFromDeal']>(
    async (deal) => {
      const existing = assetsRef.current.find((a) => a.baseline?.fromDealId === deal.id || (deal.bbl && a.bbl === deal.bbl));
      if (existing) return existing;
      const a = assetFromDeal(deal, { id: newPortfolioId('asset'), now: new Date().toISOString() });
      const err = await saveAsset(a, 'Moved deal to portfolio', `From the pipeline (${deal.stage}); underwriting kept as the baseline`);
      if (!err) ws.log('pipeline', 'Moved to portfolio', deal.name, 'Closed deal moved to the portfolio');
      return err ? null : a;
    },
    [saveAsset, ws],
  );

  const value = useMemo<PortfolioValue>(
    () => ({ status, assets, missingTable, error, refresh, getAsset, findByBbl, findByDeal, saveAsset, deleteAsset, addFromBuilding, addFromDeal }),
    [status, assets, missingTable, error, refresh, getAsset, findByBbl, findByDeal, saveAsset, deleteAsset, addFromBuilding, addFromDeal],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePortfolio(): PortfolioValue {
  const c = useContext(Ctx);
  if (!c) throw new Error('usePortfolio must be used inside PortfolioProvider');
  return c;
}

/** The same as usePortfolio, or null outside the provider (for optional buttons elsewhere). */
export function usePortfolioOptional(): PortfolioValue | null {
  return useContext(Ctx);
}
