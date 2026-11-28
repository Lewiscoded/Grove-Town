// =============================================================
// Avatar.js — how OTHER players look to you.
// Low-poly worker in a coloured uniform with a flashlight.
// Positions arrive ~15 times a second; we smooth between them.
// =============================================================

import * as THREE from 'three';
import { lambert } from '../render/materials.js';
import { box } from '../maps/common/props.js';
import { lerpAngle, smooth } from '../utils/math.js';
import { CONFIG } from '../config.js';

export class Avatar {
  constructor(color, name) {
    this.name = name;
    const uniform = lambert(new THREE.Color(color));
    const dark = lambert(0x222222);
    const skin = lambert(0xc49a7a);

    const g = new THREE.Group();
    this.legL = box(0.18, 0.8, 0.2, dark); this.legL.position.set(-0.12, 0.4, 0);
    this.legR = box(0.18, 0.8, 0.2, dark); this.legR.position.set(0.12, 0.4, 0);
    const body = box(0.55, 0.7, 0.3, uniform); body.position.y = 1.15;
    const armL = box(0.14, 0.6, 0.14, uniform); armL.position.set(-0.36, 1.15, 0);
    const armR = box(0.14, 0.6, 0.14, uniform); armR.position.set(0.36, 1.15, -0.1);
    armR.rotation.x = -0.9; // holding the flashlight forward

    this.head = new THREE.Group();
    this.head.position.y = 1.6;
    const face = box(0.3, 0.32, 0.3, skin);
    const cap = box(0.34, 0.1, 0.38, uniform); cap.position.set(0, 0.18, -0.03);
    this.head.add(face, cap);

    this.light = new THREE.SpotLight(0xfff1d6, CONFIG.render.flashlightIntensity, 28, 0.42, 0.55, 2);
    this.light.position.set(0, 0, -0.2);
    this.light.target.position.set(0, 0, -5);
    this.head.add(this.light, this.light.target);

    g.add(this.legL, this.legR, body, armL, armR, this.head);
    this.group = g;

    this.target = { x: 0, z: 0, yaw: 0, pitch: 0 };
    this.state = null;
    this.walk = 0;
    this.initialised = false;
  }

  setTarget(s) {
    this.state = s;
    this.target = { x: s.p[0], z: s.p[2], yaw: s.y, pitch: s.pt };
    if (!this.initialised) {
      this.group.position.set(s.p[0], 0, s.p[2]);
      this.initialised = true;
    }
  }

  // forceHidden: true when you are spectating this player (camera is inside their head)
  update(dt, forceHidden = false) {
    const s = this.state;
    if (!s) return;
    this.group.visible = !!s.a && !s.o && !s.h && !forceHidden;
    // Dim instead of hide (hiding lights forces shader recompiles)
    this.light.intensity = s.f && s.a && !s.o && !s.h ? CONFIG.render.flashlightIntensity : 0;

    const k = smooth(12, dt);
    const g = this.group;
    g.position.x += (this.target.x - g.position.x) * k;
    g.position.z += (this.target.z - g.position.z) * k;
    g.rotation.y = lerpAngle(g.rotation.y, this.target.yaw, k);
    this.head.rotation.x = this.target.pitch;

    this.walk += s.m ? dt * 9 : 0;
    const swing = s.m ? Math.sin(this.walk) * 0.5 : 0;
    this.legL.rotation.x = swing;
    this.legR.rotation.x = -swing;
  }

  // World position of the right hand (where carried items go).
  getHandPosition(out) {
    out.set(0.36, 1.0, -0.4);
    return this.group.localToWorld(out);
  }

  dispose() {
    this.group.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose?.();
    });
  }
}
