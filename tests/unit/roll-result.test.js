import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatCockedStatus, formatModifier, formatPostRollStatus, recordRoll, summarizeRoll } from '../../src/roll-result.js';

const die = (type, num, label = String(num)) => ({ type, num, label });

test('formatModifier formats zero, positive, and negative modifiers', () => {
  assert.equal(formatModifier(0), '+0');
  assert.equal(formatModifier(5), '+5');
  assert.equal(formatModifier(-3), '-3');
});

test('K100 maps all 100 face pairs to 1–100 before applying the modifier', () => {
  for (const modifier of [0, 3, -4]) {
    const totals = new Set();
    for (let tens = 0; tens <= 90; tens += 10) {
      for (let units = 0; units <= 9; units++) {
        const label = String(tens).padStart(2, '0');
        const base = (tens + units) || 100;
        const suffix = modifier === 0 ? '' : modifier > 0 ? `+${modifier}` : String(modifier);
        const roll = summarizeRoll([die('K10', units), die('K%', tens, label)], modifier);

        assert.equal(roll.entry.total, base + modifier);
        assert.equal(roll.entry.notation, `1K10+1K%${suffix}`);
        assert.equal(roll.entry.detail, `K10:${units}, K%:${label}`);
        const adjustment = suffix ? ` → ${base}${suffix}` : '';
        assert.equal(roll.display, `K100: ${base + modifier} (${label}+${units}${adjustment})`);
        totals.add(roll.entry.total - modifier);
      }
    }
    assert.deepEqual([...totals].sort((a, b) => a - b), Array.from({ length: 100 }, (_, i) => i + 1));
  }
});

test('only an exact K10 and K% pair is treated as percentile dice', () => {
  const roll = summarizeRoll([die('K6', 3), die('K10', 0), die('K%', 0, '00')], 0);
  assert.equal(roll.display, 'Suma: 3');
  assert.equal(roll.entry.detail, 'K6:3, K10:0, K%:00');
});

test('multi-die notation aggregates counts and collects multiple critical K20 hits', () => {
  const critA = { ...die('K20', 20), position: { x: -2, z: 0 } };
  const critB = { ...die('K20', 20), position: { x: 2, z: 1 } };
  const roll = summarizeRoll([die('K6', 4), die('K6', 2), critA, critB], -2);
  assert.equal(roll.entry.notation, '2K6+2K20-2');
  assert.equal(roll.entry.total, 44);
  assert.equal(roll.display, 'Suma: 44 (46-2) ★ KRYTYK!');
  assert.equal(roll.outcome, 'crit');
  assert.deepEqual(roll.criticalHits, [critA, critB]);
});

test('critical hits and fumbles follow natural K20 faces, regardless of the total', () => {
  const critical = { ...die('K20', 20), position: { x: 2, z: -1 } };
  const hit = summarizeRoll([die('K20', 1), critical], -2);
  assert.equal(hit.outcome, 'crit');
  assert.equal(hit.display, 'Suma: 19 (21-2) ★ KRYTYK!');
  assert.deepEqual(hit.criticalHits, [critical]);

  const fumble = summarizeRoll([die('K20', 1)], 3);
  assert.equal(fumble.outcome, 'fumble');
  assert.equal(fumble.display, 'Suma: 4 (1+3) 💀 PECH!');

  const modifiedTwenty = summarizeRoll([die('K20', 19)], 1);
  assert.equal(modifiedTwenty.outcome, '');
  assert.deepEqual(modifiedTwenty.criticalHits, []);
});

test('history keeps the ten most recent entries in reverse chronological order', () => {
  const history = [];
  for (let value = 1; value <= 12; value++) {
    recordRoll(history, summarizeRoll([die('K12', value)], 0).entry);
  }
  assert.deepEqual(history.map(entry => entry.total), [12, 11, 10, 9, 8, 7, 6, 5, 4, 3]);
});

test('lost dice appear in history and only surviving dice contribute to the roll', () => {
  const partial = summarizeRoll([{ type: 'K10', num: 7, label: '7' }, { type: 'K%', lost: true }], 2);
  assert.equal(partial.display, 'Suma: 9 (7+2) • 🕳️ PRZEPAŚĆ (1)');
  assert.deepEqual(partial.entry, { notation: '1K10+1K%+2', total: 9, detail: 'K10:7, K%:🕳️' });

  const allLost = summarizeRoll([{ type: 'K20', num: 20, lost: true }], -2);
  assert.equal(allLost.display, '🕳️ PRZEPAŚĆ (1)');
  assert.equal(allLost.entry.total, '—');
  assert.deepEqual(allLost.criticalHits, []);
});

test('formatPostRollStatus annotates post-roll drops without altering closed roll data', () => {
  const closed = { display: 'Suma: 12', outcome: '', entry: { total: 12 } };
  assert.equal(formatPostRollStatus(closed, 0, 0), 'Suma: 12');
  assert.equal(formatPostRollStatus(closed, 2, 2), 'Suma: 12 • po rzucie spadło: 2');
  assert.equal(closed.entry.total, 12);
  assert.equal(formatPostRollStatus(null, 1, 1), 'Stan stołu: 🕳️ PRZEPAŚĆ (1)');
  assert.equal(formatPostRollStatus(null, 0, 0), 'Wynik: —');
});

test('formatCockedStatus formats single and multiple ambiguous dice clearly', () => {
  assert.equal(formatCockedStatus([{ type: 'K4' }]), 'Kość przechylona (K4) — ponów rzut');
  assert.equal(
    formatCockedStatus([{ type: 'K10' }, { type: 'K%' }]),
    'Przechylone kości (2: K10, K%) — ponów rzut'
  );
});
