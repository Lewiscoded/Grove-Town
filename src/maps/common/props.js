// =============================================================
// props.js — reusable low-poly building blocks for ANY map.
// Every helper takes `ctx` = { scene, collision, rng, heightAt }.
// Positions are in metres; y=0 is the ground at that spot.
//
// Sections: basics · walls · hiding spots · items · furniture ·
//           lights · signs & clutter · outdoor structures · vehicles
// =============================================================

import * as THREE from 'three';
import { lambert, glow, mat, beamMaterial } from '../../render/materials.js';
import { signTexture, paperTexture } from '../../render/textures.js';

const ground = (ctx, x, z) => ctx.heightAt?.(x, z) ?? 0;

// =============== basics ===============

// Box whose texture is scaled to its real size (1 tile per `unit` metres),
// so a long wall doesn't stretch its texture.
export function box(w, h, d, material, unit = 1.2) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv;
  // Face order: +x, -x, +y, -y, +z, -z (4 verts each)
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, (uv.getX(i) * dims[f][0]) / unit, (uv.getY(i) * dims[f][1]) / unit);
    }
  }
  return new THREE.Mesh(geo, material);
}

export function cyl(rTop, rBottom, h, material, seg = 8) {
  return new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h, seg), material);
}

// Place a mesh (y is height above the ground at x,z).
export function place(ctx, mesh, x, y, z, rotY = 0) {
  mesh.position.set(x, y + ground(ctx, x, z), z);
  mesh.rotation.y = rotY;
  ctx.scene.add(mesh);
  return mesh;
}

// Group helper: build parts at local coords, then place the group.
export function group(ctx, x, z, rotY, build) {
  const g = new THREE.Group();
  build(g);
  return place(ctx, g, x, 0, z, rotY);
}

function at(mesh, x, y, z, rx = 0, ry = 0, rz = 0) {
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  return mesh;
}

// Solid box that also blocks movement (crates, furniture...).
export function solidBox(ctx, x, z, w, h, d, material, y = 0) {
  const mesh = place(ctx, box(w, h, d, material), x, y + h / 2, z);
  ctx.collision.addBoxCentered(x, z, w, d);
  return mesh;
}

// =============== walls ===============

// Axis-aligned wall from (x1,z1) to (x2,z2). Leave gaps for doors
// by building two walls either side of the gap.
export function addWall(ctx, x1, z1, x2, z2, { h = 2.8, t = 0.24, material, collide = true, unit = 1.2 } = {}) {
  const alongX = Math.abs(z1 - z2) < 1e-6;
  const len = alongX ? Math.abs(x2 - x1) : Math.abs(z2 - z1);
  const w = alongX ? len : t;
  const d = alongX ? t : len;
  const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2;
  const mesh = place(ctx, box(w, h, d, material, unit), cx, h / 2, cz);
  if (collide) ctx.collision.addBoxCentered(cx, cz, w, d);
  return mesh;
}

// Window frame + glass panes on a wall. Walls are solid boxes, so
// the glass sits just outside both faces. Returns the glass material
// so the map can light it up when the power comes on.
// axis: 'x' = wall runs along x, 'z' = wall runs along z
export function buildWindow(ctx, x, y, z, axis, { w = 1.1, h = 0.85, wallT = 0.24 } = {}) {
  const frameMat = mat('darkWood');
  const glass = glow(0x0a0e12);
  const g = new THREE.Group();
  const off = wallT / 2 + 0.012;
  const t = 0.08, depth = wallT + 0.1;
  for (const s of [-1, 1]) {
    g.add(at(box(w, h, 0.01, glass), 0, 0, s * off));
    g.add(at(box(0.04, h, 0.03, frameMat), 0, 0, s * (off + 0.01)));   // cross bars
    g.add(at(box(w, 0.04, 0.03, frameMat), 0, 0, s * (off + 0.01)));
  }
  g.add(at(box(w + 2 * t, t, depth, frameMat), 0, h / 2 + t / 2, 0));
  g.add(at(box(w + 2 * t + 0.1, t, depth + 0.12, frameMat), 0, -h / 2 - t / 2, 0)); // sill
  g.add(at(box(t, h, depth, frameMat), w / 2 + t / 2, 0, 0));
  g.add(at(box(t, h, depth, frameMat), -w / 2 - t / 2, 0, 0));
  place(ctx, g, x, y, z, axis === 'z' ? Math.PI / 2 : 0);
  return glass;
}

// Door frame around a gap, plus a door hanging open.
export function buildDoorway(ctx, x, z, axis, { w = 1.6, h = 2.2, openAngle = 1.9, wallH = 2.8 } = {}) {
  const m = mat('darkWood');
  const along = axis === 'x';
  const g = new THREE.Group();
  const post = (o) => at(box(0.14, h, 0.3, m), along ? o : 0, h / 2, along ? 0 : o, 0, along ? 0 : Math.PI / 2, 0);
  g.add(post(-w / 2), post(w / 2));
  g.add(at(box(along ? w + 0.28 : 0.3, wallH - h, along ? 0.3 : w + 0.28, mat('logs')), 0, h + (wallH - h) / 2, 0));
  // Door slab, hinged on one side
  const hinge = new THREE.Group();
  hinge.position.set(along ? -w / 2 : 0, 0, along ? 0 : -w / 2);
  const slab = box(along ? w - 0.08 : 0.06, h - 0.05, along ? 0.06 : w - 0.08, mat('planks'));
  slab.position.set(along ? (w - 0.08) / 2 : 0, (h - 0.05) / 2, along ? 0 : (w - 0.08) / 2);
  const knob = box(0.06, 0.06, 0.06, mat('metal'));
  knob.position.set(along ? w - 0.2 : 0.06, 1.0, along ? 0.06 : w - 0.2);
  hinge.add(slab, knob);
  hinge.rotation.y = along ? -openAngle : openAngle;
  g.add(hinge);
  place(ctx, g, x, 0, z);
  return g;
}

// =============== hiding spots ===============

export function facingInfo(facing) {
  switch (facing) {
    case 'north': return { nx: 0, nz: -1, viewYaw: 0 };
    case 'south': return { nx: 0, nz: 1, viewYaw: Math.PI };
    case 'east': return { nx: 1, nz: 0, viewYaw: -Math.PI / 2 };
    case 'west':
    default: return { nx: -1, nz: 0, viewYaw: Math.PI / 2 };
  }
}

// A slatted box players can hide inside (closet, locker, outhouse...).
// The player sees out through the gaps between the slats.
export function buildHideBox(ctx, spot, material, { roof = false, slatMaterial } = {}) {
  const [cx, cz] = spot.center;
  const [w, d] = spot.size;
  const h = spot.height ?? 2.2;
  const { nx, nz } = facingInfo(spot.facing);
  const t = 0.06;
  const g = new THREE.Group();

  const panels = [
    ['north', w, t, 0, -d / 2], ['south', w, t, 0, d / 2],
    ['west', t, d, -w / 2, 0], ['east', t, d, w / 2, 0],
  ];
  for (const [side, pw, pd, px, pz] of panels) {
    if (side === spot.facing) continue;
    g.add(at(box(pw, h, pd, material), px, h / 2, pz));
  }
  g.add(at(box(w + 0.1, t, d + 0.1, material), 0, h, 0));
  if (roof) g.add(at(box(w + 0.4, 0.08, d + 0.5, mat('roof')), 0, h + 0.2, 0, nx === 0 ? 0.2 * -nz : 0, 0, nx !== 0 ? 0.2 * nx : 0));

  // Corner posts + slatted door
  const sm = slatMaterial || material;
  const doorW = nx !== 0 ? d : w;
  for (const o of [-1, 1]) {
    g.add(at(box(0.08, h, 0.08, mat('darkWood')), nx !== 0 ? (nx * w) / 2 : (o * w) / 2, h / 2, nx !== 0 ? (o * d) / 2 : (nz * d) / 2));
  }
  const slats = 10;
  for (let i = 0; i < slats; i++) {
    const y = 0.2 + (i / slats) * (h - 0.3);
    const slat = nx !== 0 ? box(t, 0.11, doorW, sm) : box(doorW, 0.11, t, sm);
    slat.position.set((nx * w) / 2, y, (nz * d) / 2);
    slat.rotation[nx !== 0 ? 'z' : 'x'] = 0.25;
    g.add(slat);
  }
  g.position.set(cx, ground(ctx, cx, cz), cz);
  ctx.scene.add(g);
  ctx.collision.addBoxCentered(cx, cz, w, d, { blocksSight: true });
  return g;
}

// =============== carryable items (shared by all maps) ===============

export function makeItemMesh(type) {
  const g = new THREE.Group();
  if (type === 'fuel') {
    // Jerry can
    const red = lambert(0x9b2a1f, { map: mat('paint').map });
    g.add(at(box(0.32, 0.4, 0.16, red), 0, 0.2, 0));
    g.add(at(box(0.3, 0.05, 0.05, mat('darkMetal')), 0, 0.43, 0));
    g.add(at(box(0.04, 0.05, 0.12, mat('darkMetal')), -0.1, 0.43, 0));
    g.add(at(box(0.04, 0.05, 0.12, mat('darkMetal')), 0.1, 0.43, 0));
    g.add(at(cyl(0.03, 0.035, 0.12, mat('darkMetal'), 6), 0.11, 0.46, 0, 0, 0, -0.5));
    g.add(at(box(0.33, 0.02, 0.17, lambert(0x6a1a12)), 0, 0.2, 0)); // embossed rib
  } else if (type === 'fuse') {
    const glass = glow(0xe8d07a);
    g.add(at(cyl(0.045, 0.045, 0.16, glass, 8), 0, 0.06, 0, 0, 0, Math.PI / 2));
    g.add(at(cyl(0.055, 0.055, 0.04, mat('metal'), 8), -0.09, 0.06, 0, 0, 0, Math.PI / 2));
    g.add(at(cyl(0.055, 0.055, 0.04, mat('metal'), 8), 0.09, 0.06, 0, 0, 0, Math.PI / 2));
  } else if (type === 'bulb') {
    g.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), glow(0xf0e8c8)), 0, 0.1, 0));
    g.add(at(cyl(0.03, 0.03, 0.06, mat('metal'), 8), 0, 0.03, 0));
  } else if (type === 'firewood') {
    for (let i = 0; i < 3; i++) {
      const log = cyl(0.06, 0.06, 0.45, mat('bark'), 6);
      log.rotation.z = Math.PI / 2;
      log.position.set(0, 0.06 + (i === 2 ? 0.1 : 0), (i === 2 ? 0 : i - 0.5) * 0.12);
      g.add(log);
    }
  } else {
    g.add(box(0.25, 0.25, 0.25, mat('metal')));
  }
  return g;
}

// =============== furniture ===============

export function buildTable(ctx, x, z, w, d, rotY = 0, { h = 0.78, material = mat('darkWood') } = {}) {
  const g = group(ctx, x, z, rotY, (g) => {
    g.add(at(box(w, 0.06, d, material), 0, h, 0));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(at(box(0.07, h, 0.07, material), sx * (w / 2 - 0.08), h / 2, sz * (d / 2 - 0.08)));
  });
  ctx.collision.addBoxCentered(x, z, Math.abs(Math.cos(rotY)) > 0.5 ? w : d, Math.abs(Math.cos(rotY)) > 0.5 ? d : w, { blocksSight: false });
  return g;
}

export function buildChair(ctx, x, z, rotY = 0, { tipped = false } = {}) {
  const m = mat('planks');
  const g = group(ctx, x, z, rotY, (g) => {
    g.add(at(box(0.45, 0.05, 0.45, m), 0, 0.45, 0));
    g.add(at(box(0.45, 0.5, 0.05, m), 0, 0.72, -0.2));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(at(box(0.05, 0.45, 0.05, m), sx * 0.18, 0.22, sz * 0.18));
  });
  if (tipped) { g.rotation.z = Math.PI / 2; g.position.y += 0.22; }
  return g;
}

export function buildBed(ctx, x, z, rotY = 0) {
  const g = group(ctx, x, z, rotY, (g) => {
    g.add(at(box(1.0, 0.3, 2.0, mat('darkWood')), 0, 0.25, 0));
    g.add(at(box(0.95, 0.14, 1.95, lambert(0xb8b0a0)), 0, 0.46, 0));      // mattress
    g.add(at(box(0.98, 0.08, 1.4, mat('quilt')), 0, 0.56, 0.28));         // blanket
    g.add(at(box(0.6, 0.12, 0.35, lambert(0xd8d0c0)), 0, 0.58, -0.75));   // pillow
    g.add(at(box(1.0, 0.8, 0.08, mat('darkWood')), 0, 0.5, -1.0));        // headboard
  });
  ctx.collision.addBoxCentered(x, z, Math.abs(Math.cos(rotY)) > 0.5 ? 1.0 : 2.0, Math.abs(Math.cos(rotY)) > 0.5 ? 2.0 : 1.0);
  return g;
}

// Shelf with jars and tins.
export function buildShelf(ctx, x, z, rotY = 0, { w = 1.2, h = 1.8, rng = Math.random } = {}) {
  const m = mat('darkWood');
  const g = group(ctx, x, z, rotY, (g) => {
    for (const sx of [-1, 1]) g.add(at(box(0.05, h, 0.35, m), (sx * w) / 2, h / 2, 0));
    for (let i = 0; i < 4; i++) {
      const y = 0.1 + i * (h / 4);
      g.add(at(box(w, 0.04, 0.35, m), 0, y, 0));
      for (let k = 0; k < 4; k++) {
        if (rng() < 0.3) continue;
        const jar = cyl(0.05, 0.05, 0.12 + rng() * 0.1, rng() < 0.5 ? glow(0x3a4a2a) : mat('metal'), 6);
        jar.position.set(-w / 2 + 0.15 + k * (w / 4), y + 0.1, (rng() - 0.5) * 0.15);
        g.add(jar);
      }
    }
  });
  ctx.collision.addBoxCentered(x, z, Math.abs(Math.cos(rotY)) > 0.5 ? w : 0.35, Math.abs(Math.cos(rotY)) > 0.5 ? 0.35 : w);
  return g;
}

// Cast-iron wood stove with a glowing window and a pipe to the roof.
export function buildStove(ctx, x, z, rotY = 0, { pipeTo = 3.4 } = {}) {
  let ember;
  const g = group(ctx, x, z, rotY, (g) => {
    g.add(at(box(0.7, 0.75, 0.6, mat('darkMetal')), 0, 0.45, 0));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(at(box(0.06, 0.1, 0.06, mat('darkMetal')), sx * 0.3, 0.05, sz * 0.25));
    ember = glow(0x3a1404);
    g.add(at(box(0.3, 0.2, 0.02, ember), 0, 0.45, 0.31));
    g.add(at(cyl(0.08, 0.08, pipeTo - 0.8, mat('darkMetal'), 8), 0, 0.8 + (pipeTo - 0.8) / 2, -0.1));
  });
  ctx.collision.addBoxCentered(x, z, 0.75, 0.65);
  return { group: g, ember };
}

export function buildRug(ctx, x, z, w, d, rotY = 0) {
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat('rug'));
  rug.rotation.set(-Math.PI / 2, 0, rotY);
  rug.position.set(x, ground(ctx, x, z) + 0.035, z);
  rug.userData.noCast = true;
  ctx.scene.add(rug);
}

export function buildCrate(ctx, x, z, size = 0.7, rotY = 0, y = 0) {
  const g = group(ctx, x, z, rotY, (g) => {
    g.add(at(box(size, size, size, mat('planks'), 0.6), 0, y + size / 2, 0));
    const t = 0.05;
    for (const s of [-1, 1]) {
      g.add(at(box(size + 0.02, t, t, mat('darkWood')), 0, y + size / 2 + s * (size / 2 - t / 2), size / 2));
      g.add(at(box(size + 0.02, t, t, mat('darkWood')), 0, y + size / 2 + s * (size / 2 - t / 2), -size / 2));
    }
  });
  ctx.collision.addBoxCentered(x, z, size, size, { blocksSight: false });
  return g;
}

export function buildBarrel(ctx, x, z, { material = mat('rust'), tipped = false } = {}) {
  const b = cyl(0.3, 0.3, 0.9, material, 10);
  if (tipped) { b.rotation.z = Math.PI / 2; place(ctx, b, x, 0.3, z); }
  else place(ctx, b, x, 0.45, z);
  for (const y of [0.2, 0.7]) if (!tipped) place(ctx, cyl(0.31, 0.31, 0.04, mat('darkMetal'), 10), x, y, z);
  ctx.collision.addCircle(x, z, 0.32, { blocksSight: false });
  return b;
}

// =============== lights ===============

// Hanging bulb / lantern. Returns { light, bulb } — intensity starts at `on`.
export function buildLamp(ctx, x, y, z, { color = 0xffd59a, intensity = 8, distance = 10, on = false, cord = 0.4 } = {}) {
  const bulbMat = glow(on ? 0xffe2a8 : 0x2a2418);
  const g = new THREE.Group();
  g.add(at(box(0.02, cord, 0.02, mat('darkMetal')), 0, cord / 2 + 0.08, 0));
  g.add(at(cyl(0.12, 0.2, 0.12, mat('darkMetal'), 8), 0, 0.12, 0)); // shade
  g.add(at(box(0.1, 0.12, 0.1, bulbMat), 0, 0.02, 0));
  place(ctx, g, x, y, z);
  const light = new THREE.PointLight(color, on ? intensity : 0, distance, 2);
  light.position.set(x, y + ground(ctx, x, z) - 0.1, z);
  ctx.scene.add(light);
  return { light, bulbMat, intensity };
}

// =============== signs & clutter ===============

export function buildSign(ctx, x, z, rotY, lines, { w = 1.6, h = 0.8, postH = 1.4, posts = 2 } = {}) {
  const board = box(w, h, 0.06, lambert(0xffffff, { map: signTexture(lines) }), 99);
  // Re-map UVs so the whole texture covers the front face
  const uv = board.geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 99 / w, uv.getY(i) * 99 / h);
  return group(ctx, x, z, rotY, (g) => {
    g.add(at(board, 0, postH + h / 2, 0));
    const offs = posts === 2 ? [-w / 2 + 0.1, w / 2 - 0.1] : [0];
    for (const o of offs) g.add(at(box(0.09, postH + h * 0.8, 0.09, mat('darkWood')), o, (postH + h * 0.8) / 2, -0.06));
  });
}

// Paper pinned to a wall (note, map, calendar). normalYaw = direction it faces.
export function buildWallPaper(ctx, x, y, z, normalYaw, kind = 'note', size = [0.32, 0.4]) {
  const m = lambert(0xffffff, { map: paperTexture(kind), side: THREE.DoubleSide });
  const p = new THREE.Mesh(new THREE.PlaneGeometry(size[0], size[1]), m);
  p.rotation.set(0, normalYaw, (Math.random() - 0.5) * 0.1);
  p.position.set(x, y + ground(ctx, x, z), z);
  p.userData.noCast = true;
  ctx.scene.add(p);
  return p;
}

export function buildWoodpile(ctx, x, z, rotY = 0) {
  const g = group(ctx, x, z, rotY, (g) => {
    for (let row = 0; row < 4; row++) for (let i = 0; i < 6 - row; i++) {
      const log = cyl(0.12, 0.12, 1.1, mat('bark'), 6);
      log.rotation.x = Math.PI / 2;
      log.position.set(-0.65 + i * 0.25 + row * 0.12, 0.12 + row * 0.22, 0);
      g.add(log);
    }
  });
  ctx.collision.addBoxCentered(x, z, 1.6, 1.1, { blocksSight: false });
  return g;
}

// Chopping block with an axe stuck in it.
export function buildChoppingBlock(ctx, x, z) {
  group(ctx, x, z, 0.4, (g) => {
    g.add(at(cyl(0.3, 0.34, 0.5, mat('bark'), 8), 0, 0.25, 0));
    g.add(at(box(0.04, 0.7, 0.04, mat('planks')), 0.05, 0.75, 0, 0, 0, 0.5));
    g.add(at(box(0.18, 0.12, 0.03, mat('metal')), -0.08, 0.5, 0, 0, 0, 0.5));
  });
  ctx.collision.addCircle(x, z, 0.35, { blocksSight: false });
}

export function buildPicnicTable(ctx, x, z, rotY = 0) {
  const m = mat('planks');
  group(ctx, x, z, rotY, (g) => {
    g.add(at(box(1.8, 0.05, 0.75, m), 0, 0.75, 0));
    for (const s of [-1, 1]) {
      g.add(at(box(1.8, 0.05, 0.28, m), 0, 0.45, s * 0.6));
      g.add(at(box(0.06, 0.95, 0.06, m), s * 0.7, 0.45, 0.3, 0.6, 0, 0));
      g.add(at(box(0.06, 0.95, 0.06, m), s * 0.7, 0.45, -0.3, -0.6, 0, 0));
    }
  });
  ctx.collision.addBoxCentered(x, z, Math.abs(Math.cos(rotY)) > 0.5 ? 1.8 : 1.5, Math.abs(Math.cos(rotY)) > 0.5 ? 1.5 : 1.8, { blocksSight: false });
}

// =============== outdoor structures ===============

// Split-rail fence along a list of points.
export function buildFence(ctx, points, { broken = [] } = {}) {
  const m = mat('darkWood');
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, az] = points[i], [bx, bz] = points[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const yaw = Math.atan2(-(bz - az), bx - ax);
    place(ctx, box(0.12, 1.1, 0.12, m), ax, 0.55, az);
    if (broken.includes(i)) continue;
    for (const y of [0.45, 0.85]) {
      const rail = box(len, 0.08, 0.06, m);
      place(ctx, rail, (ax + bx) / 2, y, (az + bz) / 2, yaw);
    }
  }
  const [lx, lz] = points[points.length - 1];
  place(ctx, box(0.12, 1.1, 0.12, m), lx, 0.55, lz);
}

// Wooden power pole with a crossbar (wires are drawn by the map).
export function buildPowerPole(ctx, x, z, rotY = 0) {
  group(ctx, x, z, rotY, (g) => {
    g.add(at(cyl(0.12, 0.16, 7, mat('bark'), 6), 0, 3.5, 0));
    g.add(at(box(1.6, 0.1, 0.1, mat('darkWood')), 0, 6.6, 0));
    for (const o of [-0.6, 0, 0.6]) g.add(at(cyl(0.04, 0.05, 0.12, glow(0x3a4a3a), 5), o, 6.72, 0));
  });
  ctx.collision.addCircle(x, z, 0.2);
  return [x, 6.7 + ground(ctx, x, z), z];
}

// Sagging wire between two points.
export function buildWire(ctx, a, b, sag = 0.8) {
  const pts = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    pts.push(new THREE.Vector3(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - Math.sin(Math.PI * t) * sag, a[2] + (b[2] - a[2]) * t));
  }
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x0a0a0a }));
  ctx.scene.add(line);
}

// Old diesel generator on a frame.
export function buildGenerator(ctx, x, z, rotY = 0) {
  let lamp;
  const g = group(ctx, x, z, rotY, (g) => {
    g.add(at(box(1.4, 0.12, 0.85, mat('darkMetal')), 0, 0.06, 0));
    g.add(at(box(1.1, 0.7, 0.7, mat('yellowPaint')), 0, 0.5, 0));
    g.add(at(box(0.5, 0.3, 0.5, mat('darkMetal')), -0.25, 1.0, 0));                 // engine head
    g.add(at(cyl(0.22, 0.22, 0.65, mat('rust'), 10), 0.35, 1.05, 0, Math.PI / 2, 0, 0)); // fuel tank
    g.add(at(cyl(0.05, 0.05, 0.6, mat('darkMetal'), 6), 0.6, 1.2, 0.2));            // exhaust
    g.add(at(box(0.25, 0.2, 0.05, mat('metal')), -0.3, 0.6, 0.36));                 // control panel
    lamp = glow(0x2a0a04);
    g.add(at(box(0.04, 0.04, 0.02, lamp), -0.35, 0.65, 0.39));
    for (const sx of [-1, 1]) g.add(at(box(0.08, 0.7, 0.85, mat('darkMetal')), sx * 0.65, 0.42, 0));
  });
  const turned = Math.abs(Math.sin(rotY)) > 0.5;
  ctx.collision.addBoxCentered(x, z, turned ? 0.9 : 1.4, turned ? 1.4 : 0.9);
  return { group: g, lamp };
}

// Porch deck with posts, railings and a roof overhang.
// x1..x2 along the wall, depth sticks out toward +z (rotate with rotY).
export function buildPorch(ctx, cx, cz, width, depth, rotY = 0, { roofY = 2.6, gap = [-0.8, 0.8] } = {}) {
  const m = mat('planks');
  return group(ctx, cx, cz, rotY, (g) => {
    g.add(at(box(width, 0.15, depth, m, 0.8), 0, 0.075, depth / 2));
    g.add(at(box(width + 0.3, 0.1, depth + 0.4, mat('roof'), 1.5), 0, roofY, depth / 2, -0.12, 0, 0));
    for (const sx of [-1, 1]) {
      const px = (sx * width) / 2 - sx * 0.1;
      g.add(at(box(0.14, roofY, 0.14, mat('darkWood')), px, roofY / 2, depth - 0.1));
      // side railings
      g.add(at(box(0.06, 0.06, depth, mat('darkWood')), px, 0.85, depth / 2));
    }
    // front railing, either side of the steps
    for (const [a, b] of [[-width / 2, gap[0]], [gap[1], width / 2]]) {
      const len = b - a;
      if (len <= 0.1) continue;
      g.add(at(box(len, 0.06, 0.06, mat('darkWood')), (a + b) / 2, 0.85, depth - 0.1));
      for (let i = 0; i <= Math.floor(len / 0.3); i++) g.add(at(box(0.04, 0.7, 0.04, mat('darkWood')), a + i * 0.3, 0.5, depth - 0.1));
    }
    g.add(at(box(gap[1] - gap[0], 0.1, 0.4, m), (gap[0] + gap[1]) / 2, 0.05, depth + 0.2)); // step
  });
}

// =============== vehicles ===============

// Work van. Headlights are on (it was left running).
export function buildVan(ctx, x, z, rotY = 0, { label = ['NORTHLINE', 'MAINTENANCE'] } = {}) {
  const paint = mat('paint');
  const dark = lambert(0x141414);
  const g = new THREE.Group();
  g.add(at(box(2.2, 1.9, 3.6, paint, 2), 0, 1.45, 0.6));       // cargo box
  g.add(at(box(2.2, 1.0, 1.6, paint, 2), 0, 0.95, -1.95));     // hood/cab lower
  g.add(at(box(2.1, 0.7, 1.0, paint, 2), 0, 1.75, -1.6));      // cab top
  g.add(at(box(2.0, 0.62, 0.04, glow(0x0c1218)), 0, 1.75, -2.11, -0.25, 0, 0)); // windshield
  for (const s of [-1, 1]) g.add(at(box(0.04, 0.5, 0.8, glow(0x0c1218)), s * 1.11, 1.78, -1.6)); // side windows
  g.add(at(box(2.24, 0.25, 0.15, mat('darkMetal')), 0, 0.5, -2.8));   // bumper
  g.add(at(box(1.0, 0.35, 0.04, mat('darkMetal')), 0, 0.95, -2.76));  // grille
  g.add(at(box(2.24, 0.2, 0.15, mat('darkMetal')), 0, 0.5, 2.42));
  g.add(at(box(1.9, 0.08, 2.8, mat('darkMetal')), 0, 2.45, 0.7));     // roof rack
  for (const s of [-1, 1]) g.add(at(box(0.25, 0.15, 0.05, dark), s * 1.25, 1.75, -1.3)); // mirrors

  // Side logo
  const logo = lambert(0xffffff, { map: signTexture(label, { bg: '#b9b5a8', fg: '#2a3a5a' }), transparent: false });
  for (const s of [-1, 1]) {
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.0), logo);
    plate.position.set(s * 1.111, 1.5, 0.7);
    plate.rotation.y = (s * Math.PI) / 2;
    plate.userData.noCast = true;
    g.add(plate);
  }

  for (const [wx, wz] of [[-1.05, -1.9], [1.05, -1.9], [-1.05, 1.6], [1.05, 1.6]]) {
    g.add(at(cyl(0.42, 0.42, 0.3, dark, 10), wx, 0.42, wz, 0, 0, Math.PI / 2));
    g.add(at(cyl(0.2, 0.2, 0.32, mat('metal'), 6), wx, 0.42, wz, 0, 0, Math.PI / 2));
  }

  for (const hx of [-0.7, 0.7]) {
    g.add(at(box(0.32, 0.2, 0.05, glow(0xfff4c8)), hx, 0.95, -2.76));
    const light = new THREE.SpotLight(0xfff0c0, 14, 26, 0.45, 0.6, 2);
    light.position.set(hx, 0.95, -2.8);
    light.target.position.set(hx * 2, 0, -18);
    g.add(light, light.target);
    const beam = new THREE.Mesh(new THREE.ConeGeometry(2.0, 9, 12, 1, true), beamMaterial(0xfff0c0, 0.12, 9));
    beam.rotation.x = Math.PI / 2 - 0.05;
    beam.position.set(hx, 0.9, -2.8 - 4.5);
    beam.userData.noCast = true;
    beam.userData.noReceive = true;
    g.add(beam);
  }
  for (const hx of [-0.95, 0.95]) g.add(at(box(0.15, 0.25, 0.04, glow(0x5a0a0a)), hx, 0.9, 2.44)); // tail lights

  g.position.set(x, ground(ctx, x, z), z);
  g.rotation.y = rotY;
  ctx.scene.add(g);
  ctx.collision.addBoxCentered(x, z, 2.3, 5.4); // keep vans axis-aligned (rotY 0 or PI)
  return g;
}
