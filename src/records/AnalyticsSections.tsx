import { useMemo, useState } from 'react';
import { GRADE_LABEL, METHOD_LABEL, type Appraisal, type AppraisalMethod, type MethodResult } from '../../shared/appraisal';
import { isEntityName, isLenderName } from '../../shared/entityName';
import { fmtDate, fmtInt, fmtMoney, fmtMoneyShort, fmtPct } from '../../shared/format';
import type { OwnerGroup } from '../../shared/ownerGroups';
import type { Building, RecordedDocument } from '../../shared/records/types';
import type { BuildingAlert, BuildingFinance } from '../../shared/scorecards';
import { ownershipHistory } from '../../shared/transactionHistory';
import { Badge, cx, type Tone } from '../components/ui';
import { ACRIS_DOC_URL } from './liveAcris';
import { unknown } from './text';

export const NOT_GRADED = 'Not graded';
export const NOT_IN_RECORD = 'Not in the public record';

/** Company names as recorded; a person's name is never shown. */
export function partyText(names: string[], max = 2, isCompany: (n: string) => boolean = isEntityName): string {
  const co = names.filter((n) => isCompany(n));
  const people = names.length - co.length;
  const parts = co.slice(0, max);
  if (co.length > max) parts.push(`${co.length - max} more`);
  if (people) parts.push(people === 1 ? 'an individual' : `${people} individuals`);
  return parts.join('; ') || unknown;
}

export const range = (lo: number | null, hi: number | null) => (lo != null && hi != null ? `${fmtMoneyShort(lo)} – ${fmtMoneyShort(hi)}` : '');

const GRADE_TONE: Record<string, Tone> = { full: 'ok', partial: 'info', thin: 'warn', estimate: 'warn', assumption: 'neutral', 'not graded': 'neutral' };

export function AlertBadges({ alerts, small }: { alerts: BuildingAlert[]; small?: boolean }) {
  if (!alerts.length) return null;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {alerts.map((a) => (
        <Badge key={a.key} tone={a.severity === 2 ? 'bad' : 'warn'} title={a.detail} className={small ? 'text-[10.5px]' : undefined}>
          {a.label}
          {a.severity === 2 ? ' ×2' : ''}
        </Badge>
      ))}
    </span>
  );
}

function MethodCard({ m, weight, children }: { m: MethodResult; weight: number | undefined; children?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-lg bg-slate-50 px-3 py-2.5 ring-1 ring-slate-200">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-[12.5px] font-semibold text-slate-900">
          {METHOD_LABEL[m.method]} <Badge tone={GRADE_TONE[m.grade]}>{GRADE_LABEL[m.grade]}</Badge>
        </span>
        <span className="tnum text-[14px] font-bold text-slate-900">{m.value != null ? fmtMoneyShort(m.value) : NOT_GRADED}</span>
      </div>
      <div className="mt-0.5 flex flex-wrap items-baseline justify-between gap-x-3 text-[11.5px] text-slate-500">
        <span>{m.summary}</span>
        <span className="tnum">
          {range(m.low, m.high)}
          {weight != null ? ` · ${Math.round(weight * 100)}% of the blend` : m.value != null ? ' · not in the blend' : ''}
        </span>
      </div>
      {(m.inputs.length > 0 || m.notes.length > 0 || children) && (
        <button type="button" onClick={() => setOpen(!open)} className="mt-1 text-[11.5px] font-semibold text-ink-700 hover:underline" aria-expanded={open}>
          {open ? 'Hide the working' : 'Show the working'}
        </button>
      )}
      {open && (
        <div className="mt-1.5 space-y-1.5">
          {m.inputs.length > 0 && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[12px]">
              {m.inputs.map((i) => (
                <div key={i.label} className="contents">
                  <dt className="text-slate-500">{i.label}</dt>
                  <dd className="tnum text-slate-800">{i.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {children}
          {m.notes.map((n) => (
            <p key={n} className="text-[11.5px] text-slate-500">
              {n}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

function CompRows({ a }: { a: Appraisal }) {
  const c = a.comps.comps;
  if (!c.length) return null;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] text-[12px]">
        <thead className="text-left text-[10.5px] text-slate-500 uppercase">
          <tr>
            <th className="py-1 font-medium">Sale</th>
            <th className="py-1 font-medium">Date</th>
            <th className="py-1 text-right font-medium">Price</th>
            <th className="py-1 text-right font-medium">$/SF</th>
            <th className="py-1 text-right font-medium">Distance</th>
            <th className="py-1 font-medium">Why</th>
          </tr>
        </thead>
        <tbody className="tnum">
          {c.map((x) => (
            <tr key={x.key} className="border-t border-slate-100">
              <td className="py-1 pr-2">
                {x.ref ? (
                  <a href={ACRIS_DOC_URL(x.ref)} target="_blank" rel="noreferrer" className="hover:underline">
                    {x.address}
                    {x.bbls.length > 1 ? ` +${x.bbls.length - 1} lots` : ''}
                  </a>
                ) : (
                  x.address
                )}
              </td>
              <td className="py-1">{fmtDate(x.date)}</td>
              <td className="py-1 text-right">{fmtMoneyShort(x.price)}</td>
              <td className="py-1 text-right font-semibold">{fmtMoney(Math.round(x.ppsf))}</td>
              <td className="py-1 text-right">{x.miles.toFixed(2)} mi</td>
              <td className="py-1 pl-2 text-slate-500">{x.why === 'neighborhood' ? 'Neighborhood' : 'Similar income'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The three appraisals and the blend, each with its working. */
export function AppraisalBody({ a, onAssumptions }: { a: Appraisal; onAssumptions?: () => void }) {
  const methods: [AppraisalMethod, MethodResult][] = [
    ['comps', a.comps],
    ['income', a.income],
    ['replacement', a.replacement],
  ];
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <div>
          <div className="text-[11px] font-medium tracking-[0.04em] text-slate-500 uppercase">Blended value</div>
          <div className="tnum text-[22px] font-bold text-slate-900">{a.value != null ? fmtMoneyShort(a.value) : NOT_GRADED}</div>
          {a.value != null && <div className="tnum text-[12px] text-slate-500">Range {range(a.low, a.high)}</div>}
        </div>
        <div className="text-right text-[11.5px] text-slate-500">
          <div>{a.summary}</div>
          {a.reported && (
            <div>
              Lender&apos;s appraisal in SEC filings: <b className="tnum text-slate-700">{fmtMoneyShort(a.reported.amount)}</b>
              {a.reported.date ? ` (${fmtDate(a.reported.date)})` : ''}
            </div>
          )}
          {onAssumptions && (
            <button type="button" onClick={onAssumptions} className="font-semibold text-ink-700 hover:underline">
              Assumptions and test results
            </button>
          )}
        </div>
      </div>
      {methods.map(([k, m]) => (
        <MethodCard key={k} m={m} weight={a.weights[k]}>
          {k === 'comps' && <CompRows a={a} />}
        </MethodCard>
      ))}
      <p className="text-[11.5px] text-slate-500">A screening appraisal from public data, not an appraisal report. Each method stands on its own; a method without its inputs is not graded, never zero.</p>
    </div>
  );
}

function Money({ v }: { v: number | null | undefined }) {
  return <>{v != null ? fmtMoneyShort(v) : NOT_IN_RECORD}</>;
}

/** Debt, basis, equity, vacancy and the alerts for one building. */
export function FinanceBody({ f, onLender }: { f: BuildingFinance; onLender?: (name: string) => void }) {
  const fact = (label: string, value: React.ReactNode, sub?: React.ReactNode) => (
    <div className="min-w-0">
      <dt className="text-[11px] font-medium tracking-[0.04em] text-slate-500 uppercase">{label}</dt>
      <dd className="tnum mt-0.5 text-[13.5px] font-semibold text-slate-900">{value}</dd>
      {sub && <dd className="text-[11.5px] text-slate-500">{sub}</dd>}
    </div>
  );
  return (
    <div className="space-y-2.5">
      {f.recentSale && f.basis && (
        <p className="rounded-lg bg-slate-50 px-3 py-2 text-[12.5px] text-slate-700 ring-1 ring-slate-200">
          Sold {fmtDate(f.basis.date)} for {fmtMoneyShort(f.basis.amount)}. A sale in the last 12 months is better evidence of value than this screening appraisal, so the appraisal alerts are off for this building.
        </p>
      )}
      {f.alerts.length > 0 && (
        <ul className="space-y-1">
          {f.alerts.map((x) => (
            <li key={x.key} className={cx('rounded-lg px-3 py-2 text-[12.5px] ring-1', x.severity === 2 ? 'bg-rose-50 text-rose-950 ring-rose-200' : 'bg-amber-50 text-amber-950 ring-amber-200')}>
              <b>
                {x.label}
                {x.severity === 2 ? ' (double alert)' : ''}.
              </b>{' '}
              {x.detail}.
            </li>
          ))}
        </ul>
      )}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
        {fact(
          'Debt',
          <Money v={f.debt?.amount} />,
          f.debt ? (
            <>
              {f.debt.label}
              {f.debt.asOf ? `, ${fmtDate(f.debt.asOf)}` : ''}
              {f.debt.lenders.length > 0 && (
                <>
                  {' · '}
                  {onLender && f.debt.lenders.some((n) => isLenderName(n)) ? (
                    <button type="button" className="font-semibold text-ink-700 hover:underline" onClick={() => onLender(f.debt!.lenders.find((n) => isLenderName(n))!)}>
                      {partyText(f.debt.lenders, 1, isLenderName)}
                    </button>
                  ) : (
                    partyText(f.debt.lenders, 1, isLenderName)
                  )}
                </>
              )}
            </>
          ) : (
            'No current loan in SEC filings and no mortgage of $25M or more recorded since the last sale'
          ),
        )}
        {fact('Debt per gross SF', f.debt && f.building.grossSf ? fmtMoney(Math.round(f.debt.amount / f.building.grossSf)) : NOT_IN_RECORD)}
        {fact('Loan to value', f.ltv != null ? fmtPct(f.ltv, 0) : NOT_GRADED, 'Debt ÷ blended appraisal')}
        {fact('Basis', <Money v={f.basis?.amount} />, f.basis ? `Latest deed, ${fmtDate(f.basis.date)}${f.basis.shared ? ' (share of a multi-lot sale)' : ''}` : 'No deed of $10M or more since 2021 in the snapshot')}
        {fact('Equity invested', f.equityInvested?.amount != null ? fmtMoneyShort(f.equityInvested.amount) : NOT_IN_RECORD, f.equityInvested?.note)}
        {fact('Equity value', f.equityValue != null ? fmtMoneyShort(f.equityValue) : NOT_GRADED, 'Appraisal less debt')}
        {fact('Vacancy', f.vacancy ? `${Math.round(f.vacancy.pct)}%` : NOT_IN_RECORD, f.vacancy ? `Benchmarking report, ${f.vacancy.year}` : undefined)}
        {fact('NOI', f.appraisal.income.noi ? fmtMoneyShort(f.appraisal.income.noi.amount) : NOT_IN_RECORD, f.appraisal.income.noi ? (f.appraisal.income.noi.source === 'estimate' ? 'Estimate from the assessed value' : f.appraisal.income.noi.label) : undefined)}
      </dl>
    </div>
  );
}

export function OwnerBody({ g, b, onOpen }: { g: OwnerGroup | null; b: Building; onOpen?: (id: string) => void }) {
  if (!g) return <p className="text-[12.5px] text-slate-600">The current owner on record is not a company (a person, or no owner on record), so it is not grouped.</p>;
  const others = g.bbls.filter((x) => x !== b.bbl).length;
  return (
    <div className="text-[12.5px] text-slate-700">
      <p>
        <b className="text-slate-900">{g.name}</b>
        {g.companies.length > 1 ? ` and ${g.companies.length - 1} linked compan${g.companies.length === 2 ? 'y' : 'ies'}` : ''} · {others ? `${others} other building${others === 1 ? '' : 's'}` : 'no other building'} in Manhattan.
      </p>
      <p className="mt-0.5 text-[11.5px] text-slate-500">Linked by: {g.basis.join(', ')}.</p>
      {onOpen && (
        <button type="button" onClick={() => onOpen(g.id)} className="mt-1 font-semibold text-ink-700 hover:underline">
          Owner scorecard →
        </button>
      )}
    </div>
  );
}

function financingText(docs: RecordedDocument[]): string {
  const m = docs.filter((d) => d.docClass === 'mortgage');
  const top = m.filter((d) => d.amount).sort((x, y) => (y.amount ?? 0) - (x.amount ?? 0))[0];
  const paid = docs.filter((d) => d.docClass === 'satisfaction').length;
  const moved = docs.filter((d) => d.docClass === 'assignment').length;
  const parts: string[] = [];
  if (m.length) parts.push(`${m.length} mortgage${m.length === 1 ? '' : 's'}${top ? `, largest ${fmtMoneyShort(top.amount)} (${fmtDate(top.recordedOn ?? top.documentDate)})` : ''}`);
  if (moved) parts.push(`${moved} assigned`);
  if (paid) parts.push(`${paid} paid off`);
  return parts.join(' · ');
}

/** Ownership periods from every recorded deed and mortgage on the lot. */
export function OwnershipTimeline({ docs, today }: { docs: RecordedDocument[]; today: string }) {
  const h = useMemo(() => ownershipHistory(docs, today), [docs, today]);
  if (!h.periods.length) return <p className="text-[12.5px] text-slate-600">No deeds or mortgages recorded on this lot.</p>;
  return (
    <div>
      <p className="mb-1.5 text-[12px] text-slate-500">
        Records back to {fmtDate(h.firstRecord)} · {h.sales} sale{h.sales === 1 ? '' : 's'} with a price.
      </p>
      <ol className="relative space-y-2 border-l-2 border-slate-200 pl-3">
        {h.periods.map((p, i) => (
          <li key={i} className="relative">
            <span className="absolute top-1.5 -left-[17px] size-2.5 rounded-full bg-ink-700 ring-2 ring-white" />
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="text-[12.5px] font-semibold text-slate-900">{p.owners.length ? partyText(p.owners) : 'Owner before the first recorded deed'}</span>
              <span className="tnum text-[11.5px] text-slate-500">
                {p.from ? fmtDate(p.from.date) : '…'} – {p.to ? fmtDate(p.to.date) : 'now'}
                {p.years != null ? ` · ${p.years} yrs` : ''}
              </span>
            </div>
            <div className="tnum text-[12px] text-slate-700">
              {p.from && (
                <>
                  Bought{' '}
                  <a className="hover:underline" href={ACRIS_DOC_URL(p.from.ref)} target="_blank" rel="noreferrer">
                    {p.from.price != null ? fmtMoneyShort(p.from.price) : 'with no price recorded'}
                  </a>
                  {p.from.parties.length ? ` from ${partyText(p.from.parties, 1)}` : ''}
                </>
              )}
              {p.to && (
                <>
                  {p.from ? ' · ' : ''}Sold{' '}
                  <a className="hover:underline" href={ACRIS_DOC_URL(p.to.ref)} target="_blank" rel="noreferrer">
                    {p.to.price != null ? fmtMoneyShort(p.to.price) : 'with no price recorded'}
                  </a>
                  {p.to.parties.length ? ` to ${partyText(p.to.parties, 1)}` : ''}
                </>
              )}
              {p.change != null && (
                <span className={cx('ml-1 font-semibold', p.change >= 0 ? 'text-emerald-800' : 'text-rose-800')}>
                  {p.change >= 0 ? '+' : ''}
                  {fmtPct(p.change, 0)}
                  {p.annual != null ? ` (${fmtPct(p.annual, 1)} a year)` : ''}
                </span>
              )}
            </div>
            {p.financing.length > 0 && <div className="text-[11.5px] text-slate-500">Financing: {financingText(p.financing)}</div>}
          </li>
        ))}
      </ol>
      <p className="mt-1.5 text-[11.5px] text-slate-500">A deed under {fmtMoney(10_000)} is a transfer without a real price. Names of people are not shown.</p>
    </div>
  );
}

export function fmtCount(n: number, word: string): string {
  return `${fmtInt(n)} ${word}${n === 1 ? '' : 's'}`;
}
