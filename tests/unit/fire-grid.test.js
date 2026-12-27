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

test('felt burns faster than oak and stone with added fuel burns temporarily without charring', () => {
  const felt = burn('felt');
  const oak = burn('oak');
  assert.ok(felt.first.burnPct >= oak.first.burnPct);
  assert.ok(felt.peak > oak.peak);

  const stoneFuel = burn('stone', { fuel: 0.45 });
  assert.ok(stoneFuel.first.burnPct > 0);
  assert.equal(stoneFuel.latest.charPct, 0);
});

test('worldToCell and cellToWorld round-trip within half a cell', () => {
  const grid = newGrid();
  const cellW = TABLE_W / grid.N;
  const cellD = TABLE_D / grid.N;
  for (const [x, z] of [[0, 0], [-3.2, 1.9], [4.5, -2.7], [6.1, 4.1]]) {
    const [cx, cz] = grid.worldToCell(x, z);
    const [wx, wz] = grid.cellToWorld(cx, cz);
    assert.ok(Math.abs(wx - x) <= cellW / 2 + 1e-9);
    assert.ok(Math.abs(wz - z) <= cellD / 2 + 1e-9);
  }
});

test('sampleActiveFlames returns hotspots sorted descending and computes cluster centroids', () => {
  const grid = newGrid();
  grid.reset('oak');
  grid.igniteWorld(-3.5, 1.0, 1.2, 1);
  grid.igniteWorld(3.0, -1.5, 1.2, 1);
  for (let i = 0; i < 6; i++) grid.step(0.05, 'oak', 0, false, false);

  const { hotspots, leftCluster, rightCluster } = grid.sampleActiveFlames(2, 0.14);
  assert.ok(hotspots.length >= 2);
  for (let i = 1; i < hotspots.length; i++) {
    assert.ok(hotspots[i - 1].intensity >= hotspots[i].intensity);
  }
  assert.ok(leftCluster && leftCluster.x < 0 && leftCluster.weight > 0.1);
  assert.ok(rightCluster && rightCluster.x >= 0 && rightCluster.weight > 0.1);
  assert.ok(Math.abs(leftCluster.x - (-3.5)) < 1.2);
  assert.ok(Math.abs(rightCluster.x - 3.0) < 1.2);
});

test('sustained heat dries oak before eroding it and preserves the anchors and stone', () => {
  const grid = newGrid();
  const [x, z] = grid.worldToCell(0, 0);
  const center = z * grid.N + x;
  const moisture = grid.moisture[center];
  grid.igniteWorld(0, 0, 1.3, 1);
  grid.step(0.05, 'oak', 0, false, false);
  assert.ok(grid.moisture[center] < moisture);
  assert.equal(grid.thickness[center], 1);

  function heat(skin) {
    let stats;
    const cornerX = TABLE_W / 2 - 0.5;
    const cornerZ = TABLE_D / 2 - 0.5;
    for (let i = 0; i < 360; i++) {
      grid.igniteWorld(0, 0, 1.3, 1);
      grid.igniteWorld(cornerX, cornerZ, 1.2, 1);
      stats = grid.step(0.05, skin, 0, false, false);
    }
    assert.equal(grid.surfaceHeight(cornerX, cornerZ), 0);
    return stats;
  }

  const version = grid.surfaceVersion;
  assert.ok(heat('oak').holePct > 0);
  assert.equal(grid.surfaceHeight(0, 0), null);
  assert.ok(grid.surfaceVersion > version);

  grid.reset('stone');
  const stone = heat('stone');
  assert.equal(stone.holePct, 0);
  assert.equal(stone.charPct, 0);
  assert.ok(stone.maxTempC > 22);
  assert.equal(grid.surfaceHeight(0, 0), 0);
});

test('openings create a chimney draft and a reset restores a cold, solid slab', () => {
  const closed = newGrid();
  const open = newGrid();
  const x = 32, z = 32;
  const index = z * open.N + x;
  for (const grid of [closed, open]) {
    grid.temp.fill(0.85);
    grid.char[index] = 0.4;
    grid.moisture[index] = 0;
  }
  open.thickness[index + 1] = open.surface[index + 1] = open.temp[index + 1] = 0;
  closed.step(0.05, 'oak', 0, false, false);
  const stats = open.step(0.05, 'oak', 0, false, false);
  assert.ok(open.fuel[index] < closed.fuel[index]);
  assert.ok(open.thickness[index] < closed.thickness[index]);
  assert.equal(stats.holePct, 1 / (open.N * open.N));
  assert.equal(open.sampleChimneys().length, 1);
  assert.ok(stats.maxTempC > 22);

  open.reset('ice');
  assert.equal(open.surfaceHeight(...open.cellToWorld(x + 1, z)), 0);
  assert.deepEqual(open.sampleChimneys(), []);
  assert.deepEqual(open.step(0.05, 'ice', 0, false, false), {
    burnPct: 0, charPct: 0, holePct: 0, maxTempC: 22,
  });
});
