import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Quaternion, Vector3 } from 'three';
import { createAllTemplates, DICE_TYPES, readDie } from '../../src/dice.js';

const templates = createAllTemplates();
const up = new Vector3(0, 1, 0);

test('each upward-facing die face is read with its numeric value and original label', () => {
  for (const type of DICE_TYPES.filter(type => type !== 'K4')) {
    const template = templates[type];
    for (const { n, label } of template.faceNormals) {
      const rotation = new Quaternion().setFromUnitVectors(n, up);
      assert.deepEqual(readDie(type, template, rotation), { label, num: Number(label) });
    }
  }
  assert.equal(templates['K%'].faceNormals[0].label, '00');
});

test('K4 uses the upper vertex rather than a face normal', () => {
  const template = templates.K4;
  for (const [index, vertex] of template.verts.entries()) {
    const rotation = new Quaternion().setFromUnitVectors(vertex.clone().normalize(), up);
    const label = String(index + 1);
    assert.deepEqual(readDie('K4', template, rotation), { label, num: index + 1 });
  }
});

test('K12 has twelve planar pentagons and opposite faces sum to thirteen', () => {
  const { shape, verts, faceNormals } = templates.K12;
  assert.equal(shape.faces.length, 12);
  assert.equal(verts.length, 20);
  for (const [index, face] of shape.faces.entries()) {
    assert.equal(new Set(face).size, 5);
    const { n, label } = faceNormals[index];
    const planeOffset = n.dot(verts[face[0]]);
    assert.ok(face.every(vertex => Math.abs(n.dot(verts[vertex]) - planeOffset) < 1e-10));
    assert.ok(verts.every(vertex => n.dot(vertex) <= planeOffset + 1e-10));
    const opposite = faceNormals.find(other => n.dot(other.n) < -1 + 1e-10);
    assert.ok(opposite);
    assert.equal(Number(label) + Number(opposite.label), 13);
  }
});
