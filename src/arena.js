import RAPIER from '@dimforge/rapier3d-compat';
import { Euler, MathUtils, Quaternion, Vector3 } from 'three';
import { DICE_MATERIALS_CFG, MAT_KEYS, TABLE_D, TABLE_SKINS_CFG, TABLE_W } from './config.js';
import { buildIslandGeometry, getSlabGeometryState } from './slab-geometry.js';

export { DICE_MATERIALS_CFG, MAT_KEYS, TABLE_D, TABLE_SKINS_CFG, TABLE_W };

export const PHYSICS_STEP = 1 / 60;
const REST_SPEED = 0.12;
const SETTLE_ASSIST_AFTER = 5.5;
const SLAB_REBUILD_INTERVAL = 0.14;
const ABYSS_Y = -3.5;
const SUPPORT_GAP_EPS = 0.005;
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
  // matKey -> Map<chunkId, { version, collider }>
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
  let lastSandVersion = sandGrid?.version ?? -1;
  let lastSandEnabled = Boolean(sandGrid?.enabled);
  let lastSupportSurfaceVersion = fireGrid.surfaceVersion;
  let lastGeometryMs = 0;
  let lastColliderMs = 0;
  let lastDirtyChunks = 0;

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

  function activeMaterials() {
    const mats = new Set();
    for (const die of dice.values()) mats.add(die.matKey);
    return mats;
  }

  function removeMaterialColliders(matKey) {
    const map = floorColliders.get(matKey);
    if (!map) return;
    for (const { collider } of map.values()) {
      floorHandles.delete(collider.handle);
      world.removeCollider(collider, false);
    }
    floorColliders.delete(matKey);
  }

  function syncMaterialColliders(matKey, slabState) {
    let map = floorColliders.get(matKey);
    if (!map) {
      map = new Map();
      floorColliders.set(matKey, map);
    }
    const present = new Set();
    for (const chunk of slabState.chunks) {
      if (!chunk.indices.length) continue;
      present.add(chunk.id);
      const existing = map.get(chunk.id);
      if (existing && existing.version === chunk.version) continue;
      if (existing) {
        floorHandles.delete(existing.collider.handle);
        world.removeCollider(existing.collider, false);
      }
      // Each material sees only its own copy of the slab, so weather can keep the
      // exact floor contact coefficients while dice still collide with each other.
      const desc = RAPIER.ColliderDesc.trimesh(chunk.positions, chunk.indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES)
        .setCollisionGroups(groups(floorGroups[matKey], DICE_GROUP));
      const collider = world.createCollider(desc, slabBody);
      applyFloorContact(collider, matKey);
      map.set(chunk.id, { version: chunk.version, collider });
      floorHandles.add(collider.handle);
    }
    for (const [id, entry] of map) {
      if (present.has(id)) continue;
      floorHandles.delete(entry.collider.handle);
      world.removeCollider(entry.collider, false);
      map.delete(id);
    }
  }

  function getFloorColliderStats() {
    let colliderCount = 0;
    for (const map of floorColliders.values()) colliderCount += map.size;
    return {
      materials: Array.from(floorColliders.keys()),
      colliderCount,
      lastGeometryMs,
      lastColliderMs,
      lastRebuildMs: lastGeometryMs + lastColliderMs,
      lastDirtyChunks,
    };
  }

  function syncDetachedIslands() {
    if (!fireGrid.topologyDirty) return 0;
    const islands = fireGrid.takeDetachedIslands();
    if (!islands.length) return 0;
    for (const cells of islands) detachIsland(cells);
    sandGrid?.syncGround();
    syncSlab(true);
    return islands.length;
  }

  function syncSlab(force = false) {
    if (slabVersion === fireGrid.surfaceVersion || (!force && time - lastSlabBuild < SLAB_REBUILD_INTERVAL)) return;
    const geomStart = performance.now();
    const slabState = getSlabGeometryState(fireGrid);
    lastGeometryMs = performance.now() - geomStart;
    lastDirtyChunks = slabState.buildStats.dirtyChunks;

    const colliderStart = performance.now();
    const active = activeMaterials();
    for (const key of Array.from(floorColliders.keys())) {
      if (!active.has(key)) removeMaterialColliders(key);
    }
    for (const key of active) {
      syncMaterialColliders(key, slabState);
    }
    lastColliderMs = performance.now() - colliderStart;

    slabVersion = fireGrid.surfaceVersion;
    lastSlabBuild = time;
    settleTimer = 0;
    for (const [body, die] of dice) {
      if (!die.lost) body.wakeUp();
    }
    sandGrid?.syncGround();
  }

  function computeDieBottomY(die) {
    const { body, hull } = die;
    const { y } = body.translation();
    const rotation = body.rotation();
    let bottom = y;
    for (let i = 0; i < hull.length; i += 3) {
      vertex.set(hull[i], hull[i + 1], hull[i + 2]).applyQuaternion(rotation);
      bottom = Math.min(bottom, y + vertex.y);
    }
    return bottom;
  }

  function sampleSupportAt(x, z) {
    const base = fireGrid.surfaceHeight(x, z);
    if (base === null) return null;
    return base + (sandGrid?.enabled ? sandGrid.depthAt(x, z) : 0);
  }

  function dieSupportY(die) {
    const { body, hull } = die;
    const { x, z } = body.translation();
    const rotation = body.rotation();
    let support = sampleSupportAt(x, z);
    for (let i = 0; i < hull.length; i += 3) {
      vertex.set(hull[i], hull[i + 1], hull[i + 2]).applyQuaternion(rotation);
      const s = sampleSupportAt(x + vertex.x, z + vertex.z);
      if (s !== null && (support === null || s > support)) support = s;
    }
    return support;
  }

  function checkSupport(force = false) {
    const sandVersion = sandGrid?.version ?? -1;
    const sandEnabled = Boolean(sandGrid?.enabled);
    const surfaceVersion = fireGrid.surfaceVersion;
    if (!force && sandVersion === lastSandVersion && sandEnabled === lastSandEnabled
      && surfaceVersion === lastSupportSurfaceVersion) {
      return 0;
    }
    lastSandVersion = sandVersion;
    lastSandEnabled = sandEnabled;
    lastSupportSurfaceVersion = surfaceVersion;

    let woken = 0;
    for (const [body, die] of dice) {
      if (die.lost) continue;
      const supportY = dieSupportY(die);
      if (body.isSleeping()) {
        const bottom = computeDieBottomY(die);
        const lostSupport = supportY === null;
        const hasGap = supportY !== null && bottom - supportY > SUPPORT_GAP_EPS;
        const supportDropped = die.lastSupportY != null && supportY !== null && supportY < die.lastSupportY - SUPPORT_GAP_EPS;
        if (lostSupport || hasGap || supportDropped) {
          body.wakeUp();
          woken++;
        }
      }
      die.lastSupportY = supportY;
    }
    return woken;
  }

  function wakeDice() {
    for (const [body, die] of dice) {
      if (!die.lost) body.wakeUp();
    }
  }

  function setEnvironment(skin, { rain = false, sand = false, wind = false } = {}) {
    const envChanged = skin !== currentSkin || sand !== sandOn;
    currentSkin = skin;
    sandOn = sand;
    sandGrid?.setEnabled(sand);
    windOn = wind;
    for (const key of MAT_KEYS) {
      Object.assign(floorContacts[key], computeFloorContactProps(skin, key, { rain, sand }));
      const map = floorColliders.get(key);
      if (map) {
        for (const { collider } of map.values()) applyFloorContact(collider, key);
      }
    }
    for (const wall of walls) {
      wall.setFriction(TABLE_SKINS_CFG[skin].friction);
      wall.setRestitution(TABLE_SKINS_CFG[skin].restitution);
    }
    if (envChanged) checkSupport(true);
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
    const die = { body, collider, matKey, mass, hull, radius, lost: false, lastSupportY: null };
    dice.set(body, die);
    diceByCollider.set(collider.handle, die);
    if (!floorColliders.has(matKey)) {
      const slabState = getSlabGeometryState(fireGrid);
      syncMaterialColliders(matKey, slabState);
    }
    return body;
  }

  function removeDie(body) {
    const die = dice.get(body);
    if (!die) return;
    diceByCollider.delete(die.collider.handle);
    dice.delete(body);
    world.removeRigidBody(body);
    let stillUsed = false;
    for (const other of dice.values()) {
      if (other.matKey === die.matKey) {
        stillUsed = true;
        break;
      }
    }
    if (!stillUsed) removeMaterialColliders(die.matKey);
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

  function inspectDieSupport(body) {
    const die = dice.get(body);
    if (!die || die.lost) {
      return {
        bottomY: null,
        supportY: null,
        groundedVertices: 0,
        overOpening: true,
        elevated: false,
        nearRail: false,
        stable: false,
      };
    }
    const { hull, radius } = die;
    const { x, y, z } = body.translation();
    const rotation = body.rotation();
    const bottomY = computeDieBottomY(die);
    const supportY = sampleSupportAt(x, z);
    let groundedVertices = 0;
    for (let i = 0; i < hull.length; i += 3) {
      vertex.set(hull[i], hull[i + 1], hull[i + 2]).applyQuaternion(rotation);
      const localSupport = sampleSupportAt(x + vertex.x, z + vertex.z);
      if (localSupport !== null && y + vertex.y <= localSupport + 0.08) {
        groundedVertices++;
      }
    }
    const overOpening = supportY === null;
    const elevated = supportY !== null && bottomY - supportY > 0.12;
    const nearRail = Math.abs(x) >= TABLE_W / 2 - radius - 0.15
      || Math.abs(z) >= TABLE_D / 2 - radius - 0.15;
    const stable = !overOpening && !elevated && groundedVertices >= 3;
    return { bottomY, supportY, groundedVertices, overOpening, elevated, nearRail, stable };
  }

  function launchSelectedDice(bodies, dirX = 0, dirZ = 0, random = Math.random) {
    const rotation = new Quaternion();
    const euler = new Euler();
    const maxX = TABLE_W / 2 - 1.8;
    const maxZ = TABLE_D / 2 - 1.4;
    let index = 0;
    for (const body of bodies) {
      const die = dice.get(body);
      if (!die) continue;
      if (die.lost) {
        body.setEnabled(true);
        die.lost = false;
      }
      const pos = body.translation();
      const clampedX = Math.max(-maxX, Math.min(maxX, pos.x));
      const clampedZ = Math.max(-maxZ, Math.min(maxZ, pos.z));
      const inwardX = clampedX === 0 ? 0 : -Math.sign(clampedX);
      const inwardZ = clampedZ === 0 ? 0 : -Math.sign(clampedZ);
      body.setTranslation({ x: clampedX, y: 3.4 + index * 0.9, z: clampedZ }, true);
      body.setRotation(rotation.setFromEuler(euler.set(random() * 6, random() * 6, random() * 6)), true);
      body.setLinvel({
        x: dirX || inwardX * (2 + random() * 3) + (random() - 0.5) * 6,
        y: 2 + random() * 2.5,
        z: dirZ || inwardZ * (2 + random() * 3) + (random() - 0.5) * 6,
      }, true);
      body.setAngvel({ x: (random() - 0.5) * 22, y: (random() - 0.5) * 22, z: (random() - 0.5) * 22 }, true);
      index++;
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
    syncDetachedIslands();
    syncSlab();
    checkSupport();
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

    if (punched) {
      if (!syncDetachedIslands()) syncSlab(true);
    }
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
      elapsed = Math.max(0, elapsed - PHYSICS_STEP);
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
    dieBottomY(body) { return computeDieBottomY(dice.get(body)); },
    inspectDieSupport,
    getFloorColliderStats,
    syncDetachedIslands,
    syncSlab,
    checkSupport,
    wakeDice,
    clearFragments,
    setEnvironment,
    addDie,
    removeDie,
    beginRoll,
    cancelRoll() { rollStartedAt = null; },
    launchDice,
    launchSelectedDice,
    shakeDice,
    flickDie,
    step,
    advance,
    dispose() {
      events.free();
      world.free();
    },
  };
}
