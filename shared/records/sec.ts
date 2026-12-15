/**
 * SEC EDGAR Form ABS-EE, Exhibit 102 (CMBS asset data): loans in public CMBS trusts whose
 * properties are in New York City.
 *
 * - Root element `assetData` in namespace http://www.sec.gov/edgar/document/absee/cmbs/assetdata
 *   (other asset classes use other namespaces and are skipped). Each `assets` element is a loan;
 *   `property` elements nest inside it. Element names and code tables are from the EDGAR ABS XML
 *   Technical Specification (eis_ABS_CMBSAssetData.xsd); dates there are MM-DD-YYYY.
 * - First run: the quarterly form index (this quarter and the last), form type ABS-EE, issuers
 *   whose names look like CMBS trusts, each trust's latest filing, capped at 500 filings. Later
 *   runs: the daily form indexes since the last synced day, then the latest-filings Atom feed.
 *   The queue and cursor live in state/sec.json, so a long first load resumes across runs.
 * - Fair access: the User-Agent comes from SEC_USER_AGENT (never invented here) and requests are
 *   spaced to at most 5 a second. Without SEC_USER_AGENT the source is skipped.
 */
import { buildAddressIndex, matchAddress, type AddressIndex } from '../addressMatch.js';
import { isoDate, num, str, type AdapterContext, type SourceAdapter } from './adapter.js';
import type { ChangeItem, SecLoan, SecLoanProperty } from './types.js';

export const CMBS_NAMESPACE = 'http://www.sec.gov/edgar/document/absee/cmbs/assetdata';
export const SEC_BASE = 'https://www.sec.gov';
export const SEC_ATOM_URL = `${SEC_BASE}/cgi-bin/browse-edgar?action=getcurrent&type=ABS-EE&output=atom`;
export const SEC_FIRST_RUN_CAP = 500;

/** paymentStatusLoanCode (spec 4.3.20, PYMNT_STAT_LOAN_CODE_TYPE). */
export const PAYMENT_STATUS: Record<string, string> = {
  '0': 'Current',
  '1': '30-59 days delinquent',
  '2': '60-89 days delinquent',
  '3': '90+ days delinquent',
  '4': 'Performing matured balloon',
  '5': 'Non performing matured balloon',
  A: 'Payment not received but still in grace period or not yet due',
  B: 'Late payment but less than 30 days delinquent',
};

/** propertyTypeCode (spec 4.3.10, PROPRTY_TYP_CODE_TYPE). */
export const PROPERTY_TYPE: Record<string, string> = {
  CH: 'Cooperative housing',
  HC: 'HealthCare',
  IN: 'Industrial',
  LO: 'Lodging',
  MF: 'Multifamily',
  MH: 'Mobile Home Park',
  MU: 'Mixed Use',
  OF: 'Office',
  RT: 'Retail',
  SE: 'Securities',
  SS: 'Self Storage',
  WH: 'Warehouse',
  ZZ: 'Missing Information',
  '98': 'Other',
};

// ------------------------------------------------------------------ indexes and feed

export interface SecFiling {
  cik: string;
  company: string;
  /** ISO date filed. */
  date: string;
  accession: string;
}

/** Issuer names that look like CMBS trusts (the namespace check confirms it later). */
export function looksLikeCmbsTrust(name: string): boolean {
  const n = name.toUpperCase();
  if (/AUTO|RECEIVABLES|LEASE|EQUIPMENT|CARD|STUDENT|TIMESHARE/.test(n)) return false;
  return /COMMERCIAL MORTGAGE|MORTGAGE (PASS[- ]THROUGH |SECURITIES )?TRUST|MORTGAGE CAPITAL|CAPITAL I TRUST|\bCMBS\b|^BANK\d? \d{4}-/.test(n);
}

/** Lines of form.idx / daily form.YYYYMMDD.idx: form type, company, CIK, date, file name. */
export function parseFormIndex(text: string): (SecFiling & { form: string })[] {
  const out: (SecFiling & { form: string })[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^(\S+(?: \S+)*?)\s{2,}(.+?)\s{2,}(\d{1,10})\s+(\d{4}-?\d{2}-?\d{2})\s+(edgar\/data\/\S+)\s*$/.exec(line);
    if (!m) continue;
    const acc = /(\d{10}-\d{2}-\d{6})/.exec(m[5]);
    if (!acc) continue;
    const d = m[4].replace(/-/g, '');
    out.push({ form: m[1].trim(), company: m[2].trim(), cik: String(Number(m[3])), date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, accession: acc[1] });
  }
  return out;
}

/** Entries of the latest-filings Atom feed. */
export function parseAtom(text: string): SecFiling[] {
  const out: SecFiling[] = [];
  for (const entry of text.split(/<entry>/i).slice(1)) {
    const title = /<title>([^<]*)<\/title>/i.exec(entry)?.[1] ?? '';
    if (!/^ABS-EE\b/.test(title.trim())) continue;
    const href = /href="([^"]+)"/i.exec(entry)?.[1] ?? '';
    const m = /edgar\/data\/(\d+)\/(\d{10})(\d{2})(\d{6})/.exec(href);
    if (!m) continue;
    const company = /ABS-EE\S*\s+-\s+(.+?)\s+\(\d+\)/.exec(title)?.[1] ?? '';
    const updated = /<updated>([^<]+)<\/updated>/i.exec(entry)?.[1] ?? '';
    out.push({ cik: String(Number(m[1])), company: company.trim(), date: updated.slice(0, 10), accession: `${m[2]}-${m[3]}-${m[4]}` });
  }
  return out;
}

export function quarterOf(d: Date): { year: number; q: number } {
  return { year: d.getUTCFullYear(), q: Math.floor(d.getUTCMonth() / 3) + 1 };
}

export function filingFolder(f: { cik: string; accession: string }): string {
  return `${SEC_BASE}/Archives/edgar/data/${f.cik}/${f.accession.replace(/-/g, '')}`;
}

/** From a filing folder's index.json, the Exhibit 102 XML file name. */
export function pickExhibit102(index: unknown): string | null {
  const items = (index as { directory?: { item?: { name: string }[] } })?.directory?.item ?? [];
  const xml = items.map((i) => i.name).filter((n) => /\.xml$/i.test(n) && !/^primary_doc/i.test(n));
  return xml.find((n) => /ex-?102/i.test(n)) ?? xml.find((n) => /102/.test(n)) ?? null;
}

// ------------------------------------------------------------------ XML

/** Simple elements (no children) of one block: { tag → text } (first occurrence wins). */
function leaves(block: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /<(?:[\w-]+:)?([A-Za-z][\w]*)>([^<]*)<\/(?:[\w-]+:)?\1>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(block))) if (!(m[1] in out)) out[m[1]] = decode(m[2].trim());
  return out;
}

function decode(s: string): string {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

function blocks(xml: string, tag: string): string[] {
  const re = new RegExp(`<(?:[\\w-]+:)?${tag}\\b[^>]*>([\\s\\S]*?)<\\/(?:[\\w-]+:)?${tag}>`, 'g');
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) out.push(m[1]);
  return out;
}

export function isCmbsXml(xml: string): boolean {
  const head = xml.slice(0, 4000);
  return /<(?:[\w-]+:)?assetData\b/.test(head) && head.includes(CMBS_NAMESPACE);
}

/** Percent fields have no unit in the spec; filers use fractions or whole percents. → fraction. */
export function toFraction(v: unknown): number | null {
  const n = num(v);
  if (n == null) return null;
  return n > 1.5 ? Math.round((n / 100) * 1e6) / 1e6 : n;
}

const NYC_CITIES = new Set([
  'NEW YORK', 'NEW YORK CITY', 'NYC', 'MANHATTAN', 'BROOKLYN', 'BRONX', 'THE BRONX', 'QUEENS', 'STATEN ISLAND',
  'LONG ISLAND CITY', 'ASTORIA', 'FLUSHING', 'JAMAICA', 'FOREST HILLS', 'JACKSON HEIGHTS', 'RIDGEWOOD', 'MASPETH',
]);
const NYC_ZIP3 = new Set(['100', '101', '102', '103', '104', '111', '112', '113', '114', '116']);

export function isNycProperty(p: { city?: string | null; state?: string | null; zip?: string | null }): boolean {
  if ((p.state ?? '').trim().toUpperCase() !== 'NY') return false;
  const zip3 = (p.zip ?? '').trim().slice(0, 3);
  return NYC_ZIP3.has(zip3) || NYC_CITIES.has((p.city ?? '').trim().toUpperCase());
}

export function isManhattanProperty(p: { city?: string | null; zip?: string | null }): boolean {
  const zip3 = (p.zip ?? '').trim().slice(0, 3);
  if (zip3) return zip3 === '100' || zip3 === '101' || zip3 === '102';
  return /^(NEW YORK|MANHATTAN|NYC|NEW YORK CITY)$/i.test((p.city ?? '').trim());
}

/** An entry can list several addresses: try each part. */
export function matchPropertyAddress(index: AddressIndex | null, address: string | null): string | null {
  if (!index || !address) return null;
  const whole = matchAddress(index, address);
  if (whole && whole.score >= 0.8) return whole.bbl;
  for (const part of address.split(/;|\/|&|\band\b|,/i)) {
    const p = part.trim();
    if (!p || !/^\d/.test(p)) continue;
    const m = matchAddress(index, p);
    if (m && m.score >= 0.8) return m.bbl;
  }
  return null;
}

export interface ParsedFiling {
  cmbs: boolean;
  loans: SecLoan[];
  /** NYC properties not matched to a building: [loan id, address]. */
  unmatched: { id: string; address: string }[];
}

/** Parse one Exhibit 102 file; keep loans with at least one NYC property, and only those properties. */
export function parseCmbsExhibit(
  xml: string,
  filing: { cik: string; company: string; accession: string; url: string },
  index: AddressIndex | null,
): ParsedFiling {
  if (!isCmbsXml(xml)) return { cmbs: false, loans: [], unmatched: [] };
  const loans: SecLoan[] = [];
  const unmatched: { id: string; address: string }[] = [];
  for (const asset of blocks(xml, 'assets')) {
    const propBlocks = blocks(asset, 'property');
    const loanPart = asset.replace(/<(?:[\w-]+:)?property\b[^>]*>[\s\S]*?<\/(?:[\w-]+:)?property>/g, '');
    const a = leaves(loanPart);
    const id = `${filing.cik}-${a.assetNumber ?? ''}`;
    const props: SecLoanProperty[] = [];
    for (const pb of propBlocks) {
      const p = leaves(pb);
      const loc = { city: str(p.propertyCity), state: str(p.propertyState), zip: str(p.propertyZip) };
      if (!isNycProperty(loc)) continue;
      const address = str(p.propertyAddress);
      const bbl = isManhattanProperty(loc) ? matchPropertyAddress(index, address) : null;
      if (!bbl) unmatched.push({ id, address: [address, loc.city, loc.zip].filter(Boolean).join(', ') });
      const tenants: SecLoanProperty['tenants'] = [];
      for (const [n, sf, end] of [
        ['largestTenant', 'squareFeetLargestTenantNumber', 'leaseExpirationLargestTenantDate'],
        ['secondLargestTenant', 'squareFeetSecondLargestTenantNumber', 'leaseExpirationSecondLargestTenantDate'],
        ['thirdLargestTenant', 'squareFeetThirdLargestTenantNumber', 'leaseExpirationThirdLargestTenantDate'],
      ] as const) {
        const name = str(p[n]);
        if (name) tenants.push({ name, sf: num(p[sf]), leaseEnd: isoDate(p[end]) });
      }
      props.push({
        name: str(p.propertyName),
        address,
        city: loc.city,
        zip: loc.zip,
        typeCode: str(p.propertyTypeCode),
        bbl,
        rentableSf: num(p.netRentableSquareFeetNumber) ?? num(p.netRentableSquareFeetSecuritizationNumber),
        occupancy: toFraction(p.mostRecentPhysicalOccupancyPercentage ?? p.physicalOccupancySecuritizationPercentage),
        noi: num(p.mostRecentNetOperatingIncomeAmount),
        dscr: num(p.mostRecentDebtServiceCoverageNetOperatingIncomePercentage),
        valuation: num(p.mostRecentValuationAmount) ?? num(p.valuationSecuritizationAmount),
        valuationDate: isoDate(p.mostRecentValuationDate) ?? isoDate(p.valuationSecuritizationDate),
        financialsDate: isoDate(p.mostRecentFinancialsEndDate),
        financialsStart: isoDate(p.mostRecentFinancialsStartDate),
        tenants,
      });
    }
    if (!props.length) continue;
    const status = str(a.paymentStatusLoanCode);
    loans.push({
      id,
      trust: filing.company,
      cik: filing.cik,
      filingUrl: filing.url,
      assetNumber: a.assetNumber ?? '',
      balance: num(a.reportPeriodEndScheduledLoanBalanceAmount) ?? num(a.reportPeriodEndActualBalanceAmount),
      originalAmount: num(a.originalLoanAmount),
      rate: toFraction(a.reportPeriodInterestRatePercentage ?? a.originalInterestRatePercentage),
      maturity: isoDate(a.maturityDate),
      paymentStatus: status,
      paymentStatusLabel: status ? (PAYMENT_STATUS[status] ?? null) : null,
      servicer: str(a.primaryServicerName),
      specialServicingDate: isoDate(a.mostRecentSpecialServicerTransferDate),
      periodEnd: isoDate(a.reportingPeriodEndDate),
      properties: props,
    });
  }
  return { cmbs: true, loans, unmatched };
}

// ------------------------------------------------------------------ adapter

export interface SecCursor {
  /** 'daily' once the first quarterly load has been queued. */
  phase: 'initial' | 'daily';
  queue: SecFiling[];
  /** Latest filing processed per CIK, as "<date filed>|<accession>". */
  done: Record<string, string>;
  /** Last daily index day read (ISO). */
  lastIndexDay: string | null;
  version?: string;
}

function emptyCursor(): SecCursor {
  return { phase: 'initial', queue: [], done: {}, lastIndexDay: null };
}

function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Keep the latest CMBS-looking ABS-EE filing per CIK that isn't processed yet. */
export function enqueue(cursor: SecCursor, filings: (SecFiling & { form?: string })[], cap = Infinity): void {
  const byCik = new Map<string, SecFiling>();
  for (const f of cursor.queue) byCik.set(f.cik, f);
  for (const f of filings) {
    if (f.form && !/^ABS-EE/.test(f.form)) continue;
    if (!looksLikeCmbsTrust(f.company)) continue;
    const [doneDate, doneAcc] = (cursor.done[f.cik] ?? '|').split('|');
    if (doneAcc === f.accession || (doneDate && f.date < doneDate)) continue;
    const prev = byCik.get(f.cik);
    if (!prev || f.date > prev.date || (f.date === prev.date && f.accession > prev.accession)) byCik.set(f.cik, f);
  }
  cursor.queue = [...byCik.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, cap);
}

interface SecRaw {
  cursor: SecCursor;
  loans: SecLoan[];
  replacedCiks: string[];
  partial: boolean;
  processed: number;
  unmatched: { id: string; address: string }[];
}

async function runSec(ctx: AdapterContext): Promise<SecRaw> {
  const sec = ctx.sec!;
  const cursor: SecCursor = { ...emptyCursor(), ...(ctx.cursor as Partial<SecCursor> | null) };
  const now = ctx.now();
  const today = now.toISOString().slice(0, 10);
  if (cursor.phase === 'initial') {
    const { year, q } = quarterOf(now);
    const prev = q === 1 ? { year: year - 1, q: 4 } : { year, q: q - 1 };
    const all: (SecFiling & { form: string })[] = [];
    const errors: string[] = [];
    for (const p of [prev, { year, q }]) {
      try {
        // A quarterly index has hundreds of thousands of rows, too many to pass as arguments to push().
        for (const f of parseFormIndex(await sec.getText(`${SEC_BASE}/Archives/edgar/full-index/${p.year}/QTR${p.q}/form.idx`))) all.push(f);
      } catch (err) {
        errors.push(`${p.year} Q${p.q}: ${(err as Error).message.slice(0, 120)}`);
        ctx.log(`sec: quarterly index ${p.year} Q${p.q}: ${(err as Error).message}`);
      }
    }
    // Both indexes refused: say why (in runs.json and the manifest), rather than "came back empty".
    if (errors.length === 2) throw new Error(`EDGAR quarterly index not readable (${errors.join('; ')})`);
    enqueue(cursor, all, SEC_FIRST_RUN_CAP);
    cursor.phase = 'daily';
    cursor.lastIndexDay = addDays(today, -1);
  } else {
    // Daily indexes since the last synced day (weekends and holidays have none: 403/404).
    let day = cursor.lastIndexDay ? addDays(cursor.lastIndexDay, 1) : addDays(today, -1);
    const found: (SecFiling & { form: string })[] = [];
    while (day < today && Date.now() < ctx.deadline - 60_000) {
      const d = new Date(`${day}T00:00:00Z`);
      if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) {
        const { year, q } = quarterOf(d);
        try {
          for (const f of parseFormIndex(await sec.getText(`${SEC_BASE}/Archives/edgar/daily-index/${year}/QTR${q}/form.${day.replace(/-/g, '')}.idx`, { attempts: 2 }))) found.push(f);
        } catch {
          /* no index that day */
        }
      }
      cursor.lastIndexDay = day;
      day = addDays(day, 1);
    }
    try {
      found.push(...parseAtom(await sec.getText(SEC_ATOM_URL)).map((f) => ({ ...f, form: 'ABS-EE' })));
    } catch (err) {
      ctx.log(`sec: atom feed: ${(err as Error).message}`);
    }
    enqueue(cursor, found);
  }
  const buildings = await ctx.buildings();
  const index = buildAddressIndex(buildings.map((b) => ({ bbl: b.bbl, address: b.address })));
  const loans: SecLoan[] = [];
  const replaced: string[] = [];
  const unmatched: { id: string; address: string }[] = [];
  let processed = 0;
  while (cursor.queue.length && Date.now() < ctx.deadline - 60_000) {
    const f = cursor.queue[0];
    try {
      const folder = filingFolder(f);
      const name = pickExhibit102(await sec.getJson(`${folder}/index.json`));
      if (name) {
        const url = `${folder}/${name}`;
        const parsed = parseCmbsExhibit(await sec.getText(url, { timeoutMs: 180_000 }), { ...f, url }, index);
        if (parsed.cmbs) {
          loans.push(...parsed.loans);
          unmatched.push(...parsed.unmatched);
          replaced.push(f.cik);
        }
      }
      cursor.done[f.cik] = `${f.date}|${f.accession}`;
      processed++;
    } catch (err) {
      ctx.log(`sec: ${f.accession}: ${(err as Error).message}`);
      cursor.done[f.cik] = `${f.date}|${f.accession}`;
    }
    cursor.queue.shift();
  }
  return { cursor, loans, replacedCiks: replaced, partial: cursor.queue.length > 0, processed, unmatched };
}

export const secAdapter: SourceAdapter<SecLoan, SecRaw> = {
  id: 'sec',
  name: 'CMBS loans (SEC Form ABS-EE)',
  publisher: 'U.S. Securities and Exchange Commission (EDGAR)',
  dataset: 'ABS-EE EX-102 (CMBS)',
  url: `${SEC_BASE}/cgi-bin/browse-edgar?action=getcurrent&type=ABS-EE`,
  async check(ctx) {
    if (!ctx.sec) {
      return { changed: false, publisherUpdated: null, version: '', skip: { state: 'skipped', note: 'SEC_USER_AGENT not set; loads on AWS' } };
    }
    return { changed: true, publisherUpdated: null, version: ctx.now().toISOString().slice(0, 13) };
  },
  fetch: (ctx) => runSec(ctx),
  async normalize(raw, ctx) {
    const prev = (await ctx.rowsOf<SecLoan>('sec')) ?? [];
    const replaced = new Set(raw.replacedCiks);
    const byId = new Map<string, SecLoan>();
    for (const l of prev) if (!replaced.has(l.cik)) byId.set(l.id, l);
    for (const l of raw.loans) byId.set(l.id, l);
    for (const u of raw.unmatched) ctx.issue('sec_not_matched', u.id, `Not matched to a building: ${u.address}`);
    const rows = [...byId.values()].sort((a, b) => a.trust.localeCompare(b.trust) || a.assetNumber.localeCompare(b.assetNumber));
    const periods = rows.map((r) => r.periodEnd).filter((d): d is string => !!d).sort();
    return {
      rows,
      period: periods.length ? `Reporting periods ending ${periods[0]} to ${periods[periods.length - 1]}` : null,
      thresholds: `CMBS trusts' latest ABS-EE filing; first run capped at ${SEC_FIRST_RUN_CAP} filings; NYC properties only`,
      note: raw.partial ? `First load in progress: ${raw.cursor.queue.length} filings left; resumes next run` : null,
      cursor: raw.cursor as unknown as Record<string, unknown>,
      partial: raw.partial,
      skipCountCheck: true,
    };
  },
  validate(rows, ctx) {
    for (const l of rows) {
      if (l.balance != null && l.balance < 0) {
        ctx.issue('negative_balance', l.id, `balance ${l.balance}; stored as unknown`);
        l.balance = null;
      }
      for (const p of l.properties) {
        if (p.occupancy != null && (p.occupancy < 0 || p.occupancy > 1)) {
          ctx.issue('impossible_occupancy', l.id, `occupancy ${p.occupancy}; stored as unknown`);
          p.occupancy = null;
        }
      }
    }
    return rows;
  },
  changes(prev, next) {
    const old = new Map(prev.map((l) => [l.id, l.periodEnd]));
    const items: ChangeItem[] = [];
    for (const l of next) {
      const was = old.get(l.id);
      if (was === undefined || (l.periodEnd && was && l.periodEnd > was)) {
        items.push({
          kind: 'loan',
          bbl: l.properties.find((p) => p.bbl)?.bbl ?? null,
          date: l.periodEnd,
          label: `${was === undefined ? 'New loan in filings' : 'Reporting period advanced'}: ${l.properties[0]?.name ?? l.assetNumber} (${l.trust})`,
          ref: l.id,
        });
      }
    }
    return items;
  },
};
