import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { computeTableSwipe } from '../../src/input/pointer-controller.js';

const BOUNDS = { left: 0, top: 0, width: 1024, height: 768 };

function makeCameraAtYaw(yawRad, polarRad = 0.55, distance = 18) {
  const camera = new THREE.PerspectiveCamera(42, BOUNDS.width / BOUNDS.height, 0.1, 100);
  camera.position.set(
    distance * Math.sin(polarRad) * Math.sin(yawRad),
    distance * Math.cos(polarRad),
    distance * Math.sin(polarRad) * Math.cos(yawRad)
  );
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  return camera;
}

test('computeTableSwipe aligns world direction with screen swipe at 0, 90, 180, and 270 deg camera yaw', () => {
  const start = { x: 512, y: 384 };
  const rightDrag = { x: 640, y: 384 };
  const upDrag = { x: 512, y: 260 };

  for (const deg of [0, 90, 180, 270]) {
    const yaw = (deg * Math.PI) / 180;
    const camera = makeCameraAtYaw(yaw);
    const forward = new THREE.Vector3();
    camera.getWorldDirection(forward);
    forward.y = 0;
    forward.normalize();
    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();

    const rSwipe = computeTableSwipe({ startClient: start, endClient: rightDrag, bounds: BOUNDS, camera });
    const rLen = Math.hypot(rSwipe.dirX, rSwipe.dirZ);
    const rDot = (rSwipe.dirX / rLen) * right.x + (rSwipe.dirZ / rLen) * right.z;
    assert.ok(rDot > 0.98, `right drag at ${deg} deg misaligned: dot=${rDot}`);
    assert.ok(rSwipe.endX > rSwipe.startX, `arrow preview should point right at ${deg} deg`);

    const uSwipe = computeTableSwipe({ startClient: start, endClient: upDrag, bounds: BOUNDS, camera });
    const uLen = Math.hypot(uSwipe.dirX, uSwipe.dirZ);
    const uDot = (uSwipe.dirX / uLen) * forward.x + (uSwipe.dirZ / uLen) * forward.z;
    assert.ok(uDot > 0.98, `up drag at ${deg} deg misaligned: dot=${uDot}`);
    assert.ok(uSwipe.endY < uSwipe.startY, `arrow preview should point up at ${deg} deg`);
  }
});

test('computeTableSwipe clamps speed gain at near-horizontal grazing angles', () => {
  const grazingCamera = makeCameraAtYaw(0, 1.48, 18);
  const swipe = computeTableSwipe({
    startClient: { x: 512, y: 390 },
    endClient: { x: 512, y: 310 },
    bounds: BOUNDS,
    camera: grazingCamera,
    maxSpeed: 18,
  });
  const screenSpeed = Math.min(18, 80 * 0.055);
  assert.ok(swipe.speed > 0);
  assert.ok(swipe.speed <= screenSpeed * 1.35 + 1e-6);
  assert.ok(swipe.speed <= 18);
  assert.ok(swipe.normalizedStrength > 0 && swipe.normalizedStrength <= 1);
});
