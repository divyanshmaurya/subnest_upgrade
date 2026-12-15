// Builds the small public-record digest the assistant's tools read: buildings named in the
// question (matched by address), the open and watched buildings, the top targets, the best
// conversion candidates, securitized loans coming due and the portfolio rollup. Lists are short
// so the request stays well under the server's input limit.

import { useCallback, useMemo } from 'react';
import type { Building } from '../../shared/records/types';
import { chatBuildingQuery, matchesBuildingQuery, queryChips } from '../../shared/buildingQuery';
import { sameOwnerBuildings } from '../../shared/sameOwner';
import { useQueryFacts } from './PlainSearch';
import type { AskBuilding, AskRecords } from '../../shared/recordsAskTools';
import { buildAddressIndex, searchBuildings } from '../../shared/addressMatch';
import { screenConversion } from '../../shared/conversionScreen';
import { portfolioRollup } from '../../shared/portfolio';
import type { TargetRow } from '../../shared/targetSignals';
import { isLenderName } from '../../shared/entityName';
import { isEntityName } from '../pages/HeroSearch';
import { usePortfolioOptional } from '../state/Portfolio';
import { useRecords } from './RecordsState';
import { useRecordsData, type RecordsData } from './useRecordsData';
import { useWatchlist } from './prefs';
import { useTargets } from './TargetsTab';
import { ASSET_TEXT } from './text';
import { useAnalytics, type Analytics } from './useAnalytics';

const EMPTY: RecordsData = {
  buildings: [], byBbl: new Map(), documents: [], docsByBbl: new Map(), reports: [], reportsByBbl: new Map(), loans: [], loansByBbl: new Map(),
  liens: [], liensByBbl: new Map(), charges: [], chargesByBbl: new Map(), storefronts: [], storefrontsByBbl: new Map(), facades: [], facadesByBbl: new Map(),
  violations: [], violationsByBbl: new Map(), filings: [], filingsByBbl: new Map(), housing: [], housingByBbl: new Map(), sales: [], salesByBbl: new Map(),
  rates: null, loaded: new Set(),
};

/** Street addresses in free text, e.g. "350 Fifth Avenue" or "1 W 34th St". */
const ADDRESS_RE = /\b\d{1,5}(?:-\d{1,4})?\s+(?:[NSEW]\.?\s+|North\s+|South\s+|East\s+|West\s+)?[A-Za-z0-9][A-Za-z0-9'.]*(?:\s+[A-Za-z0-9'.]+){0,3}?\s+(?:street|st|avenue|ave|av|broadway|place|pl|boulevard|blvd|road|rd|square|sq|plaza|plz|way|lane|ln|drive|dr|park|row|slip|terrace)\b\.?|\b\d{1,5}\s+(?:broadway|park\s+avenue\s+south|avenue\s+of\s+the\s+americas)\b/gi;

export function addressesIn(text: string): string[] {
  return [...new Set((text.match(ADDRESS_RE) ?? []).map((s) => s.trim()))].slice(0, 3);
}

function digestOf(b: Building, data: RecordsData, target: TargetRow | undefined): AskBuilding {
  const rep = [...(data.reportsByBbl.get(b.bbl) ?? [])].filter((r) => r.occupancy != null).sort((x, y) => y.year - x.year)[0];
  const docs = data.docsByBbl.get(b.bbl) ?? [];
  const latest = (cls: string) =>
    docs.filter((d) => d.docClass === cls).sort((x, y) => (y.documentDate ?? y.recordedOn ?? '').localeCompare(x.documentDate ?? x.recordedOn ?? ''))[0];
  const deed = latest('deed');
  const mort = latest('mortgage');
  const loan = data.loansByBbl.get(b.bbl)?.[0];
  const conv = b.assetClass === 'office' ? screenConversion(b) : null;
  return {
    bbl: b.bbl,
    address: b.address,
    assetClass: ASSET_TEXT(b),
    submarket: b.submarket,
    grossSf: b.grossSf,
    floors: b.floors,
    yearBuilt: b.yearBuilt,
    owner: isEntityName(b.owner) ? b.owner : null,
    occupancy: rep ? { pct: Math.round(rep.occupancy!), year: rep.year } : null,
    lastSale: deed ? { date: deed.documentDate ?? deed.recordedOn, amount: deed.amount } : null,
    lastMortgage: mort ? { date: mort.documentDate ?? mort.recordedOn, amount: mort.amount, lender: mort.party2.find((n) => isLenderName(n)) ?? null } : null,
    securitizedLoan: loan ? { balance: loan.balance, rate: loan.rate, maturity: loan.maturity, status: loan.paymentStatusLabel } : null,
    conversion: conv ? { eligible: conv.eligible, score: conv.score } : null,
    target: target ? { score: target.score, signals: target.signals.map((s) => `${s.label}: ${s.detail.replace(/[.\s]+$/, '')}`), names: target.signals.map((s) => s.label) } : null,
  };
}

/** The digest plus what only a named building needs: open violations and the owner's other buildings. */
function detailOf(b: Building, data: RecordsData, target: TargetRow | undefined, an: Analytics): AskBuilding {
  const v = data.violationsByBbl.get(b.bbl);
  const f = an.financeOf(b.bbl);
  const gid = an.owners().byBbl.get(b.bbl)?.[0];
  const g = gid ? an.owners().byId.get(gid) : undefined;
  // An owner that is not an entity is never shown, so it is not matched either.
  const same = isEntityName(b.owner) ? sameOwnerBuildings(b, data.buildings, data.docsByBbl, 200) : null;
  return {
    ...digestOf(b, data, target),
    violations: v ? { open: v.open, hazardous: v.openClass1, balanceDue: v.balanceDue, latest: v.latest } : null,
    sameOwner: same ? { count: same.length, buildings: same.slice(0, 6).map((s) => ({ address: s.building.address, assetClass: ASSET_TEXT(s.building), grossSf: s.building.grossSf })) } : undefined,
    valuation: f
      ? {
          value: f.appraisal.value,
          low: f.appraisal.low,
          high: f.appraisal.high,
          comps: f.appraisal.comps.value,
          income: f.appraisal.income.value,
          replacement: f.appraisal.replacement.value,
          debt: f.debt?.amount ?? null,
          debtSource: f.debt ? f.debt.label : null,
          ltv: f.ltv,
          basis: f.basis?.amount ?? null,
          alerts: f.alerts.map((a) => `${a.label}: ${a.detail}`),
          owner: g ? { name: g.name, buildings: g.bbls.length } : null,
        }
      : undefined,
  };
}

/**
 * Returns a function that builds the digest for one question, or undefined before the records
 * load. `earlier` is what the user asked before, newest first, so "who lent on it?" still finds
 * the building.
 */
export function useAskRecords(): (question: string, earlier?: string[]) => AskRecords | undefined {
  const rec = useRecords();
  const { data } = useRecordsData();
  const d = data ?? EMPTY;
  const { result } = useTargets(d);
  const { watched } = useWatchlist();
  const portfolio = usePortfolioOptional();
  const index = useMemo(() => buildAddressIndex(d.buildings), [d.buildings]);
  const facts = useQueryFacts(d);
  const areas = useMemo(() => [...new Set(d.buildings.map((b) => b.submarket).filter((s): s is string => !!s))], [d.buildings]);
  const targetBy = useMemo(() => new Map(result.ranked.map((t) => [t.bbl, t])), [result]);
  const an = useAnalytics(d);

  const base = useMemo(() => {
    if (!data) return null;
    const today = new Date().toISOString().slice(0, 10);
    const topTargets = result.ranked.slice(0, 10).map((t) => digestOf(t.building, data, t));
    const screened = data.buildings
      .filter((b) => b.assetClass === 'office')
      .map((b) => ({ b, s: screenConversion(b) }))
      .filter((x) => x.s.eligible)
      .sort((x, y) => y.s.score - x.s.score);
    const conversions = screened.slice(0, 8).map(({ b }) => digestOf(b, data, targetBy.get(b.bbl)));
    const loansDue = data.loans
      .filter((l) => l.maturity && l.maturity >= today)
      .sort((x, y) => x.maturity!.localeCompare(y.maturity!))
      .slice(0, 40)
      .map((l) => {
        const bbl = l.properties.find((p) => p.bbl)?.bbl ?? null;
        return { bbl, address: (bbl && data.byBbl.get(bbl)?.address) || l.properties[0]?.address || 'Address not reported', balance: l.balance, rate: l.rate, maturity: l.maturity!, status: l.paymentStatusLabel };
      });
    let pf: AskRecords['portfolio'] = null;
    if (portfolio && !portfolio.missingTable && portfolio.assets.length) {
      const r = portfolioRollup(portfolio.assets, today);
      pf = {
        buildings: r.buildings,
        grossSf: r.grossSf,
        occupancy: r.occupancy,
        noi: r.noi,
        debt: r.debt,
        weightedRate: r.weightedRate,
        maturing24: r.maturing24,
        assets: portfolio.assets.slice(0, 12).map((a) => ({ name: a.name, address: a.address ?? null, loans: a.loans.length, maturities: a.loans.map((l) => l.maturity).filter((m): m is string => !!m) })),
      };
    }
    return { topTargets, conversions, conversionEligible: screened.length, loansDue, portfolio: pf };
  }, [data, result, targetBy, portfolio]);

  return useCallback(
    (question: string, earlier: string[] = []) => {
      if (!data || !base) return undefined;
      const bbls: string[] = [];
      for (const a of [question, ...earlier.slice(0, 3)].flatMap(addressesIn)) {
        const hit = searchBuildings(index, a, 1)[0];
        if (hit && hit.score >= 0.6) bbls.push(hit.bbl);
      }
      const open = new URLSearchParams(window.location.search).get('bbl');
      if (open) bbls.push(open);
      bbls.push(...[...watched].slice(0, 5));
      const named = [...new Set(bbls)]
        .map((bbl) => data.byBbl.get(bbl))
        .filter((b): b is Building => !!b)
        .slice(0, 8)
        .map((b) => detailOf(b, data, targetBy.get(b.bbl), an));
      const query = chatBuildingQuery(question, earlier[0] ?? null, { submarkets: areas });
      let search: AskRecords['search'] = null;
      if (query) {
        const today = new Date().toISOString().slice(0, 10);
        const hits = data.buildings.filter((b) =>
          matchesBuildingQuery(
            facts(b, new Set(targetBy.get(b.bbl)?.signals.map((s) => s.key) ?? []), query.conversionEligible == null ? null : b.assetClass === 'office' && screenConversion(b).eligible),
            query,
            today,
          ),
        );
        search = {
          filters: queryChips(query).map((c) => c.label),
          buyBoxOnly: query.signals.length > 0,
          count: hits.length,
          totalSf: hits.reduce((n, b) => n + (b.grossSf ?? 0), 0),
          buildings: hits.sort((x, y) => (y.grossSf ?? 0) - (x.grossSf ?? 0)).slice(0, 10).map((b) => digestOf(b, data, targetBy.get(b.bbl))),
        };
      }
      return {
        checkedAt: rec.manifest?.generatedAt ?? null,
        buildingCount: data.buildings.length,
        named,
        search,
        topTargets: base.topTargets,
        targetFunnel: { total: result.funnel.total, inBox: result.funnel.inBox, withSignal: result.funnel.withSignal },
        conversions: base.conversions,
        conversionEligible: base.conversionEligible,
        loansDue: base.loansDue,
        portfolio: base.portfolio,
      };
    },
    [data, base, index, watched, targetBy, result, rec.manifest, facts, areas, an],
  );
}
