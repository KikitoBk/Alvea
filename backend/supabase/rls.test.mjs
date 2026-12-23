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
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; create role powersync_setup_7f3a login replication;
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
  create schema realtime;
  create table realtime.messages (id uuid primary key default gen_random_uuid(), topic text, extension text, payload jsonb);
  alter table realtime.messages enable row level security;
  create function realtime.topic() returns text language sql stable as $$ select nullif(current_setting('realtime.topic', true), '') $$;
  grant usage on schema realtime to anon, authenticated;
  grant select, insert on realtime.messages to anon, authenticated;
  grant usage on schema public to service_role;
  -- Supabase does this: every new function is open to all unless said otherwise.
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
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
await expectDenied('nobody deletes a built-in type, which is everyone’s', B, `delete from object_types where id = 'type.task' returning id`, (r) => r.rows.length === 0);
await expectOk('A edits built-in relations', A, `insert into relation_types (id, key, label) values ('relation.belongs_to', 'belongs_to', 'appartient à') on conflict (id) do update set label = excluded.label`);
await expectDenied('nor a built-in relation', B, `delete from relation_types where id = 'relation.belongs_to' returning id`, (r) => r.rows.length === 0);
await expectOk('B, a member, renames the alvéole', B, `update spaces set name = 'Projet 2' where id = 's1' returning id`, (r) => r.rows.length === 1);
await as(B, `update spaces set created_by = '${B}' where id = 's1'`).catch(() => undefined);
await expectOk('but does not become who made it', A, `select created_by from spaces where id = 's1'`, (r) => r.rows[0]?.created_by === A);
await expectDenied('so cannot delete it', B, `delete from spaces where id = 's1' returning id`, (r) => r.rows.length === 0);
await expectDenied('nor put A out', B, `delete from space_members where space_id = 's1' and user_id = '${A}' returning id`, (r) => r.rows.length === 0);
const file = `s1/${'a'.repeat(64)}`;
await expectOk('A adds a file to the alvéole', A, `insert into storage.objects (bucket_id, name) values ('files', '${file}')`);
await expectOk('B, a member, reads it', B, `select * from storage.objects`, (r) => r.rows.length === 1);
await expectDenied('C, a stranger, does not', C, `select * from storage.objects`, (r) => r.rows.length === 0);
await expectDenied('C cannot add a file there', C, `insert into storage.objects (bucket_id, name) values ('files', 's1/x')`);
await expectDenied('a visitor sees no file', null, `select * from storage.objects`, (r) => r.rows.length === 0);
await expectDenied('nobody rewrites a file', B, `update storage.objects set name = 's1/y' returning id`, (r) => r.rows.length === 0);
await expectDenied('B cannot use another bucket', B, `insert into storage.objects (bucket_id, name) values ('autre', 's1/x')`);

// Notifications with the app closed (decision 0032): B is a member of s1, C is not.
const push = (n) => `https://fcm.googleapis.com/fcm/send/${n}`;
const plan = (space, ...items) => `select push_plan('${JSON.stringify({ [space]: items })}'::jsonb) as done`;
const soon = (id, minutes, title = 'Réunion') => ({ id, object_id: 'o1', kind: 'reminder', title, body: 'à 14:00', at: new Date(Date.now() + minutes * 60_000).toISOString() });
const agenda = async () => (await db.query('select id, title, sent_at is not null as sent from alvea.agenda order by id')).rows;
const same = async (label, value, wanted) => {
  const ok = JSON.stringify(value) === JSON.stringify(wanted);
  console.log(ok ? 'ok  ' : 'FAIL', label, ok ? '' : JSON.stringify(value));
  if (!ok) failures++;
};
await expectOk('A registers a phone', A, `select push_register('${push('a')}', 'k', 's')`);
await expectOk('B registers a computer', B, `select push_register('${push('b')}', 'k', 's')`);
await expectOk('C registers too', C, `select push_register('${push('c')}', 'k', 's')`);
await expectDenied('a visitor cannot register', null, `select push_register('${push('v')}', 'k', 's')`);
await expectDenied('an address that is no push service is refused', A, `select push_register('https://exemple.fr/googleapis.com/x', 'k', 's')`);
await expectDenied('nor one that only looks like it', A, `select push_register('https://evilgoogleapis.com/x', 'k', 's')`);
await expectDenied('nobody reads the devices', A, `select * from alvea.devices`);
await expectDenied('nobody reads the agenda', A, `select * from alvea.agenda`);
await expectDenied('a person cannot take what is due', A, `select push_take('x')`);
await expectDenied('nor read the signing key', A, `select push_server('u', 'k')`);
await expectDenied('nor remove others’ devices', B, `select push_gone(array['${push('a')}'])`);
await expectOk('A plans two reminders', A, plan('s1', soon('r1', 30), soon('r2', 60)), (r) => r.rows[0].done[0] === 's1');
await expectOk('C, a stranger, plans nothing there', C, plan('s1', soon('intrus', 1)), (r) => r.rows[0].done.length === 0);
await expectOk('B moves one and drops the other', B, plan('s1', soon('r1', 45, 'Réunion déplacée')));
await same('the plan is what B left', await agenda(), [{ id: 'r1', title: 'Réunion déplacée', sent: false }]);
await db.exec(`update alvea.agenda set at = now() - interval '10 seconds' where id = 'r1'`);
await expectOk('what is due is not lost to a new plan', A, plan('s1', soon('r3', 60)));
const token = (await db.query(`select value from alvea.settings where name = 'token'`)).rows[0].value;
const take = async (t = token) => {
  await db.exec('set role service_role');
  try {
    return (await db.query(`select push_take($1) as w`, [t])).rows[0].w.notices;
  } finally {
    await db.exec('reset role');
  }
};
await take('faux').then(() => (failures++, console.log('FAIL a wrong token was accepted')), () => console.log('ok   a wrong token is refused'));
await same('it goes to A and B, not to C', (await take()).map((n) => [n.id, n.endpoint]).sort(), [['r1', push('a')], ['r1', push('b')]]);
await same('only once', await take(), []);
await expectOk('a reminder already told stays told', A, plan('s1', soon('r1', -1), soon('r3', 60)));
await same('so it does not ring twice', await take(), []);
await db.exec(`update alvea.agenda set at = now() - interval '3 hours' where id = 'r3'`);
await same('what is hours late is dropped', await take(), []);
await expectOk('C tries', C, `select push_try()`);
await same('and alone receives it', (await take()).map((n) => n.endpoint), [push('c')]);
await expectOk('C tries again', C, `select push_try()`);
await same('as often as wanted', (await take()).length, 1);
await expectOk('B cannot unregister A’s phone', B, `select push_unregister('${push('a')}')`);
await same('it is still there', (await db.query('select count(*)::int as n from alvea.devices')).rows[0].n, 3);
await expectOk('the phone changes hands', C, `select push_register('${push('a')}', 'k', 's')`);
await same('one owner at a time', (await db.query(`select user_id from alvea.devices where endpoint = '${push('a')}'`)).rows, [{ user_id: C }]);

// The scheduled job, with pg_net played by a table.
await db.exec(`create schema net; create table net.calls (url text, body jsonb);
  create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) returns bigint language sql as $$ insert into net.calls values (url, body); select 1::bigint $$;`);
const calls = async () => (await db.query('select url from net.calls')).rows.length;
await db.exec(`set role service_role; select push_server('https://p.supabase.co', '{"x":"1"}'); reset role; select alvea.tick()`);
await same('nothing due: the function is left alone', await calls(), 0);
await as(C, 'select push_try()');
await db.exec('select alvea.tick()');
await same('something due: it is called', await calls(), 1);
await db.exec('set role service_role');
await same('the signing key is made once', (await db.query(`select push_server('https://p.supabase.co', '{"x":"2"}') as k`)).rows[0].k, '{"x":"1"}');
await db.exec('reset role');

// A page written together: its channel is for the members of its alvéole.
const onTopic = async (topic) => db.exec(`select set_config('realtime.topic', '${topic}', false)`);
const listen = `select * from realtime.messages`;
const speak = (topic) => `insert into realtime.messages (topic, extension, payload) values ('${topic}', 'broadcast', '{}')`;
await onTopic('page:o1');
await expectOk('B speaks in a page of theirs', B, speak('page:o1'));
await expectOk('A hears it', A, listen, (r) => r.rows.length === 1);
await expectDenied('C hears nothing there', C, listen, (r) => r.rows.length === 0);
await expectDenied('C cannot speak there', C, speak('page:o1'));
await expectDenied('a visitor hears nothing', null, listen, (r) => r.rows.length === 0);
await onTopic('page:nope');
await expectDenied('no channel for a page that does not exist', A, speak('page:nope'));
await onTopic('autre:o1');
await expectDenied('no channel for anything else', A, speak('autre:o1'));

// An object erased for good takes with it what is about it, even where the one who erases sees nothing.
await expectOk('A’s own alvéole points to the group’s object', A, `insert into spaces (id, kind, name, created_by) values ('sa', 'personal', 'Moi', '${A}')`);
await as(A, `insert into space_members (id, space_id, user_id, role) values ('ma', 'sa', '${A}', 'owner')`);
await as(A, `insert into objects (id, space_id, title) values ('oa', 'sa', 'À moi'), ('o9', 's1', 'À effacer') on conflict (id) do nothing`);
await as(A, `insert into relations (id, space_id, from_id, to_id) values ('ra', 'sa', 'oa', 'o9')`);
await as(A, `insert into activity (id, space_id, object_id, user_id, action) values ('a9', 's1', 'o9', '${A}', 'create')`);
await expectOk('B erases it', B, `delete from objects where id = 'o9' returning id`, (r) => r.rows.length === 1);
await expectOk('nothing about it is left', A, `select (select count(*) from relations where to_id = 'o9') + (select count(*) from activity where object_id = 'o9') as n`, (r) => Number(r.rows[0].n) === 0);
await expectOk('the rest is', A, `select id from objects where id = 'oa'`, (r) => r.rows.length === 1);
await expectDenied('nobody deletes history directly', A, `delete from activity where object_id = 'o1'`);

// Moving to another alvéole, then deleting one.
await as(A, `insert into objects (id, space_id, title) values ('om', 's1', 'À déplacer')`);
await expectDenied('B cannot take it to an alvéole that is not theirs', B, `update objects set space_id = 'sa' where id = 'om'`);
await expectOk('A moves it to their own', A, `update objects set space_id = 'sa' where id = 'om' returning id`, (r) => r.rows.length === 1);
await expectDenied('B no longer sees it there', B, `select id from objects where id = 'om'`, (r) => r.rows.length === 0);
await as(A, `insert into spaces (id, kind, name, created_by) values ('sx', 'group', 'Film', '${A}')`);
await as(A, `insert into space_members (id, space_id, user_id, role) values ('mx', 'sx', '${A}', 'owner'), ('mxb', 'sx', '${B}', 'member')`);
await as(A, `insert into objects (id, space_id, title) values ('ox', 'sx', 'Dedans')`);
await as(A, `insert into activity (id, space_id, object_id, user_id, action) values ('ax', 'sx', 'ox', '${A}', 'create')`);
await expectDenied('a member cannot delete the alvéole', B, `delete from spaces where id = 'sx' returning id`, (r) => r.rows.length === 0);
await expectOk('its owner can', A, `delete from spaces where id = 'sx' returning id`, (r) => r.rows.length === 1);
const left = (await db.query(`select (select count(*) from objects where space_id = 'sx') + (select count(*) from space_members where space_id = 'sx') + (select count(*) from activity where space_id = 'sx') as n`)).rows[0].n;
console.log(Number(left) === 0 ? 'ok   nothing of it is left' : 'FAIL something of it is left');
if (Number(left) !== 0) failures++;

await expectOk('A revokes the invite', A, `delete from space_invites where id = 'code-123' returning id`, (r) => r.rows.length === 1);
await expectDenied('C cannot join with the revoked code', C, `select accept_invite('code-123')`);
await expectOk('B leaves', B, `delete from space_members where space_id = 's1' and user_id = '${B}' returning id`, (r) => r.rows.length === 1);
await onTopic('page:o1');
await expectDenied('B no longer hears its pages', B, listen, (r) => r.rows.length === 0);
await expectDenied('B no longer sees it', B, `select * from objects`, (r) => r.rows.length === 0);

console.log(failures ? `\n${failures} FAILED` : '\nall passed');
process.exit(failures ? 1 : 0);
