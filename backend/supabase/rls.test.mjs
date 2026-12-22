// Runs schema.sql on an in-process Postgres (PGlite), twice, then checks who may
// read and write what, as three users. `pnpm test:backend`.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';

const db = new PGlite();
const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const C = '00000000-0000-4000-8000-00000000000c';

// What Supabase provides: roles, auth.uid(), a publication made by PowerSync's setup.
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role powersync_setup_7f3a login replication;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  create table public.relations_placeholder_for_pub (id int);
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, unique (bucket_id, name));
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon, authenticated;
  grant select, insert, update, delete on storage.objects to anon, authenticated;
  create publication powersync for table public.relations_placeholder_for_pub;
`);
const sql = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
await db.exec(sql);
await db.exec(sql); // must run twice
console.log('schema ran twice: ok');

const pub = await db.query(`select tablename from pg_publication_tables where pubname = 'powersync' order by 1`);
console.log('published:', pub.rows.map((r) => r.tablename).join(', '));
const unreadable = await db.query(`select t.tablename from pg_tables t where t.schemaname = 'public'
  and not has_table_privilege('powersync_setup_7f3a', format('%I.%I', t.schemaname, t.tablename), 'select')`);
if (unreadable.rows.length) {
  console.log('FAIL PowerSync cannot read:', unreadable.rows.map((r) => r.tablename).join(', '));
  process.exit(1);
}
console.log('ok   PowerSync’s user can read every table');

let failures = 0;
async function as(user, q, params) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${user ?? ''}', false); set role ${user ? 'authenticated' : 'anon'};`);
  try {
    return await db.query(q, params);
  } finally {
    await db.exec('reset role');
  }
}
async function expectOk(label, user, q, check) {
  try {
    const r = await as(user, q);
    const ok = check ? check(r) : true;
    console.log(ok ? 'ok  ' : 'FAIL', label, ok ? '' : JSON.stringify(r.rows));
    if (!ok) failures++;
  } catch (e) {
    console.log('FAIL', label, e.message);
    failures++;
  }
}
async function expectDenied(label, user, q, check) {
  try {
    const r = await as(user, q);
    const denied = check ? check(r) : false;
    console.log(denied ? 'ok  ' : 'FAIL', label, denied ? '(no effect)' : 'was allowed');
    if (!denied) failures++;
  } catch (e) {
    console.log('ok  ', label, `(${e.message})`);
  }
}

// A creates a group alvéole the way the app uploads it: upserts, space before membership.
await expectOk('A creates an alvéole (upsert)', A, `insert into spaces (id, kind, name, created_by) values ('s1', 'group', 'Projet', '${A}') on conflict (id) do update set name = excluded.name`);
await expectOk('A becomes its owner', A, `insert into space_members (id, space_id, user_id, role) values ('m1', 's1', '${A}', 'owner') on conflict (id) do update set role = excluded.role`);
await expectOk('A adds an object', A, `insert into objects (id, space_id, title) values ('o1', 's1', 'Tâche') on conflict (id) do update set title = excluded.title`);
await expectOk('A logs history (insert, ignore duplicates)', A, `insert into activity (id, space_id, object_id, user_id, action) values ('a1', 's1', 'o1', '${A}', 'create') on conflict (id) do nothing`);
await expectOk('A sets their name', A, `insert into profiles (id, name) values ('${A}', 'Kilian') on conflict (id) do update set name = excluded.name`);
await expectOk('A creates an invite', A, `insert into space_invites (id, space_id, role, created_by) values ('code-123', 's1', 'member', '${A}')`);
await expectOk('A edits built-in types', A, `insert into object_types (id, key, space_id) values ('type.task', 'task', null) on conflict (id) do update set key = excluded.key`);

await expectDenied('B cannot see the alvéole yet', B, `select * from spaces where id = 's1'`, (r) => r.rows.length === 0);
await expectDenied('B cannot see its objects', B, `select * from objects`, (r) => r.rows.length === 0);
await expectDenied('B cannot add themself', B, `insert into space_members (id, space_id, user_id, role) values ('m2', 's1', '${B}', 'member')`);
await expectDenied('B cannot read A’s name', B, `select * from profiles where id = '${A}'`, (r) => r.rows.length === 0);
await expectDenied('a visitor cannot join', null, `select accept_invite('code-123')`);
await expectDenied('B cannot use a wrong code', B, `select accept_invite('nope')`);

await expectOk('B joins with the code', B, `select accept_invite('code-123') as s`, (r) => r.rows[0].s === 's1');
await expectOk('joining twice is harmless', B, `select accept_invite('code-123') as s`, (r) => r.rows[0].s === 's1');
await expectOk('B now sees the alvéole and its object', B, `select (select count(*) from spaces where id = 's1') + (select count(*) from objects) as n`, (r) => Number(r.rows[0].n) === 2);
await expectOk('B sees A’s name', B, `select name from profiles where id = '${A}'`, (r) => r.rows[0]?.name === 'Kilian');
await expectOk('B edits an object', B, `update objects set title = 'Tâche modifiée' where id = 'o1'`);
await expectOk('B sees both members', B, `select count(*) as n from space_members where space_id = 's1'`, (r) => Number(r.rows[0].n) === 2);
await expectDenied('B (member) cannot revoke the invite', B, `delete from space_invites where id = 'code-123' returning id`, (r) => r.rows.length === 0);
await expectDenied('B cannot invite C directly', B, `insert into space_members (id, space_id, user_id, role) values ('m3', 's1', '${C}', 'member')`);
await expectDenied('B cannot write history as A', B, `insert into activity (id, space_id, object_id, user_id, action) values ('a2', 's1', 'o1', '${A}', 'update')`);
await expectDenied('B cannot rewrite history', B, `update activity set action = 'x' where id = 'a1' returning id`);
await expectDenied('C sees nothing', C, `select (select count(*) from spaces) + (select count(*) from objects) + (select count(*) from profiles) as n`, (r) => Number(r.rows[0].n) === 0);
await expectOk('A makes a type of the alvéole’s own', A, `insert into object_types (id, key, name, space_id, properties) values ('t1', 'own.t1', 'Personnage', 's1', '[]') on conflict (id) do update set name = excluded.name`);
await expectOk('B sees it, and adds a property', B, `update object_types set properties = '[{"key":"p_1"}]' where id = 't1' returning id`, (r) => r.rows.length === 1);
await expectOk('B adds properties to a built-in type there', B, `insert into object_types (id, key, space_id, renderer) values ('ext.s1.type.task', 'ext.s1.type.task', 's1', 'extends:type.task')`);
await expectDenied('C sees none of them', C, `select * from object_types where space_id is not null`, (r) => r.rows.length === 0);
await expectDenied('C cannot make a type there', C, `insert into object_types (id, key, space_id) values ('t2', 'own.t2', 's1')`);
await expectDenied('C cannot delete it', C, `delete from object_types where id = 't1' returning id`, (r) => r.rows.length === 0);
const file = `s1/${'a'.repeat(64)}`;
await expectOk('A adds a file to the alvéole', A, `insert into storage.objects (bucket_id, name) values ('files', '${file}')`);
await expectOk('B, a member, reads it', B, `select * from storage.objects`, (r) => r.rows.length === 1);
await expectDenied('C, a stranger, does not', C, `select * from storage.objects`, (r) => r.rows.length === 0);
await expectDenied('C cannot add a file there', C, `insert into storage.objects (bucket_id, name) values ('files', 's1/x')`);
await expectDenied('a visitor sees no file', null, `select * from storage.objects`, (r) => r.rows.length === 0);
await expectDenied('nobody rewrites a file', B, `update storage.objects set name = 's1/y' returning id`, (r) => r.rows.length === 0);
await expectDenied('B cannot use another bucket', B, `insert into storage.objects (bucket_id, name) values ('autre', 's1/x')`);
await expectOk('A revokes the invite', A, `delete from space_invites where id = 'code-123' returning id`, (r) => r.rows.length === 1);
await expectDenied('C cannot join with the revoked code', C, `select accept_invite('code-123')`);
await expectOk('B leaves', B, `delete from space_members where space_id = 's1' and user_id = '${B}' returning id`, (r) => r.rows.length === 1);
await expectDenied('B no longer sees it', B, `select * from objects`, (r) => r.rows.length === 0);

console.log(failures ? `\n${failures} FAILED` : '\nall passed');
process.exit(failures ? 1 : 0);
