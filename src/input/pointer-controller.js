import * as THREE from 'three';

const TABLE_PLANE = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const WORLD_UP = new THREE.Vector3(0, 1, 0);
const MAX_PLANE_HIT_RADIUS = 45;

function toNdc(clientX, clientY, bounds, out) {
  out.set(
    ((clientX - bounds.left) / Math.max(1, bounds.width)) * 2 - 1,
    1 - ((clientY - bounds.top) / Math.max(1, bounds.height)) * 2
  );
  return out;
}

function projectToClient(worldPoint, bounds, camera) {
  const projected = worldPoint.clone().project(camera);
  if (!Number.isFinite(projected.x) || !Number.isFinite(projected.y) || projected.z < -1 || projected.z > 1) {
    return null;
  }
  return {
    x: bounds.left + (projected.x * 0.5 + 0.5) * bounds.width,
    y: bounds.top + (-projected.y * 0.5 + 0.5) * bounds.height,
  };
}

export function computeTableSwipe({
  startClient,
  endClient,
  bounds,
  camera,
  maxSpeed = 18,
}) {
  const screenDx = endClient.x - startClient.x;
  const screenDy = endClient.y - startClient.y;
  const screenDist = Math.hypot(screenDx, screenDy);
  if (screenDist < 1e-4) {
    return {
      startX: startClient.x,
      startY: startClient.y,
      endX: endClient.x,
      endY: endClient.y,
      dirX: 0,
      dirZ: 0,
      speed: 0,
      normalizedStrength: 0,
      screenDx: 0,
      screenDy: 0,
      usedPlane: false,
    };
  }

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const startHit = new THREE.Vector3();
  const endHit = new THREE.Vector3();

  raycaster.setFromCamera(toNdc(startClient.x, startClient.y, bounds, ndc), camera);
  const hasStartHit = Boolean(raycaster.ray.intersectPlane(TABLE_PLANE, startHit))
    && Math.hypot(startHit.x, startHit.z) <= MAX_PLANE_HIT_RADIUS;

  raycaster.setFromCamera(toNdc(endClient.x, endClient.y, bounds, ndc), camera);
  const hasEndHit = Boolean(raycaster.ray.intersectPlane(TABLE_PLANE, endHit))
    && Math.hypot(endHit.x, endHit.z) <= MAX_PLANE_HIT_RADIUS;

  const screenSpeed = Math.min(maxSpeed, screenDist * 0.055);
  let ux = 0;
  let uz = -1;
  let speed = screenSpeed;
  let usedPlane = false;

  if (hasStartHit && hasEndHit) {
    const wx = endHit.x - startHit.x;
    const wz = endHit.z - startHit.z;
    const worldDist = Math.hypot(wx, wz);
    if (worldDist > 1e-4) {
      ux = wx / worldDist;
      uz = wz / worldDist;
      const planeSpeed = Math.min(maxSpeed, worldDist * 2.4);
      // Clamp gain at near-horizontal viewing angles so small drags never explode in speed.
      speed = Math.min(planeSpeed, screenSpeed * 1.35);
      usedPlane = true;
    }
  }

  if (!usedPlane) {
    const forward = new THREE.Vector3();
    camera.getWorldDirection(forward);
    forward.y = 0;
    if (forward.lengthSq() < 1e-6) forward.set(0, 0, -1);
    else forward.normalize();
    const right = new THREE.Vector3().crossVectors(forward, WORLD_UP).normalize();
    const wx = right.x * screenDx + forward.x * -screenDy;
    const wz = right.z * screenDx + forward.z * -screenDy;
    const worldDist = Math.hypot(wx, wz);
    if (worldDist > 1e-4) {
      ux = wx / worldDist;
      uz = wz / worldDist;
    }
  }

  const normalizedStrength = maxSpeed > 0 ? Math.min(1, speed / maxSpeed) : 0;
  let arrowStart = { x: startClient.x, y: startClient.y };
  let arrowEnd = null;
  if (usedPlane) {
    const arrowWorldLen = 1.1 + normalizedStrength * 2.6;
    const tipWorld = new THREE.Vector3(
      startHit.x + ux * arrowWorldLen,
      0,
      startHit.z + uz * arrowWorldLen
    );
    const projectedTip = projectToClient(tipWorld, bounds, camera);
    const projectedStart = projectToClient(startHit, bounds, camera);
    if (projectedStart && projectedTip && Math.hypot(projectedTip.x - projectedStart.x, projectedTip.y - projectedStart.y) > 4) {
      arrowStart = projectedStart;
      arrowEnd = projectedTip;
    }
  }
  if (!arrowEnd) {
    const arrowPx = Math.max(24, Math.min(140, screenDist));
    arrowEnd = {
      x: startClient.x + (screenDx / screenDist) * arrowPx,
      y: startClient.y + (screenDy / screenDist) * arrowPx,
    };
  }

  return {
    startX: arrowStart.x,
    startY: arrowStart.y,
    endX: arrowEnd.x,
    endY: arrowEnd.y,
    dirX: ux * speed,
    dirZ: uz * speed,
    speed,
    normalizedStrength,
    screenDx,
    screenDy,
    usedPlane,
  };
}

const TOUCH_TORCH_DELAY_MS = 80;

export function attachPointerController(canvas, {
  camera,
  tableTop,
  getActiveDice,
  isTorchMode,
  onTorchStart,
  onTorchMove,
  onTorchEnd,
  onTorchCancel,
  onSwipePreview,
  onFlickDie,
  onSwipeRoll,
}) {
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const tablePoint = new THREE.Vector3();
  const activePointers = new Set();
  let capturedPointerId = null;
  let cameraGestureActive = false;
  let pointerDownPos = null;
  let firePointer = null;
  let pendingTouchTorch = null;

  function clearPendingTouchTorch() {
    if (!pendingTouchTorch) return;
    clearTimeout(pendingTouchTorch.timer);
    pendingTouchTorch = null;
  }

  function commitPendingTouchTorch() {
    if (!pendingTouchTorch) return false;
    const pending = pendingTouchTorch;
    clearTimeout(pending.timer);
    pendingTouchTorch = null;
    firePointer = pending.pointerId;
    onTorchStart?.(pending.point, pending.timeStamp);
    return true;
  }

  function releaseCapture() {
    if (capturedPointerId === null) return;
    try {
      if (canvas.hasPointerCapture?.(capturedPointerId)) {
        canvas.releasePointerCapture(capturedPointerId);
      }
    } catch {
      // Ignore if pointer capture was already released by the browser.
    }
    capturedPointerId = null;
  }

  function aimAtPointer(event) {
    const bounds = canvas.getBoundingClientRect();
    toNdc(event.clientX, event.clientY, bounds, pointerNdc);
    raycaster.setFromCamera(pointerNdc, camera);
  }

  function raycastTablePoint(event) {
    if (camera.position.y <= 0) return null;
    aimAtPointer(event);
    const [hit] = raycaster.intersectObject(tableTop);
    if (hit?.face.normal.y >= 0) return { x: hit.point.x, z: hit.point.z };
    if (raycaster.ray.intersectPlane(TABLE_PLANE, tablePoint)) return { x: tablePoint.x, z: tablePoint.z };
    return null;
  }

  function cancelActiveInteractions({ clearPointers = false } = {}) {
    clearPendingTouchTorch();
    if (firePointer !== null) {
      firePointer = null;
      onTorchCancel?.();
    }
    if (pointerDownPos !== null) {
      pointerDownPos = null;
      onSwipePreview?.(null);
    }
    releaseCapture();
    if (clearPointers) {
      activePointers.clear();
      cameraGestureActive = false;
    }
  }

  function onPointerDown(e) {
    activePointers.add(e.pointerId);

    if (e.button === 2 || e.button === 1 || e.altKey) {
      cameraGestureActive = true;
      cancelActiveInteractions();
      return;
    }

    if (activePointers.size >= 2) {
      // Two-finger camera gesture takes over immediately and cancels painting/swiping.
      cameraGestureActive = true;
      cancelActiveInteractions();
      return;
    }

    if (!e.isPrimary || e.button !== 0 || cameraGestureActive) return;

    canvas.focus?.({ preventScroll: true });
    if (e.pointerType !== 'touch') {
      try {
        canvas.setPointerCapture(e.pointerId);
        capturedPointerId = e.pointerId;
      } catch {
        capturedPointerId = null;
      }
    }

    if (isTorchMode() || e.shiftKey) {
      const point = raycastTablePoint(e);
      if (e.pointerType === 'touch') {
        clearPendingTouchTorch();
        if (point) {
          const timer = setTimeout(() => {
            if (!cameraGestureActive && activePointers.size === 1) {
              commitPendingTouchTorch();
            } else {
              clearPendingTouchTorch();
            }
          }, TOUCH_TORCH_DELAY_MS);
          pendingTouchTorch = {
            pointerId: e.pointerId,
            clientX: e.clientX,
            clientY: e.clientY,
            point,
            timeStamp: e.timeStamp,
            timer,
          };
        }
      } else {
        firePointer = e.pointerId;
        if (point) onTorchStart?.(point, e.timeStamp);
      }
      return;
    }
    pointerDownPos = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
  }

  function onPointerMove(e) {
    if (cameraGestureActive || activePointers.size >= 2) return;
    if (pendingTouchTorch && pendingTouchTorch.pointerId === e.pointerId) {
      const moved = Math.hypot(e.clientX - pendingTouchTorch.clientX, e.clientY - pendingTouchTorch.clientY);
      if (moved > 12) {
        commitPendingTouchTorch();
        const point = raycastTablePoint(e);
        if (point) onTorchMove?.(point, e.timeStamp);
      }
      return;
    }
    if (firePointer === e.pointerId) {
      const point = raycastTablePoint(e);
      if (point) onTorchMove?.(point, e.timeStamp);
      return;
    }
    if (pointerDownPos && pointerDownPos.pointerId === e.pointerId) {
      const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (dist > 12) {
        const swipe = computeTableSwipe({
          startClient: pointerDownPos,
          endClient: { x: e.clientX, y: e.clientY },
          bounds: canvas.getBoundingClientRect(),
          camera,
        });
        onSwipePreview?.(swipe);
      } else {
        onSwipePreview?.(null);
      }
    }
  }

  function onLostPointerCapture(e) {
    if (e.pointerId === capturedPointerId) capturedPointerId = null;
    if (firePointer === e.pointerId || pointerDownPos?.pointerId === e.pointerId) {
      cancelActiveInteractions();
    }
  }

  function onPointerCancel(e) {
    activePointers.delete(e.pointerId);
    cancelActiveInteractions();
    if (activePointers.size === 0) cameraGestureActive = false;
  }

  function onPointerUp(e) {
    activePointers.delete(e.pointerId);
    if (e.pointerId === capturedPointerId) releaseCapture();

    if (cameraGestureActive) {
      clearPendingTouchTorch();
      onSwipePreview?.(null);
      if (activePointers.size === 0) cameraGestureActive = false;
      return;
    }

    if (pendingTouchTorch && pendingTouchTorch.pointerId === e.pointerId) {
      const point = raycastTablePoint(e);
      commitPendingTouchTorch();
      firePointer = null;
      onTorchEnd?.(point, e.timeStamp);
      return;
    }

    if (firePointer === e.pointerId) {
      const point = raycastTablePoint(e);
      firePointer = null;
      onTorchEnd?.(point, e.timeStamp);
    }

    if (!pointerDownPos || pointerDownPos.pointerId !== e.pointerId) return;
    const start = pointerDownPos;
    pointerDownPos = null;
    onSwipePreview?.(null);

    const dist = Math.hypot(e.clientX - start.x, e.clientY - start.y);
    if (dist < 10) {
      aimAtPointer(e);
      const activeDice = getActiveDice();
      const hits = raycaster.intersectObjects(activeDice.map(d => d.mesh));
      if (hits.length) {
        const die = activeDice.find(item => item.mesh === hits[0].object);
        if (die) {
          const dir = new THREE.Vector3().subVectors(die.mesh.position, hits[0].point).setY(0.5).normalize();
          onFlickDie(die, dir, hits[0].point);
        }
      }
    } else if (dist > 35) {
      const swipe = computeTableSwipe({
        startClient: start,
        endClient: { x: e.clientX, y: e.clientY },
        bounds: canvas.getBoundingClientRect(),
        camera,
      });
      onSwipeRoll(swipe.dirX, swipe.dirZ);
    }
  }

  function onWindowBlur() {
    cancelActiveInteractions({ clearPointers: true });
  }

  function onKeyDown(e) {
    if (e.key === 'Escape') {
      cancelActiveInteractions();
    }
  }

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('lostpointercapture', onLostPointerCapture);
  canvas.addEventListener('pointercancel', onPointerCancel);
  canvas.addEventListener('pointerup', onPointerUp);
  window.addEventListener('blur', onWindowBlur);
  window.addEventListener('keydown', onKeyDown);

  return {
    updateTorch() {},
    dispose() {
      cancelActiveInteractions({ clearPointers: true });
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('lostpointercapture', onLostPointerCapture);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      canvas.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('keydown', onKeyDown);
    },
  };
}
