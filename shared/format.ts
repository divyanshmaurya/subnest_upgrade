// Number and date formatting shared by the UI, the memo template and the AI tools,
// so the same value always prints the same way everywhere.

const DASH = '—';

function fixed(n: number, digits: number): string {
  return n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function fmtMoney(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return DASH;
  const sign = n < 0 ? '-' : '';
  return `${sign}$${fixed(Math.abs(n), 0)}`;
}

/** $118.0M, $7.59M, $950K */
export function fmtMoneyShort(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return DASH;
  const sign = n < 0 ? '-' : '';
  const a = Math.abs(n);
  if (a >= 1e9) return `${sign}$${fixed(a / 1e9, 2)}B`;
  if (a >= 1e6) return `${sign}$${fixed(a / 1e6, a >= 1e8 ? 1 : 2)}M`;
  if (a >= 1e3) return `${sign}$${fixed(a / 1e3, 0)}K`;
  return `${sign}$${fixed(a, 0)}`;
}

/** $/SF with cents: $380.65 */
export function fmtPsf(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return DASH;
  return `$${fixed(n, 2)}`;
}

/** Ratio 0..1 to percent: 0.0643 -> 6.43% */
export function fmtPct(ratio: number | null | undefined, digits = 2): string {
  if (ratio == null || !Number.isFinite(ratio)) return DASH;
  return `${fixed(ratio * 100, digits)}%`;
}

/** Percent number already in 0..100 terms: 95 -> 95.0% */
export function fmtPctPoints(points: number | null | undefined, digits = 1): string {
  if (points == null || !Number.isFinite(points)) return DASH;
  return `${fixed(points, digits)}%`;
}

export function fmtSf(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return DASH;
  return `${fixed(n, 0)} SF`;
}

export function fmtInt(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return DASH;
  return fixed(n, 0);
}

export function fmtYears(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return DASH;
  return `${fixed(n, 2)} yrs`;
}

export function fmtRatio(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return DASH;
  return `${fixed(n, 2)}x`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 2027-08-31 -> Aug 31, 2027 (no timezone shifts: parsed as a calendar date). */
export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return DASH;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}`;
}

/** 2027-08-31 -> Aug 2027 */
export function fmtMonthYear(iso: string | null | undefined): string {
  if (!iso) return DASH;
  const m = /^(\d{4})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

/** "1 lease", "5 leases" (regular plurals only). */
export function plural(n: number, word: string): string {
  return `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;
}
