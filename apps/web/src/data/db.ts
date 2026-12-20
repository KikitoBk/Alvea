import { PowerSyncDatabase } from '@powersync/web';
import { AppSchema } from './schema';
import { seedIfEmpty } from './seed';
import { localOnlySync, type SyncAdapter } from './sync';

let instance: Promise<PowerSyncDatabase> | null = null;

/** Opens the local database once per page (one instance per file, as PowerSync requires). */
export function openDatabase(sync: SyncAdapter = localOnlySync): Promise<PowerSyncDatabase> {
  instance ??= (async () => {
    const db = new PowerSyncDatabase({
      schema: AppSchema,
      database: { dbFilename: 'alvea.db' },
    });
    await db.init();
    await seedIfEmpty(db);
    await sync.start(db);
    return db;
  })();
  return instance;
}
