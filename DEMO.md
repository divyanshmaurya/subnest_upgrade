# SubNest demo scripts

Everything on screen is the public record or what you enter. Buildings are named by address only. Numbers change as the hourly sync runs, so read them off the screen rather than from this page.

## Before the demo

- Sign in at `/app` (the account you will present from). Open **Today**, then **Market** once so the records are loaded and cached.
- Check the Data page: every source should say **Loaded** with today's date. A source marked **Skipped** or **Not loaded** says why; mention it rather than hide it.
- Add one building to the portfolio beforehand (Buildings → `592 7 Avenue` → **Add to portfolio**) and paste a short rent roll and one loan, so the Portfolio, Leasing and partner-report steps have something of yours to show.
- Buildings used below, chosen because their records are rich: **125 Park Avenue** (18 recorded deeds and mortgages, benchmarking, an Unsafe facade filing), **592 7 Avenue** (50% reported occupancy), **47 West 43 Street** (conversion-eligible, several target signals), **28 Liberty Street** and **527 West 34 Street** (large office buildings with long mortgage histories).
- Securitized-loan facts (CMBS) appear once the AWS sync has run with `SEC_USER_AGENT` set; until then no building shows a securitized loan, and the loan-due, coverage, refinance-gap and rollover signals are listed as left out. If the Debt tab shows no SEC loans, say the SEC source is not connected yet and show the recorded mortgages and lender activity instead.
- The portfolio and partner report show nothing until the presenter enters a rent roll, loans and partners for at least one building.

## 8-minute script

1. **Product site (0:00–0:45).** Open `subnest.ai`. "One database to find, underwrite, finance, lease and report on New York buildings." Type `125 Park Avenue` in the search box: the compact profile shows type, reported occupancy, the last sale and mortgage and the conversion screen, straight from the public record. Scroll to the sources list: "every source, checked hourly." Click **Open in workspace**.
2. **Today (0:45–1:30).** "What changed overnight and what is waiting." Walk the cards: new in the public record on buildings we watch or that fit our buy box, new entries in the top 25 targets, deals waiting for IC, leases ending and debt maturing in our own portfolio, inquiries waiting.
3. **Targets (1:30–2:45).** Market → **Targets**. "Every Manhattan commercial building, filtered to our buy box, ranked by what the public record says about pressure on the owner." Open the #1 target: each signal shows its threshold, the fact, the date and the source rows. Open **Signal points** to show the weights are ours.
4. **One building (2:45–4:00).** Buildings → `47 West 43 Street`. Walk the profile: city record, deeds and mortgages with amounts, benchmarking occupancy, facade status, filings. Click **Quick underwrite**: in-place and value-add cases from the reported figures, each with its source. Click **Add to pipeline**.
5. **Conversions (4:00–4:45).** Market → **Conversions**. "Office buildings that pass the conversion eligibility rules, scored on floor plate, light, age and size." Open one and show the factor breakdown and the conversion underwriting. For a building already filed, switch to **Conversions filed since 2015** and open `140 West 57 Street` (permitted, 47 homes proposed, per the city's housing database).
6. **Deal Desk and debt (4:45–6:00).** From the pipeline card, open the deal in Deal Desk, or on `125 Park Avenue` click **Build the underwriting from the public record**. Show the extracted figures with their sources, the debt sizing at today's SOFR and Treasury, and returns. Back in the pipeline, **Compare loan quotes**: enter two or three quotes (**+ Add a quote**), show the ranking and click **Choose**.
7. **Portfolio, leasing and partners (6:00–7:15).** **Portfolio**: occupancy, NOI, WALT, debt and the maturity ladder from what we entered. **Leasing → Availabilities**: vacant suites and leases ending within 12 months come from the rent roll; set an asking rent, publish, print the availability report. Back in Portfolio, open the **partner report**.
8. **Assistant and Data (7:15–8:00).** Open the assistant and ask "Tell me about 125 Park Avenue" and "Which loans are coming due?" Point at **Data used** under each answer. Close on the **Data** page: every source, row counts, when each was last checked, and what the sync set aside.

## 3-minute script

1. **Site search (0:00–0:30).** On `subnest.ai`, search `125 Park Avenue`, then **Open in workspace**.
2. **Today and Targets (0:30–1:20).** Today's cards, then Market → Targets: open the #1 target and its signals with sources.
3. **Underwrite (1:20–2:20).** Buildings → `47 West 43 Street` → **Quick underwrite** → **Add to pipeline**. In the pipeline, **Compare loan quotes** and choose one.
4. **Assistant (2:20–3:00).** Ask "What are the top targets today?" and show **Data used**. End on the Data page.

## If something fails

- **AI unavailable**: the assistant still answers building, target, conversion, loan and portfolio questions from its built-in answers, marked "Built-in answer". Deal Desk extraction needs the AI; use **Build the underwriting from the public record** instead.
- **A source shows Not loaded**: the previous good copy is still served; the Data page says when it was taken.
- **Map tiles do not load**: the list and every number still work.

## Honest answers

- **Is this real data?** Yes. Every building, deed, mortgage, filing and loan comes from a public source, shown as published with its source and date. Nothing is generated. What a firm enters (rent rolls, quotes, listings) is its own.
- **How fresh is it?** SubNest checks every source every hour; each source changes at its own pace (filings daily, deeds weekly to monthly, benchmarking yearly). The Data page shows the publisher's last update and when SubNest last checked.
- **Where is the data kept?** Public records: a private S3 bucket on AWS, served through CloudFront, with a copy bundled in the site. The firm's own data: its workspace in Postgres (Supabase), readable only by its members.
- **Where would the listings come from?** Listings and asking rents are licensed data, not public. A firm pastes or imports its brokers' sheets today; a licensed feed would plug into the same import.
- **How do you add another city?** Write one adapter per local source against the same record types (most US cities publish tax lots, deeds and permits), point the sync at it, and the screens work unchanged. SEC loans and rates are national already.
