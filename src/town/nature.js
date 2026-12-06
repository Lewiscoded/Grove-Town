// =============================================================
// nature.js — reusable outdoor builders for ANY map:
//   createTerrain()  rolling hills that flatten around buildings
//   buildPines() / buildDeadTrees() / buildBushes()
//   buildGrass() / buildRocks() / buildFallenLogs() / buildStumps()
//   scatter()        random placement with spacing + no-go zones
// Everything big is instanced so hundreds of objects stay fast.
// =============================================================

import * as THREE from 'three';
import { lambert } from '../render/materials.js';
import { tex, grassTuftTexture } from '../render/textures.js';
import { createRng } from '../utils/rng.js';
import { mergeGeometries, jitter, verticalShade, tint } from '../utils/geometry.js';

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---------- terrain ----------

// flatZones: [[x, z, radius]]   flatRects: [[minX, minZ, maxX, maxZ]]   roads: [{ a: [x, z], b: [x, z], width }]
export function createTerrain({ seed, size = 240, segments = 120, amplitude = 2.4, flatZones = [], flatRects = [], roads = [], rimRadius = 55, center = [0, 0],
  ground = 'grass', paint = null, tintA = 0xe0f0c8, tintB = 0x98a888, flatTint = 0xffd8b0 }) {
  const rng = createRng(seed);
  const table = new Float32Array(512);
  for (let i = 0; i < 512; i++) table[i] = rng();
  const hash = (x, z) => table[((x * 73) ^ (z * 151) ^ (x * z * 7)) & 511];

  function noise(x, z) {
    const ix = Math.floor(x), iz = Math.floor(z);
    const fx = x - ix, fz = z - iz;
    const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
    const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }

  // 0 = completely flat (building area), 1 = full hills
  function wildness(x, z) {
    let k = 1;
    for (const [zx, zz, zr] of flatZones) k = Math.min(k, smoothstep(zr, zr + 7, Math.hypot(x - zx, z - zz)));
    for (const [ax0, az0, ax1, az1] of flatRects) {
      const dx = Math.max(ax0 - x, 0, x - ax1), dz = Math.max(az0 - z, 0, z - az1);
      k = Math.min(k, smoothstep(0, 10, Math.hypot(dx, dz)));
    }
    for (const r of roads) {
      const [ax, az] = r.a, [bx, bz] = r.b;
      const dx = bx - ax, dz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      const d = Math.hypot(x - (ax + dx * t), z - (az + dz * t));
      k = Math.min(k, smoothstep(r.width, r.width + 5, d));
    }
    return k;
  }

  function heightAt(x, z) {
    let h = (noise(x / 28, z / 28) - 0.5) * 2 * amplitude
      + (noise(x / 9 + 50, z / 9) - 0.5) * 0.8
      + (noise(x / 3.5, z / 3.5 + 90) - 0.5) * 0.18;
    const r = Math.hypot(x - center[0], z - center[1]);
    if (r > rimRadius) h += Math.min(((r - rimRadius) / 18) ** 2 * 6, 24); // hills ring the map (capped, or the map edge becomes a wall in the sky)
    return h * wildness(x, z);
  }

  // Mesh with vertex colours: dirt where flat, mottled grass elsewhere
  const geo = new THREE.PlaneGeometry(size, size, segments, segments);
  geo.rotateX(-Math.PI / 2);
  geo.translate(center[0], 0, center[1]);
  const p = geo.attributes.position;
  const colors = new Float32Array(p.count * 3);
  // Tints multiplied with the grass texture (keep them bright)
  const grassA = new THREE.Color(tintA), grassB = new THREE.Color(tintB);
  const dirt = new THREE.Color(flatTint), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    p.setY(i, heightAt(x, z));
    c.copy(grassA).lerp(grassB, noise(x / 6, z / 6));
    c.lerp(dirt, 1 - smoothstep(0.15, 0.7, wildness(x, z)));
    c.multiplyScalar(0.85 + noise(x / 2, z / 2 + 30) * 0.3);
    paint?.(x, z, c, noise); // optional per-map recolouring
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, lambert(0xffffff, { map: tex(ground, size / 5, size / 5), vertexColors: true, snap: false, flatShading: false }));
  mesh.userData.noCast = true; // receives shadows, doesn't cast them
  return { mesh, heightAt, wildness };
}

// ---------- placement ----------

// Random points in a ring, avoiding zones and each other.
// avoid(x, z) -> true to reject a point.
export function scatter(rng, count, { minR = 0, maxR = 60, spacing = 2, avoid = () => false, existing = [] } = {}) {
  const out = [];
  const all = [...existing];
  let tries = 0;
  while (out.length < count && tries++ < count * 30) {
    const a = rng() * Math.PI * 2;
    const r = minR + Math.sqrt(rng()) * (maxR - minR);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (avoid(x, z)) continue;
    if (spacing > 0 && all.some((q) => (q.x - x) ** 2 + (q.z - z) ** 2 < spacing * spacing)) continue;
    const pt = { x, z, rot: rng() * Math.PI * 2, scale: 0.75 + rng() * 0.7, hue: rng() };
    out.push(pt);
    all.push(pt);
  }
  return out;
}

// ---------- trees ----------

function instanced(ctx, geo, material, items, transform) {
  const mesh = new THREE.InstancedMesh(geo, material, items.length);
  const d = new THREE.Object3D();
  const col = new THREE.Color();
  items.forEach((t, i) => {
    transform(d, t);
    d.updateMatrix();
    mesh.setMatrixAt(i, d.matrix);
    col.setHSL(0.25 + t.hue * 0.1, 0.15, 0.78 + t.hue * 0.22); // slight per-instance variation
    mesh.setColorAt(i, col);
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  ctx.scene.add(mesh);
  return mesh;
}

function pineFoliage(rng, layers, width, droop, bottom = 0x404a40, top = 0xffffff) {
  const geos = [];
  for (let k = 0; k < layers; k++) {
    const r = width * (1 - k / (layers + 0.6));
    const cone = new THREE.ConeGeometry(r, 1.9 - k * 0.12, 7, 1);
    jitter(cone, 0.25, rng);
    cone.translate(0, 1.6 + k * (1.15 - droop * 0.1), 0);
    geos.push(verticalShade(cone, bottom, top)); // darker underneath
  }
  return mergeGeometries(geos);
}

// Tall pines in 3 shapes for variety. Adds tree colliders.
// snowy: dark green underneath, snow on top
export function buildPines(ctx, trees, { snowy = false } = {}) {
  const rng = createRng(99);
  const [b, t] = snowy ? [0x1e2a1c, 0xe8eef4] : [0x404a40, 0xffffff];
  const variants = [
    pineFoliage(rng, 5, 1.55, 0, b, t),   // classic
    pineFoliage(rng, 6, 1.25, 0.5, b, t), // tall + narrow
    pineFoliage(rng, 4, 1.9, 0.2, b, t),  // wide spruce
  ];
  const trunkGeo = new THREE.CylinderGeometry(0.13, 0.26, 1, 6);
  trunkGeo.translate(0, 0.5, 0);
  const trunkMat = lambert(0xffffff, { map: tex('bark', 1, 3) });
  const leafMat = lambert(0xffffff, { map: tex(snowy ? 'snow' : 'leaves', 1, 1), vertexColors: true });
  const h = ctx.heightAt;

  instanced(ctx, trunkGeo, trunkMat, trees, (d, t) => {
    d.position.set(t.x, h(t.x, t.z) - 0.2, t.z);
    d.rotation.set(0, t.rot, 0);
    d.scale.set(t.scale, 3.6 * t.scale, t.scale);
  });

  variants.forEach((geo, vi) => {
    const subset = trees.filter((_, i) => i % 3 === vi);
    instanced(ctx, geo, leafMat, subset, (d, t) => {
      d.position.set(t.x, h(t.x, t.z), t.z);
      d.rotation.set((t.hue - 0.5) * 0.06, t.rot, 0);
      d.scale.setScalar(t.scale);
    });
  });

  for (const t of trees) ctx.collision.addCircle(t.x, t.z, 0.28 * t.scale + 0.1);
}

// Bare, grey dead trees with a few crooked branches.
export function buildDeadTrees(ctx, trees) {
  const rng = createRng(55);
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.1, 0.22, 6, 5);
  trunk.translate(0, 3, 0);
  parts.push(jitter(trunk, 0.08, rng));
  for (let i = 0; i < 5; i++) {
    const b = new THREE.CylinderGeometry(0.03, 0.07, 1.6 + rng(), 4);
    b.translate(0, 0.8, 0);
    b.rotateZ(0.7 + rng() * 0.6);
    b.rotateY(rng() * Math.PI * 2);
    b.translate(0, 2.5 + i * 0.7, 0);
    parts.push(b);
  }
  const geo = mergeGeometries(parts.map((g) => tint(g, 0xc8c0b0)));
  instanced(ctx, geo, lambert(0xffffff, { map: tex('bark', 1, 2), vertexColors: true }), trees, (d, t) => {
    d.position.set(t.x, ctx.heightAt(t.x, t.z) - 0.1, t.z);
    d.rotation.set((t.hue - 0.5) * 0.15, t.rot, (t.hue - 0.5) * 0.1);
    d.scale.setScalar(t.scale);
  });
  for (const t of trees) ctx.collision.addCircle(t.x, t.z, 0.25 * t.scale);
}

export function buildBushes(ctx, bushes) {
  const rng = createRng(31);
  const parts = [];
  for (let i = 0; i < 4; i++) {
    const s = new THREE.IcosahedronGeometry(0.5 + rng() * 0.3, 0);
    jitter(s, 0.2, rng);
    s.translate((rng() - 0.5) * 0.9, 0.35 + rng() * 0.2, (rng() - 0.5) * 0.9);
    parts.push(verticalShade(s, 0x505a50, 0xffffff));
  }
  instanced(ctx, mergeGeometries(parts), lambert(0xffffff, { map: tex('leaves'), vertexColors: true }), bushes, (d, t) => {
    d.position.set(t.x, ctx.heightAt(t.x, t.z), t.z);
    d.rotation.set(0, t.rot, 0);
    d.scale.set(t.scale, t.scale * 0.8, t.scale);
  });
}

// Crossed quads with a transparent grass texture. No shadows/colliders.
export function buildGrass(ctx, tufts) {
  const a = new THREE.PlaneGeometry(0.9, 0.55);
  a.translate(0, 0.27, 0);
  const b = a.clone();
  b.rotateY(Math.PI / 2);
  const geo = mergeGeometries([a, b]);
  const material = lambert(0xffffff, { map: grassTuftTexture(), alphaTest: 0.5, side: THREE.DoubleSide, flatShading: false });
  const mesh = instanced(ctx, geo, material, tufts, (d, t) => {
    d.position.set(t.x, ctx.heightAt(t.x, t.z) - 0.02, t.z);
    d.rotation.set(0, t.rot, 0);
    d.scale.setScalar(0.7 + t.scale * 0.6);
  });
  mesh.userData.noCast = true;
  mesh.userData.noReceive = true;
}

export function buildRocks(ctx, rocks) {
  const rng = createRng(17);
  const geo = verticalShade(jitter(new THREE.IcosahedronGeometry(0.6, 1), 0.3, rng), 0x707070, 0xd8e8c0); // mossy tops
  instanced(ctx, geo, lambert(0xffffff, { map: tex('rock'), vertexColors: true }), rocks, (d, t) => {
    d.position.set(t.x, ctx.heightAt(t.x, t.z) - 0.15, t.z);
    d.rotation.set(t.hue * 3, t.rot, t.hue * 2);
    d.scale.set(t.scale, t.scale * 0.6, t.scale * 0.9);
  });
  for (const t of rocks) if (t.scale > 1.1) ctx.collision.addCircle(t.x, t.z, 0.45 * t.scale, { blocksSight: false });
}

// Fallen logs lying on the ground (block movement, not sight).
export function buildFallenLogs(ctx, logs) {
  const material = lambert(0xffffff, { map: tex('bark', 3, 1) });
  for (const t of logs) {
    const len = 3 + t.scale * 2;
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, len, 7), material);
    log.rotation.set(0, t.rot, Math.PI / 2);
    log.position.set(t.x, ctx.heightAt(t.x, t.z) + 0.22, t.z);
    ctx.scene.add(log);
    const dx = Math.cos(t.rot), dz = -Math.sin(t.rot);
    for (let k = -1; k <= 1; k++) ctx.collision.addCircle(t.x + dx * k * len * 0.33, t.z + dz * k * len * 0.33, 0.35, { blocksSight: false });
  }
}

export function buildStumps(ctx, stumps) {
  const geo = new THREE.CylinderGeometry(0.3, 0.38, 0.5, 7);
  geo.translate(0, 0.25, 0);
  instanced(ctx, geo, lambert(0xffffff, { map: tex('bark') }), stumps, (d, t) => {
    d.position.set(t.x, ctx.heightAt(t.x, t.z), t.z);
    d.rotation.set(0, t.rot, 0);
    d.scale.setScalar(t.scale);
  });
  for (const t of stumps) ctx.collision.addCircle(t.x, t.z, 0.35 * t.scale, { blocksSight: false });
}
