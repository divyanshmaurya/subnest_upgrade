// Distribution waterfall for one LP and one GP (the GP may co-invest). Dated contributions and
// distributable cash by period. Order in each period:
//   1. Return of capital, pro rata to unreturned capital.
//   2. Preferred return, compounded annually on unreturned capital plus unpaid pref, pro rata.
//   3. Pro rata (by contributed capital) until the LP's IRR reaches the first tier's hurdle.
//   4. Up to three tiers. Tier k's split applies from its LP IRR hurdle until the LP's IRR reaches
//      the next tier's hurdle; the last tier has no cap.
// Time is measured in days ÷ 365 throughout, the same convention as xirr, so paying exactly up
// to a hurdle gives an LP IRR equal to that hurdle.

export interface Contribution {
  date: string;
  lp: number;
  gp: number;
}

export interface DistributablePeriod {
  date: string;
  cash: number;
}

export interface WaterfallTier {
  /** LP IRR at which this split starts. */
  hurdle: number;
  /** LP share of cash in this tier, 0..1; the GP gets the rest. */
  lpSplit: number;
}

export interface WaterfallInput {
  contributions: Contribution[];
  periods: DistributablePeriod[];
  /** Annual preferred return, compounded annually. 0 = none. */
  prefRate: number;
  /** Up to three tiers, by ascending hurdle. */
  tiers: WaterfallTier[];
}

export type TierName = 'Return of capital' | 'Preferred return' | 'Pro rata' | 'Tier 1' | 'Tier 2' | 'Tier 3';

export interface TierAllocation {
  tier: TierName;
  lp: number;
  gp: number;
}

export interface WaterfallPeriod {
  date: string;
  cash: number;
  lp: number;
  gp: number;
  tiers: TierAllocation[];
}

export interface WaterfallResult {
  periods: WaterfallPeriod[];
  totals: { lp: number; gp: number; byTier: TierAllocation[] };
  lpIrr: number | null;
  gpIrr: number | null;
  lpMultiple: number | null;
  gpMultiple: number | null;
  /** Problems with the input, in plain words. */
  warnings: string[];
}

const DAY_MS = 86_400_000;
const ms = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
const yearsBetween = (a: string, b: string) => (ms(b) - ms(a)) / DAY_MS / 365;

/** IRR on dated flows (days ÷ 365), by bisection. Null if flows never change sign. */
export function xirr(flows: { date: string; amount: number }[]): number | null {
  if (!flows.some((f) => f.amount < 0) || !flows.some((f) => f.amount > 0)) return null;
  const t0 = flows.reduce((m, f) => (f.date < m ? f.date : m), flows[0].date);
  const pts = flows.map((f) => ({ t: yearsBetween(t0, f.date), a: f.amount }));
  const npv = (r: number) => pts.reduce((s, p) => s + p.a / Math.pow(1 + r, p.t), 0);
  let lo = -0.9999;
  let hi = 100;
  let fLo = npv(lo);
  const fHi = npv(hi);
  if (!Number.isFinite(fLo) || !Number.isFinite(fHi) || Math.sign(fLo) === Math.sign(fHi)) return null;
  for (let i = 0; i < 300; i++) {
    const mid = (lo + hi) / 2;
    const f = npv(mid);
    if (f === 0 || hi - lo < 1e-13) return mid;
    if (Math.sign(f) === Math.sign(fLo)) {
      lo = mid;
      fLo = f;
    } else hi = mid;
  }
  return (lo + hi) / 2;
}

const EPS = 1e-9;
const TIER_NAMES: TierName[] = ['Tier 1', 'Tier 2', 'Tier 3'];

export function runWaterfall(input: WaterfallInput): WaterfallResult {
  const warnings: string[] = [];
  const tiers = [...input.tiers].sort((a, b) => a.hurdle - b.hurdle).slice(0, 3);
  if (input.tiers.length > 3) warnings.push('Only the first three tiers are used.');
  for (const t of tiers) if (t.lpSplit < 0 || t.lpSplit > 1) warnings.push(`Tier split ${t.lpSplit} is outside 0 to 1.`);

  type Ev = { date: string; kind: 'c'; c: Contribution } | { date: string; kind: 'd'; idx: number; p: DistributablePeriod };
  const events: Ev[] = [
    ...input.contributions.map((c) => ({ date: c.date.slice(0, 10), kind: 'c' as const, c })),
    ...input.periods.map((p, idx) => ({ date: p.date.slice(0, 10), kind: 'd' as const, idx, p })),
  ];
  // Contributions before distributions on the same date.
  events.sort((a, b) => a.date.localeCompare(b.date) || (a.kind === b.kind ? 0 : a.kind === 'c' ? -1 : 1));

  const capital = { lp: 0, gp: 0 };
  const pref = { lp: 0, gp: 0 };
  const contributed = { lp: 0, gp: 0 };
  /** LP hurdle accounts: FV of LP contributions − FV of LP distributions at each tier hurdle. */
  const hurdleAcct = tiers.map(() => 0);
  let last: string | null = null;

  const periods: WaterfallPeriod[] = new Array(input.periods.length);
  const lpFlows: { date: string; amount: number }[] = [];
  const gpFlows: { date: string; amount: number }[] = [];

  const accrue = (to: string) => {
    if (last != null) {
      const dt = yearsBetween(last, to);
      if (dt > 0) {
        const g = Math.pow(1 + input.prefRate, dt) - 1;
        pref.lp += (capital.lp + pref.lp) * g;
        pref.gp += (capital.gp + pref.gp) * g;
        tiers.forEach((t, k) => (hurdleAcct[k] *= Math.pow(1 + t.hurdle, dt)));
      }
    }
    last = to;
  };

  for (const ev of events) {
    accrue(ev.date);
    if (ev.kind === 'c') {
      const { lp, gp } = ev.c;
      capital.lp += lp;
      capital.gp += gp;
      contributed.lp += lp;
      contributed.gp += gp;
      tiers.forEach((_, k) => (hurdleAcct[k] += lp));
      if (lp) lpFlows.push({ date: ev.date, amount: -lp });
      if (gp) gpFlows.push({ date: ev.date, amount: -gp });
      continue;
    }

    let cash = Math.max(0, ev.p.cash);
    const allocs: TierAllocation[] = [];
    const pay = (tier: TierName, lp: number, gp: number) => {
      if (lp <= 0 && gp <= 0) return;
      allocs.push({ tier, lp, gp });
      tiers.forEach((_, k) => (hurdleAcct[k] -= lp));
      cash -= lp + gp;
      if (cash < EPS) cash = 0;
    };

    // 1. return of capital
    {
      const owed = capital.lp + capital.gp;
      const amt = Math.min(cash, owed);
      if (amt > 0) {
        const lp = (amt * capital.lp) / owed;
        const gp = amt - lp;
        capital.lp -= lp;
        capital.gp -= gp;
        pay('Return of capital', lp, gp);
      }
    }
    // 2. preferred return
    if (cash > 0) {
      const owed = pref.lp + pref.gp;
      const amt = Math.min(cash, owed);
      if (amt > EPS) {
        const lp = (amt * pref.lp) / owed;
        const gp = amt - lp;
        pref.lp -= lp;
        pref.gp -= gp;
        pay('Preferred return', lp, gp);
      }
    }
    const totalContrib = contributed.lp + contributed.gp;
    const lpShare = totalContrib > 0 ? contributed.lp / totalContrib : 1;
    // 3. pro rata until the first tier's hurdle (or all of it, with no tiers)
    if (cash > 0) {
      const need = tiers.length ? Math.max(0, hurdleAcct[0]) : Infinity;
      const amt = lpShare > 0 ? Math.min(cash, need / lpShare) : cash;
      if (amt > EPS) pay('Pro rata', amt * lpShare, amt * (1 - lpShare));
    }
    // 4. tiers
    for (let k = 0; k < tiers.length && cash > 0; k++) {
      const s = tiers[k].lpSplit;
      const need = k + 1 < tiers.length ? Math.max(0, hurdleAcct[k + 1]) : Infinity;
      const amt = s > 0 ? Math.min(cash, need / s) : cash;
      if (amt > EPS) pay(TIER_NAMES[k], amt * s, amt * (1 - s));
    }
    // Anything left (only possible with a zero LP share): to the GP.
    if (cash > EPS) pay(tiers.length ? TIER_NAMES[tiers.length - 1] : 'Pro rata', 0, cash);

    const lp = allocs.reduce((s, a) => s + a.lp, 0);
    const gp = allocs.reduce((s, a) => s + a.gp, 0);
    if (lp) lpFlows.push({ date: ev.date, amount: lp });
    if (gp) gpFlows.push({ date: ev.date, amount: gp });
    periods[ev.idx] = { date: ev.date, cash: Math.max(0, ev.p.cash), lp, gp, tiers: allocs };
  }

  const byTierMap = new Map<TierName, TierAllocation>();
  for (const p of periods)
    for (const a of p.tiers) {
      const t = byTierMap.get(a.tier) ?? { tier: a.tier, lp: 0, gp: 0 };
      t.lp += a.lp;
      t.gp += a.gp;
      byTierMap.set(a.tier, t);
    }
  const order: TierName[] = ['Return of capital', 'Preferred return', 'Pro rata', 'Tier 1', 'Tier 2', 'Tier 3'];
  const byTier = order.map((n) => byTierMap.get(n)).filter((x): x is TierAllocation => !!x);
  const lpTotal = periods.reduce((s, p) => s + p.lp, 0);
  const gpTotal = periods.reduce((s, p) => s + p.gp, 0);
  return {
    periods,
    totals: { lp: lpTotal, gp: gpTotal, byTier },
    lpIrr: xirr(lpFlows),
    gpIrr: xirr(gpFlows),
    lpMultiple: contributed.lp > 0 ? lpTotal / contributed.lp : null,
    gpMultiple: contributed.gp > 0 ? gpTotal / contributed.gp : null,
    warnings,
  };
}
