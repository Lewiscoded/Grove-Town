// =============================================================
// Settings.js — player options, saved in localStorage.
//   Settings.get('fov')          -> current value
//   Settings.set('fov', 80)      -> change + save + notify
//   Settings.onChange(fn)        -> fn(key, value) on every change
// =============================================================

const KEY = 'grovetown.settings.v2';

export const SETTING_DEFS = {
  sensitivity: { label: 'Mouse sensitivity', min: 0.2, max: 3, step: 0.05, default: 1 },
  fov: { label: 'Field of view', min: 60, max: 100, step: 1, default: 75 },
  brightness: { label: 'Brightness', min: 0.6, max: 2.2, step: 0.05, default: 1.1 },
  volume: { label: 'Volume', min: 0, max: 1, step: 0.05, default: 0.8 },
  pixelScale: { label: 'Pixel size (PSX)', min: 1, max: 5, step: 1, default: 2 },
  wobble: { label: 'PS1 vertex wobble', type: 'toggle', default: true },
  bloom: { label: 'Glow (bloom)', type: 'toggle', default: true },
  filmFx: { label: 'VHS film effects', type: 'toggle', default: true },
  shadows: { label: 'Shadows', type: 'toggle', default: true },
};

const listeners = [];

function load() {
  const values = {};
  for (const [k, d] of Object.entries(SETTING_DEFS)) values[k] = d.default;
  try {
    Object.assign(values, JSON.parse(localStorage.getItem(KEY) || '{}'));
  } catch { /* corrupted or blocked storage: use defaults */ }
  return values;
}

const values = load();

export const Settings = {
  get(key) {
    return values[key];
  },
  set(key, value) {
    values[key] = value;
    try { localStorage.setItem(KEY, JSON.stringify(values)); } catch { /* storage blocked */ }
    for (const fn of listeners) fn(key, value);
  },
  onChange(fn) {
    listeners.push(fn);
  },
};
