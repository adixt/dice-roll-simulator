import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAT_KEYS, MAX_POOL_SIZE, POOL_PRESETS } from '../../src/config.js';
import {
  addDieToPool,
  applyPreset,
  canDieBurn,
  formatTelemetryRange,
  removeDieFromPool,
  resolveDieMaterial,
  totalDiceCount,
  updateDieHeatState,
} from '../../src/dice-pool.js';

test('addDieToPool and removeDieFromPool stay immutable and respect bounds', () => {
  const initial = { K6: 1 };
  const added = addDieToPool(initial, 'K20');
  assert.deepEqual(initial, { K6: 1 });
  assert.deepEqual(added, { K6: 1, K20: 1 });
  assert.equal(totalDiceCount(added), 2);

  let full = {};
  for (let i = 0; i < MAX_POOL_SIZE + 3; i++) full = addDieToPool(full, 'K6');
  assert.equal(totalDiceCount(full), MAX_POOL_SIZE);
  assert.equal(full.K6, MAX_POOL_SIZE);

  const decremented = removeDieFromPool(initial, 'K6');
  assert.deepEqual(decremented, { K6: 0 });
  assert.deepEqual(removeDieFromPool(decremented, 'K6'), { K6: 0 });
  assert.deepEqual(removeDieFromPool({}, 'K20'), {});
});

test('applyPreset returns fresh copies for all known presets and null otherwise', () => {
  assert.deepEqual(Object.keys(POOL_PRESETS), ['k20', 'k12', '2k6', 'k100', 'mix3', 'sand-demo', 'rpg']);
  for (const name of Object.keys(POOL_PRESETS)) {
    const first = applyPreset(name);
    const second = applyPreset(name);
    assert.deepEqual(first, POOL_PRESETS[name]);
    assert.notEqual(first, second);
    first.K6 = 99;
    assert.notEqual(applyPreset(name).K6, 99);
  }
  assert.equal(applyPreset('unknown'), null);
});

test('resolveDieMaterial cycles through MAT_KEYS in mix mode and preserves fixed materials', () => {
  assert.deepEqual(
    Array.from({ length: MAT_KEYS.length + 1 }, (_, i) => resolveDieMaterial('mix', i)),
    [...MAT_KEYS, MAT_KEYS[0]]
  );
  for (const key of MAT_KEYS) {
    assert.equal(resolveDieMaterial(key, 3), key);
  }
});

test('canDieBurn excludes metal and obsidian only', () => {
  assert.equal(canDieBurn('metal'), false);
  assert.equal(canDieBurn('obsidian'), false);
  assert.equal(canDieBurn('acrylic'), true);
  assert.equal(canDieBurn('resin'), true);
  assert.equal(canDieBurn('rubber'), true);
});

test('updateDieHeatState handles flammable ignition, metal glow, rain cooling, and ground ignition', () => {
  const hotWood = updateDieHeatState(
    { matKey: 'acrylic', heat: 0.44, onFire: false },
    { dt: 0.1, groundTemp: 0.9, y: 0.5, rainOn: false }
  );
  assert.ok(hotWood.heat > 0.45);
  assert.equal(hotWood.onFire, true);
  assert.equal(hotWood.shouldIgniteGround, true);
  assert.equal(hotWood.metalEmissiveIntensity, 0);

  const hotMetal = updateDieHeatState(
    { matKey: 'metal', heat: 0.5, onFire: false },
    { dt: 0.1, groundTemp: 0.9, y: 0.5, rainOn: false }
  );
  assert.equal(hotMetal.onFire, false);
  assert.equal(hotMetal.shouldIgniteGround, true);
  assert.ok(Math.abs(hotMetal.metalEmissiveIntensity - hotMetal.heat * 2.2) < 1e-10);

  const rained = updateDieHeatState(
    { matKey: 'acrylic', heat: 0.8, onFire: true },
    { dt: 0.2, groundTemp: 0.9, y: 0.5, rainOn: true }
  );
  assert.ok(rained.heat < 0.8);
  assert.equal(rained.onFire, false);
  assert.equal(rained.shouldIgniteGround, false);

  const cooled = updateDieHeatState(
    { matKey: 'acrylic', heat: 0.1, onFire: true },
    { dt: 0.1, groundTemp: 0, y: 0.5, rainOn: false }
  );
  assert.equal(cooled.onFire, false);
  assert.equal(cooled.shouldIgniteGround, false);
});

test('formatTelemetryRange handles empty, identical, and varied values', () => {
  assert.equal(formatTelemetryRange([]), '—');
  assert.equal(formatTelemetryRange([4.3]), '4.30');
  assert.equal(formatTelemetryRange([1.2, 1.2]), '1.20');
  assert.equal(formatTelemetryRange([4.3, 0.85, 2.2]), '0.85–4.30');
});
