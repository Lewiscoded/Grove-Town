// =============================================================
// Game.js — the conductor. Owns the renderer, input, audio, UI
// and network, and moves between screens:
//   menu -> lobby -> playing -> ended -> lobby ...
//
// NETWORK MESSAGES (all plain objects with a `type`):
//   client -> host : hello {name} | state {s} | interact {a}
//   host -> client : welcome {id, code} | lobby {players, mapId}
//                    reject {reason} | start {mapId, players, marks, shiftsSeen}
//                    snap {s} | event {e}
// =============================================================

import * as THREE from 'three';
import { CONFIG, PLAYER_COLORS } from '../config.js';
import { PSXRenderer } from '../render/Renderer.js';
import { Input } from './Input.js';
import { HostSession } from './HostSession.js';
import { AudioManager } from '../audio/AudioManager.js';
import { UI } from '../ui/UI.js';
import { Network } from '../net/Network.js';
import { World } from '../world/World.js';
import { LocalPlayer } from '../player/LocalPlayer.js';
import { EntityMemory } from '../entity/EntityMemory.js';
import { MAP_LIST, getMap } from '../maps/index.js';
import { dist2D, yawFromDir } from '../utils/math.js';

// Used when the mouse isn't locked, so keys don't move you behind menus.
const NO_INPUT = { isDown: () => false, wasPressed: () => false };

export class Game {
  constructor() {
    this.renderer = new PSXRenderer(document.getElementById('game-container'));
    this.camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.05, 200);
    this.renderer.onResize = (w, h) => {
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    };
    this.input = new Input(this.renderer.canvas);
    this.audio = new AudioManager();
    this.net = new Network();
    this.ui = new UI({
      onSolo: (name) => this.playSolo(name),
      onHost: (name) => this.hostShift(name),
      onJoin: (name, code) => this.joinShift(name, code),
      onStart: () => this.startShift(),
      onLeave: () => this.leave(),
      onMapChange: (id) => this.changeMap(id),
      onResume: () => this.input.requestLock(),
      onReturn: () => this.returnToLobby(),
      onWipe: () => {
        EntityMemory.wipeAll();
        this.ui.status('It has forgotten your crew... for now.');
      },
    });

    this.mode = 'menu';   // menu | lobby | playing | ended
    this.localId = null;  // 'host' for the host, PeerJS id for clients
    this.lobby = [];      // [{ id, name, color }]
    this.mapId = MAP_LIST[0].id;
    this.code = null;

    this.world = null;
    this.session = null;  // HostSession — host only
    this.local = null;    // LocalPlayer
    this.map = null;
    this.snap = null;     // latest snapshot from the host
    this.shiftToken = 0;  // cancels timers from an old shift

    this.time = 0;
    this.netTimer = 0;

    this.input.onLockChange = (locked) => {
      if (this.mode === 'playing') this.ui.setPaused(!locked);
    };
    this.bindNetwork();
    this.ui.showMenu();

    this.clock = new THREE.Clock();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  // =========================================================
  // Menu + lobby
  // =========================================================

  playSolo(name) {
    this.audio.init();
    this.net.startOffline();
    this.localId = 'host';
    this.lobby = [{ id: 'host', name, color: PLAYER_COLORS[0] }];
    this.startShift();
  }

  async hostShift(name) {
    this.audio.init();
    this.ui.status('Opening a shift...');
    try {
      this.code = await this.net.host();
      this.localId = 'host';
      this.lobby = [{ id: 'host', name, color: PLAYER_COLORS[0] }];
      this.mode = 'lobby';
      this.showLobby();
    } catch (err) {
      this.ui.status(err.message);
    }
  }

  async joinShift(name, code) {
    if (!code.trim()) { this.ui.status('Enter a shift code first.'); return; }
    this.audio.init();
    this.ui.status('Connecting...');
    try {
      await this.net.join(code);
      this.code = code.trim().toUpperCase();
      this.net.send({ type: 'hello', name });
    } catch (err) {
      this.ui.status(err.message);
    }
  }

  showLobby() {
    this.ui.showLobby({ code: this.code, players: this.lobby, isHost: this.net.isHost, maps: MAP_LIST, mapId: this.mapId });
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

  nextColor() {
    return PLAYER_COLORS.find((c) => !this.lobby.some((p) => p.color === c)) || '#888888';
  }

  leave() {
    this.teardownShift();
    this.net.close();
    this.mode = 'menu';
    this.ui.showMenu();
  }

  returnToLobby() {
    this.teardownShift();
    if (this.net.offline) {
      this.mode = 'menu';
      this.ui.showMenu();
      return;
    }
    this.mode = 'lobby';
    this.showLobby();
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
        this.lobby.push({ id: from, name, color: this.nextColor() });
        this.net.sendTo(from, { type: 'welcome', id: from, code: this.code });
        this.broadcastLobby();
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
    const map = getMap(msg.mapId);
    this.map = map;
    this.world = new World(map);
    this.world.scene.add(this.camera);

    const idx = Math.max(0, msg.players.findIndex((p) => p.id === this.localId));
    this.local = new LocalPlayer(this.camera, map.spawns[idx % map.spawns.length]);
    this.local.onStep = (sprint) => this.audio.footstep(sprint);

    if (this.net.isHost) {
      this.session = new HostSession({ map, world: this.world, lobbyPlayers: msg.players, emit: (e) => this.emitEvent(e) });
      Object.assign(msg, this.session.startInfo);
      if (!this.net.offline) this.net.broadcast(msg);
      this.snap = this.session.snapshot();
      this.world.applySnapshot(this.snap, this.localId);
    }
    this.world.addMarks(msg.marks || []);

    this.interact = { targetId: null, progress: 0, cooldown: 0 };
    this.prevHidden = null;
    this.spectateIndex = 0;
    this.spectateLabel = '';
    this.scareTimer = 0;
    this.entityStepTimer = 0;
    this.generatorPos = null;

    this.mode = 'playing';
    this.input.enabled = true;
    this.ui.showHUD();
    this.input.requestLock();
    this.ui.setPaused(!this.input.locked);

    this.audio.startAmbient();
    const later = this.laterFn();
    later(1500, () => { this.audio.radio(); this.ui.toast(`RADIO — ${map.intro.radio}`, 'radio'); });
    later(4500, () => this.ui.toast('[WASD] move   [Shift] run   [F] flashlight   [E] interact   [G] drop', 'hint'));
    if (msg.shiftsSeen > 0) later(9000, () => this.ui.toast('...you came back.', 'whisper'));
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
    this.snap = null;
    this.renderer.flash = 0;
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
        this.ui.toast(`RADIO — ${e.text}`, 'radio');
        break;
      case 'taskDone':
        this.audio.blip();
        this.ui.toast(`${e.by}: ${e.label} ✓`);
        if (e.sound === 'generator') {
          this.audio.generator(true);
          this.generatorPos = this.map.tasks.find((t) => t.id === e.id)?.pos || null;
        }
        break;
      case 'final':
        this.audio.blip();
        this.ui.toast(`NEW OBJECTIVE — ${e.text}`, 'objective');
        break;
      case 'chase':
        this.audio.stinger();
        break;
      case 'stunned':
        this.audio.hiss();
        break;
      case 'overtime':
        this.audio.stinger();
        this.ui.toast("6:00 AM. Your shift is over. It isn't.", 'whisper');
        break;
      case 'caught':
        if (e.id === this.localId) {
          this.scareTimer = 1.3;
          this.audio.scream();
          later(1500, () => this.ui.toast('You were taken. Click to watch your crew.', 'whisper'));
        } else {
          this.audio.distantScream();
          this.ui.toast(`${e.name} was taken.`, 'whisper');
        }
        break;
      case 'end':
        this.mode = 'ended';
        later(this.scareTimer > 0 ? 2200 : 1200, () => {
          this.input.enabled = false;
          this.input.exitLock();
          this.ui.setPaused(false);
          this.ui.showEnd(e);
        });
        break;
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
      this.renderer.render(this.world.scene, this.camera, this.time);
    } else {
      this.renderer.clear();
    }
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
    if (this.mode === 'playing' && alive) {
      const look = this.input.consumeMouse();
      const active = this.input.locked;
      this.local.update(dt, active ? this.input : NO_INPUT, active ? look : { dx: 0, dy: 0 }, this.world.collision);
      this.updateInteraction(dt, me);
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

    this.world.update(dt, this.time, this.localId, this.camera);
    this.updateScare(dt);
    this.updateAudio(dt, alive);
    this.updateHUD(me, alive);
  }

  updateInteraction(dt, me) {
    const I = this.interact;
    I.cooldown -= dt;
    if (!me || !this.input.locked) { this.ui.prompt(null); this.ui.hold(0); return; }

    if (me.h) {
      this.ui.prompt('[E] Leave hiding spot');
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
      this.ui.prompt(best.label, true);
      this.ui.hold(0);
      return;
    }

    if (!best.hold) {
      this.ui.prompt(`[E] ${best.label}`);
      this.ui.hold(0);
      if (this.input.wasPressed('KeyE') && I.cooldown <= 0) {
        this.sendInteract(best.action);
        I.cooldown = 0.5;
      }
      return;
    }

    this.ui.prompt(`[Hold E] ${best.label}`);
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

  // Dead or clocked out: watch through a teammate's eyes.
  updateSpectate() {
    if (this.scareTimer > 0 || !this.snap) return;
    const others = Object.entries(this.snap.players).filter(([id, p]) => id !== this.localId && p.a && !p.o);
    const me = this.snap.players[this.localId];
    const prefix = me?.o ? 'You clocked out.' : 'You were taken.';
    if (!others.length) {
      this.world.spectatingId = null;
      this.spectateLabel = `${prefix} Waiting for the shift to end...`;
      return;
    }
    if (this.input.mouseClicked) this.spectateIndex++;
    const [id, p] = others[this.spectateIndex % others.length];
    this.world.spectatingId = id;

    const av = this.world.avatars.get(id);
    if (p.h) {
      const spot = this.map.hidingSpots.find((s) => s.id === p.h);
      if (spot) this.camera.position.set(...spot.view);
    } else if (av) {
      this.camera.position.set(av.group.position.x, CONFIG.player.eyeHeight, av.group.position.z);
    }
    this.camera.rotation.set(p.pt, p.y, 0);
    this.spectateLabel = `${prefix} Watching ${p.n} — click to switch`;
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

    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    dir.y = 0;
    dir.normalize();
    const cp = this.camera.position;
    ent.group.position.set(cp.x + dir.x * 0.8, cp.y - 2.7, cp.z + dir.z * 0.8);
    ent.group.rotation.y = yawFromDir(-dir.x, -dir.z);
    ent.head.rotation.z = (Math.random() - 0.5) * 0.6;
    this.camera.position.x += (Math.random() - 0.5) * 0.04;
    this.camera.position.y += (Math.random() - 0.5) * 0.04;
    this.renderer.flash = this.scareTimer > 0.8 ? 0.2 + Math.random() * 0.3 : 0;
  }

  updateAudio(dt, alive) {
    const e = this.snap?.e;
    const ent = this.world.entity;
    const cp = this.camera.position;
    if (e && e.s !== 'dormant' && alive) {
      const d = dist2D(cp.x, cp.z, ent.group.position.x, ent.group.position.z);
      this.audio.heartbeat = d < 16 ? 1 - d / 16 : 0;
      this.entityStepTimer -= dt;
      if (ent.speed > 0.5 && this.entityStepTimer <= 0) {
        this.entityStepTimer = ent.speed > 4 ? 0.32 : 0.6;
        this.audio.entityStep(Math.max(0, 1 - d / 28));
      }
    } else {
      this.audio.heartbeat = 0;
    }
    if (this.generatorPos) this.audio.setGeneratorDistance(dist2D(cp.x, cp.z, this.generatorPos[0], this.generatorPos[1]));
    this.audio.update(dt);
  }

  updateHUD(me, alive) {
    const snap = this.snap;
    const map = this.map;
    const elapsed = snap ? CONFIG.shiftLengthSec - snap.tl : 0;

    const tasks = map.tasks.map((t) => ({
      label: t.label,
      done: !!snap?.tasks[t.id],
      locked: !(t.after || []).every((id) => snap?.tasks[id]),
    }));
    if (snap?.fin) tasks.push({ label: map.finalObjective.label, done: !!me?.o, locked: false });

    const carrying = me?.cr ? map.items.find((i) => i.id === me.cr)?.label : null;

    this.ui.updateHUD({
      stamina: (this.local.stamina / CONFIG.player.staminaMax) * 100,
      battery: this.local.battery,
      clock: formatClock(elapsed),
      overtime: snap?.ph === 'overtime',
      carrying,
      tasks,
      spectating: !alive && this.scareTimer <= 0 ? this.spectateLabel : null,
    });
  }
}

// Shift time runs 12:00 AM -> 6:00 AM.
function formatClock(elapsedSec) {
  const minutes = Math.max(0, (elapsedSec / CONFIG.shiftLengthSec) * 360);
  const h = Math.floor(minutes / 60);
  const m = Math.floor(minutes % 60);
  return `${h === 0 ? 12 : h}:${String(m).padStart(2, '0')} AM`;
}
