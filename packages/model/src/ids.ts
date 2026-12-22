/** Ids are created on the client, which is required to work offline. */
export function newId(): string {
  return crypto.randomUUID();
}
