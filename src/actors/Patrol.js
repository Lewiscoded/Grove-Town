// =============================================================
// Patrol.js — the night patrol. Facility staff in long coats,
// walking fixed routes with torches after curfew.
//
//   patrol      walks its waypoint loop
//   suspicious  stops, turns toward what it half-saw, walks over
//   chase       saw you properly: runs at you
//   return      lost you, heads back to its route
//
// Detection is a 0..1 meter per patrol (the HUD shows the highest).
// It rises faster when you're close, lit by a streetlight, using
// your own torch or standing up; slower when you crouch.
// =============================================================

import { CONFIG } from '../config.js';
import { buildPerson } from './Person.js';
import { lerpAngle, yawFromDir } from '../utils/math.js';

const C = CONFIG.patrol;

export class Patrol {
  constructor(scene, def, heightAt) {
    this.def = def;
    this.heightAt = heightAt;
    this.person = buildPerson({ coat: 0x1c2026, trousers: 0x14161a, cap: 0x101418, torch: true, height: 1.06 });
    scene.add(this.person.group);
    this.route = def.route;
    this.speed = def.speed ?? C.walkSpeed;
    this.reset();
  }

  reset() {
    this.i = 1;
    this.pos = { x: this.route[0][0], z: this.route[0][1] };
    this.yaw = 0;
    this.state = 'patrol';
    this.meter = 0;
    this.pause = 0;
    this.lastSeen = null;
    this.lostTimer = 0;
    this.sweep = Math.random() * 6;
    this.shouted = false;
    this.sync();
  }

  setActive(on) {
    this.active = on;
    this.person.group.visible = on;
    this.person.torch.light.intensity = on ? 70 : 0; // dim, don't hide (no recompiles)
  }

  // player: { x, z, crouching, flashOn, lit (0..1), hidden }
  update(dt, player, collision) {
    if (!this.active) return { meter: 0, caught: false };
    const p = this.person;

    // ---- can I see the player? ----
    const dx = player.x - this.pos.x, dz = player.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const dot = dist > 0.01 ? (dx * fx + dz * fz) / dist : 1;
    const range = C.viewRange * (player.flashOn ? 1.6 : 1) * (0.7 + player.lit * 0.5);
    let sees = false;
    if (!player.hidden && dist < range && (dot > C.viewDot || dist < C.senseRadius)) {
      sees = !collision.segmentBlocked(this.pos.x, this.pos.z, player.x, player.z, { pad: 0.05 });
    }

    if (sees) {
      let rate = C.detectRate * (1.4 - dist / range);
      if (player.crouching) rate *= C.crouchFactor;
      if (player.flashOn) rate *= C.flashlightFactor;
      rate *= 1 + player.lit * (C.lampFactor - 1);
      if (player.moving && !player.crouching) rate *= 1.25;
      if (dist < C.senseRadius) rate = Math.max(rate, 1.6);
      this.meter = Math.min(1, this.meter + rate * dt);
      this.lastSeen = { x: player.x, z: player.z };
      this.lostTimer = 0;
    } else {
      this.meter = Math.max(0, this.meter - C.forgetRate * dt * (this.state === 'chase' ? 0.5 : 1));
      this.lostTimer += dt;
    }

    // ---- state changes ----
    if (this.meter >= 1 && this.state !== 'chase') { this.state = 'chase'; this.shouted = false; }
    else if (this.state === 'patrol' && this.meter > 0.35) { this.state = 'suspicious'; this.pause = 1.2; }
    if (this.state === 'chase' && !sees && this.lostTimer > 4) { this.state = 'return'; this.meter = Math.min(this.meter, 0.5); }
    if (this.state === 'suspicious' && this.meter <= 0.02 && this.lostTimer > 2) this.state = 'return';

    // ---- movement ----
    let target = null, speed = this.speed, moving = true;
    if (this.state === 'patrol') {
      target = this.route[this.i];
      if (this.pause > 0) { this.pause -= dt; moving = false; }
    } else if (this.state === 'suspicious') {
      if (this.pause > 0) { this.pause -= dt; moving = false; target = this.lastSeen; }
      else target = this.lastSeen;
      speed = this.speed * 0.8;
    } else if (this.state === 'chase') {
      target = sees ? { x: player.x, z: player.z } : this.lastSeen;
      speed = C.chaseSpeed;
    } else if (this.state === 'return') {
      target = this.route[this.i];
    }
    const tx = Array.isArray(target) ? target[0] : target?.x;
    const tz = Array.isArray(target) ? target[1] : target?.z;
    if (tx !== undefined) {
      const ex = tx - this.pos.x, ez = tz - this.pos.z;
      const d = Math.hypot(ex, ez);
      const wantYaw = yawFromDir(ex, ez);
      this.yaw = lerpAngle(this.yaw, wantYaw, Math.min(1, dt * (this.state === 'chase' ? 8 : 3)));
      if (moving && d > 0.3) {
        const step = Math.min(d, speed * dt);
        this.pos.x += (ex / d) * step;
        this.pos.z += (ez / d) * step;
        if (this.state === 'chase') collision.resolve(this.pos, 0.35);
      } else if (d <= 0.3) {
        moving = false;
        if (this.state === 'patrol' || this.state === 'return') {
          this.state = 'patrol';
          this.i = (this.i + 1) % this.route.length;
          this.pause = 1.5 + Math.random() * 1.5; // stop and look around at each point
        } else if (this.state === 'suspicious') {
          this.pause = 0;
        }
      }
    }

    // Torch sweeps side to side while walking, holds still in a chase
    this.sweep += dt;
    const sweepYaw = this.state === 'chase' ? 0 : Math.sin(this.sweep * (moving ? 0.9 : 0.5)) * (moving ? 0.25 : 0.6);
    p.torch.aim.rotation.y = sweepYaw;
    p.head.rotation.y = sweepYaw * 0.8;
    p.animate(dt, moving, speed / 1.6);
    this.sync();

    const caught = this.state === 'chase' && dist < C.catchRange;
    const shout = this.state === 'chase' && !this.shouted;
    if (shout) this.shouted = true;
    return { meter: this.meter, caught, shout, dist, state: this.state };
  }

  sync() {
    const g = this.person.group;
    g.position.set(this.pos.x, this.heightAt(this.pos.x, this.pos.z), this.pos.z);
    g.rotation.y = this.yaw;
  }
}
