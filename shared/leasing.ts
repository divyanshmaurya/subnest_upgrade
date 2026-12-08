// Leasing calculators: budget normalization, suite matching, lead scoring, routing,
// tour slots and the dashboard rollups. Pure functions; the model only extracts fields.

import type { Building, InquiryExtraction, Suite } from './types.js';
import { addDays, isIsoDate, toUtcMs, addMonths } from './dates.js';
import { fmtDate, fmtPsf, fmtSf } from './format.js';

// ---------------------------------------------------------------- inputs

export interface Requirement {
  sfMin: number | null;
  sfMax: number | null;
  /** $ per SF per year */
  budgetPsf: number | null;
  moveInDate: string | null;
}

export function sfRange(ex: InquiryExtraction): { min: number | null; max: number | null } {
  const a = ex.sfMin.value;
  const b = ex.sfMax.value;
  if (a == null && b == null) return { min: null, max: null };
  const min = a ?? b;
  const max = b ?? a;
  return min! <= max! ? { min, max } : { min: max, max: min };
}

/** Convert the stated budget to $/SF/year (using the midpoint of the size range if needed). */
export function budgetPsf(ex: InquiryExtraction): number | null {
  const amt = ex.budgetAmount.value;
  if (amt == null || amt <= 0) return null;
  const unit = ex.budgetUnit ?? 'psf_year';
  if (unit === 'psf_year') return amt;
  const { min, max } = sfRange(ex);
  if (min == null || max == null) return null;
  const mid = (min + max) / 2;
  if (mid <= 0) return null;
  return unit === 'per_month' ? (amt * 12) / mid : amt / mid;
}

export function requirementOf(ex: InquiryExtraction): Requirement {
  const { min, max } = sfRange(ex);
  const mi = ex.moveInDate.value;
  return { sfMin: min, sfMax: max, budgetPsf: budgetPsf(ex), moveInDate: mi && isIsoDate(mi) ? mi : null };
}

// ---------------------------------------------------------------- matching

export type Fit = 'full' | 'partial';

export interface Check {
  ok: boolean | null;
  text: string;
}

export interface SuiteMatch {
  suite: Suite;
  building: Building;
  fit: Fit;
  size: Check;
  budget: Check;
  availability: Check;
}

/** Size within ±20% of the requested range (inclusive), compared in exact integer math. */
export function sizeFits(suiteSf: number, min: number, max: number): boolean {
  return suiteSf * 5 >= min * 4 && suiteSf * 5 <= max * 6;
}

/**
 * Suites that fit: size within ±20% of the requested range is required. A suite is a full fit
 * when its asking rent is within budget and it is available by the move-in date (an unknown
 * budget or date does not count against it); otherwise it is a partial fit.
 */
export function matchSuites(req: Requirement, suites: Suite[], buildings: Building[]): SuiteMatch[] {
  if (req.sfMin == null || req.sfMax == null) return [];
  const { sfMin, sfMax } = req;
  const out: SuiteMatch[] = [];
  for (const suite of suites) {
    if (!sizeFits(suite.sf, sfMin, sfMax)) continue;
    const building = buildings.find((b) => b.id === suite.buildingId);
    if (!building) continue;
    const rangeText = sfMin === sfMax ? fmtSf(sfMin) : `${sfMin.toLocaleString('en-US')}–${fmtSf(sfMax)}`;
    const size: Check = { ok: true, text: `${fmtSf(suite.sf)} is within ±20% of ${rangeText}` };
    const budget: Check =
      req.budgetPsf == null
        ? { ok: null, text: 'Budget not stated' }
        : suite.askingRent == null
          ? { ok: null, text: 'Asking rent upon request' }
          : suite.askingRent <= req.budgetPsf + 1e-9
          ? { ok: true, text: `Asking ${fmtPsf(suite.askingRent)}/SF is within budget of ${fmtPsf(req.budgetPsf)}/SF` }
          : { ok: false, text: `Asking ${fmtPsf(suite.askingRent)}/SF is over budget of ${fmtPsf(req.budgetPsf)}/SF` };
    const availability: Check =
      req.moveInDate == null
        ? { ok: null, text: `Available ${fmtDate(suite.availableDate)}; move-in date not stated` }
        : toUtcMs(suite.availableDate) <= toUtcMs(req.moveInDate)
          ? { ok: true, text: `Available ${fmtDate(suite.availableDate)}, by move-in ${fmtDate(req.moveInDate)}` }
          : { ok: false, text: `Available ${fmtDate(suite.availableDate)}, after move-in ${fmtDate(req.moveInDate)}` };
    const fit: Fit = budget.ok === false || availability.ok === false ? 'partial' : 'full';
    out.push({ suite, building, fit, size, budget, availability });
  }
  const mid = (sfMin + sfMax) / 2;
  return out.sort((a, b) => (a.fit === b.fit ? Math.abs(a.suite.sf - mid) - Math.abs(b.suite.sf - mid) : a.fit === 'full' ? -1 : 1));
}

// ---------------------------------------------------------------- scoring

export type Band = 'hot' | 'warm' | 'cold' | 'spam';

export interface ScoreReason {
  label: string;
  points: number;
  max: number;
}

export interface LeadScore {
  score: number;
  band: Band;
  reasons: ScoreReason[];
}

export const HOT_THRESHOLD = 80;
export const WARM_THRESHOLD = 40;

/**
 * 0-100 lead score. Points for each piece of information the prospect gave, for an
 * imminent move, and for at least one suite that fits. Spam scores 0.
 */
export function scoreLead(ex: InquiryExtraction, matches: SuiteMatch[], today: string): LeadScore {
  if (ex.isSpam) {
    return { score: 0, band: 'spam', reasons: [{ label: `Flagged as spam${ex.spamReason ? `: ${ex.spamReason}` : ''}`, points: 0, max: 100 }] };
  }
  const has = (v: unknown) => v != null && v !== '';
  const req = requirementOf(ex);
  const within12 = req.moveInDate != null && toUtcMs(req.moveInDate) <= toUtcMs(addMonths(today, 12));
  const full = matches.some((m) => m.fit === 'full');
  const partial = !full && matches.length > 0;
  const reasons: ScoreReason[] = [
    { label: 'Contact named', points: has(ex.contactName.value) ? 5 : 0, max: 5 },
    { label: 'Company identified', points: has(ex.company.value) ? 10 : 0, max: 10 },
    { label: 'Industry stated', points: has(ex.industry.value) ? 5 : 0, max: 5 },
    { label: 'Headcount stated', points: has(ex.headcount.value) ? 5 : 0, max: 5 },
    { label: 'Size requirement stated', points: req.sfMin != null ? 10 : 0, max: 10 },
    { label: 'Budget stated', points: req.budgetPsf != null ? 10 : 0, max: 10 },
    { label: 'Move-in date stated', points: req.moveInDate != null ? 5 : 0, max: 5 },
    { label: 'Move-in within 12 months', points: within12 ? 10 : 0, max: 10 },
    { label: 'Lease term stated', points: has(ex.termYears.value) ? 5 : 0, max: 5 },
    {
      label: full ? 'A vacant suite fits size, budget and timing' : partial ? 'A suite fits on size only (budget or timing off)' : 'No vacant suite fits the size',
      points: full ? 35 : partial ? 15 : 0,
      max: 35,
    },
  ];
  const score = reasons.reduce((s, r) => s + r.points, 0);
  const band: Band = score >= HOT_THRESHOLD ? 'hot' : score >= WARM_THRESHOLD ? 'warm' : 'cold';
  return { score, band, reasons };
}

export interface Routing {
  band: Band;
  action: string;
  detail: string;
}

export function routeLead(band: Band): Routing {
  switch (band) {
    case 'hot':
      return { band, action: 'Route to leasing broker now', detail: 'Strong fit with a near-term move. Call within the hour and confirm a tour.' };
    case 'warm':
      return { band, action: 'Nurture', detail: 'Real requirement with gaps. Send options and follow up next week.' };
    case 'cold':
      return { band, action: 'Archive', detail: 'Not enough information to act on. Reply asking for size, budget and timing, then archive.' };
    default:
      return { band, action: 'Archive as spam', detail: 'No reply.' };
  }
}

// ---------------------------------------------------------------- tours

export interface TourSlot {
  date: string;
  /** 24h HH:MM, New York time */
  time: string;
}

const SLOT_TIMES = ['10:00', '14:00', '11:00'];

/** The next N business days after `today`, at fixed showing times. */
export function tourSlots(today: string, count = 3): TourSlot[] {
  const out: TourSlot[] = [];
  let d = today;
  while (out.length < count) {
    d = addDays(d, 1);
    const dow = new Date(toUtcMs(d)).getUTCDay();
    if (dow === 0 || dow === 6) continue;
    out.push({ date: d, time: SLOT_TIMES[out.length % SLOT_TIMES.length] });
  }
  return out;
}

/** Format a slot in a language, e.g. "Tuesday, December 8, 10:00 AM" or "martes, 8 de diciembre, 10:00". */
export function formatSlot(slot: TourSlot, locale: string): string {
  const [y, m, day] = slot.date.split('-').map(Number);
  const [hh, mm] = slot.time.split(':').map(Number);
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat(locale, { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
  } catch {
    fmt = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
  }
  return fmt.format(new Date(Date.UTC(y, m - 1, day, hh, mm)));
}

export function describeSuite(m: SuiteMatch): string {
  const s = m.suite;
  return `Suite ${s.suite}, ${m.building.name} (${m.building.address}), floor ${s.floor}: ${fmtSf(s.sf)} at ${s.askingRent == null ? 'a rent upon request' : `${fmtPsf(s.askingRent)}/SF`}, available ${fmtDate(s.availableDate)}`;
}

export function missingInfo(ex: InquiryExtraction): string[] {
  const req = requirementOf(ex);
  const out: string[] = [];
  if (req.sfMin == null) out.push('approximate square footage or headcount');
  if (req.budgetPsf == null) out.push('budget');
  if (req.moveInDate == null) out.push('target move-in date');
  if (ex.termYears.value == null) out.push('preferred lease term');
  return out;
}

// ---------------------------------------------------------------- dashboard

export interface VacancyRow {
  building: Building;
  vacantSf: number;
  vacancy: number;
  suites: number;
}

export function vacancyByBuilding(buildings: Building[], suites: Suite[]): VacancyRow[] {
  return buildings.map((b) => {
    const mine = suites.filter((s) => s.buildingId === b.id);
    const vacantSf = mine.reduce((sum, s) => sum + s.sf, 0);
    return { building: b, vacantSf, vacancy: b.totalSf > 0 ? vacantSf / b.totalSf : 0, suites: mine.length };
  });
}

export type Stage = 'New' | 'Hot' | 'Warm' | 'Cold' | 'Spam' | 'Replied';

export const STAGES: Stage[] = ['New', 'Hot', 'Warm', 'Cold', 'Spam', 'Replied'];

export function stageOf(band: Band | null, sent: boolean): Stage {
  if (sent) return 'Replied';
  if (!band) return 'New';
  return band === 'hot' ? 'Hot' : band === 'warm' ? 'Warm' : band === 'cold' ? 'Cold' : 'Spam';
}

export function pipelineByStage(items: { band: Band | null; sent: boolean }[]): Record<Stage, number> {
  const out = Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<Stage, number>;
  for (const it of items) out[stageOf(it.band, it.sent)] += 1;
  return out;
}
