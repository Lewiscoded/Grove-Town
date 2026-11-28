// =============================================================
// maps/index.js — the map registry.
// To add a map: create src/maps/<name>/<name>Map.js, import it
// here and add it to the list. It shows up in the lobby automatically.
// =============================================================

import cabin from './cabin/cabinMap.js';

export const MAP_LIST = [cabin];

export function getMap(id) {
  return MAP_LIST.find((m) => m.id === id) || MAP_LIST[0];
}
