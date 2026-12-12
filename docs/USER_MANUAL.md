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
- **Deals waiting for an IC decision.**
- **Leases ending within 12 months** and **debt maturing within 24 months**, in your portfolio.
- **Leasing inquiries** waiting for a reply.

---

## 3. Market

Market has four views, all over the same public records: **Targets**, **Buildings**, **Conversions** and **Debt**. A map sits beside each list. Click a dot or a row to open the building's profile.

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
| Occupancy and energy | Benchmarking reports: self-reported occupancy and ENERGY STAR score, for the latest three years. |
| Recorded documents | Deeds and mortgages from ACRIS, refreshed live from the city when you open the profile. Each links to the city's own document. |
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

The **Export to Excel** button sits on the Targets, Buildings, Conversions and Debt lists. It downloads `SubNest_<list>_<YYYY-MM-DD>.xlsx` with two sheets:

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
