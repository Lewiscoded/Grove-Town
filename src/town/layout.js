// =============================================================
// layout.js — where everything in Grove Town is. Pure data, so
// you can move things around here without touching the builders.
//
//   +x = east (toward the Facility)    -z = north (toward the grove)
//
//            ~~~~~~~~ the grove ~~~~~~~~
//   ===============grove fence (z -96)===============
//              cul-de-sac
//     999 |  | (empty lot)
//     777 |  | 888          transport yard
//     555 |  | 666
//     333 |  | 444
//     111 |  | 222
//   ======== Main Street (z 6) ============== gate | FACILITY
//    Commissary   Youth Work   School
//                 Office
// =============================================================

// The playable town (an invisible wall + snowbanks sit on the edge)
export const BOUNDS = { minX: -56, maxX: 78, minZ: -95, maxZ: 34 };

export const ROADS = [
  { name: 'Main Street', a: [-70, 6], b: [92, 6], width: 8 },
  { name: 'Ash Row', a: [0, 2], b: [0, -84], width: 7 }, // your street
  { name: 'Yard Road', a: [44, 2], b: [44, -6], width: 6 },
];
export const CUL_DE_SAC = { x: 0, z: -86, r: 9 };

// Every house is the same house. x/z = centre; facing = where the front door looks.
export const UNITS = [
  { num: '111', x: -12, z: -14, facing: 'east' },
  { num: '222', x: 12, z: -14, facing: 'west' },
  { num: '333', x: -12, z: -30, facing: 'east', interior: true }, // home
  { num: '444', x: 12, z: -30, facing: 'west' },
  { num: '555', x: -12, z: -46, facing: 'east' },
  { num: '666', x: 12, z: -46, facing: 'west' },
  { num: '777', x: -12, z: -62, facing: 'east' },
  { num: '888', x: 12, z: -62, facing: 'west' },
  { num: '999', x: -12, z: -78, facing: 'east' },
];
// The tenth lot has a foundation and nothing else. No number.
export const EMPTY_LOT = { x: 12, z: -78 };

// Civic buildings on the south side of Main Street. Doors face north.
export const BUILDINGS = {
  commissary: { x: -24, z: 21, w: 18, d: 11, h: 4.2, sign: ['COMMISSARY'], color: 0x8a8478 },
  youthOffice: { x: 2, z: 20, w: 11, d: 9, h: 3.4, sign: ['YOUTH WORK', 'OFFICE'], color: 0x6a7480 },
  school: { x: 32, z: 24, w: 22, d: 15, h: 5, sign: ['GROVE TOWN', 'SCHOOL'], color: 0x8a7464 },
};

export const TRANSPORT_YARD = { minX: 30, maxX: 60, minZ: -34, maxZ: -6, gateX: 44 };
export const FACILITY_FENCE_X = 80;
export const GROVE_FENCE_Z = -96;
export const WATER_TOWER = { x: -36, z: -40 };

// Streetlights: [x, z]
export const STREETLIGHTS = [
  ...[-6, -22, -38, -54, -70].map((z) => [-4.6, z]),
  ...[-14, -30, -46, -62, -78].map((z) => [4.6, z]),
  ...[-50, -30, -12, 14, 30, 52, 70].map((x, i) => [x, i % 2 ? 1.2 : 10.8]),
  [0, -95.2], // the light over the grove gate
];

// Night patrols: looping waypoint routes
export const PATROLS = [
  { name: 'Ash Row', route: [[1.5, 0], [1.5, -80], [-5, -88], [5, -88], [1.5, -80]], speed: 1.5 },
  { name: 'Back lane', route: [[-21, -8], [-21, -88], [-6, -91], [24, -91], [24, -40], [24, -91], [-6, -91], [-21, -88]], speed: 1.4 },
  { name: 'Main Street', route: [[-44, 6], [70, 6]], speed: 1.6 },
];
