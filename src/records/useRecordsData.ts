import { useEffect, useMemo, useState } from 'react';
import type {
  Building,
  BuildingReport,
  FacadeFiling,
  HousingJob,
  JobFiling,
  LienNotice,
  MarketRates,
  PropertyCharge,
  RecordedDocument,
  RecordedSale,
  RecordSourceId,
  SecLoan,
  StorefrontSummary,
  ViolationSummary,
} from '../../shared/records/types';
import { useRecords } from './RecordsState';

/** Every public-record table the screens use, loaded on first need and grouped by BBL. */
export interface RecordsData {
  buildings: Building[];
  byBbl: Map<string, Building>;
  documents: RecordedDocument[];
  docsByBbl: Map<string, RecordedDocument[]>;
  reports: BuildingReport[];
  reportsByBbl: Map<string, BuildingReport[]>;
  loans: SecLoan[];
  loansByBbl: Map<string, SecLoan[]>;
  liens: LienNotice[];
  liensByBbl: Map<string, LienNotice[]>;
  charges: PropertyCharge[];
  chargesByBbl: Map<string, PropertyCharge>;
  storefronts: StorefrontSummary[];
  storefrontsByBbl: Map<string, StorefrontSummary>;
  facades: FacadeFiling[];
  facadesByBbl: Map<string, FacadeFiling>;
  violations: ViolationSummary[];
  violationsByBbl: Map<string, ViolationSummary>;
  filings: JobFiling[];
  filingsByBbl: Map<string, JobFiling[]>;
  housing: HousingJob[];
  housingByBbl: Map<string, HousingJob[]>;
  sales: RecordedSale[];
  salesByBbl: Map<string, RecordedSale[]>;
  rates: MarketRates | null;
  /** Sources whose rows are present. */
  loaded: Set<RecordSourceId>;
}

function group<T>(rows: T[], key: (r: T) => string | null): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    if (!k) continue;
    const a = m.get(k);
    if (a) a.push(r);
    else m.set(k, [r]);
  }
  return m;
}
function index<T>(rows: T[], key: (r: T) => string): Map<string, T> {
  return new Map(rows.map((r) => [key(r), r]));
}

const IDS: RecordSourceId[] = ['pluto', 'acris', 'benchmarking', 'sec', 'liens', 'charges', 'storefronts', 'facades', 'violations', 'filings', 'housing', 'sales', 'rates'];

let cache: Promise<RecordsData> | null = null;
let cacheKey = '';

export function useRecordsData(): { data: RecordsData | null; status: 'loading' | 'ready' | 'error' } {
  const r = useRecords();
  const [data, setData] = useState<RecordsData | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  useEffect(() => {
    if (r.status === 'loading') return;
    if (r.status === 'error') {
      setStatus('error');
      return;
    }
    const k = `${r.origin}:${r.manifest?.generatedAt}`;
    if (!cache || cacheKey !== k) {
      cacheKey = k;
      cache = Promise.all(IDS.map((id) => r.file<unknown>(id))).then((files) => {
        const f = Object.fromEntries(IDS.map((id, i) => [id, files[i]])) as Record<RecordSourceId, { rows: unknown[] } | null>;
        const rows = <T,>(id: RecordSourceId) => (f[id]?.rows ?? []) as T[];
        const buildings = rows<Building>('pluto');
        const documents = rows<RecordedDocument>('acris');
        const reports = rows<BuildingReport>('benchmarking');
        const loans = rows<SecLoan>('sec');
        const liens = rows<LienNotice>('liens');
        const charges = rows<PropertyCharge>('charges');
        const storefronts = rows<StorefrontSummary>('storefronts');
        const facades = rows<FacadeFiling>('facades');
        const violations = rows<ViolationSummary>('violations');
        const filings = rows<JobFiling>('filings');
        const housing = rows<HousingJob>('housing');
        const sales = rows<RecordedSale>('sales');
        const loansByBbl = new Map<string, SecLoan[]>();
        for (const l of loans) for (const bbl of new Set(l.properties.map((p) => p.bbl).filter(Boolean) as string[])) loansByBbl.set(bbl, [...(loansByBbl.get(bbl) ?? []), l]);
        const ratesRows = rows<MarketRates>('rates');
        return {
          buildings,
          byBbl: index(buildings, (b) => b.bbl),
          documents,
          docsByBbl: group(documents, (d) => d.bbl),
          reports,
          reportsByBbl: group(
            [...reports].sort((a, b) => b.year - a.year),
            (x) => x.bbl,
          ),
          loans,
          loansByBbl,
          liens,
          liensByBbl: group(liens, (x) => x.bbl),
          charges,
          chargesByBbl: index(charges, (x) => x.bbl),
          storefronts,
          storefrontsByBbl: index(storefronts, (x) => x.bbl),
          facades,
          facadesByBbl: index(facades, (x) => x.bbl),
          violations,
          violationsByBbl: index(violations, (x) => x.bbl),
          filings,
          filingsByBbl: group(filings, (x) => x.bbl),
          housing,
          housingByBbl: group(housing, (x) => x.bbl),
          sales,
          salesByBbl: group(sales, (x) => x.bbl),
          rates: ratesToFraction(ratesRows[0] ?? null),
          loaded: new Set(IDS.filter((id) => (f[id]?.rows.length ?? 0) > 0)),
        };
      });
    }
    let live = true;
    cache.then(
      (d) => {
        if (!live) return;
        setData(d);
        setStatus('ready');
      },
      () => live && setStatus('error'),
    );
    return () => {
      live = false;
    };
  }, [r]);
  return useMemo(() => ({ data, status }), [data, status]);
}

/** The rates file keeps percent as published (3.91); the calculators take fractions (0.0391). */
export function ratesToFraction(r: MarketRates | null): MarketRates | null {
  if (!r) return null;
  const f = (v: MarketRates['sofr']) => (v ? { rate: v.rate > 0.5 ? v.rate / 100 : v.rate, date: v.date } : null);
  return { sofr: f(r.sofr), t5: f(r.t5), t10: f(r.t10) };
}
