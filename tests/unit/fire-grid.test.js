import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TABLE_D, TABLE_W } from '../../src/arena.js';
import { FireGrid } from '../../src/fire-grid.js';

const newGrid = () => new FireGrid(64, TABLE_W, TABLE_D, () => 0.5);

function burn(skin, { wind = 0, rain = false, sand = false, fuel = 0 } = {}) {
  const grid = newGrid();
  grid.reset(skin);
  grid.igniteWorld(0, 0, 1.3, 1, fuel);
  const first = grid.step(0.05, skin, wind, rain, sand);
  let latest = first;
  let peak = first.burnPct;
  for (let step = 0; step < 100; step++) {
    latest = grid.step(0.05, skin, wind, rain, sand);
    peak = Math.max(peak, latest.burnPct);
  }
  return { grid, first, latest, peak };
}

test('wood chars and rain or sand reduces the damage without erasing it', () => {
  const dry = burn('oak');
  assert.ok(dry.first.burnPct > 0);
  assert.ok(dry.latest.charPct > burn('oak', { rain: true }).latest.charPct);
  assert.ok(dry.latest.charPct > burn('oak', { sand: true }).latest.charPct);
  assert.ok(dry.grid.step(0.05, 'oak', 0, true, true).charPct >= dry.latest.charPct);
  assert.notDeepEqual(dry.grid.temp, burn('oak', { wind: 1 }).grid.temp);
});

test('ice melts without burning and stone does not char', () => {
  const ice = burn('ice');
  assert.equal(ice.peak, 0);
  assert.ok(ice.latest.charPct > 0);
  assert.equal(burn('stone', { fuel: 0.45 }).latest.charPct, 0);
});

test('a critical ring leaves its center cool and reset clears the texture damage', () => {
  const grid = newGrid();
  grid.igniteWorld(0, 0, 2.2, 1, 0, 0.9);
  assert.equal(grid.sampleWorld(0, 0).temp, 0);
  assert.ok(grid.sampleWorld(1.6, 0).temp > 0.7);
  assert.ok(grid.sampleWorld(0, 1.6).temp > 0.7);
  assert.deepEqual(grid.sampleWorld(TABLE_W, TABLE_D), { temp: 0, flame: 0, char: 0 });

  grid.step(0.05, 'oak', 0, false, false);
  assert.ok(grid.char.some(Boolean));
  grid.reset('oak');
  assert.equal(grid.tex.image.width, 64);
  assert.equal(grid.tex.image.height, 64);
  for (let index = 0; index < grid.tex.image.data.length; index += 4) {
    assert.equal(grid.tex.image.data[index], 0);
    assert.equal(grid.tex.image.data[index + 2], 0);
    assert.equal(grid.tex.image.data[index + 3], 0);
  }
});
