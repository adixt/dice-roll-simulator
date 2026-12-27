import { expect, test as base } from '@playwright/test';

const test = base.extend({
  page: async ({ page, baseURL }, use) => {
    const errors = [];
    const origin = new URL(baseURL).origin;
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error' && /shader|webgl/i.test(message.text())) errors.push(message.text());
    });
    page.on('request', request => {
      const { protocol, origin: requestOrigin } = new URL(request.url());
      if (['http:', 'https:'].includes(protocol) && requestOrigin !== origin) errors.push(`Unexpected request: ${request.url()}`);
    });
    await use(page);
    expect(errors).toEqual([]);
  },
});

async function openSimulator(page) {
  await page.goto('./');
  await expect(page.locator('canvas')).toBeVisible();
  await expect(page.locator('#historyList li')).toHaveCount(1);
}

async function paintTable(page, withShift = false) {
  const { x, y, width, height } = await page.locator('canvas').boundingBox();
  const start = { x: x + width * 0.61, y: y + height * 0.56 };
  if (withShift) await page.keyboard.down('Shift');
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 24, start.y, { steps: 4 });
  await page.mouse.up();
  if (withShift) await page.keyboard.up('Shift');
}

test('a K100 roll records the modifier captured at launch', async ({ page }) => {
  await openSimulator(page);
  await expect(page.locator('#historyList li .h-sub').first()).toHaveText(/^K6:[1-6], K8:[1-8], K12:\d+, K20:\d+$/);

  await page.getByRole('button', { name: 'Zwiększ modyfikator' }).click();
  await page.getByRole('button', { name: 'K100', exact: true }).click();
  await page.getByRole('button', { name: 'Zmniejsz modyfikator' }).click();
  await expect(page.locator('#modLabel')).toHaveText('Mod: +0');

  await page.getByRole('button', { name: /Historia/ }).click();
  const history = page.locator('#historyList li');
  await expect(history).toHaveCount(2);
  const entry = history.first();
  const detail = await entry.locator('.h-sub').textContent();
  const faces = detail.match(/^K10:([0-9]), K%:(00|[1-9]0)$/);
  expect(faces).not.toBeNull();
  const [, unit, tens] = faces;
  const value = (Number(unit) + Number(tens)) || 100;
  await expect(page.locator('#result')).toHaveText(`K100: ${value + 1} (${tens}+${unit} → ${value}+1)`);
  await expect(entry.locator('.h-top')).toHaveText(`1K10+1K%+1= ${value + 1}`);

  await page.getByRole('button', { name: 'Wyczyść', exact: true }).click();
  await expect(page.locator('#result')).toHaveText('Pusta pula');
  await expect(history).toHaveCount(2);
});

test('the torch chars wood, melts ice and works with combined weather', async ({ page }) => {
  await openSimulator(page);
  const reset = page.getByRole('button', { name: /Odnów stół/ });
  const burning = page.locator('#stBurn');
  const damage = page.locator('#stChar');

  await reset.click();
  await expect(damage).toHaveText('0.0%');
  await paintTable(page);
  await expect.poll(async () => Number.parseFloat(await burning.textContent())).toBeGreaterThan(0);
  await expect.poll(async () => Number.parseFloat(await damage.textContent())).toBeGreaterThan(0);

  const baseline = await page.locator('#telRest').textContent();
  const weather = ['togWind', 'togRain', 'togSand'].map(id => page.locator(`#${id}`));
  for (const toggle of weather) await toggle.click();
  for (const toggle of weather) await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#telRest')).not.toHaveText(baseline);
  for (const toggle of weather) await toggle.click();
  await expect(page.locator('#telRest')).toHaveText(baseline);

  await page.getByRole('button', { name: 'Lód', exact: true }).click();
  await expect(damage).toHaveText('0.0%');
  await page.getByRole('button', { name: /Pochodnia/ }).click();
  await paintTable(page, true);
  await expect.poll(async () => Number.parseFloat(await damage.textContent())).toBeGreaterThan(0);
  await expect(burning).toHaveText('0.0%');
  await reset.click();
  await expect(damage).toHaveText('0.0%');
  await expect(page.locator('#historyList li')).toHaveCount(1);
});

test('the materials panel and roll controls stay usable on a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSimulator(page);

  const toolbar = await page.locator('.hud-top').boundingBox();
  const panel = await page.locator('.panel').boundingBox();
  const actions = await page.locator('.hud-bottom').boundingBox();
  expect(toolbar.y + toolbar.height).toBeLessThan(panel.y);
  expect(panel.y + panel.height).toBeLessThanOrEqual(actions.y);
  expect(actions.y + actions.height).toBeLessThanOrEqual(844);
  await expect(page.getByRole('button', { name: 'K100', exact: true })).toBeVisible();
});
