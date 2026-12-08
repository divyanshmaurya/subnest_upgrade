import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Sidebar, TABS, TopBar, type TabKey } from './components/Header';
import { HowItWorks } from './components/HowItWorks';
import { DealDesk } from './tabs/DealDesk';
import { DealProvider } from './state/DealState';
import { LeasingProvider } from './state/LeasingState';
import { WorkspaceProvider, useWorkspace } from './state/Workspace';
import { Onboarding, ResetPassword, SignIn, WorkspaceLoading } from './pages/SignIn';
import { TeamPanel } from './pages/TeamPanel';
import { LegalPage } from './pages/Legal';
import { Leasing } from './tabs/Leasing';
import { Pipeline } from './pages/Pipeline';
import { AuditTrail } from './pages/AuditTrail';
import { checkLiveAI } from './lib/askAI';
import { ChatAssistant } from './components/ChatAssistant';
import { MarketProvider } from './market/MarketState';
import { Skeleton } from './market/bits';

const Landing = lazy(() => import('./pages/Landing'));
const MarketPage = lazy(() => import('./pages/MarketPage'));
const DataPage = lazy(() => import('./pages/DataPage').then((m) => ({ default: m.DataPage })));

const DEFAULT_TAB: TabKey = 'pipeline';

/** /app/market, /app/data… (and the older /app#deal links). */
function tabFromHash(): TabKey {
  // The Ask SubNest tab became the Assistant: /app/ask opens it over the default page.
  if (/^\/app\/ask\/?$/.test(window.location.pathname) || window.location.hash === '#ask') {
    history.replaceState(null, '', `/app/${DEFAULT_TAB}`);
    window.setTimeout(() => window.dispatchEvent(new Event('subnest:open-assistant')), 0);
    return DEFAULT_TAB;
  }
  const seg = window.location.pathname.replace(/^\/app\/?/, '').split('/')[0];
  const h = window.location.hash.replace('#', '');
  return (TABS.find((t) => t.key === seg)?.key ?? TABS.find((t) => t.key === h)?.key ?? DEFAULT_TAB) as TabKey;
}

function PageSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true">
      <Skeleton className="h-16 w-2/3" />
      <Skeleton className="h-24" />
      <Skeleton className="h-[420px]" />
    </div>
  );
}

function isAppPath(): boolean {
  return /^\/app(\/|$)/.test(window.location.pathname);
}

export default function App() {
  // Old links (/#deal) still open the app.
  if (!isAppPath() && TABS.some((t) => `#${t.key}` === window.location.hash)) {
    history.replaceState(null, '', `/app${window.location.hash}`);
  }
  const legal = window.location.pathname.replace(/\/$/, '');
  if (legal === '/terms' || legal === '/privacy') return <LegalPage kind={legal === '/terms' ? 'terms' : 'privacy'} />;
  if (!isAppPath())
    return (
      <Suspense fallback={<div className="min-h-dvh bg-ink-950" />}>
        <Landing />
      </Suspense>
    );
  return (
    <WorkspaceProvider>
      <DealProvider>
        <LeasingProvider>
          <Gate />
        </LeasingProvider>
      </DealProvider>
    </WorkspaceProvider>
  );
}

function Gate() {
  const ws = useWorkspace();
  if (ws.recovering && ws.session) return <ResetPassword />;
  switch (ws.status) {
    case 'ready':
      return <Workspace />;
    case 'onboarding':
      return <Onboarding />;
    case 'unconfigured':
    case 'signedOut':
      return <SignIn />;
    default:
      return <WorkspaceLoading />;
  }
}

/** A background save failed: say so, plainly, until dismissed. */
function SyncBanner() {
  const ws = useWorkspace();
  if (!ws.syncError) return null;
  return (
    <div role="alert" className="flex items-center justify-between gap-3 bg-rose-50 px-4 py-2 text-[13px] text-rose-900 ring-1 ring-rose-200">
      <span>{ws.syncError}</span>
      <span className="flex shrink-0 gap-3">
        <button type="button" className="font-semibold underline" onClick={() => window.location.reload()}>
          Refresh
        </button>
        <button type="button" className="font-semibold" onClick={ws.dismissSyncError} aria-label="Dismiss">
          ✕
        </button>
      </span>
    </div>
  );
}

function Workspace() {
  const [tab, setTab] = useState<TabKey>(tabFromHash);
  const [howOpen, setHowOpen] = useState(false);
  const [teamOpen, setTeamOpen] = useState(false);
  const closeTeam = useCallback(() => setTeamOpen(false), []);
  // Tabs mount on first visit (so nothing calls the AI for a tab nobody opened) and then stay mounted.
  const [visited, setVisited] = useState<Set<TabKey>>(() => new Set([tabFromHash(), 'deal']));

  useEffect(() => {
    document.title = 'SubNest — Workspace';
    void checkLiveAI();
    const onHash = () => {
      const t = tabFromHash();
      setTab(t);
      setVisited((v) => new Set(v).add(t));
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', onHash);
    window.addEventListener('popstate', onHash);
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('popstate', onHash);
    };
  }, []);

  const selectTab = (t: TabKey) => {
    setTab(t);
    setVisited((v) => new Set(v).add(t));
    history.pushState(null, '', `/app/${t}`);
    window.scrollTo({ top: 0 });
  };

  const closeHow = useCallback(() => setHowOpen(false), []);

  const panel = (key: TabKey, node: React.ReactNode) => (
    <div role="tabpanel" id={`panel-${key}`} aria-labelledby={`tab-${key}`} hidden={tab !== key}>
      {visited.has(key) && node}
    </div>
  );

  return (
    <MarketProvider active={visited.has('market') || visited.has('data')}>
    <div className="min-h-dvh lg:pl-60">
      <Sidebar tab={tab} onTab={selectTab} onHow={() => setHowOpen(true)} howOpen={howOpen} onTeam={() => setTeamOpen(true)} />
      <div className="flex min-h-dvh flex-col">
        <SyncBanner />
        <TopBar tab={tab} />
        <main className="mx-auto w-full max-w-[1320px] flex-1 px-3.5 pt-5 pb-8 sm:px-6 sm:pt-7 lg:px-8">
          {panel(
            'market',
            <Suspense fallback={<PageSkeleton />}>
              <MarketPage onOpenPipeline={() => selectTab('pipeline')} onOpenData={() => selectTab('data')} />
            </Suspense>,
          )}
          {panel('pipeline', <Pipeline onOpenDeal={() => selectTab('deal')} onOpenListing={() => selectTab('market')} onOpenMarket={() => selectTab('market')} />)}
          {panel('deal', <DealDesk />)}
          {panel('leasing', <Leasing />)}
          {panel(
            'data',
            <Suspense fallback={<PageSkeleton />}>
              <DataPage />
            </Suspense>,
          )}
          {panel('activity', <AuditTrail />)}
        </main>
        <footer className="border-t border-slate-200">
          <div className="mx-auto flex max-w-[1320px] flex-col gap-1 px-3.5 py-5 text-[12px] text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
            <span>Built by Divyansh Maurya</span>
            <span className="flex flex-wrap gap-x-4 gap-y-1">
              <span>Market listings are sample data until a live feed is connected. Not investment advice.</span>
              <a href="/terms" className="hover:text-slate-700">Terms</a>
              <a href="/privacy" className="hover:text-slate-700">Privacy</a>
            </span>
          </div>
        </footer>
      </div>
      <HowItWorks open={howOpen} onClose={closeHow} />
      <TeamPanel open={teamOpen} onClose={closeTeam} />
      <ChatAssistant />
    </div>
    </MarketProvider>
  );
}
