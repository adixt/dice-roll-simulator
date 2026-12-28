import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ANCHOR_SIZE, SLAB_DEPTH, TABLE_ANCHORS, TABLE_D, TABLE_SKINS_CFG, TABLE_W } from '../config.js';
import { getSlabGeometryState } from '../slab-geometry.js';
import { computeCameraFraming } from './camera-framing.js';
import { makeTableTexture } from './textures.js';

export function isSoftwareWebGL(gl) {
  if (!gl) return false;
  const parts = [];
  try {
    const rendererInfo = gl.getParameter(gl.RENDERER);
    if (rendererInfo) parts.push(String(rendererInfo));
    const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
    if (debugExt) {
      const unmasked = gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL);
      if (unmasked) parts.push(String(unmasked));
    }
  } catch {
    return false;
  }
  return /swiftshader|llvmpipe|software/i.test(parts.join(' '));
}

function attachTableFireShader(tableMaterial, tableUniforms) {
  tableMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uFireMap = tableUniforms.uFireMap;
    shader.uniforms.uIsIce = tableUniforms.uIsIce;
    shader.uniforms.uTime = tableUniforms.uTime;
    shader.uniforms.uFlir = tableUniforms.uFlir;
    shader.uniforms.uStone = tableUniforms.uStone;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec2 vFireUv;
        varying float vSlabTop;`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        vFireUv = vec2(uv.x, 1.0 - uv.y);
        vSlabTop = max(normal.y, 0.0);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uFireMap; uniform float uIsIce; uniform float uTime;
        uniform float uFlir; uniform float uStone;
        varying vec2 vFireUv;
        varying float vSlabTop;
        vec3 ironbow(float t) {
          vec3 color = mix(vec3(0.01, 0.003, 0.045), vec3(0.24, 0.015, 0.39), smoothstep(0.0, 0.38, t));
          color = mix(color, vec3(0.95, 0.05, 0.015), smoothstep(0.28, 0.65, t));
          color = mix(color, vec3(1.0, 0.65, 0.06), smoothstep(0.58, 0.87, t));
          return mix(color, vec3(1.0, 0.99, 0.90), smoothstep(0.86, 1.0, t));
        }
        float fgHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float fgNoise(vec2 p){
          vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(fgHash(i),fgHash(i+vec2(1,0)),f.x), mix(fgHash(i+vec2(0,1)),fgHash(i+vec2(1,1)),f.x), f.y);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 nOff = (vec2(fgNoise(vFireUv*22.0), fgNoise(vFireUv*22.0+7.3)) - 0.5) * 0.024;
        vec4 fd = texture2D(uFireMap, clamp(vFireUv + nOff, 0.0, 1.0));
        if (uIsIce > 0.5) {
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.08, 0.22, 0.34), fd.b * 0.78);
        } else if (uStone > 0.5) {
          float grain = fgNoise(vFireUv * 170.0);
          float seam = 1.0 - smoothstep(0.013, 0.046, abs(grain - 0.49));
          diffuseColor.rgb *= 1.0 - seam * smoothstep(0.08, 0.62, fd.b) * 0.82;
        } else {
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.035, 0.03, 0.03), smoothstep(0.05, 0.8, fd.b));
        }
        diffuseColor.rgb *= mix(0.38, 1.0, vSlabTop);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        vec4 fdR = texture2D(uFireMap, clamp(vFireUv, 0.0, 1.0));
        if (uIsIce > 0.5) { roughnessFactor = mix(roughnessFactor, 0.04, fdR.b); }
        else { roughnessFactor = mix(roughnessFactor, 0.96, fdR.b); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        vec2 nOffE = (vec2(fgNoise(vFireUv*28.0 + uTime*0.4), fgNoise(vFireUv*28.0 + 4.1)) - 0.5) * 0.02;
        vec4 fdE = texture2D(uFireMap, clamp(vFireUv + nOffE, 0.0, 1.0));
        if (uIsIce < 0.5) {
          float glow = smoothstep(0.22, 0.92, fdE.r) * (0.4 + 0.6 * fdE.g + fdE.a * 0.6);
          vec3 emberCol = mix(vec3(0.85, 0.12, 0.02), vec3(1.0, 0.65, 0.12), smoothstep(0.35, 0.78, fdE.r));
          emberCol = mix(emberCol, vec3(1.0, 0.96, 0.8), smoothstep(0.78, 0.98, fdE.r));
          totalEmissiveRadiance += emberCol * glow * mix(3.2, 2.6, vSlabTop);
        }`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        if (uFlir > 0.5) {
          float heat = texture2D(uFireMap, clamp(vFireUv, 0.0, 1.0)).r;
          gl_FragColor.rgb = ironbow(heat);
        }`);
  };
}

export function createSceneStage(fireGrid, container = document.body) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x05080d);

  const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.1, 100);
  camera.position.set(0, 14.5, 7.6);
  camera.lookAt(0, 0, 0);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  const softwareRenderer = isSoftwareWebGL(renderer.getContext());
  renderer.setSize(innerWidth, innerHeight);
  renderer.setPixelRatio(softwareRenderer ? 1 : Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.transmissionResolutionScale = softwareRenderer ? 0.25 : 0.5;
  container.appendChild(renderer.domElement);

  let composer = null;
  let bloom = null;
  if (renderer.extensions.has('EXT_color_buffer_float')) {
    composer = new EffectComposer(renderer);
    composer.setPixelRatio(softwareRenderer ? 0.65 : renderer.getPixelRatio());
    bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.62, 0.45, 0.91);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
  }

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.minDistance = 5;
  controls.maxDistance = 36;
  controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
  controls.touches = { ONE: null, TWO: THREE.TOUCH.DOLLY_ROTATE };
  let userMovedCamera = false;
  let lastSafeRect = null;
  let viewportW = innerWidth;
  let viewportH = innerHeight;
  let thermalActive = false;
  let reducedMotion = false;
  controls.addEventListener('start', () => {
    userMovedCamera = true;
  });
  renderer.domElement.addEventListener('pointerdown', event => {
    controls.mouseButtons.LEFT = event.altKey ? THREE.MOUSE.ROTATE : null;
  }, { capture: true });
  const unshakenPosition = new THREE.Vector3();

  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  scene.environment = pmrem.fromScene(room, 0.04).texture;
  room.dispose();
  pmrem.dispose();

  scene.add(new THREE.AmbientLight(0xffffff, 0.35));
  const dirLight = new THREE.DirectionalLight(0xfff5e4, 1.5);
  dirLight.position.set(6, 16, 7);
  dirLight.castShadow = true;
  const shadowSize = softwareRenderer ? 512 : 2048;
  dirLight.shadow.mapSize.set(shadowSize, shadowSize);
  const sd = 10;
  dirLight.shadow.camera.left = -sd;
  dirLight.shadow.camera.right = sd;
  dirLight.shadow.camera.top = sd;
  dirLight.shadow.camera.bottom = -sd;
  dirLight.shadow.bias = -0.0005;
  scene.add(dirLight);

  const clusterLightL = new THREE.PointLight(0xff6b1a, 0, 16, 1.5);
  const clusterLightR = new THREE.PointLight(0xff8c2b, 0, 16, 1.5);
  const chimneyLight = new THREE.PointLight(0xff5b22, 0, 13, 1.5);
  scene.add(clusterLightL, clusterLightR, chimneyLight);

  const tableTextures = {
    felt: makeTableTexture('felt'),
    oak: makeTableTexture('oak'),
    stone: makeTableTexture('stone'),
    ice: makeTableTexture('ice'),
  };
  const tableUniforms = {
    uFireMap: { value: fireGrid.tex },
    uIsIce: { value: 0.0 },
    uTime: { value: 0.0 },
    uFlir: { value: 0.0 },
    uStone: { value: 0.0 },
  };
  const tableMaterial = new THREE.MeshPhysicalMaterial({
    map: tableTextures.oak,
    roughness: 0.52,
    metalness: 0.05,
    clearcoat: 0.25,
  });
  attachTableFireShader(tableMaterial, tableUniforms);

  const tableTop = new THREE.Mesh(new THREE.BufferGeometry(), tableMaterial);
  tableTop.castShadow = true;
  tableTop.receiveShadow = true;
  scene.add(tableTop);

  let drawnSurface = -1;
  function syncSlab() {
    if (drawnSurface === fireGrid.surfaceVersion) return;
    const slabState = getSlabGeometryState(fireGrid);
    const { positions, indices } = slabState.getMerged();
    const geometry = new THREE.BufferGeometry();
    const uvs = new Float32Array(positions.length / 3 * 2);
    for (let i = 0, uv = 0; i < positions.length; i += 3) {
      uvs[uv++] = positions[i] / TABLE_W + 0.5;
      uvs[uv++] = 0.5 - positions[i + 2] / TABLE_D;
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.computeVertexNormals();
    tableTop.geometry.dispose();
    tableTop.geometry = geometry;
    drawnSurface = fireGrid.surfaceVersion;
  }
  syncSlab();

  const steel = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.25, metalness: 0.85 });
  const clampGeometry = new THREE.BoxGeometry(ANCHOR_SIZE, SLAB_DEPTH + 0.2, ANCHOR_SIZE);
  const cableGeometry = new THREE.CylinderGeometry(0.05, 0.05, 26, 8);
  for (const [x, z] of TABLE_ANCHORS) {
    const clamp = new THREE.Mesh(clampGeometry, steel);
    clamp.position.set(x, -SLAB_DEPTH / 2 - 0.06, z);
    clamp.castShadow = true;
    const cable = new THREE.Mesh(cableGeometry, steel);
    cable.position.set(x, 13, z);
    scene.add(clamp, cable);
  }

  const railMat = new THREE.MeshStandardMaterial({ color: 0x3b2314, roughness: 0.5, metalness: 0.15 });
  const railH = 0.82, railT = 0.48;
  for (const [w, h, d, x, y, z] of [
    [TABLE_W + railT * 2, railH, railT, 0, railH / 2 - 0.1, -TABLE_D / 2 - railT / 2],
    [TABLE_W + railT * 2, railH, railT, 0, railH / 2 - 0.1,  TABLE_D / 2 + railT / 2],
    [railT, railH, TABLE_D, -TABLE_W / 2 - railT / 2, railH / 2 - 0.1, 0],
    [railT, railH, TABLE_D,  TABLE_W / 2 + railT / 2, railH / 2 - 0.1, 0],
  ]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), railMat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    scene.add(m);
  }

  const islands = new Map();

  function syncIslands() {
    for (const [body, mesh] of islands) {
      if (body.isValid()) {
        mesh.position.copy(body.translation());
        mesh.quaternion.copy(body.rotation());
      } else {
        scene.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
        islands.delete(body);
      }
    }
  }

  const cockedRings = [];
  const cockedRingGeom = new THREE.RingGeometry(0.68, 0.92, 32);
  cockedRingGeom.rotateX(-Math.PI / 2);
  const cockedRingMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.92,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  function setCockedHighlights(positions = []) {
    while (cockedRings.length < positions.length) {
      const ring = new THREE.Mesh(cockedRingGeom, cockedRingMat);
      ring.renderOrder = 2;
      scene.add(ring);
      cockedRings.push(ring);
    }
    for (let i = 0; i < cockedRings.length; i++) {
      const ring = cockedRings[i];
      if (i < positions.length) {
        const pos = positions[i];
        ring.visible = true;
        ring.position.set(pos.x, Math.max(0.06, pos.y - 0.18), pos.z);
      } else {
        ring.visible = false;
      }
    }
  }

  function applyFraming(forceCameraPos = false) {
    const framing = computeCameraFraming({
      width: viewportW,
      height: viewportH,
      safeRect: lastSafeRect,
      fovDeg: camera.fov,
    });
    camera.aspect = viewportW / Math.max(1, viewportH);
    camera.setViewOffset(viewportW, viewportH, framing.offsetX, framing.offsetY, viewportW, viewportH);
    camera.updateProjectionMatrix();
    controls.maxDistance = framing.maxDistance;
    if (forceCameraPos || !userMovedCamera) {
      camera.position.set(framing.position.x, framing.position.y, framing.position.z);
      controls.target.set(0, 0, 0);
      controls.update();
    }
    return framing;
  }

  function setSafeViewport(safeRect) {
    lastSafeRect = safeRect;
    return applyFraming(false);
  }

  function resetCamera() {
    userMovedCamera = false;
    return applyFraming(true);
  }

  function setCameraOrbitAngles(azimuthRad, polarRad = 0.48, distance = null) {
    const currentDist = distance ?? Math.max(
      controls.minDistance,
      Math.min(controls.maxDistance, camera.position.distanceTo(controls.target))
    );
    const sinPolar = Math.sin(polarRad);
    camera.position.set(
      controls.target.x + currentDist * sinPolar * Math.sin(azimuthRad),
      controls.target.y + currentDist * Math.cos(polarRad),
      controls.target.z + currentDist * sinPolar * Math.cos(azimuthRad)
    );
    userMovedCamera = true;
    controls.update();
  }

  function syncBloom() {
    if (bloom) bloom.enabled = !thermalActive && !reducedMotion;
  }

  function renderFrame() {
    if (composer) composer.render();
    else renderer.render(scene, camera);
  }

  return {
    scene,
    camera,
    controls,
    renderer,
    tableTop,
    clusterLightL,
    clusterLightR,
    chimneyLight,
    syncSlab,
    setSafeViewport,
    resetCamera,
    setCameraOrbitAngles,
    setCockedHighlights,
    setReducedMotion(enabled) {
      reducedMotion = Boolean(enabled);
      syncBloom();
    },
    addIsland(body, data, skin) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
      geometry.setIndex(new THREE.BufferAttribute(data.indices, 1));
      geometry.computeVertexNormals();
      const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
        color: TABLE_SKINS_CFG[skin].c2, emissive: 0xff5414, emissiveIntensity: skin === 'ice' ? 0 : 0.4,
        roughness: 0.85,
      }));
      mesh.castShadow = true;
      islands.set(body, mesh);
      scene.add(mesh);
    },
    setThermalView(active) {
      thermalActive = Boolean(active);
      tableUniforms.uFlir.value = Number(thermalActive);
      syncBloom();
    },
    applySurface(skinKey, { rainOn = false } = {}) {
      const sc = TABLE_SKINS_CFG[skinKey];
      tableMaterial.map = tableTextures[skinKey];
      tableMaterial.roughness = rainOn ? Math.min(0.18, sc.roughness * 0.35) : sc.roughness;
      tableMaterial.metalness = sc.metalness;
      tableMaterial.clearcoat = rainOn ? 1 : sc.clearcoat;
      tableUniforms.uIsIce.value = skinKey === 'ice' ? 1 : 0;
      tableUniforms.uStone.value = Number(skinKey === 'stone');
    },
    setShaderTime(t) {
      tableUniforms.uTime.value = t;
    },
    resize(width, height) {
      viewportW = Math.max(1, width);
      viewportH = Math.max(1, height);
      renderer.setSize(viewportW, viewportH);
      composer?.setSize(viewportW, viewportH);
      applyFraming(false);
    },
    render(shakeAmp) {
      syncIslands();
      controls.update();
      const effectiveShake = reducedMotion ? 0 : shakeAmp;
      if (effectiveShake <= 0.002) {
        renderFrame();
        return 0;
      }
      unshakenPosition.copy(camera.position);
      camera.position.x += (Math.random() - 0.5) * effectiveShake;
      camera.position.y += (Math.random() - 0.5) * effectiveShake;
      camera.position.z += (Math.random() - 0.5) * effectiveShake;
      renderFrame();
      camera.position.copy(unshakenPosition);
      camera.updateMatrixWorld();
      return effectiveShake * 0.88;
    },
  };
}
