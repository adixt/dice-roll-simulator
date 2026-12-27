import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeFloorContactProps, windGust } from '../../src/arena.js';
import { DICE_MATERIALS_CFG, FIRE_PROFILES, MAT_KEYS, SKIN_KEYS, TABLE_SKINS_CFG } from '../../src/config.js';

test('windGust stays bounded within [0.1, 1.0] and varies over time', () => {
  const samples = Array.from({ length: 200 }, (_, i) => windGust(i * 0.13));
  assert.ok(samples.every(v => v >= 0.1 - 1e-10 && v <= 1.0 + 1e-10));
  assert.ok(Math.max(...samples) - Math.min(...samples) > 0.5);
});

test('computeFloorContactProps matches exact friction and restitution formulas', () => {
  for (const skin of SKIN_KEYS) {
    const surface = TABLE_SKINS_CFG[skin];
    for (const matKey of MAT_KEYS) {
      const material = DICE_MATERIALS_CFG[matKey];
      const baseFric = (surface.friction + material.friction) * 0.5;
      const baseRest = Math.min(0.92, (surface.restitution + material.restitution) * 0.55);

      const dry = computeFloorContactProps(skin, matKey);
      assert.equal(dry.friction, baseFric);
      assert.equal(dry.restitution, baseRest);

      const rainy = computeFloorContactProps(skin, matKey, { rain: true });
      assert.equal(rainy.friction, baseFric * 0.45);
      assert.equal(rainy.restitution, baseRest * 0.85);

      const sandy = computeFloorContactProps(skin, matKey, { sand: true });
      assert.equal(sandy.friction, baseFric + 0.35);
      assert.equal(sandy.restitution, baseRest * 0.15);

      const both = computeFloorContactProps(skin, matKey, { rain: true, sand: true });
      assert.equal(both.friction, (baseFric + 0.35) * 0.45);
      assert.equal(both.restitution, baseRest * 0.15 * 0.85);
    }
  }
});

test('config tables cover all material and skin keys consistently', () => {
  assert.deepEqual(Object.keys(DICE_MATERIALS_CFG).sort(), [...MAT_KEYS].sort());
  assert.deepEqual(Object.keys(TABLE_SKINS_CFG).sort(), [...SKIN_KEYS].sort());
  assert.deepEqual(Object.keys(FIRE_PROFILES).sort(), [...SKIN_KEYS].sort());
  for (const matKey of MAT_KEYS) {
    assert.ok(DICE_MATERIALS_CFG[matKey].mass > 0);
  }
  for (const skin of SKIN_KEYS) {
    assert.ok(TABLE_SKINS_CFG[skin].pitch > 0);
    assert.equal(typeof FIRE_PROFILES[skin].meltable, 'boolean');
  }
});
