# SubNest walkthroughs

SubNest is live at subnest.ai. Sign up at `/app` with email or Google; the first person from a firm names the workspace and invites the team from **Team & profile**.

Market listings are a labeled sample (fictional buildings in real neighborhoods) until a live feed is connected. Your own deals, memos, approvals and audit trail are stored in your firm's workspace.

## Before a walkthrough

- Use two accounts so you can show IC sign-off: yours (admin, Principal) and a teammate invited as **Analyst**. Sign in as the analyst in a private window.
- Start from an empty pipeline, or add one or two deals beforehand.
- Deal Desk has four fictional sample memos one click away: **The Calloway Building** (stated occupancy 95.0% vs 92.1% on the rent roll, plus an early termination option), **Marlowe Yard** (everything reconciles), **14 Ostler Street** (stated NOI above gross rent minus expenses) and **The Ashgrove** (36 leases; gross rent and occupancy don't reconcile). `?listing=NYC-L-00920` opens a Market listing directly.

## 3-minute Market walkthrough

The story: **2,499 listings in the database → the 12 that fit our buy box → why each one is interesting → one click to a screening memo in the pipeline.** All listings, owners, brokers and lenders are fictional; the neighborhoods are real.

Before the meeting: sign in, open `/app/market` once so the database is warm. If the AI service is down, search falls back to the rule-based parser and every step below still works; the map tiles fall back to borough outlines.

1. **Data page (0:00–0:30).** Open **Data** (`/app/data`).
   - "This is a real Postgres database running in the browser: 12 tables, the same schema we'd deploy." Point at the schema diagram and the row counts, each checked against Postgres (✓).
   - Ingest report: "2,700 raw feed rows came in. 61 were the same building from two brokers and were merged; 40 failed validation and were quarantined, each with its rule. 2,599 loaded."
   - In the SQL console, click the saved query **Loans maturing within 12 months on buildings under 75% occupied**. "Read-only: anything that writes is refused."
2. **Market map and top matches (0:30–1:15).** Open **Market** (`/app/market`).
   - The funnel: "2,499 active listings. 724 inside our buy box: office, retail and mixed-use in Manhattan, Brooklyn and Queens, $10M to $150M. These 12 score highest today; 14 are new since yesterday."
   - Click **Edit buy box**, show the fields, close without saving.
   - Scroll to the map: "Every dot is a listing, sized by price, colored by asset class." Toggle **Heat map** for median asking price per SF by submarket, then back to **Listings**.
   - "Every search is SQL. Postgres runs the same filter and agrees with the count."
3. **One listing (1:15–2:00).** Click the #1 match, **381 Haskgate Avenue** (NYC-L-00920, fit 89).
   - "A Greenwich Village office building, $72.7M, 51% occupied, 263 days on the market."
   - **Signals:** "Six fired. 25.8% below comps, two price cuts, its loan matures in March, 92 days from now, and rents are 27.7% below market. Each one shows its formula, its threshold and the rows behind it."
   - **Comps:** "Seven closed sales, weighted by similarity and adjusted for location. The ask is $626/SF against a comps price of $843/SF."
   - **Fit score:** "30 of 30 on mandate, 17 of 25 on pricing (it misses our 5% cap minimum because it's half empty), 42 on signals. 89 out of 100, every point explained."
4. **Plain-English search (2:00–2:30).** Scroll up to the search box and click **Retail in Brooklyn under $30M priced below comps**.
   - "The AI only turns my words into these filters. I can remove one with the ×. The SQL is built by code, with parameters, and the 13 results come from the database." Click **View query** to see that SQL in the Data page console.
   - Optional: open **Assistant** and click **Best value-add office deals in Brooklyn**. It answers from the same search tool, with listing ids and "Numbers checked".
5. **Quick underwrite → pipeline (2:30–3:00).** Click **Clear all**, open 381 Haskgate Avenue again from **Top matches**, click **Quick underwrite**.
   - "Our existing debt sizing and returns code: a $20.2M loan, limited by DSCR. Bought as is, it loses money. The value-add case, leasing up to 92% and rolling rents to market, gets a 9.6% levered IRR and a 1.52x multiple. That's the thesis."
   - "The screening memo is a template filled only with those numbers, and the grounding check confirms it." Point at **Numbers checked**.
   - Click **Add to pipeline**, then **Open pipeline**. "It's in Screening with its fit score and signals, and a link back to the listing." Open **Audit trail** to show the underwrite and the pipeline add, recorded on the server under your name.

If asked:
- **"Is this real data?"** Not yet. The listings are a labeled sample generated with a fixed seed. The schema, ingest rules and scoring are what run on a live feed once it is connected. Your pipeline, memos, approvals and audit trail are real and stored per firm.
- **"Other cities?"** Switch to **London** in the header: 300 listings in GBP and square metres, same code. **Show in USD and SF** converts at a labeled sample rate.

## 5-minute walkthrough (Deal Desk, IC and Leasing)

1. **Product site (0:00).** Open the home page. "SubNest reads offering memos, rebuilds every metric in code and traces each number to its source." Click **Sign in**.
2. **Sign in (0:20).** Email, an emailed link or **Continue with Google**. You land on your firm's pipeline.
3. **Underwrite (0:30).** Open **Deal Desk**, click **Upload PDF** with a real memo, or **The Calloway Building** under the sample memos.
   - Hover the cap rate: "every number shows its formula or the quote it came from."
   - Point at the occupancy flag: "95% stated, 92.1% on the rent roll. Flagged, not hidden."
4. **Debt (1:10).** Scroll to **Debt sizing**. "The largest loan that passes LTV, DSCR and debt yield; LTV binds here." Click **Use this loan**.
5. **Rent roll (1:30).** Open **Rent roll**. The stacking plan shows rollover by floor; tap a suite.
6. **Returns (1:50).** Open **Returns**: the levered IRR on a 5-year hold, and the highest price that still clears the target. Change the exit cap or hold and watch the grid move.
7. **Save (2:20).** Click **Save to pipeline**. "The deal and its whole underwriting are saved for the team."
8. **Memo and IC (2:30).**
   - As the analyst: open the deal from **Pipeline** with **Underwrite** (it reopens exactly as saved), open **Investment memo**, **Draft investment memo**, then **Submit to IC**.
   - As the Principal: refresh, open the deal, and **Approve** or **Request changes** with a comment. "Only a Principal can record a decision; the database enforces it. Edit an approved memo and it goes back to draft."
9. **Export (3:20).** **Export to Excel**: summary, figures with their quotes, rent roll, cash flow and sensitivity.
10. **Leasing (3:40).** Open **Leasing** (sample inbox), click **Analyze all**, open the Spanish inquiry (or paste one into **Add inquiry**): score, routing, matching suites and a reply in Spanish for a person to approve.
11. **Assistant (4:10).** Open **Assistant** (bottom right) and ask "What is the 5-year levered IRR at a 7% exit cap?" The answer lists the assumptions and formulas it used, marked **Numbers checked**.
12. **Voice (4:25).** In the Assistant, press the microphone and ask "How is the pipeline looking?" It answers aloud in a female American voice; tap the orb to interrupt, **End voice chat** to stop.
13. **Audit trail and team (4:45).** "Every step we just took, with who and when. Append-only, exportable to CSV." Then open **Team & profile** to show invitations and roles.

## Tips

- Voice needs microphone permission. Gemini transcribes and speaks in any modern browser; if the AI service is down, the browser's own speech recognition (Chrome, Edge or Safari) and a female US-English system voice stand in.
- If the header says **AI unavailable**, the sample memos, suggested questions and Market search still work from built-in results; uploading a new memo needs the AI.
- Teammates' changes appear when you switch back to the tab or refresh.
