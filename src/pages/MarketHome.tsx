import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Building } from '../../shared/records/types';
import { fmtDate } from '../../shared/format';
import type { PipelineDeal } from '../../shared/pipeline';
import { Badge, Note, PageHeader, cx } from '../components/ui';
import { useWorkspace } from '../state/Workspace';
import { usePortfolioOptional } from '../state/Portfolio';
import { Skeleton } from '../market/bits';
import { useRecords } from '../records/RecordsState';
import { useRecordsData } from '../records/useRecordsData';
import { BuildingProfile } from '../records/BuildingProfile';
import { BuildingsTab } from '../records/BuildingsTab';
import { TargetsTab } from '../records/TargetsTab';
import { ListingsPanel } from '../records/ListingsPanel';
import { QuickUnderwritePanel } from '../records/QuickUnderwritePanel';
import { ConversionsTab, ConversionUnderwritePanel } from '../records/ConversionsTab';
import { DebtTab, LoanPurchasePanel, type LoanPurchaseSeed } from '../records/DebtTab';
import { AppraisalSetupTab, CallListTab, LendersTab, OwnersTab, SellersTab } from '../records/AnalyticsTabs';
import { useAnalytics, type Analytics } from '../records/useAnalytics';
import type { RecordsData } from '../records/useRecordsData';

export type MarketTab = 'targets' | 'alerts' | 'buildings' | 'owners' | 'lenders' | 'sellers' | 'conversions' | 'debt' | 'appraisal';

const TAB_LABEL: Record<MarketTab, string> = {
  targets: 'Targets',
  alerts: 'Call list',
  buildings: 'Buildings',
  owners: 'Owners',
  lenders: 'Lenders',
  sellers: 'Recent sellers',
  conversions: 'Conversions',
  debt: 'Debt',
  appraisal: 'Appraisal setup',
};

/** The analytics hook needs loaded data, so the tabs that use it sit behind this wrapper. */
function WithAnalytics({ data, children }: { data: RecordsData; children: (an: Analytics) => React.ReactNode }) {
  const an = useAnalytics(data);
  return <>{children(an)}</>;
}

function tabFromUrl(): MarketTab | null {
  const p = new URLSearchParams(window.location.search);
  const t = p.get('tab') as MarketTab | null;
  if (t && t in TAB_LABEL) return t;
  return null;
}

/** A new pipeline deal for a building in the public record: an off-market target, no price or NOI yet. */
export function dealFromBuilding(b: Building, owner: string, kind: PipelineDeal['kind'] = 'Acquisition', extra: Partial<PipelineDeal> = {}): PipelineDeal {
  return {
    id: `PR-${b.bbl}-${kind === 'Acquisition' ? 'A' : kind === 'Conversion' ? 'C' : kind === 'Loan purchase' ? 'L' : 'R'}`,
    name: b.address,
    submarket: b.submarket,
    assetType: b.assetClass === 'mixed_use' ? 'Mixed use' : b.assetClass.charAt(0).toUpperCase() + b.assetClass.slice(1),
    stage: 'Screening',
    owner,
    price: null,
    noi: null,
    rsf: null,
    grossSf: b.grossSf,
    occupancy: null,
    leveredIrr: null,
    holdYears: null,
    source: 'public-record',
    kind,
    bbl: b.bbl,
    updatedAt: new Date().toISOString(),
    note: 'Off-market target from the public record',
    ...extra,
  };
}

export default function MarketHome({ onOpenData }: { onOpenPipeline?: () => void; onOpenData: () => void }) {
  const ws = useWorkspace();
  const portfolio = usePortfolioOptional();
  const rec = useRecords();
  const { data, status } = useRecordsData();
  const [tab, setTab] = useState<MarketTab>(() => tabFromUrl() ?? 'targets');
  const [open, setOpen] = useState<string | null>(() => new URLSearchParams(window.location.search).get('bbl'));
  const [owner, setOwner] = useState<string | null>(() => new URLSearchParams(window.location.search).get('owner'));
  const [lender, setLender] = useState<string | null>(() => new URLSearchParams(window.location.search).get('lender'));
  const [convFor, setConvFor] = useState<Building | null>(null);
  const [loanSeed, setLoanSeed] = useState<LoanPurchaseSeed | null>(null);
  const [uwFor, setUwFor] = useState<Building | null>(null);
  const [listings, setListings] = useState<{ b: Building | null } | null>(null);

  // Links to the retired sample for-sale feed (?listing=…) land on Targets with a one-line note.
  const [oldLink] = useState(() => new URLSearchParams(window.location.search).has('listing'));

  // Another page (Today, the Assistant) opened Market with a new tab or building in the URL.
  useEffect(() => {
    const on = () => {
      if (!/^\/app\/market/.test(window.location.pathname)) return;
      const t = tabFromUrl();
      if (t) setTab(t);
      const p = new URLSearchParams(window.location.search);
      const bbl = p.get('bbl');
      if (bbl) setOpen(bbl);
      if (p.has('owner')) setOwner(p.get('owner'));
      if (p.has('lender')) setLender(p.get('lender'));
    };
    window.addEventListener('subnest:url', on);
    window.addEventListener('popstate', on);
    return () => {
      window.removeEventListener('subnest:url', on);
      window.removeEventListener('popstate', on);
    };
  }, []);

  const select = (t: MarketTab) => {
    setTab(t);
    const u = new URL(window.location.href);
    u.searchParams.set('tab', t);
    u.searchParams.delete('listing');
    history.replaceState(null, '', u.pathname + u.search);
  };
  const openBuilding = useCallback((bbl: string) => {
    setOpen(bbl);
    const u = new URL(window.location.href);
    u.searchParams.set('bbl', bbl);
    history.replaceState(null, '', u.pathname + u.search);
  }, []);
  const param = (k: string, v: string | null) => {
    const u = new URL(window.location.href);
    if (v) u.searchParams.set(k, v);
    else u.searchParams.delete(k);
    history.replaceState(null, '', u.pathname + u.search);
  };
  const openOwner = (id: string | null) => {
    setOwner(id);
    param('owner', id);
    if (id) {
      setOpen(null);
      param('bbl', null);
      select('owners');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };
  const openLender = (key: string | null) => {
    setLender(key);
    param('lender', key);
    if (key) {
      setOpen(null);
      param('bbl', null);
      select('lenders');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };
  const close = useCallback(() => {
    setOpen(null);
    const u = new URL(window.location.href);
    u.searchParams.delete('bbl');
    history.replaceState(null, '', u.pathname + u.search);
  }, []);

  const building = open && data ? (data.byBbl.get(open) ?? null) : null;
  useEffect(() => {
    if (building) ws.log('market', 'Opened building', building.address, `BBL ${building.bbl}`, { coalesce: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [building?.bbl]);

  const inPipeline = useMemo(() => new Set(ws.deals.map((d) => d.bbl).filter(Boolean) as string[]), [ws.deals]);
  const addToPipeline = useCallback(
    (b: Building, kind: PipelineDeal['kind'] = 'Acquisition', price: number | null = null) => {
      const deal = dealFromBuilding(b, ws.user.name, kind, price ? { price } : {});
      if (ws.deals.some((d) => d.id === deal.id)) return;
      ws.saveDeal(deal);
      ws.log('pipeline', 'Added from public record', deal.name, `BBL ${b.bbl} · ${kind} · Screening`);
    },
    [ws],
  );

  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        eyebrow="Market · Manhattan"
        title="Every large building in Manhattan, from the public record"
        description="Buildings, recorded deeds and mortgages, reported occupancy and building-department filings, stored as published with each source's date. Checked hourly. Updated when the publisher updates."
        actions={
          rec.manifest && (
            <button type="button" onClick={onOpenData} className="text-left text-[12px] text-slate-500 hover:text-slate-800">
              <Badge tone="info">Public record</Badge>
              <span className="ml-2">
                {rec.origin === 'aws' ? 'Synced copy on AWS' : rec.origin === 'mixed' ? 'Synced and bundled copies' : 'Bundled copy'} · checked {fmtDate(rec.manifest.generatedAt)}
              </span>
            </button>
          )
        }
      />

      <div role="tablist" aria-label="Market views" className="flex gap-1 overflow-x-auto border-b border-slate-200">
        {(Object.keys(TAB_LABEL) as MarketTab[]).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => select(t)}
            className={cx('relative -mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-[13.5px] font-semibold whitespace-nowrap', tab === t ? 'border-ink-700 text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800')}
          >
            {TAB_LABEL[t]}
          </button>
        ))}
        {data && (
          <button type="button" onClick={() => setListings({ b: null })} className="ml-auto shrink-0 self-center rounded-lg px-2.5 py-1 text-[12.5px] font-semibold text-ink-700 hover:bg-ink-50">
            + Add or import listings
          </button>
        )}
      </div>

      {oldLink && tab === 'targets' && <Note tone="info">That link pointed to the sample for-sale feed, which has been retired. These are off-market targets from the public record.</Note>}
      {status === 'error' ? (
        <Note tone="bad">The public-record data could not be loaded. Refresh the page; if it persists, the Data page shows each source's state.</Note>
      ) : !data ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading public records">
          <Skeleton className="h-14" />
          <Skeleton className="h-[380px]" />
          <Skeleton className="h-64" />
        </div>
      ) : data.buildings.length === 0 ? (
        <Note tone="warn">The building source has not loaded yet. The Data page shows each source's state.</Note>
      ) : (
        <>
          {tab === 'targets' && <TargetsTab data={data} onOpen={openBuilding} selected={open} onAdd={(b) => addToPipeline(b)} inPipeline={inPipeline} />}
          {tab === 'buildings' && <BuildingsTab data={data} onOpen={openBuilding} selected={open} />}
          {tab === 'conversions' && <ConversionsTab data={data} onOpen={openBuilding} selected={open} onUnderwrite={setConvFor} />}
          {tab === 'debt' && <DebtTab data={data} onOpen={openBuilding} selected={open} onLoanPurchase={setLoanSeed} />}
          {(tab === 'alerts' || tab === 'owners' || tab === 'lenders' || tab === 'sellers' || tab === 'appraisal') && (
            <WithAnalytics data={data}>
              {(an) => (
                <>
                  {tab === 'alerts' && <CallListTab an={an} onOpen={openBuilding} onOwner={openOwner} />}
                  {tab === 'owners' && <OwnersTab an={an} selected={owner} onSelect={openOwner} onOpen={openBuilding} />}
                  {tab === 'lenders' && <LendersTab an={an} selected={lender} onSelect={openLender} onOpen={openBuilding} />}
                  {tab === 'sellers' && <SellersTab data={data} an={an} onOpen={openBuilding} onOwner={openOwner} />}
                  {tab === 'appraisal' && <AppraisalSetupTab data={data} an={an} />}
                </>
              )}
            </WithAnalytics>
          )}
        </>
      )}
      {convFor && (
        <ConversionUnderwritePanel
          b={convFor}
          onClose={() => setConvFor(null)}
          inPipeline={ws.deals.some((d) => d.id === dealFromBuilding(convFor, '', 'Conversion').id)}
          onAdd={(b, price) => addToPipeline(b, 'Conversion', price)}
        />
      )}
      {uwFor && data && (
        <QuickUnderwritePanel
          b={uwFor}
          data={data}
          onClose={() => setUwFor(null)}
          inPipeline={ws.deals.some((d) => d.id === dealFromBuilding(uwFor, '', 'Acquisition').id)}
          onConversion={(b) => {
            setUwFor(null);
            setConvFor(b);
          }}
          onAdd={(b, price, noi, irr) => {
            const deal = dealFromBuilding(b, ws.user.name, 'Acquisition', { price, noi, leveredIrr: irr, holdYears: irr != null ? 5 : null, note: 'Quick underwrite from the public record' });
            ws.saveDeal(deal);
            ws.log('pipeline', 'Added from quick underwrite', deal.name, `BBL ${b.bbl} · price ${price.toLocaleString('en-US')}`);
            setUwFor(null);
          }}
        />
      )}
      {listings && data && <ListingsPanel data={data} initial={listings.b} onClose={() => setListings(null)} />}
      {loanSeed && <LoanPurchasePanel seed={loanSeed} onClose={() => setLoanSeed(null)} onAdd={(b, price) => addToPipeline(b, 'Loan purchase', price)} />}

      {building && data && (
        <BuildingProfile
          b={building}
          data={data}
          onClose={close}
          actions={{
            onAddToPipeline: (b) => addToPipeline(b),
            onScreenConversion: (b) => {
              close();
              setConvFor(b);
            },
            inPipeline: inPipeline.has(building.bbl),
            onAddToPortfolio:
              portfolio && !portfolio.missingTable && !portfolio.findByBbl(building.bbl)
                ? (b) => {
                    void portfolio.addFromBuilding(b, data);
                  }
                : undefined,
            onUnderwrite: (b) => {
              close();
              setUwFor(b);
            },
            onAddListing: (b) => {
              close();
              setListings({ b });
            },
            onOpenOwner: openOwner,
            onOpenLender: openLender,
            onAppraisalSetup: () => {
              close();
              select('appraisal');
            },
          }}
        />
      )}
      {open && data && !building && (
        <Note tone="warn" className="fixed right-4 bottom-20 z-50 max-w-sm shadow-lg">
          BBL {open} is not in the building snapshot (Manhattan, 20,000 gross SF or more).{' '}
          <button type="button" className="font-semibold underline" onClick={close}>
            Dismiss
          </button>
        </Note>
      )}
    </div>
  );
}
