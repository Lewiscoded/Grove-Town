// =============================================================
// house.js — the Facility staff house. Every unit in Grove Town
// is the same house (that's the point). Unit 333 — yours — also
// gets an interior.
//
// Local frame: the front door is on the +X wall, the house spans
// x -5..5 (depth) and z -4..4 (width). `facing: 'west'` turns it
// around (180°) so the door faces the other side of the street.
// =============================================================

import * as THREE from 'three';
import { lambert, glow, mat } from '../render/materials.js';
import { signTexture } from '../render/textures.js';
import { box, cyl, buildBed, buildTable, buildChair, buildShelf, buildRug, buildWallPaper, buildLamp } from './props.js';

const WALL_H = 2.7;
const T = 0.2; // wall thickness

export function buildHouse(ctx, unit) {
  const s = unit.facing === 'west' ? -1 : 1;
  const cx = unit.x, cz = unit.z;
  const rot = s === 1 ? 0 : Math.PI;
  // local -> world
  const W = (lx, lz) => [cx + s * lx, cz + s * lz];
  const addLocal = (mesh, lx, y, lz, ry = 0) => {
    const [x, z] = W(lx, lz);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rot + ry;
    ctx.scene.add(mesh);
    return mesh;
  };
  const boxLocal = (minX, minZ, maxX, maxZ, opts) => {
    const [ax, az] = W(minX, minZ), [bx, bz] = W(maxX, maxZ);
    return ctx.collision.addBox(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), opts);
  };

  const siding = mat('siding');
  const trim = lambert(0xe8e4da);
  const windowMat = glow(0x0c1014);
  const out = { unit, windowMat, W, rot };

  // ---------- shell ----------
  if (!unit.interior) {
    addLocal(box(10, WALL_H, 8, siding, 1.2), 0, WALL_H / 2, 0);
    boxLocal(-5, -4, 5, 4);
  } else {
    buildInterior(ctx, out, { addLocal, boxLocal, siding });
  }
  // foundation (your house's sits flush, so the furniture stands on the floor)
  if (unit.interior) addLocal(box(10.4, 0.12, 8.4, mat('concrete'), 1.5), 0, -0.05, 0);
  else addLocal(box(10.4, 0.3, 8.4, mat('concrete'), 1.5), 0, 0.05, 0);

  // ---------- roof (ridge runs front to back) ----------
  const slope = Math.atan2(1.6, 4);
  const panelW = Math.hypot(4, 1.6) + 0.5;
  for (const side of [-1, 1]) {
    const panel = box(10.8, 0.16, panelW, mat('roof'), 1.4);
    addLocal(panel, 0, WALL_H + 0.8, side * 2.05);
    panel.rotation.x = side * slope * s;
    const snow = box(10.9, 0.12, panelW - 0.15, mat('snow'), 2);
    addLocal(snow, 0, WALL_H + 0.93, side * 2.05);
    snow.rotation.x = side * slope * s;
  }
  const gable = new THREE.BufferGeometry();
  gable.setAttribute('position', new THREE.Float32BufferAttribute([0, WALL_H, -4, 0, WALL_H, 4, 0, WALL_H + 1.6, 0], 3));
  gable.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 6, 0, 3, 1.4], 2));
  gable.computeVertexNormals();
  for (const gx of [-5.02, 5.02]) addLocal(new THREE.Mesh(gable, lambert(0xffffff, { map: siding.map, side: THREE.DoubleSide })), gx, 0, 0);
  addLocal(box(0.6, 1.4, 0.6, mat('concrete')), -2.5, WALL_H + 1.4, 2.2); // chimney

  // ---------- front: door, porch, windows, number ----------
  addLocal(box(1.4, 0.15, 2.4, mat('concrete')), 5.7, 0.08, 0);          // step
  addLocal(box(1.6, 0.08, 2.4, mat('roof')), 5.8, 2.6, 0);               // canopy
  out.porchMat = glow(0x2a2418);
  addLocal(box(0.12, 0.12, 0.12, out.porchMat), 5.2, 2.3, 0.9);         // porch bulb
  for (const lz of [-2.6, 2.6]) {
    // (in front of the 0.2m-thick interior wall too, so nothing z-fights)
    addLocal(box(0.04, 0.9, 1.2, windowMat), 5.15, 1.55, lz);
    addLocal(box(0.06, 1.05, 1.35, trim), 5.11, 1.55, lz);
  }
  const plate = box(0.04, 0.3, 0.6, lambert(0xffffff, { map: signTexture([unit.num], { bg: '#1c2a3a', fg: '#e8e4da', w: 64, h: 32 }) }), 99);
  const uv = plate.geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 99 / 0.6, uv.getY(i) * 99 / 0.3);
  addLocal(plate, 5.16, 2.05, -1.0);

  if (!unit.interior) {
    out.doorMesh = addLocal(box(0.08, 2.1, 1.1, mat('darkWood')), 5.06, 1.05, 0);
  }

  // Mailbox + fence + path (front yard runs to the street)
  addLocal(cyl(0.05, 0.05, 1.1, mat('darkWood'), 5), 8.1, 0.55, -1.6);
  addLocal(box(0.45, 0.3, 0.3, mat('darkMetal')), 8.1, 1.2, -1.6);
  addLocal(box(2.8, 0.04, 1.2, mat('concrete')), 7.2, 0.04, 0);         // path
  const picket = mat('planks');
  for (const [a, b] of [[-4, -0.8], [0.8, 4]]) {
    const len = b - a;
    addLocal(box(0.06, 0.08, len, picket), 8.5, 0.55, (a + b) / 2);
    addLocal(box(0.06, 0.08, len, picket), 8.5, 0.25, (a + b) / 2);
    for (let p = 0; p <= Math.round(len / 0.4); p++) addLocal(box(0.08, 0.8, 0.08, picket), 8.5, 0.4, a + p * (len / Math.round(len / 0.4)));
  }

  return out;
}

// =========================================================
// Unit 333's interior
//   front room (living + kitchen) x 0..5
//   your bedroom x -5..0, z -4..0   (window on the z = -4 wall)
//   parents' room x -5..0, z 0..4
// =========================================================
function buildInterior(ctx, out, { addLocal, boxLocal, siding }) {
  const inner = lambert(0xc8c0b0, { map: mat('planks').map });
  const wall = (lx1, lz1, lx2, lz2, material = siding, h = WALL_H, y0 = 0) => {
    const alongX = Math.abs(lz1 - lz2) < 1e-6;
    const len = alongX ? Math.abs(lx2 - lx1) : Math.abs(lz2 - lz1);
    const m = box(alongX ? len : T, h, alongX ? T : len, material, 1.2);
    addLocal(m, (lx1 + lx2) / 2, y0 + h / 2, (lz1 + lz2) / 2);
    return m;
  };

  // Outer shell
  wall(5, -4, 5, -0.6); wall(5, 0.6, 5, 4);                     // front, door gap
  wall(5, -0.6, 5, 0.6, siding, WALL_H - 2.15, 2.15);           // over the door
  boxLocal(4.9, -4, 5.1, -0.6); boxLocal(4.9, 0.6, 5.1, 4);
  wall(-5, -4, -5, 4); boxLocal(-5.1, -4, -4.9, 4);             // back
  wall(-5, 4, 5, 4); boxLocal(-5, 3.9, 5, 4.1);                 // parents' side
  // bedroom side: window gap x -3.4..-1.8, y 1.0..1.9
  wall(-5, -4, -3.4, -4); wall(-1.8, -4, 5, -4);
  wall(-3.4, -4, -1.8, -4, siding, 1.0, 0);
  wall(-3.4, -4, -1.8, -4, siding, WALL_H - 1.9, 1.9);
  boxLocal(-5, -4.1, 5, -3.9);
  out.bedroomWindowMat = glow(0x0c1014, { transparent: true, opacity: 0.25 });
  addLocal(box(1.6, 0.9, 0.02, out.bedroomWindowMat), -2.6, 1.45, -4);

  // Partitions
  wall(0, -4, 0, -2.8, inner); wall(0, -1.6, 0, 1.6, inner); wall(0, 2.8, 0, 4, inner);
  boxLocal(-0.1, -4, 0.1, -2.8); boxLocal(-0.1, -1.6, 0.1, 1.6); boxLocal(-0.1, 2.8, 0.1, 4);
  wall(-5, 0, 0, 0, inner); boxLocal(-5, -0.1, 0, 0.1);
  for (const lz of [-2.2, 2.2]) wall(0, lz - 0.6, 0, lz + 0.6, inner, WALL_H - 2.1, 2.1); // over doorways

  // Floor + ceiling
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(9.8, 7.8), lambert(0xffffff, { map: mat('floor').map }));
  floor.rotation.x = -Math.PI / 2;
  addLocal(floor, 0, 0.02, 0);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  addLocal(box(10, 0.1, 8, lambert(0xd8d4ca)), 0, WALL_H + 0.05, 0);

  // Front door (opens inward; collider switched off when open)
  const hinge = new THREE.Group();
  const slab = box(0.08, 2.1, 1.15, mat('darkWood'));
  slab.position.set(0, 1.05, 0.575);
  const knob = box(0.08, 0.06, 0.06, mat('metal'));
  knob.position.set(-0.06, 1.0, 1.0);
  hinge.add(slab, knob);
  addLocal(hinge, 4.96, 0.02, -0.6);
  out.doorHinge = hinge;
  out.doorCollider = boxLocal(4.85, -0.6, 5.05, 0.6);
  out.setDoor = (open) => {
    out.doorOpen = open;
    hinge.rotation.y = out.rot + (open ? Math.PI / 2 : 0);
    out.doorCollider.off = open;
  };

  // ---------- your bedroom ----------
  const [bx, bz] = out.W(-4.05, -1.0);
  buildBed(ctx, bx, bz, out.rot + Math.PI / 2);
  const [dx, dz] = out.W(-1.0, -3.45);
  buildTable(ctx, dx, dz, 1.3, 0.6, out.rot, { h: 0.75 });
  addLocal(box(0.35, 0.25, 0.3, lambert(0x2a2a2a)), -0.8, 0.9, -3.5);   // cassette radio
  const [rx, rz] = out.W(-2.5, -2.2);
  buildRug(ctx, rx, rz, 1.6, 1.0, out.rot);
  // Cork board (the clue wall)
  out.corkMat = lambert(0x9a7448);
  addLocal(box(1.6, 1.0, 0.04, out.corkMat), -2.6, 1.6, -0.14);
  for (const [lx, ly] of [[-3.1, 1.75], [-2.4, 1.45], [-2.0, 1.85]]) {
    const [px, pz] = out.W(lx, -0.17);
    buildWallPaper(ctx, px, ly, pz, out.rot + Math.PI, 'note', [0.22, 0.28]);
  }
  // A poster, the kind every kid in town has
  const [ppx, ppz] = out.W(-4.88, -2.4);
  buildWallPaper(ctx, ppx, 1.6, ppz, out.rot + Math.PI / 2, 'map', [0.6, 0.8]);

  // ---------- parents' room ----------
  const [pbx, pbz] = out.W(-4.05, 2.2);
  buildBed(ctx, pbx, pbz, out.rot + Math.PI / 2);
  addLocal(box(1.2, 2.0, 0.6, mat('darkWood')), -0.9, 1.2, 3.55);        // wardrobe
  boxLocal(-1.5, 3.25, -0.3, 3.9);

  // ---------- front room ----------
  addLocal(box(2.2, 0.8, 0.9, mat('fabric')), 3.0, 0.6, -3.35);          // couch
  boxLocal(1.9, -3.8, 4.1, -2.9);
  addLocal(box(0.9, 0.6, 0.5, lambert(0x1a1a1a)), 1.4, 0.95, -0.75);     // TV on a stand
  out.tvMat = glow(0x0a0c0e);
  addLocal(box(0.7, 0.45, 0.02, out.tvMat), 1.4, 0.98, -0.49);
  addLocal(box(0.9, 0.6, 0.5, mat('darkWood')), 1.4, 0.4, -0.75);
  boxLocal(0.95, -1.0, 1.85, -0.5);
  const [tx, tz] = out.W(2.6, 1.6);
  buildTable(ctx, tx, tz, 1.2, 0.8, out.rot);                            // kitchen table
  buildChair(ctx, ...out.W(2.6, 2.4), out.rot + Math.PI);
  addLocal(box(3.0, 0.9, 0.6, mat('darkWood')), 2.6, 0.65, 3.6);         // counter
  boxLocal(1.1, 3.3, 4.1, 3.9);
  addLocal(box(0.7, 1.8, 0.65, lambert(0xd8d4c8)), 4.5, 1.1, 3.55);      // fridge
  boxLocal(4.15, 3.2, 4.85, 3.9);
  const [shx, shz] = out.W(-0.25, -0.9);
  void shx; void shz; void buildShelf;

  // Lights (on by day/evening, off once the house is asleep)
  out.lights = [
    buildLamp(ctx, ...lampPos(out, 2.6, 0.2), { intensity: 6, distance: 9 }),
    buildLamp(ctx, ...lampPos(out, -2.5, -2.0), { intensity: 4, distance: 7 }),
  ];
  // Moonlight spilling in through your bedroom window at night
  out.moonSpill = new THREE.PointLight(0x7088c0, 0, 6, 1.5);
  const [mx, mz] = out.W(-2.6, -3.2);
  out.moonSpill.position.set(mx, 1.6, mz);
  ctx.scene.add(out.moonSpill);

  // Anchor points the story uses (world coords)
  out.points = {
    bedroomSpawn: out.W(-2.0, -1.6),
    bed: out.W(-4.0, -1.0),
    clueWall: out.W(-2.6, -0.6),
    desk: out.W(-1.0, -2.9),
    windowInside: out.W(-2.6, -3.4),
    windowOutside: out.W(-2.6, -5.1),
    doorInside: out.W(4.2, 0),
    doorOutside: out.W(6.4, 0),
    kitchenTable: out.W(2.6, 0.9),
    tv: out.W(1.4, 0.2),
  };
  out.setDoor(false);
}

function lampPos(out, lx, lz) {
  const [x, z] = out.W(lx, lz);
  return [x, 2.3, z];
}
