import { useDeal } from '../state/DealState';
import { annualRent, remainingTermYears } from '../../shared/deal';
import { fmtMoney, fmtSf, fmtYears, plural } from '../../shared/format';
import { Badge, Card, NeedsReview } from '../components/ui';
import { Num } from '../components/Provenance';
import { EditableValue } from '../components/EditableValue';
import { rowProv } from './provenance';

export function RentRollTable() {
  const d = useDeal();
  if (!d.extraction || !d.metrics) return null;
  const rows = d.extraction.rentRoll;
  const t = d.metrics.totals;
  const asOf = d.metrics.asOf;

  return (
    <Card
      title="Rent roll"
      subtitle={`${plural(t.leasedCount, 'lease')} · ${plural(t.vacantCount, 'vacant suite')} · remaining term as of the rent roll date. Edit any cell.`}
    >
      <div className="-mx-4 overflow-x-auto sm:-mx-5">
        <table className="w-full min-w-[980px] text-[13px]">
          <thead>
            <tr className="border-b border-slate-200 text-left text-[12px] text-slate-500">
              <th className="py-2 pr-2 pl-4 font-medium sm:pl-5">Suite</th>
              <th className="px-2 py-2 font-medium">Floor</th>
              <th className="px-2 py-2 font-medium">Tenant</th>
              <th className="px-2 py-2 text-right font-medium">SF</th>
              <th className="px-2 py-2 text-right font-medium">Rent / SF</th>
              <th className="px-2 py-2 text-right font-medium">Annual rent</th>
              <th className="px-2 py-2 font-medium">Start</th>
              <th className="px-2 py-2 font-medium">Expires</th>
              <th className="px-2 py-2 text-right font-medium">Remaining</th>
              <th className="py-2 pr-4 pl-2 text-right font-medium sm:pr-5">Source</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const reasons = d.review?.rows[r.id] ?? [];
              const rent = annualRent(r);
              const rem = remainingTermYears(r, asOf);
              return (
                <tr key={r.id} className={r.vacant ? 'border-t border-slate-100 bg-slate-50/70' : 'border-t border-slate-100'}>
                  <td className="py-1.5 pr-2 pl-4 font-medium whitespace-nowrap text-slate-800 sm:pl-5">{r.suite}</td>
                  <td className="px-2 py-1.5 whitespace-nowrap text-slate-600">{r.floor}</td>
                  <td className="px-2 py-1.5">
                    <EditableValue
                      ariaLabel={`Tenant, suite ${r.suite}`}
                      kind="text"
                      value={r.tenant}
                      className="min-w-[190px]"
                      flagged={reasons.length > 0}
                      onCommit={(v) => d.updateRow(r.id, { tenant: v == null ? 'Vacant' : String(v) })}
                    />
                  </td>
                  <td className="px-2 py-1.5">
                    <EditableValue
                      ariaLabel={`Square feet, suite ${r.suite}`}
                      kind="number"
                      value={r.sf}
                      className="w-[92px]"
                      onCommit={(v) => d.updateRow(r.id, { sf: v as number | null })}
                    />
                  </td>
                  <td className="px-2 py-1.5">
                    {r.vacant ? (
                      <span className="block pr-2 text-right text-slate-400">—</span>
                    ) : (
                      <EditableValue
                        ariaLabel={`Rent per SF, suite ${r.suite}`}
                        kind="number"
                        value={r.rentPsf}
                        prefix="$"
                        decimals={2}
                        className="w-[92px]"
                        onCommit={(v) => d.updateRow(r.id, { rentPsf: v as number | null })}
                      />
                    )}
                  </td>
                  <td className="px-2 py-1.5 text-right whitespace-nowrap tabular-nums">
                    {r.vacant ? (
                      <span className="text-slate-400">Vacant</span>
                    ) : (
                      <Num
                        prov={{
                          kind: 'formula',
                          label: `Annual rent · ${r.tenant}`,
                          formula: 'SF × rent per SF',
                          calc: `${fmtSf(r.sf)} × $${(r.rentPsf ?? 0).toFixed(2)} = ${fmtMoney(rent)}`,
                        }}
                      >
                        {fmtMoney(rent)}
                      </Num>
                    )}
                  </td>
                  <td className="px-2 py-1.5">
                    {!r.vacant && (
                      <EditableValue
                        ariaLabel={`Lease start, suite ${r.suite}`}
                        kind="date"
                        value={r.leaseStart}
                        className="w-[140px]"
                        onCommit={(v) => d.updateRow(r.id, { leaseStart: v as string | null })}
                      />
                    )}
                  </td>
                  <td className="px-2 py-1.5">
                    {!r.vacant && (
                      <EditableValue
                        ariaLabel={`Lease expiration, suite ${r.suite}`}
                        kind="date"
                        value={r.leaseEnd}
                        className="w-[140px]"
                        flagged={reasons.length > 0}
                        onCommit={(v) => d.updateRow(r.id, { leaseEnd: v as string | null })}
                      />
                    )}
                  </td>
                  <td className="px-2 py-1.5 text-right whitespace-nowrap text-slate-600 tabular-nums">
                    {rem == null ? (
                      '—'
                    ) : (
                      <Num
                        prov={{
                          kind: 'formula',
                          label: `Remaining term · ${r.tenant}`,
                          formula: 'Days from the rent roll date to expiration ÷ 365.25',
                          calc: `${asOf} → ${r.leaseEnd} = ${fmtYears(rem)}`,
                        }}
                      >
                        {fmtYears(rem)}
                      </Num>
                    )}
                  </td>
                  <td className="py-1.5 pr-4 pl-2 text-right whitespace-nowrap sm:pr-5">
                    <span className="inline-flex items-center gap-2">
                      {reasons.length > 0 && <NeedsReview reasons={reasons} />}
                      {r.edited && !reasons.length && <Badge tone="info">Edited</Badge>}
                      <Num prov={rowProv(r, d.sourceText)} className="text-[12px] text-slate-600">
                        Quote
                      </Num>
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-slate-200 font-semibold text-slate-900">
              <td className="py-2 pr-2 pl-4 sm:pl-5" colSpan={3}>
                Total ({rows.length} rows)
              </td>
              <td className="px-2 py-2 pr-4 text-right tabular-nums">
                <Num prov={{ kind: 'formula', label: 'Total SF', formula: 'Sum of SF, all rows', calc: `${fmtSf(t.leasedSf)} leased + ${fmtSf(t.vacantSf)} vacant = ${fmtSf(t.totalSf)}` }}>
                  {t.totalSf.toLocaleString()}
                </Num>
              </td>
              <td />
              <td className="px-2 py-2 text-right tabular-nums">
                <Num prov={{ kind: 'formula', label: 'Total annual rent', formula: 'Sum of SF × rent/SF, leased rows', calc: `${plural(t.leasedCount, 'lease')} = ${fmtMoney(t.annualRent)}` }}>
                  {fmtMoney(t.annualRent)}
                </Num>
              </td>
              <td colSpan={4} />
            </tr>
          </tfoot>
        </table>
      </div>
      {Object.keys(d.review?.rows ?? {}).length > 0 && (
        <ul className="mt-3 space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
          {rows
            .filter((r) => d.review?.rows[r.id])
            .map((r) => (
              <li key={r.id}>
                <span className="font-semibold">
                  {r.tenant} (suite {r.suite}):
                </span>{' '}
                {d.review?.rows[r.id].join('; ')}
              </li>
            ))}
        </ul>
      )}
    </Card>
  );
}
