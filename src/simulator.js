import * as THREE from 'three';
import { createArena, initArenaPhysics, windGust } from './arena.js';
import { createSoundEngine } from './audio/sound-engine.js';
import { DEFAULT_POOL, FIRE_GRID_SIZE, TABLE_D, TABLE_W } from './config.js';
import {
  addDieToPool,
  applyPreset,
  canDieBurn,
  formatTelemetryRange,
  removeDieFromPool,
  resolveDieMaterial,
  totalDiceCount,
  updateDieHeatState,
} from './dice-pool.js';
import { createAllTemplates, DICE_TYPES, readDie } from './dice.js';
import { FireGrid } from './fire-grid.js';
import { attachPointerController } from './input/pointer-controller.js';
import { createEffectsManager } from './render/effects.js';
import { createSandView } from './render/sand-view.js';
import { createSceneStage } from './render/scene-setup.js';
import { makeFacePBR } from './render/textures.js';
import { recordRoll, summarizeRoll } from './roll-result.js';
import { SandGrid } from './sand-grid.js';
import { demoRingDistance } from './slab-topology.js';
import { createHudController } from './ui/hud-controller.js';

export async function createSimulator({ doc = document, win = window } = {}) {
  await initArenaPhysics();
  const fireGrid = new FireGrid(FIRE_GRID_SIZE, TABLE_W, TABLE_D);
  const sandGrid = new SandGrid(fireGrid);
  const templates = createAllTemplates();
  const stage = createSceneStage(fireGrid, doc.body);
  const effects = createEffectsManager(stage.scene, fireGrid, stage, sandGrid);
  const updateSandView = createSandView(stage.scene, sandGrid);
  const sound = createSoundEngine();

  let currentSkin = 'oak';
  let currentMat = 'mix';
  let torchMode = true;
  let flamingRoll = false;
  let thermalView = false;
  let windOn = false;
  let rainOn = false;
  let sandOn = false;
  let ringOn = false;
  let fireCoverage = 0;
  let pool = { ...DEFAULT_POOL };
  let modifier = 0;
  let rollModifier = 0;
  let activeDice = [];
  let lostDice = 0;
  let islands = 0;
  let punches = 0;
  let lastCrack = -Infinity;
  let shakeAmp = 0;
  const history = [];
  const arena = createArena(fireGrid, {
    sandGrid,
    onImpact(body, strength, hitTable) {
      const die = activeDice.find(item => item.body === body);
      if (!die || arena.time - die.lastHit < 0.045) return;
      die.lastHit = arena.time;
      const position = body.translation();
      const { matKey } = die;
      sound.playImpact({ strength, matKey, skinKey: currentSkin, rainOn, sandOn });
      if (sandOn && hitTable) effects.spawnSandSplash(position, Math.min(28, Math.floor(strength * 3)));
      if (matKey === 'obsidian' && strength > 5 && hitTable) {
        fireGrid.igniteWorld(position.x, position.z, 0.7, 0.9, currentSkin === 'stone' ? 0.2 : 0);
        effects.emitSparks(position, 10);
      }
      if (matKey === 'metal' && strength > 4.5) {
        shakeAmp = Math.min(0.32, shakeAmp + strength * 0.018);
        effects.emitSparks(position, 14);
      }
    },
    onSandImpact(body, strength) {
      const die = activeDice.find(item => item.body === body);
      if (!die || arena.time - die.lastSandHit < 0.095) return;
      die.lastSandHit = arena.time;
      sound.playSandCrunch(strength, rainOn);
      effects.spawnSandSplash(body.translation(), Math.min(20, Math.floor(strength * 2)));
    },
    onPunch(position) {
      punches++;
      playCrack();
      shakeAmp = Math.max(shakeAmp, 0.22);
      effects.emitSparks(position, 16);
    },
    onDetach(body, geometry) {
      islands++;
      stage.addIsland(body, geometry, currentSkin);
      playCrack();
    },
    onLost() {
      hud.renderLostDice(++lostDice);
      sound.playAbyssDrop();
    },
  });

  function playCrack() {
    if (arena.time - lastCrack < 0.12) return;
    sound.playSlabCrack();
    lastCrack = arena.time;
  }

  function syncAmbientAudio(windStrength = 0.5) {
    sound.updateAmbient({ fireCoverage, rainOn, windOn, windStrength });
  }

  function updateTelemetry() {
    const contacts = activeDice.map(({ body }) => arena.floorContact(body));
    hud.renderTelemetry({
      mass: formatTelemetryRange(activeDice.map(({ body }) => body.mass())),
      restitution: formatTelemetryRange(contacts.map(contact => contact.restitution)),
      friction: formatTelemetryRange(contacts.map(contact => contact.friction)),
    });
  }

  function updateFireStats(stats) {
    fireCoverage = stats.burnPct;
    hud.renderFireStats(stats);
  }

  function applyEnvironment() {
    arena.setEnvironment(currentSkin, { rain: rainOn, sand: sandOn, wind: windOn });
    stage.applySurface(currentSkin, { rainOn });
    effects.setWeatherVisibility({ rainOn, windOn, sandOn });
    hud.renderSurfaceStats(sandGrid.volumeFraction, islands, punches);
    syncAmbientAudio();
    updateTelemetry();
  }

  function resetFire() {
    ringOn = false;
    islands = punches = 0;
    fireGrid.reset(currentSkin);
    sandGrid.reset();
    arena.clearFragments();
    arena.syncSlab(true);
    stage.syncSlab();
    for (const die of activeDice) {
      die.heat = 0;
      die.onFire = false;
      if (die.matKey === 'metal') {
        die.mesh.material.forEach(material => { material.emissiveIntensity = 0; });
      }
    }
    effects.resetFireEffects();
    hud.renderRing(ringOn, currentSkin !== 'stone');
    hud.renderSurfaceStats(sandGrid.volumeFraction, islands, punches);
    updateFireStats({ burnPct: 0, charPct: 0, holePct: 0, maxTempC: 22 });
    syncAmbientAudio();
  }

  function rebuildDice() {
    if (arena.rolling) {
      arena.cancelRoll();
      hud.renderResult('Wynik: —');
    }
    for (const { mesh, body, matKey } of activeDice) {
      stage.scene.remove(mesh);
      arena.removeDie(body);
      if (matKey === 'metal') mesh.material.forEach(material => material.dispose());
    }
    activeDice = [];
    lostDice = 0;
    hud.renderLostDice(lostDice);
    let idx = 0;
    DICE_TYPES.forEach(type => {
      const count = pool[type] || 0;
      const tpl = templates[type];
      for (let i = 0; i < count; i++) {
        const mk = currentMat === 'sand-demo' ? (type === 'K20' ? 'metal' : 'acrylic')
          : resolveDieMaterial(currentMat, idx);
        idx++;
        const materials = tpl.getMaterials(mk, makeFacePBR);
        const mesh = new THREE.Mesh(
          tpl.geom,
          mk === 'metal' ? materials.map(material => material.clone()) : materials
        );
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        stage.scene.add(mesh);

        const body = arena.addDie(tpl.hull, mk);
        activeDice.push({ type, tpl, mesh, body, matKey: mk, heat: 0, onFire: false,
          lastHit: -Infinity, lastSandHit: -Infinity });
      }
    });
    updateTelemetry();
  }

  function beginRoll(continueCurrentRoll = false) {
    sound.ensureStarted();
    syncAmbientAudio();
    if (!continueCurrentRoll || !arena.rolling) rollModifier = modifier;
    arena.beginRoll();
    hud.renderResult('Toczy się...');
  }

  function rollPool(dirX = 0, dirZ = 0) {
    if (!activeDice.length) return;
    beginRoll();
    arena.launchDice(dirX, dirZ);
    lostDice = 0;
    hud.renderLostDice(lostDice);
    if (flamingRoll) {
      for (const die of activeDice) {
        die.heat = 1;
        die.onFire = canDieBurn(die.matKey);
      }
    }
  }

  function shakeTable() {
    if (activeDice.length === lostDice) return;
    beginRoll(true);
    shakeAmp = 0.35;
    arena.shakeDice();
  }

  function finalizeRoll() {
    const results = activeDice.map(die => arena.isLost(die.body) ? { type: die.type, lost: true } : {
      type: die.type,
      position: die.mesh.position,
      ...readDie(die.type, die.tpl, die.mesh.quaternion),
    });
    const { display, outcome, criticalHits, entry } = summarizeRoll(results, rollModifier);
    for (const { position } of criticalHits) {
      fireGrid.igniteWorld(position.x, position.z, 2.2, 1, currentSkin === 'stone' ? 0.4 : 0, 0.9);
    }
    hud.renderResult(display, outcome);
    recordRoll(history, entry);
    hud.renderHistory(history);
  }

  function updateDiceHeat(dt) {
    for (const die of activeDice) {
      if (arena.isLost(die.body)) continue;
      const { x, y, z } = die.body.translation();
      const { temp } = fireGrid.sampleWorld(x, z);
      const next = updateDieHeatState(die, { dt, groundTemp: temp, y, rainOn });
      die.heat = next.heat;
      die.onFire = next.onFire;
      if (next.shouldIgniteGround) {
        fireGrid.igniteWorld(x, z, 0.55, die.heat, currentSkin === 'stone' ? 0.15 : 0);
      }
      if (die.matKey === 'metal') {
        for (const material of die.mesh.material) {
          material.emissive.setHex(0xff3b00);
          material.emissiveIntensity = next.metalEmissiveIntensity;
        }
      }
    }
  }

  const hud = createHudController(doc, win, {
    onAddDie(type) {
      const next = addDieToPool(pool, type);
      if (totalDiceCount(next) === totalDiceCount(pool)) return;
      pool = next;
      hud.renderPool(pool);
      rebuildDice();
    },
    onRemoveDie(type) {
      const next = removeDieFromPool(pool, type);
      if (totalDiceCount(next) === totalDiceCount(pool)) return;
      pool = next;
      hud.renderPool(pool);
      rebuildDice();
    },
    onToggleTorch() {
      torchMode = !torchMode;
      sound.ensureStarted();
      return torchMode;
    },
    onToggleFlamingRoll() {
      flamingRoll = !flamingRoll;
      sound.ensureStarted();
      return flamingRoll;
    },
    onToggleThermalView() {
      thermalView = !thermalView;
      stage.setThermalView(thermalView);
      return thermalView;
    },
    onToggleWind() {
      windOn = !windOn;
      sound.ensureStarted();
      applyEnvironment();
      return windOn;
    },
    onToggleRain() {
      rainOn = !rainOn;
      sound.ensureStarted();
      applyEnvironment();
      return rainOn;
    },
    onToggleSand() {
      sandOn = !sandOn;
      sound.ensureStarted();
      applyEnvironment();
      return sandOn;
    },
    onToggleRing() {
      ringOn = !ringOn;
      sound.ensureStarted();
      return ringOn;
    },
    onResetFire: resetFire,
    onSelectSkin(skin) {
      if (currentSkin === skin) return false;
      currentSkin = skin;
      resetFire();
      applyEnvironment();
      return true;
    },
    onSelectMaterial(mat) {
      currentMat = mat;
      hud.renderMaterial(currentMat);
      rebuildDice();
      rollPool();
    },
    onRoll: () => rollPool(),
    onShake: shakeTable,
    onClearPool() {
      pool = {};
      hud.renderPool(pool);
      rebuildDice();
      hud.renderResult('Pusta pula');
    },
    onToggleMute() {
      const muted = sound.toggleMute();
      if (!muted) sound.ensureStarted();
      syncAmbientAudio();
      return muted;
    },
    onChangeModifier(delta) {
      modifier += delta;
      hud.renderModifier(modifier);
    },
    onSelectPreset(presetName) {
      const preset = applyPreset(presetName);
      if (!preset) return;
      if (presetName === 'sand-demo') {
        currentMat = 'sand-demo';
        sandOn = true;
        hud.renderSand(true);
        applyEnvironment();
      } else if (currentMat === 'sand-demo') {
        currentMat = 'mix';
      }
      hud.renderMaterial(currentMat);
      pool = preset;
      hud.renderPool(pool);
      rebuildDice();
      rollPool();
    },
    onResize: (width, height) => stage.resize(width, height),
  });

  const pointer = attachPointerController(stage.renderer.domElement, {
    camera: stage.camera,
    tableTop: stage.tableTop,
    getActiveDice: () => activeDice.filter(die => !arena.isLost(die.body)),
    isTorchMode: () => torchMode,
    onIgnite(point) {
      if (Math.abs(point.x) > TABLE_W / 2 || Math.abs(point.z) > TABLE_D / 2) return;
      sound.ensureStarted();
      sandGrid.expose((x, z) => Math.hypot(x - point.x, z - point.z) < 0.77, 0.23,
        (x, z) => Math.hypot(x - point.x, z - point.z) < 1.32);
      fireGrid.igniteWorld(point.x, point.z, 0.85, 1, currentSkin === 'stone' ? 0.35 : 0);
      if (currentSkin === 'ice' && Math.random() < 0.25) {
        sound.playNoiseBurst(0.14, 'highpass', 2600, 0.16);
      }
    },
    onFlickDie(die, direction, hitPoint) {
      beginRoll(true);
      arena.flickDie(die.body, direction);
      effects.emitSparks(hitPoint, 10);
    },
    onSwipeRoll: (dx, dz) => rollPool(dx, dz),
  });

  applyEnvironment();
  hud.renderPool(pool);
  rebuildDice();
  fireGrid.igniteWorld(0, 0, 1.3, 1);
  rollPool();

  let last = performance.now();
  let fireElapsed = 0;

  function animate(now) {
    win.requestAnimationFrame(animate);
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    const t = now * 0.001;
    const windX = windOn ? windGust(arena.time) : 0;

    stage.setShaderTime(t);
    effects.updateFlameUniforms(t, windX);

    const settled = arena.advance(dt);
    for (const { mesh, body } of activeDice) {
      mesh.visible = !arena.isLost(body);
      mesh.position.copy(body.translation());
      mesh.quaternion.copy(body.rotation());
    }
    if (settled) finalizeRoll();

    fireElapsed += dt;
    let fireSteps = 0;
    let latestStats = null;
    while (fireElapsed >= 0.05 && fireSteps < 5) {
      pointer.updateTorch();
      if (ringOn) {
        if (fireGrid.surfaceHeight(0, 0) === null) {
          ringOn = false;
          hud.renderRing(false, true);
        } else {
          sandGrid.expose((x, z) => demoRingDistance(x, z) < 0.17, 0.65,
            (x, z) => demoRingDistance(x, z) < 0.32);
          fireGrid.heatDemoRing();
        }
      }
      updateDiceHeat(0.05);
      latestStats = fireGrid.step(0.05, currentSkin, windX, rainOn, sandOn, sandGrid);
      sandGrid.step(0.05, rainOn, effects.spawnSandDrain);
      fireElapsed -= 0.05;
      fireSteps++;
    }
    if (latestStats) {
      updateFireStats(latestStats);
      stage.syncSlab();
      hud.renderSurfaceStats(sandGrid.volumeFraction, islands, punches);
      syncAmbientAudio(windX);
      effects.updateFlames(t, activeDice, currentSkin === 'ice');
    }

    effects.updateParticles(dt, { rainOn, windOn, windX });
    updateSandView(thermalView);
    shakeAmp = stage.render(shakeAmp);
  }

  win.requestAnimationFrame(animate);
}
