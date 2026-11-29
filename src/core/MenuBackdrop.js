// =============================================================
// MenuBackdrop.js — the live 3D scene behind the main menu.
// A slow camera creep up the dirt road toward the lit cabin.
// Every loop, something stands in the treeline for a few
// seconds... and then it's gone.
// =============================================================

import { World } from '../world/World.js';
import { getMap } from '../maps/index.js';
import { yawFromDir } from '../utils/math.js';

const LOOP = 46; // seconds per camera pass

export class MenuBackdrop {
  constructor(camera) {
    this.camera = camera;
    this.world = null;
    this.t = 0;
  }

  get active() {
    return !!this.world;
  }

  start() {
    if (this.world) return;
    this.world = new World(getMap('cabin'));
    this.world.mapFx.setPower(true);
    this.world.powered = true;
    this.t = 6;
  }

  stop() {
    if (!this.world) return;
    this.world.dispose(this.camera);
    this.world = null;
  }

  update(dt, time) {
    if (!this.world) return;
    this.t += dt;
    const phase = this.t % LOOP;
    const u = phase / LOOP;

    // Creep up the road toward the cabin, passing beside the van
    const x = 3.6 + Math.sin(this.t * 0.11) * 0.4;
    const z = 40 - u * 26;
    const cam = this.camera;
    cam.position.set(x, this.world.heightAt(x, z) + 1.65 + Math.sin(this.t * 0.9) * 0.025, z);
    cam.lookAt(-1 + Math.sin(this.t * 0.07) * 2, 1.7, 0);

    // The figure in the treeline
    const ex = -8.5, ez = 18 - (phase > 30 ? 6 : 0);
    const showing = (phase > 13 && phase < 19) || (phase > 31 && phase < 33.5);
    this.world.entity.setTarget({
      p: [ex, ez],
      r: yawFromDir(x - ex, z - ez),
      s: showing ? 'search' : 'dormant',
    });

    this.world.update(dt, time, null, cam, false);
  }
}
