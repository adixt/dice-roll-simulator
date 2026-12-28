import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRng, deriveSeed, randomSeed } from '../../src/rng.js';

test('createRng produces deterministic sequences in [0, 1) for the same seed', () => {
  const a = createRng(123456);
  const b = createRng(123456);
  const c = createRng(654321);

  const seqA = Array.from({ length: 100 }, () => a());
  const seqB = Array.from({ length: 100 }, () => b());
  const seqC = Array.from({ length: 100 }, () => c());

  assert.deepEqual(seqA, seqB);
  assert.notDeepEqual(seqA, seqC);
  assert.ok(seqA.every(v => v >= 0 && v < 1));
});

test('deriveSeed separates roll and fire streams from a shared master seed', () => {
  const rollSeed = deriveSeed(42, 'roll');
  const fireSeed = deriveSeed(42, 'fire');
  assert.equal(rollSeed, deriveSeed(42, 'roll'));
  assert.notEqual(rollSeed, fireSeed);
  assert.notEqual(rollSeed, deriveSeed(43, 'roll'));

  const rollRng = createRng(rollSeed);
  const fireRng = createRng(fireSeed);
  const rolls = Array.from({ length: 20 }, () => rollRng());
  const fires = Array.from({ length: 20 }, () => fireRng());
  assert.notDeepEqual(rolls, fires);
});

test('randomSeed returns an unsigned 32-bit integer', () => {
  const seed = randomSeed();
  assert.equal(typeof seed, 'number');
  assert.equal(seed >>> 0, seed);
});
