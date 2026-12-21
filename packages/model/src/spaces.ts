/**
 * Alvéoles: their glyph, and invitation codes passed around as links.
 */

/** The letter shown in an alvéole's hexagon: first letter or digit of its name. */
export function spaceGlyph(name: string): string {
  const letter = name.normalize('NFC').match(/[\p{L}\p{N}]/u)?.[0];
  return letter ? letter.toLocaleUpperCase('fr') : '•';
}

/** Query parameter carrying an invitation code in a link. */
export const INVITE_PARAM = 'rejoindre';

/** The link to share: the app's address with the code. */
export function inviteLink(appUrl: string, code: string): string {
  const url = new URL(appUrl);
  url.search = '';
  url.hash = '';
  url.searchParams.set(INVITE_PARAM, code);
  return url.toString();
}

/**
 * Reads a code from what the person pasted: the whole link, or the code alone.
 * Returns null when there is nothing that looks like a code.
 */
export function inviteCodeFrom(input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  try {
    const code = new URL(text).searchParams.get(INVITE_PARAM);
    if (code) return code.trim() || null;
    return null;
  } catch {
    // Not a link: the code itself.
  }
  return /^[\w-]{8,}$/.test(text) ? text : null;
}
