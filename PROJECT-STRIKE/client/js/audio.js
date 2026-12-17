// Audio : sons synthétisés avec la Web Audio API (aucun fichier à télécharger, aucune licence à vérifier).
// Les sons de l'adversaire sont positionnés dans l'espace 3D (PannerNode HRTF).
export class AudioEngine {
  constructor() { this.ctx = null; this.musicTimer = null; }

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain(); this.sfx = ctx.createGain(); this.music = ctx.createGain();
    this.sfx.connect(this.master); this.music.connect(this.master); this.master.connect(ctx.destination);
    const len = ctx.sampleRate;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    if (this.pending) this.setVolumes(this.pending);
  }

  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }

  setVolumes(s) {
    this.pending = s;
    if (!this.ctx) return;
    this.master.gain.value = s.volMaster;
    this.sfx.gain.value = s.volSfx;
    this.music.gain.value = s.volMusic * 0.5;
  }

  setListener(p, f, u) {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    if (l.positionX) {
      l.positionX.value = p.x; l.positionY.value = p.y; l.positionZ.value = p.z;
      l.forwardX.value = f.x; l.forwardY.value = f.y; l.forwardZ.value = f.z;
      l.upX.value = u.x; l.upY.value = u.y; l.upZ.value = u.z;
    } else {
      l.setPosition(p.x, p.y, p.z);
      l.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z);
    }
  }

  _dest(pos) {
    if (!pos) return this.sfx;
    const p = this.ctx.createPanner();
    p.panningModel = 'HRTF'; p.distanceModel = 'inverse';
    p.refDistance = 3; p.rolloffFactor = 1.3; p.maxDistance = 120;
    if (p.positionX) { p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z; }
    else p.setPosition(pos.x, pos.y, pos.z);
    p.connect(this.sfx);
    return p;
  }

  _tone(dest, type, f0, f1, dur, vol, delay = 0) {
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest);
    o.start(t); o.stop(t + dur + 0.02);
  }

  _noise(dest, dur, vol, freq, type = 'lowpass', delay = 0) {
    const t = this.ctx.currentTime + delay;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(dest);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
  }

  play(name, pos) {
    if (!this.ctx) return;
    const d = this._dest(pos);
    switch (name) {
      case 'shot_pistol': this._noise(d, 0.09, 0.7, 2400, 'bandpass'); this._tone(d, 'square', 200, 60, 0.09, 0.35); break;
      case 'shot_rifle': this._noise(d, 0.13, 0.8, 3200); this._tone(d, 'sawtooth', 130, 40, 0.12, 0.4); break;
      case 'shot_sniper': this._noise(d, 0.4, 1, 2200); this._tone(d, 'sawtooth', 90, 25, 0.35, 0.6); break;
      case 'knife': this._noise(d, 0.14, 0.4, 3000, 'highpass'); break;
      case 'reload': this._noise(d, 0.04, 0.6, 1800, 'bandpass'); this._noise(d, 0.05, 0.6, 1200, 'bandpass', 0.35); this._tone(d, 'square', 500, 300, 0.05, 0.15, 0.7); break;
      case 'empty': this._tone(d, 'square', 900, 700, 0.04, 0.2); break;
      case 'hit': this._tone(d, 'sine', 900, 600, 0.07, 0.35); break;
      case 'headshot': this._tone(d, 'sine', 1600, 1200, 0.1, 0.4); this._tone(d, 'triangle', 800, 500, 0.12, 0.25); break;
      case 'hurt': this._tone(d, 'sawtooth', 180, 90, 0.18, 0.4); this._noise(d, 0.12, 0.4, 900); break;
      case 'kill': this._tone(d, 'triangle', 600, 600, 0.1, 0.35); this._tone(d, 'triangle', 900, 900, 0.18, 0.35, 0.1); break;
      case 'step': this._noise(d, 0.06, 0.22, 500); break;
      case 'jump': this._tone(d, 'sine', 200, 380, 0.12, 0.15); break;
      case 'land': this._noise(d, 0.1, 0.35, 350); break;
      case 'ability_phantom': this._tone(d, 'sawtooth', 200, 900, 0.4, 0.3); break;
      case 'ability_volt': this._noise(d, 0.4, 0.5, 4000, 'highpass'); this._tone(d, 'square', 1200, 200, 0.4, 0.25); break;
      case 'ability_shade': this._noise(d, 0.6, 0.5, 700); break;
      case 'ability_medic': this._tone(d, 'sine', 500, 900, 0.25, 0.3); this._tone(d, 'sine', 700, 1200, 0.25, 0.3, 0.15); break;
      case 'beep': this._tone(d, 'sine', 800, 800, 0.1, 0.25); break;
      case 'go': this._tone(d, 'sine', 1200, 1200, 0.3, 0.3); break;
      case 'click': this._tone(d, 'square', 700, 500, 0.03, 0.12); break;
      case 'victory': [523, 659, 784, 1047].forEach((f, i) => this._tone(d, 'triangle', f, f, 0.3, 0.3, i * 0.14)); break;
      case 'defeat': [440, 370, 311, 247].forEach((f, i) => this._tone(d, 'sawtooth', f, f * 0.98, 0.35, 0.22, i * 0.2)); break;
    }
  }

  startMusic() { // musique d'ambiance facultative : nappe synthétique lente
    if (!this.ctx || this.musicTimer) return;
    const chords = [[110, 165, 220], [98, 147, 196], [87.3, 130.8, 174.6], [98, 147, 196]];
    let i = 0;
    const play = () => {
      const t = this.ctx.currentTime;
      for (const f of chords[i++ % chords.length]) {
        const o = this.ctx.createOscillator(), g = this.ctx.createGain();
        o.type = 'triangle'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.1, t + 1.5);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 5);
        o.connect(g).connect(this.music);
        o.start(t); o.stop(t + 5.1);
      }
    };
    play();
    this.musicTimer = setInterval(play, 4000);
  }

  stopMusic() { clearInterval(this.musicTimer); this.musicTimer = null; }
}
