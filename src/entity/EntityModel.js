// =============================================================
// EntityModel.js — what the entity LOOKS like (every machine).
// Pure visuals: it follows positions sent by the host.
//
// A gaunt, hunched figure about 2.8m tall: backward-bending legs,
// arms that reach past its knees, long fingers, a long tilted
// neck, a narrow head with a gaping jaw and pinprick eyes that
// glow through the fog. Rags hang off it.
//
// It animates in "stop-motion" (poses update ~12 times a second
// instead of smoothly) which reads as wrong, on purpose.
// =============================================================

import * as THREE from 'three';
import { lambert, glow } from '../render/materials.js';
import { box } from '../maps/common/props.js';
import { lerpAngle, smooth } from '../utils/math.js';

function limb(len, thick, material) {
  const pivot = new THREE.Group();
  const seg = box(thick, len, thick, material);
  seg.position.y = -len / 2;
  pivot.add(seg);
  const end = new THREE.Group(); // next joint
  end.position.y = -len;
  pivot.add(end);
  return { pivot, end };
}

export class EntityModel {
  constructor() {
    const skin = lambert(0x2e2420); // dark, but still catches your flashlight
    const bone = lambert(0x4a3e34);
    const rag = lambert(0x1c1a16, { side: THREE.DoubleSide });
    const g = new THREE.Group();

    // ---- hips + legs (knees bend backwards) ----
    this.hips = new THREE.Group();
    this.hips.position.y = 1.45;
    g.add(this.hips);
    const makeLeg = (x) => {
      const thigh = limb(0.8, 0.13, skin);
      thigh.pivot.position.x = x;
      const shin = limb(0.85, 0.1, skin);
      thigh.end.add(shin.pivot);
      const foot = box(0.12, 0.06, 0.32, bone);
      foot.position.set(0, -0.03, -0.1);
      shin.end.add(foot);
      this.hips.add(thigh.pivot);
      return { thigh: thigh.pivot, shin: shin.pivot };
    };
    this.legL = makeLeg(-0.15);
    this.legR = makeLeg(0.15);

    // ---- spine (hunched) + ribcage ----
    this.spine = new THREE.Group();
    this.spine.position.y = 0.05;
    this.hips.add(this.spine);
    const torso = box(0.34, 0.95, 0.22, skin);
    torso.position.y = 0.48;
    this.spine.add(torso);
    for (let i = 0; i < 5; i++) {
      const rib = box(0.4 - i * 0.02, 0.035, 0.26, bone);
      rib.position.set(0, 0.45 + i * 0.1, -0.01);
      this.spine.add(rib);
    }
    const shoulders = box(0.62, 0.1, 0.18, skin);
    shoulders.position.y = 0.95;
    this.spine.add(shoulders);

    // ---- arms (shoulder -> elbow -> long fingers) ----
    const makeArm = (side) => {
      const upper = limb(0.75, 0.09, skin);
      upper.pivot.position.set(side * 0.33, 0.93, 0);
      const fore = limb(0.8, 0.075, skin);
      upper.end.add(fore.pivot);
      const hand = new THREE.Group();
      fore.end.add(hand);
      for (let f = 0; f < 4; f++) {
        const finger = box(0.025, 0.32, 0.025, bone);
        finger.position.set((f - 1.5) * 0.035, -0.16, 0);
        finger.rotation.x = 0.15 + f * 0.05;
        hand.add(finger);
      }
      this.spine.add(upper.pivot);
      return { upper: upper.pivot, fore: fore.pivot };
    };
    this.armL = makeArm(-1);
    this.armR = makeArm(1);

    // ---- neck + head ----
    this.neck = new THREE.Group();
    this.neck.position.y = 0.98;
    this.spine.add(this.neck);
    const neckSeg = box(0.08, 0.38, 0.08, skin);
    neckSeg.position.y = 0.19;
    this.neck.add(neckSeg);
    this.head = new THREE.Group();
    this.head.position.y = 0.38;
    this.neck.add(this.head);
    const skull = box(0.24, 0.42, 0.26, skin);
    skull.position.set(0, 0.18, -0.02);
    this.jaw = box(0.18, 0.2, 0.2, bone);
    this.jaw.position.set(0, -0.06, -0.06);
    const mouth = box(0.14, 0.12, 0.02, glow(0x050000));
    mouth.position.set(0, 0.02, -0.15);
    const eyeMat = glow(0xfff2e0, { fog: false });
    const eyeL = box(0.03, 0.03, 0.02, eyeMat);
    eyeL.position.set(-0.06, 0.26, -0.15);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.06;
    this.head.add(skull, this.jaw, mouth, eyeL, eyeR);

    // Faint red glow around its face
    this.glowLight = new THREE.PointLight(0xff3020, 0, 3.5, 2);
    this.glowLight.position.set(0, 0.2, -0.3);
    this.head.add(this.glowLight);

    // ---- rags ----
    this.rags = [];
    for (let i = 0; i < 6; i++) {
      const r = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.5 + (i % 3) * 0.2), rag);
      r.position.set(-0.2 + (i % 3) * 0.2, 0.15, i < 3 ? -0.12 : 0.12);
      r.geometry.translate(0, -0.25, 0);
      this.spine.add(r);
      this.rags.push(r);
    }

    this.group = g;
    g.visible = false;
    this.eyeHeight = 2.9;     // eyes in the normal hunched pose
    this.chaseEyes = { up: 2.5, forward: 1.28 }; // eyes in the 'chase' pose (used by the jump scare)

    this.target = { x: 0, z: 0, yaw: 0, state: 'dormant' };
    this.speed = 0;
    this.time = 0;
    this.poseTimer = 0;
    this.override = false; // true during jump scares
    this.heightAt = () => 0;
  }

  setTarget(e) {
    if (!e) return;
    const first = this.target.state === 'dormant' && e.s !== 'dormant';
    this.target = { x: e.p[0], z: e.p[1], yaw: e.r, state: e.s };
    if (first) this.group.position.set(e.p[0], this.heightAt(e.p[0], e.p[1]), e.p[1]); // snap on wake
  }

  update(dt) {
    if (this.override) return;
    const g = this.group;
    const t = this.target;
    g.visible = t.state !== 'dormant';
    this.glowLight.intensity = g.visible ? 0.9 : 0;
    if (!g.visible) return;

    const px = g.position.x, pz = g.position.z;
    const k = smooth(10, dt);
    g.position.x += (t.x - g.position.x) * k;
    g.position.z += (t.z - g.position.z) * k;
    g.position.y = this.heightAt(g.position.x, g.position.z);
    g.rotation.y = lerpAngle(g.rotation.y, t.yaw, k);
    const moved = Math.hypot(g.position.x - px, g.position.z - pz);
    this.speed = this.speed * 0.8 + (dt > 0 ? moved / dt : 0) * 0.2;

    // Stop-motion: only change pose ~12 times a second
    this.time += dt;
    this.poseTimer -= dt;
    if (this.poseTimer > 0) return;
    this.poseTimer = t.state === 'chase' ? 1 / 16 : 1 / 11;
    this.pose(t.state);
  }

  // Rotation guide (model faces -Z):
  //   limb hanging down: +x rotation swings it FORWARD
  //   spine/neck pointing up: -x rotation leans it FORWARD
  pose(state) {
    const sp = Math.min(1.4, this.speed / 3);
    const cyc = this.time * (2.2 + sp * 2.5);
    const swing = Math.sin(cyc) * (0.25 + sp * 0.45);
    const rnd = () => (Math.random() - 0.5);

    // Legs bend the wrong way: thigh angled back, shin forward
    this.legL.thigh.rotation.x = -0.35 + swing;
    this.legR.thigh.rotation.x = -0.35 - swing;
    this.legL.shin.rotation.x = 0.75 + Math.max(0, swing) * 0.6;
    this.legR.shin.rotation.x = 0.75 + Math.max(0, -swing) * 0.6;
    this.hips.position.y = 1.5 + Math.abs(Math.sin(cyc)) * 0.06 * (0.3 + sp);

    if (state === 'stunned') {
      // Recoils backward, arms thrown over its face, head thrashing
      this.spine.rotation.x = 0.3;
      this.armL.upper.rotation.set(2.7, 0, 0.4);
      this.armR.upper.rotation.set(2.7, 0, -0.4);
      this.armL.fore.rotation.x = this.armR.fore.rotation.x = 1.6;
      this.head.rotation.set(0.3 + rnd() * 0.6, rnd() * 0.8, rnd() * 0.8);
      this.jaw.rotation.x = 0.7;
      return;
    }

    const chasing = state === 'chase';
    const searching = state === 'search' || state === 'investigate';
    this.spine.rotation.x = chasing ? -0.75 : -0.42 + Math.sin(this.time * 0.8) * 0.03;

    if (chasing) {
      // Arms reaching out for you
      this.armL.upper.rotation.set(1.5 + swing * 0.4, 0, 0.15);
      this.armR.upper.rotation.set(1.5 - swing * 0.4, 0, -0.15);
      this.armL.fore.rotation.x = this.armR.fore.rotation.x = 0.3;
      this.jaw.rotation.x = 0.5 + rnd() * 0.3;
    } else {
      // Arms hanging loose, swaying
      this.armL.upper.rotation.set(0.2 + swing * 0.5, 0, 0.12);
      this.armR.upper.rotation.set(0.2 - swing * 0.5, 0, -0.12);
      this.armL.fore.rotation.x = this.armR.fore.rotation.x = 0.25;
      this.jaw.rotation.x = 0.15 + Math.max(0, Math.sin(this.time * 0.6)) * 0.3;
    }

    // Neck juts forward; head tilts back up to look at you, twitching
    this.neck.rotation.x = chasing ? -0.7 : -0.45;
    const twitch = Math.random() < (searching ? 0.25 : 0.08) ? rnd() * 1.2 : 0;
    this.head.rotation.set(chasing ? 1.1 : 0.7, (searching ? Math.sin(this.time * 1.7) * 0.6 : 0) + twitch * 0.4, Math.sin(this.time * 0.5) * 0.35 + twitch);

    for (const [i, r] of this.rags.entries()) r.rotation.x = Math.sin(this.time * 3 + i) * 0.2 * (0.3 + sp) + (i < 3 ? 0.2 : -0.2);
  }
}
