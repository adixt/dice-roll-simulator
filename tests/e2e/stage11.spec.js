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
  await expect(page.locator('#loading')).toBeHidden();
  await expect(page.locator('#historyList li')).toHaveCount(1);
}

async function isHitTarget(page, selector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return { ok: false, reason: 'missing' };
    el.scrollIntoView({ block: 'center', inline: 'center' });
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return { ok: false, reason: 'empty' };
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const hit = document.elementFromPoint(cx, cy);
    return {
      ok: Boolean(hit && (hit === el || el.contains(hit))),
      hitTag: hit?.tagName,
      hitId: hit?.id,
      hitText: hit?.textContent?.slice(0, 30),
    };
  }, selector);
}

test('responsive viewports keep canvas clear, drawer skin buttons clickable, and touch remove working', async ({ page }) => {
  const sizes = [
    { width: 360, height: 640 },
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 844, height: 390 },
  ];

  await openSimulator(page);
  for (const size of sizes) {
    await page.setViewportSize(size);
    await expect(page.locator('#sidePanel')).toHaveClass(/collapsed/);

    const centerTag = await page.evaluate(
      ({ w, h }) => document.elementFromPoint(w / 2, h / 2)?.tagName,
      { w: size.width, h: size.height }
    );
    expect(centerTag, `center should hit CANVAS at ${size.width}x${size.height}`).toBe('CANVAS');

    for (const sel of ['#btnRoll', '#result', '#btnTorch', '#btnResetCamera', '#btnPanelToggle']) {
      const check = await isHitTarget(page, sel);
      expect(check.ok, `${sel} blocked at ${size.width}x${size.height}: ${JSON.stringify(check)}`).toBe(true);
    }

    await page.locator('#btnPanelToggle').click();
    await expect(page.locator('#sidePanel')).not.toHaveClass(/collapsed/);
    for (const skin of ['felt', 'oak', 'stone', 'ice']) {
      const sel = `#skinBtns button[data-skin="${skin}"]`;
      await expect.poll(async () => (await isHitTarget(page, sel)).ok, {
        message: `${sel} blocked at ${size.width}x${size.height}`,
      }).toBe(true);
    }
    await page.locator('#btnPanelClose').click();
    await expect(page.locator('#sidePanel')).toHaveClass(/collapsed/);
  }

  // Simulate orientation switch 390x844 -> 844x390 -> 390x844 and verify clicking Kamień + remove K6.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.setViewportSize({ width: 844, height: 390 });
  await page.locator('#btnPanelToggle').click();
  await page.locator('#skinBtns button[data-skin="stone"]').click();
  await expect(page.locator('#skinBtns button[data-skin="stone"]')).toHaveClass(/active/);
  await page.locator('#btnPanelClose').click();

  await page.setViewportSize({ width: 390, height: 844 });
  const k6Badge = page.locator('.die-btn[data-type="K6"] .badge');
  await expect(k6Badge).toHaveText('1');
  const removeK6 = page.locator('button[aria-label="Usuń K6"]');
  await removeK6.click();
  await expect(k6Badge).toHaveCount(0);
});

test('table-plane swipe aligns arrow and launch direction after 90 and 180 deg rotation, Escape cancels, and reset restores camera', async ({ page }) => {
  await openSimulator(page);
  await page.locator('#btnTorch').click();
  await expect(page.locator('#btnTorch')).toHaveAttribute('aria-pressed', 'false');

  for (const deg of [90, 180]) {
    const yaw = (deg * Math.PI) / 180;
    await page.evaluate((rad) => {
      window.__diceSim.stage.setCameraOrbitAngles(rad, 0.52, 19);
    }, yaw);
    await page.waitForTimeout(100);

    const historyBefore = await page.locator('#historyList li').count();
    const box = await page.locator('canvas').boundingBox();
    const startX = box.x + box.width * 0.55;
    const startY = box.y + box.height * 0.5;
    const endX = startX + 90;
    const endY = startY - 70;

    // Preview arrow aligns with drag direction, and Escape cancels cleanly.
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(endX, endY, { steps: 5 });
    await expect(page.locator('#swipePreview')).toBeVisible();
    const arrow = await page.evaluate(() => {
      const shaft = document.getElementById('swipeShaft');
      const head = document.getElementById('swipeHead');
      const tip = head.getAttribute('points').split(' ')[0].split(',').map(Number);
      return {
        x1: Number(shaft.getAttribute('x1')),
        y1: Number(shaft.getAttribute('y1')),
        x2: tip[0],
        y2: tip[1],
      };
    });
    const dragLen = Math.hypot(endX - startX, endY - startY);
    const arrowLen = Math.hypot(arrow.x2 - arrow.x1, arrow.y2 - arrow.y1);
    const arrowDot = ((endX - startX) / dragLen) * ((arrow.x2 - arrow.x1) / arrowLen)
      + ((endY - startY) / dragLen) * ((arrow.y2 - arrow.y1) / arrowLen);
    expect(arrowDot, `arrow misalignment at ${deg} deg`).toBeGreaterThan(0.85);

    await page.keyboard.press('Escape');
    await expect(page.locator('#swipePreview')).toBeHidden();
    await page.mouse.up();
    await page.waitForTimeout(120);
    await expect(page.locator('#historyList li')).toHaveCount(historyBefore);

    // Real swipe launches dice along the projected arrow direction.
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(endX, endY, { steps: 5 });
    await page.mouse.up();
    const velAlignment = await page.evaluate(() => {
      const { sim, stage } = window.__diceSim;
      const die = sim.activeDice[0];
      const v = die.body.linvel();
      const origin = die.body.translation();
      const p0 = { x: origin.x, y: 0, z: origin.z };
      const p1 = { x: origin.x + v.x * 0.1, y: 0, z: origin.z + v.z * 0.1 };
      const cam = stage.camera;
      const project = (pt) => {
        const clone = cam.position.clone().set(pt.x, pt.y, pt.z).project(cam);
        return { x: (clone.x * 0.5 + 0.5) * innerWidth, y: (-clone.y * 0.5 + 0.5) * innerHeight };
      };
      const s0 = project(p0);
      const s1 = project(p1);
      return { dx: s1.x - s0.x, dy: s1.y - s0.y };
    });
    const velLen = Math.hypot(velAlignment.dx, velAlignment.dy);
    const velDot = ((endX - startX) / dragLen) * (velAlignment.dx / velLen)
      + ((endY - startY) / dragLen) * (velAlignment.dy / velLen);
    expect(velDot, `launch velocity misaligned at ${deg} deg`).toBeGreaterThan(0.7);
    await expect(page.locator('#historyList li')).toHaveCount(historyBefore + 1);
  }

  await page.locator('#btnResetCamera').click();
  const camX = await page.evaluate(() => Math.abs(window.__diceSim.stage.camera.position.x));
  expect(camX).toBeLessThan(0.1);
});

test('camera gestures (right-drag, Alt+left, and 2-finger touch during torch) leave zero fire and zero rolls', async ({ page }) => {
  await openSimulator(page);
  await page.getByRole('button', { name: 'Lód', exact: true }).click();
  await expect(page.locator('#stTemp')).toHaveText('22°C');
  await expect(page.locator('#stChar')).toHaveText('0.0%');
  await expect(page.locator('#btnTorch')).toHaveAttribute('aria-pressed', 'true');
  const historyBefore = await page.locator('#historyList li').count();

  // Right-mouse drag
  await page.mouse.move(520, 420);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(620, 320, { steps: 4 });
  await page.mouse.up({ button: 'right' });

  // Alt + Left-mouse drag
  await page.keyboard.down('Alt');
  await page.mouse.move(520, 420);
  await page.mouse.down();
  await page.mouse.move(430, 310, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Alt');

  // Real 2-finger touch takeover via CDP while torch is active (both fingers in one touchStart
  // to avoid >150ms software-WebGL CDP round-trip delay exceeding TOUCH_TORCH_DELAY_MS).
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [
      { x: 500, y: 420, id: 1 },
      { x: 560, y: 420, id: 2 },
    ],
  });
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [
      { x: 520, y: 360, id: 1 },
      { x: 580, y: 360, id: 2 },
    ],
  });
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [],
  });
  await cdp.detach();

  await page.waitForTimeout(300);
  await expect(page.locator('#stTemp')).toHaveText('22°C');
  await expect(page.locator('#stChar')).toHaveText('0.0%');
  await expect(page.locator('#historyList li')).toHaveCount(historyBefore);
});

test('accessibility: Space on button activates it, scene shortcuts ignore repeat, live region announces, reduced motion toggles', async ({ page }) => {
  await openSimulator(page);
  const history = page.locator('#historyList li');
  await expect(history).toHaveCount(1);

  // Space on focused #btnMute must toggle mute instead of rolling.
  const muteBtn = page.locator('#btnMute');
  await muteBtn.focus();
  await page.keyboard.press('Space');
  await expect(muteBtn).toHaveText('🔇');
  await page.waitForTimeout(150);
  await expect(history).toHaveCount(1);
  await page.keyboard.press('Space');
  await expect(muteBtn).toHaveText('🔊');

  // Repeated Space on focused canvas is ignored.
  const canvas = page.locator('canvas');
  await canvas.focus();
  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', repeat: true, bubbles: true, cancelable: true }));
  });
  await page.waitForTimeout(120);
  await expect(history).toHaveCount(1);

  // Live announcer receives final result after scene-context Space roll.
  await page.keyboard.press('Space');
  await expect(history).toHaveCount(2);
  await expect.poll(async () => (await page.locator('#rollAnnouncer').textContent())?.trim() || '').not.toBe('');

  // Reduced motion toggle updates aria-pressed and body class.
  const motionBtn = page.locator('#btnReduceMotion');
  await expect(motionBtn).toHaveAttribute('aria-pressed', 'false');
  await motionBtn.click();
  await expect(motionBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('body')).toHaveClass(/reduced-motion/);
});
