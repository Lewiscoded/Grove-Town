// =============================================================
// TaskManager.js — the work order (runs on the HOST only).
// Tasks come from the map's `tasks` list. A task is available
// when every task in its `after` list is done.
// =============================================================

export class TaskManager {
  constructor(defs) {
    this.defs = defs;
    this.done = new Set();
  }

  get(id) {
    return this.defs.find((d) => d.id === id);
  }

  isAvailable(def) {
    return !this.done.has(def.id) && (def.after || []).every((id) => this.done.has(id));
  }

  allDone() {
    return this.defs.every((d) => this.done.has(d.id));
  }

  // `carryingType` = type of item the player holds (or null).
  // Returns { ok, def, consumesItem }.
  tryComplete(id, carryingType) {
    const def = this.get(id);
    if (!def || !this.isAvailable(def)) return { ok: false };
    if (def.requiresItem && carryingType !== def.requiresItem) return { ok: false };
    this.done.add(id);
    return { ok: true, def, consumesItem: !!def.requiresItem };
  }

  // Compact form sent over the network: { taskId: 1 }
  serialize() {
    const out = {};
    for (const id of this.done) out[id] = 1;
    return out;
  }
}
