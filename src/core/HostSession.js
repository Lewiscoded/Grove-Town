// =============================================================
// HostSession.js — the "server" of a shift (HOST machine only).
// The host's browser is the single source of truth for:
//   the shift clock, the work order, items, hiding spots,
//   forged tasks, escalation, who is downed/pinned/lost,
//   gear in use, pay, and the entity's AI + memory.
// Clients send their position + actions; the host sends back a
// snapshot of everything ~15 times a second (see Game.js).
// =============================================================

import { CONFIG } from '../config.js';
import { dist2D, round2 } from '../utils/math.js';
import { TaskManager } from '../tasks/TaskManager.js';
import { generateWorkOrder } from '../tasks/WorkOrder.js';
import { EntityMemory } from '../entity/EntityMemory.js';
import { EntityBrain } from '../entity/EntityBrain.js';

const REACH = 3.5; // generous distance check so lag doesn't reject actions
const rand = ([a, b]) => a + Math.random() * (b - a);

// Make a forged task look slightly wrong (swap two letters in one word).
function misspell(label) {
  const words = label.split(' ');
  const i = words.findIndex((w, k) => k > 0 && w.length > 4);
  if (i < 0) return label;
  const w = words[i];
  const j = 1 + Math.floor(Math.random() * (w.length - 3));
  words[i] = w.slice(0, j) + w[j + 1] + w[j] + w.slice(j + 2);
  return words.join(' ');
}

export class HostSession {
  // lobbyPlayers = [{ id, name, color, gear: { flare, noisemaker } }]
  // emit = function that sends an event to every player (including the host)
  constructor({ map, world, lobbyPlayers, emit }) {
    this.map = map;
    this.collision = world.collision;
    this.emit = emit;

    this.players = new Map();
    lobbyPlayers.forEach((lp, i) => {
      const s = map.spawns[i % map.spawns.length];
      this.players.set(lp.id, {
        id: lp.id, name: lp.name, color: lp.color,
        x: s[0], z: s[1], yaw: s[2] || 0, pitch: 0,
        flash: false, sprint: false, moving: false,
        hiddenIn: null, alive: true, clockedOut: false, carrying: null,
        downed: null,          // null | 'dragged' | 'pinned'
        struggle: 0, bleed: 0, timesCaught: 0,
        gear: { flare: lp.gear?.flare || 0, noisemaker: lp.gear?.noisemaker || 0 },
        rescues: 0, freedSelf: 0,
      });
    });

    // Today's work order (random every shift)
    this.order = generateWorkOrder(map);
    this.items = new Map(this.order.items.map((it) => [it.id, { id: it.id, type: it.type, x: it.pos[0], y: it.pos[1], z: it.pos[2], carrier: null }]));
    this.tasks = new TaskManager(this.order.tasks);
    this.hideOccupant = new Map(); // spotId -> playerId

    this.time = 0;
    this.timeLeft = CONFIG.shiftLengthSec;
    this.phase = 'calm'; // calm -> active -> overtime
    this.threat = 0;     // escalation 0-3
    this.power = false;
    this.finalActive = false;
    this.ended = false;
    this.noiseTimer = 0;
    this.timers = []; // delayed actions: { at, fn }

    // Gear in the world
    this.flares = [];      // { id, x, z, until }
    this.noisemakers = []; // { id, x, z, until, next }
    this.gearId = 0;

    this.memory = new EntityMemory(map);
    this.brain = new EntityBrain({ map, collision: world.collision, nav: world.nav, memory: this.memory, session: this });

    // Forged tasks
    this.forged = [];     // { id, label, x, z, at, expires }
    this.forgedMade = 0;
    this.forgeLevel = this.memory.forgeryLevel;
    this.nextForgeAt = Infinity; // set when it wakes
    this.usedForgeries = new Set();
  }

  // Sent to everyone when the shift starts.
  get startInfo() {
    return {
      marks: this.memory.markedSpots(),
      shiftsSeen: this.memory.data.shifts,
      order: this.order,
      forgeLevel: this.forgeLevel,
    };
  }

  // Players who can act normally
  activePlayers() {
    return [...this.players.values()].filter((p) => p.alive && !p.clockedOut && !p.downed);
  }

  // ---------- input from players ----------

  updatePlayerState(id, s) {
    const p = this.players.get(id);
    if (!p || !p.alive || p.clockedOut || !s) return;
    p.yaw = s.yaw;
    p.pitch = s.pitch;
    if (p.downed) {
      // Position is controlled here while downed. Pinned players may signal with their light.
      p.flash = p.downed === 'pinned' && !!s.flash;
      p.moving = false;
      return;
    }
    if (!p.hiddenIn) { p.x = s.p[0]; p.z = s.p[2]; }
    p.flash = !!s.flash && !p.hiddenIn;
    p.sprint = !!s.sprint;
    p.moving = !!s.moving;
  }

  handleInteract(pid, a) {
    const p = this.players.get(pid);
    if (!p || !p.alive || p.clockedOut || this.ended || !a) return;

    // While downed, the only thing you can do is struggle
    if (p.downed) {
      if (a.kind === 'struggle' && p.downed === 'dragged') this.struggle(p);
      return;
    }

    switch (a.kind) {
      case 'pickup': {
        const it = this.items.get(a.id);
        if (!it || it.carrier || p.carrying || p.hiddenIn) return;
        if (dist2D(p.x, p.z, it.x, it.z) > REACH) return;
        it.carrier = pid;
        p.carrying = it.id;
        break;
      }
      case 'drop':
        this.dropItem(p);
        break;

      case 'task': {
        if (String(a.id).startsWith('forged:')) {
          const f = this.forged.find((q) => q.id === a.id);
          if (f) this.springForgery(f, p);
          return;
        }
        const def = this.tasks.get(a.id);
        if (!def || p.hiddenIn || dist2D(p.x, p.z, def.pos[0], def.pos[1]) > REACH) return;
        const carryingType = p.carrying ? this.items.get(p.carrying)?.type : null;
        const res = this.tasks.tryComplete(a.id, carryingType);
        if (!res.ok) return;
        if (res.consumesItem) { this.items.delete(p.carrying); p.carrying = null; }
        this.onTaskDone(def, p);
        break;
      }

      case 'hide': {
        const spot = this.map.hidingSpots.find((s) => s.id === a.id);
        if (!spot || p.hiddenIn || this.hideOccupant.has(spot.id)) return;
        if (dist2D(p.x, p.z, spot.front[0], spot.front[1]) > REACH) return;
        this.hideOccupant.set(spot.id, pid);
        p.hiddenIn = spot.id;
        p.flash = false;
        p.x = spot.center[0];
        p.z = spot.center[1];
        this.memory.recordHide(spot.id);
        this.brain.onPlayerHid(pid, spot);
        break;
      }
      case 'unhide': {
        if (!p.hiddenIn) return;
        const spot = this.map.hidingSpots.find((s) => s.id === p.hiddenIn);
        this.hideOccupant.delete(p.hiddenIn);
        p.hiddenIn = null;
        if (spot) { p.x = spot.front[0]; p.z = spot.front[1]; }
        break;
      }

      case 'rescue': {
        const t = this.players.get(a.id);
        if (!t || t.downed !== 'pinned' || dist2D(p.x, p.z, t.x, t.z) > REACH) return;
        t.downed = null;
        t.bleed = 0;
        p.rescues++;
        this.memory.recordRescue();
        this.emit({ type: 'freed', id: t.id, name: t.name, by: p.name });
        break;
      }

      case 'gear':
        this.useGear(p, a);
        break;

      case 'clockout': {
        const f = this.map.finalObjective;
        if (!this.finalActive || dist2D(p.x, p.z, f.pos[0], f.pos[1]) > REACH) return;
        this.dropItem(p);
        p.clockedOut = true;
        this.emit({ type: 'msg', text: `${p.name} clocked out.` });
        this.checkEnd();
        break;
      }
    }
  }

  dropItem(p) {
    if (!p.carrying) return;
    const it = this.items.get(p.carrying);
    if (it) {
      it.carrier = null;
      it.x = p.x - Math.sin(p.yaw) * 0.6;
      it.z = p.z - Math.cos(p.yaw) * 0.6;
      it.y = 0;
      if (p.hiddenIn) {
        const spot = this.map.hidingSpots.find((s) => s.id === p.hiddenIn);
        if (spot) { it.x = spot.front[0]; it.z = spot.front[1]; }
      }
    }
    p.carrying = null;
  }

  onTaskDone(def, p) {
    this.emit({ type: 'taskDone', id: def.id, label: def.label, by: p.name, sound: def.sound });
    if (def.noise) this.brain.hearNoise(def.pos[0], def.pos[1], def.noise);

    // Let the map react (lights, radio lines...)
    this.map.onTaskComplete?.(def.id, {
      isDone: (id) => this.tasks.done.has(id),
      setPower: (on) => { this.power = on; this.emit({ type: 'power' }); },
      message: (text) => this.emit({ type: 'msg', text }),
      radio: (text, delay = 0) => this.later(delay, () => this.emit({ type: 'radio', text })),
    });

    this.updateThreat();

    if (this.tasks.allDone() && !this.finalActive) {
      this.finalActive = true;
      for (const f of [...this.forged]) this.removeForgery(f, false); // forgeries vanish once the job is done
      this.later(1, () => this.emit({ type: 'final', text: this.map.finalObjective.label }));
    }
  }

  later(delay, fn) {
    this.timers.push({ at: this.time + delay, fn });
  }

  // ---------- escalation ----------

  // 0-3, rising as the work order gets done (max in overtime)
  updateThreat() {
    const total = this.order.tasks.length;
    const frac = total ? this.tasks.done.size / total : 0;
    let level = Math.min(3, Math.floor(frac * 3.2));
    if (this.phase === 'overtime') level = 3;
    if (level > this.threat) {
      this.threat = level;
      this.emit({ type: 'escalate', level });
    }
  }

  // ---------- forged tasks ----------

  updateForgeries() {
    if (this.brain.state === 'dormant' || this.finalActive) return;
    if (this.nextForgeAt === Infinity) this.nextForgeAt = this.time + rand(CONFIG.forgery.firstDelay);

    const budget = this.memory.forgeryBudget + (this.threat >= 2 ? 1 : 0);
    if (this.time >= this.nextForgeAt && this.forged.length === 0 && this.forgedMade < budget) {
      this.makeForgery();
      this.nextForgeAt = this.time + rand(CONFIG.forgery.interval) / (1 + 0.25 * this.threat);
    }

    for (const f of [...this.forged]) {
      if (this.time > f.expires) { this.removeForgery(f, false); continue; }
      // Walking up to it springs the trap
      for (const p of this.activePlayers()) {
        if (p.hiddenIn) continue;
        if (dist2D(p.x, p.z, f.x, f.z) < CONFIG.forgery.springRadius) { this.springForgery(f, p); break; }
      }
    }
  }

  makeForgery() {
    const players = this.activePlayers();
    // Somewhere you'd have to walk to (15m+ from everyone), not used yet this shift
    const options = this.map.forgeries.filter((f, i) => !this.usedForgeries.has(i)
      && players.every((p) => dist2D(p.x, p.z, f.pos[0], f.pos[1]) > 15));
    if (!options.length) return;
    const def = options[Math.floor(Math.random() * options.length)];
    this.usedForgeries.add(this.map.forgeries.indexOf(def));
    const f = {
      id: `forged:${++this.forgedMade}`,
      label: this.forgeLevel === 0 ? misspell(def.label) : def.label,
      x: def.pos[0], z: def.pos[1],
      at: Math.floor(Math.random() * (this.order.tasks.length + 1)), // where it's slipped into the list
      expires: this.time + CONFIG.forgery.expireSec,
    };
    this.forged.push(f);
    this.emit({ type: 'forgeryAdded', id: f.id });
  }

  springForgery(f, p) {
    this.forged = this.forged.filter((q) => q !== f);
    this.memory.recordForgery(true);
    this.brain.ambush(p);
    this.emit({ type: 'forgery', id: f.id, sprung: true, by: p.name, victim: p.id });
  }

  removeForgery(f, sprung) {
    this.forged = this.forged.filter((q) => q !== f);
    if (!sprung) this.memory.recordForgery(false);
    this.emit({ type: 'forgery', id: f.id, sprung: false });
  }

  // ---------- caught / dragged / pinned / rescued ----------

  // Called by the brain when it grabs someone.
  catchPlayer(id, spotId) {
    const p = this.players.get(id);
    if (!p || !p.alive || p.downed) return;
    this.dropItem(p);
    if (p.hiddenIn) this.hideOccupant.delete(p.hiddenIn);
    p.hiddenIn = null;
    p.flash = false;
    p.downed = 'dragged';
    p.struggle = 0;
    p.timesCaught++;
    this.memory.recordCatch(spotId);
    this.emit({ type: 'caught', id, name: p.name, spot: spotId });
  }

  struggle(p) {
    const needed = CONFIG.downed.struggleBase + CONFIG.downed.struggleStep * (p.timesCaught - 1);
    p.struggle = Math.min(1, p.struggle + 1 / needed);
    if (p.struggle >= 1) this.freeDragged('self');
  }

  // Drop whoever is being dragged. by = 'self' (struggled free) or 'crew' (stunned it)
  freeDragged(by) {
    const p = this.players.get(this.brain.dragId);
    if (!p || p.downed !== 'dragged') return;
    p.downed = null;
    p.struggle = 0;
    if (by === 'self') p.freedSelf++;
    else this.memory.recordRescue();
    this.brain.releaseDrag(CONFIG.downed.freedStunSec);
    this.emit({ type: 'freed', id: p.id, name: p.name, by });
  }

  // Called by the brain when it reaches its lair.
  pinPlayer(id) {
    const p = this.players.get(id);
    if (!p || p.downed !== 'dragged') return;
    p.downed = 'pinned';
    p.bleed = CONFIG.downed.bleedSec;
    this.emit({ type: 'pinned', id, name: p.name });
    this.checkEnd();
  }

  // ---------- gear ----------

  useGear(p, a) {
    if (p.hiddenIn || !(p.gear[a.item] > 0)) return;
    if (a.item === 'flare') {
      p.gear.flare--;
      const f = { id: ++this.gearId, x: p.x, z: p.z, until: this.time + CONFIG.gear.flareSec };
      this.flares.push(f);
      this.brain.onFlare(f.x, f.z);
    } else if (a.item === 'noisemaker') {
      if (typeof a.x !== 'number' || dist2D(p.x, p.z, a.x, a.z) > CONFIG.gear.throwDist + 2) return;
      p.gear.noisemaker--;
      this.noisemakers.push({ id: ++this.gearId, x: a.x, z: a.z, until: this.time + 0.8 + CONFIG.gear.noiseSec, next: this.time + 0.8 });
    } else {
      return;
    }
    this.emit({ type: 'gearUsed', by: p.id, item: a.item });
  }

  updateGear() {
    this.flares = this.flares.filter((f) => f.until > this.time);
    this.noisemakers = this.noisemakers.filter((n) => n.until > this.time);
    for (const n of this.noisemakers) {
      if (this.time >= n.next) {
        n.next = this.time + 1;
        this.brain.hearNoise(n.x, n.z, CONFIG.gear.noiseRadius);
      }
    }
  }

  // ---------- simulation ----------

  update(dt) {
    if (this.ended) return;
    this.time += dt;
    this.timeLeft -= dt;

    if (this.phase === 'calm' && this.time >= CONFIG.calmPhaseSec) this.phase = 'active';
    if (this.phase !== 'overtime' && this.timeLeft <= 0) {
      this.phase = 'overtime';
      this.emit({ type: 'overtime' });
      this.updateThreat();
    }

    for (const t of this.timers.filter((t) => t.at <= this.time)) t.fn();
    this.timers = this.timers.filter((t) => t.at > this.time);

    // Footstep noise the entity can hear
    this.noiseTimer += dt;
    if (this.noiseTimer >= CONFIG.noise.interval) {
      this.noiseTimer = 0;
      for (const p of this.activePlayers()) {
        if (!p.moving || p.hiddenIn) continue;
        this.brain.hearNoise(p.x, p.z, p.sprint ? CONFIG.noise.sprintRadius : CONFIG.noise.walkRadius);
      }
    }

    // Struggle meters drain if you stop mashing; pinned players slowly slip away
    for (const p of this.players.values()) {
      if (p.downed === 'dragged') p.struggle = Math.max(0, p.struggle - CONFIG.downed.struggleDecay * dt);
      if (p.downed !== 'pinned') continue;
      p.bleed -= dt;
      if (p.bleed <= 0) {
        p.downed = null;
        p.alive = false;
        this.emit({ type: 'lost', id: p.id, name: p.name });
        this.checkEnd();
      }
    }

    this.updateGear();
    this.updateForgeries();
    this.memory.sample(dt, this.activePlayers().filter((p) => !p.hiddenIn));
    this.brain.update(dt);
  }

  onEntityWake() {
    this.emit({ type: 'wake' });
  }

  removePlayer(id) {
    const p = this.players.get(id);
    if (!p) return;
    this.dropItem(p);
    if (p.hiddenIn) this.hideOccupant.delete(p.hiddenIn);
    if (this.brain.dragId === id) this.brain.releaseDrag(0.5);
    this.players.delete(id);
    this.checkEnd();
  }

  // The shift ends when nobody is left who can still do anything:
  // everyone has clocked out, been lost, or is pinned with no one to save them.
  checkEnd() {
    if (this.ended) return;
    const all = [...this.players.values()];
    if (!all.length) return;
    if (all.some((p) => p.alive && !p.clockedOut && p.downed !== 'pinned')) return;
    this.end(all.some((p) => p.clockedOut) ? 'escaped' : 'caught');
  }

  end(result) {
    this.ended = true;
    const recap = this.memory.commit(this.players.size);
    const crew = [...this.players.values()].map((p) => ({ name: p.name, color: p.color, status: p.clockedOut ? 'clocked out' : 'missing' }));
    const survivors = crew.filter((c) => c.status === 'clocked out').map((c) => c.name);
    this.emit({ type: 'end', result, recap, survivors, crew, time: Math.round(this.time), pay: this.payStubs() });
  }

  // Everyone gets paid per finished task; bonuses for clocking out and rescues.
  payStubs() {
    const P = CONFIG.pay;
    const done = this.tasks.done.size;
    const stubs = {};
    for (const p of this.players.values()) {
      const lines = [[`Tasks completed (${done} × $${P.perTask})`, done * P.perTask]];
      if (p.clockedOut) lines.push(['Clocked out', P.clockOut]);
      if (p.rescues) lines.push([`Rescued a crewmate ×${p.rescues}`, p.rescues * P.rescue]);
      const withheld = Math.round(done * P.perTask * (1 - P.missingCut));
      if (!p.clockedOut && withheld > 0) lines.push(['Missing — pay withheld', -withheld]);
      stubs[p.id] = { lines, total: Math.max(0, lines.reduce((sum, [, v]) => sum + v, 0)) };
    }
    return stubs;
  }

  // ---------- snapshot for the network ----------

  snapshot() {
    const players = {};
    for (const p of this.players.values()) {
      players[p.id] = {
        n: p.name, c: p.color,
        p: [round2(p.x), 0, round2(p.z)],
        y: p.yaw, pt: p.pitch,
        f: p.flash ? 1 : 0, m: p.moving ? 1 : 0,
        h: p.hiddenIn, a: p.alive ? 1 : 0, o: p.clockedOut ? 1 : 0,
        cr: p.carrying,
        dn: p.downed === 'dragged' ? 'd' : p.downed === 'pinned' ? 'p' : 0,
        st: round2(p.struggle), bl: Math.ceil(p.bleed),
        g: [p.gear.flare, p.gear.noisemaker],
      };
    }
    const items = {};
    for (const it of this.items.values()) items[it.id] = { p: [round2(it.x), it.y, round2(it.z)], cr: it.carrier };

    return {
      t: round2(this.time),
      ph: this.phase,
      tl: round2(this.timeLeft),
      th: this.threat,
      players,
      items,
      tasks: this.tasks.serialize(),
      fg: this.forged.map((f) => ({ id: f.id, label: f.label, x: f.x, z: f.z, at: f.at })),
      fl: this.flares.map((f) => ({ id: f.id, x: round2(f.x), z: round2(f.z), t: round2(f.until - this.time) })),
      nm: this.noisemakers.map((n) => ({ id: n.id, x: round2(n.x), z: round2(n.z), t: round2(n.until - this.time), land: this.time >= n.next - 1 })),
      pw: this.power ? 1 : 0,
      fin: this.finalActive ? 1 : 0,
      e: this.brain.serialize(),
    };
  }
}
