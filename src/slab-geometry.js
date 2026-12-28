import { SLAB_DEPTH, SLAB_HEIGHT_STEPS } from './config.js';

export function slabSurfaceY(level) {
  return SLAB_DEPTH * 0.72 * (level / SLAB_HEIGHT_STEPS - 1);
}

export const SLAB_CHUNK_SIZE = 8;

const slabGeometryCache = new WeakMap();

export function buildSlabChunkGeometry({ surface, N, width, depth, rows = N }, xStart, xEnd, zStart, zEnd) {
  const positions = [];
  const indices = [];
  const bottom = -SLAB_DEPTH;
  const worldX = x => (x / N - 0.5) * width;
  const worldZ = z => (z / rows - 0.5) * depth;

  function quad(a, b, c, d) {
    const index = positions.length / 3;
    positions.push(...a, ...b, ...c, ...d);
    indices.push(index, index + 1, index + 2, index, index + 2, index + 3);
  }

  function horizontalFaces(x0, x1, z0, z1, top) {
    quad([x0, top, z0], [x0, top, z1], [x1, top, z1], [x1, top, z0]);
    quad([x0, bottom, z0], [x1, bottom, z0], [x1, bottom, z1], [x0, bottom, z1]);
  }

  function walls(x0, x1, z0, z1, top, left, right, back, front) {
    if (left < top) quad([x0, left, z0], [x0, left, z1], [x0, top, z1], [x0, top, z0]);
    if (right < top) quad([x1, right, z1], [x1, right, z0], [x1, top, z0], [x1, top, z1]);
    if (back < top) quad([x1, back, z0], [x0, back, z0], [x0, top, z0], [x1, top, z0]);
    if (front < top) quad([x0, front, z1], [x1, front, z1], [x1, top, z1], [x0, top, z1]);
  }

  function flatRegion(x0, x1, z0, z1) {
    const level = surface[z0 * N + x0];
    for (let z = z0; z < z1; z++) {
      for (let x = x0; x < x1; x++) {
        if (surface[z * N + x] !== level) return false;
      }
    }
    if (level === 0) return true;
    const top = slabSurfaceY(level);
    if (x1 - x0 === 1 && z1 - z0 === 1) {
      horizontalFaces(worldX(x0), worldX(x1), worldZ(z0), worldZ(z1), top);
      return true;
    }

    // Weld shared edges between regions by retaining every cell vertex along their perimeter.
    const perimeter = [];
    for (let z = z0; z < z1; z++) perimeter.push([worldX(x0), worldZ(z)]);
    for (let x = x0; x < x1; x++) perimeter.push([worldX(x), worldZ(z1)]);
    for (let z = z1; z > z0; z--) perimeter.push([worldX(x1), worldZ(z)]);
    for (let x = x1; x > x0; x--) perimeter.push([worldX(x), worldZ(z0)]);

    for (const [y, reverse] of [[top, false], [bottom, true]]) {
      const center = positions.length / 3;
      positions.push(worldX((x0 + x1) / 2), y, worldZ((z0 + z1) / 2));
      perimeter.forEach(([x, z], i) => {
        positions.push(x, y, z);
        const a = center + 1 + i;
        const b = center + 1 + (i + 1) % perimeter.length;
        indices.push(center, reverse ? b : a, reverse ? a : b);
      });
    }
    return true;
  }

  function tessellate(x0, x1, z0, z1) {
    if (flatRegion(x0, x1, z0, z1)) return;
    if (x1 - x0 >= z1 - z0) {
      const mid = Math.floor((x0 + x1) / 2);
      tessellate(x0, mid, z0, z1);
      tessellate(mid, x1, z0, z1);
    } else {
      const mid = Math.floor((z0 + z1) / 2);
      tessellate(x0, x1, z0, mid);
      tessellate(x0, x1, mid, z1);
    }
  }

  function edgeHeight(x, z) {
    const level = x >= 0 && x < N && z >= 0 && z < rows ? surface[z * N + x] : 0;
    return level ? slabSurfaceY(level) : bottom;
  }

  let hasSolid = false;
  for (let z = zStart; z < zEnd && !hasSolid; z++) {
    for (let x = xStart; x < xEnd; x++) {
      if (surface[z * N + x] > 0) {
        hasSolid = true;
        break;
      }
    }
  }
  if (!hasSolid) {
    return { positions: new Float32Array(0), indices: new Uint32Array(0) };
  }

  tessellate(xStart, xEnd, zStart, zEnd);
  for (let z = zStart; z < zEnd; z++) {
    for (let x = xStart; x < xEnd; x++) {
      const level = surface[z * N + x];
      if (!level) continue;
      walls(worldX(x), worldX(x + 1), worldZ(z), worldZ(z + 1), slabSurfaceY(level),
        edgeHeight(x - 1, z), edgeHeight(x + 1, z), edgeHeight(x, z - 1), edgeHeight(x, z + 1));
    }
  }

  return { positions: new Float32Array(positions), indices: new Uint32Array(indices) };
}

function buildIntactSlabGeometry({ width, depth }) {
  const [x0, x1, z0, z1] = [-width / 2, width / 2, -depth / 2, depth / 2];
  const bottom = -SLAB_DEPTH;
  const positions = [];
  const indices = [];
  function quad(a, b, c, d) {
    const index = positions.length / 3;
    positions.push(...a, ...b, ...c, ...d);
    indices.push(index, index + 1, index + 2, index, index + 2, index + 3);
  }
  quad([x0, 0, z0], [x0, 0, z1], [x1, 0, z1], [x1, 0, z0]);
  quad([x0, bottom, z0], [x1, bottom, z0], [x1, bottom, z1], [x0, bottom, z1]);
  quad([x0, bottom, z0], [x0, bottom, z1], [x0, 0, z1], [x0, 0, z0]);
  quad([x1, bottom, z1], [x1, bottom, z0], [x1, 0, z0], [x1, 0, z1]);
  quad([x1, bottom, z0], [x0, bottom, z0], [x0, 0, z0], [x1, 0, z0]);
  quad([x0, bottom, z1], [x1, bottom, z1], [x1, 0, z1], [x0, 0, z1]);
  return { positions: new Float32Array(positions), indices: new Uint32Array(indices) };
}

export function buildSlabGeometry(grid) {
  const { surface, N, rows = N } = grid;
  if (surface.every(level => level === SLAB_HEIGHT_STEPS)) {
    return buildIntactSlabGeometry(grid);
  }
  return buildSlabChunkGeometry(grid, 0, N, 0, rows);
}

function mergeChunks(chunks) {
  let totalPositions = 0;
  let totalIndices = 0;
  for (const chunk of chunks) {
    totalPositions += chunk.positions.length;
    totalIndices += chunk.indices.length;
  }
  const positions = new Float32Array(totalPositions);
  const indices = new Uint32Array(totalIndices);
  let posOffset = 0;
  let idxOffset = 0;
  let vertexOffset = 0;
  for (const chunk of chunks) {
    positions.set(chunk.positions, posOffset);
    const chunkIndices = chunk.indices;
    for (let i = 0; i < chunkIndices.length; i++) {
      indices[idxOffset + i] = chunkIndices[i] + vertexOffset;
    }
    posOffset += chunk.positions.length;
    idxOffset += chunkIndices.length;
    vertexOffset += chunk.positions.length / 3;
  }
  return { positions, indices };
}

export function getSlabGeometryState(fireGrid, { chunkSize = SLAB_CHUNK_SIZE } = {}) {
  const { surface, N, rows = N, surfaceVersion } = fireGrid;
  let cache = slabGeometryCache.get(fireGrid);
  if (cache && cache.version === surfaceVersion && cache.chunkSize === chunkSize) {
    return cache.state;
  }

  const start = performance.now();
  const intact = surface.every(level => level === SLAB_HEIGHT_STEPS);
  const chunksX = Math.ceil(N / chunkSize);
  const chunksZ = Math.ceil(rows / chunkSize);
  const totalChunks = chunksX * chunksZ;

  if (!cache || cache.chunkSize !== chunkSize || cache.prevSurface.length !== surface.length) {
    cache = {
      version: -1,
      chunkSize,
      intact: false,
      prevSurface: new Uint8Array(surface.length),
      chunkMap: new Map(),
      state: null,
    };
    slabGeometryCache.set(fireGrid, cache);
  }

  let dirtyChunks = 0;
  if (intact) {
    const geom = buildIntactSlabGeometry(fireGrid);
    cache.chunkMap.clear();
    cache.chunkMap.set('intact', {
      id: 'intact',
      version: surfaceVersion,
      positions: geom.positions,
      indices: geom.indices,
    });
    dirtyChunks = 1;
    cache.intact = true;
  } else {
    const rebuildAll = cache.version < 0 || cache.intact;
    const dirty = new Uint8Array(totalChunks);
    if (rebuildAll) {
      dirty.fill(1);
    } else {
      const prev = cache.prevSurface;
      for (let z = 0; z < rows; z++) {
        const cz = Math.floor(z / chunkSize);
        const z0 = cz * chunkSize;
        const z1 = Math.min(rows, z0 + chunkSize);
        for (let x = 0; x < N; x++) {
          const i = z * N + x;
          if (surface[i] === prev[i]) continue;
          const cx = Math.floor(x / chunkSize);
          const x0 = cx * chunkSize;
          const x1 = Math.min(N, x0 + chunkSize);
          dirty[cz * chunksX + cx] = 1;
          // Border changes can alter wall faces on adjacent chunks.
          if (x === x0 && cx > 0) dirty[cz * chunksX + (cx - 1)] = 1;
          if (x === x1 - 1 && cx + 1 < chunksX) dirty[cz * chunksX + (cx + 1)] = 1;
          if (z === z0 && cz > 0) dirty[(cz - 1) * chunksX + cx] = 1;
          if (z === z1 - 1 && cz + 1 < chunksZ) dirty[(cz + 1) * chunksX + cx] = 1;
        }
      }
    }

    if (cache.intact) cache.chunkMap.delete('intact');
    for (let cz = 0; cz < chunksZ; cz++) {
      const z0 = cz * chunkSize;
      const z1 = Math.min(rows, z0 + chunkSize);
      for (let cx = 0; cx < chunksX; cx++) {
        if (!dirty[cz * chunksX + cx]) continue;
        dirtyChunks++;
        const x0 = cx * chunkSize;
        const x1 = Math.min(N, x0 + chunkSize);
        const id = `${cx}:${cz}`;
        const prevChunk = cache.chunkMap.get(id);
        const geom = buildSlabChunkGeometry(fireGrid, x0, x1, z0, z1);
        cache.chunkMap.set(id, {
          id,
          version: (prevChunk?.version ?? 0) + 1,
          positions: geom.positions,
          indices: geom.indices,
        });
      }
    }
    cache.intact = false;
  }

  cache.prevSurface.set(surface);
  cache.version = surfaceVersion;

  const chunks = Array.from(cache.chunkMap.values());
  let triangles = 0;
  for (const chunk of chunks) triangles += chunk.indices.length / 3;
  const buildMs = performance.now() - start;

  let merged = null;
  cache.state = {
    version: surfaceVersion,
    intact,
    chunks,
    buildStats: { dirtyChunks, totalChunks: intact ? 1 : totalChunks, triangles, buildMs },
    getMerged() {
      merged ??= mergeChunks(chunks);
      return merged;
    },
  };
  return cache.state;
}

export function buildIslandGeometry({ N, width, depth }, cells) {
  const columns = cells.map(({ index }) => index % N);
  const rows = cells.map(({ index }) => Math.floor(index / N));
  const left = Math.min(...columns), front = Math.min(...rows);
  const nx = Math.max(...columns) - left + 1, nz = Math.max(...rows) - front + 1;
  const dx = width / N, dz = depth / N;
  const w = nx * dx, d = nz * dz;
  const surface = new Uint8Array(nx * nz);
  cells.forEach(({ level }, i) => { surface[(rows[i] - front) * nx + columns[i] - left] = level; });

  const colliders = [];
  for (let z = 0; z < nz; z++) {
    for (let x = 0; x < nx;) {
      const level = surface[z * nx + x];
      let end = x + 1;
      while (end < nx && surface[z * nx + end] === level) end++;
      if (level) {
        const height = slabSurfaceY(level) + SLAB_DEPTH;
        colliders.push({
          halfSize: [(end - x) * dx / 2, height / 2, dz / 2],
          offset: [(x + end) * dx / 2 - w / 2, height / 2 - SLAB_DEPTH, (z + 0.5) * dz - d / 2],
        });
      }
      x = end;
    }
  }
  return {
    ...buildSlabGeometry({ surface, N: nx, rows: nz, width: w, depth: d }),
    colliders,
    origin: { x: left * dx + w / 2 - width / 2, y: 0, z: front * dz + d / 2 - depth / 2 },
  };
}
