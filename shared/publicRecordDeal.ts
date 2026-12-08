// Deal Desk "Start from the public record": the underwriting input for a building built from
// public facts only. Every field's quote is a line of the generated source text that names the
// record it came from, so the same grounding check a memo gets still applies.

import type { Building, BuildingReport, SecLoan, SecLoanProperty } from './records/types.js';
import type { DealFields, FieldKey, FieldValue, MemoExtraction, RentRollRow, Sourced } from './types.js';
import { FIELD_DEFS } from './types.js';

export const OTHER_TENANTS = 'Other tenants (not itemized in public filings)';

export interface PublicRecordInput {
  building: Building;
  /** Latest benchmarking report for the building, if any (occupancy in percent). */
  report?: BuildingReport | null;
  /** A securitized loan whose property matched this building, if any. */
  loan?: SecLoan | null;
  /** When the records snapshot was fetched (ISO). */
  fetchedAt?: string | null;
}

const bblText = (bbl: string) => `${bbl[0]}-${bbl.slice(1, 6)}-${bbl.slice(6)}`;

function loanProperty(loan: SecLoan | null | undefined, bbl: string): SecLoanProperty | null {
  if (!loan) return null;
  return loan.properties.find((p) => p.bbl === bbl) ?? (loan.properties.length === 1 ? loan.properties[0] : null);
}

export function extractionFromPublicRecord(i: PublicRecordInput): { extraction: MemoExtraction; sourceText: string; sourceLabel: string } {
  const b = i.building;
  const p = loanProperty(i.loan, b.bbl);
  const lines: string[] = [];
  const fields = Object.fromEntries(FIELD_DEFS.map((f) => [f.key, { value: null, quote: '', confidence: 'high' } satisfies Sourced<FieldValue>])) as DealFields;
  const put = (k: FieldKey, value: FieldValue | null, line: string) => {
    if (value == null || value === '') return;
    lines.push(line);
    fields[k] = { value, quote: line, confidence: 'high' };
  };
  const pluto = `City tax lot record (MapPLUTO), BBL ${bblText(b.bbl)}`;
  put('propertyName', b.address, `${pluto}: address ${b.address}`);
  put('address', `${b.address}, New York, NY${b.zip ? ` ${b.zip}` : ''}`, `${pluto}: address ${b.address}, ZIP ${b.zip ?? 'not published'}`);
  if (b.submarket) put('submarket', b.submarket, `Nearest SubNest submarket (approximate): ${b.submarket}`);
  put('buildingClass', b.bldgClass, `${pluto}: city building class ${b.bldgClass}`);
  put('stories', b.floors, `${pluto}: ${b.floors} floors`);
  put('yearBuilt', b.yearBuilt ? `${b.yearBuilt}${b.yearAltered ? ` / ${b.yearAltered}` : ''}` : null, `${pluto}: built ${b.yearBuilt}${b.yearAltered ? `, altered ${b.yearAltered}` : ''}`);

  const sec = i.loan && p ? `Securitized loan report (SEC EDGAR ABS-EE), trust ${i.loan.trust}, asset ${i.loan.assetNumber}, period ending ${i.loan.periodEnd ?? 'n/a'}` : null;
  if (sec && p?.rentableSf) put('rentableSf', p.rentableSf, `${sec}: rentable area ${p.rentableSf.toLocaleString('en-US')} SF`);
  else put('rentableSf', b.grossSf, `${pluto}: gross building area ${b.grossSf?.toLocaleString('en-US')} SF (gross, not rentable)`);
  if (sec && p?.noi != null) put('statedNoi', p.noi, `${sec}: most recent NOI ${Math.round(p.noi).toLocaleString('en-US')}${p.financialsDate ? ` as of ${p.financialsDate}` : ''}`);
  if (sec && p?.occupancy != null) put('statedOccupancy', Math.round(p.occupancy * 1000) / 10, `${sec}: occupancy ${(p.occupancy * 100).toFixed(1)}%`);
  else if (i.report?.occupancy != null)
    put('statedOccupancy', i.report.occupancy, `Energy benchmarking report (Local Law 84), ${i.report.year}: occupancy ${i.report.occupancy}%`);
  if (sec && p?.financialsDate) put('rentRollDate', p.financialsDate, `${sec}: financials as of ${p.financialsDate}`);

  const rentRoll: RentRollRow[] = [];
  const rsf = (fields.rentableSf.value as number | null) ?? null;
  const occPct = (fields.statedOccupancy.value as number | null) ?? null;
  const occ = occPct != null ? occPct / 100 : null;
  if (sec && p && p.tenants.length) {
    let listed = 0;
    p.tenants.forEach((t, n) => {
      const line = `${sec}: largest tenant ${n + 1}, ${t.name}, ${t.sf != null ? `${t.sf.toLocaleString('en-US')} SF` : 'SF not reported'}, lease ends ${t.leaseEnd ?? 'not reported'}`;
      lines.push(line);
      listed += t.sf ?? 0;
      rentRoll.push({ id: `pr-t${n + 1}`, suite: '', floor: '', tenant: t.name, vacant: false, sf: t.sf, rentPsf: null, leaseStart: null, leaseEnd: t.leaseEnd, quote: line, confidence: 'high', note: 'Rent not reported in public filings' });
    });
    if (rsf && occ != null) {
      const other = Math.round(rsf * occ - listed);
      if (other > 0) {
        const line = `Remainder: occupied area (${Math.round(rsf * occ).toLocaleString('en-US')} SF) less the itemized tenants`;
        lines.push(line);
        rentRoll.push({ id: 'pr-other', suite: '', floor: '', tenant: OTHER_TENANTS, vacant: false, sf: other, rentPsf: null, leaseStart: null, leaseEnd: null, quote: line, confidence: 'low', note: 'Computed, not reported' });
      }
      const vacant = Math.round(rsf * (1 - occ));
      if (vacant > 0) {
        const line = `Vacant: rentable area less occupied area (${vacant.toLocaleString('en-US')} SF)`;
        lines.push(line);
        rentRoll.push({ id: 'pr-vacant', suite: '', floor: '', tenant: 'Vacant', vacant: true, sf: vacant, rentPsf: null, leaseStart: null, leaseEnd: null, quote: line, confidence: 'low', note: 'Computed, not reported' });
      }
    }
  }
  const header = [`Built from the public record on ${(i.fetchedAt ?? new Date().toISOString()).slice(0, 10)}. Asking price, rents and expenses are not public: enter them.`];
  return { extraction: { fields, rentRoll }, sourceText: [...header, ...lines].join('\n'), sourceLabel: `Public record, BBL ${bblText(b.bbl)}` };
}
