/**
 * The building memo (/app/memo/<bbl>): one or two printed pages built only from the public
 * records the app holds. Pure: the page renders this model, and the test checks it.
 *
 * Every section carries its source line (dataset and date); a section appears only when its
 * source has something on this building; a missing fact reads "Not in the public record".
 */
import { nearbyComps, type CompsResult } from './comps.js';
import { screenConversion } from './conversionScreen.js';
import { fmtDate, fmtInt, fmtMoney, fmtMoneyShort } from './format.js';
import type { Building, BuildingReport, FacadeFiling, LienNotice, Manifest, ManifestSource, PropertyCharge, RecordedDocument, RecordedSale, RecordSourceId, SecLoan, StorefrontSummary, ViolationSummary, MarketRates } from './records/types.js';
import { DEFAULT_SIGNAL_POINTS, scoreTargets, type FiredSignal } from './targetSignals.js';

export const NOT_IN_RECORD = 'Not in the public record';

export interface MemoFact {
  label: string;
  value: string;
}
export interface MemoTable {
  columns: string[];
  rows: string[][];
}
export interface MemoSection {
  id: 'building' | 'ownership' | 'loan' | 'operating' | 'target' | 'comps' | 'sources';
  title: string;
  /** Dataset names and dates behind every number in the section. */
  source: string;
  facts: MemoFact[];
  table?: MemoTable;
  lines: string[];
}
export interface MemoSourceRow {
  name: string;
  publisher: string;
  url: string;
  updated: string;
  period: string;
}
export interface MemoModel {
  bbl: string;
  address: string;
  subtitle: string;
  /** Today, printed. */
  date: string;
  /** The manifest's date: "Public records as of …". */
  asOf: string;
  sections: MemoSection[];
  sources: MemoSourceRow[];
}

export interface MemoInput {
  building: Building;
  manifest: Manifest | null;
  documents: RecordedDocument[];
  reports: BuildingReport[];
  loans: SecLoan[];
  liens: LienNotice[];
  charges: PropertyCharge[];
  storefronts: StorefrontSummary[];
  facades: FacadeFiling[];
  violations: ViolationSummary[];
  sales: RecordedSale[];
  byBbl: Map<string, Building>;
  rates: MarketRates | null;
  loaded: Set<RecordSourceId>;
  /** ISO timestamp. */
  now: string;
}

const CLASS_TEXT: Record<string, string> = { office: 'Office', retail: 'Retail', mixed_use: 'Mixed use', hotel: 'Hotel', multifamily: 'Multifamily', industrial: 'Industrial', other: 'Other' };

const v = (s: string | null | undefined) => (s && s !== '—' ? s : NOT_IN_RECORD);
const money = (n: number | null | undefined) => v(n != null && n > 0 ? fmtMoney(n) : null);
const sf = (n: number | null | undefined) => v(n != null && n > 0 ? `${fmtInt(n)} SF` : null);

function sourceLine(m: Manifest | null, ids: RecordSourceId[]): string {
  const parts: string[] = [];
  for (const id of ids) {
    const s = m?.sources.find((x) => x.id === id);
    if (!s) continue;
    const date = s.publisherUpdated ? `updated ${fmtDate(s.publisherUpdated)}` : s.lastFetch ? `fetched ${fmtDate(s.lastFetch)}` : null;
    parts.push([s.name, date, s.period].filter(Boolean).join(', '));
  }
  return parts.join('; ') || 'Public records';
}

function sourceRow(s: ManifestSource): MemoSourceRow {
  return {
    name: s.name,
    publisher: s.publisher,
    url: s.url,
    updated: s.publisherUpdated ? fmtDate(s.publisherUpdated) : s.lastFetch ? `fetched ${fmtDate(s.lastFetch)}` : NOT_IN_RECORD,
    period: s.period ?? '',
  };
}

export function buildMemo(input: MemoInput): MemoModel {
  const b = input.building;
  const m = input.manifest;
  const sections: MemoSection[] = [];
  const used = new Set<RecordSourceId>(['pluto']);

  // ---- building
  const maxFar = Math.max(b.residFar ?? 0, b.commFar ?? 0, b.facilFar ?? 0) || null;
  const unused = maxFar && b.builtFar != null && b.lotArea ? Math.max(0, (maxFar - b.builtFar) * b.lotArea) : null;
  const loans = input.loans.filter((l) => l.properties.some((p) => p.bbl === b.bbl));
  const loanProp = loans[0]?.properties.find((p) => p.bbl === b.bbl) ?? null;
  sections.push({
    id: 'building',
    title: 'Building',
    source: sourceLine(m, ['pluto']),
    facts: [
      { label: 'Type', value: `${CLASS_TEXT[b.assetClass] ?? b.assetClass}${b.subtype ? ` (${b.subtype})` : ''}` },
      { label: 'BBL', value: `${b.bbl.slice(0, 1)}-${b.bbl.slice(1, 6)}-${b.bbl.slice(6)}` },
      { label: 'Gross SF (city record)', value: sf(b.grossSf) },
      ...(loanProp?.rentableSf ? [{ label: 'Rentable SF (reported in the loan filing)', value: sf(loanProp.rentableSf) }] : []),
      { label: 'Year built', value: v(b.yearBuilt ? String(b.yearBuilt) : null) },
      { label: 'Floors', value: v(b.floors ? String(b.floors) : null) },
      { label: 'Building class (city)', value: v(b.bldgClass) },
      { label: 'Office / retail SF', value: `${sf(b.officeSf)} / ${sf(b.retailSf)}` },
      { label: 'Zoning', value: v(b.zoning) },
      { label: 'Lot area', value: sf(b.lotArea) },
      { label: 'Unused floor area', value: v(unused == null ? null : unused < 1 ? 'None (built FAR at or above the largest allowed)' : `${fmtInt(Math.round(unused))} SF`) },
      { label: 'Built FAR / largest allowed', value: v(b.builtFar != null && maxFar ? `${b.builtFar} / ${maxFar}` : null) },
      { label: 'Assessed value (city)', value: money(b.assessedTotal) },
      { label: 'Landmark / historic district', value: [b.landmark, b.historicDistrict].filter(Boolean).join(' · ') || 'Neither' },
    ],
    lines: [],
  });

  // ---- ownership and transactions
  const docs = input.documents
    .filter((d) => d.bbl === b.bbl && (d.docClass === 'deed' || d.docClass === 'mortgage'))
    .sort((a, c) => (c.recordedOn ?? c.documentDate ?? '').localeCompare(a.recordedOn ?? a.documentDate ?? ''));
  const lastDeed = docs.find((d) => d.docClass === 'deed');
  const mortgages = docs.filter((d) => d.docClass === 'mortgage').slice(0, 6);
  if (b.owner || docs.length) {
    if (docs.length) used.add('acris');
    sections.push({
      id: 'ownership',
      title: 'Ownership and transactions',
      source: sourceLine(m, docs.length ? ['pluto', 'acris'] : ['pluto']),
      facts: [
        { label: 'Owner as recorded', value: v(b.owner) },
        {
          label: 'Last recorded sale',
          value: lastDeed
            ? `${fmtDate(lastDeed.recordedOn ?? lastDeed.documentDate)}, ${lastDeed.amount ? fmtMoney(lastDeed.amount) : 'no amount recorded'}${lastDeed.amount && b.grossSf ? `, ${fmtMoney(Math.round(lastDeed.amount / b.grossSf))} per gross SF` : ''}`
            : NOT_IN_RECORD,
        },
      ],
      table: mortgages.length
        ? {
            columns: ['Recorded', 'Amount', 'Lender (as recorded)', 'Document type'],
            rows: mortgages.map((d) => [fmtDate(d.recordedOn ?? d.documentDate), d.amount ? fmtMoney(d.amount) : 'No amount recorded', d.party2.slice(0, 2).join('; ') || NOT_IN_RECORD, d.docLabel]),
          }
        : undefined,
      lines: mortgages.length ? ['Recorded mortgages do not state a maturity date.'] : ['No mortgage in the snapshot (it holds large documents from recent years only).'],
    });
  }

  // ---- securitized loan
  if (loans.length) {
    used.add('sec');
    const l = loans[0];
    const p = l.properties.find((x) => x.bbl === b.bbl) ?? l.properties[0];
    sections.push({
      id: 'loan',
      title: 'Securitized loan',
      source: sourceLine(m, ['sec']),
      facts: [
        { label: 'Trust', value: l.trust },
        { label: 'Balance in this trust', value: v(l.balance != null ? fmtMoneyShort(l.balance) : null) },
        { label: 'Rate', value: v(l.rate != null ? `${(l.rate * 100).toFixed(2)}%` : null) },
        { label: 'Maturity', value: v(l.maturity ? fmtDate(l.maturity) : null) },
        { label: 'Servicer status', value: `${v(l.paymentStatusLabel ?? l.paymentStatus)}${l.specialServicingDate ? `; special servicing since ${fmtDate(l.specialServicingDate)}` : '; no special servicing transfer reported'}` },
        { label: 'Largest tenant (reported)', value: v(p?.tenants[0] ? `${p.tenants[0].name}${p.tenants[0].leaseEnd ? `, lease ends ${fmtDate(p.tenants[0].leaseEnd)}` : ''}` : null) },
        { label: 'Occupancy (reported)', value: v(p?.occupancy != null ? `${Math.round(p.occupancy * 100)}%` : null) },
        { label: 'Coverage (DSCR)', value: v(p?.dscr != null ? `${p.dscr.toFixed(2)}x` : null) },
        { label: 'Reporting period ending', value: v(l.periodEnd ? fmtDate(l.periodEnd) : null) },
      ],
      lines: loans.length > 1 ? [`${loans.length} loan pieces in public filings; the first is shown. It can be part of a larger loan.`] : [],
    });
  }

  // ---- operating signals
  const report = input.reports.filter((r) => r.bbl === b.bbl).sort((a, c) => c.year - a.year)[0];
  const viol = input.violations.find((x) => x.bbl === b.bbl);
  const facade = input.facades.find((x) => x.bbl === b.bbl);
  const latestStoreYear = input.storefronts.reduce((mx, s) => Math.max(mx, s.year), 0);
  const store = input.storefronts.find((x) => x.bbl === b.bbl && x.year === latestStoreYear);
  const charge = input.charges.find((x) => x.bbl === b.bbl);
  const liens = input.liens.filter((x) => x.bbl === b.bbl);
  const op: MemoFact[] = [];
  const opIds: RecordSourceId[] = [];
  if (report) {
    opIds.push('benchmarking');
    op.push({ label: `Occupancy, ${report.year} (self-reported)`, value: v(report.occupancy != null ? `${report.occupancy}%` : null) });
    op.push({ label: 'ENERGY STAR score', value: v(report.energyStar != null ? String(report.energyStar) : null) });
  }
  if (viol) {
    opIds.push('violations');
    op.push({ label: 'Open ECB violations', value: `${viol.open}${viol.balanceDue ? `, ${fmtMoney(viol.balanceDue)} due` : ''}` });
  }
  if (facade) {
    opIds.push('facades');
    op.push({ label: 'Latest facade filing', value: `${facade.status}${facade.filed ? ` (${fmtDate(facade.filed)})` : ''}` });
  }
  if (store) {
    opIds.push('storefronts');
    op.push({ label: `Storefronts, ${store.year}`, value: `${store.storefronts} registered, ${store.vacant} reported vacant` });
  }
  if (charge) {
    opIds.push('charges');
    op.push({ label: 'City charges past due', value: `${fmtMoney(charge.pastDue)}${charge.extractDate ? ` (extract ${fmtDate(charge.extractDate)})` : ''}` });
  }
  if (liens.length) {
    opIds.push('liens');
    op.push({ label: 'Lien sale lists', value: liens.map((x) => `${fmtDate(x.month)}${x.waterOnly ? ' (water only)' : ''}`).join('; ') });
  }
  if (op.length) {
    opIds.forEach((id) => used.add(id));
    sections.push({ id: 'operating', title: 'Operating signals', source: sourceLine(m, opIds), facts: op, lines: [] });
  }

  // ---- target score, signals and conversion screen
  const scored = scoreTargets(
    {
      buildings: [b],
      documents: input.documents.filter((d) => d.bbl === b.bbl),
      reports: input.reports.filter((r) => r.bbl === b.bbl),
      loans,
      liens: input.liens,
      charges: input.charges.filter((c) => c.bbl === b.bbl),
      storefronts: input.storefronts,
      facades: input.facades.filter((f) => f.bbl === b.bbl),
      rates: input.rates,
      now: input.now,
      loaded: input.loaded,
    },
    { assetClasses: [], areas: [], minSf: null, maxSf: null, yearBuiltMin: null, yearBuiltMax: null },
    DEFAULT_SIGNAL_POINTS,
  );
  const row = scored.ranked[0];
  const conv = screenConversion(b);
  const signalRows = (row?.signals ?? []).map((s: FiredSignal) => [s.label, `+${s.points}`, s.detail, `${s.source}${s.date ? `, ${fmtDate(s.date)}` : ''}`]);
  sections.push({
    id: 'target',
    title: 'Target score and conversion screen',
    source: 'Signals: the source named on each row (default weights). Conversion: PLUTO fields and the City of Yes screening rules.',
    facts: [
      { label: 'Target score (of 100)', value: row ? String(row.score) : '0, no signal fired' },
      { label: 'Conversion screen', value: conv.eligible ? `Passes; physical score ${conv.score} of 100` : `Does not pass: ${conv.failed.join('; ') || 'eligibility could not be confirmed'}` },
    ],
    table: signalRows.length ? { columns: ['Signal', 'Points', 'Fact', 'Source and date'], rows: signalRows } : undefined,
    lines: [
      `Conversion factor scores: ${conv.factors.map((f) => `${f.label} ${f.points}/${f.max} (${f.value})`).join('; ')}.`,
      ...(scored.skipped.length ? [`Left out because their source has not loaded: ${scored.skipped.map((s) => s.label).join(', ')}.`] : []),
      'Screening rule. Confirm with counsel.',
    ],
  });

  // ---- comparable sales
  const comps: CompsResult = nearbyComps(b, input.sales, input.byBbl, input.now);
  if (comps.comps.length) {
    used.add('sales');
    sections.push({
      id: 'comps',
      title: 'Comparable sales nearby',
      source: sourceLine(m, ['sales', 'pluto']),
      facts: [{ label: `Median $/SF (${comps.count} sale${comps.count === 1 ? '' : 's'} within ${comps.radiusMiles} mi since ${fmtDate(comps.since)})`, value: comps.medianPpsf != null ? fmtMoney(Math.round(comps.medianPpsf)) : NOT_IN_RECORD }],
      table: {
        columns: ['Address', 'Date', 'Price', 'Gross SF', '$/SF', 'Distance'],
        rows: comps.comps.slice(0, 5).map((c) => [c.address, fmtDate(c.date), fmtMoneyShort(c.price), `${fmtInt(c.grossSf)}${c.sfSource === 'city record' ? '*' : ''}`, fmtMoney(Math.round(c.ppsf)), `${c.miles.toFixed(2)} mi`]),
      },
      lines: [comps.armsLengthNote, ...(comps.comps.slice(0, 5).some((c) => c.sfSource === 'city record') ? ['* Gross SF from the city record for the lot.'] : [])],
    });
  }

  const sources = (m?.sources ?? []).filter((s) => used.has(s.id as RecordSourceId)).map(sourceRow);
  sections.push({ id: 'sources', title: 'Sources', source: 'Data page manifest', facts: [], lines: [] });

  return {
    bbl: b.bbl,
    address: b.address,
    subtitle: [b.submarket ? `${b.submarket} (approx.)` : 'Manhattan', b.zip].filter(Boolean).join(' · '),
    date: fmtDate(input.now.slice(0, 10)),
    asOf: m?.generatedAt ? fmtDate(m.generatedAt) : NOT_IN_RECORD,
    sections,
    sources,
  };
}
