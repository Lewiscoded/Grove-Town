// =============================================================
// cabinMap.js — MAP 1: "The Cabin"
// A ranger station in the woods. The crew must restore power,
// radio dispatch, then clock out at the van.
//
// A map is one object with DATA (spawns, items, tasks, hiding
// spots, final objective) and three functions:
//   build(ctx)            -> draws the scenery + colliders
//   waypoints(collision)  -> points the entity uses to navigate
//   onTaskComplete(id, api) -> map-specific reactions to tasks
// Copy this file's shape to make a new map (see README).
// =============================================================

import * as THREE from 'three';
import { lambert, glow } from '../../render/materials.js';
import { noiseTexture } from '../../render/textures.js';
import { box, place, solidBox, addWall, buildHideBox, buildForest, buildVan, facingInfo } from '../common/props.js';

// ---------- layout reference (top-down, metres) ----------
// Cabin: x -5..5, z -4..4, front door on the south wall at x -2.8..-1.2
//   main room x -5..1, bedroom x 1..5 (doorway z 0.8..2.4)
// Generator (7.6, -2)   Shed x 14..18, z -14..-10 (open west side)
// Outhouse (-10, -9)    Weather station (-26, 18)   Hunting blind (10, 15)
// Van (0, 32) facing the cabin; dirt road runs south from it.

const HIDING_SPOTS = [
  { id: 'closet', label: 'bedroom closet', center: [4.5, 3.0], size: [0.8, 1.6], height: 2.3, facing: 'west', front: [3.5, 3.0] },
  { id: 'outhouse', label: 'outhouse', center: [-10, -9], size: [1.4, 1.4], height: 2.4, facing: 'south', front: [-10, -7.5] },
  { id: 'locker', label: 'shed locker', center: [17.4, -11], size: [0.8, 1.0], height: 2.1, facing: 'west', front: [16.3, -11] },
  { id: 'blind', label: 'hunting blind', center: [10, 15], size: [1.4, 1.4], height: 2.0, facing: 'north', front: [10, 13.5] },
];

// Fill in where the camera sits while hiding (just inside the slats).
for (const s of HIDING_SPOTS) {
  const off = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] }[s.facing];
  const half = (off[0] !== 0 ? s.size[0] : s.size[1]) / 2 - 0.22;
  s.view = [s.center[0] + off[0] * half, 1.5, s.center[1] + off[1] * half];
  s.viewYaw = facingInfo(s.facing).viewYaw; // look out through the slats
}

export default {
  id: 'cabin',
  name: 'The Cabin',
  description: 'A ranger station deep in the woods. The power is out.',
  seed: 1337,
  boundsRadius: 70,

  spawns: [[0, 26.5, 0], [2.6, 26.8, 0], [-2.6, 26.8, 0], [0, 24.6, 0]], // [x, z, yaw]
  entitySpawn: [-45, -40],

  intro: {
    radio: "Dispatch: Power's out at the ranger station. Get it running and check in before dawn.",
  },

  items: [
    { id: 'fuel', type: 'fuel', label: 'fuel can', pos: [15.8, 0.9, -13.5] },
    { id: 'fuse', type: 'fuse', label: 'spare fuse', pos: [-25.2, 0.62, 16.4] },
  ],

  // `after` = tasks that must be done first. `requiresItem` = item type to carry.
  // `noise` = how far away the entity hears it when finished.
  tasks: [
    { id: 'refuel', label: 'Refuel the generator', pos: [7.6, -2], hold: 3, requiresItem: 'fuel', noise: 6 },
    { id: 'start_gen', label: 'Start the generator', pos: [7.6, -2], hold: 2, after: ['refuel'], noise: 26, sound: 'generator' },
    { id: 'fuse', label: 'Replace the blown fuse', pos: [-1, -3.4], hold: 2.5, requiresItem: 'fuse', noise: 4 },
    { id: 'weather', label: 'Log the weather station reading', pos: [-26, 18], hold: 4, noise: 0 },
    { id: 'radio', label: 'Radio dispatch', pos: [-4.4, -0.5], hold: 2, after: ['start_gen', 'fuse', 'weather'], noise: 8 },
  ],

  hidingSpots: HIDING_SPOTS,

  // How this map is won. (Other maps can define other kinds later.)
  finalObjective: { kind: 'clockOut', label: 'Clock out at the van', pos: [1.9, 30.5] },

  // ---------------------------------------------------------
  build(ctx) {
    const { scene, rng } = ctx;
    const mats = {
      ground: lambert(0xffffff, { map: noiseTexture({ base: '#2d3a24', variance: 0.35, size: 64, repeat: [60, 60], seed: 3 }) }),
      dirt: lambert(0xffffff, { map: noiseTexture({ base: '#4a3a28', variance: 0.3, size: 32, repeat: [3, 20], seed: 4 }) }),
      wood: lambert(0xffffff, { map: noiseTexture({ base: '#5c4128', variance: 0.2, size: 32, planks: 8, repeat: [2, 1], seed: 5 }) }),
      darkWood: lambert(0xffffff, { map: noiseTexture({ base: '#3b2a1a', variance: 0.2, size: 32, planks: 6, seed: 6 }) }),
      floor: lambert(0xffffff, { map: noiseTexture({ base: '#4d3a22', variance: 0.2, size: 32, planks: 10, repeat: [4, 3], seed: 7 }) }),
      roof: lambert(0x2b2522),
      metal: lambert(0x55595c),
      rust: lambert(0x6b3b22),
      fabric: lambert(0x5a2f2f),
      rock: lambert(0x4a4a48),
    };

    // ---- ground + road ----
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(220, 220), mats.ground);
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);
    const road = new THREE.Mesh(new THREE.PlaneGeometry(5, 60), mats.dirt);
    road.rotation.x = -Math.PI / 2;
    road.position.set(0, 0.01, 52);
    scene.add(road);
    const yard = new THREE.Mesh(new THREE.CircleGeometry(9, 10), mats.dirt);
    yard.rotation.x = -Math.PI / 2;
    yard.position.set(0, 0.01, 6);
    scene.add(yard);

    // ---- cabin shell ----
    const W = { material: mats.wood };
    addWall(ctx, -5, -4, 5, -4, W);            // north
    addWall(ctx, -5, 4, -2.8, 4, W);           // south, left of door
    addWall(ctx, -1.2, 4, 5, 4, W);            // south, right of door
    addWall(ctx, -5, -4, -5, 4, W);            // west
    addWall(ctx, 5, -4, 5, 4, W);              // east
    addWall(ctx, 1, -4, 1, 0.8, W);            // interior wall
    addWall(ctx, 1, 2.4, 1, 4, W);
    place(ctx, box(1.6, 0.6, 0.2, mats.wood), -2, 2.5, 4);   // door header
    place(ctx, box(0.2, 0.6, 1.6, mats.wood), 1, 2.5, 1.6);  // doorway header

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(10, 8), mats.floor);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0.02, 0);
    scene.add(floor);

    // Gable roof: two slanted panels + triangle ends
    const slope = Math.atan2(1.8, 4.4);
    const panelLen = Math.hypot(4.4, 1.8) + 0.3;
    for (const side of [-1, 1]) {
      const panel = box(11, 0.15, panelLen, mats.roof);
      panel.position.set(0, 2.8 + 0.9, side * 2.2);
      panel.rotation.x = side * slope;
      scene.add(panel);
    }
    const gableGeo = new THREE.BufferGeometry();
    gableGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 2.8, -4, 0, 2.8, 4, 0, 4.6, 0], 3));
    gableGeo.computeVertexNormals();
    for (const gx of [-5, 5]) {
      const gable = new THREE.Mesh(gableGeo, lambert(0x4a3420, { side: THREE.DoubleSide }));
      gable.position.x = gx;
      scene.add(gable);
    }

    // Porch step
    place(ctx, box(2.4, 0.15, 1.2, mats.darkWood), -2, 0.075, 4.7);

    // Windows (dark until the power is back)
    const windowMat = glow(0x0b0d10);
    const windows = [
      place(ctx, box(1.2, 0.8, 0.05, windowMat), 2.8, 1.6, 4.12),
      place(ctx, box(0.05, 0.8, 1.2, windowMat), -5.12, 1.6, -1),
      place(ctx, box(0.05, 0.8, 1.2, windowMat), 5.12, 1.6, -2),
    ];

    // ---- interior ----
    solidBox(ctx, -3.0, -1.8, 1.4, 0.8, 0.9, mats.darkWood);                  // table
    place(ctx, box(0.25, 0.02, 0.35, lambert(0xd8d0b8)), -3.0, 0.82, -1.8);   // clipboard
    solidBox(ctx, -4.5, -0.5, 0.8, 0.8, 1.4, mats.darkWood);                  // radio desk
    const radio = place(ctx, box(0.5, 0.25, 0.3, mats.metal), -4.5, 0.93, -0.5);
    const radioLed = place(ctx, box(0.05, 0.05, 0.02, glow(0x220000)), -4.3, 0.98, -0.34);
    place(ctx, box(0.4, 0.5, 0.12, mats.metal), -1, 1.5, -3.84);               // fuse box
    solidBox(ctx, 3.85, -3.2, 1.9, 0.5, 1.1, mats.fabric);                    // bed
    solidBox(ctx, 2.2, -3.55, 0.6, 0.6, 0.6, mats.darkWood);                  // nightstand
    solidBox(ctx, -4.4, 3.3, 1.0, 1.0, 1.0, mats.darkWood);                   // crate by door

    // Ceiling bulbs + lights (off until power)
    const bulbMat = glow(0x2a2418);
    const lights = [];
    for (const [lx, lz] of [[-2, 0], [3, -1]]) {
      place(ctx, box(0.15, 0.15, 0.15, bulbMat), lx, 2.6, lz);
      const l = new THREE.PointLight(0xffd59a, 0, 11, 2);
      l.position.set(lx, 2.4, lz);
      scene.add(l);
      lights.push(l);
    }
    const porch = new THREE.PointLight(0xffc880, 0, 9, 2);
    porch.position.set(-2, 2.5, 4.6);
    scene.add(porch);
    lights.push(porch);
    place(ctx, box(0.15, 0.15, 0.15, bulbMat), -2, 2.4, 4.25);

    // ---- generator ----
    const gen = new THREE.Group();
    const genBody = box(1.2, 0.8, 0.7, lambert(0x7a6a2a));
    genBody.position.y = 0.55;
    const genFrame = box(1.3, 0.1, 0.8, mats.metal);
    genFrame.position.y = 0.1;
    gen.add(genBody, genFrame);
    gen.position.set(7.6, 0, -2);
    scene.add(gen);
    ctx.collision.addBoxCentered(7.6, -2, 1.3, 0.8);

    // ---- shed (open on the west side) ----
    const S = { material: mats.darkWood, h: 2.5 };
    addWall(ctx, 14, -14, 18, -14, S);
    addWall(ctx, 14, -10, 18, -10, S);
    addWall(ctx, 18, -14, 18, -10, S);
    place(ctx, box(4.4, 0.12, 4.4, mats.roof), 16, 2.55, -12);
    solidBox(ctx, 15.6, -13.55, 2.2, 0.9, 0.6, mats.wood); // workbench

    // ---- weather station ----
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.2, 5), mats.metal);
    pole.position.set(-26.6, 1.6, 18.6);
    scene.add(pole);
    ctx.collision.addCircle(-26.6, 18.6, 0.15);
    const anemometer = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const arm = box(0.6, 0.03, 0.03, mats.metal);
      arm.position.x = 0.3;
      const cup = box(0.1, 0.1, 0.1, mats.metal);
      cup.position.x = 0.6;
      const spoke = new THREE.Group();
      spoke.add(arm, cup);
      spoke.rotation.y = (i / 3) * Math.PI * 2;
      anemometer.add(spoke);
    }
    anemometer.position.set(-26.6, 3.2, 18.6);
    scene.add(anemometer);
    solidBox(ctx, -26.0, 18.0, 0.6, 1.1, 0.4, lambert(0xd0d0c8));   // instrument box
    solidBox(ctx, -25.2, 16.4, 0.7, 0.6, 0.7, mats.wood);           // crate (fuse sits on it)

    // ---- hiding spots ----
    for (const spot of HIDING_SPOTS) {
      buildHideBox(ctx, spot, spot.id === 'locker' ? mats.metal : mats.darkWood);
    }

    // ---- van ----
    buildVan(ctx, 0, 32, 0);

    // ---- forest ----
    const clearings = [
      [0, 0, 9.5], [7.6, -2, 3], [16, -12, 6], [-10, -9, 3.5], [-26, 17, 6], [10, 15, 3], [0, 30, 6],
    ];
    const trees = [];
    let attempts = 0;
    while (trees.length < 320 && attempts++ < 6000) {
      const a = rng() * Math.PI * 2;
      const r = 6 + Math.sqrt(rng()) * 62;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (Math.abs(x) < 4.5 && z > 18) continue; // road
      if (clearings.some(([cx, cz, cr]) => Math.hypot(x - cx, z - cz) < cr)) continue;
      if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 2.4)) continue;
      trees.push({ x, z, scale: 0.8 + rng() * 0.7, rot: rng() * 6.28, hue: rng() });
    }
    // Dense ring at the edge so the world feels endless (no colliders needed)
    const ring = [];
    for (let i = 0; i < 140; i++) {
      const a = (i / 140) * Math.PI * 2 + rng() * 0.03;
      const r = 71 + rng() * 6;
      ring.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, scale: 1.2 + rng() * 0.6, rot: rng() * 6.28, hue: rng() });
    }
    buildForest(ctx, trees);
    buildForest({ ...ctx, collision: { addCircle() {} } }, ring);

    // Rocks + stumps for detail
    for (let i = 0; i < 40; i++) {
      const a = rng() * Math.PI * 2, r = 10 + rng() * 55;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (Math.abs(x) < 4.5 && z > 18) continue;
      const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3 + rng() * 0.5, 0), mats.rock);
      rock.position.set(x, 0.1, z);
      rock.rotation.set(rng(), rng(), rng());
      scene.add(rock);
    }

    // ---- per-map effects the game can trigger ----
    let powered = false;
    let flickerT = 0;
    return {
      setPower(on) {
        powered = on;
        for (const l of lights) l.intensity = on ? 9 : 0;
        bulbMat.color.set(on ? 0xffe2a8 : 0x2a2418);
        windowMat.color.set(on ? 0xc89a4a : 0x0b0d10);
        radioLed.material.color.set(on ? 0x30ff40 : 0x220000);
      },
      update(dt, time) {
        anemometer.rotation.y += dt * 1.6;
        // Lights flicker now and then once powered
        if (powered) {
          flickerT -= dt;
          if (flickerT <= 0) {
            flickerT = 2 + Math.random() * 6;
            lights[0].intensity = 2;
            setTimeout(() => { if (powered) lights[0].intensity = 9; }, 90 + Math.random() * 120);
          }
        }
      },
    };
  },

  // ---------------------------------------------------------
  // Navigation waypoints: hand-placed ones for doorways/rooms,
  // plus a grid across the woods. Points inside solid objects are removed.
  waypoints(collision) {
    const points = [
      [-2, 5.6], [-2, 2.6], [-2.4, 0.4], [-0.4, -2.6], [-0.5, 1.6], [2.4, 1.6], [2.8, -0.8], [3.4, 3.0],
      [12.2, -12], [15.6, -11.6], [16.2, -11], [-10, -7.2], [10, 13.2], [-24, 16], [7.6, 0], [3, 28],
    ];
    for (let x = -60; x <= 60; x += 12) {
      for (let z = -60; z <= 60; z += 12) {
        if (Math.hypot(x, z) > 62) continue;
        points.push([x, z]);
      }
    }
    return points.filter(([x, z]) => !collision.isInsideBox(x, z, 0.6));
  },

  // ---------------------------------------------------------
  // Map-specific reactions. `api` gives safe access to the session.
  onTaskComplete(id, api) {
    if ((id === 'start_gen' || id === 'fuse') && api.isDone('start_gen') && api.isDone('fuse')) {
      api.setPower(true);
      api.message('The cabin lights flicker on.');
    }
    if (id === 'start_gen' && !api.isDone('fuse')) {
      api.message('The generator is running, but nothing has power. Check the fuse box.');
    }
    if (id === 'radio') {
      api.radio('Dispatch: Copy that, crew of four. Head back to the van and clock out.', 0);
      api.radio('Dispatch: ...wait. There was no crew scheduled tonight.', 5);
    }
  },
};
