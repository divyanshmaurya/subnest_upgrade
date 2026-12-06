// Calendar-date helpers. Dates are ISO strings (YYYY-MM-DD) treated as UTC midnight,
// so results never depend on the viewer's timezone.

const DAY_MS = 86_400_000;
const YEAR_DAYS = 365.25;

export function isIsoDate(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
}

export function toUtcMs(iso: string): number {
  return Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
}

export function fromUtcMs(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Fractional years from a to b (negative if b is before a). */
export function yearsBetween(aIso: string, bIso: string): number {
  return (toUtcMs(bIso) - toUtcMs(aIso)) / DAY_MS / YEAR_DAYS;
}

export function daysBetween(aIso: string, bIso: string): number {
  return Math.round((toUtcMs(bIso) - toUtcMs(aIso)) / DAY_MS);
}

/** Add calendar months, clamping to the end of the month (Jan 31 + 1 = Feb 28/29). */
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = total % 12;
  const lastDay = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return fromUtcMs(Date.UTC(ny, nm, Math.min(d, lastDay)));
}

export function addDays(iso: string, days: number): string {
  return fromUtcMs(toUtcMs(iso) + days * DAY_MS);
}

export function yearOf(iso: string): number {
  return Number(iso.slice(0, 4));
}

/** Today's date in New York as YYYY-MM-DD. */
export function todayInNewYork(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  return parts; // en-CA formats as YYYY-MM-DD
}
