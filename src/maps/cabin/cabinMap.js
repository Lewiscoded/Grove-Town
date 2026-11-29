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

import { facingInfo } from '../common/props.js';
import { buildCabinMap } from './cabinBuild.js';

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

  spawns: [[2.3, 31.2, 0], [-2.3, 31.2, 0], [2.3, 33.6, 0], [-2.3, 33.6, 0]], // [x, z, yaw] — beside the van, out of its headlights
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
  // Draws the map (see cabinBuild.js). Returns effects the game
  // can trigger: setPower(on), update(dt), heightAt(x, z).
  build(ctx) {
    return buildCabinMap(ctx, this);
  },

  // ---------------------------------------------------------
  // Navigation waypoints: hand-placed ones for doorways/rooms,
  // plus a grid across the woods. Points inside solid objects are removed.
  waypoints(collision) {
    const points = [
      [-2, 7.4], [-2, 5.2], [-2, 2.6], [-2.4, 0.4], [-0.4, -2.6], [-0.5, 1.6], [2.4, 1.6], [2.8, -0.8], [3.4, 3.0],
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
