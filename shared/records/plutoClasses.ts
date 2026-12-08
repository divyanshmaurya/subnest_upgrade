/**
 * PLUTO building class and land use → the app's asset classes. Codes and meanings are from the
 * PLUTO data dictionary (Department of City Planning), whose BldgClass field uses the Department
 * of Finance building classification glossary, and whose LandUse field is:
 *   1 One & Two Family Buildings · 2 Multi-Family Walk-Up · 3 Multi-Family Elevator ·
 *   4 Mixed Residential & Commercial · 5 Commercial & Office · 6 Industrial & Manufacturing ·
 *   7 Transportation & Utility · 8 Public Facilities & Institutions ·
 *   9 Open Space & Outdoor Recreation · 10 Parking Facilities · 11 Vacant Land.
 */
import type { RecordAssetClass } from './types.js';

/** Land uses the snapshot leaves out: transportation/utility, public facilities and institutions, open space, vacant land. */
export const EXCLUDED_LAND_USE = new Set(['7', '8', '9', '11']);

/**
 * Building-class families the snapshot leaves out (DOF glossary): I health/hospitals,
 * M religious, N asylums and homes, P public assembly and cultural (concert halls, museums,
 * libraries, community centers …), Q outdoor recreation, T transportation, U utility,
 * V vacant land, W educational, Y government/city departments.
 */
const EXCLUDED_FAMILIES = new Set(['I', 'M', 'N', 'P', 'Q', 'T', 'U', 'V', 'W', 'Y']);

/**
 * Individual classes left out: H8 dormitories; RA condo cultural/medical/educational; Z1 court
 * house, Z3 post office, Z4 foreign government, Z5 United Nations, Z7 easement, Z8 cemetery.
 */
const EXCLUDED_CLASSES = new Set(['H8', 'RA', 'Z1', 'Z3', 'Z4', 'Z5', 'Z7', 'Z8']);

export interface ClassMapping {
  assetClass: RecordAssetClass;
  subtype: string | null;
}

/** Null when the lot is excluded from the snapshot (public facility, institution, utility …). */
export function mapBuildingClass(bldgClass: string | null | undefined, landUse: string | null | undefined): ClassMapping | null {
  const lu = landUse ? String(Number(landUse)) : null;
  if (lu && EXCLUDED_LAND_USE.has(lu)) return null;
  const bc = (bldgClass ?? '').trim().toUpperCase();
  if (!bc) return byLandUse(lu);
  if (EXCLUDED_CLASSES.has(bc)) return null;
  const fam = bc[0];
  if (EXCLUDED_FAMILIES.has(fam)) return null;
  switch (fam) {
    case 'O': // office buildings
      return { assetClass: 'office', subtype: null };
    case 'L': // lofts (L1 over eight stories, L2 fireproof, L3 semi-fireproof, L8 with retail, L9 other)
      return { assetClass: 'office', subtype: 'loft' };
    case 'K': // store buildings
      return { assetClass: 'retail', subtype: null };
    case 'H': // hotels
      return { assetClass: 'hotel', subtype: null };
    case 'C': // walk-up apartments
    case 'D': // elevator apartments
      return { assetClass: 'multifamily', subtype: null };
    case 'S': // residence, multiple use (dwellings with stores or offices)
      return { assetClass: 'mixed_use', subtype: null };
    case 'E': // warehouses
      return { assetClass: 'industrial', subtype: 'warehouse' };
    case 'F': // factory and industrial buildings
      return { assetClass: 'industrial', subtype: null };
    case 'G': // garages and gas stations
      return { assetClass: 'other', subtype: 'garage' };
    case 'J': // theatres
      return { assetClass: 'other', subtype: 'theatre' };
    case 'A': // one family
    case 'B': // two family
      return { assetClass: 'other', subtype: null };
    case 'Z': // miscellaneous (Z0 tennis court / rooftop, Z2 public parking area, Z9 other)
      return { assetClass: 'other', subtype: null };
    case 'R':
      return condoClass(bc, lu);
    default:
      return byLandUse(lu);
  }
}

/** R* condominium classes (DOF glossary). */
function condoClass(bc: string, lu: string | null): ClassMapping | null {
  switch (bc) {
    case 'RB': // office space
      return { assetClass: 'office', subtype: 'condo' };
    case 'RK': // retail space
      return { assetClass: 'retail', subtype: 'condo' };
    case 'RH': // hotel/boatel
      return { assetClass: 'hotel', subtype: 'condo' };
    case 'RW': // warehouse/factory/industrial
    case 'RI': // mixed warehouse/factory/industrial & commercial
      return { assetClass: 'industrial', subtype: 'condo' };
    case 'RG': // indoor parking
    case 'RP': // outdoor parking
    case 'RS': // non-business storage space
    case 'RT': // terraces/gardens/cabanas
    case 'R5': // miscellaneous commercial
    case 'R7': // commercial units of 1–3 family
    case 'R8': // commercial units of 2–10 unit residential
      return { assetClass: 'other', subtype: 'condo' };
    case 'RC': // commercial building (mixed commercial condo building)
    case 'RM': // mixed residential & commercial
    case 'RX': // mixed residential, commercial & industrial
    case 'RZ': // mixed residential & warehouse
      return { assetClass: 'mixed_use', subtype: 'condo' };
    case 'RD': // residential building (mixed residential condo building)
    case 'RR': // condominium rentals
    case 'R1':
    case 'R2':
    case 'R3':
    case 'R4':
    case 'R6':
    case 'R9': // residential units, co-op within a condo
      return { assetClass: 'multifamily', subtype: 'condo' };
    default: // R0 special condominium billing lot and anything unlisted: fall back on land use
      return byLandUse(lu, 'condo');
  }
}

function byLandUse(lu: string | null, subtype: string | null = null): ClassMapping | null {
  switch (lu) {
    case '2':
    case '3':
      return { assetClass: 'multifamily', subtype };
    case '4':
      return { assetClass: 'mixed_use', subtype };
    case '6':
      return { assetClass: 'industrial', subtype };
    case '1':
    case '5':
    case '10':
      return { assetClass: 'other', subtype };
    default:
      return null;
  }
}
