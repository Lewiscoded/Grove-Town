// =============================================================
// buildTown.js — builds Grove Town from layout.js.
// Returns `town`: the houses, streetlights, NPC spots and the
// points the story uses (doors, hatches, the grove gate).
// =============================================================

import * as THREE from 'three';
import { lambert, glow, mat, beamMaterial } from '../render/materials.js';
import { signTexture, softDotTexture } from '../render/textures.js';
import { createRng } from '../utils/rng.js';
import { mergeGeometries, jitter, verticalShade } from '../utils/geometry.js';
import { box, cyl, place, buildSign, buildVan, buildCrate, buildBarrel, buildWallPaper } from './props.js';
import { createTerrain, scatter, buildPines } from './nature.js';
import { buildHouse } from './house.js';
import { buildDetails } from './details.js';
import {
  BOUNDS, ROADS, CUL_DE_SAC, UNITS, EMPTY_LOT, BUILDINGS, TRANSPORT_YARD,
  FACILITY_FENCE_X, GROVE_FENCE_Z, WATER_TOWER, STREETLIGHTS,
} from './layout.js';

const inTown = (x, z, pad = 0) => x > BOUNDS.minX - pad && x < BOUNDS.maxX + pad && z > BOUNDS.minZ - pad && z < BOUNDS.maxZ + pad;

export function buildTown(scene, collision) {
  const rng = createRng(333);
  const town = { houses: {}, streetlights: [], windows: [], points: {}, npcSpots: {}, signs: {} };

  // ---------- ground: snow everywhere, dead dark earth in the grove ----------
  const terrain = createTerrain({
    seed: 333, size: 380, segments: 150, amplitude: 2.2, rimRadius: 104, center: [11, -30],
    flatRects: [[BOUNDS.minX - 4, BOUNDS.minZ - 1, BOUNDS.maxX + 4, BOUNDS.maxZ + 4]],
    ground: 'snow', tintA: 0xffffff, tintB: 0xd8dee6, flatTint: 0xf0f2f4,
    paint: (x, z, c, noise) => {
      if (z < GROVE_FENCE_Z - 1) {
        const k = Math.min(1, (GROVE_FENCE_Z - 1 - z) / 6);
        c.lerp(new THREE.Color(0x2a2220).multiplyScalar(0.8 + noise(x / 3, z / 3) * 0.4), k * 0.92);
      }
    },
  });
  scene.add(terrain.mesh);
  town.heightAt = terrain.heightAt;
  const ctx = { scene, collision, rng, heightAt: terrain.heightAt };
  town.ctx = ctx;

  buildRoads(ctx);

  // ---------- houses ----------
  for (const u of UNITS) {
    const h = buildHouse(ctx, u);
    town.houses[u.num] = h;
    town.windows.push(h.windowMat);
    town.points[`door${u.num}`] = h.W(6.6, 0);
  }
  town.home = town.houses['333'];
  // The empty lot: a foundation, survey pegs, nothing else
  place(ctx, box(10.4, 0.3, 8.4, mat('concrete'), 1.5), EMPTY_LOT.x, 0.05, EMPTY_LOT.z);
  for (const [dx, dz] of [[-5, -4], [5, -4], [-5, 4], [5, 4]]) place(ctx, box(0.06, 0.6, 0.06, mat('planks')), EMPTY_LOT.x + dx, 0.3, EMPTY_LOT.z + dz);
  town.points.emptyLot = [EMPTY_LOT.x, EMPTY_LOT.z];

  buildBackyards(ctx, town);
  buildCivic(ctx, town);
  buildTransportYard(ctx);
  buildFacilityEdge(ctx, town);
  buildGroveFence(ctx, town);
  buildGrove(ctx);
  buildStreetlights(ctx, town);
  buildWaterTower(ctx);
  buildEdges(ctx);

  // Snowy pines around the outside of town (never in the grove)
  const pines = scatter(createRng(12), 260, { minR: 60, maxR: 175, spacing: 3.4, avoid: (x, z) => inTown(x + 11, z - 30, 6) || z - 30 < GROVE_FENCE_Z - 2 });
  buildPines(ctx, pines.map((p) => ({ ...p, x: p.x + 11, z: p.z - 30, scale: p.scale * 1.3 })), { snowy: true });

  town.details = buildDetails(ctx, town);
  return town;
}

// ---------- roads ----------
function buildRoads(ctx) {
  // Ground decals: no vertex wobble + pulled toward the camera in the
  // depth buffer, so they never flicker through the snow under them.
  const decal = (m, layer) => Object.assign(m, { polygonOffset: true, polygonOffsetFactor: -layer, polygonOffsetUnits: -layer * 2 });
  const asphalt = decal(lambert(0xffffff, { map: mat('asphalt').map, snap: false }), 1);
  const dashMat = decal(new THREE.MeshBasicMaterial({ color: 0x8a8460 }), 3);
  const circleMat = decal(lambert(0xffffff, { map: mat('asphalt').map, snap: false }), 2);
  const add = (w, d, x, z, m, y = 0.02) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, d), m);
    p.rotation.x = -Math.PI / 2;
    p.position.set(x, y, z);
    p.userData.noCast = true;
    p.receiveShadow = true;
    // world-sized UVs
    const uv = p.geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / 4, (uv.getY(i) * d) / 4);
    ctx.scene.add(p);
    return p;
  };
  for (const r of ROADS) {
    const [ax, az] = r.a, [bx, bz] = r.b;
    const along = Math.abs(bx - ax) > Math.abs(bz - az);
    const len = along ? Math.abs(bx - ax) : Math.abs(bz - az);
    const cx = (ax + bx) / 2, cz = (az + bz) / 2;
    if (along) {
      add(len, r.width, cx, cz, asphalt);
      for (let x = Math.min(ax, bx) + 2; x < Math.max(ax, bx); x += 6) add(2.4, 0.15, x, cz, dashMat, 0.03); // centre dashes
    } else {
      add(r.width, len, cx, cz, asphalt);
    }
  }
  const circle = new THREE.Mesh(new THREE.CircleGeometry(CUL_DE_SAC.r, 24), circleMat);
  circle.rotation.x = -Math.PI / 2;
  circle.position.set(CUL_DE_SAC.x, 0.025, CUL_DE_SAC.z);
  circle.userData.noCast = true;
  ctx.scene.add(circle);
  // The little island in the middle of the cul-de-sac
  place(ctx, cyl(2.2, 2.4, 0.3, mat('snow'), 12), CUL_DE_SAC.x, 0.15, CUL_DE_SAC.z);
  ctx.collision.addCircle(CUL_DE_SAC.x, CUL_DE_SAC.z, 2.2, { blocksSight: false });
  // Snow-plough banks along the road edges
  const bank = mat('snow');
  for (const side of [-1, 1]) {
    for (let z = -6; z > -78; z -= 16) {
      const b = box(0.9, 0.5, 5, bank, 2);
      b.position.set(side * 4.7, 0.2, z - 3 + side * 4);
      b.rotation.z = side * 0.2;
      ctx.scene.add(b);
    }
  }
}

// ---------- backyards: sheds, bins, washing lines (cover at night) ----------
function buildBackyards(ctx, town) {
  const shedMat = lambert(0x6a6a5c, { map: mat('siding').map });
  for (const u of UNITS) {
    const back = u.facing === 'east' ? -1 : 1; // direction of the back yard
    const bx = u.x + back * 6.8;
    // Bins by the side of every house
    for (const k of [0, 1]) {
      const bin = cyl(0.3, 0.27, 0.9, mat('darkMetal'), 8);
      place(ctx, bin, u.x - back * 3.5 + k * 0.7 * back, 0.45, u.z + 4.6);
      place(ctx, cyl(0.32, 0.32, 0.06, mat('snow'), 8), u.x - back * 3.5 + k * 0.7 * back, 0.93, u.z + 4.6);
    }
    ctx.collision.addBox(Math.min(u.x - back * 3.9, u.x - back * 2.4), u.z + 4.25, Math.max(u.x - back * 3.9, u.x - back * 2.4), u.z + 4.95, { blocksSight: false });
    if (Number(u.num[0]) % 2 === 1) {
      // Shed
      place(ctx, box(2.2, 2.0, 2.0, shedMat, 1.2), bx, 1.0, u.z - 2.2);
      place(ctx, box(2.5, 0.12, 2.3, mat('snow'), 2), bx, 2.06, u.z - 2.2);
      ctx.collision.addBoxCentered(bx, u.z - 2.2, 2.2, 2.0);
    } else {
      // Washing line, sheets frozen stiff
      for (const dz of [-2.5, 2.5]) place(ctx, box(0.06, 1.9, 0.06, mat('metal')), bx, 0.95, u.z + dz);
      place(ctx, box(0.01, 0.01, 5, mat('metal')), bx, 1.85, u.z);
      const sheet = lambert(0xd8d8cc, { side: THREE.DoubleSide });
      for (const dz of [-1.2, 0.4]) {
        const s = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.1), sheet);
        s.position.set(bx, 1.3, u.z + dz);
        s.rotation.y = Math.PI / 2;
        ctx.scene.add(s);
        ctx.collision.addBox(bx - 0.05, u.z + dz - 0.65, bx + 0.05, u.z + dz + 0.65, { blocksSight: true });
      }
    }
  }
  // Low fences along the back of the lots
  const picket = mat('planks');
  for (const x of [-19.5, 19.5]) {
    for (let z = -8; z > -86; z -= 4) {
      if (rngGap(z)) continue;
      place(ctx, box(0.06, 0.08, 3.9, picket), x, 0.7, z - 2);
      place(ctx, box(0.06, 0.08, 3.9, picket), x, 0.3, z - 2);
      place(ctx, box(0.08, 1.0, 0.08, picket), x, 0.5, z);
    }
  }
}
const rngGap = (z) => ((z * 7) % 3 === 0); // a few missing fence sections

// ---------- Commissary, Youth Work Office, School ----------
function buildCivic(ctx, town) {
  for (const [key, b] of Object.entries(BUILDINGS)) {
    const wall = lambert(b.color, { map: mat('concrete').map });
    const front = b.z - b.d / 2; // north face (the door side)
    place(ctx, box(b.w, b.h, b.d, wall, 1.5), b.x, b.h / 2, b.z);
    place(ctx, box(b.w + 0.6, 0.3, b.d + 0.6, mat('darkMetal'), 2), b.x, b.h + 0.15, b.z);
    place(ctx, box(b.w + 0.4, 0.14, b.d + 0.4, mat('snow'), 2), b.x, b.h + 0.36, b.z);
    ctx.collision.addBoxCentered(b.x, b.z, b.w, b.d);

    // Sign over the door
    const signW = Math.min(b.w * 0.6, 7);
    const sign = box(signW, 0.9, 0.08, lambert(0xffffff, { map: signTexture(b.sign, { bg: '#1c2a3a', fg: '#e8e4da', w: 192, h: 48 }) }), 99);
    const uv = sign.geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 99 / signW, uv.getY(i) * 99 / 0.9);
    sign.rotation.y = Math.PI;
    place(ctx, sign, b.x, b.h - 0.65, front - 0.06);

    // Doors + windows
    place(ctx, box(1.8, 2.3, 0.08, glow(0x0c0e10)), b.x, 1.15, front - 0.04);
    place(ctx, box(2.4, 0.1, 1.2, mat('darkMetal')), b.x, 2.6, front - 0.6);
    const winMat = glow(0x0c1014);
    town.windows.push(winMat);
    for (let x = b.x - b.w / 2 + 2; x < b.x + b.w / 2 - 1.5; x += 3) {
      if (Math.abs(x - b.x) < 1.8) continue;
      place(ctx, box(1.6, 1.0, 0.06, winMat), x, 1.7, front - 0.03);
    }
    town.points[key] = [b.x, front - 1.6];
  }

  // Youth Work Office: the service hatch where the Youth Officer sits
  const yo = BUILDINGS.youthOffice;
  const hatchX = yo.x - 3, hatchZ = yo.z - yo.d / 2;
  town.hatchMat = glow(0x6a5c40);
  place(ctx, box(1.4, 0.9, 0.05, town.hatchMat), hatchX, 1.55, hatchZ - 0.04);
  place(ctx, box(1.6, 0.08, 0.5, mat('metal')), hatchX, 1.08, hatchZ - 0.25);
  town.points.hatch = [hatchX, hatchZ - 1.2];
  town.npcSpots.youthOfficer = [hatchX, hatchZ + 0.6, Math.PI];

  // Commissary notice board (where the curfew notice goes)
  const cm = BUILDINGS.commissary;
  const boardX = cm.x + 5, boardZ = cm.z - cm.d / 2 - 0.1;
  place(ctx, box(2.2, 1.4, 0.08, lambert(0x9a7448)), boardX, 1.6, boardZ);
  for (const [dx, dy, k] of [[-0.6, 0.25, 'note'], [0.1, 0.3, 'calendar'], [0.6, -0.15, 'note'], [-0.4, -0.3, 'note']]) {
    buildWallPaper(ctx, boardX + dx, 1.6 + dy, boardZ - 0.06, Math.PI, k, [0.36, 0.45]);
  }
  town.points.noticeBoard = [boardX, boardZ - 1.3];
  town.noticeSpot = [boardX + 0.15, 1.45, boardZ - 0.065];

  // Bus shelter on Main Street
  place(ctx, box(3, 0.1, 1.4, mat('darkMetal')), -6, 2.4, 12.2);
  for (const dx of [-1.4, 1.4]) place(ctx, box(0.08, 2.4, 0.08, mat('metal')), -6 + dx, 1.2, 12.8);
  place(ctx, box(3, 1.6, 0.05, lambert(0x8a9aa8, { transparent: true, opacity: 0.35 })), -6, 1.5, 12.85);
  buildSign(ctx, -8.2, 11.6, Math.PI, ['ROUTE 3', 'FACILITY ONLY'], { w: 0.9, h: 0.5, postH: 1.8, posts: 1 });
}

// ---------- transport yard ----------
function buildTransportYard(ctx) {
  const Y = TRANSPORT_YARD;
  chainFence(ctx, [Y.minX, Y.maxZ], [Y.gateX - 3, Y.maxZ]);
  chainFence(ctx, [Y.gateX + 3, Y.maxZ], [Y.maxX, Y.maxZ]);
  chainFence(ctx, [Y.maxX, Y.maxZ], [Y.maxX, Y.minZ]);
  chainFence(ctx, [Y.maxX, Y.minZ], [Y.minX, Y.minZ]);
  chainFence(ctx, [Y.minX, Y.minZ], [Y.minX, Y.maxZ]);
  // Locked gate (Day 3 opens it)
  chainFence(ctx, [Y.gateX - 3, Y.maxZ], [Y.gateX + 3, Y.maxZ], { gate: true });
  buildSign(ctx, Y.gateX + 4.5, Y.maxZ + 0.6, 0, ['TRANSPORT', 'AUTHORISED ONLY'], { w: 1.6, h: 0.7 });
  const padMat = lambert(0x9a9ea2, { map: mat('concrete').map, snap: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  const pad = new THREE.Mesh(new THREE.PlaneGeometry(Y.maxX - Y.minX, Y.maxZ - Y.minZ), padMat);
  pad.rotation.x = -Math.PI / 2;
  pad.position.set((Y.minX + Y.maxX) / 2, 0.012, (Y.minZ + Y.maxZ) / 2);
  pad.userData.noCast = true;
  ctx.scene.add(pad);
  for (const [x, z, r] of [[36, -14, 0], [42, -14, 0], [48, -14, 0.05]]) {
    buildVan(ctx, x, z, r, { label: ['FACILITY', 'TRANSPORT'] });
    ctx.collision.addBoxCentered(x, z - 0.3, 2.3, 5.4);
  }
  // A long bus with blacked-out windows
  const bus = new THREE.Group();
  const body = box(2.5, 2.6, 10, lambert(0x3a4048, { map: mat('paint').map }), 2);
  body.position.y = 1.7;
  bus.add(body);
  for (const s of [-1, 1]) {
    const w = box(0.04, 0.8, 8.4, glow(0x050607));
    w.position.set(s * 1.26, 2.2, 0.3);
    bus.add(w);
  }
  for (const z of [-3.4, 3.4]) for (const s of [-1, 1]) {
    const wheel = cyl(0.5, 0.5, 0.3, lambert(0x141414), 10);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(s * 1.2, 0.5, z);
    bus.add(wheel);
  }
  place(ctx, bus, 54, 0, -22, 0);
  ctx.collision.addBoxCentered(54, -22, 2.6, 10.2);
  for (let i = 0; i < 6; i++) buildCrate(ctx, 34 + (i % 3) * 0.9, -30 + Math.floor(i / 3) * 0.9, 0.8, i * 0.3);
  buildBarrel(ctx, 58, -8);
}

// Tall chain-link fence between two points (axis-aligned).
function chainFence(ctx, a, b, { h = 2.6, gate = false } = {}) {
  const [ax, az] = a, [bx, bz] = b;
  const len = Math.hypot(bx - ax, bz - az);
  const alongX = Math.abs(bx - ax) > Math.abs(bz - az);
  const cx = (ax + bx) / 2, cz = (az + bz) / 2;
  const mesh = mat('metal');
  const posts = Math.max(1, Math.round(len / 3));
  for (let i = 0; i <= posts; i++) {
    const t = i / posts;
    place(ctx, box(0.08, h + 0.2, 0.08, gate ? mat('yellowPaint') : mat('darkMetal')), ax + (bx - ax) * t, (h + 0.2) / 2, az + (bz - az) * t);
  }
  const net = box(alongX ? len : 0.03, h, alongX ? 0.03 : len, lambert(0x8a9096, { map: mesh.map, transparent: true, opacity: 0.13, depthWrite: false }), 0.4);
  net.userData.noCast = true;
  place(ctx, net, cx, h / 2, cz);
  for (const y of [0.1, h - 0.05]) place(ctx, box(alongX ? len : 0.05, 0.05, alongX ? 0.05 : len, mat('darkMetal')), cx, y, cz);
  // Barbed wire on top
  place(ctx, box(alongX ? len : 0.02, 0.02, alongX ? 0.02 : len, mat('rust')), cx, h + 0.15, cz);
  ctx.collision.addBox(Math.min(ax, bx) - 0.06, Math.min(az, bz) - 0.06, Math.max(ax, bx) + 0.06, Math.max(az, bz) + 0.06, { blocksSight: false });
}

// ---------- the Facility side ----------
function buildFacilityEdge(ctx, town) {
  const X = FACILITY_FENCE_X;
  chainFence(ctx, [X, BOUNDS.minZ], [X, 1], { h: 4 });
  chainFence(ctx, [X, 11], [X, BOUNDS.maxZ], { h: 4 });
  // Gate barrier + booth
  place(ctx, box(0.12, 0.12, 9, mat('yellowPaint')), X - 0.5, 1.1, 6);
  ctx.collision.addBox(X - 0.6, 1, X - 0.4, 11);
  place(ctx, box(2.4, 2.6, 2.4, lambert(0x5a6068, { map: mat('concrete').map })), X - 3, 1.3, 13.4);
  place(ctx, box(2.6, 0.12, 2.6, mat('snow')), X - 3, 2.66, 13.4);
  const boothWin = glow(0x8a7a50);
  town.windows.push(boothWin);
  place(ctx, box(1.6, 0.8, 0.04, boothWin), X - 3, 1.6, 12.18);
  ctx.collision.addBoxCentered(X - 3, 13.4, 2.4, 2.4);
  buildSign(ctx, X - 2.5, -0.8, -Math.PI / 2, ['FACILITY', 'STAFF ONLY'], { w: 1.6, h: 0.7 });
  town.points.facilityGate = [X - 4, 6];

  // Floodlight towers along the fence: lamp heads + static beams
  town.floodHeads = [];
  for (const z of [-80, -50, -20, 22]) {
    place(ctx, box(0.25, 9, 0.25, mat('darkMetal')), X + 1.5, 4.5, z);
    const head = glow(0xfff4d8);
    town.floodHeads.push(head);
    place(ctx, box(0.8, 0.5, 0.5, head), X + 1.2, 9, z);
    const beam = new THREE.Mesh(new THREE.ConeGeometry(4.5, 12, 12, 1, true), beamMaterial(0xeef2ff, 0.12, 12));
    beam.position.set(X - 2, 4.5, z);
    beam.rotation.z = -0.55;
    beam.userData.noCast = beam.userData.noReceive = true;
    ctx.scene.add(beam);
  }

  // The Facility itself: never entered. Huge, dark, beyond the fence.
  const dark = lambert(0x1a1c20, { map: mat('concrete').map });
  for (const [x, z, w, h, d] of [[118, -10, 30, 22, 60], [104, 40, 18, 14, 24], [140, -60, 26, 30, 30], [100, -70, 12, 9, 20]]) {
    place(ctx, box(w, h, d, dark, 4), x, h / 2 - 0.5, z);
  }
  // Red aircraft lights on top
  town.redLights = [];
  for (const [x, y, z] of [[118, 22.4, -10], [140, 30.4, -60], [104, 14.4, 40]]) {
    const m = glow(0xff2010);
    town.redLights.push(m);
    place(ctx, box(0.5, 0.5, 0.5, m), x, y, z);
  }
  // Chimney stack
  place(ctx, cyl(1.4, 2.2, 34, dark, 10), 128, 17, 12);
}

// ---------- the grove fence ----------
function buildGroveFence(ctx, town) {
  const Z = GROVE_FENCE_Z;
  chainFence(ctx, [BOUNDS.minX - 6, Z], [-2, Z], { h: 3.2 });
  chainFence(ctx, [2, Z], [BOUNDS.maxX + 2, Z], { h: 3.2 });
  chainFence(ctx, [-2, Z], [2, Z], { h: 3.2, gate: true });
  // Chain + padlock on the gate
  place(ctx, box(0.4, 0.5, 0.06, mat('rust')), 0, 1.2, Z + 0.06);
  place(ctx, box(0.16, 0.2, 0.08, mat('metal')), 0, 0.95, Z + 0.1);
  buildSign(ctx, -3.6, Z + 0.4, 0, ['FACILITY PROPERTY', 'NO ENTRY'], { w: 1.7, h: 0.7 });
  buildSign(ctx, 3.6, Z + 0.4, 0, ['THE GROVE', 'IS CLOSED'], { w: 1.4, h: 0.7 });
  town.points.groveGate = [0, Z + 1.4];
  // Wristband tied to the gate (only shown on Night 1)
  const band = new THREE.Group();
  const strap = box(0.03, 0.22, 0.03, glow(0xd8d4c4));
  const tag = box(0.06, 0.04, 0.02, glow(0xe8e4dc));
  tag.position.y = -0.1;
  band.add(strap, tag);
  place(ctx, band, 0.6, 1.4, Z + 0.06);
  band.visible = false;
  town.wristband = band;
}

// ---------- the grove: pale trunks, dark red crowns, no snow ----------
function buildGrove(ctx) {
  const rng = createRng(444);
  const trees = [];
  for (let i = 0; i < 260; i++) {
    const x = -70 + rng() * 160;
    const z = GROVE_FENCE_Z - 4 - rng() * 70;
    // A clearing straight ahead of the gate, rows like they were planted
    const row = Math.round((x + 70) / 3.2) * 3.2 - 70;
    trees.push({ x: rng() < 0.6 ? row + (rng() - 0.5) * 0.3 : x, z, rot: rng() * 6.28, scale: 0.9 + rng() * 0.5, hue: rng() });
  }
  const trunk = new THREE.CylinderGeometry(0.12, 0.2, 9, 6);
  trunk.translate(0, 4.5, 0);
  const parts = [];
  for (let k = 0; k < 4; k++) {
    const blob = new THREE.IcosahedronGeometry(1.1 + rng() * 0.5, 0);
    jitter(blob, 0.3, rng);
    blob.translate((rng() - 0.5) * 1.4, 7.5 + k * 0.7, (rng() - 0.5) * 1.4);
    parts.push(verticalShade(blob, 0x2a0a08, 0x7a2018));
  }
  const crown = mergeGeometries(parts);
  const trunkMat = lambert(0xffffff, { map: mat('palebark').map });
  const crownMat = lambert(0xffffff, { vertexColors: true, map: mat('leaves').map });
  const d = new THREE.Object3D();
  const tm = new THREE.InstancedMesh(trunk, trunkMat, trees.length);
  const cm = new THREE.InstancedMesh(crown, crownMat, trees.length);
  trees.forEach((t, i) => {
    d.position.set(t.x, ctx.heightAt(t.x, t.z) - 0.2, t.z);
    d.rotation.set(0, t.rot, 0);
    d.scale.setScalar(t.scale);
    d.updateMatrix();
    tm.setMatrixAt(i, d.matrix);
    cm.setMatrixAt(i, d.matrix);
  });
  ctx.scene.add(tm, cm);
}

// ---------- streetlights ----------
// Every pole gets a glowing head and a pool of light on the snow.
// Only the few nearest the camera get a real light (see World.js).
function buildStreetlights(ctx, town) {
  const poolTex = softDotTexture();
  for (const [x, z] of STREETLIGHTS) {
    const toRoad = Math.abs(x) < 6 ? -Math.sign(x) : 0;
    const toMain = toRoad === 0 ? (z < 6 ? 1 : -1) : 0;
    place(ctx, cyl(0.07, 0.1, 5.2, mat('darkMetal'), 6), x, 2.6, z);
    const arm = box(Math.abs(toRoad) ? 1.2 : 0.08, 0.08, Math.abs(toMain) ? 1.2 : 0.08, mat('darkMetal'));
    place(ctx, arm, x + toRoad * 0.6, 5.1, z + toMain * 0.6);
    const headMat = glow(0xffe0a0);
    const hx = x + toRoad * 1.1, hz = z + toMain * 1.1;
    place(ctx, box(0.45, 0.14, 0.3, headMat), hx, 5.0, hz);
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.MeshBasicMaterial({
      map: poolTex, color: 0xffc070, transparent: true, opacity: 0.0, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(hx, 0.05, hz);
    pool.userData.noCast = pool.userData.noReceive = true;
    ctx.scene.add(pool);
    ctx.collision.addCircle(x, z, 0.15, { blocksSight: false });
    town.streetlights.push({ x: hx, z: hz, headMat, pool });
  }
}

function buildWaterTower(ctx) {
  const { x, z } = WATER_TOWER;
  for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) place(ctx, box(0.25, 14, 0.25, mat('darkMetal')), x + dx, 7, z + dz);
  place(ctx, cyl(3.6, 3.6, 4.5, lambert(0x9aa0a6, { map: mat('metal').map }), 14), x, 16.2, z);
  place(ctx, new THREE.Mesh(new THREE.ConeGeometry(3.9, 1.6, 14), mat('snow')), x, 19.2, z);
  const label = new THREE.Mesh(new THREE.PlaneGeometry(4, 1.2), lambert(0xffffff, { map: signTexture(['GROVE TOWN'], { bg: '#9aa0a6', fg: '#2a3240', w: 128, h: 32 }) }));
  label.position.set(x + 3.61, 16.2, z);
  label.rotation.y = Math.PI / 2;
  ctx.scene.add(label);
  ctx.collision.addBoxCentered(x, z, 4.4, 4.4, { blocksSight: false });
}

// ---------- edges: snowbanks + invisible walls ----------
function buildEdges(ctx) {
  const c = ctx.collision;
  c.addBox(BOUNDS.minX - 2, BOUNDS.minZ - 2, BOUNDS.minX, BOUNDS.maxZ + 2);
  c.addBox(BOUNDS.maxX, BOUNDS.minZ - 2, BOUNDS.maxX + 2, BOUNDS.maxZ + 2);
  c.addBox(BOUNDS.minX - 2, BOUNDS.maxZ, BOUNDS.maxX + 2, BOUNDS.maxZ + 2);
  c.addBox(BOUNDS.minX - 2, BOUNDS.minZ - 2, BOUNDS.maxX + 2, BOUNDS.minZ);
  const rng = createRng(7);
  const parts = [];
  const along = (ax, az, bx, bz) => {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 3);
    for (let i = 0; i <= n; i++) {
      const g = new THREE.IcosahedronGeometry(1.6 + rng() * 0.8, 0);
      jitter(g, 0.4, rng);
      g.scale(1.4, 0.55, 1.4);
      g.translate(ax + ((bx - ax) * i) / n, 0.2, az + ((bz - az) * i) / n);
      parts.push(g);
    }
  };
  along(BOUNDS.minX - 1, BOUNDS.minZ + 2, BOUNDS.minX - 1, BOUNDS.maxZ);
  along(BOUNDS.minX, BOUNDS.maxZ + 1, BOUNDS.maxX, BOUNDS.maxZ + 1);
  const bank = new THREE.Mesh(mergeGeometries(parts), mat('snow'));
  ctx.scene.add(bank);
}
