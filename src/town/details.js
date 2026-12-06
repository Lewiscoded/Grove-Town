// =============================================================
// details.js — the extra polish layer on top of the town:
//   · soft contact shadows under buildings (fake ambient occlusion)
//   · snow drifted against walls, icicles along the eaves
//   · light cones + halos on streetlights, halos on lit windows
//   · chimney smoke
// World.js switches the lights/halos/smoke per time of day.
// =============================================================

import * as THREE from 'three';
import { lambert, mat, beamMaterial } from '../render/materials.js';
import { softDotTexture } from '../render/textures.js';
import { createRng } from '../utils/rng.js';
import { mergeGeometries, jitter } from '../utils/geometry.js';
import { UNITS, BUILDINGS, EMPTY_LOT } from './layout.js';

// Soft dark rectangle texture (blurred box) for contact shadows
function aoTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.filter = 'blur(7px)';
  g.fillStyle = '#fff';
  g.fillRect(12, 12, 40, 40);
  const t = new THREE.CanvasTexture(c);
  return t;
}

export function buildDetails(ctx, town) {
  const out = { streetCones: [], halos: [], windowHalos: {}, smoke: null };
  const rng = createRng(909);

  // ---------- contact shadows ----------
  const aoMat = new THREE.MeshBasicMaterial({
    color: 0x000000, alphaMap: aoTexture(), transparent: true, opacity: 0.55, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
  });
  const ao = (x, z, w, d, rot = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.55, d * 1.55), aoMat);
    m.rotation.set(-Math.PI / 2, 0, rot);
    m.position.set(x, 0.04, z);
    m.userData.noCast = m.userData.noReceive = true;
    m.renderOrder = 1;
    ctx.scene.add(m);
  };
  for (const u of UNITS) ao(u.x, u.z, 10.6, 8.6);
  ao(EMPTY_LOT.x, EMPTY_LOT.z, 10.4, 8.4);
  for (const b of Object.values(BUILDINGS)) ao(b.x, b.z, b.w, b.d);
  for (const [x, z] of [[36, -14], [42, -14], [48, -14]]) ao(x, z - 0.3, 2.4, 5.6);
  ao(54, -22, 2.7, 10.4);
  for (const u of UNITS) if (Number(u.num[0]) % 2 === 1) ao(u.x + (u.facing === 'east' ? -1 : 1) * 6.8, u.z - 2.2, 2.3, 2.1);

  // ---------- snow drifts + icicles (merged into two meshes) ----------
  const drifts = [], icicles = [];
  const driftAlong = (ax, az, bx, bz, size = 0.7) => {
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 1.3));
    for (let i = 0; i <= n; i++) {
      const g = new THREE.IcosahedronGeometry(size * (0.6 + rng() * 0.6), 0);
      jitter(g, 0.12, rng);
      g.scale(1.3, 0.45, 1.3);
      g.translate(ax + ((bx - ax) * i) / n, 0.05, az + ((bz - az) * i) / n);
      drifts.push(g);
    }
  };
  for (const u of UNITS) {
    const s = u.facing === 'west' ? -1 : 1;
    const W = (lx, lz) => [u.x + s * lx, u.z + s * lz];
    // along the side and back walls (the front has the path)
    // (kept far enough out that none pokes through into Unit 333's rooms)
    driftAlong(...W(-5.4, -4.65), ...W(5.4, -4.65), 0.45);
    driftAlong(...W(-5.4, 4.65), ...W(5.4, 4.65), 0.45);
    driftAlong(...W(-5.65, -4.4), ...W(-5.65, 4.4), 0.45);
    driftAlong(...W(5.65, -4.2), ...W(5.65, -1.6), 0.4);
    driftAlong(...W(5.65, 1.6), ...W(5.65, 4.2), 0.4);
    // icicles hang off both long eaves
    for (const side of [-1, 1]) {
      for (let lx = -5.2; lx <= 5.2; lx += 0.28 + rng() * 0.3) {
        const len = 0.15 + rng() ** 2 * 0.6;
        const cone = new THREE.ConeGeometry(0.035 + rng() * 0.03, len, 4);
        cone.rotateX(Math.PI);
        const [x, z] = W(lx, side * 4.45);
        cone.translate(x, 2.66 - len / 2, z);
        icicles.push(cone);
      }
    }
  }
  for (const b of Object.values(BUILDINGS)) {
    driftAlong(b.x - b.w / 2 - 0.2, b.z + b.d / 2 + 0.2, b.x + b.w / 2 + 0.2, b.z + b.d / 2 + 0.2, 0.9);
    driftAlong(b.x - b.w / 2 - 0.2, b.z - b.d / 2, b.x - b.w / 2 - 0.2, b.z + b.d / 2, 0.9);
    driftAlong(b.x + b.w / 2 + 0.2, b.z - b.d / 2, b.x + b.w / 2 + 0.2, b.z + b.d / 2, 0.9);
  }
  const driftMesh = new THREE.Mesh(mergeGeometries(drifts), lambert(0xffffff, { map: mat('snow').map, flatShading: false }));
  driftMesh.userData.noCast = true;
  ctx.scene.add(driftMesh);
  const iceMesh = new THREE.Mesh(mergeGeometries(icicles), lambert(0xcfe4f0, { transparent: true, opacity: 0.85 }));
  iceMesh.userData.noCast = true;
  ctx.scene.add(iceMesh);

  // ---------- streetlight cones + halos ----------
  const dot = softDotTexture();
  const haloMat = (color, size) => new THREE.SpriteMaterial({ map: dot, color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: true, sizeAttenuation: true });
  for (const s of town.streetlights) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(2.6, 4.8, 14, 1, true), beamMaterial(0xffd08a, 0.0, 4.8));
    cone.position.set(s.x, 2.6, s.z);
    cone.userData.noCast = cone.userData.noReceive = true;
    ctx.scene.add(cone);
    const halo = new THREE.Sprite(haloMat(0xffd8a0));
    halo.scale.setScalar(2.4);
    halo.position.set(s.x, 4.95, s.z);
    ctx.scene.add(halo);
    s.cone = cone;
    s.halo = halo;
    out.streetCones.push(s);
  }

  // ---------- window halos (only on lit windows) ----------
  for (const u of UNITS) {
    const h = town.houses[u.num];
    out.windowHalos[u.num] = [];
    for (const lz of [-2.6, 2.6]) {
      const [x, z] = h.W(5.5, lz);
      const sp = new THREE.Sprite(haloMat(0xffb860));
      sp.scale.set(2.2, 1.7, 1);
      sp.position.set(x, 1.55, z);
      ctx.scene.add(sp);
      out.windowHalos[u.num].push(sp);
    }
  }

  // ---------- chimney smoke ----------
  const chimneys = UNITS.map((u) => town.houses[u.num].W(-2.5, 2.2)).map(([x, z]) => [x, 4.9, z]);
  const PER = 14;
  const count = chimneys.length * PER;
  const pos = new Float32Array(count * 3);
  const puffs = [];
  for (let c = 0; c < chimneys.length; c++) for (let i = 0; i < PER; i++) puffs.push({ c, t: i / PER, ph: rng() * 6.28 });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const smokeMat = new THREE.PointsMaterial({ map: dot, color: 0x9aa0a8, size: 1.6, sizeAttenuation: true, transparent: true, opacity: 0.35, depthWrite: false, fog: true });
  const points = new THREE.Points(geo, smokeMat);
  points.frustumCulled = false;
  ctx.scene.add(points);
  out.smoke = { points, puffs, chimneys, pos, mat: smokeMat };

  return out;
}

// Called every frame by World.js
export function updateDetails(details, dt, time, camera) {
  const { puffs, chimneys, pos, points } = details.smoke;
  for (let i = 0; i < puffs.length; i++) {
    const p = puffs[i];
    p.t = (p.t + dt * 0.07) % 1;
    const [x, y, z] = chimneys[p.c];
    const rise = p.t * 9;
    pos[i * 3] = x + rise * 0.55 + Math.sin(p.ph + time * 0.6 + p.t * 5) * 0.3 * p.t;
    pos[i * 3 + 1] = y + rise;
    pos[i * 3 + 2] = z + Math.cos(p.ph + time * 0.4) * 0.3 * p.t;
  }
  points.geometry.attributes.position.needsUpdate = true;

  // Light cones only near the camera (far ones would show through the fog)
  const cx = camera.position.x, cz = camera.position.z;
  for (const s of details.streetCones) s.cone.visible = s.on && (s.x - cx) ** 2 + (s.z - cz) ** 2 < 38 * 38;
}
