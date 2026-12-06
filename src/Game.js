// =============================================================
// Game.js — ties everything together: renderer, world, player,
// story, UI, input and the main loop.
// =============================================================

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { PSXRenderer } from './render/Renderer.js';
import { Input } from './core/Input.js';
import { Settings } from './core/Settings.js';
import { AudioManager } from './audio/AudioManager.js';
import { World } from './world/World.js';
import { LocalPlayer } from './player/LocalPlayer.js';
import { Viewmodel } from './player/Viewmodel.js';
import { UI } from './ui/UI.js';
import { Story, CHAPTER_LABELS } from './story/Story.js';
import { lambert, PSX_SNAP } from './render/materials.js';
import { paperTexture } from './render/textures.js';

const SAVE_KEY = 'grovetown.save.v1';

export class Game {
  constructor() {
    this.renderer = new PSXRenderer(document.getElementById('game-container'));
    this.camera = new THREE.PerspectiveCamera(Settings.get('fov'), innerWidth / innerHeight, 0.05, 400);
    this.renderer.onResize = (w, h) => { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); };
    this.renderer.resize();
    Settings.onChange((k, v) => {
      if (k === 'fov') { this.camera.fov = v; this.camera.updateProjectionMatrix(); }
      if (k === 'volume') this.audio.setVolume(v);
      if (k === 'wobble') PSX_SNAP.value = v ? CONFIG.render.vertexSnap : 100000;
    });
    PSX_SNAP.value = Settings.get('wobble') ? CONFIG.render.vertexSnap : 100000;

    this.input = new Input(this.renderer.canvas);
    this.audio = new AudioManager();
    this.ui = new UI();
    this.world = new World(this.renderer);
    this.world.scene.add(this.camera);
    this.player = new LocalPlayer(this.camera, [0, 0, 0], this.world.heightAt);
    this.player.onStep = (sprint) => { if (this.world.isIndoors(this.player.pos.x, this.player.pos.z) || Math.random() < 0.9) this.audio.footstep(sprint); };
    this.viewmodel = new Viewmodel('#3a5a7a');
    this.story = new Story(this);

    this.interactables = [];
    this.focus = null;
    this.state = 'title'; // title | playing | paused
    this.time = 0;
    this.titleOrbit = 0;

    this.bindUI();
    this.clock = new THREE.Clock();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
    // Let the first frames compile before showing anything
    setTimeout(() => { this.ui.loaded(); this.toTitle(); }, 400);
  }

  // ---------- menus ----------
  bindUI() {
    const $ = (id) => document.getElementById(id);
    $('btn-new').onclick = () => { this.story = new Story(this); this.begin('day1'); };
    $('btn-continue').onclick = () => { const s = this.loadSave(); if (s) this.begin(s.chapter); };
    $('btn-resume').onclick = () => this.setPaused(false);
    $('btn-quit').onclick = () => { this.setPaused(false); this.toTitle(); };
    this.input.onLockChange = (locked) => {
      if (!locked && this.state === 'playing' && !this.ui.paperOpen) this.setPaused(true);
    };
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.state === 'paused') this.setPaused(false);
      if (e.code === 'KeyE' && this.ui.paperOpen) this.ui.closePaper();
    });
  }

  toTitle() {
    this.state = 'title';
    this.input.enabled = false;
    this.input.exitLock();
    this.world.setTime('evening');
    this.audio.stopAmbient?.();
    const save = this.loadSave();
    this.ui.showTitle(save && { label: CHAPTER_LABELS[save.chapter] || save.chapter });
  }

  begin(chapter) {
    this.audio.init();
    this.audio.setVolume(Settings.get('volume'));
    this.audio.startAmbient();
    this.ui.hideTitle();
    this.ui.showHud(true);
    this.state = 'playing';
    this.input.enabled = true;
    this.input.requestLock();
    this.player.flashOn = false;
    this.player.stamina = this.player.staminaMax;
    this.story.start(chapter);
  }

  setPaused(p) {
    if (this.state === 'title') return;
    this.state = p ? 'paused' : 'playing';
    this.ui.setPaused(p);
    if (!p) this.input.requestLock();
  }

  // ---------- save ----------
  save(chapter) { try { localStorage.setItem(SAVE_KEY, JSON.stringify({ chapter, t: Date.now() })); } catch { /* blocked */ } }
  loadSave() {
    try {
      const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
      return s && s.chapter !== 'end1' ? s : null; // finished the slice: start fresh
    } catch { return null; }
  }

  // ---------- helpers used by the story ----------
  teleport(x, z, yaw = 0) {
    this.player.pos.x = x;
    this.player.pos.z = z;
    this.player.yaw = yaw;
    this.player.pitch = 0;
    this.player.applyCamera();
  }
  setInteractables(list) { this.interactables = list; }
  setObjectives(head, list) { this.ui.setObjectives(head, list); }
  setItems(list) { this.ui.setItems(list); }
  setClock(t) { this.ui.setClock(t); }

  // The pinned curfew notice appears on the board
  pinNotice() {
    if (this.noticeMesh) { this.noticeMesh.visible = true; return; }
    const [x, y, z] = this.world.town.noticeSpot;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.55), lambert(0xffffff, { map: paperTexture('notice'), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.rotation.y = Math.PI;
    this.world.scene.add(m);
    this.noticeMesh = m;
  }

  // Which interactable are you looking at?
  findFocus() {
    if (this.player.frozen || this.story.busy) return null;
    const p = this.player.pos;
    const fx = -Math.sin(this.player.yaw), fz = -Math.cos(this.player.yaw);
    let best = null, bestScore = Infinity;
    for (const it of this.interactables) {
      if (it.when && !it.when()) continue;
      const [x, z] = it.at;
      const d = Math.hypot(x - p.x, z - p.z);
      const r = it.r ?? CONFIG.player.interactRange;
      if (d > r) continue;
      const dot = d < 0.6 ? 1 : ((x - p.x) * fx + (z - p.z) * fz) / d;
      if (dot < 0.35) continue;
      const score = d * (2 - dot);
      if (score < bestScore) { best = it; bestScore = score; }
    }
    return best;
  }

  // ---------- main loop ----------
  loop() {
    requestAnimationFrame(this.loop);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.time += dt;
    const p = this.player;

    if (this.state === 'title') {
      // Slow drift down Ash Row behind the title sign
      this.titleOrbit += dt * 0.02;
      this.camera.position.set(-1.2, 3.2, -6 - (this.titleOrbit * 40) % 60);
      this.camera.rotation.set(-0.06, Math.PI * 0.98, 0);
      p.flashlight.intensity = 0;
    } else if (this.state === 'playing') {
      const look = this.ui.paperOpen ? { dx: 0, dy: 0 } : this.input.consumeMouse();
      if (p.frozen || this.ui.paperOpen) {
        p.updateBattery(dt);
        p.applyCamera();
      } else {
        p.update(dt, this.input, look, this.world.collision);
      }

      // Interaction
      this.focus = this.findFocus();
      const label = this.focus ? (typeof this.focus.label === 'function' ? this.focus.label() : this.focus.label) : null;
      this.ui.setPrompt(label);
      if (this.focus && (this.input.wasPressed('KeyE') || this.input.mouseClicked) && !this.ui.paperOpen) this.focus.use();

      // Patrols
      let meter = 0, state = 'patrol';
      if (this.world.time === 'night') {
        const indoors = this.world.isIndoors(p.pos.x, p.pos.z);
        const info = { x: p.pos.x, z: p.pos.z, crouching: p.crouching, flashOn: p.flashOn, moving: p.moving, lit: this.world.litAt(p.pos.x, p.pos.z), hidden: indoors || this.story.busy };
        for (const pt of this.world.patrols) {
          const r = pt.update(dt, info, this.world.collision);
          if (r.meter > meter) meter = r.meter;
          if (r.state === 'chase') state = 'chase';
          if (r.shout) { this.audio.shout(); this.ui.say([['patrol', 'Hey! You!', 1.4]]); }
          if (r.caught && !this.story.handlingCaught) this.story.onCaught();
        }
      }
      this.ui.setDetection(meter, state);
      this.audio.heartbeat = state === 'chase' ? 0.9 : Math.max(0, meter - 0.3);
      this.renderer.fear = Math.min(1, meter * 0.6 + (state === 'chase' ? 0.3 : 0));
      this.ui.setStamina(p.stamina / p.staminaMax, p.stamina < p.staminaMax - 1);

      this.story.update(dt);
    }

    this.renderer.flash = Math.max(0, this.renderer.flash - dt * 1.5);
    this.audio.update(dt);
    this.world.update(dt, this.time, this.camera, p);
    const showHands = this.state !== 'title';
    this.viewmodel.update(dt, this.camera, { look: p.lastLook, moving: p.moving, sprinting: p.sprinting, bobTime: p.bobTime, flashOn: p.flashOn, visible: showHands });
    this.renderer.render(this.world.scene, this.camera, this.time, showHands ? this.viewmodel.scene : null);
    this.input.endFrame();
  }
}
