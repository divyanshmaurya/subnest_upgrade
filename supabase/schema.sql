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


-- ── Public share page ────────────────────────────────────────────────────────
-- One read-only page per workspace listing its published suites, at /app/share/<token>.
-- Nobody outside the workspace reads these tables: the page is served by get_share_page()
-- and inquiries arrive through submit_share_inquiry(), both by an unguessable token.

create table if not exists public.share_pages (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  token text not null unique default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
    check (token ~ '^[0-9a-f]{64}$'),
  title text not null default '' check (char_length(title) <= 120),
  enabled boolean not null default false,
  -- The published suites, written by the app whenever they change. Only whitelisted fields are served.
  suites jsonb not null default '[]'::jsonb check (jsonb_typeof(suites) = 'array' and jsonb_array_length(suites) <= 300),
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now()
);

create table if not exists public.share_inquiries (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  created_at timestamptz not null default now(),
  name text not null check (char_length(name) between 1 and 120),
  company text not null default '' check (char_length(company) <= 120),
  email text not null check (char_length(email) <= 200),
  size text not null default '' check (char_length(size) <= 60),
  timing text not null default '' check (char_length(timing) <= 60),
  suite text not null default '' check (char_length(suite) <= 120),
  message text not null default '' check (char_length(message) <= 2000)
);
create index if not exists share_inquiries_ws_time on public.share_inquiries (workspace_id, created_at desc);

alter table public.share_pages enable row level security;
alter table public.share_inquiries enable row level security;

drop policy if exists share_select on public.share_pages;
create policy share_select on public.share_pages for select using (public.is_member(workspace_id));
drop policy if exists share_insert on public.share_pages;
create policy share_insert on public.share_pages for insert with check (public.is_member(workspace_id));
drop policy if exists share_update on public.share_pages;
create policy share_update on public.share_pages for update using (public.is_member(workspace_id)) with check (public.is_member(workspace_id));
drop policy if exists share_delete on public.share_pages;
create policy share_delete on public.share_pages for delete using (public.is_admin(workspace_id));

-- Members read and clear inquiries. Nobody inserts directly: only submit_share_inquiry() does.
drop policy if exists share_inq_select on public.share_inquiries;
create policy share_inq_select on public.share_inquiries for select using (public.is_member(workspace_id));
drop policy if exists share_inq_delete on public.share_inquiries;
create policy share_inq_delete on public.share_inquiries for delete using (public.is_member(workspace_id));

revoke all on public.share_pages from anon;
revoke all on public.share_inquiries from anon;
revoke insert, update on public.share_inquiries from authenticated;

-- Members make a fresh link; the old one stops working at once.
create or replace function public.reset_share_token(p_workspace uuid)
returns text language plpgsql security definer set search_path = public as $$
declare t text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  if not public.is_member(p_workspace) then raise exception 'not allowed'; end if;
  update share_pages set token = t, updated_at = now() where workspace_id = p_workspace;
  return t;
end $$;

-- The public read: title and published suites (whitelisted fields only), or null.
create or replace function public.get_share_page(p_token text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'title', case when sp.title <> '' then sp.title else w.name end,
    'updatedAt', sp.updated_at,
    'suites', coalesce((
      select jsonb_agg(jsonb_build_object(
        'building', left(coalesce(s->>'building', ''), 120),
        'address', left(coalesce(s->>'address', ''), 160),
        'submarket', left(coalesce(s->>'submarket', ''), 60),
        'suite', left(coalesce(s->>'suite', ''), 60),
        'floor', left(coalesce(s->>'floor', ''), 20),
        'sf', case when jsonb_typeof(s->'sf') = 'number' then s->'sf' else null end,
        'available', left(coalesce(s->>'available', ''), 10),
        'askingRent', case when jsonb_typeof(s->'askingRent') = 'number' then s->'askingRent' else null end,
        'features', left(coalesce(s->>'features', ''), 160)))
      from jsonb_array_elements(sp.suites) s), '[]'::jsonb))
  from share_pages sp join workspaces w on w.id = sp.workspace_id
  where p_token ~ '^[0-9a-f]{64}$' and sp.token = p_token and sp.enabled;
$$;

-- The public write: validates, drops bot submissions (honeypot), caps 50 a page a day.
create or replace function public.submit_share_inquiry(
  p_token text, p_name text, p_company text, p_email text, p_size text, p_timing text,
  p_suite text, p_message text, p_website text default '')
returns boolean language plpgsql security definer set search_path = public as $$
declare ws uuid; n text := btrim(coalesce(p_name, '')); e text := lower(btrim(coalesce(p_email, '')));
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then raise exception 'page not found'; end if;
  select workspace_id into ws from share_pages where token = p_token and enabled;
  if ws is null then raise exception 'page not found'; end if;
  if coalesce(p_website, '') <> '' then return true; end if; -- a bot filled the hidden field
  if char_length(n) not between 1 and 120 then raise exception 'name is required (up to 120 characters)'; end if;
  if char_length(e) > 200 or e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'a valid email is required'; end if;
  if char_length(coalesce(p_company, '')) > 120 or char_length(coalesce(p_size, '')) > 60 or char_length(coalesce(p_timing, '')) > 60
     or char_length(coalesce(p_suite, '')) > 120 or char_length(coalesce(p_message, '')) > 2000 then
    raise exception 'a field is too long';
  end if;
  if (select count(*) from share_inquiries where workspace_id = ws and created_at > now() - interval '1 day') >= 50 then
    raise exception 'this page has reached its daily limit; please try again tomorrow';
  end if;
  insert into share_inquiries (workspace_id, name, company, email, size, timing, suite, message)
  values (ws, n, btrim(coalesce(p_company, '')), e, btrim(coalesce(p_size, '')), btrim(coalesce(p_timing, '')),
          btrim(coalesce(p_suite, '')), btrim(coalesce(p_message, '')));
  return true;
end $$;

revoke all on function public.reset_share_token(uuid) from public, anon;
revoke all on function public.get_share_page(text) from public;
revoke all on function public.submit_share_inquiry(text, text, text, text, text, text, text, text, text) from public;
grant execute on function public.reset_share_token(uuid) to authenticated;
grant execute on function public.get_share_page(text) to anon, authenticated;
grant execute on function public.submit_share_inquiry(text, text, text, text, text, text, text, text, text) to anon, authenticated;


-- ── Private workspace items ──────────────────────────────────────────────────
-- Small private records the firm keeps beside the public record, one JSON document each:
--   setup:      the firm's own income and expenses for a building and year (feed the income appraisal)
--   owner_link: a user's decision that two companies are the same owner, or that one stands alone
-- Members read and write; admins delete. Every change is also written to the audit trail.

create table if not exists public.workspace_items (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null check (kind in ('setup', 'owner_link')),
  id text not null check (char_length(id) <= 200),
  data jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 20000),
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, kind, id)
);

alter table public.workspace_items enable row level security;

drop policy if exists items_select on public.workspace_items;
create policy items_select on public.workspace_items for select using (public.is_member(workspace_id));
drop policy if exists items_insert on public.workspace_items;
create policy items_insert on public.workspace_items for insert with check (public.is_member(workspace_id));
drop policy if exists items_update on public.workspace_items;
create policy items_update on public.workspace_items for update using (public.is_member(workspace_id)) with check (public.is_member(workspace_id));
drop policy if exists items_delete on public.workspace_items;
create policy items_delete on public.workspace_items for delete using (public.is_admin(workspace_id));

revoke all on public.workspace_items from anon;
