import * as THREE from 'three';
import { FIRE_PROFILES } from './config.js';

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
    this.char = new Float32Array(len);
    this.flame = new Float32Array(len);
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
        if (cx < 1 || cx >= this.N - 1 || cz < 1 || cz >= this.N - 1) continue;
        const distance = Math.hypot((cx + 0.5) * cellWidth - this.width / 2 - x, (cz + 0.5) * cellDepth - this.depth / 2 - z);
        if (distance >= innerRadius && distance <= radius) {
          const idx = cz * this.N + cx;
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

  sampleActiveFlames(stride = 2, threshold = 0.14) {
    const hotspots = [];
    let lx = 0, lz = 0, lw = 0;
    let rx = 0, rz = 0, rw = 0;

    for (let z = 1; z < this.N - 1; z += stride) {
      for (let x = 1; x < this.N - 1; x += stride) {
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
    let burnCount = 0, charSum = 0;
    const coolMult = (rainOn ? 4.8 : 1.0) * (sandOn ? 1.7 : 1.0);
    for (let z = 1; z < N - 1; z++) {
      for (let x = 1; x < N - 1; x++) {
        const i = z * N + x;
        const wL = 0.25 + Math.max(0, windX) * 0.22;
        const wR = 0.25 + Math.max(0, -windX) * 0.22;
        const avg = (this.temp[i - 1] * wL + this.temp[i + 1] * wR + this.temp[i - N] * 0.25 + this.temp[i + N] * 0.25) / (wL + wR + 0.5);
        let T = this.temp[i] + (avg - this.temp[i]) * Math.min(0.85, p.spread * dt * 16);
        let F = this.fuel[i];
        if (p.meltable) {
          if (T > p.ignition) this.char[i] = Math.min(1, this.char[i] + T * p.burnRate * dt * 1.4);
          this.flame[i] = Math.max(0, this.flame[i] - dt * 2.5);
          T = Math.max(0, T - p.cool * coolMult * dt);
        } else {
          if (T > p.ignition && F > 0.005) {
            const burn = Math.min(F, p.burnRate * (0.65 + this.random() * 0.7) * dt * (rainOn ? 0.2 : 1.0));
            F -= burn;
            this.fuel[i] = F;
            if (p.fuelInit > 0) this.char[i] = Math.min(1, this.char[i] + burn * 1.15);
            T = Math.min(1, T + burn * p.heatGen * 2.4);
            this.flame[i] = Math.min(1, this.flame[i] * 0.72 + Math.min(1, T * 1.1) * 0.28);
            burnCount++;
          } else {
            this.flame[i] = Math.max(0, this.flame[i] - dt * (rainOn ? 3.5 : 1.5));
          }
          T = Math.max(0, T - p.cool * coolMult * dt);
        }
        this.tempNext[i] = T;
        charSum += this.char[i];
      }
    }
    this.temp.set(this.tempNext);
    this.upload();
    return { burnPct: burnCount / (N * N), charPct: charSum / (N * N) };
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
