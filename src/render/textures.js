// =============================================================
// textures.js — pixel textures drawn in code (no image files).
// Each texture is painted on a small canvas (32–128px) and shown
// with "nearest" filtering so it stays crunchy like a PS1 game.
//
//   tex('planks', 2, 1)  -> cached texture, repeated 2x1
//   signTexture(lines)   -> a painted wooden sign with text
// =============================================================

import * as THREE from 'three';
import { createRng } from '../utils/rng.js';

const cache = new Map();

function toTexture(canvas) {
  const t = new THREE.CanvasTexture(canvas);
  t.magFilter = THREE.NearestFilter;
  // Crisp pixels up close, but mipmapped in the distance: without
  // this, far-away textures shimmer and sparkle as you move.
  t.minFilter = THREE.NearestMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeCanvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

// Fill every pixel with `base` colour plus random brightness noise.
// (Colours are read as plain sRGB numbers on purpose: going through
//  THREE.Color would convert them to linear and darken the texture twice.)
function noiseFill(ctx, w, h, base, variance, rng) {
  const n = parseInt(base.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const img = ctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const k = 1 + (rng() - 0.5) * 2 * variance;
    img.data[i * 4] = Math.min(255, r * k);
    img.data[i * 4 + 1] = Math.min(255, g * k);
    img.data[i * 4 + 2] = Math.min(255, b * k);
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

function speckle(ctx, w, h, color, count, rng, size = 1) {
  ctx.fillStyle = color;
  for (let i = 0; i < count; i++) ctx.fillRect(Math.floor(rng() * w), Math.floor(rng() * h), size, size);
}

// ---------- the texture painters ----------

const PAINTERS = {
  snow(ctx, s, rng) {
    noiseFill(ctx, s, s, '#dfe4ea', 0.06, rng);
    speckle(ctx, s, s, '#c4ccd6', 120, rng);
    speckle(ctx, s, s, '#f4f6f8', 80, rng);
  },
  // Painted clapboard siding (staff houses all look the same)
  siding(ctx, s, rng) {
    noiseFill(ctx, s, s, '#a8aca4', 0.06, rng);
    const n = 8;
    for (let i = 0; i < n; i++) {
      const y = Math.floor((i * s) / n);
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(0, y + s / n - 1, s, 1);
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(0, y, s, 1);
    }
    speckle(ctx, s, s, 'rgba(60,50,40,0.25)', 50, rng, 1); // grime
  },
  asphalt(ctx, s, rng) {
    noiseFill(ctx, s, s, '#4a4c4e', 0.2, rng);
    speckle(ctx, s, s, '#5c5e62', 120, rng);
    speckle(ctx, s, s, '#8a8e94', 22, rng, 1); // road salt
  },
  // Pale bark of the grove trees (not from anywhere inside the walls)
  palebark(ctx, s, rng) {
    noiseFill(ctx, s, s, '#d6d2c6', 0.1, rng);
    for (let i = 0; i < 18; i++) {
      ctx.fillStyle = 'rgba(40,20,20,0.55)';
      ctx.fillRect(Math.floor(rng() * s), Math.floor(rng() * s), 4 + Math.floor(rng() * 6), 1);
    }
    speckle(ctx, s, s, 'rgba(90,20,20,0.4)', 30, rng, 1);
  },
  grass(ctx, s, rng) {
    noiseFill(ctx, s, s, '#5c7044', 0.3, rng);
    speckle(ctx, s, s, '#7a8c58', 140, rng);
    speckle(ctx, s, s, '#3a4a2c', 120, rng);
    speckle(ctx, s, s, '#8a7650', 30, rng); // dead leaves
  },
  dirt(ctx, s, rng) {
    noiseFill(ctx, s, s, '#86705a', 0.25, rng);
    speckle(ctx, s, s, '#5a4a3a', 90, rng);
    speckle(ctx, s, s, '#a89480', 40, rng, 2); // pebbles
  },
  bark(ctx, s, rng) {
    noiseFill(ctx, s, s, '#6e5644', 0.25, rng);
    for (let x = 0; x < s; x += 2 + Math.floor(rng() * 3)) {
      ctx.fillStyle = rng() < 0.5 ? 'rgba(20,12,8,0.6)' : 'rgba(80,60,44,0.35)';
      ctx.fillRect(x, 0, 1, s);
    }
  },
  // Horizontal round logs (log cabin walls)
  logs(ctx, s, rng) {
    noiseFill(ctx, s, s, '#9c7450', 0.16, rng);
    const band = s / 4;
    for (let i = 0; i < 4; i++) {
      const y = i * band;
      const g = ctx.createLinearGradient(0, y, 0, y + band);
      g.addColorStop(0, 'rgba(255,220,170,0.15)');
      g.addColorStop(0.5, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(0,0,0,0.55)');
      ctx.fillStyle = g;
      ctx.fillRect(0, y, s, band);
      ctx.fillStyle = 'rgba(10,6,4,0.8)';
      ctx.fillRect(0, y + band - 1, s, 1);
    }
    for (let i = 0; i < 26; i++) {
      ctx.fillStyle = 'rgba(30,18,10,0.35)';
      ctx.fillRect(Math.floor(rng() * s), Math.floor(rng() * s), 4 + Math.floor(rng() * 8), 1);
    }
  },
  planks(ctx, s, rng) {
    noiseFill(ctx, s, s, '#8e6a48', 0.15, rng);
    const n = 6;
    for (let i = 0; i < n; i++) {
      const y = Math.floor((i * s) / n);
      ctx.fillStyle = `rgba(${rng() < 0.5 ? '0,0,0' : '255,230,190'},${0.06 + rng() * 0.08})`;
      ctx.fillRect(0, y, s, s / n);
      ctx.fillStyle = 'rgba(12,8,4,0.85)';
      ctx.fillRect(0, y, s, 1);
      const seam = Math.floor(rng() * s);
      ctx.fillRect(seam, y, 1, s / n);
      ctx.fillStyle = 'rgba(160,160,150,0.7)'; // nails
      ctx.fillRect((seam + 3) % s, y + 2, 1, 1);
    }
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = 'rgba(30,18,10,0.3)';
      ctx.fillRect(Math.floor(rng() * s), Math.floor(rng() * s), 3 + Math.floor(rng() * 6), 1);
    }
  },
  floor(ctx, s, rng) {
    PAINTERS.planks(ctx, s, rng);
    ctx.fillStyle = 'rgba(20,14,10,0.35)';
    ctx.fillRect(0, 0, s, s);
    speckle(ctx, s, s, 'rgba(0,0,0,0.4)', 60, rng, 2); // grime
  },
  shingles(ctx, s, rng) {
    noiseFill(ctx, s, s, '#5e5854', 0.22, rng);
    const rows = 8, w = s / 4;
    for (let r = 0; r < rows; r++) {
      const y = (r * s) / rows;
      const off = r % 2 ? w / 2 : 0;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(0, y, s, 1);
      for (let x = -w; x < s; x += w) ctx.fillRect(x + off, y, 1, s / rows);
      ctx.fillStyle = `rgba(60,80,40,${rng() * 0.25})`; // moss
      ctx.fillRect(Math.floor(rng() * s), y + 1, 6, 2);
    }
  },
  metal(ctx, s, rng) {
    noiseFill(ctx, s, s, '#8a9094', 0.12, rng);
    for (let y = 0; y < s; y += 2) {
      ctx.fillStyle = 'rgba(255,255,255,0.03)';
      ctx.fillRect(0, y, s, 1);
    }
    speckle(ctx, s, s, 'rgba(110,60,30,0.6)', 30, rng, 2);
  },
  rust(ctx, s, rng) {
    noiseFill(ctx, s, s, '#8e5634', 0.3, rng);
    speckle(ctx, s, s, '#3a1a0c', 120, rng, 2);
    speckle(ctx, s, s, '#8a5a38', 60, rng);
  },
  paint(ctx, s, rng) {
    // Off-white vehicle paint with rust streaks
    noiseFill(ctx, s, s, '#b9b5a8', 0.08, rng);
    for (let i = 0; i < 6; i++) {
      const x = Math.floor(rng() * s);
      const g = ctx.createLinearGradient(0, s * 0.4, 0, s);
      g.addColorStop(0, 'rgba(110,60,30,0)');
      g.addColorStop(1, 'rgba(110,60,30,0.5)');
      ctx.fillStyle = g;
      ctx.fillRect(x, s * 0.4, 2, s * 0.6);
    }
    speckle(ctx, s, s, 'rgba(60,40,30,0.5)', 40, rng);
  },
  fabric(ctx, s, rng) {
    noiseFill(ctx, s, s, '#7e4a44', 0.15, rng);
    for (let i = 0; i < s; i += 4) {
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(i, 0, 1, s);
      ctx.fillRect(0, i, s, 1);
    }
  },
  quilt(ctx, s, rng) {
    const colors = ['#8a5a44', '#5a6a82', '#9a8456', '#7a4440'];
    const n = 4, c = s / n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      ctx.fillStyle = colors[Math.floor(rng() * colors.length)];
      ctx.fillRect(x * c, y * c, c, c);
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.fillRect(x * c, y * c, c, 1);
      ctx.fillRect(x * c, y * c, 1, c);
    }
    speckle(ctx, s, s, 'rgba(255,255,255,0.08)', 60, rng);
  },
  rug(ctx, s, rng) {
    noiseFill(ctx, s, s, '#7e3a32', 0.15, rng);
    ctx.strokeStyle = '#a07a3a';
    ctx.strokeRect(3, 3, s - 6, s - 6);
    ctx.strokeRect(7, 7, s - 14, s - 14);
    ctx.fillStyle = '#2a3a4a';
    ctx.fillRect(s / 2 - 5, s / 2 - 5, 10, 10);
  },
  rock(ctx, s, rng) {
    noiseFill(ctx, s, s, '#8a8a82', 0.25, rng);
    speckle(ctx, s, s, '#5e7046', 50, rng, 2);
    speckle(ctx, s, s, '#5a5a54', 80, rng);
  },
  concrete(ctx, s, rng) {
    noiseFill(ctx, s, s, '#8e8c86', 0.15, rng);
    speckle(ctx, s, s, '#4a4844', 80, rng);
  },
  leaves(ctx, s, rng) {
    noiseFill(ctx, s, s, '#3e5a3a', 0.35, rng);
    speckle(ctx, s, s, '#56784e', 120, rng);
    speckle(ctx, s, s, '#22341e', 120, rng);
  },
};

const SIZES = { grass: 64, dirt: 64, logs: 64, planks: 64, floor: 64, shingles: 64, quilt: 32, rug: 32, snow: 64, siding: 64, asphalt: 64 };

// Cached, repeated texture by name.
export function tex(name, rx = 1, ry = 1) {
  const key = `${name}:${rx}:${ry}`;
  if (cache.has(key)) return cache.get(key);
  const base = baseTexture(name);
  const t = base.clone();
  t.repeat.set(rx, ry);
  t.needsUpdate = true;
  cache.set(key, t);
  return t;
}

function baseTexture(name) {
  const key = `base:${name}`;
  if (cache.has(key)) return cache.get(key);
  const size = SIZES[name] || 32;
  const [canvas, ctx] = makeCanvas(size);
  PAINTERS[name](ctx, size, createRng(name.length * 977 + size));
  const t = toTexture(canvas);
  cache.set(key, t);
  return t;
}

// ---------- special textures ----------

// A grass tuft with transparent background (for crossed-quad grass).
export function grassTuftTexture() {
  if (cache.has('tuft')) return cache.get('tuft');
  const [canvas, ctx] = makeCanvas(32);
  const rng = createRng(42);
  for (let i = 0; i < 14; i++) {
    const x = 4 + rng() * 24;
    const h = 10 + rng() * 20;
    const lean = (rng() - 0.5) * 8;
    ctx.strokeStyle = ['#6a8450', '#4e6640', '#7e8a54', '#8a8050'][Math.floor(rng() * 4)];
    ctx.lineWidth = 1 + Math.floor(rng() * 2);
    ctx.beginPath();
    ctx.moveTo(x, 32);
    ctx.lineTo(x + lean, 32 - h);
    ctx.stroke();
  }
  const t = toTexture(canvas);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  cache.set('tuft', t);
  return t;
}

// Soft round blob (fog puffs, glows, fireflies).
export function softDotTexture() {
  if (cache.has('dot')) return cache.get('dot');
  const [canvas, ctx] = makeCanvas(32);
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  cache.set('dot', t);
  return t;
}

// The moon, with a cratered face and a halo.
export function moonTexture() {
  const [canvas, ctx] = makeCanvas(64);
  const rng = createRng(7);
  const halo = ctx.createRadialGradient(32, 32, 8, 32, 32, 32);
  halo.addColorStop(0, 'rgba(200,210,230,0.5)');
  halo.addColorStop(1, 'rgba(200,210,230,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = '#d8dce0';
  ctx.beginPath();
  ctx.arc(32, 32, 11, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 9; i++) {
    ctx.fillStyle = 'rgba(120,125,135,0.55)';
    ctx.beginPath();
    ctx.arc(26 + rng() * 12, 26 + rng() * 12, 1 + rng() * 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
  const t = new THREE.CanvasTexture(canvas);
  t.magFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Painted wooden sign. lines = ['RANGER', 'STATION 07']
export function signTexture(lines, { bg = '#3a2a1a', fg = '#d8c8a0', w = 128, h = 64 } = {}) {
  const [canvas, ctx] = makeCanvas(w, h);
  const rng = createRng(lines.join('').length * 31);
  noiseFill(ctx, w, h, bg, 0.2, rng);
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(0, 0, w, 2);
  ctx.fillRect(0, h - 2, w, 2);
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const size = Math.floor(h / (lines.length + 1));
  ctx.font = `bold ${size}px monospace`;
  lines.forEach((line, i) => ctx.fillText(line, w / 2, (h * (i + 1)) / (lines.length + 1)));
  speckle(ctx, w, h, 'rgba(0,0,0,0.35)', 120, rng);
  return toTexture(canvas);
}

// Paper with scribbles (wall notes, maps, calendars).
export function paperTexture(kind = 'note') {
  const [canvas, ctx] = makeCanvas(32, 40);
  const rng = createRng(kind.length * 13);
  noiseFill(ctx, 32, 40, '#cfc6a8', 0.08, rng);
  ctx.fillStyle = 'rgba(40,40,60,0.6)';
  if (kind === 'map') {
    ctx.strokeStyle = 'rgba(60,90,60,0.7)';
    for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.arc(16, 20, 4 + i * 3, 0, 6.28); ctx.stroke(); }
    ctx.fillStyle = 'rgba(160,20,20,0.9)';
    ctx.fillRect(20, 12, 2, 2);
  } else if (kind === 'calendar') {
    ctx.fillStyle = 'rgba(140,30,30,0.8)';
    ctx.fillRect(0, 0, 32, 7);
    ctx.fillStyle = 'rgba(40,40,40,0.5)';
    for (let y = 10; y < 38; y += 5) for (let x = 2; x < 30; x += 4) ctx.fillRect(x, y, 2, 2);
    ctx.strokeStyle = 'rgba(160,20,20,0.9)';
    ctx.strokeRect(13, 24, 6, 5); // circled date
  } else {
    for (let y = 5; y < 36; y += 4) ctx.fillRect(3, y, 14 + rng() * 12, 1);
  }
  return toTexture(canvas);
}

// Claw marks the entity leaves on hiding spots it has learned about.
export function clawTexture() {
  const [canvas, ctx] = makeCanvas(32);
  ctx.strokeStyle = '#2a0403';
  ctx.lineWidth = 2;
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(6 + i * 6, 3);
    ctx.lineTo(2 + i * 6, 29);
    ctx.stroke();
  }
  return toTexture(canvas);
}

// Name tag that floats over other players.
export function nameTagTexture(name, color) {
  const [canvas, ctx] = makeCanvas(128, 32);
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(0, 4, 128, 24);
  ctx.fillStyle = color;
  ctx.fillRect(0, 4, 4, 24);
  ctx.fillStyle = '#e8e2d0';
  ctx.font = 'bold 16px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name.toUpperCase(), 66, 16);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
