// =============================================================
// cabinMap.js — MAP 1: "The Cabin"
// A ranger station in the woods. The crew must restore power,
// radio dispatch, then clock out at the van.
//
// A map is one object with DATA (spawns, work-order pools, items,
// forgeries, hiding spots, final objective) and three functions:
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
    radio: "Dispatch: Power's out at the ranger station. Your work order is on the clipboard. Nothing gets added mid-shift.",
  },

  // ---------- WORK ORDER ----------
  // Each shift the host deals a random work order from these pools
  // (see tasks/WorkOrder.js). `always` tasks are on every order;
  // `optionalCount` extra tasks are picked from `optional`.
  // The task marked `last` unlocks only when everything else is done.
  workOrder: {
    always: ['refuel', 'start_gen', 'fuse', 'radio'],
    optional: ['weather', 'trailcam', 'firewood', 'logbook', 'breaker', 'bulb'],
    optionalCount: [2, 3],
  },

  // Task definitions. `pos` is fixed; `positions` = pick one per shift
  // ([x, z, where] — `{where}` in the label is replaced).
  // `after` = tasks that must be done first. `requiresItem` = item type to carry.
  // `noise` = how far away the entity hears it when finished.
  tasks: {
    refuel: { label: 'Refuel the generator', pos: [7.6, -2], hold: 3, requiresItem: 'fuel', noise: 6 },
    start_gen: { label: 'Start the generator', pos: [7.6, -2], hold: 2, after: ['refuel'], noise: 26, sound: 'generator' },
    fuse: { label: 'Replace the blown fuse', pos: [-1, -3.4], hold: 2.5, requiresItem: 'fuse', noise: 4 },
    radio: { label: 'Radio dispatch', pos: [-4.4, -0.5], hold: 2, last: true, noise: 8 },
    weather: { label: 'Log the weather station reading', pos: [-26, 18], hold: 4 },
    trailcam: {
      label: 'Swap the trail camera card {where}',
      positions: [[-32, -14, 'on the west ridge'], [24, 22, 'past the hunting blind'], [6, -36, 'up the north trail']],
      hold: 3,
    },
    firewood: { label: 'Restock the wood stove', pos: [-4.3, -2.7], hold: 2, requiresItem: 'firewood', noise: 3 },
    logbook: { label: 'Sign the station logbook', pos: [-3.0, -1.0], hold: 2 },
    breaker: { label: 'Reset the breaker on the shed', pos: [16.5, -9.3], hold: 3, noise: 12 },
    bulb: {
      label: 'Replace the dead path lamp bulb {where}',
      positions: [[-1.4, 11.6, 'by the cabin'], [-0.4, 17.6, 'halfway down the path'], [0.9, 23.6, 'near the van']],
      hold: 2.5,
      requiresItem: 'bulb',
    },
  },

  // Carryable items and the places each one can turn up ([x, y, z]).
  items: {
    fuel: { label: 'fuel can', spawns: [[15.8, 0.9, -13.5], [-1.8, 0, 35.6], [4.4, 0.15, 5.7]] },
    fuse: { label: 'spare fuse', spawns: [[-25.2, 0.62, 16.4], [2.6, 0.52, -3.6], [-10.9, 0, -7.3]] },
    bulb: { label: 'light bulb', spawns: [[17.5, 0.95, -12.6], [0.7, 1.0, -2.3]] },
    firewood: { label: 'firewood', spawns: [[-6.4, 0.3, 2.6]] },
  },

  // Fake jobs the entity writes onto your work order to lure you.
  forgeries: [
    { label: 'Check on the crew member at the hunting blind', pos: [10, 13.4] },
    { label: 'Retrieve the dropped radio by the fallen tree', pos: [-24, -26] },
    { label: 'Inspect the noise behind the shed', pos: [19.6, -12] },
    { label: 'Collect the spare keys from the outhouse', pos: [-10, -7.4] },
    { label: 'Close the gate on the north trail', pos: [-2, -32] },
    { label: 'Fetch the toolbox from the treeline', pos: [-30, 4] },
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
