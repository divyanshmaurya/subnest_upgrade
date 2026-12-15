/**
 * Recent sellers: companies that sold a building in the last 180 days, with the 1031 exchange
 * clock that would apply if they were exchanging (45 days to name a replacement, 180 days to
 * close, counted from the sale). The record shows a sale; it does not show whether the seller is
 * exchanging. Sales by people are counted but never listed.
 */
import { docDate } from './appraisal.js';
import { isEntityName } from './entityName.js';
import { normalizeOwnerName } from './sameOwner.js';
import type { OwnerResolution } from './ownerGroups.js';
import type { Building, RecordedDocument } from './records/types.js';

export const EXCHANGE_IDENTIFY_DAYS = 45;
export const EXCHANGE_CLOSE_DAYS = 180;
const DAY = 86_400_000;

export interface RecentSale {
  ref: string;
  bbls: string[];
  addresses: string[];
  /** The sale date (the deed's date), from which the exchange clock runs. */
  date: string;
  recordedOn: string | null;
  amount: number | null;
  sellers: string[];
  buyers: string[];
  daysSince: number;
  identifyBy: string;
  closeBy: string;
  /** Negative once the deadline has passed. */
  daysToIdentify: number;
  daysToClose: number;
  /** The seller's owner group, when it still owns buildings. */
  seller: { id: string; name: string; buildings: number; sf: number } | null;
}

const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

export function recentSellers(documents: RecordedDocument[], byBbl: Map<string, Building>, owners: Pick<OwnerResolution, 'byCompany' | 'byId'>, now: string, windowDays = EXCHANGE_CLOSE_DAYS): { rows: RecentSale[]; byPeople: number } {
  const today = now.slice(0, 10);
  const deeds = new Map<string, RecordedDocument[]>();
  for (const d of documents) if (d.docClass === 'deed') deeds.set(d.id, [...(deeds.get(d.id) ?? []), d]);
  const rows: RecentSale[] = [];
  let byPeople = 0;
  for (const [id, ds] of deeds) {
    const d = ds[0];
    const date = docDate(d);
    if (!date || date > today) continue;
    const daysSince = Math.round((Date.parse(today) - Date.parse(date)) / DAY);
    if (daysSince > windowDays) continue;
    const sellers = d.party1.filter((p) => isEntityName(p));
    if (!sellers.length) {
      if (d.party1.length) byPeople++;
      continue;
    }
    const bbls = [...new Set(ds.map((x) => x.bbl))];
    const gid = sellers.map((s) => owners.byCompany.get(normalizeOwnerName(s) ?? '')).find(Boolean);
    const g = gid ? owners.byId.get(gid) : undefined;
    // Its buildings other than the one just sold.
    const left = g ? g.bbls.filter((b) => !bbls.includes(b)) : [];
    rows.push({
      ref: id,
      bbls,
      addresses: bbls.map((b) => byBbl.get(b)?.address ?? b),
      date,
      recordedOn: d.recordedOn,
      amount: d.amount,
      sellers,
      buyers: d.party2.filter((p) => isEntityName(p)),
      daysSince,
      identifyBy: addDays(date, EXCHANGE_IDENTIFY_DAYS),
      closeBy: addDays(date, EXCHANGE_CLOSE_DAYS),
      daysToIdentify: EXCHANGE_IDENTIFY_DAYS - daysSince,
      daysToClose: EXCHANGE_CLOSE_DAYS - daysSince,
      seller: g && left.length ? { id: g.id, name: g.name, buildings: left.length, sf: left.reduce((s, b) => s + (byBbl.get(b)?.grossSf ?? 0), 0) } : null,
    });
  }
  rows.sort((x, y) => x.daysSince - y.daysSince || (y.amount ?? 0) - (x.amount ?? 0) || x.ref.localeCompare(y.ref));
  return { rows, byPeople };
}
