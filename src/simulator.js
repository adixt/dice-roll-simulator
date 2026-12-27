import * as THREE from 'three';
import { createArena, windGust } from './arena.js';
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
import { createSceneStage } from './render/scene-setup.js';
import { makeFacePBR } from './render/textures.js';
import { recordRoll, summarizeRoll } from './roll-result.js';
import { createHudController } from './ui/hud-controller.js';

export function createSimulator({ doc = document, win = window } = {}) {
  const fireGrid = new FireGrid(FIRE_GRID_SIZE, TABLE_W, TABLE_D);
  const arena = createArena(fireGrid);
  const templates = createAllTemplates();
  const stage = createSceneStage(fireGrid, doc.body);
  const effects = createEffectsManager(stage.scene, fireGrid, stage);
  const sound = createSoundEngine();

  let currentSkin = 'oak';
  let currentMat = 'mix';
  let torchMode = true;
  let flamingRoll = false;
  let windOn = false;
  let rainOn = false;
  let sandOn = false;
  let fireCoverage = 0;
  let pool = { ...DEFAULT_POOL };
  let modifier = 0;
  let rollModifier = 0;
  let activeDice = [];
  let shakeAmp = 0;
  const history = [];

  function syncAmbientAudio(windStrength = 0.5) {
    sound.updateAmbient({ fireCoverage, rainOn, windOn, windStrength });
  }

  function updateTelemetry() {
    const contacts = activeDice.map(({ body }) => arena.floorContact(body));
    hud.renderTelemetry({
      mass: formatTelemetryRange(activeDice.map(({ body }) => body.mass)),
      restitution: formatTelemetryRange(contacts.map(contact => contact.restitution)),
      friction: formatTelemetryRange(contacts.map(contact => contact.friction)),
    });
  }

  function updateFireStats(burning, damaged) {
    fireCoverage = burning;
    hud.renderFireStats(burning, damaged);
  }

  function applyEnvironment() {
    arena.setEnvironment(currentSkin, { rain: rainOn, sand: sandOn, wind: windOn });
    stage.applySurface(currentSkin, { rainOn, sandOn });
    effects.setWeatherVisibility({ rainOn, windOn, sandOn });
    syncAmbientAudio();
    updateTelemetry();
  }

  function resetFire() {
    fireGrid.reset(currentSkin);
    for (const die of activeDice) {
      die.heat = 0;
      die.onFire = false;
      if (die.matKey === 'metal') {
        die.mesh.material.forEach(material => { material.emissiveIntensity = 0; });
      }
    }
    effects.resetFireEffects();
    updateFireStats(0, 0);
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
    let idx = 0;
    DICE_TYPES.forEach(type => {
      const count = pool[type] || 0;
      const tpl = templates[type];
      for (let i = 0; i < count; i++) {
        const mk = resolveDieMaterial(currentMat, idx++);
        const materials = tpl.getMaterials(mk, makeFacePBR);
        const mesh = new THREE.Mesh(
          tpl.geom,
          mk === 'metal' ? materials.map(material => material.clone()) : materials
        );
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        stage.scene.add(mesh);

        const body = arena.addDie(tpl.shape, mk);
        let lastHit = 0;
        body.addEventListener('collide', e => {
          const now = performance.now();
          if (now - lastHit < 45) return;
          const v = Math.abs(e.contact.getImpactVelocityAlongNormal());
          if (v > 1.1) {
            lastHit = now;
            sound.playImpact({ strength: v, matKey: mk, skinKey: currentSkin, rainOn, sandOn });
            if (sandOn && e.body === arena.floorBody) {
              effects.spawnSandSplash(body.position, Math.min(28, Math.floor(v * 3)));
            }
            if (mk === 'obsidian' && v > 5 && e.body === arena.floorBody) {
              fireGrid.igniteWorld(body.position.x, body.position.z, 0.7, 0.9, currentSkin === 'stone' ? 0.2 : 0);
              effects.emitSparks(body.position, 10);
            }
            if (mk === 'metal' && v > 4.5) {
              shakeAmp = Math.min(0.32, shakeAmp + v * 0.018);
              effects.emitSparks(body.position, 14);
            }
          }
        });
        activeDice.push({ type, tpl, mesh, body, matKey: mk, heat: 0, onFire: false });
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
    if (flamingRoll) {
      for (const die of activeDice) {
        die.heat = 1;
        die.onFire = canDieBurn(die.matKey);
      }
    }
  }

  function shakeTable() {
    if (!activeDice.length) return;
    beginRoll(true);
    shakeAmp = 0.35;
    arena.shakeDice();
  }

  function finalizeRoll() {
    const results = activeDice.map(die => ({
      type: die.type,
      position: die.mesh.position,
      ...readDie(die.type, die.tpl, die.mesh.quaternion),
    }));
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
      const { x, y, z } = die.body.position;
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
      pool = preset;
      hud.renderPool(pool);
      rebuildDice();
      rollPool();
    },
    onResize: (width, height) => stage.resize(width, height),
  });

  attachPointerController(stage.renderer.domElement, {
    camera: stage.camera,
    tableTop: stage.tableTop,
    getActiveDice: () => activeDice,
    isTorchMode: () => torchMode,
    onIgnite(point) {
      sound.ensureStarted();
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
      mesh.position.copy(body.position);
      mesh.quaternion.copy(body.quaternion);
    }
    if (settled) finalizeRoll();

    fireElapsed += dt;
    let fireSteps = 0;
    let latestStats = null;
    while (fireElapsed >= 0.05 && fireSteps < 5) {
      updateDiceHeat(0.05);
      latestStats = fireGrid.step(0.05, currentSkin, windX, rainOn, sandOn);
      fireElapsed -= 0.05;
      fireSteps++;
    }
    if (latestStats) {
      updateFireStats(latestStats.burnPct, latestStats.charPct);
      syncAmbientAudio(windX);
      effects.updateFlames(t, activeDice);
    }

    effects.updateParticles(dt, { rainOn, windOn, windX });
    shakeAmp = stage.updateCameraShake(shakeAmp);
    stage.render();
  }

  win.requestAnimationFrame(animate);
}
