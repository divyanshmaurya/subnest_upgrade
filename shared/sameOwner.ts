/**
 * Other buildings with the same owner of record: loaded buildings whose PLUTO owner name, or the
 * grantee on their latest recorded deed, matches the subject's after normalization (case,
 * punctuation, L.L.C./LLC, INCORPORATED/INC and the like). A name match only: different entities
 * can share a name, and one owner can use many entities.
 */
import type { Building, RecordedDocument } from './records/types.js';

export const SAME_OWNER_LABEL = 'Matched by recorded name only. Different entities can share a name, and one owner can use many entities.';

const PLACEHOLDER = /^(UNAVAILABLE|NOT AVAILABLE|UNKNOWN|NONE|NA|N A|OWNER|(UNAVAILABLE|UNKNOWN) OWNER|OWNER (UNAVAILABLE|UNKNOWN)|(OWNER )?NAME NOT ON FILE|NOT ON FILE)$/;

/** "125 Park Owner, L.L.C." → "125 PARK OWNER LLC". Null for blanks and placeholders. */
export function normalizeOwnerName(name: string | null | undefined): string | null {
  if (!name) return null;
  let n = ` ${name.toUpperCase().replace(/&/g, ' AND ')} `;
  n = n.replace(/\bL\s*\.?\s*L\s*\.?\s*C\b\.?/g, ' LLC ').replace(/\bL\s*\.?\s*P\b\.?/g, ' LP ');
  n = n.replace(/[^A-Z0-9 ]+/g, ' ');
  n = n
    .replace(/\bLIMITED LIABILITY COMPANY\b/g, 'LLC')
    .replace(/\bLIMITED PARTNERSHIP\b/g, 'LP')
    .replace(/\bINCORPORATED\b/g, 'INC')
    .replace(/\bCORPORATION\b/g, 'CORP')
    .replace(/\bCOMPANY\b/g, 'CO')
    .replace(/\bTHE\b/g, ' ');
  n = n.replace(/\s+/g, ' ').trim();
  if (n.length < 3 || PLACEHOLDER.test(n)) return null;
  return n;
}

const docDay = (d: RecordedDocument) => d.recordedOn ?? d.documentDate ?? '';

/** Latest deed on the lot, and its grantees (the second party). */
export function latestDeedGrantees(docs: RecordedDocument[] | undefined): string[] {
  const deeds = (docs ?? []).filter((d) => d.docClass === 'deed').sort((a, b) => docDay(b).localeCompare(docDay(a)));
  return deeds[0]?.party2 ?? [];
}

export interface SameOwnerRow {
  building: Building;
  /** Which recorded name matched. */
  matchedOn: 'owner of record' | 'deed grantee';
  name: string;
  latestMortgage: { date: string | null; amount: number | null; id: string } | null;
}

export function sameOwnerBuildings(subject: Building, buildings: Building[], docsByBbl: Map<string, RecordedDocument[]>, max = 25): SameOwnerRow[] {
  const names = new Set([subject.owner, ...latestDeedGrantees(docsByBbl.get(subject.bbl))].map(normalizeOwnerName).filter((n): n is string => !!n));
  if (!names.size) return [];
  const out: SameOwnerRow[] = [];
  for (const b of buildings) {
    if (b.bbl === subject.bbl) continue;
    const owner = normalizeOwnerName(b.owner);
    let matchedOn: SameOwnerRow['matchedOn'] | null = owner && names.has(owner) ? 'owner of record' : null;
    let name = owner ?? '';
    if (!matchedOn) {
      const g = latestDeedGrantees(docsByBbl.get(b.bbl)).map(normalizeOwnerName).find((x) => x && names.has(x));
      if (g) {
        matchedOn = 'deed grantee';
        name = g;
      }
    }
    if (!matchedOn) continue;
    const m = (docsByBbl.get(b.bbl) ?? []).filter((d) => d.docClass === 'mortgage').sort((a, c) => docDay(c).localeCompare(docDay(a)))[0];
    out.push({ building: b, matchedOn, name, latestMortgage: m ? { date: m.recordedOn ?? m.documentDate, amount: m.amount, id: m.id } : null });
  }
  return out.sort((a, c) => (c.building.grossSf ?? 0) - (a.building.grossSf ?? 0)).slice(0, max);
}
