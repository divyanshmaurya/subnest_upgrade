# SubNest — AI for commercial real estate

A working prototype with three tabs:

- **Deal Desk**: reads an offering memo (sample, pasted text or PDF). The AI pulls out each figure with the exact quote it came from. TypeScript computes the metrics, checks them against each other, and flags anything for a person to review.
- **Leasing**: an inbox of inquiries for vacant suites. The AI reads each one, code scores and routes it and matches it to suites, and the AI drafts a reply in the inquiry's language for a person to approve.
- **Ask SubNest**: a chat that answers from the app's data only, through tools that run the same calculators, and lists the rows, inquiries and quotes it used.

All names, buildings and figures are fictional sample data. This is a prototype, not a product.

## How the AI is kept honest

1. **The AI extracts, with source quotes.** Every extracted value carries the sentence or table row it came from and a high or low confidence. The app checks that each quote really appears in the document.
2. **The code calculates.** Price/SF, cap rate, occupancy, WALT, rollover, concentration, debt service, DSCR, cash-on-cash, lead scores and suite matches are pure TypeScript functions with tests (`shared/`). The model never does arithmetic.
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
2. Under **Settings → Environment Variables**, add `GEMINI_API_KEY` (Production and Preview). Optional: `GEMINI_MODEL` (default `gemini-3.8-flash`), `ALLOWED_ORIGINS` (comma-separated, for extra domains that may call the API).
3. Deploy. Under **Settings → Domains**, add `subnest.ai` (and `www.subnest.ai` if wanted) and set the DNS records Vercel shows at the registrar.
4. Open the site and check that the header badge says **Live AI**. If it says Demo mode, the key is missing or the function failed; the app still works on sample data.

The key is read only by the serverless function in `api/ai.ts`. It is never sent to the browser and is not in the repo.

## How the AI call works

- The browser calls one function, `askAI({ task, input })` (`src/lib/askAI.ts`), which POSTs to `/api/ai`.
- `api/ai.ts` is a thin adapter around a framework-agnostic handler (`server/core.ts`). Prompts and JSON schemas live on the server, keyed by task (`server/prompts.ts`).
- Gemini is called over REST (`server/gemini.ts`) with structured JSON output for extraction tasks and function calling for Ask SubNest (`server/ask.ts`).
- Protections: POST only, same-origin check, input capped at 24,000 characters, output capped at 4,000 tokens, a per-IP rate limit (20 a minute, in memory, best effort), a 22-second server deadline, and logs that hold only the task name and an error code, never document text.
- If the API is missing, slow (25 s) or failing, the client shows a bundled or scripted result with the note "Live AI unavailable — showing …".

## 60-second demo script

1. **(0:00) Deal Desk.** "This is an offering memo for a 22-story Class B building in Midtown South." Click **Try the sample PDF**. It's read in the browser and the figures appear.
2. **(0:10)** Hover or tap the cap rate: "Every number shows its formula or the exact quote it came from." Point at the flagged cross-check: "The memo says 95% leased; the rent roll adds up to 92.1%. It's flagged for review, not hidden."
3. **(0:20)** Change the asking price or the LTV: everything recomputes. Show the lease-expiration chart, then **Draft investment memo** and **Copy**. "The model can only use numbers the code computed."
4. **(0:30) Leasing.** Click **Analyze all**. "Six inquiries: a broker, web leads, a vague one, spam, and one in Spanish." Open the Spanish one: score 100, routed to the broker now, two matching suites, a reply in Spanish with the English translation beside it. Click **Approve & send**: "It only marks it sent. Nothing leaves the app."
5. **(0:45) Ask SubNest.** Click **Which leases expire before 2029?** and then **What is the DSCR at 65% LTV…?** "It answers only from the app's data and shows the rent-roll rows and formulas it used."
6. **(0:55)** Open **How it works**: "The AI extracts with quotes, the code does the math, and a person approves."

If the network is unreliable, switch the badge to **Demo mode** first. Every step above still works.

## Project layout

```
api/ai.ts            Vercel function (thin adapter)
server/              AI handler, guards, Gemini client, prompts, Ask tool loop
shared/              Calculators, tools, grounding checks, formatting (used by browser and server)
src/                 React app: tabs, state, components, sample data, PDF reader
scripts/samplePdf.ts Builds public/sample-offering-memo.pdf (npm run sample-pdf)
tests/               Vitest tests
```

Stack: Vite, React, TypeScript, Tailwind CSS, Vitest, pdf.js. No database, no login.

---

Built by Divyansh Maurya.
