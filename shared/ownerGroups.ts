/**
 * Owner resolution ("parent codes"): which buildings belong to the same owner.
 *
 * A building's owner is the grantee on its latest recorded deed, else the owner of record in the
 * city's property file. Only companies are grouped; a building owned by a person has no owner
 * group and no name is shown. Companies join one group when:
 *   - their names are the same after normalizing (LLC / L.L.C., INC / INCORPORATED, punctuation);
 *   - they gave the same mailing address on a recorded deed or mortgage (compared by fingerprint,
 *     never shown). An address shared by more than 12 companies is treated as a registered agent
 *     or law firm and links nothing;
 *   - a user linked them by hand.
 * A user can also mark a company as separate: then it joins nothing automatically.
 */
import { docDate } from './appraisal.js';
import { isEntityName } from './entityName.js';
import { hash53 } from './hash.js';
import { normalizeOwnerName } from './sameOwner.js';
import type { Building, RecordedDocument } from './records/types.js';

export const MAX_COMPANIES_PER_ADDRESS = 12;

/** A user's decision about owner links, saved for the workspace. */
export interface OwnerLink {
  id: string;
  /** merge: a and b are the same owner. separate: a joins nothing automatically. */
  kind: 'merge' | 'separate';
  /** Normalized company names. */
  a: string;
  b: string | null;
  note: string;
  by: string;
  at: string;
}

export type LinkVia = 'address' | 'user';

export interface OwnerOf {
  /** Normalized company names. */
  names: string[];
  /** As recorded, same order. */
  display: string[];
  via: 'deed grantee' | 'owner of record';
  /** Date of the deed, when via a deed. */
  date: string | null;
  /** ACRIS document id of that deed. */
  ref: string | null;
}

export interface OwnerGroup {
  id: string;
  /** The recorded name of the company with the most square feet. */
  name: string;
  companies: { name: string; display: string; bbls: string[] }[];
  bbls: string[];
  links: { a: string; b: string; via: LinkVia }[];
  /** How the group was put together, for the screen. */
  basis: ('recorded name' | 'shared mailing address' | 'linked by a user')[];
}

export interface OwnerResolution {
  groups: OwnerGroup[];
  byId: Map<string, OwnerGroup>;
  /** Group ids per building (a building held by co-owners can sit in two groups). */
  byBbl: Map<string, string[]>;
  /** Group id per normalized company name. */
  byCompany: Map<string, string>;
  ownerByBbl: Map<string, OwnerOf>;
  /** Whether any recorded document carries address fingerprints yet. */
  addressData: boolean;
  /** Addresses skipped as shared by too many companies. */
  agentAddresses: number;
}

/** The building's current owner: the latest deed's grantees, else the owner of record. Companies only. */
export function ownerOf(b: Building, docs: RecordedDocument[] | undefined): OwnerOf | null {
  const deeds = (docs ?? []).filter((d) => d.docClass === 'deed' && d.party2.length > 0).sort((x, y) => docDate(y).localeCompare(docDate(x)) || y.id.localeCompare(x.id));
  const latest = deeds[0];
  const pick = (raw: string[]) => {
    const names: string[] = [];
    const display: string[] = [];
    for (const r of raw) {
      const n = normalizeOwnerName(r);
      if (n && isEntityName(r) && !names.includes(n)) {
        names.push(n);
        display.push(r);
      }
    }
    return { names, display };
  };
  if (latest) {
    const p = pick(latest.party2);
    // A deed to a person: the owner is a person, so nothing is shown.
    return p.names.length ? { ...p, via: 'deed grantee', date: docDate(latest) || null, ref: latest.id } : null;
  }
  const p = pick(b.owner ? [b.owner] : []);
  return p.names.length ? { ...p, via: 'owner of record', date: null, ref: null } : null;
}

class UnionFind {
  private parent = new Map<string, string>();
  find(x: string): string {
    let p = this.parent.get(x) ?? x;
    if (p !== x) {
      p = this.find(p);
      this.parent.set(x, p);
    }
    return p;
  }
  union(a: string, b: string) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(ra < rb ? rb : ra, ra < rb ? ra : rb);
  }
}

export function resolveOwners(buildings: Building[], docsByBbl: Map<string, RecordedDocument[]>, documents: RecordedDocument[], links: OwnerLink[] = []): OwnerResolution {
  const ownerByBbl = new Map<string, OwnerOf>();
  const companies = new Map<string, { display: string; bbls: Set<string>; sf: number }>();
  for (const b of buildings) {
    const o = ownerOf(b, docsByBbl.get(b.bbl));
    if (!o) continue;
    ownerByBbl.set(b.bbl, o);
    o.names.forEach((n, i) => {
      const c = companies.get(n) ?? { display: o.display[i], bbls: new Set<string>(), sf: 0 };
      if (!c.bbls.has(b.bbl)) {
        c.bbls.add(b.bbl);
        c.sf += b.grossSf ?? 0;
      }
      companies.set(n, c);
    });
  }

  const separate = new Set(links.filter((l) => l.kind === 'separate').map((l) => l.a));
  const uf = new UnionFind();
  const edges: { a: string; b: string; via: LinkVia }[] = [];

  // Shared mailing addresses.
  const byAddress = new Map<string, Set<string>>();
  let addressData = false;
  for (const d of documents) {
    if (!d.partyAddr) continue;
    addressData = true;
    for (const [display, fp] of Object.entries(d.partyAddr)) {
      const n = normalizeOwnerName(display);
      if (!n) continue;
      const s = byAddress.get(fp) ?? new Set<string>();
      s.add(n);
      byAddress.set(fp, s);
    }
  }
  let agentAddresses = 0;
  for (const names of byAddress.values()) {
    if (names.size < 2) continue;
    if (names.size > MAX_COMPANIES_PER_ADDRESS) {
      agentAddresses++;
      continue;
    }
    const owners = [...names].filter((n) => companies.has(n) && !separate.has(n)).sort();
    for (let i = 1; i < owners.length; i++) {
      if (uf.find(owners[0]) !== uf.find(owners[i])) edges.push({ a: owners[0], b: owners[i], via: 'address' });
      uf.union(owners[0], owners[i]);
    }
  }
  // A user's merges always apply.
  for (const l of links) {
    if (l.kind !== 'merge' || !l.b || !companies.has(l.a) || !companies.has(l.b)) continue;
    edges.push({ a: l.a, b: l.b, via: 'user' });
    uf.union(l.a, l.b);
  }

  const members = new Map<string, string[]>();
  for (const n of companies.keys()) {
    const r = uf.find(n);
    members.set(r, [...(members.get(r) ?? []), n]);
  }
  const groups: OwnerGroup[] = [];
  const byCompany = new Map<string, string>();
  const byBbl = new Map<string, string[]>();
  for (const names of members.values()) {
    names.sort();
    const id = `o${hash53(names[0])}`;
    const list = names.map((n) => ({ name: n, display: companies.get(n)!.display, bbls: [...companies.get(n)!.bbls].sort(), sf: companies.get(n)!.sf }));
    const lead = [...list].sort((x, y) => y.sf - x.sf || x.name.localeCompare(y.name))[0];
    const set = new Set(names);
    const ls = edges.filter((e) => set.has(e.a) && set.has(e.b));
    const bbls = [...new Set(list.flatMap((c) => c.bbls))].sort();
    const basis: OwnerGroup['basis'] = ['recorded name'];
    if (ls.some((e) => e.via === 'address')) basis.push('shared mailing address');
    if (ls.some((e) => e.via === 'user')) basis.push('linked by a user');
    groups.push({ id, name: lead.display, companies: list.map(({ name, display, bbls: b }) => ({ name, display, bbls: b })), bbls, links: ls, basis });
    for (const n of names) byCompany.set(n, id);
    for (const bbl of bbls) byBbl.set(bbl, [...(byBbl.get(bbl) ?? []), id]);
  }
  const sfOf = new Map(buildings.map((b) => [b.bbl, b.grossSf ?? 0]));
  const gsf = (g: OwnerGroup) => g.bbls.reduce((s, bbl) => s + (sfOf.get(bbl) ?? 0), 0);
  groups.sort((x, y) => gsf(y) - gsf(x) || x.name.localeCompare(y.name));
  return { groups, byId: new Map(groups.map((g) => [g.id, g])), byBbl, byCompany, ownerByBbl, addressData, agentAddresses };
}
