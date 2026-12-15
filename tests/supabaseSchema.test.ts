// Runs supabase/schema.sql in an embedded Postgres with a stand-in for Supabase's auth
// schema, then checks the access rules as real signed-in users would hit them.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';

const A = '00000000-0000-0000-0000-00000000000a';
const B = '00000000-0000-0000-0000-00000000000b';
const C = '00000000-0000-0000-0000-00000000000c';
let db: PGlite;

/** Run SQL as a signed-in user (role authenticated, with JWT claims). */
async function as<T = Record<string, unknown>>(uid: string, email: string, sql: string, params: unknown[] = []): Promise<T[]> {
  await db.exec(`reset role; select set_config('request.jwt.claims', '${JSON.stringify({ sub: uid, email })}', false); set role authenticated;`);
  try {
    return (await db.query<T>(sql, params)).rows;
  } finally {
    await db.exec('reset role;');
  }
}

/** Run SQL as a visitor who is not signed in (role anon, no claims). */
async function anon<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  await db.exec(`reset role; select set_config('request.jwt.claims', '', false); set role anon;`);
  try {
    return (await db.query<T>(sql, params)).rows;
  } finally {
    await db.exec('reset role;');
  }
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon nologin; create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claims', true)::json->>'sub','')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true),''),'{}')::jsonb $$;
    grant usage on schema auth to authenticated, anon;
    grant execute on all functions in schema auth to authenticated, anon;
    insert into auth.users values ('${A}','a@one.com'),('${B}','b@two.com'),('${C}','c@one.com');
  `);
  await db.exec(readFileSync('supabase/schema.sql', 'utf8'));
  // Supabase grants table access to authenticated by default; RLS does the filtering.
  // Supabase grants table access to anon and authenticated by default; RLS and the revokes do the filtering.
  await db.exec(`grant usage on schema public to authenticated, anon; grant select, insert, update, delete on all tables in schema public to authenticated, anon;`);
  await db.exec(readFileSync('supabase/schema.sql', 'utf8')); // re-runnable
}, 30_000);

describe('supabase schema and row-level security', () => {
  let wsA = '';
  let wsB = '';

  it('creates a workspace per firm with the founder as admin Principal', async () => {
    wsA = (await as<{ ws: string }>(A, 'a@one.com', `select public.create_workspace('One Capital','Ann A','MD') as ws`))[0].ws;
    wsB = (await as<{ ws: string }>(B, 'b@two.com', `select public.create_workspace('Two Partners','Bo B','') as ws`))[0].ws;
    const m = await as(A, 'a@one.com', 'select role, is_admin, email from workspace_members');
    expect(m).toEqual([{ role: 'Principal', is_admin: true, email: 'a@one.com' }]);
    await expect(as(A, 'a@one.com', `select public.create_workspace('Again','Ann','')`)).rejects.toThrow(/already in a workspace/);
  });

  it('keeps each firm’s deals, approvals and audit trail private', async () => {
    await as(A, 'a@one.com', `insert into deals (workspace_id, id, data) values ($1, 'deal-x', '{"name":"X"}')`, [wsA]);
    await as(A, 'a@one.com', `insert into audit_events (workspace_id, id, data) values ($1, 'e1', '{}')`, [wsA]);
    expect(await as(B, 'b@two.com', 'select * from deals')).toEqual([]);
    expect(await as(B, 'b@two.com', 'select * from audit_events')).toEqual([]);
    expect(await as(B, 'b@two.com', 'select id from workspaces')).toEqual([{ id: wsB }]);
    await expect(as(B, 'b@two.com', `insert into deals (workspace_id, id, data) values ($1, 'evil', '{}')`, [wsA])).rejects.toThrow(/row-level security/);
    const upd = await as(B, 'b@two.com', `update deals set data = '{}' where workspace_id = $1 returning id`, [wsA]);
    expect(upd).toEqual([]);
  });

  it('lets an invited email join, with the invited role', async () => {
    await as(A, 'a@one.com', `insert into workspace_invites (workspace_id, email, role, invited_by) values ($1, 'c@one.com', 'Analyst', $2)`, [wsA, A]);
    // Someone with a different email can't claim it.
    expect((await as<{ j: string | null }>(B, 'b@two.com', `select public.accept_invite('','') as j`))[0].j).toBeNull();
    expect((await as<{ j: string }>(C, 'c@one.com', `select public.accept_invite('Cy C','Analyst') as j`))[0].j).toBe(wsA);
    expect(await as(C, 'c@one.com', 'select id from deals')).toEqual([{ id: 'deal-x' }]);
    expect(await as(A, 'a@one.com', 'select * from workspace_invites')).toEqual([]);
  });

  it('only Principals record IC decisions; only admins manage the team', async () => {
    await as(C, 'c@one.com', `insert into approvals (workspace_id, deal_id, data) values ($1, 'deal-x', '{"status":"submitted"}')`, [wsA]);
    await expect(as(C, 'c@one.com', `update approvals set data = '{"status":"approved"}' where deal_id = 'deal-x'`)).rejects.toThrow(/row-level security/);
    await as(A, 'a@one.com', `update approvals set data = '{"status":"approved"}' where deal_id = 'deal-x'`);
    await expect(as(C, 'c@one.com', `select public.set_member($1, $2, 'Principal', true)`, [wsA, C])).rejects.toThrow(/only admins/);
    await expect(as(C, 'c@one.com', `insert into workspace_invites (workspace_id, email, invited_by) values ($1, 'z@z.com', $2)`, [wsA, C])).rejects.toThrow(/row-level security/);
    await expect(as(A, 'a@one.com', `select public.set_member($1, $2, 'Principal', false)`, [wsA, A])).rejects.toThrow(/at least one admin/);
    await as(A, 'a@one.com', `select public.set_member($1, $2, 'Principal', false)`, [wsA, C]);
    expect((await as<{ role: string }>(C, 'c@one.com', `select role from workspace_members where user_id = $1`, [C]))[0].role).toBe('Principal');
  });

  it('keeps each firm’s portfolio private; members write, admins delete', async () => {
    await as(A, 'a@one.com', `insert into assets (workspace_id, id, data) values ($1, 'asset-1', '{"name":"One"}')`, [wsA]);
    expect(await as(B, 'b@two.com', 'select * from assets')).toEqual([]);
    await expect(as(B, 'b@two.com', `insert into assets (workspace_id, id, data) values ($1, 'evil', '{}')`, [wsA])).rejects.toThrow(/row-level security/);
    expect(await as(B, 'b@two.com', `update assets set data = '{}' where workspace_id = $1 returning id`, [wsA])).toEqual([]);
    // A non-admin member can edit but not delete.
    expect(await as(C, 'c@one.com', `update assets set data = '{"name":"One A"}' where id = 'asset-1' returning id`)).toEqual([{ id: 'asset-1' }]);
    expect(await as(C, 'c@one.com', `delete from assets where id = 'asset-1' returning id`)).toEqual([]);
    expect(await as(A, 'a@one.com', `select data->>'name' as n from assets`)).toEqual([{ n: 'One A' }]);
  });

  it('keeps each firm’s setups and owner links private; members write, admins delete', async () => {
    await as(A, 'a@one.com', `insert into workspace_items (workspace_id, kind, id, data) values ($1, 'setup', '1000000001-2025', '{"revenue":1}')`, [wsA]);
    expect(await as(B, 'b@two.com', 'select * from workspace_items')).toEqual([]);
    await expect(as(B, 'b@two.com', `insert into workspace_items (workspace_id, kind, id, data) values ($1, 'setup', 'evil', '{}')`, [wsA])).rejects.toThrow(/row-level security/);
    await expect(as(A, 'a@one.com', `insert into workspace_items (workspace_id, kind, id, data) values ($1, 'other', 'x', '{}')`, [wsA])).rejects.toThrow(/check/);
    await expect(as(A, 'a@one.com', `insert into workspace_items (workspace_id, kind, id, data) values ($1, 'setup', 'x', '[]')`, [wsA])).rejects.toThrow(/check/);
    expect(await as(C, 'c@one.com', `update workspace_items set data = '{"revenue":2}' where id = '1000000001-2025' returning id`)).toEqual([{ id: '1000000001-2025' }]);
    expect(await as(C, 'c@one.com', `delete from workspace_items returning id`)).toEqual([]);
    await expect(anon('select * from workspace_items')).rejects.toThrow(/permission denied/);
    expect(await as(A, 'a@one.com', `delete from workspace_items returning id`)).toEqual([{ id: '1000000001-2025' }]);
  });

  it('keeps the audit trail append-only', async () => {
    expect(await as(A, 'a@one.com', `delete from audit_events returning id`)).toEqual([]);
    // Another member can't rewrite your entry.
    expect(await as(C, 'c@one.com', `update audit_events set data = '{"x":1}' where id = 'e1' returning id`)).toEqual([]);
    // The author can fold a repeat edit into it while it's fresh.
    expect(await as(A, 'a@one.com', `update audit_events set data = '{"count":2}', at = now() where id = 'e1' returning id`)).toEqual([{ id: 'e1' }]);
    await expect(as(A, 'a@one.com', `update audit_events set user_id = $1 where id = 'e1'`, [C])).rejects.toThrow();
  });

  it('serves the share page by token only, with whitelisted fields, to anonymous visitors', async () => {
    await as(A, 'a@one.com', `insert into share_pages (workspace_id, title, enabled, suites) values ($1, 'One · Availabilities', false, $2)`, [
      wsA,
      JSON.stringify([{ building: '1 Main St', address: '1 Main St, New York', suite: '1200', floor: '12', sf: 5200, available: '2027-03-01', askingRent: 78, features: 'Corner', tenant: 'Secret Tenant LLC', rent: 61 }]),
    ]);
    const token = (await as<{ token: string }>(A, 'a@one.com', 'select token from share_pages'))[0].token;
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    // Disabled: nothing.
    expect((await anon<{ p: unknown }>('select public.get_share_page($1) as p', [token]))[0].p).toBeNull();
    await as(A, 'a@one.com', 'update share_pages set enabled = true');
    const page = (await anon<{ p: { title: string; suites: Record<string, unknown>[] } }>('select public.get_share_page($1) as p', [token]))[0].p;
    expect(page.title).toBe('One · Availabilities');
    expect(page.suites).toHaveLength(1);
    expect(page.suites[0]).toMatchObject({ suite: '1200', sf: 5200, askingRent: 78 });
    expect(JSON.stringify(page)).not.toMatch(/Secret Tenant|"rent"/);
    // Wrong or malformed tokens: nothing.
    expect((await anon<{ p: unknown }>('select public.get_share_page($1) as p', ['0'.repeat(64)]))[0].p).toBeNull();
    expect((await anon<{ p: unknown }>(`select public.get_share_page($1) as p`, ["' or 1=1 --"]))[0].p).toBeNull();
    // Anonymous visitors can't read or write the tables directly, or reset links.
    await expect(anon('select * from share_pages')).rejects.toThrow(/permission denied/);
    await expect(anon('select * from share_inquiries')).rejects.toThrow(/permission denied/);
    await expect(anon('select * from deals')).rejects.toThrow();
    await expect(anon(`select public.reset_share_token($1)`, [wsA])).rejects.toThrow(/permission denied/);
    // Other firms can't see or change it.
    expect(await as(B, 'b@two.com', 'select * from share_pages')).toEqual([]);
    expect(await as(B, 'b@two.com', `update share_pages set enabled = false where workspace_id = $1 returning token`, [wsA])).toEqual([]);
  });

  it('takes inquiries through the function only: validated, honeypot, daily cap, members-only reading', async () => {
    const token = (await as<{ token: string }>(A, 'a@one.com', 'select token from share_pages'))[0].token;
    const submit = (over: Partial<Record<string, string>> = {}) => {
      const f = { name: 'Pat Q', company: 'Acme', email: 'pat@acme.test', size: '5,000 SF', timing: 'Q2 2027', suite: '1200', message: 'Tour please', website: '', ...over };
      return anon(`select public.submit_share_inquiry($1,$2,$3,$4,$5,$6,$7,$8,$9) as ok`, [token, f.name, f.company, f.email, f.size, f.timing, f.suite, f.message, f.website]);
    };
    expect(await submit()).toEqual([{ ok: true }]);
    await expect(submit({ email: 'not-an-email' })).rejects.toThrow(/valid email/);
    await expect(submit({ name: '  ' })).rejects.toThrow(/name is required/);
    await expect(submit({ message: 'x'.repeat(2001) })).rejects.toThrow(/too long/);
    await expect(anon(`select public.submit_share_inquiry($1,'a','','a@b.co','','','','')`, ['f'.repeat(64)])).rejects.toThrow(/page not found/);
    // A bot that fills the hidden field gets a success and nothing is stored.
    expect(await submit({ website: 'http://spam.test' })).toEqual([{ ok: true }]);
    // Direct inserts are refused, for visitors and members alike.
    await expect(anon(`insert into share_inquiries (workspace_id, name, email) values ($1, 'x', 'x@y.z')`, [wsA])).rejects.toThrow(/permission denied/);
    await expect(as(B, 'b@two.com', `insert into share_inquiries (workspace_id, name, email) values ($1, 'x', 'x@y.z')`, [wsA])).rejects.toThrow(/permission denied/);
    const rows = await as<{ name: string; email: string }>(A, 'a@one.com', 'select name, email from share_inquiries');
    expect(rows).toEqual([{ name: 'Pat Q', email: 'pat@acme.test' }]);
    expect(await as(B, 'b@two.com', 'select * from share_inquiries')).toEqual([]);
    // Cap: 50 a page a day.
    for (let i = 0; i < 49; i++) await submit();
    await expect(submit()).rejects.toThrow(/daily limit/);
    // A new link retires the old one.
    const fresh = (await as<{ t: string }>(A, 'a@one.com', `select public.reset_share_token($1) as t`, [wsA]))[0].t;
    expect(fresh).not.toBe(token);
    expect((await anon<{ p: unknown }>('select public.get_share_page($1) as p', [token]))[0].p).toBeNull();
    expect((await anon<{ p: { title: string } }>('select public.get_share_page($1) as p', [fresh]))[0].p.title).toBe('One · Availabilities');
    await expect(as(B, 'b@two.com', `select public.reset_share_token($1)`, [wsA])).rejects.toThrow(/not allowed/);
  });

  it('removes members, and they lose access', async () => {
    await as(A, 'a@one.com', `select public.remove_member($1, $2)`, [wsA, C]);
    expect(await as(C, 'c@one.com', 'select * from deals')).toEqual([]);
    await expect(as(A, 'a@one.com', `select public.remove_member($1, $2)`, [wsA, A])).rejects.toThrow(/at least one admin/);
  });
});
