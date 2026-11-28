// =============================================================
// UI.js — menus, lobby, HUD and end screen (plain HTML/CSS).
// The markup lives in index.html, styles in css/style.css.
// Game.js tells the UI what to show; the UI calls back through
// `handlers` when buttons are pressed.
// =============================================================

const $ = (id) => document.getElementById(id);

export class UI {
  constructor(handlers) {
    this.h = handlers;
    this.screens = ['screen-menu', 'screen-lobby', 'hud', 'screen-pause', 'screen-end'];

    // Menu
    $('input-name').value = localStorage.getItem('shift00.name') || '';
    $('btn-solo').onclick = () => this.h.onSolo(this.name());
    $('btn-host').onclick = () => this.h.onHost(this.name());
    $('btn-join').onclick = () => this.h.onJoin(this.name(), $('input-code').value);
    $('input-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btn-join').click(); });
    $('btn-wipe').onclick = () => {
      if (confirm('Make the entity forget everything it has learned?')) this.h.onWipe();
    };

    // Lobby
    $('btn-start').onclick = () => this.h.onStart();
    $('btn-leave').onclick = () => this.h.onLeave();
    $('lobby-map').onchange = (e) => this.h.onMapChange(e.target.value);

    // Pause + end
    $('btn-resume').onclick = () => this.h.onResume();
    $('btn-quit').onclick = () => this.h.onLeave();
    $('btn-return').onclick = () => this.h.onReturn();
  }

  name() {
    const n = $('input-name').value.trim().slice(0, 14) || 'Worker';
    localStorage.setItem('shift00.name', n);
    return n;
  }

  show(...ids) {
    for (const s of this.screens) $(s).classList.toggle('hidden', !ids.includes(s));
  }

  // ---------- menu ----------

  showMenu(status = '') {
    this.show('screen-menu');
    this.status(status);
  }

  status(text) {
    $('menu-status').textContent = text;
  }

  // ---------- lobby ----------

  showLobby({ code, players, isHost, maps, mapId }) {
    this.show('screen-lobby');
    $('lobby-code').textContent = code || '-----';
    $('btn-start').classList.toggle('hidden', !isHost);
    $('lobby-wait').classList.toggle('hidden', isHost);
    const select = $('lobby-map');
    select.disabled = !isHost;
    select.innerHTML = maps.map((m) => `<option value="${m.id}">${m.name}</option>`).join('');
    select.value = mapId;
    $('lobby-map-desc').textContent = maps.find((m) => m.id === mapId)?.description || '';
    this.updateLobbyPlayers(players);
  }

  updateLobbyPlayers(players) {
    $('lobby-players').innerHTML = players
      .map((p) => `<li><span class="swatch" style="background:${p.color}"></span>${escapeHtml(p.name)}${p.id === 'host' ? ' <em>(host)</em>' : ''}</li>`)
      .join('');
  }

  // ---------- in game ----------

  showHUD() {
    this.show('hud');
    $('toasts').innerHTML = '';
  }

  setPaused(paused) {
    $('screen-pause').classList.toggle('hidden', !paused);
  }

  prompt(text, disabled = false) {
    const el = $('prompt');
    el.classList.toggle('hidden', !text);
    el.classList.toggle('disabled', disabled);
    if (text) el.textContent = text;
  }

  hold(fraction) {
    const bar = $('holdbar');
    bar.classList.toggle('hidden', fraction <= 0);
    $('holdbar-fill').style.width = `${Math.min(1, fraction) * 100}%`;
  }

  // Called every frame with the current state.
  updateHUD({ stamina, battery, clock, overtime, carrying, tasks, spectating }) {
    $('bar-stamina').style.width = `${stamina}%`;
    $('bar-battery').style.width = `${battery}%`;
    $('bar-battery').classList.toggle('low', battery < 15);
    const clockEl = $('clock');
    clockEl.textContent = overtime ? '6:00 AM — OVERTIME' : clock;
    clockEl.classList.toggle('overtime', overtime);

    const c = $('carrying');
    c.classList.toggle('hidden', !carrying);
    if (carrying) c.textContent = `Carrying: ${carrying}  [G] drop`;

    const s = $('spectate');
    s.classList.toggle('hidden', !spectating);
    if (spectating) s.textContent = spectating;

    const html = tasks.map((t) => `<li class="${t.done ? 'done' : ''} ${t.locked ? 'locked' : ''}">${t.done ? '■' : '□'} ${escapeHtml(t.label)}</li>`).join('');
    if (html !== this.lastTasks) {
      $('task-list').innerHTML = html;
      this.lastTasks = html;
    }
  }

  // Subtitle-style message at the bottom of the screen.
  toast(text, kind = '') {
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = text;
    $('toasts').appendChild(el);
    setTimeout(() => el.classList.add('fade'), 4500);
    setTimeout(() => el.remove(), 5500);
  }

  fade(on) {
    $('fade').classList.toggle('on', on);
  }

  // ---------- end ----------

  showEnd({ result, recap, survivors }) {
    this.show('screen-end');
    $('end-title').textContent = result === 'escaped' ? 'SHIFT COMPLETE' : 'NO ONE CLOCKED OUT';
    $('end-sub').textContent = result === 'escaped'
      ? `Clocked out: ${survivors.join(', ')}`
      : 'The crew was never seen again.';
    $('end-recap').innerHTML = recap.map((l) => `<li>${escapeHtml(l)}</li>`).join('');
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
