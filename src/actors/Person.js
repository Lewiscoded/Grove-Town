// =============================================================
// Person.js — a low-poly townsperson. Used for Mum, the Youth
// Officer, neighbours and (with a torch + cap) the night patrol.
// Faces are left blank on purpose.
// =============================================================

import * as THREE from 'three';
import { lambert, glow, mat, beamMaterial } from '../render/materials.js';
import { box, cyl } from '../town/props.js';

export function buildPerson({ coat = 0x3a4048, trousers = 0x22262a, skin = 0xb89a84, hair = 0x2a2018, height = 1, cap = null, torch = false, scarf = null } = {}) {
  const g = new THREE.Group();
  const coatM = lambert(coat), trouserM = lambert(trousers), skinM = lambert(skin), boots = lambert(0x141210);

  const legs = [];
  for (const x of [-0.11, 0.11]) {
    const hip = new THREE.Group();
    hip.position.set(x, 0.88, 0);
    const leg = box(0.18, 0.78, 0.2, trouserM);
    leg.position.y = -0.42;
    const boot = box(0.2, 0.13, 0.3, boots);
    boot.position.set(0, -0.83, -0.04);
    hip.add(leg, boot);
    legs.push(hip);
    g.add(hip);
  }
  const torso = box(0.5, 0.72, 0.3, coatM);
  torso.position.y = 1.24;
  const hem = box(0.54, 0.22, 0.32, coatM);
  hem.position.y = 0.86;
  g.add(torso, hem);
  if (scarf) { const s = box(0.4, 0.1, 0.32, lambert(scarf)); s.position.y = 1.58; g.add(s); }

  const arms = [];
  for (const x of [-0.33, 0.33]) {
    const sh = new THREE.Group();
    sh.position.set(x, 1.55, 0);
    const arm = box(0.14, 0.62, 0.15, coatM);
    arm.position.y = -0.3;
    const hand = box(0.11, 0.11, 0.11, skinM);
    hand.position.y = -0.64;
    sh.add(arm, hand);
    arms.push(sh);
    g.add(sh);
  }

  const head = new THREE.Group();
  head.position.y = 1.72;
  const face = box(0.26, 0.3, 0.26, skinM);
  face.position.y = 0.06;
  const hairM = box(0.28, 0.12, 0.28, lambert(hair));
  hairM.position.set(0, 0.2, 0.02);
  head.add(face, hairM);
  if (cap) {
    const capM = lambert(cap);
    const top = box(0.3, 0.12, 0.3, capM);
    top.position.y = 0.26;
    const brim = box(0.3, 0.03, 0.16, capM);
    brim.position.set(0, 0.21, -0.2);
    head.add(top, brim);
  }
  g.add(head);
  g.scale.setScalar(height);

  const person = { group: g, legs, arms, head, walk: 0, torch: null };

  if (torch) {
    const aim = new THREE.Group();
    aim.position.set(0.3, 1.32, -0.22);
    const body = cyl(0.035, 0.035, 0.24, mat('darkMetal'), 6);
    body.rotation.x = Math.PI / 2;
    const lens = glow(0xfff6dc);
    const lensM = cyl(0.045, 0.045, 0.02, lens, 6);
    lensM.rotation.x = Math.PI / 2;
    lensM.position.z = -0.13;
    const light = new THREE.SpotLight(0xfff1d6, 70, 22, 0.38, 0.5, 2);
    light.position.z = -0.15;
    light.target.position.set(0, -1.6, -6);
    const beam = new THREE.Mesh(new THREE.ConeGeometry(2.0, 8, 12, 1, true), beamMaterial(0xfff1d6, 0.2, 8));
    beam.rotation.x = Math.PI / 2 - 0.27;
    beam.position.set(0, -1.05, -3.9);
    beam.userData.noCast = beam.userData.noReceive = true;
    aim.add(body, lensM, light, light.target, beam);
    arms[1].rotation.x = -1.0;
    g.add(aim);
    person.torch = { aim, light, beam, lens };
  }

  person.animate = (dt, moving, speed = 1) => {
    person.walk += moving ? dt * 7 * speed : 0;
    const swing = moving ? Math.sin(person.walk) * 0.5 : 0;
    legs[0].rotation.x = swing;
    legs[1].rotation.x = -swing;
    arms[0].rotation.x = -swing * 0.7;
    if (!person.torch) arms[1].rotation.x = swing * 0.7;
  };
  return person;
}
