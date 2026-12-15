/**
 * ACRIS: Master `bnx9-e6tj` (bounded by amount and date) → Legals `8h5j-fqxa` and Parties
 * `636b-3b5g` for those document ids, in batches. Document types are classified with the
 * Document Control Codes `7isb-wh4c` (class + what party 1 and party 2 mean), not a hand list.
 * Party addresses are never requested or stored.
 */
import { normalizeBbl } from '../addressMatch.js';
import { isEntityName } from '../entityName.js';
import { hash53 } from '../hash.js';
import { bblSet, cityCheck, isoDate, num, str, titleCase, type SourceAdapter } from './adapter.js';
import { soqlString } from './socrata.js';
import type { ChangeItem, DocClass, RecordedDocument } from './types.js';

export const ACRIS_MASTER = 'bnx9-e6tj';
export const ACRIS_LEGALS = '8h5j-fqxa';
export const ACRIS_PARTIES = '636b-3b5g';
export const ACRIS_CODES = '7isb-wh4c';

export const ACRIS_THRESHOLDS = {
  deedMin: 10_000_000,
  deedSince: '2021-01-01',
  mortgageMin: 25_000_000,
  mortgageSince: '2015-01-01',
};

/** Keep the request count bounded: above this many documents, raise the amounts. */
const MAX_DOCS = 14_000;

export interface ControlCode {
  record_type?: string;
  doc__type: string;
  doc__type_description?: string;
  class_code_description?: string;
  party1_type?: string;
  party2_type?: string;
  party3_type?: string;
}

export interface DocTypeInfo {
  docType: string;
  label: string;
  docClass: DocClass;
  roles: [string, string];
}

/**
 * Classify one control-code row from its class and party meanings:
 * - deed: class "DEEDS AND OTHER CONVEYANCES" whose party 1 is a grantor;
 * - assignment: mortgage class whose party 1 is the old lender (assignor of a mortgage);
 * - satisfaction: mortgage class, borrower/lender parties, described as a satisfaction;
 * - mortgage: mortgage class whose party 2 is the mortgagee/lender;
 * - other: everything else (agreements, assignments of leases and rents, UCC, …).
 */
export function classifyControlCode(c: ControlCode): DocTypeInfo {
  const cls = (c.class_code_description ?? '').toUpperCase();
  const p1 = (c.party1_type ?? '').toUpperCase();
  const p2 = (c.party2_type ?? '').toUpperCase();
  const desc = (c.doc__type_description ?? '').toUpperCase();
  let docClass: DocClass = 'other';
  if (cls.startsWith('DEEDS') && p1.includes('GRANTOR')) docClass = 'deed';
  else if (cls.startsWith('MORTGAGES')) {
    if (p1.includes('OLD LENDER') || p2.includes('NEW LENDER')) docClass = 'assignment';
    else if (/MORTGAGEE|LENDER/.test(p2) && /SATISFACTION/.test(desc)) docClass = 'satisfaction';
    else if (/MORTGAGEE|LENDER/.test(p2)) docClass = 'mortgage';
  }
  return {
    docType: c.doc__type,
    label: titleCase(c.doc__type_description ?? c.doc__type),
    docClass,
    roles: [titleCase(c.party1_type ?? 'Party 1'), titleCase(c.party2_type ?? 'Party 2')],
  };
}

export function classifyControlCodes(codes: ControlCode[]): Map<string, DocTypeInfo> {
  const map = new Map<string, DocTypeInfo>();
  for (const c of codes) if (c.doc__type && (c.record_type ?? 'D') === 'D') map.set(c.doc__type, classifyControlCode(c));
  return map;
}

type Row = Record<string, string | undefined>;

export interface AcrisRaw {
  codes: ControlCode[];
  master: Row[];
  legals: Row[];
  parties: Row[];
  thresholds: typeof ACRIS_THRESHOLDS;
  assignmentsIncluded: boolean;
}

export function buildDocuments(raw: Pick<AcrisRaw, 'codes' | 'master' | 'legals' | 'parties'>, snapshot: Set<string>, borough: number): RecordedDocument[] {
  const types = classifyControlCodes(raw.codes);
  const masters = new Map<string, Row>();
  for (const m of raw.master) if (m.document_id && !masters.has(m.document_id)) masters.set(m.document_id, m);
  const party = new Map<string, { p1: Set<string>; p2: Set<string>; addr: Map<string, string> }>();
  for (const p of raw.parties) {
    const id = p.document_id;
    const name = str(p.name);
    if (!id || !name) continue;
    const e = party.get(id) ?? { p1: new Set<string>(), p2: new Set<string>(), addr: new Map<string, string>() };
    if (p.party_type === '1') e.p1.add(name);
    else if (p.party_type === '2') e.p2.add(name);
    const fp = isEntityName(name) ? addressFingerprint(p) : null;
    if (fp && !e.addr.has(name)) e.addr.set(name, fp);
    party.set(id, e);
  }
  const out: RecordedDocument[] = [];
  const seen = new Set<string>();
  for (const l of raw.legals) {
    const id = l.document_id;
    if (!id || Number(l.borough) !== borough) continue;
    const bbl = normalizeBbl(l.borough ?? '', l.block ?? '', l.lot ?? '');
    if (!bbl || !snapshot.has(bbl)) continue;
    const key = `${id}|${bbl}`;
    if (seen.has(key)) continue;
    const m = masters.get(id);
    if (!m) continue;
    seen.add(key);
    const t = types.get(m.doc_type ?? '');
    const p = party.get(id);
    out.push({
      id,
      bbl,
      docType: m.doc_type ?? '',
      docLabel: t?.label ?? m.doc_type ?? '',
      docClass: t?.docClass ?? 'other',
      documentDate: isoDate(m.document_date),
      recordedOn: isoDate(m.recorded_datetime),
      amount: num(m.document_amt),
      party1: [...(p?.p1 ?? [])].sort(),
      party2: [...(p?.p2 ?? [])].sort(),
      roles: t?.roles ?? ['Party 1', 'Party 2'],
      goodThrough: isoDate(m.good_through_date),
      ...(p?.addr.size ? { partyAddr: Object.fromEntries([...p.addr].sort(([a], [b]) => a.localeCompare(b))) } : {}),
    });
  }
  return out.sort((a, b) => (b.recordedOn ?? '').localeCompare(a.recordedOn ?? '') || a.id.localeCompare(b.id) || a.bbl.localeCompare(b.bbl));
}

/**
 * A one-way fingerprint of a party's mailing address: street lines, city, state and the 5-digit
 * ZIP, upper-cased with punctuation and spacing collapsed. Null without a street line.
 */
export function addressFingerprint(p: { address_1?: string; address_2?: string; city?: string; state?: string; zip?: string }): string | null {
  const clean = (v: string | undefined) => (v ?? '').toUpperCase().replace(/[^A-Z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const street = clean(p.address_1);
  if (!street) return null;
  const zip = (p.zip ?? '').replace(/[^0-9]/g, '').slice(0, 5);
  return hash53([street, clean(p.address_2), clean(p.city), clean(p.state), zip].join('|'));
}

export function acrisDocUrl(id: string): string {
  return `https://a836-acris.nyc.gov/DS/DocumentSearch/DocumentDetail?doc_id=${encodeURIComponent(id)}`;
}

export const acrisAdapter: SourceAdapter<RecordedDocument, AcrisRaw> = {
  id: 'acris',
  name: 'Recorded documents (ACRIS)',
  publisher: 'NYC Department of Finance',
  dataset: [ACRIS_MASTER, ACRIS_LEGALS, ACRIS_PARTIES, ACRIS_CODES].join(','),
  url: `https://data.cityofnewyork.us/d/${ACRIS_MASTER}`,
  check: (ctx) => cityCheck(ctx, ACRIS_MASTER, true),
  async fetch(ctx, check) {
    const v = check.version;
    const codes = await ctx.socrata.query<ControlCode>(ACRIS_CODES, { limit: 5000 }, { version: v });
    const types = classifyControlCodes(codes);
    const of = (c: DocClass) => [...types.values()].filter((t) => t.docClass === c).map((t) => t.docType);
    const deedTypes = of('deed');
    const mortgageTypes = of('mortgage');
    const assignTypes = of('assignment');
    const b = ctx.borough.number;
    const th = { ...ACRIS_THRESHOLDS };
    // Assignments only when they can be bounded by amount like the mortgages.
    let assignmentsIncluded = false;
    if (assignTypes.length) {
      const [cnt] = await ctx.socrata.query<{ count: string }>(
        ACRIS_MASTER,
        {
          select: 'count(*) as count',
          where: `recorded_borough=${b} AND document_amt>=${th.mortgageMin} AND recorded_datetime>='${th.mortgageSince}' AND doc_type IN (${assignTypes.map(soqlString).join(',')})`,
        },
        { version: v },
      );
      assignmentsIncluded = Number(cnt?.count ?? 0) > 0;
    }
    const inList = (xs: string[]) => xs.map(soqlString).join(',');
    const select = 'document_id,doc_type,document_date,document_amt,recorded_datetime,recorded_borough,good_through_date';
    const masterFor = async (types: string[], min: number, since: string) =>
      types.length
        ? ctx.socrata.queryAll<Row>(
            ACRIS_MASTER,
            {
              select,
              where: `recorded_borough=${b} AND document_amt>=${min} AND recorded_datetime>='${since}' AND doc_type IN (${inList(types)})`,
              order: 'document_id',
            },
            { version: v },
          )
        : Promise.resolve([] as Row[]);
    const deeds = await masterFor(deedTypes, th.deedMin, th.deedSince);
    const mortgages = await masterFor(assignmentsIncluded ? [...mortgageTypes, ...assignTypes] : mortgageTypes, th.mortgageMin, th.mortgageSince);
    let master = [...deeds, ...mortgages];
    // Stay inside the request budget: raise both amounts until the document count fits.
    while (new Set(master.map((m) => m.document_id)).size > MAX_DOCS) {
      th.deedMin = Math.round(th.deedMin * 1.25);
      th.mortgageMin = Math.round(th.mortgageMin * 1.25);
      const deedSet = new Set(deedTypes);
      master = master.filter((m) => (num(m.document_amt) ?? 0) >= (deedSet.has(m.doc_type ?? '') ? th.deedMin : th.mortgageMin));
    }
    const ids = [...new Set(master.map((m) => m.document_id).filter((x): x is string => !!x))];
    ctx.log(`acris: ${ids.length} documents from Master; fetching Legals and Parties`);
    const legals = await ctx.socrata.queryIn<Row>(ACRIS_LEGALS, 'document_id', ids, {
      select: 'document_id,borough,block,lot,property_type',
      where: `borough=${b}`,
      order: 'document_id,block,lot',
    }, { version: v, batch: 150 });
    // Parties only for documents that sit on a lot in the snapshot.
    const snapshot = bblSet(await ctx.buildings());
    const onSnapshot = new Set(
      legals.filter((l) => {
        const bbl = normalizeBbl(l.borough ?? '', l.block ?? '', l.lot ?? '');
        return bbl != null && snapshot.has(bbl);
      }).map((l) => l.document_id as string),
    );
    const parties = await ctx.socrata.queryIn<Row>(ACRIS_PARTIES, 'document_id', [...onSnapshot], {
      select: 'document_id,party_type,name,address_1,address_2,city,state,zip',
      order: 'document_id,party_type,name',
    }, { version: v, batch: 150 });
    return { codes, master, legals, parties, thresholds: th, assignmentsIncluded };
  },
  async normalize(raw, ctx) {
    const snapshot = bblSet(await ctx.buildings());
    const rows = buildDocuments(raw, snapshot, ctx.borough.number);
    const good = rows.reduce<string | null>((m, r) => (r.goodThrough && (!m || r.goodThrough > m) ? r.goodThrough : m), null);
    const th = raw.thresholds;
    return {
      rows,
      period: `Recorded ${th.mortgageSince} to ${good ?? 'latest'} (good through ${good ?? 'unknown'})`,
      thresholds:
        `deeds >= $${th.deedMin.toLocaleString('en-US')} recorded since ${th.deedSince}; ` +
        `mortgage-class documents >= $${th.mortgageMin.toLocaleString('en-US')} since ${th.mortgageSince}; ` +
        (raw.assignmentsIncluded ? 'mortgage assignments included at the same amount' : 'mortgage assignments left out (recorded without amounts)') +
        '; lots in the building snapshot only',
    };
  },
  validate(rows, ctx) {
    return rows.filter((r) => {
      if (r.amount != null && r.amount < 0) {
        ctx.issue('negative_amount', r.id, `document_amt ${r.amount}`);
        return false;
      }
      return true;
    });
  },
  changes(prev, next) {
    const old = new Set(prev.map((r) => r.id));
    const items: ChangeItem[] = [];
    const seen = new Set<string>();
    for (const r of next) {
      if (old.has(r.id) || seen.has(r.id)) continue;
      seen.add(r.id);
      items.push({
        kind: 'document',
        bbl: r.bbl,
        date: r.recordedOn,
        label: `${r.docLabel}${r.amount != null ? ` $${r.amount.toLocaleString('en-US')}` : ''}`,
        ref: r.id,
      });
    }
    return items;
  },
};
