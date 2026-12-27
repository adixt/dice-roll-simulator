import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArena, initArenaPhysics, TABLE_D, TABLE_W } from '../../src/arena.js';
import { createAllTemplates } from '../../src/dice.js';
import { FireGrid } from '../../src/fire-grid.js';
import { SandGrid } from '../../src/sand-grid.js';

await initArenaPhysics();
const STEP = 1 / 60;

test('a closed hot ring releases the center as a falling rigid body and reset removes it', t => {
  const grid = new FireGrid(64, TABLE_W, TABLE_D, () => 0.5);
  grid.reset('felt');
  const fragments = [];
  const arena = createArena(grid, { onDetach: (body, geometry) => fragments.push({ body, geometry }) });
  t.after(() => arena.dispose());
  arena.setEnvironment('felt');

  for (let i = 0; i < 300 && grid.surfaceHeight(0, 0) !== null; i++) {
    grid.heatDemoRing();
    grid.step(0.05, 'felt', 0, false, false);
    arena.advance(0.05);
  }
  assert.equal(grid.surfaceHeight(0, 0), null);
  const center = fragments.find(({ geometry }) => Math.hypot(geometry.origin.x, geometry.origin.z) < 0.5);
  assert.ok(center);
  assert.ok(center.geometry.indices.length > 0);
  assert.ok(center.geometry.colliders.length > 1);
  assert.ok(center.body.isDynamic());
  const previousY = center.body.translation().y;
  arena.advance(0.2);
  assert.ok(center.body.translation().y < previousY - 0.1);

  arena.clearFragments();
  assert.equal(center.body.isValid(), false);
  grid.reset('felt');
  arena.syncSlab(true);
  assert.equal(grid.surfaceHeight(0, 0), 0);
});

test('metal punches a damaged slab on impact while acrylic bounces', t => {
  const grid = new FireGrid(64, TABLE_W, TABLE_D, () => 0.5);
  grid.reset('ice');
  for (let i = 0; i < 21; i++) {
    grid.igniteWorld(0, 0, 1.5, 1);
    grid.step(0.05, 'ice', 0, false, false);
  }
  assert.ok(grid.surfaceHeight(0, 0) < -0.1);
  const { K6 } = createAllTemplates();
  const punches = [];
  const arena = createArena(grid, { onPunch: position => punches.push(position) });
  t.after(() => arena.dispose());
  arena.setEnvironment('ice');

  function drop(material) {
    const body = arena.addDie(K6.hull, material);
    body.setTranslation({ x: 0, y: 1.7, z: 0 }, true);
    body.setLinvel({ x: 0, y: -10, z: 0 }, true);
    for (let i = 0; i < 48; i++) arena.advance(STEP);
    return body;
  }
  const acrylic = drop('acrylic');
  assert.equal(punches.length, 0);
  assert.equal(arena.isLost(acrylic), false);
  arena.removeDie(acrylic);
  const metal = drop('metal');
  assert.equal(punches.length, 1);
  assert.equal(grid.surfaceHeight(0, 0), null);
  assert.equal(arena.isLost(metal), true);
});

test('Rapier bodies penetrate the sand according to their mass', t => {
  const grid = new FireGrid(64, TABLE_W, TABLE_D, () => 0.5);
  const sandGrid = new SandGrid(grid);
  const arena = createArena(grid, { sandGrid });
  t.after(() => arena.dispose());
  arena.setEnvironment('oak', { sand: true });
  const { K6 } = createAllTemplates();
  const heavy = arena.addDie(K6.hull, 'metal');
  const light = arena.addDie(K6.hull, 'acrylic');
  heavy.setTranslation({ x: -2, y: 1.5, z: 0.12 }, true);
  light.setTranslation({ x: 2, y: 1.5, z: 0.12 }, true);
  for (let i = 0; i < 45; i++) {
    arena.advance(STEP);
    if (i % 3 === 0) sandGrid.step(0.05, false);
  }
  assert.ok(light.translation().y - heavy.translation().y > 0.08);
  const heavyPosition = heavy.translation(), lightPosition = light.translation();
  assert.ok(sandGrid.depthAt(heavyPosition.x, heavyPosition.z) < sandGrid.depthAt(lightPosition.x, lightPosition.z));
  assert.ok(Math.abs(sandGrid.volumeFraction - 1) < 1e-8);
});
