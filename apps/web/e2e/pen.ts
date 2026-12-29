import type { CDPSession, Page } from '@playwright/test';

/** A pen, as a tablet has one: Playwright itself only has a mouse. */
export interface At {
  x: number;
  y: number;
}
const sessions = new WeakMap<Page, Promise<CDPSession>>();
const of = (page: Page) => {
  let s = sessions.get(page);
  if (!s) sessions.set(page, (s = page.context().newCDPSession(page)));
  return s;
};
export async function pen(page: Page, points: readonly At[], { force = 0.5, side = false }: { force?: number | ((i: number) => number); /** With the button on its side pressed. */ side?: boolean } = {}): Promise<void> {
  const cdp = await of(page);
  const [button, buttons] = side ? (['right', 2] as const) : (['left', 1] as const);
  const how = (i: number) => ({ ...points[i]!, pointerType: 'pen' as const, force: typeof force === 'number' ? force : force(i) });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', button, buttons, clickCount: 1, ...how(0) });
  for (let i = 1; i < points.length; i++) await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', button, buttons, ...how(i) });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', button, buttons: 0, clickCount: 1, ...how(points.length - 1) });
}
/** Fingers, each with its way: all go at once. */
export async function fingers(page: Page, ways: ReadonlyArray<readonly At[]>): Promise<void> {
  const cdp = await of(page);
  const at = (i: number) => ways.map((w, id) => ({ ...w[Math.min(i, w.length - 1)]!, id }));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
  for (let i = 1; i < Math.max(...ways.map((w) => w.length)); i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
export const from = (a: At, b: At, steps = 12): At[] => Array.from({ length: steps + 1 }, (_, i) => ({ x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps }));
