// =============================================================
// WorkOrder.js — deals a random work order for a shift (HOST).
// Reads the map's pools (map.workOrder, map.tasks, map.items) and
// returns plain data that is sent to every player at clock-in:
//
//   { tasks: [{ id, label, pos:[x,z], hold, requiresItem, after, ... }],
//     items: [{ id, type, label, pos:[x,y,z] }] }
//
// The same order is used by the host's TaskManager and by every
// player's World/HUD, so everybody sees the same job.
// =============================================================

function shuffle(list, rng) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const pick = (list, rng) => list[Math.floor(rng() * list.length)];

export function generateWorkOrder(map, rng = Math.random) {
  const pool = map.workOrder;
  const [minExtra, maxExtra] = pool.optionalCount;
  const extraCount = minExtra + Math.floor(rng() * (maxExtra - minExtra + 1));
  const ids = [...pool.always, ...shuffle(pool.optional, rng).slice(0, extraCount)];

  // Build concrete tasks (choose a location where there are several)
  let tasks = ids.map((id) => {
    const def = { ...map.tasks[id], id };
    if (def.positions) {
      const [x, z, where] = pick(def.positions, rng);
      def.pos = [x, z];
      def.label = def.label.replace('{where}', where);
      delete def.positions;
    }
    return def;
  });

  // The "last" task waits for everything else
  const last = tasks.filter((t) => t.last);
  const rest = tasks.filter((t) => !t.last);
  for (const t of last) t.after = rest.map((r) => r.id);
  tasks = [...rest, ...last];

  // One of each required item, at a random spawn point
  const items = [];
  for (const type of new Set(tasks.map((t) => t.requiresItem).filter(Boolean))) {
    const def = map.items[type];
    items.push({ id: type, type, label: def.label, pos: pick(def.spawns, rng) });
  }

  return { tasks, items };
}
