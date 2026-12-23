import { createContext, type ReactElement, type ReactNode } from 'react';

/**
 * Blocks that show something else than text (decision 0036): a sub-page, a
 * view. The editor holds them without knowing what they are: the page says how
 * they are drawn, and what the "/" menu can add.
 */
export interface PageBlocks {
  subpage(block: { page: string; title: string }): ReactNode;
  view(block: { id: string; def: string; view: string; onDef(def: string): void; onRemove(): void }): ReactNode;
}

/** Null outside of a page: copied, exported, or read by the one that merges texts. */
export const PageBlocksContext = createContext<PageBlocks | null>(null);

/** One more line in the "/" menu. */
export interface PageInsert {
  title: string;
  subtext?: string;
  aliases?: string[];
  group: string;
  icon: ReactElement;
  /** Makes what is needed, and says what to write. */
  block(): Promise<InsertedBlock | undefined>;
  /** Once it is written. */
  then?(block: InsertedBlock): void;
}
export interface InsertedBlock {
  id?: string;
  type: string;
  props: Record<string, string>;
}
