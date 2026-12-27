import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FireGrid } from '../../src/fire-grid.js';
import { TABLE_D, TABLE_W } from '../../src/config.js';
import { findDetachedIslands } from '../../src/slab-topology.js';

test('BFS preserves anchored paths and separates disconnected components by shared edges', () => {
  const size = 5;
  const levels = Uint8Array.from([
    1, 1, 0, 0, 1,
    0, 1, 0, 0, 1,
    1, 0, 1, 0, 0,
    1, 0, 1, 1, 0,
    0, 0, 0, 0, 0,
  ]);
  const anchors = new Uint8Array(levels.length);
  anchors[0] = anchors[4] = 1;
  assert.deepEqual(findDetachedIslands(levels, anchors, size).map(cells => [...cells]), [[10, 15], [12, 17, 18]]);
  levels[7] = 1;
  assert.deepEqual(findDetachedIslands(levels, anchors, size).map(cells => [...cells]), [[10, 15]]);
});

test('thermal shock accumulates in hot stone under rain and allows an energetic punch', () => {
  const fire = new FireGrid(64, TABLE_W, TABLE_D, () => 0.5);
  fire.reset('stone');
  const heat = rain => {
    for (let i = 0; i < 25; i++) {
      fire.igniteWorld(0, 0, 1.2, 1);
      fire.step(0.05, 'stone', 0, rain, false);
    }
  };
  heat(false);
  assert.equal(fire.punchThrough('stone', 0, 0, 500, 1), false);
  heat(true);
  assert.equal(fire.punchThrough('stone', 0, 0, 5, 1), false);
  assert.equal(fire.punchThrough('stone', 0, 0, 500, 1), true);
  assert.equal(fire.surfaceHeight(0, 0), null);
  assert.equal(fire.punchThrough('stone', 0, 0, 500, 1), false);
  fire.reset('stone');
  assert.ok(fire.stress.every(value => value === 0));
});
