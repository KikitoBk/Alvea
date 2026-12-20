import type { PowerSyncDatabase } from '@powersync/web';

/**
 * Sync adapter: the only piece that knows where data goes once it leaves the
 * device. The app always reads and writes the local database; an adapter just
 * keeps it in step with a backend.
 *
 * v1 will ship a Supabase + PowerSync Cloud adapter. Self-hosting later means
 * a new adapter (or the same one with other URLs), not a change to the app.
 */
export interface SyncAdapter {
  readonly name: string;
  /** Starts syncing. Must not throw when offline: retries are the adapter's job. */
  start(db: PowerSyncDatabase): Promise<void>;
  stop(db: PowerSyncDatabase): Promise<void>;
}

/** Keeps everything on this device. Used until a backend is configured. */
export const localOnlySync: SyncAdapter = {
  name: 'local-only',
  async start() {},
  async stop() {},
};
