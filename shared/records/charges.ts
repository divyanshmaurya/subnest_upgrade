/**
 * DOF Property Charges Balance `scjx-j6np`: snapshot lots with $50,000 or more past due — the
 * sum of `sum_bal` over periods whose `due_date` is before the extract date. The dataset holds
 * tens of millions of rows across several quarterly extracts, so this is ONE grouped query
 * (by lot and extract date); each lot keeps its latest extract, and only lots whose latest
 * extract is the dataset's newest count. If the query times out the source is "not loaded".
 */
import { parseBbl } from '../addressMatch.js';
import { bblSet, cityCheck, isoDate, num, type SourceAdapter } from './adapter.js';
import type { PropertyCharge } from './types.js';

export const CHARGES_DATASET = 'scjx-j6np';
export const CHARGES_MIN = 50_000;
const TIMEOUT_NOTE =
  'The one grouped query over this very large dataset timed out; charges are fetched per building on the live profile and left out of Targets until a later run succeeds';

export interface ChargeGroup {
  parid: string;
  extractdt: string;
  bal: string;
  plan?: string;
}

export function normalizeCharges(groups: ChargeGroup[], snapshot: Set<string>): { rows: PropertyCharge[]; extract: string | null } {
  const newest = groups.reduce<string | null>((m, g) => (!m || g.extractdt > m ? g.extractdt : m), null);
  const latest = new Map<string, ChargeGroup>();
  for (const g of groups) {
    const bbl = parseBbl((g.parid ?? '').slice(0, 10))?.bbl;
    if (!bbl) continue;
    const prev = latest.get(bbl);
    if (!prev || g.extractdt > prev.extractdt) latest.set(bbl, { ...g, parid: bbl });
  }
  const rows: PropertyCharge[] = [];
  for (const [bbl, g] of latest) {
    const pastDue = num(g.bal);
    if (!snapshot.has(bbl) || pastDue == null || pastDue < CHARGES_MIN || g.extractdt !== newest) continue;
    rows.push({ bbl, pastDue: Math.round(pastDue * 100) / 100, extractDate: isoDate(g.extractdt), paymentPlan: /^y/i.test(g.plan ?? '') });
  }
  return { rows: rows.sort((a, b) => b.pastDue - a.pastDue), extract: newest ? isoDate(newest) : null };
}

export const chargesAdapter: SourceAdapter<PropertyCharge, { groups: ChargeGroup[] }> = {
  id: 'charges',
  name: 'Property charges past due',
  publisher: 'NYC Department of Finance',
  dataset: CHARGES_DATASET,
  url: `https://data.cityofnewyork.us/d/${CHARGES_DATASET}`,
  async check(ctx) {
    const c = await cityCheck(ctx, CHARGES_DATASET, true);
    if (c.changed && ctx.cursor?.timedOutVersion === c.version && !(ctx.previous?.rows ?? 0)) {
      return { ...c, changed: false, skip: { state: 'not_loaded', note: TIMEOUT_NOTE } };
    }
    return c;
  },
  async fetch(ctx, check) {
    const groups = await ctx.socrata
      .query<ChargeGroup>(
      CHARGES_DATASET,
      {
        select: 'parid, extractdt, sum(sum_bal) as bal, max(act_install) as plan',
        where: `starts_with(parid, '${ctx.borough.number}') AND due_date < extractdt AND sum_bal > 0`,
        group: 'parid, extractdt',
        having: `sum(sum_bal) >= ${CHARGES_MIN}`,
        limit: 200_000,
      },
      { version: check.version, timeoutMs: 170_000, attempts: 6, retryTimeouts: false },
      )
      .catch((err: Error) => {
        const timedOut = err.name === 'AbortError' || /abort/i.test(err.message);
        if (!timedOut) throw err;
        // Remember the timeout so the hourly job doesn't retry until the publisher updates.
        throw Object.assign(new Error(TIMEOUT_NOTE), { cursor: { timedOutVersion: check.version } });
      });
    return { groups };
  },
  async normalize(raw, ctx) {
    const { rows, extract } = normalizeCharges(raw.groups, bblSet(await ctx.buildings()));
    return {
      rows,
      period: extract ? `Extract of ${extract}` : null,
      thresholds: `past due (due_date before the extract date) >= $${CHARGES_MIN.toLocaleString('en-US')}; latest extract; lots in the building snapshot`,
      note: 'Balance still due to the city as of the extract; a lot with an active payment plan is marked.',
    };
  },
  validate: (rows) => rows,
};
