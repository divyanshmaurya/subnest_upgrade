# SubNest user manual

SubNest is a workspace for a Manhattan owner-operator: find buildings, underwrite them, finance them, lease them and report on them. All of it rests on the public record. Every number shows where it came from and when. If a fact is not in the public record, SubNest says **Not in the public record** and never shows a zero in its place.

This manual covers the signed-in workspace at **https://www.subnest.ai/app**. The technical design is in [TECHNICAL_REPORT.md](TECHNICAL_REPORT.md).

---

## 1. Getting started

### 1.1 Signing in

1. Open **https://www.subnest.ai** and click **Sign in**, or go straight to `/app`.
2. Choose one of three ways in:
   - **Continue with Google.** This button only appears when Google sign-in is turned on for the site.
   - **Email and password.** A new account must confirm its email address first. Use the link in the confirmation message.
   - **Email me a sign-in link.** A one-time link is sent to your inbox.
3. **Forgot password?** Use the link on the sign-in form. The reset email opens a page where you set a new password.

### 1.2 Your firm's workspace

- **The first person** from a firm to sign in creates the workspace. They type the firm's name, their own name and their title. That person becomes an **admin** with the **Principal** role.
- **Everyone else** joins by invitation. An admin invites an email address. When that person signs in with the same, verified address, they join automatically.
- **One workspace per person.** Everything your firm enters is visible only to its own members: deals, underwriting, portfolio, availabilities, inquiries and the audit trail.

### 1.3 Roles

| Role | Can do |
|---|---|
| **Analyst** | Everything except recording an IC decision. |
| **Principal** | Everything, including **Approve** or **Request changes** on an investment memo. |
| **Admin** (a flag on either role) | Invite and remove teammates, change roles, delete deals and portfolio buildings. A workspace always keeps at least one admin. |

To manage the team, use the **Team** panel (your name, bottom left). From there you can invite, change a role, remove someone or leave the workspace.

### 1.4 The screen

- **Left sidebar:** the pages, grouped by desk.
  - **Today**.
  - **Acquisitions:** Market, Pipeline and Deal Desk.
  - **Portfolio:** Portfolio and Leasing.
  - **Firm:** Data and Activity.
- **Top bar:** the AI status badge.
  - **AI live**: the AI service answered a real check within the last 10 minutes.
  - **AI limited, using built-in answers**: the AI service is busy or unreachable. Search uses the built-in parser and every calculation still works.
- **Bottom right:** the **Assistant**.

---

## 2. Today

This is the default page: what changed and what is waiting. Each card shows a count, the top three items and a link to the full list.

- **New in the public record:** changes since the last hourly sync, for buildings you watch or that fit your buy box.
- **New entries in the top 25 targets.**
- **Call list:** buildings with an alert (section 3.10), the top three with the reason.
- **Sellers inside day 45:** companies that sold a building of $10M or more in the last 45 days (section 3.13).
- **Deals waiting for an IC decision.**
- **Leases ending within 12 months** and **debt maturing within 24 months**, in your portfolio.
- **Leasing inquiries** waiting for a reply.

---

## 3. Market

Market has nine views, all over the same public records: **Targets**, **Call list**, **Buildings**, **Owners**, **Lenders**, **Recent sellers**, **Conversions**, **Debt** and **Appraisal setup**. A map sits beside the Targets, Buildings and Conversions lists. Click a dot or a row to open the building's profile.

### 3.1 Targets

These are buildings inside your **buy box**, ranked by public-record signals that suggest pressure on the owner.

- **Edit buy box:** asset classes, submarkets, gross SF range and year-built range. Saved for you.
- **Signal points:** how many points each signal adds, from 0 to 100. Also saved for you.
- **Search in plain English:** for example *"Office over 200,000 SF with a loan coming due"*. The AI turns your words into filters. When the AI is limited, a rule-based parser does it instead and says so.
- **The list.** Each row shows the address, the target score from 0 to 100, and badges for each signal that fired. Open a row to see each signal's threshold, the fact that fired it, its date and its source rows.
- **Left out.** If a signal's source has not loaded, the page says so: "Left out because their source has not loaded: …". The signal is never silently scored as zero.
- **Export to Excel:** see section 3.6.

The signals are:

- loan coming due
- weak coverage
- refinance gap
- tenant rollover
- low occupancy
- older large mortgage with none since
- loan changed hands
- unpaid city charges
- vacant storefronts
- unsafe facade
- conversion fit
- unused floor area

### 3.2 Buildings

Every Manhattan commercial lot of 20,000 gross SF or more.

- **Filters:** address or BBL, class, size, year built, floors, zoning, FAR used, reported occupancy, recent sale or mortgage. Sort by clicking a column header.
- **Recorded sales:** a second view listing sales of $1M or more since 2019.

### 3.3 The building profile

Click any building to open its profile. Every section names its source and date in the top-right corner.

| Section | What it shows |
|---|---|
| Facts | The city record: gross SF, year built, floors, class, zoning, FAR, unused floor area, landmark status, assessed value, owner as recorded. |
| Appraisal | Three methods and the blended value with a range (section 3.9). |
| Debt, basis and alerts | Debt, debt per SF, loan to value, basis, equity invested, equity value, vacancy and NOI, with any alert and the reason for it (section 3.10). |
| Owner | The owner group this building belongs to, how it was linked, and a link to the owner scorecard (section 3.11). |
| Occupancy and energy | Benchmarking reports: self-reported occupancy and ENERGY STAR score, for the latest three years. |
| Ownership history | Deeds and mortgages from ACRIS, refreshed live from the city when you open the profile. **Timeline** (the default) shows each owner's period, newest first: when they bought and sold, the prices, the years held, the change in price per year, and the mortgages, assignments and payoffs recorded while they owned it. **All documents** lists every document, each linked to the city's own copy. |
| Securitized loan | A CMBS loan on the building, if any. Shows balance, rate, maturity, payment status, special servicing, servicer, reported occupancy, NOI, DSCR, valuation and largest tenants. |
| Other buildings with the same owner of record | Buildings whose recorded owner name, or the buyer on their latest deed, matches this building's. *Matched by recorded name only. Different entities can share a name, and one owner can use many entities.* |
| Nearby comparable sales | See below. |
| Conversion screen | Whether the building passes the office-to-residential screen, and its physical score. |
| Building department | Conversion filings, recent job filings, the latest facade filing and open violations. |
| Storefronts | Registered storefronts and how many are reported vacant. |
| City charges and lien notices | Past-due city charges and appearances on lien sale lists. |

**Nearby comparable sales** follow fixed rules:

- Same broad class as this building.
- Within 0.5 mile, or within 1 mile when fewer than 3 sales qualify.
- Sold in the last 3 years, for $1M or more, with gross SF known.
- Up to 10 sales, newest first, each with address, date, price, gross SF, $ per gross SF and distance.
- The **median $ per gross SF** above the table states how many sales it covers.
- Transfers marked not arm's length are left out, and a line under the table says so. Gross SF marked \* comes from the city record for the lot.

**Profile buttons:**

- **Watch**: follow this building on Today.
- **Add to pipeline**.
- **Quick underwrite**: in-place and value-add cases built from the reported NOI and occupancy.
- **Screen for conversion**.
- **Add a listing**.
- **Add to portfolio**.
- **Building memo**: opens the printable memo in a new tab (section 3.7).
- **Link to this building**: a link you can share with teammates.

### 3.4 Conversions

Office buildings that pass the office-to-residential eligibility screen: built in 1990 or earlier, 10% or less residential today, and in a district that permits housing. They are ranked by a physical score from 0 to 100, built from floor plate, light, age and size. You can adjust the factor weights.

- **Already filed** marks buildings with a conversion already on file.
- **Underwrite** opens a conversion underwriting with a sensitivity table.
- **Conversions filed since 2015** lists conversions on file in the city's housing database.

### 3.5 Debt

- **Securitized loans** on New York City properties, from servicer reports filed with the SEC. The list shows:
  - balance, rate, maturity (months left are flagged when 24 or fewer)
  - payment and special-servicing status
  - occupancy, NOI and DSCR
  - the **refinance gap**: the balance above what today's terms allow on the reported NOI
  - the largest tenant
- **Filters:** maturity window and special servicing. You can also include loans whose property is not matched to a building.
- **Lender activity:** who lent on recorded mortgages, by year.
- **Loan sizing:** at today's SOFR and Treasury rates, each shown with its own date.

### 3.6 Export to Excel

The **Export to Excel** button sits on the Targets, Call list, Buildings, Owners, Lenders, Recent sellers, Conversions and Debt lists. It downloads `SubNest_<list>_<YYYY-MM-DD>.xlsx` with two sheets:

1. **The list.** Exactly the rows shown on screen, after your filters and plain-English search, with the list's columns. Missing facts read *Not in the public record*.
2. **Sources.** Every dataset behind the list, with its publisher, the publisher's last update, when SubNest fetched it, the period covered, its row count, its thresholds and its link.

To export more rows, click **Show more** or **Show 200** first.

### 3.7 Building memo

The memo is one or two US Letter pages for a single building, at `/app/memo/<BBL>`.

- **Header:** SubNest, the address, today's date and "Public records as of <date>".
- **Sections.** Each appears only when it has data, and each states its source:
  - **Building:** type, gross SF, rentable SF if reported, year built, floors, zoning, lot area, unused floor area.
  - **Ownership and transactions:** owner of record, last sale with $ per gross SF, and a mortgage table with date, amount, lender and document type.
  - **Securitized loan:** balance, maturity, coverage, occupancy, largest tenant and lease end, servicer status.
  - **Operating signals:** occupancy and energy score, violations, facade status, storefronts, city charges, lien lists.
  - **Target score and conversion screen:** the signals with their sources, and the factor scores.
  - **Comparable sales nearby:** the top 5 and the median.
  - **Sources:** every dataset used.
- **Print / Save as PDF** opens your browser's print dialog. Choose **Save as PDF** to make a file. The app's menus are hidden in print, tables are not split across pages, and links print as text.

### 3.8 Listings

**+ Add or import listings** takes a broker's listing sheet, pasted or uploaded as CSV or text. Each row is matched to a building by address and compared with recorded sales of the same class nearby.

### 3.9 Appraisal: three methods

Every building gets a screening appraisal from public data. It is not an appraisal report. Three methods each stand on their own, and each says how well it is supported:

| Method | How it works | Graded |
|---|---|---|
| **Comparable sales** | Sales of $1M or more in the same broad class. It takes the newest sales within 0.5 mile first, then sales with a similar income profile (assessed value per SF within 25%) anywhere in Manhattan, up to 10. The window is the last year, widened to 3 years when fewer than 3 qualify. Value = the median $ per gross SF × this building's gross SF; the range is the middle half. | **Full** with 10 sales in the set window, **partial** with 5 or more, **thin** with 3 or 4. Fewer than 3: **not graded**. |
| **Income (cap rate)** | NOI ÷ a cap rate. The NOI is the firm's own setup if there is one, else the NOI reported in SEC filings (annualized when the filing covers part of a year), else an estimate from the assessed value. The cap rate comes from the cap-rate index (section 3.14). | **Full** with a reported NOI and 10 or more cap rates for its type (**partial** with fewer), **estimate** with an estimated NOI (the range is widened by the formula's tested error). Without an NOI or cap rates: **not graded**. |
| **Replacement cost** | The cost to build the building today, less wear over its useful life, plus the land at its largest allowed floor area. Costs per SF are set in Appraisal setup. | **Assumption-based**. Without gross SF, year built or lot area: **not graded**. |

The **blended value** weighs the graded methods (40% comps, 40% income, 20% replacement by default) and rescales the weights over the methods that could be graded. A method that cannot be graded is shown as *Not graded*, never as zero. **Show the working** under each method opens its inputs: every comparable sale with its address, date, price and $/SF, the NOI and its source, the cap rate, and the cost parts. When a single-property SEC loan reports an appraised value, it is shown below the methods for comparison.

### 3.10 Call list and alerts

Three alerts, checked on every building:

- **High vacancy:** reported occupancy of 75% or less in the latest benchmarking report.
- **Appraisal below basis:** the blended appraisal is below the price paid on the latest deed of $10M or more.
- **Appraisal below debt:** the blended appraisal is below the debt. This counts as a **double alert**.

**Debt** is the SEC-reported loan balance when the building has a securitized loan, else the latest recorded mortgages as originated (not the current balance). A consolidation replaces the mortgages it combines. A mortgage recorded before the latest sale is not counted. A building that sold in the last 12 months gets no appraisal alert: the price it sold for is better evidence of value than a screening appraisal.

The **Call list** ranks every building with an alert: by alert weight first, then by whether the whole appraisal range is below the line, then by the size of the shortfall. Filter by alert, or by address or lender. Each row shows the appraisal and its range, debt, loan to value, basis, vacancy, owner and lender; click the address to see the working on the building page.

### 3.11 Owners and the owner scorecard

The current owner of each building is the buyer on its latest recorded deed, else the owner of record. Companies are grouped into one owner when:

- they have the **same recorded name**;
- they share a **mailing address** on recorded documents (stored only as a one-way fingerprint; an address used by more than 12 companies, such as a registered agent's, is ignored); or
- **a user linked them.**

People are never listed: a building whose latest buyer is an individual shows *an individual*.

Click an owner to open its **scorecard**: buildings, gross SF, debt, debt per SF, loan to value, appraisal, equity value, basis, equity invested, reported NOI, vacancy (floor-area weighted), alerts, and its track record of purchases and sales of $10M or more, with years held and the change in price.

On the scorecard you can:

- **Link another company to this owner:** type 3 letters or more, pick the company and give a reason (optional).
- **Split** a company that was linked by mailing address but is a different owner.
- **Undo** any link you or a teammate made. Each link shows who made it and when.

Links are shared with your workspace and recorded in Activity.

### 3.12 Lenders (bank scorecard)

Each building's latest recorded mortgage, grouped by lender. Lender names are rolled up without agency wording and legal suffixes, so "EXAMPLE BANK, N.A., AS AGENT" and "EXAMPLE BANK" count as one. Each row shows the lender's exposure (as originated), loan to value against the blended appraisals, and how many of its buildings have alerts. Click a lender to see each building with its appraisal, debt and alerts. Securitized loans are under **Debt**.

### 3.13 Recent sellers

Companies that sold a building for $10M or more in the last 180 days, newest first. If a seller is doing a 1031 exchange, it has **45 days** from the sale to name a replacement and **180 days** to close. The list shows both dates, the days left, the buyer, and the buildings the seller still owns. The record does not show whether a seller is doing an exchange; the dates are the ones that would apply. Sales by individuals are counted but not listed.

### 3.14 Appraisal setup and the firm's setups

**Appraisal assumptions** (saved for you and recorded in Activity):

- blend weights;
- comparable sales: how many to use, the window in years, the neighborhood radius, and the income-profile band;
- the cap rate: **aggressive** (25th percentile), **mid** (median) or **conservative** (75th percentile);
- replacement cost per SF for office, retail, residential and other, land per buildable SF, and useful life.

Every appraisal, alert and scorecard is recalculated when you save. **Defaults** restores the starting values.

The page also shows how well the numbers hold up:

- **Cap-rate index:** NOI ÷ appraised value from SEC filings on Manhattan buildings, by type, at the 25th, 50th and 75th percentiles. Types with fewer than 5 buildings use the all-types figures.
- **Income from the assessed value:** how the NOI estimate is made, and how far off it is when each building's NOI is predicted from all the others, by NOI source and by occupancy.
- **Tested against real sales:** each method's value ÷ the price of every building sold in the last two years, with the median, the middle half and the share within 25% of the price.

**The firm's setups** are income and expenses your firm has for buildings, by year. Paste rows from a spreadsheet with a header row: address (or BBL), year, revenue, expenses, and optionally occupancy and a note. Click **Check rows**: each row is matched to a building, and rows that do not match are listed with the reason. Then click **Save**. The latest year becomes the building's NOI and is used before SEC figures. Every setup is also added to the test of the income formula. Setups are private to your workspace. Only admins can delete them.

---

## 4. Pipeline

Deals move through these stages: **Screening → Underwriting → IC review → LOI → Closed / Passed**. Change a deal's stage from the stage menu on its card.

- **Seen before.** When a building was looked at earlier, its profile says when, at what stage and at what price.
- **Compare loan quotes.** Enter 2 to 5 lender quotes. SubNest ranks them by all-in rate at today's index, proceeds and interest over the term. Click **Choose** to record the winner.
- **Closed deals** move to the portfolio in one click.

---

## 5. Deal Desk

This is where you underwrite one deal, in one of two ways:

1. **From an offering memo.** Upload a PDF or paste the text. The AI pulls out each figure together with the sentence it came from. Review and correct each field. If the AI is limited, a prepared result is used for the bundled sample only.
2. **From the public record.** On a building profile, click **Build the underwriting from the public record**.

Code, not the AI, computes:

- cap rate, price per SF, DSCR, debt yield and loan sizing
- a lease-by-lease returns model
- the **investment memo**

A Principal records the IC decision on the memo. **Export to Excel** downloads five sheets: summary, extracted fields with quotes, rent roll, cash flow and sensitivity.

---

## 6. Portfolio

These are your firm's own buildings.

- Add a building from the public record (**Add to portfolio** on a profile).
- Paste a rent roll and its loans.
- The page shows:
  - occupancy, NOI, WALT, total debt and the weighted rate
  - the lease-expiration and debt-maturity ladders
  - the top tenants
- **Partner report:** a printable report for each investor.

## 7. Leasing

- **Availabilities** come from vacant suites and leases ending within 12 months in your rent rolls. Set an asking rent (or "upon request") and the features, then **Publish**. **Print** makes an availability report.
- **Share page** (in the Availabilities card). To set it up:
  1. Click **Create** to make the page.
  2. Toggle **Page is live**.
  3. Set a title.
  4. Use **Copy link** to share it.

  The page lives at `/app/share/<token>`. Anyone with the link can see your published suites and send an inquiry, with no sign-in. **New link** retires the old address. Unpublished suites and tenant names never appear on it.
- **Inbox.** Inquiries come from two places:
  - the share page, shown with the channel "Share page"
  - inquiries you paste in, which the AI reads

  Code scores each inquiry (Hot, Warm or Cold) and matches it to suites. A draft reply waits for a person to approve it. **Archive** removes the inquiry.

## 8. Data

- Every source shows:
  - **Loaded**, **Skipped** or **Not loaded**, with the reason
  - its row count and the publisher's last update
  - when SubNest last checked it and what the sync set aside
- **Bundled copy, AWS copy or mixed.** SubNest uses, for each source, the newer of the copy synced on AWS and the copy bundled with the site.
- **Field completeness**, the **schema**, and a **read-only SQL console** over the records, which runs in your browser.

## 9. Activity (audit trail)

Every extraction, edit, approval, stage change, export and team change is recorded with who did it and when. The trail is append-only: nobody can delete an entry.

## 10. The Assistant

Click the bubble at the bottom right. You can type or use voice. The Assistant answers from the public record and your workspace through tools: find a building (with its lender, open violations and other buildings under the same owner name), count and list buildings that match a description, top targets, conversion candidates, loans coming due, portfolio summary, pipeline, Deal Desk and leasing.

- Every number in an answer comes from a tool result and is checked against it before it is shown. **Data used** under each answer lists the sources.
- **Voice** is a live conversation: click the microphone and talk; it listens from the click. Your words and the reply appear in the chat as they are spoken. Interrupt by speaking or with **Skip**; click the red button to stop.
- Short follow-ups work: "what about Midtown?" keeps the filters of the question before it.
- If an answer fails, press **Try again** under it.
- When the AI is limited, the Assistant still answers building, target, conversion, loan and portfolio questions from built-in answers, marked **Built-in answer**.

## 11. When something looks wrong

| You see | What it means | What to do |
|---|---|---|
| **AI limited, using built-in answers** | The AI service answered "busy" (429) or timed out, even after two retries (1 s, then 3 s, at most about 12 s in all). | Keep working: every calculation still runs. The badge checks again after 10 minutes. |
| A source **Not loaded** on the Data page | The last sync could not load it; the reason is shown. | The previous good copy is still served. Mention it rather than hiding it. |
| **Not in the public record** | The source has no value for this fact. | Nothing is wrong. SubNest never fills a gap with zero. |
| No comparable sales | No same-class sale within 1 mile in 3 years met the rules. | That is a real result. Widen nothing by hand; the rules are fixed. |
| The map shows no tiles | The map tile service is unreachable. | Lists and numbers still work. |

## 12. Privacy and terms

- **Public records** are shown as published, each with its source and date.
- **Your firm's data** is stored in your workspace and readable only by your members, through row-level security in the database.
- See `/privacy` and `/terms` on the site.
- SubNest is not investment advice.

---

Built by Divyansh Maurya.
