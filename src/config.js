export const TABLE_W = 13;
export const TABLE_D = 8.8;
export const FIRE_GRID_SIZE = 64;
export const SLAB_DEPTH = 0.45;
export const SLAB_HEIGHT_STEPS = 12;
export const ANCHOR_SIZE = 1.05;
export const TABLE_ANCHORS = [-1, 1].flatMap(x => [-1, 1].map(z => [
  x * (TABLE_W / 2 - ANCHOR_SIZE / 2),
  z * (TABLE_D / 2 - ANCHOR_SIZE / 2),
]));

export const DICE_MATERIALS_CFG = {
  acrylic:  { name: 'Akryl',    mass: 1.2,  restitution: 0.38, friction: 0.36, metalness: 0.05, roughness: 0.22, clearcoat: 0.7,  transmission: 0.0,  tint: null,      emissive: 0x000000, emissiveIntensity: 0 },
  metal:    { name: 'Metal',    mass: 4.3,  restitution: 0.24, friction: 0.30, metalness: 0.92, roughness: 0.22, clearcoat: 0.3,  transmission: 0.0,  tint: '#d4af37', emissive: 0x000000, emissiveIntensity: 0 },
  resin:    { name: 'Żywica',   mass: 1.0,  restitution: 0.42, friction: 0.34, metalness: 0.02, roughness: 0.12, clearcoat: 1.0,  transmission: 0.35, tint: null,      emissive: 0x000000, emissiveIntensity: 0 },
  rubber:   { name: 'Guma',     mass: 0.85, restitution: 0.85, friction: 0.78, metalness: 0.0,  roughness: 0.82, clearcoat: 0.0,  transmission: 0.0,  tint: null,      emissive: 0x000000, emissiveIntensity: 0 },
  obsidian: { name: 'Obsydian', mass: 2.2,  restitution: 0.32, friction: 0.26, metalness: 0.25, roughness: 0.14, clearcoat: 0.95, transmission: 0.0,  tint: '#121016', emissive: 0xff5500, emissiveIntensity: 0.65 },
};

export const MAT_KEYS = ['acrylic', 'metal', 'resin', 'rubber', 'obsidian'];

export const TABLE_SKINS_CFG = {
  felt:  { name: 'Filc',   friction: 0.62, restitution: 0.22, roughness: 0.94, metalness: 0.02, clearcoat: 0.0,  c1: '#16653d', c2: '#0b3a22', noise: 20, pitch: 125 },
  oak:   { name: 'Dąb',    friction: 0.38, restitution: 0.38, roughness: 0.52, metalness: 0.05, clearcoat: 0.25, c1: '#6e4223', c2: '#422411', noise: 12, pitch: 210 },
  stone: { name: 'Kamień', friction: 0.32, restitution: 0.56, roughness: 0.78, metalness: 0.08, clearcoat: 0.05, c1: '#525864', c2: '#333842', noise: 26, pitch: 330 },
  ice:   { name: 'Lód',    friction: 0.05, restitution: 0.44, roughness: 0.10, metalness: 0.08, clearcoat: 1.0,  c1: '#9ad8f0', c2: '#4d9ec7', noise: 10, pitch: 440 },
};

export const SKIN_KEYS = ['felt', 'oak', 'stone', 'ice'];

export const FIRE_PROFILES = {
  felt:  { ignition: 0.24, burnRate: 0.34, fuelInit: 0.72, spread: 0.36, heatGen: 1.55, cool: 0.22, moisture: 0.08, erosion: 0.42, meltable: false },
  oak:   { ignition: 0.36, burnRate: 0.14, fuelInit: 1.00, spread: 0.25, heatGen: 1.40, cool: 0.18, moisture: 0.25, erosion: 0.18, meltable: false },
  stone: { ignition: 0.55, burnRate: 0.45, fuelInit: 0.00, spread: 0.08, heatGen: 0.30, cool: 0.40, moisture: 0.05, erosion: 0.00, meltable: false },
  ice:   { ignition: 0.22, burnRate: 0.28, fuelInit: 0.00, spread: 0.16, heatGen: 0.00, cool: 0.45, moisture: 1.00, erosion: 0.55, meltable: true  },
};

export const DICE_COLORS = {
  K4:  { bg: '#0f766e', fg: '#ecfdf5', accent: '#5eead4' },
  K6:  { bg: '#f6f1e3', fg: '#1b1b1f', accent: '#b91c1c' },
  K8:  { bg: '#1d4ed8', fg: '#eff6ff', accent: '#93c5fd' },
  K10: { bg: '#6d28d9', fg: '#f5f3ff', accent: '#c4b5fd' },
  K12: { bg: '#b45309', fg: '#fffbeb', accent: '#fcd34d' },
  K20: { bg: '#991b1b', fg: '#fef3c7', accent: '#fbbf24' },
  'K%':{ bg: '#1f2937', fg: '#e5e7eb', accent: '#9ca3af' },
};

export const PIP_LAYOUT = {
  1: [[0.5, 0.5]],
  2: [[0.28, 0.28], [0.72, 0.72]],
  3: [[0.26, 0.26], [0.5, 0.5], [0.74, 0.74]],
  4: [[0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]],
  5: [[0.26, 0.26], [0.74, 0.26], [0.5, 0.5], [0.26, 0.74], [0.74, 0.74]],
  6: [[0.28, 0.24], [0.72, 0.24], [0.28, 0.5], [0.72, 0.5], [0.28, 0.76], [0.72, 0.76]],
};

export const MAX_POOL_SIZE = 12;

export const DEFAULT_POOL = Object.freeze({ K6: 1, K8: 1, K12: 1, K20: 1 });

export const POOL_PRESETS = Object.freeze({
  k20:  Object.freeze({ K20: 1 }),
  k12:  Object.freeze({ K12: 1 }),
  '2k6': Object.freeze({ K6: 2 }),
  k100: Object.freeze({ 'K%': 1, K10: 1 }),
  mix3: Object.freeze({ K6: 1, K12: 1, K20: 1 }),
  'sand-demo': Object.freeze({ K12: 1, K20: 1 }),
  rpg:  Object.freeze({ K4: 1, K6: 1, K8: 1, K10: 1, K12: 1, K20: 1, 'K%': 1 }),
});
