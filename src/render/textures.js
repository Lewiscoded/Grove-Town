// =============================================================
// textures.js — tiny pixel textures generated in code.
// No image files needed: each texture is drawn on a small canvas
// and shown with "nearest" filtering so it stays crunchy.
// =============================================================

import * as THREE from 'three';
import { createRng } from '../utils/rng.js';

function toTexture(canvas, repeat) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Noisy colour texture. `planks` draws dark horizontal lines (wood).
export function noiseTexture({ base = '#555555', variance = 0.18, size = 32, repeat = [1, 1], planks = 0, seed = 1 } = {}) {
  const rng = createRng(seed);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = new THREE.Color(base);
  const img = ctx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let k = 1 + (rng() - 0.5) * 2 * variance;
      if (planks > 0 && y % Math.floor(size / planks) === 0) k *= 0.45;
      const i = (y * size + x) * 4;
      img.data[i] = Math.min(255, c.r * 255 * k);
      img.data[i + 1] = Math.min(255, c.g * 255 * k);
      img.data[i + 2] = Math.min(255, c.b * 255 * k);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(canvas, repeat);
}

// Claw marks the entity leaves on hiding spots it has learned about.
export function clawTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext('2d');
  ctx.strokeStyle = '#3a0504';
  ctx.lineWidth = 2;
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(6 + i * 6, 3);
    ctx.lineTo(2 + i * 6, 29);
    ctx.stroke();
  }
  const tex = toTexture(canvas, [1, 1]);
  return tex;
}
