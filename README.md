# SubNest — one database to find, underwrite, finance, lease and report on New York buildings

SubNest is a workspace for a Manhattan owner-operator. It is built on the public record: every commercial building in Manhattan from the city's tax-lot file, with its deeds and mortgages, energy-benchmarking occupancy, lien and charge notices, permit and conversion filings, facade and violation status, storefront vacancy, recorded sales, and the securitized loans reported in SEC filings. Nothing in the app is sample data. Facts that are not public (asking prices, rent rolls, lender quotes) are entered or pasted by the user and stay in their workspace.

`/` is the product site. `/app` is the workspace. Sign-in is Supabase (email and password, an emailed link, or Google); each firm gets its own workspace behind row-level security.

## The workspace

- **Today** (the default page): what changed in the public record since the last hourly sync on watched buildings and buildings in the buy box, new entries in the top 25 targets, deals waiting for an IC decision, leases ending within 12 months, debt maturing within 24 months, and leasing inquiries waiting. Each card has a count, the top three and a link.
- **Market**, over the same records:
  - **Targets**: buildings inside the buy box ranked by public-record signals (below). Each signal shows its threshold, the fact that fired it, its date and its source rows. Points per signal are editable and saved per user.
  - **Buildings**: search any Manhattan commercial building by address or BBL. The profile shows the city record, deed and mortgage history, benchmarking, securitized loans, liens, filings and facade status, each with source and date. From a profile: **Quick underwrite** (in-place and value-add cases from the reported NOI and occupancy, source shown), **Add to pipeline**, **Add to portfolio**, **Add listing**, and **Build the underwriting from the public record** in Deal Desk.
  - **Conversions**: office buildings screened against the office-to-residential eligibility rules, scored 0–100, filed conversions marked, with a conversion underwriting.
  - **Debt**: securitized loans coming due, lender activity from recorded mortgages, and loan sizing at today's rates.
  - **Listings**: paste or upload a broker's listing sheet (CSV or text). Each row is matched to a building by address and compared with recorded sales of the same class nearby.
- **Pipeline**: Screening → Underwriting → IC review → LOI → Closed / Passed. **Compare loan quotes** ranks 2–5 lender quotes (all-in rate at today's index, proceeds, interest over the term) and records the one chosen. Closed deals move to the portfolio in one click.
- **Deal Desk**: underwrite from an offering memo (PDF or text) or from the public record. The AI extracts each figure with its source quote; code computes cap rate, DSCR, debt sizing, a lease-by-lease returns model and an investment memo with IC sign-off. **Export to Excel**.
- **Portfolio**: the firm's own buildings. Add from the public record, paste a rent roll and loans, and see occupancy, NOI, WALT, debt, weighted rate, the lease-expiration and debt-maturity ladders and top tenants. A printable partner report per investor.
- **Leasing**: availabilities come from the portfolio's vacant suites and leases ending within 12 months. Set asking rent (or "upon request") and features, publish, and print an availability report. Inquiries pasted into the inbox are read by the AI, scored and matched to suites by code, and answered with a draft a person approves.
- **Data**: every source with its row count, the publisher's last update, when SubNest last checked it and what the sync set aside; field completeness; the schema; a read-only SQL console over the records in the browser.
- **Assistant** (bottom right, with voice): answers from the public record and the workspace through tools — `findBuilding`, `topTargets`, `conversionCandidates`, `loansComingDue`, `portfolioSummary`, plus the pipeline, Deal Desk and leasing tools. Every number comes from a tool and is checked against the tool's result before it is shown.
- **Audit trail**: every extraction, edit, approval, stage change, export and team change, append-only.

## Public-record sources

| Source | What it gives | What is kept |
| --- | --- | --- |
| PLUTO (city tax lots) | Address, building class, size, floors, year built, zoning and FAR, owner as recorded | Manhattan commercial and mixed-use lots |
| ACRIS (city register) | Deeds, mortgages and assignments with amounts and parties | Deeds of $10M+ since 2021, mortgages of $25M+ since 2015, on those lots (raised automatically if the pull is too large) |
| Benchmarking (Local Law 84) | Self-reported occupancy, floor area, energy | Every report year per building |
| SEC Form ABS-EE (CMBS) | Securitized loans: balance, rate, maturity, status, servicer, the property's NOI, DSCR, occupancy and largest tenants | Manhattan properties, matched to buildings by address |
| Department of Finance sales | Recorded sale prices | Sales of $1M+ since 2019; unit sales left out |
| Lien sale lists, property charges | Unpaid city charges | The latest lists; past-due balances |
| DOB NOW and BIS job filings, housing jobs | Permits, change-of-use and conversion filings | Major alterations and new buildings |
| Facade filings, code violations, storefront registry | Facade status, open violations, vacant storefronts | Latest per building |
| Federal Reserve (H.15) | SOFR and the 5- and 10-year Treasury | Latest, with its date |

Row counts, dates, thresholds and anything a sync could not load are on the Data page and in `public/data/records/manifest.json`.

## Target signals

Loan coming due · weak coverage (DSCR, special servicing or payment status) · refinance gap (balance above what today's terms allow on the reported NOI) · low occupancy · tenant rollover · older large mortgage with none since · loan changed hands · unpaid city charges · vacant storefronts · unsafe facade · conversion fit · unused floor area. Thresholds and points: `shared/targetSignals.ts`. Conversion rules: `shared/conversionRules.ts`, `shared/conversionScreen.ts`.

## How the sync runs

- `npm run records:sync` runs every source adapter (`shared/records/*`) and writes JSON files and a manifest to `public/data/records/`, the copy bundled with the site. Each adapter validates its rows and records what it set aside (`issues.json`). A source whose row count moves more than 20% from the last good sync keeps its previous file, and the manifest says why.
- On AWS the same runner is a Lambda (`amplify/functions/records-sync`) on an hourly EventBridge schedule, writing to a private S3 bucket served through CloudFront. The site reads `${VITE_RECORDS_URL}/records/manifest.json` and uses the AWS copy when it is newer than the bundled one. `changes.json` lists what is new since the previous run and feeds Today.
- SEC filings need `SEC_USER_AGENT` (a name and contact address, as the SEC asks of automated clients). Without it the SEC source is skipped and the manifest says so. `SOCRATA_APP_TOKEN` is optional and lifts the city API's rate limit.

## Calculators (all tested)

Cap rate, price per SF, DSCR, debt yield and loan sizing (`shared/debt.ts`, `shared/deal.ts`); the lease-by-lease returns model (`shared/returns.ts`); quick underwrite (`shared/marketUnderwrite.ts`); conversion screen and underwriting (`shared/conversionScreen.ts`, `shared/conversionUnderwrite.ts`); target signals (`shared/targetSignals.ts`); loan-quote comparison (`shared/loanQuotes.ts`); portfolio rollup, ladders and rent-roll parsing (`shared/portfolio.ts`); partner report (`shared/partnerReport.ts`); availabilities (`shared/availabilities.ts`); address matching (`shared/addressMatch.ts`). `npm test` runs them.

## Run locally

```bash
npm install
```

```bash
npm run dev
```

`.env.local` needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, and `GEMINI_API_KEY` for the AI. To refresh the bundled records (several minutes; the city API throttles without a token):

```bash
npm run records:sync
```

## Deploy on AWS (Amplify)

`amplify.yml` deploys the backend in `amplify/` (the AI Lambda with a function URL, and the records sync with its bucket and CloudFront), bakes `VITE_AI_URL` and `VITE_RECORDS_URL` into the build, and builds the site. Every push to `main` redeploys both. `customHttp.yml` sets the security headers.

1. **Amplify → subnest → Hosting → Secrets**: `GEMINI_API_KEY`.
2. **Hosting → Environment variables**: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `ALLOWED_ORIGINS=https://subnest.ai,https://www.subnest.ai`, `SEC_USER_AGENT`; optionally `SOCRATA_APP_TOKEN`, `GEMINI_MODEL`, `GEMINI_TTS_MODEL`, `VITE_SALES_EMAIL`. Then redeploy.
3. **Hosting → Rewrites and redirects**: source `</^[^.]+$|\.(?!(css|gif|ico|jpg|jpeg|js|json|png|svg|txt|webp|woff|woff2|pdf|wasm|data)$)([^.]+$)/>`, target `/index.html`, type **200 (Rewrite)**.
4. **Hosting → Custom domains**: the DNS change, Supabase redirect URLs and rollback are in [docs/aws-cutover.md](docs/aws-cutover.md).

Vercel (`vercel.json`, `api/ai.ts`) serves the domains until the cutover; remove both once the domains serve Amplify.

## Project layout

```
amplify/             AWS backend: AI Lambda, hourly records sync, S3 bucket, CloudFront
api/ai.ts            Vercel function (until the cutover)
server/              AI handler, session check, guards, Gemini client, prompts, tool loop, voice
shared/              Calculators, assistant tools, grounding checks, formatting
shared/records/      One adapter per public source, the runner, local and S3 storage
scripts/             records-sync and helpers
db/schema.sql        Postgres schema for the public records
supabase/schema.sql  Workspace tables and row-level security
public/data/records/ The bundled records snapshot and its manifest
src/                 React app: product site, Today, Market, Pipeline, Deal Desk, Portfolio, Leasing, Data
tests/               Vitest tests; tests/fixtures holds test-only inputs
```

Stack: Vite, React, TypeScript, Tailwind CSS, Vitest, pdf.js, PGlite, Leaflet, Supabase, AWS Amplify (Lambda, S3, CloudFront, EventBridge).

## Next steps for production

- `SEC_USER_AGENT` and a Socrata app token in the Amplify environment, so every source loads every hour.
- Move the records from JSON files into the Postgres schema in `db/schema.sql` before adding other boroughs.
- Licensed feeds for listings, asking rents and lease comps, which are not public.
- Email sending for leasing replies (today a reply is copied into the user's mail client).

---

Built by Divyansh Maurya.
