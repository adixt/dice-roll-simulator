import * as THREE from 'three';

export const DICE_TYPES = ['K4', 'K6', 'K8', 'K10', 'K12', 'K20', 'K%'];

function computeFlatMargin(vectors) {
  let maxOtherDot = -1;
  const ref = vectors[0];
  for (let i = 1; i < vectors.length; i++) {
    maxOtherDot = Math.max(maxOtherDot, ref.dot(vectors[i]));
  }
  return Math.max(1e-6, 1 - maxOtherDot);
}

function buildPolyTemplate(verts, faces, labels, type, opts = {}) {
  const positions = [], uvs = [], faceNormals = [], polyFaces = [], faceMeta = [];
  const geom = new THREE.BufferGeometry();
  let groupStart = 0;
  faces.forEach((fIdx, fi) => {
    const center = new THREE.Vector3();
    fIdx.forEach(idx => center.add(verts[idx]));
    center.divideScalar(fIdx.length);
    const n = new THREE.Vector3().subVectors(verts[fIdx[1]], verts[fIdx[0]])
      .cross(new THREE.Vector3().subVectors(verts[fIdx[2]], verts[fIdx[0]])).normalize();
    let ordered = [...fIdx];
    if (n.dot(center) < 0) { n.negate(); ordered.reverse(); }
    polyFaces.push(ordered);
    faceNormals.push({ n: n.clone(), label: String(labels[fi]) });
    const refUp = Math.abs(n.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
    const uAxis = new THREE.Vector3().crossVectors(refUp, n).normalize();
    const vAxis = new THREE.Vector3().crossVectors(n, uAxis).normalize();
    let maxR = 0.001;
    const localPts = ordered.map(idx => {
      const d = new THREE.Vector3().subVectors(verts[idx], center);
      const u = d.dot(uAxis), v = d.dot(vAxis);
      maxR = Math.max(maxR, Math.hypot(u, v));
      return [u, v];
    });
    const uvScale = opts.uvScale || 0.44;
    const tris = ordered.length - 2;
    for (let t = 0; t < tris; t++) {
      const tri = [0, t + 1, t + 2];
      for (const k of tri) {
        const v3 = verts[ordered[k]];
        positions.push(v3.x, v3.y, v3.z);
        if (opts.k4VertexVals) {
          const triUV = [[0.5, 0.87], [0.85, 0.26], [0.15, 0.26]][k];
          uvs.push(triUV[0], triUV[1]);
        } else {
          const [lu, lv] = localPts[k];
          uvs.push(0.5 + (lu / maxR) * uvScale, 0.5 + (lv / maxR) * uvScale);
        }
      }
    }
    geom.addGroup(groupStart, tris * 3, fi);
    groupStart += tris * 3;
    faceMeta.push(
      opts.k4VertexVals
        ? { k4Corners: ordered.map(idx => opts.k4VertexVals[idx]) }
        : { label: labels[fi], shape: opts.shape, fontSize: opts.fontSize }
    );
  });
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.computeVertexNormals();
  const hull = Float32Array.from(verts.flatMap(vertex => vertex.toArray()));
  const unitCandidates = opts.k4VertexVals
    ? verts.map(v => v.clone().normalize())
    : faceNormals.map(fn => fn.n);
  const flatMargin = computeFlatMargin(unitCandidates);
  const matCache = {};
  function getMaterials(matKey, makeFaceMaterial) {
    if (!matCache[matKey]) matCache[matKey] = faceMeta.map(fm => makeFaceMaterial(fm.label, type, matKey, fm));
    return matCache[matKey];
  }
  return { geom, hull, faces: polyFaces, faceNormals, verts, k4VertexVals: opts.k4VertexVals || null, flatMargin, getMaterials };
}

function createK4Template() {
  const r4 = 0.88;
  const v4 = [
    new THREE.Vector3(1, 1, 1),
    new THREE.Vector3(1, -1, -1),
    new THREE.Vector3(-1, 1, -1),
    new THREE.Vector3(-1, -1, 1),
  ].map(v => v.normalize().multiplyScalar(r4));
  return buildPolyTemplate(v4, [[0, 1, 2], [0, 3, 1], [0, 2, 3], [1, 3, 2]], [4, 3, 2, 1], 'K4', { k4VertexVals: [1, 2, 3, 4] });
}

function createK6Template() {
  const s6 = 1.02;
  const edges = [-s6 / 2, s6 / 2];
  const k6Cache = {};
  const faceNormals = [
    { n: new THREE.Vector3(1, 0, 0), label: '2' },  { n: new THREE.Vector3(-1, 0, 0), label: '5' },
    { n: new THREE.Vector3(0, 1, 0), label: '1' },  { n: new THREE.Vector3(0, -1, 0), label: '6' },
    { n: new THREE.Vector3(0, 0, 1), label: '3' },  { n: new THREE.Vector3(0, 0, -1), label: '4' },
  ];
  return {
    geom: new THREE.BoxGeometry(s6, s6, s6),
    hull: new Float32Array(edges.flatMap(x => edges.flatMap(y => edges.flatMap(z => [x, y, z])))),
    faceNormals,
    flatMargin: computeFlatMargin(faceNormals.map(fn => fn.n)),
    getMaterials(matKey, makeFaceMaterial) {
      if (!k6Cache[matKey]) k6Cache[matKey] = [2, 5, 1, 6, 3, 4].map(val => makeFaceMaterial(val, 'K6', matKey, { k6Pips: val }));
      return k6Cache[matKey];
    },
  };
}

function createK8Template() {
  const r8 = 0.88;
  const v8 = [
    new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0),
    new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -1, 0),
    new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1),
  ].map(v => v.multiplyScalar(r8));
  return buildPolyTemplate(
    v8,
    [[0, 2, 4], [4, 2, 1], [1, 2, 5], [5, 2, 0], [0, 4, 3], [4, 1, 3], [1, 5, 3], [5, 0, 3]],
    [1, 3, 5, 7, 2, 4, 6, 8],
    'K8',
    { fontSize: 110, uvScale: 0.42 }
  );
}

function createK10Template(labels, type, fontSize) {
  const H = 0.92, R = 0.86;
  const h = H * (1 - Math.cos(Math.PI / 5)) / (1 + Math.cos(Math.PI / 5));
  const verts = [new THREE.Vector3(0, H, 0), new THREE.Vector3(0, -H, 0)];
  for (let i = 0; i < 5; i++) {
    const a = (i * 2 * Math.PI) / 5;
    verts.push(new THREE.Vector3(R * Math.cos(a), h, R * Math.sin(a)));
  }
  for (let i = 0; i < 5; i++) {
    const a = ((i + 0.5) * 2 * Math.PI) / 5;
    verts.push(new THREE.Vector3(R * Math.cos(a), -h, R * Math.sin(a)));
  }
  const faces = [];
  for (let i = 0; i < 5; i++) faces.push([0, 2 + ((i + 1) % 5), 7 + i, 2 + i]);
  for (let i = 0; i < 5; i++) faces.push([1, 7 + i, 2 + ((i + 1) % 5), 7 + ((i + 1) % 5)]);
  return buildPolyTemplate(verts, faces, labels, type, { fontSize, uvScale: 0.44 });
}

function createK12Template() {
  const phi = (1 + Math.sqrt(5)) / 2;
  const invPhi = 1 / phi;
  const r12 = 0.52;
  const v12 = [];
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) v12.push(new THREE.Vector3(sx, sy, sz));
    }
  }
  for (const s1 of [-1, 1]) {
    for (const s2 of [-1, 1]) {
      v12.push(new THREE.Vector3(0, s1 * phi, s2 * invPhi));
      v12.push(new THREE.Vector3(s2 * invPhi, 0, s1 * phi));
      v12.push(new THREE.Vector3(s1 * phi, s2 * invPhi, 0));
    }
  }
  v12.forEach(v => v.multiplyScalar(r12));

  const n12Pairs = [
    new THREE.Vector3(0, 1, phi), new THREE.Vector3(0, -1, phi),
    new THREE.Vector3(phi, 0, 1), new THREE.Vector3(-phi, 0, 1),
    new THREE.Vector3(1, phi, 0), new THREE.Vector3(-1, phi, 0),
  ];
  const f12 = [], l12 = [];
  n12Pairs.forEach((bn, pi) => {
    for (const [sign, val] of [[1, pi + 1], [-1, 12 - pi]]) {
      const n = bn.clone().multiplyScalar(sign).normalize();
      const top5 = v12.map((v, idx) => ({ idx, d: v.dot(n) }))
        .sort((a, b) => b.d - a.d).slice(0, 5).map(o => o.idx);
      const center = new THREE.Vector3();
      top5.forEach(idx => center.add(v12[idx]));
      center.divideScalar(5);
      const ref = Math.abs(n.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
      const uAx = new THREE.Vector3().crossVectors(ref, n).normalize();
      const vAx = new THREE.Vector3().crossVectors(n, uAx).normalize();
      top5.sort((a, b) =>
        Math.atan2(v12[a].clone().sub(center).dot(vAx), v12[a].clone().sub(center).dot(uAx)) -
        Math.atan2(v12[b].clone().sub(center).dot(vAx), v12[b].clone().sub(center).dot(uAx))
      );
      f12.push(top5);
      l12.push(val);
    }
  });
  return buildPolyTemplate(v12, f12, l12, 'K12', { shape: 'pent', fontSize: 96, uvScale: 0.44 });
}

function createK20Template() {
  const phi = (1 + Math.sqrt(5)) / 2;
  const r20 = 0.52;
  const v20 = [
    [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
    [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
    [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1],
  ].map(([x, y, z]) => new THREE.Vector3(x, y, z).multiplyScalar(r20));
  const f20 = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];
  return buildPolyTemplate(
    v20,
    f20,
    [20, 2, 12, 8, 14, 18, 4, 16, 6, 10, 1, 19, 9, 13, 7, 3, 17, 5, 15, 11],
    'K20',
    { fontSize: 100, uvScale: 0.42 }
  );
}

export function createAllTemplates() {
  return {
    K4: createK4Template(),
    K6: createK6Template(),
    K8: createK8Template(),
    K10: createK10Template(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'], 'K10', 106),
    'K%': createK10Template(['00', '10', '20', '30', '40', '50', '60', '70', '80', '90'], 'K%', 90),
    K12: createK12Template(),
    K20: createK20Template(),
  };
}

export function readDie(type, template, quaternion) {
  if (type === 'K4') {
    let bestY = -999, val = 1;
    template.verts.forEach((v, i) => {
      const wy = v.clone().applyQuaternion(quaternion).y;
      if (wy > bestY) { bestY = wy; val = template.k4VertexVals[i]; }
    });
    return { label: String(val), num: val };
  }
  const up = new THREE.Vector3(0, 1, 0);
  let best = -2, label = '1';
  for (const fn of template.faceNormals) {
    const dp = fn.n.clone().applyQuaternion(quaternion).dot(up);
    if (dp > best) { best = dp; label = fn.label; }
  }
  return { label, num: Number(label) };
}

export function inspectDieReading(type, template, quaternion, support = null) {
  const up = new THREE.Vector3(0, 1, 0);
  const candidates = type === 'K4'
    ? template.verts.map((v, i) => ({
      dot: v.clone().normalize().applyQuaternion(quaternion).dot(up),
      label: String(template.k4VertexVals[i]),
    }))
    : template.faceNormals.map(fn => ({
      dot: fn.n.clone().applyQuaternion(quaternion).dot(up),
      label: fn.label,
    }));

  candidates.sort((a, b) => b.dot - a.dot);
  const first = candidates[0];
  const second = candidates[1] ?? { dot: -1, label: first.label };
  const topDot = Math.min(1, Math.max(-1, first.dot));
  const secondDot = Math.min(1, Math.max(-1, second.dot));
  const margin = topDot - secondDot;
  const flatMargin = template.flatMargin ?? 0.5;
  const marginRatio = margin / flatMargin;
  const tiltDeg = Math.acos(topDot) * 180 / Math.PI;
  const supportStable = support ? Boolean(support.stable) : true;

  let ambiguous = false;
  let reason = null;
  if (marginRatio < 0.35) {
    ambiguous = true;
    reason = 'margin';
  } else if (tiltDeg > 22) {
    ambiguous = true;
    reason = 'tilt';
  } else if (support && !support.stable && (tiltDeg > 12 || support.overOpening || support.elevated)) {
    ambiguous = true;
    reason = 'support';
  }

  return {
    label: first.label,
    num: Number(first.label),
    secondLabel: second.label,
    topDot,
    secondDot,
    margin,
    flatMargin,
    marginRatio,
    tiltDeg,
    supportStable,
    ambiguous,
    reason,
  };
}
