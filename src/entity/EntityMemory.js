// =============================================================
// EntityMemory.js — "It Learns".
// The entity remembers your crew between shifts. Memory is saved
// in the HOST's browser (localStorage), one record per map.
//
// What it remembers:
//   hideUse    -> how often each hiding spot was used
//   heat       -> where on the map players spend time (8m grid cells)
//   flashStuns -> how often flashlights stunned it (builds tolerance)
//   splitScore -> how spread out the crew usually is
//   rescues    -> how often the crew came back for a caught teammate
//   fooled / ignored -> how its forged work-order tasks went
//
// What it does with it (see EntityBrain.js):
//   checks your favourite hiding spots first, patrols your usual
//   routes, shrugs off flashlights, hunts loners if you split up,
//   waits near people it pins if you tend to rescue them, and writes
//   more convincing forgeries the more you see through them.
// =============================================================

const STORAGE_PREFIX = 'shift00.memory.v1.';
const CELL = 8;

function emptyMemory() {
  return { shifts: 0, hideUse: {}, heat: {}, flashStuns: 0, splitScore: 0, rescues: 0, fooled: 0, ignored: 0 };
}

export class EntityMemory {
  constructor(map) {
    this.map = map;
    this.key = STORAGE_PREFIX + map.id;
    this.data = this.load();
    // What happened during THIS shift (merged into `data` at the end)
    this.cur = { hideUse: {}, heat: {}, heatSamples: 0, stuns: 0, spreadSum: 0, spreadSamples: 0, caughtHiding: 0, rescues: 0, fooled: 0, ignored: 0 };
    this.sampleTimer = 0;
  }

  load() {
    try {
      const raw = localStorage.getItem(this.key);
      return raw ? { ...emptyMemory(), ...JSON.parse(raw) } : emptyMemory();
    } catch {
      return emptyMemory();
    }
  }

  save() {
    try { localStorage.setItem(this.key, JSON.stringify(this.data)); } catch { /* storage blocked */ }
  }

  static wipeAll() {
    try {
      Object.keys(localStorage).filter((k) => k.startsWith(STORAGE_PREFIX)).forEach((k) => localStorage.removeItem(k));
    } catch { /* storage blocked */ }
  }

  // ---------- recording (called by the host session) ----------

  recordHide(spotId) {
    this.cur.hideUse[spotId] = (this.cur.hideUse[spotId] || 0) + 1;
  }

  recordStun() {
    this.cur.stuns++;
  }

  recordCatch(spotId) {
    if (spotId) this.cur.caughtHiding++;
  }

  recordRescue() {
    this.cur.rescues++;
  }

  // fooled = someone walked into a forged task; otherwise it was ignored
  recordForgery(fooled) {
    if (fooled) this.cur.fooled++;
    else this.cur.ignored++;
  }

  // 0 = obvious fake (red ink, misspelt) ... 2 = looks just like a real task.
  // It gets better with experience, and faster if you keep seeing through it.
  get forgeryLevel() {
    const d = this.data;
    let lvl = Math.floor(d.shifts / 3);
    if (d.ignored > d.fooled) lvl += 1;
    return Math.min(2, lvl);
  }

  // More forgeries per shift once it learns they work on you
  get forgeryBudget() {
    return 1 + Math.min(2, Math.floor(this.data.fooled / 2));
  }

  // Samples player positions once per second.
  sample(dt, players) {
    this.sampleTimer += dt;
    if (this.sampleTimer < 1) return;
    this.sampleTimer = 0;
    if (!players.length) return;

    let cx = 0, cz = 0;
    for (const p of players) {
      const key = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`;
      this.cur.heat[key] = (this.cur.heat[key] || 0) + 1;
      this.cur.heatSamples++;
      cx += p.x; cz += p.z;
    }
    if (players.length > 1) {
      cx /= players.length; cz /= players.length;
      const spread = players.reduce((s, p) => s + Math.hypot(p.x - cx, p.z - cz), 0) / players.length;
      this.cur.spreadSum += spread;
      this.cur.spreadSamples++;
    }
  }

  // ---------- what the brain asks ----------

  // How strongly it suspects a hiding spot (past shifts + this shift).
  hideWeight(spotId) {
    return (this.data.hideUse[spotId] || 0) + (this.cur.hideUse[spotId] || 0) * 1.5;
  }

  // Centres of the most-visited grid cells.
  hotSpots(count = 5) {
    const merged = { ...this.data.heat };
    for (const [k, v] of Object.entries(this.cur.heat)) merged[k] = (merged[k] || 0) + v;
    return Object.entries(merged)
      .sort((a, b) => b[1] - a[1])
      .slice(0, count)
      .map(([k]) => {
        const [x, z] = k.split(',').map(Number);
        return { x: x * CELL + CELL / 2, z: z * CELL + CELL / 2 };
      });
  }

  get flashTolerance() {
    return Math.min(2, this.data.flashStuns * 0.15);
  }

  get prefersIsolated() {
    return this.data.splitScore >= 14;
  }

  // Hiding spots it has scratched (used 3+ times in past shifts).
  markedSpots() {
    return Object.entries(this.data.hideUse).filter(([, n]) => n >= 3).map(([id]) => id);
  }

  // ---------- end of shift ----------

  // Merges this shift into long-term memory, saves, and returns
  // the "What it learned" lines for the end screen.
  commit(playerCount) {
    const cur = this.cur;
    const d = this.data;
    const lines = [];

    const topHide = Object.entries(cur.hideUse).sort((a, b) => b[1] - a[1])[0];
    if (topHide) {
      const label = this.map.hidingSpots.find((s) => s.id === topHide[0])?.label || 'hiding spot';
      lines.push(topHide[1] >= 2
        ? `It noticed how often you hid in the ${label}. It will check there first.`
        : `It saw someone use the ${label}.`);
    }
    if (cur.stuns >= 2) lines.push('Your flashlights are starting to bother it less.');
    else if (cur.stuns === 1) lines.push('It flinched from your light. It will remember that.');

    if (playerCount > 1 && cur.spreadSamples > 20) {
      const avg = cur.spreadSum / cur.spreadSamples;
      if (avg >= 14) lines.push('You split up. It liked that. It will hunt whoever wanders off.');
      d.splitScore = d.splitScore * 0.5 + avg * 0.5;
    }
    if (cur.heatSamples > 30) lines.push('It learned the paths you walk.');
    if (cur.caughtHiding > 0) lines.push('It found someone hiding. It knows that trick now.');
    if (cur.rescues > 0) lines.push('You came back for each other. Next time, it will wait for you.');
    if (cur.fooled > 0) lines.push(`Its handwriting fooled you ${cur.fooled === 1 ? 'once' : cur.fooled + ' times'}. It will write more.`);
    else if (cur.ignored > 0) lines.push('You saw through its work orders. It will practise its handwriting.');

    // Merge
    for (const [k, v] of Object.entries(cur.hideUse)) d.hideUse[k] = (d.hideUse[k] || 0) + v;
    for (const k of Object.keys(d.heat)) d.heat[k] *= 0.7; // older habits fade
    for (const [k, v] of Object.entries(cur.heat)) d.heat[k] = (d.heat[k] || 0) + v;
    d.flashStuns += cur.stuns;
    d.rescues += cur.rescues;
    d.fooled += cur.fooled;
    d.ignored += cur.ignored;
    d.shifts += 1;
    this.save();

    lines.push(`It has watched ${d.shifts} shift${d.shifts === 1 ? '' : 's'} now.`);
    return lines;
  }
}
