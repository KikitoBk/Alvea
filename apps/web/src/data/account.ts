import { adoptRows, planUpload, type CrudLike, type Row, type TableRows } from '@alvea/model';
import type { Authenticator, MutationUploader, PowerSyncDatabase } from '@powersync/web';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { create } from 'zustand';
import { AppSchema } from './schema';
import { clearBlobs } from './blobs';
import { setGithubToken } from './github';
import { ensureAccountBasics, refreshBuiltins, seedIfEmpty } from './seed';
import { LOCAL_USER_ID, setCurrentUserId } from './user';

/**
 * Accounts and sync: Supabase (accounts, Postgres) + PowerSync (sync).
 *
 * The app keeps reading and writing the local database only. This module
 * decides whose database it is and keeps it in step with the server:
 * - no backend configured, or signed out: local mode, with the demo content;
 * - signed in: the database belongs to one account ("bound"), it uploads its
 *   changes and downloads the account's alvéoles. Offline, nothing changes
 *   for the user; changes wait in the upload queue.
 *
 * Moving to a personal server later means other URLs here, not other code
 * in the app.
 */

const config = {
  supabaseUrl: import.meta.env.VITE_SUPABASE_URL as string | undefined,
  supabaseKey: import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined,
  powerSyncUrl: import.meta.env.VITE_POWERSYNC_URL as string | undefined,
};

/** False until the three public values are set (apps/web/.env). */
export const accountsEnabled = Boolean(config.supabaseUrl && config.supabaseKey && config.powerSyncUrl);

/** The Supabase client is loaded on first use: signed out, the app never downloads it. */
let client: Promise<SupabaseClient> | null = null;
export function supabase(): Promise<SupabaseClient> {
  if (!accountsEnabled) return Promise.reject(new Error('Comptes non configurés'));
  client ??= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(config.supabaseUrl!, config.supabaseKey!, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: returningFromGitHub },
    }),
  );
  return client;
}

/** The account this device's database belongs to. Kept apart from the database so it survives a clear. */
const BOUND_KEY = 'alvea.account';
function boundAccount(): string | null {
  try {
    return localStorage.getItem(BOUND_KEY);
  } catch {
    return null;
  }
}
function setBoundAccount(id: string | null) {
  if (id) localStorage.setItem(BOUND_KEY, id);
  else localStorage.removeItem(BOUND_KEY);
}

export type AccountMode =
  | 'disabled' // no backend configured
  | 'local' // signed out: this device only
  | 'account' // signed in and syncing (or waiting for the network)
  | 'expired'; // the database belongs to an account but the session is gone: sign in again

interface AccountState {
  mode: AccountMode;
  email: string | null;
  /** Last change the server refused: shown to the user, never silent. */
  rejected: string | null;
  /** Signed in through GitHub on a device that has its own data: what to do with it is still to be asked. */
  arriving: Session | null;
  /** Back from GitHub: the project picker opens, with the reason when it failed. */
  github: { error: string | null } | null;
  dialogOpen: boolean;
  setDialogOpen(open: boolean): void;
}

export const useAccount = create<AccountState>((set) => ({
  mode: accountsEnabled ? 'local' : 'disabled',
  email: null,
  rejected: null,
  arriving: null,
  github: null,
  dialogOpen: false,
  setDialogOpen: (dialogOpen) => set({ dialogOpen }),
}));

// ---------------------------------------------------------------------------
// GitHub, through Supabase (decision 0013): the person approves Alvéa once on
// GitHub and comes back signed in, with a token for GitHub's API. Supabase
// holds the app's secret, so no server of ours is needed.

/** Set in this tab when leaving for GitHub: an answer nobody asked for is ignored. */
const LEAVING_KEY = 'alvea.github.leaving';
/** All repositories (code, issues, pull requests, new ones), workflow files included. */
const GITHUB_SCOPES = 'repo workflow';

const answer = new URLSearchParams(window.location.hash.slice(1) || window.location.search);
const returningFromGitHub = (() => {
  try {
    const asked = sessionStorage.getItem(LEAVING_KEY) !== null;
    sessionStorage.removeItem(LEAVING_KEY);
    return asked && (answer.has('access_token') || answer.has('error') || answer.has('error_description'));
  } catch {
    return false;
  }
})();

/** Whether the Supabase project has GitHub turned on: without it, its sign-in page is an error page. */
let githubReady: Promise<boolean> | null = null;
export function githubSignInReady(): Promise<boolean> {
  if (!accountsEnabled) return Promise.resolve(false);
  githubReady ??= fetch(`${config.supabaseUrl}/auth/v1/settings`, { headers: { apikey: config.supabaseKey! } })
    .then((r) => r.json() as Promise<{ external?: { github?: boolean } }>)
    .then(
      (s) => s.external?.github === true,
      () => {
        githubReady = null; // offline: ask again next time
        return false;
      },
    );
  return githubReady;
}

/** Leaves for GitHub. Signed in, GitHub joins the account; signed out, it is the account. */
export async function connectGitHub(): Promise<void> {
  const auth = (await supabase()).auth;
  const options = { scopes: GITHUB_SCOPES, redirectTo: `${window.location.origin}${import.meta.env.BASE_URL}` };
  const { data } = await auth.getSession();
  let link = false;
  if (data.session) {
    const { data: known, error } = await auth.getUserIdentities();
    if (error) throw new Error(frenchAuthError(error.message));
    link = !known.identities.some((i) => i.provider === 'github');
  }
  sessionStorage.setItem(LEAVING_KEY, '1');
  const { error } = link ? await auth.linkIdentity({ provider: 'github', options }) : await auth.signInWithOAuth({ provider: 'github', options });
  if (!error) return;
  sessionStorage.removeItem(LEAVING_KEY);
  throw new Error(/manual linking/i.test(error.message) ? 'Supabase n’autorise pas encore à relier GitHub à un compte existant : active « Allow manual linking » (Authentication → Sign In / Providers).' : frenchAuthError(error.message));
}

/** Back from GitHub: keeps its token, and settles whose account this is. */
async function arriveFromGitHub(db: PowerSyncDatabase) {
  const refused = answer.get('error_description') ?? answer.get('error');
  const token = answer.get('provider_token');
  const clean = new URL(window.location.href);
  clean.hash = '';
  for (const key of ['error', 'error_code', 'error_description']) clean.searchParams.delete(key);
  if (refused) {
    window.history.replaceState(null, '', clean);
    const already = answer.get('error_code') === 'identity_already_exists' || /already linked/i.test(refused);
    const error = already ? 'Ce compte GitHub est déjà relié à un autre compte Alvéa.' : answer.get('error') === 'access_denied' ? 'Connexion annulée sur GitHub.' : `GitHub ou Supabase a refusé la connexion : ${refused}`;
    useAccount.setState({ github: { error } });
    return;
  }
  // Creating the client reads the session from the address, so it comes before cleaning it.
  const api = await supabase();
  const { data, error } = await api.auth.getSession();
  window.history.replaceState(null, '', clean);
  const session = data.session;
  if (error || !session) {
    useAccount.setState({ github: { error: `Connexion impossible : ${error?.message ?? 'réponse incomplète'}` } });
    return;
  }
  const bound = boundAccount();
  if (bound && bound !== session.user.id) {
    await api.auth.signOut({ scope: 'local' });
    useAccount.setState({ mode: 'expired', github: { error: 'Ce compte GitHub ouvre un autre compte Alvéa que celui de cet appareil. Reconnecte-toi avec ton e-mail, puis relie GitHub.' } });
    return;
  }
  if (token) setGithubToken(token);
  useAccount.setState({ email: session.user.email ?? null, github: { error: token ? null : 'GitHub n’a pas donné de jeton : réessaie la connexion.' } });
  if (bound) {
    // Also ends an expired session.
    useAccount.setState({ mode: 'account' });
    connect(db);
  } else useAccount.setState({ arriving: session, dialogOpen: true });
}

// ---------------------------------------------------------------------------
// Start-up
// ---------------------------------------------------------------------------

/** Called once the local database is open. Never waits for the network. */
export async function startAccount(db: PowerSyncDatabase): Promise<void> {
  const bound = accountsEnabled ? boundAccount() : null;
  if (!bound) {
    await seedIfEmpty(db);
    if (returningFromGitHub) void arriveFromGitHub(db).catch((e: unknown) => useAccount.setState({ github: { error: e instanceof Error ? e.message : String(e) } }));
    return;
  }

  setCurrentUserId(bound);
  await refreshBuiltins(db);
  useAccount.setState({ mode: 'account' });

  void watchSession(db);
  if (returningFromGitHub) {
    void arriveFromGitHub(db).catch((e: unknown) => useAccount.setState({ github: { error: e instanceof Error ? e.message : String(e) } }));
    return;
  }
  // Loading the client and reading the session may need the network: never block the app on it.
  void supabase().then((api) =>
    api.auth.getSession().then(({ data, error }) => {
      const session = data.session;
      if (session && session.user.id === bound) {
        useAccount.setState({ email: session.user.email ?? null });
        connect(db);
      } else if (!error) {
        // No session at all (signed out from another tab, or refresh token revoked).
        useAccount.setState({ mode: 'expired' });
      } else {
        // Probably offline with an expired token: try again when the session comes back.
        const { data: sub } = api.auth.onAuthStateChange((_event, s) => {
          if (s?.user.id === bound) {
            sub.subscription.unsubscribe();
            connect(db);
          }
        });
      }
    }),
  );
}

let watching = false;
/** A session that ends on its own (revoked, signed out in another tab) puts the device in "expired". */
async function watchSession(db: PowerSyncDatabase) {
  if (watching) return;
  watching = true;
  (await supabase()).auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT' && boundAccount()) {
      useAccount.setState({ mode: 'expired' });
      void db.disconnect();
    }
    if (session && session.user.id === boundAccount()) useAccount.setState({ email: session.user.email ?? null });
  });
}

// ---------------------------------------------------------------------------
// Signing in and out
// ---------------------------------------------------------------------------

export type SignInResult =
  | { kind: 'ready' } // same account as this device: syncing again
  | { kind: 'choose'; session: Session }; // this device has its own data: ask what to do with it

export async function signIn(db: PowerSyncDatabase, email: string, password: string, create: boolean): Promise<SignInResult> {
  const auth = (await supabase()).auth;
  const { data, error } = create
    ? await auth.signUp({ email, password })
    : await auth.signInWithPassword({ email, password });
  if (error) throw new Error(frenchAuthError(error.message));
  const session = data.session;
  if (!session) throw new Error("Le compte est créé mais doit être confirmé par e-mail. Désactive « Confirm email » dans Supabase (Authentication → Sign In / Providers → Email).");

  useAccount.setState({ email: session.user.email ?? null });
  if (boundAccount() === session.user.id) {
    useAccount.setState({ mode: 'account' });
    void watchSession(db);
    connect(db);
    return { kind: 'ready' };
  }
  return { kind: 'choose', session };
}

/** Does this device hold anything worth keeping? */
export async function hasLocalContent(db: PowerSyncDatabase): Promise<boolean> {
  const row = await db.get<{ n: number }>('SELECT count(*) AS n FROM objects');
  return row.n > 0;
}

/**
 * Binds this device to the account.
 * keep = true: this device's alvéoles join the account (uploaded once).
 * keep = false: this device is emptied and receives the account's data.
 */
export async function adoptDevice(db: PowerSyncDatabase, userId: string, keep: boolean): Promise<void> {
  const rows = keep ? await readAll(db) : null;
  // Clearing also drops the upload queue of the signed-out period: rows are
  // written again below, as the account, in one transaction.
  await db.disconnectAndClear();
  if (!keep) await clearBlobs();
  setCurrentUserId(userId);
  if (rows) await writeAll(db, adoptRows(rows, LOCAL_USER_ID, userId));
  await refreshBuiltins(db);
  setBoundAccount(userId);
  useAccount.setState({ mode: 'account', rejected: null, arriving: null });
  void watchSession(db);
  connect(db);
}

/** Changes not yet on the server: lost if the user signs out now. */
export async function pendingChanges(db: PowerSyncDatabase): Promise<number> {
  const stats = await db.getUploadQueueStats();
  return stats.count;
}

/** Back to local mode: this device forgets the account's data and shows the demo again. */
export async function signOut(db: PowerSyncDatabase): Promise<void> {
  // While the session is still there to say so; without network, it is not worth waiting.
  await Promise.race([import('./push').then((m) => m.forgetDevice()).catch(() => undefined), new Promise((r) => setTimeout(r, 3000))]);
  setBoundAccount(null);
  setCurrentUserId(LOCAL_USER_ID);
  await db.disconnectAndClear();
  await clearBlobs();
  try {
    await (await supabase()).auth.signOut({ scope: 'local' });
  } catch {
    // Offline: the local session is dropped anyway.
  }
  await seedIfEmpty(db);
  useAccount.setState({ mode: 'local', email: null, rejected: null });
}

// ---------------------------------------------------------------------------
// Sync
// ---------------------------------------------------------------------------

function connect(db: PowerSyncDatabase) {
  void db
    .connect({ powerSyncEndpoint: config.powerSyncUrl!, authenticator, upload })
    .catch((e: unknown) => console.error('PowerSync connect failed', e));
  void db.waitForFirstSync().then(() => ensureAccountBasics(db, useAccount.getState().email));
}

const authenticator: Authenticator = {
  async resolveCredentials() {
    const { data, error } = await (await supabase()).auth.getSession();
    if (error || !data.session) throw new Error(`Session Supabase indisponible : ${error?.message ?? 'déconnecté'}`);
    return data.session.access_token;
  },
  invalidateCredentials() {
    // Supabase refreshes its own token; the next getSession() returns a valid one.
  },
};

/** Postgres errors a retry cannot fix: the change is dropped and the user told. */
const FATAL = [/^22...$/, /^23...$/, /^42501$/, /^PGRST/];

const upload: MutationUploader = async ({ database }) => {
  const tx = await database.getNextCrudTransaction();
  if (!tx) return;
  const api = await supabase();
  try {
    for (const step of planUpload(tx.crud as unknown as CrudLike[])) {
      const table = api.from(step.table);
      const { error } =
        step.kind === 'put'
          ? // History is append-only on the server: never overwrite a line.
            await table.upsert(step.rows, step.table === 'activity' ? { ignoreDuplicates: true } : {})
          : step.kind === 'patch'
            ? await table.update(step.values).eq('id', step.id)
            : await table.delete().eq('id', step.id);
      if (error) throw error;
    }
    await tx.complete();
  } catch (e: unknown) {
    const code = typeof e === 'object' && e && 'code' in e ? String((e as { code: unknown }).code) : '';
    if (FATAL.some((re) => re.test(code))) {
      console.error('Change refused by the server, dropped', tx.crud, e);
      useAccount.setState({ rejected: (e as { message?: string }).message ?? code });
      await tx.complete();
    } else {
      throw e; // network or server hiccup: PowerSync retries later
    }
  }
};

// ---------------------------------------------------------------------------
// Moving rows between a signed-out database and an account
// ---------------------------------------------------------------------------

const TABLES = AppSchema.tables.map((t) => t.name);

async function readAll(db: PowerSyncDatabase): Promise<TableRows> {
  const out: TableRows = {};
  for (const table of TABLES) out[table] = await db.getAll<Row>(`SELECT * FROM ${table}`);
  return out;
}

async function writeAll(db: PowerSyncDatabase, tables: TableRows): Promise<void> {
  // Order matters on the server: an alvéole and its members before what is in it.
  const order = ['object_types', 'relation_types', 'profiles', 'spaces', 'space_members', 'space_invites', 'views', 'objects', 'relations', 'view_items', 'activity'];
  // Types of one's own belong to an alvéole: they come after its members, the built-in ones first.
  const own = (tables.object_types ?? []).filter((t) => t.space_id != null);
  const steps = order.flatMap((table) =>
    table === 'object_types'
      ? [{ table, rows: (tables[table] ?? []).filter((t) => t.space_id == null) }]
      : [{ table, rows: tables[table] ?? [] }, ...(table === 'space_members' ? [{ table: 'object_types', rows: own }] : [])],
  );
  await db.writeTransaction(async (tx) => {
    for (const { table, rows } of steps) {
      for (const row of rows) {
        const columns = Object.keys(row).filter((c) => row[c] !== undefined);
        await tx.execute(
          `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
          columns.map((c) => row[c]),
        );
      }
    }
  });
}

function frenchAuthError(message: string): string {
  if (/invalid login credentials/i.test(message)) return 'E-mail ou mot de passe incorrect.';
  if (/already registered/i.test(message)) return 'Un compte existe déjà avec cet e-mail : connecte-toi.';
  if (/password should be at least/i.test(message)) return 'Le mot de passe doit faire au moins 6 caractères.';
  if (/signups not allowed/i.test(message)) return 'La création de comptes est fermée sur ce serveur.';
  if (/fetch|network/i.test(message)) return 'Pas de réseau : la connexion demande internet, le reste fonctionne sans.';
  return message;
}

// ---------------------------------------------------------------------------
// Joining an alvéole
// ---------------------------------------------------------------------------

/**
 * Enters the alvéole behind an invitation code. Needs the network: the server
 * checks the code and adds the membership; the alvéole then arrives by sync.
 * Returns the alvéole's id.
 */
export async function joinWithCode(code: string): Promise<string> {
  if (useAccount.getState().mode !== 'account') throw new Error('Connecte-toi d’abord : rejoindre une alvéole demande un compte.');
  const { data, error } = await (await supabase()).rpc('accept_invite', { invite: code });
  if (error) {
    if (/invite_not_found/.test(error.message)) throw new Error('Ce code ne mène à aucune alvéole : il a peut-être été révoqué, ou pas encore synchronisé par la personne qui t’invite.');
    if (/fetch|network/i.test(error.message)) throw new Error('Pas de réseau : rejoindre une alvéole demande internet.');
    throw new Error(error.message);
  }
  return String(data);
}
