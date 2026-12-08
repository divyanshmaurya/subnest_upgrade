import { useEffect, useState, type ReactNode } from 'react';
import { Wordmark } from '../components/Header';
import { cx } from '../components/ui';
import { fmtDate } from '../../shared/format';
import type { Manifest } from '../../shared/records/types';
import { HeroSearch } from './HeroSearch';
import { RECORDS_URL } from '../records/RecordsState';

// The product site, for a New York owner-operator. Every claim describes something the app does
// today. No stock photos, logos, testimonials, customer counts or market statistics: the visuals
// are the product itself, starting with a working search of the public records.

const SALES_EMAIL = (import.meta.env.VITE_SALES_EMAIL as string | undefined)?.trim() || '';
const demoMail = SALES_EMAIL ? `mailto:${SALES_EMAIL}?subject=${encodeURIComponent('SubNest walkthrough')}` : '';

function Cta({ href, children, variant = 'primary', className }: { href: string; children: ReactNode; variant?: 'primary' | 'ghostDark' | 'secondary'; className?: string }) {
  const look = {
    primary: 'bg-brass-500 text-white shadow-[0_1px_2px_rgba(0,0,0,0.2)] hover:bg-brass-600',
    ghostDark: 'text-white ring-1 ring-white/25 hover:bg-white/[0.07] ring-inset',
    secondary: 'bg-white text-slate-900 ring-1 ring-slate-300 ring-inset hover:bg-slate-50',
  }[variant];
  return (
    <a href={href} className={cx('inline-flex h-11 items-center justify-center gap-2 rounded-lg px-5 text-[14.5px] font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass-300', look, className)}>
      {children}
    </a>
  );
}

const Arrow = () => (
  <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true">
    <path d="M3 8h9.5M9 4.5L12.5 8 9 11.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** The job, in the order a firm does it. Each step names the screen that does it. */
const JOB = [
  {
    step: 'Find',
    screen: 'Market · Targets and Buildings',
    body: 'Every Manhattan building of 20,000 gross SF or more, with its recorded deeds and mortgages, reported occupancy, securitized loans, liens, facade and job filings. Targets ranks the ones inside your buy box by signals you can read point by point: a loan coming due, low occupancy, a mortgage that changed hands, unused floor area.',
  },
  {
    step: 'Screen',
    screen: 'Conversions and Quick underwrite',
    body: 'The office-to-residential screen applies the City of Yes eligibility rules and a physical fit score, and shows which buildings have already filed. A quick underwrite runs in-place and value-add cases from the price you enter and the NOI and occupancy on record.',
  },
  {
    step: 'Underwrite',
    screen: 'Deal Desk',
    body: 'Start from the public record or upload the offering memo. Every figure keeps its source: the quote from the memo, or the record it came from. Cash flow, returns and debt sizing are computed in tested code, and anything that does not reconcile is flagged.',
  },
  {
    step: 'Finance',
    screen: 'Debt and quote comparison',
    body: 'Securitized loans with their maturity, coverage and the refinance gap at today’s published rates. Compare two to five lender quotes side by side: proceeds the sizing tests allow, debt service, coverage, all-in cost and cash out.',
  },
  {
    step: 'Operate',
    screen: 'Portfolio, Leasing and partner reports',
    body: 'Add the buildings you own from the public record and paste their rent rolls. Lease expirations, a debt maturity ladder, availabilities for brokers, inquiry matching, and a quarterly partner report with a distribution waterfall.',
  },
];

const SOURCE_TEXT: Record<string, string> = {
  pluto: 'Buildings and lots (MapPLUTO), NYC Department of City Planning',
  acris: 'Recorded deeds and mortgages (ACRIS), NYC Department of Finance',
  benchmarking: 'Energy and occupancy reports (Local Law 84)',
  housing: 'Housing Database, NYC Department of City Planning',
  filings: 'Job filings, NYC Department of Buildings',
  rates: 'SOFR (New York Fed) and Treasury par yields (U.S. Treasury)',
  sec: 'Securitized loan reports (SEC EDGAR)',
  liens: 'Tax lien sale lists, NYC Department of Finance',
  charges: 'Property charges, NYC Department of Finance',
  facades: 'Facade inspections (FISP), NYC Department of Buildings',
  violations: 'Building violations, NYC Department of Buildings',
  storefronts: 'Storefront registry, NYC Department of Finance',
  sales: 'Rolling and annual sales, NYC Department of Finance',
};

function DataSources() {
  const [m, setM] = useState<Manifest | null>(null);
  useEffect(() => {
    let live = true;
    const get = (u: string) => fetch(u).then((r) => (r.ok ? (r.json() as Promise<Manifest>) : null)).catch(() => null);
    void Promise.all([get('/data/records/manifest.json'), RECORDS_URL ? get(`${RECORDS_URL}/records/manifest.json`) : Promise.resolve(null)]).then(([b, a]) => {
      if (live) setM(a && (!b || a.generatedAt >= b.generatedAt) ? a : b);
    });
    return () => {
      live = false;
    };
  }, []);
  const sources = (m?.sources ?? []).filter((s) => s.id in SOURCE_TEXT);
  return (
    <ul className="mt-10 divide-y divide-slate-200 rounded-2xl bg-white ring-1 ring-slate-200">
      {sources.length === 0 && <li className="px-5 py-4 text-[14px] text-slate-500">Loading the source list…</li>}
      {sources.map((s) => (
        <li key={s.id} className="flex flex-col gap-1 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <a href={s.url} target="_blank" rel="noreferrer" className="text-[14.5px] font-semibold text-slate-900 hover:underline">
            {SOURCE_TEXT[s.id]}
          </a>
          <span className="text-[12.5px] text-slate-500 tnum">
            {s.state === 'loaded' || (s.rows > 0 && s.file)
              ? `${s.rows.toLocaleString('en-US')} rows · ${s.publisherUpdated ? `published ${fmtDate(s.publisherUpdated)}` : s.period ?? ''} · checked ${fmtDate(s.lastCheck)}`
              : 'Not loaded yet'}
          </span>
        </li>
      ))}
    </ul>
  );
}

export default function Landing() {
  useEffect(() => {
    document.title = 'SubNest — New York buildings, from the public record';
  }, []);
  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900">
      <header className="absolute inset-x-0 top-0 z-20">
        <div className="mx-auto flex h-18 max-w-[1200px] items-center justify-between gap-4 px-5 sm:px-8">
          <a href="/" aria-label="SubNest home" className="rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass-300">
            <Wordmark tone="onDark" />
          </a>
          <nav aria-label="Site" className="hidden items-center gap-7 text-[14px] font-semibold text-ink-100 md:flex">
            <a href="#job" className="hover:text-white">How it works</a>
            <a href="#data" className="hover:text-white">The data</a>
          </nav>
          <div className="flex items-center gap-2">
            <a href="/app" className="hidden px-3 text-[13.5px] font-semibold text-ink-100 hover:text-white sm:inline">
              Sign in
            </a>
            <Cta href="/app?signup" variant="ghostDark" className="h-9 px-4 text-[13.5px]">
              Get started
            </Cta>
          </div>
        </div>
      </header>

      <section className="relative bg-ink-950 pt-32 pb-20 text-white sm:pt-40 sm:pb-24">
        <div className="pointer-events-none absolute inset-0 opacity-[0.35] [background-image:linear-gradient(rgba(255,255,255,0.05)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.05)_1px,transparent_1px)] [background-size:56px_56px]" />
        <div className="relative mx-auto max-w-[1200px] px-5 sm:px-8">
          <div className="max-w-[760px]">
            <p className="text-[12px] font-bold tracking-[0.16em] text-brass-300 uppercase">For owner-operators in New York</p>
            <h1 className="mt-5 font-serif text-[40px] leading-[1.04] font-medium tracking-[-0.025em] sm:text-[60px]">
              One database to find, underwrite, finance, lease and report on <span className="text-brass-300 italic">New York buildings.</span>
            </h1>
            <p className="mt-6 max-w-[620px] text-[17px] leading-relaxed text-ink-100">
              Built on the city’s and the SEC’s public records, checked every hour. It replaces the spreadsheet of targets, the folder of offering memos and the rent-roll workbook with one workspace your team shares.
            </p>
          </div>
          <div className="mt-9">
            <HeroSearch />
            <p className="mt-3 text-[12.5px] text-ink-300">Try it: no sign-in. Manhattan buildings of 20,000 gross SF or more.</p>
          </div>
          <div className="mt-9 flex flex-wrap gap-3">
            <Cta href="/app?signup">
              Create your workspace <Arrow />
            </Cta>
            {demoMail && (
              <Cta href={demoMail} variant="ghostDark">
                Book a walkthrough
              </Cta>
            )}
          </div>
        </div>
      </section>

      <section id="job" className="scroll-mt-10 py-20 sm:py-24">
        <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
          <SectionHead eyebrow="How it works" title="The job, in order" body="Each step is a screen in the workspace, and each number on it shows where it came from." />
          <ol className="mt-12 space-y-4">
            {JOB.map((j, i) => (
              <li key={j.step} className="grid gap-4 rounded-2xl bg-white p-6 ring-1 ring-slate-200 sm:grid-cols-[180px_1fr] sm:p-7">
                <div>
                  <span className="font-serif text-[30px] leading-none font-medium text-brass-600 tnum">{String(i + 1).padStart(2, '0')}</span>
                  <h3 className="mt-2 font-serif text-[24px] font-medium tracking-[-0.01em]">{j.step}</h3>
                  <p className="mt-1 text-[11px] font-bold tracking-[0.1em] text-slate-500 uppercase">{j.screen}</p>
                </div>
                <p className="text-[15px] leading-relaxed text-slate-700">{j.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="bg-ink-900 py-20 text-white sm:py-24">
        <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
          <SectionHead
            dark
            eyebrow="The method"
            title="Numbers you can defend in committee"
            body="The AI reads documents and turns plain English into filters. Every number is computed by code, every AI-written sentence is checked against those numbers, and every edit, approval and export lands in an audit trail."
          />
        </div>
      </section>

      <section id="data" className="scroll-mt-10 py-20 sm:py-24">
        <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
          <SectionHead
            eyebrow="Where the data comes from"
            title="Public records, as published"
            body="Each source keeps its publisher, its date and the date SubNest last checked it. Checked hourly. Updated when the publisher updates."
          />
          <DataSources />
          <p className="mt-6 max-w-[760px] text-[14.5px] leading-relaxed text-slate-600">
            What SubNest does not have: listings and asking rents are licensed data, so a firm adds or imports its own. They stay in that firm’s workspace.
          </p>
        </div>
      </section>

      <section className="px-5 pb-20 sm:px-8 sm:pb-24">
        <div className="mx-auto max-w-[1200px] rounded-3xl bg-ink-950 px-7 py-14 text-white sm:px-14">
          <div className="max-w-[600px]">
            <h2 className="font-serif text-[32px] leading-[1.1] font-medium tracking-[-0.02em] sm:text-[40px]">Start with the buildings you already watch.</h2>
            <p className="mt-4 text-[16px] leading-relaxed text-ink-200">Create a workspace, add your buy box, and invite your team. Nothing to install.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Cta href="/app?signup">
                Get started <Arrow />
              </Cta>
              {demoMail && (
                <Cta href={demoMail} variant="ghostDark">
                  Book a walkthrough
                </Cta>
              )}
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1200px] flex-col gap-3 px-5 py-8 text-[13px] text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <div className="flex items-center gap-4">
            <Wordmark />
            <span>Built by Divyansh Maurya</span>
          </div>
          <span className="flex flex-wrap gap-x-4 gap-y-1">
            <span>Public records as published, with their source and date. Not investment advice.</span>
            <a href="/terms" className="hover:text-slate-700">Terms</a>
            <a href="/privacy" className="hover:text-slate-700">Privacy</a>
          </span>
        </div>
      </footer>
    </div>
  );
}

function SectionHead({ eyebrow, title, body, dark }: { eyebrow: string; title: string; body: string; dark?: boolean }) {
  return (
    <div className="max-w-[680px]">
      <p className={cx('text-[12px] font-bold tracking-[0.16em] uppercase', dark ? 'text-brass-300' : 'text-brass-600')}>{eyebrow}</p>
      <h2 className="mt-3 font-serif text-[32px] leading-[1.08] font-medium tracking-[-0.02em] sm:text-[42px]">{title}</h2>
      <p className={cx('mt-4 text-[16px] leading-relaxed', dark ? 'text-ink-200' : 'text-slate-600')}>{body}</p>
    </div>
  );
}
