// Pre-computed extraction for the sample memo, used in Demo mode or when live AI is
// unavailable. It has the same shape the live extractor returns; tests check that every
// quote appears verbatim in SAMPLE_MEMO_TEXT.

import type { MemoExtraction, RentRollRow } from '../../shared/types.js';

type RowTuple = [suite: string, floor: string, tenant: string, sf: number, rentPsf: number | null, start: string | null, end: string | null, quote: string];

const ROWS: RowTuple[] = [
  ['R1', '1', 'Bellwick Café LLC', 5500, 148, '2019-05-01', '2034-04-30', 'R1 | 1 | Bellwick Café LLC (2) | 5,500 | $148.00 | $814,000 | 05/01/2019 | 04/30/2034'],
  ['200', '2-3', 'Quarrystone Apparel Inc.', 29000, 58.5, '2017-09-01', '2027-08-31', '200 | 2-3 | Quarrystone Apparel Inc. | 29,000 | $58.50 | $1,696,500 | 09/01/2017 | 08/31/2027'],
  ['400', '4', 'Fennwick Design Studio', 14500, 61, '2020-02-01', '2030-01-31', '400 | 4 | Fennwick Design Studio | 14,500 | $61.00 | $884,500 | 02/01/2020 | 01/31/2030'],
  ['500', '5', 'Tidewell Risk Brokerage', 14500, 63.25, '2022-07-01', '2032-06-30', '500 | 5 | Tidewell Risk Brokerage | 14,500 | $63.25 | $917,125 | 07/01/2022 | 06/30/2032'],
  ['600', '6', 'Vacant', 14500, null, null, null, '600 | 6 | Vacant | 14,500 | — | — | — | —'],
  ['700', '7-8', 'Lisle & Mabry LLP', 29000, 66, '2018-11-01', '2028-10-31', '700 | 7-8 | Lisle & Mabry LLP | 29,000 | $66.00 | $1,914,000 | 11/01/2018 | 10/31/2028'],
  ['900', '9', 'Orrindale Data Labs', 14500, 62, '2023-03-01', '2033-02-28', '900 | 9 | Orrindale Data Labs | 14,500 | $62.00 | $899,000 | 03/01/2023 | 02/28/2033'],
  ['1000', '10', 'Halcyra Learning Inc.', 14500, 59.75, '2019-01-01', '2029-12-31', '1000 | 10 | Halcyra Learning Inc. (1) | 14,500 | $59.75 | $866,375 | 01/01/2019 | 12/31/2029'],
  ['1101', '11', 'Saltreed Health Advisors', 8300, 64, '2021-06-01', '2028-05-31', '1101 | 11 | Saltreed Health Advisors | 8,300 | $64.00 | $531,200 | 06/01/2021 | 05/31/2028'],
  ['1102', '11', 'Vacant', 6200, null, null, null, '1102 | 11 | Vacant | 6,200 | — | — | — | —'],
  ['1200', '12-13', 'Brindlepath Media Group', 29000, 67.5, '2024-01-01', '2035-12-31', '1200 | 12-13 | Brindlepath Media Group | 29,000 | $67.50 | $1,957,500 | 01/01/2024 | 12/31/2035'],
  ['1400', '14-15', 'Northvane Architects PC', 29000, 65, '2016-04-01', '2027-03-31', '1400 | 14-15 | Northvane Architects PC | 29,000 | $65.00 | $1,885,000 | 04/01/2016 | 03/31/2027'],
  ['1600', '16-17', 'Kestrelline Partners LP', 29000, 71, '2021-10-01', '2031-09-30', '1600 | 16-17 | Kestrelline Partners LP | 29,000 | $71.00 | $2,059,000 | 10/01/2021 | 09/30/2031'],
  ['1800', '18', 'Vantmoor Bio Consulting', 14500, 68, '2025-02-01', '2035-01-31', '1800 | 18 | Vantmoor Bio Consulting | 14,500 | $68.00 | $986,000 | 02/01/2025 | 01/31/2035'],
  ['1901', '19', 'Ostwyn Structural Engineers', 10700, 66.5, '2020-08-01', '2028-07-31', '1901 | 19 | Ostwyn Structural Engineers | 10,700 | $66.50 | $711,550 | 08/01/2020 | 07/31/2028'],
  ['1902', '19', 'Vacant', 3800, null, null, null, '1902 | 19 | Vacant | 3,800 | — | — | — | —'],
  ['2000', '20-22', 'Marrowgate Capital LLC', 43500, 78, '2022-01-01', '2032-12-31', '2000 | 20-22 | Marrowgate Capital LLC | 43,500 | $78.00 | $3,393,000 | 01/01/2022 | 12/31/2032'],
];

const rentRoll: RentRollRow[] = ROWS.map(([suite, floor, tenant, sf, rentPsf, start, end, quote], i) => ({
  id: `rr-${i + 1}`,
  suite,
  floor,
  tenant,
  vacant: tenant === 'Vacant',
  sf,
  rentPsf,
  leaseStart: start,
  leaseEnd: end,
  quote,
  confidence: 'high',
}));

// The Halcyra lease has an early termination option (footnote 1), so its expiry is uncertain.
const halcyra = rentRoll.find((r) => r.tenant.startsWith('Halcyra'));
if (halcyra) {
  halcyra.confidence = 'low';
  halcyra.note = 'Footnote (1): tenant can terminate effective 12/31/2027, so the lease may end two years early.';
}

export const SAMPLE_EXTRACTION: MemoExtraction = {
  fields: {
    propertyName: { value: 'The Calloway Building', quote: 'Property Name: The Calloway Building', confidence: 'high' },
    address: { value: '240 Verrin Street, New York, NY', quote: 'Address: 240 Verrin Street, New York, NY', confidence: 'high' },
    submarket: { value: 'Midtown South, Manhattan', quote: 'Submarket: Midtown South, Manhattan', confidence: 'high' },
    buildingClass: { value: 'Class B office', quote: 'Building Class: Class B office', confidence: 'high' },
    stories: { value: 22, quote: 'Stories: 22', confidence: 'high' },
    yearBuilt: { value: '1928 / 2021', quote: 'Year Built / Renovated: 1928 / 2021', confidence: 'high' },
    askingPrice: { value: 118_000_000, quote: 'Asking Price: $118,000,000', confidence: 'high' },
    rentableSf: { value: 310_000, quote: 'Rentable Area: 310,000 RSF', confidence: 'high' },
    statedNoi: { value: 7_589_750, quote: 'Net Operating Income: $7,589,750', confidence: 'high' },
    grossRent: {
      value: 19_514_750,
      quote: 'Gross Rental Revenue (in-place base rent, annualized): $19,514,750',
      confidence: 'high',
    },
    operatingExpenses: {
      value: 11_925_000,
      quote: 'Total Operating Expenses (incl. real estate taxes): $11,925,000',
      confidence: 'high',
    },
    statedOccupancy: { value: 95, quote: 'Leased: 95.0%', confidence: 'high' },
    rentRollDate: { value: '2026-12-01', quote: 'RENT ROLL (as of December 1, 2026)', confidence: 'high' },
  },
  rentRoll,
};
