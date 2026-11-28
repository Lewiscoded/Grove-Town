// =============================================================
// materials.js — PSX-style materials.
// psxify() makes vertices "snap" to a coarse grid on screen,
// which gives the classic PS1 wobble. Use lambert() for almost
// everything so the whole game shares the same look.
// =============================================================

import * as THREE from 'three';
import { CONFIG } from '../config.js';

export function psxify(material, snap = CONFIG.render.vertexSnap) {
  const s = snap.toFixed(1);
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      if (gl_Position.w > 0.0) {
        vec4 psxPos = gl_Position;
        psxPos.xyz /= psxPos.w;
        psxPos.xy = floor(psxPos.xy * ${s}) / ${s};
        psxPos.xyz *= psxPos.w;
        gl_Position = psxPos;
      }`
    );
  };
  material.customProgramCacheKey = () => 'psx' + s;
  return material;
}

// Standard lit, flat-shaded material.
export function lambert(color = 0xffffff, opts = {}) {
  return psxify(new THREE.MeshLambertMaterial({ color, flatShading: true, ...opts }));
}

// Unlit material (glowing things: eyes, windows, bulbs).
export function glow(color, opts = {}) {
  return psxify(new THREE.MeshBasicMaterial({ color, ...opts }));
}
