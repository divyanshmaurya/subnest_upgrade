// Deal pipeline: the firm's acquisitions funnel. Each deal stores the few inputs a screen
// needs (price, NOI, size, occupancy); cap rate, price per SF and the stage rollups are
// computed here, never stored.

import { capRate, numField, pricePerSf, strField, type DealMetrics } from './deal.js';
import type { ReturnsAnalysis } from './returns.js';
import type { MemoExtraction } from './types.js';

export const PIPELINE_STAGES = ['Screening', 'Underwriting', 'IC review', 'LOI', 'Closed', 'Passed'] as const;
export type PipelineStage = (typeof PIPELINE_STAGES)[number];

/** Stages that still count toward the open pipeline. */
export const OPEN_STAGES: PipelineStage[] = ['Screening', 'Underwriting', 'IC review', 'LOI'];

export const DEAL_KINDS = ['Acquisition', 'Loan purchase', 'Conversion', 'Refinance'] as const;
export type DealKind = (typeof DEAL_KINDS)[number];

export const dealKind = (d: { kind?: DealKind }): DealKind => d.kind ?? 'Acquisition';

export interface PipelineDeal {
  id: string;
  name: string;
  submarket: string | null;
  assetType: string;
  stage: PipelineStage;
  owner: string;
  price: number | null;
  noi: number | null;
  rsf: number | null;
  occupancy: number | null;
  /** Set when the deal was underwritten in Deal Desk. */
  leveredIrr: number | null;
  holdYears: number | null;
  /** True for the deal backed by the bundled sample memo (it can be opened in Deal Desk). */
  sampleMemo?: boolean;
  /** An offering memo is on file, so the deal can be opened in Deal Desk. */
  hasMemo?: boolean;
  /** Deals saved from Deal Desk carry the memo's name so they can be matched again. */
  source: 'deal-desk' | 'sample' | 'market' | 'public-record';
  /** Acquisition, Loan purchase, Conversion or Refinance. Older deals read as Acquisition. */
  kind?: DealKind;
  /** The building's parcel id (NYC BBL) when the deal is on a building in the public record. */
  bbl?: string;
  /** Gross SF (city record), kept apart from rsf. */
  grossSf?: number | null;
  /** A listing the firm added or imported (workspace data): asking price, date and link. */
  listing?: { askingPrice: number | null; listedOn: string | null; sourceUrl: string | null };
  /** The lender quote chosen in the quote comparison. */
  chosenQuote?: { lender: string; amount: number; rateLabel: string; allInRate: number | null; chosenAt: string };
  /** Outcome note shown in "Seen before". */
  outcome?: string;
  updatedAt: string;
  note?: string;
  /** Deals added from the Market explorer link back to their listing. */
  marketListingId?: string;
  marketId?: string;
  fitScore?: number;
  /** Signal keys that fired when the deal was added. */
  signals?: string[];
}

export interface DealRow extends PipelineDeal {
  capRate: number | null;
  pricePerSf: number | null;
}

export function withMetrics(d: PipelineDeal): DealRow {
  return { ...d, capRate: capRate(d.noi, d.price), pricePerSf: pricePerSf(d.price, d.rsf) };
}

export interface StageSummary {
  stage: PipelineStage;
  count: number;
  volume: number;
  sf: number;
}

export function stageSummary(deals: PipelineDeal[]): StageSummary[] {
  return PIPELINE_STAGES.map((stage) => {
    const hit = deals.filter((d) => d.stage === stage);
    return {
      stage,
      count: hit.length,
      volume: hit.reduce((s, d) => s + (d.price ?? 0), 0),
      sf: hit.reduce((s, d) => s + (d.rsf ?? 0), 0),
    };
  });
}

export interface PipelineTotals {
  openCount: number;
  openVolume: number;
  /** Price-weighted cap rate of open deals with a price and NOI. */
  weightedCap: number | null;
  closedVolume: number;
}

export function pipelineTotals(deals: PipelineDeal[]): PipelineTotals {
  const open = deals.filter((d) => OPEN_STAGES.includes(d.stage));
  const priced = open.filter((d) => d.price && d.noi != null);
  const px = priced.reduce((s, d) => s + d.price!, 0);
  return {
    openCount: open.length,
    openVolume: open.reduce((s, d) => s + (d.price ?? 0), 0),
    weightedCap: px > 0 ? priced.reduce((s, d) => s + d.noi!, 0) / px : null,
    closedVolume: deals.filter((d) => d.stage === 'Closed').reduce((s, d) => s + (d.price ?? 0), 0),
  };
}

export function slug(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
}

/** A pipeline entry from the deal loaded in Deal Desk. */
export function dealFromDesk(
  ex: MemoExtraction,
  m: DealMetrics,
  returns: ReturnsAnalysis | { error: string } | null,
  o: { owner: string; now: string; stage?: PipelineStage; sampleMemo?: boolean },
): PipelineDeal {
  const name = strField(ex.fields.propertyName) ?? 'Untitled deal';
  const r = returns && !('error' in returns) ? returns : null;
  return {
    id: `deal-${slug(name) || 'untitled'}`,
    name,
    submarket: strField(ex.fields.submarket)?.split(',')[0] ?? null,
    assetType: strField(ex.fields.buildingClass) ?? 'Office',
    stage: o.stage ?? 'Underwriting',
    owner: o.owner,
    price: m.price,
    noi: m.noi,
    rsf: numField(ex.fields.rentableSf),
    occupancy: m.occupancy,
    leveredIrr: r?.base.leveredIrr ?? null,
    holdYears: r?.ops.assumptions.holdYears ?? null,
    sampleMemo: o.sampleMemo,
    hasMemo: true,
    source: 'deal-desk',
    updatedAt: o.now,
  };
}

/** Insert or replace by id, keeping the stage, note and labels a person already chose. */
export function upsertDeal(deals: PipelineDeal[], next: PipelineDeal): PipelineDeal[] {
  const i = deals.findIndex((d) => d.id === next.id);
  if (i < 0) return [next, ...deals];
  const out = deals.slice();
  out[i] = { ...next, stage: deals[i].stage, note: deals[i].note, assetType: deals[i].assetType, submarket: deals[i].submarket ?? next.submarket };
  return out;
}

/** Deal memory: has the workspace seen this building before, at any stage (Passed included)? */
export function seenBefore(deals: PipelineDeal[], key: { bbl?: string | null; address?: string | null }, normalize: (s: string) => string = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()): PipelineDeal[] {
  const addr = key.address ? normalize(key.address) : null;
  return deals
    .filter((d) => (key.bbl && d.bbl === key.bbl) || (addr && addr.length > 4 && normalize(d.name).includes(addr)))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
