// =============================================================
// Renderer.js — the PSX look.
// 1. The scene is drawn into a small, low-resolution texture
//    (screen size / pixelScale) with no smoothing.
// 2. That texture is stretched to fill the screen with a shader
//    that adds colour banding, dithering, film grain and a vignette.
// =============================================================

import * as THREE from 'three';
import { CONFIG } from '../config.js';

const POST_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const POST_FRAGMENT = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2 uResolution;
  uniform float uLevels;
  uniform float uTime;
  uniform float uFlash;   // red flash (0..1), used for scares
  uniform float uNoise;
  varying vec2 vUv;

  // 4x4 ordered dither pattern, like old consoles used.
  float bayer(vec2 p) {
    int x = int(mod(p.x, 4.0));
    int y = int(mod(p.y, 4.0));
    float m[16] = float[16](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.);
    return m[x + y * 4] / 16.0 - 0.5;
  }

  void main() {
    vec2 px = floor(vUv * uResolution);
    vec3 col = texture(tDiffuse, vUv).rgb;
    col = linearToOutputTexel(vec4(col, 1.0)).rgb; // linear -> sRGB once, here

    // Colour banding + dither
    col = floor((col + bayer(px) / uLevels) * uLevels + 0.5) / uLevels;

    // Vignette
    float vig = smoothstep(0.95, 0.3, length(vUv - 0.5));
    col *= mix(0.5, 1.0, vig);

    // Grain
    float n = fract(sin(dot(px + floor(uTime * 24.0), vec2(12.9898, 78.233))) * 43758.5453);
    col += (n - 0.5) * uNoise;

    col = mix(col, vec3(0.55, 0.0, 0.0), uFlash);
    gl_FragColor = vec4(col, 1.0);
  }
`;

export class PSXRenderer {
  constructor(container) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(1);
    this.canvas = this.renderer.domElement;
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
        uNoise: { value: 0.045 },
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

    this.flash = 0;          // set by the game for scares
    this.onResize = null;    // game hooks in here to fix the camera aspect
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const s = CONFIG.render.pixelScale;
    this.renderer.setSize(w, h);
    const lw = Math.max(1, Math.floor(w / s));
    const lh = Math.max(1, Math.floor(h / s));
    this.target.setSize(lw, lh);
    this.postMaterial.uniforms.uResolution.value.set(lw, lh);
    this.onResize?.(w, h);
  }

  render(scene, camera, time) {
    const u = this.postMaterial.uniforms;
    u.uTime.value = time;
    u.uFlash.value = this.flash;

    this.renderer.setRenderTarget(this.target);
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.postScene, this.postCamera);
  }

  clear() {
    this.renderer.setRenderTarget(null);
    this.renderer.clear();
  }
}
