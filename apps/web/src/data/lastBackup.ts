/** When this device last made a backup. Apart from the making: the menu says it, and loads nothing for it. */
const LAST = 'alvea.backup';

export function lastBackup(): string | null {
  try {
    return localStorage.getItem(LAST);
  } catch {
    return null;
  }
}

export function noteBackup(): void {
  try {
    localStorage.setItem(LAST, new Date().toISOString());
  } catch {
    // The menu will not say when.
  }
}
