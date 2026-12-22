import { useMemo } from 'react';
import { useAccount } from '../data/account';
import { useProfileNames } from '../data/hooks';
import { currentUserId } from '../data/user';
import type { Person } from './PageEditor';

/** Dark enough for white letters, apart enough to be told from one another. */
const COLORS = ['#b4432f', '#1f6f8b', '#6b4fa3', '#2f7d4f', '#a3476f', '#8a5a00', '#3d5aa8', '#5b6b1f'];

/** How I appear to the others in a page. Null signed out: there is nobody else. */
export function useMe(): Person | null {
  const signedIn = useAccount((s) => s.mode === 'account');
  const email = useAccount((s) => s.email);
  const names = useProfileNames();
  const id = currentUserId();
  const name = names.get(id) ?? email?.split('@')[0] ?? 'Quelqu’un';
  return useMemo(() => {
    if (!signedIn) return null;
    let n = 0;
    for (const c of id) n = (n * 31 + c.charCodeAt(0)) >>> 0;
    return { name, color: COLORS[n % COLORS.length]! };
  }, [signedIn, id, name]);
}

/** The others who have this page open, in the colour of their cursor. */
export function People({ people }: { people: Person[] }) {
  if (people.length === 0) return null;
  return (
    <ul aria-label="Aussi sur cette page" className="flex min-w-0 items-center gap-1.5" data-testid="people">
      {people.slice(0, 5).map((p, i) => (
        <li key={i} className="flex h-7 min-w-0 items-center rounded-full px-2.5 text-[13px] font-medium text-white" style={{ background: p.color }} title={`${p.name} a cette page ouverte`}>
          <span className="truncate">{p.name}</span>
        </li>
      ))}
      {people.length > 5 && <li className="text-[13px] text-ink-muted">+{people.length - 5}</li>}
    </ul>
  );
}
