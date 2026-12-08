/**
 * Benchmark rates: SOFR from the New York Fed Markets Data API, and the 5- and 10-year par
 * yields from the Treasury's Daily Treasury Par Yield Curve Rates (CSV download).
 */
import type { SourceAdapter } from './adapter.js';
import type { MarketRates } from './types.js';

export const SOFR_URL = 'https://markets.newyorkfed.org/api/rates/secured/sofr/last/1.json';

export function treasuryCsvUrl(year: number): string {
  return (
    `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${year}/all` +
    `?type=daily_treasury_yield_curve&field_tdr_date_value=${year}&page&_format=csv`
  );
}

export function parseSofr(json: unknown): MarketRates['sofr'] {
  const r = (json as { refRates?: { effectiveDate?: string; percentRate?: number; type?: string }[] })?.refRates?.[0];
  if (!r || typeof r.percentRate !== 'number' || !r.effectiveDate) return null;
  return { rate: r.percentRate, date: r.effectiveDate };
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (const ch of line) {
    if (ch === '"') q = !q;
    else if (ch === ',' && !q) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

/** Latest row of the par yield curve CSV: { t5, t10 } with ISO dates. */
export function parseTreasuryCsv(csv: string): { t5: MarketRates['t5']; t10: MarketRates['t10'] } {
  const lines = csv.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return { t5: null, t10: null };
  const head = splitCsvLine(lines[0]);
  const iDate = head.findIndex((h) => /^date$/i.test(h));
  const i5 = head.findIndex((h) => /^5 yr$/i.test(h));
  const i10 = head.findIndex((h) => /^10 yr$/i.test(h));
  let best: { date: string; c: string[] } | null = null;
  for (const line of lines.slice(1)) {
    const c = splitCsvLine(line);
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(c[iDate] ?? '');
    if (!m) continue;
    const date = `${m[3]}-${m[1]}-${m[2]}`;
    if (!best || date > best.date) best = { date, c };
  }
  if (!best) return { t5: null, t10: null };
  const val = (i: number) => {
    const n = i >= 0 ? Number(best!.c[i]) : NaN;
    return Number.isFinite(n) && best!.c[i] !== '' ? { rate: n, date: best!.date } : null;
  };
  return { t5: val(i5), t10: val(i10) };
}

export const ratesAdapter: SourceAdapter<MarketRates, MarketRates> = {
  id: 'rates',
  name: 'Benchmark rates (SOFR, Treasury par yields)',
  publisher: 'Federal Reserve Bank of New York; U.S. Department of the Treasury',
  dataset: 'sofr,daily_treasury_yield_curve',
  url: 'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_yield_curve',
  async check(ctx) {
    return { changed: true, publisherUpdated: null, version: ctx.now().toISOString().slice(0, 13) };
  },
  async fetch(ctx) {
    const sofr = parseSofr(await ctx.http.getJson(SOFR_URL));
    const year = ctx.now().getUTCFullYear();
    let t = parseTreasuryCsv(await ctx.http.getText(treasuryCsvUrl(year)));
    if (!t.t10) t = parseTreasuryCsv(await ctx.http.getText(treasuryCsvUrl(year - 1)));
    return { sofr, t5: t.t5, t10: t.t10 };
  },
  normalize(raw) {
    const dates = [raw.sofr?.date, raw.t5?.date, raw.t10?.date].filter(Boolean).sort();
    return {
      rows: raw.sofr || raw.t5 || raw.t10 ? [raw] : [],
      period: dates.length ? `As of ${dates[dates.length - 1]}` : null,
      thresholds: null,
      note: 'Percent per year, as published. Each rate keeps its own date.',
      skipCountCheck: true,
    };
  },
  validate(rows, ctx) {
    for (const r of rows) {
      for (const k of ['sofr', 't5', 't10'] as const) {
        const v = r[k];
        if (v && (v.rate < -1 || v.rate > 25)) {
          ctx.issue('impossible_rate', k, `${v.rate} on ${v.date}`);
          r[k] = null;
        }
      }
    }
    return rows;
  },
};
