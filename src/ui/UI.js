// =============================================================
// UI.js — menus, lobby, HUD, settings and end screen.
// The markup lives in index.html, styles in css/style.css.
// Game.js tells the UI what to show; the UI calls back through
// `handlers` when buttons are pressed.
//
// Look & feel: a 90s night-shift contractor. VHS overlay on the
// menu, an employee badge, a crew roster clipboard, a paper work
// order + wristwatch in game, a supply locker for gear, and an
// incident report with your pay stub at the end.
// =============================================================

import { Settings, SETTING_DEFS } from '../core/Settings.js';
import { Profile, GEAR } from '../core/Profile.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Employee number from a name, so it's always the same for you.
function employeeNo(name) {
  let h = 7;
  for (const ch of name.toUpperCase()) h = (h * 31 + ch.charCodeAt(0)) % 9973;
  return `NL-${String(h).padStart(4, '0')}`;
}

export class UI {
  constructor(handlers) {
    this.h = handlers;
    this.screens = ['screen-menu', 'screen-lobby', 'hud', 'screen-end'];
    this.tapeTime = 0;
    this.lastTasks = '';
    this.doneTasks = new Set();

    // First click anywhere unlocks audio
    window.addEventListener('pointerdown', () => this.h.onFirstClick?.(), { once: true });

    // ---- menu ----
    const nameInput = $('input-name');
    nameInput.value = localStorage.getItem('shift00.name') || '';
    const syncBadge = () => { $('badge-id').textContent = employeeNo(nameInput.value || 'Worker'); };
    nameInput.addEventListener('input', syncBadge);
    syncBadge();

    $('btn-solo').onclick = () => this.h.onSolo(this.name());
    $('btn-host').onclick = () => this.h.onHost(this.name());
    $('btn-join-open').onclick = () => {
      $('join-input').classList.toggle('hidden');
      $('input-code').focus();
    };
    $('btn-join').onclick = () => this.h.onJoin(this.name(), $('input-code').value);
    $('input-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btn-join').click(); });
    $('btn-settings').onclick = () => this.openSettings();
    $('btn-locker').onclick = () => this.openLocker();
    $('btn-lobby-locker').onclick = () => this.openLocker();
    $('btn-locker-close').onclick = () => $('screen-locker').classList.add('hidden');
    $('btn-wipe').onclick = () => {
      if (confirm('Make the entity forget everything it has learned about your crew?')) this.h.onWipe();
    };

    // ---- lobby ----
    $('btn-start').onclick = () => this.h.onStart();
    $('btn-leave').onclick = () => this.h.onLeave();
    $('lobby-map').onchange = (e) => this.h.onMapChange(e.target.value);
    $('btn-copy-code').onclick = () => {
      navigator.clipboard?.writeText($('lobby-code').textContent);
      $('btn-copy-code').textContent = 'copied';
      setTimeout(() => { $('btn-copy-code').textContent = 'copy'; }, 1200);
    };

    // ---- pause / settings / end ----
    $('btn-resume').onclick = () => this.h.onResume();
    $('btn-pause-settings').onclick = () => this.openSettings();
    $('btn-quit').onclick = () => this.h.onLeave();
    $('btn-settings-close').onclick = () => $('screen-settings').classList.add('hidden');
    $('btn-return').onclick = () => this.h.onReturn();
    this.buildSettings();
  }

  name() {
    const n = $('input-name').value.trim().slice(0, 14) || 'Worker';
    localStorage.setItem('shift00.name', n);
    return n;
  }

  show(...ids) {
    for (const s of this.screens) $(s).classList.toggle('hidden', !ids.includes(s));
    // VHS on-screen display only on menu-type screens
    $('vhs-osd').classList.toggle('hidden', !(ids.includes('screen-menu') || ids.includes('screen-lobby')));
  }

  loaded() {
    $('screen-loading').classList.add('fade-out');
    setTimeout(() => $('screen-loading').classList.add('hidden'), 900);
  }

  // Called every frame by the game (VHS tape counter).
  tick(dt) {
    this.tapeTime += dt;
    const t = Math.floor(this.tapeTime);
    const hh = String(Math.floor(t / 3600)).padStart(2, '0');
    const mm = String(Math.floor((t / 60) % 60)).padStart(2, '0');
    const ss = String(t % 60).padStart(2, '0');
    $('osd-tc').textContent = `SP ${hh}:${mm}:${ss}`;
    const clock = 3 * 3600 + 14 * 60 + t; // tape started at 3:14 AM
    const ch = Math.floor(clock / 3600) % 12 || 12;
    $('osd-date').textContent = `NOV.29 1998  ${ch}:${String(Math.floor((clock / 60) % 60)).padStart(2, '0')} AM`;
  }

  // =============== menu ===============

  showMenu(status = '') {
    this.show('screen-menu');
    this.status(status);
    $('join-input').classList.add('hidden');
  }

  status(text) {
    $('menu-status').textContent = text;
  }

  // =============== settings ===============

  buildSettings() {
    const list = $('settings-list');
    list.innerHTML = '';
    for (const [key, d] of Object.entries(SETTING_DEFS)) {
      const row = document.createElement('label');
      row.className = 'setting';
      const value = Settings.get(key);
      if (d.type === 'toggle') {
        row.innerHTML = `<span>${d.label}</span><input type="checkbox" ${value ? 'checked' : ''}><em>${value ? 'ON' : 'OFF'}</em>`;
        const input = row.querySelector('input');
        input.onchange = () => { Settings.set(key, input.checked); row.querySelector('em').textContent = input.checked ? 'ON' : 'OFF'; };
      } else {
        row.innerHTML = `<span>${d.label}</span><input type="range" min="${d.min}" max="${d.max}" step="${d.step}" value="${value}"><em>${fmt(value, d)}</em>`;
        const input = row.querySelector('input');
        input.oninput = () => { const v = Number(input.value); Settings.set(key, v); row.querySelector('em').textContent = fmt(v, d); };
      }
      list.appendChild(row);
    }
  }

  openSettings() {
    $('screen-settings').classList.remove('hidden');
  }

  // =============== supply locker ===============

  openLocker() {
    this.renderLocker();
    $('screen-locker').classList.remove('hidden');
  }

  renderLocker() {
    $('locker-cash').textContent = `$${Profile.cash}`;
    $('locker-list').innerHTML = Object.entries(GEAR).map(([id, g]) => {
      const have = g.type === 'perk' ? (Profile.owns(id) ? 'OWNED' : '') : `${Profile.stock(id)}/${g.max}`;
      const can = Profile.canBuy(id);
      return `<div class="locker-row">
        <div class="locker-info"><b>${esc(g.label)}</b>${g.key ? ` <span class="key small">${g.key}</span>` : ''}<p>${esc(g.desc)}</p></div>
        <span class="locker-have">${have}</span>
        <button class="locker-buy" data-id="${id}" ${can ? '' : 'disabled'}>$${g.price}</button>
      </div>`;
    }).join('');
    for (const btn of document.querySelectorAll('.locker-buy')) {
      btn.onclick = () => {
        if (Profile.buy(btn.dataset.id)) {
          this.renderLocker();
          this.h.onGearChanged?.();
        }
      };
    }
  }

  // =============== lobby ===============

  showLobby({ code, players, isHost, maps, mapId, localId }) {
    this.show('screen-lobby');
    this.localId = localId;
    $('lobby-code').textContent = code || '-----';
    $('btn-start').classList.toggle('hidden', !isHost);
    $('lobby-wait').classList.toggle('hidden', isHost);
    const select = $('lobby-map');
    select.disabled = !isHost;
    select.innerHTML = maps.map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join('');
    select.value = mapId;
    $('lobby-map-desc').textContent = maps.find((m) => m.id === mapId)?.description || '';
    this.updateLobbyPlayers(players);
  }

  updateLobbyPlayers(players) {
    const rows = [];
    for (let i = 0; i < 4; i++) {
      const p = players[i];
      if (!p) {
        rows.push(`<tr class="empty"><td>${i + 1}.</td><td colspan="3">— unfilled —</td></tr>`);
        continue;
      }
      rows.push(`<tr>
        <td>${i + 1}.</td>
        <td><span class="swatch" style="background:${p.color}"></span>${esc(p.name)}${p.id === this.localId ? ' <em>(you)</em>' : ''}</td>
        <td class="emp">${employeeNo(p.name)}</td>
        <td class="role">${p.id === 'host' ? 'SHIFT LEAD' : 'CREW'}</td>
      </tr>`);
    }
    $('lobby-players').innerHTML = rows.join('');
  }

  // =============== shift start ===============

  // Full-screen time-card punch while the world loads.
  clockIn(name, mapName) {
    $('tc-name').textContent = name.toUpperCase();
    $('tc-no').textContent = employeeNo(name);
    $('tc-loc').textContent = mapName.toUpperCase();
    const el = $('clockin');
    el.classList.remove('hidden', 'out', 'stamped');
    void el.offsetWidth; // restart CSS animations
    setTimeout(() => el.classList.add('stamped'), 700);
    setTimeout(() => el.classList.add('out'), 2100);
    setTimeout(() => el.classList.add('hidden'), 3100);
  }

  // =============== in game ===============

  showHUD() {
    this.show('hud');
    $('subtitles').innerHTML = '';
    $('banner').classList.add('hidden');
    this.lastTasks = '';
    this.doneTasks.clear();
  }

  setPaused(paused) {
    $('screen-pause').classList.toggle('hidden', !paused);
    if (!paused) $('screen-settings').classList.add('hidden');
  }

  // prompt(null) hides it. opts: { disabled, hold }
  prompt(label, { disabled = false, hold = false } = {}) {
    const el = $('prompt');
    el.classList.toggle('hidden', !label);
    $('crosshair').classList.toggle('active', !!label && !disabled);
    if (!label) return;
    el.classList.toggle('disabled', disabled);
    el.classList.toggle('holdable', hold);
    $('prompt-key').textContent = disabled ? '—' : 'E';
    $('prompt-label').textContent = (hold ? 'Hold · ' : '') + label;
  }

  hold(fraction) {
    const f = Math.max(0, Math.min(1, fraction));
    $('hold-ring').style.strokeDashoffset = String(100 - f * 100);
    $('prompt').classList.toggle('holding', f > 0);
  }

  taskDone(id) {
    this.doneTasks.add(id);
  }

  updateHUD({ stamina, battery, flashOn, clock, overtime, carrying, tasks, gear, downed, spectating }) {
    // Battery: 4 cells
    const cells = document.querySelectorAll('#battery i');
    cells.forEach((c, i) => c.classList.toggle('on', battery > i * 25 + 3));
    $('battery').classList.toggle('low', battery < 15);
    $('battery').classList.toggle('lit', flashOn);

    // Stamina: only shows when not full
    $('stamina').classList.toggle('show', stamina < 99);
    $('stamina-fill').style.width = `${stamina}%`;

    $('clock').textContent = overtime ? '6:00' : clock;
    $('watch').classList.toggle('overtime', overtime);

    const c = $('carrying');
    c.classList.toggle('hidden', !carrying);
    if (carrying) c.innerHTML = `IN HAND <b>${esc(carrying)}</b> <span class="key small">G</span> drop`;

    // Gear counts (Q flare, R noisemaker)
    const [flares, noisemakers] = gear;
    $('gear-flare').classList.toggle('hidden', !flares);
    $('gear-flare').innerHTML = `<span class="key small">Q</span> FLARE ×${flares}`;
    $('gear-noise').classList.toggle('hidden', !noisemakers);
    $('gear-noise').innerHTML = `<span class="key small">R</span> NOISEMAKER ×${noisemakers}`;

    // Dragged / pinned overlay
    const d = $('downed');
    d.classList.toggle('hidden', !downed);
    if (downed) {
      d.classList.toggle('dragged', downed.state === 'd');
      if (downed.state === 'd') {
        $('downed-title').textContent = 'STRUGGLE';
        $('downed-sub').innerHTML = 'Mash <span class="key small">E</span> to break free';
        $('downed-fill').style.width = `${downed.struggle * 100}%`;
      } else {
        $('downed-title').textContent = 'PINNED';
        $('downed-sub').innerHTML = `Your crew has <b>0:${String(Math.max(0, downed.bleed)).padStart(2, '0')}</b> to find you · <span class="key small">F</span> signal`;
        $('downed-fill').style.width = `${(downed.bleed / 45) * 100}%`;
      }
    }

    const s = $('spectate');
    s.classList.toggle('hidden', !spectating);
    if (spectating) s.textContent = spectating;

    const html = tasks.map((t) => {
      const cls = [t.done ? 'done' : '', t.locked ? 'locked' : '', t.final ? 'final' : '', this.doneTasks.has(t.id) && t.done ? 'just' : '',
        t.forged ? `forged f${t.forgeLevel}` : ''].join(' ');
      return `<li class="${cls}"><span class="box">${t.done ? '✓' : ''}</span>${esc(t.label)}</li>`;
    }).join('');
    if (html !== this.lastTasks) {
      $('task-list').innerHTML = html;
      this.lastTasks = html;
      this.doneTasks.clear();
    }
  }

  // Subtitle line. kind: radio | whisper | task | hint | ''
  toast(text, kind = '', speaker = '') {
    const el = document.createElement('div');
    el.className = `sub ${kind}`;
    el.innerHTML = (speaker ? `<b>${esc(speaker)}</b>` : '') + `<span>${esc(text)}</span>`;
    $('subtitles').appendChild(el);
    while ($('subtitles').children.length > 4) $('subtitles').firstChild.remove();
    const life = kind === 'radio' ? 7000 : 5000;
    setTimeout(() => el.classList.add('fade'), life);
    setTimeout(() => el.remove(), life + 1000);
  }

  // Big centred title card (shift start, new objective, overtime).
  banner(title, sub = '') {
    $('banner-title').textContent = title;
    $('banner-sub').textContent = sub;
    const b = $('banner');
    b.classList.remove('hidden', 'show');
    void b.offsetWidth;
    b.classList.add('show');
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => b.classList.add('hidden'), 4200);
  }

  // =============== end ===============

  showEnd({ result, recap, crew = [], time = 0 }, map, stub = null, balance = 0) {
    this.show('screen-end');
    const escaped = result === 'escaped';
    $('end-stamp').textContent = escaped ? 'SHIFT COMPLETE' : 'CREW MISSING';
    $('end-stamp').className = `stamp ${escaped ? 'ok' : 'bad'}`;
    $('rep-no').textContent = `#00-${String(Math.floor(Math.random() * 9000) + 1000)}`;
    $('rep-loc').textContent = (map?.name || '').toUpperCase();
    $('rep-time').textContent = `${Math.floor(time / 60)}m ${String(time % 60).padStart(2, '0')}s`;
    $('rep-crew').innerHTML = crew.map((c) => `<li><span class="swatch" style="background:${c.color}"></span>${esc(c.name)} <b class="${c.status === 'missing' ? 'bad' : 'ok'}">${c.status.toUpperCase()}</b></li>`).join('');

    // Pay stub
    $('rep-pay').innerHTML = stub
      ? stub.lines.map(([label, v]) => `<li>${esc(label)}<b class="${v < 0 ? 'bad' : ''}">${v < 0 ? '−' : ''}$${Math.abs(v)}</b></li>`).join('')
        + `<li class="total">TOTAL PAID<b>$${stub.total}</b></li><li class="balance">Balance<b>$${balance}</b></li>`
      : '';

    // Type the "what it learned" lines out one by one
    const list = $('end-recap');
    list.innerHTML = '';
    recap.forEach((line, i) => {
      setTimeout(() => {
        const li = document.createElement('li');
        list.appendChild(li);
        typeOut(li, line);
      }, 900 + i * 1300);
    });
  }
}

function fmt(v, d) {
  if (d.max <= 3 && d.step < 1) return v.toFixed(2);
  return String(v);
}

function typeOut(el, text, i = 0) {
  el.textContent = text.slice(0, i);
  if (i < text.length) setTimeout(() => typeOut(el, text, i + 1), 22);
}
