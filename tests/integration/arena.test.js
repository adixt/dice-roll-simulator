import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Body } from 'cannon-es';
import { createArena, MAT_KEYS, TABLE_D, TABLE_W, windGust } from '../../src/arena.js';
import { createAllTemplates, readDie } from '../../src/dice.js';
import { FireGrid } from '../../src/fire-grid.js';
import { summarizeRoll } from '../../src/roll-result.js';

const STEP = 1 / 60;

function seededRandom(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function createTable(seed = 1) {
  const random = seededRandom(seed);
  const grid = new FireGrid(64, TABLE_W, TABLE_D, random);
  const arena = createArena(grid);
  return { grid, arena, random, templates: createAllTemplates() };
}

test('changing weather updates live Cannon contacts and restores the baseline', () => {
  const { arena, templates } = createTable();
  const die = arena.addDie(templates.K6.shape, 'acrylic');
  arena.setEnvironment('oak');
  const contact = arena.floorContact(die);
  const { friction, restitution } = contact;

  arena.setEnvironment('oak', { rain: true, sand: true, wind: true });
  assert.equal(arena.floorContact(die), contact);
  assert.equal(contact.friction, (friction + 0.35) * 0.45);
  assert.equal(contact.restitution, restitution * 0.15 * 0.85);
  arena.setEnvironment('oak');
  assert.equal(contact.friction, friction);
  assert.equal(contact.restitution, restitution);
});

test('wind accelerates lighter dice more strongly and local fire lifts nearby dice', () => {
  const { grid, arena, templates } = createTable();
  const light = arena.addDie(templates.K6.shape, 'acrylic');
  const heavy = arena.addDie(templates.K6.shape, 'metal');
  light.position.set(-3, 2, 0);
  heavy.position.set(3, 2, 0);
  arena.setEnvironment('oak', { wind: true });
  arena.beginRoll();
  arena.advance(STEP);
  assert.ok(light.velocity.x > heavy.velocity.x && heavy.velocity.x > 0);

  grid.igniteWorld(-3, 0, 1.3, 1);
  for (let step = 0; step < 8; step++) grid.step(0.05, 'oak', 0, false, false);
  const control = arena.addDie(templates.K6.shape, 'acrylic');
  control.position.set(0, 2, 0);
  light.velocity.setZero();
  arena.setEnvironment('oak');
  arena.advance(STEP);
  assert.ok(light.velocity.y > control.velocity.y);
});

const pools = {
  default: ['K6', 'K8', 'K12', 'K20'],
  full: ['K4', 'K4', 'K6', 'K6', 'K8', 'K8', 'K10', 'K10', 'K12', 'K12', 'K20', 'K20'],
};
const scenarios = [
  { name: 'ordinary roll', types: pools.default, skin: 'felt' },
  { name: 'wind and convection', types: pools.full, skin: 'oak', wind: true, fire: true },
  { name: 'wind, rain and sand together', types: pools.full, skin: 'ice', wind: true, rain: true, sand: true, fire: true },
];

for (const { name, types, skin, wind = false, rain = false, sand = false, fire = false } of scenarios) {
  test(`real dice settle and produce a valid score with ${name}`, () => {
    for (const seed of [1, 3, 5, 8, 12]) {
      const { grid, arena, random, templates } = createTable(seed);
      const dice = types.map((type, index) => {
        const template = templates[type];
        return { type, template, body: arena.addDie(template.shape, MAT_KEYS[index % MAT_KEYS.length]) };
      });
      grid.reset(skin);
      if (fire) grid.igniteWorld(0, -1.5, 2.5, 1);
      arena.setEnvironment(skin, { wind, rain, sand });
      arena.beginRoll();
      arena.launchDice(0, 0, random);

      let settled = false;
      for (let frame = 0; frame < 20 * 60 && !settled; frame++) {
        if (frame % 3 === 0) grid.step(0.05, skin, wind ? windGust(arena.time) : 0, rain, sand);
        settled = arena.advance(STEP);
      }
      assert.equal(settled, true, `roll did not settle with seed ${seed}`);
      assert.equal(arena.rolling, false);
      assert.equal(arena.advance(STEP), false, 'a completed roll should emit only one result');

      const faces = dice.map(({ type, template, body }) => {
        assert.equal(body.sleepState, Body.SLEEPING);
        const value = readDie(type, template, body.quaternion);
        assert.ok(value.num >= (type === 'K10' ? 0 : 1) && value.num <= Number(type.slice(1)) - (type === 'K10' ? 1 : 0));
        return { type, ...value };
      });
      const roll = summarizeRoll(faces, -2);
      assert.equal(roll.entry.total, faces.reduce((sum, { num }) => sum + num, -2));
      assert.equal(roll.entry.detail.split(', ').length, dice.length);
    }
  });
}

test('clearing a live pool cancels its roll before the next pool starts', () => {
  const { arena, templates, random } = createTable();
  arena.setEnvironment('oak');
  const removed = arena.addDie(templates.K20.shape, 'metal');
  arena.beginRoll();
  arena.launchDice(0, 0, random);
  arena.advance(STEP);
  arena.cancelRoll();
  arena.removeDie(removed);
  assert.equal(removed.world, null);
  assert.equal(arena.advance(STEP), false);

  const replacement = arena.addDie(templates.K6.shape, 'acrylic');
  arena.beginRoll();
  arena.launchDice(0, 0, random);
  let settled = false;
  for (let frame = 0; frame < 20 * 60 && !settled; frame++) settled = arena.advance(STEP);
  assert.equal(settled, true);
  assert.equal(replacement.sleepState, Body.SLEEPING);
});

test('shakeDice wakes settled dice and re-settles to valid readings', () => {
  const { arena, templates, random } = createTable(7);
  arena.setEnvironment('oak');
  const k6 = arena.addDie(templates.K6.shape, 'acrylic');
  const k12 = arena.addDie(templates.K12.shape, 'rubber');
  arena.beginRoll();
  arena.launchDice(0, 0, random);
  for (let frame = 0; frame < 15 * 60; frame++) {
    if (arena.advance(STEP)) break;
  }
  assert.equal(k6.sleepState, Body.SLEEPING);
  assert.equal(k12.sleepState, Body.SLEEPING);

  arena.beginRoll();
  arena.shakeDice(random);
  assert.equal(k6.sleepState, Body.AWAKE);
  assert.ok(k6.velocity.length() > 1);
  assert.ok(k12.velocity.length() > 1);

  let settled = false;
  for (let frame = 0; frame < 20 * 60 && !settled; frame++) settled = arena.advance(STEP);
  assert.equal(settled, true);
  const k6Val = readDie('K6', templates.K6, k6.quaternion).num;
  const k12Val = readDie('K12', templates.K12, k12.quaternion).num;
  assert.ok(k6Val >= 1 && k6Val <= 6);
  assert.ok(k12Val >= 1 && k12Val <= 12);
});

test('flickDie accelerates the targeted die and walls contain forceful launches', () => {
  const { arena, templates, random } = createTable(11);
  arena.setEnvironment('ice');
  const die = arena.addDie(templates.K20.shape, 'rubber');
  die.position.set(0, 1, 0);
  die.sleep();

  arena.beginRoll();
  arena.flickDie(die, { x: 1, z: 0 });
  assert.equal(die.sleepState, Body.AWAKE);
  assert.ok(die.velocity.x > 5 && die.velocity.y > 2);

  arena.launchDice(45, -45, random);
  let settled = false;
  for (let frame = 0; frame < 20 * 60 && !settled; frame++) {
    settled = arena.advance(STEP);
    assert.ok(Math.abs(die.position.x) <= TABLE_W / 2 + 1);
    assert.ok(Math.abs(die.position.z) <= TABLE_D / 2 + 1);
    assert.ok(die.position.y >= -0.5 && die.position.y <= 11);
  }
  assert.equal(settled, true);
  const val = readDie('K20', templates.K20, die.quaternion).num;
  assert.ok(val >= 1 && val <= 20);
});

test('slow-frame stepping (dt = 0.2s) settles reliably to valid faces', () => {
  const { grid, arena, templates, random } = createTable(4);
  const dice = ['K6', 'K8', 'K12', 'K20'].map((type, index) => ({
    type,
    template: templates[type],
    body: arena.addDie(templates[type].shape, MAT_KEYS[index]),
  }));
  grid.reset('oak');
  grid.igniteWorld(0, 0, 1.3, 1);
  arena.setEnvironment('oak');
  arena.beginRoll();
  arena.launchDice(0, 0, random);

  let settled = false;
  for (let frame = 0; frame < 100 && !settled; frame++) {
    grid.step(0.05, 'oak', 0, false, false);
    settled = arena.advance(0.2);
  }
  assert.equal(settled, true);
  for (const { type, template, body } of dice) {
    const val = readDie(type, template, body.quaternion).num;
    assert.ok(val >= 1 && val <= Number(type.slice(1)));
  }
});
