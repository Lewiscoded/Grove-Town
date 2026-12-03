// =============================================================
// Avatar.js — how OTHER players look to you.
// Night-crew worker: coveralls in their colour, hi-vis vest,
// hard hat, backpack, flashlight with a visible beam, and a
// floating name tag. Positions arrive ~15 times a second and
// are smoothed between updates.
// =============================================================

import * as THREE from 'three';
import { lambert, glow, mat, beamMaterial } from '../render/materials.js';
import { box, cyl } from '../maps/common/props.js';
import { nameTagTexture } from '../render/textures.js';
import { lerpAngle, smooth } from '../utils/math.js';
import { CONFIG } from '../config.js';

export class Avatar {
  constructor(color, name, heightAt = () => 0) {
    this.name = name;
    this.heightAt = heightAt;
    const suit = lambert(new THREE.Color(color).multiplyScalar(0.8));
    const hat = lambert(new THREE.Color(color));
    const vest = lambert(0xc8d040);
    const reflect = glow(0xd8dcc8);
    const boots = lambert(0x1a1612);
    const skin = lambert(0xb08870);

    const g = new THREE.Group();

    // Legs pivot at the hip so they can swing
    const makeLeg = (x) => {
      const hip = new THREE.Group();
      hip.position.set(x, 0.9, 0);
      const leg = box(0.19, 0.78, 0.2, suit);
      leg.position.y = -0.42;
      const boot = box(0.21, 0.14, 0.3, boots);
      boot.position.set(0, -0.84, -0.04);
      hip.add(leg, boot);
      return hip;
    };
    this.legL = makeLeg(-0.12);
    this.legR = makeLeg(0.12);

    const torso = box(0.54, 0.66, 0.3, suit);
    torso.position.y = 1.23;
    const vestMesh = box(0.57, 0.5, 0.32, vest);
    vestMesh.position.y = 1.27;
    const stripes = [1.12, 1.32].map((y) => {
      const s = box(0.58, 0.05, 0.33, reflect);
      s.position.y = y;
      return s;
    });
    const pack = box(0.4, 0.45, 0.2, mat('fabric'));
    pack.position.set(0, 1.25, 0.25);

    // Arms pivot at the shoulder
    const makeArm = (x) => {
      const sh = new THREE.Group();
      sh.position.set(x, 1.5, 0);
      const arm = box(0.14, 0.6, 0.14, suit);
      arm.position.y = -0.3;
      const glove = box(0.12, 0.12, 0.12, boots);
      glove.position.y = -0.62;
      sh.add(arm, glove);
      return sh;
    };
    this.armL = makeArm(-0.35);
    this.armR = makeArm(0.35);
    this.armR.rotation.x = -1.1; // holding the flashlight out

    // Head + hard hat (pitches with where they look)
    this.head = new THREE.Group();
    this.head.position.y = 1.68;
    const face = box(0.28, 0.3, 0.28, skin);
    face.position.y = 0.05;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.19, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), hat);
    dome.position.y = 0.18;
    const brim = box(0.42, 0.03, 0.44, hat);
    brim.position.set(0, 0.18, -0.04);
    this.head.add(face, dome, brim);

    // Flashlight in the right hand, aimed where they look
    this.aim = new THREE.Group();
    this.aim.position.set(0.3, 1.38, -0.25);
    const torch = cyl(0.03, 0.03, 0.22, mat('darkMetal'), 6);
    torch.rotation.x = Math.PI / 2;
    this.lens = glow(0x302a20);
    const lens = cyl(0.04, 0.04, 0.02, this.lens, 6);
    lens.rotation.x = Math.PI / 2;
    lens.position.z = -0.12;
    this.light = new THREE.SpotLight(0xfff1d6, 0, 28, 0.42, 0.55, 2);
    this.light.position.z = -0.15;
    this.light.target.position.set(0, 0, -5);
    this.beam = new THREE.Mesh(new THREE.ConeGeometry(2.4, 7.5, 12, 1, true), beamMaterial(0xfff1d6, 0.22, 7.5));
    this.beam.rotation.x = Math.PI / 2;
    this.beam.position.z = -0.15 - 3.75;
    this.beam.userData.noCast = this.beam.userData.noReceive = true;
    this.aim.add(torch, lens, this.light, this.light.target, this.beam);

    // Name tag
    this.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: nameTagTexture(name, color), depthWrite: false, transparent: true }));
    this.tag.scale.set(0.9, 0.22, 1);
    this.tag.position.y = 2.25;

    g.add(this.legL, this.legR, torso, vestMesh, ...stripes, pack, this.armL, this.armR, this.head, this.aim, this.tag);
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
      this.group.position.set(s.p[0], this.heightAt(s.p[0], s.p[2]), s.p[2]);
      this.initialised = true;
    }
  }

  // forceHidden: you're spectating them (camera is in their head)
  update(dt, forceHidden = false, camera = null) {
    const s = this.state;
    if (!s) return;
    const present = !!s.a && !s.o && !s.h;
    this.group.visible = present && !forceHidden;
    const lit = !!s.f && present;
    this.light.intensity = lit ? CONFIG.render.flashlightIntensity : 0; // dim, don't hide (no shader recompiles)
    this.beam.visible = lit && !forceHidden;
    this.lens.color.set(lit ? 0xfff6dc : 0x302a20);

    const k = smooth(12, dt);
    const g = this.group;
    g.position.x += (this.target.x - g.position.x) * k;
    g.position.z += (this.target.z - g.position.z) * k;
    g.position.y = this.heightAt(g.position.x, g.position.z);
    g.rotation.y = lerpAngle(g.rotation.y, this.target.yaw, k);
    this.head.rotation.x = this.target.pitch * 0.8;
    this.aim.rotation.x = this.target.pitch;

    // Downed: lying on their back (dragged or pinned)
    const down = !!s.dn;
    g.rotation.x = down ? -Math.PI / 2 : 0;
    if (down) g.position.y += 0.25;
    this.armR.rotation.x = down ? -2.8 : -1.1; // arm stretched back over their head

    this.walk += s.m ? dt * 9 : 0;
    const swing = s.m ? Math.sin(this.walk) * 0.55 : 0;
    this.legL.rotation.x = swing;
    this.legR.rotation.x = -swing;
    this.armL.rotation.x = -swing * 0.6;

    // Name tag only when fairly close
    if (camera) this.tag.visible = g.position.distanceTo(camera.position) < 14;
  }

  // World position of the left hand (where carried items go).
  getHandPosition(out) {
    out.set(-0.35, 0.95, -0.2);
    return this.group.localToWorld(out);
  }

  // Shared library materials (mat()) are left alone.
  dispose(isShared = () => false) {
    this.group.traverse((o) => {
      o.geometry?.dispose();
      if (o.material && !isShared(o.material)) o.material.dispose?.();
    });
    this.tag.material.map.dispose();
  }
}
