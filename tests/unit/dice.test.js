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

test('K6 opposite faces sum to seven and polyhedra expose expected face counts and labels', () => {
  const k6Normals = templates.K6.faceNormals;
  assert.equal(k6Normals.length, 6);
  for (const { n, label } of k6Normals) {
    const opposite = k6Normals.find(other => n.dot(other.n) < -1 + 1e-10);
    assert.ok(opposite);
    assert.equal(Number(label) + Number(opposite.label), 7);
  }

  const expectedLabels = {
    K8: ['1', '2', '3', '4', '5', '6', '7', '8'],
    K10: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'],
    'K%': ['00', '10', '20', '30', '40', '50', '60', '70', '80', '90'],
    K20: Array.from({ length: 20 }, (_, i) => String(i + 1)),
  };
  for (const [type, labels] of Object.entries(expectedLabels)) {
    const actual = templates[type].faceNormals.map(f => f.label).sort((a, b) => Number(a) - Number(b));
    assert.equal(actual.length, labels.length);
    assert.deepEqual(actual, labels);
  }
});

test('getMaterials caches generated face materials per material key', () => {
  const localTemplates = createAllTemplates();
  for (const type of ['K6', 'K20']) {
    const template = localTemplates[type];
    let calls = 0;
    const factory = (label, dieType, matKey) => {
      calls++;
      return { label, dieType, matKey };
    };
    const first = template.getMaterials('acrylic', factory);
    const afterFirst = calls;
    const second = template.getMaterials('acrylic', factory);
    assert.equal(first, second);
    assert.equal(calls, afterFirst);
    assert.equal(afterFirst, template.faceNormals.length);

    template.getMaterials('metal', factory);
    assert.equal(calls, afterFirst * 2);
  }
});
