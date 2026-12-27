import * as CANNON from 'cannon-es';
import { MathUtils } from 'three';

export const TABLE_W = 13;
export const TABLE_D = 8.8;

export const DICE_MATERIALS_CFG = {
  acrylic:  { name: 'Akryl',    mass: 1.2, restitution: 0.38, friction: 0.36, metalness: 0.05, roughness: 0.22, clearcoat: 0.7,  transmission: 0.0,  tint: null,      emissive: 0x000000, emissiveIntensity: 0 },
  metal:    { name: 'Metal',    mass: 4.3, restitution: 0.24, friction: 0.30, metalness: 0.92, roughness: 0.22, clearcoat: 0.3,  transmission: 0.0,  tint: '#d4af37', emissive: 0x000000, emissiveIntensity: 0 },
  resin:    { name: 'Żywica',   mass: 1.0, restitution: 0.42, friction: 0.34, metalness: 0.02, roughness: 0.12, clearcoat: 1.0,  transmission: 0.35, tint: null,      emissive: 0x000000, emissiveIntensity: 0 },
  rubber:   { name: 'Guma',     mass: 0.85,restitution: 0.85, friction: 0.78, metalness: 0.0,  roughness: 0.82, clearcoat: 0.0,  transmission: 0.0,  tint: null,      emissive: 0x000000, emissiveIntensity: 0 },
  obsidian: { name: 'Obsydian', mass: 2.2, restitution: 0.32, friction: 0.26, metalness: 0.25, roughness: 0.14, clearcoat: 0.95, transmission: 0.0,  tint: '#121016', emissive: 0xff5500, emissiveIntensity: 0.65 },
};
export const MAT_KEYS = ['acrylic', 'metal', 'resin', 'rubber', 'obsidian'];

export const TABLE_SKINS_CFG = {
  felt:  { name: 'Filc',   friction: 0.62, restitution: 0.22, roughness: 0.94, metalness: 0.02, clearcoat: 0.0,  c1: '#16653d', c2: '#0b3a22', noise: 20, pitch: 125 },
  oak:   { name: 'Dąb',    friction: 0.38, restitution: 0.38, roughness: 0.52, metalness: 0.05, clearcoat: 0.25, c1: '#6e4223', c2: '#422411', noise: 12, pitch: 210 },
  stone: { name: 'Kamień', friction: 0.32, restitution: 0.56, roughness: 0.78, metalness: 0.08, clearcoat: 0.05, c1: '#525864', c2: '#333842', noise: 26, pitch: 330 },
  ice:   { name: 'Lód',    friction: 0.05, restitution: 0.44, roughness: 0.10, metalness: 0.08, clearcoat: 1.0,  c1: '#9ad8f0', c2: '#4d9ec7', noise: 10, pitch: 440 },
};

const PHYSICS_STEP = 1 / 60;
const REST_SPEED = 0.12;
const SETTLE_ASSIST_AFTER = 7;

export function windGust(time) {
  return 0.55 + 0.45 * Math.sin(time * 2.1) * Math.cos(time * 0.9);
}

export function createArena(fireGrid) {
  const world = new CANNON.World();
  world.gravity.set(0, -30, 0);
  world.allowSleep = true;
  // Extra iterations let stacked polyhedra settle without jitter at the contact points.
  world.solver.iterations = 40;

  const wallMaterials = {};
  const diceMaterials = {};
  const floorMaterial = new CANNON.Material('floor');
  const floorContacts = {};
  const diceBodies = [];
  const elementForce = new CANNON.Vec3();
  let sandOn = false;
  let windOn = false;
  let rollStartedAt = null;
  let settleTimer = 0;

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

  function addPlane(position, rotation, material = wallMaterials.felt) {
    const body = new CANNON.Body({ mass: 0, material, shape: new CANNON.Plane() });
    body.position.set(...position);
    body.quaternion.setFromEuler(...rotation);
    world.addBody(body);
    return body;
  }
  const floorBody = addPlane([0, 0, 0], [-Math.PI / 2, 0, 0], floorMaterial);
  const walls = [
    addPlane([0, 0, -TABLE_D / 2], [0, 0, 0]),
    addPlane([0, 0, TABLE_D / 2], [0, Math.PI, 0]),
    addPlane([-TABLE_W / 2, 0, 0], [0, Math.PI / 2, 0]),
    addPlane([TABLE_W / 2, 0, 0], [0, -Math.PI / 2, 0]),
    addPlane([0, 10, 0], [Math.PI / 2, 0, 0]),
  ];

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
    const surface = TABLE_SKINS_CFG[skin];
    for (const key of MAT_KEYS) {
      const material = DICE_MATERIALS_CFG[key];
      const contact = floorContacts[key];
      const friction = (surface.friction + material.friction) * 0.5 + (sand ? 0.35 : 0);
      const restitution = Math.min(0.92, (surface.restitution + material.restitution) * 0.55);
      contact.friction = friction * (rain ? 0.45 : 1);
      contact.restitution = restitution * (sand ? 0.15 : 1) * (rain ? 0.85 : 1);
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

  function advance(dt) {
    world.step(PHYSICS_STEP, dt, 4);
    if (rollStartedAt === null) return false;

    const allSlow = diceBodies.every(body => body.velocity.length() <= REST_SPEED && body.angularVelocity.length() <= REST_SPEED);
    settleTimer = allSlow ? settleTimer + dt : 0;
    // A long roll can finish on a quiet step even if contact jitter interrupted the timer.
    if (!allSlow || (settleTimer <= 0.25 && world.time - rollStartedAt < 12)) return false;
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
    advance,
  };
}
