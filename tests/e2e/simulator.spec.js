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

async function swipeRoll(page) {
  const { x, y, width, height } = await page.locator('canvas').boundingBox();
  const start = { x: x + width * 0.5, y: y + height * 0.62 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 70, start.y - 80, { steps: 5 });
  await page.mouse.up();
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

test('the materials panel drawer and roll controls stay usable on a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSimulator(page);

  const centerTag = await page.evaluate(() => document.elementFromPoint(195, 422)?.tagName);
  expect(centerTag).toBe('CANVAS');
  await expect(page.locator('#sidePanel')).toHaveClass(/collapsed/);

  const toolbar = await page.locator('.hud-top').boundingBox();
  const actions = await page.locator('.hud-bottom').boundingBox();
  expect(actions.y + actions.height).toBeLessThanOrEqual(844);
  await expect(page.getByRole('button', { name: 'K100', exact: true })).toBeVisible();

  await page.locator('#btnPanelToggle').click();
  await expect(page.locator('#sidePanel')).not.toHaveClass(/collapsed/);
  const panel = await page.locator('#sidePanel').boundingBox();
  expect(panel.y).toBeGreaterThanOrEqual(toolbar.y + toolbar.height);
});

test('pool controls cap at 12, materials update telemetry, mute toggles and keyboard rolls work', async ({ page }) => {
  await openSimulator(page);
  await page.getByRole('button', { name: 'Kamień', exact: true }).click();

  const k6Btn = page.locator('.die-btn[data-type="K6"]');
  await k6Btn.click();
  await expect(k6Btn.locator('.badge')).toHaveText('2');
  await k6Btn.click({ button: 'right' });
  await expect(k6Btn.locator('.badge')).toHaveText('1');

  for (let i = 0; i < 10; i++) await k6Btn.click();
  await expect(k6Btn.locator('.badge')).toHaveText('9');
  await page.getByRole('button', { name: '1×K20', exact: true }).click();
  await expect(page.locator('#historyList li')).toHaveCount(2);

  await page.getByRole('button', { name: 'Metal (3.6×)', exact: true }).click();
  await expect(page.locator('#telMass')).toHaveText('4.30');
  await expect(page.locator('#historyList li')).toHaveCount(3);

  await page.getByRole('button', { name: 'Guma', exact: true }).click();
  await expect(page.locator('#telMass')).toHaveText('0.85');
  await expect(page.locator('#historyList li')).toHaveCount(4);

  const muteBtn = page.locator('#btnMute');
  await expect(muteBtn).toHaveText('🔊');
  await muteBtn.click();
  await expect(muteBtn).toHaveText('🔇');
  await muteBtn.click();
  await expect(muteBtn).toHaveText('🔊');

  await page.locator('canvas').focus();
  await page.keyboard.press('Space');
  await expect(page.locator('#historyList li')).toHaveCount(5);
  await page.keyboard.press('KeyW');
  await expect(page.locator('#historyList li')).toHaveCount(6);
});

test('flaming gesture roll records history and chars the table with torch disabled', async ({ page }) => {
  await openSimulator(page);
  const damage = page.locator('#stChar');
  await page.getByRole('button', { name: /Odnów stół/ }).click();
  await expect(damage).toHaveText('0.0%');

  const flamingBtn = page.locator('#btnFlamingRoll');
  const torchBtn = page.locator('#btnTorch');
  await flamingBtn.click();
  await expect(flamingBtn).toHaveAttribute('aria-pressed', 'true');
  await torchBtn.click();
  await expect(torchBtn).toHaveAttribute('aria-pressed', 'false');

  await swipeRoll(page);
  await expect(page.locator('#historyList li')).toHaveCount(2);
  await expect.poll(async () => Number.parseFloat(await damage.textContent())).toBeGreaterThan(0);
});

test('history drawer toggles inert and aria-expanded cleanly', async ({ page }) => {
  await openSimulator(page);
  const toggle = page.locator('#btnHistToggle');
  const drawer = page.locator('#historyBox');

  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(drawer).toHaveAttribute('inert', '');

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(drawer).not.toHaveAttribute('inert', '');

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(drawer).toHaveAttribute('inert', '');
});

test('thermal view exposes heat, a held torch opens the ice and renewal closes it', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#loading')).toBeHidden();
  await page.getByRole('button', { name: 'Wyczyść', exact: true }).click();
  await page.getByRole('button', { name: 'Lód', exact: true }).click();
  const thermal = page.getByRole('button', { name: /Termowizja/ });
  const temperature = page.locator('#stTemp');
  const openings = page.locator('#stHoles');
  const patch = { x: 620, y: 430, width: 14, height: 14 };

  const coldIce = await page.screenshot({ clip: patch });
  await thermal.click();
  await expect(thermal).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await page.screenshot({ clip: patch })).equals(coldIce)).toBe(false);

  await page.mouse.move(patch.x, patch.y);
  await page.mouse.down();
  try {
    await expect.poll(async () => parseInt(await temperature.textContent(), 10)).toBeGreaterThan(22);
    await expect.poll(async () => parseFloat(await openings.textContent())).toBeGreaterThan(0);
  } finally {
    await page.mouse.up();
  }
  await expect(page.locator('#stBurn')).toHaveText('0.0%');
  await page.getByRole('button', { name: /Odnów stół/ }).click();
  await expect(temperature).toHaveText('22°C');
  await expect(openings).toHaveText('0.0%');

  await page.keyboard.down('Alt');
  await page.mouse.move(620, 580);
  await page.mouse.down();
  await page.mouse.move(620, 280, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await expect(temperature).toHaveText('22°C');
  await expect(page.locator('#result')).toHaveText('Pusta pula');

  await thermal.click();
  await expect(thermal).toHaveAttribute('aria-pressed', 'false');
});

test('the sand demo uses both materials and a burned ring drains sand into the abyss', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#loading')).toBeHidden();
  const demo = page.getByRole('button', { name: 'Próba piasku' });
  const volume = page.locator('#stSand');
  const islands = page.locator('#stIslands');

  await demo.click();
  await expect(demo).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#togSand')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#telMass')).toHaveText('1.20–4.30');
  await expect(volume).toHaveText('100%');
  await expect(page.locator('#historyList .h-sub').first()).toHaveText(/^K12:\d+, K20:\d+$/);

  await page.getByRole('button', { name: 'Wyczyść', exact: true }).click();
  await page.getByRole('button', { name: 'Filc', exact: true }).click();
  const ring = page.getByRole('button', { name: /Podpal pierścień/ });
  await ring.click();
  await expect(ring).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => Number(await islands.textContent())).toBeGreaterThan(0);
  await expect.poll(async () => parseInt(await volume.textContent(), 10)).toBeLessThan(98);
  await expect(ring).toHaveAttribute('aria-pressed', 'false');

  await page.getByRole('button', { name: /Odnów stół/ }).click();
  await expect(islands).toHaveText('0');
  await expect(page.locator('#stPunch')).toHaveText('0');
  await expect(page.locator('#stHoles')).toHaveText('0.0%');
  await expect(volume).toHaveText('100%');
});
