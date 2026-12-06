import { Card } from '../components/ui';
import { fmtDate, fmtPsf } from '../../shared/format';
import { BUILDINGS, SUITES } from '../data/portfolio';

export function PortfolioCard() {
  return (
    <Card title="Vacant suites" subtitle="Sample portfolio of three buildings (fictional).">
      <div className="space-y-4">
        {BUILDINGS.map((b) => (
          <div key={b.id}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <h4 className="text-[14px] font-semibold text-slate-900">{b.name}</h4>
              <span className="text-[12px] text-slate-500">
                {b.submarket} · {b.floors} floors · {b.totalSf.toLocaleString('en-US')} SF
              </span>
            </div>
            <table className="mt-1 w-full text-[13px]">
              <thead>
                <tr className="text-left text-[12px] text-slate-500">
                  <th className="py-1 font-medium">Suite</th>
                  <th className="py-1 font-medium">Floor</th>
                  <th className="py-1 text-right font-medium">SF</th>
                  <th className="py-1 text-right font-medium">Asking</th>
                  <th className="py-1 text-right font-medium">Available</th>
                </tr>
              </thead>
              <tbody>
                {SUITES.filter((s) => s.buildingId === b.id).map((s) => (
                  <tr key={s.id} className="border-t border-slate-100" title={s.features}>
                    <td className="py-1.5 font-medium text-slate-800">{s.suite}</td>
                    <td className="py-1.5 text-slate-600">{s.floor}</td>
                    <td className="py-1.5 text-right">{s.sf.toLocaleString('en-US')}</td>
                    <td className="py-1.5 text-right">{fmtPsf(s.askingRent)}</td>
                    <td className="py-1.5 text-right whitespace-nowrap text-slate-600">{fmtDate(s.availableDate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </Card>
  );
}
