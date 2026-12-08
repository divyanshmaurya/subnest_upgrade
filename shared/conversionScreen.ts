// Conversion screen for one building from city-record (PLUTO) fields: City of Yes eligibility in
// plain words, plus a 0–100 physical score. The weights are screening assumptions the user can
// edit. Zero or blank facts are unknown: the factor gets half points (or the lowest band) and a flag.

import type { Building } from './records/types.js';
import { cityOfYesChecks, mdlFarFlag, south96 } from './conversionRules.js';

export interface ConversionWeights {
  typicalFloor: number;
  windows: number;
  lightAir: number;
  scale: number;
  approvals: number;
}

/** Screening assumptions. Points for each factor at its best. */
export const DEFAULT_CONVERSION_WEIGHTS: ConversionWeights = {
  typicalFloor: 30,
  windows: 30,
  lightAir: 15,
  scale: 15,
  approvals: 10,
};

/** Thresholds behind the factors, shown with the score. */
export const CONVERSION_THRESHOLDS = {
  typicalFloorFull: 12_000,
  typicalFloorZero: 35_000,
  windowsFull: 35,
  windowsZero: 65,
  scaleLow: 60_000,
  scaleHigh: 400_000,
  /** Above scaleHigh, points taper to zero here. */
  scaleZeroAbove: 1_000_000,
};

/**
 * PLUTO lot type codes (DCP PLUTO data dictionary): 0 unknown, 1 block assemblage, 2 waterfront,
 * 3 corner, 4 through, 5 inside, 6 interior, 7 island, 8 alley, 9 submerged land.
 */
export const LOT_TYPE_LABELS: Record<string, string> = {
  '1': 'Block assemblage',
  '2': 'Waterfront',
  '3': 'Corner',
  '4': 'Through',
  '5': 'Inside',
  '6': 'Interior',
  '7': 'Island',
  '8': 'Alley',
  '9': 'Submerged land',
};
const OPEN_LOT_TYPES = new Set(['3', '4', '7']);
const INSIDE_LOT_TYPE = '5';

export interface ConversionFactor {
  key: keyof ConversionWeights;
  label: string;
  /** Plain-words value, e.g. "18,400 SF per floor". */
  value: string;
  /** City-record field(s) used. */
  field: string;
  points: number;
  max: number;
  note: string;
}

export interface ConversionScreen {
  eligible: boolean;
  /** Failed eligibility rules, in plain words. */
  failed: string[];
  flags: string[];
  /** 0–100 */
  score: number;
  factors: ConversionFactor[];
  south96: 'south' | 'north' | 'boundary' | null;
  /** Facts that were blank or zero and had to be worked around. */
  unknowns: string[];
}

const pos = (n: number | null | undefined): number | null => (n != null && Number.isFinite(n) && n > 0 ? n : null);
const lerpDown = (v: number, full: number, zero: number) => (v <= full ? 1 : v >= zero ? 0 : (zero - v) / (zero - full));
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const round1 = (n: number) => Math.round(n * 10) / 10;

export function screenConversion(b: Building, weights: ConversionWeights = DEFAULT_CONVERSION_WEIGHTS): ConversionScreen {
  const T = CONVERSION_THRESHOLDS;
  const flags: string[] = [];
  const unknowns: string[] = [];

  // ---- eligibility
  const checks = cityOfYesChecks({ yearBuilt: b.yearBuilt, resSf: b.resSf, grossSf: b.grossSf, zoning: b.zoning });
  const failed = checks.filter((c) => c.pass === false).map((c) => c.detail);
  for (const c of checks) if (c.pass == null) unknowns.push(c.detail);
  const eligible = checks.every((c) => c.pass === true);
  if (!eligible && failed.length === 0) flags.push('Eligibility could not be confirmed: ' + checks.filter((c) => c.pass == null).map((c) => c.detail).join(' '));

  const mdl = mdlFarFlag(pos(b.yearBuilt), pos(b.builtFar));
  if (mdl?.flag) flags.push(mdl.text);
  if (b.assetClass === 'hotel') flags.push('Hotels are excluded from the 467-m tax exemption.');

  const s96 = south96(b.lat, b.lng);
  if (s96 === 'boundary') flags.push('Near the 96th Street line. Boundary. Check.');

  const gross = pos(b.grossSf);
  const floors = pos(b.floors);
  const factors: ConversionFactor[] = [];

  // ---- typical floor
  {
    const max = weights.typicalFloor;
    if (gross != null && floors != null) {
      const tf = gross / floors;
      factors.push({
        key: 'typicalFloor',
        label: 'Typical floor',
        value: `${fmt(tf)} SF per floor`,
        field: 'bldgarea ÷ numfloors',
        points: round1(max * lerpDown(tf, T.typicalFloorFull, T.typicalFloorZero)),
        max,
        note: `Full points at ${fmt(T.typicalFloorFull)} SF or less, none at ${fmt(T.typicalFloorZero)}.`,
      });
    } else {
      const what = gross == null ? 'Gross SF' : 'Floor count';
      unknowns.push(`${what} is unknown.`);
      flags.push(`Typical floor: ${what.toLowerCase()} is unknown, so half points were given.`);
      factors.push({ key: 'typicalFloor', label: 'Typical floor', value: 'Unknown', field: 'bldgarea ÷ numfloors', points: round1(max / 2), max, note: 'Unknown: half points.' });
    }
  }

  // ---- distance to windows
  {
    const max = weights.windows;
    const front = pos(b.bldgFront);
    const depth = pos(b.bldgDepth);
    if (front != null && depth != null) {
      const d = Math.min(front, depth) / 2;
      factors.push({
        key: 'windows',
        label: 'Distance to windows',
        value: `${round1(d)} ft (half of the smaller of frontage and depth)`,
        field: 'bldgfront, bldgdepth',
        points: round1(max * lerpDown(d, T.windowsFull, T.windowsZero)),
        max,
        note: `A proxy. Full points at ${T.windowsFull} ft or less, none at ${T.windowsZero} ft.`,
      });
    } else {
      unknowns.push('Building frontage or depth is unknown.');
      flags.push('Distance to windows: building dimensions are missing, so half points were given.');
      factors.push({ key: 'windows', label: 'Distance to windows', value: 'Unknown', field: 'bldgfront, bldgdepth', points: round1(max / 2), max, note: 'Missing dimensions: half points.' });
    }
  }

  // ---- light and air
  {
    const max = weights.lightAir;
    const lt = b.lotType && b.lotType !== '0' ? b.lotType.trim() : null;
    let share: number;
    let note: string;
    if (lt && OPEN_LOT_TYPES.has(lt)) {
      share = 1;
      note = 'Corner, through or island lot: full points.';
    } else if (lt === INSIDE_LOT_TYPE) {
      share = 6 / 15;
      note = 'Inside lot: 6 of 15.';
    } else {
      share = 3 / 15;
      note = 'Any other lot type: 3 of 15.';
      if (!lt) {
        unknowns.push('Lot type is unknown.');
        flags.push('Light and air: lot type is unknown, so the lowest band was used.');
      }
    }
    factors.push({
      key: 'lightAir',
      label: 'Light and air',
      value: lt ? `${LOT_TYPE_LABELS[lt] ?? 'Code ' + lt} lot` : 'Unknown',
      field: 'lottype',
      points: round1(max * share),
      max,
      note,
    });
  }

  // ---- scale
  {
    const max = weights.scale;
    if (gross != null) {
      let share: number;
      if (gross < T.scaleLow) share = gross / T.scaleLow;
      else if (gross <= T.scaleHigh) share = 1;
      else share = Math.max(0, 1 - (gross - T.scaleHigh) / (T.scaleZeroAbove - T.scaleHigh));
      factors.push({
        key: 'scale',
        label: 'Scale',
        value: `${fmt(gross)} Gross SF (city record)`,
        field: 'bldgarea',
        points: round1(max * share),
        max,
        note: `Full points from ${fmt(T.scaleLow)} to ${fmt(T.scaleHigh)} gross SF, tapering to none at 0 and at ${fmt(T.scaleZeroAbove)}.`,
      });
    } else {
      factors.push({ key: 'scale', label: 'Scale', value: 'Unknown', field: 'bldgarea', points: round1(max / 2), max, note: 'Unknown: half points.' });
      flags.push('Scale: gross SF is unknown, so half points were given.');
    }
  }

  // ---- approvals
  {
    const max = weights.approvals;
    const landmark = !!(b.landmark && b.landmark.trim());
    const hd = !!(b.historicDistrict && b.historicDistrict.trim());
    const share = landmark ? 0 : hd ? 0.4 : 1;
    factors.push({
      key: 'approvals',
      label: 'Approvals',
      value: landmark ? `Individual landmark (${b.landmark})` : hd ? `Historic district (${b.historicDistrict})` : 'Neither landmark nor historic district',
      field: 'landmark, histdist',
      points: round1(max * share),
      max,
      note: '10 if neither, 4 in a historic district, 0 for an individual landmark.',
    });
  }

  const totalMax = factors.reduce((s, f) => s + f.max, 0);
  const totalPts = factors.reduce((s, f) => s + f.points, 0);
  const score = totalMax > 0 ? Math.round(Math.min(100, Math.max(0, (totalPts / totalMax) * 100))) : 0;

  return { eligible, failed, flags, score, factors, south96: s96, unknowns: [...new Set(unknowns)] };
}
