// Public records as SQL INSERTs, so the browser's Postgres (PGlite) and a hosted Postgres load
// the same rows as the screens read. Property ids are 'nyc-<BBL>'.

import { insert, lit } from './marketSql.js';
import type {
  Building,
  BuildingReport,
  FacadeFiling,
  HousingJob,
  JobFiling,
  LienNotice,
  ManifestSource,
  MarketRates,
  PropertyCharge,
  RecordedDocument,
  RecordedSale,
  SecLoan,
  StorefrontSummary,
  ViolationSummary,
} from './records/types.js';

export interface RecordsTables {
  sources: ManifestSource[];
  buildings: Building[];
  documents: RecordedDocument[];
  reports: BuildingReport[];
  storefronts: StorefrontSummary[];
  liens: LienNotice[];
  charges: PropertyCharge[];
  sales: RecordedSale[];
  housing: HousingJob[];
  filings: JobFiling[];
  facades: FacadeFiling[];
  violations: ViolationSummary[];
  loans: SecLoan[];
  rates: MarketRates | null;
  fetchedAt: string;
}

export const pid = (bbl: string) => `nyc-${bbl}`;

export function recordsToSql(t: RecordsTables): string {
  const at = t.fetchedAt;
  const has = new Set(t.buildings.map((b) => b.bbl));
  const prop = (bbl: string | null | undefined) => (bbl && has.has(bbl) ? pid(bbl) : null);
  const day = (s: string | null | undefined) => (s ? s.slice(0, 10) : null);
  const maxFar = (b: Building) => Math.max(b.residFar ?? 0, b.commFar ?? 0, b.facilFar ?? 0) || null;
  const out: string[] = [
    `INSERT INTO markets (id, name, country, metro, currency, area_unit) VALUES ('nyc','New York','US','New York City','USD','sf') ON CONFLICT (id) DO NOTHING;`,
    insert(
      'sources',
      ['id', 'market_id', 'name', 'kind', 'last_refreshed', 'rows_received'],
      t.sources.map((s) => [`pr-${s.id}`, 'nyc', s.name, 'public_record', day(s.lastFetch ?? s.lastCheck) ?? day(at)!, s.rows]),
    ),
    insert(
      'properties',
      ['id', 'market_id', 'record_kind', 'parcel_id', 'parcel_scheme', 'address', 'lat', 'lng', 'asset_class', 'asset_subtype', 'city_building_class', 'year_built', 'year_altered', 'floors', 'gross_area', 'lot_area', 'office_area', 'retail_area', 'res_area', 'units_res', 'units_total', 'lot_frontage', 'lot_depth', 'bldg_frontage', 'bldg_depth', 'lot_type', 'landmark', 'historic_district', 'special_district', 'zoning', 'built_far', 'allowed_far', 'resid_far', 'comm_far', 'facil_far', 'assessed_total', 'owner_name_recorded', 'source_id', 'updated_at', 'fetched_at'],
      t.buildings.map((b) => [pid(b.bbl), 'nyc', 'public_record', b.bbl, 'nyc_bbl', b.address, b.lat, b.lng, b.assetClass, b.subtype, b.bldgClass, b.yearBuilt, b.yearAltered, b.floors, b.grossSf && b.grossSf > 0 ? b.grossSf : null, b.lotArea && b.lotArea > 0 ? b.lotArea : null, b.officeSf, b.retailSf, b.resSf, b.unitsRes, b.unitsTotal, b.lotFront, b.lotDepth, b.bldgFront, b.bldgDepth, b.lotType, b.landmark, b.historicDistrict, b.specialDistrict, b.zoning, b.builtFar, maxFar(b), b.residFar, b.commFar, b.facilFar, b.assessedTotal, b.owner, 'pr-pluto', day(at)!, at]),
    ),
    insert(
      'recorded_documents',
      ['id', 'property_id', 'parcel_id', 'doc_type', 'doc_class', 'document_date', 'recorded_on', 'amount', 'party1', 'party2', 'good_through', 'source_id', 'fetched_at'],
      t.documents.map((d) => [d.id, prop(d.bbl), d.bbl, d.docType, d.docClass, day(d.documentDate), day(d.recordedOn), d.amount, d.party1, d.party2, day(d.goodThrough), 'pr-acris', at]),
    ),
    insert(
      'building_reports',
      ['property_id', 'report_year', 'occupancy', 'reported_gfa', 'largest_use', 'energy_star', 'site_eui', 'emissions', 'source_id', 'fetched_at'],
      dedupe(t.reports.filter((r) => prop(r.bbl)), (r) => `${r.bbl}:${r.year}`).map((r) => [pid(r.bbl), r.year, r.occupancy, r.reportedGfa, r.largestUse, r.energyStar, r.siteEui, r.emissions, 'pr-benchmarking', at]),
    ),
    insert(
      'storefronts',
      ['property_id', 'reporting_year', 'storefronts', 'vacant', 'activities', 'soonest_lease_expiration', 'source_id', 'fetched_at'],
      dedupe(t.storefronts.filter((r) => prop(r.bbl)), (r) => r.bbl).map((r) => [pid(r.bbl), r.year, r.storefronts, r.vacant, r.activities, day(r.soonestLeaseExpiration), 'pr-storefronts', at]),
    ),
    insert(
      'lien_notices',
      ['parcel_id', 'property_id', 'list_month', 'cycle', 'building_class', 'water_debt_only', 'source_id', 'fetched_at'],
      t.liens.map((r) => [r.bbl, prop(r.bbl), day(r.month), r.cycle, r.buildingClass, r.waterOnly, 'pr-liens', at]),
    ),
    insert(
      'property_charges',
      ['property_id', 'past_due', 'extract_date', 'payment_plan', 'source_id', 'fetched_at'],
      dedupe(t.charges.filter((r) => prop(r.bbl)), (r) => r.bbl).map((r) => [pid(r.bbl), r.pastDue, day(r.extractDate), r.paymentPlan, 'pr-charges', at]),
    ),
    insert(
      'recorded_sales',
      ['parcel_id', 'property_id', 'address', 'sale_date', 'price', 'gross_area', 'building_class', 'acris_document_id', 'source_id', 'fetched_at'],
      t.sales.filter((s) => s.price > 0).map((s) => [s.bbl, prop(s.bbl), s.address, day(s.date), s.price, s.grossSf, s.buildingClass, s.acrisMatch, 'pr-sales', at]),
    ),
    insert(
      'housing_jobs',
      ['job', 'parcel_id', 'property_id', 'job_type', 'status', 'occ_initial', 'occ_proposed', 'units_initial', 'units_proposed', 'filed_on', 'completed_on', 'source_id', 'fetched_at'],
      dedupe(t.housing, (h) => h.job).map((h) => [h.job, h.bbl, prop(h.bbl), h.jobType, h.status, h.occInitial, h.occProposed, h.unitsInitial, h.unitsProposed, day(h.filed), day(h.completed), 'pr-housing', at]),
    ),
    insert(
      'job_filings',
      ['job', 'parcel_id', 'property_id', 'system', 'job_type', 'status', 'filed_on', 'description', 'proposed_use', 'is_conversion', 'source_id', 'fetched_at'],
      dedupe(t.filings, (f) => `${f.job}:${f.system}`).map((f) => [f.job, f.bbl, prop(f.bbl), f.system, f.jobType, f.status, day(f.filed), f.description, f.proposedUse, f.conversion, 'pr-filings', at]),
    ),
    insert(
      'facade_filings',
      ['property_id', 'cycle', 'filed_on', 'status', 'source_id', 'fetched_at'],
      dedupe(t.facades.filter((r) => prop(r.bbl)), (r) => r.bbl).map((r) => [pid(r.bbl), r.cycle, day(r.filed), r.status, 'pr-facades', at]),
    ),
    insert(
      'code_violations',
      ['property_id', 'open_count', 'open_most_serious', 'balance_due', 'latest_on', 'source_id', 'fetched_at'],
      dedupe(t.violations.filter((r) => prop(r.bbl)), (r) => r.bbl).map((r) => [pid(r.bbl), r.open, r.openClass1, r.balanceDue, day(r.latest), 'pr-violations', at]),
    ),
    insert(
      'securitized_loans',
      ['id', 'trust', 'loan_number', 'filing_url', 'balance', 'original_amount', 'rate', 'maturity_date', 'payment_status', 'servicer', 'special_servicing_date', 'reporting_period_end', 'source_id', 'fetched_at'],
      dedupe(t.loans, (l) => l.id).map((l) => [l.id, l.trust, l.assetNumber, l.filingUrl, l.balance, l.originalAmount, l.rate, day(l.maturity), l.paymentStatus, l.servicer, day(l.specialServicingDate), day(l.periodEnd), 'pr-sec', at]),
    ),
    insert(
      'securitized_loan_properties',
      ['loan_id', 'seq', 'property_id', 'name_reported', 'address_reported', 'city', 'zip', 'property_type', 'rentable_area', 'occupancy', 'noi', 'dscr', 'valuation', 'valuation_date', 'financials_date', 'tenant1', 'tenant1_sf', 'tenant1_lease_end', 'tenant2', 'tenant2_sf', 'tenant2_lease_end', 'tenant3', 'tenant3_sf', 'tenant3_lease_end'],
      dedupe(t.loans, (l) => l.id).flatMap((l) =>
        l.properties.map((p, i) => {
          const tn = (k: number) => [p.tenants[k]?.name ?? null, p.tenants[k]?.sf ?? null, day(p.tenants[k]?.leaseEnd)];
          return [l.id, i + 1, prop(p.bbl), p.name, p.address, p.city, p.zip, p.typeCode, p.rentableSf, p.occupancy, p.noi, p.dscr, p.valuation, day(p.valuationDate), day(p.financialsDate), ...tn(0), ...tn(1), ...tn(2)];
        }),
      ),
    ),
  ];
  if (t.rates) {
    const r = t.rates;
    const rows = ([['SOFR', r.sofr], ['UST5', r.t5], ['UST10', r.t10]] as const).filter(([, v]) => v).map(([k, v]) => [k, v!.date, v!.rate, 'pr-rates', at]);
    out.push(insert('market_rates', ['series', 'as_of', 'rate', 'source_id', 'fetched_at'], rows));
  }
  return out.filter((s) => s.trim()).join('\n') + `\n-- ${lit(at)}`;
}

function dedupe<T>(rows: T[], key: (r: T) => string): T[] {
  const seen = new Set<string>();
  return rows.filter((r) => {
    const k = key(r);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
