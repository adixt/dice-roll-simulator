import {
  createArena,
  PHYSICS_STEP,
  windGust,
} from './arena.js';
import {
  DEFAULT_POOL,
  FIRE_GRID_SIZE,
  TABLE_D,
  TABLE_W,
} from './config.js';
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
import { DICE_TYPES, inspectDieReading, readDie } from './dice.js';
import { FireGrid } from './fire-grid.js';
import { createRng, deriveSeed, randomSeed } from './rng.js';
import { formatCockedStatus, formatPostRollStatus, recordRoll, summarizeRoll } from './roll-result.js';
import { SandGrid } from './sand-grid.js';
import { demoRingDistance } from './slab-topology.js';

export const SIMULATION_STEP = PHYSICS_STEP;
export const THERMAL_STRIDE = 3;
export const THERMAL_STEP = SIMULATION_STEP * THERMAL_STRIDE;
export const SIMULATION_PARAMS_VERSION = 1;
export const MAX_FRAME_DT = 0.25;
export const MAX_STEPS_PER_FRAME = 15;

const TORCH_SEGMENT_SPACING = 0.45;
const TORCH_IGNITE_RADIUS = 0.85;
const TORCH_EXPOSE_INNER = 0.77;
const TORCH_EXPOSE_FRACTION = 0.23;
const TORCH_EXPOSE_OUTER = 1.32;

const EMPTY_FIRE_STATS = Object.freeze({ burnPct: 0, charPct: 0, holePct: 0, maxTempC: 22 });

function clonePool(pool) {
  return Object.fromEntries(
    Object.entries(pool || {}).filter(([, count]) => count > 0)
  );
}

function cloneInitialState(raw = {}) {
  return {
    skin: raw.skin ?? 'oak',
    material: raw.material ?? 'mix',
    flamingRoll: Boolean(raw.flamingRoll),
    windOn: Boolean(raw.windOn),
    rainOn: Boolean(raw.rainOn),
    sandOn: Boolean(raw.sandOn),
    ringOn: Boolean(raw.ringOn),
    pool: clonePool(raw.pool ?? DEFAULT_POOL),
    modifier: Number(raw.modifier ?? 0),
  };
}

function isInsideTable(x, z) {
  return Math.abs(x) <= TABLE_W / 2 && Math.abs(z) <= TABLE_D / 2;
}

function samplePointAt(samples, t) {
  if (!samples.length) return null;
  if (samples.length === 1) return { x: samples[0].x, z: samples[0].z };
  if (t <= samples[0].t) return { x: samples[0].x, z: samples[0].z };
  const last = samples[samples.length - 1];
  if (t >= last.t) return { x: last.x, z: last.z };
  for (let i = 0; i < samples.length - 1; i++) {
    const a = samples[i];
    const b = samples[i + 1];
    if (t >= a.t && t <= b.t) {
      const span = b.t - a.t;
      const u = span > 1e-9 ? (t - a.t) / span : 1;
      return { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u };
    }
  }
  return { x: last.x, z: last.z };
}

function samplePolylinePoints(points, maxSpacing = TORCH_SEGMENT_SPACING) {
  if (points.length <= 1) return points;
  const sampled = [points[0]];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(dist / maxSpacing));
    for (let s = 1; s <= steps; s++) {
      const u = s / steps;
      sampled.push({ x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u });
    }
  }
  return sampled;
}

function cloneEvent(event) {
  return JSON.parse(JSON.stringify(event));
}

export function createSimulation({
  seed,
  initialState: rawInitialState,
  templates,
  recordInput = true,
  replay = null,
  callbacks = {},
} = {}) {
  const isReplaying = Boolean(replay);
  const masterSeed = (replay?.seed ?? seed ?? randomSeed()) >>> 0;
  const initialState = cloneInitialState(replay?.initialState ?? rawInitialState);
  const rollRng = createRng(deriveSeed(masterSeed, 'roll'));
  const fireRng = createRng(deriveSeed(masterSeed, 'fire'));

  const fireGrid = new FireGrid(FIRE_GRID_SIZE, TABLE_W, TABLE_D, fireRng);
  const sandGrid = new SandGrid(fireGrid);

  let currentSkin = initialState.skin;
  let currentMat = initialState.material;
  let flamingRoll = initialState.flamingRoll;
  let windOn = initialState.windOn;
  let rainOn = initialState.rainOn;
  let sandOn = initialState.sandOn;
  let ringOn = initialState.ringOn;
  let pool = clonePool(initialState.pool);
  let modifier = initialState.modifier;
  let rollModifier = modifier;

  let nextDieId = 1;
  let activeDice = [];
  const dieByBody = new Map();
  let lostDice = 0;
  let postRollLost = 0;
  let closedRoll = null;
  let pendingAmbiguous = null;
  let replacingHistoryEntry = false;
  let tableStatusText = 'Wynik: —';
  let islands = 0;
  let punches = 0;
  let fireCoverage = 0;
  let latestFireStats = { ...EMPTY_FIRE_STATS };
  let stepCount = 0;
  let accumulator = 0;
  let paused = false;
  let lastFrameTime = null;
  const history = [];
  const eventTrace = [];

  const recordedEvents = [];
  const replayEvents = isReplaying
    ? replay.events.map(cloneEvent).sort((a, b) => a.step - b.step)
    : [];
  let replayCursor = 0;

  // Live torch stroke buffering (interpolated per thermal step)
  let torchActive = false;
  let torchSamples = [];
  let lastTorchPoint = null;
  let strokeStartT = null;

  function recordEvent(event) {
    if (!recordInput || isReplaying) return;
    recordedEvents.push({ step: stepCount, ...cloneEvent(event) });
  }

  function traceEvent(event) {
    eventTrace.push({ step: stepCount, ...event });
  }

  function getTelemetry() {
    const contacts = activeDice.map(({ body }) => arena.floorContact(body));
    return {
      mass: formatTelemetryRange(activeDice.map(({ body }) => body.mass())),
      restitution: formatTelemetryRange(contacts.map(contact => contact.restitution)),
      friction: formatTelemetryRange(contacts.map(contact => contact.friction)),
    };
  }

  function emitEnvironment() {
    arena.setEnvironment(currentSkin, { rain: rainOn, sand: sandOn, wind: windOn });
    callbacks.onEnvironmentChange?.({
      skin: currentSkin,
      rainOn,
      sandOn,
      windOn,
      volumeFraction: sandGrid.volumeFraction,
      islands,
      punches,
      telemetry: getTelemetry(),
    });
  }

  const arena = createArena(fireGrid, {
    sandGrid,
    onImpact(body, strength, hitTable) {
      const die = dieByBody.get(body);
      if (!die || arena.time - die.lastHit < 0.045) return;
      die.lastHit = arena.time;
      const position = body.translation();
      const { matKey } = die;
      if (matKey === 'obsidian' && strength > 5 && hitTable) {
        fireGrid.igniteWorld(position.x, position.z, 0.7, 0.9, currentSkin === 'stone' ? 0.2 : 0);
      }
      callbacks.onImpact?.({ die, position, strength, hitTable, skin: currentSkin, rainOn, sandOn });
    },
    onSandImpact(body, strength) {
      const die = dieByBody.get(body);
      if (!die || arena.time - die.lastSandHit < 0.095) return;
      die.lastSandHit = arena.time;
      callbacks.onSandImpact?.({ die, position: body.translation(), strength, rainOn });
    },
    onPunch(position) {
      punches++;
      traceEvent({ type: 'punch' });
      callbacks.onPunch?.({ position, punches });
    },
    onDetach(body, geometry) {
      islands++;
      traceEvent({ type: 'detach', cells: geometry.indices.length / 3 });
      callbacks.onDetach?.({ body, geometry, skin: currentSkin, islands });
    },
    onLost(body) {
      const die = dieByBody.get(body);
      lostDice++;
      traceEvent({ type: 'lost', dieId: die?.id ?? null });
      callbacks.onLost?.({ die, lostDice });
      if (!arena.rolling) {
        postRollLost++;
        tableStatusText = formatPostRollStatus(closedRoll, postRollLost, lostDice);
        traceEvent({ type: 'postRollDrop', postRollLost, lostDice });
        callbacks.onPostRollDrop?.({
          die,
          postRollLost,
          lostDice,
          tableStatusText,
          outcome: closedRoll?.outcome ?? '',
        });
      }
    },
  });

  function rebuildDiceInternal() {
    if (arena.rolling) {
      arena.cancelRoll();
      closedRoll = null;
      postRollLost = 0;
      tableStatusText = 'Wynik: —';
      callbacks.onRollCancelled?.();
    }
    pendingAmbiguous = null;
    replacingHistoryEntry = false;
    const previous = activeDice;
    for (const die of previous) {
      dieByBody.delete(die.body);
      arena.removeDie(die.body);
    }
    activeDice = [];
    lostDice = 0;
    postRollLost = 0;

    let idx = 0;
    DICE_TYPES.forEach(type => {
      const count = pool[type] || 0;
      const tpl = templates[type];
      for (let i = 0; i < count; i++) {
        const matKey = currentMat === 'sand-demo'
          ? (type === 'K20' ? 'metal' : 'acrylic')
          : resolveDieMaterial(currentMat, idx);
        idx++;
        const body = arena.addDie(tpl.hull, matKey);
        const die = {
          id: nextDieId++,
          type,
          tpl,
          body,
          matKey,
          heat: 0,
          onFire: false,
          lastHit: -Infinity,
          lastSandHit: -Infinity,
        };
        activeDice.push(die);
        dieByBody.set(body, die);
      }
    });

    callbacks.onDiceRebuilt?.({
      activeDice,
      removed: previous,
      pool: clonePool(pool),
      material: currentMat,
      lostDice,
      telemetry: getTelemetry(),
    });
  }

  function resetTableInternal() {
    ringOn = false;
    islands = 0;
    punches = 0;
    fireCoverage = 0;
    pendingAmbiguous = null;
    replacingHistoryEntry = false;
    latestFireStats = { ...EMPTY_FIRE_STATS };
    fireGrid.reset(currentSkin);
    sandGrid.reset();
    arena.clearFragments();
    arena.syncSlab(true);
    for (const die of activeDice) {
      die.heat = 0;
      die.onFire = false;
    }
    arena.checkSupport(true);
    callbacks.onTableReset?.({
      skin: currentSkin,
      ringOn,
      ringAvailable: currentSkin !== 'stone',
      volumeFraction: sandGrid.volumeFraction,
      islands,
      punches,
      fireStats: { ...latestFireStats },
    });
  }

  function beginRollInternal(continueCurrentRoll = false, preserveModifier = false) {
    if (!preserveModifier && (!continueCurrentRoll || !arena.rolling)) rollModifier = modifier;
    arena.beginRoll();
    tableStatusText = 'Toczy się...';
    callbacks.onRollStarted?.({ continueCurrentRoll, tableStatusText });
  }

  function rollInternal(dirX = 0, dirZ = 0) {
    if (!activeDice.length) return false;
    pendingAmbiguous = null;
    replacingHistoryEntry = false;
    beginRollInternal(false);
    arena.launchDice(dirX, dirZ, rollRng);
    lostDice = 0;
    postRollLost = 0;
    if (flamingRoll) {
      for (const die of activeDice) {
        die.heat = 1;
        die.onFire = canDieBurn(die.matKey);
      }
    }
    callbacks.onRollLaunched?.({ lostDice, flamingRoll });
    return true;
  }

  function rerollAmbiguousInternal() {
    if (!pendingAmbiguous) return false;
    const saved = pendingAmbiguous;
    const targets = activeDice.filter(die => saved.dieIds.includes(die.id) && !arena.isLost(die.body));
    pendingAmbiguous = null;
    replacingHistoryEntry = true;
    if (!targets.length) {
      rollModifier = saved.rollModifier;
      finalizeRoll();
      return false;
    }
    rollModifier = saved.rollModifier;
    beginRollInternal(true, true);
    arena.launchSelectedDice(targets.map(die => die.body), 0, 0, rollRng);
    return true;
  }

  function shakeInternal() {
    if (activeDice.length === lostDice) return false;
    pendingAmbiguous = null;
    replacingHistoryEntry = false;
    beginRollInternal(true);
    arena.shakeDice(rollRng);
    callbacks.onShake?.();
    return true;
  }

  function flickInternal(dieIdOrBody, direction, hitPoint) {
    const die = typeof dieIdOrBody === 'number'
      ? activeDice.find(item => item.id === dieIdOrBody)
      : dieByBody.get(dieIdOrBody);
    if (!die || arena.isLost(die.body)) return false;
    pendingAmbiguous = null;
    replacingHistoryEntry = false;
    beginRollInternal(true);
    arena.flickDie(die.body, direction);
    callbacks.onFlick?.({ die, direction, hitPoint });
    return true;
  }

  function finalizeRoll() {
    const results = [];
    const ambiguous = [];
    for (const die of activeDice) {
      if (arena.isLost(die.body)) {
        results.push({ type: die.type, lost: true });
        continue;
      }
      const support = arena.inspectDieSupport(die.body);
      const reading = inspectDieReading(die.type, die.tpl, die.body.rotation(), support);
      const position = die.body.translation();
      results.push({
        type: die.type,
        position,
        label: reading.label,
        num: reading.num,
      });
      if (reading.ambiguous) {
        ambiguous.push({
          id: die.id,
          type: die.type,
          position: { x: position.x, y: position.y, z: position.z },
          reading,
          support,
        });
      }
    }

    const summary = summarizeRoll(results, rollModifier);
    if (replacingHistoryEntry && history.length > 0) {
      history[0] = summary.entry;
    } else {
      recordRoll(history, summary.entry);
    }
    replacingHistoryEntry = false;

    closedRoll = {
      display: summary.display,
      outcome: summary.outcome,
      lostAtRoll: lostDice,
      total: summary.entry.total,
    };
    postRollLost = 0;

    if (ambiguous.length > 0) {
      const statusText = formatCockedStatus(ambiguous, summary.display);
      pendingAmbiguous = {
        dieIds: ambiguous.map(item => item.id),
        dice: ambiguous,
        rollModifier,
        statusText,
      };
      tableStatusText = statusText;
      traceEvent({ type: 'cocked', dieIds: [...pendingAmbiguous.dieIds] });
      callbacks.onRollAmbiguous?.({ ...pendingAmbiguous, history: [...history] });
      return;
    }

    pendingAmbiguous = null;
    for (const { position } of summary.criticalHits) {
      fireGrid.igniteWorld(position.x, position.z, 2.2, 1, currentSkin === 'stone' ? 0.4 : 0, 0.9);
    }
    tableStatusText = summary.display;
    traceEvent({ type: 'settled', total: summary.entry.total, lostDice });
    callbacks.onRollSettled?.({ ...summary, history: [...history], tableStatusText });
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
        callbacks.onMetalGlow?.(die, next.metalEmissiveIntensity);
      }
    }
  }

  function applyTorchPoints(points) {
    const valid = points.filter(point => isInsideTable(point.x, point.z));
    if (!valid.length) return;
    sandGrid.exposeAlongPath(valid, TORCH_EXPOSE_INNER, TORCH_EXPOSE_FRACTION, TORCH_EXPOSE_OUTER);
    const sampled = samplePolylinePoints(valid, TORCH_SEGMENT_SPACING);
    const addFuel = currentSkin === 'stone' ? 0.35 : 0;
    for (const point of sampled) {
      fireGrid.igniteWorld(point.x, point.z, TORCH_IGNITE_RADIUS, 1, addFuel);
    }
    callbacks.onTorchApplied?.(valid, currentSkin);
  }

  function buildTorchSlices(thermalCount) {
    if (thermalCount <= 0) return [];
    const slices = Array.from({ length: thermalCount }, () => []);
    if (!torchSamples.length) {
      if (torchActive && lastTorchPoint) {
        for (let i = 0; i < thermalCount; i++) slices[i] = [{ ...lastTorchPoint }];
      }
      return slices;
    }

    const startT = torchSamples[0].t;
    const endT = torchSamples[torchSamples.length - 1].t;
    if (thermalCount === 1 || endT - startT <= 1e-9) {
      slices[0] = torchSamples.map(({ x, z }) => ({ x, z }));
      for (let i = 1; i < thermalCount; i++) {
        if (torchActive && lastTorchPoint) slices[i] = [{ ...lastTorchPoint }];
      }
    } else {
      for (let i = 0; i < thermalCount; i++) {
        const t0 = startT + ((endT - startT) * i) / thermalCount;
        const t1 = startT + ((endT - startT) * (i + 1)) / thermalCount;
        const pts = [];
        const pStart = samplePointAt(torchSamples, t0);
        if (pStart) pts.push(pStart);
        for (const s of torchSamples) {
          if (s.t > t0 && s.t < t1) pts.push({ x: s.x, z: s.z });
        }
        const pEnd = samplePointAt(torchSamples, t1);
        if (pEnd) pts.push(pEnd);
        slices[i] = pts;
      }
    }

    // Retain the final point as the anchor if the stroke is still held down.
    torchSamples = [];
    strokeStartT = null;
    return slices;
  }

  function applyReplayEvent(event) {
    switch (event.type) {
      case 'roll':
        rollInternal(event.dirX ?? 0, event.dirZ ?? 0);
        break;
      case 'rerollAmbiguous':
        rerollAmbiguousInternal();
        break;
      case 'shake':
        shakeInternal();
        break;
      case 'flick':
        flickInternal(event.dieId, event.direction, event.hitPoint);
        break;
      case 'ignite':
        fireGrid.igniteWorld(event.x, event.z, event.radius ?? 0.8, event.strength ?? 1, event.addFuel ?? 0, event.innerRadius ?? 0);
        break;
      case 'skin':
        if (currentSkin !== event.skin) {
          currentSkin = event.skin;
          resetTableInternal();
          emitEnvironment();
        }
        break;
      case 'material':
        currentMat = event.material;
        rebuildDiceInternal();
        rollInternal();
        break;
      case 'pool':
        pool = clonePool(event.pool);
        rebuildDiceInternal();
        break;
      case 'addDie': {
        const next = addDieToPool(pool, event.dieType);
        if (totalDiceCount(next) !== totalDiceCount(pool)) {
          pool = next;
          rebuildDiceInternal();
        }
        break;
      }
      case 'removeDie': {
        const next = removeDieFromPool(pool, event.dieType);
        if (totalDiceCount(next) !== totalDiceCount(pool)) {
          pool = next;
          rebuildDiceInternal();
        }
        break;
      }
      case 'clearPool':
        pool = {};
        rebuildDiceInternal();
        tableStatusText = 'Pusta pula';
        callbacks.onPoolCleared?.();
        break;
      case 'preset': {
        const preset = applyPreset(event.presetName);
        if (preset) {
          if (event.presetName === 'sand-demo') {
            currentMat = 'sand-demo';
            sandOn = true;
            emitEnvironment();
          } else if (currentMat === 'sand-demo') {
            currentMat = 'mix';
          }
          pool = preset;
          rebuildDiceInternal();
          rollInternal();
        }
        break;
      }
      case 'modifier':
        modifier = event.value;
        callbacks.onModifierChange?.(modifier);
        break;
      case 'flamingRoll':
        flamingRoll = Boolean(event.active);
        break;
      case 'wind':
        windOn = Boolean(event.active);
        emitEnvironment();
        break;
      case 'rain':
        rainOn = Boolean(event.active);
        emitEnvironment();
        break;
      case 'sand':
        sandOn = Boolean(event.active);
        emitEnvironment();
        break;
      case 'ring':
        ringOn = Boolean(event.active);
        callbacks.onRingChange?.(ringOn, currentSkin !== 'stone');
        break;
      case 'resetTable':
        resetTableInternal();
        break;
      default:
        break;
    }
  }

  function stepOnce(frameTorchPoints = null) {
    if (isReplaying) {
      while (replayCursor < replayEvents.length && replayEvents[replayCursor].step === stepCount) {
        const event = replayEvents[replayCursor++];
        if (event.type !== 'torch') applyReplayEvent(event);
      }
    }

    const settled = arena.step();
    stepCount++;
    if (settled) finalizeRoll();

    let thermalRan = false;
    if (stepCount % THERMAL_STRIDE === 0) {
      thermalRan = true;
      const windX = windOn ? windGust(arena.time) : 0;

      if (isReplaying) {
        // Torch events recorded at stepCount were stamped right after stepCount++ on the thermal step.
        while (replayCursor < replayEvents.length && replayEvents[replayCursor].step === stepCount
          && replayEvents[replayCursor].type === 'torch') {
          const event = replayEvents[replayCursor++];
          applyTorchPoints(event.points);
        }
      } else {
        const points = frameTorchPoints ?? buildTorchSlices(1)[0] ?? [];
        if (points.length) {
          recordEvent({ type: 'torch', points });
          applyTorchPoints(points);
        }
      }

      if (ringOn) {
        if (fireGrid.surfaceHeight(0, 0) === null) {
          ringOn = false;
          callbacks.onRingChange?.(false, true);
        } else {
          sandGrid.expose(
            (x, z) => demoRingDistance(x, z) < 0.17,
            0.65,
            (x, z) => demoRingDistance(x, z) < 0.32
          );
          fireGrid.heatDemoRing();
        }
      }

      updateDiceHeat(THERMAL_STEP);
      latestFireStats = fireGrid.step(THERMAL_STEP, currentSkin, windX, rainOn, sandOn, sandGrid);
      fireCoverage = latestFireStats.burnPct;
      arena.syncDetachedIslands();
      sandGrid.step(THERMAL_STEP, rainOn, callbacks.onSandDrain);
      arena.checkSupport();

      callbacks.onFireStats?.({
        stats: latestFireStats,
        windX,
        volumeFraction: sandGrid.volumeFraction,
        islands,
        punches,
      });
    }

    return { settled, thermalRan };
  }

  function advance(dt) {
    accumulator = Math.min(MAX_FRAME_DT, accumulator + Math.max(0, dt));
    const plannedSteps = Math.min(
      MAX_STEPS_PER_FRAME,
      Math.floor((accumulator + 1e-9) / SIMULATION_STEP)
    );
    let plannedThermals = 0;
    for (let i = 1; i <= plannedSteps; i++) {
      if ((stepCount + i) % THERMAL_STRIDE === 0) plannedThermals++;
    }
    const torchSlices = isReplaying ? [] : buildTorchSlices(plannedThermals);
    let torchSliceIdx = 0;

    let steps = 0;
    let settled = false;
    let thermalRan = false;
    while (accumulator >= SIMULATION_STEP - 1e-9 && steps < MAX_STEPS_PER_FRAME) {
      accumulator = Math.max(0, accumulator - SIMULATION_STEP);
      const willBeThermal = (stepCount + 1) % THERMAL_STRIDE === 0;
      const slice = willBeThermal && !isReplaying ? (torchSlices[torchSliceIdx++] ?? []) : null;
      const res = stepOnce(slice);
      if (res.settled) settled = true;
      if (res.thermalRan) thermalRan = true;
      steps++;
    }
    return { steps, settled, thermalRan };
  }

  function pause() {
    paused = true;
    lastFrameTime = null;
  }

  function resume(nowMs = null) {
    paused = false;
    lastFrameTime = nowMs;
  }

  function advanceFrame(nowMs) {
    if (paused) return { steps: 0, dt: 0, settled: false, thermalRan: false };
    if (lastFrameTime === null) {
      lastFrameTime = nowMs;
      return { steps: 0, dt: 0, settled: false, thermalRan: false };
    }
    const dt = Math.min(MAX_FRAME_DT, Math.max(0, (nowMs - lastFrameTime) / 1000));
    lastFrameTime = nowMs;
    const result = advance(dt);
    return { ...result, dt };
  }

  function normalizeSampleTime(t) {
    if (typeof t === 'number' && Number.isFinite(t)) return t;
    if (strokeStartT === null) strokeStartT = torchSamples.length;
    else strokeStartT += 1;
    return strokeStartT;
  }

  // Initialize environment and initial pool (not recorded as events since they are initialState).
  fireGrid.reset(currentSkin);
  sandGrid.reset();
  arena.syncSlab(true);
  emitEnvironment();
  rebuildDiceInternal();

  return {
    fireGrid,
    sandGrid,
    arena,
    get stepCount() { return stepCount; },
    get time() { return arena.time; },
    get windX() { return windOn ? windGust(arena.time) : 0; },
    get rolling() { return arena.rolling; },
    get paused() { return paused; },
    get activeDice() { return activeDice; },
    get pool() { return clonePool(pool); },
    get skin() { return currentSkin; },
    get material() { return currentMat; },
    get modifier() { return modifier; },
    get flamingRoll() { return flamingRoll; },
    get windOn() { return windOn; },
    get rainOn() { return rainOn; },
    get sandOn() { return sandOn; },
    get ringOn() { return ringOn; },
    get fireCoverage() { return fireCoverage; },
    get latestFireStats() { return latestFireStats; },
    get lostDice() { return lostDice; },
    get postRollLost() { return postRollLost; },
    get pendingAmbiguous() { return pendingAmbiguous; },
    get tableStatusText() { return tableStatusText; },
    get islands() { return islands; },
    get punches() { return punches; },
    get history() { return [...history]; },
    get telemetry() { return getTelemetry(); },
    get seed() { return masterSeed; },

    stepOnce,
    advance,
    advanceFrame,
    pause,
    resume,

    roll(dirX = 0, dirZ = 0) {
      if (!activeDice.length) return false;
      recordEvent({ type: 'roll', dirX, dirZ });
      return rollInternal(dirX, dirZ);
    },
    rerollAmbiguous() {
      if (!pendingAmbiguous) return false;
      recordEvent({ type: 'rerollAmbiguous' });
      return rerollAmbiguousInternal();
    },
    shake() {
      if (activeDice.length === lostDice) return false;
      recordEvent({ type: 'shake' });
      return shakeInternal();
    },
    flickDie(dieIdOrBody, direction, hitPoint) {
      const die = typeof dieIdOrBody === 'number'
        ? activeDice.find(item => item.id === dieIdOrBody)
        : dieByBody.get(dieIdOrBody);
      if (!die || arena.isLost(die.body)) return false;
      recordEvent({
        type: 'flick',
        dieId: die.id,
        direction: { x: direction.x, y: direction.y ?? 0, z: direction.z },
        hitPoint: hitPoint ? { x: hitPoint.x, y: hitPoint.y ?? 0, z: hitPoint.z } : null,
      });
      return flickInternal(die.id, direction, hitPoint);
    },
    ignite(x, z, radius = 0.8, strength = 1, addFuel = 0, innerRadius = 0) {
      recordEvent({ type: 'ignite', x, z, radius, strength, addFuel, innerRadius });
      fireGrid.igniteWorld(x, z, radius, strength, addFuel, innerRadius);
    },
    setSkin(skin) {
      if (currentSkin === skin) return false;
      recordEvent({ type: 'skin', skin });
      currentSkin = skin;
      resetTableInternal();
      emitEnvironment();
      return true;
    },
    setMaterial(material) {
      recordEvent({ type: 'material', material });
      currentMat = material;
      rebuildDiceInternal();
      rollInternal();
    },
    setPool(nextPool) {
      const cleaned = clonePool(nextPool);
      recordEvent({ type: 'pool', pool: cleaned });
      pool = cleaned;
      rebuildDiceInternal();
    },
    addDie(type) {
      const next = addDieToPool(pool, type);
      if (totalDiceCount(next) === totalDiceCount(pool)) return false;
      recordEvent({ type: 'addDie', dieType: type });
      pool = next;
      rebuildDiceInternal();
      return true;
    },
    removeDie(type) {
      const next = removeDieFromPool(pool, type);
      if (totalDiceCount(next) === totalDiceCount(pool)) return false;
      recordEvent({ type: 'removeDie', dieType: type });
      pool = next;
      rebuildDiceInternal();
      return true;
    },
    clearPool() {
      recordEvent({ type: 'clearPool' });
      pool = {};
      pendingAmbiguous = null;
      rebuildDiceInternal();
      tableStatusText = 'Pusta pula';
      callbacks.onPoolCleared?.();
    },
    selectPreset(presetName) {
      const preset = applyPreset(presetName);
      if (!preset) return false;
      recordEvent({ type: 'preset', presetName });
      if (presetName === 'sand-demo') {
        currentMat = 'sand-demo';
        sandOn = true;
        emitEnvironment();
      } else if (currentMat === 'sand-demo') {
        currentMat = 'mix';
      }
      pool = preset;
      rebuildDiceInternal();
      rollInternal();
      return true;
    },
    setModifier(value) {
      recordEvent({ type: 'modifier', value });
      modifier = value;
      callbacks.onModifierChange?.(modifier);
    },
    changeModifier(delta) {
      const value = modifier + delta;
      recordEvent({ type: 'modifier', value });
      modifier = value;
      callbacks.onModifierChange?.(modifier);
      return modifier;
    },
    setFlamingRoll(active) {
      recordEvent({ type: 'flamingRoll', active: Boolean(active) });
      flamingRoll = Boolean(active);
      return flamingRoll;
    },
    setWind(active) {
      recordEvent({ type: 'wind', active: Boolean(active) });
      windOn = Boolean(active);
      emitEnvironment();
      return windOn;
    },
    setRain(active) {
      recordEvent({ type: 'rain', active: Boolean(active) });
      rainOn = Boolean(active);
      emitEnvironment();
      return rainOn;
    },
    setSand(active) {
      recordEvent({ type: 'sand', active: Boolean(active) });
      sandOn = Boolean(active);
      emitEnvironment();
      return sandOn;
    },
    setRing(active) {
      recordEvent({ type: 'ring', active: Boolean(active) });
      ringOn = Boolean(active);
      callbacks.onRingChange?.(ringOn, currentSkin !== 'stone');
      return ringOn;
    },
    resetTable() {
      recordEvent({ type: 'resetTable' });
      resetTableInternal();
    },

    beginTorchStroke(point, t) {
      torchActive = true;
      lastTorchPoint = { x: point.x, z: point.z };
      torchSamples.push({ x: point.x, z: point.z, t: normalizeSampleTime(t) });
    },
    moveTorchStroke(point, t) {
      if (!torchActive) return;
      lastTorchPoint = { x: point.x, z: point.z };
      torchSamples.push({ x: point.x, z: point.z, t: normalizeSampleTime(t) });
    },
    endTorchStroke(point, t) {
      if (point && torchActive) {
        lastTorchPoint = { x: point.x, z: point.z };
        torchSamples.push({ x: point.x, z: point.z, t: normalizeSampleTime(t) });
      }
      torchActive = false;
      lastTorchPoint = null;
    },
    cancelTorchStroke() {
      torchActive = false;
      lastTorchPoint = null;
      torchSamples = [];
      strokeStartT = null;
    },

    getRecording() {
      return {
        version: SIMULATION_PARAMS_VERSION,
        seed: masterSeed,
        stepRate: 60,
        thermalStride: THERMAL_STRIDE,
        initialState: cloneInitialState(initialState),
        events: recordedEvents.map(cloneEvent),
      };
    },
    getEventTrace() {
      return eventTrace.map(cloneEvent);
    },
    getSnapshot() {
      let holeCount = 0;
      let hotCells = 0;
      for (let i = 0; i < fireGrid.surface.length; i++) {
        if (fireGrid.surface[i] === 0) holeCount++;
        if (fireGrid.temp[i] > 0.1) hotCells++;
      }
      return {
        stepCount,
        time: arena.time,
        skin: currentSkin,
        material: currentMat,
        lostDice,
        postRollLost,
        ambiguousDieIds: pendingAmbiguous?.dieIds ? [...pendingAmbiguous.dieIds] : [],
        islands,
        punches,
        holeCount,
        hotCells,
        fireStats: { ...latestFireStats },
        sandVolume: sandGrid.volumeFraction,
        tableStatusText,
        history: history.map(cloneEvent),
        eventTrace: eventTrace.map(cloneEvent),
        dice: activeDice.map(die => {
          const pos = die.body.translation();
          const rot = die.body.rotation();
          const lost = arena.isLost(die.body);
          return {
            id: die.id,
            type: die.type,
            matKey: die.matKey,
            lost,
            sleeping: die.body.isSleeping(),
            heat: die.heat,
            onFire: die.onFire,
            position: { x: pos.x, y: pos.y, z: pos.z },
            rotation: { x: rot.x, y: rot.y, z: rot.z, w: rot.w },
            bottomY: lost ? null : arena.dieBottomY(die.body),
            face: lost ? null : readDie(die.type, die.tpl, rot).num,
          };
        }),
      };
    },
    dispose() {
      arena.dispose();
    },
  };
}
