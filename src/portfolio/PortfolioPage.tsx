import { useMemo, useState } from 'react';
import { assetFigures, debtMaturityLadder, debtMetrics, emptyAsset, leaseExpirationsByYear, newPortfolioId, portfolioRollup, topTenants } from '../../shared/portfolio';
import { todayInNewYork } from '../../shared/dates';
import { fmtDate, fmtInt, fmtMoney, fmtMoneyShort, fmtPct, fmtSf, fmtYears, plural } from '../../shared/format';
import { Button, Card, Note, PageHeader, Spinner, Stat } from '../components/ui';
import { usePortfolio } from '../state/Portfolio';
import { useWorkspace } from '../state/Workspace';
import { AssetPage } from './AssetPage';
import { ExpirationBars, MaturityLadder } from './charts';
import { PartnerReportView } from './PartnerReportView';
import { EmptyState, TextInput, WorkspaceDataBadge } from './fields';

export const MISSING_TABLE_LINE = 'Run the updated supabase/schema.sql in Supabase to turn on Portfolio';

export default function PortfolioPage({ onOpenMarket }: { onOpenMarket?: () => void }) {
  const ws = useWorkspace();
  const p = usePortfolio();
  const [selected, setSelected] = useState<string | null>(null);
  const [showReport, setShowReport] = useState(false);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const today = todayInNewYork();

  const closed = useMemo(() => ws.deals.filter((d) => d.stage === 'Closed' && d.source !== 'sample' && !d.sampleMemo && !p.findByDeal(d.id)), [ws.deals, p]);
  const rollup = useMemo(() => portfolioRollup(p.assets, today), [p.assets, today]);
  const expirations = useMemo(() => leaseExpirationsByYear(p.assets, today), [p.assets, today]);
  const ladder = useMemo(() => debtMaturityLadder(p.assets, today), [p.assets, today]);
  const tenants = useMemo(() => topTenants(p.assets, 10), [p.assets]);
  const totalRent = useMemo(() => p.assets.reduce((s, a) => s + assetFigures(a, today).annualRent, 0), [p.assets, today]);

  if (selected && p.getAsset(selected)) return <AssetPage assetId={selected} onBack={() => setSelected(null)} />;

  const header = (
    <PageHeader
      eyebrow="Portfolio"
      title="Portfolio"
      description="The buildings your firm owns: rent rolls, debt, partners and quarterly reports. Workspace data, with each building's public record beside it."
      actions={onOpenMarket ? <Button size="sm" onClick={onOpenMarket}>Find a building in Market</Button> : undefined}
    />
  );

  if (p.missingTable)
    return (
      <div className="space-y-4">
        {header}
        {ws.user.isAdmin ? <Note tone="warn">{MISSING_TABLE_LINE}</Note> : <Note>Portfolio isn't turned on for this workspace yet. An admin can turn it on.</Note>}
      </div>
    );

  if (p.status === 'loading' || p.status === 'idle')
    return (
      <div className="space-y-4">
        {header}
        <div className="flex items-center gap-2 text-[13px] text-slate-500">
          <Spinner /> Loading the portfolio…
        </div>
      </div>
    );

  if (p.status === 'error')
    return (
      <div className="space-y-4">
        {header}
        <Note tone="bad">
          {p.error ?? 'We couldn’t load the portfolio.'}{' '}
          <button type="button" className="font-semibold underline" onClick={() => void p.refresh()}>
            Try again
          </button>
        </Note>
      </div>
    );

  const move = async (id: string) => {
    const d = ws.deals.find((x) => x.id === id);
    if (!d) return;
    setBusy(id);
    setErr(null);
    const a = await p.addFromDeal(d);
    setBusy(null);
    if (!a) setErr('The deal wasn’t moved. Try again.');
    else setSelected(a.id);
  };

  const addByHand = async () => {
    const name = newName.trim();
    if (!name) return;
    setBusy('hand');
    const a = emptyAsset({ id: newPortfolioId('asset'), name, address: name, now: new Date().toISOString() });
    const e = await p.saveAsset(a, 'Added asset to portfolio', 'Entered by hand');
    setBusy(null);
    if (e) setErr(e);
    else {
      setNewName('');
      setSelected(a.id);
    }
  };

  const closedCard = closed.length > 0 && (
    <Card title="Closed deals ready to move" subtitle="A deal marked Closed in the pipeline moves here with its underwriting kept as the baseline, so each asset shows actual against underwritten.">
      <ul className="divide-y divide-slate-100">
        {closed.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="min-w-0">
              <div className="truncate text-[13.5px] font-semibold text-slate-900">{d.name}</div>
              <div className="text-[12px] text-slate-500">
                {[d.assetType, d.submarket, d.price ? fmtMoneyShort(d.price) : null, d.occupancy != null ? `${fmtPct(d.occupancy, 0)} leased (underwritten)` : null].filter(Boolean).join(' · ')}
              </div>
            </div>
            <Button size="sm" variant="primary" loading={busy === d.id} onClick={() => void move(d.id)}>
              Move to portfolio
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );

  const addCard = (
    <div className="flex flex-wrap items-end gap-2">
      <label className="min-w-0 flex-1 sm:max-w-xs">
        <span className="mb-1 block text-[11.5px] font-medium text-slate-600">Or add a building by hand</span>
        <TextInput value={newName} onChange={setNewName} placeholder="Building name or address" />
      </label>
      <Button size="sm" disabled={!newName.trim()} loading={busy === 'hand'} onClick={() => void addByHand()}>
        Add
      </Button>
    </div>
  );

  if (p.assets.length === 0)
    return (
      <div className="space-y-4">
        {header}
        {err && <Note tone="bad">{err}</Note>}
        <EmptyState
          title="Your portfolio is empty"
          action={
            onOpenMarket ? (
              <Button size="sm" variant="primary" onClick={onOpenMarket}>
                Open Market → Buildings
              </Button>
            ) : undefined
          }
        >
          Add a building from Market → Buildings, or move a closed deal from Pipeline.
        </EmptyState>
        {closedCard}
        {addCard}
      </div>
    );

  return (
    <div className="space-y-4">
      {header}
      {err && <Note tone="bad">{err}</Note>}
      <div className="flex flex-wrap items-center gap-2">
        <WorkspaceDataBadge />
        <span className="text-[12px] text-slate-500">As of {fmtDate(today)}.</span>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
        <Stat label="Buildings">{rollup.buildings}</Stat>
        <Stat label="Gross SF" sub={rollup.rentableSf ? `${fmtSf(rollup.rentableSf)} rentable` : 'City record'}>
          {rollup.grossSf ? fmtInt(rollup.grossSf) : '—'}
        </Stat>
        <Stat label="Occupancy" sub={rollup.occupancyAssets ? `By SF, ${plural(rollup.occupancyAssets, 'rent roll')}` : 'Add rent rolls'}>
          {fmtPct(rollup.occupancy, 1)}
        </Stat>
        <Stat label="In-place NOI" sub={rollup.noiAssets ? `${plural(rollup.noiAssets, 'asset')}` : 'Add rent rolls or quarters'}>
          {fmtMoneyShort(rollup.noi)}
        </Stat>
        <Stat label="WALT" sub="Weighted by rent">
          {fmtYears(rollup.walt)}
        </Stat>
        <Stat label="Debt outstanding">{fmtMoneyShort(rollup.debt || null)}</Stat>
        <Stat label="Weighted rate">{fmtPct(rollup.weightedRate, 2)}</Stat>
        <Stat label="Maturing in 24 mo" sub={rollup.maturing24Loans ? plural(rollup.maturing24Loans, 'loan') : undefined}>
          {rollup.debt ? fmtMoneyShort(rollup.maturing24) : '—'}
        </Stat>
      </div>

      {closedCard}

      <Card title="Assets" bodyClassName="px-0 py-0 sm:px-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-[13px]">
            <thead className="text-left text-[11px] text-slate-500 uppercase">
              <tr className="border-b border-slate-200">
                <th className="py-2 pl-4 font-medium sm:pl-5">Asset</th>
                <th className="py-2 text-right font-medium">Gross SF (city)</th>
                <th className="py-2 text-right font-medium">Occupancy</th>
                <th className="py-2 text-right font-medium">In-place NOI</th>
                <th className="py-2 text-right font-medium">Debt</th>
                <th className="py-2 text-right font-medium">LTV</th>
                <th className="py-2 pr-4 text-right font-medium sm:pr-5">DSCR</th>
              </tr>
            </thead>
            <tbody className="tnum">
              {p.assets.map((a) => {
                const f = assetFigures(a, today);
                const m = debtMetrics(f);
                return (
                  <tr key={a.id} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50" onClick={() => setSelected(a.id)}>
                    <td className="py-2 pl-4 sm:pl-5">
                      <button type="button" className="text-left font-semibold text-ink-800 hover:underline" onClick={() => setSelected(a.id)}>
                        {a.name}
                      </button>
                      <div className="text-[11.5px] text-slate-500">{[a.assetClass, a.submarket].filter(Boolean).join(' · ') || 'Add details'}</div>
                    </td>
                    <td className="py-2 text-right">{a.grossSf ? a.grossSf.toLocaleString('en-US') : '—'}</td>
                    <td className="py-2 text-right">{fmtPct(f.occupancy, 1)}</td>
                    <td className="py-2 text-right">{fmtMoneyShort(f.noi)}</td>
                    <td className="py-2 text-right">{f.debt ? fmtMoneyShort(f.debt) : '—'}</td>
                    <td className="py-2 text-right">{fmtPct(m.ltv, 1)}</td>
                    <td className="py-2 pr-4 text-right sm:pr-5">{m.dscr != null ? `${m.dscr.toFixed(2)}x` : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card title="Lease expirations by year" subtitle="Leased SF on the rent rolls, across the portfolio.">
          {expirations.length ? <ExpirationBars buckets={expirations} totalRent={totalRent} /> : <EmptyState title="No lease expirations yet">Add a rent roll on an asset's Rent roll tab.</EmptyState>}
        </Card>
        <Card title="Debt maturity ladder" subtitle="Balances you entered, by maturity year.">
          {ladder.length ? <MaturityLadder rungs={ladder} /> : <EmptyState title="No loans yet">Add loans with a balance and maturity on an asset's Debt tab.</EmptyState>}
        </Card>
      </div>

      <Card title="Top tenants" subtitle="Share of in-place base rent across the portfolio. The same tenant name in several buildings is combined.">
        {tenants.length === 0 ? (
          <EmptyState title="No tenants yet">Add rent rolls to see which tenants carry the most rent.</EmptyState>
        ) : (
          <div className="-mx-4 overflow-x-auto sm:-mx-5">
            <table className="w-full min-w-[520px] text-[13px]">
              <thead className="text-left text-[11px] text-slate-500 uppercase">
                <tr>
                  <th className="py-1 pl-4 font-medium sm:pl-5">Tenant</th>
                  <th className="py-1 font-medium">Buildings</th>
                  <th className="py-1 text-right font-medium">SF</th>
                  <th className="py-1 text-right font-medium">Annual rent</th>
                  <th className="py-1 pr-4 text-right font-medium sm:pr-5">Share</th>
                </tr>
              </thead>
              <tbody className="tnum">
                {tenants.map((t) => (
                  <tr key={t.tenant} className="border-t border-slate-100">
                    <td className="py-1.5 pl-4 font-medium sm:pl-5">{t.tenant}</td>
                    <td className="py-1.5 text-slate-600">{t.assets.join(', ')}</td>
                    <td className="py-1.5 text-right">{t.sf.toLocaleString('en-US')}</td>
                    <td className="py-1.5 text-right">{fmtMoney(t.rent)}</td>
                    <td className="py-1.5 pr-4 text-right sm:pr-5">
                      <span className="inline-flex items-center gap-2">
                        <span className="hidden h-2 w-16 overflow-hidden rounded-full bg-slate-100 sm:inline-block">
                          <span className="block h-full bg-ink-600" style={{ width: `${t.share * 100}%` }} />
                        </span>
                        {fmtPct(t.share, 1)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card
        title="Quarterly partner report, whole portfolio"
        subtitle="Each asset also has its own report on its Reports tab."
        actions={
          <Button size="sm" onClick={() => setShowReport((s) => !s)} aria-expanded={showReport}>
            {showReport ? 'Hide report' : 'Show report'}
          </Button>
        }
      >
        {showReport ? <PartnerReportView assets={p.assets} scope="portfolio" /> : <p className="text-[13px] text-slate-600">Occupancy, NOI, collections and distributions against the prior quarter, leasing, expirations, debt and capital accounts across all assets.</p>}
      </Card>

      {addCard}
    </div>
  );
}
