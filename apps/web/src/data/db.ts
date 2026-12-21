import { PowerSyncDatabase } from '@powersync/web';
import { startAccount } from './account';
import { AppSchema } from './schema';

let instance: Promise<PowerSyncDatabase> | null = null;

/**
 * Opens the local database once per page (one instance per file, as PowerSync
 * requires). Sync, if any, starts in the background: the app never waits for it.
 */
export function openDatabase(): Promise<PowerSyncDatabase> {
  instance ??= (async () => {
    const db = new PowerSyncDatabase({
      schema: AppSchema,
      database: { dbFilename: 'alvea.db' },
    });
    await db.init();
    await startAccount(db);
    // Tests write what other people would send through sync (e2e/github-access.spec.ts). Never set in the published build.
    if (import.meta.env.VITE_TEST_DB) Object.assign(window, { alveaTestDb: db });
    return db;
  })();
  return instance;
}
