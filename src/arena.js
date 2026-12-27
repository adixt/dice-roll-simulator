import * as CANNON from 'cannon-es';
import { MathUtils } from 'three';
import { DICE_MATERIALS_CFG, MAT_KEYS, TABLE_D, TABLE_SKINS_CFG, TABLE_W } from './config.js';

export { DICE_MATERIALS_CFG, MAT_KEYS, TABLE_D, TABLE_SKINS_CFG, TABLE_W };

const PHYSICS_STEP = 1 / 60;
const REST_SPEED = 0.12;
const SETTLE_ASSIST_AFTER = 5.5;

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

function createContactMaterials(world) {
  const floorMaterial = new CANNON.Material('floor');
  const diceMaterials = {};
  const floorContacts = {};
  const wallMaterials = {};

  for (const key of MAT_KEYS) {
    diceMaterials[key] = new CANNON.Material(`d_${key}`);
    floorContacts[key] = new CANNON.ContactMaterial(floorMaterial, diceMaterials[key]);
    world.addContactMaterial(floorContacts[key]);
  }
  for (const [skin, surface] of Object.entries(TABLE_SKINS_CFG)) {
    wallMaterials[skin] = new CANNON.Material(`t_${skin}`);
    for (const key of MAT_KEYS) {
      const { friction, restitution } = DICE_MATERIALS_CFG[key];
      world.addContactMaterial(new CANNON.ContactMaterial(wallMaterials[skin], diceMaterials[key], {
        friction: (surface.friction + friction) * 0.5,
        restitution: Math.min(0.92, (surface.restitution + restitution) * 0.55),
      }));
    }
  }
  for (const [index, first] of MAT_KEYS.entries()) {
    for (const second of MAT_KEYS.slice(index)) {
      const a = DICE_MATERIALS_CFG[first];
      const b = DICE_MATERIALS_CFG[second];
      world.addContactMaterial(new CANNON.ContactMaterial(diceMaterials[first], diceMaterials[second], {
        friction: (a.friction + b.friction) * 0.35,
        restitution: Math.min(0.95, (a.restitution + b.restitution) * 0.6),
      }));
    }
  }

  return { floorMaterial, diceMaterials, floorContacts, wallMaterials };
}

function createTableBoundaries(world, floorMaterial, defaultWallMaterial) {
  function addPlane(position, rotation, material) {
    const body = new CANNON.Body({ mass: 0, material, shape: new CANNON.Plane() });
    body.position.set(...position);
    body.quaternion.setFromEuler(...rotation);
    world.addBody(body);
    return body;
  }

  const floorBody = addPlane([0, 0, 0], [-Math.PI / 2, 0, 0], floorMaterial);
  const walls = [
    addPlane([0, 0, -TABLE_D / 2], [0, 0, 0], defaultWallMaterial),
    addPlane([0, 0, TABLE_D / 2], [0, Math.PI, 0], defaultWallMaterial),
    addPlane([-TABLE_W / 2, 0, 0], [0, Math.PI / 2, 0], defaultWallMaterial),
    addPlane([TABLE_W / 2, 0, 0], [0, -Math.PI / 2, 0], defaultWallMaterial),
    addPlane([0, 10, 0], [Math.PI / 2, 0, 0], defaultWallMaterial),
  ];

  return { floorBody, walls };
}

export function createArena(fireGrid) {
  const world = new CANNON.World();
  world.gravity.set(0, -30, 0);
  world.allowSleep = true;
  // Extra iterations let stacked polyhedra settle without jitter at the contact points.
  world.solver.iterations = 40;

  const { floorMaterial, diceMaterials, floorContacts, wallMaterials } = createContactMaterials(world);
  const { floorBody, walls } = createTableBoundaries(world, floorMaterial, wallMaterials.felt);

  const diceBodies = [];
  const elementForce = new CANNON.Vec3();
  let sandOn = false;
  let windOn = false;
  let rollStartedAt = null;
  let settleTimer = 0;

  world.addEventListener('preStep', () => {
    const time = world.time;
    const canApplyForces = rollStartedAt !== null && time - rollStartedAt < SETTLE_ASSIST_AFTER;
    const gust = windOn ? windGust(time) : 0;
    for (const body of diceBodies) {
      const inSand = sandOn && body.position.y < 1;
      body.linearDamping = inSand ? 0.72 : 0.01;
      body.angularDamping = inSand ? 0.78 : 0.01;
      if (!canApplyForces || body.sleepState === CANNON.Body.SLEEPING) continue;

      if (windOn) {
        const airborne = MathUtils.smoothstep(body.position.y, 0.85, 1.7);
        const factor = Math.max(airborne, 0.4 * MathUtils.smoothstep(body.velocity.length(), 0.15, 1.4));
        elementForce.set((11 + gust * 14) * factor, 0, Math.sin(time * 3) * 2.5 * factor);
        body.applyForce(elementForce);
      }
      if (body.position.y < 2.8) {
        const { flame } = fireGrid.sampleWorld(body.position.x, body.position.z);
        if (flame > 0.25) {
          elementForce.set(gust * 6 * flame, flame * 14, 0);
          body.applyForce(elementForce);
        }
      }
    }
  });

  world.addEventListener('postStep', () => {
    if (rollStartedAt === null || world.time - rollStartedAt < SETTLE_ASSIST_AFTER) return;
    // Damp residual motion in long rolls, especially when several dice are stacked.
    for (const body of diceBodies) {
      body.velocity.scale(0.45, body.velocity);
      body.angularVelocity.scale(0.45, body.angularVelocity);
    }
  });

  function setEnvironment(skin, { rain = false, sand = false, wind = false } = {}) {
    sandOn = sand;
    windOn = wind;
    for (const key of MAT_KEYS) {
      const props = computeFloorContactProps(skin, key, { rain, sand });
      floorContacts[key].friction = props.friction;
      floorContacts[key].restitution = props.restitution;
    }
    for (const wall of walls) wall.material = wallMaterials[skin];
  }

  function addDie(shape, material) {
    const body = new CANNON.Body({
      mass: DICE_MATERIALS_CFG[material].mass,
      material: diceMaterials[material],
      shape,
      sleepSpeedLimit: REST_SPEED,
      sleepTimeLimit: 0.32,
    });
    world.addBody(body);
    diceBodies.push(body);
    return body;
  }

  function removeDie(body) {
    const index = diceBodies.indexOf(body);
    if (index < 0) return;
    diceBodies.splice(index, 1);
    world.removeBody(body);
  }

  function beginRoll() {
    rollStartedAt = world.time;
    settleTimer = 0;
  }

  function launchDice(dirX = 0, dirZ = 0, random = Math.random) {
    diceBodies.forEach((body, index) => {
      const column = index % 4;
      const row = Math.floor(index / 4);
      body.wakeUp();
      body.position.set((column - 1.5) * 1.5, 3.8 + row * 1.3, 2.2 + (random() - 0.5) * 0.6);
      body.quaternion.setFromEuler(random() * 6, random() * 6, random() * 6);
      body.velocity.set(dirX || (random() - 0.5) * 9, 2 + random() * 2.5, dirZ || (-7 - random() * 5));
      body.angularVelocity.set((random() - 0.5) * 22, (random() - 0.5) * 22, (random() - 0.5) * 22);
    });
  }

  function shakeDice(random = Math.random) {
    for (const body of diceBodies) {
      body.wakeUp();
      body.applyImpulse(new CANNON.Vec3(
        (random() - 0.5) * 14 * body.mass,
        (6 + random() * 5) * body.mass,
        (random() - 0.5) * 14 * body.mass
      ));
      body.angularVelocity.set((random() - 0.5) * 20, (random() - 0.5) * 20, (random() - 0.5) * 20);
    }
  }

  function flickDie(body, direction) {
    body.wakeUp();
    body.applyImpulse(new CANNON.Vec3(
      direction.x * 16 * body.mass,
      5 * body.mass,
      direction.z * 16 * body.mass
    ));
  }

  function advance(dt) {
    // Allow up to 15 fixed substeps so slow software-WebGL frames stay close to real-time speed.
    world.step(PHYSICS_STEP, dt, 15);
    if (rollStartedAt === null) return false;

    const allSlow = diceBodies.every(body => body.velocity.length() <= REST_SPEED && body.angularVelocity.length() <= REST_SPEED);
    settleTimer = allSlow ? settleTimer + dt : 0;
    // A long roll can finish on a quiet step even if contact jitter interrupted the timer.
    if (!allSlow || (settleTimer <= 0.25 && world.time - rollStartedAt < 9)) return false;
    rollStartedAt = null;
    for (const body of diceBodies) body.sleep();
    return true;
  }

  return {
    floorBody,
    get time() { return world.time; },
    get rolling() { return rollStartedAt !== null; },
    floorContact(body) { return world.getContactMaterial(floorMaterial, body.material); },
    setEnvironment,
    addDie,
    removeDie,
    beginRoll,
    cancelRoll() { rollStartedAt = null; },
    launchDice,
    shakeDice,
    flickDie,
    advance,
  };
}
