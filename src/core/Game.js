// =============================================================
// Game.js — the conductor. Owns the renderer, input, audio, UI
// and network, and moves between screens:
//   menu -> lobby -> playing -> ended -> lobby ...
//
// NETWORK MESSAGES (all plain objects with a `type`):
//   client -> host : hello {name, gear} | loadout {gear} | state {s} | interact {a}
//   host -> client : welcome {id, code} | lobby {players, mapId}
//                    reject {reason} | start {mapId, players, order, marks, shiftsSeen, forgeLevel}
//                    snap {s} | event {e}
// =============================================================

import * as THREE from 'three';
import { CONFIG, PLAYER_COLORS } from '../config.js';
import { Settings } from './Settings.js';
import { Profile } from './Profile.js';
import { PSXRenderer } from '../render/Renderer.js';
import { Input } from './Input.js';
import { HostSession } from './HostSession.js';
import { MenuBackdrop } from './MenuBackdrop.js';
import { AudioManager } from '../audio/AudioManager.js';
import { UI } from '../ui/UI.js';
import { Network } from '../net/Network.js';
import { World } from '../world/World.js';
import { LocalPlayer } from '../player/LocalPlayer.js';
import { Viewmodel } from '../player/Viewmodel.js';
import { EntityMemory } from '../entity/EntityMemory.js';
import { MAP_LIST, getMap } from '../maps/index.js';
import { dist2D, yawFromDir, clamp } from '../utils/math.js';

// Used when the mouse isn't locked, so keys don't move you behind menus.
const NO_INPUT = { isDown: () => false, wasPressed: () => false };

export class Game {
  constructor() {
    this.renderer = new PSXRenderer(document.getElementById('game-container'));
    this.camera = new THREE.PerspectiveCamera(Settings.get('fov'), window.innerWidth / window.innerHeight, 0.05, 200);
    this.renderer.onResize = (w, h) => {
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    };
    this.input = new Input(this.renderer.canvas);
    this.audio = new AudioManager();
    this.net = new Network();
    this.backdrop = new MenuBackdrop(this.camera);

    this.ui = new UI({
      onSolo: (name) => this.playSolo(name),
      onHost: (name) => this.hostShift(name),
      onJoin: (name, code) => this.joinShift(name, code),
      onStart: () => this.startShift(),
      onLeave: () => this.leave(),
      onMapChange: (id) => this.changeMap(id),
      onResume: () => this.input.requestLock(),
      onReturn: () => this.returnToLobby(),
      onFirstClick: () => this.wakeAudio(),
      onGearChanged: () => this.sendLoadout(),
      onWipe: () => {
        EntityMemory.wipeAll();
        this.ui.status('It has forgotten your crew... for now.');
      },
    });

    Settings.onChange((key, value) => {
      if (key === 'fov') { this.camera.fov = value; this.camera.updateProjectionMatrix(); }
      if (key === 'volume') this.audio.setVolume(value);
    });

    this.mode = 'menu';   // menu | lobby | playing | ended
    this.localId = null;  // 'host' for the host, PeerJS id for clients
    this.lobby = [];      // [{ id, name, color }]
    this.mapId = MAP_LIST[0].id;
    this.code = null;

    this.world = null;
    this.session = null;  // HostSession — host only
    this.local = null;    // LocalPlayer
    this.viewmodel = null;
    this.map = null;
    this.snap = null;     // latest snapshot from the host
    this.shiftToken = 0;  // cancels timers from an old shift
    this.fear = 0;

    this.time = 0;
    this.netTimer = 0;

    this.input.onLockChange = (locked) => {
      if (this.mode === 'playing') this.ui.setPaused(!locked);
    };
    this.bindNetwork();

    // Build the menu scene, then reveal the menu
    this.backdrop.start();
    this.ui.showMenu();
    this.ui.loaded();

    this.clock = new THREE.Clock();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  // Browsers only allow audio after a click.
  wakeAudio() {
    const first = !this.audio.ctx;
    this.audio.init();
    this.audio.setVolume(Settings.get('volume'));
    if (first && !this.world) this.audio.startAmbient();
  }

  // =========================================================
  // Menu + lobby
  // =========================================================

  playSolo(name) {
    this.wakeAudio();
    this.net.startOffline();
    this.localId = 'host';
    this.lobby = [{ id: 'host', name, color: PLAYER_COLORS[0], gear: Profile.loadout() }];
    this.startShift();
  }

  async hostShift(name) {
    this.wakeAudio();
    this.ui.status('Opening a shift...');
    try {
      this.code = await this.net.host();
      this.localId = 'host';
      this.lobby = [{ id: 'host', name, color: PLAYER_COLORS[0], gear: Profile.loadout() }];
      this.mode = 'lobby';
      this.showLobby();
    } catch (err) {
      this.ui.status(err.message);
    }
  }

  async joinShift(name, code) {
    if (!code.trim()) { this.ui.status('Enter a shift code first.'); return; }
    this.wakeAudio();
    this.ui.status('Connecting...');
    try {
      await this.net.join(code);
      this.code = code.trim().toUpperCase();
      this.net.send({ type: 'hello', name, gear: Profile.loadout() });
    } catch (err) {
      this.ui.status(err.message);
    }
  }

  showLobby() {
    this.ui.showLobby({ code: this.code, players: this.lobby, isHost: this.net.isHost, maps: MAP_LIST, mapId: this.mapId, localId: this.localId });
  }

  broadcastLobby() {
    this.net.broadcast({ type: 'lobby', players: this.lobby, mapId: this.mapId });
    if (this.mode === 'lobby') this.showLobby();
  }

  changeMap(id) {
    if (!this.net.isHost) return;
    this.mapId = id;
    this.broadcastLobby();
  }

  // Bought something in the supply locker: tell the host what you're bringing.
  sendLoadout() {
    if (this.mode !== 'lobby') return;
    if (this.net.isHost) {
      const me = this.lobby.find((p) => p.id === this.localId);
      if (me) me.gear = Profile.loadout();
    } else {
      this.net.send({ type: 'loadout', gear: Profile.loadout() });
    }
  }

  nextColor() {
    return PLAYER_COLORS.find((c) => !this.lobby.some((p) => p.color === c)) || '#888888';
  }

  leave() {
    this.teardownShift();
    this.net.close();
    this.mode = 'menu';
    this.backToBackdrop();
    this.ui.showMenu();
  }

  returnToLobby() {
    this.teardownShift();
    this.backToBackdrop();
    if (this.net.offline) {
      this.mode = 'menu';
      this.ui.showMenu();
      return;
    }
    this.mode = 'lobby';
    this.showLobby();
  }

  backToBackdrop() {
    this.backdrop.start();
    if (this.audio.ctx) this.audio.startAmbient();
  }

  // =========================================================
  // Networking
  // =========================================================

  bindNetwork() {
    this.net.on('message', (from, msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (this.net.isHost) this.onHostMessage(from, msg);
      else this.onClientMessage(msg);
    });

    this.net.on('disconnect', (id) => {
      const p = this.lobby.find((l) => l.id === id);
      this.lobby = this.lobby.filter((l) => l.id !== id);
      this.session?.removePlayer(id);
      this.broadcastLobby();
      if (p && this.mode === 'playing') this.ui.toast(`${p.name} lost connection.`);
    });

    this.net.on('hostLost', () => {
      this.teardownShift();
      this.net.close();
      this.mode = 'menu';
      this.backToBackdrop();
      this.ui.showMenu('Lost connection to the host.');
    });
  }

  onHostMessage(from, msg) {
    switch (msg.type) {
      case 'hello': {
        if (this.mode !== 'lobby') {
          this.net.sendTo(from, { type: 'reject', reason: 'That shift has already started.' });
          setTimeout(() => this.net.kick(from), 300);
          return;
        }
        if (this.lobby.some((p) => p.id === from)) return;
        const name = String(msg.name || 'Worker').slice(0, 14);
        this.lobby.push({ id: from, name, color: this.nextColor(), gear: cleanGear(msg.gear) });
        this.net.sendTo(from, { type: 'welcome', id: from, code: this.code });
        this.broadcastLobby();
        break;
      }
      case 'loadout': {
        const p = this.lobby.find((l) => l.id === from);
        if (p && this.mode === 'lobby') p.gear = cleanGear(msg.gear);
        break;
      }
      case 'state':
        this.session?.updatePlayerState(from, msg.s);
        break;
      case 'interact':
        this.session?.handleInteract(from, msg.a);
        break;
    }
  }

  onClientMessage(msg) {
    switch (msg.type) {
      case 'welcome':
        this.localId = msg.id;
        this.code = msg.code;
        this.mode = 'lobby';
        break;
      case 'lobby':
        this.lobby = msg.players;
        this.mapId = msg.mapId;
        if (this.mode === 'lobby') this.showLobby();
        break;
      case 'reject':
        this.net.close();
        this.mode = 'menu';
        this.ui.showMenu(msg.reason);
        break;
      case 'start':
        this.beginShift(msg);
        break;
      case 'snap':
        if (this.world) {
          this.snap = msg.s;
          this.world.applySnapshot(this.snap, this.localId);
        }
        break;
      case 'event':
        if (this.world) this.handleEvent(msg.e);
        break;
    }
  }

  sendInteract(action) {
    if (this.net.isHost) this.session?.handleInteract(this.localId, action);
    else this.net.send({ type: 'interact', a: action });
  }

  // Host: run an event locally and send it to everyone.
  emitEvent(e) {
    this.handleEvent(e);
    if (!this.net.offline) this.net.broadcast({ type: 'event', e });
  }

  // =========================================================
  // Starting / ending a shift
  // =========================================================

  // Host only.
  startShift() {
    if (!this.net.isHost) return;
    this.beginShift({ type: 'start', mapId: this.mapId, players: this.lobby });
  }

  // Runs on every machine.
  beginShift(msg) {
    this.teardownShift();
    this.backdrop.stop();

    const map = getMap(msg.mapId);
    const me = msg.players.find((p) => p.id === this.localId);
    this.ui.clockIn(me?.name || 'Worker', map.name);

    this.map = map;
    this.world = new World(map);
    this.world.scene.add(this.camera);

    const idx = Math.max(0, msg.players.findIndex((p) => p.id === this.localId));
    this.local = new LocalPlayer(this.camera, map.spawns[idx % map.spawns.length], this.world.heightAt);
    this.local.onStep = (sprint) => this.audio.footstep(sprint);
    this.viewmodel = new Viewmodel(me?.color || PLAYER_COLORS[0]);
    this.world.viewmodel = this.viewmodel;

    if (this.net.isHost) {
      this.session = new HostSession({ map, world: this.world, lobbyPlayers: msg.players, emit: (e) => this.emitEvent(e) });
      Object.assign(msg, this.session.startInfo);
      if (!this.net.offline) this.net.broadcast(msg);
      this.snap = this.session.snapshot();
      this.world.applySnapshot(this.snap, this.localId);
    }
    this.order = msg.order;
    this.world.setWorkOrder(msg.order);
    this.world.addMarks(msg.marks || []);
    this.forgeLevel = msg.forgeLevel || 0;
    this.paid = false;

    this.interact = { targetId: null, progress: 0, cooldown: 0 };
    this.prevHidden = null;
    this.spectateIndex = 0;
    this.spectateLabel = '';
    this.scareTimer = 0;
    this.entityStepTimer = 0;
    this.generatorPos = null;
    this.fear = 0;

    this.mode = 'playing';
    this.input.enabled = true;
    this.ui.showHUD();
    this.input.requestLock();
    this.ui.setPaused(!this.input.locked);

    this.audio.startAmbient();
    const later = this.laterFn();
    later(2600, () => this.ui.banner('SHIFT 00', `${map.name.toUpperCase()} — 12:00 AM`));
    later(3800, () => { this.audio.radio(); this.ui.toast(map.intro.radio.replace(/^Dispatch:\s*/, ''), 'radio', 'DISPATCH'); });
    later(7500, () => this.ui.toast('WASD move · SHIFT run · F flashlight · E interact · G drop · Q flare · R noisemaker', 'hint'));
    if (msg.shiftsSeen > 0) later(12000, () => this.ui.toast('...you came back.', 'whisper', '???'));
  }

  // setTimeout that is cancelled if the shift ends first.
  laterFn() {
    const token = this.shiftToken;
    return (ms, fn) => setTimeout(() => { if (token === this.shiftToken) fn(); }, ms);
  }

  teardownShift() {
    this.shiftToken++;
    this.audio.stopAmbient();
    this.audio.generatorGain = null;
    this.local?.dispose();
    this.world?.dispose(this.camera);
    this.world = null;
    this.session = null;
    this.local = null;
    this.viewmodel = null;
    this.snap = null;
    this.fear = 0;
    this.renderer.flash = 0;
    this.renderer.fear = 0;
    this.input.enabled = false;
    this.input.exitLock();
    this.ui.setPaused(false);
    this.ui.prompt(null);
    this.ui.hold(0);
  }

  handleEvent(e) {
    const later = this.laterFn();
    switch (e.type) {
      case 'wake':
        this.audio.setBirds(false);
        this.ui.toast('The birds have stopped.', 'whisper');
        break;
      case 'msg':
        this.ui.toast(e.text);
        break;
      case 'radio':
        this.audio.radio();
        this.ui.toast(e.text.replace(/^Dispatch:\s*/, ''), 'radio', 'DISPATCH');
        break;
      case 'taskDone':
        this.audio.blip();
        this.ui.toast(`${e.by} — ${e.label}`, 'task');
        this.ui.taskDone(e.id);
        if (e.sound === 'generator') {
          this.audio.generator(true);
          this.generatorPos = this.order.tasks.find((t) => t.id === e.id)?.pos || null;
        }
        break;
      case 'final':
        this.audio.blip();
        this.ui.banner('NEW OBJECTIVE', e.text.toUpperCase());
        break;
      case 'chase':
        this.audio.stinger();
        break;
      case 'stunned':
        this.audio.hiss();
        break;
      case 'overtime':
        this.audio.stinger();
        this.ui.banner('6:00 AM', "YOUR SHIFT IS OVER. IT ISN'T.");
        break;
      case 'caught':
        if (e.id === this.localId) {
          this.scareTimer = 1.0;
          this.audio.scream();
          later(1100, () => this.ui.toast('It has you. Mash E to struggle!', 'whisper'));
        } else {
          this.audio.distantScream();
          this.ui.toast(`${e.name} was grabbed! Blind it with your flashlights!`, 'whisper');
        }
        break;
      case 'freed':
        this.audio.blip();
        if (e.id === this.localId) this.ui.toast(e.by === 'self' ? 'You tore free. RUN.' : e.by === 'crew' ? 'It dropped you. RUN.' : `${e.by} got you out.`, 'task');
        else this.ui.toast(e.by === 'self' ? `${e.name} broke free.` : e.by === 'crew' ? `It dropped ${e.name}.` : `${e.by} freed ${e.name}.`, 'task');
        break;
      case 'pinned':
        if (e.id === this.localId) this.ui.toast('It left you out here. Signal your crew with your flashlight (F).', 'whisper');
        else this.ui.toast(`${e.name} was dragged into the woods. Find them before it's too late.`, 'whisper');
        break;
      case 'lost':
        this.audio.distantScream();
        this.ui.toast(e.id === this.localId ? 'Nobody came.' : `${e.name} is gone.`, 'whisper');
        break;
      case 'escalate':
        this.audio.distantScream();
        this.world.mapFx.flicker?.(1.5 + e.level);
        this.ui.toast(['', 'Something out there is getting closer.', "It isn't wandering anymore.", 'It knows the job is nearly done.'][e.level] || '', 'whisper');
        break;
      case 'forgery':
        if (!e.sprung) break; // ignored ones just vanish from the clipboard
        if (e.victim === this.localId) { this.audio.stinger(); this.ui.toast("That wasn't on the order.", 'whisper', '???'); }
        else this.ui.toast(`${e.by} went somewhere they shouldn't have.`, 'whisper');
        break;
      case 'gearUsed':
        if (e.item === 'flare') this.audio.flare();
        else this.audio.throwSound();
        break;
      case 'end': {
        this.mode = 'ended';
        // Bank your pay (once)
        const stub = e.pay?.[this.localId];
        if (stub && !this.paid) { Profile.addPay(stub.total); this.paid = true; }
        later(this.scareTimer > 0 ? 2200 : 1200, () => {
          this.input.enabled = false;
          this.input.exitLock();
          this.ui.setPaused(false);
          this.ui.showEnd(e, this.map, stub, Profile.cash);
        });
        break;
      }
    }
  }

  // =========================================================
  // Main loop
  // =========================================================

  loop() {
    requestAnimationFrame(this.loop);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.time += dt;

    if (this.world && (this.mode === 'playing' || this.mode === 'ended')) {
      this.updateShift(dt);
      this.renderer.render(this.world.scene, this.camera, this.time, this.viewmodel?.scene);
    } else if (this.backdrop.active) {
      this.renderer.fear = 0;
      this.backdrop.update(dt, this.time);
      this.renderer.render(this.backdrop.world.scene, this.camera, this.time);
    } else {
      this.renderer.clear();
    }
    this.ui.tick(dt);
    this.input.endFrame();
  }

  updateShift(dt) {
    const me = this.snap?.players[this.localId];
    const alive = !me || (me.a && !me.o);

    // Entered / left a hiding spot (the host decides, we follow)
    const hiddenId = me?.h || null;
    if (hiddenId !== this.prevHidden) {
      this.local.setHidden(hiddenId ? this.map.hidingSpots.find((s) => s.id === hiddenId) : null);
      this.prevHidden = hiddenId;
    }

    // ---- you ----
    let look = { dx: 0, dy: 0 };
    const downed = me?.dn || 0; // 'd' dragged, 'p' pinned
    if (this.mode === 'playing' && alive && this.scareTimer > 0) {
      this.input.consumeMouse(); // frozen during the jump scare
    } else if (this.mode === 'playing' && alive) {
      const raw = this.input.consumeMouse();
      const active = this.input.locked;
      if (active) look = raw;
      const input = active ? this.input : NO_INPUT;
      if (downed) {
        this.local.updateDowned(dt, input, look, me.p[0], me.p[2], downed === 'p');
        if (downed === 'd' && input.wasPressed('KeyE')) this.sendInteract({ kind: 'struggle' });
        this.ui.prompt(null);
        this.ui.hold(0);
      } else {
        this.local.update(dt, input, look, this.world.collision);
        this.updateInteraction(dt, me);
        this.updateGearKeys(input, me);
      }
      this.world.spectatingId = null;
    } else {
      this.local.setLight(false);
      this.ui.prompt(null);
      this.ui.hold(0);
      this.updateSpectate();
    }

    // ---- network ----
    this.netTimer += dt;
    const tick = this.netTimer >= 1 / CONFIG.netTickRate;
    if (tick) this.netTimer = 0;

    if (this.net.isHost && this.session) {
      if (alive) this.session.updatePlayerState(this.localId, this.local.netState());
      this.session.update(dt);
      this.snap = this.session.snapshot();
      this.world.applySnapshot(this.snap, this.localId);
      if (tick && !this.net.offline) this.net.broadcast({ type: 'snap', s: this.snap });
    } else if (tick && alive) {
      this.net.send({ type: 'state', s: this.local.netState() });
    }

    const flashOn = alive && this.local.flashOn && !this.local.hiddenSpot;
    this.world.update(dt, this.time, this.localId, this.camera, flashOn);
    this.viewmodel.update(dt, this.camera, {
      look,
      moving: this.local.moving,
      sprinting: this.local.sprinting,
      bobTime: this.local.bobTime,
      flashOn,
      visible: alive && !downed && !this.local.hiddenSpot && this.scareTimer <= 0 && this.mode === 'playing',
    });
    this.updateScare(dt);
    this.updateFear(dt, alive);
    this.updateAudio(dt, alive);
    this.updateHUD(me, alive);
  }

  updateInteraction(dt, me) {
    const I = this.interact;
    I.cooldown -= dt;
    if (!me || !this.input.locked) { this.ui.prompt(null); this.ui.hold(0); return; }

    if (me.h) {
      this.ui.prompt('Leave hiding spot');
      this.ui.hold(0);
      if (this.input.wasPressed('KeyE') && I.cooldown <= 0) {
        this.sendInteract({ kind: 'unhide' });
        I.cooldown = 0.5;
      }
      return;
    }

    if (me.cr && this.input.wasPressed('KeyG')) this.sendInteract({ kind: 'drop' });

    const list = this.world.getInteractables(this.localId);
    const best = this.world.pickInteractable(list, this.local.pos.x, this.local.pos.z, this.local.yaw);
    if (!best) {
      I.targetId = null;
      I.progress = 0;
      this.ui.prompt(null);
      this.ui.hold(0);
      return;
    }
    if (best.id !== I.targetId) { I.targetId = best.id; I.progress = 0; }

    if (best.disabled) {
      this.ui.prompt(best.label, { disabled: true });
      this.ui.hold(0);
      return;
    }

    if (!best.hold) {
      this.ui.prompt(best.label);
      this.ui.hold(0);
      if (this.input.wasPressed('KeyE') && I.cooldown <= 0) {
        this.sendInteract(best.action);
        I.cooldown = 0.5;
      }
      return;
    }

    this.ui.prompt(best.label, { hold: true });
    if (this.input.isDown('KeyE') && I.cooldown <= 0) {
      I.progress += dt;
      this.ui.hold(I.progress / best.hold);
      if (I.progress >= best.hold) {
        this.sendInteract(best.action);
        I.progress = 0;
        I.cooldown = 0.6;
        this.ui.hold(0);
      }
    } else {
      I.progress = 0;
      this.ui.hold(0);
    }
  }

  // Q = flare, R = throw a noisemaker
  updateGearKeys(input, me) {
    if (!me || me.h) return;
    const [flares, noisemakers] = me.g || [0, 0];
    if (input.wasPressed('KeyQ') && flares > 0) {
      this.sendInteract({ kind: 'gear', item: 'flare' });
      Profile.use('flare');
    }
    if (input.wasPressed('KeyR') && noisemakers > 0) {
      // Lands up to throwDist ahead, or just before the first thing in the way
      const fx = -Math.sin(this.local.yaw), fz = -Math.cos(this.local.yaw);
      let x = this.local.pos.x, z = this.local.pos.z;
      for (let d = 0.5; d <= CONFIG.gear.throwDist; d += 0.5) {
        const nx = this.local.pos.x + fx * d, nz = this.local.pos.z + fz * d;
        if (this.world.collision.segmentBlocked(x, z, nx, nz)) break;
        x = nx; z = nz;
      }
      this.sendInteract({ kind: 'gear', item: 'noisemaker', x, z });
      Profile.use('noisemaker');
    }
  }

  // Lost or clocked out: watch through a teammate's eyes.
  updateSpectate() {
    if (this.scareTimer > 0 || !this.snap) return;
    const others = Object.entries(this.snap.players).filter(([id, p]) => id !== this.localId && p.a && !p.o);
    const me = this.snap.players[this.localId];
    const prefix = me?.o ? 'YOU CLOCKED OUT' : 'YOU WERE TAKEN';
    if (!others.length) {
      this.world.spectatingId = null;
      this.spectateLabel = `${prefix} — waiting for the shift to end`;
      return;
    }
    if (this.input.mouseClicked) this.spectateIndex++;
    const [id, p] = others[this.spectateIndex % others.length];
    this.world.spectatingId = id;

    const av = this.world.avatars.get(id);
    if (p.h) {
      const spot = this.map.hidingSpots.find((s) => s.id === p.h);
      if (spot) this.camera.position.set(spot.view[0], spot.view[1] + this.world.heightAt(spot.view[0], spot.view[2]), spot.view[2]);
    } else if (av) {
      const gp = av.group.position;
      this.camera.position.set(gp.x, gp.y + CONFIG.player.eyeHeight, gp.z);
    }
    this.camera.rotation.set(p.pt, p.y, 0);
    this.spectateLabel = `${prefix} — watching ${p.n.toUpperCase()} (click to switch)`;
  }

  // The entity lunges into your face when it catches you.
  updateScare(dt) {
    const ent = this.world.entity;
    if (this.scareTimer <= 0) {
      ent.override = false;
      this.renderer.flash = 0;
      return;
    }
    this.scareTimer -= dt;
    ent.override = true;
    ent.group.visible = true;
    ent.glowLight.intensity = 2;

    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    dir.y = 0;
    dir.normalize();
    // Put its face ~0.55m in front of yours (its body is hunched forward)
    const cp = this.camera.position;
    const back = ent.chaseEyes.forward + 0.55;
    ent.group.position.set(cp.x + dir.x * back, cp.y - ent.chaseEyes.up, cp.z + dir.z * back);
    ent.group.rotation.y = yawFromDir(-dir.x, -dir.z);
    ent.pose('chase');
    ent.jaw.rotation.x = 0.9;
    ent.head.rotation.z = (Math.random() - 0.5) * 0.6;
    this.camera.position.x += (Math.random() - 0.5) * 0.05;
    this.camera.position.y += (Math.random() - 0.5) * 0.05;
    this.renderer.flash = this.scareTimer > 0.8 ? 0.2 + Math.random() * 0.3 : 0;
    this.fear = 1;
  }

  // How scared the screen looks (VHS glitches, static, colour drain).
  updateFear(dt, alive) {
    let target = 0;
    const e = this.snap?.e;
    if (e && e.s !== 'dormant' && alive) {
      const ep = this.world.entity.group.position;
      const cp = this.camera.position;
      const d = dist2D(cp.x, cp.z, ep.x, ep.z);
      target = clamp(1 - d / 22, 0, 1) ** 1.4;
      if (e.s === 'chase') target = Math.min(1, target * 1.4 + (d < 30 ? 0.15 : 0));
      // Looking right at it makes it worse
      const dir = new THREE.Vector3();
      this.camera.getWorldDirection(dir);
      const dot = (dir.x * (ep.x - cp.x) + dir.z * (ep.z - cp.z)) / Math.max(0.01, d);
      if (dot > 0.85 && d < 25) target = Math.min(1, target + 0.25 * (1 - d / 25));
    }
    const me = this.snap?.players[this.localId];
    if (me?.dn === 'd') target = Math.max(target, 0.85);
    if (me?.dn === 'p') target = Math.max(target, 0.45 + 0.4 * (1 - me.bl / CONFIG.downed.bleedSec));
    if (this.snap?.ph === 'overtime') target = Math.max(target, 0.18);
    if (this.scareTimer > 0) target = 1;
    const rate = target > this.fear ? 3 : 0.7;
    this.fear += (target - this.fear) * Math.min(1, dt * rate);
    this.renderer.fear = this.fear;
  }

  updateAudio(dt, alive) {
    const e = this.snap?.e;
    const ent = this.world.entity;
    const cp = this.camera.position;
    if (e && e.s !== 'dormant' && alive) {
      const d = dist2D(cp.x, cp.z, ent.group.position.x, ent.group.position.z);
      this.audio.heartbeat = Math.max(this.fear, d < 16 ? 1 - d / 16 : 0);
      this.entityStepTimer -= dt;
      if (ent.speed > 0.5 && this.entityStepTimer <= 0) {
        this.entityStepTimer = ent.speed > 4 ? 0.32 : 0.6;
        this.audio.entityStep(Math.max(0, 1 - d / 28));
      }
    } else {
      this.audio.heartbeat = 0;
    }
    // Noisemakers beep
    this.beepTimer = (this.beepTimer || 0) - dt;
    if (this.beepTimer <= 0 && this.snap?.nm?.length) {
      this.beepTimer = 0.45;
      for (const n of this.snap.nm) this.audio.beep(Math.max(0, 1 - dist2D(cp.x, cp.z, n.x, n.z) / 40));
    }
    if (this.generatorPos) this.audio.setGeneratorDistance(dist2D(cp.x, cp.z, this.generatorPos[0], this.generatorPos[1]));
    this.audio.update(dt);
  }

  updateHUD(me, alive) {
    const snap = this.snap;
    const order = this.order;
    const elapsed = snap ? CONFIG.shiftLengthSec - snap.tl : 0;

    const tasks = order.tasks.map((t) => ({
      id: t.id,
      label: t.label,
      done: !!snap?.tasks[t.id],
      locked: !(t.after || []).every((id) => snap?.tasks[id]),
    }));
    // Forged jobs get slipped into the list
    for (const f of snap?.fg || []) {
      tasks.splice(Math.min(f.at, tasks.length), 0, { id: f.id, label: f.label, forged: true, forgeLevel: this.forgeLevel });
    }
    if (snap?.fin) tasks.push({ id: 'final', label: this.map.finalObjective.label, done: !!me?.o, locked: false, final: true });

    this.ui.updateHUD({
      stamina: (this.local.stamina / this.local.staminaMax) * 100,
      battery: this.local.battery,
      flashOn: this.local.flashOn,
      clock: formatClock(elapsed),
      overtime: snap?.ph === 'overtime',
      carrying: me?.cr ? order.items.find((i) => i.id === me.cr)?.label : null,
      tasks,
      gear: me?.g || [0, 0],
      downed: me?.dn ? { state: me.dn, struggle: me.st, bleed: me.bl } : null,
      spectating: !alive && this.scareTimer <= 0 ? this.spectateLabel : null,
    });
  }
}

// Shift time runs 12:00 AM -> 6:00 AM.
function formatClock(elapsedSec) {
  const minutes = Math.max(0, (elapsedSec / CONFIG.shiftLengthSec) * 360);
  const h = Math.floor(minutes / 60);
  const m = Math.floor(minutes % 60);
  return `${h === 0 ? 12 : h}:${String(m).padStart(2, '0')}`;
}

// Gear counts from another player can't be trusted blindly.
function cleanGear(g) {
  const n = (v) => Math.max(0, Math.min(3, Math.floor(Number(v) || 0)));
  return { flare: n(g?.flare), noisemaker: n(g?.noisemaker) };
}
