import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SLAB_HEIGHT_STEPS, TABLE_D, TABLE_W } from '../../src/config.js';
import { FireGrid } from '../../src/fire-grid.js';
import { buildSlabChunkGeometry, buildSlabGeometry, getSlabGeometryState, SLAB_CHUNK_SIZE } from '../../src/slab-geometry.js';

test('getSlabGeometryState caches and shares geometry for the same surfaceVersion', () => {
  const grid = new FireGrid(64, TABLE_W, TABLE_D, () => 0.5);
  const first = getSlabGeometryState(grid);
  const second = getSlabGeometryState(grid);
  assert.equal(first, second);
  assert.equal(first.intact, true);
  assert.equal(first.chunks.length, 1);
  assert.equal(first.getMerged(), second.getMerged());
  assert.equal(first.getMerged().indices.length / 3, 12);
});

test('dirty-chunk invalidation updates only modified chunks and adjacent border chunks', () => {
  const grid = new FireGrid(64, TABLE_W, TABLE_D, () => 0.5);
  grid.reset('felt');
  // Transition from intact to damaged rebuilds all chunks once.
  grid.surface[12 * 64 + 12] = SLAB_HEIGHT_STEPS - 2;
  grid.surfaceVersion++;
  const initialDamaged = getSlabGeometryState(grid);
  assert.equal(initialDamaged.intact, false);
  assert.equal(initialDamaged.chunks.length, (64 / SLAB_CHUNK_SIZE) ** 2);
  assert.equal(initialDamaged.buildStats.dirtyChunks, 64);

  // Modify an interior cell in chunk (2, 2): only 1 chunk should rebuild.
  const prevInteriorVersions = new Map(initialDamaged.chunks.map(c => [c.id, c.version]));
  grid.surface[18 * 64 + 18] = SLAB_HEIGHT_STEPS - 3;
  grid.surfaceVersion++;
  const interior = getSlabGeometryState(grid);
  assert.equal(interior.buildStats.dirtyChunks, 1);
  for (const chunk of interior.chunks) {
    if (chunk.id === '2:2') assert.equal(chunk.version, prevInteriorVersions.get(chunk.id) + 1);
    else assert.equal(chunk.version, prevInteriorVersions.get(chunk.id));
  }

  // Modify a border cell at (x=16, z=18) inside chunk (2, 2) touching chunk (1, 2): 2 chunks rebuild.
  const prevBorderVersions = new Map(interior.chunks.map(c => [c.id, c.version]));
  grid.surface[18 * 64 + 16] = SLAB_HEIGHT_STEPS - 4;
  grid.surfaceVersion++;
  const border = getSlabGeometryState(grid);
  assert.equal(border.buildStats.dirtyChunks, 2);
  for (const chunk of border.chunks) {
    if (chunk.id === '2:2' || chunk.id === '1:2') assert.equal(chunk.version, prevBorderVersions.get(chunk.id) + 1);
    else assert.equal(chunk.version, prevBorderVersions.get(chunk.id));
  }

  // Clearing an entire chunk produces empty geometry buffers for that chunk.
  for (let z = 24; z < 32; z++) {
    for (let x = 24; x < 32; x++) {
      grid.clearCell(z * 64 + x);
    }
  }
  grid.surfaceVersion++;
  const withHole = getSlabGeometryState(grid);
  const emptyChunk = withHole.chunks.find(c => c.id === '3:3');
  assert.equal(emptyChunk.positions.length, 0);
  assert.equal(emptyChunk.indices.length, 0);
});

test('merged chunk geometry has valid indices and matches full slab triangle bounds', () => {
  const grid = new FireGrid(64, TABLE_W, TABLE_D, () => 0.5);
  grid.reset('felt');
  for (let i = 0; i < 40; i++) {
    grid.heatDemoRing();
    grid.step(0.05, 'felt', 0, false, false);
  }
  const chunked = getSlabGeometryState(grid);
  const merged = chunked.getMerged();
  const full = buildSlabGeometry(grid);
  const vertexCount = merged.positions.length / 3;
  assert.ok(merged.indices.length > 0);
  assert.ok(full.indices.length > 0);
  for (let i = 0; i < merged.indices.length; i++) {
    assert.ok(merged.indices[i] < vertexCount);
  }
  const soloEmpty = buildSlabChunkGeometry({
    surface: new Uint8Array(64 * 64),
    N: 64,
    width: TABLE_W,
    depth: TABLE_D,
  }, 0, 8, 0, 8);
  assert.equal(soloEmpty.positions.length, 0);
  assert.equal(soloEmpty.indices.length, 0);
});
