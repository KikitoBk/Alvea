import { createContext } from 'react';

/** An object offered after "@". */
export interface MentionTarget {
  id: string;
  title: string;
  typeName: string;
  /** Shown under the title: type and alvéole. */
  context: string;
  icon: string;
  color: string;
}

/**
 * How a mention reads and opens, given by the page around the editor:
 * mentions always show the object's current title, and open it on click.
 */
export const MentionContext = createContext<{
  titleOf(id: string): string | undefined;
  open(id: string): void;
}>({ titleOf: () => undefined, open: () => {} });
