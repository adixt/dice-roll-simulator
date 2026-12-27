import { SLAB_DEPTH, SLAB_HEIGHT_STEPS } from './config.js';

export function slabSurfaceY(level) {
  return SLAB_DEPTH * 0.72 * (level / SLAB_HEIGHT_STEPS - 1);
}

export function buildSlabGeometry({ surface, N, width, depth, rows = N }) {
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

  if (surface.every(level => level === SLAB_HEIGHT_STEPS)) {
    const [x0, x1, z0, z1] = [-width / 2, width / 2, -depth / 2, depth / 2];
    horizontalFaces(x0, x1, z0, z1, 0);
    walls(x0, x1, z0, z1, 0, bottom, bottom, bottom, bottom);
  } else {
    tessellate(0, N, 0, rows);
    function edgeHeight(x, z) {
      const level = x >= 0 && x < N && z >= 0 && z < rows ? surface[z * N + x] : 0;
      return level ? slabSurfaceY(level) : bottom;
    }

    for (let z = 0; z < rows; z++) {
      for (let x = 0; x < N; x++) {
        const level = surface[z * N + x];
        if (!level) continue;
        walls(worldX(x), worldX(x + 1), worldZ(z), worldZ(z + 1), slabSurfaceY(level),
          edgeHeight(x - 1, z), edgeHeight(x + 1, z), edgeHeight(x, z - 1), edgeHeight(x, z + 1));
      }
    }
  }

  return { positions: new Float32Array(positions), indices: new Uint32Array(indices) };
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
