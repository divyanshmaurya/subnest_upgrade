// Tax and zoning rules for office-to-housing conversion screening, in one place. Each rule keeps
// its source link and an "as of" date. These are screening rules, not legal advice: the UI shows
// them as "Screening rule. Confirm with counsel."

export const RULES_AS_OF = '2026-12-07';

export interface Rule {
  id: string;
  text: string;
  sourceUrl: string;
  asOf: string;
}

export const SCREENING_RULE_LABEL = 'Screening rule. Confirm with counsel.';

export const SOURCES = {
  dcpConversionGuide:
    'https://www.nyc.gov/assets/planning/download/pdf/plans-studies/city-of-yes/housing-opportunity/housing-opportunity-guide-conversions.pdf',
  dcpCityOfYes: 'https://www.nyc.gov/site/planning/plans/city-of-yes/city-of-yes-housing-opportunity.page',
  hpd467m: 'https://www.nyc.gov/site/hpd/services-and-information/tax-incentives-467-m.page',
  hpd467mFinalRules: 'https://www.nyc.gov/assets/hpd/downloads/pdfs/about/final-rules-for-rptl-467-m.pdf',
  hpd467mBenefitSchedule: 'https://www.nyc.gov/assets/hpd/downloads/excel/467-m-benefit-schedule.xlsx',
  mdl26: 'https://www.nysenate.gov/legislation/laws/MDW/26',
} as const;

const rule = (id: string, text: string, sourceUrl: string): Rule => ({ id, text, sourceUrl, asOf: RULES_AS_OF });

export const RULES = {
  coyAdopted: rule(
    'coy_adopted',
    'City of Yes for Housing Opportunity (adopted 2024-12-05) lets non-residential buildings built before 1991 convert to housing where residential use is permitted.',
    SOURCES.dcpCityOfYes,
  ),
  coyYearBuilt: rule('coy_year_built', 'Built in 1990 or earlier.', SOURCES.dcpConversionGuide),
  coyNonResidential: rule(
    'coy_non_residential',
    'Current use is non-residential: residential floor area is 10% of the building area or less.',
    SOURCES.dcpConversionGuide,
  ),
  coyZoning: rule(
    'coy_zoning',
    'The zoning district permits residential use: R districts, C1 to C6, and paired districts such as M1-6/R10. Unpaired M districts, C7 and C8 do not.',
    SOURCES.dcpConversionGuide,
  ),
  mdlFar: rule(
    'mdl_12_far',
    'A building first occupied in 1977 or later that exceeds 12 FAR faces a Multiple Dwelling Law floor-area limit. Flag only, for counsel.',
    SOURCES.mdl26,
  ),
  m467Use: rule(
    '467m_use',
    '467-m: rental conversion of a non-residential building other than a hotel (hotels and other class B multiple dwellings are excluded).',
    SOURCES.hpd467m,
  ),
  m467Homes: rule('467m_homes', '467-m: 6 or more homes.', SOURCES.hpd467m),
  m467Affordability: rule(
    '467m_affordability',
    '467-m: 25% of homes permanently affordable, weighted average at or below 80% of area median income, at least 5% of homes at or below 40%, at most three income bands, none above 100%.',
    SOURCES.hpd467mFinalRules,
  ),
  m467ExistingArea: rule(
    '467m_existing_area',
    '467-m: at least half of the finished floor area comes from the existing building.',
    SOURCES.hpd467mFinalRules,
  ),
  m467NoOtherExemption: rule(
    '467m_no_other_exemption',
    '467-m: no other property tax exemption at the same time.',
    SOURCES.hpd467mFinalRules,
  ),
  m467Dates: rule(
    '467m_dates',
    '467-m: construction starts after 2022-12-31 and on or before 2031-06-30; completion by 2039-12-31.',
    SOURCES.hpd467m,
  ),
  m467Construction: rule(
    '467m_construction',
    '467-m: 100% exemption during construction, for up to three years.',
    SOURCES.hpd467mFinalRules,
  ),
  m467Tiers: rule(
    '467m_tiers',
    '467-m benefit period by construction start: on or before 2026-06-30, 35 years (closed); on or before 2028-06-30, 30 years; on or before 2031-06-30, 25 years.',
    SOURCES.hpd467mBenefitSchedule,
  ),
  m467RatePrime: rule(
    '467m_rate_prime',
    '467-m in the Manhattan prime development area (a tax lot entirely south of 96th Street): 90% exemption, falling to 80, 70, 60, 50 and 40% in the last five years.',
    SOURCES.hpd467mBenefitSchedule,
  ),
  m467RateElsewhere: rule(
    '467m_rate_elsewhere',
    '467-m elsewhere: 65% exemption, falling to 50, 40, 30, 20 and 10% in the last five years.',
    SOURCES.hpd467mBenefitSchedule,
  ),
  south96: rule(
    'south_96',
    'South of 96th Street is tested against a line between about (40.7951, -73.9760) and (40.7819, -73.9415); the south side contains Times Square. Within 200 m of the line: "Boundary. Check."',
    SOURCES.hpd467mFinalRules,
  ),
} satisfies Record<string, Rule>;

export const ALL_RULES: Rule[] = Object.values(RULES);

// ------------------------------------------------------------------- zoning

/**
 * Does a PLUTO zoning string permit residential use? "R8", "C6-4", "C5-2A", "M1-6/R10" → true;
 * "M1-5", "C8-4", "C7" → false. Null when unknown. Multiple districts ("C6-4 / M1-6") pass if any
 * part permits residential (the screen flags split lots elsewhere).
 */
export function zoningPermitsResidential(zoning: string | null | undefined): boolean | null {
  if (!zoning || !zoning.trim()) return null;
  const z = zoning.toUpperCase().replace(/\s+/g, '');
  // Paired M/R districts: "M1-6/R10", "M1-5/R7X".
  if (/^M\d[^/]*\/R\d/.test(z)) return true;
  const parts = z.split(/[/,;]/).filter(Boolean);
  let known = false;
  for (const p of parts) {
    if (/^R\d/.test(p)) return true;
    const c = /^C(\d)/.exec(p);
    if (c) {
      known = true;
      const n = Number(c[1]);
      if (n >= 1 && n <= 6) return true;
      continue;
    }
    if (/^M\d/.test(p)) {
      known = true;
      continue;
    }
    if (/^(PARK|BPC|BALL)/.test(p)) known = true;
  }
  return known ? false : null;
}

// ------------------------------------------------------------ City of Yes

export interface RuleCheck {
  rule: Rule;
  /** true = pass, false = fail, null = unknown */
  pass: boolean | null;
  /** Plain words, e.g. "Built in 2001, after 1990." */
  detail: string;
}

export interface CityOfYesInput {
  yearBuilt: number | null;
  resSf: number | null;
  grossSf: number | null;
  zoning: string | null;
}

export function cityOfYesChecks(b: CityOfYesInput): RuleCheck[] {
  const yb = b.yearBuilt && b.yearBuilt > 0 ? b.yearBuilt : null;
  const gross = b.grossSf && b.grossSf > 0 ? b.grossSf : null;
  const res = b.resSf ?? 0;
  const zr = zoningPermitsResidential(b.zoning);
  return [
    {
      rule: RULES.coyYearBuilt,
      pass: yb == null ? null : yb <= 1990,
      detail: yb == null ? 'Year built is unknown.' : yb <= 1990 ? `Built in ${yb}.` : `Built in ${yb}, after 1990.`,
    },
    {
      rule: RULES.coyNonResidential,
      pass: gross == null ? null : res / gross <= 0.1,
      detail:
        gross == null
          ? 'Gross floor area is unknown.'
          : `Residential floor area is ${Math.round((res / gross) * 100)}% of the building${res / gross > 0.1 ? ', above 10%' : ''}.`,
    },
    {
      rule: RULES.coyZoning,
      pass: zr,
      detail:
        zr == null
          ? 'Zoning district is unknown.'
          : zr
            ? `Zoning ${b.zoning} permits residential use.`
            : `Zoning ${b.zoning} does not permit residential use.`,
    },
  ];
}

// --------------------------------------------------------------- MDL flag

/** Flag only: first occupied 1977 or later (year built as the proxy) and built FAR above 12. */
export function mdlFarFlag(firstOccupiedYear: number | null, builtFar: number | null): { flag: boolean; text: string; rule: Rule } | null {
  if (!firstOccupiedYear || firstOccupiedYear <= 0 || builtFar == null || builtFar <= 0) return null;
  if (firstOccupiedYear >= 1977 && builtFar > 12) {
    return {
      flag: true,
      text: `First occupied around ${firstOccupiedYear} with a built FAR of ${builtFar.toFixed(2)}: the Multiple Dwelling Law 12 FAR limit may apply. Ask counsel.`,
      rule: RULES.mdlFar,
    };
  }
  return { flag: false, text: 'The Multiple Dwelling Law 12 FAR limit does not appear to apply.', rule: RULES.mdlFar };
}

// ---------------------------------------------------------- 467-m eligibility

export interface M467Input {
  /** The existing building is non-residential. */
  nonResidential: boolean;
  hotel: boolean;
  rental: boolean;
  homes: number;
  /** Share of homes affordable, 0..1 */
  affordableShare: number;
  /** Weighted average of the income bands, as a share of AMI (0.8 = 80%). */
  weightedAvgAmi: number;
  /** Share of all homes at or below 40% AMI, 0..1 */
  shareAt40: number;
  incomeBands: number;
  /** Highest band, share of AMI. */
  maxBandAmi: number;
  /** Share of the finished floor area from the existing building, 0..1 */
  existingAreaShare: number;
  otherExemption: boolean;
  constructionStart: string | null;
  completion: string | null;
}

export function m467Eligibility(i: M467Input): { eligible: boolean; failed: { rule: Rule; detail: string }[] } {
  const failed: { rule: Rule; detail: string }[] = [];
  if (!i.nonResidential || i.hotel || !i.rental)
    failed.push({
      rule: RULES.m467Use,
      detail: i.hotel ? 'Hotels are excluded.' : !i.rental ? 'The homes must be rentals.' : 'The existing building must be non-residential.',
    });
  if (!(i.homes >= 6)) failed.push({ rule: RULES.m467Homes, detail: `${i.homes} homes; 6 or more are needed.` });
  const aff: string[] = [];
  if (i.affordableShare < 0.25 - 1e-9) aff.push('fewer than 25% of homes are affordable');
  if (i.weightedAvgAmi > 0.8 + 1e-9) aff.push('the weighted average is above 80% of area median income');
  if (i.shareAt40 < 0.05 - 1e-9) aff.push('fewer than 5% of homes are at or below 40% of area median income');
  if (i.incomeBands > 3) aff.push('more than three income bands');
  if (i.maxBandAmi > 1 + 1e-9) aff.push('a band is above 100% of area median income');
  if (aff.length) failed.push({ rule: RULES.m467Affordability, detail: cap(aff.join('; ')) + '.' });
  if (i.existingAreaShare < 0.5)
    failed.push({ rule: RULES.m467ExistingArea, detail: 'Less than half of the finished floor area comes from the existing building.' });
  if (i.otherExemption) failed.push({ rule: RULES.m467NoOtherExemption, detail: 'Another property tax exemption applies at the same time.' });
  if (i.constructionStart && (i.constructionStart <= '2022-12-31' || i.constructionStart > '2031-06-30'))
    failed.push({ rule: RULES.m467Dates, detail: `Construction start ${i.constructionStart} is outside 2023-01-01 to 2031-06-30.` });
  if (i.completion && i.completion > '2039-12-31')
    failed.push({ rule: RULES.m467Dates, detail: `Completion ${i.completion} is after 2039-12-31.` });
  return { eligible: failed.length === 0, failed };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ------------------------------------------------------------- 467-m benefit

export type M467Area = 'prime' | 'elsewhere';

export interface M467Tier {
  /** Construction start on or before this date. */
  startBy: string;
  years: number;
  /** Closed as of RULES_AS_OF. */
  closed: boolean;
}

export const M467_TIERS: M467Tier[] = [
  { startBy: '2026-06-30', years: 35, closed: true },
  { startBy: '2028-06-30', years: 30, closed: false },
  { startBy: '2031-06-30', years: 25, closed: false },
];

/** Full rate, then the last five years, by area. */
export const M467_RATES: Record<M467Area, { full: number; lastFive: number[] }> = {
  prime: { full: 0.9, lastFive: [0.8, 0.7, 0.6, 0.5, 0.4] },
  elsewhere: { full: 0.65, lastFive: [0.5, 0.4, 0.3, 0.2, 0.1] },
};

export const M467_MAX_CONSTRUCTION_YEARS = 3;

export interface M467Benefit {
  tier: M467Tier | null;
  area: M467Area;
  constructionYears: number;
  /** Year 1 = first year of construction. pct of the tax exempted, 0..1. */
  schedule: { year: number; phase: 'construction' | 'benefit'; pct: number }[];
  note: string;
  rules: Rule[];
}

/** The tier for a construction start date, or null outside the program window. */
export function m467Tier(constructionStart: string): M467Tier | null {
  if (constructionStart <= '2022-12-31') return null;
  return M467_TIERS.find((t) => constructionStart <= t.startBy) ?? null;
}

export function m467Benefit(constructionStart: string, area: M467Area, constructionYears: number): M467Benefit {
  const tier = m467Tier(constructionStart);
  const cy = Math.max(0, Math.min(M467_MAX_CONSTRUCTION_YEARS, Math.ceil(constructionYears)));
  const rules = [RULES.m467Construction, RULES.m467Tiers, area === 'prime' ? RULES.m467RatePrime : RULES.m467RateElsewhere];
  if (!tier) {
    return { tier: null, area, constructionYears: cy, schedule: [], note: `A construction start of ${constructionStart} is outside the 467-m window.`, rules };
  }
  const schedule: M467Benefit['schedule'] = [];
  for (let y = 1; y <= cy; y++) schedule.push({ year: y, phase: 'construction', pct: 1 });
  const r = M467_RATES[area];
  for (let k = 1; k <= tier.years; k++) {
    const fromEnd = tier.years - k; // 4..0 for the last five
    const pct = fromEnd < 5 ? r.lastFive[4 - fromEnd] : r.full;
    schedule.push({ year: cy + k, phase: 'benefit', pct });
  }
  const note = tier.closed
    ? `The ${tier.years}-year tier (start on or before ${tier.startBy}) has closed for new starts.`
    : `${tier.years}-year benefit for a start on or before ${tier.startBy}.`;
  return { tier, area, constructionYears: cy, schedule, note, rules };
}

// ------------------------------------------------------ south of 96th Street

export const LINE_96: [{ lat: number; lng: number }, { lat: number; lng: number }] = [
  { lat: 40.7951, lng: -73.976 },
  { lat: 40.7819, lng: -73.9415 },
];
export const TIMES_SQUARE = { lat: 40.758, lng: -73.9855 };
export const BOUNDARY_METERS = 200;

const M_PER_DEG_LAT = 111_320;

function toXY(p: { lat: number; lng: number }, lat0: number): [number, number] {
  return [p.lng * M_PER_DEG_LAT * Math.cos((lat0 * Math.PI) / 180), p.lat * M_PER_DEG_LAT];
}

/** Signed side of the 96th Street line (sign only) and the distance to the (infinite) line in metres. */
function sideAndDistance(p: { lat: number; lng: number }): { side: number; meters: number } {
  const lat0 = (LINE_96[0].lat + LINE_96[1].lat) / 2;
  const [ax, ay] = toXY(LINE_96[0], lat0);
  const [bx, by] = toXY(LINE_96[1], lat0);
  const [px, py] = toXY(p, lat0);
  const cross = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
  const len = Math.hypot(bx - ax, by - ay);
  return { side: Math.sign(cross), meters: Math.abs(cross) / len };
}

/** 'south' (the Times Square side), 'north', 'boundary' within 200 m of the line, null without coordinates. */
export function south96(lat: number | null | undefined, lng: number | null | undefined): 'south' | 'north' | 'boundary' | null {
  if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null;
  const p = sideAndDistance({ lat, lng });
  if (p.meters <= BOUNDARY_METERS) return 'boundary';
  const ts = sideAndDistance(TIMES_SQUARE).side;
  return p.side === ts ? 'south' : 'north';
}
