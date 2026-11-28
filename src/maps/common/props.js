// =============================================================
// props.js — reusable low-poly building blocks for ANY map.
// New maps should build their scenery from these helpers.
// Every helper takes `ctx` = { scene, collision, rng }.
// =============================================================

import * as THREE from 'three';
import { lambert, glow } from '../../render/materials.js';

// ---------- basic shapes ----------

export function box(w, h, d, material) {
  return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
}

// Place a mesh in the scene and return it.
export function place(ctx, mesh, x, y, z, rotY = 0) {
  mesh.position.set(x, y, z);
  mesh.rotation.y = rotY;
  ctx.scene.add(mesh);
  return mesh;
}

// Solid box that also blocks movement (furniture, crates...).
export function solidBox(ctx, x, z, w, h, d, material, y = 0) {
  const mesh = place(ctx, box(w, h, d, material), x, y + h / 2, z);
  ctx.collision.addBoxCentered(x, z, w, d);
  return mesh;
}

// Axis-aligned wall from (x1,z1) to (x2,z2). Leave gaps for doors by
// building two walls either side of the gap.
export function addWall(ctx, x1, z1, x2, z2, { h = 2.8, t = 0.2, material, collide = true } = {}) {
  const alongX = Math.abs(z1 - z2) < 1e-6;
  const len = alongX ? Math.abs(x2 - x1) : Math.abs(z2 - z1);
  const w = alongX ? len : t;
  const d = alongX ? t : len;
  const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2;
  const mesh = place(ctx, box(w, h, d, material), cx, h / 2, cz);
  if (collide) ctx.collision.addBoxCentered(cx, cz, w, d);
  return mesh;
}

// ---------- hiding spots ----------

// facing = the side of the box the slatted door is on.
export function facingInfo(facing) {
  switch (facing) {
    case 'north': return { nx: 0, nz: -1, viewYaw: 0 };
    case 'south': return { nx: 0, nz: 1, viewYaw: Math.PI };
    case 'east': return { nx: 1, nz: 0, viewYaw: -Math.PI / 2 };
    case 'west':
    default: return { nx: -1, nz: 0, viewYaw: Math.PI / 2 };
  }
}

// Builds a slatted box players can hide inside (closet, locker, outhouse...).
// The player sees out through the gaps in the slats.
export function buildHideBox(ctx, spot, material) {
  const [cx, cz] = spot.center;
  const [w, d] = spot.size;
  const h = spot.height ?? 2.2;
  const { nx, nz } = facingInfo(spot.facing);
  const t = 0.06;

  const group = new THREE.Group();
  // Solid back/side/top panels (skip the front face)
  const panels = [
    { side: 'north', mesh: box(w, h, t, material), x: 0, z: -d / 2 },
    { side: 'south', mesh: box(w, h, t, material), x: 0, z: d / 2 },
    { side: 'west', mesh: box(t, h, d, material), x: -w / 2, z: 0 },
    { side: 'east', mesh: box(t, h, d, material), x: w / 2, z: 0 },
  ];
  for (const p of panels) {
    if (p.side === spot.facing) continue;
    p.mesh.position.set(p.x, h / 2, p.z);
    group.add(p.mesh);
  }
  const top = box(w, t, d, material);
  top.position.y = h;
  group.add(top);

  // Slatted door on the front face
  const slatCount = 9;
  const doorW = nx !== 0 ? d : w;
  for (let i = 0; i < slatCount; i++) {
    const y = 0.25 + (i / slatCount) * (h - 0.35);
    const slat = nx !== 0 ? box(t, 0.12, doorW, material) : box(doorW, 0.12, t, material);
    slat.position.set((nx * w) / 2, y, (nz * d) / 2);
    group.add(slat);
  }

  group.position.set(cx, 0, cz);
  ctx.scene.add(group);
  ctx.collision.addBoxCentered(cx, cz, w, d, { blocksSight: true });
  return group;
}

// ---------- trees (instanced so 300+ trees stay fast) ----------

export function buildForest(ctx, trees) {
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.24, 1, 5);
  trunkGeo.translate(0, 0.5, 0);
  const coneGeo = new THREE.ConeGeometry(1, 1, 6);
  coneGeo.translate(0, 0.5, 0);

  const trunks = new THREE.InstancedMesh(trunkGeo, lambert(0x3b2a1d), trees.length);
  const cones = new THREE.InstancedMesh(coneGeo, lambert(0xffffff), trees.length * 3);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  trees.forEach((t, i) => {
    const s = t.scale;
    dummy.position.set(t.x, 0, t.z);
    dummy.rotation.set(0, t.rot, 0);
    dummy.scale.set(s, 3.2 * s, s);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);

    for (let k = 0; k < 3; k++) {
      const r = (1.6 - k * 0.42) * s;
      dummy.position.set(t.x, (1.6 + k * 1.35) * s, t.z);
      dummy.scale.set(r, 2.4 * s, r);
      dummy.updateMatrix();
      cones.setMatrixAt(i * 3 + k, dummy.matrix);
      color.setHSL(0.33 + t.hue * 0.05, 0.35, 0.12 + t.hue * 0.06);
      cones.setColorAt(i * 3 + k, color);
    }
    ctx.collision.addCircle(t.x, t.z, 0.3 * s + 0.1);
  });

  trunks.instanceMatrix.needsUpdate = true;
  cones.instanceMatrix.needsUpdate = true;
  if (cones.instanceColor) cones.instanceColor.needsUpdate = true;
  ctx.scene.add(trunks, cones);
}

// ---------- carryable items (shared by all maps) ----------

export function makeItemMesh(type) {
  const g = new THREE.Group();
  if (type === 'fuel') {
    const can = box(0.28, 0.36, 0.16, lambert(0x9b2a1f));
    can.position.y = 0.18;
    const handle = box(0.2, 0.05, 0.05, lambert(0x2a2a2a));
    handle.position.y = 0.39;
    const spout = box(0.05, 0.12, 0.05, lambert(0x2a2a2a));
    spout.position.set(0.1, 0.42, 0);
    g.add(can, handle, spout);
  } else if (type === 'fuse') {
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.16, 6), glow(0xd8c06a));
    glass.rotation.z = Math.PI / 2;
    glass.position.y = 0.06;
    const capA = box(0.04, 0.11, 0.11, lambert(0x888888));
    capA.position.set(-0.09, 0.06, 0);
    const capB = capA.clone();
    capB.position.x = 0.09;
    g.add(glass, capA, capB);
  } else {
    g.add(box(0.25, 0.25, 0.25, lambert(0x777777)));
  }
  return g;
}

// ---------- vehicles ----------

// Work van. Its headlights light the opening scene.
export function buildVan(ctx, x, z, rotY = 0) {
  const g = new THREE.Group();
  const paint = lambert(0xb8b4a8);
  const dark = lambert(0x1a1a1a);
  const body = box(2.2, 1.9, 3.6, paint);
  body.position.set(0, 1.35, 0.6);
  const cab = box(2.2, 1.4, 1.5, paint);
  cab.position.set(0, 1.1, -1.9);
  const windshield = box(2.0, 0.6, 0.05, glow(0x10151c));
  windshield.position.set(0, 1.45, -2.66);
  g.add(body, cab, windshield);

  for (const [wx, wz] of [[-1.05, -1.8], [1.05, -1.8], [-1.05, 1.6], [1.05, 1.6]]) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.3, 8), dark);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(wx, 0.4, wz);
    g.add(wheel);
  }

  for (const hx of [-0.7, 0.7]) {
    const lamp = box(0.3, 0.18, 0.05, glow(0xfff4c8));
    lamp.position.set(hx, 0.85, -2.66);
    g.add(lamp);
    const light = new THREE.SpotLight(0xfff0c0, 30, 30, 0.5, 0.6, 2);
    light.position.set(hx, 0.85, -2.7);
    light.target.position.set(hx * 2, 0, -18);
    g.add(light, light.target);
  }

  g.position.set(x, 0, z);
  g.rotation.y = rotY;
  ctx.scene.add(g);
  // Collider (assumes rotY is 0 or PI — keep vans axis-aligned)
  ctx.collision.addBoxCentered(x, z, 2.3, 5.2);
  return g;
}
