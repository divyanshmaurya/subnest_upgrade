import { ASSET_LABEL } from '../../shared/marketTypes';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { getDataset, type MarketDataset } from '../../shared/marketDataset';
import { analyzeMarket, scoreMarket, type ScoredListing } from '../../shared/marketAnalytics';
import { DEFAULT_BUY_BOX, normalizeBuyBox, type BuyBox } from '../../shared/marketScore';
import { normalizeFilter, type ListingFilter } from '../../shared/marketQuery';
import { MARKET_CONFIGS, MARKET_IDS } from '../../shared/marketConfig';
import { unitView, type UnitView } from '../../shared/marketUnits';
import type { MarketId } from '../../shared/marketTypes';
import { useWorkspace } from '../state/Workspace';
import { writeScores } from './engine';

// Market state shared by the Market and Data pages, the pipeline and the assistant: which
// market is open, each market's buy box, saved searches and the unit toggle. Persisted in
// this browser's localStorage, per signed-in user. The data is generated in memory on first use.

const keyFor = (userId: string) => `subnest.market.v1.${userId}`;

export interface SavedSearch {
  id: string;
  name: string;
  marketId: MarketId;
  filter: ListingFilter;
  savedAt: string;
}

interface Persisted {
  marketId: MarketId;
  buyBoxes: Record<MarketId, BuyBox>;
  normalize: boolean;
  searches: SavedSearch[];
}

function load(key: string): Persisted {
  const fresh: Persisted = { marketId: 'nyc', buyBoxes: { ...DEFAULT_BUY_BOX }, normalize: false, searches: [] };
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<Persisted> | null;
    if (!raw) return fresh;
    return {
      marketId: MARKET_IDS.includes(raw.marketId as MarketId) ? (raw.marketId as MarketId) : 'nyc',
      buyBoxes: { nyc: normalizeBuyBox(raw.buyBoxes?.nyc, DEFAULT_BUY_BOX.nyc), london: normalizeBuyBox(raw.buyBoxes?.london, DEFAULT_BUY_BOX.london) },
      normalize: raw.normalize === true,
      searches: Array.isArray(raw.searches)
        ? raw.searches
            .filter((s) => s && typeof s.name === 'string' && MARKET_IDS.includes(s.marketId))
            .map((s) => ({ ...s, filter: normalizeFilter(s.filter) }))
            .slice(0, 30)
        : [],
    };
  } catch {
    return fresh;
  }
}

interface MarketValue {
  marketId: MarketId;
  setMarketId: (id: MarketId) => void;
  /** Null until the data has been generated (a few hundred milliseconds, after first paint). */
  dataset: MarketDataset | null;
  scored: ScoredListing[] | null;
  scoredById: Map<string, ScoredListing>;
  buyBox: BuyBox;
  setBuyBox: (b: BuyBox) => void;
  resetBuyBox: () => void;
  units: UnitView;
  normalize: boolean;
  setNormalize: (v: boolean) => void;
  searches: SavedSearch[];
  saveSearch: (name: string, filter: ListingFilter) => void;
  deleteSearch: (id: string) => void;
  /** Ask the Market page to open a listing (from the pipeline, the assistant or a link). */
  focus: { listingId: string; n: number } | null;
  openListing: (listingId: string) => void;
}

const Ctx = createContext<MarketValue | null>(null);

export function MarketProvider({ children, active }: { children: ReactNode; active: boolean }) {
  const ws = useWorkspace();
  const key = keyFor(ws.user.id);
  const [p, setP] = useState<Persisted>(() => load(key));
  const [dataset, setDataset] = useState<MarketDataset | null>(null);
  const [focus, setFocus] = useState<{ listingId: string; n: number } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(p));
    } catch {
      /* storage blocked: still works for this session */
    }
  }, [p, key]);

  // Generate the market the first time a page needs it, after the skeleton has painted.
  useEffect(() => {
    if (!active) return;
    if (dataset?.id === p.marketId) return;
    const t = window.setTimeout(() => {
      const ds = getDataset(p.marketId);
      analyzeMarket(ds);
      setDataset(ds);
    }, 30);
    return () => window.clearTimeout(t);
  }, [active, p.marketId, dataset?.id]);

  const buyBox = p.buyBoxes[p.marketId];
  const scored = useMemo(() => (dataset && dataset.id === p.marketId ? scoreMarket(dataset, buyBox) : null), [dataset, p.marketId, buyBox]);
  const scoredById = useMemo(() => new Map((scored ?? []).map((s) => [s.fact.id, s])), [scored]);

  useEffect(() => {
    if (scored) void writeScores(p.marketId, scored).catch(() => undefined);
  }, [scored, p.marketId]);

  const setMarketId = useCallback(
    (id: MarketId) => {
      setP((s) => ({ ...s, marketId: id }));
      ws.log('market', 'Switched market', id === 'nyc' ? 'New York City' : 'London', 'Market explorer');
    },
    [ws],
  );

  const setBuyBox = useCallback(
    (b: BuyBox) => {
      setP((s) => ({ ...s, buyBoxes: { ...s.buyBoxes, [s.marketId]: b } }));
      ws.log('market', 'Changed buy box', p.marketId === 'nyc' ? 'New York buy box' : 'London buy box', describeBuyBox(b, p.marketId === 'nyc' ? { symbol: '$', area: 'SF' } : { symbol: '£', area: 'sq m' }), { coalesce: true });
    },
    [ws, p.marketId],
  );

  const resetBuyBox = useCallback(() => {
    setP((s) => ({ ...s, buyBoxes: { ...s.buyBoxes, [s.marketId]: DEFAULT_BUY_BOX[s.marketId] } }));
    ws.log('market', 'Reset buy box', p.marketId === 'nyc' ? 'New York buy box' : 'London buy box', 'Back to the default value-add mandate');
  }, [ws, p.marketId]);

  const saveSearch = useCallback(
    (name: string, filter: ListingFilter) => {
      const s: SavedSearch = { id: `${Date.now().toString(36)}`, name, marketId: p.marketId, filter, savedAt: new Date().toISOString() };
      setP((x) => ({ ...x, searches: [s, ...x.searches].slice(0, 30) }));
      ws.log('market', 'Saved search', name, `${p.marketId === 'nyc' ? 'New York' : 'London'} market`);
    },
    [ws, p.marketId],
  );

  const value = useMemo<MarketValue>(
    () => ({
      marketId: p.marketId,
      setMarketId,
      dataset: dataset?.id === p.marketId ? dataset : null,
      scored,
      scoredById,
      buyBox,
      setBuyBox,
      resetBuyBox,
      units: unitView(MARKET_CONFIGS[p.marketId].market, p.normalize),
      normalize: p.normalize,
      setNormalize: (v: boolean) => setP((s) => ({ ...s, normalize: v })),
      searches: p.searches.filter((s) => s.marketId === p.marketId),
      saveSearch,
      deleteSearch: (id: string) => setP((s) => ({ ...s, searches: s.searches.filter((x) => x.id !== id) })),
      focus,
      openListing: (listingId: string) => setFocus((f) => ({ listingId, n: (f?.n ?? 0) + 1 })),
    }),
    [p, setMarketId, dataset, scored, scoredById, buyBox, setBuyBox, resetBuyBox, saveSearch, focus],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useMarket(): MarketValue {
  const c = useContext(Ctx);
  if (!c) throw new Error('useMarket must be used inside MarketProvider');
  return c;
}

/** Plain description of a buy box, in the market's own currency and area unit. */
export function describeBuyBox(b: BuyBox, unit: { symbol: string; area: string } = { symbol: '', area: 'area' }): string {
  const m = (n: number | null) => (n == null ? 'any' : `${unit.symbol}${n >= 1e6 ? `${Math.round(n / 1e6)}M` : n.toLocaleString('en-US')}`);
  const scored = [
    b.minCapRate != null ? `cap rate ≥ ${(b.minCapRate * 100).toFixed(2)}%` : null,
    b.maxPricePerArea != null ? `price ≤ ${unit.symbol}${b.maxPricePerArea.toLocaleString('en-US')} per ${unit.area}` : null,
    `${b.signals.length} signals`,
  ].filter(Boolean);
  return `${b.assetClasses.map((c) => ASSET_LABEL[c]).join(', ')} in ${b.districts.length ? b.districts.join(', ') : 'all areas'}, ${m(b.priceMin)}–${m(b.priceMax)}. Scored on ${scored.join(', ')}.`;
}
