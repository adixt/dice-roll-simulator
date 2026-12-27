import { MAT_KEYS, MAX_POOL_SIZE, POOL_PRESETS } from './config.js';

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function totalDiceCount(pool) {
  return Object.values(pool).reduce((sum, count) => sum + (count > 0 ? count : 0), 0);
}

export function addDieToPool(pool, type, maxDice = MAX_POOL_SIZE) {
  if (totalDiceCount(pool) >= maxDice) return { ...pool };
  return { ...pool, [type]: (pool[type] || 0) + 1 };
}

export function removeDieFromPool(pool, type) {
  const current = pool[type] || 0;
  if (current <= 0) return { ...pool };
  return { ...pool, [type]: current - 1 };
}

export function applyPreset(presetName) {
  const preset = POOL_PRESETS[presetName];
  return preset ? { ...preset } : null;
}

export function resolveDieMaterial(currentMat, index) {
  return currentMat === 'mix' ? MAT_KEYS[index % MAT_KEYS.length] : currentMat;
}

export function canDieBurn(matKey) {
  return matKey !== 'metal' && matKey !== 'obsidian';
}

export function updateDieHeatState({ matKey, heat, onFire }, { dt, groundTemp, y, rainOn }) {
  const heating = !rainOn && y < 1 && groundTemp > 0.32;
  const nextHeat = clamp(heat + dt * (heating ? 0.9 : rainOn ? -0.9 : -0.12), 0, 1);

  let nextOnFire = onFire;
  if (heating && canDieBurn(matKey) && nextHeat > 0.45) nextOnFire = true;
  if (rainOn || nextHeat < 0.15) nextOnFire = false;

  const shouldIgniteGround = y < 0.95 && (nextOnFire || (matKey === 'metal' && nextHeat > 0.45));
  const metalEmissiveIntensity = matKey === 'metal' ? nextHeat * 2.2 : 0;

  return { heat: nextHeat, onFire: nextOnFire, shouldIgniteGround, metalEmissiveIntensity };
}

export function formatTelemetryRange(values) {
  if (!values.length) return '—';
  const min = Math.min(...values).toFixed(2);
  const max = Math.max(...values).toFixed(2);
  return min === max ? min : `${min}–${max}`;
}
