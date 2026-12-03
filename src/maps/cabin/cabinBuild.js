// =============================================================
// cabinBuild.js — draws "The Cabin" map (visuals + colliders).
// The gameplay DATA (tasks, items, hiding spots) is in cabinMap.js.
// Split into sections so each area is easy to find and edit.
// =============================================================

import * as THREE from 'three';
import { lambert, glow, mat } from '../../render/materials.js';
import {
  box, cyl, place, group, addWall, buildWindow, buildDoorway, buildHideBox,
  buildTable, buildChair, buildBed, buildShelf, buildStove, buildRug, buildCrate, buildBarrel,
  buildLamp, buildSign, buildWallPaper, buildWoodpile, buildChoppingBlock, buildPicnicTable,
  buildFence, buildPowerPole, buildWire, buildGenerator, buildPorch, buildVan,
} from '../common/props.js';
import {
  createTerrain, scatter, buildPines, buildDeadTrees, buildBushes, buildGrass,
  buildRocks, buildFallenLogs, buildStumps,
} from '../common/nature.js';

// Flat areas (no hills) around buildings: [x, z, radius]
const CLEARINGS = [
  [0, 0, 10], [7.6, -2, 3], [16, -12, 6], [-10, -9, 3.5], [-26, 17, 6], [10, 15, 3], [0, 30, 6],
  [-32, -14, 2.5], [24, 22, 2.5], [6, -36, 2.5], // trail cameras
];
// Dirt road + foot trails (flattened, drawn as dirt)
const ROADS = [
  { a: [0, 22], b: [0, 90], width: 3.2 },
  { a: [-2, 6], b: [0, 27], width: 1.2 },
  { a: [6, 0], b: [14, -11], width: 0.9 },
  { a: [-5, 4], b: [-24, 16], width: 0.9 },
  { a: [-5, -3], b: [-10, -7.5], width: 0.7 },
  { a: [2, 8], b: [10, 13.5], width: 0.7 },
];

export function buildCabinMap(ctx, map) {
  const terrain = createTerrain({ seed: map.seed, flatZones: CLEARINGS, roads: ROADS, rimRadius: 56 });
  ctx.scene.add(terrain.mesh);
  ctx.heightAt = terrain.heightAt;

  const lamps = [];
  const windows = [];

  buildCabin(ctx, lamps, windows);
  buildYard(ctx, lamps);
  buildShed(ctx);
  const anemometer = buildWeatherStation(ctx);
  for (const spot of map.hidingSpots) buildHideBox(ctx, spot, spot.id === 'locker' ? mat('darkMetal') : mat('darkWood'), { roof: spot.id === 'outhouse' || spot.id === 'blind' });
  buildVan(ctx, 0, 32, 0);
  buildTaskProps(ctx);
  buildForest(ctx, terrain);

  // ---- effects the game can trigger ----
  let powered = false;
  let flickerT = 3;
  let stormT = 0; // heavy flickering (when it escalates)
  return {
    heightAt: terrain.heightAt,
    setPower(on) {
      powered = on;
      for (const l of lamps) {
        l.light.intensity = on ? l.intensity : 0;
        l.bulbMat.color.set(on ? 0xffe2a8 : 0x2a2418);
      }
      for (const w of windows) w.color.set(on ? 0xc8964a : 0x0a0e12);
    },
    // The lights stutter for a few seconds
    flicker(seconds) {
      stormT = Math.max(stormT, seconds);
    },
    update(dt) {
      anemometer.rotation.y += dt * 1.6;
      if (!powered) return;
      if (stormT > 0) {
        stormT -= dt;
        for (const l of lamps) l.light.intensity = Math.random() < 0.5 ? 0 : l.intensity * Math.random();
        if (stormT <= 0) for (const l of lamps) l.light.intensity = l.intensity;
        return;
      }
      // Bulbs flicker now and then
      flickerT -= dt;
      if (flickerT <= 0) {
        flickerT = 2 + Math.random() * 7;
        const l = lamps[Math.floor(Math.random() * lamps.length)];
        l.light.intensity = l.intensity * 0.2;
        setTimeout(() => { if (powered) l.light.intensity = l.intensity; }, 80 + Math.random() * 160);
      }
    },
  };
}

// =========================================================
// The cabin: x -5..5, z -4..4, door on the south wall (x -2.8..-1.2)
// =========================================================
function buildCabin(ctx, lamps, windows) {
  const logs = { material: mat('logs'), unit: 1.0 };

  // Foundation
  place(ctx, box(10.6, 0.3, 8.6, mat('concrete'), 1.5), 0, 0.0, 0);

  // Walls
  addWall(ctx, -5, -4, 5, -4, logs);
  addWall(ctx, -5, 4, -2.8, 4, logs);
  addWall(ctx, -1.2, 4, 5, 4, logs);
  addWall(ctx, -5, -4, -5, 4, logs);
  addWall(ctx, 5, -4, 5, 4, logs);
  addWall(ctx, 1, -4, 1, 0.8, { material: mat('planks'), t: 0.16 });
  addWall(ctx, 1, 2.4, 1, 4, { material: mat('planks'), t: 0.16 });
  buildDoorway(ctx, -2, 4, 'x', { openAngle: 1.9 });
  buildDoorway(ctx, 1, 1.6, 'z', { openAngle: -1.4 });

  // Corner log ends (classic log cabin look)
  for (const [x, z] of [[-5, -4], [5, -4], [-5, 4], [5, 4]]) place(ctx, box(0.4, 2.9, 0.4, mat('logs'), 1), x, 1.45, z);

  // Windows
  windows.push(buildWindow(ctx, 2.9, 1.55, 4, 'x'));
  windows.push(buildWindow(ctx, -3.6, 1.55, -4, 'x'));
  windows.push(buildWindow(ctx, -5, 1.55, 0.6, 'z'));
  windows.push(buildWindow(ctx, 5, 1.55, -1.4, 'z'));

  // Floor
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(9.8, 7.8), lambert(0xffffff, { map: mat('floor').map.clone() }));
  floor.material.map.repeat.set(4, 3);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0.16, 0);
  ctx.scene.add(floor);

  // Gable roof: two slanted panels + triangle ends + ceiling beams
  const slope = Math.atan2(1.8, 4.4);
  const panelLen = Math.hypot(4.4, 1.8) + 0.6;
  for (const side of [-1, 1]) {
    const panel = box(11.4, 0.18, panelLen, mat('roof'), 1.4);
    panel.position.set(0, 2.8 + 0.92, side * 2.3);
    panel.rotation.x = side * slope;
    ctx.scene.add(panel);
  }
  place(ctx, box(11.6, 0.2, 0.25, mat('darkWood')), 0, 4.65, 0); // ridge cap
  const gableGeo = new THREE.BufferGeometry();
  gableGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 2.8, -4, 0, 2.8, 4, 0, 4.6, 0], 3));
  gableGeo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 6, 0, 3, 1.5], 2));
  gableGeo.computeVertexNormals();
  for (const gx of [-5.05, 5.05]) {
    const gable = new THREE.Mesh(gableGeo, lambert(0xffffff, { map: mat('planks').map, side: THREE.DoubleSide }));
    gable.position.x = gx;
    ctx.scene.add(gable);
  }
  for (const bx of [-3, 0, 3]) place(ctx, box(0.16, 0.2, 8.2, mat('darkWood')), bx, 2.75, 0); // beams

  // Chimney pipe sticking out of the roof
  place(ctx, cyl(0.1, 0.1, 1.2, mat('darkMetal'), 8), -4.3, 3.6, -3.2);
  place(ctx, cyl(0.2, 0.2, 0.08, mat('darkMetal'), 8), -4.3, 4.22, -3.2);

  // Porch
  buildPorch(ctx, 0, 4.12, 10, 2.2, 0, { roofY: 2.55, gap: [-2.8, -1.2] });
  ctx.collision.addBox(-5, 6.15, -2.8, 6.3, { blocksSight: false }); // front railings
  ctx.collision.addBox(-1.2, 6.15, 5, 6.3, { blocksSight: false });
  ctx.collision.addBox(-5.0, 4.1, -4.85, 6.3, { blocksSight: false }); // side railings
  ctx.collision.addBox(4.85, 4.1, 5.0, 6.3, { blocksSight: false });
  buildChair(ctx, 3.6, 5.2, -0.3);
  lamps.push(buildLamp(ctx, -2, 2.3, 5.0, { intensity: 6, distance: 9 }));

  // ---- main room (x -5..1) ----
  buildRug(ctx, -2.1, 0.6, 2.6, 1.8, 0.05);
  buildTable(ctx, -3.0, -1.6, 1.4, 0.9);
  buildChair(ctx, -3.0, -0.8, Math.PI);
  buildChair(ctx, -2.0, -2.4, 0, { tipped: true }); // knocked over...
  place(ctx, box(0.24, 0.02, 0.32, lambert(0xd8d0b8)), -3.2, 0.82, -1.7, 0.3);   // clipboard
  place(ctx, cyl(0.04, 0.035, 0.09, lambert(0xd0c8b8), 8), -2.6, 0.85, -1.4);       // mug

  // Radio desk (task: radio dispatch)
  buildTable(ctx, -4.5, -0.5, 0.8, 1.4, 0, { h: 0.78 });
  place(ctx, box(0.5, 0.26, 0.32, mat('darkMetal')), -4.55, 0.94, -0.6);
  place(ctx, box(0.3, 0.1, 0.02, glow(0x1a2a1a)), -4.55, 0.98, -0.43);              // radio dial
  place(ctx, box(0.06, 0.18, 0.06, mat('darkMetal')), -4.6, 0.9, -0.05);            // mic
  place(ctx, cyl(0.01, 0.01, 0.8, mat('darkMetal'), 4), -4.65, 1.3, -0.7);          // antenna
  buildChair(ctx, -3.8, -0.5, -Math.PI / 2);

  // Fuse box (task: replace the fuse)
  place(ctx, box(0.45, 0.55, 0.14, mat('darkMetal')), -1, 1.5, -3.82);
  place(ctx, box(0.04, 1.2, 0.04, mat('darkMetal')), -1, 2.3, -3.85); // conduit

  // Stove, shelf, crates
  buildStove(ctx, -4.3, -3.25, 0, { pipeTo: 3.0 });
  buildShelf(ctx, 0.7, -2.6, Math.PI / 2, { rng: ctx.rng });
  buildCrate(ctx, -4.4, 3.3, 0.8, 0.2);
  buildCrate(ctx, -4.35, 3.3, 0.5, 0.6, 0.8);

  // Papers on the walls
  buildWallPaper(ctx, -2.4, 1.7, -3.86, 0, 'map', [0.6, 0.75]);
  buildWallPaper(ctx, -4.86, 1.6, -2.0, Math.PI / 2, 'calendar');
  buildWallPaper(ctx, 0.9, 1.5, -1.0, -Math.PI / 2, 'note');

  lamps.push(buildLamp(ctx, -2, 2.45, 0, { intensity: 9, distance: 11 }));

  // ---- bedroom (x 1..5) ----
  buildBed(ctx, 3.85, -3.0, 0);
  buildCrate(ctx, 2.6, -3.6, 0.5);
  place(ctx, cyl(0.03, 0.03, 0.1, lambert(0xd8d0c0), 6), 2.6, 0.56, -3.6);   // candle
  buildRug(ctx, 3.0, -0.6, 1.4, 1.0, 0.2);
  for (let i = 0; i < 5; i++) buildWallPaper(ctx, 1.12, 1.0 + i * 0.32, -2.6 + (i % 2) * 0.4, Math.PI / 2, 'note', [0.25, 0.3]);
  lamps.push(buildLamp(ctx, 3, 2.45, -1, { intensity: 7, distance: 9 }));
}

// =========================================================
// Yard: generator, power, signs, woodpile, path lamps, fence
// =========================================================
function buildYard(ctx, lamps) {
  buildGenerator(ctx, 7.6, -2, Math.PI / 2);
  buildBarrel(ctx, 8.9, -3.4);
  buildBarrel(ctx, 9.6, -2.6, { tipped: true });

  const pole = buildPowerPole(ctx, 9.2, -5.6);
  buildWire(ctx, pole, [5.0, 2.9, -3.6], 0.5);
  const far = buildPowerPole(ctx, 26, -26, 0.6);
  buildWire(ctx, pole, far, 1.4);

  buildSign(ctx, -5.8, 10, 0.25, ['RANGER STATION 07', 'NORTHLINE FOREST SVC']);
  buildSign(ctx, 3.2, 21, -0.1, ['NO ENTRY', 'AFTER DARK'], { w: 1.0, h: 0.6, postH: 1.2, posts: 1 });

  buildWoodpile(ctx, -6.4, 1.6, Math.PI / 2);
  buildChoppingBlock(ctx, -7.2, 4.6);
  buildPicnicTable(ctx, 6.4, 7.5, 0.3);

  // Path lamps from the cabin to the van (come on with the power)
  for (const [x, z] of [[-1.4, 11], [-0.4, 17], [0.9, 23]]) {
    place(ctx, box(0.1, 2.3, 0.1, mat('darkWood')), x + 0.5, 1.15, z);
    place(ctx, box(0.6, 0.08, 0.08, mat('darkWood')), x + 0.25, 2.3, z);
    lamps.push(buildLamp(ctx, x, 2.05, z, { intensity: 5, distance: 8, cord: 0.15 }));
    ctx.collision.addCircle(x + 0.5, z, 0.12, { blocksSight: false });
  }

  buildFence(ctx, [[-9, -6], [-9.5, 0], [-9.2, 6], [-8, 10.5]], { broken: [1] });
  buildFence(ctx, [[9, 3], [10, 9], [8.5, 12]]);
}

// =========================================================
// Shed: x 14..18, z -14..-10, open on the west side
// =========================================================
function buildShed(ctx) {
  const S = { material: mat('darkWood'), h: 2.5, t: 0.16 };
  addWall(ctx, 14, -14, 18, -14, S);
  addWall(ctx, 14, -10, 18, -10, S);
  addWall(ctx, 18, -14, 18, -10, S);
  place(ctx, box(4.6, 0.12, 4.6, mat('roof'), 1.4), 16, 2.6, -12).rotation.z = 0.08;
  place(ctx, box(4.0, 0.08, 4.0, mat('planks'), 1), 16, 0.04, -12);

  // Workbench with the fuel can on it, pegboard of tools above
  buildTable(ctx, 15.6, -13.55, 2.2, 0.6, 0, { h: 0.9, material: mat('planks') });
  place(ctx, box(2.0, 0.9, 0.04, mat('planks')), 15.6, 1.7, -13.88);
  for (let i = 0; i < 5; i++) {
    place(ctx, box(0.04, 0.4 + (i % 2) * 0.2, 0.03, mat('metal')), 14.9 + i * 0.35, 1.7, -13.84);
    place(ctx, box(0.12, 0.06, 0.04, mat('darkMetal')), 14.9 + i * 0.35, 1.95 + (i % 2) * 0.1, -13.84);
  }
  buildShelf(ctx, 17.6, -12.6, -Math.PI / 2, { w: 1.0, h: 1.6, rng: ctx.rng });
  buildBarrel(ctx, 14.6, -10.6, { material: mat('darkMetal') });
}

// =========================================================
// Weather station + the crate with the spare fuse
// =========================================================
function buildWeatherStation(ctx) {
  place(ctx, cyl(0.05, 0.06, 3.4, mat('metal'), 6), -26.6, 1.7, 18.6);
  ctx.collision.addCircle(-26.6, 18.6, 0.15);
  // spinning cups (animated by the shared spinner list)
  const cups = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const spoke = new THREE.Group();
    const arm = box(0.6, 0.03, 0.03, mat('metal'));
    arm.position.x = 0.3;
    spoke.add(arm);
    const cup = cyl(0.07, 0.04, 0.1, mat('metal'), 6);
    cup.position.set(0.6, 0, 0);
    cup.rotation.x = Math.PI / 2;
    spoke.add(cup);
    spoke.rotation.y = (i / 3) * Math.PI * 2;
    cups.add(spoke);
  }
  place(ctx, cups, -26.6, 3.4, 18.6);
  return cups;

  // Louvered instrument box on legs
  group(ctx, -26.0, 18.0, 0.3, (g) => {
    const white = lambert(0xd0d0c4);
    const shell = box(0.7, 0.6, 0.5, white);
    shell.position.y = 1.2;
    g.add(shell);
    for (let i = 0; i < 5; i++) {
      const slat = box(0.72, 0.03, 0.06, white);
      slat.position.set(0, 0.95 + i * 0.12, 0.27);
      slat.rotation.x = 0.4;
      g.add(slat);
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const leg = box(0.05, 0.95, 0.05, white);
      leg.position.set(sx * 0.3, 0.47, sz * 0.2);
      g.add(leg);
    }
  });
  ctx.collision.addBoxCentered(-26.0, 18.0, 0.75, 0.55);

  // Small solar panel
  group(ctx, -27.6, 17.2, 0.8, (g) => {
    const post = box(0.06, 1.2, 0.06, mat('metal'));
    post.position.y = 0.6;
    const panel = box(0.8, 0.04, 0.6, glow(0x1a2638));
    panel.position.y = 1.25;
    panel.rotation.x = -0.6;
    g.add(post, panel);
  });

  buildCrate(ctx, -25.2, 16.4, 0.6, 0.1);
  buildFence(ctx, [[-29, 14], [-29.5, 19], [-27, 21.5]]);
}

// =========================================================
// Props for work-order tasks that move around between shifts
// =========================================================
function buildTaskProps(ctx) {
  // Trail cameras strapped to posts (one is on each work order that has the task)
  for (const [x, z, yaw] of [[-32, -14, 1.2], [24, 22, -2.4], [6, -36, 0.2]]) {
    group(ctx, x, z, yaw, (g) => {
      const post = cyl(0.12, 0.14, 2.2, mat('bark'), 6);
      post.position.y = 1.1;
      const cam = box(0.22, 0.3, 0.14, lambert(0x3a4a2e));
      cam.position.set(0, 1.3, -0.15);
      const lens = box(0.07, 0.07, 0.02, glow(0x101010));
      lens.position.set(0, 1.36, -0.23);
      const led = box(0.025, 0.025, 0.02, glow(0x6a0a0a, { fog: false }));
      led.position.set(0.07, 1.42, -0.23);
      g.add(post, cam, lens, led);
    });
    ctx.collision.addCircle(x, z, 0.2);
  }

  // Breaker box on the outside of the shed (south wall)
  group(ctx, 16.5, -9.86, 0, (g) => {
    const boxMesh = box(0.5, 0.6, 0.16, mat('darkMetal'));
    boxMesh.position.y = 1.4;
    const handle = box(0.06, 0.18, 0.06, mat('rust'));
    handle.position.set(0.12, 1.4, 0.1);
    const sign = box(0.3, 0.08, 0.01, glow(0xc8a038));
    sign.position.set(0, 1.78, 0.09);
    g.add(boxMesh, handle, sign);
  });

  // Station logbook on the table
  place(ctx, box(0.3, 0.05, 0.22, lambert(0x2a3a5a)), -2.75, 0.84, -1.45, -0.2);
}

// =========================================================
// Forest
// =========================================================
function buildForest(ctx, terrain) {
  const { rng } = ctx;
  const nearBuilding = (x, z, pad) => CLEARINGS.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r + pad);
  const onRoad = (x, z) => terrain.wildness(x, z) < 0.35;
  const avoid = (x, z) => nearBuilding(x, z, 0) || onRoad(x, z);

  const pines = scatter(rng, 300, { minR: 7, maxR: 68, spacing: 2.4, avoid });
  const dead = scatter(rng, 22, { minR: 10, maxR: 60, spacing: 3, avoid, existing: pines });
  buildPines(ctx, pines);
  buildDeadTrees(ctx, dead);

  // Wall of trees at the edge so the world feels endless
  const ring = [];
  for (let i = 0; i < 150; i++) {
    const a = (i / 150) * Math.PI * 2 + rng() * 0.03;
    const r = 71 + rng() * 7;
    ring.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, scale: 1.3 + rng() * 0.6, rot: rng() * 6.28, hue: rng() });
  }
  buildPines({ ...ctx, collision: { addCircle() {} } }, ring);

  const blockers = [...pines, ...dead];
  buildBushes(ctx, scatter(rng, 110, { minR: 6, maxR: 66, spacing: 1.6, avoid, existing: blockers }));
  buildRocks(ctx, scatter(rng, 55, { minR: 8, maxR: 66, spacing: 2, avoid, existing: blockers }));
  buildFallenLogs(ctx, scatter(rng, 10, { minR: 14, maxR: 60, spacing: 6, avoid: (x, z) => nearBuilding(x, z, 3) || onRoad(x, z), existing: blockers }));
  buildStumps(ctx, scatter(rng, 18, { minR: 8, maxR: 60, spacing: 3, avoid, existing: blockers }));
  buildGrass(ctx, scatter(rng, 2600, {
    minR: 3, maxR: 70, spacing: 0,
    avoid: (x, z) => ctx.collision.isInsideBox(x, z, 0.3) || terrain.wildness(x, z) < 0.2 || (Math.abs(x) < 5.5 && Math.abs(z) < 4.5),
  }));
}
