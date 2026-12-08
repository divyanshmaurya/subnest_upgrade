import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Button, Card, Note } from '../components/ui';
import { supabase } from '../lib/supabase';
import { useLeasing } from '../state/LeasingState';
import { useWorkspace } from '../state/Workspace';
import { usePortfolioOptional } from '../state/Portfolio';
import { isMissingShareTable, suitesKey, toSharedSuites, type SharedSuite } from '../../shared/sharePage';

interface Row {
  token: string;
  title: string;
  enabled: boolean;
  suites: SharedSuite[];
}

/**
 * The workspace's public availability page: one link, read-only, listing the published suites.
 * The page's copy of the suites follows the Published switches below automatically.
 */
export function ShareCard() {
  const l = useLeasing();
  const ws = useWorkspace();
  const wsId = ws.workspace?.id ?? null;
  const portfolioReady = usePortfolioOptional()?.status === 'ready';
  const [row, setRow] = useState<Row | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const shared = useMemo(() => toSharedSuites(l.suites, l.buildings), [l.suites, l.buildings]);
  const sharedKey = suitesKey(shared);
  const sharedRef = useRef(shared);
  sharedRef.current = shared;
  const logRef = useRef(ws.log);
  logRef.current = ws.log;
  const rowRef = useRef(row);
  rowRef.current = row;

  useEffect(() => {
    if (!supabase || !wsId) return setStatus('error');
    let live = true;
    void supabase
      .from('share_pages')
      .select('token, title, enabled, suites')
      .eq('workspace_id', wsId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!live) return;
        if (error) return setStatus(isMissingShareTable(error) ? 'missing' : 'error');
        setRow((data as Row | null) ?? null);
        setStatus('ready');
      });
    return () => {
      live = false;
    };
  }, [wsId]);

  const save = useCallback(
    async (patch: Partial<Row>, action?: string) => {
      if (!supabase || !wsId) return;
      setErr(null);
      const { data, error } = await supabase
        .from('share_pages')
        .upsert({ workspace_id: wsId, ...patch, updated_at: new Date().toISOString() }, { onConflict: 'workspace_id' })
        .select('token, title, enabled, suites')
        .single();
      if (error) {
        setErr(isMissingShareTable(error) ? 'Run the updated supabase/schema.sql in Supabase to turn on the share page.' : 'We couldn’t save the share page. Try again.');
        return;
      }
      setRow(data as Row);
      if (action) logRef.current('leasing', action, 'Share page', `${(data as Row).suites.length} published suites`);
    },
    [wsId],
  );

  // Keep the public copy in step with the Published switches, asking rents and features.
  useEffect(() => {
    const r = rowRef.current;
    // Wait for the portfolio to load, or an empty list would wipe the page.
    if (!r || !portfolioReady || suitesKey(r.suites) === sharedKey) return;
    const t = window.setTimeout(() => void save({ suites: sharedRef.current }), 800);
    return () => window.clearTimeout(t);
  }, [sharedKey, row, save, portfolioReady]);

  if (status === 'loading') return null;
  if (status === 'missing') return <Note tone="info">Share page: run the updated supabase/schema.sql in Supabase to turn it on.</Note>;
  if (status === 'error') return null;

  const link = row ? `${window.location.origin}/app/share/${row.token}` : '';
  return (
    <Card
      title="Share page"
      subtitle="A public, read-only page with your published suites and an inquiry form. Anyone with the link can see it; it never shows tenants or in-place rents. Inquiries land in the Leasing inbox."
      actions={row?.enabled ? <Badge tone="ok">Live</Badge> : <span className="text-[12px] text-slate-500">Off</span>}
    >
      {!row ? (
        <Button
          size="sm"
          variant="primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await save({ enabled: true, title: `${ws.workspace?.name ?? ''} · Availabilities`.slice(0, 120), suites: shared }, 'Turned on the share page');
            setBusy(false);
          }}
        >
          Create share page ({shared.length} published)
        </Button>
      ) : (
        <div className="space-y-3 text-[12.5px]">
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                className="accent-ink-700"
                checked={row.enabled}
                onChange={(e) => void save({ enabled: e.target.checked }, e.target.checked ? 'Turned on the share page' : 'Turned off the share page')}
              />
              Page is live
            </label>
            <label className="ml-auto flex min-w-[240px] flex-1 items-center gap-1.5">
              Title
              <input
                defaultValue={row.title}
                maxLength={120}
                onBlur={(e) => e.target.value !== row.title && void save({ title: e.target.value.slice(0, 120) })}
                className="h-7 flex-1 rounded-md px-2 ring-1 ring-slate-300"
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input readOnly value={link} aria-label="Share link" onFocus={(e) => e.target.select()} className="h-8 min-w-0 flex-1 rounded-md bg-slate-50 px-2 font-mono text-[11.5px] ring-1 ring-slate-200" />
            <Button
              size="sm"
              onClick={() => {
                void navigator.clipboard?.writeText(link).then(() => {
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1500);
                });
              }}
            >
              {copied ? 'Copied' : 'Copy link'}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => window.open(link, '_blank', 'noopener')} disabled={!row.enabled}>
              Open
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              title="Makes a new link. The old one stops working."
              onClick={async () => {
                if (!supabase || !wsId) return;
                setBusy(true);
                const { data, error } = await supabase.rpc('reset_share_token', { p_workspace: wsId });
                setBusy(false);
                if (error || typeof data !== 'string') return setErr('We couldn’t make a new link. Try again.');
                setRow((r) => (r ? { ...r, token: data } : r));
                ws.log('leasing', 'Replaced the share link', 'Share page', 'The old link stopped working');
              }}
            >
              New link
            </Button>
          </div>
          <p className="text-slate-500">
            Showing {row.suites.length} of {l.suites.length} suites (only those switched to Published). {row.enabled ? '' : 'The page is off: visitors see “not available”.'}
          </p>
        </div>
      )}
      {err && (
        <p role="alert" className="mt-2 text-[12.5px] text-rose-700">
          {err}
        </p>
      )}
    </Card>
  );
}
