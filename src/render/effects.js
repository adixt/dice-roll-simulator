import * as THREE from 'three';
import { SLAB_DEPTH, TABLE_D, TABLE_W } from '../config.js';

const FLAME_MAX = 260;
const SMOKE_N = 180;
const RAIN_N = 550;
const RIPPLE_N = 18;
const WIND_N = 140;
const SAND_N = 260;
const MAX_SPARKS = 180;
const MAX_DROPS = 100;

function createFlameMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uWindX: { value: 0 } },
    vertexShader: `
      uniform float uTime; uniform float uWindX;
      varying vec2 vUv; varying float vSeed;
      void main() {
        vUv = uv; vSeed = float(gl_InstanceID) * 1.37;
        vec3 p = position;
        float bend = pow(uv.y, 1.6);
        p.x += uWindX * bend * 0.75 + sin(uTime * 7.5 + vSeed + uv.y * 5.0) * 0.09 * bend;
        vec4 origin = modelViewMatrix * instanceMatrix[3];
        vec2 scale = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
        gl_Position = projectionMatrix * (origin + vec4(p.xy * scale, 0.0, 0.0));
      }`,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv; varying float vSeed;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
      float fbm(vec2 p){ return 0.62*n(p) + 0.38*n(p*2.15 + 3.1); }
      void main() {
        vec2 field = vUv * 4.0 + vec2(vSeed, -uTime * 3.1);
        vec2 curl = vec2(n(field + vec2(0.0, 0.08)) - n(field - vec2(0.0, 0.08)),
                        n(field - vec2(0.08, 0.0)) - n(field + vec2(0.08, 0.0)));
        vec2 uv = vUv + curl * 0.78 * vUv.y;
        float f = fbm(vec2(uv.x * 3.8 + vSeed, uv.y * 2.6 - uTime * 3.8));
        float dx = abs(uv.x - 0.5) * 2.0;
        float width = mix(0.95, 0.12, pow(uv.y, 0.85));
        float shape = 1.0 - smoothstep(width * 0.15, width, dx + (f - 0.5) * 0.55);
        float vert = smoothstep(0.0, 0.14, uv.y) * (1.0 - smoothstep(0.25, 1.0, uv.y + (f - 0.45) * 0.45));
        float a = shape * vert;
        if (a < 0.03) discard;
        vec3 col = mix(vec3(0.95, 0.2, 0.02), vec3(1.0, 0.68, 0.1), smoothstep(0.15, 0.6, a));
        col = mix(col, vec3(1.0, 0.96, 0.78), smoothstep(0.65, 0.95, a * (1.0 - uv.y * 0.6)));
        gl_FragColor = vec4(col * 1.9, a * 0.82);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

export function createEffectsManager(scene, fireGrid, { clusterLightL, clusterLightR, chimneyLight }, sandGrid) {
  const flameMat = createFlameMaterial();
  const flameGeometry = new THREE.PlaneGeometry(0.68, 1.35, 1, 6);
  flameGeometry.translate(0, 0.675, 0);
  const flameInst = new THREE.InstancedMesh(flameGeometry, flameMat, FLAME_MAX);
  flameInst.count = 0;
  flameInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  flameInst.frustumCulled = false;
  scene.add(flameInst);
  const dummyObj = new THREE.Object3D();

  const dropPositions = new Float32Array(MAX_DROPS * 3);
  const dropLives = new Float32Array(MAX_DROPS);
  const dropSpeeds = new Float32Array(MAX_DROPS);
  const dropGeometry = new THREE.BufferGeometry();
  dropGeometry.setAttribute('position', new THREE.BufferAttribute(dropPositions, 3));
  const dropMaterial = new THREE.PointsMaterial({ size: 0.11, transparent: true, opacity: 0.85, depthWrite: false });
  const drops = new THREE.Points(dropGeometry, dropMaterial);
  drops.visible = false;
  drops.frustumCulled = false;
  scene.add(drops);
  let nextDrop = 0;

  function updateChimneys(ice) {
    const openings = fireGrid.sampleChimneys();
    const color = ice ? 0x7dd3fc : 0xff6b1a;
    dropMaterial.color.setHex(color);
    chimneyLight.color.setHex(color);
    let heat = 0, x = 0, z = 0;
    for (const opening of openings) {
      heat += opening.heat;
      x += opening.x * opening.heat;
      z += opening.z * opening.heat;
      if (Math.random() < 0.1) {
        const index = nextDrop++ % MAX_DROPS;
        dropPositions.set([opening.x, -SLAB_DEPTH, opening.z], index * 3);
        dropLives[index] = 0.65 + Math.random() * 0.55;
        dropSpeeds[index] = 1 + Math.random();
      }
    }
    chimneyLight.intensity = Math.min(20, heat * 1.8);
    if (heat > 0) chimneyLight.position.set(x / heat, -1.65, z / heat);
  }

  // Smoke
  const smokePos = new Float32Array(SMOKE_N * 3);
  const smokeVel = new Float32Array(SMOKE_N * 3);
  const smokeLife = new Float32Array(SMOKE_N);
  const smokeGeom = new THREE.BufferGeometry();
  smokeGeom.setAttribute('position', new THREE.BufferAttribute(smokePos, 3));
  const smokePts = new THREE.Points(
    smokeGeom,
    new THREE.PointsMaterial({ color: 0x333840, size: 0.55, transparent: true, opacity: 0.42, depthWrite: false })
  );
  scene.add(smokePts);
  let smokePtr = 0;

  function spawnSmoke(x, y, z) {
    const k = smokePtr % SMOKE_N;
    smokePtr++;
    smokePos[k * 3] = x;
    smokePos[k * 3 + 1] = y;
    smokePos[k * 3 + 2] = z;
    smokeVel[k * 3] = (Math.random() - 0.5) * 0.6;
    smokeVel[k * 3 + 1] = 1.2 + Math.random() * 1.1;
    smokeVel[k * 3 + 2] = (Math.random() - 0.5) * 0.6;
    smokeLife[k] = 1.1 + Math.random() * 0.9;
  }

  // Rain + ripples
  const rainPos = new Float32Array(RAIN_N * 6);
  for (let i = 0; i < RAIN_N; i++) {
    const x = (Math.random() - 0.5) * 16;
    const y = Math.random() * 12;
    const z = (Math.random() - 0.5) * 11;
    rainPos[i * 6] = x;
    rainPos[i * 6 + 1] = y;
    rainPos[i * 6 + 2] = z;
    rainPos[i * 6 + 3] = x - 0.12;
    rainPos[i * 6 + 4] = y - 0.55;
    rainPos[i * 6 + 5] = z + 0.08;
  }
  const rainGeom = new THREE.BufferGeometry();
  rainGeom.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainLines = new THREE.LineSegments(
    rainGeom,
    new THREE.LineBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.55 })
  );
  rainLines.visible = false;
  scene.add(rainLines);

  const ripples = [];
  const ripGeom = new THREE.RingGeometry(0.08, 0.12, 20);
  ripGeom.rotateX(-Math.PI / 2);
  for (let i = 0; i < RIPPLE_N; i++) {
    const m = new THREE.Mesh(ripGeom, new THREE.MeshBasicMaterial({ color: 0xbae6fd, transparent: true, opacity: 0 }));
    m.position.set((Math.random() - 0.5) * TABLE_W * 0.9, 0.02, (Math.random() - 0.5) * TABLE_D * 0.9);
    scene.add(m);
    ripples.push({ mesh: m, age: Math.random() });
  }

  // Wind streaks
  const windPos = new Float32Array(WIND_N * 6);
  for (let i = 0; i < WIND_N; i++) {
    const x = (Math.random() - 0.5) * 16;
    const y = 0.4 + Math.random() * 5;
    const z = (Math.random() - 0.5) * 10;
    windPos[i * 6] = x;
    windPos[i * 6 + 1] = y;
    windPos[i * 6 + 2] = z;
    windPos[i * 6 + 3] = x + 1.2;
    windPos[i * 6 + 4] = y;
    windPos[i * 6 + 5] = z;
  }
  const windGeom = new THREE.BufferGeometry();
  windGeom.setAttribute('position', new THREE.BufferAttribute(windPos, 3));
  const windLines = new THREE.LineSegments(
    windGeom,
    new THREE.LineBasicMaterial({ color: 0xccfbf1, transparent: true, opacity: 0.4 })
  );
  windLines.visible = false;
  scene.add(windLines);

  // Sand splashes
  const sandPos = new Float32Array(SAND_N * 3);
  const sandVel = new Float32Array(SAND_N * 3);
  const sandLife = new Float32Array(SAND_N);
  const sandGeom = new THREE.BufferGeometry();
  sandGeom.setAttribute('position', new THREE.BufferAttribute(sandPos, 3));
  const sandPoints = new THREE.Points(
    sandGeom,
    new THREE.PointsMaterial({ color: 0xe6c27a, size: 0.14, transparent: true, opacity: 0.95 })
  );
  sandPoints.frustumCulled = false;
  scene.add(sandPoints);
  let sandPtr = 0;

  function spawnSandSplash(pos, count = 20) {
    for (let i = 0; i < count; i++) {
      const k = sandPtr % SAND_N;
      sandPtr++;
      sandPos[k * 3] = pos.x + (Math.random() - 0.5) * 0.4;
      sandPos[k * 3 + 1] = (fireGrid.surfaceHeight(pos.x, pos.z) ?? 0) + sandGrid.depthAt(pos.x, pos.z) + 0.04;
      sandPos[k * 3 + 2] = pos.z + (Math.random() - 0.5) * 0.4;
      sandVel[k * 3] = (Math.random() - 0.5) * 5.5;
      sandVel[k * 3 + 1] = 1.8 + Math.random() * 4.2;
      sandVel[k * 3 + 2] = (Math.random() - 0.5) * 5.5;
      sandLife[k] = 0.4 + Math.random() * 0.35;
    }
  }

  function spawnSandDrain(x, y, z, amount) {
    for (let i = 0; i < Math.min(3, Math.ceil(amount * 30)); i++) {
      const k = sandPtr++ % SAND_N;
      sandPos.set([x + (Math.random() - 0.5) * 0.21, y, z + (Math.random() - 0.5) * 0.21], k * 3);
      sandVel.set([(Math.random() - 0.5) * 0.4, -1.5 - Math.random() * 2, (Math.random() - 0.5) * 0.4], k * 3);
      sandLife[k] = 1.2 + Math.random() * 0.55;
    }
  }

  // Sparks
  const sparkPos = new Float32Array(MAX_SPARKS * 3);
  const sparkVel = new Float32Array(MAX_SPARKS * 3);
  const sparkLife = new Float32Array(MAX_SPARKS);
  const sparkGeom = new THREE.BufferGeometry();
  sparkGeom.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
  const sparkPoints = new THREE.Points(
    sparkGeom,
    new THREE.PointsMaterial({
      color: 0xffd166,
      size: 0.16,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  scene.add(sparkPoints);
  let sparkIdx = 0;
  let reducedMotion = false;

  function emitSparks(pos, count = 14) {
    if (reducedMotion) return;
    for (let i = 0; i < count; i++) {
      const k = sparkIdx % MAX_SPARKS;
      sparkIdx++;
      sparkPos[k * 3] = pos.x;
      sparkPos[k * 3 + 1] = pos.y + 0.1;
      sparkPos[k * 3 + 2] = pos.z;
      sparkVel[k * 3] = (Math.random() - 0.5) * 7;
      sparkVel[k * 3 + 1] = 2 + Math.random() * 5;
      sparkVel[k * 3 + 2] = (Math.random() - 0.5) * 7;
      sparkLife[k] = 0.45 + Math.random() * 0.35;
    }
  }

  function setWeatherVisibility({ rainOn = false, windOn = false, sandOn = false } = {}) {
    sandPoints.visible = sandOn;
    rainLines.visible = rainOn;
    ripples.forEach(({ mesh }) => { mesh.visible = rainOn; });
    windLines.visible = windOn;
  }

  function updateFlameUniforms(t, windX) {
    flameMat.uniforms.uTime.value = t;
    flameMat.uniforms.uWindX.value = windX;
  }

  function updateFlames(t, activeDice, ice) {
    const { hotspots, leftCluster, rightCluster } = fireGrid.sampleActiveFlames(2, 0.14);
    let instCount = 0;
    const limit = Math.min(FLAME_MAX - activeDice.length, hotspots.length);
    for (let i = 0; i < limit; i++) {
      const { x: wx, z: wz, intensity: fl } = hotspots[i];
      dummyObj.position.set(wx, fireGrid.surfaceHeight(wx, wz) + sandGrid.depthAt(wx, wz) + 0.02, wz);
      const s = 0.55 + fl * 1.25;
      dummyObj.scale.set(s, s * (0.85 + fl * 0.7), s);
      dummyObj.updateMatrix();
      flameInst.setMatrixAt(instCount++, dummyObj.matrix);
      if (Math.random() < 0.07) spawnSmoke(wx, 0.9 + fl, wz);
    }
    for (const d of activeDice) {
      if (d.mesh.visible && d.onFire && instCount < FLAME_MAX) {
        dummyObj.position.set(d.mesh.position.x, d.mesh.position.y + 0.15, d.mesh.position.z);
        dummyObj.scale.set(0.85, 0.95, 0.85);
        dummyObj.updateMatrix();
        flameInst.setMatrixAt(instCount++, dummyObj.matrix);
      }
    }
    flameInst.count = instCount;
    flameInst.instanceMatrix.needsUpdate = true;

    const flickerL = reducedMotion ? 0 : Math.sin(t * 22) * 2;
    const flickerR = reducedMotion ? 0 : Math.cos(t * 25) * 2;
    const maxIntensity = reducedMotion ? 10 : 20;
    clusterLightL.intensity = leftCluster ? Math.min(maxIntensity, leftCluster.weight * 2.4 + flickerL) : 0;
    if (leftCluster) clusterLightL.position.set(leftCluster.x, 1.8, leftCluster.z);
    clusterLightR.intensity = rightCluster ? Math.min(maxIntensity, rightCluster.weight * 2.4 + flickerR) : 0;
    if (rightCluster) clusterLightR.position.set(rightCluster.x, 1.8, rightCluster.z);
    updateChimneys(ice);
  }

  function updateParticles(dt, { rainOn = false, windOn = false, windX = 0 } = {}) {
    if (rainOn) {
      for (let i = 0; i < RAIN_N; i++) {
        rainPos[i * 6 + 1] -= 22 * dt;
        rainPos[i * 6 + 4] -= 22 * dt;
        if (rainPos[i * 6 + 1] < 0) {
          const x = (Math.random() - 0.5) * 16;
          const y = 10 + Math.random() * 3;
          const z = (Math.random() - 0.5) * 11;
          rainPos[i * 6] = x;
          rainPos[i * 6 + 1] = y;
          rainPos[i * 6 + 2] = z;
          rainPos[i * 6 + 3] = x - 0.12;
          rainPos[i * 6 + 4] = y - 0.55;
          rainPos[i * 6 + 5] = z + 0.08;
        }
      }
      rainGeom.attributes.position.needsUpdate = true;
      ripples.forEach(r => {
        r.age += dt * 1.6;
        if (r.age > 1) {
          r.age = 0;
          r.mesh.position.set((Math.random() - 0.5) * TABLE_W * 0.9, 0.02, (Math.random() - 0.5) * TABLE_D * 0.9);
        }
        const ground = fireGrid.surfaceHeight(r.mesh.position.x, r.mesh.position.z);
        r.mesh.visible = ground !== null;
        if (ground !== null) r.mesh.position.y = ground + 0.02;
        const sc = 0.5 + r.age * 3.8;
        r.mesh.scale.set(sc, sc, sc);
        r.mesh.material.opacity = (1 - r.age) * 0.55;
      });
    }
    if (windOn) {
      const spd = 12 + windX * 14;
      for (let i = 0; i < WIND_N; i++) {
        windPos[i * 6] += spd * dt;
        windPos[i * 6 + 3] += spd * dt;
        if (windPos[i * 6] > 9) {
          const y = 0.3 + Math.random() * 5;
          const z = (Math.random() - 0.5) * 10;
          windPos[i * 6] = -9;
          windPos[i * 6 + 1] = y;
          windPos[i * 6 + 2] = z;
          windPos[i * 6 + 3] = -7.6;
          windPos[i * 6 + 4] = y;
          windPos[i * 6 + 5] = z;
        }
      }
      windGeom.attributes.position.needsUpdate = true;
    }
    for (let i = 0; i < SMOKE_N; i++) {
      if (smokeLife[i] > 0) {
        smokeLife[i] -= dt;
        smokePos[i * 3] += (smokeVel[i * 3] + windX * 2.8) * dt;
        smokePos[i * 3 + 1] += smokeVel[i * 3 + 1] * dt;
        smokePos[i * 3 + 2] += smokeVel[i * 3 + 2] * dt;
      } else {
        smokePos[i * 3 + 1] = -99;
      }
    }
    smokeGeom.attributes.position.needsUpdate = true;

    for (let i = 0; i < SAND_N; i++) {
      if (sandLife[i] > 0) {
        sandLife[i] -= dt;
        sandVel[i * 3 + 1] -= 15 * dt;
        sandPos[i * 3] += sandVel[i * 3] * dt;
        sandPos[i * 3 + 1] += sandVel[i * 3 + 1] * dt;
        sandPos[i * 3 + 2] += sandVel[i * 3 + 2] * dt;
      } else {
        sandPos[i * 3 + 1] = -99;
      }
    }
    sandGeom.attributes.position.needsUpdate = true;

    for (let i = 0; i < MAX_SPARKS; i++) {
      if (sparkLife[i] > 0) {
        sparkLife[i] -= dt;
        sparkVel[i * 3 + 1] -= 14 * dt;
        sparkPos[i * 3] += sparkVel[i * 3] * dt;
        sparkPos[i * 3 + 1] += sparkVel[i * 3 + 1] * dt;
        sparkPos[i * 3 + 2] += sparkVel[i * 3 + 2] * dt;
      } else {
        sparkPos[i * 3 + 1] = -99;
      }
    }
    sparkGeom.attributes.position.needsUpdate = true;

    let hasDrops = false;
    for (let i = 0; i < MAX_DROPS; i++) {
      dropLives[i] = Math.max(0, dropLives[i] - dt);
      if (dropLives[i] > 0) {
        hasDrops = true;
        dropSpeeds[i] += 12 * dt;
        dropPositions[i * 3 + 1] -= dropSpeeds[i] * dt;
      } else {
        dropPositions[i * 3 + 1] = -100;
      }
    }
    drops.visible = hasDrops;
    if (hasDrops) dropGeometry.attributes.position.needsUpdate = true;
  }

  function resetFireEffects() {
    flameInst.count = 0;
    smokeLife.fill(0);
    sandLife.fill(0);
    sparkLife.fill(0);
    clusterLightL.intensity = 0;
    clusterLightR.intensity = 0;
    chimneyLight.intensity = 0;
    dropLives.fill(0);
    drops.visible = false;
  }

  return {
    setWeatherVisibility,
    spawnSmoke,
    spawnSandSplash,
    spawnSandDrain,
    emitSparks,
    updateFlameUniforms,
    updateFlames,
    updateParticles,
    resetFireEffects,
    setReducedMotion(enabled) {
      reducedMotion = Boolean(enabled);
      if (reducedMotion) sparkLife.fill(0);
    },
  };
}
