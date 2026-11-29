// =============================================================
// Viewmodel.js — your own hands in first person.
// Right hand: flashlight. Left hand: whatever you're carrying.
// Drawn in its own little scene AFTER the world (see Renderer),
// so your hands never clip into walls. Sways when you look
// around and bobs when you walk.
// =============================================================

import * as THREE from 'three';
import { lambert, glow, mat } from '../render/materials.js';
import { box, cyl } from '../maps/common/props.js';
import { lerp } from '../utils/math.js';

export class Viewmodel {
  constructor(uniformColor = '#d9a441') {
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.AmbientLight(0x3a4458, 1.2));
    this.spill = new THREE.PointLight(0xfff1d6, 0, 2.5, 2); // light from your own flashlight
    this.spill.position.set(0.2, 0, -0.6);

    this.rig = new THREE.Group(); // follows the camera
    this.scene.add(this.rig);
    this.rig.add(this.spill);

    // ---- right arm + flashlight ----
    const sleeve = lambert(new THREE.Color(uniformColor));
    const glove = lambert(0x2a2622);
    this.right = new THREE.Group();
    const arm = box(0.11, 0.11, 0.42, sleeve);
    arm.position.set(0, -0.02, 0.22);
    const hand = box(0.1, 0.1, 0.12, glove);
    hand.position.set(0, 0, -0.02);
    const body = cyl(0.028, 0.028, 0.24, mat('darkMetal'), 8);
    body.rotation.x = Math.PI / 2;
    body.position.set(0, 0.04, -0.08);
    const head = cyl(0.045, 0.032, 0.07, mat('darkMetal'), 8);
    head.rotation.x = Math.PI / 2;
    head.position.set(0, 0.04, -0.22);
    this.lens = glow(0x302a20);
    const lensMesh = cyl(0.04, 0.04, 0.01, this.lens, 8);
    lensMesh.rotation.x = Math.PI / 2;
    lensMesh.position.set(0, 0.04, -0.258);
    this.right.add(arm, hand, body, head, lensMesh);
    this.rightRest = new THREE.Vector3(0.24, -0.27, -0.42);
    this.right.position.copy(this.rightRest);
    this.right.rotation.set(0.05, 0.08, 0);
    this.rig.add(this.right);

    // ---- left arm (appears when carrying something) ----
    this.left = new THREE.Group();
    const larm = box(0.11, 0.11, 0.42, sleeve);
    larm.position.set(0, -0.02, 0.22);
    const lhand = box(0.1, 0.1, 0.12, glove);
    this.left.add(larm, lhand);
    this.holdSlot = new THREE.Group(); // carried item goes here
    this.holdSlot.position.set(0.02, -0.02, -0.16);
    this.left.add(this.holdSlot);
    this.leftRest = new THREE.Vector3(-0.26, -0.3, -0.45);
    this.left.position.copy(this.leftRest).add(new THREE.Vector3(0, -0.5, 0));
    this.left.rotation.set(0.1, -0.15, 0);
    this.rig.add(this.left);

    this.sway = { x: 0, y: 0 };
    this.bob = 0;
    this.carrying = false;
    this.leftDrop = 1; // 0 = raised, 1 = lowered out of view
  }

  // Put an item mesh in your left hand (or null to empty it).
  hold(mesh) {
    while (this.holdSlot.children.length) this.holdSlot.remove(this.holdSlot.children[0]);
    if (mesh) {
      mesh.scale.setScalar(0.5); // first-person items are drawn smaller
      this.holdSlot.add(mesh);
    }
    this.carrying = !!mesh;
  }

  update(dt, camera, { look, moving, sprinting, bobTime, flashOn, visible }) {
    this.rig.visible = visible;
    this.rig.position.copy(camera.position);
    this.rig.quaternion.copy(camera.quaternion);
    if (!visible) return;

    // Sway lags behind your mouse movement
    const k = Math.min(1, dt * 8);
    this.sway.x = lerp(this.sway.x, Math.max(-0.06, Math.min(0.06, -look.dx * 0.0009)), k);
    this.sway.y = lerp(this.sway.y, Math.max(-0.06, Math.min(0.06, look.dy * 0.0009)), k);

    const bobAmt = moving ? (sprinting ? 0.025 : 0.012) : 0.003;
    const bx = Math.cos(bobTime * 0.5) * bobAmt;
    const by = Math.abs(Math.sin(bobTime * 0.5)) * bobAmt;
    const sprintDrop = sprinting ? 0.06 : 0;

    this.right.position.set(this.rightRest.x + this.sway.x + bx, this.rightRest.y + this.sway.y - by - sprintDrop, this.rightRest.z);
    this.right.rotation.x = 0.05 + (sprinting ? 0.35 : 0);

    this.leftDrop = lerp(this.leftDrop, this.carrying ? 0 : 1, Math.min(1, dt * 6));
    this.left.position.set(this.leftRest.x + this.sway.x - bx, this.leftRest.y + this.sway.y - by - this.leftDrop * 0.5 - sprintDrop, this.leftRest.z);
    this.left.visible = this.leftDrop < 0.95;

    this.lens.color.set(flashOn ? 0xfff6dc : 0x302a20);
    this.spill.intensity = flashOn ? 1.2 : 0;
  }
}
