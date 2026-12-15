# SubNest technical report

This report describes the architecture, the data pipeline, the database implementation, security, the AI layer, testing and deployment of SubNest as of December 14, 2026. For how to use the product, see [USER_MANUAL.md](USER_MANUAL.md).

---

## 1. Summary

SubNest is a single-page web application with a small serverless backend. It holds two kinds of data, kept strictly apart:

| | Public record | The firm's own data |
|---|---|---|
| **What** | Manhattan buildings, deeds and mortgages, benchmarking, filings, violations, storefronts, liens, city charges, sales, CMBS loans, benchmark rates | Pipeline deals, underwriting, portfolio (rent rolls, loans, partners), approvals, share pages, inquiries, audit trail |
| **Written by** | The records sync: an hourly Lambda, or `npm run records:sync` | The signed-in user's browser, through Supabase |
| **Stored in** | JSON files: a private S3 bucket served through CloudFront, plus a copy bundled with the site | Postgres (Supabase) with row-level security |
| **Read by** | Every signed-in user (it is public data) | Members of the owning workspace only |
| **Queried with** | In-memory TypeScript indexes. In the browser, PGlite (Postgres compiled to WebAssembly) runs `db/schema.sql` for the SQL console | PostgREST through `@supabase/supabase-js`, plus security-definer RPCs |

Every number shown is either a public-record value with its source and date, or the result of a tested calculator in `shared/`. The AI extracts, phrases and parses queries. It never does arithmetic: every figure in an AI answer is checked against the tool result it came from (`shared/grounding.ts`).

## 2. Architecture

```
            Browser (React 19 SPA, Vite 8, Tailwind 4)
   ┌───────────────┬───────────────────────────────┬─────────────────────────┐
   │ Supabase JS   │ fetch records/*.json           │ POST {task,input} + JWT │
   ▼               ▼                               ▼
Supabase       CloudFront ──► S3 (records/,        AI Lambda (function URL)
Auth +         (records/ only) state/ private)     server/core.ts → Gemini
Postgres + RLS        ▲                                    │
                      │ hourly (EventBridge)               └─► Supabase Auth (verify JWT)
               Records-sync Lambda ── shared/records/runner.ts
                      │
       NYC Open Data (Socrata) · NYC ACRIS · SEC EDGAR · NY Fed · U.S. Treasury
```

- **Hosting:** AWS Amplify Gen 2, app `d3nqg9e784lz97`, region us-east-1, branch `main`.
  - Every push to `main` builds the backend (`amplify/backend.ts`) and the site.
  - `version.json` reports the deployed commit.
  - The domain `www.subnest.ai` is served by Amplify (CloudFront). The root domain redirects to `www`.
- **Rewrites:** paths without a file extension (for example `/app/market` or `/app/memo/<bbl>`) are rewritten to `/index.html`. The app does its own routing (`src/App.tsx`):
  - `/` is the product site.
  - `/terms` and `/privacy` are the legal pages.
  - `/app/share/<token>` is the public share page; it needs no sign-in.
  - Everything else under `/app/...` sits behind the sign-in gate, including `/app/memo/<bbl>` (the building memo, shown without the app's frame).
- **Code layout:**
  - `src/`: the React app.
  - `shared/`: pure TypeScript shared by the browser, the Lambdas and the tests (calculators, record adapters, the sync runner, scoring, comps, memo model, exports).
  - `server/`: the AI handler.
  - `amplify/`: the infrastructure as code.
  - `supabase/schema.sql`: the workspace database.
  - `db/schema.sql`: the public-records SQL schema.

## 3. Database implementation

### 3.1 Workspace database (Supabase Postgres): `supabase/schema.sql`

The script is idempotent and safe to re-run. It is applied in the Supabase SQL editor. The tenancy model: **a firm is a workspace**, and each user belongs to at most one.

#### Tables

| Table | Primary key | Columns | Notes |
|---|---|---|---|
| `workspaces` | `id uuid` (gen_random_uuid) | `name` (1–120 chars, checked), `created_by → auth.users`, `created_at` | One row per firm. |
| `workspace_members` | (`workspace_id`, `user_id`) | `role` ∈ {Principal, Analyst}, `is_admin`, `full_name` ≤120, `title` ≤120, `email`, `joined_at` | **Unique index on `user_id`**: one workspace per person. Cascades on workspace or user delete. |
| `workspace_invites` | (`workspace_id`, `email`) | `role`, `invited_by`, `created_at` | Email check: lower-cased, trimmed, contains `@`. |
| `deals` | (`workspace_id`, `id text` ≤200) | `data jsonb`, `updated_by` (default `auth.uid()`), `updated_at` | Pipeline deals. The deal object is stored as JSON and validated in the app (`shared/pipeline.ts`). |
| `assets` | (`workspace_id`, `id`) | `data jsonb`, `updated_by`, `updated_at` | Portfolio buildings: rent roll, loans, partners and cash flows in `data`. |
| `deal_documents` | (`workspace_id`, `deal_id`) | `data jsonb`, `updated_by`, `updated_at` | The underwriting behind a deal. Composite FK to `deals (workspace_id, id)` **on delete cascade**. |
| `approvals` | (`workspace_id`, `deal_id`) | `data jsonb` (`status`, comments) | IC decisions. |
| `audit_events` | (`workspace_id`, `id`) | `user_id` (default `auth.uid()`), `at`, `data jsonb` | Append-only. Index `(workspace_id, at desc)`. |
| `share_pages` | `workspace_id` | `token` (64 hex chars, checked by regex; default is two UUIDs without dashes), `title` ≤120, `enabled`, `suites jsonb` (array, ≤300), `updated_by`, `updated_at` | One public page per workspace. |
| `share_inquiries` | `id` | `workspace_id`, `created_at`, `name` 1–120, `company` ≤120, `email` ≤200, `size` ≤60, `timing` ≤60, `suite` ≤120, `message` ≤2000 | Index `(workspace_id, created_at desc)`. |
| `workspace_items` | (`workspace_id`, `kind`, `id` ≤200) | `kind` ∈ {setup, owner_link}, `data jsonb` (an object, ≤20,000 bytes), `updated_by`, `updated_at` | The firm's building setups (income and expenses by year) and manual owner links. Until the table exists, the app keeps them in the browser and says so. |

**Why JSONB documents.** Deals, assets and documents change shape as the product grows: a rent roll, a returns model, a memo draft. Storing them as one JSONB document per row means:

- the database never needs a migration when a field is added;
- concurrent edits from one team resolve per document (last write wins, with `updated_at` and `updated_by` recorded);
- the audit trail records each edit field by field.

The relational structure the security model relies on (workspace, member, role) stays in typed columns with constraints.

#### Helper functions (security definer, `search_path = public`)

- `is_member(ws)`, `is_admin(ws)` and `member_role(ws)` read `workspace_members` for `auth.uid()`.
- They are `security definer` so that RLS policies on `workspace_members` itself do not recurse.

#### Row-level security

RLS is enabled on every table.

| Table | select | insert | update | delete |
|---|---|---|---|---|
| workspaces | member | (only via `create_workspace`) | admin | — |
| workspace_members | member | (via RPCs) | (via RPCs) | (via RPCs) |
| workspace_invites | member | admin, and `invited_by = auth.uid()` | — | admin |
| deals, assets | member | member | member | **admin** |
| deal_documents | member | member | member | (cascade from deals) |
| approvals | member | member; **status `approved`/`changes` only if role = Principal** | same rule | — |
| audit_events | member | member, and `user_id = auth.uid()` | own entry, within 1 minute | **nobody** |
| share_pages | member | member | member | admin |
| share_inquiries | member | **nobody** (only through the RPC) | nobody | member |
| workspace_items | member | member | member | **admin** |

Two more defences:

- **Audit trigger.** `audit_guard` is a `BEFORE UPDATE` trigger on `audit_events`. It rejects any change to `user_id`, `workspace_id` or `id`, and any move of `at` backwards ("audit entries are append-only"). The one-minute update window lets repeated edits of one field fold into a single line.
- **Grants.** `revoke all … from anon` on `share_pages`, `share_inquiries` and `workspace_items`, and `revoke insert, update on share_inquiries from authenticated`. A direct read by the anonymous key is refused with `42501`.

#### RPCs (security definer)

| Function | Granted to | What it does |
|---|---|---|
| `create_workspace(name, full_name, title)` | authenticated | Refuses if the caller already belongs to a workspace. Creates the workspace and adds the caller as an admin Principal, taking the email from the JWT. |
| `accept_invite(full_name, title)` | authenticated | Joins the oldest invite matching the caller's JWT email, then deletes the caller's invites. |
| `update_my_profile(full_name, title)` | authenticated | The caller's own name and title. |
| `set_member(ws, user, role, admin)` | authenticated (admins only) | Refuses to demote the last admin. |
| `remove_member(ws, user)` | authenticated (admins, or self) | Refuses to remove the last admin. |
| `reset_share_token(ws)` | authenticated (members) | New 64-character token, so the old link stops working. |
| `get_share_page(token)` | anon, authenticated | Returns `{title, updatedAt, suites[…]}` only when the page is enabled. The suite fields are whitelisted: building, address, submarket, suite, floor, SF, available, asking rent, features. Never tenants. |
| `submit_share_inquiry(token, name, company, email, size, timing, suite, message, website)` | anon, authenticated | Validates lengths and the email. A filled hidden `website` field (honeypot) returns true without inserting. At most 50 inquiries per page per day. |

`execute` on every function is revoked from `public` and `anon` first, then granted only as listed.

#### Authentication

- Supabase Auth with PKCE:
  - email and password, with email confirmation required;
  - an emailed sign-in link;
  - Google OAuth.
- The Site URL is `https://www.subnest.ai`. The allowed redirect URLs are the `www` and root domains and the Amplify default address.
- The browser only ever holds the publishable (anon) key. No service-role key exists in the client or the repository.
- **Showing the Google button.** The sign-in page asks `/auth/v1/settings` whether Google is turned on, and shows the button only if it is (`googleSignInEnabled()` in `src/lib/supabase.ts`).

#### How the app uses it

`src/state/Workspace.tsx` loads the session, the membership, the team, deals, approvals and the audit trail, and exposes them through React context. `Portfolio.tsx`, `DealState.tsx` and `LeasingState.tsx` own their tables:

- **Writes** are upserts of one JSONB document. Each one also writes an audit event.
- **Reloads** happen on window focus and on a 60-second poll (inquiries).
- **A failed background save** shows a banner ("Refresh / dismiss") instead of failing silently.

#### Testing the schema

`tests/supabaseSchema.test.ts` runs the real `supabase/schema.sql` on **PGlite**. It uses a stub `auth` schema: `auth.uid()` and `auth.jwt()` are read from session settings, and the `anon` and `authenticated` roles are granted the way Supabase grants them. Helpers `as(uid, email, sql)` and `anon(sql)` run statements as a given user. The tests cover:

- workspace isolation;
- the one-workspace rule;
- workspace items: members only, and the anonymous key is refused;
- Principal-only approvals;
- the last-admin rules;
- audit immutability;
- invites;
- share pages: anonymous read through the RPC, direct table reads denied, honeypot, validation, and the daily cap.

### 3.2 Public-records store

#### Physical storage

- **One JSON file per source:** `{ stamp: {source, dataset, publisherUpdated, fetchedAt, period}, rows: [...] }`.
- **`manifest.json`** lists every source with these fields:
  - `state` ∈ {loaded, skipped, failed, not_loaded}
  - `note`, `rows`, `file`
  - `publisherUpdated`, `lastCheck`, `lastFetch`
  - `period`, `thresholds`, `changes`
- **`runs.json`:** the last 200 runs, per source: state, rows, milliseconds, requests and a note.
- **`changes.json`:** what is new since the previous run. It feeds Today.
- **`issues.json`:** rows the sync corrected or left out, each with the rule that failed.

There are two copies:

| | Bundled | AWS |
|---|---|---|
| Location | `public/data/records/`, deployed with the site | S3 bucket `…-subnestrecords…`, read through CloudFront at `https://d2n0105k6ebqic.cloudfront.net/records/` |
| File names | Plain (`buildings.json`) | Content-hashed (`buildings.<hash8>.json`), cached for a year, immutable |
| Manifest cache | — | 5 minutes |
| Written by | `npm run records:sync` | The hourly Lambda |

The S3 bucket blocks all public access, is encrypted and refuses non-TLS requests. A CloudFront function returns 404 for anything outside `records/`, so the `state/` cursors and the lock stay private.

**Choosing per source.** `shared/records/pickManifest.ts` decides, source by source, which copy the browser uses. The AWS copy wins only when it has loaded rows and its `lastFetch` is no older than the bundled copy's. A partial hourly run therefore never hides data the bundled copy has. The Data page shows **Bundled**, **AWS** or **Mixed**.

#### Logical schema: `db/schema.sql`

These are the same records as relational tables, for the SQL console (PGlite in the browser) and as the target for a hosted Postgres later. `shared/recordsSql.ts` loads the JSON files into them.

| Table | Key | From source | Main columns |
|---|---|---|---|
| `sources` | `id` | manifest | name, kind, last refreshed, rows |
| `properties` | `id`, with `parcel_id` = BBL | PLUTO | address, lat/lng, asset class and subtype, city building class, year built/altered, floors, gross/lot/office/retail/residential area, units, frontage and depth, landmark, historic and special district, zoning, built/allowed/residential/commercial/facility FAR, assessed value, `owner_name_recorded` |
| `recorded_documents` | ACRIS document id | ACRIS | parcel, doc type and class (deed, mortgage, assignment, satisfaction, other), document and recorded dates, amount, parties, good-through date |
| `recorded_sales` | — | Annualized sales | parcel, address, sale date, price > 0, gross area, building class, `acris_document_id` when matched |
| `building_reports` | (property, year) | LL84 benchmarking | occupancy (self-reported), reported GFA, largest use, ENERGY STAR, site EUI, emissions |
| `securitized_loans` | `id` = trust CIK + asset number | SEC ABS-EE EX-102 | trust, loan number, filing URL, balance, original amount, rate, maturity, payment status, servicer, special-servicing date, reporting period end |
| `securitized_loan_properties` | (`loan_id`, `seq`) | SEC | `property_id` (null when not matched), reported name and address, city, ZIP, type, rentable area, occupancy, NOI, DSCR, valuation and its date, financials date, top three tenants with SF and lease end |
| `lien_notices` | — | Lien sale lists | month, cycle, water debt only |
| `property_charges` | property | Property charges | past due, extract date, payment plan |
| `job_filings` | (`job`, `system`) | DOB NOW / BIS | job type, status, filed on, description, proposed use, `is_conversion` |
| `housing_jobs` | `job` | Housing Database | job type, status, initial and proposed occupancy, initial and proposed units, filed and completed dates |
| `facade_filings` | property | FISP | cycle, filed on, status (Safe, SWARMP, Unsafe, as filed) |
| `code_violations` | property | ECB violations | open count, open in the most serious class, balance due, latest date |
| `storefronts` | property | Storefront registry | reporting year, storefronts, vacant, activities, soonest lease expiration |
| `market_rates` | (`series`, `as_of`) | NY Fed, Treasury | SOFR, UST5, UST10 |
| `sync_runs` | `id` | runs.json | started, finished, ok, per-source JSON |

- **Indexes:** `properties(parcel_id)`, `recorded_documents(property_id, recorded_on)`, `recorded_sales(property_id, sale_date)`, `securitized_loan_properties(property_id)`.
- **Provenance:** every fact table carries `source_id → sources` and `fetched_at`.
- **Sample data:** the market tables (`markets`, `submarkets`, `listings`, `sales`, `loans`, `listing_scores`) also carry a `record_kind` check that keeps sample and public rows apart. The product shows no sample data.

#### In-browser indexes

`src/records/useRecordsData.ts` loads every source file once per manifest. It groups rows by BBL into `Map`s (`docsByBbl`, `loansByBbl`, `reportsByBbl` and so on), so a profile, a target score or a memo is built in milliseconds without a server round trip.

### 3.3 Address matching

`shared/addressMatch.ts` normalizes addresses:

- street suffixes and ordinals (`WEST 43 STREET`, `W 43RD ST`);
- ranges and multi-address entries;
- ZIP codes.

It builds an index over the PLUTO buildings. This is how SEC properties, listings and sales are matched to a BBL. A match below a score of 0.8 is treated as unmatched. Unmatched loans are kept, shown in Debt, and recorded in `issues.json`.

## 4. The records sync

The sync code is `shared/records/runner.ts`. It is shared by the CLI (`scripts/records-sync.ts`) and the Lambda (`amplify/functions/records-sync/handler.ts`).

- **Order.**
  1. PLUTO always runs first, because the other sources are matched against its buildings.
  2. The other sources follow the table order.
  3. A source whose publisher was down or timed out in the previous run (HTTP 4xx/5xx, timeout, connection error) goes last. One unavailable publisher can no longer use up the whole budget: on Dec 8, 07:00 UTC, ACRIS returned 503s for 11 minutes.
- **Budget.** The Lambda has a 15-minute timeout and a 14-minute budget. No new source starts with under 3 minutes left; such sources are recorded as `deferred`. A lock object (`state/lock.json`, 15 minutes) stops two runs overlapping.
- **Change detection.** Each adapter's `check()` reads the publisher's last-update time first. An unchanged source is not downloaded.
- **Validation.**
  - Each adapter validates its rows. Impossible values (a negative balance, occupancy over 100%) are stored as unknown and recorded as issues.
  - A result that is **empty**, or that moves **more than 20%** from the last good row count, keeps the previous file. The manifest says why.
- **Resumable first loads.** SEC and property charges load in pieces and keep a cursor under `state/<source>.json`.
  - Since Dec 8, a run that ends partway before finding any rows also saves its cursor and is recorded as "in progress".
  - Before that fix, SEC restarted its first load every hour and never got past the newest filings.
- **Outputs.** Data files are written first and the manifest last, so a reader never sees a manifest that points to a missing file. On S3, files that are no longer referenced are removed.
- **Fair access.**
  - **City (Socrata):** optional `SOCRATA_APP_TOKEN`, sent as `X-App-Token`; a request budget of 800 per run.
  - **SEC:** requires `SEC_USER_AGENT` (a name and contact address), at most 5 requests per second. Without it the source is skipped and the manifest says so. SEC answers 403 to requests that don't declare a contact.

### Source adapters (`shared/records/*.ts`)

| Adapter | Dataset | Kept |
|---|---|---|
| `pluto` | `64uk-42ks` | Manhattan lots with 20,000+ SF of building area, excluding residential, institutional and utility classes (10,887 lots) |
| `acris` | `bnx9-e6tj` (and its parties and legals tables) | Deeds of $10M+ since 2021 and mortgage-class documents of $25M+ since 2015 |
| `benchmarking` | `5zyy-y8am` | The three latest report years |
| `housing` | `br6q-ssj3` | Non-residential to 20+ homes since 2015 |
| `filings` | `w9ak-ipjd`, `ic3t-wcy2` | Last 24 months of change-of-occupancy and major-alteration jobs |
| `facades`, `violations` | `xubg-57si`, `6bgk-3dad` | Latest facade filing; open ECB violations counted per building |
| `storefronts` | `92iy-9c3n` | Latest reporting year |
| `liens` | `9rz4-mjek` | The two latest lists |
| `charges` | `scjx-j6np` | Past due ≥ $50,000. Newest extract found by a max query; lots in batches of 800; resumable; 4-minute cap |
| `sales` | `w2pb-icbu` | $1M+ since 2019, no unit sales, matched to ACRIS deeds (same lot, within 120 days, within 1%) |
| `sec` | EDGAR ABS-EE EX-102 | CMBS loans with at least one NYC property (see below) |
| `rates` | NY Fed SOFR, Treasury par curve | Latest values, each with its own date |

**SEC adapter in detail.**

1. **First run:** read the quarterly `form.idx` for this quarter and the last. Keep ABS-EE filings from issuers whose names look like CMBS trusts; auto, card and lease trusts are excluded. Keep each trust's latest filing, up to 500. Later runs read the daily indexes and the latest-filings feed instead.
2. **For each filing:** read `index.json`, pick the EX-102 XML, and confirm the CMBS namespace.
3. **For each `assets` element:**
   - keep the properties in NYC (state NY, by ZIP3 or city name);
   - match the Manhattan ones to a BBL by address;
   - keep the loan if at least one property is in NYC, matched or not.
4. **Percent fields** are normalized to fractions; dates are converted from MM-DD-YYYY.
5. **On re-run,** a trust's newer filing replaces that trust's earlier loans.

## 5. Analytics in `shared/` (pure functions, unit-tested)

- **Target scoring** (`targetSignals.ts`): the buy box filter, then the signals. Each fired signal carries:
  - its points (user-editable), threshold and date;
  - its source and its source-row ids.

  A signal whose source did not load is listed as **left out**, never scored as zero. The score is the sum of points, clamped to 0–100.
- **Conversion screen** (`conversionScreen.ts`, `conversionRules.ts`): City of Yes eligibility checks (year built, residential share, zoning), flags (MDL FAR, hotels and the 467-m exemption, the south-of-96th boundary) and a 0–100 physical score from weighted factors.
- **Comparable sales** (`comps.ts`):
  - same asset class;
  - haversine distance ≤ 0.5 mile, widened to 1 mile when fewer than 3 qualify;
  - last 3 years, ≥ $1M, gross SF known (from the sale, else the city record);
  - not marked as not arm's length;
  - de-duplicated, newest first, up to 10;
  - median $/SF over every qualifying sale.
- **Same owner** (`sameOwner.ts`): owner names are normalized (case, punctuation, `&`, L.L.C./LLC, L.P./LP, INCORPORATED/INC, CORPORATION/CORP, COMPANY/CO, "LIMITED LIABILITY COMPANY", "THE"), and placeholders are dropped. A building matches on its PLUTO owner, or on the grantee of its latest recorded deed. LLC and INC are kept distinct.
- **Appraisal** (`appraisal.ts`): three independent methods and a blend.
  - **Comps:** a pool of deeds of $1M or more (multi-lot deeds summed over their lots, dropped if any lot is outside the snapshot) plus the city's annualized sales, de-duplicated against ACRIS. Neighborhood first, then the same income profile (assessed value per SF within ±25%); the window widens from 1 to 3 years under 3 comps. Value = median $/SF × gross SF; range p25–p75. A building's own sale is excluded when testing.
  - **Income:** NOI ÷ cap rate. NOI precedence: the firm's setup, then SEC (annualized from the filing's period, or from DSCR × debt service on single-property loans), then an estimate = assessed value × the class's median NOI ÷ assessed value. The formula is calibrated leave-one-out (overall, by NOI source, by occupancy band) and an estimate's range is widened by the median error. The cap-rate index is NOI ÷ appraised value from SEC loans, by class, at p25/p50/p75; pairs outside 2–15% are dropped and classes under 5 points use all types.
  - **Replacement:** cost per SF by use less straight-line wear (from the mid-point of year built and year altered, floored at 30% remaining), plus land per buildable SF at the largest allowed FAR, plus unused floor area.
  - **Blend:** weights renormalized over graded methods. A method without inputs is `not graded` with a reason, never zero.
- **Building finance and alerts** (`scorecards.ts`): debt (SEC first, split by valuation share, one loan per trust and maturity; else the latest same-day recorded mortgages, a consolidation replacing the rest, split by SF, ignored if older than the latest deed), basis (latest deed of $10M or more), equity invested, vacancy, and three alerts: occupancy ≤ 75%, appraisal below basis, appraisal below debt (weight 2). A sale in the last 365 days turns the appraisal alerts off. `callList` ranks by weight, whether the whole range is below, the shortfall and vacancy. `backtestAgainstSales` compares every method with sale prices from the last two years.
- **Owner resolution** (`ownerGroups.ts`): the owner is the latest deed's company grantee, else the PLUTO owner. Union-find over (a) normalized names, (b) mailing-address fingerprints on recorded documents and (c) user links; a user "separate" link removes a company from automatic links. An address shared by more than 12 companies is treated as an agent's and ignored. The sync stores only `hash53` of the normalized address, for company parties only (`acris.ts`); people's names and addresses are never kept or shown.
- **Scorecards** (`scorecards.ts`): `ownerScorecard` (holdings, debt, LTV, appraisal, equity, basis, NOI, floor-area-weighted vacancy, alerts, track record) and `lenderScorecards` (latest mortgage per building, rolled up by `lenderParent`, which strips agency phrases and legal suffixes).
- **Recent sellers** (`recentSellers.ts`): company sellers on deeds of $10M or more in the last 180 days, with the 45- and 180-day 1031 dates and the seller group's remaining holdings.
- **Ownership history** (`transactionHistory.ts`): ownership periods from every deed (a deed under $10,000 is a transfer with no price), with the years held, the price change, the annual change and the financing recorded in each period.
- **Firm setups** (`firmSetups.ts`): a CSV/TSV parser that matches each row to a building by BBL or address (score ≥ 0.8) and reports what it could not read.
- **Building memo** (`buildingMemo.ts`): builds a model of sections. Each section carries its source line, its facts, an optional table and notes. Sections without data are omitted.
- **Debt and deals:**
  - `debt.ts`, `deal.ts`, `returns.ts`, `marketUnderwrite.ts`, `conversionUnderwrite.ts`, `loanQuotes.ts`;
  - the refinance test: proceeds limited by DSCR, LTV and debt yield at today's rate;
  - `portfolio.ts`, `partnerReport.ts`, `availabilities.ts`, `leasing.ts`.
- **Exports:**
  - `xlsx.ts` is a minimal XLSX writer (zipped with fflate): inline strings, number formats, bold, widths and frozen rows. No library beyond fflate.
  - `dealWorkbook.ts` builds the Deal Desk workbook.
  - `listExport.ts` builds the list workbooks: the rows shown plus a Sources sheet.

## 6. AI layer

- **Endpoint.** A Lambda function URL (`amplify/functions/ai`, 30 s timeout, 1 GB) runs `server/core.ts`. `api/ai.ts` is the same handler for the earlier Vercel host.
- **Request guards:**
  - **CORS:** limited to `ALLOWED_ORIGINS` and the Amplify branch address.
  - **Origin check** (`server/guards.ts`).
  - **Per-IP rate limit.**
  - **Sign-in:** a valid Supabase session is required for every task except `ping`. The access token is verified with Supabase Auth and cached for 60 s (`server/auth.ts`).
- **Model.** Gemini, as configured (`GEMINI_MODEL`, default `gemini-3.8-flash`), through `server/gemini.ts`. The key stays in Amplify secrets. The server stops at about 22 s, so the browser gets a real error rather than an abort.
  - **Fallback models:** if a model is overloaded, out of quota, or slow (9 s per step in chat), the server moves to the next one (`GEMINI_FALLBACK_MODELS`, default `gemini-3.5-flash`, then `gemini-3.5-flash-lite`). A failed model goes to the back of the list for two minutes.
  - **Live voice:** `liveToken` returns a single-use token with the model, prompt, voice and tools locked in. The browser then streams audio straight to the speech model (`src/lib/liveVoice.ts`) and runs the tools itself, over the same data as the typed chat. If that cannot connect, voice goes one utterance at a time through `transcribe`, `chat` and `speak`.
- **Tasks** (`shared/aiContract.ts`): `ping`, `extractMemo`, `draftMemo`, `extractInquiry`, `draftReply`, `ask`, `chat`, `transcribe`, `speak`, `liveToken`, `parseBuildingQuery`.
  - Tool-using tasks run a loop over the tools in `shared/askTools.ts` and `shared/recordsAskTools.ts`.
  - Answers are grounded: every number must appear in a tool result.
- **Client** (`src/lib/askAI.ts`):
  - **Retries:** a 429, 503, 504 or timeout is retried after 1 s, then after 3 s, at most twice. The whole call is capped at about 12 s (25 s for chat, Ask and voice), after which the built-in fallback (`src/lib/fallbacks.ts`) answers with a note.
  - **Status badge:**
    - after sign-in, a `ping` plus one tiny real request (a two-word search);
    - the result is cached for 10 minutes in `localStorage`;
    - badge text: **AI live**, or **AI limited, using built-in answers**;
    - a call still refused (429 or 503) after its retries switches the badge to limited for two minutes, so later calls fall back at once. Chat always makes a real attempt. A timeout does not change the badge.
  - **Session cache:** identical requests (same task and input) share one live answer, so repeating a question does not spend quota.

## 7. Security summary

- **No secrets in the client or the repository.** The Gemini key and the SEC contact live in Amplify configuration. The browser has only the publishable Supabase key.
- **Tenant isolation** is enforced in the database (RLS and security-definer RPCs), not in the UI. The PGlite tests check it.
- **The public share page** reads and writes only through two RPCs taking an unguessable 64-character token, with a honeypot, validation and a daily cap.
- **Security headers** from `customHttp.yml`: `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`.
- **The records bucket** is private. CloudFront serves `records/` only.

## 8. Testing and quality gates

- **474 Vitest tests** (`npm test`) cover:
  - the calculators, signals, conversion rules, comps, same-owner matching, the memo model and its rendering;
  - the appraisal methods, debt and basis, alerts and the call list, owner resolution, the scorecards, recent sellers, ownership history and the setups parser (`tests/calc.appraisal.test.ts`, `tests/calc.scorecards.test.ts`);
  - list and deal exports, address matching;
  - each record adapter, against real fixture rows in `tests/fixtures/records/`;
  - the sync runner (ordering, locking, the count check, seeding, hashing);
  - the AI client retry and fallback with a mocked 429;
  - the Supabase schema on PGlite;
  - the share page.
- **Live tests** (`tests/live.*`) call real services. They are excluded from the default run.
- **Every commit** passes `npm run typecheck` (`tsc -b`), `npm test` and `npm run build`. Changes to `amplify/` also pass `npx tsc --noEmit -p amplify`.
- **The memo test** renders the memo for bundled buildings and fails if any section shows a number without naming a source, or if a fact is blank, NaN or a bare zero standing in for a missing value.

## 9. Deployment and operations

| Item | Where |
|---|---|
| Build and deploy | Amplify on every push to `main` (`amplify.yml`). Check `https://www.subnest.ai/version.json`. The `version1` branch deploys separately, with its own backend, to `https://version1.d3nqg9e784lz97.amplifyapp.com`. |
| Records schedule | EventBridge, every hour, to the records-sync Lambda (2 GB, 15-minute timeout). |
| Environment | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `ALLOWED_ORIGINS`, `SEC_USER_AGENT`, optional `SOCRATA_APP_TOKEN` and `GEMINI_MODEL`. Secret: `GEMINI_API_KEY`. |
| Rollback | Redeploy an earlier build in Amplify, or revert the commit. Tags mark known-good points (`demo-morning-start`, `demo-final`). |
| Run logs | `runs.json` (public) and CloudWatch logs for both Lambdas. |

## 10. Known limits and next steps

- **AI quota.** The Gemini key's project is on the free tier and often answers 429. The app falls back cleanly, but moving the project to a paid tier is what makes the AI reliably live.
- **SEC first load.** It works through up to 500 trusts' latest filings across hourly runs; loans appear as they are found. Locally, the SEC source needs `SEC_USER_AGENT` set by the operator.
- **Screening appraisals.** Tested against sales from the last two years, the blended value's median is close to the price, but fewer than half land within 25% of it. The NOI estimate from assessed value has a median error of about 45%. Recorded mortgages are amounts as originated, not current balances. These are screening numbers, labeled as such, not appraisals.
- **Mailing-address links** start working after the first records sync on this version, which stores the fingerprints.
- **Arm's-length flag.** The city's annualized sales file has no arm's-length flag. The comps rule is in place but excludes nothing today, and the comps section says so.
- **Bundled copy.** Property charges and some daily city sources depend on the city API's response times. The bundled copy covers gaps.
- **Next steps:**
  - write the adapters to hosted Postgres on `db/schema.sql` (RDS or Aurora) before adding other boroughs;
  - add licensed feeds for asking rents and lease comps;
  - send email for leasing replies.

---

Built by Divyansh Maurya.
