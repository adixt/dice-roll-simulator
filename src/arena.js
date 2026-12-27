import RAPIER from '@dimforge/rapier3d-compat';
import { Euler, MathUtils, Quaternion, Vector3 } from 'three';
import { DICE_MATERIALS_CFG, MAT_KEYS, TABLE_D, TABLE_SKINS_CFG, TABLE_W } from './config.js';
import { buildIslandGeometry, buildSlabGeometry } from './slab-geometry.js';

export { DICE_MATERIALS_CFG, MAT_KEYS, TABLE_D, TABLE_SKINS_CFG, TABLE_W };

const PHYSICS_STEP = 1 / 60;
const REST_SPEED = 0.12;
const SETTLE_ASSIST_AFTER = 5.5;
const SLAB_REBUILD_INTERVAL = 0.14;
const ABYSS_Y = -3.5;
const DICE_GROUP = 1;
const floorGroups = Object.fromEntries(MAT_KEYS.map((key, index) => [key, 1 << (index + 1)]));
const wallGroup = 1 << (MAT_KEYS.length + 1);
const islandGroup = wallGroup << 1;
const groups = (membership, filter) => (membership << 16) | filter;
const speed = ({ x, y, z }) => Math.hypot(x, y, z);
let rapierReady;

export function initArenaPhysics() {
  rapierReady ??= RAPIER.init();
  return rapierReady;
}

export function windGust(time) {
  return 0.55 + 0.45 * Math.sin(time * 2.1) * Math.cos(time * 0.9);
}

export function computeFloorContactProps(skin, matKey, { rain = false, sand = false } = {}) {
  const surface = TABLE_SKINS_CFG[skin];
  const material = DICE_MATERIALS_CFG[matKey];
  const baseFriction = (surface.friction + material.friction) * 0.5 + (sand ? 0.35 : 0);
  const baseRestitution = Math.min(0.92, (surface.restitution + material.restitution) * 0.55);
  return {
    friction: baseFriction * (rain ? 0.45 : 1),
    restitution: baseRestitution * (sand ? 0.15 : 1) * (rain ? 0.85 : 1),
  };
}

function dieFriction(matKey) {
  return DICE_MATERIALS_CFG[matKey].friction * 0.7;
}

function dieRestitution(matKey) {
  return Math.min(0.95, DICE_MATERIALS_CFG[matKey].restitution * 1.2);
}

export function createArena(fireGrid, { sandGrid, onImpact, onLost, onPunch, onDetach, onSandImpact } = {}) {
  const world = new RAPIER.World({ x: 0, y: -30, z: 0 });
  const events = new RAPIER.EventQueue(true);
  world.timestep = PHYSICS_STEP;
  world.numSolverIterations = 12;
  world.maxCcdSubsteps = 2;

  const slabBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  const floorColliders = new Map();
  const floorHandles = new Set();
  const floorContacts = Object.fromEntries(MAT_KEYS.map(key => [key, computeFloorContactProps('oak', key)]));
  const walls = [
    [[0, 0, -TABLE_D / 2], { x: 0, y: 0, z: 1 }],
    [[0, 0, TABLE_D / 2], { x: 0, y: 0, z: -1 }],
    [[-TABLE_W / 2, 0, 0], { x: 1, y: 0, z: 0 }],
    [[TABLE_W / 2, 0, 0], { x: -1, y: 0, z: 0 }],
    [[0, 10, 0], { x: 0, y: -1, z: 0 }],
  ].map(([position, normal]) => world.createCollider(
    new RAPIER.ColliderDesc(new RAPIER.HalfSpace(normal))
      .setTranslation(...position).setCollisionGroups(groups(wallGroup, DICE_GROUP))
  ));

  const dice = new Map();
  const diceByCollider = new Map();
  const fragments = new Set();
  const vertex = new Vector3();
  let time = 0;
  let elapsed = 0;
  let rollStartedAt = null;
  let settleTimer = 0;
  let lastSlabBuild = -Infinity;
  let slabVersion = -1;
  let sandOn = false;
  let windOn = false;
  let currentSkin = 'oak';

  function detachIsland(cells) {
    const geometry = buildIslandGeometry(fireGrid, cells);
    const { x, y, z } = geometry.origin;
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, z)
      .setAngvel({ x: Math.sin(z + 0.6) * 0.65, y: 0.15, z: Math.cos(x + 0.6) * 0.55 }));
    for (const { halfSize, offset } of geometry.colliders) {
      world.createCollider(RAPIER.ColliderDesc.cuboid(...halfSize).setTranslation(...offset)
        .setDensity(1.8).setCollisionGroups(groups(islandGroup, DICE_GROUP)), body);
    }
    fragments.add(body);
    onDetach?.(body, geometry);
  }

  function clearFragments() {
    for (const body of fragments) world.removeRigidBody(body);
    fragments.clear();
  }

  function applyFloorContact(collider, key) {
    const { Min, Max } = RAPIER.CoefficientCombineRule;
    const { friction, restitution } = floorContacts[key];
    collider.setFriction(friction);
    collider.setFrictionCombineRule(friction >= dieFriction(key) ? Max : Min);
    collider.setRestitution(restitution);
    collider.setRestitutionCombineRule(restitution >= dieRestitution(key) ? Max : Min);
  }

  function syncSlab(force = false) {
    if (slabVersion === fireGrid.surfaceVersion || (!force && time - lastSlabBuild < SLAB_REBUILD_INTERVAL)) return;
    const islands = fireGrid.takeDetachedIslands();
    const { positions, indices } = buildSlabGeometry(fireGrid);
    for (const collider of floorColliders.values()) world.removeCollider(collider, false);
    floorColliders.clear();
    floorHandles.clear();

    if (indices.length) {
      // Each material sees only its own copy of the slab, so weather can keep the
      // exact floor contact coefficients while dice still collide with each other.
      for (const key of MAT_KEYS) {
        const desc = RAPIER.ColliderDesc.trimesh(positions, indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES)
          .setCollisionGroups(groups(floorGroups[key], DICE_GROUP));
        const collider = world.createCollider(desc, slabBody);
        applyFloorContact(collider, key);
        floorColliders.set(key, collider);
        floorHandles.add(collider.handle);
      }
    }
    slabVersion = fireGrid.surfaceVersion;
    lastSlabBuild = time;
    settleTimer = 0;
    for (const [body, die] of dice) {
      if (!die.lost) body.wakeUp();
    }
    for (const cells of islands) detachIsland(cells);
    sandGrid?.syncGround();
  }

  function setEnvironment(skin, { rain = false, sand = false, wind = false } = {}) {
    currentSkin = skin;
    sandOn = sand;
    sandGrid?.setEnabled(sand);
    windOn = wind;
    for (const key of MAT_KEYS) {
      Object.assign(floorContacts[key], computeFloorContactProps(skin, key, { rain, sand }));
      const collider = floorColliders.get(key);
      if (collider) applyFloorContact(collider, key);
    }
    for (const wall of walls) {
      wall.setFriction(TABLE_SKINS_CFG[skin].friction);
      wall.setRestitution(TABLE_SKINS_CFG[skin].restitution);
    }
  }

  function addDie(hull, matKey) {
    const mass = DICE_MATERIALS_CFG[matKey].mass;
    const index = dice.size;
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setTranslation((index % 4 - 1.5) * 1.5, 2 + Math.floor(index / 4) * 1.5, 0)
      .setCcdEnabled(true));
    const desc = RAPIER.ColliderDesc.convexHull(hull).setMass(mass)
      .setFriction(dieFriction(matKey)).setRestitution(dieRestitution(matKey))
      .setCollisionGroups(groups(DICE_GROUP, DICE_GROUP | floorGroups[matKey] | wallGroup | islandGroup));
    if (onImpact) desc.setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
      .setContactForceEventThreshold(mass * 1.1 / PHYSICS_STEP);
    const collider = world.createCollider(desc, body);
    let radius = 0;
    for (let i = 0; i < hull.length; i += 3) {
      radius = Math.max(radius, Math.hypot(hull[i], hull[i + 1], hull[i + 2]));
    }
    const die = { body, collider, matKey, mass, hull, radius, lost: false };
    dice.set(body, die);
    diceByCollider.set(collider.handle, die);
    return body;
  }

  function removeDie(body) {
    const die = dice.get(body);
    if (!die) return;
    diceByCollider.delete(die.collider.handle);
    dice.delete(body);
    world.removeRigidBody(body);
  }

  function beginRoll() {
    rollStartedAt = time;
    settleTimer = 0;
  }

  function launchDice(dirX = 0, dirZ = 0, random = Math.random) {
    const rotation = new Quaternion();
    const euler = new Euler();
    let index = 0;
    for (const [body, die] of dice) {
      if (die.lost) {
        body.setEnabled(true);
        die.lost = false;
      }
      const column = index % 4;
      const row = Math.floor(index++ / 4);
      body.setTranslation({ x: (column - 1.5) * 1.5, y: 3.8 + row * 1.3, z: 2.2 + (random() - 0.5) * 0.6 }, true);
      body.setRotation(rotation.setFromEuler(euler.set(random() * 6, random() * 6, random() * 6)), true);
      body.setLinvel({ x: dirX || (random() - 0.5) * 9, y: 2 + random() * 2.5, z: dirZ || (-7 - random() * 5) }, true);
      body.setAngvel({ x: (random() - 0.5) * 22, y: (random() - 0.5) * 22, z: (random() - 0.5) * 22 }, true);
    }
  }

  function shakeDice(random = Math.random) {
    for (const [body, { mass, lost }] of dice) {
      if (lost) continue;
      body.applyImpulse({
        x: (random() - 0.5) * 14 * mass,
        y: (6 + random() * 5) * mass,
        z: (random() - 0.5) * 14 * mass,
      }, true);
      body.setAngvel({ x: (random() - 0.5) * 20, y: (random() - 0.5) * 20, z: (random() - 0.5) * 20 }, true);
    }
  }

  function flickDie(body, direction) {
    const die = dice.get(body);
    if (!die || die.lost) return;
    const { mass } = die;
    body.applyImpulse({ x: direction.x * 16 * mass, y: 5 * mass, z: direction.z * 16 * mass }, true);
  }

  function interactWithSurface(die, { x, y, z }) {
    const { body, matKey, mass, hull, radius } = die;
    const velocity = body.linvel();
    const canPunch = matKey === 'metal' && velocity.y < -3.2;
    if ((!canPunch && !sandGrid?.enabled) || y > radius + 1 || y < -0.5) return false;
    const base = fireGrid.surfaceHeight(x, z);
    if (base === null) return false;
    const rotation = body.rotation();
    let bottom = y;
    for (let i = 0; i < hull.length; i += 3) {
      vertex.set(hull[i], hull[i + 1], hull[i + 2]).applyQuaternion(rotation);
      bottom = Math.min(bottom, y + vertex.y);
    }
    if (canPunch && bottom >= base - 0.2 && bottom + velocity.y * PHYSICS_STEP <= base + 0.035
      && fireGrid.punchThrough(currentSkin, x, z, 0.5 * mass * velocity.y ** 2, radius + 0.26)) {
      onPunch?.({ x, y: base, z });
      return true;
    }
    const impulse = sandGrid?.reactToDie({ x, z, bottom, mass, velocity }, PHYSICS_STEP);
    if (impulse) {
      body.applyImpulse(impulse, false);
      const { x, y, z } = body.angvel();
      body.setAngvel({ x: x * 0.94, y: y * 0.94, z: z * 0.94 }, false);
      if (velocity.y < -1.6) onSandImpact?.(body, -velocity.y);
    }
    return false;
  }

  function step() {
    syncSlab();
    const rollAge = rollStartedAt === null ? -1 : time - rollStartedAt;
    const gust = windOn ? windGust(time) : 0;
    let punched = false;
    for (const die of dice.values()) {
      const { body, lost } = die;
      if (lost || body.isSleeping()) continue;
      const position = body.translation();
      const { x, y, z } = position;
      const inSand = sandOn && !sandGrid && y < 1;
      body.setLinearDamping(inSand ? 45 : 0.05);
      body.setAngularDamping(inSand ? 55 : 0.1);
      if (interactWithSurface(die, position)) punched = true;
      if (rollAge < 0 || rollAge >= SETTLE_ASSIST_AFTER) continue;

      if (windOn) {
        const airborne = MathUtils.smoothstep(y, 0.85, 1.7);
        const factor = Math.max(airborne, 0.4 * MathUtils.smoothstep(speed(body.linvel()), 0.15, 1.4));
        body.applyImpulse({ x: (11 + gust * 14) * factor * PHYSICS_STEP, y: 0,
          z: Math.sin(time * 3) * 2.5 * factor * PHYSICS_STEP }, false);
      }
      if (y < 2.8 && y > -0.5) {
        const { flame } = fireGrid.sampleWorld(x, z);
        if (flame > 0.25) body.applyImpulse({ x: gust * 6 * flame * PHYSICS_STEP,
          y: flame * 14 * PHYSICS_STEP, z: 0 }, false);
      }
    }

    if (punched) syncSlab(true);
    world.step(events);
    time += PHYSICS_STEP;
    for (const body of fragments) {
      if (body.translation().y >= -22) continue;
      world.removeRigidBody(body);
      fragments.delete(body);
    }
    if (onImpact) events.drainContactForceEvents(event => {
      for (const [handle, other] of [[event.collider1(), event.collider2()], [event.collider2(), event.collider1()]]) {
        const die = diceByCollider.get(handle);
        if (die) {
          const strength = event.totalForceMagnitude() * PHYSICS_STEP / die.mass;
          if (strength > 1.1) onImpact(die.body, strength, floorHandles.has(other));
        }
      }
    });

    for (const [body, die] of dice) {
      if (die.lost) continue;
      const { y } = body.translation();
      if (y < ABYSS_Y) {
        die.lost = true;
        body.setEnabled(false);
        onLost?.(body);
      } else if (rollAge >= SETTLE_ASSIST_AFTER && y >= -0.5 && !body.isSleeping()) {
        // Quiet persistent contact jitter without slowing dice falling into a hole.
        for (const [getVelocity, setVelocity] of [['linvel', 'setLinvel'], ['angvel', 'setAngvel']]) {
          const { x, y, z } = body[getVelocity]();
          body[setVelocity]({ x: x * 0.45, y: y * 0.45, z: z * 0.45 }, false);
        }
      }
    }

    if (rollStartedAt === null) return false;
    const allSlow = [...dice].every(([body, { lost }]) => lost ||
      (speed(body.linvel()) <= REST_SPEED && speed(body.angvel()) <= REST_SPEED));
    settleTimer = allSlow ? settleTimer + PHYSICS_STEP : 0;
    if (!allSlow || (settleTimer <= 0.25 && rollAge < 9)) return false;
    rollStartedAt = null;
    for (const [body, { lost }] of dice) {
      if (!lost) body.sleep();
    }
    return true;
  }

  function advance(dt) {
    elapsed = Math.min(0.25, elapsed + dt);
    let settled = false;
    while (elapsed >= PHYSICS_STEP - 1e-9) {
      elapsed -= PHYSICS_STEP;
      if (step()) settled = true;
    }
    return settled;
  }

  syncSlab();
  setEnvironment('oak');

  return {
    get time() { return time; },
    get rolling() { return rollStartedAt !== null; },
    floorContact(body) { return floorContacts[dice.get(body).matKey]; },
    isLost(body) { return dice.get(body).lost; },
    syncSlab,
    clearFragments,
    setEnvironment,
    addDie,
    removeDie,
    beginRoll,
    cancelRoll() { rollStartedAt = null; },
    launchDice,
    shakeDice,
    flickDie,
    advance,
    dispose() {
      events.free();
      world.free();
    },
  };
}
