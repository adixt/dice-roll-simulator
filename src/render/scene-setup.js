import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { TABLE_D, TABLE_SKINS_CFG, TABLE_W } from '../config.js';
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
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec2 vFireUv;`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        vFireUv = vec2(uv.x, 1.0 - uv.y);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uFireMap; uniform float uIsIce; uniform float uTime;
        varying vec2 vFireUv;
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
        } else {
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.035, 0.03, 0.03), smoothstep(0.05, 0.8, fd.b));
        }`)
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
          totalEmissiveRadiance += emberCol * glow * 2.6;
        }`);
  };
}

export function createSceneStage(fireGrid, container = document.body) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0a0f14);

  const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.1, 100);
  const camBasePos = new THREE.Vector3(0, 14.5, 7.6);
  camera.position.copy(camBasePos);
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
  scene.add(clusterLightL, clusterLightR);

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
  };
  const tableMaterial = new THREE.MeshPhysicalMaterial({
    map: tableTextures.oak,
    roughness: 0.52,
    metalness: 0.05,
    clearcoat: 0.25,
  });
  attachTableFireShader(tableMaterial, tableUniforms);

  const tableTop = new THREE.Mesh(new THREE.PlaneGeometry(TABLE_W, TABLE_D), tableMaterial);
  tableTop.rotation.x = -Math.PI / 2;
  tableTop.receiveShadow = true;
  scene.add(tableTop);

  const tableBase = new THREE.Mesh(
    new THREE.BoxGeometry(TABLE_W, 0.4, TABLE_D),
    new THREE.MeshStandardMaterial({ color: 0x26160c, roughness: 0.7 })
  );
  tableBase.position.y = -0.21;
  scene.add(tableBase);

  const sandOverlay = new THREE.Mesh(
    new THREE.PlaneGeometry(TABLE_W - 0.1, TABLE_D - 0.1),
    new THREE.MeshStandardMaterial({ color: 0xd9b36c, roughness: 0.96, transparent: true, opacity: 0.0 })
  );
  sandOverlay.rotation.x = -Math.PI / 2;
  sandOverlay.position.y = 0.015;
  sandOverlay.receiveShadow = true;
  scene.add(sandOverlay);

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

  return {
    scene,
    camera,
    renderer,
    tableTop,
    clusterLightL,
    clusterLightR,
    applySurface(skinKey, { rainOn = false, sandOn = false } = {}) {
      const sc = TABLE_SKINS_CFG[skinKey];
      tableMaterial.map = tableTextures[skinKey];
      tableMaterial.roughness = rainOn ? Math.min(0.18, sc.roughness * 0.35) : sandOn ? 0.97 : sc.roughness;
      tableMaterial.metalness = sc.metalness;
      tableMaterial.clearcoat = rainOn ? 1 : sandOn ? 0 : sc.clearcoat;
      tableUniforms.uIsIce.value = skinKey === 'ice' ? 1 : 0;
      tableMaterial.needsUpdate = true;
      sandOverlay.visible = sandOn;
      sandOverlay.material.opacity = sandOn ? 0.72 : 0;
    },
    setShaderTime(t) {
      tableUniforms.uTime.value = t;
    },
    updateCameraShake(shakeAmp) {
      if (shakeAmp > 0.002) {
        camera.position.set(
          camBasePos.x + (Math.random() - 0.5) * shakeAmp,
          camBasePos.y + (Math.random() - 0.5) * shakeAmp,
          camBasePos.z + (Math.random() - 0.5) * shakeAmp
        );
        camera.lookAt(0, 0, 0);
        return shakeAmp * 0.88;
      }
      camera.position.copy(camBasePos);
      camera.lookAt(0, 0, 0);
      return 0;
    },
    resize(width, height) {
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    },
    render() {
      renderer.render(scene, camera);
    },
  };
}
