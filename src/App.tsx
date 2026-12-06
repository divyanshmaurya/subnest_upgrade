import { useEffect, useState } from 'react';
import { Header, TABS, type TabKey } from './components/Header';
import { HowItWorks } from './components/HowItWorks';
import { DealDesk } from './tabs/DealDesk';
import { DealProvider } from './state/DealState';
import { checkLiveAI } from './lib/askAI';

function tabFromHash(): TabKey {
  const h = window.location.hash.replace('#', '');
  return (TABS.find((t) => t.key === h)?.key ?? 'deal') as TabKey;
}

function readHowOpen(): boolean {
  try {
    return localStorage.getItem('subnest.howHidden') !== '1';
  } catch {
    return true;
  }
}

export default function App() {
  const [tab, setTab] = useState<TabKey>(tabFromHash);
  const [howOpen, setHowOpen] = useState(readHowOpen);

  useEffect(() => {
    void checkLiveAI();
    const onHash = () => setTab(tabFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const selectTab = (t: TabKey) => {
    setTab(t);
    history.replaceState(null, '', `#${t}`);
    window.scrollTo({ top: 0 });
  };

  const toggleHow = (open: boolean) => {
    setHowOpen(open);
    try {
      localStorage.setItem('subnest.howHidden', open ? '0' : '1');
    } catch {
      /* ignore */
    }
  };

  return (
    <DealProvider>
      <div className="flex min-h-dvh flex-col">
        <Header tab={tab} onTab={selectTab} howOpen={howOpen} onToggleHow={() => toggleHow(!howOpen)} />
        {howOpen && <HowItWorks onClose={() => toggleHow(false)} />}
        <main className="mx-auto w-full max-w-7xl flex-1 px-3 py-4 sm:px-6 sm:py-6">
          <div role="tabpanel" id="panel-deal" aria-labelledby="tab-deal" hidden={tab !== 'deal'}>
            <DealDesk />
          </div>
          <div role="tabpanel" id="panel-leasing" aria-labelledby="tab-leasing" hidden={tab !== 'leasing'}>
            <p className="text-[14px] text-slate-500">Leasing is coming next.</p>
          </div>
          <div role="tabpanel" id="panel-ask" aria-labelledby="tab-ask" hidden={tab !== 'ask'}>
            <p className="text-[14px] text-slate-500">Ask SubNest is coming next.</p>
          </div>
        </main>
        <footer className="border-t border-slate-200 bg-white">
          <div className="mx-auto flex max-w-7xl flex-col gap-1 px-4 py-4 text-[12px] text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <span>Built by Divyansh Maurya</span>
            <span>Prototype. All names, buildings and figures are fictional sample data. Not investment advice.</span>
          </div>
        </footer>
      </div>
    </DealProvider>
  );
}
