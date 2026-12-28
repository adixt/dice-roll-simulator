import * as THREE from 'three';

export function attachPointerController(canvas, {
  camera,
  tableTop,
  getActiveDice,
  isTorchMode,
  onTorchStart,
  onTorchMove,
  onTorchEnd,
  onFlickDie,
  onSwipeRoll,
}) {
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const tablePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const tablePoint = new THREE.Vector3();
  let pointerDownPos = null;
  let firePointer = null;

  function aimAtPointer(event) {
    const bounds = canvas.getBoundingClientRect();
    pointerNdc.set(
      ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
      1 - ((event.clientY - bounds.top) / bounds.height) * 2
    );
    raycaster.setFromCamera(pointerNdc, camera);
  }

  function raycastTablePoint(event) {
    if (camera.position.y <= 0) return null;
    aimAtPointer(event);
    const [hit] = raycaster.intersectObject(tableTop);
    if (hit?.face.normal.y >= 0) return { x: hit.point.x, z: hit.point.z };
    if (raycaster.ray.intersectPlane(tablePlane, tablePoint)) return { x: tablePoint.x, z: tablePoint.z };
    return null;
  }

  function onPointerDown(e) {
    if (!e.isPrimary || e.button !== 0 || e.altKey) return;
    canvas.setPointerCapture(e.pointerId);
    if (isTorchMode() || e.shiftKey) {
      firePointer = e.pointerId;
      const point = raycastTablePoint(e);
      if (point) onTorchStart?.(point, e.timeStamp);
      return;
    }
    pointerDownPos = { x: e.clientX, y: e.clientY };
  }

  function onPointerMove(e) {
    if (firePointer === e.pointerId) {
      const point = raycastTablePoint(e);
      if (point) onTorchMove?.(point, e.timeStamp);
    }
  }

  function onLostPointerCapture() {
    if (firePointer !== null) {
      onTorchEnd?.(null, performance.now());
    }
    firePointer = null;
    pointerDownPos = null;
  }

  function onPointerUp(e) {
    if (firePointer === e.pointerId) {
      const point = raycastTablePoint(e);
      firePointer = null;
      onTorchEnd?.(point, e.timeStamp);
    }
    if (!pointerDownPos || !e.isPrimary) return;
    const dx = e.clientX - pointerDownPos.x;
    const dy = e.clientY - pointerDownPos.y;
    const dist = Math.hypot(dx, dy);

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
      const s = Math.min(18, dist * 0.055);
      onSwipeRoll((dx / dist) * s, (dy / dist) * s);
    }
    pointerDownPos = null;
  }

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('lostpointercapture', onLostPointerCapture);
  canvas.addEventListener('pointerup', onPointerUp);

  return {
    updateTorch() {},
    dispose() {
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('lostpointercapture', onLostPointerCapture);
      canvas.removeEventListener('pointerup', onPointerUp);
    },
  };
}
