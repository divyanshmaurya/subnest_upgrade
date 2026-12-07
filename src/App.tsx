import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { PrototypeStrip, Sidebar, TABS, TopBar, type TabKey } from './components/Header';
import { HowItWorks } from './components/HowItWorks';
import { DealDesk } from './tabs/DealDesk';
import { DealProvider } from './state/DealState';
import { LeasingProvider } from './state/LeasingState';
import { WorkspaceProvider, useWorkspace } from './state/Workspace';
import { SignIn } from './pages/SignIn';
import { Leasing } from './tabs/Leasing';
import { Ask } from './tabs/Ask';
import { Pipeline } from './pages/Pipeline';
import { AuditTrail } from './pages/AuditTrail';
import { checkLiveAI } from './lib/askAI';
import { ChatAssistant } from './components/ChatAssistant';

const Landing = lazy(() => import('./pages/Landing'));

const DEFAULT_TAB: TabKey = 'pipeline';

function tabFromHash(): TabKey {
  const h = window.location.hash.replace('#', '');
  return (TABS.find((t) => t.key === h)?.key ?? DEFAULT_TAB) as TabKey;
}

function isAppPath(): boolean {
  return /^\/app(\/|$)/.test(window.location.pathname);
}

export default function App() {
  // Old links (/#deal) still open the app.
  if (!isAppPath() && TABS.some((t) => `#${t.key}` === window.location.hash)) {
    history.replaceState(null, '', `/app${window.location.hash}`);
  }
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
  return ws.signedIn ? <Workspace /> : <SignIn />;
}

function Workspace() {
  const [tab, setTab] = useState<TabKey>(tabFromHash);
  const [howOpen, setHowOpen] = useState(false);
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
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const selectTab = (t: TabKey) => {
    setTab(t);
    setVisited((v) => new Set(v).add(t));
    history.replaceState(null, '', `#${t}`);
    window.scrollTo({ top: 0 });
  };

  const closeHow = useCallback(() => setHowOpen(false), []);

  const panel = (key: TabKey, node: React.ReactNode) => (
    <div role="tabpanel" id={`panel-${key}`} aria-labelledby={`tab-${key}`} hidden={tab !== key}>
      {visited.has(key) && node}
    </div>
  );

  return (
    <div className="min-h-dvh lg:pl-60">
      <PrototypeStrip />
      <Sidebar tab={tab} onTab={selectTab} onHow={() => setHowOpen(true)} howOpen={howOpen} />
      <div className="flex min-h-dvh flex-col">
        <TopBar tab={tab} />
        <main className="mx-auto w-full max-w-[1320px] flex-1 px-3.5 pt-5 pb-8 sm:px-6 sm:pt-7 lg:px-8">
          {panel('pipeline', <Pipeline onOpenDeal={() => selectTab('deal')} />)}
          {panel('deal', <DealDesk />)}
          {panel('leasing', <Leasing />)}
          {panel('ask', <Ask />)}
          {panel('activity', <AuditTrail />)}
        </main>
        <footer className="border-t border-slate-200">
          <div className="mx-auto flex max-w-[1320px] flex-col gap-1 px-3.5 py-5 text-[12px] text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
            <span>Built by Divyansh Maurya</span>
            <span>Demo workspace. All names, buildings and figures are fictional sample data. Not investment advice.</span>
          </div>
        </footer>
      </div>
      <HowItWorks open={howOpen} onClose={closeHow} />
      <ChatAssistant />
    </div>
  );
}
