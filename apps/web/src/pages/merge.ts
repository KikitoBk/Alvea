import { isSheetContent, sheetContent, readSheetBlocks, type SharedState } from '@alvea/model';

/**
 * Two versions of an object's `content` in one: a written page (decision 0033)
 * or a composed one (0048). Each brings its own library, so on demand.
 */
export async function mergeContents(mine: unknown, theirs: unknown, id: string, base?: unknown): Promise<unknown> {
  if (isSheetContent(mine) || isSheetContent(theirs)) return (await import('@alvea/model/sheet-doc')).mergeSheets(mine, theirs, id);
  return (await import('./liveDoc')).mergePages(mine, theirs, id, base);
}

/** The same content, its state saying all that its blocks say. `old`: the state there was. */
export async function settleContent(content: unknown, old: SharedState, id: string): Promise<unknown> {
  if (!isSheetContent(content)) return (await import('./liveDoc')).settled(content, id);
  const { readSheet, writeSheet } = await import('@alvea/model/sheet-doc');
  const [first, ...rest] = sheetContent(readSheetBlocks(content));
  return writeSheet(readSheet([{ ...first!, shared: old }, ...rest], id));
}
