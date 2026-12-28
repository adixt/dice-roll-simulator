import * as THREE from 'three';
import { initArenaPhysics } from './arena.js';
import { createSoundEngine } from './audio/sound-engine.js';
import { DEFAULT_POOL } from './config.js';
import { createAllTemplates } from './dice.js';
import { attachPointerController } from './input/pointer-controller.js';
import { createEffectsManager } from './render/effects.js';
import { createSandView } from './render/sand-view.js';
import { createSceneStage } from './render/scene-setup.js';
import { makeFacePBR } from './render/textures.js';
import { createSimulation, SIMULATION_STEP } from './simulation.js';
import { createHudController } from './ui/hud-controller.js';

export async function createSimulator({ doc = document, win = window } = {}) {
  await initArenaPhysics();
  const templates = createAllTemplates();
  const sound = createSoundEngine();

  let stage = null;
  let effects = null;
  let updateSandView = null;
  let hud = null;
  let torchMode = true;
  let thermalView = false;
  let reducedMotion = false;
  let lastCrack = -Infinity;
  let shakeAmp = 0;

  const diceMeshes = new Map();

  function playCrack() {
    if (sim.time - lastCrack < 0.12) return;
    sound.playSlabCrack();
    lastCrack = sim.time;
  }

  function syncAmbientAudio(windStrength = 0.5) {
    sound.updateAmbient({
      fireCoverage: sim.fireCoverage,
      rainOn: sim.rainOn,
      windOn: sim.windOn,
      windStrength,
    });
  }

  function visualDiceList() {
    return sim.activeDice.map(die => ({
      ...die,
      mesh: diceMeshes.get(die.id),
    })).filter(item => item.mesh);
  }

  function syncDiceMeshes(activeDice, removed = []) {
    if (!stage) return;
    for (const die of removed) {
      const mesh = diceMeshes.get(die.id);
      if (!mesh) continue;
      stage.scene.remove(mesh);
      if (die.matKey === 'metal') {
        mesh.material.forEach(material => material.dispose());
      }
      diceMeshes.delete(die.id);
    }
    for (const die of activeDice) {
      if (diceMeshes.has(die.id)) continue;
      const materials = die.tpl.getMaterials(die.matKey, makeFacePBR);
      const mesh = new THREE.Mesh(
        die.tpl.geom,
        die.matKey === 'metal' ? materials.map(material => material.clone()) : materials
      );
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      stage.scene.add(mesh);
      diceMeshes.set(die.id, mesh);
    }
  }

  function renderVisualEnvironment() {
    if (!stage || !effects || !hud) return;
    stage.applySurface(sim.skin, { rainOn: sim.rainOn });
    effects.setWeatherVisibility({ rainOn: sim.rainOn, windOn: sim.windOn, sandOn: sim.sandOn });
    hud.renderSurfaceStats(sim.sandGrid.volumeFraction, sim.islands, sim.punches);
    syncAmbientAudio(sim.windX);
    hud.renderTelemetry(sim.telemetry);
  }

  const sim = createSimulation({
    templates,
    initialState: { skin: 'oak', material: 'mix', pool: DEFAULT_POOL },
    callbacks: {
      onImpact({ die, position, strength, hitTable, skin, rainOn, sandOn }) {
        sound.playImpact({ strength, matKey: die.matKey, skinKey: skin, rainOn, sandOn });
        if (sandOn && hitTable) effects?.spawnSandSplash(position, Math.min(28, Math.floor(strength * 3)));
        if (die.matKey === 'obsidian' && strength > 5 && hitTable) {
          effects?.emitSparks(position, 10);
        }
        if (die.matKey === 'metal' && strength > 4.5) {
          if (!reducedMotion) shakeAmp = Math.min(0.32, shakeAmp + strength * 0.018);
          effects?.emitSparks(position, 14);
        }
      },
      onSandImpact({ position, strength, rainOn }) {
        sound.playSandCrunch(strength, rainOn);
        effects?.spawnSandSplash(position, Math.min(20, Math.floor(strength * 2)));
      },
      onSandDrain(x, y, z, amount) {
        effects?.spawnSandDrain(x, y, z, amount);
      },
      onPunch({ position }) {
        playCrack();
        if (!reducedMotion) shakeAmp = Math.max(shakeAmp, 0.22);
        effects?.emitSparks(position, 16);
      },
      onDetach({ body, geometry, skin }) {
        stage?.addIsland(body, geometry, skin);
        playCrack();
      },
      onLost({ lostDice }) {
        hud?.renderLostDice(lostDice);
        sound.playAbyssDrop();
      },
      onPostRollDrop({ tableStatusText, outcome }) {
        hud?.renderResult(tableStatusText, outcome);
        hud?.announceResult(tableStatusText);
      },
      onDiceRebuilt({ activeDice, removed, pool, material, lostDice, telemetry }) {
        syncDiceMeshes(activeDice, removed);
        stage?.setCockedHighlights([]);
        hud?.renderCockedRoll(null);
        hud?.renderPool(pool);
        hud?.renderMaterial(material);
        hud?.renderLostDice(lostDice);
        hud?.renderTelemetry(telemetry);
      },
      onEnvironmentChange() {
        renderVisualEnvironment();
      },
      onTableReset({ ringOn, ringAvailable, volumeFraction, islands, punches, fireStats }) {
        for (const die of sim.activeDice) {
          if (die.matKey === 'metal') {
            const mesh = diceMeshes.get(die.id);
            mesh?.material.forEach(material => { material.emissiveIntensity = 0; });
          }
        }
        stage?.syncSlab();
        stage?.setCockedHighlights([]);
        hud?.renderCockedRoll(null);
        effects?.resetFireEffects();
        hud?.renderRing(ringOn, ringAvailable);
        hud?.renderSurfaceStats(volumeFraction, islands, punches);
        hud?.renderFireStats(fireStats);
        syncAmbientAudio();
      },
      onRollStarted({ tableStatusText }) {
        stage?.setCockedHighlights([]);
        hud?.renderCockedRoll(null);
        hud?.renderResult(tableStatusText);
      },
      onRollLaunched({ lostDice }) {
        hud?.renderLostDice(lostDice);
      },
      onRollCancelled() {
        stage?.setCockedHighlights([]);
        hud?.renderCockedRoll(null);
        hud?.renderResult('Wynik: —');
      },
      onRollAmbiguous(pending) {
        stage?.setCockedHighlights(pending.dice.map(item => item.position));
        hud?.renderCockedRoll(pending);
        hud?.renderResult(pending.statusText, 'cocked');
        hud?.renderHistory(pending.history);
        hud?.announceResult(pending.statusText);
      },
      onRollSettled({ tableStatusText, outcome, history }) {
        stage?.setCockedHighlights([]);
        hud?.renderCockedRoll(null);
        hud?.renderResult(tableStatusText, outcome);
        hud?.renderHistory(history);
        hud?.announceResult(tableStatusText);
      },
      onPoolCleared() {
        stage?.setCockedHighlights([]);
        hud?.renderCockedRoll(null);
        hud?.renderResult('Pusta pula');
      },
      onModifierChange(value) {
        hud?.renderModifier(value);
      },
      onRingChange(active, available) {
        hud?.renderRing(active, available);
      },
      onMetalGlow(die, intensity) {
        const mesh = diceMeshes.get(die.id);
        if (!mesh) return;
        for (const material of mesh.material) {
          material.emissive.setHex(0xff3b00);
          material.emissiveIntensity = intensity;
        }
      },
      onTorchApplied(_points, skin) {
        if (skin === 'ice' && Math.random() < 0.25) {
          sound.playNoiseBurst(0.14, 'highpass', 2600, 0.16);
        }
      },
      onFireStats({ stats, windX, volumeFraction, islands, punches }) {
        hud?.renderFireStats(stats);
        stage?.syncSlab();
        hud?.renderSurfaceStats(volumeFraction, islands, punches);
        syncAmbientAudio(windX);
        effects?.updateFlames(sim.time, visualDiceList(), sim.skin === 'ice');
      },
    },
  });

  stage = createSceneStage(sim.fireGrid, doc.body);
  stage.renderer.domElement.tabIndex = 0;
  stage.renderer.domElement.setAttribute('aria-label', 'Stół do rzutów kośćmi 3D');
  effects = createEffectsManager(stage.scene, sim.fireGrid, stage, sim.sandGrid);
  updateSandView = createSandView(stage.scene, sim.sandGrid);

  hud = createHudController(doc, win, {
    onAddDie(type) {
      sim.addDie(type);
    },
    onRemoveDie(type) {
      sim.removeDie(type);
    },
    onToggleTorch() {
      torchMode = !torchMode;
      sound.ensureStarted();
      return torchMode;
    },
    onToggleFlamingRoll() {
      sound.ensureStarted();
      return sim.setFlamingRoll(!sim.flamingRoll);
    },
    onToggleThermalView() {
      thermalView = !thermalView;
      stage.setThermalView(thermalView);
      return thermalView;
    },
    onToggleWind() {
      sound.ensureStarted();
      return sim.setWind(!sim.windOn);
    },
    onToggleRain() {
      sound.ensureStarted();
      return sim.setRain(!sim.rainOn);
    },
    onToggleSand() {
      sound.ensureStarted();
      return sim.setSand(!sim.sandOn);
    },
    onToggleRing() {
      sound.ensureStarted();
      return sim.setRing(!sim.ringOn);
    },
    onResetFire() {
      sim.resetTable();
    },
    onResetCamera() {
      stage.resetCamera();
    },
    onLayoutChange(safeRect) {
      stage.setSafeViewport(safeRect);
    },
    onToggleReducedMotion(enabled) {
      reducedMotion = Boolean(enabled);
      if (reducedMotion) shakeAmp = 0;
      stage?.setReducedMotion(reducedMotion);
      effects?.setReducedMotion(reducedMotion);
    },
    onRerollCocked() {
      sound.ensureStarted();
      syncAmbientAudio();
      sim.rerollAmbiguous();
    },
    onSelectSkin(skin) {
      return sim.setSkin(skin);
    },
    onSelectMaterial(mat) {
      sim.setMaterial(mat);
    },
    onRoll() {
      sound.ensureStarted();
      syncAmbientAudio();
      sim.roll();
    },
    onShake() {
      sound.ensureStarted();
      syncAmbientAudio();
      if (sim.shake() && !reducedMotion) shakeAmp = 0.35;
    },
    onClearPool() {
      sim.clearPool();
    },
    onToggleMute() {
      const muted = sound.toggleMute();
      if (!muted) sound.ensureStarted();
      syncAmbientAudio();
      return muted;
    },
    onChangeModifier(delta) {
      sim.changeModifier(delta);
    },
    onSelectPreset(presetName) {
      sound.ensureStarted();
      if (presetName === 'sand-demo') hud.renderSand(true);
      sim.selectPreset(presetName);
    },
    onResize: (width, height) => stage.resize(width, height),
  });

  attachPointerController(stage.renderer.domElement, {
    camera: stage.camera,
    tableTop: stage.tableTop,
    getActiveDice: () => visualDiceList().filter(die => !sim.arena.isLost(die.body)),
    isTorchMode: () => torchMode,
    onTorchStart(point, t) {
      sound.ensureStarted();
      sim.beginTorchStroke(point, t);
    },
    onTorchMove(point, t) {
      sim.moveTorchStroke(point, t);
    },
    onTorchEnd(point, t) {
      sim.endTorchStroke(point, t);
    },
    onTorchCancel() {
      sim.cancelTorchStroke();
    },
    onSwipePreview(preview) {
      hud.renderSwipePreview(preview);
    },
    onFlickDie(die, direction, hitPoint) {
      sound.ensureStarted();
      syncAmbientAudio();
      if (sim.flickDie(die.id, direction, hitPoint)) {
        effects.emitSparks(hitPoint, 10);
      }
    },
    onSwipeRoll(dx, dz) {
      sound.ensureStarted();
      syncAmbientAudio();
      sim.roll(dx, dz);
    },
  });

  doc.addEventListener('visibilitychange', () => {
    if (doc.hidden) sim.pause();
    else sim.resume(win.performance.now());
  });

  // Sync initial visuals now that stage, effects, and HUD are attached.
  syncDiceMeshes(sim.activeDice, []);
  hud.renderPool(sim.pool);
  hud.renderMaterial(sim.material);
  hud.renderLostDice(sim.lostDice);
  renderVisualEnvironment();
  stage.setSafeViewport(hud.getSafeRect());
  sim.ignite(0, 0, 1.3, 1);
  sim.roll();

  const handle = { sim, stage, hud };
  win.__diceSim = handle;

  function animate(now) {
    win.requestAnimationFrame(animate);
    const frame = sim.advanceFrame(now);
    const windX = sim.windX;

    stage.setShaderTime(sim.time);
    effects.updateFlameUniforms(sim.time, windX);

    for (const die of sim.activeDice) {
      const mesh = diceMeshes.get(die.id);
      if (!mesh) continue;
      mesh.visible = !sim.arena.isLost(die.body);
      mesh.position.copy(die.body.translation());
      mesh.quaternion.copy(die.body.rotation());
    }

    effects.updateParticles(frame.steps * SIMULATION_STEP, {
      rainOn: sim.rainOn,
      windOn: sim.windOn,
      windX,
    });
    updateSandView(thermalView);
    shakeAmp = stage.render(shakeAmp);
  }

  win.requestAnimationFrame(animate);
  return handle;
}
