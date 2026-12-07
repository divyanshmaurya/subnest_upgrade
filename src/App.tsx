import { useCallback, useEffect, useState } from 'react';
import { PrototypeStrip, Sidebar, TABS, TopBar, type TabKey } from './components/Header';
import { HowItWorks } from './components/HowItWorks';
import { DealDesk } from './tabs/DealDesk';
import { DealProvider } from './state/DealState';
import { LeasingProvider } from './state/LeasingState';
import { Leasing } from './tabs/Leasing';
import { Ask } from './tabs/Ask';
import { checkLiveAI } from './lib/askAI';

function tabFromHash(): TabKey {
  const h = window.location.hash.replace('#', '');
  return (TABS.find((t) => t.key === h)?.key ?? 'deal') as TabKey;
}

export default function App() {
  const [tab, setTab] = useState<TabKey>(tabFromHash);
  const [howOpen, setHowOpen] = useState(false);
  // Tabs mount on first visit (so nothing calls the AI for a tab nobody opened) and then stay mounted.
  const [visited, setVisited] = useState<Set<TabKey>>(() => new Set([tabFromHash()]));

  useEffect(() => {
    void checkLiveAI();
    const onHash = () => {
      const t = tabFromHash();
      setTab(t);
      setVisited((v) => new Set(v).add(t));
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

  return (
    <DealProvider>
      <LeasingProvider>
      <div className="min-h-dvh lg:pl-60">
        <PrototypeStrip />
        <Sidebar tab={tab} onTab={selectTab} onHow={() => setHowOpen(true)} howOpen={howOpen} />
        <div className="flex min-h-dvh flex-col">
        <TopBar tab={tab} />
        <main className="mx-auto w-full max-w-[1320px] flex-1 px-3.5 pt-5 pb-8 sm:px-6 sm:pt-7 lg:px-8">
          <div role="tabpanel" id="panel-deal" aria-labelledby="tab-deal" hidden={tab !== 'deal'}>
            <DealDesk />
          </div>
          <div role="tabpanel" id="panel-leasing" aria-labelledby="tab-leasing" hidden={tab !== 'leasing'}>
            {visited.has('leasing') && <Leasing />}
          </div>
          <div role="tabpanel" id="panel-ask" aria-labelledby="tab-ask" hidden={tab !== 'ask'}>
            {visited.has('ask') && <Ask />}
          </div>
        </main>
        <footer className="border-t border-slate-200">
          <div className="mx-auto flex max-w-[1320px] flex-col gap-1 px-3.5 py-5 text-[12px] text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
            <span>Built by Divyansh Maurya</span>
            <span>Prototype. All names, buildings and figures are fictional sample data. Not investment advice.</span>
          </div>
        </footer>
        </div>
        <HowItWorks open={howOpen} onClose={closeHow} />
      </div>
      </LeasingProvider>
    </DealProvider>
  );
}
