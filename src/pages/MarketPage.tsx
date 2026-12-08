import { useCallback, useEffect, useMemo, useState } from 'react';
import { isNew, marketStats, topMatches, type ScoredListing } from '../../shared/marketAnalytics';
import { buildListingSql, EMPTY_FILTER, filterListings, sqlWithParams, type ListingFilter, type SortKey } from '../../shared/marketQuery';
import { pipelineDealFromListing, quickUnderwrite, underwriteSummary } from '../../shared/marketUnderwrite';
import { ASSET_CLASSES, ASSET_LABEL, type AssetClass } from '../../shared/marketTypes';
import { moneyShort, perArea, type UnitView } from '../../shared/marketUnits';
import { Badge, Button, Card, PageHeader, cx } from '../components/ui';
import { useWorkspace } from '../state/Workspace';
import { describeBuyBox, useMarket } from '../market/MarketState';
import { getEngine, runQuery, useEngineStatus } from '../market/engine';
import { EngineBadge, FitBadge, MarketSwitcher, SignalChip, Skeleton, Sparkline, SqlBlock, UnitToggle } from '../market/bits';
import { Filters } from '../market/Filters';
import { MarketMap, type MapLayer } from '../market/MarketMap';
import { ListingDrawer } from '../market/ListingDrawer';
import { BuyBoxEditor } from '../market/BuyBoxEditor';
import { UnderwritePanel } from '../market/UnderwritePanel';
import { MarketAsk } from '../market/MarketAsk';

const pct = (x: number | null | undefined, d = 1) => (x == null ? '—' : `${(x * 100).toFixed(d)}%`);
const PAGE = 60;

export default function MarketPage({ onOpenPipeline, onOpenData }: { onOpenPipeline: () => void; onOpenData: () => void }) {
  const m = useMarket();
  const ws = useWorkspace();
  const ds = m.dataset;
  const scored = m.scored;
  const [filter, setFilter] = useState<ListingFilter>(EMPTY_FILTER);
  const [selected, setSelected] = useState<string | null>(null);
  const [underwrite, setUnderwrite] = useState<string | null>(null);
  const [editBox, setEditBox] = useState(false);
  const [layer, setLayer] = useState<MapLayer>('dots');
  const [heatMetric, setHeatMetric] = useState<'ppa' | 'cap'>('ppa');
  const [shown, setShown] = useState(PAGE);
  const [mobileFilters, setMobileFilters] = useState(false);

  // Reset filters when switching markets (submarket ids differ).
  useEffect(() => {
    setFilter(EMPTY_FILTER);
    setSelected(null);
  }, [m.marketId]);

  // Deep link: /app/market?listing=NYC-L-00042, or a request from the pipeline or assistant.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('listing');
    if (id) {
      if (id.startsWith('LDN') && m.marketId !== 'london') m.setMarketId('london');
      setSelected(id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!m.focus) return;
    const id = m.focus.listingId;
    if (id.startsWith('LDN') && m.marketId !== 'london') m.setMarketId('london');
    if (id.startsWith('NYC') && m.marketId !== 'nyc') m.setMarketId('nyc');
    setSelected(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.focus]);

  // Load Postgres in the background once the page is on screen.
  useEffect(() => {
    if (!ds) return;
    const t = window.setTimeout(() => void getEngine().catch(() => undefined), 1200);
    return () => window.clearTimeout(t);
  }, [ds]);

  const rows = useMemo(() => (scored ? filterListings(scored, filter) : []), [scored, filter]);
  useEffect(() => setShown(PAGE), [filter]);
  const top = useMemo(() => (scored ? topMatches(scored) : []), [scored]);
  const inBox = useMemo(() => (scored ? scored.filter((s) => s.fit.inBuyBox).length : 0), [scored]);
  const fresh = useMemo(() => (scored ? scored.filter((s) => isNew(s.fact)) : []), [scored]);
  const sel = selected ? (m.scoredById.get(selected) ?? null) : null;
  const uw = underwrite ? (m.scoredById.get(underwrite) ?? null) : null;
  const heat = useMemo(() => (ds ? marketStats(ds, 'submarket', filter.assetClasses.length === 1 ? filter.assetClasses[0] : null) : []), [ds, filter.assetClasses]);

  const query = useMemo(() => buildListingSql(m.marketId, filter, { limit: 200 }), [m.marketId, filter]);
  const sqlCount = useSqlCount(m.marketId, filter, rows.length, !!scored);

  const inPipeline = (id: string) => ws.deals.some((d) => d.marketListingId === id);
  const addToPipeline = useCallback(
    (s: ScoredListing) => {
      if (!ds || ws.deals.some((d) => d.marketListingId === s.fact.id)) return;
      const u = quickUnderwrite(s);
      const deal = pipelineDealFromListing(s, s.fit, u, { owner: ws.user.name, now: new Date().toISOString(), marketId: ds.id, currency: ds.market.currency, areaUnit: ds.market.areaUnit });
      ws.saveDeal(deal);
      ws.log('pipeline', 'Added from Market', deal.name, `${s.fact.id} · fit ${s.fit.score} · ${s.signals.map((h) => h.label.toLowerCase()).join(', ') || 'no signals'} · Screening`);
    },
    [ds, ws],
  );

  const select = useCallback((id: string) => setSelected(id), []);
  const closeDrawer = useCallback(() => setSelected(null), []);
  const closeUw = useCallback(() => setUnderwrite(null), []);

  const sortBy = (k: SortKey) => setFilter((f) => ({ ...f, sort: k, sortDir: f.sort === k && f.sortDir === 'desc' ? 'asc' : 'desc' }));

  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        eyebrow="Market"
        title="From every listing to a shortlist"
        description="Every property for sale in the market, scored against your buy box. Comps, signals and fit scores are computed by code from the database rows; click any listing to see the formulas and the rows behind them."
        actions={
          <>
            <UnitToggle />
            <MarketSwitcher />
          </>
        }
      />


      <MarketAsk current={filter} onApply={setFilter} />

      {!ds || !scored ? (
        <MarketSkeleton />
      ) : (
        <>
          <Funnel total={scored.length} inBox={inBox} top={top.length} fresh={fresh.length} boxText={describeBuyBox(m.buyBox, { symbol: ds.market.currency === 'GBP' ? '£' : '$', area: ds.market.areaUnit === 'sqm' ? 'sq m' : 'SF' })} onEdit={() => setEditBox(true)} onOpenData={onOpenData} onShowBox={() => setFilter({ ...EMPTY_FILTER, inBuyBoxOnly: true })} />

          <Card
            title="Top matches today"
            subtitle={`The ${top.length} highest fit scores inside the buy box. Each card shows the signals that fired.`}
            actions={
              fresh.length > 0 && (
                <Badge tone="brand" title={fresh.map((s) => s.fact.id).join(', ')}>
                  {fresh.length} new since yesterday
                </Badge>
              )
            }
            bodyClassName="px-0 py-0"
          >
            <div className="flex snap-x gap-3 overflow-x-auto px-4 py-4 sm:px-5">
              {top.map((s, i) => (
                <MatchCard key={s.fact.id} s={s} rank={i + 1} units={m.units} onOpen={() => select(s.fact.id)} added={inPipeline(s.fact.id)} />
              ))}
            </div>
          </Card>

          <div className="grid gap-4 lg:grid-cols-[250px_minmax(0,1fr)]">
            <aside className={cx('rounded-xl bg-white px-4 py-3 ring-1 ring-slate-200 lg:sticky lg:top-20 lg:block lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto', mobileFilters ? 'block' : 'hidden')}>
              <Filters ds={ds} filter={filter} onChange={setFilter} />
            </aside>

            <div className="min-w-0 space-y-3">
              <div id="market-results" className="flex scroll-mt-20 flex-wrap items-center gap-2 rounded-xl bg-white px-3 py-2 ring-1 ring-slate-200">
                <Button size="sm" variant="secondary" className="lg:hidden" onClick={() => setMobileFilters((v) => !v)} aria-expanded={mobileFilters}>
                  {mobileFilters ? 'Hide filters' : 'Filters'}
                </Button>
                <div className="tnum text-[13.5px] text-slate-700">
                  <span className="font-bold text-slate-900">{rows.length.toLocaleString('en-US')}</span> of {scored.length.toLocaleString('en-US')} listings
                </div>
                {sqlCount != null && (
                  <span className={cx('text-[12px]', sqlCount === rows.length ? 'text-emerald-700' : 'text-amber-700')} title="The same filter run as parameterized SQL in Postgres">
                    · Postgres agrees: {sqlCount.toLocaleString('en-US')} {sqlCount === rows.length ? '✓' : ''}
                  </span>
                )}
                <div className="ml-auto flex flex-wrap items-center gap-2">
                  <SavedSearches filter={filter} onLoad={setFilter} />
                  <div className="inline-flex rounded-lg bg-slate-100 p-0.5" role="radiogroup" aria-label="Map layer">
                    {(['dots', 'heat'] as const).map((l) => (
                      <button key={l} type="button" role="radio" aria-checked={layer === l} onClick={() => setLayer(l)} className={cx('rounded-md px-2.5 py-1 text-[12px] font-semibold', layer === l ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600')}>
                        {l === 'dots' ? 'Listings' : 'Heat map'}
                      </button>
                    ))}
                  </div>
                  {layer === 'heat' && (
                    <select value={heatMetric} onChange={(e) => setHeatMetric(e.target.value as 'ppa' | 'cap')} aria-label="Heat map measure" className="h-7 rounded-md bg-white px-1.5 text-[12px] ring-1 ring-slate-300">
                      <option value="ppa">Median ask per area</option>
                      <option value="cap">Median sale cap rate</option>
                    </select>
                  )}
                </div>
              </div>

              <SqlBlock title="SQL for this search" sql={sqlWithParams(query)} extra={<EngineBadge />} />

              <div className="grid gap-3 2xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
                <div className="h-[340px] sm:h-[420px] 2xl:order-2 2xl:h-[640px]">
                  <MarketMap ds={ds} rows={rows} selectedId={selected} onSelect={select} units={m.units} layer={layer} heat={heat} heatMetric={heatMetric} />
                </div>
                <ListingTable rows={rows.slice(0, shown)} total={rows.length} units={m.units} sort={filter.sort} dir={filter.sortDir} onSort={sortBy} onOpen={select} selected={selected} onMore={() => setShown((n) => n + PAGE)} />
              </div>
            </div>
          </div>

          <LeagueTable />
        </>
      )}

      {sel && ds && (
        <ListingDrawer
          s={sel}
          ds={ds}
          units={m.units}
          onClose={closeDrawer}
          actions={
            <>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setUnderwrite(sel.fact.id);
                  ws.log('market', 'Quick underwrite', sel.fact.property.buildingName ?? sel.fact.property.address, `${sel.fact.id} · ${underwriteSummary(quickUnderwrite(sel))}`);
                }}
              >
                Quick underwrite
              </Button>
              <Button variant="secondary" size="sm" onClick={() => addToPipeline(sel)} disabled={inPipeline(sel.fact.id)}>
                {inPipeline(sel.fact.id) ? 'In pipeline ✓' : 'Add to pipeline'}
              </Button>
              {inPipeline(sel.fact.id) && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSelected(null);
                    onOpenPipeline();
                  }}
                >
                  Open pipeline →
                </Button>
              )}
            </>
          }
        />
      )}
      {uw && (
        <UnderwritePanel
          s={uw}
          units={m.units}
          onClose={closeUw}
          inPipeline={inPipeline(uw.fact.id)}
          onAddToPipeline={() => addToPipeline(uw)}
        />
      )}
      {editBox && ds && (
        <BuyBoxEditor
          ds={ds}
          box={m.buyBox}
          onClose={() => setEditBox(false)}
          onSave={(b) => {
            m.setBuyBox(b);
            setEditBox(false);
          }}
        />
      )}
    </div>
  );
}

/** Runs the current filter as SQL in Postgres (when loaded) and returns its count. */
function useSqlCount(marketId: string, filter: ListingFilter, memCount: number, ready: boolean): number | null {
  const engine = useEngineStatus();
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    if (engine.status !== 'ready' || !ready) return;
    let live = true;
    const t = window.setTimeout(() => {
      const q = buildListingSql(marketId as 'nyc', filter, { count: true });
      runQuery(q.sql, q.params)
        .then((r) => live && setN(Number(r.rows[0]?.n ?? 0)))
        .catch(() => live && setN(null));
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [engine.status, marketId, filter, memCount, ready]);
  return engine.status === 'ready' ? n : null;
}

function MarketSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading market data">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-[86px]" />
        ))}
      </div>
      <Skeleton className="h-44" />
      <div className="grid gap-4 lg:grid-cols-[250px_1fr]">
        <Skeleton className="hidden h-[520px] lg:block" />
        <Skeleton className="h-[520px]" />
      </div>
    </div>
  );
}

function Funnel({ total, inBox, top, fresh, boxText, onEdit, onOpenData, onShowBox }: { total: number; inBox: number; top: number; fresh: number; boxText: string; onEdit: () => void; onOpenData: () => void; onShowBox: () => void }) {
  const steps = [
    { label: 'Active listings in the database', n: total, action: onOpenData, cta: 'How the data is built' },
    { label: 'Inside your buy box (class, area, size)', n: inBox, action: onShowBox, cta: 'Show them' },
    { label: 'Top matches today', n: top, action: null, cta: null },
    { label: 'New since yesterday', n: fresh, action: null, cta: null },
  ];
  return (
    <section className="rounded-xl bg-ink-950 p-4 text-white ring-1 ring-ink-900 sm:p-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {steps.map((s, i) => (
          <div key={s.label} className="relative rounded-lg bg-white/[0.05] px-3 py-2.5 ring-1 ring-white/10">
            <div className="tnum font-serif text-[30px] leading-none font-medium">{s.n.toLocaleString('en-US')}</div>
            <div className="mt-1 text-[12px] text-ink-200">{s.label}</div>
            {s.action && (
              <button type="button" onClick={s.action} className="mt-1 text-[12px] font-semibold text-brass-300 hover:underline">
                {s.cta} →
              </button>
            )}
            {i < 3 && <span className="absolute top-1/2 -right-2.5 z-10 hidden -translate-y-1/2 text-ink-400 md:block" aria-hidden="true">›</span>}
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
        <span className="text-ink-200">
          <span className="font-semibold text-white">Buy box:</span> {boxText}
        </span>
        <Button size="sm" variant="secondary" onClick={onEdit}>
          Edit buy box
        </Button>
      </div>
    </section>
  );
}

function MatchCard({ s, rank, units, onOpen, added }: { s: ScoredListing; rank: number; units: UnitView; onOpen: () => void; added: boolean }) {
  const f = s.fact;
  return (
    <button type="button" onClick={onOpen} className="flex w-[260px] shrink-0 snap-start flex-col rounded-xl bg-white p-3 text-left ring-1 ring-slate-200 transition-shadow hover:shadow-md hover:ring-slate-300 focus-visible:outline-2 focus-visible:outline-ink-600">
      <div className="flex items-start gap-2.5">
        <FitBadge score={s.fit.score} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
            <span className="tnum">#{rank}</span>
            <span className="font-mono">{f.id}</span>
            {isNew(f) && <Badge tone="brand">New</Badge>}
            {added && <Badge tone="ok">Pipeline</Badge>}
          </div>
          <div className="truncate text-[13.5px] font-semibold text-slate-900">{f.property.buildingName ?? f.property.address}</div>
          <div className="truncate text-[12px] text-slate-500">
            {ASSET_LABEL[f.property.assetClass]} · {f.submarket.name}
          </div>
        </div>
      </div>
      <div className="tnum mt-2 grid grid-cols-3 gap-1 text-[12px]">
        <div>
          <div className="text-slate-500">Ask</div>
          <div className="font-semibold text-slate-900">{moneyShort(f.listing.askingPrice, units)}</div>
        </div>
        <div>
          <div className="text-slate-500">Cap</div>
          <div className="font-semibold text-slate-900">{pct(f.capRate, 2)}</div>
        </div>
        <div>
          <div className="text-slate-500">vs comps</div>
          <div className={cx('font-semibold', s.comps && s.comps.gap < 0 ? 'text-ink-700' : 'text-slate-900')}>{s.comps ? `${s.comps.gap <= 0 ? '−' : '+'}${pct(Math.abs(s.comps.gap), 0)}` : '—'}</div>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        {s.signals.slice(0, 4).map((h) => (
          <SignalChip key={h.key} k={h.key} title={h.value} />
        ))}
        {s.signals.length > 4 && <span className="text-[11px] text-slate-500">+{s.signals.length - 4}</span>}
      </div>
    </button>
  );
}

const COLS: { key: SortKey | null; label: string; cls?: string }[] = [
  { key: 'fit', label: 'Fit' },
  { key: null, label: 'Listing' },
  { key: 'price', label: 'Ask', cls: 'text-right' },
  { key: 'capRate', label: 'Cap', cls: 'text-right' },
  { key: 'pricePerArea', label: 'Per area', cls: 'text-right hidden sm:table-cell' },
  { key: 'occupancy', label: 'Occ.', cls: 'text-right hidden md:table-cell' },
  { key: 'daysOnMarket', label: 'Days', cls: 'text-right hidden md:table-cell' },
  { key: null, label: 'Signals', cls: 'hidden xl:table-cell' },
];

function ListingTable({
  rows,
  total,
  units,
  sort,
  dir,
  onSort,
  onOpen,
  selected,
  onMore,
}: {
  rows: ScoredListing[];
  total: number;
  units: UnitView;
  sort: SortKey;
  dir: 'asc' | 'desc';
  onSort: (k: SortKey) => void;
  onOpen: (id: string) => void;
  selected: string | null;
  onMore: () => void;
}) {
  return (
    <div className="min-w-0 overflow-hidden rounded-xl bg-white ring-1 ring-slate-200 2xl:max-h-[640px] 2xl:overflow-y-auto">
      <table className="w-full text-[12.5px]">
        <thead className="sticky top-0 z-[1] bg-slate-50">
          <tr className="border-b border-slate-200 text-left text-[11px] tracking-[0.04em] text-slate-500 uppercase">
            {COLS.map((c) => (
              <th key={c.label} className={cx('px-2.5 py-2 font-semibold whitespace-nowrap first:pl-3', c.cls)} aria-sort={c.key && sort === c.key ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                {c.key ? (
                  <button type="button" onClick={() => onSort(c.key!)} className={cx('inline-flex items-center gap-1 uppercase hover:text-slate-900', sort === c.key && 'text-slate-900')}>
                    {c.label}
                    {sort === c.key && <span aria-hidden="true">{dir === 'asc' ? '↑' : '↓'}</span>}
                  </button>
                ) : (
                  c.label
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => {
            const f = s.fact;
            return (
              <tr key={f.id} onClick={() => onOpen(f.id)} className={cx('cursor-pointer border-b border-slate-100 hover:bg-slate-50', selected === f.id && 'bg-ink-50')}>
                <td className="py-2 pr-1 pl-3">
                  <FitBadge score={s.fit.score} size="sm" />
                </td>
                <td className="max-w-[240px] px-2.5 py-2">
                  <button type="button" className="block w-full truncate text-left font-semibold text-slate-900 hover:underline" onClick={(e) => (e.stopPropagation(), onOpen(f.id))}>
                    {f.property.buildingName ?? f.property.address}
                  </button>
                  <div className="truncate text-[11.5px] text-slate-500">
                    {ASSET_LABEL[f.property.assetClass]} · {f.submarket.name}
                    {isNew(f) && <span className="ml-1 font-semibold text-brass-700">· New</span>}
                  </div>
                </td>
                <td className="tnum px-2.5 py-2 text-right whitespace-nowrap text-slate-900">{moneyShort(f.listing.askingPrice, units)}</td>
                <td className="tnum px-2.5 py-2 text-right text-slate-700">{pct(f.capRate, 2)}</td>
                <td className="tnum hidden px-2.5 py-2 text-right whitespace-nowrap text-slate-700 sm:table-cell">{perArea(f.pricePerArea, units)}</td>
                <td className="tnum hidden px-2.5 py-2 text-right text-slate-700 md:table-cell">{pct(f.listing.occupancy, 0)}</td>
                <td className="tnum hidden px-2.5 py-2 text-right text-slate-700 md:table-cell">{f.daysOnMarket}</td>
                <td className="hidden px-2.5 py-2 xl:table-cell">
                  <div className="flex flex-wrap gap-1">
                    {s.signals.slice(0, 3).map((h) => (
                      <SignalChip key={h.key} k={h.key} title={h.value} />
                    ))}
                    {s.signals.length > 3 && <span className="text-[11px] text-slate-500">+{s.signals.length - 3}</span>}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.length === 0 && <p className="px-4 py-10 text-center text-[13px] text-slate-500">No listings match these filters.</p>}
      {rows.length < total && (
        <div className="border-t border-slate-100 p-2 text-center">
          <Button size="sm" variant="ghost" onClick={onMore}>
            Show more ({(total - rows.length).toLocaleString('en-US')} left)
          </Button>
        </div>
      )}
    </div>
  );
}

function SavedSearches({ filter, onLoad }: { filter: ListingFilter; onLoad: (f: ListingFilter) => void }) {
  const m = useMarket();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  return (
    <div className="relative">
      <Button size="sm" variant="secondary" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        Saved searches{m.searches.length ? ` (${m.searches.length})` : ''}
      </Button>
      {open && (
        <div className="absolute right-0 z-30 mt-1.5 w-72 rounded-xl bg-white p-2 shadow-xl ring-1 ring-slate-200">
          <form
            className="flex gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim()) return;
              m.saveSearch(name.trim(), filter);
              setName('');
            }}
          >
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name this search" aria-label="Search name" className="h-8 min-w-0 flex-1 rounded-md px-2 text-[12.5px] ring-1 ring-slate-300 outline-none focus:ring-2 focus:ring-ink-500" />
            <Button size="sm" variant="primary" type="submit">
              Save
            </Button>
          </form>
          <ul className="mt-2 max-h-60 overflow-y-auto">
            {m.searches.length === 0 && <li className="px-2 py-2 text-[12px] text-slate-500">No saved searches for this market yet.</li>}
            {m.searches.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 hover:bg-slate-50">
                <button
                  type="button"
                  className="min-w-0 flex-1 truncate text-left text-[12.5px] font-semibold text-slate-800"
                  onClick={() => {
                    onLoad(s.filter);
                    setOpen(false);
                  }}
                >
                  {s.name}
                </button>
                <button type="button" aria-label={`Delete ${s.name}`} onClick={() => m.deleteSearch(s.id)} className="text-[12px] text-slate-400 hover:text-rose-700">
                  ✕
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function LeagueTable() {
  const m = useMarket();
  const ds = m.dataset!;
  const [cls, setCls] = useState<AssetClass | ''>('office');
  const [sort, setSort] = useState<'inventory' | 'ppa' | 'cap' | 'dom' | 'cuts' | 'trend'>('inventory');
  const rows = useMemo(() => {
    const r = marketStats(ds, 'submarket', cls || null);
    const v = (x: (typeof r)[number]) =>
      sort === 'inventory' ? x.inventory : sort === 'ppa' ? (x.medianAskPerArea ?? -1) : sort === 'cap' ? (x.medianCapRate ?? -1) : sort === 'dom' ? (x.medianDom ?? -1) : sort === 'cuts' ? (x.cutShare ?? -1) : (x.trendChange ?? -9);
    return [...r].sort((a, b) => v(b) - v(a));
  }, [ds, cls, sort]);
  const H = ({ k, children, cls: c }: { k: typeof sort; children: string; cls?: string }) => (
    <th className={cx('px-2.5 py-2 text-right font-semibold whitespace-nowrap', c)}>
      <button type="button" onClick={() => setSort(k)} className={cx('uppercase hover:text-slate-900', sort === k && 'text-slate-900')}>
        {children}
        {sort === k && ' ↓'}
      </button>
    </th>
  );
  return (
    <Card
      title="Market statistics by submarket"
      subtitle="Active inventory and asking prices from listings; cap rates and the 24-month trend from closed sales. Medians throughout."
      actions={
        <select value={cls} onChange={(e) => setCls(e.target.value as AssetClass | '')} aria-label="Asset class" className="h-8 rounded-md bg-white px-2 text-[12.5px] ring-1 ring-slate-300">
          <option value="">All asset classes</option>
          {ASSET_CLASSES.map((c) => (
            <option key={c} value={c}>
              {ASSET_LABEL[c]}
            </option>
          ))}
        </select>
      }
      bodyClassName="px-0 py-0"
    >
      <div className="max-h-[520px] overflow-auto">
        <table className="w-full min-w-[720px] text-[12.5px]">
          <thead className="sticky top-0 bg-slate-50 text-[11px] tracking-[0.04em] text-slate-500 uppercase">
            <tr className="border-b border-slate-200">
              <th className="px-3 py-2 text-left font-semibold sm:px-5">Submarket</th>
              <H k="inventory">Listings</H>
              <H k="ppa">Ask per area</H>
              <H k="cap">Sale cap</H>
              <H k="dom">Days</H>
              <H k="cuts">With cuts</H>
              <H k="trend" cls="pr-3 sm:pr-5">24-mo trend</H>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-b border-slate-100">
                <td className="px-3 py-1.5 sm:px-5">
                  <div className="font-semibold text-slate-900">{r.submarket}</div>
                  <div className="text-[11px] text-slate-500">{r.district}</div>
                </td>
                <td className="tnum px-2.5 py-1.5 text-right text-slate-800">{r.inventory}</td>
                <td className="tnum px-2.5 py-1.5 text-right text-slate-800">{perArea(r.medianAskPerArea, m.units)}</td>
                <td className="tnum px-2.5 py-1.5 text-right text-slate-800">{pct(r.medianCapRate, 2)}</td>
                <td className="tnum px-2.5 py-1.5 text-right text-slate-800">{r.medianDom != null ? Math.round(r.medianDom) : '—'}</td>
                <td className="tnum px-2.5 py-1.5 text-right text-slate-800">{pct(r.cutShare, 0)}</td>
                <td className="px-3 py-1.5 sm:pr-5">
                  <div className="flex items-center justify-end gap-2">
                    <Sparkline values={r.trend} />
                    <span className={cx('tnum w-12 text-right text-[12px]', r.trendChange == null ? 'text-slate-400' : r.trendChange < 0 ? 'text-brass-700' : 'text-ink-700')}>
                      {r.trendChange == null ? '—' : `${r.trendChange > 0 ? '+' : ''}${(r.trendChange * 100).toFixed(0)}%`}
                    </span>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t border-slate-100 px-3 py-2 text-[11.5px] text-slate-500 sm:px-5">Trend: median sale price per area by quarter over 24 months; the figure compares the last quarter with sales to the first. Thin quarters are noisy.</p>
    </Card>
  );
}
