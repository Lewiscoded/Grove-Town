// =============================================================
// UI.js — title screen, HUD, subtitles, paper overlays, chapter
// cards, pause + settings. Pure DOM, no game logic.
// =============================================================

import { Settings, SETTING_DEFS } from '../core/Settings.js';

const $ = (id) => document.getElementById(id);
const wait = (s) => new Promise((r) => setTimeout(r, s * 1000));

// Speaker label + CSS class for subtitles
const SPEAKERS = {
  mum: ['MUM', 'mum'],
  officer: ['YOUTH OFFICER', 'officer'],
  halloway: ['MRS. HALLOWAY', 'mum'],
  friend: ['444', 'friend'],
  walkie: ['WALKIE · 444', 'friend walkie'],
  wrong: ['WALKIE · 444', 'wrong walkie'],
  voice: ['777', 'voice'],
  patrol: ['PATROL', 'patrol'],
  pa: ['PUBLIC ADDRESS', 'pa'],
  you: ['YOU', 'you'],
  thought: ['', 'thought'],
};

export class UI {
  constructor() {
    this.subQueue = Promise.resolve();
    this.paperOpen = false;
    this.onPaperClose = null;
    this.buildSettings();
    $('btn-settings').onclick = () => $('screen-settings').classList.remove('hidden');
    $('btn-pause-settings').onclick = () => $('screen-settings').classList.remove('hidden');
    $('btn-settings-close').onclick = () => $('screen-settings').classList.add('hidden');
    $('screen-paper').onclick = () => this.closePaper();
  }

  // ---------- screens ----------
  loaded() {
    $('screen-loading').classList.add('fade-out');
    setTimeout(() => $('screen-loading').classList.add('hidden'), 800);
  }
  showTitle(save) {
    $('screen-title').classList.remove('hidden');
    $('hud').classList.add('hidden');
    $('btn-continue').classList.toggle('hidden', !save);
    if (save) $('continue-label').textContent = `— ${save.label}`;
  }
  hideTitle() { $('screen-title').classList.add('hidden'); }
  showHud(on) { $('hud').classList.toggle('hidden', !on); }
  setPaused(p) {
    $('screen-pause').classList.toggle('hidden', !p);
    if (!p) $('screen-settings').classList.add('hidden');
  }

  async fade(on) {
    $('fade').classList.toggle('on', on);
    await wait(0.65);
  }

  async card(small, big, sub = '', seconds = 3.2) {
    $('card-small').textContent = small;
    $('card-big').textContent = big;
    $('card-sub').textContent = sub;
    const el = $('screen-card');
    el.classList.remove('hidden');
    el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
    await wait(seconds);
    el.classList.add('hidden');
  }

  // ---------- HUD ----------
  setClock(text) { $('clock').textContent = text; }

  setObjectives(head, list) {
    const el = $('objectives');
    const old = new Set([...el.querySelectorAll('.obj')].map((o) => o.dataset.text));
    el.innerHTML = head ? `<div class="head">${head}</div>` : '';
    for (const o of list) {
      const d = document.createElement('div');
      d.className = 'obj' + (o.done ? ' done' : '') + (!old.has(o.text) ? ' new' : '');
      d.dataset.text = o.text;
      d.textContent = o.text;
      el.appendChild(d);
    }
  }

  setItems(list) { $('items').innerHTML = list.map((i) => `<span>${i}</span>`).join(''); }

  setPrompt(text) {
    const el = $('prompt');
    if (!text) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    el.querySelector('span').textContent = text;
  }

  hint(text, seconds = 4) {
    const el = $('hint');
    el.textContent = text;
    el.classList.remove('hidden');
    clearTimeout(this.hintTimer);
    this.hintTimer = setTimeout(() => el.classList.add('hidden'), seconds * 1000);
  }

  setStamina(frac, show) {
    $('stamina').classList.toggle('show', show);
    $('stamina').querySelector('b').style.width = `${frac * 100}%`;
  }

  setDetection(meter, state) {
    const el = $('detect');
    el.classList.toggle('hidden', meter < 0.02 && state !== 'chase');
    el.classList.toggle('alert', state === 'chase');
    el.querySelector('.bar b').style.width = `${Math.min(1, meter) * 100}%`;
    el.querySelector('em').textContent = state === 'chase' ? 'SEEN' : meter > 0.35 ? '?' : '';
  }

  // ---------- subtitles ----------
  // lines: [[speaker, text, seconds?], ...]. Queued; resolves when done.
  say(lines, onLine) {
    this.subQueue = this.subQueue.then(async () => {
      for (const [who, text, secs] of lines) {
        onLine?.(who);
        const [label, cls] = SPEAKERS[who] || [who.toUpperCase(), ''];
        const p = document.createElement('p');
        p.className = cls;
        p.innerHTML = label ? `<b>${label}</b>${text}` : text;
        $('subtitles').appendChild(p);
        await wait(secs ?? Math.max(2.2, text.length * 0.055 + 1));
        p.remove();
      }
    });
    return this.subQueue;
  }
  clearSubs() { $('subtitles').innerHTML = ''; }

  // ---------- paper ----------
  showPaper(html, kind = '') {
    $('paper').className = kind;
    $('paper').innerHTML = html;
    $('screen-paper').classList.remove('hidden');
    this.paperOpen = true;
    return new Promise((r) => { this.onPaperClose = r; });
  }
  closePaper() {
    if (!this.paperOpen) return;
    this.paperOpen = false;
    $('screen-paper').classList.add('hidden');
    const r = this.onPaperClose;
    this.onPaperClose = null;
    r?.();
  }

  // ---------- settings ----------
  buildSettings() {
    const list = $('settings-list');
    list.innerHTML = '';
    for (const [key, d] of Object.entries(SETTING_DEFS)) {
      const row = document.createElement('label');
      row.className = 'setting';
      const value = Settings.get(key);
      const fmt = (v) => (d.step < 1 ? v.toFixed(2) : String(v));
      if (d.type === 'toggle') {
        row.innerHTML = `<span>${d.label}</span><input type="checkbox" ${value ? 'checked' : ''}><em>${value ? 'ON' : 'OFF'}</em>`;
        const input = row.querySelector('input');
        input.onchange = () => { Settings.set(key, input.checked); row.querySelector('em').textContent = input.checked ? 'ON' : 'OFF'; };
      } else {
        row.innerHTML = `<span>${d.label}</span><input type="range" min="${d.min}" max="${d.max}" step="${d.step}" value="${value}"><em>${fmt(value)}</em>`;
        const input = row.querySelector('input');
        input.oninput = () => { const v = Number(input.value); Settings.set(key, v); row.querySelector('em').textContent = fmt(v); };
      }
      list.appendChild(row);
    }
  }
}
