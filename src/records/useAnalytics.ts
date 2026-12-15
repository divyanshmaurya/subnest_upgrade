import { useMemo } from 'react';
import { appraisalContext, normalizeAssumptions, DEFAULT_APPRAISAL, type AppraisalAssumptions, type AppraisalContext } from '../../shared/appraisal';
import { todayInNewYork } from '../../shared/dates';
import { resolveOwners, type OwnerResolution } from '../../shared/ownerGroups';
import { buildingFinance, callList, financeContext, lenderScorecards, ownerScorecard, type BuildingFinance, type FinanceContext, type LenderCard, type OwnerScorecard } from '../../shared/scorecards';
import { useWorkspaceItems } from '../state/WorkspaceItems';
import { usePref } from './prefs';
import type { RecordsData } from './useRecordsData';

/**
 * Appraisals, building finances, owner groups and the bank and owner scorecards, computed from the
 * loaded public record plus the firm's own setups and owner links. Each part is worked out the
 * first time a screen asks for it and kept until the data, setups, links or assumptions change.
 */
export interface Analytics {
  assumptions: AppraisalAssumptions;
  setAssumptions: (a: AppraisalAssumptions, logDetail?: string) => void;
  appraisal: AppraisalContext;
  finance: FinanceContext;
  /** One building (cheap). */
  financeOf: (bbl: string) => BuildingFinance | null;
  /** Every building (about a second the first time). */
  all: () => BuildingFinance[];
  callList: () => BuildingFinance[];
  owners: () => OwnerResolution;
  ownerCard: (groupId: string) => OwnerScorecard | null;
  lenders: () => LenderCard[];
  today: string;
}

interface Engine extends Omit<Analytics, 'assumptions' | 'setAssumptions'> {
  key: string;
}

const engines = new WeakMap<RecordsData, Engine>();

function build(data: RecordsData, key: string, a: AppraisalAssumptions, setups: ReturnType<typeof useWorkspaceItems>['setups'], links: ReturnType<typeof useWorkspaceItems>['links']): Engine {
  const today = todayInNewYork();
  const occ = new Map<string, number>();
  for (const [bbl, rs] of data.reportsByBbl) {
    const r = rs.find((x) => x.occupancy != null);
    if (r) occ.set(bbl, r.occupancy!);
  }
  const appraisal = appraisalContext({ buildings: data.buildings, byBbl: data.byBbl, documents: data.documents, sales: data.sales, loans: data.loans, occupancyByBbl: occ, setups, assumptions: a, now: today });
  const finance = financeContext({ byBbl: data.byBbl, documents: data.documents, docsByBbl: data.docsByBbl, loansByBbl: data.loansByBbl, reportsByBbl: data.reportsByBbl, appraisal });
  const one = new Map<string, BuildingFinance>();
  const financeOf = (bbl: string) => {
    let f = one.get(bbl);
    if (!f) {
      const b = data.byBbl.get(bbl);
      if (!b) return null;
      f = buildingFinance(b, finance);
      one.set(bbl, f);
    }
    return f;
  };
  let allRows: BuildingFinance[] | null = null;
  let calls: BuildingFinance[] | null = null;
  let owners: OwnerResolution | null = null;
  let lenders: LenderCard[] | null = null;
  const cards = new Map<string, OwnerScorecard | null>();
  const e: Engine = {
    key,
    today,
    appraisal,
    finance,
    financeOf,
    all: () => (allRows ??= data.buildings.map((b) => financeOf(b.bbl)!)),
    callList: () => (calls ??= callList(e.all())),
    owners: () => (owners ??= resolveOwners(data.buildings, data.docsByBbl, data.documents, links)),
    ownerCard: (id) => {
      if (!cards.has(id)) {
        const g = e.owners().byId.get(id);
        cards.set(id, g ? ownerScorecard(g, financeOf, data.documents) : null);
      }
      return cards.get(id)!;
    },
    lenders: () => (lenders ??= lenderScorecards(data.documents, e.all())),
  };
  return e;
}

export function useAnalytics(data: RecordsData): Analytics {
  const items = useWorkspaceItems();
  const [assumptions, setAssumptions] = usePref<AppraisalAssumptions>('appraisal', DEFAULT_APPRAISAL, normalizeAssumptions);
  const key = useMemo(() => JSON.stringify([assumptions, items.setups, items.links]), [assumptions, items.setups, items.links]);
  const engine = useMemo(() => {
    const cur = engines.get(data);
    if (cur && cur.key === key) return cur;
    const e = build(data, key, assumptions, items.setups, items.links);
    engines.set(data, e);
    return e;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, key]);
  return useMemo(() => ({ ...engine, assumptions, setAssumptions }), [engine, assumptions, setAssumptions]);
}
