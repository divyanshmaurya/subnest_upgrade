import type { DocClass, RecordedDocument } from '../../shared/records/types';

// A building's recorded documents, fetched live from NYC Open Data (ACRIS) the first time its
// profile opens, then cached on this device with the fetch time. Deeds and mortgage classes only.

const CITY = ((import.meta.env.VITE_RECORDS_PROXY_URL as string | undefined) || 'https://data.cityofnewyork.us').replace(/\/$/, '');
const LEGALS = '8h5j-fqxa';
const MASTER = 'bnx9-e6tj';
const PARTIES = '636b-3b5g';
const CODES = '7isb-wh4c';

export const ACRIS_DOC_URL = (id: string) => `https://a836-acris.nyc.gov/DS/DocumentSearch/DocumentDetail?doc_id=${encodeURIComponent(id)}`;

interface Code {
  doc__type: string;
  doc__type_description?: string;
  class_code_description?: string;
  party1_type?: string;
  party2_type?: string;
}

async function soda<T>(id: string, params: Record<string, string>): Promise<T[]> {
  const qs = new URLSearchParams(params).toString();
  const r = await fetch(`${CITY}/resource/${id}.json?${qs}`);
  if (!r.ok) throw new Error(`City data returned ${r.status}`);
  return (await r.json()) as T[];
}

let codesP: Promise<Map<string, Code>> | null = null;
export function controlCodes(): Promise<Map<string, Code>> {
  if (!codesP) {
    const cached = localStorage.getItem('subnest.acris.codes.v1');
    if (cached) {
      try {
        codesP = Promise.resolve(new Map((JSON.parse(cached) as Code[]).map((c) => [c.doc__type, c])));
        return codesP;
      } catch {
        /* refetch */
      }
    }
    codesP = soda<Code>(CODES, { $limit: '1000' }).then((rows) => {
      try {
        localStorage.setItem('subnest.acris.codes.v1', JSON.stringify(rows));
      } catch {
        /* storage full */
      }
      return new Map(rows.map((c) => [c.doc__type, c]));
    });
    codesP.catch(() => (codesP = null));
  }
  return codesP;
}

/** Classify a document type from the city's control-code table (class description), not a hand list. */
export function classify(type: string, code: Code | undefined): DocClass {
  const cls = (code?.class_code_description ?? '').toUpperCase();
  const desc = (code?.doc__type_description ?? '').toUpperCase();
  if (cls.includes('DEED')) return 'deed';
  if (cls.includes('MORTGAGE')) {
    if (desc.includes('ASSIGNMENT') || type === 'ASST') return 'assignment';
    if (desc.includes('SATISFACTION') || type === 'SAT') return 'satisfaction';
    return 'mortgage';
  }
  return 'other';
}

export interface LiveDocs {
  fetchedAt: string;
  docs: RecordedDocument[];
}

const cacheKey = (bbl: string) => `subnest.acris.docs.v1.${bbl}`;

export function cachedDocs(bbl: string): LiveDocs | null {
  try {
    return JSON.parse(localStorage.getItem(cacheKey(bbl)) ?? 'null') as LiveDocs | null;
  } catch {
    return null;
  }
}

interface Legal {
  document_id: string;
}
interface Master {
  document_id: string;
  doc_type: string;
  document_date?: string;
  document_amt?: string;
  recorded_datetime?: string;
  good_through_date?: string;
}
interface Party {
  document_id: string;
  party_type: string;
  name: string;
}

const day = (s?: string) => (s ? s.slice(0, 10) : null);

export async function fetchDocs(bbl: string): Promise<LiveDocs> {
  const borough = bbl.slice(0, 1);
  const block = String(Number(bbl.slice(1, 6)));
  const lot = String(Number(bbl.slice(6)));
  const [codes, legals] = await Promise.all([
    controlCodes(),
    soda<Legal>(LEGALS, { $select: 'document_id', $where: `borough='${borough}' AND block='${block}' AND lot='${lot}'`, $limit: '2000' }),
  ]);
  const ids = [...new Set(legals.map((l) => l.document_id))];
  const masters: Master[] = [];
  const parties: Party[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100).map((d) => `'${d.replace(/'/g, "''")}'`).join(',');
    const [m, p] = await Promise.all([
      soda<Master>(MASTER, { $select: 'document_id,doc_type,document_date,document_amt,recorded_datetime,good_through_date', $where: `document_id in (${chunk})`, $limit: '1000' }),
      soda<Party>(PARTIES, { $select: 'document_id,party_type,name', $where: `document_id in (${chunk})`, $limit: '5000' }),
    ]);
    masters.push(...m);
    parties.push(...p);
  }
  const byDoc = new Map<string, Party[]>();
  for (const p of parties) byDoc.set(p.document_id, [...(byDoc.get(p.document_id) ?? []), p]);
  const docs: RecordedDocument[] = [];
  for (const m of masters) {
    const code = codes.get(m.doc_type);
    const docClass = classify(m.doc_type, code);
    if (docClass === 'other') continue;
    const ps = byDoc.get(m.document_id) ?? [];
    const amount = Number(m.document_amt);
    docs.push({
      id: m.document_id,
      bbl,
      docType: m.doc_type,
      docLabel: titleCase(code?.doc__type_description ?? m.doc_type),
      docClass,
      documentDate: day(m.document_date),
      recordedOn: day(m.recorded_datetime),
      amount: amount > 0 ? amount : null,
      party1: [...new Set(ps.filter((p) => p.party_type === '1').map((p) => p.name))],
      party2: [...new Set(ps.filter((p) => p.party_type === '2').map((p) => p.name))],
      roles: [titleCase(code?.party1_type ?? 'Party 1'), titleCase(code?.party2_type ?? 'Party 2')],
      goodThrough: day(m.good_through_date),
    });
  }
  docs.sort((a, b) => (b.recordedOn ?? b.documentDate ?? '').localeCompare(a.recordedOn ?? a.documentDate ?? ''));
  const out = { fetchedAt: new Date().toISOString(), docs };
  try {
    localStorage.setItem(cacheKey(bbl), JSON.stringify(out));
  } catch {
    /* storage full: still show it */
  }
  return out;
}

export function titleCase(s: string): string {
  return s.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase()).replace(/\b(Llc|Lp|Ii|Iii|Nyc|Ny)\b/g, (w) => w.toUpperCase());
}
