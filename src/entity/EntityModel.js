// =============================================================
// EntityModel.js — what the entity LOOKS like (every machine).
// Pure visuals: it follows positions sent by the host and
// animates itself. Tall, thin, long arms, pinprick eyes that
// glow through the fog.
// =============================================================

import * as THREE from 'three';
import { lambert, glow } from '../render/materials.js';
import { box } from '../maps/common/props.js';
import { lerpAngle, smooth } from '../utils/math.js';

export class EntityModel {
  constructor() {
    const skin = lambert(0x14110f);
    const g = new THREE.Group();

    const legL = box(0.14, 1.3, 0.14, skin); legL.position.set(-0.14, 0.65, 0);
    const legR = legL.clone(); legR.position.x = 0.14;
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.14, 1.0, 4), skin);
    torso.position.y = 1.8;
    torso.rotation.y = Math.PI / 4;

    // Arms pivot at the shoulder so they can swing
    const makeArm = (side) => {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.3, 2.25, 0);
      const arm = box(0.09, 1.6, 0.09, skin);
      arm.position.y = -0.8;
      const hand = box(0.12, 0.3, 0.05, skin);
      hand.position.y = -1.65;
      pivot.add(arm, hand);
      return pivot;
    };
    this.armL = makeArm(-1);
    this.armR = makeArm(1);

    this.head = new THREE.Group();
    this.head.position.y = 2.45;
    const skull = box(0.28, 0.46, 0.26, skin);
    skull.position.y = 0.2;
    const eyeMat = glow(0xfff2e0, { fog: false });
    const eyeL = box(0.035, 0.035, 0.02, eyeMat); eyeL.position.set(-0.07, 0.26, -0.135);
    const eyeR = eyeL.clone(); eyeR.position.x = 0.07;
    this.head.add(skull, eyeL, eyeR);

    g.add(legL, legR, torso, this.armL, this.armR, this.head);
    this.legL = legL;
    this.legR = legR;
    this.group = g;
    g.visible = false;

    this.target = { x: 0, z: 0, yaw: 0, state: 'dormant' };
    this.speed = 0;
    this.time = 0;
    this.override = false; // true during jump scares
  }

  setTarget(e) {
    if (!e) return;
    const first = this.target.state === 'dormant' && e.s !== 'dormant';
    this.target = { x: e.p[0], z: e.p[1], yaw: e.r, state: e.s };
    if (first) this.group.position.set(e.p[0], 0, e.p[1]); // snap on wake
  }

  update(dt) {
    if (this.override) return;
    const g = this.group;
    const t = this.target;
    g.visible = t.state !== 'dormant';
    if (!g.visible) return;

    const px = g.position.x, pz = g.position.z;
    const k = smooth(10, dt);
    g.position.x += (t.x - g.position.x) * k;
    g.position.z += (t.z - g.position.z) * k;
    g.rotation.y = lerpAngle(g.rotation.y, t.yaw, k);
    const moved = Math.hypot(g.position.x - px, g.position.z - pz);
    this.speed = dt > 0 ? moved / dt : 0;

    // Animation: lurching walk, arms dragging, twitchy head
    this.time += dt * (0.8 + this.speed * 0.9);
    const swing = Math.sin(this.time * 2.2) * Math.min(1, this.speed / 2);
    this.legL.rotation.x = swing * 0.5;
    this.legR.rotation.x = -swing * 0.5;
    this.armL.rotation.x = -swing * 0.3;
    this.armR.rotation.x = swing * 0.3;

    if (t.state === 'stunned') {
      this.head.rotation.z = Math.sin(this.time * 40) * 0.3;
      this.armL.rotation.x = this.armR.rotation.x = -1.4; // arms up over its face
    } else {
      this.head.rotation.z = Math.sin(this.time * 0.7) * 0.15 + (Math.random() < 0.01 ? 0.5 : 0);
    }
    g.position.y = Math.abs(Math.sin(this.time * 2.2)) * 0.06;
  }
}
