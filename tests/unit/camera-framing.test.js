import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeCameraFraming, DEFAULT_CAMERA_POS } from '../../src/render/camera-framing.js';

const viewports = [
  { name: 'desktop 1024x768', width: 1024, height: 768, safeRect: { left: 276, top: 88, right: 1024, bottom: 660 } },
  { name: 'tablet 768x1024', width: 768, height: 1024, safeRect: { left: 0, top: 100, right: 768, bottom: 910 } },
  { name: 'phone 390x844', width: 390, height: 844, safeRect: { left: 0, top: 120, right: 390, bottom: 740 } },
  { name: 'small phone 360x640', width: 360, height: 640, safeRect: { left: 0, top: 118, right: 360, bottom: 540 } },
  { name: 'landscape phone 844x390', width: 844, height: 390, safeRect: { left: 0, top: 58, right: 844, bottom: 325 } },
];

test('computeCameraFraming keeps valid offsets and fits the table inside every viewport', () => {
  const defaultDist = Math.hypot(DEFAULT_CAMERA_POS.x, DEFAULT_CAMERA_POS.y, DEFAULT_CAMERA_POS.z);
  for (const vp of viewports) {
    const framing = computeCameraFraming(vp);
    assert.ok(Number.isFinite(framing.offsetX), vp.name);
    assert.ok(Number.isFinite(framing.offsetY), vp.name);
    assert.ok(framing.fitDistance >= defaultDist - 1e-6 && framing.fitDistance <= 48, vp.name);
    assert.ok(framing.maxDistance >= 36 && framing.maxDistance > framing.fitDistance, vp.name);
    assert.ok(framing.position.y > 0 && framing.position.z > 0, vp.name);
  }

  // Opening a left sidebar shifts offsetX negative so the table shifts right into safeRect.
  const openSidebar = computeCameraFraming(viewports[0]);
  assert.ok(openSidebar.offsetX < 0);

  // Portrait phone needs a greater distance than desktop to fit full table width.
  const phone = computeCameraFraming(viewports[2]);
  const desktop = computeCameraFraming({ width: 1024, height: 768 });
  assert.ok(phone.fitDistance > desktop.fitDistance);
});
