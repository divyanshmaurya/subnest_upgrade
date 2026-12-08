import { useMemo, useState } from 'react';
import { buildAddressIndex, matchAddress, normalizeAddress, searchBuildings } from '../../shared/addressMatch';
import { seenBefore } from '../../shared/pipeline';
import { strField } from '../../shared/deal';
import { fmtDate, fmtMoneyShort, fmtSf } from '../../shared/format';
import type { Building } from '../../shared/records/types';
import { Badge, Button, Card, cx } from '../components/ui';
import { extractionFromPublicRecord } from '../../shared/publicRecordDeal';
import { DEFAULT_FINANCING } from '../state/DealState';
import { useRecords } from '../records/RecordsState';
import { useDeal } from '../state/DealState';
import { useWorkspace } from '../state/Workspace';
import { useRecordsData } from '../records/useRecordsData';
import { lastDoc } from '../records/BuildingsTab';
import { ASSET_TEXT, bblText } from '../records/text';

/**
 * Deal Desk: start from a building in the public record, and match a loaded memo to one.
 * Shows the city's facts beside the memo's and every time the firm has seen the building before.
 */
export function PublicRecordStrip() {
  const d = useDeal();
  const ws = useWorkspace();
  const { data } = useRecordsData();
  const rec = useRecords();
  const idx = useMemo(() => (data ? buildAddressIndex(data.buildings) : null), [data]);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const memoAddr = d.extraction ? strField(d.extraction.fields.address) ?? strField(d.extraction.fields.propertyName) : null;
  const matched = useMemo(() => (idx && memoAddr ? matchAddress(idx, memoAddr) : null), [idx, memoAddr]);
  const bbl = picked ?? matched?.bbl ?? null;
  const b = bbl && data ? data.byBbl.get(bbl) ?? null : null;
  const hits = idx && q.trim().length >= 3 ? searchBuildings(idx, q, 6) : [];
  const seen = seenBefore(ws.deals, { bbl, address: b?.address ?? memoAddr }, normalizeAddress);

  if (!data) return null;
  return (
    <Card
      title={d.extraction ? 'This building in the public record' : 'Start from the public record'}
      subtitle={d.extraction ? 'Matched from the memo’s address. City figures are shown as published, with their date.' : 'Pick a Manhattan building to see the city’s figures and your firm’s history with it before you load a memo.'}
    >
      {!d.extraction && (
        <div className="relative">
          <input
            aria-label="Search buildings by address, owner or BBL"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Address, owner or BBL"
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-[13px] outline-none focus:ring-2 focus:ring-ink-200"
          />
          {hits.length > 0 && (
            <ul className="mt-1 divide-y divide-slate-100 rounded-lg ring-1 ring-slate-200">
              {hits.map((h) => (
                <li key={h.bbl}>
                  <button
                    type="button"
                    onClick={() => {
                      setPicked(h.bbl);
                      setQ('');
                    }}
                    className="w-full px-3 py-1.5 text-left text-[12.5px] hover:bg-ink-50"
                  >
                    <b>{h.address}</b> <span className="text-slate-500">· {bblText(h.bbl)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {d.extraction && !b && <p className="text-[12.5px] text-slate-600">The memo’s address{memoAddr ? ` (“${memoAddr}”)` : ''} did not match a building in the snapshot (Manhattan, 20,000 gross SF or more).</p>}
      {b && <Facts b={b} data={data} />}
      {b && !d.extraction && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            onClick={() => {
              const reports = [...(data.reportsByBbl.get(b.bbl) ?? [])].sort((x, y) => y.year - x.year);
              const loan = data.loansByBbl.get(b.bbl)?.[0] ?? null;
              const built = extractionFromPublicRecord({ building: b, report: reports[0] ?? null, loan, fetchedAt: rec.manifest?.generatedAt });
              d.restore({ v: 1, ...built, financing: DEFAULT_FINANCING, memo: null } as never, 'Built from the public record: each figure shows the record it came from');
              ws.log('deal', 'Started from the public record', b.address, `BBL ${b.bbl}${loan ? ' · with a securitized loan report' : ''}`);
            }}
          >
            Build the underwriting from the public record
          </Button>
          <span className="text-[11.5px] text-slate-500">Asking price, rents and expenses are not public: you enter them.</span>
        </div>
      )}
      {(b || memoAddr) && (
        <div className="mt-3 border-t border-slate-100 pt-2.5">
          <h4 className="text-[12px] font-semibold text-slate-700">Seen before</h4>
          {seen.length === 0 ? (
            <p className="text-[12px] text-slate-500">Not in your pipeline before.</p>
          ) : (
            <ul className="mt-1 space-y-0.5 text-[12px]">
              {seen.slice(0, 5).map((s) => (
                <li key={s.id}>
                  {s.name} · {s.stage}
                  {s.outcome ? ` · ${s.outcome}` : ''} · updated {fmtDate(s.updatedAt.slice(0, 10))}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {b && (
        <a href={`/app/market?bbl=${b.bbl}`} className="mt-2 inline-block text-[12px] font-semibold text-ink-700 hover:underline">
          Open the building profile →
        </a>
      )}
    </Card>
  );
}

function Facts({ b, data }: { b: Building; data: NonNullable<ReturnType<typeof useRecordsData>['data']> }) {
  const docs = data.docsByBbl.get(b.bbl);
  const sale = lastDoc(docs, 'deed');
  const mtg = lastDoc(docs, 'mortgage');
  const rows: [string, string][] = [
    ['Building', `${b.address} · ${bblText(b.bbl)}`],
    ['Type', `${ASSET_TEXT(b)} · class ${b.bldgClass}`],
    ['Gross area', b.grossSf ? fmtSf(b.grossSf) : 'Not published'],
    ['Built', b.yearBuilt ? String(b.yearBuilt) + (b.yearAltered ? `, altered ${b.yearAltered}` : '') : 'Not published'],
    ['Owner (as recorded)', b.owner ?? 'Not published'],
    ['Last sale', sale ? `${fmtDate(sale.recordedOn)}${sale.amount ? ` · ${fmtMoneyShort(sale.amount)}` : ''}` : 'None in the snapshot'],
    ['Last mortgage', mtg ? `${fmtDate(mtg.recordedOn)}${mtg.amount ? ` · ${fmtMoneyShort(mtg.amount)}` : ''}` : 'None in the snapshot'],
  ];
  return (
    <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-[12.5px] sm:grid-cols-2">
      {rows.map(([k, v]) => (
        <div key={k} className={cx('flex gap-2', k === 'Building' && 'sm:col-span-2')}>
          <dt className="w-32 shrink-0 text-slate-500">{k}</dt>
          <dd className="min-w-0 text-slate-900">{v}</dd>
        </div>
      ))}
      <div className="sm:col-span-2">
        <Badge tone="neutral">Public record</Badge>
      </div>
    </dl>
  );
}
