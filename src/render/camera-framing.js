import { TABLE_D, TABLE_W } from '../config.js';

export const DEFAULT_CAMERA_POS = Object.freeze({ x: 0, y: 14.5, z: 7.6 });

const DEFAULT_DISTANCE = Math.hypot(
  DEFAULT_CAMERA_POS.x,
  DEFAULT_CAMERA_POS.y,
  DEFAULT_CAMERA_POS.z
);
const DEFAULT_ELEVATION = Math.atan2(DEFAULT_CAMERA_POS.y, DEFAULT_CAMERA_POS.z);
const DIR_Y = DEFAULT_CAMERA_POS.y / DEFAULT_DISTANCE;
const DIR_Z = DEFAULT_CAMERA_POS.z / DEFAULT_DISTANCE;

export function computeCameraFraming({
  width,
  height,
  safeRect = null,
  fovDeg = 42,
  tableW = TABLE_W,
  tableD = TABLE_D,
} = {}) {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);

  const rawLeft = safeRect?.left ?? 0;
  const rawTop = safeRect?.top ?? 0;
  const rawRight = safeRect?.right ?? safeW;
  const rawBottom = safeRect?.bottom ?? safeH;

  const left = Math.max(0, Math.min(safeW - 1, rawLeft));
  const top = Math.max(0, Math.min(safeH - 1, rawTop));
  const right = Math.max(left + 1, Math.min(safeW, rawRight));
  const bottom = Math.max(top + 1, Math.min(safeH, rawBottom));

  const safeWidth = right - left;
  const safeHeight = bottom - top;
  const safeCenterX = left + safeWidth / 2;
  const safeCenterY = top + safeHeight / 2;

  const offsetX = safeW / 2 - safeCenterX;
  const offsetY = safeH / 2 - safeCenterY;

  const aspect = safeW / safeH;
  const tanHalfVFov = Math.tan((fovDeg * Math.PI) / 360);
  const tanHalfHFov = tanHalfVFov * aspect;
  const safeFracX = Math.max(0.25, safeWidth / safeW);
  const safeFracY = Math.max(0.25, safeHeight / safeH);

  const halfW = (tableW + 1.4) / 2;
  const halfD = (tableD + 1.4) / 2;
  const sinElev = Math.sin(DEFAULT_ELEVATION);
  const cosElev = Math.cos(DEFAULT_ELEVATION);

  const distX = halfW / (tanHalfHFov * safeFracX * 0.92);
  const distY = (halfD * sinElev + 0.5) / (tanHalfVFov * safeFracY * 0.9) + halfD * cosElev * 0.45;

  const fitDistance = Math.min(48, Math.max(DEFAULT_DISTANCE, distX, distY));
  return {
    offsetX,
    offsetY,
    fitDistance,
    maxDistance: Math.max(36, fitDistance + 12),
    position: {
      x: 0,
      y: fitDistance * DIR_Y,
      z: fitDistance * DIR_Z,
    },
  };
}
