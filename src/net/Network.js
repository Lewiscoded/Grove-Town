// =============================================================
// Network.js — peer-to-peer multiplayer using PeerJS (WebRTC).
// No server to run: the HOST's browser is the game server.
//   host()      -> creates a 5-letter shift code friends can join
//   join(code)  -> connects to a host
//   send(msg)   -> client -> host
//   broadcast() -> host -> every client
// Messages are plain JS objects with a `type` (see Game.js).
// PeerJS is loaded from a <script> tag in index.html (global `Peer`).
// =============================================================

import { CONFIG } from '../config.js';

const PREFIX = 'shift00-lewiscoded-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I confusion

function makeCode() {
  let c = '';
  for (let i = 0; i < 5; i++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return c;
}

export class Network {
  constructor() {
    this.peer = null;
    this.conns = new Map(); // host: clientId -> connection
    this.hostConn = null;   // client: connection to host
    this.isHost = false;
    this.offline = false;   // solo play, no networking at all
    this.gen = 0;           // bumps on close() so old connections can't fire events
    this.handlers = {};
  }

  on(event, fn) { this.handlers[event] = fn; }
  emit(event, ...args) { this.handlers[event]?.(...args); }

  startOffline() {
    this.close();
    this.offline = true;
    this.isHost = true;
  }

  host() {
    this.close();
    this.isHost = true;
    return new Promise((resolve, reject) => {
      if (typeof Peer === 'undefined') { reject(new Error('PeerJS failed to load (check your internet).')); return; }
      const code = makeCode();
      const peer = new Peer(PREFIX + code);
      this.peer = peer;
      const gen = this.gen;

      peer.on('open', () => resolve(code));
      peer.on('error', (err) => {
        if (!this.conns.size) reject(new Error(err.type === 'unavailable-id' ? 'Code clash, try again.' : `Network error: ${err.type}`));
        else this.emit('error', err);
      });

      peer.on('connection', (conn) => {
        conn.on('open', () => {
          if (this.conns.size >= CONFIG.maxPlayers - 1) {
            conn.send({ type: 'reject', reason: 'That shift is full.' });
            setTimeout(() => conn.close(), 300);
            return;
          }
          this.conns.set(conn.peer, conn);
        });
        conn.on('data', (msg) => this.emit('message', conn.peer, msg));
        conn.on('close', () => {
          if (gen === this.gen && this.conns.delete(conn.peer)) this.emit('disconnect', conn.peer);
        });
      });
    });
  }

  join(code) {
    this.close();
    this.isHost = false;
    return new Promise((resolve, reject) => {
      if (typeof Peer === 'undefined') { reject(new Error('PeerJS failed to load (check your internet).')); return; }
      const peer = new Peer();
      this.peer = peer;
      const gen = this.gen;
      const timeout = setTimeout(() => reject(new Error('Could not reach that shift.')), 10000);

      peer.on('open', () => {
        const conn = peer.connect(PREFIX + code.trim().toUpperCase(), { reliable: true });
        conn.on('open', () => {
          clearTimeout(timeout);
          this.hostConn = conn;
          resolve();
        });
        conn.on('data', (msg) => this.emit('message', 'host', msg));
        conn.on('close', () => { if (gen === this.gen) this.emit('hostLost'); });
      });
      peer.on('error', (err) => {
        clearTimeout(timeout);
        reject(new Error(err.type === 'peer-unavailable' ? 'No shift found with that code.' : `Network error: ${err.type}`));
      });
    });
  }

  // client -> host
  send(msg) {
    if (this.hostConn?.open) this.hostConn.send(msg);
  }

  // host -> everyone
  broadcast(msg) {
    for (const c of this.conns.values()) if (c.open) c.send(msg);
  }

  sendTo(id, msg) {
    const c = this.conns.get(id);
    if (c?.open) c.send(msg);
  }

  kick(id) {
    this.conns.get(id)?.close();
    this.conns.delete(id);
  }

  close() {
    this.gen++;
    try { this.peer?.destroy(); } catch { /* already closed */ }
    this.peer = null;
    this.conns.clear();
    this.hostConn = null;
    this.offline = false;
    this.isHost = false;
  }
}
