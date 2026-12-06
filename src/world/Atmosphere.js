// =============================================================
// Atmosphere.js — sky dome, stars, moon, falling snow, and dust
// in your torch beam. Everything follows the camera.
// TimeOfDay.js sets the colours (setSky / setNight).
// =============================================================

import * as THREE from 'three';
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
  uniform vec3 uBand;      // a faint pale band low in the north (the ice, far away)
  uniform float uBandAmt;
  uniform vec3 uCloud;
  uniform float uCloudAmt;
  uniform float uTime;
  varying vec3 vDir;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }
  void main() {
    float h = clamp(vDir.y, 0.0, 1.0);
    vec3 col = mix(uHorizon, uZenith, pow(h, 0.55));
    // Slow, heavy snow clouds projected on a flat ceiling
    if (vDir.y > 0.0) {
      vec2 cp = vDir.xz / (vDir.y + 0.15) * 4.5 + vec2(uTime * 0.03, uTime * 0.01);
      float c = smoothstep(0.42, 0.78, fbm(cp)) * (0.7 + 0.3 * fbm(cp * 3.1 + 7.0));
      float fade = smoothstep(0.0, 0.25, vDir.y);
      col = mix(col, uCloud, c * uCloudAmt * fade);
    }
    float north = smoothstep(0.2, 1.0, -vDir.z);
    float band = exp(-pow((vDir.y - 0.04) * 30.0, 2.0)) * north;
    col += uBand * band * uBandAmt;
    gl_FragColor = vec4(col, 1.0);
  }
`;

const SNOW = 900;
const SNOW_BOX = 26;

export class Atmosphere {
  constructor(scene, { moonDir = new THREE.Vector3(0.45, 0.5, -0.7) } = {}) {
    this.scene = scene;
    this.rng = createRng(2024);

    // ---- sky dome ----
    this.skyUniforms = {
      uHorizon: { value: new THREE.Color(0xa8adb3) },
      uZenith: { value: new THREE.Color(0x6a7078) },
      uBand: { value: new THREE.Color(0x9ab4c8) },
      uBandAmt: { value: 0 },
      uCloud: { value: new THREE.Color(0x8a9098) },
      uCloudAmt: { value: 0.6 },
      uTime: { value: 0 },
    };
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(150, 16, 10),
      new THREE.ShaderMaterial({ uniforms: this.skyUniforms, vertexShader: SKY_VERTEX, fragmentShader: SKY_FRAGMENT, side: THREE.BackSide, depthWrite: false, fog: false })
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
    this.starMat = new THREE.PointsMaterial({ color: 0x9aa4b8, size: 1.5, sizeAttenuation: false, fog: false, depthWrite: false, transparent: true, opacity: 0 });
    this.stars = new THREE.Points(starGeo, this.starMat);
    scene.add(this.stars);

    // ---- moon ----
    this.moonDir = moonDir.clone().normalize();
    this.moonMat = new THREE.SpriteMaterial({ map: moonTexture(), fog: false, depthWrite: false, transparent: true, opacity: 0 });
    this.moon = new THREE.Sprite(this.moonMat);
    this.moon.scale.setScalar(12);
    scene.add(this.moon);

    const dot = softDotTexture();

    // ---- snow: a box of flakes that wraps around the camera ----
    this.snowPos = new Float32Array(SNOW * 3);
    this.flakes = [];
    for (let i = 0; i < SNOW; i++) {
      this.flakes.push({ x: (this.rng() - 0.5) * SNOW_BOX, y: this.rng() * 14, z: (this.rng() - 0.5) * SNOW_BOX, ph: this.rng() * 6.28, sp: 0.6 + this.rng() * 0.6 });
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(this.snowPos, 3));
    this.snowMat = new THREE.PointsMaterial({ map: dot, color: 0xffffff, size: 0.06, sizeAttenuation: true, transparent: true, opacity: 0.9, depthWrite: false, fog: true });
    this.snow = new THREE.Points(snowGeo, this.snowMat);
    this.snow.frustumCulled = false;
    scene.add(this.snow);
    this.snowAmount = 1;

    // ---- torch dust (only drawn while your light is on) ----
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

  setSky(horizon, zenith, { stars = 0, moon = 0, band = 0, snowColor = 0xffffff, cloud = 0x8a9098, cloudAmt = 0.6 } = {}) {
    this.skyUniforms.uCloud.value.set(cloud);
    this.skyUniforms.uCloudAmt.value = cloudAmt;
    this.skyUniforms.uHorizon.value.set(horizon);
    this.skyUniforms.uZenith.value.set(zenith);
    this.skyUniforms.uBandAmt.value = band;
    this.starMat.opacity = stars;
    this.moonMat.opacity = moon;
    this.snowMat.color.set(snowColor);
  }

  update(dt, time, camera, flashlightOn) {
    const cp = camera.position;
    this.skyUniforms.uTime.value = time;
    this.sky.position.copy(cp);
    this.stars.position.copy(cp);
    this.moon.position.copy(cp).addScaledVector(this.moonDir, 120);

    // Snow drifts down and sideways; flakes wrap around the camera
    const half = SNOW_BOX / 2;
    const wind = Math.sin(time * 0.1) * 0.6 + 0.4;
    for (let i = 0; i < SNOW; i++) {
      const f = this.flakes[i];
      f.ph += dt * f.sp;
      f.y -= dt * f.sp * 1.1;
      f.x += dt * (wind + Math.sin(f.ph) * 0.3);
      f.z += dt * Math.cos(f.ph * 0.7) * 0.3;
      if (f.y < 0) f.y += 14;
      let rx = f.x - cp.x, rz = f.z - cp.z;
      if (rx > half) f.x -= SNOW_BOX; else if (rx < -half) f.x += SNOW_BOX;
      if (rz > half) f.z -= SNOW_BOX; else if (rz < -half) f.z += SNOW_BOX;
      // never right in front of the lens (they'd be huge blurry blobs)
      if (Math.abs(f.x - cp.x) < 0.9 && Math.abs(f.z - cp.z) < 0.9 && Math.abs(f.y - 4) < 1.2) f.x += 1.8;
      this.snowPos[i * 3] = f.x;
      this.snowPos[i * 3 + 1] = cp.y - 4 + f.y;
      this.snowPos[i * 3 + 2] = f.z;
    }
    this.snow.geometry.attributes.position.needsUpdate = true;
    this.snow.visible = this.snowAmount > 0;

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
