// Fictional sample pipeline for the demo workspace. Only inputs are stored; cap rate and
// price per SF are computed in shared/pipeline.ts.
import type { PipelineDeal } from '../../shared/pipeline';
import { numField, occupancyFromRentRoll, strField } from '../../shared/deal';
import { SAMPLE_EXTRACTION } from './sampleExtraction';

const f = SAMPLE_EXTRACTION.fields;
const at = '2026-12-01T14:00:00.000Z';

export const SAMPLE_DEAL_ID = 'deal-the-calloway-building';

export const SAMPLE_PIPELINE: PipelineDeal[] = [
  {
    id: SAMPLE_DEAL_ID,
    name: strField(f.propertyName) ?? 'The Calloway Building',
    submarket: strField(f.submarket),
    assetType: `Office · ${strField(f.buildingClass) ?? ''}`.replace(/ · $/, ''),
    stage: 'Underwriting',
    owner: 'Avery Chen',
    price: numField(f.askingPrice),
    noi: numField(f.statedNoi),
    rsf: numField(f.rentableSf),
    occupancy: occupancyFromRentRoll(SAMPLE_EXTRACTION.rentRoll),
    leveredIrr: null,
    holdYears: null,
    sampleMemo: true,
    source: 'sample',
    updatedAt: at,
    note: 'Offering memo received. Open in Deal Desk to underwrite.',
  },
  { id: 'deal-pellridge-commons', name: 'Pellridge Commons', submarket: 'Long Island City', assetType: 'Industrial · flex', stage: 'Screening', owner: 'Avery Chen', price: 48_500_000, noi: 2_910_000, rsf: 212_000, occupancy: 0.97, leveredIrr: null, holdYears: null, source: 'sample', updatedAt: '2026-11-30T16:20:00.000Z' },
  { id: 'deal-14-ostler-street', name: '14 Ostler Street', submarket: 'Tribeca', assetType: 'Office · Class B', stage: 'Screening', owner: 'Morgan Ellis', price: 62_000_000, noi: 3_410_000, rsf: 118_000, occupancy: 0.88, leveredIrr: null, holdYears: null, source: 'sample', updatedAt: '2026-11-28T19:05:00.000Z' },
  { id: 'deal-marlowe-yard', name: 'Marlowe Yard', submarket: 'Brooklyn Navy Yard', assetType: 'Life science', stage: 'IC review', owner: 'Avery Chen', price: 131_000_000, noi: 7_205_000, rsf: 186_000, occupancy: 0.91, leveredIrr: null, holdYears: null, source: 'sample', updatedAt: '2026-11-26T15:45:00.000Z' },
  { id: 'deal-the-ashgrove', name: 'The Ashgrove', submarket: 'Midtown East', assetType: 'Office · Class A', stage: 'LOI', owner: 'Morgan Ellis', price: 214_000_000, noi: 12_412_000, rsf: 402_000, occupancy: 0.93, leveredIrr: null, holdYears: null, source: 'sample', updatedAt: '2026-11-21T21:10:00.000Z' },
  { id: 'deal-halden-works', name: 'Halden Works', submarket: 'Gowanus', assetType: 'Flex · creative', stage: 'Closed', owner: 'Morgan Ellis', price: 39_750_000, noi: 2_425_000, rsf: 96_000, occupancy: 1, leveredIrr: null, holdYears: null, source: 'sample', updatedAt: '2026-10-30T17:00:00.000Z' },
  { id: 'deal-kettering-place', name: 'Kettering Place', submarket: 'Jersey City', assetType: 'Office · Class A', stage: 'Passed', owner: 'Avery Chen', price: 88_000_000, noi: 5_720_000, rsf: 260_000, occupancy: 0.78, leveredIrr: null, holdYears: null, source: 'sample', updatedAt: '2026-11-12T18:30:00.000Z', note: 'Passed: heavy near-term rollover.' },
];
