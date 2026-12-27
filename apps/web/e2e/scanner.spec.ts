import { expect, test, type Page } from '@playwright/test';
import { goInto, look } from './nav';

/** A paper page made into a picture of a notebook (decision 0054). */

test.use({ permissions: ['camera'] });

const screen = (page: Page) => page.getByTestId('sheet-screen');
const scanner = (page: Page) => page.getByTestId('scanner');

async function openScanner(page: Page) {
  await page.goto('/');
  await goInto(page, 'Personnel');
  await look(page, 'Pages');
  await page.getByRole('button', { name: 'Page blanche', exact: true }).click();
  await screen(page).getByRole('button', { name: 'Image', exact: true }).click();
  await screen(page).getByRole('button', { name: 'Scanner', exact: true }).click();
  await expect(scanner(page)).toBeVisible();
}

/** Where an A4 is in the first photo, in parts of it: leaning a little, a little turned. */
const SEEN = [[0.2481, 0.1991], [0.8017, 0.2202], [0.8315, 0.8727], [0.112, 0.837]] as const;
/** What a phone takes of an A4 page on a table: lines, a black square in the middle, and the lamp in it. One photo for each spot. */
const photos = (page: Page, spots: ([number, number] | null)[]) =>
  page.evaluate(
    ({ spots, seen }) => {
      const [W, H] = [900, 1200];
      return spots.map((spot, k) => {
        const slide = [0, -0.03, 0.03, 0.01, -0.01][k]!;
        const [a, b, c, d] = seen.map(([x, y], i) => ({ x: x + slide, y: y + slide * (i > 1 ? 0.4 : -0.3) })) as unknown as [DOMPoint, DOMPoint, DOMPoint, DOMPoint];
        const [dx1, dx2, dx3, dy1, dy2, dy3] = [b.x - c.x, d.x - c.x, a.x - b.x + c.x - d.x, b.y - c.y, d.y - c.y, a.y - b.y + c.y - d.y];
        const den = dx1 * dy2 - dx2 * dy1;
        const [g, h] = [(dx3 * dy2 - dx2 * dy3) / den, (dx1 * dy3 - dx3 * dy1) / den];
        const m = new DOMMatrix([b.x - a.x + g * b.x, b.y - a.y + g * b.y, 0, g, d.x - a.x + h * d.x, d.y - a.y + h * d.y, 0, h, 0, 0, 1, 0, a.x, a.y, 0, 1]).inverse();
        const canvas = document.createElement('canvas');
        [canvas.width, canvas.height] = [W, H];
        const context = canvas.getContext('2d')!;
        const image = context.createImageData(W, H);
        for (let y = 0, o = 0; y < H; y++)
          for (let x = 0; x < W; x++, o += 4) {
            const p = m.transformPoint({ x: x / W, y: y / H });
            const [u, v] = [p.x / p.w, p.y / p.w];
            let tone = 58 + 8 * Math.sin(x / 9 + Math.sin(y / 50));
            if (u > 0 && u < 1 && v > 0 && v < 1) {
              const line = Math.floor(v * 40);
              const word = u > 0.1 && u < 0.9 && line > 2 && line < 37 && (v * 40) % 1 < 0.45 && Math.sin(u * 90 + line * 7) + Math.sin(u * 37 + line * 3) > -0.2;
              const square = Math.abs(u - 0.5) < 0.08 && Math.abs(v - 0.5) < 0.05;
              tone = square ? 30 : word ? 60 : 205 - 50 * u;
              if (spot) tone += 230 * Math.exp(-((u - spot[0]) ** 2 + ((v - spot[1]) * 1.4) ** 2) / (2 * 0.05 ** 2));
            }
            image.data.set([tone, tone * 0.97, tone * 0.9, 255], o);
          }
        context.putImageData(image, 0, 0);
        return canvas.toDataURL('image/jpeg', 0.92).split(',')[1]!;
      });
    },
    { spots, seen: SEEN.map(([x, y]) => [x, y] as const) },
  );
const files = (images: string[]) => images.map((data, i) => ({ name: `IMG_${i}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(data, 'base64') }));

/** How light the picture laid on the page is there. */
const laid = (page: Page, u: number, v: number) =>
  screen(page).locator('.sheet-picture img').evaluate(
    (image: HTMLImageElement, [u, v]) => {
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [image.naturalWidth, image.naturalHeight];
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      return context.getImageData(Math.round(u! * canvas.width), Math.round(v! * canvas.height), 1, 1).data[0]!;
    },
    [u, v],
  );
const lay = async (page: Page) => {
  await scanner(page).getByRole('button', { name: 'Poser sur la page' }).click();
  await expect(scanner(page)).toBeHidden();
  await expect(screen(page).locator('.sheet-picture img')).toBeVisible();
};

test('a page taken in photo is found, straightened, whitened and laid on the page', async ({ page }) => {
  await openScanner(page);
  // Nothing of it is there before one scans.
  expect(await page.evaluate(() => performance.getEntriesByType('resource').map((r) => r.name).filter((n) => /opencv/.test(n)))).toEqual([]);
  await scanner(page).getByLabel('Choisir', { exact: true }).setInputFiles(files(await photos(page, [null])));
  await expect(scanner(page).getByText('Ajuste les coins s’il le faut.')).toBeVisible();

  // Each corner is on the one of the page.
  const photo = (await scanner(page).getByAltText('La photo prise').boundingBox())!;
  const spot = async (name: string) => {
    const box = (await scanner(page).getByRole('button', { name }).boundingBox())!;
    return [(box.x + box.width / 2 - photo.x) / photo.width, (box.y + box.height / 2 - photo.y) / photo.height] as const;
  };
  for (const [i, name] of ['Coin en haut à gauche', 'Coin en haut à droite', 'Coin en bas à droite', 'Coin en bas à gauche'].entries()) {
    const [x, y] = await spot(name);
    expect(Math.hypot(x - SEEN[i]![0], y - SEEN[i]![1])).toBeLessThan(0.012);
  }
  // By hand, then with the keys.
  const corner = scanner(page).getByRole('button', { name: 'Coin en haut à gauche' });
  const box = (await corner.boundingBox())!;
  await page.mouse.move(box.x + 28, box.y + 28);
  await page.mouse.down();
  await page.mouse.move(box.x + 48, box.y + 38, { steps: 3 });
  await page.mouse.up();
  const moved = await spot('Coin en haut à gauche');
  expect((moved[0] - SEEN[0][0]) * photo.width).toBeGreaterThan(14);
  await page.keyboard.press('Shift+ArrowLeft');
  expect((await spot('Coin en haut à gauche'))[0]).toBeLessThan(moved[0]);
  await page.mouse.move(box.x + 48 - 0.02 * photo.width, box.y + 38);
  await page.mouse.down();
  await page.mouse.move(box.x + 28, box.y + 28, { steps: 3 });
  await page.mouse.up();

  await scanner(page).getByRole('button', { name: 'Redresser' }).click();
  await expect(scanner(page).getByRole('button', { name: 'Page', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await scanner(page).getByRole('button', { name: 'Photo', exact: true }).click();
  await expect(scanner(page).getByRole('button', { name: 'Photo', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await scanner(page).getByRole('button', { name: 'Page', exact: true }).click();
  await expect(scanner(page).getByRole('button', { name: 'Page', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await lay(page);
  // An A4, whole: its paper is white on both sides, though the lamp was on the left.
  const ratio = await screen(page).locator('.sheet-picture img').evaluate((i: HTMLImageElement) => i.naturalWidth / i.naturalHeight);
  expect(ratio).toBeGreaterThan(0.69);
  expect(ratio).toBeLessThan(0.725);
  const frame = (await screen(page).locator('.sheet-picture').boundingBox())!;
  expect(frame.width / frame.height).toBeCloseTo(ratio, 1);
  for (const u of [0.05, 0.95]) expect(await laid(page, u, 0.5)).toBeGreaterThan(235);
  expect(await laid(page, 0.5, 0.5)).toBeLessThan(70);
});

test('five photos of a page make one without the reflection', async ({ page }) => {
  await openScanner(page);
  await scanner(page).getByRole('button', { name: 'Sans reflets, 5 photos' }).click();
  const taken = await photos(page, [[0.5, 0.5], [0.3, 0.45], [0.72, 0.52], [0.5, 0.25], [0.48, 0.78]]);
  await scanner(page).getByLabel('Choisir', { exact: true }).setInputFiles(files(taken));
  await scanner(page).getByRole('button', { name: 'Enlever les reflets' }).click();
  await expect(scanner(page).getByText('Résultat')).toBeVisible({ timeout: 40_000 });
  // All five served.
  await expect(scanner(page).getByText(/ont servi|a servi/)).toHaveCount(0);
  await lay(page);
  // The lamp was right on the black square of the first one.
  expect(await laid(page, 0.5, 0.5)).toBeLessThan(80);
});

test('a photo is taken, and the camera is let go of', async ({ page }) => {
  await openScanner(page);
  await scanner(page).getByRole('button', { name: 'Utiliser la caméra' }).click();
  const shoot = scanner(page).getByRole('button', { name: 'Prendre la photo' });
  await expect(shoot).toBeVisible();
  const track = await scanner(page).locator('video').evaluateHandle((v: HTMLVideoElement) => (v.srcObject as MediaStream).getVideoTracks()[0]!);
  expect(await track.evaluate((t) => t.readyState)).toBe('live');
  await shoot.click();
  await expect(scanner(page).getByAltText('La photo prise')).toBeVisible();
  expect(await track.evaluate((t) => t.readyState)).toBe('ended');
  // One step back at a time, and out of the scanner alone.
  await page.keyboard.press('Escape');
  await expect(scanner(page).getByRole('group', { name: 'Combien de photos' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(scanner(page)).toBeHidden();
  await expect(screen(page)).toHaveAttribute('data-mode', 'edit');
});
