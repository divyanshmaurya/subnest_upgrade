import { useEffect, useMemo, useState } from 'react';
import { assetFigures, assetFromBuilding, debtMetrics, newPortfolioId, parseRentRollPaste, RENTABLE_SF_SOURCE_LABEL, validateRentRollRow, type Asset, type AssetLoan, type AssetPeriod, type Partner, type RowError } from '../../shared/portfolio';
import { assetWaterfall, capitalAccounts, quarterEndOf, quarterLabel } from '../../shared/partnerReport';
import { walt } from '../../shared/deal';
import { todayInNewYork } from '../../shared/dates';
import { DEFAULT_TERMS, refinanceTest, todaysRate, type DebtTerms } from '../../shared/marketDebt';
import { fmtDate, fmtInt, fmtMoney, fmtMoneyShort, fmtPct, fmtRatio, fmtSf, fmtYears, plural } from '../../shared/format';
import type { RentRollRow } from '../../shared/types';
import type { WaterfallTier } from '../../shared/waterfall';
import { askAI, AIUnavailableError } from '../lib/askAI';
import { Badge, Button, Card, Note, Stat, cx } from '../components/ui';
import { usePortfolio } from '../state/Portfolio';
import { useWorkspace } from '../state/Workspace';
import { useRecordsData } from '../records/useRecordsData';
import { BuildingProfile, Fact, LoanCard, PublicRecordBadge } from '../records/BuildingProfile';
import { AssetRentRollTable, AssetStackingPlan } from './RentRollViews';
import { PartnerReportView } from './PartnerReportView';
import { EmptyState, Field, inputCls, NumInput, TextInput, WorkspaceDataBadge } from './fields';

type Tab = 'overview' | 'rentroll' | 'debt' | 'partners' | 'reports' | 'public';
const TABS: { key: Tab; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'rentroll', label: 'Rent roll' },
  { key: 'debt', label: 'Debt' },
  { key: 'partners', label: 'Partners' },
  { key: 'reports', label: 'Reports' },
  { key: 'public', label: 'Public record' },
];

type Save = (a: Asset, action: string, detail: string, opts?: { coalesce?: boolean }) => Promise<string | null>;

export function AssetPage({ assetId, onBack }: { assetId: string; onBack: () => void }) {
  const p = usePortfolio();
  const ws = useWorkspace();
  const asset = p.getAsset(assetId);
  const [tab, setTab] = useState<Tab>('overview');
  const [err, setErr] = useState<string | null>(null);
  const today = todayInNewYork();

  if (!asset)
    return (
      <div className="space-y-3">
        <Button size="sm" variant="ghost" onClick={onBack}>
          ← Portfolio
        </Button>
        <EmptyState title="This asset is no longer in the portfolio." />
      </div>
    );

  const save: Save = async (a, action, detail, opts) => {
    const e = await p.saveAsset(a, action, detail, opts);
    setErr(e);
    return e;
  };

  const remove = async () => {
    if (!window.confirm(`Remove ${asset.name} from the portfolio? Its rent roll, loans, partners and cash flows are deleted for everyone in the workspace.`)) return;
    const e = await p.deleteAsset(asset.id);
    if (e) setErr(e);
    else onBack();
  };

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <Button size="sm" variant="ghost" onClick={onBack}>
          ← Portfolio
        </Button>
        {ws.user.isAdmin && (
          <Button size="sm" variant="ghost" onClick={() => void remove()} className="text-rose-700">
            Remove from portfolio
          </Button>
        )}
      </div>
      <div className="no-print">
        <div className="flex flex-wrap items-center gap-1.5">
          <WorkspaceDataBadge />
          {asset.bbl && <PublicRecordBadge />}
          {asset.assetClass && <Badge>{asset.assetClass}</Badge>}
          {asset.baseline && <Badge tone="info">From the pipeline</Badge>}
        </div>
        <h2 className="mt-1 font-serif text-[26px] leading-tight font-medium text-slate-900 sm:text-[30px]">{asset.name}</h2>
        <p className="text-[12.5px] text-slate-500">
          {[asset.address !== asset.name ? asset.address : null, asset.submarket, asset.bbl ? `BBL ${asset.bbl}` : null].filter(Boolean).join(' · ') || 'Add the address on the Overview tab.'}
        </p>
      </div>
      {err && (
        <Note tone="bad" className="no-print">
          {err}
        </Note>
      )}
      <div className="no-print -mx-1 overflow-x-auto" role="tablist" aria-label="Asset sections">
        <div className="flex min-w-max gap-1 px-1">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
              className={cx('h-9 rounded-lg px-3 text-[13px] font-semibold whitespace-nowrap', tab === t.key ? 'bg-ink-800 text-white' : 'text-slate-600 hover:bg-slate-100')}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      {tab === 'overview' && <Overview asset={asset} save={save} today={today} />}
      {tab === 'rentroll' && <RentRollTab asset={asset} save={save} today={today} />}
      {tab === 'debt' && <DebtTab asset={asset} save={save} today={today} />}
      {tab === 'partners' && <PartnersTab asset={asset} save={save} />}
      {tab === 'reports' && <PartnerReportView assets={[asset]} scope="asset" />}
      {tab === 'public' && <PublicRecordTab asset={asset} save={save} />}
    </div>
  );
}

// ------------------------------------------------------------------ Overview

function Overview({ asset, save, today }: { asset: Asset; save: Save; today: string }) {
  const f = assetFigures(asset, today);
  const m = debtMetrics(f);
  const w = walt(asset.rentRoll, today, 'rent');
  const [d, setD] = useState(asset);
  useEffect(() => setD(asset), [asset]);
  const dirty = JSON.stringify(d) !== JSON.stringify(asset);
  const pr = asset.publicRecord;
  const b = asset.baseline;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Occupancy" sub={f.occupancy != null ? 'By SF on the rent roll' : 'Add a rent roll'}>
          {fmtPct(f.occupancy, 1)}
        </Stat>
        <Stat label="In-place NOI" sub={f.noiNote ?? 'Add a rent roll or a quarter'}>
          {fmtMoneyShort(f.noi)}
        </Stat>
        <Stat label="Base rent" sub="Annual, from the rent roll">
          {fmtMoneyShort(f.annualRent || null)}
        </Stat>
        <Stat label="WALT" sub="Weighted by rent">
          {fmtYears(w)}
        </Stat>
        <Stat label="Debt" sub={plural(asset.loans.length, 'loan')}>
          {fmtMoneyShort(f.debt || null)}
        </Stat>
        <Stat label="DSCR" sub="In-place NOI ÷ debt service">
          {fmtRatio(m.dscr)}
        </Stat>
      </div>

      {b && (
        <Card title="Actual against underwritten" subtitle="The underwriting carried over from the pipeline deal, against what the rent roll and cash flows show now.">
          <div className="-mx-4 overflow-x-auto sm:-mx-5">
            <table className="w-full min-w-[420px] text-[13px]">
              <thead className="text-left text-[11px] text-slate-500 uppercase">
                <tr>
                  <th className="py-1 pl-4 font-medium sm:pl-5">Figure</th>
                  <th className="py-1 text-right font-medium">Underwritten</th>
                  <th className="py-1 text-right font-medium">Actual</th>
                  <th className="py-1 pr-4 text-right font-medium sm:pr-5">Difference</th>
                </tr>
              </thead>
              <tbody className="tnum">
                <tr className="border-t border-slate-100">
                  <td className="py-1.5 pl-4 sm:pl-5">Occupancy</td>
                  <td className="py-1.5 text-right">{fmtPct(b.occupancy, 1)}</td>
                  <td className="py-1.5 text-right">{fmtPct(f.occupancy, 1)}</td>
                  <td className="py-1.5 pr-4 text-right sm:pr-5">{b.occupancy != null && f.occupancy != null ? `${((f.occupancy - b.occupancy) * 100).toFixed(1)} pts` : '—'}</td>
                </tr>
                <tr className="border-t border-slate-100">
                  <td className="py-1.5 pl-4 sm:pl-5">NOI (annual)</td>
                  <td className="py-1.5 text-right">{fmtMoney(b.noi)}</td>
                  <td className="py-1.5 text-right">{fmtMoney(f.noi)}</td>
                  <td className="py-1.5 pr-4 text-right sm:pr-5">{b.noi != null && f.noi != null ? fmtMoney(f.noi - b.noi) : '—'}</td>
                </tr>
                <tr className="border-t border-slate-100">
                  <td className="py-1.5 pl-4 sm:pl-5">Price</td>
                  <td className="py-1.5 text-right">{fmtMoney(b.price)}</td>
                  <td className="py-1.5 text-right">{fmtMoney(asset.purchasePrice)}</td>
                  <td className="py-1.5 pr-4 text-right sm:pr-5">{b.price != null && asset.purchasePrice != null ? fmtMoney(asset.purchasePrice - b.price) : '—'}</td>
                </tr>
              </tbody>
            </table>
          </div>
          {f.noiNote && <p className="mt-2 text-[11.5px] text-slate-500">Actual NOI: {f.noiNote}.</p>}
          {f.occupancy == null && <p className="mt-1 text-[11.5px] text-slate-500">Add a rent roll to compare occupancy.</p>}
        </Card>
      )}

      {pr && (pr.reportedOccupancy || pr.securitizedLoans.length > 0) && (
        <Card title="On the public record" actions={<PublicRecordBadge />}>
          <ul className="space-y-1 text-[13px] text-slate-700">
            {pr.reportedOccupancy && (
              <li>
                Occupancy {fmtPct(pr.reportedOccupancy.value, 0)}, self-reported for {pr.reportedOccupancy.year} ({pr.reportedOccupancy.source}).
              </li>
            )}
            {pr.securitizedLoans.map((l) => (
              <li key={l.id}>
                Securitized loan in {l.trust}: {fmtMoneyShort(l.balance)} in this trust{l.maturity ? `, maturing ${fmtDate(l.maturity)}` : ''}
                {l.periodEnd ? ` (reporting period ending ${fmtDate(l.periodEnd)})` : ''}. Shown for reference; add your own loans on the Debt tab.
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card
        title="Details"
        subtitle="Workspace data. Gross SF is the city record and stays as recorded; rentable SF is kept beside it with its source."
        actions={
          <Button size="sm" variant="primary" disabled={!dirty} onClick={() => void save(d, 'Edited asset details', 'Overview')}>
            Save details
          </Button>
        }
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Name">
            <TextInput value={d.name} onChange={(v) => setD({ ...d, name: v })} />
          </Field>
          <Field label="Address">
            <TextInput value={d.address} onChange={(v) => setD({ ...d, address: v })} />
          </Field>
          <Field label="Asset class">
            <TextInput value={d.assetClass} onChange={(v) => setD({ ...d, assetClass: v })} placeholder="Office, retail, mixed use…" />
          </Field>
          <Field label="Submarket">
            <TextInput value={d.submarket ?? ''} onChange={(v) => setD({ ...d, submarket: v || null })} />
          </Field>
          <Field label="Gross SF (city record)" hint={asset.bbl ? 'From the city record; not editable' : 'Enter when not linked to the city record'}>
            <NumInput value={d.grossSf} disabled={!!asset.bbl && asset.grossSf != null} onChange={(v) => setD({ ...d, grossSf: v })} />
          </Field>
          <Field label="Rentable SF" hint={d.rentableSfSource ? RENTABLE_SF_SOURCE_LABEL[d.rentableSfSource] : 'Not entered'}>
            <NumInput value={d.rentableSf} onChange={(v) => setD({ ...d, rentableSf: v, rentableSfSource: v == null ? null : 'user' })} />
          </Field>
          <Field label="Purchase price">
            <NumInput value={d.purchasePrice} onChange={(v) => setD({ ...d, purchasePrice: v })} />
          </Field>
          <Field label="Acquired on">
            <TextInput type="date" value={d.acquiredOn ?? ''} onChange={(v) => setD({ ...d, acquiredOn: v || null })} />
          </Field>
          <Field label="Current value (for LTV)" hint="Blank uses the purchase price">
            <NumInput value={d.currentValue ?? null} onChange={(v) => setD({ ...d, currentValue: v })} />
          </Field>
        </div>
        <Field label="Notes" className="mt-3">
          <textarea value={d.notes} onChange={(e) => setD({ ...d, notes: e.target.value })} rows={3} className={cx(inputCls, 'h-auto py-2')} />
        </Field>
        {d.purchasePrice != null && (d.grossSf || d.rentableSf) ? (
          <p className="mt-2 text-[12px] text-slate-500">
            {d.grossSf ? `${fmtMoney(Math.round(d.purchasePrice / d.grossSf))} per gross SF (city record)` : ''}
            {d.grossSf && d.rentableSf ? ' · ' : ''}
            {d.rentableSf ? `${fmtMoney(Math.round(d.purchasePrice / d.rentableSf))} per rentable SF` : ''}
          </p>
        ) : null}
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------ Rent roll

function RentRollTab({ asset, save, today }: { asset: Asset; save: Save; today: string }) {
  const [text, setText] = useState('');
  const [pending, setPending] = useState<{ rows: RentRollRow[]; errors: RowError[]; via: 'paste' | 'ai' } | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiMsg, setAiMsg] = useState<string | null>(null);
  const has = asset.rentRoll.length > 0;

  const check = () => {
    setAiMsg(null);
    const r = parseRentRollPaste(text, newPortfolioId('rr'));
    setPending({ rows: r.rows, errors: r.errors, via: 'paste' });
  };

  const readWithAI = async () => {
    setAiBusy(true);
    setAiMsg(null);
    try {
      const res = await askAI({ task: 'extractMemo', input: { text } });
      if (res.mode !== 'live') {
        setAiMsg('The AI is unavailable right now. Paste rows with a header row from Excel or CSV instead.');
        return;
      }
      const prefix = newPortfolioId('rr');
      const rows: RentRollRow[] = [];
      const errors: RowError[] = [];
      res.data.rentRoll.forEach((r, i) => {
        const c = validateRentRollRow(r, `${prefix}-${i + 1}`, r.quote);
        if (c.row) rows.push({ ...c.row, confidence: r.confidence, note: 'Read by the AI from pasted text; check it against the source' });
        else errors.push({ line: i + 1, message: c.errors.join('; '), text: r.quote || `${r.suite} ${r.tenant}` });
      });
      if (!rows.length && !errors.length) setAiMsg('The AI found no rent-roll rows in that text.');
      setPending({ rows, errors, via: 'ai' });
    } catch (e) {
      setAiMsg(e instanceof AIUnavailableError ? `${e.message} Paste rows with a header row instead.` : 'The AI could not read that text. Paste rows with a header row instead.');
    } finally {
      setAiBusy(false);
    }
  };

  const apply = async (mode: 'replace' | 'append') => {
    if (!pending) return;
    const rentRoll = mode === 'replace' ? pending.rows : [...asset.rentRoll, ...pending.rows];
    const e = await save({ ...asset, rentRoll }, mode === 'replace' ? 'Replaced rent roll' : 'Added rent-roll rows', `${plural(pending.rows.length, 'row')} ${pending.via === 'ai' ? 'read by the AI and checked by code' : 'pasted'}${pending.errors.length ? `, ${plural(pending.errors.length, 'row')} refused` : ''}`);
    if (!e) {
      setPending(null);
      setText('');
    }
  };

  const removeRow = (id: string) => {
    const r = asset.rentRoll.find((x) => x.id === id);
    void save({ ...asset, rentRoll: asset.rentRoll.filter((x) => x.id !== id) }, 'Removed rent-roll row', r ? `${r.tenant}, suite ${r.suite}` : id);
  };

  return (
    <div className="space-y-4">
      <Card
        title={has ? 'Update the rent roll' : 'Add a rent roll'}
        subtitle="Copy rows from Excel, or a CSV file, with a header row: Suite, Floor, Tenant, SF, Rent per SF, Start, End. Every row is checked; rows with a problem are listed and left out."
      >
        <textarea
          aria-label="Rent roll rows"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={7}
          placeholder={'Suite\tFloor\tTenant\tSF\tRent per SF\tStart\tEnd'}
          className={cx(inputCls, 'h-auto py-2 font-mono text-[12.5px]')}
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button size="sm" variant="primary" disabled={!text.trim()} onClick={check}>
            Check rows
          </Button>
          <Button size="sm" disabled={!text.trim()} loading={aiBusy} onClick={() => void readWithAI()} title="For messy text without a header row: the AI reads the rows, then code checks every one">
            Read messy text with AI
          </Button>
          <label className="ml-auto flex items-center gap-2 text-[12.5px] text-slate-600">
            Rent roll as of
            <input
              type="date"
              value={asset.rentRollDate ?? ''}
              onChange={(e) => void save({ ...asset, rentRollDate: e.target.value || null }, 'Set rent roll date', e.target.value || 'cleared', { coalesce: true })}
              className={cx(inputCls, 'w-auto')}
            />
          </label>
        </div>
        {aiMsg && (
          <Note tone="warn" className="mt-2">
            {aiMsg}
          </Note>
        )}
        {pending && (
          <div className="mt-3 space-y-2">
            <Note tone={pending.rows.length ? 'ok' : 'warn'}>
              {plural(pending.rows.length, 'row')} ready{pending.errors.length ? `; ${plural(pending.errors.length, 'row')} refused` : ''}.
              {pending.via === 'ai' && ' Read by the AI and checked by code; compare them with your source before saving.'}
            </Note>
            {pending.errors.length > 0 && (
              <ul className="max-h-48 space-y-1 overflow-y-auto rounded-lg bg-rose-50 px-3 py-2 text-[12px] text-rose-900 ring-1 ring-rose-200">
                {pending.errors.map((e, i) => (
                  <li key={i}>
                    <b>{pending.via === 'ai' ? `Row ${e.line}` : `Line ${e.line}`}:</b> {e.message}
                    {e.text && <span className="block truncate font-mono text-[11px] text-rose-800/80">{e.text}</span>}
                  </li>
                ))}
              </ul>
            )}
            {pending.rows.length > 0 && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="primary" onClick={() => void apply(has ? 'replace' : 'append')}>
                  {has ? `Replace rent roll with ${plural(pending.rows.length, 'row')}` : `Save ${plural(pending.rows.length, 'row')}`}
                </Button>
                {has && (
                  <Button size="sm" onClick={() => void apply('append')}>
                    Add to the current rent roll
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={() => setPending(null)}>
                  Discard
                </Button>
              </div>
            )}
          </div>
        )}
      </Card>
      {has ? (
        <>
          <AssetStackingPlan rows={asset.rentRoll} asOf={today} stories={asset.publicRecord?.floors} />
          <AssetRentRollTable rows={asset.rentRoll} asOf={today} onRemove={removeRow} />
        </>
      ) : (
        <EmptyState title="No rent roll yet">Paste your rent roll above. The stacking plan, lease expirations, WALT and the partner report's leasing figures appear once it is saved.</EmptyState>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Debt

function readTerms(userId: string): DebtTerms {
  try {
    const raw = JSON.parse(localStorage.getItem(`subnest.records.debt-terms.v1.${userId}`) ?? 'null') as Partial<DebtTerms> | null;
    if (!raw || typeof raw !== 'object') return DEFAULT_TERMS;
    const n = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d);
    return {
      spread: n(raw.spread, DEFAULT_TERMS.spread),
      index: raw.index === 't5' || raw.index === 'sofr' || raw.index === 't10' ? raw.index : DEFAULT_TERMS.index,
      amortYears: n(raw.amortYears, DEFAULT_TERMS.amortYears),
      maxLtv: n(raw.maxLtv, DEFAULT_TERMS.maxLtv),
      minDscr: n(raw.minDscr, DEFAULT_TERMS.minDscr),
      minDebtYield: n(raw.minDebtYield, DEFAULT_TERMS.minDebtYield),
    };
  } catch {
    return DEFAULT_TERMS;
  }
}

const blankLoan = (): AssetLoan => ({ id: newPortfolioId('loan'), lender: '', balance: null, rate: null, maturity: null, amortYears: null, ioMonths: null, originated: null });

function DebtTab({ asset, save, today }: { asset: Asset; save: Save; today: string }) {
  const ws = useWorkspace();
  const { data } = useRecordsData();
  const [loans, setLoans] = useState<AssetLoan[]>(asset.loans);
  useEffect(() => setLoans(asset.loans), [asset.loans]);
  const dirty = JSON.stringify(loans) !== JSON.stringify(asset.loans);
  const f = assetFigures(asset, today);
  const m = debtMetrics(f);
  const terms = useMemo(() => readTerms(ws.user.id), [ws.user.id]);
  const rate = todaysRate(data?.rates, terms);
  const refi = rate ? refinanceTest(f.debt, f.noi, f.value, terms, rate.rate) : null;
  const upd = (i: number, patch: Partial<AssetLoan>) => setLoans(loans.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Debt outstanding">{fmtMoneyShort(f.debt || null)}</Stat>
        <Stat label="DSCR" sub={`NOI ÷ ${fmtMoney(f.annualDebtService || null)} debt service`}>
          {fmtRatio(m.dscr)}
        </Stat>
        <Stat label="Debt yield" sub="NOI ÷ balance">
          {fmtPct(m.debtYield, 2)}
        </Stat>
        <Stat label="Loan to value" sub={f.valueSource === 'current' ? 'On current value' : f.valueSource === 'purchase' ? 'On purchase price' : 'Add a price or value'}>
          {fmtPct(m.ltv, 1)}
        </Stat>
      </div>
      {f.noiNote && <p className="text-[12px] text-slate-500">NOI used: {fmtMoney(f.noi)} ({f.noiNote}).</p>}

      <Card
        title="Loans"
        subtitle="Workspace data. Interest-only loans (no amortization, or within their interest-only months) pay interest only."
        actions={
          <>
            <Button size="sm" onClick={() => setLoans([...loans, blankLoan()])}>
              Add loan
            </Button>
            <Button size="sm" variant="primary" disabled={!dirty} onClick={() => void save({ ...asset, loans }, 'Edited loans', plural(loans.length, 'loan'))}>
              Save loans
            </Button>
          </>
        }
      >
        {loans.length === 0 ? (
          <EmptyState title="No loans entered">Add each loan's lender, balance, rate and maturity to see DSCR, debt yield, LTV and the refinance test.</EmptyState>
        ) : (
          <div className="space-y-3">
            {loans.map((l, i) => (
              <div key={l.id} className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 ring-1 ring-slate-200 sm:grid-cols-4 lg:grid-cols-8">
                <Field label="Lender" className="col-span-2">
                  <TextInput value={l.lender} onChange={(v) => upd(i, { lender: v })} />
                </Field>
                <Field label="Balance">
                  <NumInput value={l.balance} onChange={(v) => upd(i, { balance: v })} />
                </Field>
                <Field label="Rate %">
                  <NumInput value={l.rate} scale={0.01} onChange={(v) => upd(i, { rate: v })} />
                </Field>
                <Field label="Maturity">
                  <TextInput type="date" value={l.maturity ?? ''} onChange={(v) => upd(i, { maturity: v || null })} />
                </Field>
                <Field label="Amort. years" hint="0 = interest-only">
                  <NumInput value={l.amortYears} onChange={(v) => upd(i, { amortYears: v })} />
                </Field>
                <Field label="IO months">
                  <NumInput value={l.ioMonths} onChange={(v) => upd(i, { ioMonths: v })} />
                </Field>
                <Field label="Originated">
                  <TextInput type="date" value={l.originated ?? ''} onChange={(v) => upd(i, { originated: v || null })} />
                </Field>
                <div className="col-span-2 flex justify-end sm:col-span-4 lg:col-span-8">
                  <button type="button" className="text-[12px] font-semibold text-slate-500 hover:text-rose-700" onClick={() => setLoans(loans.filter((_, j) => j !== i))}>
                    Remove loan
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title="Refinance test at today's terms" subtitle="The same test the Market debt screen uses: the largest new loan the LTV, DSCR and debt-yield limits allow, against the balance you entered.">
        {!rate ? (
          <p className="text-[13px] text-slate-600">Today's index rate has not loaded from the public record yet.</p>
        ) : f.noi == null ? (
          <p className="text-[13px] text-slate-600">Add a rent roll or a quarter's NOI to run the test.</p>
        ) : !refi ? (
          <p className="text-[13px] text-slate-600">The test needs a positive NOI.</p>
        ) : (
          <div className="space-y-2 text-[13px]">
            <p className="text-slate-700">Rate: {rate.label}.</p>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
              <Fact label="Largest new loan">{fmtMoney(refi.maxLoan)}</Fact>
              <Fact label="Binding limit">{refi.bindingLabel}</Fact>
              <Fact label="Balance entered">{fmtMoney(f.debt)}</Fact>
              <Fact label={refi.gap > 0 ? 'Gap to fill' : 'Room'}>
                <span className={refi.gap > 0 ? 'text-amber-800' : 'text-emerald-800'}>{fmtMoney(Math.abs(refi.gap))}</span>
              </Fact>
            </dl>
            <ul className="text-[12px] text-slate-500">
              {refi.limits.map((l) => (
                <li key={l.key}>
                  {l.label}: {fmtMoney(Math.floor(l.loan))} ({l.formula})
                </li>
              ))}
              <li>
                Terms: {(terms.spread * 100).toFixed(2)} points over the index, {terms.amortYears}-year amortization, LTV up to {fmtPct(terms.maxLtv, 0)}, DSCR at least {terms.minDscr.toFixed(2)}x, debt yield at least {fmtPct(terms.minDebtYield, 1)}. Assumptions; change them on Market → Debt.
              </li>
              {refi.ltvSkipped && <li>No price or value entered, so the LTV test was skipped.</li>}
            </ul>
          </div>
        )}
      </Card>

      {asset.publicRecord && asset.publicRecord.securitizedLoans.length > 0 && (
        <Card title="Securitized loan on record" subtitle="From public SEC filings, for reference. It is not counted in your debt above." actions={<PublicRecordBadge />}>
          <ul className="space-y-1 text-[12.5px] text-slate-700">
            {asset.publicRecord.securitizedLoans.map((l) => (
              <li key={l.id}>
                {l.trust}: {fmtMoney(l.balance)} at {fmtPct(l.rate, 2)}, matures {fmtDate(l.maturity)}, period ending {fmtDate(l.periodEnd)}.{' '}
                <a href={l.filingUrl} target="_blank" rel="noreferrer" className="font-semibold text-ink-700 hover:underline">
                  Filing ↗
                </a>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Partners

function PartnersTab({ asset, save }: { asset: Asset; save: Save }) {
  const [partners, setPartners] = useState<Partner[]>(asset.partners);
  const [periods, setPeriods] = useState<AssetPeriod[]>(asset.periods);
  const [wf, setWf] = useState(asset.waterfall);
  useEffect(() => setPartners(asset.partners), [asset.partners]);
  useEffect(() => setPeriods(asset.periods), [asset.periods]);
  useEffect(() => setWf(asset.waterfall), [asset.waterfall]);
  const pDirty = JSON.stringify(partners) !== JSON.stringify(asset.partners);
  const qDirty = JSON.stringify(periods) !== JSON.stringify(asset.periods);
  const wDirty = JSON.stringify(wf) !== JSON.stringify(asset.waterfall);
  const result = useMemo(() => assetWaterfall(asset), [asset]);
  const accounts = useMemo(() => capitalAccounts(asset).accounts, [asset]);

  const updP = (i: number, patch: Partial<Partner>) => setPartners(partners.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const updQ = (i: number, patch: Partial<AssetPeriod>) => setPeriods(periods.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const updT = (i: number, patch: Partial<WaterfallTier>) => setWf({ ...wf, tiers: wf.tiers.map((t, j) => (j === i ? { ...t, ...patch } : t)) });

  return (
    <div className="space-y-4">
      <Card
        title="Partners and contributions"
        subtitle="Workspace data. Each partner is an LP or the GP; contributions are dated."
        actions={
          <>
            <Button size="sm" onClick={() => setPartners([...partners, { id: newPortfolioId('partner'), name: '', role: 'LP', contributions: [] }])}>
              Add partner
            </Button>
            <Button size="sm" variant="primary" disabled={!pDirty} onClick={() => void save({ ...asset, partners }, 'Edited partners', plural(partners.length, 'partner'))}>
              Save partners
            </Button>
          </>
        }
      >
        {partners.length === 0 ? (
          <EmptyState title="No partners yet">Add each partner with their role and dated contributions. Capital accounts and the waterfall appear once contributions and distributions are entered.</EmptyState>
        ) : (
          <div className="space-y-3">
            {partners.map((p, i) => (
              <div key={p.id} className="rounded-lg bg-slate-50 p-3 ring-1 ring-slate-200">
                <div className="grid grid-cols-[minmax(0,1fr)_88px] gap-2 sm:grid-cols-[minmax(0,1fr)_100px_auto]">
                  <Field label="Name">
                    <TextInput value={p.name} onChange={(v) => updP(i, { name: v })} />
                  </Field>
                  <Field label="Role">
                    <select value={p.role} onChange={(e) => updP(i, { role: e.target.value as 'LP' | 'GP' })} className={inputCls}>
                      <option value="LP">LP</option>
                      <option value="GP">GP</option>
                    </select>
                  </Field>
                  <div className="col-span-2 flex items-end justify-end sm:col-span-1">
                    <button type="button" className="h-9 text-[12px] font-semibold text-slate-500 hover:text-rose-700" onClick={() => setPartners(partners.filter((_, j) => j !== i))}>
                      Remove partner
                    </button>
                  </div>
                </div>
                <div className="mt-2 space-y-1.5">
                  {p.contributions.map((c, k) => (
                    <div key={k} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2">
                      <Field label={k === 0 ? 'Contribution date' : ''}>
                        <TextInput type="date" value={c.date} onChange={(v) => updP(i, { contributions: p.contributions.map((x, z) => (z === k ? { ...x, date: v } : x)) })} />
                      </Field>
                      <Field label={k === 0 ? 'Amount' : ''}>
                        <NumInput value={c.amount} onChange={(v) => updP(i, { contributions: p.contributions.map((x, z) => (z === k ? { ...x, amount: v ?? 0 } : x)) })} />
                      </Field>
                      <button type="button" aria-label="Remove contribution" className="h-9 px-1 text-[12px] font-semibold text-slate-500 hover:text-rose-700" onClick={() => updP(i, { contributions: p.contributions.filter((_, z) => z !== k) })}>
                        ✕
                      </button>
                    </div>
                  ))}
                  <button type="button" className="text-[12.5px] font-semibold text-ink-700 hover:underline" onClick={() => updP(i, { contributions: [...p.contributions, { date: '', amount: 0 }] })}>
                    + Add contribution
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card
        title="Quarterly cash flows"
        subtitle="Workspace data, one row per quarter. Distributions run through the waterfall."
        actions={
          <>
            <Button size="sm" onClick={() => setPeriods([...periods, { id: newPortfolioId('period'), label: '', date: '', noi: null, collections: null, distributions: null, opex: null }])}>
              Add quarter
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={!qDirty}
              onClick={() => {
                const clean = periods.map((q) => (/^\d{4}-\d{2}-\d{2}$/.test(q.date) ? { ...q, date: quarterEndOf(q.date), label: quarterLabel(q.date) } : q)).sort((x, y) => x.date.localeCompare(y.date));
                void save({ ...asset, periods: clean }, 'Edited quarterly cash flows', plural(clean.length, 'quarter'));
              }}
            >
              Save quarters
            </Button>
          </>
        }
      >
        {periods.length === 0 ? (
          <EmptyState title="No quarters yet">Add each quarter's NOI, collections and distributions. Any date in the quarter is saved as the quarter end.</EmptyState>
        ) : (
          <div className="-mx-4 overflow-x-auto sm:-mx-5">
            <table className="w-full min-w-[720px] text-[13px]">
              <thead className="text-left text-[11px] text-slate-500 uppercase">
                <tr>
                  <th className="py-1 pl-4 font-medium sm:pl-5">Quarter end</th>
                  <th className="py-1 font-medium">NOI</th>
                  <th className="py-1 font-medium">Collections</th>
                  <th className="py-1 font-medium">Distributions</th>
                  <th className="py-1 font-medium">Opex (optional)</th>
                  <th className="py-1 pr-4 sm:pr-5">
                    <span className="sr-only">Remove</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {periods.map((q, i) => (
                  <tr key={q.id} className="border-t border-slate-100">
                    <td className="py-1.5 pr-2 pl-4 sm:pl-5">
                      <TextInput type="date" ariaLabel="Quarter end" value={q.date} onChange={(v) => updQ(i, { date: v })} />
                      {q.date && <span className="text-[11px] text-slate-500">{quarterLabel(q.date)}</span>}
                    </td>
                    <td className="py-1.5 pr-2">
                      <NumInput ariaLabel="NOI" value={q.noi} onChange={(v) => updQ(i, { noi: v })} />
                    </td>
                    <td className="py-1.5 pr-2">
                      <NumInput ariaLabel="Collections" value={q.collections} onChange={(v) => updQ(i, { collections: v })} />
                    </td>
                    <td className="py-1.5 pr-2">
                      <NumInput ariaLabel="Distributions" value={q.distributions} onChange={(v) => updQ(i, { distributions: v })} />
                    </td>
                    <td className="py-1.5 pr-2">
                      <NumInput ariaLabel="Operating expenses" value={q.opex ?? null} onChange={(v) => updQ(i, { opex: v })} />
                    </td>
                    <td className="py-1.5 pr-4 text-right sm:pr-5">
                      <button type="button" aria-label="Remove quarter" className="text-[12px] font-semibold text-slate-500 hover:text-rose-700" onClick={() => setPeriods(periods.filter((_, j) => j !== i))}>
                        ✕
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card
        title="Waterfall"
        subtitle="Return of capital, a preferred return compounded annually, then up to three tiers, each starting at an LP IRR hurdle with its own LP/GP split. With no pref and no tiers, cash is shared pro rata."
        actions={
          <Button size="sm" variant="primary" disabled={!wDirty} onClick={() => void save({ ...asset, waterfall: wf }, 'Edited waterfall', `Pref ${fmtPct(wf.prefRate, 2)}, ${plural(wf.tiers.length, 'tier')}`)}>
            Save waterfall
          </Button>
        }
      >
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Field label="Preferred return %">
            <NumInput value={wf.prefRate} scale={0.01} onChange={(v) => setWf({ ...wf, prefRate: v ?? 0 })} />
          </Field>
        </div>
        <div className="mt-2 space-y-1.5">
          {wf.tiers.map((t, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2 sm:max-w-md">
              <Field label={`Tier ${i + 1}: LP IRR hurdle %`}>
                <NumInput value={t.hurdle} scale={0.01} onChange={(v) => updT(i, { hurdle: v ?? 0 })} />
              </Field>
              <Field label="LP share %">
                <NumInput value={t.lpSplit} scale={0.01} onChange={(v) => updT(i, { lpSplit: Math.min(1, Math.max(0, v ?? 0)) })} />
              </Field>
              <button type="button" aria-label={`Remove tier ${i + 1}`} className="h-9 px-1 text-[12px] font-semibold text-slate-500 hover:text-rose-700" onClick={() => setWf({ ...wf, tiers: wf.tiers.filter((_, j) => j !== i) })}>
                ✕
              </button>
            </div>
          ))}
          {wf.tiers.length < 3 && (
            <button type="button" className="text-[12.5px] font-semibold text-ink-700 hover:underline" onClick={() => setWf({ ...wf, tiers: [...wf.tiers, { hurdle: 0, lpSplit: 1 }] })}>
              + Add tier
            </button>
          )}
        </div>

        <div className="mt-4">
          {!result ? (
            <EmptyState title="No waterfall yet">Save partners with dated contributions, and quarters with distributions, to see who receives what.</EmptyState>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Stat label="LP received">{fmtMoneyShort(result.totals.lp)}</Stat>
                <Stat label="GP received">{fmtMoneyShort(result.totals.gp)}</Stat>
                <Stat label="LP IRR" sub={result.lpMultiple != null ? `${fmtRatio(result.lpMultiple)} multiple` : undefined}>
                  {fmtPct(result.lpIrr, 1)}
                </Stat>
                <Stat label="GP IRR" sub={result.gpMultiple != null ? `${fmtRatio(result.gpMultiple)} multiple` : undefined}>
                  {fmtPct(result.gpIrr, 1)}
                </Stat>
              </div>
              {result.periods.length === 0 ? (
                <p className="mt-2 text-[12.5px] text-slate-600">No distributions entered yet.</p>
              ) : (
                <div className="-mx-4 mt-3 overflow-x-auto sm:-mx-5">
                  <table className="w-full min-w-[600px] text-[12.5px]">
                    <thead className="text-left text-[11px] text-slate-500 uppercase">
                      <tr>
                        <th className="py-1 pl-4 font-medium sm:pl-5">Date</th>
                        <th className="py-1 text-right font-medium">Cash</th>
                        <th className="py-1 font-medium">Tier</th>
                        <th className="py-1 text-right font-medium">LP</th>
                        <th className="py-1 pr-4 text-right font-medium sm:pr-5">GP</th>
                      </tr>
                    </thead>
                    <tbody className="tnum">
                      {result.periods.map((p) =>
                        p.tiers.map((t, k) => (
                          <tr key={`${p.date}-${k}`} className={cx(k === 0 && 'border-t border-slate-200')}>
                            <td className="py-1 pl-4 sm:pl-5">{k === 0 ? fmtDate(p.date) : ''}</td>
                            <td className="py-1 text-right">{k === 0 ? fmtMoney(p.cash) : ''}</td>
                            <td className="py-1">{t.tier}</td>
                            <td className="py-1 text-right">{fmtMoney(t.lp)}</td>
                            <td className="py-1 pr-4 text-right sm:pr-5">{fmtMoney(t.gp)}</td>
                          </tr>
                        )),
                      )}
                    </tbody>
                    <tfoot className="tnum font-semibold">
                      {result.totals.byTier.map((t) => (
                        <tr key={t.tier} className="border-t border-slate-100">
                          <td className="py-1 pl-4 sm:pl-5" colSpan={3}>
                            Total, {t.tier}
                          </td>
                          <td className="py-1 text-right">{fmtMoney(t.lp)}</td>
                          <td className="py-1 pr-4 text-right sm:pr-5">{fmtMoney(t.gp)}</td>
                        </tr>
                      ))}
                    </tfoot>
                  </table>
                </div>
              )}
              {result.warnings.length > 0 && <p className="mt-2 text-[12px] text-amber-800">{result.warnings.join(' ')}</p>}
              {accounts.length > 0 && (
                <div className="mt-4">
                  <h4 className="mb-1 text-[13px] font-bold text-slate-900">Capital accounts</h4>
                  <div className="-mx-4 overflow-x-auto sm:-mx-5">
                    <table className="w-full min-w-[560px] text-[12.5px]">
                      <thead className="text-left text-[11px] text-slate-500 uppercase">
                        <tr>
                          <th className="py-1 pl-4 font-medium sm:pl-5">Partner</th>
                          <th className="py-1 text-right font-medium">Contributed</th>
                          <th className="py-1 text-right font-medium">Distributed</th>
                          <th className="py-1 text-right font-medium">Unreturned</th>
                          <th className="py-1 pr-4 text-right font-medium sm:pr-5">Multiple</th>
                        </tr>
                      </thead>
                      <tbody className="tnum">
                        {accounts.map((c, i) => (
                          <tr key={i} className="border-t border-slate-100">
                            <td className="py-1 pl-4 sm:pl-5">
                              {c.partner} <span className="text-slate-500">({c.role})</span>
                            </td>
                            <td className="py-1 text-right">{fmtMoney(c.contributed)}</td>
                            <td className="py-1 text-right">{fmtMoney(c.distributed)}</td>
                            <td className="py-1 text-right">{fmtMoney(c.unreturned)}</td>
                            <td className="py-1 pr-4 text-right sm:pr-5">{fmtRatio(c.multiple)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="mt-1 text-[11.5px] text-slate-500">Within the LP or GP class, distributions are shared by each partner's contributions.</p>
                </div>
              )}
            </>
          )}
        </div>
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------ Public record

function PublicRecordTab({ asset, save }: { asset: Asset; save: Save }) {
  const { data, status } = useRecordsData();
  const [open, setOpen] = useState(false);
  const [bblText, setBblText] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const b = asset.bbl ? data?.byBbl.get(asset.bbl) : undefined;

  const link = async () => {
    const bbl = bblText.replace(/\D/g, '');
    if (bbl.length !== 10) return setMsg('A BBL has 10 digits: borough (1), block (5), lot (4).');
    const hit = data?.byBbl.get(bbl);
    if (!hit) return setMsg('That BBL is not among the buildings in the public record (Manhattan commercial and mixed-use lots of 20,000 gross SF or more).');
    const pub = assetFromBuilding(hit, data, { id: asset.id, now: new Date().toISOString() });
    const e = await save(
      { ...asset, bbl, grossSf: pub.grossSf, publicRecord: pub.publicRecord, rentableSf: asset.rentableSf ?? pub.rentableSf, rentableSfSource: asset.rentableSf != null ? asset.rentableSfSource : pub.rentableSfSource, submarket: asset.submarket ?? pub.submarket },
      'Linked asset to public record',
      `BBL ${bbl}`,
    );
    setMsg(e);
  };

  if (!asset.bbl)
    return (
      <Card title="Public record">
        <EmptyState title="Not linked to a building in the public record">
          Enter the building's BBL to show its city facts, reported occupancy, recorded documents, any securitized loan, storefronts, charges and filings.
        </EmptyState>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <Field label="BBL (10 digits)" className="w-48">
            <TextInput value={bblText} onChange={setBblText} placeholder="1000000000" />
          </Field>
          <Button size="sm" variant="primary" disabled={!data} onClick={() => void link()}>
            Link
          </Button>
        </div>
        {msg && <p className="mt-2 text-[12.5px] text-amber-800">{msg}</p>}
      </Card>
    );

  if (!data) return <Card title="Public record">{status === 'error' ? <p className="text-[13px] text-slate-600">The public record could not be loaded right now.</p> : <p className="text-[13px] text-slate-600">Loading the public record…</p>}</Card>;
  if (!b)
    return (
      <Card title="Public record">
        <p className="text-[13px] text-slate-600">BBL {asset.bbl} is not in the current public-record snapshot (it covers Manhattan commercial and mixed-use lots of 20,000 gross SF or more).</p>
      </Card>
    );

  const reports = data.reportsByBbl.get(b.bbl) ?? [];
  const loans = data.loansByBbl.get(b.bbl) ?? [];
  const docs = (data.docsByBbl.get(b.bbl) ?? []).filter((d) => d.docClass === 'deed' || d.docClass === 'mortgage').slice(0, 5);
  const store = data.storefrontsByBbl.get(b.bbl);
  const charge = data.chargesByBbl.get(b.bbl);
  const liens = data.liensByBbl.get(b.bbl) ?? [];
  const filings = data.filingsByBbl.get(b.bbl) ?? [];
  const viol = data.violationsByBbl.get(b.bbl);
  const facade = data.facadesByBbl.get(b.bbl);
  const unknown = 'Unknown';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <PublicRecordBadge />
        <span className="text-[12px] text-slate-500">Checked hourly. Updated when the publisher updates.</span>
        <Button size="sm" className="ml-auto" onClick={() => setOpen(true)}>
          Open full building profile
        </Button>
      </div>
      <Card title="Facts" subtitle="City land-use record (PLUTO)">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
          <Fact label="Gross SF (city record)">{b.grossSf ? fmtSf(b.grossSf) : unknown}</Fact>
          <Fact label="Rentable SF" sub={asset.rentableSfSource ? RENTABLE_SF_SOURCE_LABEL[asset.rentableSfSource] : undefined}>
            {asset.rentableSf ? fmtSf(asset.rentableSf) : 'Not entered'}
          </Fact>
          <Fact label="Year built">{b.yearBuilt || unknown}</Fact>
          <Fact label="Floors">{b.floors || unknown}</Fact>
          <Fact label="Building class (city)">{b.bldgClass || unknown}</Fact>
          <Fact label="Zoning">{b.zoning ?? unknown}</Fact>
          <Fact label="Lot area">{b.lotArea ? fmtSf(b.lotArea) : unknown}</Fact>
          <Fact label="Built FAR">{b.builtFar ?? unknown}</Fact>
          <Fact label="Assessed value (city)">{fmtMoneyShort(b.assessedTotal)}</Fact>
        </dl>
      </Card>
      <Card title="Occupancy (self-reported)" subtitle="City energy benchmarking (Local Law 84)">
        {reports.length === 0 ? (
          <p className="text-[13px] text-slate-600">No benchmarking report for this lot.</p>
        ) : (
          <ul className="tnum space-y-0.5 text-[13px] text-slate-700">
            {reports.slice(0, 3).map((r) => (
              <li key={r.year}>
                {r.year}: {r.occupancy != null ? `${r.occupancy}% occupied, self-reported` : 'occupancy unknown'}
                {r.reportedGfa ? ` · ${fmtInt(r.reportedGfa)} SF reported` : ''}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Securitized loan" subtitle="SEC Form ABS-EE filings. For reference; not counted as your debt.">
        {loans.length === 0 ? (
          <p className="text-[13px] text-slate-600">{data.loaded.has('sec') ? 'No loan on this building in a public CMBS trust.' : 'SEC loan data has not loaded yet.'}</p>
        ) : (
          <div className="space-y-2">
            {loans.map((l) => (
              <LoanCard key={l.id} l={l} bbl={b.bbl} />
            ))}
          </div>
        )}
      </Card>
      <Card title="Recorded deeds and mortgages" subtitle="ACRIS snapshot (large documents only); the full profile fetches the latest from the city">
        {docs.length === 0 ? (
          <p className="text-[13px] text-slate-600">None in the snapshot for this lot.</p>
        ) : (
          <ul className="tnum divide-y divide-slate-100 text-[13px]">
            {docs.map((d) => (
              <li key={d.id} className="flex flex-wrap justify-between gap-x-3 py-1.5">
                <span>
                  {d.docClass === 'deed' ? 'Deed (sale)' : 'Mortgage'} · {fmtDate(d.recordedOn ?? d.documentDate)}
                </span>
                <span className="font-semibold">{d.amount ? fmtMoney(d.amount) : 'No amount recorded'}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Storefronts, charges and filings">
        <ul className="space-y-1 text-[13px] text-slate-700">
          <li>{store ? `${store.year}: ${plural(store.storefronts, 'storefront')}, ${store.vacant} reported vacant.` : 'No storefronts registered for this lot.'}</li>
          <li>{charge ? `Past-due city charges: ${fmtMoney(charge.pastDue)}${charge.extractDate ? ` as of ${fmtDate(charge.extractDate)}` : ''}.` : 'No past-due balance of $50,000 or more in the charges snapshot.'}</li>
          {liens.length > 0 && <li>On {plural(liens.length, 'lien sale notice list')}, latest {fmtDate(liens[0].month)}.</li>}
          <li>{filings.length ? `${plural(filings.length, 'job filing')} in the last 24 months.` : 'No job filings in the last 24 months.'}</li>
          {viol && <li>Open ECB violations: {viol.open}.</li>}
          {facade && <li>Latest facade filing: {facade.status}.</li>}
        </ul>
      </Card>
      {open && <BuildingProfile b={b} data={data} onClose={() => setOpen(false)} />}
    </div>
  );
}
