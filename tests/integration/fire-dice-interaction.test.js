import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArena, initArenaPhysics, TABLE_D, TABLE_W } from '../../src/arena.js';
import { canDieBurn, updateDieHeatState } from '../../src/dice-pool.js';
import { createAllTemplates } from '../../src/dice.js';
import { FireGrid } from '../../src/fire-grid.js';
import { summarizeRoll } from '../../src/roll-result.js';

await initArenaPhysics();

const STEP = 1 / 60;

function seededRandom(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

test('flaming roll heats and chars oak where burning dice land', t => {
  const random = seededRandom(42);
  const grid = new FireGrid(64, TABLE_W, TABLE_D, random);
  const arena = createArena(grid);
  t.after(() => arena.dispose());
  const templates = createAllTemplates();
  const body = arena.addDie(templates.K6.hull, 'acrylic');
  const die = { matKey: 'acrylic', heat: 1, onFire: canDieBurn('acrylic'), body };

  grid.reset('oak');
  arena.setEnvironment('oak');
  arena.beginRoll();
  arena.launchDice(0, 0, random);

  let latest = { burnPct: 0, charPct: 0 };
  for (let frame = 0; frame < 6 * 60; frame++) {
    arena.advance(STEP);
    if (frame % 3 === 0) {
      const { x, y, z } = die.body.translation();
      const next = updateDieHeatState(die, { dt: 0.05, groundTemp: grid.sampleWorld(x, z).temp, y, rainOn: false });
      die.heat = next.heat;
      die.onFire = next.onFire;
      if (next.shouldIgniteGround) grid.igniteWorld(x, z, 0.55, die.heat, 0);
      latest = grid.step(0.05, 'oak', 0, false, false);
    }
  }
  assert.ok(latest.charPct > 0);
});

test('rain extinguishes burning dice and cools fire while preserving existing char', () => {
  const grid = new FireGrid(64, TABLE_W, TABLE_D, () => 0.5);
  grid.reset('oak');
  grid.igniteWorld(0, 0, 1.4, 1);
  let before = { burnPct: 0, charPct: 0 };
  for (let i = 0; i < 15; i++) before = grid.step(0.05, 'oak', 0, false, false);
  assert.ok(before.burnPct > 0 && before.charPct > 0);

  let die = { matKey: 'acrylic', heat: 0.9, onFire: true };
  let after = before;
  for (let i = 0; i < 30; i++) {
    const next = updateDieHeatState(die, { dt: 0.05, groundTemp: grid.sampleWorld(0, 0).temp, y: 0.5, rainOn: true });
    die = { ...die, heat: next.heat, onFire: next.onFire };
    after = grid.step(0.05, 'oak', 0, true, false);
  }
  assert.equal(die.onFire, false);
  assert.ok(die.heat < 0.2);
  assert.ok(after.charPct >= before.charPct);
  assert.ok(grid.sampleWorld(0, 0).temp < 0.3);
});

test('metal die over fire heats and glows without catching flame, and spreads heat to floor', () => {
  const grid = new FireGrid(64, TABLE_W, TABLE_D, () => 0.5);
  grid.reset('oak');
  grid.igniteWorld(0, 0, 1.3, 1);
  for (let i = 0; i < 5; i++) grid.step(0.05, 'oak', 0, false, false);

  let die = { matKey: 'metal', heat: 0, onFire: false };
  let emissive = 0;
  let spreadCount = 0;
  for (let i = 0; i < 20; i++) {
    const next = updateDieHeatState(die, { dt: 0.05, groundTemp: grid.sampleWorld(0, 0).temp, y: 0.5, rainOn: false });
    die = { ...die, heat: next.heat, onFire: next.onFire };
    emissive = next.metalEmissiveIntensity;
    if (next.shouldIgniteGround) {
      grid.igniteWorld(2.5, 0, 0.55, die.heat, 0);
      spreadCount++;
    }
    grid.step(0.05, 'oak', 0, false, false);
  }
  assert.equal(die.onFire, false);
  assert.ok(die.heat > 0.45);
  assert.ok(emissive > 0.9);
  assert.ok(spreadCount > 0);
  assert.ok(grid.sampleWorld(2.5, 0).temp > 0);
});

test('ice melts without producing flames and K20 crit ring keeps center cool', () => {
  const grid = new FireGrid(64, TABLE_W, TABLE_D, () => 0.5);
  grid.reset('ice');
  grid.igniteWorld(0, 0, 1.2, 1);
  let stats = { burnPct: 0, charPct: 0 };
  for (let i = 0; i < 20; i++) stats = grid.step(0.05, 'ice', 0, false, false);
  assert.equal(stats.burnPct, 0);
  assert.ok(stats.charPct > 0);

  grid.reset('oak');
  const roll = summarizeRoll([{ type: 'K20', num: 20, label: '20', position: { x: 1, z: -1 } }], 0);
  assert.equal(roll.outcome, 'crit');
  for (const { position } of roll.criticalHits) {
    grid.igniteWorld(position.x, position.z, 2.2, 1, 0, 0.9);
  }
  assert.equal(grid.sampleWorld(1, -1).temp, 0);
  assert.ok(grid.sampleWorld(2.5, -1).temp > 0.6);
});
