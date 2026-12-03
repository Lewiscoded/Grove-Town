// =============================================================
// EntityBrain.js — the entity's AI (runs on the HOST only).
//
// States:
//   dormant     -> asleep during the calm start of the shift
//   wander      -> patrolling (biased toward where you usually go)
//   investigate -> walking to a noise it heard
//   chase       -> it can see someone
//   search      -> lost you; checks the last spot + hiding places
//                  (favourite hiding spots get checked first)
//   stunned     -> held a flashlight on it too long
//   retreat     -> backs off after a stun or a catch
//   drag        -> hauling a caught player off to pin them in the woods
//
// It also gets more dangerous as the crew finishes tasks
// (session.threat 0-3), won't step into flare light, and can
// ambush anyone who follows one of its forged tasks.
// =============================================================

import { CONFIG } from '../config.js';
import { dist2D, yawFromDir, lerpAngle, forwardFromAngles } from '../utils/math.js';

const E = CONFIG.entity;

export class EntityBrain {
  constructor({ map, collision, nav, memory, session }) {
    this.map = map;
    this.collision = collision;
    this.nav = nav;
    this.memory = memory;
    this.session = session;

    this.pos = { x: map.entitySpawn[0], z: map.entitySpawn[1] };
    this.yaw = 0;
    this.state = 'dormant';
    this.stateTime = 0;

    this.goal = null;          // where it is heading
    this.path = null;          // waypoints when walls are in the way
    this.pathGoal = null;
    this.repathTimer = 0;
    this.pauseTimer = 0;       // standing still, looking around

    this.targetId = null;      // who it is chasing
    this.lastSeen = null;
    this.lastSeenAt = -99;
    this.lostTime = 0;
    this.searchQueue = [];     // points / hiding spots to check
    this.checkTimer = 0;

    this.burn = 0;             // how long it has been in flashlight
    this.stunsThisShift = 0;
    this.stunDuration = E.stunBaseSec;
    this.lastChaseCue = -99;

    this.stuckTimer = 0;
    this.stuckFrom = { ...this.pos };
    this.sidestep = 0;
    this.sideSign = 1;
  }

  // ---------- helpers ----------

  setState(s) {
    if (this.state === s) return;
    this.state = s;
    this.stateTime = 0;
    this.path = null;
    this.goal = null;
    this.pauseTimer = 0;
    this.checkTimer = 0;
  }

  get overtime() {
    return this.session.phase === 'overtime';
  }

  speed(base) {
    return base * (this.overtime ? E.overtimeMultiplier : 1) * (1 + E.threatSpeedBonus * (this.session.threat || 0));
  }

  // Players it can hunt (not caught, not clocked out)
  activePlayers() {
    return [...this.session.players.values()].filter((p) => p.alive && !p.clockedOut && !p.downed);
  }

  inFlare(x, z) {
    return this.session.flares.some((f) => dist2D(f.x, f.z, x, z) < CONFIG.gear.flareRadius);
  }

  // Distance from a player to the nearest other player (how alone they are).
  isolation(p, players) {
    let min = Infinity;
    for (const o of players) if (o !== p) min = Math.min(min, dist2D(p.x, p.z, o.x, o.z));
    return min === Infinity ? 0 : min;
  }

  nodeNear(x, z) {
    const n = this.nav.nearestNode(x, z);
    return n ? { x: n.x, z: n.z } : { x, z };
  }

  // Walk toward goal. Goes straight if nothing is in the way,
  // otherwise follows a path through the waypoint graph.
  moveTo(goal, speed, dt) {
    const direct = !this.collision.segmentBlocked(this.pos.x, this.pos.z, goal.x, goal.z, { pad: 0.3 });
    let tgt = goal;

    if (!direct) {
      const goalMoved = !this.pathGoal || dist2D(this.pathGoal.x, this.pathGoal.z, goal.x, goal.z) > 2;
      if (!this.path || !this.path.length || this.repathTimer <= 0 || goalMoved) {
        this.path = this.nav.findPath(this.pos, goal);
        this.pathGoal = { x: goal.x, z: goal.z };
        this.repathTimer = 3;
      }
      // Drop waypoints we've reached, and skip ahead to any we can already
      // see (stops it walking back to a waypoint behind it).
      while (this.path.length > 1 && dist2D(this.pos.x, this.pos.z, this.path[0].x, this.path[0].z) < 0.8) this.path.shift();
      while (this.path.length > 1 && !this.collision.segmentBlocked(this.pos.x, this.pos.z, this.path[1].x, this.path[1].z, { pad: 0.3 })) this.path.shift();
      tgt = this.path[0];
    } else {
      this.path = null;
    }

    const dx = tgt.x - this.pos.x, dz = tgt.z - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.01) {
      const step = Math.min(d, speed * dt);
      let mx = dx / d, mz = dz / d;
      // Sidestep: if a tree blocked us recently, slide sideways a bit
      if (this.sidestep > 0) {
        this.sidestep -= dt;
        mx += -dz / d * this.sideSign * 0.9;
        mz += dx / d * this.sideSign * 0.9;
        const l = Math.hypot(mx, mz);
        mx /= l; mz /= l;
      }
      const before = { x: this.pos.x, z: this.pos.z };
      this.pos.x += mx * step;
      this.pos.z += mz * step;
      this.collision.resolve(this.pos, E.radius);
      // It refuses to step into flare light
      for (const f of this.session.flares) {
        const fx = this.pos.x - f.x, fz = this.pos.z - f.z, fd = Math.hypot(fx, fz), R = CONFIG.gear.flareRadius;
        if (fd < R && fd > 0.01) { this.pos.x = f.x + (fx / fd) * R; this.pos.z = f.z + (fz / fd) * R; }
      }
      const progress = ((this.pos.x - before.x) * dx + (this.pos.z - before.z) * dz) / d;
      if (progress < step * 0.3 && !(this.sidestep > 0)) {
        this.sidestep = 0.5;
        this.sideSign = Math.random() < 0.5 ? 1 : -1;
      }
      this.yaw = lerpAngle(this.yaw, yawFromDir(dx, dz), Math.min(1, dt * 8));
    }
    return dist2D(this.pos.x, this.pos.z, goal.x, goal.z) < 0.8;
  }

  // ---------- main update ----------

  update(dt) {
    const s = this.session;
    this.stateTime += dt;
    this.repathTimer -= dt;

    if (this.state === 'dormant') {
      if (s.phase !== 'calm') this.wake();
      return;
    }
    if (this.state === 'stunned') {
      if (this.stateTime >= this.stunDuration) this.startRetreat();
      return;
    }
    if (this.state === 'drag') {
      this.checkFlashlights(dt); // the crew can stun it to make it drop you
      if (this.state === 'drag') this.doDrag(dt);
      return;
    }

    const seen = this.state === 'retreat' ? null : this.perceive();
    if (this.checkCatch()) return;
    this.checkFlashlights(dt);
    if (this.state === 'stunned') return;

    if (seen) {
      if (this.state !== 'chase') {
        this.setState('chase');
        if (s.time - this.lastChaseCue > 8) {
          this.lastChaseCue = s.time;
          s.emit({ type: 'chase' });
        }
      }
      this.targetId = seen.id;
      this.lastSeen = { x: seen.x, z: seen.z };
      this.lastSeenAt = s.time;
      this.lostTime = 0;
    }

    switch (this.state) {
      case 'wander': this.doWander(dt); break;
      case 'investigate': this.doInvestigate(dt); break;
      case 'chase': this.doChase(dt, !!seen); break;
      case 'search': this.doSearch(dt); break;
      case 'retreat': this.doRetreat(dt); break;
    }

    this.checkStuck(dt);
  }

  wake() {
    this.pos = { x: this.map.entitySpawn[0], z: this.map.entitySpawn[1] };
    this.setState('wander');
    this.session.onEntityWake();
  }

  // ---------- senses ----------

  perceive() {
    const players = this.activePlayers();
    const fwdX = -Math.sin(this.yaw), fwdZ = -Math.cos(this.yaw);
    let best = null, bestScore = Infinity;

    for (const p of players) {
      if (p.hiddenIn) continue;
      const dx = p.x - this.pos.x, dz = p.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      const range = E.sightRange + (p.flash ? E.flashlightSightBonus : 0) + (this.overtime ? 6 : 0) + E.threatSightBonus * (this.session.threat || 0);
      if (d > range) continue;

      const dot = d > 0.01 ? (dx * fwdX + dz * fwdZ) / d : 1;
      const tracking = this.state === 'chase' && p.id === this.targetId;
      if (dot < E.sightConeDot && d > E.senseRadius && !tracking) continue;
      if (this.collision.segmentBlocked(this.pos.x, this.pos.z, p.x, p.z, { includeCircles: true })) continue;

      let score = d;
      if (p.id === this.targetId) score -= 4;
      if (this.memory.prefersIsolated) score -= this.isolation(p, players) * 0.3; // learned: go for loners
      if (score < bestScore) { bestScore = score; best = p; }
    }
    return best;
  }

  // Noise from sprinting, tasks, etc.
  hearNoise(x, z, radius) {
    if (!['wander', 'investigate', 'search'].includes(this.state)) return;
    if (dist2D(this.pos.x, this.pos.z, x, z) > radius) return;
    this.setState('investigate');
    this.goal = { x: x + (Math.random() - 0.5) * 3, z: z + (Math.random() - 0.5) * 3 };
  }

  // Called when a player climbs into a hiding spot.
  onPlayerHid(playerId, spot) {
    const sawIt = this.state === 'chase' && this.targetId === playerId && this.session.time - this.lastSeenAt < 1.2;
    if (sawIt) this.startSearch(null, [spot]);
  }

  checkCatch() {
    for (const p of this.activePlayers()) {
      if (p.hiddenIn || this.inFlare(p.x, p.z)) continue;
      if (dist2D(p.x, p.z, this.pos.x, this.pos.z) < E.catchRange) {
        this.grab(p.id, null);
        return true;
      }
    }
    return false;
  }

  // Caught someone: they're downed and it starts dragging them away.
  grab(playerId, spotId) {
    const p = this.session.players.get(playerId);
    if (!p) return;
    this.session.catchPlayer(playerId, spotId);
    if (p.downed === 'dragged') this.startDrag(p);
    else this.startRetreat();
  }

  // ---------- dragging ----------

  startDrag(p) {
    // Lair: somewhere 16-45m away, as far from the rest of the crew as possible
    const others = this.activePlayers();
    let best = null, bestScore = -Infinity;
    for (let i = 0; i < 20; i++) {
      const n = this.nav.randomNode();
      const d = dist2D(n.x, n.z, this.pos.x, this.pos.z);
      if (d < 16 || d > 45) continue;
      const away = others.length ? Math.min(...others.map((o) => dist2D(o.x, o.z, n.x, n.z))) : 30;
      const score = away - Math.abs(d - 25) * 0.3;
      if (score > bestScore) { bestScore = score; best = n; }
    }
    if (!best) best = this.nav.randomNode();
    this.setState('drag');
    this.dragId = p.id;
    this.goal = { x: best.x, z: best.z };
  }

  doDrag(dt) {
    const p = this.session.players.get(this.dragId);
    if (!p || p.downed !== 'dragged') { this.dragId = null; this.startRetreat(); return; }
    const arrived = this.moveTo(this.goal, this.speed(E.dragSpeed), dt);

    // The victim trails behind it
    p.x = this.pos.x + Math.sin(this.yaw) * 0.9;
    p.z = this.pos.z + Math.cos(this.yaw) * 0.9;
    this.collision.resolve(p, 0.3);

    if (arrived || this.stateTime > 25) {
      this.session.pinPlayer(p.id);
      this.dragId = null;
      // Learned: the crew comes back for each other — so it waits nearby
      if (this.memory.data.rescues >= 1) this.guard = { x: this.pos.x, z: this.pos.z, until: this.session.time + 25 };
      this.startRetreat();
    }
  }

  // Someone broke free (struggling, or the crew stunned it).
  releaseDrag(stunSec) {
    this.dragId = null;
    this.stunDuration = stunSec;
    this.setState('stunned');
  }

  // ---------- forged-task ambush ----------

  // Appear 9-20m from the player, out of their sight (behind them if
  // possible), already hunting them.
  ambush(p) {
    if (['dormant', 'drag', 'stunned'].includes(this.state)) return false;
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    let best = null, bestScore = -Infinity;
    for (const n of this.nav.nodes) {
      const d = dist2D(n.x, n.z, p.x, p.z);
      if (d < 9 || d > 20) continue;
      const hidden = this.collision.segmentBlocked(p.x, p.z, n.x, n.z, { includeCircles: true });
      const behind = -((n.x - p.x) * fx + (n.z - p.z) * fz) / d;
      const score = (hidden ? 2 : 0) + behind + Math.random() * 0.3;
      if (score > bestScore) { bestScore = score; best = n; }
    }
    if (!best) return false;
    this.pos = { x: best.x, z: best.z };
    this.setState('chase');
    this.targetId = p.id;
    this.lastSeen = { x: p.x, z: p.z };
    this.lastSeenAt = this.session.time;
    this.lostTime = 0;
    this.yaw = yawFromDir(p.x - best.x, p.z - best.z);
    return true;
  }

  // A flare was lit: if it's close, it backs off.
  onFlare(x, z) {
    if (['dormant', 'drag', 'stunned'].includes(this.state)) return;
    if (dist2D(x, z, this.pos.x, this.pos.z) < CONFIG.gear.flareRadius + 3) this.startRetreat();
  }

  // Shining a flashlight straight at it builds up "burn" until it is stunned.
  // It needs more light each time (memory.flashTolerance).
  checkFlashlights(dt) {
    let lit = false;
    for (const p of this.activePlayers()) {
      if (p.hiddenIn || !p.flash) continue;
      const dx = this.pos.x - p.x, dz = this.pos.z - p.z, dy = 0.5;
      const d = Math.hypot(dx, dy, dz);
      if (d > E.flashRange) continue;
      const f = forwardFromAngles(p.yaw, p.pitch);
      if ((f.x * dx + f.y * dy + f.z * dz) / d < E.flashAimDot) continue;
      if (this.collision.segmentBlocked(p.x, p.z, this.pos.x, this.pos.z)) continue;
      lit = true;
      break;
    }

    this.burn = lit ? this.burn + dt : Math.max(0, this.burn - dt * 0.5);
    const needed = E.flashBurnSec + this.memory.flashTolerance + this.stunsThisShift * 0.4;
    if (this.burn >= needed && ['wander', 'investigate', 'chase', 'search', 'drag'].includes(this.state)) {
      this.burn = 0;
      if (this.state === 'drag') this.session.freeDragged('crew'); // drops whoever it was dragging
      this.stunsThisShift++;
      this.memory.recordStun();
      this.stunDuration = Math.max(0.8, E.stunBaseSec - this.memory.flashTolerance * 0.5 - (this.stunsThisShift - 1) * 0.3);
      this.setState('stunned');
      this.session.emit({ type: 'stunned' });
    }
  }

  // ---------- behaviours ----------

  pickWanderGoal() {
    const players = this.activePlayers();
    const r = Math.random();

    // Guarding a pinned player for a while (learned from past rescues)
    if (this.guard && this.session.time < this.guard.until) {
      return this.nodeNear(this.guard.x + (Math.random() - 0.5) * 16, this.guard.z + (Math.random() - 0.5) * 16);
    }

    if (this.overtime && players.length) {
      // Overtime: it always knows roughly where the closest person is,
      // and hiding no longer saves you.
      const p = players.reduce((a, b) => (dist2D(a.x, a.z, this.pos.x, this.pos.z) < dist2D(b.x, b.z, this.pos.x, this.pos.z) ? a : b));
      if (p.hiddenIn) {
        const spot = this.map.hidingSpots.find((h) => h.id === p.hiddenIn);
        if (spot) { this.startSearch(null, [spot]); return null; }
      }
      return this.nodeNear(p.x + (Math.random() - 0.5) * 8, p.z + (Math.random() - 0.5) * 8);
    }

    if (this.memory.prefersIsolated && players.length > 1 && r < 0.45) {
      // Learned: stalk whoever is furthest from the group.
      const loner = players.reduce((a, b) => (this.isolation(a, players) > this.isolation(b, players) ? a : b));
      return this.nodeNear(loner.x + (Math.random() - 0.5) * 14, loner.z + (Math.random() - 0.5) * 14);
    }

    const habitChance = Math.min(0.55, 0.15 + this.memory.data.shifts * 0.08);
    if (r < habitChance) {
      // Learned: patrol the places you usually go.
      const hot = this.memory.hotSpots(5);
      if (hot.length) {
        const h = hot[Math.floor(Math.random() * hot.length)];
        return this.nodeNear(h.x, h.z);
      }
    }

    // It is drawn toward the crew: often it picks somewhere near a
    // random player (it doesn't know exactly where — just the area).
    if (players.length && Math.random() < 0.55) {
      const p = players[Math.floor(Math.random() * players.length)];
      const a = Math.random() * Math.PI * 2, r = 8 + Math.random() * 18;
      return this.nodeNear(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r);
    }

    const n = this.nav.randomNode();
    return { x: n.x, z: n.z };
  }

  doWander(dt) {
    if (this.pauseTimer > 0) {
      this.pauseTimer -= dt;
      this.yaw += dt * 0.6;
      return;
    }
    if (!this.goal) this.goal = this.pickWanderGoal();
    if (!this.goal || this.state !== 'wander') return; // picking a goal can start a search
    if (this.moveTo(this.goal, this.speed(E.wanderSpeed), dt)) {
      this.goal = null;
      this.pauseTimer = 1 + Math.random() * 2;

      // Learned: sometimes it goes and checks a suspicious hiding spot.
      const suspect = this.mostSuspectedSpot(25);
      if (suspect && Math.random() < 0.25) this.startSearch(null, [suspect]);
    }
  }

  doInvestigate(dt) {
    if (this.pauseTimer > 0) {
      this.pauseTimer -= dt;
      this.yaw += dt * 1.2;
      if (this.pauseTimer <= 0) {
        // Nothing here. If a hiding spot it suspects is close, check it.
        const suspect = this.mostSuspectedSpot(15);
        if (suspect && Math.random() < 0.6) this.startSearch(null, [suspect]);
        else this.setState('wander');
      }
      return;
    }
    if (!this.goal) { this.setState('wander'); return; }
    if (this.moveTo(this.goal, this.speed(E.investigateSpeed), dt)) this.pauseTimer = 2;
  }

  doChase(dt, seenThisFrame) {
    const target = this.session.players.get(this.targetId);
    if (!target || !target.alive || target.clockedOut || target.downed) {
      this.startSearch(this.lastSeen);
      return;
    }
    if (!seenThisFrame) {
      this.lostTime += dt;
      if (this.lostTime > E.loseTargetSec) {
        this.startSearch(this.lastSeen);
        return;
      }
    }
    const goal = seenThisFrame ? { x: target.x, z: target.z } : this.lastSeen;
    this.moveTo(goal, this.speed(E.chaseSpeed), dt);
  }

  // Hiding spots near a point, most suspected first.
  rankedSpots(center, radius) {
    return this.map.hidingSpots
      .filter((s) => dist2D(s.front[0], s.front[1], center.x, center.z) < radius)
      .map((s) => ({ s, score: dist2D(s.front[0], s.front[1], center.x, center.z) - this.memory.hideWeight(s.id) * 6 }))
      .sort((a, b) => a.score - b.score)
      .map((e) => e.s);
  }

  mostSuspectedSpot(radius) {
    const spots = this.rankedSpots(this.pos, radius).filter((s) => this.memory.hideWeight(s.id) >= 2);
    return spots[0] || null;
  }

  // center = last known position (or null); spots = explicit list to check.
  startSearch(center, spots = null) {
    this.setState('search');
    this.searchQueue = [];
    if (center) this.searchQueue.push({ kind: 'point', x: center.x, z: center.z });
    const list = spots || (center ? this.rankedSpots(center, 30).slice(0, 3) : []);
    for (const s of list) this.searchQueue.push({ kind: 'spot', spot: s });
  }

  doSearch(dt) {
    const item = this.searchQueue[0];
    if (!item) { this.setState('wander'); return; }

    if (item.kind === 'point') {
      if (this.pauseTimer > 0) {
        this.pauseTimer -= dt;
        this.yaw += dt * 1.5;
        if (this.pauseTimer <= 0) this.searchQueue.shift();
        return;
      }
      if (this.moveTo(item, this.speed(E.investigateSpeed), dt)) this.pauseTimer = 1.5;
      return;
    }

    // Checking a hiding spot
    const spot = item.spot;
    const front = { x: spot.front[0], z: spot.front[1] };
    if (this.checkTimer <= 0 && !this.moveTo(front, this.speed(E.investigateSpeed), dt)) return;

    this.checkTimer += dt;
    this.yaw = lerpAngle(this.yaw, yawFromDir(spot.center[0] - this.pos.x, spot.center[1] - this.pos.z), Math.min(1, dt * 6));
    if (this.checkTimer >= E.checkSpotSec) {
      const occupant = this.session.hideOccupant.get(spot.id);
      this.checkTimer = 0;
      this.searchQueue.shift();
      if (occupant) this.grab(occupant, spot.id);
    }
  }

  startRetreat() {
    const players = this.activePlayers();
    let best = null, bestD = -1;
    for (let i = 0; i < 12; i++) {
      const n = this.nav.randomNode();
      const d = players.length ? Math.min(...players.map((p) => dist2D(p.x, p.z, n.x, n.z))) : 0;
      if (d > bestD) { bestD = d; best = n; }
    }
    this.setState('retreat');
    this.goal = best ? { x: best.x, z: best.z } : { ...this.pos };
  }

  doRetreat(dt) {
    if (this.goal) this.moveTo(this.goal, this.speed(E.chaseSpeed * 0.9), dt);
    if (this.stateTime > E.retreatSec) this.setState('wander');
  }

  // If it hasn't moved for a while, give up on the current goal.
  checkStuck(dt) {
    this.stuckTimer += dt;
    if (this.stuckTimer < 1.5) return;
    const moved = dist2D(this.pos.x, this.pos.z, this.stuckFrom.x, this.stuckFrom.z);
    const tryingToMove = this.pauseTimer <= 0 && this.checkTimer <= 0;

    // Also catch "pacing back and forth": no net progress for ~4.5 seconds.
    this.noProgress = moved < 1.5 && tryingToMove ? (this.noProgress || 0) + 1 : 0;
    const pacing = this.noProgress >= 3 && this.state !== 'chase';
    if (pacing) this.noProgress = 0;

    if ((moved < 0.3 && tryingToMove) || pacing) {
      this.path = null;
      if (this.state === 'wander' || this.state === 'retreat') this.goal = null;
      if (this.state === 'retreat') this.setState('wander');
      if (this.state === 'search') this.searchQueue.shift();
      if (this.state === 'investigate') this.setState('wander');
    }
    this.stuckTimer = 0;
    this.stuckFrom = { ...this.pos };
  }

  // Compact form for the network.
  serialize() {
    return { p: [Math.round(this.pos.x * 100) / 100, Math.round(this.pos.z * 100) / 100], r: Math.round(this.yaw * 1000) / 1000, s: this.state };
  }
}
