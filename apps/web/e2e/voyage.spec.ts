import { expect, test, type Page } from '@playwright/test';
import { goInto, look } from './nav';

/** Voyages on a canvas (decision 0059): steps, and the camera that flies from one to the next. */

const strip = (page: Page) => page.getByTestId('voyage-strip');
const steps = (page: Page) => page.getByTestId('voyage-step');
const stage = (page: Page) => page.getByTestId('canvas-view');
const bar = (page: Page) => page.getByRole('toolbar', { name: 'Présentation' });
const card = (page: Page, title: string) => page.getByTestId('canvas-card').filter({ hasText: title });

async function canvas(page: Page) {
  await page.goto('/');
  await goInto(page, 'Personnel');
  await look(page, 'Canvas');
  await expect(page.locator('[data-testid="canvas-view"][data-ready="true"]')).toBeVisible();
}
async function prepare(page: Page) {
  await stage(page).getByRole('button', { name: 'Voyage', exact: true }).click();
  await expect(strip(page)).toBeVisible();
}
/** A step about a card: touched, then kept. */
async function about(page: Page, ...titles: string[]) {
  const before = await steps(page).count();
  for (const t of titles) await card(page, t).click();
  await strip(page).getByRole('button', { name: /^Sur / }).click();
  await expect(steps(page)).toHaveCount(before + 1);
}
const names = async (page: Page) => (await steps(page).getByRole('button', { name: /^Voir/ }).evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')!.replace(/^Voir « | »$/g, ''))));
/** The middle of a card, from the middle of the stage. */
async function off(page: Page, title: string) {
  const [b, s] = [(await card(page, title).boundingBox())!, (await stage(page).boundingBox())!];
  return { x: b.x + b.width / 2 - s.x - s.width / 2, y: b.y + b.height / 2 - s.y - s.height / 2, w: b.width };
}
const centred = (page: Page, title: string) =>
  expect
    .poll(async () => {
      const { x, y } = await off(page, title);
      return Math.hypot(x, y);
    }, { timeout: 8000 })
    .toBeLessThan(6);
const [TASK, IDEAS, GAMES] = ['Trier les notes de la semaine', 'Idées pour Alvéa', 'Jeux vidéo'];

test('one prepares steps from what one sees or from cards, in order, and undoes', async ({ page }) => {
  await canvas(page);
  await prepare(page);
  await expect(strip(page).getByRole('button', { name: 'Présenter' })).toBeDisabled();
  await strip(page).getByRole('button', { name: 'Ajouter une étape' }).click();
  await expect(steps(page)).toHaveCount(1);
  await about(page, TASK);
  await about(page, IDEAS);
  await about(page, TASK, IDEAS);
  expect(await names(page)).toEqual(['Étape 1', TASK, IDEAS, 'Étape 4']);

  // Named, with a word for oneself, and put first.
  await steps(page).nth(3).getByRole('button', { name: /^Changer/ }).click();
  const about4 = page.getByRole('dialog', { name: 'Étape 4' });
  await about4.getByLabel('Nom').fill('Les deux');
  await about4.getByLabel('Ma note, visible de moi seul').fill('Dire d’abord pourquoi.');
  await page.getByRole('button', { name: 'Mettre avant' }).or(page.getByRole('menuitem', { name: 'Mettre avant' })).click();
  await expect.poll(() => names(page)).toEqual(['Étape 1', TASK, 'Les deux', IDEAS]);
  await page.keyboard.press('Escape');
  await expect(steps(page).nth(2).getByLabel('Avec une note')).toBeVisible();

  // By hand: the first goes last.
  const [from, to] = [(await steps(page).nth(0).boundingBox())!, (await steps(page).nth(3).boundingBox())!];
  await page.mouse.move(from.x + 60, from.y + 40);
  await page.mouse.down();
  await page.mouse.move(to.x + 60, to.y + 40, { steps: 12 });
  await page.mouse.up();
  await expect.poll(() => names(page)).toEqual([TASK, 'Les deux', IDEAS, 'Étape 4']);

  await steps(page).nth(3).getByRole('button', { name: /^Changer/ }).click();
  await page.getByRole('menuitem', { name: 'Supprimer l’étape' }).click();
  await expect(steps(page)).toHaveCount(3);
  await page.keyboard.press('Control+z');
  await expect(steps(page)).toHaveCount(4);

  // All of it is there the next time, and the cards are where they were.
  await page.waitForTimeout(400);
  await page.reload();
  await expect(page.locator('[data-testid="canvas-view"][data-ready="true"]')).toBeVisible();
  await prepare(page);
  expect(await names(page)).toEqual([TASK, 'Les deux', IDEAS, 'Étape 4']);
  await steps(page).nth(1).getByRole('button', { name: /^Changer/ }).click();
  await expect(page.getByRole('dialog', { name: 'Les deux' }).getByLabel('Ma note, visible de moi seul')).toHaveValue('Dire d’abord pourquoi.');
});

test('one presents: a touch goes on, a card opens and comes back, one looks around and goes on', async ({ page }) => {
  await canvas(page);
  await prepare(page);
  for (const t of [TASK, IDEAS, GAMES]) await about(page, t);
  await strip(page).getByRole('button', { name: 'Présenter' }).click();
  await expect(strip(page)).toBeHidden();
  await expect(page.getByRole('banner')).toBeHidden();
  await expect(page.getByRole('navigation', { name: 'Navigation principale' })).toBeHidden();
  await centred(page, TASK);
  await expect(bar(page)).toContainText('1 / 3');
  // What is not in the step steps back.
  await expect(page.locator('.react-flow__node', { has: card(page, IDEAS) })).toHaveAttribute('data-aside', '');
  await expect(page.locator('.react-flow__node', { has: card(page, TASK) })).not.toHaveAttribute('data-aside', '');

  // On what stepped back too: only what is in the step opens.
  await card(page, GAMES).click();
  await expect(page.getByTestId('context-panel')).toBeHidden();
  await centred(page, IDEAS);
  await page.keyboard.press('ArrowRight');
  await centred(page, GAMES);
  await page.keyboard.press('ArrowLeft');
  await centred(page, IDEAS);
  await page.mouse.click(640, 690);
  await centred(page, GAMES);
  await page.keyboard.press('PageUp');
  await centred(page, IDEAS);

  // Opened, then closed: at the step again.
  await card(page, IDEAS).click();
  await expect(page.getByTestId('context-panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('context-panel')).toBeHidden();
  await centred(page, IDEAS);

  // Around, slowly, then back to where one was.
  await page.mouse.move(300, 200);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(300 + i * 20, 200 + i * 8);
    await page.waitForTimeout(40);
  }
  await page.mouse.up();
  await expect(bar(page).getByRole('button', { name: 'Reprendre' })).toBeVisible();
  await expect(page.locator('[data-aside]')).toHaveCount(0);
  await bar(page).getByRole('button', { name: 'Reprendre' }).click();
  await centred(page, IDEAS);
  await expect(bar(page)).toContainText('2 / 3');

  await page.keyboard.press('Escape');
  await expect(strip(page)).toBeVisible();
  await expect(page.locator('[data-aside]')).toHaveCount(0);
  await strip(page).getByRole('button', { name: 'Fermer le voyage' }).click();
  await expect(page.getByRole('banner')).toBeVisible();
});

test('a step goes with its card, and stays where it was once the card is gone', async ({ page }) => {
  await canvas(page);
  await prepare(page);
  await about(page, TASK);
  await about(page, IDEAS);
  // Moved, the card takes its step along.
  const at = (await card(page, TASK).boundingBox())!;
  await page.mouse.move(at.x + 20, at.y + 12);
  await page.mouse.down();
  await page.mouse.move(at.x + 200, at.y - 60, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  await steps(page).nth(0).getByRole('button', { name: /^Voir/ }).click();
  await page.waitForTimeout(2600);
  const frame = (await page.locator('.step-frame').first().boundingBox())!;
  const now = (await card(page, TASK).boundingBox())!;
  const other = (await card(page, IDEAS).boundingBox())!;
  expect(Math.abs(frame.x + frame.width / 2 - now.x - now.width / 2)).toBeLessThan(3);
  expect(Math.abs(frame.y + frame.height / 2 - now.y - now.height / 2)).toBeLessThan(3);

  // In the bin, the step is still there, at the same place.
  await strip(page).getByRole('button', { name: 'Fermer le voyage' }).click();
  await card(page, TASK).click();
  await page.getByTestId('context-panel').getByRole('button', { name: /corbeille/i }).click();
  await expect(card(page, TASK)).toHaveCount(0);
  await prepare(page);
  await expect(steps(page)).toHaveCount(2);
  await steps(page).nth(0).getByRole('button', { name: /^Voir/ }).click();
  await page.waitForTimeout(2600);
  const after = (await page.locator('.step-frame').first().boundingBox())!;
  // Measured on a card that did not move: with nothing left in it, the step is seen whole, so from further.
  const still = (await card(page, IDEAS).boundingBox())!;
  const [then, since] = [other.width, still.width];
  expect(Math.abs(after.width / since - frame.width / then)).toBeLessThan(0.02);
  expect(Math.abs((after.y - still.y) / since - (frame.y - other.y) / then)).toBeLessThan(0.02);
  expect(Math.abs((after.x - still.x) / since - (frame.x - other.x) / then)).toBeLessThan(0.02);
});

test('a page opened from a step brings back to the same step', async ({ page }) => {
  await canvas(page);
  await prepare(page);
  for (const t of [TASK, IDEAS]) await about(page, t);
  await strip(page).getByRole('button', { name: 'Présenter' }).click();
  await centred(page, TASK);
  await page.keyboard.press(' ');
  await centred(page, IDEAS);
  await card(page, IDEAS).click();
  await page.getByTestId('context-panel').getByRole('button', { name: /la page$/ }).click();
  await expect(page.getByRole('banner')).toBeVisible();
  await expect(stage(page)).toBeHidden();
  await page.goBack();
  await expect(bar(page)).toContainText('2 / 2');
  await centred(page, IDEAS);
});

test('on a phone, a flick turns to the next step; it goes by itself if one wants', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await canvas(page);
  await prepare(page);
  for (const t of [TASK, IDEAS]) await about(page, t);
  const wide = (await strip(page).boundingBox())!;
  expect(wide.x >= 0 && wide.x + wide.width <= 390).toBe(true);
  await strip(page).getByRole('button', { name: /^Voyage : / }).click();
  await page.getByRole('button', { name: '3 s', exact: true }).click();
  await page.keyboard.press('Escape');
  await strip(page).getByRole('button', { name: 'Présenter' }).click();
  await centred(page, TASK);
  // The card fills the phone rather than a strip across it.
  expect((await off(page, TASK)).w).toBeGreaterThan(200);
  const touch = await context.newCDPSession(page);
  // Timed by hand: however busy the machine, it is a quick one.
  let at = Date.now() / 1000;
  const finger = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number) => touch.send('Input.dispatchTouchEvent', { type, timestamp: (at += 0.02), touchPoints: type === 'touchEnd' ? [] : [{ x, y: 640 }] });
  await finger('touchStart', 320);
  for (const x of [280, 230, 180, 130]) await finger('touchMove', x);
  await finger('touchEnd', 0);
  await centred(page, IDEAS);

  await page.keyboard.press('Home');
  await centred(page, TASK);
  await bar(page).getByRole('button', { name: /^Lecture automatique/ }).click();
  await centred(page, IDEAS);
  // At its end it stops.
  await expect(bar(page).getByRole('button', { name: /^Lecture automatique/ })).toBeAttached({ timeout: 8000 });
  await context.close();
});

test('with fewer animations, one fades from a step to the next', async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await canvas(page);
  await prepare(page);
  for (const t of [TASK, IDEAS]) await about(page, t);
  await strip(page).getByRole('button', { name: 'Présenter' }).click();
  await centred(page, TASK);
  await page.evaluate(() => {
    const seen = ((window as unknown as { seen: string[] }).seen = []) as string[];
    new MutationObserver(() => seen.push((document.querySelector('.react-flow__viewport') as HTMLElement).style.transform)).observe(document.querySelector('.react-flow__viewport')!, { attributes: true, attributeFilter: ['style'] });
  });
  await page.keyboard.press('ArrowRight');
  await centred(page, IDEAS);
  expect(new Set(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).size).toBe(1);
  await context.close();
});
