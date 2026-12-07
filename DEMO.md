# SubNest demo guide

Everything in the demo workspace is synthetic: the firm (Harbor Point Capital), the people, the buildings, the tenants and every figure.

## Demo accounts

| Person | Role | Email | Password |
| --- | --- | --- | --- |
| Avery Chen | Analyst | `avery.chen@harborpoint.example` | `harbor-analyst-26` |
| Morgan Ellis | Principal (approves IC memos) | `morgan.ellis@harborpoint.example` | `harbor-principal-26` |
| Riley Okafor | Analyst | `riley.okafor@harborpoint.example` | `harbor-analyst-26` |

The sign-in page lists these accounts; clicking one fills the form. These are public demo credentials and the check runs in the browser, so this is a demo gate, not security. A paying customer would sign in through their own single sign-on.

## What is in the workspace

- **Pipeline:** 14 deals across Screening, Underwriting, IC review, LOI, Closed and Passed (closed and passed are behind "Show closed and passed").
- **Four deals with full offering memos** that open in Deal Desk:
  - **The Calloway Building:** Midtown South Class B. The stated occupancy (95.0%) is higher than the rent roll (92.1%), and one tenant has an early termination option.
  - **Marlowe Yard:** a Brooklyn life science conversion. Everything reconciles; use it as the clean deal.
  - **14 Ostler Street:** a Tribeca loft building. Stated NOI is higher than gross rent minus expenses, and one tenant has a termination option.
  - **The Ashgrove:** Midtown East Class A, 36 rent roll rows. Stated gross rent includes a lease not on the rent roll, and stated occupancy is 2.5 points high.
- **Leasing:** six inquiries (including one in Spanish and one spam message) against six vacant suites in three buildings.
- **Audit trail:** two weeks of history from all three people, plus everything you do.

The three generated memos come from `shared/synthetic.ts` with a fixed seed, so they are the same every time. They are also recognized in Demo mode, so the whole walkthrough works without an AI key.

## 5-minute walkthrough

1. **Product site (0:00).** Open the home page. "SubNest reads offering memos, rebuilds every metric in code and traces each number to its source." Click **Open the live demo**.
2. **Sign in (0:20).** Click **Avery Chen** in the demo accounts box, then **Sign in**.
3. **Pipeline (0:30).** "This is the firm's funnel. Cap rate and price per SF are computed, never typed." Point at the open-pipeline and weighted-cap tiles. Switch to **Table** and back.
4. **Underwrite (0:50).** On **The Calloway Building**, click **Underwrite**.
   - Hover the cap rate: "every number shows its formula or the quote it came from."
   - Point at the occupancy flag: "95% stated, 92.1% on the rent roll. Flagged, not hidden."
5. **Debt (1:20).** Scroll to **Debt sizing**. "The largest loan that passes LTV, DSCR and debt yield; LTV binds here." Click **Use this loan**.
6. **Rent roll (1:40).** Open **Rent roll**. The stacking plan shows rollover by floor; tap a suite.
7. **Returns (2:00).** Open **Returns**: 11.1% levered IRR on a 5-year hold, and the highest price that still clears 12%. Change the exit cap or hold and watch the grid move.
8. **Memo and IC (2:30).**
   - Open **Investment memo**, click **Draft investment memo**, then **Submit to IC**.
   - Open the user menu (bottom left), switch to **Morgan Ellis**, and click **Request changes** with a comment, or **Approve**.
   - "Edit an approved memo and it goes back to draft."
9. **Save and export (3:10).** Click **Save to pipeline**, then **Export to Excel**. Back on **Pipeline**, the card now shows the levered IRR and "IC approved".
10. **A second deal (3:30).** On **The Ashgrove** card (LOI column), click **Underwrite**. "A different building, 36 leases, and two different problems: gross rent and occupancy don't reconcile."
11. **Leasing (4:00).** Open **Leasing**, click **Analyze all**, open the Spanish inquiry: score, routing, two matching suites and a reply in Spanish for a person to approve.
12. **Ask SubNest (4:30).** Ask "What is the 5-year levered IRR at a 7% exit cap?" The answer lists the assumptions and formulas it used.
13. **Assistant and voice (4:40).** Open **Assistant** (bottom right). Click **How is the pipeline looking?**, then press the microphone and say "What is the cap rate at the asking price?" It answers and reads the answer aloud; tap the orb to interrupt, **End voice chat** to stop.
14. **Audit trail (4:55).** "Every step we just took, with who and when, plus the team's history. Export it to CSV."

To start over, open **Audit trail** and click **Reset workspace…** (or sign out and clear the site data).

## Tips

- Voice needs microphone permission in the browser. With **Live AI**, Gemini transcribes and speaks (any modern browser). In **Demo mode** the browser's own speech recognition is used (Chrome, Edge or Safari) and only the suggested questions and pipeline questions have answers.
- If the network is unreliable, set the header badge to **Demo mode** first. Every step above still works.
- With **Live AI** on, you can also upload any offering memo PDF in Deal Desk. In Demo mode only the four memos above have prepared results.
- The pipeline, approvals and audit trail are saved in the browser you demo from. A different browser starts fresh.
