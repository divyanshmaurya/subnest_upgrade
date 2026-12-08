-- SubNest workspace schema for Supabase (Postgres).
-- Run once in the Supabase SQL editor (Dashboard → SQL → New query → paste → Run).
-- Safe to re-run: every statement is idempotent.
--
-- Model: a firm is a workspace. People join a workspace as a member with a role
-- (Principal approves IC memos, Analyst underwrites) and an admin flag (admins manage
-- the team). Everything a firm creates (deals, memos, approvals, the audit trail) is
-- scoped to its workspace and protected by row-level security: a signed-in user can
-- only read or write rows of the workspace they belong to.


-- ── Tables ───────────────────────────────────────────────────────────────────

create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'Analyst' check (role in ('Principal', 'Analyst')),
  is_admin boolean not null default false,
  full_name text not null default '' check (char_length(full_name) <= 120),
  title text not null default '' check (char_length(title) <= 120),
  email text not null default '',
  joined_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
-- One workspace per person.
create unique index if not exists workspace_members_one_per_user on public.workspace_members (user_id);

create table if not exists public.workspace_invites (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and position('@' in email) > 1),
  role text not null default 'Analyst' check (role in ('Principal', 'Analyst')),
  invited_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (workspace_id, email)
);

create table if not exists public.deals (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  id text not null check (char_length(id) <= 200),
  data jsonb not null,
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, id)
);

-- Portfolio: the buildings a firm owns, with rent roll, debt, partners and cash flows in data.
create table if not exists public.assets (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  id text not null check (char_length(id) <= 200),
  data jsonb not null,
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, id)
);

-- The underwriting behind a pipeline deal: source text, reviewed extraction, financing
-- and returns assumptions, memo draft. Lets anyone on the team reopen it in Deal Desk.
create table if not exists public.deal_documents (
  workspace_id uuid not null,
  deal_id text not null,
  data jsonb not null,
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, deal_id),
  foreign key (workspace_id, deal_id) references public.deals (workspace_id, id) on delete cascade
);

create table if not exists public.approvals (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  deal_id text not null,
  data jsonb not null,
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, deal_id)
);

-- Append-only audit trail. The author may update their own newest entry for a minute
-- (repeated edits of one field fold into one line); nobody can delete entries.
create table if not exists public.audit_events (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  id text not null,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  at timestamptz not null default now(),
  data jsonb not null,
  primary key (workspace_id, id)
);
create index if not exists audit_events_ws_at on public.audit_events (workspace_id, at desc);

-- ── Helpers (security definer, so policies don't recurse) ───────────────────

create or replace function public.is_member(ws uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from workspace_members where workspace_id = ws and user_id = auth.uid());
$$;

create or replace function public.is_admin(ws uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from workspace_members where workspace_id = ws and user_id = auth.uid() and is_admin);
$$;

create or replace function public.member_role(ws uuid) returns text
language sql stable security definer set search_path = public as $$
  select role from workspace_members where workspace_id = ws and user_id = auth.uid();
$$;

-- ── Row-level security ───────────────────────────────────────────────────────

alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.workspace_invites enable row level security;
alter table public.deals enable row level security;
alter table public.assets enable row level security;
alter table public.deal_documents enable row level security;
alter table public.approvals enable row level security;
alter table public.audit_events enable row level security;

drop policy if exists ws_select on public.workspaces;
create policy ws_select on public.workspaces for select using (public.is_member(id));
drop policy if exists ws_update on public.workspaces;
create policy ws_update on public.workspaces for update using (public.is_admin(id)) with check (public.is_admin(id));

-- Members: read your team. Changes go through the functions below.
drop policy if exists members_select on public.workspace_members;
create policy members_select on public.workspace_members for select using (public.is_member(workspace_id));

drop policy if exists invites_select on public.workspace_invites;
create policy invites_select on public.workspace_invites for select using (public.is_member(workspace_id));
drop policy if exists invites_insert on public.workspace_invites;
create policy invites_insert on public.workspace_invites for insert with check (public.is_admin(workspace_id) and invited_by = auth.uid());
drop policy if exists invites_delete on public.workspace_invites;
create policy invites_delete on public.workspace_invites for delete using (public.is_admin(workspace_id));

drop policy if exists deals_select on public.deals;
create policy deals_select on public.deals for select using (public.is_member(workspace_id));
drop policy if exists deals_insert on public.deals;
create policy deals_insert on public.deals for insert with check (public.is_member(workspace_id));
drop policy if exists deals_update on public.deals;
create policy deals_update on public.deals for update using (public.is_member(workspace_id)) with check (public.is_member(workspace_id));
drop policy if exists deals_delete on public.deals;
create policy deals_delete on public.deals for delete using (public.is_admin(workspace_id));

drop policy if exists assets_select on public.assets;
create policy assets_select on public.assets for select using (public.is_member(workspace_id));
drop policy if exists assets_insert on public.assets;
create policy assets_insert on public.assets for insert with check (public.is_member(workspace_id));
drop policy if exists assets_update on public.assets;
create policy assets_update on public.assets for update using (public.is_member(workspace_id)) with check (public.is_member(workspace_id));
drop policy if exists assets_delete on public.assets;
create policy assets_delete on public.assets for delete using (public.is_admin(workspace_id));

drop policy if exists docs_select on public.deal_documents;
create policy docs_select on public.deal_documents for select using (public.is_member(workspace_id));
drop policy if exists docs_insert on public.deal_documents;
create policy docs_insert on public.deal_documents for insert with check (public.is_member(workspace_id));
drop policy if exists docs_update on public.deal_documents;
create policy docs_update on public.deal_documents for update using (public.is_member(workspace_id)) with check (public.is_member(workspace_id));

-- Only a Principal can record an IC decision (approved / changes requested).
drop policy if exists approvals_select on public.approvals;
create policy approvals_select on public.approvals for select using (public.is_member(workspace_id));
drop policy if exists approvals_insert on public.approvals;
create policy approvals_insert on public.approvals for insert with check (
  public.is_member(workspace_id)
  and (data->>'status' not in ('approved', 'changes') or public.member_role(workspace_id) = 'Principal')
);
drop policy if exists approvals_update on public.approvals;
create policy approvals_update on public.approvals for update using (public.is_member(workspace_id)) with check (
  public.is_member(workspace_id)
  and (data->>'status' not in ('approved', 'changes') or public.member_role(workspace_id) = 'Principal')
);

drop policy if exists audit_select on public.audit_events;
create policy audit_select on public.audit_events for select using (public.is_member(workspace_id));
drop policy if exists audit_insert on public.audit_events;
create policy audit_insert on public.audit_events for insert with check (public.is_member(workspace_id) and user_id = auth.uid());
drop policy if exists audit_update on public.audit_events;
create policy audit_update on public.audit_events for update
  using (user_id = auth.uid() and at > now() - interval '1 minute')
  with check (user_id = auth.uid() and public.is_member(workspace_id));

-- Audit entries keep their author and workspace; the time can only move forward.
create or replace function public.audit_guard() returns trigger
language plpgsql as $$
begin
  if new.user_id <> old.user_id or new.workspace_id <> old.workspace_id or new.id <> old.id or new.at < old.at then
    raise exception 'audit entries are append-only';
  end if;
  return new;
end $$;
drop trigger if exists audit_guard on public.audit_events;
create trigger audit_guard before update on public.audit_events for each row execute function public.audit_guard();

-- ── Functions the app calls ──────────────────────────────────────────────────

-- First sign-in: create the firm's workspace with the caller as admin Principal.
create or replace function public.create_workspace(p_name text, p_full_name text, p_title text)
returns uuid language plpgsql security definer set search_path = public as $$
declare ws uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if exists (select 1 from workspace_members where user_id = auth.uid()) then
    raise exception 'already in a workspace';
  end if;
  insert into workspaces (name, created_by) values (btrim(p_name), auth.uid()) returning id into ws;
  insert into workspace_members (workspace_id, user_id, role, is_admin, full_name, title, email)
  values (ws, auth.uid(), 'Principal', true, left(btrim(coalesce(p_full_name, '')), 120), left(btrim(coalesce(p_title, '')), 120),
          lower(coalesce(auth.jwt()->>'email', '')));
  return ws;
end $$;

-- Join the workspace that invited the caller's (verified) email, if any.
create or replace function public.accept_invite(p_full_name text default '', p_title text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare inv workspace_invites; mail text := lower(coalesce(auth.jwt()->>'email', ''));
begin
  if auth.uid() is null or mail = '' then return null; end if;
  if exists (select 1 from workspace_members where user_id = auth.uid()) then return null; end if;
  select * into inv from workspace_invites where email = mail order by created_at limit 1;
  if not found then return null; end if;
  insert into workspace_members (workspace_id, user_id, role, is_admin, full_name, title, email)
  values (inv.workspace_id, auth.uid(), inv.role, false, left(btrim(coalesce(p_full_name, '')), 120), left(btrim(coalesce(p_title, '')), 120), mail);
  delete from workspace_invites where email = mail;
  return inv.workspace_id;
end $$;

create or replace function public.update_my_profile(p_full_name text, p_title text)
returns void language sql security definer set search_path = public as $$
  update workspace_members set full_name = left(btrim(p_full_name), 120), title = left(btrim(p_title), 120)
  where user_id = auth.uid();
$$;

-- Admins change a teammate's role or admin flag. The last admin can't be demoted.
create or replace function public.set_member(p_workspace uuid, p_user uuid, p_role text, p_admin boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin(p_workspace) then raise exception 'only admins can change roles'; end if;
  if p_role not in ('Principal', 'Analyst') then raise exception 'bad role'; end if;
  if not p_admin and (select count(*) from workspace_members where workspace_id = p_workspace and is_admin and user_id <> p_user) = 0 then
    raise exception 'a workspace needs at least one admin';
  end if;
  update workspace_members set role = p_role, is_admin = p_admin where workspace_id = p_workspace and user_id = p_user;
end $$;

-- Admins remove a teammate; anyone can leave. The last admin can't leave.
create or replace function public.remove_member(p_workspace uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_admin(p_workspace) or p_user = auth.uid()) then raise exception 'not allowed'; end if;
  if (select is_admin from workspace_members where workspace_id = p_workspace and user_id = p_user)
     and (select count(*) from workspace_members where workspace_id = p_workspace and is_admin) <= 1 then
    raise exception 'a workspace needs at least one admin';
  end if;
  delete from workspace_members where workspace_id = p_workspace and user_id = p_user;
end $$;

revoke all on function public.create_workspace(text, text, text) from public, anon;
revoke all on function public.accept_invite(text, text) from public, anon;
revoke all on function public.update_my_profile(text, text) from public, anon;
revoke all on function public.set_member(uuid, uuid, text, boolean) from public, anon;
revoke all on function public.remove_member(uuid, uuid) from public, anon;
grant execute on function public.create_workspace(text, text, text) to authenticated;
grant execute on function public.accept_invite(text, text) to authenticated;
grant execute on function public.update_my_profile(text, text) to authenticated;
grant execute on function public.set_member(uuid, uuid, text, boolean) to authenticated;
grant execute on function public.remove_member(uuid, uuid) to authenticated;
