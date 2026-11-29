// =============================================================
// Renderer.js — the PSX + VHS look.
//
// Each frame:
//   1. The world is drawn into a small low-res texture.
//   2. Your hands/flashlight (the "viewmodel") are drawn on top,
//      after clearing depth, so they never poke into walls.
//   3. A post shader stretches it to the screen and adds:
//      colour banding + dither, colour grade, lens curve,
//      chromatic aberration, scanlines, grain, vignette, and
//      FEAR effects (VHS tracking glitches + static) when the
//      entity is close.
// =============================================================

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { Settings } from '../core/Settings.js';

const POST_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const POST_FRAGMENT = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2 uResolution;   // low-res size
  uniform float uLevels;
  uniform float uTime;
  uniform float uFlash;       // red flash for scares (0..1)
  uniform float uFear;        // 0..1, how close/visible the entity is
  uniform float uBrightness;
  uniform float uFilm;        // 1 = VHS effects on
  uniform float uExposure;
  varying vec2 vUv;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

  // Filmic curve: keeps bright flashlight hot-spots from blowing out
  vec3 aces(vec3 x) {
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
  }

  float bayer(vec2 p) {
    int x = int(mod(p.x, 4.0));
    int y = int(mod(p.y, 4.0));
    float m[16] = float[16](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.);
    return m[x + y * 4] / 16.0 - 0.5;
  }

  void main() {
    vec2 uv = vUv;

    // Slight CRT lens curve
    if (uFilm > 0.5) {
      vec2 c = uv - 0.5;
      uv = 0.5 + c * (1.0 + 0.08 * dot(c, c));
    }

    // VHS tracking: rows shift sideways, a band rolls up the screen
    float row = floor(uv.y * uResolution.y);
    float jitter = (hash(vec2(row, floor(uTime * 24.0))) - 0.5) * 0.003 * uFear;
    float band = smoothstep(0.0, 0.02, 0.02 - abs(fract(uv.y * 0.7 - uTime * 0.23) - 0.5)) * uFear;
    uv.x += jitter + band * 0.012 + (hash(vec2(floor(uTime * 3.0), 1.0)) > 0.97 ? 0.004 * uFilm : 0.0);

    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }

    // Chromatic aberration
    float ca = (0.0012 + uFear * 0.0035) * uFilm;
    vec3 col;
    col.r = texture(tDiffuse, uv + vec2(ca, 0.0)).r;
    col.g = texture(tDiffuse, uv).g;
    col.b = texture(tDiffuse, uv - vec2(ca, 0.0)).b;
    col = aces(col * uExposure);
    col = linearToOutputTexel(vec4(col, 1.0)).rgb;

    // Brightness + colour grade: teal shadows, warm highlights
    col *= uBrightness;
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    col += vec3(0.010, 0.022, 0.032) * (1.0 - lum);
    col = mix(col, col * vec3(1.08, 1.0, 0.86), smoothstep(0.25, 0.9, lum));
    col = mix(col, vec3(lum), uFear * 0.45); // colour drains when it's near

    // PSX colour banding + ordered dither
    vec2 px = floor(uv * uResolution);
    col = floor((col + bayer(px) / uLevels) * uLevels + 0.5) / uLevels;

    // Scanlines (screen resolution)
    col *= 1.0 - uFilm * 0.10 * step(0.5, fract(gl_FragCoord.y * 0.5));

    // Vignette, heavier and pulsing with fear
    float pulse = 1.0 + sin(uTime * 7.0) * 0.08 * uFear;
    float vig = smoothstep(0.85 - uFear * 0.25, 0.25, length(vUv - 0.5) * pulse);
    col *= mix(0.35, 1.0, vig);

    // Grain + static snow
    float n = hash(px + floor(uTime * 24.0) * 7.13);
    col += (n - 0.5) * (0.035 + uFear * 0.03) * max(uFilm, 0.4);
    col = mix(col, vec3(n), uFear * uFear * 0.035);

    col = mix(col, vec3(0.5, 0.0, 0.0), uFlash);
    gl_FragColor = vec4(col, 1.0);
  }
`;

export class PSXRenderer {
  constructor(container) {
    const r = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    r.setPixelRatio(1);
    r.autoClear = false;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.BasicShadowMap; // hard, pixelated shadows suit the PSX look
    this.renderer = r;
    this.canvas = r.domElement;
    container.appendChild(this.canvas);

    this.target = new THREE.WebGLRenderTarget(1, 1, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: true,
    });

    this.postMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: this.target.texture },
        uResolution: { value: new THREE.Vector2(1, 1) },
        uLevels: { value: CONFIG.render.colorLevels },
        uTime: { value: 0 },
        uFlash: { value: 0 },
        uFear: { value: 0 },
        uBrightness: { value: 1 },
        uFilm: { value: 1 },
        uExposure: { value: CONFIG.render.exposure },
      },
      vertexShader: POST_VERTEX,
      fragmentShader: POST_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    this.postScene = new THREE.Scene();
    this.postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMaterial);
    quad.frustumCulled = false;
    this.postScene.add(quad);

    this.flash = 0;       // set by the game for scares
    this.fear = 0;        // set by the game every frame
    this.onResize = null; // game hooks in here to fix the camera aspect

    window.addEventListener('resize', () => this.resize());
    Settings.onChange((k) => { if (k === 'pixelScale') this.resize(); });
    this.resize();
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const s = Settings.get('pixelScale') || CONFIG.render.pixelScale;
    this.renderer.setSize(w, h);
    const lw = Math.max(1, Math.floor(w / s));
    const lh = Math.max(1, Math.floor(h / s));
    this.target.setSize(lw, lh);
    this.postMaterial.uniforms.uResolution.value.set(lw, lh);
    this.onResize?.(w, h);
  }

  // viewmodelScene is optional (menus have none).
  render(scene, camera, time, viewmodelScene = null) {
    const u = this.postMaterial.uniforms;
    u.uTime.value = time;
    u.uFlash.value = this.flash;
    u.uFear.value = this.fear;
    u.uBrightness.value = Settings.get('brightness');
    u.uFilm.value = Settings.get('filmFx') ? 1 : 0;
    const r = this.renderer;
    const shadows = !!Settings.get('shadows');
    if (shadows !== r.shadowMap.enabled) {
      // Materials must recompile when shadows are switched on/off
      r.shadowMap.enabled = shadows;
      scene.traverse((o) => {
        if (!o.material) return;
        (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.needsUpdate = true; });
      });
    }

    r.setRenderTarget(this.target);
    r.clear();
    r.render(scene, camera);
    if (viewmodelScene) {
      r.clearDepth();
      r.render(viewmodelScene, camera);
    }
    r.setRenderTarget(null);
    r.clear();
    r.render(this.postScene, this.postCamera);
  }

  clear() {
    this.renderer.setRenderTarget(null);
    this.renderer.clear();
  }
}
