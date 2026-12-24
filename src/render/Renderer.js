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

// Bloom: bright parts of the frame are blurred and added back on,
// so streetlights, windows and torches glow in the snow and fog.
const BRIGHT_FRAGMENT = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform float uThreshold;
  varying vec2 vUv;
  // Apple GPUs (Metal) can produce NaN pixels, e.g. from flat-shaded
  // triangles too small to have a normal. Bloom used to smear one bad
  // pixel into a black box for a frame. Bad values are zeroed here.
  vec3 safe(vec3 c) {
    if (any(isnan(c)) || any(isinf(c)) || !(c.r + c.g + c.b < 1e4)) return vec3(0.0);
    return clamp(c, 0.0, 64.0);
  }
  void main() {
    vec3 c = safe(texture2D(tDiffuse, vUv).rgb);
    float l = max(c.r, max(c.g, c.b));
    gl_FragColor = vec4(c * smoothstep(uThreshold, uThreshold + 0.6, l), 1.0);
  }
`;
const BLUR_FRAGMENT = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2 uDir; // one texel step, horizontal or vertical
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tDiffuse, vUv).rgb * 0.227;
    c += texture2D(tDiffuse, vUv + uDir * 1.385).rgb * 0.316;
    c += texture2D(tDiffuse, vUv - uDir * 1.385).rgb * 0.316;
    c += texture2D(tDiffuse, vUv + uDir * 3.231).rgb * 0.070;
    c += texture2D(tDiffuse, vUv - uDir * 3.231).rgb * 0.070;
    if (any(isnan(c)) || any(isinf(c))) c = vec3(0.0);
    gl_FragColor = vec4(c, 1.0);
  }
`;

const POST_FRAGMENT = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform sampler2D tBloom;
  uniform vec2 uResolution;   // low-res size
  uniform float uLevels;
  uniform float uTime;
  uniform float uFlash;       // red flash for scares (0..1)
  uniform float uFear;        // 0..1, how close/visible danger is
  uniform float uBrightness;
  uniform float uFilm;        // 1 = VHS effects on
  uniform float uExposure;
  uniform float uBloom;       // bloom strength (0 = off)
  uniform vec3 uGrade;        // colour tint per time of day
  uniform vec3 uShadowTint;   // what the darks lean toward
  varying vec2 vUv;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  // Apple GPUs (Metal) can produce NaN pixels, e.g. from flat-shaded
  // triangles too small to have a normal. Bloom used to smear one bad
  // pixel into a black box for a frame. Bad values are zeroed here.
  vec3 safe(vec3 c) {
    if (any(isnan(c)) || any(isinf(c)) || !(c.r + c.g + c.b < 1e4)) return vec3(0.0);
    return clamp(c, 0.0, 64.0);
  }

  // Filmic curve: keeps bright hot-spots from blowing out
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
      uv = 0.5 + c * (1.0 + 0.06 * dot(c, c));
    }

    // VHS tracking glitches only when you're in danger
    float row = floor(uv.y * uResolution.y);
    float jitter = (hash(vec2(row, floor(uTime * 24.0))) - 0.5) * 0.003 * uFear;
    float band = smoothstep(0.0, 0.02, 0.02 - abs(fract(uv.y * 0.7 - uTime * 0.23) - 0.5)) * uFear;
    uv.x += jitter + band * 0.012;

    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }

    // Chromatic aberration, stronger toward the edges only
    vec2 fromC = uv - 0.5;
    vec2 ca = fromC * (0.004 + uFear * 0.012) * uFilm;
    vec3 col;
    col.r = texture(tDiffuse, uv + ca).r;
    col.g = texture(tDiffuse, uv).g;
    col.b = texture(tDiffuse, uv - ca).b;
    col = safe(col) + safe(texture(tBloom, uv).rgb) * uBloom;
    col = aces(col * uExposure);
    col = linearToOutputTexel(vec4(col, 1.0)).rgb;

    // Brightness + colour grade
    col *= uBrightness;
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    col = mix(col, col * uGrade, 0.85);
    col += uShadowTint * pow(clamp(1.0 - lum, 0.0, 1.0), 3.0);
    col = mix(vec3(lum), col, 1.12);           // a touch more saturation
    col = mix(col, vec3(lum), uFear * 0.45);   // colour drains when you're seen

    // PSX colour banding + ordered dither
    vec2 px = floor(uv * uResolution);
    col = floor((col + bayer(px) / uLevels) * uLevels + 0.5) / uLevels;

    // Scanlines (screen resolution)
    col *= 1.0 - uFilm * 0.07 * step(0.5, fract(gl_FragCoord.y * 0.5));

    // Vignette, heavier and pulsing with fear
    float pulse = 1.0 + sin(uTime * 7.0) * 0.08 * uFear;
    float vig = smoothstep(0.9 - uFear * 0.25, 0.28, length(vUv - 0.5) * pulse);
    col *= mix(0.4, 1.0, vig);

    // Fine grain (static only when in danger)
    float n = hash(px + floor(uTime * 24.0) * 7.13);
    col += (n - 0.5) * (0.022 + uFear * 0.03) * max(uFilm, 0.4);
    col = mix(col, vec3(n), uFear * uFear * 0.035);

    col = mix(col, vec3(0.5, 0.0, 0.0), uFlash);
    gl_FragColor = vec4(max(col, 0.0), 1.0);
  }
`;

export class PSXRenderer {
  constructor(container) {
    const r = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    r.setPixelRatio(1);
    r.autoClear = false;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap; // filtered, still crisp enough for the PSX look
    this.renderer = r;
    this.canvas = r.domElement;
    container.appendChild(this.canvas);

    // HDR target so lights brighter than white can bloom
    const rt = (w, h, depth) => new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: depth, type: THREE.HalfFloatType,
    });
    this.target = rt(1, 1, true);
    this.target.texture.minFilter = this.target.texture.magFilter = THREE.NearestFilter;
    this.bloomA = rt(1, 1, false);
    this.bloomB = rt(1, 1, false);

    const fsMat = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ uniforms, vertexShader: POST_VERTEX, fragmentShader, depthTest: false, depthWrite: false });
    this.brightMaterial = fsMat(BRIGHT_FRAGMENT, { tDiffuse: { value: this.target.texture }, uThreshold: { value: 0.75 } });
    this.blurMaterial = fsMat(BLUR_FRAGMENT, { tDiffuse: { value: null }, uDir: { value: new THREE.Vector2() } });

    this.postMaterial = fsMat(POST_FRAGMENT, {
      tDiffuse: { value: this.target.texture },
      tBloom: { value: this.bloomA.texture },
      uResolution: { value: new THREE.Vector2(1, 1) },
      uLevels: { value: CONFIG.render.colorLevels },
      uTime: { value: 0 },
      uFlash: { value: 0 },
      uFear: { value: 0 },
      uBrightness: { value: 1 },
      uFilm: { value: 1 },
      uExposure: { value: CONFIG.render.exposure },
      uBloom: { value: 0.8 },
      uGrade: { value: new THREE.Vector3(1, 1, 1) },
      uShadowTint: { value: new THREE.Vector3(0.0, 0.01, 0.025) },
    });
    this.postScene = new THREE.Scene();
    this.postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMaterial);
    this.quad.frustumCulled = false;
    this.postScene.add(this.quad);

    this.flash = 0;       // set by the game for scares
    this.fear = 0;        // set by the game every frame
    this.bloomStrength = 0.8; // set per time of day
    this.onResize = null; // game hooks in here to fix the camera aspect

    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  // Colour grade for the current time of day
  setGrade(tint, shadowTint, bloom, exposure = CONFIG.render.exposure) {
    this.postMaterial.uniforms.uExposure.value = exposure;
    this.postMaterial.uniforms.uGrade.value.set(...tint);
    this.postMaterial.uniforms.uShadowTint.value.set(...shadowTint);
    this.bloomStrength = bloom;
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const s = CONFIG.render.pixelScale; // fixed: the look the game is tuned for
    this.renderer.setSize(w, h);
    const lw = Math.max(1, Math.floor(w / s));
    const lh = Math.max(1, Math.floor(h / s));
    this.target.setSize(lw, lh);
    const bw = Math.max(1, Math.floor(lw / 2)), bh = Math.max(1, Math.floor(lh / 2));
    this.bloomA.setSize(bw, bh);
    this.bloomB.setSize(bw, bh);
    this.bloomTexel = new THREE.Vector2(1 / bw, 1 / bh);
    this.postMaterial.uniforms.uResolution.value.set(lw, lh);
    this.onResize?.(w, h);
  }

  pass(material, target) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.postScene, this.postCamera);
  }

  // viewmodelScene is optional (menus have none).
  render(scene, camera, time, viewmodelScene = null) {
    const u = this.postMaterial.uniforms;
    u.uTime.value = time;
    u.uFlash.value = this.flash;
    u.uFear.value = this.fear;
    u.uBrightness.value = Settings.get('brightness');
    u.uFilm.value = Settings.get('filmFx') ? 1 : 0;
    const bloomOn = Settings.get('bloom') !== false;
    u.uBloom.value = bloomOn ? this.bloomStrength : 0;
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

    if (bloomOn) {
      this.pass(this.brightMaterial, this.bloomA);
      const b = this.blurMaterial.uniforms;
      for (let i = 0; i < 2; i++) {
        b.tDiffuse.value = this.bloomA.texture; b.uDir.value.set(this.bloomTexel.x * (1 + i), 0);
        this.pass(this.blurMaterial, this.bloomB);
        b.tDiffuse.value = this.bloomB.texture; b.uDir.value.set(0, this.bloomTexel.y * (1 + i));
        this.pass(this.blurMaterial, this.bloomA);
      }
    }

    r.setRenderTarget(null);
    r.clear();
    this.pass(this.postMaterial, null);
  }

  clear() {
    this.renderer.setRenderTarget(null);
    this.renderer.clear();
  }
}
