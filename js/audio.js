// Reproducción, reloj de la canción y efectos sintetizados.
const cheer = fetch('assets/aplausos.mp3').then(r => { if (!r.ok) throw new Error('Sin aplausos'); return r.arrayBuffer(); });
cheer.catch(() => {});

export const audio = {
  ctx: null, buffer: null, src: null, startAt: 0, from: 0, playing: false, smooth: 0, last: 0,

  init() {
    if (this.ctx) { this.resume(); return; }
    const c = this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    this.filter = new BiquadFilterNode(c, { type: 'lowpass', frequency: 20000, Q: .5 });
    this.duck = new GainNode(c); this.music = new GainNode(c); this.fx = new GainNode(c);
    this.analyser = new AnalyserNode(c, { fftSize: 512, smoothingTimeConstant: .6 });
    this.bins = new Uint8Array(this.analyser.frequencyBinCount);
    this.filter.connect(this.duck).connect(this.music).connect(this.analyser).connect(c.destination);
    this.fx.connect(c.destination);
    const n = this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate), d = n.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.volumes(this.vm ?? .9, this.vf ?? .6);
    this.resume();
  },
  resume() { if (this.ctx?.state === 'suspended') this.ctx.resume().catch(() => {}); },
  volumes(m, f) { this.vm = m; this.vf = f; if (this.ctx) { this.music.gain.value = m * m; this.fx.gain.value = f * f; } },

  play(buffer, from = 0, { fade = 0, vol = 1 } = {}) {
    this.stop();
    const c = this.ctx, s = this.src = new AudioBufferSourceNode(c, { buffer });
    s.connect(this.filter);
    const lead = Math.max(0, -from);
    this.startAt = c.currentTime + .06 + lead; this.from = Math.max(0, from);
    this.duck.gain.cancelScheduledValues(0); this.filter.frequency.cancelScheduledValues(0);
    this.filter.frequency.value = 20000;
    if (fade) { this.duck.gain.setValueAtTime(0, c.currentTime); this.duck.gain.linearRampToValueAtTime(vol, c.currentTime + fade); }
    else this.duck.gain.setValueAtTime(vol, c.currentTime);
    s.start(this.startAt, this.from);
    this.playing = true; this.smooth = this.raw(); this.last = performance.now();
  },
  level(v) { const t = this.ctx.currentTime, g = this.duck.gain; g.cancelScheduledValues(t); g.setTargetAtTime(v, t, .25); },
  stop() { try { this.src?.stop(); } catch {} this.src?.disconnect(); this.src = null; this.playing = false; },
  raw() { return this.ctx.currentTime - this.startAt + this.from - (this.ctx.outputLatency || this.ctx.baseLatency || 0); },
  // El reloj de audio avanza a saltos: se interpola con el del sistema y se corrige poco a poco.
  time() {
    if (!this.playing) return this.smooth;
    const now = performance.now(), r = this.raw();
    if (this.ctx.state === 'running') this.smooth += (now - this.last) / 1000;
    this.last = now;
    const e = r - this.smooth;
    this.smooth = Math.abs(e) > .06 ? r : this.smooth + e * .08;
    return this.smooth;
  },
  energy() {
    if (!this.ctx || !this.playing) return 0;
    this.analyser.getByteFrequencyData(this.bins);
    let s = 0; for (let i = 0; i < 5; i++) s += this.bins[i]; return s / 1275;
  },
  // Al fallar, la música se apaga un instante, como si la guitarra dejara de sonar.
  choke() {
    const t = this.ctx.currentTime, f = this.filter.frequency, g = this.duck.gain;
    f.cancelScheduledValues(t); f.setTargetAtTime(700, t, .012); f.setTargetAtTime(20000, t + .2, .08);
    g.cancelScheduledValues(t); g.setTargetAtTime(.6, t, .012); g.setTargetAtTime(1, t + .2, .06);
  },
  collapse() {
    if (!this.src) return; const t = this.ctx.currentTime;
    this.src.playbackRate.setValueAtTime(1, t); this.src.playbackRate.linearRampToValueAtTime(.25, t + 1.5);
    this.duck.gain.cancelScheduledValues(t); this.duck.gain.setTargetAtTime(0, t + .7, .3);
  },
  tone(type, f0, f1, dur, vol, at = 0) {
    if (!this.ctx) return; const t = this.ctx.currentTime + at;
    const o = new OscillatorNode(this.ctx, { type, frequency: f0 }), g = new GainNode(this.ctx, { gain: 0 });
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0008, t + dur);
    o.connect(g).connect(this.fx); o.start(t); o.stop(t + dur);
  },
  hiss(f0, f1, dur, vol, Q = 1, at = 0) {
    if (!this.ctx) return; const t = this.ctx.currentTime + at;
    const s = new AudioBufferSourceNode(this.ctx, { buffer: this.noise, loop: true }), b = new BiquadFilterNode(this.ctx, { type: 'bandpass', frequency: f0, Q }), g = new GainNode(this.ctx, { gain: 0 });
    b.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0008, t + dur);
    s.connect(b).connect(g).connect(this.fx); s.start(t, Math.random() * .5); s.stop(t + dur);
  },
  miss() { const f = 90 + Math.random() * 60; this.tone('sawtooth', f, f * .7, .11, .35); this.hiss(1800, 500, .09, .5, 3); },
  click() { this.hiss(3400, 2200, .025, .55, 5); this.tone('triangle', 1900, 900, .03, .22); },
  // Ovación grabada: dos segundos con el fundido final ya incluido en el archivo.
  async applause(vol = .8) {
    if (!this.ctx) return; const c = this.ctx, turn = this.clapTurn = (this.clapTurn || 0) + 1;
    try { this.claps ||= await c.decodeAudioData((await cheer).slice(0)); } catch { return; }
    if (turn !== this.clapTurn) return;
    const t = c.currentTime, old = this.clapping;
    if (old) { old.g.gain.cancelScheduledValues(t); old.g.gain.setTargetAtTime(0, t, .1); old.s.stop(t + .6); }
    const s = new AudioBufferSourceNode(c, { buffer: this.claps }), g = new GainNode(c, { gain: vol });
    s.connect(g).connect(this.fx); s.start(t); this.clapping = { s, g };
    s.onended = () => { if (this.clapping?.s === s) this.clapping = null; };
  },
  move() { this.hiss(2600, 1200, .05, .35, 2); },
  ok() { this.tone('sawtooth', 82, 80, .5, .3); this.tone('sawtooth', 123.5, 122, .5, .25); this.hiss(3000, 400, .2, .4); },
  power() { this.hiss(300, 6000, .8, .9, 1.5); this.tone('sawtooth', 110, 880, .7, .2); },
  ready() { [440, 660, 880].forEach((f, i) => this.tone('triangle', f, f, .25, .3, i * .07)); },
  tick(hi) { this.tone('square', hi ? 1500 : 1000, hi ? 1500 : 1000, .05, .3); },
};
