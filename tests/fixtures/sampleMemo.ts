// A fictional offering memorandum used as the demo document.
// Every name, address, party and figure is invented. The numbers reconcile, except for one
// deliberate inconsistency: the stated occupancy (95.0%) is higher than the rent roll shows.

export const SAMPLE_MEMO_TITLE = 'The Calloway Building — Offering Memorandum (fictional sample)';

export const SAMPLE_MEMO_TEXT = `CONFIDENTIAL OFFERING MEMORANDUM
FICTIONAL SAMPLE DOCUMENT — CREATED FOR A SOFTWARE DEMONSTRATION

THE CALLOWAY BUILDING
240 Verrin Street, New York, NY — Midtown South
22-Story Class B Office Building | 310,000 Rentable Square Feet

Exclusively offered by Quillfield Realty Advisors
November 2026

1. EXECUTIVE SUMMARY

Quillfield Realty Advisors ("Quillfield") has been retained by Calloway Verrin Owner LLC (the "Seller") to arrange the sale of the fee simple interest in The Calloway Building (the "Property"), a 22-story Class B office building in Midtown South.

The Property is 95.0% leased to a diversified roster of 14 tenants across professional services, technology, media, apparel and healthcare. In-place rents average approximately $68 per rentable square foot, which Quillfield believes is below market for renovated loft space in the submarket.

The Property is offered at $118,000,000, or $381 per rentable square foot, a 6.4% cap rate on in-place net operating income.

2. INVESTMENT HIGHLIGHTS

- Diversified income: no single tenant pays more than 18% of base rent.
- Near-term mark-to-market: several leases roll in 2027 and 2028, giving a buyer the opportunity to re-lease space at current rents.
- Lease-up upside: three suites are available, including a full floor on 6.
- Capital program complete: the Seller invested $14.2 million between 2019 and 2023 in the lobby, elevator modernization, windows and a new rooftop terrace.
- Transit: a short walk to multiple subway lines and regional rail.

3. PROPERTY OVERVIEW

Property Name: The Calloway Building
Address: 240 Verrin Street, New York, NY
Submarket: Midtown South, Manhattan
Building Class: Class B office
Stories: 22
Year Built / Renovated: 1928 / 2021
Rentable Area: 310,000 RSF
Typical Floor Plate: 14,500 RSF
Elevators: 6 passenger, 1 freight (modernized 2021)
Interest Offered: Fee simple

4. FINANCIAL SUMMARY (IN-PLACE, ANNUALIZED)

Asking Price: $118,000,000
Leased: 95.0%
Gross Rental Revenue (in-place base rent, annualized): $19,514,750
Total Operating Expenses (incl. real estate taxes): $11,925,000
Net Operating Income: $7,589,750

Leases are full-service gross. Tenants pay their share of increases in operating expenses and real estate taxes over their base years; those escalations are excluded from the figures above.

5. RENT ROLL (as of December 1, 2026)

Suite | Floor | Tenant | RSF | Rent/RSF | Annual Rent | Lease Start | Lease Expiration
R1 | 1 | Bellwick Café LLC (2) | 5,500 | $148.00 | $814,000 | 05/01/2019 | 04/30/2034
200 | 2-3 | Quarrystone Apparel Inc. | 29,000 | $58.50 | $1,696,500 | 09/01/2017 | 08/31/2027
400 | 4 | Fennwick Design Studio | 14,500 | $61.00 | $884,500 | 02/01/2020 | 01/31/2030
500 | 5 | Tidewell Risk Brokerage | 14,500 | $63.25 | $917,125 | 07/01/2022 | 06/30/2032
600 | 6 | Vacant | 14,500 | — | — | — | —
700 | 7-8 | Lisle & Mabry LLP | 29,000 | $66.00 | $1,914,000 | 11/01/2018 | 10/31/2028
900 | 9 | Orrindale Data Labs | 14,500 | $62.00 | $899,000 | 03/01/2023 | 02/28/2033
1000 | 10 | Halcyra Learning Inc. (1) | 14,500 | $59.75 | $866,375 | 01/01/2019 | 12/31/2029
1101 | 11 | Saltreed Health Advisors | 8,300 | $64.00 | $531,200 | 06/01/2021 | 05/31/2028
1102 | 11 | Vacant | 6,200 | — | — | — | —
1200 | 12-13 | Brindlepath Media Group | 29,000 | $67.50 | $1,957,500 | 01/01/2024 | 12/31/2035
1400 | 14-15 | Northvane Architects PC | 29,000 | $65.00 | $1,885,000 | 04/01/2016 | 03/31/2027
1600 | 16-17 | Kestrelline Partners LP | 29,000 | $71.00 | $2,059,000 | 10/01/2021 | 09/30/2031
1800 | 18 | Vantmoor Bio Consulting | 14,500 | $68.00 | $986,000 | 02/01/2025 | 01/31/2035
1901 | 19 | Ostwyn Structural Engineers | 10,700 | $66.50 | $711,550 | 08/01/2020 | 07/31/2028
1902 | 19 | Vacant | 3,800 | — | — | — | —
2000 | 20-22 | Marrowgate Capital LLC | 43,500 | $78.00 | $3,393,000 | 01/01/2022 | 12/31/2032
Total | | | 310,000 | | $19,514,750 | |

(1) Halcyra Learning Inc. holds a one-time option to terminate its lease effective 12/31/2027 on 12 months' prior written notice and payment of a termination fee equal to four months of base rent.
(2) Ground-floor retail.

6. LOCATION

The Property sits in the center of Midtown South, a submarket known for converted loft buildings, creative and professional-services tenants, and strong transit access. Nearby amenities include restaurants, fitness studios and two hotels.

7. OFFERING PROCESS

Tours are available by appointment through Quillfield. Offers will be reviewed on a rolling basis.

DISCLAIMER: This document is entirely fictional and was written as sample data for a software prototype. All names, addresses, parties and figures are invented. Any resemblance to actual persons, companies or properties is coincidental. Nothing here is an offer to sell or a solicitation of an offer to buy.
`;

/** Recognize the sample memo even after it went through PDF text extraction. */
export function looksLikeSampleMemo(text: string): boolean {
  const t = text.toLowerCase();
  return t.includes('calloway building') && t.includes('verrin street') && t.includes('quillfield');
}
