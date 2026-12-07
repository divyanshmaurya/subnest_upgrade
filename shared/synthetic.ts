// Synthetic offering memos for the demo. Each deal is generated from a small spec with a
// seeded random generator, so the output is identical on every run. The memo text and its
// "extraction" come from the same generated rows, so every quote appears verbatim in the text
// by construction. All names, places and figures are invented.

import { addDays, addMonths } from './dates.js';
import type { MemoExtraction, RentRollRow } from './types.js';

export interface SyntheticSpec {
  id: string;
  name: string;
  address: string;
  submarket: string;
  buildingClass: string;
  yearBuilt: string;
  stories: number;
  floorPlate: number;
  /** Ground-floor retail suites (SF each); floor 1 is retail when present. */
  retail?: number[];
  /** In-place office rent at floor 2, $/SF/yr, rising by floorStep per floor. */
  baseRent: number;
  floorStep: number;
  retailRent?: number;
  vacancy: number;
  opexPsf: number;
  /** Cap rate the asking price is set at, on stated NOI. */
  askCap: number;
  seed: number;
  broker: string;
  seller: string;
  tenantKinds: string[];
  highlights: string[];
  location: string;
  /** Deliberate inconsistencies, so each memo has something to catch. */
  quirks?: { occupancyPts?: number; noiDelta?: number; grossDelta?: number; footnote?: { suiteIndex: number; text: string } };
}

export interface SyntheticDeal {
  spec: SyntheticSpec;
  text: string;
  extraction: MemoExtraction;
  title: string;
}

export const SYNTHETIC_AS_OF = '2026-12-01';

// ------------------------------------------------------------ helpers

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
const psf = (n: number) => `$${n.toFixed(2)}`;
const sf = (n: number) => n.toLocaleString('en-US');
const us = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`;

const STEMS = [
  'Ardwell', 'Brisken', 'Calvend', 'Dunmarrow', 'Elsby', 'Farrowind', 'Gellacott', 'Hesketh', 'Ilvane', 'Jessamor',
  'Kilbrandt', 'Lowenmere', 'Mirrowby', 'Nettlefold', 'Orsley', 'Pennacre', 'Quillan', 'Rothwen', 'Sallowmere', 'Tarnwick',
  'Ulverby', 'Vellacourt', 'Wexmoor', 'Yelverton', 'Zanderly', 'Ashcombe', 'Brennagh', 'Corvale', 'Dresmont', 'Edgeworthy',
  'Fenmoor', 'Gravelin', 'Harrowgale', 'Iskander', 'Kettleby', 'Linmouth', 'Marwick', 'Norhaven', 'Oxenhale', 'Pelworth',
];

const RETAIL_KINDS = ['Café LLC', 'Bakery & Provisions LLC', 'Fitness Studio LLC', 'Pharmacy Inc.'];

// -------------------------------------------------------------- generator

interface Row {
  suite: string;
  floor: string;
  tenant: string;
  sf: number;
  rent: number | null;
  start: string | null;
  end: string | null;
  foot?: number;
}

function generateRows(s: SyntheticSpec): Row[] {
  const r = rng(s.seed);
  const used = new Set<string>();
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const tenantName = (kinds: string[]) => {
    for (;;) {
      const stem = pick(STEMS);
      if (used.has(stem)) continue;
      used.add(stem);
      return `${stem} ${pick(kinds)}`;
    }
  };
  const lease = (): { start: string; end: string } => {
    // Start between Jan 2015 and Dec 2025 on the 1st; term 5 to 15 years; must run past the as-of date.
    for (;;) {
      const start = addMonths('2015-01-01', Math.floor(r() * 132));
      const years = 5 + Math.floor(r() * 11);
      const end = addDays(addMonths(start, years * 12), -1);
      if (end > addMonths(SYNTHETIC_AS_OF, 3)) return { start, end };
    }
  };
  const rentFor = (floor: number) => Math.round((s.baseRent + (floor - 2) * s.floorStep + (r() - 0.5) * 6) * 4) / 4;

  const rows: Row[] = [];
  let firstOffice = 1;
  if (s.retail?.length) {
    firstOffice = 2;
    s.retail.forEach((size, i) => {
      const l = lease();
      rows.push({ suite: `R${i + 1}`, floor: '1', tenant: tenantName(RETAIL_KINDS), sf: size, rent: Math.round(((s.retailRent ?? s.baseRent * 2) + (r() - 0.5) * 10) * 4) / 4, ...l });
    });
  }

  let f = firstOffice;
  while (f <= s.stories) {
    const roll = r();
    const suiteBase = f * 100;
    if (roll < s.vacancy) {
      rows.push({ suite: `${suiteBase}`, floor: `${f}`, tenant: 'Vacant', sf: s.floorPlate, rent: null, start: null, end: null });
      f += 1;
    } else if (roll < s.vacancy + 0.28 && f < s.stories) {
      // A tenant on two or three full floors.
      const span = f + 2 <= s.stories && r() < 0.35 ? 3 : 2;
      const l = lease();
      rows.push({ suite: `${suiteBase}`, floor: `${f}-${f + span - 1}`, tenant: tenantName(s.tenantKinds), sf: s.floorPlate * span, rent: rentFor(f + 1), ...l });
      f += span;
    } else if (roll < s.vacancy + 0.58) {
      // Split floor.
      const share = Math.round((0.4 + r() * 0.25) * s.floorPlate / 100) * 100;
      const l1 = lease();
      rows.push({ suite: `${suiteBase + 1}`, floor: `${f}`, tenant: tenantName(s.tenantKinds), sf: share, rent: rentFor(f), ...l1 });
      if (r() < 0.3) rows.push({ suite: `${suiteBase + 2}`, floor: `${f}`, tenant: 'Vacant', sf: s.floorPlate - share, rent: null, start: null, end: null });
      else {
        const l2 = lease();
        rows.push({ suite: `${suiteBase + 2}`, floor: `${f}`, tenant: tenantName(s.tenantKinds), sf: s.floorPlate - share, rent: rentFor(f), ...l2 });
      }
      f += 1;
    } else {
      const l = lease();
      rows.push({ suite: `${suiteBase}`, floor: `${f}`, tenant: tenantName(s.tenantKinds), sf: s.floorPlate, rent: rentFor(f), ...l });
      f += 1;
    }
  }
  if (s.quirks?.footnote) {
    const leased = rows.filter((x) => x.rent != null);
    const target = leased[Math.min(s.quirks.footnote.suiteIndex, leased.length - 1)];
    target.foot = 1;
  }
  return rows;
}

const rowLine = (x: Row) =>
  x.rent == null
    ? `${x.suite} | ${x.floor} | Vacant | ${sf(x.sf)} | — | — | — | —`
    : `${x.suite} | ${x.floor} | ${x.tenant}${x.foot ? ` (${x.foot})` : ''} | ${sf(x.sf)} | ${psf(x.rent)} | ${money(x.sf * x.rent)} | ${us(x.start!)} | ${us(x.end!)}`;

export function buildSyntheticDeal(s: SyntheticSpec): SyntheticDeal {
  const rows = generateRows(s);
  const rsf = rows.reduce((a, x) => a + x.sf, 0);
  const leasedSf = rows.filter((x) => x.rent != null).reduce((a, x) => a + x.sf, 0);
  const rollGross = rows.reduce((a, x) => a + (x.rent != null ? x.sf * x.rent : 0), 0);
  const q = s.quirks ?? {};
  const gross = Math.round(rollGross + (q.grossDelta ?? 0));
  const opex = Math.round((s.opexPsf * rsf) / 1000) * 1000;
  const noi = gross - opex + (q.noiDelta ?? 0);
  const price = Math.round(noi / s.askCap / 250_000) * 250_000;
  const occ = Math.round(((leasedSf / rsf) * 100 + (q.occupancyPts ?? 0)) * 10) / 10;
  const tenants = new Set(rows.filter((x) => x.rent != null).map((x) => x.tenant)).size;
  const lines = {
    name: `Property Name: ${s.name}`,
    address: `Address: ${s.address}`,
    submarket: `Submarket: ${s.submarket}`,
    cls: `Building Class: ${s.buildingClass}`,
    stories: `Stories: ${s.stories}`,
    year: `Year Built / Renovated: ${s.yearBuilt}`,
    rsf: `Rentable Area: ${sf(rsf)} RSF`,
    price: `Asking Price: ${money(price)}`,
    occ: `Leased: ${occ.toFixed(1)}%`,
    gross: `Gross Rental Revenue (in-place base rent, annualized): ${money(gross)}`,
    opex: `Total Operating Expenses (incl. real estate taxes): ${money(opex)}`,
    noi: `Net Operating Income: ${money(noi)}`,
    rr: 'RENT ROLL (as of December 1, 2026)',
  };
  const footnote = q.footnote ? `\n(1) ${q.footnote.text}` : '';
  const text = `CONFIDENTIAL OFFERING MEMORANDUM
SYNTHETIC SAMPLE DOCUMENT — GENERATED FOR A SOFTWARE DEMONSTRATION

${s.name.toUpperCase()}
${s.address} — ${s.submarket}
${s.stories}-Story ${s.buildingClass} | ${sf(rsf)} Rentable Square Feet

Exclusively offered by ${s.broker}
November 2026

1. EXECUTIVE SUMMARY

${s.broker} has been retained by ${s.seller} (the "Seller") to arrange the sale of the fee simple interest in ${s.name} (the "Property"), a ${s.stories}-story ${s.buildingClass.toLowerCase()} building in ${s.submarket.split(',')[0]}.

The Property is ${occ.toFixed(1)}% leased to ${tenants} tenants. The Property is offered at ${money(price)}, or ${money(price / rsf)} per rentable square foot.

2. INVESTMENT HIGHLIGHTS

${s.highlights.map((h) => `- ${h}`).join('\n')}

3. PROPERTY OVERVIEW

${lines.name}
${lines.address}
${lines.submarket}
${lines.cls}
${lines.stories}
${lines.year}
${lines.rsf}
Typical Floor Plate: ${sf(s.floorPlate)} RSF
Interest Offered: Fee simple

4. FINANCIAL SUMMARY (IN-PLACE, ANNUALIZED)

${lines.price}
${lines.occ}
${lines.gross}
${lines.opex}
${lines.noi}

5. ${lines.rr}

Suite | Floor | Tenant | RSF | Rent/RSF | Annual Rent | Lease Start | Lease Expiration
${rows.map(rowLine).join('\n')}
Total | | | ${sf(rsf)} | | ${money(rollGross)} | |
${footnote}

6. LOCATION

${s.location}

7. OFFERING PROCESS

Tours are available by appointment through ${s.broker}. Offers will be reviewed on a rolling basis.

DISCLAIMER: This document is synthetic. It was generated as sample data for a software demonstration. All names, addresses, parties and figures are invented. Any resemblance to actual persons, companies or properties is coincidental.
`;

  const field = <T,>(value: T, quote: string) => ({ value, quote, confidence: 'high' as const });
  const rentRoll: RentRollRow[] = rows.map((x, i) => ({
    id: `rr-${i + 1}`,
    suite: x.suite,
    floor: x.floor,
    tenant: x.tenant,
    vacant: x.rent == null,
    sf: x.sf,
    rentPsf: x.rent,
    leaseStart: x.start,
    leaseEnd: x.end,
    quote: rowLine(x),
    confidence: x.foot ? 'low' : 'high',
    ...(x.foot && q.footnote ? { note: `Footnote (1): ${q.footnote.text}` } : {}),
  }));

  const extraction: MemoExtraction = {
    fields: {
      propertyName: field(s.name, lines.name),
      address: field(s.address, lines.address),
      submarket: field(s.submarket, lines.submarket),
      buildingClass: field(s.buildingClass, lines.cls),
      stories: field(s.stories, lines.stories),
      yearBuilt: field(s.yearBuilt, lines.year),
      askingPrice: field(price, lines.price),
      rentableSf: field(rsf, lines.rsf),
      statedNoi: field(noi, lines.noi),
      grossRent: field(gross, lines.gross),
      operatingExpenses: field(opex, lines.opex),
      statedOccupancy: field(occ, lines.occ),
      rentRollDate: field(SYNTHETIC_AS_OF, lines.rr),
    },
    rentRoll,
  };
  return { spec: s, text, extraction, title: `${s.name} — Offering Memorandum (synthetic)` };
}
