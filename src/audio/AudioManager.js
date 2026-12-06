// =============================================================
// AudioManager.js — every sound is generated with the Web Audio
// API, so there are no audio files to load. Swap any of these
// for real recordings later if you want.
// =============================================================

export class AudioManager {
  constructor() {
    this.ctx = null;
    this.loops = {};
    this.birdsOn = false;
    this.heartbeat = 0;  // 0..1 intensity
    this.beatTimer = 0;
  }

  // Must be called from a click (browsers block audio until then).
  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.8;
    this.master.connect(this.ctx.destination);

    const len = this.ctx.sampleRate * 2;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  }

  setVolume(v) {
    if (this.master) this.master.gain.value = v;
  }

  get t() { return this.ctx.currentTime; }

  // ---------- building blocks ----------

  noiseSource(loop = false) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = loop;
    return src;
  }

  envGain(peak, attack, decay, start = this.t) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(peak, start + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, start + attack + decay);
    g.connect(this.master);
    return g;
  }

  tone(type, freq, endFreq, peak, attack, decay, start = this.t) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, start);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, start + attack + decay);
    o.connect(this.envGain(peak, attack, decay, start));
    o.start(start);
    o.stop(start + attack + decay + 0.05);
  }

  burst(filterType, freq, peak, attack, decay, q = 1) {
    const src = this.noiseSource();
    const f = this.ctx.createBiquadFilter();
    f.type = filterType;
    f.frequency.value = freq;
    f.Q.value = q;
    src.connect(f).connect(this.envGain(peak, attack, decay));
    src.start(this.t, Math.random());
    src.stop(this.t + attack + decay + 0.05);
  }

  // ---------- ambience ----------

  startAmbient() {
    if (!this.ctx) return;
    this.stopAmbient();
    const wind = this.noiseSource(true);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 380;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.1;
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 0.08;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 0.06;
    lfo.connect(lfoGain).connect(gain.gain);
    wind.connect(lp).connect(gain).connect(this.master);
    wind.start();
    lfo.start();
    this.loops.wind = [wind, lfo];
    this.setBirds(false); // winter: no birds
  }

  stopAmbient() {
    for (const nodes of Object.values(this.loops)) nodes.forEach((n) => { try { n.stop(); } catch { /* not started */ } });
    this.loops = {};
    this.setBirds(false);
    this.heartbeat = 0;
  }

  setBirds(on) {
    this.birdsOn = on;
    clearTimeout(this.birdTimer);
    if (!on || !this.ctx) return;
    const chirp = () => {
      if (!this.birdsOn) return;
      const base = 2200 + Math.random() * 1500;
      for (let i = 0; i < 2 + Math.floor(Math.random() * 3); i++) {
        this.tone('sine', base, base * 1.3, 0.025, 0.01, 0.07, this.t + i * 0.12);
      }
      this.birdTimer = setTimeout(chirp, 1500 + Math.random() * 4000);
    };
    chirp();
  }

  generator(on) {
    if (!this.ctx) return;
    if (!on) return;
    const o1 = this.ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 55;
    const o2 = this.ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = 110;
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 260;
    const g = this.ctx.createGain(); g.gain.value = 0;
    o1.connect(lp); o2.connect(lp); lp.connect(g).connect(this.master);
    o1.start(); o2.start();
    this.loops.generator = [o1, o2];
    this.generatorGain = g;
  }

  // Volume falls off with distance from the generator.
  setGeneratorDistance(d) {
    if (this.generatorGain) this.generatorGain.gain.value = Math.max(0, 0.05 * (1 - d / 30));
  }

  // ---------- one-shots ----------

  footstep(sprint) {
    if (!this.ctx) return;
    this.burst('bandpass', 350 + Math.random() * 150, sprint ? 0.2 : 0.12, 0.005, 0.08, 1.2);
  }

  entityStep(volume) {
    if (!this.ctx || volume <= 0.01) return;
    this.tone('sine', 70, 30, 0.4 * volume, 0.01, 0.3);
    this.burst('lowpass', 200, 0.2 * volume, 0.005, 0.2);
  }

  stinger() {
    if (!this.ctx) return;
    const start = this.t;
    for (const f of [110, 116.5, 155.6, 233]) {
      const o = this.ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(200, start);
      lp.frequency.exponentialRampToValueAtTime(2400, start + 1.5);
      o.connect(lp).connect(this.envGain(0.07, 0.4, 2.2, start));
      o.start(start);
      o.stop(start + 3);
    }
  }

  scream() {
    if (!this.ctx) return;
    this.tone('sawtooth', 900, 140, 0.35, 0.02, 1.1);
    this.tone('square', 1300, 200, 0.12, 0.02, 0.9);
    this.burst('highpass', 1500, 0.4, 0.01, 0.9);
  }

  distantScream() {
    if (!this.ctx) return;
    this.tone('sawtooth', 700, 300, 0.06, 0.05, 1.2);
  }

  hiss() {
    if (!this.ctx) return;
    this.burst('highpass', 3000, 0.25, 0.02, 1.2);
    this.tone('sawtooth', 220, 90, 0.08, 0.02, 1.0);
  }

  radio() {
    if (!this.ctx) return;
    this.burst('bandpass', 1800, 0.15, 0.01, 0.5, 3);
  }

  // Road flare igniting: a crackling hiss
  flare() {
    if (!this.ctx) return;
    this.burst('highpass', 2200, 0.25, 0.02, 1.6);
    this.burst('bandpass', 900, 0.12, 0.05, 2.5, 0.8);
  }

  throwSound() {
    if (!this.ctx) return;
    this.burst('bandpass', 600, 0.1, 0.01, 0.15, 2);
  }

  // Noisemaker beep (volume by distance)
  beep(volume) {
    if (!this.ctx || volume <= 0.01) return;
    this.tone('square', 1760, null, 0.06 * volume, 0.005, 0.08);
  }

  blip() {
    if (!this.ctx) return;
    this.tone('square', 660, 990, 0.05, 0.005, 0.12);
  }

  // ---------- Grove Town ----------

  // The curfew siren: a slow rising/falling wail over the whole town.
  siren(seconds = 9) {
    if (!this.ctx) return;
    const start = this.t;
    for (const [type, mul, vol] of [['sawtooth', 1, 0.05], ['triangle', 1.5, 0.05]]) {
      const o = this.ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(220 * mul, start);
      for (let k = 0; k < seconds / 3; k++) {
        o.frequency.linearRampToValueAtTime(520 * mul, start + k * 3 + 1.6);
        o.frequency.linearRampToValueAtTime(260 * mul, start + k * 3 + 3);
      }
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1400;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0, start);
      g.gain.linearRampToValueAtTime(vol, start + 1);
      g.gain.setValueAtTime(vol, start + seconds - 1.5);
      g.gain.linearRampToValueAtTime(0, start + seconds);
      o.connect(lp).connect(g).connect(this.master);
      o.start(start);
      o.stop(start + seconds + 0.1);
    }
  }

  // Walkie-talkie squelch at the start/end of a transmission
  walkie() {
    if (!this.ctx) return;
    this.burst('bandpass', 2200, 0.12, 0.005, 0.25, 2);
    this.tone('square', 1200, 900, 0.02, 0.005, 0.08);
  }

  knock() {
    if (!this.ctx) return;
    for (let i = 0; i < 3; i++) {
      this.tone('sine', 120, 70, 0.3, 0.003, 0.12, this.t + i * 0.22);
      this.burst('lowpass', 500, 0.15, 0.002, 0.08);
    }
  }

  door(open = true) {
    if (!this.ctx) return;
    this.tone('sawtooth', open ? 180 : 140, open ? 120 : 90, 0.04, 0.05, 0.5);
    if (!open) this.burst('lowpass', 300, 0.3, 0.003, 0.2);
  }

  paper() {
    if (!this.ctx) return;
    this.burst('highpass', 2500, 0.12, 0.01, 0.25);
  }

  shout() {
    if (!this.ctx) return;
    this.tone('sawtooth', 260, 180, 0.12, 0.02, 0.45);
    this.burst('bandpass', 800, 0.1, 0.02, 0.4, 1.5);
  }

  // Called every frame: handles the heartbeat rhythm.
  update(dt) {
    if (!this.ctx || this.heartbeat <= 0.02) return;
    this.beatTimer -= dt;
    if (this.beatTimer <= 0) {
      this.beatTimer = 1.1 - this.heartbeat * 0.6;
      const v = 0.15 + this.heartbeat * 0.35;
      this.tone('sine', 60, 40, v, 0.01, 0.15);
      this.tone('sine', 55, 35, v * 0.7, 0.01, 0.15, this.t + 0.22);
    }
  }
}
