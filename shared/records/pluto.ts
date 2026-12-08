/** PLUTO `64uk-42ks`: the building snapshot (lots of 20,000+ gross SF, commercial or residential use). */
import { parseBbl } from '../addressMatch.js';
import { MARKET_CONFIGS } from '../marketConfig.js';
import { cityCheck, int, num, pos, str, type AdapterContext, type SourceAdapter } from './adapter.js';
import { mapBuildingClass } from './plutoClasses.js';
import { soqlString } from './socrata.js';
import type { Building } from './types.js';

export const PLUTO_DATASET = '64uk-42ks';
export const MIN_GROSS_SF = 20_000;

const COLUMNS = [
  'borough', 'block', 'lot', 'bbl', 'address', 'zipcode', 'zonedist1', 'overlay1', 'spdist1', 'bldgclass', 'landuse',
  'ownername', 'lotarea', 'bldgarea', 'comarea', 'resarea', 'officearea', 'retailarea', 'numfloors', 'unitsres',
  'unitstotal', 'lotfront', 'lotdepth', 'bldgfront', 'bldgdepth', 'lottype', 'yearbuilt', 'yearalter1', 'yearalter2',
  'histdist', 'landmark', 'builtfar', 'residfar', 'commfar', 'facilfar', 'assesstot', 'exempttot', 'condono',
  'latitude', 'longitude', 'version',
];

export type PlutoRow = Record<string, string | undefined>;

/** Submarket centroids the app already uses (approximate; nearest centroid wins). */
export function submarketCentroids(boroughTitle: string): { name: string; lat: number; lng: number }[] {
  return MARKET_CONFIGS.nyc.submarkets.filter((s) => s.district === boroughTitle).map((s) => ({ name: s.name, lat: s.lat, lng: s.lng }));
}

export function nearestSubmarket(lat: number, lng: number, centroids: { name: string; lat: number; lng: number }[]): string | null {
  let best: string | null = null;
  let bestD = Infinity;
  const k = Math.cos((lat * Math.PI) / 180);
  for (const c of centroids) {
    const d = (c.lat - lat) ** 2 + ((c.lng - lng) * k) ** 2;
    if (d < bestD) {
      bestD = d;
      best = c.name;
    }
  }
  return best;
}

export function normalizePluto(rows: PlutoRow[], boroughTitle: string, issue?: AdapterContext['issue']): Building[] {
  const centroids = submarketCentroids(boroughTitle);
  const out: Building[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const bbl = parseBbl(r.bbl ?? '')?.bbl ?? null;
    if (!bbl) {
      issue?.('bad_bbl', String(r.bbl ?? ''), 'BBL is not a valid 10-digit borough-block-lot');
      continue;
    }
    if (seen.has(bbl)) continue;
    seen.add(bbl);
    const mapping = mapBuildingClass(r.bldgclass, r.landuse);
    if (!mapping) continue;
    const lat = num(r.latitude);
    const lng = num(r.longitude);
    const y1 = pos(r.yearalter1);
    const y2 = pos(r.yearalter2);
    out.push({
      bbl,
      address: str(r.address) ?? '',
      zip: str(r.zipcode),
      lat: lat != null ? Math.round(lat * 1e6) / 1e6 : NaN,
      lng: lng != null ? Math.round(lng * 1e6) / 1e6 : NaN,
      assetClass: mapping.assetClass,
      subtype: mapping.subtype,
      bldgClass: str(r.bldgclass) ?? '',
      landUse: r.landuse ? String(Number(r.landuse)) : null,
      submarket: lat != null && lng != null ? nearestSubmarket(lat, lng, centroids) : null,
      zoning: str(r.zonedist1),
      overlay: str(r.overlay1),
      specialDistrict: str(r.spdist1),
      owner: str(r.ownername),
      lotArea: pos(r.lotarea),
      grossSf: pos(r.bldgarea),
      comSf: num(r.comarea),
      officeSf: num(r.officearea),
      retailSf: num(r.retailarea),
      resSf: num(r.resarea),
      floors: pos(r.numfloors),
      unitsRes: num(r.unitsres),
      unitsTotal: num(r.unitstotal),
      lotFront: pos(r.lotfront),
      lotDepth: pos(r.lotdepth),
      bldgFront: pos(r.bldgfront),
      bldgDepth: pos(r.bldgdepth),
      lotType: str(r.lottype),
      yearBuilt: int(pos(r.yearbuilt)),
      yearAltered: y1 || y2 ? Math.max(y1 ?? 0, y2 ?? 0) : null,
      historicDistrict: str(r.histdist),
      landmark: str(r.landmark),
      builtFar: num(r.builtfar),
      residFar: num(r.residfar),
      commFar: num(r.commfar),
      facilFar: num(r.facilfar),
      assessedTotal: num(r.assesstot),
      exemptTotal: num(r.exempttot),
      condoNo: pos(r.condono) != null ? str(r.condono) : null,
    });
  }
  return out.sort((a, b) => a.bbl.localeCompare(b.bbl));
}

/** Rows without coordinates or with impossible values go to the ingest issues. */
export function validateBuildings(rows: Building[], nowYear: number, issue: AdapterContext['issue']): Building[] {
  const out: Building[] = [];
  for (const b of rows) {
    if (!Number.isFinite(b.lat) || !Number.isFinite(b.lng)) {
      issue('no_coordinates', b.bbl, `${b.address}: no latitude/longitude in PLUTO`);
      continue;
    }
    if (b.lat < 40.4 || b.lat > 41 || b.lng < -74.3 || b.lng > -73.6) {
      issue('coordinates_outside_city', b.bbl, `${b.lat},${b.lng}`);
      continue;
    }
    if (b.grossSf == null || b.grossSf < MIN_GROSS_SF) {
      issue('gross_sf_below_threshold', b.bbl, `bldgarea ${b.grossSf ?? 'missing'}`);
      continue;
    }
    if (b.yearBuilt != null && (b.yearBuilt < 1600 || b.yearBuilt > nowYear + 5)) {
      issue('impossible_year_built', b.bbl, `yearbuilt ${b.yearBuilt}; stored as unknown`);
      b.yearBuilt = null;
    }
    if (b.yearAltered != null && (b.yearAltered < 1600 || b.yearAltered > nowYear + 5)) {
      issue('impossible_year_altered', b.bbl, `yearalter ${b.yearAltered}; stored as unknown`);
      b.yearAltered = null;
    }
    if (b.floors != null && b.floors > 200) {
      issue('impossible_floors', b.bbl, `numfloors ${b.floors}; stored as unknown`);
      b.floors = null;
    }
    out.push(b);
  }
  return out;
}

export const plutoAdapter: SourceAdapter<Building, { rows: PlutoRow[]; version: string | null }> = {
  id: 'pluto',
  name: 'Buildings (PLUTO)',
  publisher: 'NYC Department of City Planning',
  dataset: PLUTO_DATASET,
  url: `https://data.cityofnewyork.us/d/${PLUTO_DATASET}`,
  check: (ctx) => cityCheck(ctx, PLUTO_DATASET, false),
  async fetch(ctx, check) {
    const rows = await ctx.socrata.queryAll<PlutoRow>(
      PLUTO_DATASET,
      {
        select: COLUMNS.join(','),
        where: `borough=${soqlString(ctx.borough.code)} AND bldgarea>=${MIN_GROSS_SF}`,
        order: 'bbl',
      },
      { version: check.version },
    );
    return { rows, version: rows[0]?.version ?? null };
  },
  normalize(raw, ctx) {
    const rows = normalizePluto(raw.rows, ctx.borough.title, ctx.issue);
    return {
      rows,
      period: raw.version ? `PLUTO ${raw.version}` : null,
      thresholds: `borough ${ctx.borough.code}; bldgarea >= ${MIN_GROSS_SF}; land use 7, 8, 9, 11 and institutional/public building classes left out`,
      note: 'Submarket is the nearest app submarket centroid (approximate). Gross SF is the city record, not rentable area.',
    };
  },
  validate: (rows, ctx) => validateBuildings(rows, ctx.now().getUTCFullYear(), ctx.issue),
};

