import { NYC_SAMPLE_FUNNEL } from '../../shared/marketConfig';
import { useEffect, type ReactNode } from 'react';
import { Wordmark } from '../components/Header';
import { SAFEGUARDS } from '../components/HowItWorks';
import { cx } from '../components/ui';

// The product site. Every claim on this page describes something the app does today; the
// roadmap is labelled as such. No customer logos, testimonials or usage numbers.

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

/** A quiet line drawing of a city block, for the hero. */
function Skyline({ className }: { className?: string }) {
  const s = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.2 } as const;
  const windows = (x: number, y: number, cols: number, rows: number, dx = 14, dy = 16) =>
    Array.from({ length: cols * rows }, (_, i) => <rect key={`${x}-${i}`} x={x + (i % cols) * dx} y={y + Math.floor(i / cols) * dy} width="6" height="8" {...s} />);
  return (
    <svg viewBox="0 0 640 260" className={className} aria-hidden="true">
      <path d="M0 259.5h640" {...s} />
      <path d="M20 259V150h70v109" {...s} />
      {windows(32, 164, 4, 5)}
      <path d="M100 259V70h90v189M118 70V50h54v20M145 50V28" {...s} />
      {windows(112, 86, 5, 10, 15, 17)}
      <path d="M200 259V120l45-30 45 30v139" {...s} />
      {windows(214, 134, 5, 7)}
      <path d="M300 259V40h64v219M300 40l32-24 32 24" {...s} />
      {windows(310, 58, 4, 12, 13, 16)}
      <path d="M374 259V140h110v119" {...s} />
      {windows(386, 154, 7, 6)}
      <path d="M494 259V96h56v163M494 96h56M506 96V82h32v14" {...s} />
      {windows(504, 110, 3, 9)}
      <path d="M560 259V170h64v89" {...s} />
      {windows(570, 182, 4, 4)}
    </svg>
  );
}

const MODULES = [
  {
    name: 'Deal Desk',
    who: 'Acquisitions',
    body: 'Drop in an offering memo PDF. SubNest extracts the deal terms and rent roll with source quotes, rebuilds cap rate, WALT and rollover in code, and flags anything that does not reconcile.',
    points: ['Lease-by-lease cash flow, levered and unlevered IRR', 'Debt sizing on LTV, DSCR and debt yield', 'Stacking plan and Excel export'],
  },
  {
    name: 'Pipeline',
    who: 'Principals and IC',
    body: 'Every opportunity from screening to close, with computed cap rate and price per SF, modeled IRR from Deal Desk and the memo’s approval status.',
    points: ['Board and table views', 'Stage changes recorded', 'Open-pipeline and weighted-cap rollups'],
  },
  {
    name: 'Leasing',
    who: 'Leasing and brokers',
    body: 'Inquiries in other languages are read, scored and matched to vacant suites by code. Replies are drafted in the inquirer’s language and wait for a person to approve.',
    points: ['Lead score with its formula', 'Suite matching on size, budget and timing', 'Tour slots and routing'],
  },
  {
    name: 'Assistant',
    who: 'Anyone at the firm',
    body: 'Plain-English questions, typed or spoken, about the deal, the rent roll, the pipeline or the leasing inbox. Answers come from the same calculators, with sources, and every number is checked against the tool results.',
    points: ['“What is the 5-year levered IRR at a 7% exit?”', 'Cites rent roll rows and formulas', 'Says so when the data has no answer'],
  },
];

const GOVERNANCE = [
  { title: 'Audit trail', body: 'Extractions, edits, memo drafts, approvals, stage changes and exports, each with who and when. Exportable to CSV.' },
  { title: 'Investment committee sign-off', body: 'Analysts submit the memo; principals approve or send it back with a comment. Editing an approved memo resets it to draft.' },
  { title: 'Grounded numbers', body: 'Every number in an AI-written memo or answer is checked against the computed inputs, and anything that does not match is flagged.' },
  { title: 'Keys stay on the server', body: 'Model calls go through a server function. No API key ever reaches the browser, and the memo writer sees the computed metrics, never the raw document.' },
];

const STEPS = [
  { n: '01', t: 'Upload the memo', b: 'PDF or pasted text. The text layer is read in the browser.' },
  { n: '02', t: 'Review the flags', b: 'Stated vs computed, side by side. Fix a value and everything recomputes.' },
  { n: '03', t: 'Model the deal', b: 'Hold, exit cap, renewal odds and debt. See the IRR grid and the max price.' },
  { n: '04', t: 'Send to IC', b: 'A one-page memo with every figure traced, ready for sign-off.' },
];

export default function Landing() {
  useEffect(() => {
    document.title = 'SubNest — Underwriting and leasing software for commercial real estate';
  }, []);
  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900">
      {/* ------------------------------------------------------------ nav */}
      <header className="absolute inset-x-0 top-0 z-20">
        <div className="mx-auto flex h-18 max-w-[1200px] items-center justify-between gap-4 px-5 sm:px-8">
          <a href="/" aria-label="SubNest home">
            <Wordmark tone="onDark" />
          </a>
          <nav aria-label="Site" className="hidden items-center gap-7 text-[14px] font-semibold text-ink-100 md:flex">
            <a href="#sourcing" className="hover:text-white">Sourcing</a>
            <a href="#product" className="hover:text-white">Product</a>
            <a href="#method" className="hover:text-white">Method</a>
            <a href="#governance" className="hover:text-white">Governance</a>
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

      {/* ----------------------------------------------------------- hero */}
      <section className="relative overflow-hidden bg-ink-950 pt-32 pb-0 text-white sm:pt-40">
        <div className="pointer-events-none absolute inset-0 opacity-[0.35] [background-image:linear-gradient(rgba(255,255,255,0.05)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.05)_1px,transparent_1px)] [background-size:56px_56px]" />
        <Skyline className="pointer-events-none absolute right-[-40px] bottom-[150px] hidden w-[620px] text-ink-700 lg:block" />
        <div className="relative mx-auto max-w-[1200px] px-5 sm:px-8">
          <div className="max-w-[720px] animate-fade-up">
            <p className="text-[12px] font-bold tracking-[0.16em] text-brass-300 uppercase">Underwriting and leasing for commercial real estate</p>
            <h1 className="mt-5 font-serif text-[44px] leading-[1.02] font-medium tracking-[-0.025em] sm:text-[64px]">
              From offering memo to IC memo, <span className="text-brass-300 italic">every number traced.</span>
            </h1>
            <p className="mt-6 max-w-[580px] text-[17px] leading-relaxed text-ink-100">
              SubNest reads the memo and rent roll, rebuilds every metric in tested code with a link to its source line, and flags what does not reconcile, so your
              team spends its time on judgment, not on retyping a rent roll.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Cta href="/app?signup">
                Create your workspace <Arrow />
              </Cta>
              {demoMail && (
                <Cta href={demoMail} variant="ghostDark">
                  Book a walkthrough
                </Cta>
              )}
            </div>
            <p className="mt-4 text-[12.5px] text-ink-300">Sign up with email or Google. Invite your team once you’re in.</p>
          </div>

          {/* Product frame */}
          <div className="relative mt-14 animate-fade-up sm:mt-16" style={{ animationDelay: '120ms' }}>
            <div className="overflow-hidden rounded-t-xl bg-white shadow-[0_-20px_60px_-20px_rgba(0,0,0,0.5)] ring-1 ring-white/10">
              <div className="flex h-9 items-center gap-1.5 border-b border-slate-200 bg-slate-100 px-4">
                <span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
                <span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
                <span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
                <span className="ml-3 truncate text-[11.5px] text-slate-500">SubNest · Deal Desk · The Calloway Building (sample)</span>
              </div>
              <img
                src="/product/returns.jpg"
                alt="SubNest Deal Desk showing the returns model for a fictional office building: IRR and equity multiple tiles, the assumptions and a sensitivity grid."
                className="block w-full"
                width={1440}
                height={860}
              />
            </div>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------- facts */}
      <section className="border-b border-slate-200 bg-white">
        <dl className="mx-auto grid max-w-[1200px] grid-cols-2 divide-slate-200 px-5 sm:px-8 lg:grid-cols-4 lg:divide-x">
          {[
            ['13 fields', 'extracted from each memo, each with its source quote'],
            ['Lease by lease', 'cash flow from the rent roll, renewals and downtime'],
            ['0 numbers', 'computed by the AI. The model reads; code calculates'],
            ['1 click', 'to a five-sheet Excel underwriting workbook'],
          ].map(([k, v]) => (
            <div key={k} className="px-1 py-7 lg:px-7 lg:first:pl-0">
              <dt className="font-serif text-[26px] leading-none font-medium text-ink-800">{k}</dt>
              <dd className="mt-2 text-[13.5px] leading-snug text-slate-600">{v}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* ------------------------------------------------------- market */}
      <section id="sourcing" className="scroll-mt-10 py-20 sm:py-24">
        <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
          <SectionHead
            eyebrow="Deal sourcing"
            title="From every listing to a shortlist"
            body="Every property for sale in the market in one database, scored against your buy box each morning. Comps, signals and fit scores are computed by code from the rows, and every one shows its formula."
          />
          <ol className="mt-12 grid gap-px overflow-hidden rounded-2xl bg-slate-200 ring-1 ring-slate-200 sm:grid-cols-2 lg:grid-cols-4">
            {[
              [NYC_SAMPLE_FUNNEL.active.toLocaleString('en-US'), 'listings in the database', 'Broker feeds and public records, deduplicated and validated, with an ingest report.'],
              [NYC_SAMPLE_FUNNEL.inBuyBox.toLocaleString('en-US'), 'inside your buy box', 'Asset class, area and deal size, edited in one panel and saved with an audit entry.'],
              [String(NYC_SAMPLE_FUNNEL.topMatches), 'top matches today', 'Ranked by a 0–100 fit score: mandate, pricing against comps, and eight signals.'],
              ['1 click', 'to a screening memo', 'Quick underwrite with the debt sizing and returns code, then into the pipeline.'],
            ].map(([n, k, v]) => (
              <li key={k} className="bg-white p-6 sm:p-7">
                <div className="font-serif text-[40px] leading-none font-medium text-ink-800 tnum">{n}</div>
                <div className="mt-2 text-[14px] font-bold text-slate-900">{k}</div>
                <p className="mt-2 text-[13.5px] leading-relaxed text-slate-600">{v}</p>
              </li>
            ))}
          </ol>
          <div className="mt-8 grid gap-6 md:grid-cols-3">
            {[
              ['Why each one is interesting', 'Priced below comps, repeated price cuts, a loan maturing within a year, low occupancy, below-market rents, unused air rights, a motivated seller. Each signal lists its threshold and the rows that fired it.'],
              ['Ask in plain English', 'Type “retail in Brooklyn under $30M priced below comps”. The AI only turns words into a filter you can edit; the SQL is built by code and every result comes from the database.'],
              ['One schema, any city', 'New York and London run on the same Postgres schema, ingest rules and scoring. A new market is a configuration row and a feed.'],
            ].map(([t, b]) => (
              <div key={t} className="border-t border-slate-300 pt-5">
                <h3 className="text-[16px] font-bold text-slate-900">{t}</h3>
                <p className="mt-1.5 text-[14px] leading-relaxed text-slate-600">{b}</p>
              </div>
            ))}
          </div>
          <div className="mt-10 flex flex-wrap items-center gap-4">
            <Cta href="/app/market">
              Explore the Market <Arrow />
            </Cta>
            <span className="text-[12.5px] text-slate-500">Market listings are sample data (real neighborhoods, invented buildings) until a live feed is connected.</span>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------ product */}
      <section id="product" className="scroll-mt-10 py-20 sm:py-24">
        <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
          <SectionHead eyebrow="The product" title="One workspace for the deal team" body="Built around how acquisitions, leasing and the investment committee already work, with the analyst’s spreadsheet logic kept in code you can audit." />
          <div className="mt-12 grid gap-4 md:grid-cols-2">
            {MODULES.map((m) => (
              <article key={m.name} className="flex flex-col rounded-2xl bg-white p-6 ring-1 ring-slate-200 sm:p-7">
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="font-serif text-[24px] font-medium tracking-[-0.01em]">{m.name}</h3>
                  <span className="text-[11px] font-bold tracking-[0.12em] text-brass-600 uppercase">{m.who}</span>
                </div>
                <p className="mt-3 text-[14.5px] leading-relaxed text-slate-600">{m.body}</p>
                <ul className="mt-5 space-y-2 border-t border-slate-100 pt-5 text-[13.5px] text-slate-700">
                  {m.points.map((p) => (
                    <li key={p} className="flex gap-2.5">
                      <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rotate-45 bg-brass-500" aria-hidden="true" />
                      {p}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------- method */}
      <section id="method" className="scroll-mt-10 bg-ink-900 py-20 text-white sm:py-24">
        <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
          <SectionHead dark eyebrow="The method" title="Numbers you can defend in committee" body="AI is good at reading documents and bad at arithmetic. SubNest uses it only for the first." />
          <ol className="mt-12 grid gap-px overflow-hidden rounded-2xl bg-white/10 md:grid-cols-3">
            {SAFEGUARDS.map((s, i) => (
              <li key={s.title} className="bg-ink-900 p-7">
                <span className="font-serif text-[34px] leading-none font-medium text-brass-300 tnum">{i + 1}</span>
                <h3 className="mt-4 text-[17px] font-bold">{s.title}</h3>
                <p className="mt-2 text-[14px] leading-relaxed text-ink-200">{s.body}</p>
              </li>
            ))}
          </ol>
          <div className="mt-14 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s) => (
              <div key={s.n} className="border-t border-white/15 pt-5">
                <div className="text-[12px] font-bold tracking-[0.14em] text-brass-300 tnum">{s.n}</div>
                <h4 className="mt-2 text-[16px] font-bold">{s.t}</h4>
                <p className="mt-1.5 text-[13.5px] leading-relaxed text-ink-200">{s.b}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* --------------------------------------------------- governance */}
      <section id="governance" className="scroll-mt-10 py-20 sm:py-24">
        <div className="mx-auto grid max-w-[1200px] gap-12 px-5 sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
          <div>
            <SectionHead eyebrow="Governance" title="Built for an investment committee, not a chat window" body="Who changed what, who approved it, and which document every figure came from." />
            <div className="mt-8 rounded-xl bg-brass-50 p-5 ring-1 ring-brass-200">
              <div className="text-[11px] font-bold tracking-[0.12em] text-brass-700 uppercase">For pilot firms</div>
              <p className="mt-2 text-[14px] leading-relaxed text-brass-800">
                Single sign-on, firm-level permissions, a server-side audit store and connections to your own deal data are on the roadmap and scoped with each pilot.
              </p>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {GOVERNANCE.map((g) => (
              <div key={g.title} className="rounded-2xl bg-white p-6 ring-1 ring-slate-200">
                <h3 className="text-[16px] font-bold">{g.title}</h3>
                <p className="mt-2 text-[14px] leading-relaxed text-slate-600">{g.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ----------------------------------------------------------- CTA */}
      <section className="px-5 pb-20 sm:px-8 sm:pb-24">
        <div className="relative mx-auto max-w-[1200px] overflow-hidden rounded-3xl bg-ink-950 px-7 py-14 text-white sm:px-14">
          <Skyline className="pointer-events-none absolute right-0 bottom-0 hidden w-[460px] text-ink-800 md:block" />
          <div className="relative max-w-[560px]">
            <h2 className="font-serif text-[34px] leading-[1.1] font-medium tracking-[-0.02em] sm:text-[42px]">Underwrite your next deal in minutes.</h2>
            <p className="mt-4 text-[16px] leading-relaxed text-ink-200">Create a workspace, upload an offering memo and get a reconciled rent roll, returns model and IC memo draft. Nothing to install; sample memos are there if you want to try it first.</p>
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
            <span>Not investment advice.</span>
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
    <div className="max-w-[640px]">
      <p className={cx('text-[12px] font-bold tracking-[0.16em] uppercase', dark ? 'text-brass-300' : 'text-brass-600')}>{eyebrow}</p>
      <h2 className="mt-3 font-serif text-[34px] leading-[1.08] font-medium tracking-[-0.02em] sm:text-[44px]">{title}</h2>
      <p className={cx('mt-4 text-[16px] leading-relaxed', dark ? 'text-ink-200' : 'text-slate-600')}>{body}</p>
    </div>
  );
}
