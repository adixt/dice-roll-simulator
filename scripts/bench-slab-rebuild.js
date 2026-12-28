import { performance } from 'node:perf_hooks';
import * as THREE from 'three';
import { createArena, initArenaPhysics, TABLE_D, TABLE_W } from '../src/arena.js';
import { createAllTemplates } from '../src/dice.js';
import { FireGrid } from '../src/fire-grid.js';
import { buildSlabGeometry } from '../src/slab-geometry.js';

await initArenaPhysics();

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.floor(p * sorted.length));
  return sorted[index];
}

function measure(label, fn, { warmup = 3, iterations = 20 } = {}) {
  for (let i = 0; i < warmup; i++) fn(i);
  const samples = [];
  for (let i = 0; i < iterations; i++) {
    const start = performance.now();
    fn(i + warmup);
    samples.push(performance.now() - start);
  }
  const med = percentile(samples, 0.5);
  const p95 = percentile(samples, 0.95);
  console.log(`  ${label}: median=${med.toFixed(2)} ms, p95=${p95.toFixed(2)} ms`);
  return { median: med, p95 };
}

function syncRenderMesh(geometryData) {
  const { positions, indices } = geometryData;
  const geometry = new THREE.BufferGeometry();
  const uvs = new Float32Array((positions.length / 3) * 2);
  for (let i = 0, uv = 0; i < positions.length; i += 3) {
    uvs[uv++] = positions[i] / TABLE_W + 0.5;
    uvs[uv++] = 0.5 - positions[i + 2] / TABLE_D;
  }
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  geometry.dispose();
  return indices.length / 3;
}

async function benchScenario(name, setupGrid, stepAfterWarmup) {
  const grid = new FireGrid(64, TABLE_W, TABLE_D, () => 0.5);
  setupGrid(grid);

  const arena = createArena(grid);
  const templates = createAllTemplates();
  arena.addDie(templates.K6.hull, 'acrylic');
  arena.addDie(templates.K20.hull, 'metal');
  arena.setEnvironment(name.includes('felt') ? 'felt' : 'oak');
  arena.syncSlab(true);

  const baselineGeom = buildSlabGeometry(grid);
  const triCount = baselineGeom.indices.length / 3;
  console.log(`\nScenario: ${name} (${triCount} triangles)`);

  let cachedGeom = baselineGeom;
  measure('geometry (buildSlabGeometry)', () => {
    cachedGeom = buildSlabGeometry(grid);
  });

  measure('render mesh (BufferGeometry + UVs + normals)', () => {
    syncRenderMesh(cachedGeom);
  });

  measure('arena.syncSlab(true) [full version bump]', () => {
    grid.surfaceVersion++;
    arena.syncSlab(true);
  });

  if (stepAfterWarmup) {
    measure('arena.syncSlab(true) [1 incremental ring step]', () => {
      stepAfterWarmup(grid);
      arena.syncSlab(true);
    });
  }

  arena.dispose();
}

await benchScenario('intact oak slab', grid => {
  grid.reset('oak');
});

await benchScenario(
  'damaged felt slab (80 heatDemoRing steps)',
  grid => {
    grid.reset('felt');
    for (let i = 0; i < 80; i++) {
      grid.heatDemoRing();
      grid.step(0.05, 'felt', 0, false, false);
    }
  },
  grid => {
    grid.heatDemoRing();
    grid.step(0.05, 'felt', 0, false, false);
  }
);
