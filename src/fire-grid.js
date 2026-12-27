import * as THREE from 'three';
import { ANCHOR_SIZE, FIRE_PROFILES, SLAB_HEIGHT_STEPS } from './config.js';

import { slabSurfaceY } from './slab-geometry.js';

export { FIRE_PROFILES };

export class FireGrid {
  constructor(size, width, depth, random = Math.random) {
    this.width = width;
    this.depth = depth;
    this.random = random;
    this.N = size;
    const len = size * size;
    this.temp = new Float32Array(len);
    this.tempNext = new Float32Array(len);
    this.fuel = new Float32Array(len);
    this.moisture = new Float32Array(len);
    this.char = new Float32Array(len);
    this.flame = new Float32Array(len);
    this.thickness = new Float32Array(len);
    this.surface = new Uint8Array(len);
    this.anchors = new Uint8Array(len);
    this.surfaceVersion = 0;
    for (let z = 0; z < size; z++) {
      for (let x = 0; x < size; x++) {
        const [wx, wz] = this.cellToWorld(x, z);
        this.anchors[z * size + x] = Number(
          width / 2 - Math.abs(wx) <= ANCHOR_SIZE && depth / 2 - Math.abs(wz) <= ANCHOR_SIZE
        );
      }
    }
    this.rgba = new Uint8Array(len * 4);
    this.tex = new THREE.DataTexture(this.rgba, size, size, THREE.RGBAFormat);
    this.tex.magFilter = THREE.LinearFilter;
    this.tex.minFilter = THREE.LinearFilter;
    this.reset('oak');
  }

  reset(skin) {
    const p = FIRE_PROFILES[skin];
    this.temp.fill(0);
    this.tempNext.fill(0);
    this.char.fill(0);
    this.flame.fill(0);
    this.moisture.fill(p.moisture);
    this.thickness.fill(1);
    this.surface.fill(SLAB_HEIGHT_STEPS);
    this.surfaceVersion++;
    for (let i = 0; i < this.N * this.N; i++) {
      this.fuel[i] = p.fuelInit * (0.85 + this.random() * 0.15);
    }
    this.upload();
  }

  worldToCell(x, z) {
    const u = (x / this.width) + 0.5;
    const v = (z / this.depth) + 0.5;
    return [Math.floor(u * this.N), Math.floor(v * this.N)];
  }

  cellToWorld(cx, cz) {
    return [((cx + 0.5) / this.N - 0.5) * this.width, ((cz + 0.5) / this.N - 0.5) * this.depth];
  }

  igniteWorld(x, z, radius = 0.8, strength = 1.0, addFuel = 0.0, innerRadius = 0) {
    const [cx0, cz0] = this.worldToCell(x, z);
    const cellWidth = this.width / this.N;
    const cellDepth = this.depth / this.N;
    const columns = Math.ceil(radius / cellWidth);
    const rows = Math.ceil(radius / cellDepth);
    for (let dz = -rows; dz <= rows; dz++) {
      for (let dx = -columns; dx <= columns; dx++) {
        const cx = cx0 + dx, cz = cz0 + dz;
        if (cx < 0 || cx >= this.N || cz < 0 || cz >= this.N) continue;
        const idx = cz * this.N + cx;
        if (this.anchors[idx] || this.surface[idx] === 0) continue;
        const distance = Math.hypot((cx + 0.5) * cellWidth - this.width / 2 - x, (cz + 0.5) * cellDepth - this.depth / 2 - z);
        if (distance >= innerRadius && distance <= radius) {
          const falloff = innerRadius > 0 ? 2 * (distance - innerRadius) / (radius - innerRadius) - 1 : distance / radius;
          const weight = 1 - falloff * falloff;
          this.temp[idx] = Math.min(1, Math.max(this.temp[idx], weight * strength));
          if (addFuel > 0) this.fuel[idx] = Math.min(1, this.fuel[idx] + addFuel * weight);
        }
      }
    }
  }

  sampleWorld(x, z) {
    const [cx, cz] = this.worldToCell(x, z);
    if (cx < 0 || cx >= this.N || cz < 0 || cz >= this.N) return { temp: 0, flame: 0, char: 0 };
    const idx = cz * this.N + cx;
    return { temp: this.temp[idx], flame: this.flame[idx], char: this.char[idx] };
  }

  surfaceHeight(x, z) {
    const [cx, cz] = this.worldToCell(x, z);
    if (cx < 0 || cx >= this.N || cz < 0 || cz >= this.N) return null;
    const level = this.surface[cz * this.N + cx];
    return level > 0 ? slabSurfaceY(level) : null;
  }

  sampleChimneys() {
    const openings = [];
    for (let z = 0; z < this.N; z++) {
      for (let x = 0; x < this.N; x++) {
        const i = z * this.N + x;
        if (this.surface[i] !== 0) continue;
        const heat = Math.max(
          x > 0 ? this.temp[i - 1] : 0,
          x < this.N - 1 ? this.temp[i + 1] : 0,
          z > 0 ? this.temp[i - this.N] : 0,
          z < this.N - 1 ? this.temp[i + this.N] : 0
        );
        if (heat <= 0.25) continue;
        const [wx, wz] = this.cellToWorld(x, z);
        openings.push({ x: wx, z: wz, heat });
      }
    }
    return openings;
  }

  sampleActiveFlames(stride = 2, threshold = 0.14) {
    const hotspots = [];
    let lx = 0, lz = 0, lw = 0;
    let rx = 0, rz = 0, rw = 0;

    for (let z = 0; z < this.N; z += stride) {
      for (let x = 0; x < this.N; x += stride) {
        const intensity = this.flame[z * this.N + x];
        if (intensity > threshold) {
          const [wx, wz] = this.cellToWorld(x, z);
          hotspots.push({ x: wx, z: wz, intensity });
          if (wx < 0) { lx += wx * intensity; lz += wz * intensity; lw += intensity; }
          else { rx += wx * intensity; rz += wz * intensity; rw += intensity; }
        }
      }
    }
    hotspots.sort((a, b) => b.intensity - a.intensity);
    return {
      hotspots,
      leftCluster: lw > 0.1 ? { x: lx / lw, z: lz / lw, weight: lw } : null,
      rightCluster: rw > 0.1 ? { x: rx / rw, z: rz / rw, weight: rw } : null,
    };
  }

  step(dt, skin, windX, rainOn, sandOn) {
    const p = FIRE_PROFILES[skin];
    const N = this.N;
    let burnCount = 0, charSum = 0, holeCount = 0, maxTemp = 0, surfaceChanged = false;
    const coolMult = (rainOn ? 4.8 : 1.0) * (sandOn ? 1.7 : 1.0);
    const wL = 0.25 + Math.max(0, windX) * 0.22;
    const wR = 0.25 + Math.max(0, -windX) * 0.22;
    const erosion = p.erosion * (rainOn ? 0.15 : 1) * (sandOn ? 0.45 : 1);
    for (let z = 0; z < N; z++) {
      for (let x = 0; x < N; x++) {
        const i = z * N + x;
        if (this.anchors[i] || this.surface[i] === 0) {
          this.tempNext[i] = 0;
          continue;
        }
        const left = x > 0 ? i - 1 : -1;
        const right = x < N - 1 ? i + 1 : -1;
        const back = z > 0 ? i - N : -1;
        const front = z < N - 1 ? i + N : -1;
        const holes = Number(this.surface[left] === 0) + Number(this.surface[right] === 0)
          + Number(this.surface[back] === 0) + Number(this.surface[front] === 0);
        const draft = 1 + holes * 0.65;
        const avg = ((this.temp[left] ?? 0) * wL + (this.temp[right] ?? 0) * wR
          + ((this.temp[back] ?? 0) + (this.temp[front] ?? 0)) * 0.25) / (wL + wR + 0.5);
        let heat = this.temp[i] + (avg - this.temp[i]) * Math.min(0.85, p.spread * dt * 16);
        if (p.meltable) {
          if (heat > p.ignition) {
            this.thickness[i] = Math.max(0, this.thickness[i] - erosion * heat * dt);
            this.char[i] = 1 - this.thickness[i];
          }
        } else {
          // Heating first dries the material. The remaining heat can then drive pyrolysis.
          if (rainOn) this.moisture[i] = Math.min(1, this.moisture[i] + dt * 0.35);
          if (heat > 0.12) {
            const evaporated = Math.min(this.moisture[i], (heat - 0.12) * dt * 2.5);
            this.moisture[i] -= evaporated;
            heat -= evaporated * 0.75;
          }
          if (heat > p.ignition && this.fuel[i] > 0.005) {
            const burn = Math.min(this.fuel[i], p.burnRate * draft * (0.65 + this.random() * 0.7)
              * dt * (rainOn ? 0.2 : 1) * (1 - this.moisture[i] * 0.5));
            this.fuel[i] -= burn;
            if (p.fuelInit > 0) this.char[i] = Math.min(1, this.char[i] + burn * 1.15);
            heat = Math.min(1, heat + burn * p.heatGen * 2.4);
            this.flame[i] = Math.min(1, this.flame[i] * 0.72 + Math.min(1, heat * 1.1) * 0.28);
            burnCount++;
          } else {
            this.flame[i] = Math.max(0, this.flame[i] - dt * (rainOn ? 3.5 : 1.5));
          }
          // Char insulates the core. Hot, oxygenated char oxidizes and erodes the slab.
          if (this.char[i] > 0.25 && heat > p.ignition) {
            const oxidized = erosion * heat * draft * (1 - 0.52 * this.char[i]) * dt;
            this.thickness[i] = Math.max(0, this.thickness[i] - oxidized);
            heat = Math.min(1, heat + oxidized * 1.3);
          }
        }
        this.tempNext[i] = Math.max(0, heat - p.cool * coolMult * dt);
      }
    }
    for (let i = 0; i < this.surface.length; i++) {
      const level = Math.ceil(this.thickness[i] * SLAB_HEIGHT_STEPS);
      if (level !== this.surface[i]) {
        this.surface[i] = level;
        surfaceChanged = true;
      }
      if (level === 0) {
        holeCount++;
        this.tempNext[i] = this.flame[i] = this.fuel[i] = 0;
      }
      maxTemp = Math.max(maxTemp, this.tempNext[i]);
      charSum += this.char[i];
    }
    if (surfaceChanged) this.surfaceVersion++;
    this.temp.set(this.tempNext);
    this.upload();
    return { burnPct: burnCount / (N * N), charPct: charSum / (N * N),
      holePct: holeCount / (N * N), maxTempC: Math.round(22 + maxTemp * 840) };
  }

  upload() {
    const len = this.N * this.N;
    for (let i = 0; i < len; i++) {
      this.rgba[i * 4]     = Math.min(255, this.temp[i] * 255);
      this.rgba[i * 4 + 1] = Math.min(255, this.fuel[i] * 255);
      this.rgba[i * 4 + 2] = Math.min(255, this.char[i] * 255);
      this.rgba[i * 4 + 3] = Math.min(255, this.flame[i] * 255);
    }
    this.tex.needsUpdate = true;
  }
}
