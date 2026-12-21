/**
 * Who is making changes on this device. Signed out, it is the local user;
 * signed in, the account's id (set by account.ts before any write).
 */
export const LOCAL_USER_ID = 'local-user';

let current = LOCAL_USER_ID;

export function currentUserId(): string {
  return current;
}

export function setCurrentUserId(id: string): void {
  current = id;
}
