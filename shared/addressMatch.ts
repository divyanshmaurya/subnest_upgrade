// Address matching the way people type. The city (PLUTO) writes "529 5 AVENUE",
// "250 WEST 57 STREET", "1330 AVENUE OF THE AMERICAS" or "1330 6 AVENUE"; people type
// "529 Fifth Ave", "250 W. 57th St., Suite 1200, New York, NY 10107". Both sides go through
// the same normalizer, so matching is a lookup on the street plus a house-number test.

export interface ParsedAddress {
  /** House number range; a single number has lo === hi. Null when the text has no number. */
  lo: number | null;
  hi: number | null;
  /** Canonical street, e.g. "WEST 57 STREET", "6 AVENUE", "ROCKEFELLER PLAZA". */
  street: string;
  /** Canonical full address, e.g. "250 WEST 57 STREET" or "1-11 WEST 34 STREET". */
  normalized: string;
}

const UNITS: Record<string, number> = {
  ZERO: 0, ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5, SIX: 6, SEVEN: 7, EIGHT: 8, NINE: 9,
  TEN: 10, ELEVEN: 11, TWELVE: 12, THIRTEEN: 13, FOURTEEN: 14, FIFTEEN: 15, SIXTEEN: 16,
  SEVENTEEN: 17, EIGHTEEN: 18, NINETEEN: 19,
  FIRST: 1, SECOND: 2, THIRD: 3, FOURTH: 4, FIFTH: 5, SIXTH: 6, SEVENTH: 7, EIGHTH: 8, NINTH: 9,
  TENTH: 10, ELEVENTH: 11, TWELFTH: 12, THIRTEENTH: 13, FOURTEENTH: 14, FIFTEENTH: 15,
  SIXTEENTH: 16, SEVENTEENTH: 17, EIGHTEENTH: 18, NINETEENTH: 19,
};
const TENS: Record<string, number> = {
  TWENTY: 20, THIRTY: 30, FORTY: 40, FIFTY: 50, SIXTY: 60, SEVENTY: 70, EIGHTY: 80, NINETY: 90,
  TWENTIETH: 20, THIRTIETH: 30, FORTIETH: 40, FIFTIETH: 50, SIXTIETH: 60, SEVENTIETH: 70,
  EIGHTIETH: 80, NINETIETH: 90,
};
const TENS_ORDINAL = new Set(['TWENTIETH', 'THIRTIETH', 'FORTIETH', 'FIFTIETH', 'SIXTIETH', 'SEVENTIETH', 'EIGHTIETH', 'NINETIETH']);

const DIRECTIONS: Record<string, string> = { W: 'WEST', E: 'EAST', N: 'NORTH', S: 'SOUTH', WEST: 'WEST', EAST: 'EAST', NORTH: 'NORTH', SOUTH: 'SOUTH' };

const SUFFIXES: Record<string, string> = {
  STREET: 'STREET', STR: 'STREET', STRT: 'STREET',
  AVENUE: 'AVENUE', AVE: 'AVENUE', AV: 'AVENUE', AVN: 'AVENUE', AVNUE: 'AVENUE',
  PLACE: 'PLACE', PL: 'PLACE',
  BOULEVARD: 'BOULEVARD', BLVD: 'BOULEVARD', BLV: 'BOULEVARD',
  PLAZA: 'PLAZA', PLZ: 'PLAZA', PLZA: 'PLAZA',
  SQUARE: 'SQUARE', SQ: 'SQUARE',
  ROAD: 'ROAD', RD: 'ROAD',
  DRIVE: 'DRIVE', DR: 'DRIVE',
  LANE: 'LANE', LN: 'LANE',
  TERRACE: 'TERRACE', TER: 'TERRACE',
  COURT: 'COURT', CT: 'COURT',
  PARKWAY: 'PARKWAY', PKWY: 'PARKWAY',
  SLIP: 'SLIP', ALLEY: 'ALLEY',
};
const STREET_SUFFIXES = new Set(Object.values(SUFFIXES));

/** Unit, suite and floor markers: everything from here on is dropped. */
const UNIT_RE = /\s(?:SUITE|STE|FLOOR|FL|FLR|APT|APARTMENT|UNIT|RM|ROOM|PH|PENTHOUSE|#)(?:\s|\d|$).*$/;
const CITY_TAIL_RE = /\s(?:NEW YORK|NYC|MANHATTAN)(?:\s+(?:NY|NEW YORK))?(?:\s+\d{5}(?:-\d{4})?)?\s*$/;

/** Read a run of number words starting at i: "FIFTY SEVENTH" → 57, "ONE HUNDRED TWENTY FIFTH" → 125. */
function readNumberWords(t: string[], i: number): { value: number; next: number } | null {
  let j = i;
  let value = 0;
  let any = false;
  // hundreds: "ONE HUNDRED", "HUNDREDTH"
  if (UNITS[t[j]] != null && (t[j + 1] === 'HUNDRED' || t[j + 1] === 'HUNDREDTH')) {
    value = UNITS[t[j]] * 100;
    any = true;
    const ordinal = t[j + 1] === 'HUNDREDTH';
    j += 2;
    if (ordinal) return { value, next: j };
    if (t[j] === 'AND') j++;
  } else if (t[j] === 'HUNDREDTH') {
    return { value: 100, next: j + 1 };
  }
  if (TENS[t[j]] != null) {
    value += TENS[t[j]];
    any = true;
    const ordinal = TENS_ORDINAL.has(t[j]);
    j++;
    if (!ordinal && UNITS[t[j]] != null && UNITS[t[j]] < 10 && UNITS[t[j]] > 0) {
      value += UNITS[t[j]];
      j++;
    }
  } else if (UNITS[t[j]] != null) {
    value += UNITS[t[j]];
    any = true;
    j++;
  }
  return any ? { value, next: j } : null;
}

function cleanText(raw: string): string {
  let s = ` ${raw.toUpperCase()} `;
  // Only the first comma-separated part is the street line; the rest is city/state/zip/unit.
  const firstComma = s.indexOf(',');
  if (firstComma >= 0) s = s.slice(0, firstComma) + ' ';
  s = s.replace(/[.'’]/g, '').replace(/#/g, ' # ').replace(/[^A-Z0-9#\-\s/]/g, ' ').replace(/\s+/g, ' ');
  s = s.replace(UNIT_RE, ' ');
  s = s.replace(/\s\d{5}(?:-\d{4})?\s*$/, ' ');
  s = s.replace(/\sNY\s*$/, ' ');
  s = s.replace(CITY_TAIL_RE, ' ');
  return s.trim().replace(/\s+/g, ' ');
}

/** Parse and canonicalize one address. Returns null when nothing street-like is left. */
export function parseAddress(raw: string): ParsedAddress | null {
  if (!raw) return null;
  const s = cleanText(raw);
  if (!s) return null;
  let tokens = s.split(' ');
  let lo: number | null = null;
  let hi: number | null = null;
  const m = /^(\d+)[A-Z]?(?:\s*(?:-|TO|THRU)\s*(\d+)[A-Z]?)?$/.exec(tokens[0]);
  if (m) {
    lo = Number(m[1]);
    hi = m[2] != null ? Number(m[2]) : lo;
    if (hi < lo) hi = lo;
    tokens = tokens.slice(1);
  }
  // "1 - 11 WEST 34 ST" typed with spaces
  if (lo != null && lo === hi && (tokens[0] === '-' || tokens[0] === 'TO') && /^\d+$/.test(tokens[1] ?? '')) {
    const h = Number(tokens[1]);
    if (h >= lo) hi = h;
    tokens = tokens.slice(2);
  }
  // "One Penn Plaza": a written-out house number, only when a street follows it.
  if (lo == null) {
    const w = readNumberWords(tokens, 0);
    if (w && w.next < tokens.length && !/(?:ST|ND|RD|TH)$/.test(tokens[w.next - 1])) {
      lo = hi = w.value;
      tokens = tokens.slice(w.next);
    }
  }
  // Hyphens inside street words ("FIFTY-SEVENTH") become spaces.
  tokens = tokens.flatMap((t) => t.split('-')).filter((t) => t && t !== '-' && t !== '/');

  const out: string[] = [];
  for (let i = 0; i < tokens.length; ) {
    const t = tokens[i];
    // ordinal digits: 57TH, 1ST, 2ND, 3RD
    const ord = /^(\d+)(?:ST|ND|RD|TH)$/.exec(t);
    if (ord) {
      out.push(String(Number(ord[1])));
      i++;
      continue;
    }
    if (/^\d+$/.test(t)) {
      out.push(String(Number(t)));
      i++;
      continue;
    }
    const words = readNumberWords(tokens, i);
    if (words) {
      out.push(String(words.value));
      i = words.next;
      continue;
    }
    out.push(t);
    i++;
  }

  // Second pass: directions, suffixes, ST vs SAINT.
  const fin: string[] = [];
  for (let i = 0; i < out.length; i++) {
    const t = out[i];
    const prev = fin[fin.length - 1];
    if (t === 'ST' || t === 'SAINT') {
      const nextIsWord = i + 1 < out.length && !DIRECTIONS[out[i + 1]];
      const prevIsNumber = prev != null && /^\d+$/.test(prev);
      if (t === 'SAINT' || (!prevIsNumber && nextIsWord)) fin.push('ST');
      else fin.push('STREET');
      continue;
    }
    if (DIRECTIONS[t]) {
      fin.push(DIRECTIONS[t]);
      continue;
    }
    if (SUFFIXES[t]) {
      fin.push(SUFFIXES[t]);
      continue;
    }
    fin.push(t);
  }

  let street = fin.join(' ');
  // Avenue of the Americas is Sixth Avenue.
  street = street.replace(/\bAVENUE OF (?:THE )?AMERICAS\b/, '6 AVENUE');
  // "AVENUE 6" is never Manhattan usage but people do not type it either; leave as is.
  street = street.replace(/\bROCKEFELLER (?:CENTER|CTR)\b/, 'ROCKEFELLER PLAZA');
  street = street.replace(/\s+/g, ' ').trim();
  if (!street) return null;
  const num = lo == null ? '' : lo === hi ? `${lo} ` : `${lo}-${hi} `;
  return { lo, hi, street, normalized: `${num}${street}` };
}

/** Canonical form of an address, e.g. "529 Fifth Ave" → "529 5 AVENUE". Empty string if unparseable. */
export function normalizeAddress(raw: string): string {
  return parseAddress(raw)?.normalized ?? '';
}

/** Street without a trailing type word, so "529 Fifth" can still find "529 5 AVENUE". */
function streetBase(street: string): string {
  const parts = street.split(' ');
  if (parts.length > 1 && STREET_SUFFIXES.has(parts[parts.length - 1])) return parts.slice(0, -1).join(' ');
  if (parts.length > 2 && DIRECTIONS[parts[parts.length - 1]] && STREET_SUFFIXES.has(parts[parts.length - 2])) {
    return [...parts.slice(0, -2), parts[parts.length - 1]].join(' ');
  }
  return street;
}

export interface IndexedBuilding {
  bbl: string;
  address: string;
  parsed: ParsedAddress;
}

export interface AddressIndex {
  byStreet: Map<string, IndexedBuilding[]>;
  byBase: Map<string, Set<string>>;
  all: IndexedBuilding[];
}

export function buildAddressIndex(buildings: { bbl: string; address: string }[]): AddressIndex {
  const byStreet = new Map<string, IndexedBuilding[]>();
  const byBase = new Map<string, Set<string>>();
  const all: IndexedBuilding[] = [];
  for (const b of buildings) {
    const parsed = parseAddress(b.address);
    if (!parsed) continue;
    const e: IndexedBuilding = { bbl: b.bbl, address: b.address, parsed };
    all.push(e);
    const list = byStreet.get(parsed.street) ?? [];
    list.push(e);
    byStreet.set(parsed.street, list);
    const base = streetBase(parsed.street);
    const set = byBase.get(base) ?? new Set<string>();
    set.add(parsed.street);
    byBase.set(base, set);
  }
  return { byStreet, byBase, all };
}

/** Largest gap between house numbers that still counts as "the same building, another number". */
const NEAR_NUMBER = 10;

/**
 * Match typed text to one building. Score 1 = exact number on the same street; 0.9 = the number
 * falls in a recorded range (or ranges overlap); 0.8 = the same, found without the street type
 * word; down to 0.5 = nearest same-side number on the street within 10. Null when nothing fits.
 */
export function matchAddress(index: AddressIndex, raw: string): { bbl: string; score: number } | null {
  const q = parseAddress(raw);
  if (!q || q.lo == null || q.hi == null) return null;
  const streets: { street: string; penalty: number }[] = [];
  if (index.byStreet.has(q.street)) streets.push({ street: q.street, penalty: 0 });
  else {
    const base = streetBase(q.street);
    for (const s of index.byBase.get(base) ?? []) streets.push({ street: s, penalty: 0.1 });
  }
  let best: { bbl: string; score: number } | null = null;
  const consider = (bbl: string, score: number) => {
    if (!best || score > best.score) best = { bbl, score };
  };
  for (const { street, penalty } of streets) {
    for (const e of index.byStreet.get(street) ?? []) {
      const p = e.parsed;
      if (p.lo == null || p.hi == null) continue;
      if (p.lo === q.lo && p.hi === q.hi) consider(e.bbl, 1 - penalty);
      else if (q.lo <= p.hi && q.hi >= p.lo) consider(e.bbl, 0.9 - penalty);
      else {
        const dist = Math.min(Math.abs(q.lo - p.lo), Math.abs(q.lo - p.hi), Math.abs(q.hi - p.lo), Math.abs(q.hi - p.hi));
        if (dist <= NEAR_NUMBER && dist % 2 === 0) consider(e.bbl, 0.7 - penalty - dist / 50);
      }
    }
  }
  return best;
}

/** Type-ahead: prefix matches first, then contains, on the normalized address. A BBL matches too. */
export function searchBuildings(
  index: AddressIndex,
  query: string,
  limit = 10,
): { bbl: string; address: string; score: number }[] {
  const raw = query.trim();
  if (!raw) return [];
  const digits = raw.replace(/\D/g, '');
  const qn = parseAddress(raw)?.normalized ?? '';
  const qu = raw.toUpperCase().replace(/\s+/g, ' ');
  const hits: { bbl: string; address: string; score: number }[] = [];
  for (const e of index.all) {
    let score = 0;
    const n = e.parsed.normalized;
    if (digits.length >= 4 && /^[\d\s/-]+$/.test(raw) && e.bbl.startsWith(digits)) score = digits.length === 10 ? 1 : 0.85;
    else if (qn && n === qn) score = 1;
    else if (qn && n.startsWith(qn)) score = 0.9;
    else if (e.address.toUpperCase().startsWith(qu)) score = 0.85;
    else if (qn && n.includes(qn)) score = 0.6;
    else if (e.address.toUpperCase().includes(qu)) score = 0.5;
    if (score > 0) hits.push({ bbl: e.bbl, address: e.address, score });
  }
  hits.sort((a, b) => b.score - a.score || a.address.localeCompare(b.address));
  return hits.slice(0, Math.max(0, limit));
}

// ---------------------------------------------------------------------- BBL

const BOROUGHS: Record<string, number> = {
  '1': 1, MN: 1, MANHATTAN: 1, 'NEW YORK': 1,
  '2': 2, BX: 2, BRONX: 2,
  '3': 3, BK: 3, BROOKLYN: 3, KINGS: 3,
  '4': 4, QN: 4, QUEENS: 4,
  '5': 5, SI: 5, 'STATEN ISLAND': 5, RICHMOND: 5,
};

/** Borough + block + lot → 10-digit BBL ("1" + 5-digit block + 4-digit lot). Null if out of range. */
export function normalizeBbl(borough: string | number, block: string | number, lot: string | number): string | null {
  const b = BOROUGHS[String(borough).trim().toUpperCase()];
  const bl = Number(String(block).trim());
  const lt = Number(String(lot).trim());
  if (!b || !Number.isInteger(bl) || !Number.isInteger(lt) || bl < 1 || bl > 99999 || lt < 1 || lt > 9999) return null;
  return `${b}${String(bl).padStart(5, '0')}${String(lt).padStart(4, '0')}`;
}

/** Parse "1012340056", "1-01234-0056", "1/1234/56" or "1 1234 56". */
export function parseBbl(raw: string | number): { borough: number; block: number; lot: number; bbl: string } | null {
  const s = String(raw).trim();
  let parts: string[] | null = null;
  if (/^\d{10}$/.test(s)) parts = [s.slice(0, 1), s.slice(1, 6), s.slice(6)];
  else if (/^\d{10}\.0+$/.test(s)) parts = [s.slice(0, 1), s.slice(1, 6), s.slice(6, 10)];
  else {
    const m = /^(\d)\s*[-/\s]\s*(\d{1,5})\s*[-/\s]\s*(\d{1,4})$/.exec(s);
    if (m) parts = [m[1], m[2], m[3]];
  }
  if (!parts) return null;
  const bbl = normalizeBbl(parts[0], parts[1], parts[2]);
  if (!bbl) return null;
  return { borough: Number(parts[0]), block: Number(parts[1]), lot: Number(parts[2]), bbl };
}
