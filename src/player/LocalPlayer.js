// =============================================================
// LocalPlayer.js — YOU. First-person movement, looking around,
// stamina, flashlight battery and hiding.
// Your movement is decided on your own machine (feels instant),
// then sent to the host ~15 times a second.
// =============================================================

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { Settings } from '../core/Settings.js';
import { Profile } from '../core/Profile.js';
import { clamp } from '../utils/math.js';

const P = CONFIG.player;

export class LocalPlayer {
  constructor(camera, spawn, heightAt = () => 0) {
    this.camera = camera;
    this.heightAt = heightAt;
    camera.rotation.order = 'YXZ'; // yaw first, then pitch — standard FPS camera

    this.pos = { x: spawn[0], z: spawn[1] };
    this.yaw = spawn[2] || 0;
    this.pitch = 0;

    // Supply locker perks
    this.staminaMax = P.staminaMax * (Profile.owns('boots') ? 1.25 : 1);
    this.drainRate = P.flashlightDrain * (Profile.owns('battery') ? 0.65 : 1);

    this.stamina = this.staminaMax;
    this.exhausted = false;
    this.battery = 100;
    this.flashOn = false;
    this.sprinting = false;
    this.moving = false;

    this.hiddenSpot = null;
    this.bobTime = 0;
    this.stepTimer = 0;
    this.lastLook = { dx: 0, dy: 0 };
    this.onStep = null; // (sprinting) => {} — used for footstep sounds

    // Flashlight attached to the camera, with real shadows (the only
    // light that casts them, besides the moon). Other players' lights
    // show a visible beam; yours doesn't (a cone seen from inside looks wrong).
    const L = new THREE.SpotLight(0xfff1d6, 0, 32, 0.42, 0.55, 2);
    L.position.set(0.2, -0.15, 0);
    L.target.position.set(0, 0, -1);
    L.castShadow = true;
    L.shadow.mapSize.set(512, 512);
    L.shadow.camera.near = 0.2;
    L.shadow.camera.far = 30;
    L.shadow.bias = -0.002;
    this.flashlight = L;
    camera.add(L, L.target);

    this.applyCamera();
  }

  // Lights are dimmed to 0 rather than hidden: hiding a light makes
  // three.js recompile every material, which causes a stutter.
  setLight(on) {
    this.flashlight.intensity = on ? CONFIG.render.flashlightIntensity : 0;
  }

  // spot = hiding spot data from the map, or null to step out.
  setHidden(spot) {
    if (spot) {
      this.hiddenSpot = spot;
      this.flashOn = false;
      this.yaw = spot.viewYaw ?? 0;
      this.pitch = 0;
    } else if (this.hiddenSpot) {
      this.pos = { x: this.hiddenSpot.front[0], z: this.hiddenSpot.front[1] };
      this.hiddenSpot = null;
    }
  }

  update(dt, input, look, collision) {
    this.lastLook = look;
    const sens = P.mouseSensitivity * (Settings.get('sensitivity') || 1);

    // ---- look ----
    this.yaw -= look.dx * sens;
    this.pitch -= look.dy * sens;
    const maxPitch = this.hiddenSpot ? 0.5 : 1.45;
    this.pitch = clamp(this.pitch, -maxPitch, maxPitch);

    // ---- flashlight ----
    if (input.wasPressed('KeyF') && !this.hiddenSpot) this.toggleLight();
    this.updateBattery(dt);

    // ---- hiding: no movement, limited look ----
    if (this.hiddenSpot) {
      this.sprinting = false;
      this.moving = false;
      this.stamina = Math.min(this.staminaMax, this.stamina + P.staminaRegen * dt);
      this.applyCamera();
      return;
    }

    // ---- movement ----
    const f = (input.isDown('KeyW') ? 1 : 0) - (input.isDown('KeyS') ? 1 : 0);
    const r = (input.isDown('KeyD') ? 1 : 0) - (input.isDown('KeyA') ? 1 : 0);
    this.moving = f !== 0 || r !== 0;

    const wantsSprint = (input.isDown('ShiftLeft') || input.isDown('ShiftRight')) && f > 0 && !this.exhausted;
    this.sprinting = wantsSprint && this.moving && this.stamina > 0;
    if (this.sprinting) {
      this.stamina -= P.staminaDrain * dt;
      if (this.stamina <= 0) { this.stamina = 0; this.exhausted = true; }
    } else {
      this.stamina = Math.min(this.staminaMax, this.stamina + P.staminaRegen * dt);
      if (this.exhausted && this.stamina >= P.staminaMinToSprint) this.exhausted = false;
    }

    if (this.moving) {
      const speed = this.sprinting ? P.sprintSpeed : P.walkSpeed;
      const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
      // forward = (-sin, -cos), right = (cos, -sin)
      let mx = -sin * f + cos * r;
      let mz = -cos * f - sin * r;
      const len = Math.hypot(mx, mz);
      mx /= len; mz /= len;
      this.pos.x += mx * speed * dt;
      this.pos.z += mz * speed * dt;
      collision.resolve(this.pos, P.radius);

      this.bobTime += dt * (this.sprinting ? 13 : 9);
      this.stepTimer -= dt * (this.sprinting ? 1.6 : 1);
      if (this.stepTimer <= 0) {
        this.stepTimer = 0.5;
        this.onStep?.(this.sprinting);
      }
    }

    this.applyCamera();
  }

  toggleLight() {
    this.flashOn = !this.flashOn && this.battery > 2;
  }

  updateBattery(dt) {
    if (this.flashOn) {
      this.battery -= this.drainRate * dt;
      if (this.battery <= 0) { this.battery = 0; this.flashOn = false; }
    } else {
      this.battery = Math.min(100, this.battery + P.flashlightRecharge * dt);
    }
    const flicker = this.battery < 15 && Math.random() < 0.08;
    this.setLight(this.flashOn && !flicker);
  }

  // Caught: the host moves you. You lie on the ground and can only look
  // around. When pinned you can use your flashlight to signal your crew.
  updateDowned(dt, input, look, x, z, pinned) {
    const sens = P.mouseSensitivity * (Settings.get('sensitivity') || 1);
    this.pos = { x, z };
    this.moving = this.sprinting = false;
    this.yaw -= look.dx * sens;
    this.pitch = clamp(this.pitch - look.dy * sens, -0.4, 1.2);
    if (!pinned) this.flashOn = false;
    else if (input.wasPressed('KeyF')) this.toggleLight();
    this.updateBattery(dt);
    this.stamina = Math.min(this.staminaMax, this.stamina + P.staminaRegen * dt);
    this.camera.position.set(x, this.heightAt(x, z) + 0.35, z);
    this.camera.rotation.set(this.pitch, this.yaw, 0.35);
  }

  applyCamera() {
    if (this.hiddenSpot) {
      const v = this.hiddenSpot.view;
      this.camera.position.set(v[0], v[1] + this.heightAt(v[0], v[2]), v[2]);
    } else {
      const bob = this.moving ? Math.sin(this.bobTime) * 0.04 : 0;
      this.camera.position.set(this.pos.x, this.heightAt(this.pos.x, this.pos.z) + P.eyeHeight + bob, this.pos.z);
    }
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }

  // What gets sent to the host.
  netState() {
    return {
      p: [Math.round(this.pos.x * 100) / 100, 0, Math.round(this.pos.z * 100) / 100],
      yaw: Math.round(this.yaw * 1000) / 1000,
      pitch: Math.round(this.pitch * 1000) / 1000,
      flash: this.flashOn,
      sprint: this.sprinting,
      moving: this.moving,
    };
  }

  dispose() {
    this.camera.remove(this.flashlight, this.flashlight.target);
    this.flashlight.dispose();
  }
}
