// Currency and area formatting for any market, and the optional normalization to USD and
// square feet for side-by-side comparison (sample FX rate, labeled as such in the UI).

import { SAMPLE_FX_TO_USD, SF_PER_SQM } from './marketConfig.js';
import type { AreaUnit, Currency } from './marketTypes.js';

export interface UnitView {
  currency: Currency;
  areaUnit: AreaUnit;
  /** Multiply a local money amount by this to get the displayed amount. */
  moneyFactor: number;
  /** Multiply a local area by this to get the displayed area. */
  areaFactor: number;
  normalized: boolean;
}

export function unitView(local: { currency: Currency; areaUnit: AreaUnit }, normalize: boolean): UnitView {
  if (!normalize || (local.currency === 'USD' && local.areaUnit === 'sf')) {
    return { currency: local.currency, areaUnit: local.areaUnit, moneyFactor: 1, areaFactor: 1, normalized: false };
  }
  return {
    currency: 'USD',
    areaUnit: 'sf',
    moneyFactor: SAMPLE_FX_TO_USD[local.currency] ?? 1,
    areaFactor: local.areaUnit === 'sqm' ? SF_PER_SQM : 1,
    normalized: true,
  };
}

const SYMBOL: Record<Currency, string> = { USD: '$', GBP: '£' };
export const AREA_LABEL: Record<AreaUnit, string> = { sf: 'SF', sqm: 'sq m' };

function fixed(n: number, d: number): string {
  return n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
}

export function money(n: number | null | undefined, v: UnitView): string {
  if (n == null || !Number.isFinite(n)) return '—';
  return `${n < 0 ? '-' : ''}${SYMBOL[v.currency]}${fixed(Math.abs(n * v.moneyFactor), 0)}`;
}

/** $118.0M, £7.59M, $950K */
export function moneyShort(n: number | null | undefined, v: UnitView): string {
  if (n == null || !Number.isFinite(n)) return '—';
  const a = Math.abs(n * v.moneyFactor);
  const s = `${n < 0 ? '-' : ''}${SYMBOL[v.currency]}`;
  if (a >= 1e9) return `${s}${fixed(a / 1e9, 2)}B`;
  if (a >= 1e6) return `${s}${fixed(a / 1e6, a >= 1e8 ? 1 : 2)}M`;
  if (a >= 1e3) return `${s}${fixed(a / 1e3, 0)}K`;
  return `${s}${fixed(a, 0)}`;
}

/** Price or rent per area unit: $642/SF, £4,781/sq m */
export function perArea(n: number | null | undefined, v: UnitView, digits = 0): string {
  if (n == null || !Number.isFinite(n)) return '—';
  return `${SYMBOL[v.currency]}${fixed((n * v.moneyFactor) / v.areaFactor, digits)}/${AREA_LABEL[v.areaUnit]}`;
}

export function area(n: number | null | undefined, v: UnitView): string {
  if (n == null || !Number.isFinite(n)) return '—';
  return `${fixed(n * v.areaFactor, 0)} ${AREA_LABEL[v.areaUnit]}`;
}
