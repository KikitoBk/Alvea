import { PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from '@cantoo/pdf-lib';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { goInto, look } from './nav';
import { fingers, from, pen, type At } from './pen';

/** Drawing by hand (decision 0058). */

const screen = (page: Page) => page.getByTestId('sheet-screen');
const tools = (page: Page) => page.getByTestId('ink-tools');
const tool = (page: Page, name: string) => tools(page).getByRole('button', { name, exact: true });
/** What is drawn on the page one is at. */
const lines = (page: Page) => screen(page).locator('.sheet-ink path');

async function blank(page: Page) {
  await page.goto('/');
  await goInto(page, 'Personnel');
  await look(page, 'Pages');
  const choice = page.getByRole('button', { name: 'Page blanche', exact: true });
  const add = page.getByTestId('notebook-view').getByRole('button', { name: 'Page', exact: true });
  await expect(choice.or(add)).toBeVisible();
  if (await add.isVisible()) await add.click();
  await choice.click();
  await expect(screen(page)).toHaveAttribute('data-mode', 'edit');
}
async function draw(page: Page) {
  await screen(page).getByRole('button', { name: 'Dessin', exact: true }).click();
  await expect(tools(page)).toBeVisible();
}
/** A point of the page, from 0 to 1 on each side. */
async function on(sheet: Locator): Promise<(u: number, v: number) => At> {
  const box = (await sheet.boundingBox())!;
  return (u, v) => ({ x: box.x + u * box.width, y: box.y + v * box.height });
}
const paper = (page: Page) => screen(page).locator('.sheet').first();

test('one draws on a page with a pen, and finds it again where one left it', async ({ page }) => {
  await blank(page);
  await draw(page);
  const at = await on(paper(page));
  await pen(page, from(at(0.2, 0.3), at(0.6, 0.3)));
  await expect(lines(page)).toHaveCount(1);
  await tool(page, 'Bleu').click();
  await tool(page, 'Épais').click();
  await pen(page, from(at(0.2, 0.4), at(0.6, 0.5)));
  await expect(lines(page)).toHaveCount(2);
  await expect(lines(page).nth(1)).toHaveAttribute('fill', '#2f6fc0');
  // Where the pen was, to the pixel.
  const box = (await lines(page).first().boundingBox())!;
  expect(Math.abs(box.x - at(0.2, 0.3).x)).toBeLessThan(4);
  expect(Math.abs(box.x + box.width - at(0.6, 0.3).x)).toBeLessThan(4);

  await screen(page).getByRole('button', { name: 'Annuler' }).click();
  await expect(lines(page)).toHaveCount(1);
  await screen(page).getByRole('button', { name: 'Rétablir' }).click();
  await expect(lines(page)).toHaveCount(2);

  await tool(page, 'Terminer').click();
  await expect(tools(page)).toBeHidden();
  await screen(page).getByRole('button', { name: 'Retour' }).click();
  await expect(page.getByTestId('leaf').locator('.sheet-ink')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: /^Page 1/ }).click();
  await expect(screen(page)).toHaveAttribute('data-mode', 'read');
  await expect(lines(page)).toHaveCount(2);
  // To read, nothing draws.
  await pen(page, from(at(0.3, 0.6), at(0.5, 0.6)));
  await expect(lines(page)).toHaveCount(2);
});

test('one rubs out whole strokes, and lassoes some to move, recolour or copy them', async ({ page }) => {
  await blank(page);
  await draw(page);
  const at = await on(paper(page));
  for (const v of [0.2, 0.3, 0.4]) await pen(page, from(at(0.2, v), at(0.7, v)));
  await expect(lines(page)).toHaveCount(3);

  await tool(page, 'Gomme').click();
  await pen(page, from(at(0.5, 0.18), at(0.5, 0.24)));
  await expect(lines(page)).toHaveCount(2);
  // With the button on its side, whatever the tool.
  await tool(page, 'Stylo').click();
  await pen(page, from(at(0.5, 0.28), at(0.5, 0.33)), { side: true });
  await expect(lines(page)).toHaveCount(1);
  await screen(page).getByRole('button', { name: 'Annuler' }).click();
  await expect(lines(page)).toHaveCount(2);

  await tool(page, 'Lasso').click();
  await pen(page, [at(0.1, 0.25), at(0.8, 0.25), at(0.8, 0.35), at(0.1, 0.35), at(0.1, 0.26)]);
  const frame = page.getByTestId('ink-frame');
  await expect(frame).toBeVisible();
  await tool(page, 'Corail').click();
  await expect(lines(page).filter({ visible: true }).and(page.locator('[fill="#e4573d"]'))).toHaveCount(1);
  const before = (await frame.boundingBox())!;
  await pen(page, from(at(0.45, 0.3), at(0.45, 0.6)));
  await expect.poll(async () => Math.round((await frame.boundingBox())!.y - before.y)).toBeGreaterThan(100);
  await tool(page, 'Dupliquer').click();
  await expect(lines(page)).toHaveCount(3);
  await tool(page, 'Supprimer').click();
  await expect(lines(page)).toHaveCount(2);
  await expect(frame).toBeHidden();
  // Everything one did, one step after the other: the copy, the move, the colour.
  for (const n of [3, 2, 2, 2]) {
    await page.keyboard.press('Control+z');
    await expect(lines(page)).toHaveCount(n);
  }
  await expect(screen(page).locator('.sheet-ink [fill="#e4573d"]')).toHaveCount(0);
});

test('without a pen a finger draws and two move; once a pen is seen, a finger moves', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await blank(page);
  await draw(page);
  const at = await on(paper(page));
  await expect(screen(page).getByText('Un doigt dessine, deux doigts déplacent.')).toBeVisible();
  await fingers(page, [from(at(0.2, 0.3), at(0.6, 0.3))]);
  await expect(lines(page)).toHaveCount(1);
  const before = (await paper(page).boundingBox())!;
  await fingers(page, [from(at(0.45, 0.5), at(0.2, 0.5)), from(at(0.55, 0.5), at(0.8, 0.5))]);
  await expect.poll(async () => (await paper(page).boundingBox())!.width / before.width).toBeGreaterThan(2);
  await expect(lines(page)).toHaveCount(1);

  const closer = await on(paper(page));
  await pen(page, from({ x: 500, y: 300 }, { x: 700, y: 300 }));
  await expect(lines(page)).toHaveCount(2);
  await page.waitForTimeout(600);
  const x = closer(0, 0).x;
  await fingers(page, [from({ x: 600, y: 400 }, { x: 700, y: 400 })]);
  await expect.poll(async () => (await paper(page).boundingBox())!.x - x).toBeGreaterThan(60);
  await expect(lines(page)).toHaveCount(2);
  await context.close();
});

type Db = { get<T>(sql: string, args?: unknown[]): Promise<T>; getAll<T>(sql: string, args?: unknown[]): Promise<T[]>; execute(sql: string, args?: unknown[]): Promise<unknown> };
const kept = (page: Page) => page.evaluate(() => (window as unknown as { alveaTestDb: Db }).alveaTestDb.getAll<{ id: string; layout: string }>("SELECT id, layout FROM view_items WHERE id LIKE '%.ink.%' ORDER BY id"));

test('what one draws on a picture goes with it, is doubled with it, and leaves it as it was', async ({ page }) => {
  await blank(page);
  const picture = screen(page).locator('[data-kind="picture"]');
  await screen(page).getByRole('button', { name: 'Image', exact: true }).click();
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [640, 480];
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#7a9';
    g.fillRect(0, 0, 640, 480);
    return canvas.toDataURL('image/png').split(',')[1]!;
  });
  const device = screen(page).getByRole('button', { name: 'Depuis l’appareil' });
  const chooser = page.waitForEvent('filechooser');
  await device.click();
  await (await chooser).setFiles([{ name: 'plan.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') }]);
  await expect(picture.locator('img')).toBeVisible();
  const before = (await picture.boundingBox())!;
  const mid = { x: before.x + before.width / 2, y: before.y + before.height / 2 };

  await screen(page).getByRole('button', { name: 'Dessiner dessus' }).click();
  await pen(page, from({ x: mid.x - 60, y: mid.y - 20 }, { x: mid.x + 60, y: mid.y + 20 }));
  await expect(lines(page)).toHaveCount(1);
  await expect.poll(async () => (await kept(page)).map((r) => typeof (JSON.parse(r.layout) as { on?: string }).on)).toEqual(['string']);
  await tool(page, 'Terminer').click();

  const line = async () => (await lines(page).first().boundingBox())!;
  const first = await line();
  await page.mouse.move(mid.x, mid.y);
  await page.mouse.down();
  await page.mouse.move(mid.x, mid.y + 90, { steps: 6 });
  // Under the hand already.
  await expect.poll(async () => Math.round((await line()).y - first.y)).toBeGreaterThan(70);
  await page.mouse.up();
  const [box, l] = [(await picture.boundingBox())!, await line()];
  expect(Math.abs(l.y - first.y - (box.y - before.y))).toBeLessThan(1.5);

  await screen(page).getByRole('button', { name: 'Dupliquer' }).click();
  await expect(picture).toHaveCount(2);
  await expect(lines(page)).toHaveCount(2);
  await screen(page).getByRole('button', { name: 'Supprimer' }).click();
  await expect(lines(page)).toHaveCount(1);
  // Back before the copy: the picture and what is drawn on it, in one step each time.
  await page.keyboard.press('Control+z');
  await expect(lines(page)).toHaveCount(2);
  await page.keyboard.press('Control+z');
  await expect(picture).toHaveCount(1);
  await expect(lines(page)).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => Math.abs((await line()).y - first.y)).toBeLessThan(1.5);
});

test('two people draw on one page at once: every stroke stays', async ({ page }) => {
  await blank(page);
  await draw(page);
  const at = await on(paper(page));
  await pen(page, from(at(0.2, 0.2), at(0.7, 0.2)));
  await expect.poll(async () => (await kept(page)).length).toBe(1);
  const [mine] = await kept(page);
  const theirs = (n: number) => mine!.id.replace(/\.ink\..*$/, `.ink.zzzzzzzz${n}abcdef01`);
  const put = (id: string, layout: string) =>
    page.evaluate(({ id, layout }) => (window as unknown as { alveaTestDb: Db }).alveaTestDb.execute('INSERT INTO view_items (id, view_id, space_id, owner_id, object_id, layout) SELECT ?, view_id, space_id, NULL, object_id, ? FROM view_items LIMIT 1', [id, layout]), { id, layout });
  const same = JSON.parse(mine!.layout) as { s: string[] };
  // What the sync brings from them, while one draws.
  await pen(page, from(at(0.2, 0.3), at(0.7, 0.3)));
  await put(theirs(1), JSON.stringify({ ink: 1, s: [same.s[0]] }));
  await pen(page, from(at(0.2, 0.4), at(0.7, 0.4)));
  await expect(lines(page)).toHaveCount(4);
  // They rub out one of mine; I go back on my last one.
  await put(theirs(2), JSON.stringify({ ink: 1, off: [`${mine!.id.split('.').at(-1)}/0`] }));
  await expect(lines(page)).toHaveCount(3);
  await screen(page).getByRole('button', { name: 'Annuler' }).click();
  await expect(lines(page)).toHaveCount(2);
  // My two rows, theirs, and what says that my last one is gone.
  await expect.poll(async () => (await kept(page)).length).toBe(5);
  await page.reload();
  await expect(lines(page)).toHaveCount(2);
});

test('it is in the PDF as shapes, sharp at any size', async ({ page }) => {
  await blank(page);
  await draw(page);
  const at = await on(paper(page));
  await pen(page, from(at(0.2, 0.2), at(0.7, 0.2)));
  await tool(page, 'Surligneur').click();
  await pen(page, from(at(0.2, 0.22), at(0.7, 0.22)));
  await expect(lines(page)).toHaveCount(2);
  await tool(page, 'Terminer').click();
  await screen(page).getByRole('button', { name: 'Retour' }).click();
  const coming = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exporter en PDF, 1 page' }).click();
  const doc = await PDFDocument.load(await readFile(await (await coming).path()), { updateMetadata: false });
  const streams = doc.context.enumerateIndirectObjects().flatMap(([, o]) => (o instanceof PDFRawStream ? [o] : []));
  expect(streams.filter((s) => s.dict.get(PDFName.of('Subtype')) === PDFName.of('Image'))).toHaveLength(0);
  const text = streams.map((s) => Buffer.from(decodePDFRawStream(s).decode()).toString('latin1')).find((t) => t.includes('/Marker gs'))!;
  // The highlighter first, then the pen over it.
  expect(text.match(/ rg /g)!.length).toBeGreaterThanOrEqual(2);
  expect(text.indexOf('/Marker gs')).toBeGreaterThan(0);
  expect(text).toMatch(/\d m [\d. l-]+ h f/);
});
