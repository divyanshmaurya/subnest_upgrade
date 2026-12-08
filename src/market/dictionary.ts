// Data dictionary for the Data page: what each table holds and what each column means.

export interface ColumnDoc {
  name: string;
  type: string;
  note: string;
  key?: 'PK' | 'FK';
}

export interface TableDoc {
  name: string;
  group: 'Reference' | 'Facts' | 'Quality' | 'Derived';
  about: string;
  columns: ColumnDoc[];
}

export const DICTIONARY: TableDoc[] = [
  {
    name: 'properties',
    group: 'Reference',
    about: 'One row per Manhattan commercial building from the city tax-lot file (PLUTO), keyed by BBL.',
    columns: [
      { name: 'id', type: 'text', note: 'pr- plus the 10-digit BBL', key: 'PK' },
      { name: 'parcel_id', type: 'text', note: 'Borough-block-lot (BBL)' },
      { name: 'address', type: 'text', note: 'As the city records it' },
      { name: 'asset_class, city_building_class', type: 'text', note: 'Office, retail, multifamily, mixed use, hotel, industrial; the city class code' },
      { name: 'gross_area, office_area, retail_area', type: 'numeric', note: 'Square feet, city record' },
      { name: 'year_built, floors, zoning, built_far, allowed_far', type: 'mixed', note: 'Physical and zoning facts' },
      { name: 'owner_name_recorded', type: 'text', note: 'Owner as recorded; can be a single-purpose entity' },
      { name: 'source_id, fetched_at', type: 'text, timestamptz', note: 'Which public source and when SubNest fetched it' },
    ],
  },
  {
    name: 'sources',
    group: 'Quality',
    about: 'Each public source: its name, when it was last checked and how many rows it returned.',
    columns: [
      { name: 'id', type: 'text', note: 'pr- plus the source id', key: 'PK' },
      { name: 'last_refreshed', type: 'date', note: 'Last successful fetch' },
      { name: 'rows_received', type: 'integer', note: 'Rows kept on the last sync' },
    ],
  },
  {
    name: 'recorded_documents',
    group: 'Facts',
    about: 'Deeds, mortgages, assignments and satisfactions recorded with the city register (ACRIS).',
    columns: [
      { name: 'id', type: 'text', note: 'The city document id', key: 'PK' },
      { name: 'property_id', type: 'text', note: 'properties.id (the building)', key: 'FK' },
      { name: 'doc_class', type: 'text', note: 'deed, mortgage, assignment, satisfaction, other' },
      { name: 'document_date, recorded_on', type: 'date', note: 'Dated and recorded' },
      { name: 'amount', type: 'numeric', note: 'Dollars, as recorded' },
      { name: 'party1, party2', type: 'text[]', note: 'Grantor/grantee or borrower/lender, as recorded' },
      { name: 'source_id, fetched_at', type: 'text, timestamptz', note: 'Which public source and when SubNest fetched it' },
    ],
  },
  {
    name: 'recorded_sales',
    group: 'Facts',
    about: 'Rolling and annual sales from the city Department of Finance.',
    columns: [
      { name: 'property_id', type: 'text', note: 'properties.id (the building)', key: 'FK' },
      { name: 'sale_date, price', type: 'date, numeric', note: 'As published; nominal sales are dropped' },
      { name: 'acris_document_id', type: 'text', note: 'The same sale in ACRIS, when matched' },
      { name: 'source_id, fetched_at', type: 'text, timestamptz', note: 'Which public source and when SubNest fetched it' },
    ],
  },
  {
    name: 'building_reports',
    group: 'Facts',
    about: 'Annual energy benchmarking (Local Law 84), including self-reported occupancy.',
    columns: [
      { name: 'property_id', type: 'text', note: 'properties.id (the building)', key: 'FK' },
      { name: 'report_year', type: 'integer', note: 'Calendar year reported', key: 'PK' },
      { name: 'occupancy', type: 'numeric', note: 'Percent of floor area, self-reported' },
      { name: 'energy_star, site_eui, emissions', type: 'numeric', note: 'As reported' },
      { name: 'source_id, fetched_at', type: 'text, timestamptz', note: 'Which public source and when SubNest fetched it' },
    ],
  },
  {
    name: 'securitized_loans',
    group: 'Facts',
    about: 'Loans in public CMBS trusts from SEC Form ABS-EE filings. One loan split across trusts is one row per piece.',
    columns: [
      { name: 'id', type: 'text', note: 'Trust CIK plus asset number', key: 'PK' },
      { name: 'balance, rate, maturity_date', type: 'numeric, numeric, date', note: 'Rate is a fraction' },
      { name: 'payment_status, special_servicing_date', type: 'text, date', note: 'As reported by the servicer' },
      { name: 'filing_url', type: 'text', note: 'The SEC filing' },
      { name: 'source_id, fetched_at', type: 'text, timestamptz', note: 'Which public source and when SubNest fetched it' },
    ],
  },
  {
    name: 'securitized_loan_properties',
    group: 'Facts',
    about: 'The buildings behind each securitized loan, with the financials the servicer reports.',
    columns: [
      { name: 'loan_id', type: 'text', note: 'securitized_loans.id', key: 'FK' },
      { name: 'property_id', type: 'text', note: 'Matched building, or null', key: 'FK' },
      { name: 'occupancy, noi, dscr, valuation', type: 'numeric', note: 'As reported, with their dates' },
      { name: 'tenant1..3, sf, lease_end', type: 'mixed', note: 'Largest tenants as reported' },
    ],
  },
  {
    name: 'lien_notices',
    group: 'Facts',
    about: 'Buildings on the city tax-lien sale notice lists.',
    columns: [
      { name: 'property_id', type: 'text', note: 'properties.id (the building)', key: 'FK' },
      { name: 'list_month, cycle', type: 'date, text', note: 'Which list' },
      { name: 'water_debt_only', type: 'boolean', note: 'Water and sewer charges only' },
      { name: 'source_id, fetched_at', type: 'text, timestamptz', note: 'Which public source and when SubNest fetched it' },
    ],
  },
  {
    name: 'property_charges',
    group: 'Facts',
    about: 'Past-due property charges from the city.',
    columns: [
      { name: 'property_id', type: 'text', note: 'properties.id (the building)', key: 'FK' },
      { name: 'past_due', type: 'numeric', note: 'Dollars' },
      { name: 'payment_plan', type: 'boolean', note: 'On a payment plan' },
      { name: 'source_id, fetched_at', type: 'text, timestamptz', note: 'Which public source and when SubNest fetched it' },
    ],
  },
  {
    name: 'job_filings, housing_jobs',
    group: 'Facts',
    about: 'Building permit filings (DOB NOW and BIS) and housing-unit jobs, including office-to-residential conversions.',
    columns: [
      { name: 'property_id', type: 'text', note: 'properties.id (the building)', key: 'FK' },
      { name: 'job_type, status, filed_on', type: 'text, text, date', note: 'As filed' },
      { name: 'is_conversion', type: 'boolean', note: 'Change of use to residential' },
      { name: 'units_initial, units_proposed', type: 'integer', note: 'Housing jobs only' },
      { name: 'source_id, fetched_at', type: 'text, timestamptz', note: 'Which public source and when SubNest fetched it' },
    ],
  },
  {
    name: 'facade_filings, code_violations, storefronts',
    group: 'Facts',
    about: 'Facade inspection status, open code violations and ground-floor storefront vacancy.',
    columns: [
      { name: 'property_id', type: 'text', note: 'properties.id (the building)', key: 'FK' },
      { name: 'status', type: 'text', note: 'Safe, SWARMP or Unsafe, as filed' },
      { name: 'open_count, balance_due', type: 'integer, numeric', note: 'Open violations' },
      { name: 'storefronts, vacant', type: 'integer', note: 'Storefront registry' },
      { name: 'source_id, fetched_at', type: 'text, timestamptz', note: 'Which public source and when SubNest fetched it' },
    ],
  },
  {
    name: 'market_rates',
    group: 'Reference',
    about: 'Benchmark rates for loan sizing: SOFR and the 5- and 10-year Treasury, from the Federal Reserve.',
    columns: [
      { name: 'series, as_of', type: 'text, date', note: 'SOFR, UST5, UST10', key: 'PK' },
      { name: 'rate', type: 'numeric', note: 'Percent' },
      { name: 'source_id, fetched_at', type: 'text, timestamptz', note: 'Which public source and when SubNest fetched it' },
    ],
  },
  {
    name: 'sync_runs',
    group: 'Quality',
    about: "Every hourly sync: when it started and finished, and each source's state and row count.",
    columns: [
      { name: 'id', type: 'text', note: 'Run id', key: 'PK' },
      { name: 'ok', type: 'boolean', note: 'All sources loaded or skipped on purpose' },
      { name: 'sources', type: 'jsonb', note: 'Per source: state, rows, note' },
    ],
  },
];
