// =============================================================
// World.js — the 3D scene on EVERY machine.
// Builds the chosen map, then shows whatever the host says is
// happening: other players, the entity, items, power, etc.
// It never decides anything — the host's snapshot is the truth.
// =============================================================

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { CollisionWorld } from './Collision.js';
import { NavGraph } from './NavGraph.js';
import { Atmosphere } from './Atmosphere.js';
import { createRng } from '../utils/rng.js';
import { dist2D } from '../utils/math.js';
import { makeItemMesh, facingInfo } from '../maps/common/props.js';
import { clawTexture } from '../render/textures.js';
import { psxify, isShared, glow, mat } from '../render/materials.js';
import { Avatar } from '../player/Avatar.js';
import { EntityModel } from '../entity/EntityModel.js';

const MOON_DIR = new THREE.Vector3(-0.5, 0.55, -0.65).normalize();

export class World {
  constructor(map) {
    this.map = map;
    const R = CONFIG.render;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(R.fogColor);
    this.scene.fog = new THREE.Fog(R.fogColor, R.fogNear, R.fogFar);

    // Lighting: cold moonlight from above, faint bounce from the ground
    this.scene.add(new THREE.HemisphereLight(0x3a4a66, 0x0e100a, R.ambient));
    this.moon = new THREE.DirectionalLight(0x8090c0, R.moon);
    this.moon.castShadow = true;
    this.moon.shadow.mapSize.set(1024, 1024);
    const sc = this.moon.shadow.camera;
    sc.left = sc.bottom = -30;
    sc.right = sc.top = 30;
    sc.near = 1;
    sc.far = 120;
    this.moon.shadow.bias = -0.0015;
    this.scene.add(this.moon, this.moon.target);

    // Map scenery + colliders + navigation
    this.collision = new CollisionWorld(map.boundsRadius);
    const ctx = { scene: this.scene, collision: this.collision, rng: createRng(map.seed), heightAt: () => 0 };
    this.mapFx = map.build(ctx);
    this.heightAt = this.mapFx.heightAt || ctx.heightAt;
    this.nav = new NavGraph(map.waypoints(this.collision), this.collision);
    this.atmosphere = new Atmosphere(this.scene, this.heightAt, { moonDir: MOON_DIR });

    // Items arrive with the work order (setWorkOrder)
    this.itemMeshes = new Map();
    this.order = { tasks: [], items: [] };

    // Gear: a few flares + noisemakers, created up front. Their lights
    // always exist (dimmed to 0 when unused) so shaders never recompile.
    this.flarePool = [];
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.3, 6), glow(0xff3a20));
      stick.rotation.z = 1.3;
      stick.position.y = 0.06;
      const light = new THREE.PointLight(0xff4a2a, 0, 16, 1.4);
      light.position.y = 0.4;
      g.add(stick, light);
      g.visible = false;
      this.scene.add(g);
      this.flarePool.push({ group: g, light });
    }
    this.noisePool = [];
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.1), mat('darkMetal')));
      const ledMat = glow(0x30ff40, { fog: false });
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.04), ledMat);
      led.position.y = 0.07;
      g.add(led);
      g.visible = false;
      this.scene.add(g);
      this.noisePool.push({ group: g, ledMat });
    }

    this.avatars = new Map();
    this.entity = new EntityModel();
    this.entity.heightAt = this.heightAt;
    this.scene.add(this.entity.group);

    this.applyShadowFlags();

    this.snap = null;
    this.powered = false;
    this.spectatingId = null; // hide this avatar while viewing through their eyes
    this.viewmodel = null;    // set by Game: your hands
    this.heldItemId = null;
  }

  // Everything casts + receives shadows unless flagged otherwise.
  applyShadowFlags(root = this.scene) {
    root.traverse((o) => {
      if (!o.isMesh) return;
      const basic = o.material && (o.material.isMeshBasicMaterial || o.material.isShaderMaterial || o.material.transparent);
      o.castShadow = !basic && !o.userData.noCast;
      o.receiveShadow = !basic && !o.userData.noReceive;
    });
  }

  // Claw marks on hiding spots the entity has learned about.
  addMarks(spotIds = []) {
    const mat = psxify(new THREE.MeshBasicMaterial({ map: clawTexture(), transparent: true, alphaTest: 0.3, depthWrite: false }));
    for (const id of spotIds) {
      const spot = this.map.hidingSpots.find((s) => s.id === id);
      if (!spot) continue;
      const { nx, nz } = facingInfo(spot.facing);
      const half = (nx !== 0 ? spot.size[0] : spot.size[1]) / 2 + 0.05;
      const mark = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.7), mat);
      const x = spot.center[0] + nx * half, z = spot.center[1] + nz * half;
      mark.position.set(x, 1.3 + this.heightAt(x, z), z);
      mark.rotation.y = Math.atan2(nx, nz);
      this.scene.add(mark);
    }
  }

  // Today's work order (sent by the host at clock-in): creates the item meshes.
  setWorkOrder(order) {
    this.order = order;
    for (const it of order.items) {
      const mesh = makeItemMesh(it.type);
      mesh.position.set(it.pos[0], it.pos[1] + this.heightAt(it.pos[0], it.pos[2]), it.pos[2]);
      this.scene.add(mesh);
      this.itemMeshes.set(it.id, mesh);
    }
    this.applyShadowFlags();
  }

  applySnapshot(snap, localId) {
    this.snap = snap;

    for (const [id, ps] of Object.entries(snap.players)) {
      if (id === localId) continue;
      let av = this.avatars.get(id);
      if (!av) {
        av = new Avatar(ps.c, ps.n, this.heightAt);
        this.avatars.set(id, av);
        this.scene.add(av.group);
        this.applyShadowFlags(av.group);
      }
      av.setTarget(ps);
    }
    for (const [id, av] of this.avatars) {
      if (!snap.players[id]) {
        this.scene.remove(av.group);
        av.dispose(isShared);
        this.avatars.delete(id);
      }
    }

    this.entity.setTarget(snap.e);
    this.atmosphere.setAwake(!!snap.e && snap.e.s !== 'dormant');

    if (snap.pw && !this.powered) {
      this.powered = true;
      this.mapFx.setPower(true);
    }
  }

  update(dt, time, localId, camera, flashlightOn = false) {
    for (const [id, av] of this.avatars) av.update(dt, id === this.spectatingId, camera);
    this.entity.update(dt);
    this.updateItems(localId);
    this.updateGear(time);
    this.mapFx.update(dt, time);
    this.atmosphere.update(dt, time, camera, flashlightOn);

    // Moon shadows follow the camera
    const cp = camera.position;
    this.moon.target.position.set(cp.x, 0, cp.z);
    this.moon.position.copy(this.moon.target.position).addScaledVector(MOON_DIR, 60);
  }

  // Flares + noisemakers from the snapshot
  updateGear(time) {
    const flares = this.snap?.fl || [];
    this.flarePool.forEach((slot, i) => {
      const f = flares[i];
      slot.group.visible = !!f;
      if (!f) { slot.light.intensity = 0; return; }
      slot.group.position.set(f.x, this.heightAt(f.x, f.z), f.z);
      const dying = f.t < 2 ? f.t / 2 : 1;
      slot.light.intensity = (12 + Math.sin(time * 23) * 2 + Math.random() * 2) * dying;
    });
    const noise = this.snap?.nm || [];
    this.noisePool.forEach((slot, i) => {
      const n = noise[i];
      slot.group.visible = !!n;
      if (!n) return;
      slot.group.position.set(n.x, this.heightAt(n.x, n.z) + 0.05, n.z);
      slot.ledMat.color.set(Math.sin(time * 12) > 0 ? 0x30ff40 : 0x0a2a0a);
    });
  }

  updateItems(localId) {
    let held = null;
    for (const [id, mesh] of this.itemMeshes) {
      const it = this.snap?.items[id];
      if (!it) { mesh.visible = false; continue; } // used up
      mesh.visible = true;

      if (it.cr && it.cr === localId) {
        const me = this.snap.players[localId];
        held = me && me.a && !me.h ? id : null;
        if (!held) mesh.visible = false;
        continue;
      }

      if (mesh.parent !== this.scene) this.scene.add(mesh);
      if (it.cr) {
        const av = this.avatars.get(it.cr);
        if (av) {
          av.getHandPosition(mesh.position);
          mesh.rotation.y = av.group.rotation.y;
          mesh.visible = av.group.visible;
        }
      } else {
        mesh.position.set(it.p[0], it.p[1] + this.heightAt(it.p[0], it.p[2]), it.p[2]);
        mesh.rotation.set(0, 0, 0);
      }
    }

    // Your own carried item goes in your first-person left hand
    if (this.viewmodel && held !== this.heldItemId) {
      if (this.heldItemId) {
        const prev = this.itemMeshes.get(this.heldItemId);
        prev.scale.setScalar(1);
        this.scene.add(prev);
      }
      const mesh = held ? this.itemMeshes.get(held) : null;
      if (mesh) { mesh.position.set(0, 0, 0); mesh.rotation.set(0, 0.6, 0); }
      this.viewmodel.hold(mesh);
      this.heldItemId = held;
    }
  }

  // Everything you could interact with right now (used for the [E] prompt).
  getInteractables(localId) {
    const snap = this.snap;
    if (!snap) return [];
    const me = snap.players[localId];
    if (!me) return [];
    const carryingType = me.cr ? this.order.items.find((i) => i.id === me.cr)?.type : null;
    const out = [];

    for (const def of this.order.items) {
      const it = snap.items[def.id];
      if (!it || it.cr) continue;
      if (me.cr) out.push({ id: 'item:' + def.id, x: it.p[0], z: it.p[2], label: 'Hands full — drop with G', disabled: true });
      else out.push({ id: 'item:' + def.id, x: it.p[0], z: it.p[2], label: `Pick up ${def.label}`, hold: 0, action: { kind: 'pickup', id: def.id } });
    }

    for (const def of this.order.tasks) {
      if (snap.tasks[def.id]) continue;
      if (!(def.after || []).every((id) => snap.tasks[id])) continue;
      const base = { id: 'task:' + def.id, x: def.pos[0], z: def.pos[1] };
      if (def.requiresItem && carryingType !== def.requiresItem) {
        const need = this.order.items.find((i) => i.type === def.requiresItem)?.label || def.requiresItem;
        out.push({ ...base, label: `${def.label} — needs ${need}`, disabled: true });
      } else {
        out.push({ ...base, label: def.label, hold: def.hold, action: { kind: 'task', id: def.id } });
      }
    }

    // Forged tasks look like any other job...
    for (const f of snap.fg || []) {
      out.push({ id: f.id, x: f.x, z: f.z, label: f.label, hold: 3, action: { kind: 'task', id: f.id } });
    }

    // Pinned teammates
    for (const [id, p] of Object.entries(snap.players)) {
      if (id === localId || p.dn !== 'p') continue;
      out.push({ id: 'rescue:' + id, x: p.p[0], z: p.p[2], label: `Free ${p.n}`, hold: CONFIG.downed.rescueHold, action: { kind: 'rescue', id } });
    }

    const occupied = new Set(Object.values(snap.players).map((p) => p.h).filter(Boolean));
    for (const spot of this.map.hidingSpots) {
      if (occupied.has(spot.id)) continue;
      out.push({ id: 'hide:' + spot.id, x: spot.front[0], z: spot.front[1], label: `Hide in ${spot.label}`, hold: 0, action: { kind: 'hide', id: spot.id } });
    }

    if (snap.fin) {
      const f = this.map.finalObjective;
      out.push({ id: 'final', x: f.pos[0], z: f.pos[1], label: 'Clock out', hold: 1.5, action: { kind: 'clockout' } });
    }
    return out;
  }

  // Best interactable for the player standing at (x, z) looking along yaw.
  pickInteractable(list, x, z, yaw) {
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    let best = null, bestD = Infinity;
    for (const it of list) {
      const d = dist2D(x, z, it.x, it.z);
      if (d > CONFIG.player.interactRange) continue;
      const dot = d > 0.01 ? ((it.x - x) * fx + (it.z - z) * fz) / d : 1;
      if (dot < 0.45 && d > 1.0) continue; // must roughly face it
      if (d < bestD) { bestD = d; best = it; }
    }
    return best;
  }

  dispose(camera) {
    this.viewmodel?.hold(null);
    this.scene.remove(camera);
    const textures = new Set();
    this.scene.traverse((o) => {
      o.geometry?.dispose();
      if (!o.material) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (isShared(m)) continue; // library materials are reused next shift
        if (m.map) textures.add(m.map);
        m.dispose();
      }
    });
    for (const t of textures) if (!t.userData?.cached) t.dispose();
  }
}
