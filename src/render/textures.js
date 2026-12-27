import * as THREE from 'three';
import { DICE_COLORS, DICE_MATERIALS_CFG, PIP_LAYOUT, TABLE_SKINS_CFG } from '../config.js';

export function makeTableTexture(skinKey) {
  const s = TABLE_SKINS_CFG[skinKey];
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(256, 256, 30, 256, 256, 360);
  g.addColorStop(0, s.c1);
  g.addColorStop(1, s.c2);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);

  if (skinKey === 'oak') {
    ctx.strokeStyle = 'rgba(25,12,4,0.22)';
    for (let y = 0; y < 512; y += 6) {
      ctx.lineWidth = 1 + Math.random() * 2;
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 0; x <= 512; x += 64) ctx.lineTo(x, y + Math.sin(x * 0.02 + y * 0.05) * 4);
      ctx.stroke();
    }
  } else if (skinKey === 'stone') {
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = 3;
    for (let y = 0; y < 512; y += 128) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(512, y);
      ctx.stroke();
    }
    for (let x = 0; x < 512; x += 128) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 512);
      ctx.stroke();
    }
  } else if (skinKey === 'ice') {
    ctx.strokeStyle = 'rgba(255,255,255,0.32)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 16; i++) {
      ctx.beginPath();
      const x0 = Math.random() * 512;
      const y0 = Math.random() * 512;
      ctx.moveTo(x0, y0);
      ctx.lineTo(x0 + (Math.random() - 0.5) * 160, y0 + (Math.random() - 0.5) * 160);
      ctx.stroke();
    }
  }

  const img = ctx.getImageData(0, 0, 512, 512);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * s.noise;
    img.data[i] += n;
    img.data[i + 1] += n;
    img.data[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);

  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 2);
  return t;
}

export function makeFacePBR(label, type, matKey, opts = {}) {
  const basePalette = DICE_COLORS[type];
  const mcfg = DICE_MATERIALS_CFG[matKey];
  const bg = mcfg.tint || basePalette.bg;
  const fg = matKey === 'obsidian' ? '#ff9d2e' : (matKey === 'metal' ? '#1c1917' : basePalette.fg);

  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  const b = document.createElement('canvas');
  b.width = b.height = 256;
  const bctx = b.getContext('2d');
  const em = matKey === 'obsidian' ? document.createElement('canvas') : null;
  const ectx = em ? (em.width = em.height = 256, em.getContext('2d')) : null;

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 256);
  bctx.fillStyle = '#ffffff';
  bctx.fillRect(0, 0, 256, 256);
  if (ectx) {
    ectx.fillStyle = '#000000';
    ectx.fillRect(0, 0, 256, 256);
  }

  if (opts.k6Pips) {
    for (const [px, py] of PIP_LAYOUT[opts.k6Pips]) {
      const x = px * 256, y = py * 256, r = 23;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = (opts.k6Pips === 1 && matKey !== 'obsidian') ? '#b91c1c' : fg;
      ctx.fill();
      if (ectx) {
        ectx.beginPath();
        ectx.arc(x, y, r, 0, Math.PI * 2);
        ectx.fillStyle = '#ff6a00';
        ectx.fill();
      }
      const bgGrad = bctx.createRadialGradient(x, y, 2, x, y, r);
      bgGrad.addColorStop(0, '#000');
      bgGrad.addColorStop(1, '#fff');
      bctx.beginPath();
      bctx.arc(x, y, r, 0, Math.PI * 2);
      bctx.fillStyle = bgGrad;
      bctx.fill();
    }
  } else if (opts.k4Corners) {
    const pts = [[128, 34], [216, 188], [40, 188]];
    pts.forEach(([x, y], i) => {
      const ang = Math.atan2(128 - y, 128 - x) - Math.PI / 2;
      const targets = [[ctx, fg], [bctx, '#202020']];
      if (ectx) targets.push([ectx, '#ff6a00']);
      for (const [t, col] of targets) {
        t.save();
        t.translate(x, y);
        t.rotate(ang);
        t.fillStyle = col;
        t.font = '900 54px system-ui, sans-serif';
        t.textAlign = 'center';
        t.textBaseline = 'middle';
        t.fillText(String(opts.k4Corners[i]), 0, 22);
        t.restore();
      }
    });
  } else {
    if (opts.shape === 'pent') {
      ctx.beginPath();
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
        const x = 128 + Math.cos(a) * 108;
        const y = 128 + Math.sin(a) * 108;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.strokeStyle = fg;
      ctx.lineWidth = 4;
      ctx.globalAlpha = 0.35;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    const fs = opts.fontSize || 106;
    const targets = [[ctx, fg], [bctx, '#202020']];
    if (ectx) targets.push([ectx, '#ff6a00']);
    for (const [t, col] of targets) {
      t.fillStyle = col;
      t.font = `900 ${fs}px system-ui, sans-serif`;
      t.textAlign = 'center';
      t.textBaseline = 'middle';
      t.fillText(String(label), 128, 134);
      if (String(label) === '6' || String(label) === '9') t.fillRect(100, 184, 56, 8);
    }
  }

  return new THREE.MeshPhysicalMaterial({
    map: new THREE.CanvasTexture(c),
    bumpMap: new THREE.CanvasTexture(b),
    bumpScale: 0.038,
    emissive: new THREE.Color(mcfg.emissive),
    emissiveMap: em ? new THREE.CanvasTexture(em) : null,
    emissiveIntensity: mcfg.emissiveIntensity,
    metalness: mcfg.metalness,
    roughness: mcfg.roughness,
    clearcoat: mcfg.clearcoat,
    clearcoatRoughness: 0.12,
    transmission: mcfg.transmission,
    thickness: mcfg.transmission > 0 ? 0.9 : 0,
    ior: 1.5,
  });
}
