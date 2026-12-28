import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArena, initArenaPhysics, MAT_KEYS, PHYSICS_STEP, TABLE_D, TABLE_W } from '../../src/arena.js';
import { SKIN_KEYS } from '../../src/config.js';
import { createAllTemplates } from '../../src/dice.js';
import { FireGrid } from '../../src/fire-grid.js';
import { SandGrid } from '../../src/sand-grid.js';
import { createSimulation, SIMULATION_STEP } from '../../src/simulation.js';
import { getSlabGeometryState } from '../../src/slab-geometry.js';

await initArenaPhysics();
const templates = createAllTemplates();

function runAtFps(sim, fps, totalSteps) {
  const dt = 1 / fps;
  let guard = 0;
  while (sim.stepCount < totalSteps && guard < totalSteps * 5) {
    guard++;
    sim.advance(dt);
  }
  assert.equal(sim.stepCount, totalSteps, `expected ${totalSteps} steps at ${fps} fps, got ${sim.stepCount}`);
}

test('flaming acrylic K6 on oak yields identical state at 5, 30, 60, and 120 fps', t => {
  const baseline = (() => {
    const sim = createSimulation({
      seed: 101,
      templates,
      initialState: { skin: 'oak', material: 'acrylic', pool: { K6: 1 }, flamingRoll: true },
    });
    t.after(() => sim.dispose());
    sim.roll(0, -8);
    runAtFps(sim, 60, 60);
    return sim.getSnapshot();
  })();

  assert.ok(baseline.hotCells > 0);
  for (const fps of [5, 30, 120]) {
    const sim = createSimulation({
      seed: 101,
      templates,
      initialState: { skin: 'oak', material: 'acrylic', pool: { K6: 1 }, flamingRoll: true },
    });
    t.after(() => sim.dispose());
    sim.roll(0, -8);
    runAtFps(sim, fps, 60);
    const snap = sim.getSnapshot();
    assert.equal(snap.hotCells, baseline.hotCells, `hotCells mismatch at ${fps} fps`);
    assert.equal(snap.holeCount, baseline.holeCount);
    assert.deepEqual(snap.dice[0].face, baseline.dice[0].face);
    assert.deepEqual(snap.dice[0].position, baseline.dice[0].position);
    assert.deepEqual(snap.eventTrace, baseline.eventTrace);
  }
});

test('recorded input replay matches identically across 5, 30, 60, and 120 fps', t => {
  const recorder = createSimulation({
    seed: 2026,
    templates,
    initialState: {
      skin: 'felt',
      material: 'mix',
      pool: { K6: 1, K12: 1, K20: 1 },
      windOn: true,
      sandOn: true,
      flamingRoll: true,
    },
  });
  t.after(() => recorder.dispose());
  recorder.roll(0, -7);
  recorder.beginTorchStroke({ x: -1.5, z: -0.5 }, 0);
  recorder.moveTorchStroke({ x: 0.0, z: -0.5 }, 25);
  recorder.moveTorchStroke({ x: 1.5, z: -0.5 }, 50);
  recorder.endTorchStroke({ x: 1.5, z: -0.5 }, 50);
  for (let i = 0; i < 6; i++) recorder.stepOnce();
  recorder.beginTorchStroke({ x: 0, z: 0 }, 100);
  for (let i = 0; i < 120; i++) recorder.stepOnce();
  recorder.endTorchStroke({ x: 0, z: 0 }, 2100);
  for (let i = 0; i < 402; i++) recorder.stepOnce();

  const recording = recorder.getRecording();
  const totalSteps = recorder.stepCount;
  const expected = recorder.getSnapshot();
  assert.ok(recording.events.length >= 2);
  assert.ok(expected.holeCount > 0 || expected.fireStats.charPct > 0);
  assert.ok(expected.history.length >= 1);

  for (const fps of [5, 30, 60, 120]) {
    const player = createSimulation({ templates, replay: recording });
    t.after(() => player.dispose());
    runAtFps(player, fps, totalSteps);
    const actual = player.getSnapshot();
    assert.deepEqual(actual.history, expected.history, `history mismatch at ${fps} fps`);
    assert.equal(actual.holeCount, expected.holeCount, `holeCount mismatch at ${fps} fps`);
    assert.equal(actual.hotCells, expected.hotCells, `hotCells mismatch at ${fps} fps`);
    assert.equal(actual.sandVolume, expected.sandVolume, `sandVolume mismatch at ${fps} fps`);
    assert.equal(actual.islands, expected.islands, `islands mismatch at ${fps} fps`);
    assert.equal(actual.punches, expected.punches, `punches mismatch at ${fps} fps`);
    assert.equal(actual.lostDice, expected.lostDice, `lostDice mismatch at ${fps} fps`);
    assert.deepEqual(actual.fireStats, expected.fireStats, `fireStats mismatch at ${fps} fps`);
    assert.deepEqual(actual.eventTrace, expected.eventTrace, `eventTrace mismatch at ${fps} fps`);
  }
});

test('pause and resume prevent hidden-tab catch-up bursts', t => {
  const sim = createSimulation({
    seed: 77,
    templates,
    initialState: { skin: 'oak', material: 'acrylic', pool: { K6: 1 } },
  });
  t.after(() => sim.dispose());
  sim.roll();
  sim.advanceFrame(1000);
  const frame1 = sim.advanceFrame(1050);
  assert.equal(frame1.steps, 3);
  const stepsBeforePause = sim.stepCount;

  sim.pause();
  const pausedFrame = sim.advanceFrame(11050);
  assert.equal(pausedFrame.steps, 0);
  assert.equal(sim.stepCount, stepsBeforePause);

  sim.resume(11050);
  const afterResume = sim.advanceFrame(11050 + 50);
  assert.equal(afterResume.steps, 3);
  assert.equal(sim.stepCount, stepsBeforePause + 3);
});

test('torch stroke interpolation produces consistent exposure and preserves fast completed strokes', t => {
  const runStroke = (moves) => {
    const sim = createSimulation({
      seed: 9,
      templates,
      initialState: { skin: 'oak', material: 'acrylic', pool: {}, sandOn: true },
    });
    t.after(() => sim.dispose());
    sim.beginTorchStroke({ x: -2, z: 0 }, 0);
    for (let i = 1; i <= moves; i++) {
      const u = i / moves;
      sim.moveTorchStroke({ x: -2 + 4 * u, z: 0 }, 50 * u);
    }
    sim.endTorchStroke({ x: 2, z: 0 }, 50);
    sim.advance(0.05);
    let exposedCells = 0;
    for (let i = 0; i < sim.sandGrid.height.length; i++) {
      if (sim.sandGrid.height[i] < sim.sandGrid.initialDepth[i] - 1e-6) exposedCells++;
    }
    return { exposedCells, hotCells: sim.getSnapshot().hotCells };
  };

  const oneMove = runStroke(1);
  const tenMoves = runStroke(10);
  assert.ok(oneMove.exposedCells > 0);
  assert.ok(oneMove.hotCells > 0);
  assert.equal(oneMove.exposedCells, tenMoves.exposedCells);
  assert.equal(oneMove.hotCells, tenMoves.hotCells);
});

test('sleeping K6 dropped onto sand falls to gap < 0.01 within 2s after sand is disabled', t => {
  const grid = new FireGrid(64, TABLE_W, TABLE_D, () => 0.5);
  const sandGrid = new SandGrid(grid);
  const arena = createArena(grid, { sandGrid });
  t.after(() => arena.dispose());
  arena.setEnvironment('oak', { sand: true });
  const body = arena.addDie(templates.K6.hull, 'acrylic');
  body.setTranslation({ x: -2, y: 1.5, z: 0.12 }, true);
  body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
  body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  body.setAngvel({ x: 0, y: 0, z: 0 }, true);

  for (let i = 0; i < 6 * 60 && !body.isSleeping(); i++) {
    arena.step();
    if ((i + 1) % 3 === 0) sandGrid.step(0.05, false);
  }
  assert.equal(body.isSleeping(), true);
  const gapBefore = arena.dieBottomY(body) - grid.surfaceHeight(-2, 0.12);
  assert.ok(gapBefore > 0.1, `expected die to rest on sand above slab, gap=${gapBefore}`);

  arena.setEnvironment('oak', { sand: false });
  assert.equal(body.isSleeping(), false);
  for (let i = 0; i < 2 * 60; i++) {
    arena.step();
  }
  const gapAfter = arena.dieBottomY(body) - grid.surfaceHeight(-2, 0.12);
  assert.ok(Math.abs(gapAfter) < 0.01, `expected gap < 0.01 after sand removal, got ${gapAfter}`);
});

test('sleeping die wakes when sand drains through an opening and reset restores full sand', t => {
  const grid = new FireGrid(64, TABLE_W, TABLE_D, () => 0.5);
  const sandGrid = new SandGrid(grid);
  const arena = createArena(grid, { sandGrid });
  t.after(() => arena.dispose());
  arena.setEnvironment('oak', { sand: true });
  const body = arena.addDie(templates.K6.hull, 'acrylic');
  body.setTranslation({ x: 0, y: 1.4, z: 0 }, true);
  body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);

  for (let i = 0; i < 5 * 60 && !body.isSleeping(); i++) {
    arena.step();
    if ((i + 1) % 3 === 0) sandGrid.step(0.05, false);
  }
  assert.equal(body.isSleeping(), true);
  const initialY = body.translation().y;

  // Open a small drain directly under the die and let sand drain out.
  const [cx, cz] = grid.worldToCell(0, 0);
  for (let dz = -1; dz <= 0; dz++) {
    for (let dx = -1; dx <= 0; dx++) {
      grid.clearCell((cz + dz) * grid.N + (cx + dx));
    }
  }
  grid.surfaceVersion++;
  sandGrid.syncGround();
  let drained = false;
  for (let i = 0; i < 120; i++) {
    arena.step();
    if ((i + 1) % 3 === 0) {
      sandGrid.step(0.05, false, () => { drained = true; });
    }
  }
  assert.equal(drained, true);
  assert.ok(body.translation().y < initialY - 0.05 || arena.isLost(body));

  // Reset during active drainage must restore volumeFraction === 1 and stop draining.
  grid.reset('oak');
  sandGrid.reset();
  arena.syncSlab(true);
  assert.equal(sandGrid.volumeFraction, 1);
  let drainedAfterReset = 0;
  for (let i = 0; i < 10; i++) {
    sandGrid.step(0.05, false, (_x, _y, _z, amount) => { drainedAfterReset += amount; });
  }
  assert.equal(drainedAfterReset, 0);
  assert.equal(sandGrid.volumeFraction, 1);
});

test('post-roll abyss drop keeps closed roll history untouched and updates tableStatusText', t => {
  const sim = createSimulation({
    seed: 55,
    templates,
    initialState: { skin: 'ice', material: 'acrylic', pool: { K6: 1 } },
  });
  t.after(() => sim.dispose());
  const die = sim.activeDice[0];
  die.body.setTranslation({ x: 0, y: 0.51, z: 0 }, true);
  die.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
  die.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  die.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  sim.arena.beginRoll();

  // Settle the roll cleanly on solid ice.
  for (let i = 0; i < 120 && sim.rolling; i++) sim.stepOnce();
  assert.equal(sim.rolling, false);
  const historyBefore = sim.history;
  const resultBefore = sim.tableStatusText;
  assert.equal(historyBefore.length, 1);

  // Melt a hole directly underneath the sleeping die after the roll closed.
  const [cx, cz] = sim.fireGrid.worldToCell(0, 0);
  for (let dz = -4; dz <= 4; dz++) {
    for (let dx = -4; dx <= 4; dx++) {
      sim.fireGrid.clearCell((cz + dz) * sim.fireGrid.N + (cx + dx));
    }
  }
  sim.fireGrid.surfaceVersion++;
  sim.arena.syncSlab(true);
  for (let i = 0; i < 90; i++) sim.stepOnce();

  assert.equal(sim.lostDice, 1);
  assert.equal(sim.postRollLost, 1);
  assert.deepEqual(sim.history, historyBefore);
  assert.equal(sim.tableStatusText, `${resultBefore} • po rzucie spadło: 1`);
  const types = sim.getEventTrace().map(e => e.type);
  assert.ok(types.includes('settled'));
  assert.ok(types.includes('lost'));
  assert.ok(types.includes('postRollDrop'));
});

test('detached island detection runs immediately without waiting for SLAB_REBUILD_INTERVAL', t => {
  const grid = new FireGrid(64, TABLE_W, TABLE_D, () => 0.5);
  grid.reset('felt');
  const detached = [];
  const arena = createArena(grid, {
    onDetach: (body, geometry) => detached.push({ body, geometry }),
  });
  t.after(() => arena.dispose());
  arena.setEnvironment('felt');
  // Trigger a slab build right at t=0 so we are well inside SLAB_REBUILD_INTERVAL (0.14s).
  arena.syncSlab(true);
  arena.step();

  // Cut a closed loop around (32, 32) on the grid, leaving an isolated island inside.
  for (let x = 28; x <= 36; x++) {
    grid.clearCell(28 * 64 + x);
    grid.clearCell(36 * 64 + x);
  }
  for (let z = 28; z <= 36; z++) {
    grid.clearCell(z * 64 + 28);
    grid.clearCell(z * 64 + 36);
  }
  grid.surfaceVersion++;
  grid.topologyDirty = true;

  // Next single 1/60 s step (~0.0167 s < 0.14 s) must detect and detach the island immediately!
  arena.step();
  assert.ok(detached.length >= 1);
  assert.equal(grid.surface[32 * 64 + 32], 0);
  assert.ok(arena.time < 0.14);
});

test('arena maintains colliders only for active materials and shares slab geometry', t => {
  const grid = new FireGrid(64, TABLE_W, TABLE_D, () => 0.5);
  const arena = createArena(grid);
  t.after(() => arena.dispose());
  assert.deepEqual(arena.getFloorColliderStats().materials, []);
  assert.equal(arena.getFloorColliderStats().colliderCount, 0);

  const a1 = arena.addDie(templates.K6.hull, 'acrylic');
  assert.deepEqual(arena.getFloorColliderStats().materials, ['acrylic']);
  assert.equal(arena.getFloorColliderStats().colliderCount, 1);

  const m1 = arena.addDie(templates.K20.hull, 'metal');
  assert.deepEqual(arena.getFloorColliderStats().materials.sort(), ['acrylic', 'metal']);
  assert.equal(arena.getFloorColliderStats().colliderCount, 2);

  const geomBefore = getSlabGeometryState(grid);
  arena.removeDie(a1);
  assert.deepEqual(arena.getFloorColliderStats().materials, ['metal']);
  assert.equal(arena.getFloorColliderStats().colliderCount, 1);
  assert.equal(getSlabGeometryState(grid), geomBefore);

  arena.removeDie(m1);
  assert.deepEqual(arena.getFloorColliderStats().materials, []);
  assert.equal(arena.getFloorColliderStats().colliderCount, 0);
});

test('chunked damaged slab supports all materials, skins, and weather combinations cleanly', t => {
  for (const skin of SKIN_KEYS) {
    for (const weather of [
      { rain: false, sand: false, wind: false },
      { rain: true, sand: true, wind: true },
    ]) {
      const grid = new FireGrid(64, TABLE_W, TABLE_D, () => 0.5);
      grid.reset(skin);
      // Create a gentle depression in the center so the slab is chunked (non-intact).
      for (let z = 30; z < 34; z++) {
        for (let x = 30; x < 34; x++) {
          grid.surface[z * 64 + x] = 10;
        }
      }
      grid.surfaceVersion++;

      const sandGrid = new SandGrid(grid);
      const arena = createArena(grid, { sandGrid });
      t.after(() => arena.dispose());
      arena.setEnvironment(skin, weather);

      const bodies = MAT_KEYS.map(matKey => arena.addDie(templates.K6.hull, matKey));
      assert.equal(arena.getFloorColliderStats().materials.length, MAT_KEYS.length);
      arena.beginRoll();
      arena.launchDice(0, 0, () => 0.5);

      let settled = false;
      for (let i = 0; i < 15 * 60 && !settled; i++) {
        settled = arena.advance(PHYSICS_STEP);
        if ((i + 1) % 3 === 0) {
          sandGrid.step(SIMULATION_STEP * 3, weather.rain);
          arena.checkSupport();
        }
      }
      assert.equal(settled, true, `failed to settle on ${skin} (rain=${weather.rain}, sand=${weather.sand})`);
      for (const body of bodies) {
        if (!arena.isLost(body)) assert.ok(body.isSleeping());
      }
    }
  }
});
