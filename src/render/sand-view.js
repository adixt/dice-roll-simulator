import * as THREE from 'three';
import { SAND_DEPTH } from '../sand-grid.js';

export function createSandView(scene, sand) {
  const { columns, rows, height } = sand;
  const positions = new Float32Array(height.length * 3);
  const colors = new Float32Array(positions.length);
  const indices = new Uint16Array((columns - 1) * (rows - 1) * 6);
  for (let i = 0; i < height.length; i++) {
    const [x, z] = sand.cellCenter(i);
    positions[i * 3] = x;
    positions[i * 3 + 2] = z;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1).setUsage(THREE.DynamicDrawUsage));
  const color = new THREE.Color(0xdcaf62);
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  mesh.visible = false;
  scene.add(mesh);
  let drawnVersion = -1;

  return function updateSandView(thermalView) {
    mesh.visible = sand.enabled && !thermalView;
    if (!mesh.visible || drawnVersion === sand.version) return;

    const covered = new Uint8Array(height.length);
    for (let i = 0; i < height.length; i++) {
      covered[i] = Number(sand.supported[i] && height[i] > 0.01);
      positions[i * 3 + 1] = sand.ground[i] + height[i] + 0.005;
      // Approximate contact occlusion by darkening depressions, with additional wet darkening.
      const ao = 1 - 0.36 * Math.max(0, sand.initialDepth[i] - height[i]) / SAND_DEPTH;
      const glint = (i * 13 % 47 === 0) ? 1.08 : 1;
      const shade = ao * glint * (1 - 0.52 * sand.wetness[i]);
      colors[i * 3] = color.r * shade;
      colors[i * 3 + 1] = color.g * shade;
      colors[i * 3 + 2] = color.b * shade;
    }

    let count = 0;
    for (let z = 0; z < rows - 1; z++) {
      for (let x = 0; x < columns - 1; x++) {
        const a = z * columns + x, b = a + columns, c = b + 1, d = a + 1;
        if (covered[a] && covered[b] && covered[d]) {
          indices[count++] = a; indices[count++] = b; indices[count++] = d;
        }
        if (covered[b] && covered[c] && covered[d]) {
          indices[count++] = b; indices[count++] = c; indices[count++] = d;
        }
      }
    }
    // Normal computation uses the full index array, including the unused tail.
    indices.fill(0, count);
    geometry.setDrawRange(0, count);
    geometry.computeVertexNormals();
    geometry.index.needsUpdate = true;
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.color.needsUpdate = true;
    drawnVersion = sand.version;
  };
}
