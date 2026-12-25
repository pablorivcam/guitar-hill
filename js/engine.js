// Reglas del juego: aciertos, púa, HOPO, sostenidos, multiplicador, Bueu Power y rock.
const WINDOW = 0.1, LENIENCY = 0.06, CHORD = 0.09;

export class Engine {
  constructor(song, chart, opts, on) {
    this.song = song; this.chart = chart; this.opts = opts; this.on = on;
    this.notes = chart.notes.map(n => ({ ...n, state: 0 })); // 0 pendiente · 1 acertada · 2 fallada
    this.phrases = chart.phrases.map(p => ({ ...p }));
    this.head = 0; this.held = 0; this.press = [-9, -9, -9, -9, -9]; this.time = -9;
    this.score = 0; this.streak = 0; this.best = 0; this.hits = 0; this.rock = 0.5;
    this.sp = 0; this.spOn = false; this.strum = null; this.lastTap = -9; this.lastHit = null; this.whammy = false;
    this.active = []; this.failed = false; this.done = false;
    const beat = 60 / song.bpm; this.beat = beat;
    this.base = this.notes.reduce((s, n) => s + 50 * n.lanes.length + 25 * n.beats * n.lanes.length, 0);
    this.endAt = this.notes[this.notes.length - 1].end + 2.2; if (song.final > this.endAt) this.endAt = song.final; // coda sin notas
  }
  get mult() { return Math.min(4, 1 + Math.floor(this.streak / 10)); }
  get total() { return this.mult * (this.spOn ? 2 : 1); }
  get stars() { const r = this.score / this.base; return r >= 2.8 ? 5 : r >= 2 ? 4 : r >= 1.2 ? 3 : r >= .5 ? 2 : 1; }

  *window(t) {
    for (let i = this.head; i < this.notes.length; i++) {
      const n = this.notes[i]; if (n.t > t + WINDOW) return;
      if (n.state === 0 && n.t >= t - WINDOW) yield n;
    }
  }
  // Notas sueltas: manda el traste más agudo pulsado (se puede anclar por debajo). Acordes: exactos.
  frets(n, held = this.held) {
    for (const s of this.active) if (!(s.mask & n.mask)) held &= ~s.mask;
    if (n.lanes.length > 1) return held === n.mask;
    return held >= n.mask && held < n.mask * 2;
  }

  fret(lane, down, t) {
    if (this.done) return;
    const bit = 1 << lane, was = this.held;
    this.held = down ? was | bit : was & ~bit;
    if (was === this.held) return;
    if (down) this.press[lane] = t;
    this.on.fret?.(lane, down);
    if (!down) for (const s of [...this.active]) if (s.mask & bit) this.release(s, t);
    if (this.opts.direct) { if (down) this.tap(lane, t); return; }
    if (this.strum !== null) { const n = this.find(t); if (n) { this.strum = null; this.hit(n, t); return; } }
    // Hammer-on / pull-off: basta con cambiar de traste si la nota anterior se acertó.
    if (this.streak > 0) {
      const n = this.window(t).next().value;
      if (n?.hopo && this.frets(n)) { this.hit(n, t); this.lastTap = t; }
    }
  }
  find(t) { for (const n of this.window(t)) if (this.frets(n)) return n; return null; }

  pick(t) {
    if (this.done || this.opts.direct) return;
    const n = this.find(t);
    if (n) { this.strum = null; this.hit(n, t); }
    else if (t - this.lastTap < .12) this.lastTap = -9; // púa sobrante justo tras un HOPO
    else { if (this.strum !== null) this.over(); this.strum = t; }
  }
  // Modo directo: el traste es la nota; los acordes se completan en unas centésimas.
  tap(lane, t) {
    const bit = 1 << lane; let any = false;
    for (const n of this.window(t)) {
      if (!(n.mask & bit)) continue;
      any = true;
      if (n.lanes.every(l => this.held >> l & 1 && t - this.press[l] <= CHORD)) return this.hit(n, t);
      break;
    }
    if (!any) this.over();
  }

  hit(n, t) {
    for (const s of [...this.active]) if (t < s.end - .05) this.release(s, t); else this.finish(s);
    n.state = 1; this.hits++; this.streak++; this.best = Math.max(this.best, this.streak); this.lastHit = n;
    this.score += 50 * n.lanes.length * this.total;
    this.rock = Math.min(1, this.rock + (this.spOn ? .03 : .012));
    if (n.beats) { n.from = Math.max(t, n.t); n.holding = true; this.active.push(n); }
    if (n.sp >= 0) {
      const p = this.phrases[n.sp];
      if (!p.failed && ++p.hit === p.total) { this.gain(.25); this.on.phrase?.(this.sp); }
    }
    this.on.hit?.(n);
    if (this.streak === 50 || this.streak % 100 === 0) this.on.streak?.(this.streak);
  }
  gain(v) { const a = this.sp; this.sp = Math.min(1, a + v); if (a < .5 && this.sp >= .5 && !this.spOn) this.on.ready?.(); }
  finish(n) { n.holding = false; n.complete = true; this.active = this.active.filter(s => s !== n); }
  release(n, t) { n.holding = false; n.dropAt = t; this.active = this.active.filter(s => s !== n); if (n.end - t < .15) n.complete = true; }
  punish(v) {
    const lost = this.streak; this.streak = 0; this.on.miss?.(lost);
    this.rock = Math.max(0, this.rock - v);
    if (this.rock <= 0 && !this.opts.noFail && !this.failed) { this.failed = this.done = true; this.on.fail?.(); }
  }
  over() {
    if (this.head >= this.notes.length && !this.active.length) return; // tras la última nota ya no se penaliza
    for (const s of [...this.active]) this.release(s, this.time); const n = this.window(this.time).next().value; if (n?.sp >= 0) this.phrases[n.sp].failed = true; this.punish(.018);
  }
  miss(n) { n.state = 2; if (n.sp >= 0) this.phrases[n.sp].failed = true; this.punish(.028); }

  power() { if (this.sp >= .5 && !this.spOn && !this.done) { this.spOn = true; this.on.power?.(true); } }

  update(t) {
    const dt = Math.min(.1, Math.max(0, t - this.time)); this.time = t;
    if (this.done) return;
    if (this.opts.auto) this.bot(t);
    if (this.strum !== null && t - this.strum > LENIENCY) { this.strum = null; this.over(); }
    while (this.head < this.notes.length) {
      const n = this.notes[this.head];
      if (n.state === 0) { if (n.t < t - WINDOW) this.miss(n); else break; }
      this.head++;
      if (this.done) return;
    }
    for (const s of [...this.active]) {
      const to = Math.min(t, s.end), d = Math.max(0, to - s.from); s.from = Math.max(s.from, to);
      this.score += 25 * d / this.beat * s.lanes.length * this.total;
      if (this.whammy && s.sp >= 0 && !this.phrases[s.sp].failed) this.gain(d / this.beat / 32);
      if (t >= s.end) this.finish(s);
    }
    if (this.spOn) { this.sp -= dt / this.beat / 32; if (this.sp <= 0) { this.sp = 0; this.spOn = false; this.on.power?.(false); } }
    if (t > this.endAt) { this.done = true; this.on.end?.(); }
  }
  // Piloto automático para la demostración del menú.
  bot(t) {
    for (let i = this.head; i < this.notes.length; i++) {
      const n = this.notes[i]; if (n.t > t) break;
      if (n.state === 0) { for (const l of n.lanes) this.on.fret?.(l, true); this.hit(n, t); n.up = Math.max(n.end, n.t + .09); (this.ups ||= []).push(n); }
    }
    this.ups = (this.ups || []).filter(n => { if (t < n.up) return true; for (const l of n.lanes) this.on.fret?.(l, false); return false; });
  }
  result() {
    return { score: Math.round(this.score), stars: this.stars, pct: Math.floor(this.hits / this.notes.length * 100), best: this.best, hits: this.hits, total: this.notes.length };
  }
}
