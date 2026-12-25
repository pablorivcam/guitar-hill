// Lectura de MIDI y conversión a pistas jugables (5 trastes, 4 dificultades).

export const DIFFS = [
  { id: 'facil',   nombre: 'Fácil',   lanes: 3, gap: 0.95, chords: 0, base: 60 },
  { id: 'medio',   nombre: 'Medio',   lanes: 4, gap: 0.48, chords: 1, base: 72 },
  { id: 'dificil', nombre: 'Difícil', lanes: 5, gap: 0.48, chords: 2, base: 84 },
  { id: 'experto', nombre: 'Experto', lanes: 5, gap: 0,    chords: 3, base: 96 },
];

export function parseMidi(buffer) {
  const d = new DataView(buffer);
  let p = 0;
  const str = n => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(d.getUint8(p++)); return s; };
  const u32 = () => { const v = d.getUint32(p); p += 4; return v; };
  const u16 = () => { const v = d.getUint16(p); p += 2; return v; };
  const vlq = () => { let v = 0, b; do { b = d.getUint8(p++); v = v * 128 + (b & 127); } while (b & 128); return v; };

  if (buffer.byteLength < 14 || str(4) !== 'MThd') throw new Error('El archivo no es un MIDI válido.');
  const hl = u32(); u16(); const nt = u16(), tpq = u16(); p = 8 + hl;
  if (tpq & 0x8000) throw new Error('Los MIDI con tiempo SMPTE no son compatibles.');
  const tempos = [], sigs = [], tracks = [];

  for (let k = 0; k < nt && p + 8 <= d.byteLength; k++) {
    const id = str(4), end = Math.min(u32() + p, d.byteLength);
    if (id !== 'MTrk') { p = end; continue; }
    const tr = { name: '', notes: [], drums: false }, on = new Map();
    let tick = 0, st = 0;
    while (p < end) {
      tick += vlq();
      const b = d.getUint8(p);
      if (b === 0xff) {
        p++; const type = d.getUint8(p++), len = vlq(), q = p;
        if (type === 0x51) tempos.push({ tick, us: (d.getUint8(q) << 16) | (d.getUint8(q + 1) << 8) | d.getUint8(q + 2) });
        else if (type === 0x58) sigs.push({ tick, num: d.getUint8(q), den: 2 ** d.getUint8(q + 1) });
        else if (type === 0x03) tr.name = str(len);
        p = q + len;
        continue;
      }
      if (b === 0xf0 || b === 0xf7) { p++; const len = vlq(); p += len; continue; }
      if (b & 128) { st = b; p++; }
      const hi = st & 0xf0, ch = st & 15, a = d.getUint8(p++), v = hi === 0xc0 || hi === 0xd0 ? 0 : d.getUint8(p++);
      if (hi !== 0x90 && hi !== 0x80) continue;
      const key = ch * 128 + a, open = on.get(key);
      if (open) { open.len = tick - open.tick; on.delete(key); }
      if (hi === 0x90 && v > 0) {
        const n = { tick, len: 0, pitch: a, vel: v };
        on.set(key, n); tr.notes.push(n);
        if (ch === 9) tr.drums = true;
      }
    }
    p = end;
    tracks.push(tr);
  }
  tempos.sort((a, b) => a.tick - b.tick);
  if (!tempos.length || tempos[0].tick > 0) tempos.unshift({ tick: 0, us: 500000 });
  if (!sigs.length) sigs.push({ tick: 0, num: 4, den: 4 });
  return { tpq, tempos, sigs, tracks };
}

// Muchos editores redondean el tempo; `bpm` lo corrige y `offset` alinea el primer pulso con el audio.
export function makeClock(midi, bpm, offset = 0) {
  // El bpm indicado corrige el tempo inicial. Los demás cambios de tempo se conservan, redondeados si el MIDI los
  // guardó con imprecisión (190,48 por 190).
  const us0 = midi.tempos[0].us, fix = us => {
    if (!bpm) return us; if (us === us0) return 60e6 / bpm;
    const v = 60e6 / us, r = Math.round(v); return Math.abs(v - r) / v < .004 ? 60e6 / r : us;
  };
  const segs = []; let sec = offset;
  midi.tempos.forEach((t, i) => {
    if (i) { const s = segs[i - 1]; sec = s.sec + (t.tick - s.tick) * s.spt; }
    segs.push({ tick: t.tick, sec, spt: fix(t.us) / 1e6 / midi.tpq });
  });
  return tick => {
    let i = segs.length - 1; while (i > 0 && segs[i].tick > tick) i--;
    return segs[i].sec + (tick - segs[i].tick) * segs[i].spt;
  };
}

export const midiBpm = midi => 60e6 / midi.tempos[0].us;

// Pista a tocar: la de guitarra si se reconoce por nombre; si no, la que tenga más notas.
export function pickTrack(midi) {
  const c = midi.tracks.map((t, i) => ({ t, i })).filter(o => o.t.notes.length);
  if (!c.length) throw new Error('El MIDI no contiene notas.');
  const rank = ({ t }) => (/^PART GUITAR$/i.test(t.name.trim()) ? 1e7 : 0) + (/guit/i.test(t.name) ? 1e6 : 0)
    - (t.drums ? 5e6 : 0) - (/bass|baixo|bajo|drum|bater/i.test(t.name) ? 5e5 : 0) + t.notes.length;
  return c.sort((a, b) => rank(b) - rank(a))[0].i;
}

function groupNotes(notes, tol) {
  const s = [...notes].sort((a, b) => a.tick - b.tick || a.pitch - b.pitch), g = [];
  for (const n of s) {
    const l = g[g.length - 1];
    if (l && n.tick - l.tick <= tol) { l.p.push(n.pitch); l.len = Math.max(l.len, n.len); }
    else g.push({ tick: n.tick, len: n.len, p: [n.pitch] });
  }
  return g;
}

// Asigna trastes siguiendo el contorno melódico: misma nota, mismo traste; si sube, sube.
function mapLanes(groups, lanes, chords, tpq) {
  const out = [], phrase = tpq * 16;
  let i = 0, prev = null;
  while (i < groups.length) {
    const bar = Math.floor(groups[i].tick / phrase); let j = i;
    while (j < groups.length && Math.floor(groups[j].tick / phrase) === bar) j++;
    const seg = groups.slice(i, j);
    const sizes = seg.map(g => {
      const n = new Set(g.p).size;
      if (n < 2 || !chords) return 1;
      if (chords === 1) return g.len >= tpq ? 2 : 1;
      return n >= 3 && chords === 3 && g.len >= tpq * 2 ? 3 : 2;
    });
    const uniq = [...new Set(seg.map(g => g.p[0]))].sort((a, b) => a - b);
    const target = q => uniq.length === 1 ? (q % 2) : uniq.indexOf(q) * (lanes - 1) / (uniq.length - 1);
    let cost = null; const back = [];
    seg.forEach((g, k) => {
      const q = g.p[0], pq = k ? seg[k - 1].p[0] : prev?.pitch, row = [], from = [];
      const span = sizes[k] === 1 ? 0 : sizes[k] === 3 ? 2 : (g.p.length >= 3 && lanes > 3 ? 2 : 1);
      for (let l = 0; l < lanes; l++) {
        const own = l + span > lanes - 1 ? 1e6 : 0.6 * Math.abs(l - Math.min(target(q), lanes - 1 - span));
        let best = Infinity, bi = 0;
        for (let m = 0; m < lanes; m++) {
          const c0 = cost ? cost[m] : prev ? (m === prev.lane ? 0 : 50) : 0;
          let c = c0;
          if (pq !== undefined) {
            const dp = Math.sign(q - pq), dl = Math.sign(l - m);
            if (dp === 0) c += Math.abs(l - m) * 4;
            else if (dl === 0) c += 5; else if (dl !== dp) c += 3;
            else c += 0.3 * Math.abs(Math.abs(l - m) - Math.min(3, Math.ceil(Math.abs(q - pq) / 3)));
          }
          if (c < best) { best = c; bi = m; }
        }
        row.push(best + own); from.push(bi);
      }
      cost = row; back.push(from);
      g.span = span; g.size = sizes[k];
    });
    let l = cost.indexOf(Math.min(...cost));
    const path = []; for (let k = seg.length - 1; k >= 0; k--) { path[k] = l; l = back[k][l]; }
    seg.forEach((g, k) => {
      const a = path[k];
      out.push({ ...g, lanes: g.size === 1 ? [a] : g.size === 3 ? [a, a + 1, a + 2] : [a, a + g.span] });
    });
    prev = { lane: path[path.length - 1], pitch: seg[seg.length - 1].p[0] };
    i = j;
  }
  return out;
}

// Quita notas para las dificultades bajas conservando las que caen en tiempos fuertes.
function thin(groups, gap, tpq, barTicks) {
  if (!gap) return groups;
  const w = g => { const r = g.tick % barTicks; return r === 0 ? 5 : r % (tpq * 2) === 0 ? 4 : r % tpq === 0 ? 3 : r % (tpq / 2) === 0 ? 2 : 1; };
  const order = groups.map((g, i) => i).sort((a, b) => w(groups[b]) - w(groups[a]) || a - b), keep = new Uint8Array(groups.length);
  for (const i of order) {
    let ok = true;
    for (const dir of [-1, 1]) for (let k = i + dir; ok && groups[k] && Math.abs(groups[k].tick - groups[i].tick) < gap * tpq; k += dir) if (keep[k]) ok = false;
    if (ok) keep[i] = 1;
  }
  return groups.filter((_, i) => keep[i]);
}

export function buildCharts(midi, trackIndex, clock) {
  const { tpq } = midi, tr = midi.tracks[trackIndex], sig = midi.sigs[0], barTicks = tpq * 4 * sig.num / sig.den;
  const native = /^PART GUITAR$/i.test(tr.name.trim()); // pistas ya creadas para Guitar Hero
  const all = native ? null : groupNotes(tr.notes, tpq / 16);
  const charts = {};
  for (const D of DIFFS) {
    let g;
    if (native) {
      g = groupNotes(tr.notes.filter(n => n.pitch >= D.base && n.pitch < D.base + 5), 2)
        .map(o => ({ ...o, lanes: [...new Set(o.p.map(x => x - D.base))] }));
      if (!g.length) continue;
    } else {
      g = mapLanes(thin(all, D.gap, tpq, barTicks).map(o => ({ ...o })), D.lanes, D.chords, tpq);
    }
    const notes = g.map((o, i) => {
      const next = g[i + 1], prev = g[i - 1];
      let len = o.len; if (next) len = Math.min(len, next.tick - o.tick - tpq / 4);
      if (len < tpq * 0.7) len = 0;
      const t = clock(o.tick);
      return {
        t, end: clock(o.tick + len), beats: len / tpq, tick: o.tick, lanes: o.lanes,
        mask: o.lanes.reduce((m, l) => m | 1 << l, 0),
        hopo: !!prev && o.lanes.length === 1 && o.tick - prev.tick <= tpq * 0.36 && !(prev.lanes.length === 1 && prev.lanes[0] === o.lanes[0]),
        sp: -1, state: 0,
      };
    });
    // Frases de Bueu Power: dos compases de cada ocho.
    const phrases = [];
    for (let b = 4; b * barTicks < notes[notes.length - 1].tick; b += 8) {
      const f = notes.filter(n => n.tick >= b * barTicks && n.tick < (b + 2) * barTicks);
      if (f.length < 3) continue;
      f.forEach(n => n.sp = phrases.length); phrases.push({ total: f.length, hit: 0, failed: false });
    }
    charts[D.id] = { diff: D, notes, phrases };
  }
  const lastTick = Math.max(...tr.notes.map(n => n.tick + n.len)), beats = [];
  const step = tpq * 4 / sig.den;
  for (let k = 0, i = 0; k <= lastTick + barTicks * 4; k += step, i++) beats.push({ t: clock(k), bar: i % sig.num === 0 });
  return { charts, beats, end: clock(lastTick) };
}

/* ---- Sincronía automática para canciones importadas ----
   Compara los ataques del audio con los del MIDI probando el tempo original y el entero más cercano. */
export function autoSync(audio, midi, trackIndex) {
  const step = Math.max(1, Math.round(audio.sampleRate / 11025)), sr = audio.sampleRate / step;
  const ch = audio.getChannelData(0), n = Math.floor(ch.length / step), W = 256, H = 64, fr = sr / H;
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < step; j++) s += ch[i * step + j]; x[i] = s / step; }
  // Energía por bandas con filtros de un polo: suficiente para detectar ataques y muy rápida.
  const F = Math.floor(n / H) - 1, flux = new Float32Array(F), cut = [0.08, 0.25, 0.6], lp = [0, 0, 0], prev = [0, 0, 0, 0];
  for (let f = 0; f < F; f++) {
    const e = [0, 0, 0, 0];
    for (let i = f * H; i < (f + 1) * H; i++) {
      let last = 0;
      for (let b = 0; b < 3; b++) { lp[b] += cut[b] * (x[i] - lp[b]); e[b] += (lp[b] - last) ** 2; last = lp[b]; }
      e[3] += (x[i] - last) ** 2;
    }
    for (let b = 0; b < 4; b++) { const v = Math.log(1 + 3000 * e[b] / H); flux[f] += Math.max(0, v - prev[b]); prev[b] = v * .6 + prev[b] * .4; }
  }
  const ticks = [...new Set(midi.tracks[trackIndex].notes.map(o => o.tick))];
  const raw = midiBpm(midi), cands = [...new Set([raw, Math.round(raw)])].filter(b => Math.abs(b - raw) / raw < 0.004);
  let best = { s: -1 };
  for (const bpm of cands) {
    const base = ticks.map(makeClock(midi, bpm, 0));
    for (let off = -0.25; off <= 0.25; off += 0.005) {
      let s = 0, c = 0;
      for (const t of base) { const i = Math.round((t + off) * fr); if (i > 0 && i < F - 1) { s += Math.max(flux[i], flux[i + 1], flux[i - 1]); c++; } }
      s = s / Math.max(c, 1) * (1 - Math.abs(off) * 0.05);
      if (s > best.s) best = { s, bpm, offset: off };
    }
  }
  // Ajuste fino: se promedia la envolvente alrededor de todas las notas y se busca la subida más brusca.
  const h = Math.round(audio.sampleRate * .0025), env = i => {
    if (i < 0 || (i + 1) * h >= ch.length) return null; let s = 0;
    for (let j = i * h + 1; j <= (i + 1) * h; j++) s += (ch[j] - ch[j - 1]) ** 2; return Math.log(1e-4 + Math.sqrt(s / h));
  };
  const K = 24, sum = new Float64Array(K * 2 + 1), at = ticks.map(makeClock(midi, best.bpm, best.offset)); let used = 0;
  for (const t of at) {
    const i0 = Math.round(t * audio.sampleRate / h), row = []; for (let k = -K; k <= K; k++) row.push(env(i0 + k));
    if (row.includes(null)) continue; row.forEach((v, k) => sum[k] += v); used++;
  }
  let fine = 0, top = 0;
  if (used > 8) for (let k = 4; k < K * 2 - 3; k++) { const d = sum[k + 1] + sum[k + 2] + sum[k + 3] - sum[k] - sum[k - 1] - sum[k - 2]; if (d > top) { top = d; fine = (k + 1 - K) * h / audio.sampleRate; } }
  return { bpm: Math.round(best.bpm * 1000) / 1000, offset: Math.round((best.offset + fine) * 1000) / 1000 };
}
