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
import { createRng } from '../utils/rng.js';
import { dist2D } from '../utils/math.js';
import { makeItemMesh, facingInfo } from '../maps/common/props.js';
import { clawTexture } from '../render/textures.js';
import { psxify } from '../render/materials.js';
import { Avatar } from '../player/Avatar.js';
import { EntityModel } from '../entity/EntityModel.js';

export class World {
  constructor(map) {
    this.map = map;
    const R = CONFIG.render;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(R.fogColor);
    this.scene.fog = new THREE.Fog(R.fogColor, R.fogNear, R.fogFar);
    this.scene.add(new THREE.AmbientLight(0x1a2233, R.ambient));
    const moon = new THREE.DirectionalLight(0x6677aa, R.moon);
    moon.position.set(-30, 50, -20);
    this.scene.add(moon);

    // Map scenery + colliders + navigation
    this.collision = new CollisionWorld(map.boundsRadius);
    this.mapFx = map.build({ scene: this.scene, collision: this.collision, rng: createRng(map.seed) });
    this.nav = new NavGraph(map.waypoints(this.collision), this.collision);

    // Items
    this.itemMeshes = new Map();
    for (const it of map.items) {
      const mesh = makeItemMesh(it.type);
      mesh.position.set(...it.pos);
      this.scene.add(mesh);
      this.itemMeshes.set(it.id, mesh);
    }

    this.avatars = new Map();
    this.entity = new EntityModel();
    this.scene.add(this.entity.group);

    this.snap = null;
    this.powered = false;
    this.spectatingId = null; // hide this avatar while viewing through their eyes
    this._tmp = new THREE.Vector3();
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
      mark.position.set(spot.center[0] + nx * half, 1.3, spot.center[1] + nz * half);
      mark.rotation.y = Math.atan2(nx, nz);
      this.scene.add(mark);
    }
  }

  applySnapshot(snap, localId) {
    this.snap = snap;

    for (const [id, ps] of Object.entries(snap.players)) {
      if (id === localId) continue;
      let av = this.avatars.get(id);
      if (!av) {
        av = new Avatar(ps.c, ps.n);
        this.avatars.set(id, av);
        this.scene.add(av.group);
      }
      av.setTarget(ps);
    }
    for (const [id, av] of this.avatars) {
      if (!snap.players[id]) {
        this.scene.remove(av.group);
        av.dispose();
        this.avatars.delete(id);
      }
    }

    this.entity.setTarget(snap.e);

    if (snap.pw && !this.powered) {
      this.powered = true;
      this.mapFx.setPower(true);
    }
  }

  update(dt, time, localId, camera) {
    for (const [id, av] of this.avatars) av.update(dt, id === this.spectatingId);
    this.entity.update(dt);
    this.updateItems(localId, camera);
    this.mapFx.update(dt, time);
  }

  updateItems(localId, camera) {
    for (const [id, mesh] of this.itemMeshes) {
      const it = this.snap?.items[id];
      if (!it) { mesh.visible = false; continue; } // used up
      mesh.visible = true;

      if (it.cr && it.cr === localId) {
        // In your hand, bottom-right of the screen
        if (mesh.parent !== camera) camera.add(mesh);
        mesh.position.set(0.3, -0.32, -0.6);
        mesh.rotation.set(0, 0.5, 0);
        const me = this.snap.players[localId];
        mesh.visible = !!me && !!me.a && !me.h;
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
        mesh.position.set(it.p[0], it.p[1], it.p[2]);
        mesh.rotation.set(0, 0, 0);
      }
    }
  }

  // Everything you could interact with right now (used for the [E] prompt).
  getInteractables(localId) {
    const snap = this.snap;
    if (!snap) return [];
    const me = snap.players[localId];
    if (!me) return [];
    const carryingType = me.cr ? this.map.items.find((i) => i.id === me.cr)?.type : null;
    const out = [];

    // Items on the ground
    for (const def of this.map.items) {
      const it = snap.items[def.id];
      if (!it || it.cr) continue;
      if (me.cr) {
        out.push({ id: 'item:' + def.id, x: it.p[0], z: it.p[2], label: `Hands full (drop with G)`, disabled: true });
      } else {
        out.push({ id: 'item:' + def.id, x: it.p[0], z: it.p[2], label: `Pick up ${def.label}`, hold: 0, action: { kind: 'pickup', id: def.id } });
      }
    }

    // Tasks
    for (const def of this.map.tasks) {
      if (snap.tasks[def.id]) continue;
      const available = (def.after || []).every((id) => snap.tasks[id]);
      const base = { id: 'task:' + def.id, x: def.pos[0], z: def.pos[1] };
      if (!available) continue;
      if (def.requiresItem && carryingType !== def.requiresItem) {
        const need = this.map.items.find((i) => i.type === def.requiresItem)?.label || def.requiresItem;
        out.push({ ...base, label: `${def.label} — needs ${need}`, disabled: true });
      } else {
        out.push({ ...base, label: def.label, hold: def.hold, action: { kind: 'task', id: def.id } });
      }
    }

    // Hiding spots
    const occupied = new Set(Object.values(snap.players).map((p) => p.h).filter(Boolean));
    for (const spot of this.map.hidingSpots) {
      if (occupied.has(spot.id)) continue;
      out.push({ id: 'hide:' + spot.id, x: spot.front[0], z: spot.front[1], label: `Hide in ${spot.label}`, hold: 0, action: { kind: 'hide', id: spot.id } });
    }

    // Final objective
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
    for (const mesh of this.itemMeshes.values()) if (mesh.parent === camera) camera.remove(mesh);
    this.scene.remove(camera);
    this.scene.traverse((o) => {
      o.geometry?.dispose();
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((m) => { m.map?.dispose(); m.dispose(); });
      }
    });
  }
}
