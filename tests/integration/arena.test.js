import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { createArena, initArenaPhysics, MAT_KEYS, TABLE_D, TABLE_W, windGust } from '../../src/arena.js';
import { createAllTemplates, readDie } from '../../src/dice.js';
import { FireGrid } from '../../src/fire-grid.js';
import { summarizeRoll } from '../../src/roll-result.js';
import { SandGrid } from '../../src/sand-grid.js';

await initArenaPhysics();

const STEP = 1 / 60;
const arenas = [];
afterEach(() => {
  for (const arena of arenas.splice(0)) arena.dispose();
});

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
  arenas.push(arena);
  return { grid, arena, random, templates: createAllTemplates() };
}

test('changing weather updates live Rapier contacts and restores the baseline', () => {
  const { arena, templates } = createTable();
  const die = arena.addDie(templates.K6.hull, 'acrylic');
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
  const light = arena.addDie(templates.K6.hull, 'acrylic');
  const heavy = arena.addDie(templates.K6.hull, 'metal');
  light.setTranslation({ x: -3, y: 2, z: 0 }, true);
  heavy.setTranslation({ x: 3, y: 2, z: 0 }, true);
  arena.setEnvironment('oak', { wind: true });
  arena.beginRoll();
  arena.advance(STEP);
  assert.ok(light.linvel().x > heavy.linvel().x && heavy.linvel().x > 0);

  grid.igniteWorld(-3, 0, 1.3, 1);
  for (let step = 0; step < 8; step++) grid.step(0.05, 'oak', 0, false, false);
  const control = arena.addDie(templates.K6.hull, 'acrylic');
  control.setTranslation({ x: 0, y: 2, z: 0 }, true);
  light.setLinvel({ x: 0, y: 0, z: 0 }, true);
  arena.setEnvironment('oak');
  arena.advance(STEP);
  assert.ok(light.linvel().y > control.linvel().y);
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
        return { type, template, body: arena.addDie(template.hull, MAT_KEYS[index % MAT_KEYS.length]) };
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
        assert.ok(body.isSleeping());
        const value = readDie(type, template, body.rotation());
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
  const removed = arena.addDie(templates.K20.hull, 'metal');
  arena.beginRoll();
  arena.launchDice(0, 0, random);
  arena.advance(STEP);
  arena.cancelRoll();
  arena.removeDie(removed);
  assert.equal(removed.isValid(), false);
  assert.equal(arena.advance(STEP), false);

  const replacement = arena.addDie(templates.K6.hull, 'acrylic');
  arena.beginRoll();
  arena.launchDice(0, 0, random);
  let settled = false;
  for (let frame = 0; frame < 20 * 60 && !settled; frame++) settled = arena.advance(STEP);
  assert.equal(settled, true);
  assert.ok(replacement.isSleeping());
});

test('shakeDice wakes settled dice and re-settles to valid readings', () => {
  const { arena, templates, random } = createTable(7);
  arena.setEnvironment('oak');
  const k6 = arena.addDie(templates.K6.hull, 'acrylic');
  const k12 = arena.addDie(templates.K12.hull, 'rubber');
  arena.beginRoll();
  arena.launchDice(0, 0, random);
  for (let frame = 0; frame < 15 * 60; frame++) {
    if (arena.advance(STEP)) break;
  }
  assert.ok(k6.isSleeping());
  assert.ok(k12.isSleeping());

  arena.beginRoll();
  arena.shakeDice(random);
  assert.equal(k6.isSleeping(), false);
  assert.ok(k6.linvel().y > 1);
  assert.ok(k12.linvel().y > 1);

  let settled = false;
  for (let frame = 0; frame < 20 * 60 && !settled; frame++) settled = arena.advance(STEP);
  assert.equal(settled, true);
  const k6Val = readDie('K6', templates.K6, k6.rotation()).num;
  const k12Val = readDie('K12', templates.K12, k12.rotation()).num;
  assert.ok(k6Val >= 1 && k6Val <= 6);
  assert.ok(k12Val >= 1 && k12Val <= 12);
});

test('flickDie accelerates the targeted die and walls contain forceful launches', () => {
  const { arena, templates, random } = createTable(11);
  arena.setEnvironment('ice');
  const die = arena.addDie(templates.K20.hull, 'rubber');
  die.setTranslation({ x: 0, y: 1, z: 0 }, true);
  die.sleep();

  arena.beginRoll();
  arena.flickDie(die, { x: 1, z: 0 });
  assert.equal(die.isSleeping(), false);
  assert.ok(die.linvel().x > 5 && die.linvel().y > 2);

  arena.launchDice(45, -45, random);
  let settled = false;
  for (let frame = 0; frame < 20 * 60 && !settled; frame++) {
    settled = arena.advance(STEP);
    assert.ok(Math.abs(die.translation().x) <= TABLE_W / 2 + 1);
    assert.ok(Math.abs(die.translation().z) <= TABLE_D / 2 + 1);
    assert.ok(die.translation().y >= -0.5 && die.translation().y <= 11);
  }
  assert.equal(settled, true);
  const val = readDie('K20', templates.K20, die.rotation()).num;
  assert.ok(val >= 1 && val <= 20);
});

test('slow-frame stepping (dt = 0.2s) settles reliably to valid faces', () => {
  const { grid, arena, templates, random } = createTable(4);
  const dice = ['K6', 'K8', 'K12', 'K20'].map((type, index) => ({
    type,
    template: templates[type],
    body: arena.addDie(templates[type].hull, MAT_KEYS[index]),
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
    const val = readDie(type, template, body.rotation()).num;
    assert.ok(val >= 1 && val <= Number(type.slice(1)));
  }
});

test('an ice opening wakes a sleeping die, drops it once and restores support on reset', () => {
  const grid = new FireGrid(64, TABLE_W, TABLE_D, () => 0.5);
  grid.reset('ice');
  const losses = [];
  const arena = createArena(grid, { onLost: body => losses.push(body) });
  arenas.push(arena);
  arena.setEnvironment('ice');
  const { K6 } = createAllTemplates();
  const overOpening = arena.addDie(K6.hull, 'acrylic');
  const onSolidSlab = arena.addDie(K6.hull, 'metal');
  overOpening.setTranslation({ x: 0, y: 0.51, z: 0 }, true);
  onSolidSlab.setTranslation({ x: 4, y: 0.51, z: 0 }, true);
  overOpening.sleep();
  onSolidSlab.sleep();

  let stats;
  for (let i = 0; i < 180; i++) {
    grid.igniteWorld(0, 0, 1.85, 1);
    stats = grid.step(0.05, 'ice', 0, false, false);
  }
  assert.ok(stats.holePct > 0);
  assert.equal(stats.burnPct, 0);
  assert.equal(overOpening.isSleeping(), true);
  // The pending geometry version must be applied even if the fire grid stops stepping.
  for (let i = 0; i < 60; i++) arena.advance(STEP);

  assert.equal(arena.isLost(overOpening), true);
  assert.equal(arena.isLost(onSolidSlab), false);
  assert.ok(onSolidSlab.translation().y > 0.45);
  assert.deepEqual(losses, [overOpening]);

  grid.reset('ice');
  arena.syncSlab(true);
  arena.beginRoll();
  arena.launchDice(0, 0, () => 0.5);
  assert.equal(arena.isLost(overOpening), false);
  for (let i = 0; i < 6 * 60 && arena.rolling; i++) arena.advance(STEP);
  assert.equal(arena.rolling, false);
  assert.equal(arena.isLost(overOpening), false);
  assert.equal(arena.isLost(onSolidSlab), false);
  assert.deepEqual(losses, [overOpening]);
});

for (const skin of ['oak', 'ice']) {
  test(`full 12-die pool settles cleanly with a real SandGrid under combined weather on ${skin}`, () => {
    for (const seed of [2, 6, 10]) {
      const random = seededRandom(seed);
      const grid = new FireGrid(64, TABLE_W, TABLE_D, random);
      const sandGrid = new SandGrid(grid);
      const arena = createArena(grid, { sandGrid });
      arenas.push(arena);
      const templates = createAllTemplates();
      const dice = pools.full.map((type, index) => {
        const template = templates[type];
        return { type, template, body: arena.addDie(template.hull, MAT_KEYS[index % MAT_KEYS.length]) };
      });
      grid.reset(skin);
      grid.igniteWorld(0, -1.5, 2.5, 1);
      arena.setEnvironment(skin, { wind: true, rain: true, sand: true });
      arena.beginRoll();
      arena.launchDice(0, 0, random);

      let settled = false;
      for (let frame = 0; frame < 20 * 60 && !settled; frame++) {
        settled = arena.advance(STEP);
        if (!settled && (frame + 1) % 3 === 0) {
          grid.step(0.05, skin, windGust(arena.time), true, true, sandGrid);
          sandGrid.step(0.05, true);
          arena.checkSupport();
        }
      }
      assert.equal(settled, true, `roll did not settle on ${skin} with real SandGrid (seed ${seed})`);
      assert.equal(arena.rolling, false);
      const surviving = dice.filter(({ body }) => !arena.isLost(body));
      for (const { type, template, body } of surviving) {
        assert.ok(body.isSleeping());
        const value = readDie(type, template, body.rotation());
        assert.ok(value.num >= (type === 'K10' ? 0 : 1) && value.num <= Number(type.slice(1)) - (type === 'K10' ? 1 : 0));
      }
      assert.ok(sandGrid.volumeFraction > 0 && sandGrid.volumeFraction <= 1 + 1e-6);
    }
  });
}
