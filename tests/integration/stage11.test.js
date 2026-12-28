import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Quaternion, Vector3 } from 'three';
import { initArenaPhysics, TABLE_W } from '../../src/arena.js';
import { createAllTemplates, readDie } from '../../src/dice.js';
import { createSimulation } from '../../src/simulation.js';

await initArenaPhysics();
const templates = createAllTemplates();
const UP = new Vector3(0, 1, 0);

function flatQuaternion(type, template, index = 0) {
  const dir = type === 'K4'
    ? template.verts[index].clone().normalize()
    : template.faceNormals[index].n;
  return new Quaternion().setFromUnitVectors(dir, UP);
}

function tiltQuaternion(baseQuat, angleDeg, axis = new Vector3(1, 0, 0)) {
  return new Quaternion().setFromAxisAngle(axis, (angleDeg * Math.PI) / 180).multiply(baseQuat);
}

function settleRoll(sim, maxSteps = 1000) {
  for (let i = 0; i < maxSteps && sim.rolling; i++) sim.stepOnce();
  assert.equal(sim.rolling, false, 'roll did not settle');
}

function poseHeld(body, position, rotation) {
  body.setGravityScale(0, true);
  body.setTranslation(position, true);
  body.setRotation({ x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w }, true);
  body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  body.setAngvel({ x: 0, y: 0, z: 0 }, true);
}

function releaseGravity(sim) {
  for (const die of sim.activeDice) die.body.setGravityScale(1, false);
}

test('K4 cocked detection flags only the tilted die and selective reroll preserves modifier and replaces history entry', t => {
  const sim = createSimulation({
    seed: 12,
    templates,
    initialState: { skin: 'oak', material: 'acrylic', pool: { K4: 1, K6: 1 }, modifier: 3 },
  });
  t.after(() => sim.dispose());

  const k4 = sim.activeDice.find(d => d.type === 'K4');
  const k6 = sim.activeDice.find(d => d.type === 'K6');
  const k6FlatRot = flatQuaternion('K6', k6.tpl, 2); // face 1 up
  const k4CockedRot = tiltQuaternion(flatQuaternion('K4', k4.tpl, 0), 40);

  sim.arena.beginRoll();
  poseHeld(k4.body, { x: -2, y: 0.6, z: 0 }, k4CockedRot);
  poseHeld(k6.body, { x: 2, y: 0.51, z: 0 }, k6FlatRot);
  settleRoll(sim, 40);
  assert.ok(sim.pendingAmbiguous);
  assert.deepEqual(sim.pendingAmbiguous.dieIds, [k4.id]);
  assert.equal(sim.history.length, 1);
  assert.ok(sim.tableStatusText.includes('przechylona (K4)'));

  const k6PosBefore = k6.body.translation();
  const k6RotBefore = k6.body.rotation();
  const k6FaceBefore = readDie('K6', k6.tpl, k6RotBefore).num;

  // Change live modifier before rerolling; the preserved +3 modifier must apply.
  releaseGravity(sim);
  sim.setModifier(-5);
  assert.equal(sim.rerollAmbiguous(), true);
  settleRoll(sim);

  // K6 must remain untouched.
  const k6PosAfter = k6.body.translation();
  assert.ok(Math.hypot(k6PosAfter.x - k6PosBefore.x, k6PosAfter.z - k6PosBefore.z) < 0.05);
  assert.equal(readDie('K6', k6.tpl, k6.body.rotation()).num, k6FaceBefore);

  // Tentative history entry was replaced (not duplicated) and used preserved +3 modifier.
  assert.equal(sim.history.length, 1);
  assert.ok(sim.history[0].notation.endsWith('+3'));
  const k4Final = readDie('K4', k4.tpl, k4.body.rotation()).num;
  assert.equal(sim.history[0].total, k4Final + k6FaceBefore + 3);
});

test('K100 selective reroll rerolls only the cocked die and preserves modifier', t => {
  const sim = createSimulation({
    seed: 19,
    templates,
    initialState: { skin: 'oak', material: 'acrylic', pool: { K10: 1, 'K%': 1 }, modifier: 2 },
  });
  t.after(() => sim.dispose());

  const k10 = sim.activeDice.find(d => d.type === 'K10');
  const kPct = sim.activeDice.find(d => d.type === 'K%');
  const k10Flat = flatQuaternion('K10', k10.tpl, 3);
  const kPctCocked = tiltQuaternion(flatQuaternion('K%', kPct.tpl, 2), 42);

  sim.arena.beginRoll();
  poseHeld(k10.body, { x: -4.2, y: 0.60, z: -2.5 }, k10Flat);
  poseHeld(kPct.body, { x: 4.0, y: 0.8, z: 2.5 }, kPctCocked);
  settleRoll(sim, 40);
  assert.ok(sim.pendingAmbiguous);
  assert.deepEqual(sim.pendingAmbiguous.dieIds, [kPct.id]);
  assert.equal(sim.history.length, 1);

  const k10PosBefore = k10.body.translation();
  releaseGravity(sim);
  sim.setModifier(0);
  assert.equal(sim.rerollAmbiguous(), true);
  assert.equal(k10.body.isSleeping(), true);
  assert.equal(kPct.body.isSleeping(), false);
  settleRoll(sim);

  const k10PosAfter = k10.body.translation();
  assert.ok(Math.hypot(k10PosAfter.x - k10PosBefore.x, k10PosAfter.z - k10PosBefore.z) < 0.05);
  assert.equal(sim.history.length, 1);
  assert.ok(sim.history[0].notation.endsWith('+2'));
  const k10Num = readDie('K10', k10.tpl, k10.body.rotation()).num;
  const kPctNum = readDie('K%', kPct.tpl, kPct.body.rotation()).num;
  const base = (k10Num + kPctNum) || 100;
  assert.equal(sim.history[0].total, base + 2);
});

test('die leaning against a rail is flagged cocked and selective reroll relaunches it inward', t => {
  const sim = createSimulation({
    seed: 25,
    templates,
    initialState: { skin: 'oak', material: 'acrylic', pool: { K6: 1, K8: 1 }, modifier: 4 },
  });
  t.after(() => sim.dispose());

  const k6 = sim.activeDice.find(d => d.type === 'K6');
  const k8 = sim.activeDice.find(d => d.type === 'K8');
  const k6Leaning = tiltQuaternion(flatQuaternion('K6', k6.tpl, 2), 28);
  const k8Flat = flatQuaternion('K8', k8.tpl, 0);

  sim.arena.beginRoll();
  poseHeld(k6.body, { x: TABLE_W / 2 - 0.55, y: 0.65, z: 0 }, k6Leaning);
  poseHeld(k8.body, { x: -2.2, y: 0.6, z: 0 }, k8Flat);
  settleRoll(sim, 40);
  assert.ok(sim.pendingAmbiguous);
  assert.deepEqual(sim.pendingAmbiguous.dieIds, [k6.id]);
  assert.equal(sim.pendingAmbiguous.dice[0].support.nearRail, true);

  releaseGravity(sim);
  sim.setModifier(-3);
  assert.equal(sim.rerollAmbiguous(), true);
  settleRoll(sim);

  assert.ok(k6.body.translation().x < TABLE_W / 2 - 0.8);
  assert.equal(sim.history.length, 1);
  assert.ok(sim.history[0].notation.endsWith('+4'));
});

test('losing the last surviving die during selective reroll records abyss total cleanly', t => {
  const sim = createSimulation({
    seed: 31,
    templates,
    initialState: { skin: 'ice', material: 'acrylic', pool: { K6: 1 }, modifier: 2 },
  });
  t.after(() => sim.dispose());

  const k6 = sim.activeDice[0];
  const cockedRot = tiltQuaternion(flatQuaternion('K6', k6.tpl, 2), 35);
  sim.arena.beginRoll();
  poseHeld(k6.body, { x: 0, y: 0.65, z: 0 }, cockedRot);
  settleRoll(sim, 40);
  assert.ok(sim.pendingAmbiguous);

  // Clear the entire floor so the selectively rerolled die drops straight into the abyss.
  for (let i = 0; i < sim.fireGrid.surface.length; i++) {
    if (!sim.fireGrid.anchors[i]) sim.fireGrid.clearCell(i);
  }
  sim.fireGrid.surfaceVersion++;
  sim.arena.syncSlab(true);

  releaseGravity(sim);
  assert.equal(sim.rerollAmbiguous(), true);
  settleRoll(sim, 600);

  assert.equal(sim.lostDice, 1);
  assert.equal(sim.pendingAmbiguous, null);
  assert.equal(sim.history.length, 1);
  assert.equal(sim.history[0].total, '—');
  assert.ok(sim.tableStatusText.includes('PRZEPAŚĆ'));
});

test('cancelTorchStroke discards buffered samples without igniting fire or exposing sand', t => {
  const sim = createSimulation({
    seed: 44,
    templates,
    initialState: { skin: 'oak', material: 'acrylic', pool: { K6: 1 }, sandOn: true },
  });
  t.after(() => sim.dispose());

  const beforeSand = Float64Array.from(sim.sandGrid.height);
  sim.beginTorchStroke({ x: -1, z: 0 }, 0);
  sim.moveTorchStroke({ x: 1, z: 0 }, 20);
  sim.cancelTorchStroke();
  sim.advance(0.1);

  assert.equal(sim.getSnapshot().hotCells, 0);
  assert.deepEqual(sim.sandGrid.height, beforeSand);
});
