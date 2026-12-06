// =============================================================
// World.js — the scene: Grove Town, its lighting, the time of
// day, the townspeople and the night patrol.
//
// Time of day is a preset ('day' | 'evening' | 'night'), not a
// running clock: the story decides when it changes.
// =============================================================

import * as THREE from 'three';
import { Atmosphere } from './Atmosphere.js';
import { CollisionWorld } from './Collision.js';
import { buildTown } from '../town/buildTown.js';
import { PATROLS } from '../town/layout.js';
import { buildPerson } from '../actors/Person.js';
import { Patrol } from '../actors/Patrol.js';
import { updateDetails } from '../town/details.js';

const PRESETS = {
  //          fog colour   near far   sky horizon / zenith      hemi sky / ground / I    moon/sun        windows  street  stars moon band
  day:     { fog: 0xa4a9b0, near: 6, far: 95, horizon: 0xb4b8bd, zenith: 0x7c838c, hemi: [0xd8dee6, 0x8a8478, 1.5], sun: [0xe8ecf0, 0.9], windows: 0x0c1014, street: 0, stars: 0, moon: 0, band: 0.25, snow: 0xffffff, porch: 0x2a2418, grade: [0.94, 1.0, 1.07], shade: [0.0, 0.012, 0.03], bloom: 0.22, exposure: 1.0, smoke: [0x9aa0a8, 0.4], cloud: [0x8a9098, 0.45] },
  evening: { fog: 0x3a3c48, near: 4, far: 60, horizon: 0x5a4e58, zenith: 0x1c2030, hemi: [0x7a7c98, 0x3a3430, 0.8], sun: [0xc8a8a0, 0.35], windows: 0xffc878, street: 1, stars: 0.3, moon: 0.4, band: 0.15, snow: 0xc8c8d8, porch: 0xffd8a0, grade: [1.05, 0.98, 0.95], shade: [0.015, 0.01, 0.04], bloom: 0.85, exposure: 1.2, smoke: [0x6a6a78, 0.35], cloud: [0x2c2a38, 0.6] },
  night:   { fog: 0x07090d, near: 3, far: 40, horizon: 0x0c1018, zenith: 0x020308, hemi: [0x384868, 0x0a0a0c, 0.38], sun: [0x8aa0c8, 0.26], windows: 0x14120e, street: 1, stars: 1, moon: 1, band: 0.06, snow: 0x8a90a0, porch: 0x2a2418, grade: [0.86, 0.96, 1.12], shade: [0.0, 0.008, 0.03], bloom: 1.1, exposure: 1.35, smoke: [0x2a2e36, 0.3], cloud: [0x141a24, 0.75] },
};

const LIT_HOUSES_AT_NIGHT = ['222', '888']; // someone is always awake in 222 and 888

export class World {
  constructor(renderer = null) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0xa4a9b0, 6, 95);
    this.collision = new CollisionWorld();
    this.atmosphere = new Atmosphere(this.scene);

    // ---- base lighting ----
    this.hemi = new THREE.HemisphereLight(0xd8dee6, 0x8a8478, 1.5);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xe8ecf0, 0.9);
    this.sun.position.set(30, 60, -40);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -36; sc.right = sc.top = 36; sc.near = 1; sc.far = 200;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.05;
    this.scene.add(this.sun, this.sun.target);

    this.town = buildTown(this.scene, this.collision);
    this.heightAt = this.town.heightAt;

    // ---- streetlights: 4 real lights that hop to the nearest poles ----
    this.streetPool = [];
    for (let i = 0; i < 4; i++) {
      const l = new THREE.PointLight(0xffc880, 0, 14, 1.6);
      this.scene.add(l);
      this.streetPool.push(l);
    }
    this.streetTimer = 0;
    this.streetOn = 0;

    // ---- townspeople ----
    this.npcs = {};
    const home = this.town.home;
    this.addNpc('mum', { coat: 0x6a5048, trousers: 0x3a3430, hair: 0x4a3426, height: 0.97 }, home.points.kitchenTable, Math.PI / 2);
    const [ox, oz, oy] = this.town.npcSpots.youthOfficer;
    this.addNpc('officer', { coat: 0x2a3240, cap: 0x1a202a, height: 1.02 }, [ox, oz], oy);
    const h111 = this.town.houses['111'];
    this.addNpc('halloway', { coat: 0x5a5a6a, hair: 0xb8b4ac, height: 0.93, scarf: 0x7a2a2a }, h111.W(6.2, 1.6), -Math.PI / 2);

    // ---- night patrols ----
    this.patrols = PATROLS.map((def) => new Patrol(this.scene, def, this.heightAt));
    this.patrols.forEach((p) => p.setActive(false));

    this.applyShadowFlags();
    this.time = 'day';
    this.setTime('day');
  }

  // Everything casts + receives shadows unless it's a glow, a decal,
  // something see-through, or flagged otherwise.
  applyShadowFlags(root = this.scene) {
    root.traverse((o) => {
      if (!o.isMesh) return;
      const m = o.material;
      const basic = m && (m.isMeshBasicMaterial || m.isShaderMaterial || m.transparent);
      o.castShadow = !basic && !o.userData.noCast;
      o.receiveShadow = !basic && !o.userData.noReceive;
    });
  }

  addNpc(key, look, [x, z], yaw) {
    const p = buildPerson(look);
    p.group.position.set(x, this.heightAt(x, z), z);
    p.group.rotation.y = yaw;
    this.scene.add(p.group);
    this.npcs[key] = p;
    return p;
  }

  setNpc(key, visible, at = null, yaw = null) {
    const n = this.npcs[key];
    n.group.visible = visible;
    if (at) n.group.position.set(at[0], this.heightAt(at[0], at[1]), at[1]);
    if (yaw !== null) n.group.rotation.y = yaw;
  }

  setTime(name) {
    const p = PRESETS[name];
    this.time = name;
    this.scene.fog.color.set(p.fog);
    this.scene.fog.near = p.near;
    this.scene.fog.far = p.far;
    this.atmosphere.setSky(p.horizon, p.zenith, { stars: p.stars, moon: p.moon, band: p.band, snowColor: p.snow, cloud: p.cloud[0], cloudAmt: p.cloud[1] });
    this.hemi.color.set(p.hemi[0]);
    this.hemi.groundColor.set(p.hemi[1]);
    this.hemi.intensity = p.hemi[2];
    this.sun.color.set(p.sun[0]);
    this.sun.intensity = p.sun[1];
    this.sunDir = name === 'day' ? new THREE.Vector3(-30, 60, 20) : new THREE.Vector3(45, 55, -60); // daylight vs moonlight
    this.sun.position.copy(this.sun.target.position).add(this.sunDir);
    this.streetOn = p.street;
    for (const s of this.town.streetlights) {
      s.headMat.color.set(p.street ? 0xffe0a0 : 0x3a3630);
      s.pool.material.opacity = p.street ? 0.5 : 0;
    }
    for (const [num, h] of Object.entries(this.town.houses)) {
      const lit = name === 'evening' || (name === 'night' && LIT_HOUSES_AT_NIGHT.includes(num));
      h.windowMat.color.set(lit ? 0xffc878 : p.windows === 0xffc878 ? 0x14120e : p.windows);
      h.porchMat?.color.set(name === 'evening' ? 0xffd8a0 : 0x2a2418);
    }
    for (const m of this.town.windows) if (!Object.values(this.town.houses).some((h) => h.windowMat === m)) m.color.set(name === 'day' ? 0x0c1014 : name === 'evening' ? 0xc8a868 : 0x1a1610);
    for (const m of this.town.floodHeads) m.color.set(name === 'day' ? 0x8a8a80 : 0xfff4d8);
    this.town.hatchMat.color.set(name === 'day' ? 0xb8a070 : 0x14120e);
    // Home lights: on by day/evening, off at night
    for (const l of this.town.home.lights) {
      l.light.intensity = name === 'night' ? 0 : l.intensity * (name === 'day' ? 0.6 : 1);
      l.bulbMat.color.set(name === 'night' ? 0x2a2418 : 0xffe2a8);
    }
    this.town.home.moonSpill.intensity = name === 'night' ? 3 : 0;
    this.town.home.tvMat.color.set(name === 'evening' ? 0x6a8aa8 : 0x0a0c0e);
    this.patrols.forEach((pt) => { pt.setActive(name === 'night'); pt.reset(); });

    // Polish layer: light cones, halos, smoke
    const d = this.town.details;
    for (const s of d.streetCones) {
      s.on = !!p.street;
      s.cone.material.uniforms.uOpacity.value = name === 'night' ? 0.16 : 0.1;
      s.halo.material.opacity = p.street ? 0.55 : 0;
    }
    for (const [num, halos] of Object.entries(d.windowHalos)) {
      const lit = name === 'evening' || (name === 'night' && LIT_HOUSES_AT_NIGHT.includes(num));
      for (const sp of halos) sp.material.opacity = lit ? (name === 'night' ? 0.35 : 0.22) : 0;
    }
    d.smoke.mat.color.set(p.smoke[0]);
    d.smoke.mat.opacity = p.smoke[1];
    this.renderer?.setGrade(p.grade, p.shade, p.bloom, p.exposure);
  }

  // Is (x, z) inside your house?
  isIndoors(x, z) {
    const h = this.town.home;
    const [cx, cz] = h.W(0, 0);
    return Math.abs(x - cx) < 5 && Math.abs(z - cz) < 4;
  }

  // How lit is a spot by streetlights (0..1)?
  litAt(x, z) {
    if (!this.streetOn) return 0;
    let best = 0;
    for (const s of this.town.streetlights) {
      const d = Math.hypot(x - s.x, z - s.z);
      if (d < 6) best = Math.max(best, 1 - d / 6);
    }
    return best;
  }

  update(dt, time, camera, player) {
    this.atmosphere.snowAmount = this.isIndoors(camera.position.x, camera.position.z) ? 0 : 1;
    this.atmosphere.update(dt, time, camera, player.flashOn);

    // Keep the shadow camera centred on the player
    const cx = camera.position.x, cz = camera.position.z;
    this.sun.target.position.set(cx, 0, cz);
    this.sun.position.copy(this.sun.target.position).add(this.sunDir);

    // Real streetlights hop to the 4 nearest poles twice a second
    this.streetTimer -= dt;
    if (this.streetTimer <= 0) {
      this.streetTimer = 0.5;
      const near = this.town.streetlights
        .map((s) => ({ s, d: (s.x - cx) ** 2 + (s.z - cz) ** 2 }))
        .sort((a, b) => a.d - b.d)
        .slice(0, this.streetPool.length);
      near.forEach(({ s }, i) => {
        const l = this.streetPool[i];
        l.position.set(s.x, 4.8, s.z);
        l.intensity = this.streetOn ? 28 : 0;
      });
    }

    updateDetails(this.town.details, dt, time, camera);

    // Red lights on the Facility blink
    const blink = Math.sin(time * 2) > 0.6;
    for (const m of this.town.redLights) m.color.set(blink ? 0xff2010 : 0x300604);

    // Idle townspeople breathe a little
    for (const n of Object.values(this.npcs)) if (n.group.visible) n.head.rotation.x = Math.sin(time * 0.8 + n.group.position.x) * 0.04;
  }
}
