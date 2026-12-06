// Safeguards that check the model's work against the inputs:
// - quoteAppearsIn: is an extracted quote really in the document?
// - checkNumbersGrounded: does generated text contain any number that was not in its input?

function normalizeText(s: string): string {
  return s
    .normalize('NFKC')
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‐-―−]/g, '-')
    .replace(/[|│]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** True if the quote appears in the text, ignoring whitespace, case, table pipes and quote/dash styles. */
export function quoteAppearsIn(quote: string, text: string): boolean {
  const q = normalizeText(quote);
  if (!q) return false;
  return normalizeText(text).includes(q);
}

export interface NumberToken {
  raw: string;
  value: number;
  /** Half of the last displayed digit's place value, scaled (e.g. "6.4%" -> 0.0005 as a ratio). */
  tolerance: number;
  index: number;
}

const NUM_RE =
  /(\$)?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s?(%|x\b|×|million\b|billion\b|thousand\b|mm\b|m\b|b\b|k\b|bn\b)?/gi;

/** Find numbers in text and convert them to comparable values (percent -> ratio, $7.6M -> 7,600,000). */
export function extractNumbers(text: string): NumberToken[] {
  const out: NumberToken[] = [];
  for (const m of text.matchAll(NUM_RE)) {
    const intPart = m[2].replace(/,/g, '');
    const frac = m[3] ?? '';
    const decimals = frac ? frac.length - 1 : 0;
    let value = Number(intPart + frac);
    let tolerance = 0.5 * Math.pow(10, -decimals);
    const unit = (m[4] ?? '').toLowerCase();
    let scale = 1;
    if (unit === '%') scale = 0.01;
    else if (unit === 'million' || unit === 'mm' || unit === 'm') scale = 1e6;
    else if (unit === 'billion' || unit === 'b' || unit === 'bn') scale = 1e9;
    else if (unit === 'thousand' || unit === 'k') scale = 1e3;
    value *= scale;
    tolerance *= scale;
    out.push({ raw: m[0].trim(), value, tolerance, index: m.index ?? 0 });
  }
  return out;
}

export interface GroundingResult {
  checked: number;
  ungrounded: string[];
}

/**
 * Every number in `output` must match a number in `input` (after rounding to the precision
 * shown in the output). Integers up to 10 are allowed as ordinary counting words.
 */
export function checkNumbersGrounded(output: string, input: unknown): GroundingResult {
  const inputText = typeof input === 'string' ? input : JSON.stringify(input);
  // Formatted numbers in the input ("6.43%" -> 0.0643) plus raw JSON numbers (a ratio stored as 0.0643).
  const allowed: number[] = extractNumbers(inputText).map((t) => t.value);
  collectRawNumbers(input, allowed);
  const ungrounded: string[] = [];
  const tokens = extractNumbers(output);
  for (const t of tokens) {
    if (Number.isInteger(t.value) && t.value >= 0 && t.value <= 10 && !t.raw.includes('$')) continue;
    const ok = allowed.some((a) => Math.abs(a - t.value) <= t.tolerance + 1e-9);
    if (!ok && !ungrounded.includes(t.raw)) ungrounded.push(t.raw);
  }
  return { checked: tokens.length, ungrounded };
}

function collectRawNumbers(v: unknown, out: number[]): void {
  if (typeof v === 'number' && Number.isFinite(v)) {
    out.push(v);
    return;
  }
  if (Array.isArray(v)) {
    for (const x of v) collectRawNumbers(x, out);
    return;
  }
  if (v && typeof v === 'object') {
    for (const x of Object.values(v)) collectRawNumbers(x, out);
  }
}
