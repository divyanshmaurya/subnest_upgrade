// The synthetic deals that can be underwritten end to end in the demo (besides The Calloway
// Building). Generated deterministically by shared/synthetic.ts; see that file for how.
import { buildSyntheticDeal, type SyntheticDeal, type SyntheticSpec } from '../../shared/synthetic';

const OFFICE = ['Partners LLP', 'Analytics Inc.', 'Design Group', 'Advisors LLC', 'Media Co.', 'Engineering PC', 'Learning Inc.', 'Consulting LLC', 'Capital LP', 'Software Inc.'];
const LAB = ['Biosciences Inc.', 'Therapeutics Inc.', 'Genomics LLC', 'Diagnostics Inc.', 'Labs Inc.', 'Medical Devices Corp.'];

export const SYNTHETIC_SPECS: SyntheticSpec[] = [
  {
    id: 'deal-marlowe-yard',
    name: 'Marlowe Yard',
    address: '88 Fennick Basin Road, Brooklyn, NY',
    submarket: 'Brooklyn Navy Yard, Brooklyn',
    buildingClass: 'Life science conversion',
    yearBuilt: '1941 / 2023',
    stories: 9,
    floorPlate: 21_000,
    baseRent: 74,
    floorStep: 1.5,
    vacancy: 0.1,
    opexPsf: 31,
    askCap: 0.0575,
    seed: 41,
    broker: 'Harlan Stroud Capital Markets',
    seller: 'Marlowe Basin Holdings LLC',
    tenantKinds: LAB,
    highlights: [
      'Converted in 2023 with 15-foot ceilings, 150 lb/SF floor loads and lab-ready risers.',
      'Tenants are early and growth-stage life science companies.',
      'All figures reconcile to the rent roll.',
    ],
    location: 'The Property sits on the waterfront industrial campus, with ferry service and a growing cluster of lab and advanced-manufacturing users.',
  },
  {
    id: 'deal-14-ostler-street',
    name: '14 Ostler Street',
    address: '14 Ostler Street, New York, NY',
    submarket: 'Tribeca, Manhattan',
    buildingClass: 'Class B office',
    yearBuilt: '1910 / 2016',
    stories: 12,
    floorPlate: 9_500,
    retail: [3_200],
    retailRent: 165,
    baseRent: 62,
    floorStep: 1,
    vacancy: 0.12,
    opexPsf: 27,
    askCap: 0.055,
    seed: 1407,
    broker: 'Penrose Kell Advisors',
    seller: 'Ostler Fourteen Owner LLC',
    tenantKinds: OFFICE,
    highlights: ['Boutique loft building on a cobblestone block.', 'Ground-floor retail with long-term lease.', 'Several floors roll in the next three years.'],
    location: 'The Property is on a quiet Tribeca side street, two blocks from the subway and close to restaurants and galleries.',
    quirks: { noiDelta: 185_000, footnote: { suiteIndex: 3, text: 'Tenant has a one-time option to terminate effective 06/30/2028 with nine months of notice.' } },
  },
  {
    id: 'deal-the-ashgrove',
    name: 'The Ashgrove',
    address: '601 Ashgrove Place, New York, NY',
    submarket: 'Midtown East, Manhattan',
    buildingClass: 'Class A office',
    yearBuilt: '1989 / 2022',
    stories: 28,
    floorPlate: 14_000,
    retail: [4_800, 3_600],
    retailRent: 190,
    baseRent: 78,
    floorStep: 1.25,
    vacancy: 0.07,
    opexPsf: 33,
    askCap: 0.0575,
    seed: 6011,
    broker: 'Calder Moss & Company',
    seller: 'Ashgrove Place Venture LP',
    tenantKinds: OFFICE,
    highlights: ['Repositioned lobby and amenity floor completed in 2022.', 'Financial and professional services tenant base.', 'Stated gross rent includes a lease signed but not yet commenced.'],
    location: 'The Property is steps from Grand Central-area transit, in the core of the Midtown East office market.',
    quirks: { grossDelta: 900_000, occupancyPts: 2.5 },
  },
];

export const SYNTHETIC_DEALS: SyntheticDeal[] = SYNTHETIC_SPECS.map(buildSyntheticDeal);

export function syntheticDeal(id: string): SyntheticDeal | undefined {
  return SYNTHETIC_DEALS.find((d) => d.spec.id === id);
}

/** Recognize a synthetic memo (pasted or read from a PDF). */
export function findSyntheticMemo(text: string): SyntheticDeal | undefined {
  const t = text.toLowerCase();
  return SYNTHETIC_DEALS.find((d) => t.includes(d.spec.name.toLowerCase()) && t.includes(d.spec.address.toLowerCase().split(',')[0]) && t.includes(d.spec.broker.toLowerCase()));
}
