# SubNest — underwriting and leasing software for commercial real estate

`/` is the product site. `/app` is the workspace. People sign up with email and password, an emailed sign-in link or Google; each firm gets its own workspace, invites its team, and everything it creates is stored in Postgres (Supabase) behind row-level security. The sections:

- **Market** (`/app/market`): every property for sale in the market, scored against the firm's buy box.
  - The funnel: active listings, those inside the buy box, the top 12 matches today and what is new since yesterday. The buy box (asset classes, areas, deal size, minimum cap rate, maximum price per area, signals) is edited in a panel, saved per user and logged.
  - Filters, a sortable table and a Leaflet map (OpenStreetMap tiles, with borough outlines drawn locally if the tiles can't load) with a heat layer by submarket. Every search shows its parameterized SQL, and Postgres runs it to confirm the count.
  - A listing drawer: facts, price history, the loan, the signals that fired (each with formula, threshold and source rows), location-adjusted comps, and the fit score broken down point by point.
  - Eight signals: priced below comps, repeated price cuts, long time on market, loan maturing within 12 months, low occupancy or heavy rollover, below-market rent, unused development rights, motivated seller.
  - Quick underwrite with the existing debt-sizing and returns code (in-place and value-add cases), a screening memo that passes the grounding check, and **Add to pipeline** at Screening. Pipeline cards from Market show the fit score and signals and link back.
  - Plain-English search: the AI returns only a filter object (validated, shown as editable chips); code builds the SQL. If the AI service is unavailable, a rule-based parser and bundled parses for the suggested questions stand in, with an "AI unavailable" note. The assistant has `searchListings`, `compsFor`, `marketStats` and `topMatches` tools.
  - New York (USD, SF) and London (GBP, square metres) on one schema, with a USD/SF view at a labeled sample exchange rate.
- **Data** (`/app/data`): how the market database is built. Entity diagram, row counts checked against Postgres, data dictionary, sources with freshness, the ingest report (duplicates merged, rows quarantined by rule) and a read-only SQL console with six saved queries.
- **Pipeline**: the acquisitions funnel (Screening, Underwriting, IC review, LOI, Closed, Passed) as a board or a table. Cap rate and price per SF are computed from each deal's price, NOI and size; open-pipeline and price-weighted cap rate roll up at the top. A new workspace starts empty. **Save to pipeline** in Deal Desk stores the deal with its full underwriting (source text, reviewed figures, financing, returns assumptions, memo draft), so anyone on the team can reopen it with **Underwrite**.

- **Deal Desk**: reads an offering memo (PDF or pasted text; four fictional sample memos are one click away). The AI pulls out each figure with the exact quote it came from. TypeScript computes the metrics, checks them against each other, and flags anything for a person to review.
  - **Overview**: cross-checks, lease expirations, extracted fields, financing (DSCR, cash-on-cash) and debt sizing: the largest loan that passes the LTV, DSCR and debt-yield tests, which one binds, and a button to use it.
  - **Rent roll**: a stacking plan (every floor to scale, shaded by when its leases expire) and the editable rent roll.
  - **Returns**: a lease-by-lease, month-by-month hold-period projection with levered and unlevered IRR, equity multiple, cash-on-cash, the highest price that still meets a target IRR, and a price × exit-cap sensitivity grid. The assumptions (market rent, renewal odds, downtime, TI and commissions, exit cap) are labeled as underwriting inputs, not memo figures.
  - **Investment memo**: a one-page draft written only from the computed figures, with investment committee sign-off: an analyst submits, a principal approves or sends it back with a comment, and any edit after a decision puts it back to draft.
  - **Export to Excel**: summary, extracted fields with their quotes, rent roll, annual cash flow and sensitivity, built in the browser.
- **Leasing**: an inbox of inquiries for vacant suites (paste an inquiry email with **Add inquiry**; a labeled sample portfolio for now). The AI reads each one, code scores and routes it and matches it to suites, and the AI drafts a reply in the inquiry's language for a person to approve.
- **SubNest Assistant**: a chat panel on every workspace screen (bottom right) with **voice chat**. It answers from the app's data only, through tools that run the same calculators and the pipeline, lists the rows it used and marks answers whose numbers were checked against the tool results. It and can also explain terms (debt yield, DSCR) and how to use the app. Voice mode is hands-free: press the microphone, talk, and it stops listening when you pause, transcribes the clip with Gemini, answers, reads the answer aloud in a female American professional voice (Gemini 3.8 Flash TTS, voice Kore, with a style direction) and listens again. Tap the orb to interrupt. If Gemini is unavailable the browser's own speech recognition and a female US-English system voice stand in.
- **Audit trail**: every extraction, edit, memo draft, approval, stage change, export, invitation and role change, with who and when, filterable and exportable to CSV. Stored server-side and append-only (the database refuses deletes and edits by anyone else). Repeated edits of the same thing within 20 seconds fold into one line.
- **Team & profile** (the workspace card or the account menu): rename the workspace, edit your name and title, invite people by email with a role, change roles and admin rights, remove members.

- **Navigation** is grouped by desk: Acquisitions (Market, Pipeline, Deal Desk), Portfolio (Leasing), Firm (Data, Audit trail). `/app/ask` opens the Assistant.
- **Market search** shows a **View query** link that opens the Data page's SQL console with that search's SQL loaded.
- **Build stamp**: every build writes `/version.json` (commit, build time, host, and the public AWS addresses the build was given), so you can see what each host serves.

## Accounts, teams and data

- **Sign-in** (Supabase Auth): email and password (with email confirmation and password reset), an emailed one-time sign-in link, or Google.
- **Workspaces**: the first person from a firm names the workspace and becomes its admin and a Principal. Admins invite teammates by email as **Principal** (approves or sends back IC memos) or **Analyst** (underwrites and submits). An invited person joins automatically the first time they sign in with that email.
- **Storage**: `supabase/schema.sql` creates `workspaces`, `workspace_members`, `workspace_invites`, `deals`, `deal_documents`, `approvals` and `audit_events`, with row-level security on every table: you can only read or write your own workspace's rows. Only a Principal can record an IC decision, only admins manage the team, and audit entries can't be deleted. `tests/supabaseSchema.test.ts` runs the schema in an embedded Postgres and checks these rules as real users.
- **AI calls** need a signed-in user: the browser sends the session token and `/api/ai` confirms it with Supabase Auth before calling Gemini.
- **Market data** is a labeled sample (fictional listings in real neighborhoods) until a live feed is connected. Buy boxes and saved searches are kept per user in the browser.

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

Copy `.env.example` to `.env.local` and fill in the Supabase URL and anon key (see **Set up Supabase** below) and `GEMINI_API_KEY`. Open http://localhost:5173/app. The dev server serves `/api/ai` through the same handler Vercel runs.

Without Supabase keys the sign-in page says sign-in isn't configured. Without a Gemini key the app still works: the header shows **AI unavailable**, search uses the rule-based parser, the sample memos and suggested questions use built-in results, and every calculation runs as normal.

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

`npm run test:live` runs a short smoke test against the real Gemini API (memo extraction, a Spanish inquiry and reply, and an Ask question through the tools). It is skipped unless `GEMINI_API_KEY` is set. Run it before a release.

## Set up Supabase (once)

1. Create a project at supabase.com (pick the region closest to your users). From **Project Settings → API** copy the **Project URL** and the **anon public** key. The `service_role` key is not needed; never put it in the app.
2. Open **SQL Editor → New query**, paste all of `supabase/schema.sql` and click **Run**. It is safe to run again after updates.
3. **Authentication → URL Configuration**: set **Site URL** to `https://subnest.ai` and add `https://subnest.ai/app` (and `http://localhost:5173/app` for development) to **Redirect URLs**.
4. **Authentication → Providers → Email**: keep **Confirm email** on (invitations rely on verified emails). For production volume, set up custom SMTP under **Authentication → Emails**; the built-in sender is rate-limited.
5. **Google sign-in**: in Google Cloud Console, **APIs & Services → Credentials → Create credentials → OAuth client ID** (Web application). Add the authorized redirect URI shown on Supabase's **Authentication → Providers → Google** page (`https://<project-ref>.supabase.co/auth/v1/callback`). Paste the client ID and secret into that Supabase page and enable it. Set the OAuth consent screen's app name to SubNest and publish it.

## Deploy on Vercel

1. In Vercel, **Add New → Project** and import `divyanshmaurya/subnest_upgrade`. The Vite preset is detected; no settings to change.
2. Under **Settings → Environment Variables** (Production and Preview), add:
   - `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`: from Supabase. They are public by design and are also read by `/api/ai` to verify sessions.
   - `GEMINI_API_KEY`: server-only, never prefixed with `VITE_`.
   - Optional: `GEMINI_MODEL` (default `gemini-3.8-flash`), `GEMINI_TTS_MODEL` (default `gemini-3.8-flash-tts`), `ALLOWED_ORIGINS`, `VITE_SALES_EMAIL` (shows **Book a walkthrough** on the product site and a contact address in the Terms and Privacy pages).
3. Redeploy (Vite reads `VITE_` variables at build time). Under **Settings → Domains**, add `subnest.ai`.
4. Open `/app`, create an account and check the header says **AI ready**.

The Gemini key is read only by the serverless function in `api/ai.ts`. It is never sent to the browser and is not in the repo.

## Deploy on AWS (Amplify)

The repo also deploys to AWS Amplify Hosting: `amplify.yml` deploys the backend in `amplify/` (the AI endpoint as a Node 22 Lambda with a function URL, tagged `Project=SubNest`), writes its URL into the build as `VITE_AI_URL`, and builds the site. Every push to `main` redeploys both.

1. In the AWS console, **Amplify → Create new app → GitHub**, pick `divyanshmaurya/subnest_upgrade`, branch `main`. Name the app `subnest`. Amplify reads `amplify.yml`; let it create its default service role.
2. **Hosting → Secrets**: add `GEMINI_API_KEY`. **Hosting → Environment variables**: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `ALLOWED_ORIGINS=https://subnest.ai,https://www.subnest.ai`, and optionally `VITE_SALES_EMAIL`, `GEMINI_MODEL`, `GEMINI_TTS_MODEL`.
3. **Hosting → Rewrites and redirects**: `/app/<*>`, `/terms` and `/privacy` → `/index.html` (200, rewrite).
4. **Hosting → Custom domains**: add `subnest.ai` and follow the DNS records Amplify shows. Add `https://subnest.ai/app` to Supabase's redirect URLs (already there if you followed the steps above).

## How the AI call works

- The browser calls one function, `askAI({ task, input })` (`src/lib/askAI.ts`), which POSTs to `/api/ai`.
- `api/ai.ts` is a thin adapter around a framework-agnostic handler (`server/core.ts`). Prompts and JSON schemas live on the server, keyed by task (`server/prompts.ts`).
- Gemini is called over REST (`server/gemini.ts`) with structured JSON output for extraction tasks and function calling for Ask SubNest and the assistant (`server/ask.ts`). Voice (`server/voice.ts`): the browser records 16 kHz WAV and the server sends it to Gemini as inline audio to transcribe; replies are synthesized by the speech model and returned as WAV. The key never reaches the browser.
- Protections: a signed-in user (Supabase session token, verified server-side and cached for a minute), POST only, same-origin check, input capped at 24,000 characters, output capped at 4,000 tokens, a per-IP rate limit (20 a minute, in memory, best effort), a 22-second server deadline, and logs that hold only the task name and an error code, never document text.
- If the API is missing, slow (25 s) or failing, the client uses the built-in result where there is one (rule-based search, prepared results for the sample memos and suggested questions) with the note "AI unavailable — showing …", and otherwise says the AI service is unavailable.

## Walkthroughs

A 3-minute Market walkthrough and a 5-minute Deal Desk walkthrough are in [DEMO.md](DEMO.md).

## Project layout

```
api/ai.ts            Vercel function (thin adapter)
amplify/             AWS Amplify backend: the same AI handler as a Lambda with a function URL
server/              AI handler, session check, guards, Gemini client, prompts, Ask tool loop, voice
supabase/schema.sql  Workspace tables, row-level security and team functions
shared/              Calculators, returns model, market data and scoring, tools, grounding checks, Excel writer, formatting (used by browser and server)
db/                  Postgres schema and the seed script for a hosted database
src/market/          Market explorer components, the PGlite engine and the map
src/                 React app: product site (pages/Landing), workspace pages, tabs, state, components, sample data, PDF reader
scripts/samplePdf.ts Builds public/sample-offering-memo.pdf (npm run sample-pdf)
tests/               Vitest tests
```

Stack: Vite, React, TypeScript, Tailwind CSS (Fraunces and Manrope), Vitest, pdf.js, PGlite (Postgres compiled to WebAssembly), Leaflet and Supabase (auth and Postgres).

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
