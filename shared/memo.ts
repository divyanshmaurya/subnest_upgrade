// Builds the only input the memo writer sees (pre-formatted metrics and flags), plus a
// deterministic template memo used when live AI is unavailable.

import { FIELD_DEFS, type FinancingInputs, type MemoExtraction } from './types.js';
import { metricLines, strField, numField, type DealMetrics, type ReviewFlags } from './deal.js';
import { fmtDate, fmtMoney, fmtPct, fmtPctPoints, fmtPsf, fmtRatio, fmtSf } from './format.js';
import type { ReturnsAnalysis } from './returns.js';

export interface MemoInput {
  property: Record<string, string>;
  asOf: string;
  metrics: Record<string, string>;
  rollover24: { share: string; leases: string[] };
  concentration: { topTenant: string; topThreeShare: string };
  financing: { assumptions: string; loan: string; debtService: string; dscr: string; cashOnCash: string } | null;
  capRateSensitivity: string[];
  /** Hold-period returns on the underwriting assumptions set in the app (not memo figures). */
  returns: {
    assumptions: string;
    leveredIrr: string;
    unleveredIrr: string;
    equityMultiple: string;
    exitValue: string;
    maxPriceForTarget: string;
  } | null;
  flags: string[];
}

export function buildMemoInput(
  ex: MemoExtraction,
  m: DealMetrics,
  fin: FinancingInputs,
  review: ReviewFlags,
  returns?: ReturnsAnalysis | { error: string } | null,
): MemoInput {
  const ra = returns && !('error' in returns) ? returns : null;
  const lines = metricLines(m, fin);
  const get = (k: string) => lines.find((l) => l.key === k)?.display ?? '—';
  const f = ex.fields;
  const tenants = new Set(ex.rentRoll.filter((r) => !r.vacant).map((r) => r.tenant)).size;

  const flags: string[] = [];
  for (const c of m.checks) {
    if (c.status === 'mismatch') {
      flags.push(`${c.label}: stated ${c.statedDisplay} vs. computed ${c.computedDisplay} (difference ${c.diffDisplay}).`);
    }
  }
  for (const r of ex.rentRoll) {
    const reasons = review.rows[r.id];
    if (reasons?.length) flags.push(`${r.tenant} (suite ${r.suite}): ${reasons.join('; ')}`);
  }
  for (const [key, reasons] of Object.entries(review.fields)) {
    const nonCheck = (reasons ?? []).filter((x) => !x.startsWith("Doesn't reconcile"));
    const label = FIELD_DEFS.find((d) => d.key === key)?.label ?? key;
    if (nonCheck.length) flags.push(`${label}: ${nonCheck.join('; ')}`);
  }

  return {
    property: {
      name: strField(f.propertyName) ?? 'Unnamed property',
      address: strField(f.address) ?? '—',
      submarket: strField(f.submarket) ?? '—',
      buildingClass: strField(f.buildingClass) ?? '—',
      stories: strField(f.stories) ?? '—',
      yearBuiltRenovated: strField(f.yearBuilt) ?? '—',
    },
    asOf: fmtDate(m.asOf),
    metrics: {
      askingPrice: fmtMoney(m.price),
      rentableSf: fmtSf(m.rsf),
      pricePerSf: get('pricePerSf'),
      statedNoi: fmtMoney(m.noi),
      goingInCapRate: get('capRate'),
      statedGrossRent: fmtMoney(numField(f.grossRent)),
      statedOperatingExpenses: fmtMoney(numField(f.operatingExpenses)),
      inPlaceRentFromRentRoll: get('inPlaceRent'),
      averageRentPerSf: get('avgRentPsf'),
      occupancyFromRentRoll: get('occupancy'),
      statedOccupancy: fmtPctPoints(numField(f.statedOccupancy)),
      leasedSf: fmtSf(m.totals.leasedSf),
      vacantSf: fmtSf(m.totals.vacantSf),
      tenantCount: String(tenants),
      waltBySf: get('waltSf'),
      waltByRent: get('waltRent'),
    },
    rollover24: {
      share: get('rollover24'),
      leases: m.rollover.rows.map((r) => `${r.tenant}: ${fmtSf(r.sf)}, expires ${fmtDate(r.leaseEnd)}`),
    },
    concentration: {
      topTenant: m.concentration.top
        ? `${m.concentration.top.tenant}: ${fmtPct(m.concentration.top.share, 1)} of rent`
        : '—',
      topThreeShare: fmtPct(m.concentration.top3Share, 1),
    },
    financing: m.financing
      ? {
          assumptions: `${fmtPct(fin.ltv, 0)} LTV, ${fmtPct(fin.rate)} interest, ${fin.amortYears > 0 ? `${fin.amortYears}-year amortization` : 'interest-only'}`,
          loan: get('loan'),
          debtService: get('debtService'),
          dscr: get('dscr'),
          cashOnCash: get('cashOnCash'),
        }
      : null,
    capRateSensitivity: m.sensitivity.map(
      (s) => `${s.delta === 0 ? 'At asking' : `${s.delta > 0 ? '+' : '−'}${Math.abs(s.delta * 100).toFixed(0)}% price`} (${fmtMoney(s.price)}): ${fmtPct(s.capRate)}`,
    ),
    returns: ra
      ? {
          assumptions: `${ra.ops.assumptions.holdYears}-year hold, ${fmtPct(ra.ops.assumptions.exitCap)} exit cap, market rent ${fmtPsf(ra.ops.assumptions.marketRentPsf)}/SF growing ${fmtPct(ra.ops.assumptions.marketRentGrowth, 1)} a year, ${fmtPct(ra.ops.assumptions.renewalProb, 0)} renewal probability, ${ra.ops.assumptions.downtimeMonths} months downtime`,
          leveredIrr: fmtPct(ra.base.leveredIrr, 1),
          unleveredIrr: fmtPct(ra.base.unleveredIrr, 1),
          equityMultiple: fmtRatio(ra.base.equityMultiple),
          exitValue: fmtMoney(ra.base.exitValue),
          maxPriceForTarget:
            ra.maxPrice == null
              ? `no price from 30% to 200% of asking reaches a ${fmtPct(ra.ops.assumptions.targetLeveredIrr, 1)} levered IRR`
              : `${fmtMoney(ra.maxPrice)} for a ${fmtPct(ra.ops.assumptions.targetLeveredIrr, 1)} levered IRR`,
        }
      : null,
    flags,
  };
}

/** Deterministic memo built only from MemoInput strings (used when live AI is unavailable). */
export function templateMemo(i: MemoInput): string {
  const p = i.property;
  const mt = i.metrics;
  const out: string[] = [];
  out.push(`# Investment memo (draft): ${p.name}`);
  out.push(`${p.address} · ${p.submarket} · ${p.buildingClass} · ${p.stories} stories · built/renovated ${p.yearBuiltRenovated}`);
  out.push('');
  out.push(`Based on the offering memo and rent roll as of ${i.asOf}. Figures computed by SubNest from the extracted data.`);
  out.push('');
  out.push('## Summary');
  out.push(
    `${p.name} is offered at ${mt.askingPrice} (${mt.pricePerSf}/SF), a ${mt.goingInCapRate} going-in cap rate on stated NOI of ${mt.statedNoi}. ` +
      `The rent roll shows ${mt.occupancyFromRentRoll} occupancy across ${mt.tenantCount} tenants, with a weighted average lease term of ${mt.waltBySf} by SF (${mt.waltByRent} by rent).`,
  );
  out.push('');
  out.push('## Income and lease profile');
  out.push(`- In-place rent from the rent roll: ${mt.inPlaceRentFromRentRoll} (average ${mt.averageRentPerSf}/SF); stated gross rent ${mt.statedGrossRent}.`);
  out.push(`- Operating expenses ${mt.statedOperatingExpenses}; vacant space ${mt.vacantSf}.`);
  out.push(`- Rent expiring in the next 24 months: ${i.rollover24.share}.`);
  for (const l of i.rollover24.leases) out.push(`  - ${l}`);
  out.push(`- Largest tenant: ${i.concentration.topTenant}; top three tenants: ${i.concentration.topThreeShare} of rent.`);
  if (i.financing) {
    out.push('');
    out.push(`## Financing (${i.financing.assumptions})`);
    out.push(`- Loan ${i.financing.loan}; annual debt service ${i.financing.debtService}.`);
    out.push(`- DSCR ${i.financing.dscr}; year-one cash-on-cash ${i.financing.cashOnCash}.`);
  }
  if (i.capRateSensitivity.length) {
    out.push('');
    out.push('## Cap rate at different prices');
    for (const s of i.capRateSensitivity) out.push(`- ${s}`);
  }
  if (i.returns) {
    out.push('');
    out.push('## Returns (underwriting assumptions, not memo figures)');
    out.push(`- ${i.returns.assumptions}.`);
    out.push(`- Levered IRR ${i.returns.leveredIrr}; unlevered IRR ${i.returns.unleveredIrr}; equity multiple ${i.returns.equityMultiple}; exit value ${i.returns.exitValue}.`);
    out.push(`- Highest price: ${i.returns.maxPriceForTarget}.`);
  }
  out.push('');
  out.push('## Items needing review');
  if (i.flags.length) for (const f of i.flags) out.push(`- ${f}`);
  else out.push('- No cross-check differences or low-confidence fields.');
  out.push('');
  out.push('## Next steps');
  out.push('- Reconcile the flagged items with the seller before relying on stated figures.');
  out.push('- Review leases expiring in the next 24 months and underwrite renewal or re-leasing.');
  out.push('- Confirm operating expenses and real estate taxes against actuals.');
  return out.join('\n');
}
