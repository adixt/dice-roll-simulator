import { SLAB_DEPTH } from './config.js';

export const SAND_COLUMNS = 40;
export const SAND_ROWS = 28;
export const SAND_DEPTH = 0.42;
const MIN_DEPTH = 0.008;

export function distanceToPolyline(x, z, points) {
  if (!points.length) return Infinity;
  if (points.length === 1) return Math.hypot(x - points[0].x, z - points[0].z);
  let minDist = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const lenSq = abx * abx + abz * abz;
    const t = lenSq > 1e-12
      ? Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.z) * abz) / lenSq))
      : 0;
    const dist = Math.hypot(x - (a.x + abx * t), z - (a.z + abz * t));
    if (dist < minDist) minDist = dist;
  }
  return minDist;
}

export class SandGrid {
  constructor(fireGrid, columns = SAND_COLUMNS, rows = SAND_ROWS) {
    this.fireGrid = fireGrid;
    this.columns = columns;
    this.rows = rows;
    this.dx = fireGrid.width / columns;
    this.dz = fireGrid.depth / rows;
    this.height = new Float64Array(columns * rows);
    this.wetness = new Float32Array(this.height.length);
    this.ground = new Float32Array(this.height.length);
    this.floorCells = new Int32Array(this.height.length);
    this.fineToSand = new Int32Array(fireGrid.surface.length);
    this.fineCount = new Uint16Array(this.height.length);
    this.openCount = new Uint16Array(this.height.length);
    this.supported = new Uint8Array(this.height.length);
    this.initialDepth = Float64Array.from(this.height, (_, index) => {
      const col = index % columns, row = Math.floor(index / columns);
      const edge = Math.min(col, columns - 1 - col, row, rows - 1 - row);
      const [x, z] = this.cellCenter(index);
      const [cx, cz] = fireGrid.worldToCell(x, z);
      this.floorCells[index] = cz * fireGrid.N + cx;
      return SAND_DEPTH * Math.min(1, (edge + 1) / 3);
    });
    for (let i = 0; i < this.fineToSand.length; i++) {
      const index = this.cellAt(...fireGrid.cellToWorld(i % fireGrid.N, Math.floor(i / fireGrid.N)));
      this.fineToSand[i] = index;
      this.fineCount[index]++;
    }
    this.initialVolume = this.initialDepth.reduce((sum, h) => sum + h, 0);
    this.enabled = false;
    this.version = 0;
    this.floorVersion = -1;
    this.syncGround();
  }

  cellCenter(index) {
    return [(index % this.columns + 0.5) * this.dx - this.fireGrid.width / 2,
      (Math.floor(index / this.columns) + 0.5) * this.dz - this.fireGrid.depth / 2];
  }

  cellAt(x, z) {
    const col = Math.floor((x + this.fireGrid.width / 2) / this.dx);
    const row = Math.floor((z + this.fireGrid.depth / 2) / this.dz);
    return col < 0 || col >= this.columns || row < 0 || row >= this.rows ? -1 : row * this.columns + col;
  }

  reset() {
    this.height.set(this.initialDepth);
    this.wetness.fill(0);
    this.version++;
    this.syncGround(true);
  }

  setEnabled(active) {
    if (this.enabled === active) return;
    if (active) this.reset();
    this.enabled = active;
    if (!active) this.version++;
  }

  get volumeFraction() {
    return this.enabled ? this.height.reduce((sum, h) => sum + h, 0) / this.initialVolume : 0;
  }

  depthAt(x, z) {
    if (!this.enabled) return 0;
    return this.height[this.cellAt(x, z)] ?? 0;
  }

  syncGround(force = false) {
    if (!force && this.floorVersion === this.fireGrid.surfaceVersion) return;
    this.openCount.fill(0);
    for (let i = 0; i < this.fineToSand.length; i++) {
      if (!this.fireGrid.surface[i]) this.openCount[this.fineToSand[i]]++;
    }
    for (let i = 0; i < this.height.length; i++) {
      const y = this.fireGrid.surfaceHeight(...this.cellCenter(i));
      this.supported[i] = Number(y !== null);
      this.ground[i] = y ?? -SLAB_DEPTH;
    }
    this.floorVersion = this.fireGrid.surfaceVersion;
    this.version++;
  }

  displace(index, amount) {
    const x = index % this.columns, z = Math.floor(index / this.columns);
    const neighbors = [];
    for (let row = Math.max(0, z - 1); row <= Math.min(this.rows - 1, z + 1); row++) {
      for (let col = Math.max(0, x - 1); col <= Math.min(this.columns - 1, x + 1); col++) {
        const neighbor = row * this.columns + col;
        if (neighbor !== index) neighbors.push(neighbor);
      }
    }
    if (!neighbors.length || amount <= 0) return;
    const displaced = Math.min(amount, this.height[index]);
    if (displaced <= 0) return;
    this.height[index] -= displaced;
    for (const neighbor of neighbors) this.height[neighbor] += displaced / neighbors.length;
    this.version++;
  }

  expose(testCell, fraction, receive = () => true) {
    if (!this.enabled) return;
    const exposed = [];
    const outer = [];
    const fallback = [];
    for (let i = 0; i < this.height.length; i++) {
      const [x, z] = this.cellCenter(i);
      if (testCell(x, z)) exposed.push(i);
      else if (this.supported[i]) {
        fallback.push(i);
        if (receive(x, z)) outer.push(i);
      }
    }
    const targets = outer.length ? outer : fallback;
    if (!targets.length) return;
    let displaced = 0;
    for (const i of exposed) {
      const amount = this.height[i] * fraction;
      this.height[i] -= amount;
      displaced += amount;
    }
    if (!displaced) return;
    const share = displaced / targets.length;
    for (const i of targets) this.height[i] += share;
    this.version++;
  }

  exposeAlongPath(points, innerRadius, fraction, outerRadius) {
    if (!this.enabled || !points.length) return;
    this.expose(
      (x, z) => distanceToPolyline(x, z, points) < innerRadius,
      fraction,
      (x, z) => distanceToPolyline(x, z, points) < outerRadius
    );
  }

  reactToDie({ x, z, bottom, mass, velocity }, dt) {
    if (!this.enabled) return null;
    const index = this.cellAt(x, z);
    if (!this.supported[index] || this.height[index] < MIN_DEPTH) return null;
    const base = this.fireGrid.surfaceHeight(x, z);
    if (base === null) return null;
    const depth = base + this.height[index] - bottom;
    if (depth <= 0) return null;

    const verticalForce = Math.max(0, Math.min(mass * 80,
      1450 * depth ** 1.55 - velocity.y * mass * (4 + 8 * depth)));
    const shear = Math.min(0.55, dt * depth * (17 + this.wetness[index] * 8));
    const press = dt * depth * (0.32 + mass * 0.18) * (1 + Math.max(0, -velocity.y) * 0.12);
    this.displace(index, press);
    return { x: -velocity.x * mass * shear, y: verticalForce * dt, z: -velocity.z * mass * shear };
  }

  step(dt, rainOn, onDrain) {
    if (!this.enabled) return 0;
    this.syncGround();
    let changed = false;
    for (let i = 0; i < this.height.length; i++) {
      const previousWetness = this.wetness[i];
      const heat = this.fireGrid.temp[this.floorCells[i]];
      this.wetness[i] = Math.max(0, Math.min(1, previousWetness + dt * (rainOn ? 0.32 : -0.035 * (1 + heat * 8))));
      if (Math.abs(previousWetness - this.wetness[i]) > 0.001) changed = true;

      if ((!this.supported[i] || this.openCount[i] > 0) && this.height[i] > 0) {
        const opening = this.supported[i] ? this.openCount[i] / this.fineCount[i] : 1;
        const drained = Math.min(this.height[i], dt * 1.3 * opening);
        this.height[i] -= drained;
        changed = true;
        if (drained > MIN_DEPTH) {
          const [x, z] = this.cellCenter(i);
          onDrain?.(x, -SLAB_DEPTH, z, drained);
        }
      }
    }
    const flow = Math.min(0.35, dt * 4);
    const slope = this.wetness.map(wet => Math.tan((34 + wet * 26) * Math.PI / 180));
    const transfer = (a, b, distance) => {
      const ga = this.supported[a] ? this.ground[a] : this.ground[b];
      const gb = this.supported[b] ? this.ground[b] : this.ground[a];
      const difference = this.height[a] + ga - (this.height[b] + gb);
      const [from, to] = difference >= 0 ? [a, b] : [b, a];
      if (!this.supported[from]) return;
      const amount = Math.min(this.height[from], (Math.abs(difference) - slope[from] * distance) * flow);
      if (amount <= 1e-6) return;
      this.height[from] -= amount;
      this.height[to] += amount;
      changed = true;
    };
    for (let z = 0; z < this.rows; z++) {
      for (let x = 0; x < this.columns; x++) {
        const i = z * this.columns + x;
        if (x + 1 < this.columns) transfer(i, i + 1, this.dx);
        if (z + 1 < this.rows) transfer(i, i + this.columns, this.dz);
      }
    }
    if (changed) this.version++;
    return this.volumeFraction;
  }
}
