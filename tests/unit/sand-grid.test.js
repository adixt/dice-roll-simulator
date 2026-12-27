import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TABLE_D, TABLE_W } from '../../src/config.js';
import { FireGrid } from '../../src/fire-grid.js';
import { SandGrid } from '../../src/sand-grid.js';

function setup() {
  const fire = new FireGrid(64, TABLE_W, TABLE_D, () => 0.5);
  const sand = new SandGrid(fire);
  sand.setEnabled(true);
  return { sand, fire };
}

const nearly = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} ≠ ${expected}`);

test('a heavy die displaces more sand and an edge crater keeps all displaced volume', () => {
  const { sand } = setup();
  const index = sand.cellAt(0, 0);
  const input = { x: 0, z: 0, bottom: 0.17, velocity: { x: 2, y: -3, z: 0 } };
  const acrylic = sand.reactToDie({ ...input, mass: 1.2 }, 0.05);
  const lightCrater = sand.initialDepth[index] - sand.height[index];
  assert.ok(acrylic.x < 0 && acrylic.y > 0 && lightCrater > 0);
  assert.ok(sand.height[index + 1] > sand.initialDepth[index + 1]);
  nearly(sand.volumeFraction, 1);

  sand.reset();
  sand.reactToDie({ ...input, mass: 4.3 }, 0.05);
  assert.ok(sand.initialDepth[index] - sand.height[index] > lightCrater);
  sand.displace(0, 0.12);
  for (let i = 0; i < 10; i++) sand.step(0.05, false);
  nearly(sand.volumeFraction, 1);
});

test('wet sand supports a steeper pile than dry sand', () => {
  const { sand: wet } = setup();
  const { sand: dry } = setup();
  for (let i = 0; i < 64; i++) wet.step(0.05, true);
  const index = wet.cellAt(0, 0);
  for (const sand of [dry, wet]) {
    sand.height[index] += 0.41;
    for (let i = 0; i < 20; i++) sand.step(0.05, sand === wet);
  }
  assert.ok(wet.height[index] > dry.height[index] + 0.12);
});

test('sand drains from real openings and renewal restores volume', () => {
  const { fire, sand } = setup();
  const position = sand.cellCenter(sand.cellAt(0, 0));
  const [x, z] = fire.worldToCell(...position);
  fire.clearCell(z * fire.N + x);
  fire.surfaceVersion++;

  let drained = 0;
  sand.step(0.05, false, (x, y, z, amount) => { drained += amount; });
  assert.ok(drained > 0);
  nearly(sand.volumeFraction, 1 - drained / sand.initialVolume);
  fire.reset('oak');
  sand.reset();
  assert.equal(sand.volumeFraction, 1);
});

test('a full layer of sand suppresses flames while an exposed patch can ignite', () => {
  const { fire, sand } = setup();
  fire.igniteWorld(0, 0, 1, 1);
  const covered = fire.step(0.05, 'oak', 0, false, true, sand);
  sand.expose((x, z) => Math.hypot(x, z) < 1.1, 1);
  fire.igniteWorld(0, 0, 1, 1);
  const exposed = fire.step(0.05, 'oak', 0, false, true, sand);
  assert.equal(covered.burnPct, 0);
  assert.ok(exposed.burnPct > 0);
  nearly(sand.volumeFraction, 1);
});
