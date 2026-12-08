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
  await db.exec(`grant usage on schema public to authenticated; grant select, insert, update, delete on all tables in schema public to authenticated;`);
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

  it('keeps the audit trail append-only', async () => {
    expect(await as(A, 'a@one.com', `delete from audit_events returning id`)).toEqual([]);
    // Another member can't rewrite your entry.
    expect(await as(C, 'c@one.com', `update audit_events set data = '{"x":1}' where id = 'e1' returning id`)).toEqual([]);
    // The author can fold a repeat edit into it while it's fresh.
    expect(await as(A, 'a@one.com', `update audit_events set data = '{"count":2}', at = now() where id = 'e1' returning id`)).toEqual([{ id: 'e1' }]);
    await expect(as(A, 'a@one.com', `update audit_events set user_id = $1 where id = 'e1'`, [C])).rejects.toThrow();
  });

  it('removes members, and they lose access', async () => {
    await as(A, 'a@one.com', `select public.remove_member($1, $2)`, [wsA, C]);
    expect(await as(C, 'c@one.com', 'select * from deals')).toEqual([]);
    await expect(as(A, 'a@one.com', `select public.remove_member($1, $2)`, [wsA, A])).rejects.toThrow(/at least one admin/);
  });
});
