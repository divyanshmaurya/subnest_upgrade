import type { Building, RecordedDocument } from '../../shared/records/types';
import { fmtInt } from '../../shared/format';

export const unknown = 'Unknown';

export const DATASET_URL = (id: string) => `https://data.cityofnewyork.us/d/${id}`;

export function bblText(bbl: string): string {
  return `${bbl.slice(0, 1)}-${String(Number(bbl.slice(1, 6)))}-${String(Number(bbl.slice(6)))}`;
}

export function gsf(n: number | null | undefined): string {
  return n == null || n <= 0 ? unknown : `${fmtInt(Math.round(n))} SF`;
}

const CLASS_TEXT: Record<string, string> = {
  office: 'Office',
  retail: 'Retail',
  mixed_use: 'Mixed use',
  hotel: 'Hotel',
  multifamily: 'Multifamily',
  industrial: 'Industrial',
  other: 'Other',
};

export function ASSET_TEXT(b: Pick<Building, 'assetClass' | 'subtype'>): string {
  return `${CLASS_TEXT[b.assetClass] ?? b.assetClass}${b.subtype ? ` (${b.subtype})` : ''}`;
}

export function docClassText(d: Pick<RecordedDocument, 'docClass'>): string {
  switch (d.docClass) {
    case 'deed':
      return 'Deed (sale)';
    case 'mortgage':
      return 'Mortgage';
    case 'assignment':
      return 'Mortgage assignment (often part of a refinancing, sometimes a loan sale)';
    case 'satisfaction':
      return 'Satisfaction of mortgage';
    default:
      return 'Document';
  }
}

export function yearsSince(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return unknown;
  const y = (now.getTime() - new Date(iso).getTime()) / (365.25 * 86_400_000);
  return y.toFixed(1);
}

export const CLASS_COLORS: Record<string, string> = {
  office: '#1f5fa8',
  retail: '#c8364d',
  mixed_use: '#7d4fc9',
  hotel: '#d18e12',
  multifamily: '#1f8a7d',
  industrial: '#5c5c5c',
  other: '#8a8378',
};
