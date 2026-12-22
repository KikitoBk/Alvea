export * from './types';
export * from './base-types';
export * from './properties';
export * from './query';
export * from './graph';
export * from './sync';
export * from './spaces';
export * from './document';
export * from './views';
export * from './github';

/** Ids are created on the client, which is required to work offline. */
export function newId(): string {
  return crypto.randomUUID();
}
export * from './github-details';
export * from './github-access';
export * from './notes';
export * from './files';
export * from './media';
export * from './accounts';
export * from './designs';
