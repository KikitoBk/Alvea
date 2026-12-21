import { describe, expect, it } from 'vitest';
import { inviteCodeFrom, inviteLink, spaceGlyph } from './index';

describe('spaceGlyph', () => {
  it('takes the first letter, capitalised', () => {
    expect(spaceGlyph('alvéa')).toBe('A');
    expect(spaceGlyph('  « équipe » ')).toBe('É');
    expect(spaceGlyph('3D')).toBe('3');
    expect(spaceGlyph('!!')).toBe('•');
  });
});

describe('invitations', () => {
  const code = '0f9a2c4e-7b1d-4e8a-9c3f-5a6b7c8d9e0f';

  it('puts the code in the app’s address', () => {
    expect(inviteLink('https://kikitobk.github.io/Alvea/?x=1#top', code)).toBe(`https://kikitobk.github.io/Alvea/?rejoindre=${code}`);
  });

  it('reads the code from a link or on its own', () => {
    expect(inviteCodeFrom(inviteLink('https://kikitobk.github.io/Alvea/', code))).toBe(code);
    expect(inviteCodeFrom(`  ${code}\n`)).toBe(code);
  });

  it('refuses what is not a code', () => {
    expect(inviteCodeFrom('')).toBeNull();
    expect(inviteCodeFrom('bonjour')).toBeNull();
    expect(inviteCodeFrom('https://kikitobk.github.io/Alvea/')).toBeNull();
  });
});
