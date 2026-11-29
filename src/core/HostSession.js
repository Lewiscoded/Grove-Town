// =============================================================
// HostSession.js — the "server" of a shift (HOST machine only).
// The host's browser is the single source of truth for:
//   the shift clock, tasks, items, hiding spots, who is alive,
//   and the entity's AI + memory.
// Clients send their position + actions; the host sends back a
// snapshot of everything ~15 times a second (see Game.js).
// =============================================================

import { CONFIG } from '../config.js';
import { dist2D, round2 } from '../utils/math.js';
import { TaskManager } from '../tasks/TaskManager.js';
import { EntityMemory } from '../entity/EntityMemory.js';
import { EntityBrain } from '../entity/EntityBrain.js';

const REACH = 3.5; // generous distance check so lag doesn't reject actions

export class HostSession {
  // lobbyPlayers = [{ id, name, color }]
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
      });
    });

    this.items = new Map(map.items.map((it) => [it.id, { id: it.id, type: it.type, x: it.pos[0], y: it.pos[1], z: it.pos[2], carrier: null }]));
    this.tasks = new TaskManager(map.tasks);
    this.hideOccupant = new Map(); // spotId -> playerId

    this.time = 0;
    this.timeLeft = CONFIG.shiftLengthSec;
    this.phase = 'calm'; // calm -> active -> overtime
    this.power = false;
    this.finalActive = false;
    this.ended = false;
    this.noiseTimer = 0;
    this.timers = []; // delayed actions: { at, fn }

    this.memory = new EntityMemory(map);
    this.brain = new EntityBrain({ map, collision: world.collision, nav: world.nav, memory: this.memory, session: this });
  }

  // Sent to everyone when the shift starts.
  get startInfo() {
    return { marks: this.memory.markedSpots(), shiftsSeen: this.memory.data.shifts };
  }

  activePlayers() {
    return [...this.players.values()].filter((p) => p.alive && !p.clockedOut);
  }

  // ---------- input from players ----------

  updatePlayerState(id, s) {
    const p = this.players.get(id);
    if (!p || !p.alive || p.clockedOut || !s) return;
    if (!p.hiddenIn) { p.x = s.p[0]; p.z = s.p[2]; }
    p.yaw = s.yaw;
    p.pitch = s.pitch;
    p.flash = !!s.flash && !p.hiddenIn;
    p.sprint = !!s.sprint;
    p.moving = !!s.moving;
  }

  handleInteract(pid, a) {
    const p = this.players.get(pid);
    if (!p || !p.alive || p.clockedOut || this.ended || !a) return;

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

    if (this.tasks.allDone() && !this.finalActive) {
      this.finalActive = true;
      this.later(1, () => this.emit({ type: 'final', text: this.map.finalObjective.label }));
    }
  }

  later(delay, fn) {
    this.timers.push({ at: this.time + delay, fn });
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

    this.memory.sample(dt, this.activePlayers().filter((p) => !p.hiddenIn));
    this.brain.update(dt);
  }

  onEntityWake() {
    this.emit({ type: 'wake' });
  }

  catchPlayer(id, spotId) {
    const p = this.players.get(id);
    if (!p || !p.alive) return;
    this.dropItem(p);
    if (p.hiddenIn) this.hideOccupant.delete(p.hiddenIn);
    p.hiddenIn = null;
    p.alive = false;
    p.flash = false;
    this.memory.recordCatch(spotId);
    this.emit({ type: 'caught', id, name: p.name, spot: spotId });
    this.checkEnd();
  }

  removePlayer(id) {
    const p = this.players.get(id);
    if (!p) return;
    this.dropItem(p);
    if (p.hiddenIn) this.hideOccupant.delete(p.hiddenIn);
    this.players.delete(id);
    this.checkEnd();
  }

  checkEnd() {
    if (this.ended) return;
    const all = [...this.players.values()];
    if (!all.length) return;
    if (all.some((p) => p.alive && !p.clockedOut)) return;
    this.end(all.some((p) => p.clockedOut) ? 'escaped' : 'caught');
  }

  end(result) {
    this.ended = true;
    const recap = this.memory.commit(this.players.size);
    const crew = [...this.players.values()].map((p) => ({ name: p.name, color: p.color, status: p.clockedOut ? 'clocked out' : 'missing' }));
    const survivors = crew.filter((c) => c.status === 'clocked out').map((c) => c.name);
    this.emit({ type: 'end', result, recap, survivors, crew, time: Math.round(this.time) });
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
      };
    }
    const items = {};
    for (const it of this.items.values()) items[it.id] = { p: [round2(it.x), it.y, round2(it.z)], cr: it.carrier };

    return {
      t: round2(this.time),
      ph: this.phase,
      tl: round2(this.timeLeft),
      players,
      items,
      tasks: this.tasks.serialize(),
      pw: this.power ? 1 : 0,
      fin: this.finalActive ? 1 : 0,
      e: this.brain.serialize(),
    };
  }
}
