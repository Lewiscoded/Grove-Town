// =============================================================
// materials.js — PSX-style materials + a shared material library.
//
// psxify() makes vertices "snap" to a coarse screen grid, which
// gives the classic PS1 wobble.
//
// mat('logs') returns a shared, textured material by name, so the
// whole game uses one consistent palette. Add new ones to LIBRARY.
// =============================================================

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { tex } from './textures.js';

// One shared uniform for every PSX material, so the wobble can be
// turned down or off from the settings without recompiling.
export const PSX_SNAP = { value: CONFIG.render.vertexSnap };

// snap = false: skip the wobble (big flat ground pieces — snapping
// them makes roads and terrain flicker through each other).
export function psxify(material, snap = true) {
  if (!snap) return material;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSnap = PSX_SNAP;
    shader.vertexShader = 'uniform float uSnap;\n' + shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      if (gl_Position.w > 0.0) {
        vec4 psxPos = gl_Position;
        psxPos.xyz /= psxPos.w;
        vec2 grid = vec2(uSnap * 1.7778, uSnap);
        psxPos.xy = floor(psxPos.xy * grid + 0.5) / grid;
        psxPos.xyz *= psxPos.w;
        gl_Position = psxPos;
      }`
    );
  };
  material.customProgramCacheKey = () => 'psx';
  return material;
}

// Standard lit, flat-shaded material.
export function lambert(color = 0xffffff, opts = {}) {
  const { snap = true, ...rest } = opts;
  return psxify(new THREE.MeshLambertMaterial({ color, flatShading: true, ...rest }), snap);
}

// Unlit material (glowing things: eyes, windows, bulbs).
export function glow(color, opts = {}) {
  return psxify(new THREE.MeshBasicMaterial({ color, ...opts }));
}

// Soft "volumetric" light cone for flashlights and headlights.
// Use with a ConeGeometry (apex at +y). It fades out along its length
// and toward its edges, so it reads as light in the air, not a solid cone.
const BEAM_VERTEX = /* glsl */ `
  uniform float uLength;
  varying float vT;
  varying vec3 vNormalV;
  varying vec3 vViewPos;
  void main() {
    vT = clamp((uLength * 0.5 - position.y) / uLength, 0.0, 1.0); // 0 at the lamp, 1 at the far end
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vViewPos = -mv.xyz;
    vNormalV = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mv;
  }
`;
const BEAM_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vT;
  varying vec3 vNormalV;
  varying vec3 vViewPos;
  void main() {
    float along = pow(1.0 - vT, 2.2);
    float facing = pow(abs(dot(normalize(vNormalV), normalize(vViewPos))), 2.0);
    gl_FragColor = vec4(uColor, uOpacity * along * facing);
  }
`;

export function beamMaterial(color = 0xfff1d6, opacity = 0.3, length = 8) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity }, uLength: { value: length } },
    vertexShader: BEAM_VERTEX,
    fragmentShader: BEAM_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

// ---------- shared library ----------
// [texture name, repeatX, repeatY, tint]
// Box UVs are scaled to world size (see props.box), so repeat 1
// means "one texture tile per UV unit" set by each builder.
const LIBRARY = {
  logs: ['logs', 1, 1, 0xffffff],
  planks: ['planks', 1, 1, 0xffffff],
  darkWood: ['planks', 1, 1, 0x7a6252],
  floor: ['floor', 1, 1, 0xffffff],
  roof: ['shingles', 1, 1, 0xffffff],
  bark: ['bark', 1, 1, 0xffffff],
  metal: ['metal', 1, 1, 0xffffff],
  darkMetal: ['metal', 1, 1, 0x4a4e52],
  rust: ['rust', 1, 1, 0xffffff],
  paint: ['paint', 1, 1, 0xffffff],
  yellowPaint: ['paint', 1, 1, 0xc8a038],
  fabric: ['fabric', 1, 1, 0xffffff],
  quilt: ['quilt', 1, 1, 0xffffff],
  rug: ['rug', 1, 1, 0xffffff],
  rock: ['rock', 1, 1, 0xffffff],
  concrete: ['concrete', 1, 1, 0xffffff],
  dirt: ['dirt', 1, 1, 0xffffff],
  leaves: ['leaves', 1, 1, 0xffffff],
  snow: ['snow', 1, 1, 0xffffff],
  siding: ['siding', 1, 1, 0xffffff],
  asphalt: ['asphalt', 1, 1, 0xffffff],
  palebark: ['palebark', 1, 1, 0xffffff],
};

const made = new Map();

export function mat(name) {
  if (made.has(name)) return made.get(name);
  const def = LIBRARY[name];
  if (!def) throw new Error(`Unknown material "${name}"`);
  const [t, rx, ry, tint] = def;
  const m = lambert(tint, { map: tex(t, rx, ry) });
  made.set(name, m);
  return m;
}

// Shared materials are reused across shifts, so World.dispose()
// must not dispose them. They are tagged here.
export function isShared(material) {
  for (const m of made.values()) if (m === material) return true;
  return false;
}
