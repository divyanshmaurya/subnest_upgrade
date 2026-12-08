// The quarterly partner report for one asset or the whole portfolio: occupancy, NOI, collections and
// distributions against the prior quarter; leasing activity; lease expirations in the next 12
// months; a debt summary; and each partner's capital account from their contributions and the
// waterfall. All figures come from what the team entered. The commentary template (and any AI
// draft) may only use the formatted figures in `commentaryFacts`.

import { annualRent, isLeased } from './deal.js';
import { addMonths, isIsoDate } from './dates.js';
import { fmtDate, fmtMoney, fmtPct, fmtRatio, fmtSf, plural } from './format.js';
import { loanDebtService, type Asset } from './portfolio.js';
import type { RentRollRow } from './types.js';
import { runWaterfall, type WaterfallResult } from './waterfall.js';
import type { Cell, Sheet } from './xlsx.js';

// ------------------------------------------------------------------ quarters

function ymd(iso: string): [number, number, number] {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return [y, m, d];
}

function lastDay(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** The last day of the calendar quarter holding the date. */
export function quarterEndOf(iso: string): string {
  const [y, m] = ymd(iso);
  const em = Math.floor((m - 1) / 3) * 3 + 3;
  return `${y}-${String(em).padStart(2, '0')}-${String(lastDay(y, em)).padStart(2, '0')}`;
}

export function priorQuarterEnd(qEnd: string): string {
  const [y, m] = ymd(quarterEndOf(qEnd));
  const pm = m - 3;
  return pm <= 0 ? `${y - 1}-12-31` : `${y}-${String(pm).padStart(2, '0')}-${String(lastDay(y, pm)).padStart(2, '0')}`;
}

export function quarterLabel(iso: string): string {
  const [y, m] = ymd(iso);
  return `Q${Math.floor((m - 1) / 3) + 1} ${y}`;
}

/** The most recent quarter that has ended on or before the date. */
export function lastCompletedQuarterEnd(asOf: string): string {
  const q = quarterEndOf(asOf);
  return q === asOf.slice(0, 10) ? q : priorQuarterEnd(q);
}

// ------------------------------------------------------------------ report types

export interface QuarterFigures {
  /** Leased SF ÷ rent-roll SF at quarter end, from the rent roll's lease dates, 0..1. */
  occupancy: number | null;
  noi: number | null;
  collections: number | null;
  distributions: number | null;
}

export interface LeaseLine {
  assetName: string;
  suite: string;
  tenant: string;
  sf: number | null;
  rentPsf: number | null;
  start: string | null;
  end: string | null;
  annualRent: number;
}

export interface DebtLine {
  assetName: string;
  lender: string;
  balance: number;
  rate: number | null;
  maturity: string | null;
  annualDebtService: number;
}

export interface CapitalAccount {
  assetName: string;
  partner: string;
  role: 'LP' | 'GP';
  contributed: number;
  distributed: number;
  returnOfCapital: number;
  unreturned: number;
  multiple: number | null;
}

export interface PartnerReport {
  scope: 'asset' | 'portfolio';
  title: string;
  assetNames: string[];
  quarterEnd: string;
  quarterLabel: string;
  priorQuarterEnd: string;
  priorLabel: string;
  current: QuarterFigures;
  prior: QuarterFigures;
  leasing: LeaseLine[];
  leasingSf: number;
  expirations: LeaseLine[];
  expiringSf: number;
  expiringRent: number;
  /** Share of in-place rent at quarter end that expires in the next 12 months, 0..1. */
  expiringRentShare: number | null;
  debt: {
    balance: number;
    weightedRate: number | null;
    annualDebtService: number;
    /** Quarter NOI × 4 ÷ annual debt service. */
    dscr: number | null;
    nextMaturity: DebtLine | null;
    loans: DebtLine[];
  };
  capital: CapitalAccount[];
  /** Waterfall input problems, by asset. */
  warnings: string[];
  /** What the team still needs to enter for a complete report. */
  missing: string[];
}

// ------------------------------------------------------------------ computation

function occupiedAt(r: RentRollRow, d: string): boolean {
  if (!isLeased(r)) return false;
  if (r.leaseStart && isIsoDate(r.leaseStart) && r.leaseStart > d) return false;
  if (r.leaseEnd && isIsoDate(r.leaseEnd) && r.leaseEnd < d) return false;
  return true;
}

function occupancyAt(assets: Asset[], d: string): number | null {
  let total = 0;
  let occ = 0;
  for (const a of assets)
    for (const r of a.rentRoll) {
      const sf = r.sf ?? 0;
      if (sf <= 0) continue;
      total += sf;
      if (occupiedAt(r, d)) occ += sf;
    }
  return total > 0 ? occ / total : null;
}

function sumPeriod(assets: Asset[], qEnd: string, key: 'noi' | 'collections' | 'distributions'): number | null {
  let any = false;
  let s = 0;
  for (const a of assets) {
    const p = a.periods.find((x) => isIsoDate(x.date) && quarterEndOf(x.date) === qEnd);
    const v = p?.[key];
    if (v != null && Number.isFinite(v)) {
      any = true;
      s += v;
    }
  }
  return any ? s : null;
}

function quarterFigures(assets: Asset[], qEnd: string): QuarterFigures {
  return {
    occupancy: occupancyAt(assets, qEnd),
    noi: sumPeriod(assets, qEnd, 'noi'),
    collections: sumPeriod(assets, qEnd, 'collections'),
    distributions: sumPeriod(assets, qEnd, 'distributions'),
  };
}

const leaseLine = (assetName: string, r: RentRollRow): LeaseLine => ({
  assetName,
  suite: r.suite,
  tenant: r.tenant,
  sf: r.sf,
  rentPsf: r.rentPsf,
  start: r.leaseStart,
  end: r.leaseEnd,
  annualRent: annualRent(r),
});

/** The waterfall for one asset with contributions and distributions up to a date. */
export function assetWaterfall(a: Asset, through?: string): WaterfallResult | null {
  const byDate = new Map<string, { lp: number; gp: number }>();
  for (const p of a.partners)
    for (const c of p.contributions) {
      if (!isIsoDate(c.date) || !(c.amount > 0) || (through && c.date > through)) continue;
      const cur = byDate.get(c.date) ?? { lp: 0, gp: 0 };
      if (p.role === 'GP') cur.gp += c.amount;
      else cur.lp += c.amount;
      byDate.set(c.date, cur);
    }
  if (byDate.size === 0) return null;
  const contributions = [...byDate.entries()].sort(([x], [y]) => x.localeCompare(y)).map(([date, v]) => ({ date, lp: v.lp, gp: v.gp }));
  const periods = a.periods
    .filter((p) => isIsoDate(p.date) && (p.distributions ?? 0) > 0 && (!through || p.date <= through))
    .sort((x, y) => x.date.localeCompare(y.date))
    .map((p) => ({ date: p.date, cash: p.distributions as number }));
  return runWaterfall({ contributions, periods, prefRate: a.waterfall.prefRate, tiers: a.waterfall.tiers });
}

/**
 * Each partner's capital account. The waterfall runs on the LP class and the GP class; within a
 * class, distributions are shared in proportion to each partner's total contributions.
 */
export function capitalAccounts(a: Asset, through?: string): { accounts: CapitalAccount[]; warnings: string[] } {
  const w = assetWaterfall(a, through);
  const contributedBy = (role: 'LP' | 'GP') =>
    a.partners
      .filter((p) => p.role === role)
      .map((p) => ({ p, amt: p.contributions.filter((c) => isIsoDate(c.date) && c.amount > 0 && (!through || c.date <= through)).reduce((s, c) => s + c.amount, 0) }));
  const roc = { lp: 0, gp: 0 };
  for (const t of w?.totals.byTier ?? [])
    if (t.tier === 'Return of capital') {
      roc.lp += t.lp;
      roc.gp += t.gp;
    }
  const accounts: CapitalAccount[] = [];
  for (const role of ['LP', 'GP'] as const) {
    const list = contributedBy(role);
    const classTotal = list.reduce((s, x) => s + x.amt, 0);
    const dist = role === 'LP' ? (w?.totals.lp ?? 0) : (w?.totals.gp ?? 0);
    const classRoc = role === 'LP' ? roc.lp : roc.gp;
    for (const { p, amt } of list) {
      const share = classTotal > 0 ? amt / classTotal : 0;
      const distributed = dist * share;
      const returnOfCapital = classRoc * share;
      accounts.push({
        assetName: a.name,
        partner: p.name || 'Unnamed partner',
        role,
        contributed: amt,
        distributed,
        returnOfCapital,
        unreturned: amt - returnOfCapital,
        multiple: amt > 0 ? distributed / amt : null,
      });
    }
  }
  return { accounts, warnings: (w?.warnings ?? []).map((x) => `${a.name}: ${x}`) };
}

export function buildPartnerReport(assets: Asset[], quarterEnd: string, scope: 'asset' | 'portfolio' = assets.length === 1 ? 'asset' : 'portfolio'): PartnerReport {
  const qEnd = quarterEndOf(quarterEnd);
  const pEnd = priorQuarterEnd(qEnd);
  const horizon = addMonths(qEnd, 12);

  const leasing: LeaseLine[] = [];
  const expirations: LeaseLine[] = [];
  let inPlaceRent = 0;
  for (const a of assets)
    for (const r of a.rentRoll) {
      if (!isLeased(r)) continue;
      if (r.leaseStart && isIsoDate(r.leaseStart) && r.leaseStart > pEnd && r.leaseStart <= qEnd) leasing.push(leaseLine(a.name, r));
      if (occupiedAt(r, qEnd)) {
        inPlaceRent += annualRent(r);
        if (r.leaseEnd && isIsoDate(r.leaseEnd) && r.leaseEnd > qEnd && r.leaseEnd <= horizon) expirations.push(leaseLine(a.name, r));
      }
    }
  expirations.sort((x, y) => (x.end ?? '').localeCompare(y.end ?? ''));
  const expiringRent = expirations.reduce((s, l) => s + l.annualRent, 0);

  const loans: DebtLine[] = [];
  for (const a of assets)
    for (const l of a.loans) {
      const balance = Math.max(0, l.balance ?? 0);
      if (balance <= 0) continue;
      loans.push({ assetName: a.name, lender: l.lender, balance, rate: l.rate, maturity: l.maturity, annualDebtService: loanDebtService(l, qEnd) });
    }
  const balance = loans.reduce((s, l) => s + l.balance, 0);
  const rated = loans.filter((l) => l.rate != null);
  const ratedBal = rated.reduce((s, l) => s + l.balance, 0);
  const ds = loans.reduce((s, l) => s + l.annualDebtService, 0);
  const current = quarterFigures(assets, qEnd);
  const nextMaturity = [...loans].filter((l) => l.maturity && isIsoDate(l.maturity) && l.maturity > qEnd).sort((x, y) => (x.maturity as string).localeCompare(y.maturity as string))[0] ?? null;

  const capital: CapitalAccount[] = [];
  const warnings: string[] = [];
  for (const a of assets) {
    const c = capitalAccounts(a, qEnd);
    capital.push(...c.accounts);
    warnings.push(...c.warnings);
  }

  const missing: string[] = [];
  if (!assets.some((a) => a.rentRoll.length)) missing.push('Add a rent roll for occupancy, leasing activity and expirations.');
  if (current.noi == null && current.collections == null && current.distributions == null) missing.push(`Add the ${quarterLabel(qEnd)} cash flows (NOI, collections, distributions) on the Partners tab.`);
  if (!assets.some((a) => a.partners.length)) missing.push('Add partners and their contributions for capital accounts.');
  if (!assets.some((a) => a.loans.length)) missing.push('Add loans for the debt summary.');

  return {
    scope,
    title: scope === 'asset' && assets[0] ? assets[0].name : 'Portfolio',
    assetNames: assets.map((a) => a.name),
    quarterEnd: qEnd,
    quarterLabel: quarterLabel(qEnd),
    priorQuarterEnd: pEnd,
    priorLabel: quarterLabel(pEnd),
    current,
    prior: quarterFigures(assets, pEnd),
    leasing,
    leasingSf: leasing.reduce((s, l) => s + (l.sf ?? 0), 0),
    expirations,
    expiringSf: expirations.reduce((s, l) => s + (l.sf ?? 0), 0),
    expiringRent,
    expiringRentShare: inPlaceRent > 0 ? expiringRent / inPlaceRent : null,
    debt: {
      balance,
      weightedRate: ratedBal > 0 ? rated.reduce((s, l) => s + l.balance * (l.rate as number), 0) / ratedBal : null,
      annualDebtService: ds,
      dscr: current.noi != null && ds > 0 ? (current.noi * 4) / ds : null,
      nextMaturity,
      loans,
    },
    capital,
    warnings,
    missing,
  };
}

// ------------------------------------------------------------------ commentary

const change = (cur: number | null, prev: number | null): number | null => (cur != null && prev != null ? cur - prev : null);

/**
 * The formatted figures the commentary may use. The AI gets only this object, and its draft is
 * checked against it; the template uses nothing else.
 */
export function commentaryFacts(r: PartnerReport): Record<string, string> {
  const f: Record<string, string> = {
    scope: r.title,
    quarter: r.quarterLabel,
    quarterEnd: fmtDate(r.quarterEnd),
    priorQuarter: r.priorLabel,
    expirationWindow: 'the next 12 months',
  };
  const put = (k: string, v: string) => {
    if (v !== '—') f[k] = v;
  };
  put('occupancy', fmtPct(r.current.occupancy, 1));
  put('priorOccupancy', fmtPct(r.prior.occupancy, 1));
  const occCh = change(r.current.occupancy, r.prior.occupancy);
  if (occCh != null) put('occupancyChangePoints', `${(Math.abs(occCh) * 100).toFixed(1)} points`);
  put('noi', fmtMoney(r.current.noi));
  put('priorNoi', fmtMoney(r.prior.noi));
  const noiCh = change(r.current.noi, r.prior.noi);
  if (noiCh != null) put('noiChange', fmtMoney(Math.abs(noiCh)));
  put('collections', fmtMoney(r.current.collections));
  put('priorCollections', fmtMoney(r.prior.collections));
  put('distributions', fmtMoney(r.current.distributions));
  put('priorDistributions', fmtMoney(r.prior.distributions));
  f.newLeases = plural(r.leasing.length, 'new lease');
  if (r.leasingSf > 0) put('newLeaseSf', fmtSf(r.leasingSf));
  f.expiringLeases = plural(r.expirations.length, 'lease');
  if (r.expiringSf > 0) put('expiringSf', fmtSf(r.expiringSf));
  if (r.expiringRentShare != null) put('expiringRentShare', fmtPct(r.expiringRentShare, 1));
  if (r.debt.balance > 0) {
    put('debtBalance', fmtMoney(r.debt.balance));
    put('weightedRate', fmtPct(r.debt.weightedRate, 2));
    put('dscr', fmtRatio(r.debt.dscr));
    if (r.debt.nextMaturity) {
      put('nextMaturity', fmtDate(r.debt.nextMaturity.maturity));
      put('nextMaturityBalance', fmtMoney(r.debt.nextMaturity.balance));
      f.nextMaturityLender = r.debt.nextMaturity.lender || 'the lender';
    }
  }
  const contributed = r.capital.reduce((s, c) => s + c.contributed, 0);
  const distributed = r.capital.reduce((s, c) => s + c.distributed, 0);
  if (contributed > 0) {
    put('totalContributed', fmtMoney(contributed));
    put('totalDistributed', fmtMoney(distributed));
  }
  return f;
}

/** A plain commentary built only from `commentaryFacts`. */
export function templateCommentary(r: PartnerReport): string {
  const f = commentaryFacts(r);
  const out: string[] = [];
  const occCh = change(r.current.occupancy, r.prior.occupancy);
  if (f.occupancy) {
    let s = `${f.scope} was ${f.occupancy} leased at the end of ${f.quarter}`;
    if (f.priorOccupancy && occCh != null) s += Math.abs(occCh) < 0.0005 ? `, unchanged from ${f.priorQuarter}` : `, ${occCh > 0 ? 'up' : 'down'} ${f.occupancyChangePoints} from ${f.priorOccupancy} in ${f.priorQuarter}`;
    out.push(`${s}.`);
  }
  if (f.noi) {
    const noiCh = change(r.current.noi, r.prior.noi);
    let s = `NOI for ${f.quarter} was ${f.noi}`;
    if (f.priorNoi && noiCh != null) s += noiCh === 0 ? `, the same as ${f.priorQuarter}` : `, ${noiCh > 0 ? 'up' : 'down'} ${f.noiChange} from ${f.priorNoi}`;
    out.push(`${s}.`);
  }
  if (f.collections) out.push(`Collections were ${f.collections}${f.priorCollections ? ` against ${f.priorCollections} in ${f.priorQuarter}` : ''}.`);
  if (f.distributions) out.push(`Distributions to partners were ${f.distributions}${f.priorDistributions ? ` against ${f.priorDistributions} in ${f.priorQuarter}` : ''}.`);
  if (r.leasing.length) out.push(`Leasing: ${f.newLeases} began in the quarter${f.newLeaseSf ? `, totaling ${f.newLeaseSf}` : ''}.`);
  else if (r.assetNames.length && f.occupancy) out.push(`No new leases began in the quarter.`);
  if (r.expirations.length) out.push(`${f.expiringLeases} expire in ${f.expirationWindow}${f.expiringSf ? `, covering ${f.expiringSf}` : ''}${f.expiringRentShare ? ` and ${f.expiringRentShare} of in-place rent` : ''}.`);
  if (f.debtBalance) {
    let s = `Debt outstanding is ${f.debtBalance}`;
    if (f.weightedRate) s += ` at a weighted rate of ${f.weightedRate}`;
    if (f.dscr) s += `, with debt service coverage of ${f.dscr} on the quarter's NOI`;
    out.push(`${s}.`);
    if (f.nextMaturity) out.push(`The next maturity is ${f.nextMaturityBalance} with ${f.nextMaturityLender} on ${f.nextMaturity}.`);
  }
  if (f.totalContributed) out.push(`Partners have contributed ${f.totalContributed} and received ${f.totalDistributed} through ${f.quarterEnd}.`);
  if (!out.length) return `No figures have been entered for ${f.quarter} yet.`;
  return out.join(' ');
}

// ------------------------------------------------------------------ Excel

const money = (v: number | null): Cell => ({ v, fmt: 'money' });
const pct = (v: number | null): Cell => ({ v, fmt: 'pct1' });
const h = (v: string): Cell => ({ v, bold: true });

export function partnerReportSheets(r: PartnerReport, commentary: string): Sheet[] {
  const summary: Cell[][] = [
    [{ v: `Partner report: ${r.title}, ${r.quarterLabel}`, title: true }],
    [`Quarter ending ${r.quarterEnd}. Workspace data entered by your team.`],
    [],
    [h('Figure'), h(r.quarterLabel), h(r.priorLabel), h('Change')],
    ['Occupancy (by SF, rent-roll lease dates)', pct(r.current.occupancy), pct(r.prior.occupancy), pct(change(r.current.occupancy, r.prior.occupancy))],
    ['NOI', money(r.current.noi), money(r.prior.noi), money(change(r.current.noi, r.prior.noi))],
    ['Collections', money(r.current.collections), money(r.prior.collections), money(change(r.current.collections, r.prior.collections))],
    ['Distributions', money(r.current.distributions), money(r.prior.distributions), money(change(r.current.distributions, r.prior.distributions))],
    [],
    [h('Debt')],
    ['Balance', money(r.debt.balance)],
    ['Weighted rate', { v: r.debt.weightedRate, fmt: 'pct' }],
    ['Annual debt service', money(r.debt.annualDebtService)],
    ['DSCR (quarter NOI × 4)', { v: r.debt.dscr, fmt: 'ratio' }],
    [],
    [h('Commentary')],
    [commentary],
  ];
  const leaseRows = (ls: LeaseLine[]): Cell[][] => [
    [h('Asset'), h('Suite'), h('Tenant'), h('SF'), h('Rent / SF'), h('Annual rent'), h('Start'), h('End')],
    ...ls.map((l) => [l.assetName, l.suite, l.tenant, { v: l.sf, fmt: 'int' } as Cell, { v: l.rentPsf, fmt: 'psf' } as Cell, money(l.annualRent), l.start, l.end]),
  ];
  return [
    { name: 'Summary', rows: summary, widths: [42, 18, 18, 18] },
    { name: 'Leasing', rows: leaseRows(r.leasing), widths: [28, 10, 30, 12, 12, 14, 12, 12], freezeRows: 1 },
    { name: 'Expirations 12 mo', rows: leaseRows(r.expirations), widths: [28, 10, 30, 12, 12, 14, 12, 12], freezeRows: 1 },
    {
      name: 'Debt',
      rows: [
        [h('Asset'), h('Lender'), h('Balance'), h('Rate'), h('Maturity'), h('Annual debt service')],
        ...r.debt.loans.map((l) => [l.assetName, l.lender, money(l.balance), { v: l.rate, fmt: 'pct' } as Cell, l.maturity, money(l.annualDebtService)]),
      ],
      widths: [28, 24, 16, 10, 12, 18],
      freezeRows: 1,
    },
    {
      name: 'Capital accounts',
      rows: [
        [h('Asset'), h('Partner'), h('Role'), h('Contributed'), h('Distributed'), h('Return of capital'), h('Unreturned capital'), h('Multiple')],
        ...r.capital.map((c) => [c.assetName, c.partner, c.role, money(c.contributed), money(c.distributed), money(c.returnOfCapital), money(c.unreturned), { v: c.multiple, fmt: 'ratio' } as Cell]),
      ],
      widths: [28, 26, 6, 16, 16, 18, 18, 10],
      freezeRows: 1,
    },
  ];
}
