// =============================================================
// Atmosphere.js — sky, moon, stars, fireflies,
// and dust floating in your flashlight beam.
// Everything follows the camera so it's always around you.
// Fireflies die out when the entity wakes (like the birds).
// =============================================================

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { softDotTexture, moonTexture } from '../render/textures.js';
import { createRng } from '../utils/rng.js';

const SKY_VERTEX = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const SKY_FRAGMENT = /* glsl */ `
  uniform vec3 uHorizon;
  uniform vec3 uZenith;
  varying vec3 vDir;
  void main() {
    float h = clamp(vDir.y, 0.0, 1.0);
    vec3 col = mix(uHorizon, uZenith, pow(h, 0.55));
    gl_FragColor = vec4(col, 1.0);
  }
`;

export class Atmosphere {
  constructor(scene, heightAt, { moonDir = new THREE.Vector3(-0.5, 0.55, -0.65) } = {}) {
    this.scene = scene;
    this.heightAt = heightAt;
    this.rng = createRng(2024);
    this.awake = false;       // entity awake -> fireflies fade out
    this.fireflyLevel = 1;
    const fog = new THREE.Color(CONFIG.render.fogColor);

    // ---- sky dome ----
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(150, 16, 10),
      new THREE.ShaderMaterial({
        uniforms: { uHorizon: { value: fog }, uZenith: { value: new THREE.Color(0x02030a) } },
        vertexShader: SKY_VERTEX,
        fragmentShader: SKY_FRAGMENT,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      })
    );
    this.sky.renderOrder = -10;
    this.sky.userData.noCast = this.sky.userData.noReceive = true;
    scene.add(this.sky);

    // ---- stars ----
    const starPos = [];
    for (let i = 0; i < 700; i++) {
      const a = this.rng() * Math.PI * 2, y = 0.12 + this.rng() * 0.88;
      const r = Math.sqrt(1 - y * y);
      starPos.push(Math.cos(a) * r * 140, y * 140, Math.sin(a) * r * 140);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
    this.stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0x9aa4b8, size: 1.5, sizeAttenuation: false, fog: false, depthWrite: false }));
    scene.add(this.stars);

    // ---- moon ----
    this.moonDir = moonDir.clone().normalize();
    this.moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonTexture(), fog: false, depthWrite: false, transparent: true }));
    this.moon.scale.setScalar(26);
    scene.add(this.moon);

    const dot = softDotTexture();

    // ---- fireflies ----
    this.flyCount = 60;
    this.flyPos = new Float32Array(this.flyCount * 3);
    this.flyCol = new Float32Array(this.flyCount * 3);
    this.flies = [];
    for (let i = 0; i < this.flyCount; i++) this.flies.push({ x: 0, y: 0, z: 0, ph: this.rng() * 10, sp: 0.5 + this.rng(), placed: false });
    const flyGeo = new THREE.BufferGeometry();
    flyGeo.setAttribute('position', new THREE.BufferAttribute(this.flyPos, 3));
    flyGeo.setAttribute('color', new THREE.BufferAttribute(this.flyCol, 3));
    this.fireflies = new THREE.Points(flyGeo, new THREE.PointsMaterial({
      map: dot, size: 0.08, sizeAttenuation: true, vertexColors: true, transparent: true,
      depthWrite: false, blending: THREE.AdditiveBlending, fog: true,
    }));
    this.fireflies.frustumCulled = false;
    scene.add(this.fireflies);

    // ---- flashlight dust (only drawn while your light is on) ----
    this.dustCount = 50;
    this.dustPos = new Float32Array(this.dustCount * 3);
    this.dust = [];
    for (let i = 0; i < this.dustCount; i++) this.dust.push({ x: this.rng() - 0.5, y: this.rng() - 0.5, z: this.rng(), ph: this.rng() * 6.28 });
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(this.dustPos, 3));
    this.dustPoints = new THREE.Points(dustGeo, new THREE.PointsMaterial({
      map: dot, color: 0xd8cfb8, size: 0.008, sizeAttenuation: true, transparent: true, opacity: 0.35,
      depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.dustPoints.frustumCulled = false;
    this.dustPoints.visible = false;
    scene.add(this.dustPoints);

    this._v = new THREE.Vector3();
    this._q = new THREE.Quaternion();
  }

  setAwake(awake) {
    this.awake = awake;
  }

  update(dt, time, camera, flashlightOn) {
    const cp = camera.position;
    this.sky.position.copy(cp);
    this.stars.position.copy(cp);
    this.moon.position.copy(cp).addScaledVector(this.moonDir, 120);

    // Fireflies
    this.fireflyLevel += ((this.awake ? 0 : 1) - this.fireflyLevel) * Math.min(1, dt * 0.4);
    this.fireflies.visible = this.fireflyLevel > 0.02;
    if (this.fireflies.visible) {
      for (let i = 0; i < this.flyCount; i++) {
        const f = this.flies[i];
        if (!f.placed || (f.x - cp.x) ** 2 + (f.z - cp.z) ** 2 > 30 * 30) {
          const a = this.rng() * 6.28, r = 4 + this.rng() * 22;
          f.x = cp.x + Math.cos(a) * r;
          f.z = cp.z + Math.sin(a) * r;
          f.y = 0.4 + this.rng() * 1.8;
          f.placed = true;
        }
        f.ph += dt * f.sp;
        f.x += Math.sin(f.ph * 0.7) * dt * 0.3;
        f.z += Math.cos(f.ph * 0.5) * dt * 0.3;
        const glowAmt = Math.max(0, Math.sin(f.ph * 2.3)) ** 3 * this.fireflyLevel;
        this.flyPos[i * 3] = f.x;
        this.flyPos[i * 3 + 1] = this.heightAt(f.x, f.z) + f.y + Math.sin(f.ph) * 0.2;
        this.flyPos[i * 3 + 2] = f.z;
        this.flyCol[i * 3] = 0.8 * glowAmt;
        this.flyCol[i * 3 + 1] = 1.0 * glowAmt;
        this.flyCol[i * 3 + 2] = 0.35 * glowAmt;
      }
      this.fireflies.geometry.attributes.position.needsUpdate = true;
      this.fireflies.geometry.attributes.color.needsUpdate = true;
    }

    // Dust in the beam: a box in front of the camera
    this.dustPoints.visible = !!flashlightOn;
    if (flashlightOn) {
      camera.getWorldQuaternion(this._q);
      for (let i = 0; i < this.dustCount; i++) {
        const d = this.dust[i];
        d.ph += dt * 0.3;
        this._v.set(d.x * 2.2 + Math.sin(d.ph) * 0.05, d.y * 1.6 + Math.cos(d.ph * 0.7) * 0.05, -0.6 - d.z * 3.5);
        this._v.applyQuaternion(this._q).add(cp);
        this.dustPos[i * 3] = this._v.x;
        this.dustPos[i * 3 + 1] = this._v.y;
        this.dustPos[i * 3 + 2] = this._v.z;
      }
      this.dustPoints.geometry.attributes.position.needsUpdate = true;
    }
  }
}
