// Synthetic pipeline for the demo workspace. Deals with a memo (The Calloway Building and the
// generated ones) take their price, NOI, size and occupancy from that memo; the rest are
// screening-stage entries with inputs only. Cap rate and price per SF are computed in
// shared/pipeline.ts, never stored.
import type { PipelineDeal, PipelineStage } from '../../shared/pipeline';
import { numField, occupancyFromRentRoll, strField } from '../../shared/deal';
import type { MemoExtraction } from '../../shared/types';
import { SAMPLE_EXTRACTION } from './sampleExtraction';
import { SYNTHETIC_DEALS } from './syntheticDeals';

export const SAMPLE_DEAL_ID = 'deal-the-calloway-building';

function fromMemo(id: string, ex: MemoExtraction, o: { stage: PipelineStage; owner: string; updatedAt: string; assetType: string; note?: string; sampleMemo?: boolean }): PipelineDeal {
  const f = ex.fields;
  return {
    id,
    name: strField(f.propertyName) ?? id,
    submarket: strField(f.submarket)?.split(',')[0] ?? null,
    assetType: o.assetType,
    stage: o.stage,
    owner: o.owner,
    price: numField(f.askingPrice),
    noi: numField(f.statedNoi),
    rsf: numField(f.rentableSf),
    occupancy: occupancyFromRentRoll(ex.rentRoll),
    leveredIrr: null,
    holdYears: null,
    sampleMemo: o.sampleMemo,
    hasMemo: true,
    source: 'sample',
    updatedAt: o.updatedAt,
    note: o.note,
  };
}

const syn = (id: string) => SYNTHETIC_DEALS.find((d) => d.spec.id === id)!.extraction;

type Lite = [id: string, name: string, submarket: string, assetType: string, stage: PipelineStage, owner: string, price: number, noi: number, rsf: number, occ: number, updatedAt: string, note?: string];

const LITE: Lite[] = [
  ['deal-pellridge-commons', 'Pellridge Commons', 'Long Island City', 'Industrial · flex', 'Screening', 'Avery Chen', 48_500_000, 2_910_000, 212_000, 0.97, '2026-11-30T16:20:00.000Z'],
  ['deal-tolliver-exchange', 'Tolliver Exchange', 'Downtown Brooklyn', 'Office · Class A', 'Screening', 'Riley Okafor', 156_000_000, 9_048_000, 341_000, 0.86, '2026-12-03T14:10:00.000Z', 'Teaser only. Waiting on the rent roll.'],
  ['deal-greywick-row', 'Greywick Row', 'Hoboken', 'Mixed use · retail and office', 'Screening', 'Riley Okafor', 33_400_000, 2_104_000, 71_500, 0.94, '2026-12-02T20:45:00.000Z'],
  ['deal-sable-point-logistics', 'Sable Point Logistics', 'Secaucus', 'Industrial · last mile', 'Screening', 'Avery Chen', 71_250_000, 3_812_000, 288_000, 1, '2026-11-25T13:00:00.000Z'],
  ['deal-quayside-lofts', 'Quayside Lofts', 'Dumbo', 'Office · creative loft', 'Underwriting', 'Riley Okafor', 94_000_000, 5_311_000, 162_000, 0.9, '2026-11-29T17:35:00.000Z', 'Memo with outside counsel; rent roll expected Friday.'],
  ['deal-harbor-ninety', 'Harbor Ninety', 'Stamford', 'Office · Class A', 'LOI', 'Morgan Ellis', 128_500_000, 8_995_000, 412_000, 0.82, '2026-11-18T22:15:00.000Z', 'LOI at $124.0M sent 11/18. Seller countered.'],
  ['deal-halden-works', 'Halden Works', 'Gowanus', 'Flex · creative', 'Closed', 'Morgan Ellis', 39_750_000, 2_425_000, 96_000, 1, '2026-10-30T17:00:00.000Z'],
  ['deal-westbourne-annex', 'Westbourne Annex', 'Long Island City', 'Life science', 'Closed', 'Avery Chen', 58_000_000, 3_538_000, 104_000, 0.96, '2026-09-12T16:00:00.000Z'],
  ['deal-kettering-place', 'Kettering Place', 'Jersey City', 'Office · Class A', 'Passed', 'Avery Chen', 88_000_000, 5_720_000, 260_000, 0.78, '2026-11-12T18:30:00.000Z', 'Passed: 31% of rent rolls within 24 months.'],
  ['deal-corbin-square', 'Corbin Square', 'Midtown West', 'Office · Class B', 'Passed', 'Morgan Ellis', 141_000_000, 7_473_000, 398_000, 0.8, '2026-10-21T15:50:00.000Z', 'Passed: pricing at a 5.3% cap with heavy capital needs.'],
];

export const SAMPLE_PIPELINE: PipelineDeal[] = [
  fromMemo(SAMPLE_DEAL_ID, SAMPLE_EXTRACTION, {
    stage: 'Underwriting',
    owner: 'Avery Chen',
    updatedAt: '2026-12-01T14:00:00.000Z',
    assetType: 'Office · Class B',
    note: 'Offering memo received. Open in Deal Desk to underwrite.',
    sampleMemo: true,
  }),
  fromMemo('deal-marlowe-yard', syn('deal-marlowe-yard'), { stage: 'IC review', owner: 'Avery Chen', updatedAt: '2026-11-26T15:45:00.000Z', assetType: 'Life science' }),
  fromMemo('deal-14-ostler-street', syn('deal-14-ostler-street'), { stage: 'Screening', owner: 'Riley Okafor', updatedAt: '2026-11-28T19:05:00.000Z', assetType: 'Office · Class B' }),
  fromMemo('deal-the-ashgrove', syn('deal-the-ashgrove'), { stage: 'LOI', owner: 'Morgan Ellis', updatedAt: '2026-11-21T21:10:00.000Z', assetType: 'Office · Class A' }),
  ...LITE.map(([id, name, submarket, assetType, stage, owner, price, noi, rsf, occupancy, updatedAt, note]): PipelineDeal => ({
    id, name, submarket, assetType, stage, owner, price, noi, rsf, occupancy, updatedAt, note,
    leveredIrr: null, holdYears: null, source: 'sample',
  })),
];
