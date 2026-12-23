-- Alvéa — Supabase schema.
--
-- Paste this whole file into Supabase → SQL Editor → Run. It can be run again
-- safely: it only creates what is missing and replaces the policies.
--
-- Mirrors the local SQLite schema (apps/web/src/data/schema.ts): same tables,
-- same column names, text ids made on the client. JSON columns stay text, so a
-- row goes up and comes back byte for byte.
--
-- Who sees what: everything belongs to an alvéole (space). You see an alvéole
-- if you are in its space_members. Home views (space_id null) belong to their
-- owner_id. Built-in types (space_id null) are shared by everyone.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.spaces (
  id text primary key,
  kind text,
  name text,
  icon text,
  parent_id text,
  created_by uuid default auth.uid(),
  created_at text,
  updated_at text
);

create table if not exists public.space_members (
  id text primary key,
  space_id text not null,
  user_id uuid not null,
  role text
);
create index if not exists space_members_space on public.space_members (space_id);
create index if not exists space_members_user on public.space_members (user_id);

create table if not exists public.object_types (
  id text primary key,
  key text,
  name text,
  plural_name text,
  icon text,
  space_id text,
  properties text,
  renderer text
);

create table if not exists public.objects (
  id text primary key,
  space_id text not null,
  type_id text,
  title text,
  properties text,
  content text,
  created_at text,
  updated_at text,
  deleted_at text
);
create index if not exists objects_space on public.objects (space_id);

create table if not exists public.relation_types (
  id text primary key,
  key text,
  label text,
  inverse_label text
);

-- space_id: the alvéole of the "from" object. A link from your personal space
-- to a group project stays yours.
create table if not exists public.relations (
  id text primary key,
  space_id text,
  from_id text,
  to_id text,
  type_id text,
  created_at text
);
create index if not exists relations_space on public.relations (space_id);

create table if not exists public.views (
  id text primary key,
  space_id text,
  owner_id uuid,
  name text,
  renderer text,
  query text,
  config text,
  position integer
);
create index if not exists views_space on public.views (space_id);
create index if not exists views_owner on public.views (owner_id);

-- space_id / owner_id: copied from the view, so access and sync need no join.
create table if not exists public.view_items (
  id text primary key,
  view_id text,
  space_id text,
  owner_id uuid,
  object_id text,
  layout text
);
create index if not exists view_items_space on public.view_items (space_id);
create index if not exists view_items_owner on public.view_items (owner_id);

create table if not exists public.activity (
  id text primary key,
  space_id text,
  object_id text,
  user_id uuid,
  action text,
  diff text,
  at text
);
create index if not exists activity_space on public.activity (space_id);

-- People: a display name per account, seen by whoever shares an alvéole with them.
create table if not exists public.profiles (
  id uuid primary key,
  name text,
  updated_at text
);

-- An invitation to an alvéole: its id is the secret code shared as a link.
-- Valid until deleted ("Révoquer").
create table if not exists public.space_invites (
  id text primary key,
  space_id text not null,
  role text,
  created_by uuid,
  created_at text
);
create index if not exists space_invites_space on public.space_invites (space_id);

-- One membership per person and alvéole.
create unique index if not exists space_members_unique on public.space_members (space_id, user_id);

-- ---------------------------------------------------------------------------
-- Access helpers (security definer: they read space_members without RLS,
-- which avoids policies that query their own table).
-- ---------------------------------------------------------------------------

create or replace function public.is_member(space text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from space_members where space_id = space and user_id = auth.uid());
$$;

-- Owners, and the creator of an alvéole (before their own membership row lands).
create or replace function public.can_manage(space text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from space_members where space_id = space and user_id = auth.uid() and role = 'owner')
      or exists (select 1 from spaces where id = space and created_by = auth.uid());
$$;

-- Any member may rename an alvéole, not become the one who made it: that is who
-- may delete it and choose its members.
create or replace function public.keep_creator()
returns trigger
language plpgsql set search_path = public
as $$
begin
  new.created_by := old.created_by;
  return new;
end $$;
drop trigger if exists spaces_keep_creator on public.spaces;
create trigger spaces_keep_creator before update on public.spaces
  for each row execute function public.keep_creator();

create or replace function public.shares_space(other uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from space_members a join space_members b on a.space_id = b.space_id
    where a.user_id = auth.uid() and b.user_id = other
  );
$$;

-- Joining with a code: the only way into an alvéole you were not added to.
-- Returns the alvéole's id; fails with "invite_not_found" for an unknown or revoked code.
create or replace function public.accept_invite(invite text)
returns text
language plpgsql volatile security definer set search_path = public
as $$
declare
  target text;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  select space_id into target from space_invites where id = invite;
  if target is null then
    raise exception 'invite_not_found';
  end if;
  insert into space_members (id, space_id, user_id, role)
  values (gen_random_uuid()::text, target, auth.uid(), coalesce((select role from space_invites where id = invite), 'member'))
  on conflict (space_id, user_id) do nothing;
  return target;
end;
$$;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

alter table public.spaces enable row level security;
alter table public.space_members enable row level security;
alter table public.object_types enable row level security;
alter table public.objects enable row level security;
alter table public.relation_types enable row level security;
alter table public.relations enable row level security;
alter table public.views enable row level security;
alter table public.view_items enable row level security;
alter table public.activity enable row level security;
alter table public.profiles enable row level security;
alter table public.space_invites enable row level security;

drop policy if exists "profiles read" on public.profiles;
drop policy if exists "profiles own" on public.profiles;
create policy "profiles read" on public.profiles for select to authenticated
  using (id = auth.uid() or shares_space(id));
create policy "profiles own" on public.profiles for all to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "invites read" on public.space_invites;
drop policy if exists "invites manage" on public.space_invites;
create policy "invites read" on public.space_invites for select to authenticated
  using (is_member(space_id));
create policy "invites manage" on public.space_invites for all to authenticated
  using (can_manage(space_id)) with check (can_manage(space_id));

drop policy if exists "spaces read" on public.spaces;
drop policy if exists "spaces create" on public.spaces;
drop policy if exists "spaces edit" on public.spaces;
drop policy if exists "spaces delete" on public.spaces;
create policy "spaces read" on public.spaces for select to authenticated
  using (is_member(id) or created_by = auth.uid());
create policy "spaces create" on public.spaces for insert to authenticated
  with check (created_by = auth.uid());
create policy "spaces edit" on public.spaces for update to authenticated
  using (is_member(id) or created_by = auth.uid()) with check (is_member(id) or created_by = auth.uid());
create policy "spaces delete" on public.spaces for delete to authenticated
  using (can_manage(id));

drop policy if exists "members read" on public.space_members;
drop policy if exists "members add" on public.space_members;
drop policy if exists "members edit" on public.space_members;
drop policy if exists "members remove" on public.space_members;
create policy "members read" on public.space_members for select to authenticated
  using (is_member(space_id) or can_manage(space_id));
create policy "members add" on public.space_members for insert to authenticated
  with check (can_manage(space_id));
create policy "members edit" on public.space_members for update to authenticated
  using (can_manage(space_id)) with check (can_manage(space_id));
create policy "members remove" on public.space_members for delete to authenticated
  using (can_manage(space_id) or user_id = auth.uid());

drop policy if exists "types read" on public.object_types;
drop policy if exists "types write" on public.object_types;
create policy "types read" on public.object_types for select to authenticated
  using (space_id is null or is_member(space_id));
-- Built-in types are the same for everyone: each version of the app writes its own, nobody deletes them.
drop policy if exists "types edit" on public.object_types;
drop policy if exists "types delete" on public.object_types;
create policy "types write" on public.object_types for insert to authenticated
  with check (space_id is null or is_member(space_id));
create policy "types edit" on public.object_types for update to authenticated
  using (space_id is null or is_member(space_id)) with check (space_id is null or is_member(space_id));
create policy "types delete" on public.object_types for delete to authenticated
  using (is_member(space_id));

drop policy if exists "objects access" on public.objects;
create policy "objects access" on public.objects for all to authenticated
  using (is_member(space_id)) with check (is_member(space_id));

drop policy if exists "relation types read" on public.relation_types;
drop policy if exists "relation types write" on public.relation_types;
create policy "relation types read" on public.relation_types for select to authenticated using (true);
drop policy if exists "relation types edit" on public.relation_types;
create policy "relation types write" on public.relation_types for insert to authenticated with check (true);
create policy "relation types edit" on public.relation_types for update to authenticated using (true) with check (true);

drop policy if exists "relations access" on public.relations;
create policy "relations access" on public.relations for all to authenticated
  using (is_member(space_id)) with check (is_member(space_id));

drop policy if exists "views access" on public.views;
create policy "views access" on public.views for all to authenticated
  using (owner_id = auth.uid() or is_member(space_id))
  with check (owner_id = auth.uid() or is_member(space_id));

drop policy if exists "view items access" on public.view_items;
create policy "view items access" on public.view_items for all to authenticated
  using (owner_id = auth.uid() or is_member(space_id))
  with check (owner_id = auth.uid() or is_member(space_id));

-- History is append-only: you write your own lines, nobody edits them.
drop policy if exists "activity read" on public.activity;
drop policy if exists "activity add" on public.activity;
create policy "activity read" on public.activity for select to authenticated
  using (is_member(space_id));
create policy "activity add" on public.activity for insert to authenticated
  with check (user_id = auth.uid() and is_member(space_id));

-- ---------------------------------------------------------------------------
-- Table privileges. Supabase does not grant them on tables made in SQL: the
-- policies above only filter rows among what a role may touch at all.
-- Signed-in users may touch the tables; visitors may only read the built-in
-- link names (used by the keep-awake ping).
-- ---------------------------------------------------------------------------

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on
  public.spaces, public.space_members, public.object_types, public.objects,
  public.relation_types, public.relations, public.views, public.view_items
  to authenticated;
grant select, insert on public.activity to authenticated;
grant select, insert, update, delete on public.profiles, public.space_invites to authenticated;
grant select on public.relation_types to anon;
grant execute on function public.is_member(text), public.can_manage(text), public.shares_space(uuid), public.accept_invite(text) to authenticated;
revoke execute on function public.accept_invite(text) from anon, public;

drop policy if exists "relation types public read" on public.relation_types;
create policy "relation types public read" on public.relation_types for select to anon using (true);

-- ---------------------------------------------------------------------------
-- Files (decision 0016)
-- A private bucket. A file is at <alvéole>/<sha-256 of its content>: only the
-- alvéole's members may read, add or remove it. Never rewritten, so no update.
-- The free plan takes files up to 50 MB.
-- ---------------------------------------------------------------------------

do $$
begin
  if to_regclass('storage.objects') is null then
    return; -- not on Supabase (tests, another server)
  end if;
  insert into storage.buckets (id, name, public, file_size_limit)
  values ('files', 'files', false, 52428800)
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

  drop policy if exists "alvea files read" on storage.objects;
  drop policy if exists "alvea files add" on storage.objects;
  drop policy if exists "alvea files remove" on storage.objects;
  create policy "alvea files read" on storage.objects for select to authenticated
    using (bucket_id = 'files' and public.is_member(split_part(name, '/', 1)));
  create policy "alvea files add" on storage.objects for insert to authenticated
    with check (bucket_id = 'files' and public.is_member(split_part(name, '/', 1)));
  create policy "alvea files remove" on storage.objects for delete to authenticated
    using (bucket_id = 'files' and public.is_member(split_part(name, '/', 1)));
end;
$$;

-- ---------------------------------------------------------------------------
-- Notifications with the app closed (decision 0032)
-- Devices leave here what will ring, and where to reach them. Each minute, a
-- scheduled job looks whether something is due and, only then, wakes the
-- function "alvea", which sends it. Nothing here is synced nor reachable
-- through the API: the tables are in their own schema, behind the functions
-- below.
-- ---------------------------------------------------------------------------

create schema if not exists alvea;
revoke all on schema alvea from public;

create table if not exists alvea.settings (
  name text primary key,
  value text not null
);
insert into alvea.settings (name, value) values ('token', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (name) do nothing;

-- Where a browser is reached. The address is the browser's own secret.
create table if not exists alvea.devices (
  endpoint text primary key,
  user_id uuid not null,
  p256dh text not null,
  auth text not null,
  seen_at timestamptz not null default now()
);
create index if not exists devices_user on alvea.devices (user_id);

-- What rings, for an alvéole ("scope" is its id) or for one person ("user:<id>").
create table if not exists alvea.agenda (
  scope text not null,
  id text not null,
  object_id text,
  kind text,
  title text,
  body text,
  at timestamptz not null,
  sent_at timestamptz,
  primary key (scope, id)
);
create index if not exists agenda_waiting on alvea.agenda (at) where sent_at is null;

-- This device wants to be told. Only the addresses of known push services: the
-- function will call them.
create or replace function public.push_register(endpoint text, p256dh text, auth text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'not_signed_in';
  end if;
  if endpoint !~ '^https://([a-z0-9-]+\.)*(googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)/' or length(endpoint) > 1000 or length(p256dh) > 200 or length(push_register.auth) > 100 then
    raise exception 'unknown_push_service';
  end if;
  insert into alvea.devices as d (endpoint, user_id, p256dh, auth)
  values (push_register.endpoint, (select auth.uid()), push_register.p256dh, push_register.auth)
  on conflict on constraint devices_pkey do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, seen_at = now();
end;
$$;

create or replace function public.push_unregister(endpoint text)
returns void
language sql volatile security definer set search_path = ''
as $$
  delete from alvea.devices d where d.endpoint = push_unregister.endpoint and d.user_id = (select auth.uid());
$$;

-- Everything that will ring in some alvéoles: {"<alvéole>": [{id, object_id, kind, title, body, at}]}.
-- Replaces what was planned there. Returns the alvéoles taken into account.
create or replace function public.push_plan(spaces jsonb)
returns text[]
language plpgsql volatile security definer set search_path = ''
as $$
declare
  space text;
  items jsonb;
  done text[] := '{}';
begin
  for space, items in select * from jsonb_each(spaces) loop
    continue when not public.is_member(space) or jsonb_typeof(items) <> 'array';
    -- What is due right now is left to the job that is about to send it.
    delete from alvea.agenda a
    where a.scope = space and a.sent_at is null and a.at > now()
      and not exists (select 1 from jsonb_array_elements(items) i where i->>'id' = a.id);
    insert into alvea.agenda as a (scope, id, object_id, kind, title, body, at)
    select distinct on (i->>'id') space, left(i->>'id', 200), left(i->>'object_id', 100), left(i->>'kind', 20), left(i->>'title', 200), left(i->>'body', 300), (i->>'at')::timestamptz
    from (select i from jsonb_array_elements(items) i limit 300) l
    where i->>'id' is not null and i->>'at' is not null
    on conflict on constraint agenda_pkey do update
      set object_id = excluded.object_id, title = excluded.title, body = excluded.body, at = excluded.at
      where a.sent_at is null;
    done := done || space;
  end loop;
  return done;
end;
$$;

-- A notification to oneself, by the same road as the others.
create or replace function public.push_try()
returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'not_signed_in';
  end if;
  insert into alvea.agenda as a (scope, id, kind, title, body, at)
  values ('user:' || (select auth.uid()), 'try', 'reminder', 'Ça marche', 'Alvéa peut te prévenir, même fermée.', now())
  on conflict on constraint agenda_pkey do update set at = now(), sent_at = null;
end;
$$;

-- The rest is for the function "alvea" alone.

-- Remembers where the function is, and the pair of keys it signs with: made
-- once, by the function itself, so that nobody has to.
create or replace function public.push_server(url text, fresh text)
returns text
language plpgsql volatile security definer set search_path = ''
as $$
begin
  insert into alvea.settings (name, value) values ('url', push_server.url)
  on conflict (name) do update set value = excluded.value;
  insert into alvea.settings (name, value) values ('vapid', fresh) on conflict (name) do nothing;
  return (select value from alvea.settings where name = 'vapid');
end;
$$;

-- Takes what is due, once: two calls at the same time never send the same
-- thing. What is more than two hours late (a server that slept) is dropped.
create or replace function public.push_take(token text)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  found_ jsonb;
begin
  if token is distinct from (select value from alvea.settings where name = 'token') then
    raise exception 'wrong_token';
  end if;
  delete from alvea.agenda where at < now() - interval '30 days';
  with due as (
    update alvea.agenda set sent_at = now() where sent_at is null and at <= now()
    returning scope, id, object_id, kind, title, body, at
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', due.id, 'object_id', due.object_id, 'kind', due.kind, 'title', due.title, 'body', due.body, 'at', due.at,
      'endpoint', d.endpoint, 'p256dh', d.p256dh, 'auth', d.auth)), '[]'::jsonb)
  into found_
  from due
  join alvea.devices d
    on due.scope = 'user:' || d.user_id
    or exists (select 1 from public.space_members m where m.space_id = due.scope and m.user_id = d.user_id)
  where due.at > now() - interval '2 hours';
  return jsonb_build_object('vapid', (select value from alvea.settings where name = 'vapid'), 'notices', found_);
end;
$$;

-- Browsers that are gone: uninstalled, or that no longer want to hear.
create or replace function public.push_gone(endpoints text[])
returns void
language sql volatile security definer set search_path = ''
as $$
  delete from alvea.devices d where d.endpoint = any(endpoints);
$$;

-- Each minute. Free of charge while nothing is due: the function is not called.
create or replace function alvea.tick()
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  target text := (select value from alvea.settings where name = 'url');
begin
  if target is null or not exists (select 1 from alvea.agenda where sent_at is null and at <= now() and at > now() - interval '2 hours') then
    return;
  end if;
  perform net.http_post(
    url := target || '/functions/v1/alvea',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := jsonb_build_object('service', 'push', 'path', 'send', 'token', (select value from alvea.settings where name = 'token')),
    timeout_milliseconds := 30000
  );
end;
$$;

-- Supabase lets everyone run new functions: say who may, for each.
revoke execute on function public.push_register(text, text, text), public.push_unregister(text), public.push_plan(jsonb), public.push_try(),
  public.push_server(text, text), public.push_take(text), public.push_gone(text[]) from public, anon, authenticated;
grant execute on function public.push_register(text, text, text), public.push_unregister(text), public.push_plan(jsonb), public.push_try() to authenticated;
revoke execute on function alvea.tick() from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.push_server(text, text), public.push_take(text), public.push_gone(text[]) to service_role;
  end if;
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') or not exists (select 1 from pg_available_extensions where name = 'pg_net') then
    raise notice 'Alvéa: pg_cron or pg_net is missing here, notifications will only ring with the app open.';
    return;
  end if;
  create extension if not exists pg_cron;
  create extension if not exists pg_net;
  -- Same names: run again, they replace themselves.
  perform cron.schedule('alvea-notifications', '* * * * *', 'select alvea.tick()');
  -- One line is kept per run: a day of them is plenty.
  perform cron.schedule('alvea-notifications-log', '17 4 * * *', $job$delete from cron.job_run_details where end_time < now() - interval '1 day'$job$);
exception when others then
  -- The rest of this file must not depend on it.
  raise warning 'Alvéa: notifications will only ring with the app open (%).', sqlerrm;
end;
$$;

-- ---------------------------------------------------------------------------
-- Erased for good (decision 0034)
-- What is about an object goes with it: links others made to it from their own
-- alvéoles, its places in views, its history. Nobody could reach those alone.
-- ---------------------------------------------------------------------------

create or replace function public.forget_object()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.relations where from_id = old.id or to_id = old.id;
  delete from public.view_items where object_id = old.id;
  delete from public.activity where object_id = old.id;
  return old;
end;
$$;
revoke execute on function public.forget_object() from public, anon, authenticated;
drop trigger if exists forget_object on public.objects;
create trigger forget_object after delete on public.objects for each row execute function public.forget_object();

-- An alvéole deleted (decision 0035): nothing of it stays, even what the device that deleted it had not received.
create or replace function public.forget_space()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.view_items where space_id = old.id;
  delete from public.relations where space_id = old.id;
  delete from public.views where space_id = old.id;
  delete from public.objects where space_id = old.id;
  delete from public.object_types where space_id = old.id;
  delete from public.activity where space_id = old.id;
  delete from public.space_invites where space_id = old.id;
  delete from public.space_members where space_id = old.id;
  return old;
end;
$$;
revoke execute on function public.forget_space() from public, anon, authenticated;
drop trigger if exists forget_space on public.spaces;
create trigger forget_space after delete on public.spaces for each row execute function public.forget_space();

-- ---------------------------------------------------------------------------
-- Writing together, live (decision 0033)
-- People who have the same page open talk through Supabase Realtime, on the
-- topic "page:<object>". Only members of its alvéole may listen or speak.
-- ---------------------------------------------------------------------------

create or replace function public.can_join_page(topic text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select topic like 'page:%' and exists (
    select 1 from public.objects o
    where o.id = substr(topic, 6) and o.deleted_at is null and public.is_member(o.space_id)
  );
$$;
revoke execute on function public.can_join_page(text) from public, anon;
grant execute on function public.can_join_page(text) to authenticated;

do $$
begin
  drop policy if exists "alvea pages: listen" on realtime.messages;
  create policy "alvea pages: listen" on realtime.messages for select to authenticated
    using (extension = 'broadcast' and public.can_join_page((select realtime.topic())));
  drop policy if exists "alvea pages: speak" on realtime.messages;
  create policy "alvea pages: speak" on realtime.messages for insert to authenticated
    with check (extension = 'broadcast' and public.can_join_page((select realtime.topic())));
exception when others then
  -- The rest of this file must not depend on it.
  raise warning 'Alvéa: pages will be put together, but not live (%).', sqlerrm;
end;
$$;

-- ---------------------------------------------------------------------------
-- Replication for PowerSync
-- PowerSync's "Set Up with Supabase" creates its own database user and a
-- publication named "powersync". If it lists tables one by one, the block
-- below adds any Alvéa table it is missing (new tables included).
-- Connecting by hand instead: see docs/mise-en-ligne.md.
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'powersync' and not puballtables) then
    foreach t in array array['spaces', 'space_members', 'object_types', 'objects', 'relation_types',
                             'relations', 'views', 'view_items', 'activity', 'profiles', 'space_invites'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'powersync' and schemaname = 'public' and tablename = t) then
        execute format('alter publication powersync add table public.%I', t);
      end if;
    end loop;
  end if;
end;
$$;

-- PowerSync reads every table through its own database user (made by its
-- setup, whatever its name): any login role allowed to replicate, other than
-- Supabase's own. Covers tables made later too.
do $$
declare
  r text;
begin
  for r in
    select rolname from pg_roles
    where rolreplication and rolcanlogin and not rolsuper
      and rolname not like 'supabase%' and rolname not in ('postgres', 'authenticator')
  loop
    execute format('grant usage on schema public to %I', r);
    execute format('grant select on all tables in schema public to %I', r);
    execute format('alter default privileges in schema public grant select on tables to %I', r);
  end loop;
end;
$$;
