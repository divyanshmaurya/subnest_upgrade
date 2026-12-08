# SubNest — underwriting and leasing software for commercial real estate

`/` is the product site. `/app` is the workspace for a fictional firm, Harbor Point Capital, with these sections:

- **Market** (`/app/market`): every property for sale in the market, scored against the firm's buy box.
  - The funnel: active listings, those inside the buy box, the top 12 matches today and what is new since yesterday. The buy box (asset classes, areas, deal size, minimum cap rate, maximum price per area, signals) is edited in a panel, saved in the browser and logged.
  - Filters, a sortable table and a Leaflet map (OpenStreetMap tiles, with borough outlines drawn locally if the tiles can't load) with a heat layer by submarket. Every search shows its parameterized SQL, and Postgres runs it to confirm the count.
  - A listing drawer: facts, price history, the loan, the signals that fired (each with formula, threshold and source rows), location-adjusted comps, and the fit score broken down point by point.
  - Eight signals: priced below comps, repeated price cuts, long time on market, loan maturing within 12 months, low occupancy or heavy rollover, below-market rent, unused development rights, motivated seller.
  - Quick underwrite with the existing debt-sizing and returns code (in-place and value-add cases), a screening memo that passes the grounding check, and **Add to pipeline** at Screening. Pipeline cards from Market show the fit score and signals and link back.
  - Plain-English search: the AI returns only a filter object (validated, shown as editable chips); code builds the SQL. Offline, a rule-based parser and bundled parses for the suggested questions stand in. The assistant has `searchListings`, `compsFor`, `marketStats` and `topMatches` tools.
  - New York (USD, SF) and London (GBP, square metres) on one schema, with a USD/SF view at a labeled sample exchange rate.
- **Data** (`/app/data`): how the market database is built. Entity diagram, row counts checked against Postgres, data dictionary, sources with freshness, the ingest report (duplicates merged, rows quarantined by rule) and a read-only SQL console with six saved queries.
- **Pipeline**: the acquisitions funnel (Screening, Underwriting, IC review, LOI, Closed, Passed) as a board or a table. Cap rate and price per SF are computed from each deal's price, NOI and size; open-pipeline and price-weighted cap rate roll up at the top. **Underwrite** on the sample deal opens it in Deal Desk, and **Save to pipeline** in Deal Desk writes back its modeled IRR.

- **Deal Desk**: reads an offering memo (sample, pasted text or PDF). The AI pulls out each figure with the exact quote it came from. TypeScript computes the metrics, checks them against each other, and flags anything for a person to review.
  - **Overview**: cross-checks, lease expirations, extracted fields, financing (DSCR, cash-on-cash) and debt sizing: the largest loan that passes the LTV, DSCR and debt-yield tests, which one binds, and a button to use it.
  - **Rent roll**: a stacking plan (every floor to scale, shaded by when its leases expire) and the editable rent roll.
  - **Returns**: a lease-by-lease, month-by-month hold-period projection with levered and unlevered IRR, equity multiple, cash-on-cash, the highest price that still meets a target IRR, and a price × exit-cap sensitivity grid. The assumptions (market rent, renewal odds, downtime, TI and commissions, exit cap) are labeled as underwriting inputs, not memo figures.
  - **Investment memo**: a one-page draft written only from the computed figures, with investment committee sign-off: an analyst submits, a principal approves or sends it back with a comment, and any edit after a decision puts it back to draft.
  - **Export to Excel**: summary, extracted fields with their quotes, rent roll, annual cash flow and sensitivity, built in the browser.
- **Leasing**: an inbox of inquiries for vacant suites. The AI reads each one, code scores and routes it and matches it to suites, and the AI drafts a reply in the inquiry's language for a person to approve.
- **Ask SubNest**: a chat that answers from the app's data only, through tools that run the same calculators, and lists the rows, inquiries and quotes it used.
- **SubNest Assistant**: a chat panel on every workspace screen (bottom right) with **voice chat**. It uses the same data tools as Ask, plus the pipeline, and can also explain terms (debt yield, DSCR) and how to use the app. Voice mode is hands-free: press the microphone, talk, and it stops listening when you pause, transcribes the clip with Gemini, answers, reads the answer aloud with a Gemini voice and listens again. Tap the orb to interrupt. In Demo mode the browser's own speech recognition and voice stand in.
- **Audit trail**: every extraction, edit, memo draft, approval, stage change, export and sign-in, with who and when, filterable and exportable to CSV. Repeated edits of the same thing within 20 seconds fold into one line.

`/app` asks for a sign-in. Three demo accounts (two analysts and a principal) are listed on the sign-in page and in [DEMO.md](DEMO.md), which also has a 5-minute walkthrough. The check runs in the browser: it is a demo gate standing in for single sign-on, not security. The user menu can switch accounts and sign out.

The workspace is filled with synthetic data: 14 pipeline deals, two weeks of audit history, and three generated offering memos (`shared/synthetic.ts`, fixed seed) besides The Calloway Building, each with its own reconciliation problems to catch. All four memos work in Demo mode. The pipeline, approvals and audit trail are kept in the browser's localStorage, and **Reset workspace** on the Audit trail page restores the sample data. A production deployment would need real sign-in, a database and a server-side audit store.

All names, buildings and figures are fictional sample data.

## How the AI is kept honest

1. **The AI extracts, with source quotes.** Every extracted value carries the sentence or table row it came from and a high or low confidence. The app checks that each quote really appears in the document.
2. **The code calculates.** Price/SF, cap rate, occupancy, WALT, rollover, concentration, debt service, DSCR, cash-on-cash, the hold-period projection and IRRs, lead scores and suite matches are pure TypeScript functions with tests (`shared/`). The model never does arithmetic.
3. **A person approves.** Mismatches over 2% and low-confidence values are marked "Needs review", and every field can be edited (everything recomputes). Replies are drafts; "Approve & send" only marks them sent in the UI.

Drafted text (the investment memo, replies, chat answers) is checked so that every number in it appears in the data the model was given. Anything else is flagged.

## Run locally

Requires Node 20.19 or newer.

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:5173. With no API key, the app runs in **Demo mode**: bundled results for the sample memo and inquiries, template drafts, and scripted answers for the suggested questions, all computed by the same code. It works with no network.

To use live AI, copy `.env.example` to `.env.local` and set `GEMINI_API_KEY`. The dev server serves `/api/ai` through the same handler Vercel runs. The header badge switches to **Live AI**; its menu can force Demo mode during a presentation.

Checks:

```bash
npm run typecheck
```

```bash
npm test
```

```bash
npm run build
```

`npm run test:live` runs a short smoke test against the real Gemini API (memo extraction, a Spanish inquiry and reply, and an Ask question through the tools). It is skipped unless `GEMINI_API_KEY` is set. Run it before a demo.

## Deploy on Vercel

1. In Vercel, **Add New → Project** and import `divyanshmaurya/subnest_upgrade`. The Vite preset is detected; no settings to change.
2. Under **Settings → Environment Variables**, add `GEMINI_API_KEY` (Production and Preview). Optional: `GEMINI_MODEL` (default `gemini-3.8-flash`), `GEMINI_TTS_MODEL` (the assistant's speaking voice, default `gemini-3.8-flash-tts`), `ALLOWED_ORIGINS` (comma-separated, for extra domains that may call the API).
3. Deploy. Under **Settings → Domains**, add `subnest.ai` (and `www.subnest.ai` if wanted) and set the DNS records Vercel shows at the registrar.
4. Optional: set `VITE_SALES_EMAIL` to show a **Book a walkthrough** button on the product site (it opens an email). Without it, the site only links to the live demo.
5. Open `/app` and check that the header badge says **Live AI**. If it says Demo mode, the key is missing or the function failed; the app still works on sample data.

The key is read only by the serverless function in `api/ai.ts`. It is never sent to the browser and is not in the repo.

## How the AI call works

- The browser calls one function, `askAI({ task, input })` (`src/lib/askAI.ts`), which POSTs to `/api/ai`.
- `api/ai.ts` is a thin adapter around a framework-agnostic handler (`server/core.ts`). Prompts and JSON schemas live on the server, keyed by task (`server/prompts.ts`).
- Gemini is called over REST (`server/gemini.ts`) with structured JSON output for extraction tasks and function calling for Ask SubNest and the assistant (`server/ask.ts`). Voice (`server/voice.ts`): the browser records 16 kHz WAV and the server sends it to Gemini as inline audio to transcribe; replies are synthesized by the speech model and returned as WAV. The key never reaches the browser.
- Protections: POST only, same-origin check, input capped at 24,000 characters, output capped at 4,000 tokens, a per-IP rate limit (20 a minute, in memory, best effort), a 22-second server deadline, and logs that hold only the task name and an error code, never document text.
- If the API is missing, slow (25 s) or failing, the client shows a bundled or scripted result with the note "Live AI unavailable — showing …".

## Demo scripts

The 3-minute Market demo is in [DEMO.md](DEMO.md).

### 2-minute Deal Desk script

0. **(0:00) Product site and Pipeline.** Open `/`, then **Open the live demo**. "This is the firm's pipeline: cap rates are computed, not typed." Click **Underwrite** on The Calloway Building.
1. **(0:10) Deal Desk.** "This is an offering memo for a 22-story Class B building in Midtown South." The figures appear with their quotes (or click **Try the sample PDF** to read the PDF in the browser).
2. **(0:10)** Hover or tap the cap rate: "Every number shows its formula or the exact quote it came from." Point at the flagged cross-check: "The memo says 95% leased; the rent roll adds up to 92.1%. It's flagged for review, not hidden." Change the asking price or the LTV: everything recomputes.
3. **(0:25) Rent roll.** "The stacking plan shows the rollover at a glance: the darkest floors expire within two years." Tap a suite for its lease.
4. **(0:35) Returns.** "A lease-by-lease projection: 11.1% levered IRR on a 5-year hold, and the highest price that still clears 12%." Point at the price × exit-cap grid, then change the exit cap or the hold and watch it move. "The assumptions are labeled as ours, not the seller's."
5. **(0:45) Investment memo.** **Draft investment memo**, **Submit to IC**, then switch to Morgan Ellis in the user menu and **Approve**. **Export to Excel** and **Save to pipeline**. "The model can only use numbers the code computed, and the workbook carries the source quotes."
6. **(0:55) Leasing.** Click **Analyze all**. "Six inquiries: a broker, web leads, a vague one, spam, and one in Spanish." Open the Spanish one: score 100, routed to the broker now, two matching suites, a reply in Spanish with the English translation beside it. Click **Approve & send**: "It only marks it sent. Nothing leaves the app."
7. **(1:15) Ask SubNest.** Click **Which leases expire before 2029?** and then **What is the 5-year levered IRR at a 7% exit cap?** "It answers only from the app's data and shows the rows, assumptions and formulas it used."
8. **(1:25) Audit trail.** "Every step we just took, with who and when, exportable for compliance." Then **How it works**: "The AI extracts with quotes, the code does the math, and a person approves."

If the network is unreliable, switch the badge to **Demo mode** first. Every step above still works.

## Project layout

```
api/ai.ts            Vercel function (thin adapter)
server/              AI handler, guards, Gemini client, prompts, Ask tool loop
shared/              Calculators, returns model, market data and scoring, tools, grounding checks, Excel writer, formatting (used by browser and server)
db/                  Postgres schema and the seed script for a hosted database
src/market/          Market explorer components, the PGlite engine and the map
src/                 React app: product site (pages/Landing), workspace pages, tabs, state, components, sample data, PDF reader
scripts/samplePdf.ts Builds public/sample-offering-memo.pdf (npm run sample-pdf)
tests/               Vitest tests
```

Stack: Vite, React, TypeScript, Tailwind CSS (Fraunces and Manrope), Vitest, pdf.js, PGlite (Postgres compiled to WebAssembly) and Leaflet. No real login yet.

## Market database

- Schema: `db/schema.sql` (12 tables plus the `listing_facts` view; global, with currency and area unit per market). TypeScript row types: `shared/marketTypes.ts`.
- Data: `shared/marketData.ts` generates each market from a fixed seed as of 2026-12-07: active, in-contract and withdrawn listings, closed sales, loans, price history, deliberate duplicates and invalid rows, and planted stories (underpriced listings, maturing loans on half-empty buildings, unused air rights). Raw feed rows go through `shared/marketIngest.ts` (validation rules, then dedupe by normalized address or a 25 m radius with similar size).
- Calculators, each with tests in `tests/market.test.ts` and `tests/marketSearch.test.ts`: comps (`marketComps.ts`), signals (`marketSignals.ts`), fit score (`marketScore.ts`), statistics (`marketAnalytics.ts`), search and SQL (`marketQuery.ts`), plain-English parsing (`marketParse.ts`), quick underwrite and memo (`marketUnderwrite.ts`).
- In the browser the data is loaded into PGlite on first use (`src/market/engine.ts`, about 2 s, lazy). The same filter runs in memory for instant results and in Postgres as a check; the tests assert they agree.
- Hosted Postgres: `npm run db:seed` writes `db/seed.sql`. With `DATABASE_URL` set, it loads the schema and both markets into that database instead.

```bash
DATABASE_URL=postgres://user:pass@host/db npm run db:seed
```


---

Built by Divyansh Maurya.
