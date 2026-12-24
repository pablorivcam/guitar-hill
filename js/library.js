// Repertorio: los temas de songs/, listados en songs/songs.json (lo genera repertorio.py).
import { parseMidi, pickTrack, makeClock, buildCharts, midiBpm, autoSync, DIFFS } from './midi.js';
import { audio } from './audio.js';

export const songs = [];

// Carátulas e imágenes incrustadas en la etiqueta ID3v2 del MP3.
export function readId3(buf) {
  const b = new Uint8Array(buf), out = { images: [] };
  if (b[0] !== 0x49 || b[1] !== 0x44 || b[2] !== 0x33) return out;
  const v = b[3], sync = i => b[i] << 21 | b[i + 1] << 14 | b[i + 2] << 7 | b[i + 3], u32 = i => (b[i] << 24 | b[i + 1] << 16 | b[i + 2] << 8 | b[i + 3]) >>> 0;
  const end = Math.min(10 + sync(6), b.length); let p = 10;
  if (b[5] & 0x40) p += v === 4 ? sync(10) : u32(10) + 4;
  const text = (i, e) => {
    const enc = b[i], s = b.subarray(i + 1, e);
    return new TextDecoder(enc === 1 ? 'utf-16' : enc === 2 ? 'utf-16be' : enc === 3 ? 'utf-8' : 'latin1').decode(s).replace(/\0+$/, '').trim();
  };
  while (p + 10 < end) {
    const old = v === 2, id = String.fromCharCode(...b.subarray(p, p + (old ? 3 : 4)));
    if (!/^[A-Z0-9]+$/.test(id)) break;
    const size = old ? b[p + 3] << 16 | b[p + 4] << 8 | b[p + 5] : v === 4 ? sync(p + 4) : u32(p + 4);
    const s = p + (old ? 6 : 10), e = Math.min(s + size, end); p = s + size;
    if (size < 2) continue;
    if (id === 'TIT2' || id === 'TT2') out.titulo = text(s, e);
    if (id === 'TPE1' || id === 'TP1') out.artista = text(s, e);
    if (id === 'APIC' || id === 'PIC') {
      const enc = b[s]; let q = s + 1, mime = '';
      if (old) q += 3; else { while (q < e && b[q]) mime += String.fromCharCode(b[q++]); q++; }
      q++;
      if (enc === 1 || enc === 2) { while (q < e && (b[q] || b[q + 1])) q += 2; q += 2; } else { while (q < e && b[q]) q++; q++; }
      const png = b[q] === 0x89;
      if (q < e) out.images.push(new Blob([b.slice(q, e)], { type: png ? 'image/png' : /^image\/\w/.test(mime) ? mime : 'image/jpeg' }));
    }
  }
  return out;
}

// Carga una imagen y recorta los márgenes transparentes.
async function loadImage(src) {
  const url = src instanceof Blob ? URL.createObjectURL(src) : src;
  try {
    const im = new Image(); im.src = url; await im.decode();
    const k = Math.min(1, 2048 / Math.max(im.naturalWidth, im.naturalHeight));
    const w = Math.max(1, Math.round(im.naturalWidth * k)), h = Math.max(1, Math.round(im.naturalHeight * k));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h).data, full = (x, y) => d[(y * w + x) * 4 + 3] > 200;
    const row = y => { let n = 0; for (let x = 0; x < w; x += 4) n += full(x, y); return n > w / 8; };
    const col = x => { let n = 0; for (let y = 0; y < h; y += 4) n += full(x, y); return n > h / 16; };
    let t = 0, bt = h - 1, l = 0, r = w - 1;
    while (t < bt && !row(t)) t++; while (bt > t && !row(bt)) bt--; while (l < r && !col(l)) l++; while (r > l && !col(r)) r--;
    if (t === 0 && l === 0 && bt === h - 1 && r === w - 1 || bt - t < 32 || r - l < 32) return c;
    const o = document.createElement('canvas'); o.width = r - l - 1; o.height = bt - t - 1;
    o.getContext('2d').drawImage(c, -l - 1, -t - 1); return o;
  } finally { if (src instanceof Blob) URL.revokeObjectURL(url); }
}

function analyse(song) {
  const m = song.midiData;
  if (!(song.track >= 0 && m.tracks[song.track]?.notes.length)) song.track = pickTrack(m);
  if (!song.bpm) song.bpm = Math.round(midiBpm(m) * 1000) / 1000;
  Object.assign(song, buildCharts(m, song.track, makeClock(m, song.bpm, song.offset || 0)));
}

async function get(url) {
  const r = await fetch(url); if (!r.ok) throw new Error(`No se pudo cargar ${url} (${r.status})`);
  return r.arrayBuffer();
}

// Algunos alojamientos no sirven archivos .mid: se admite una copia en base64 junto al original (notas.mid.json).
const getMidi = url => get(url).catch(async () => Uint8Array.from(atob(JSON.parse(new TextDecoder().decode(await get(url + '.json')))[0]), c => c.charCodeAt(0)).buffer);

async function prepare(song, mp3, midi, extra = []) {
  song.midiData = parseMidi(midi);
  const tag = readId3(mp3);
  song.titulo ||= tag.titulo || (song.carpeta || 'Sin título').replace(/[-_]+/g, ' ').replace(/^./, c => c.toUpperCase()); song.artista ||= tag.artista || 'Cividade Hill';
  song.mp3 = mp3;
  song.images = (await Promise.allSettled([...extra, ...(extra.length ? [] : tag.images)].map(loadImage))).filter(r => r.value).map(r => r.value);
  analyse(song);
  return song;
}

export async function decode(song) {
  if (!song.buffer) {
    for (const s of songs) if (s !== song) s.buffer = null; // sólo se guarda descomprimida la canción activa
    song.decoding ||= audio.ctx.decodeAudioData(song.mp3.slice(0)).finally(() => song.decoding = null);
    song.buffer = await song.decoding;
    if (!song.synced) { // sin bpm ni offset en cancion.json: se deducen del audio
      song.synced = true; Object.assign(song, autoSync(song.buffer, song.midiData, song.track)); analyse(song);
    }
  }
  return song.buffer;
}

export async function loadLibrary() {
  const errors = [];
  const list = JSON.parse(new TextDecoder().decode(await get('songs/songs.json')));
  for (const s of list) {
    try { const [a, b] = await Promise.all([get(s.audio), getMidi(s.midi)]); songs.push(await prepare({ ...s, synced: s.bpm !== undefined || s.offset !== undefined }, a, b, s.imagenes || [])); }
    catch (e) { console.error(e); errors.push(s.titulo || s.carpeta); }
  }
  return errors;
}

/* Récords. Con permiso se guardan en cookies (una por canción); sin él, solo duran lo que la pestaña.
   Si el navegador bloquea las cookies, como ocurre en páginas incrustadas, se usa localStorage. */
const framed = (() => { try { return self !== top; } catch { return true; } })();
const attrs = (location.protocol === 'https:' ? '; Secure' : '') + (framed && location.protocol === 'https:' ? '; SameSite=None; Partitioned' : '; SameSite=Lax');
const rawSet = (k, v, age = 34128000) => { document.cookie = `${k}=${encodeURIComponent(v)}; Max-Age=${age}${attrs}`; };
const cookies = () => { const o = {}; try { for (const c of document.cookie.split('; ')) { const i = c.indexOf('='); if (i > 0 && c.startsWith('gh_')) o[c.slice(0, i)] = decodeURIComponent(c.slice(i + 1)); } } catch {} return o; };
const works = (() => { try { rawSet('gh_test', '1', 60); const ok = cookies().gh_test === '1'; rawSet('gh_test', '', 0); return ok; } catch { return false; } })();
const jar = works ? { all: cookies, set: rawSet, del: k => rawSet(k, '', 0) } : {
  all() { const o = {}; try { for (const k of Object.keys(localStorage)) if (k.startsWith('gh_')) o[k] = localStorage.getItem(k); } catch {} return o; },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} }, del(k) { try { localStorage.removeItem(k); } catch {} },
};
const F = ['score', 'stars', 'pct', 'best', 'hits', 'total', 'plays'];
const pack = o => Object.entries(o).map(([d, r]) => d + ':' + F.map(f => r[f] || 0).join('.')).join('|');
const unpack = s => { const o = {}; for (const p of s.split('|')) { const [d, v] = p.split(':'), n = (v || '').split('.').map(Number); if (DIFFS.some(x => x.id === d) && n.length === F.length && n.every(Number.isFinite)) o[d] = Object.fromEntries(F.map((f, i) => [f, n[i]])); } return o; };

let mem = {}, choice = null; // choice: 'si', 'no' o null si aún no ha respondido
try { mem = JSON.parse(sessionStorage.getItem('gh-records')) || {}; choice = sessionStorage.getItem('gh-consent'); } catch {}
{
  const c = jar.all();
  if (c.gh_consent === 'si') {
    choice = 'si';
    for (const k in c) if (k.startsWith('gh_r_')) { const id = k.slice(5), o = unpack(c[k]); for (const d in o) if (!(mem[id]?.[d]?.score >= o[d].score)) (mem[id] ||= {})[d] = o[d]; }
  } else if (choice === 'si') choice = null;
}
const keep = id => {
  if (choice === 'si') jar.set('gh_r_' + id, pack(mem[id]));
  try { sessionStorage.setItem('gh-records', JSON.stringify(mem)); } catch {}
};
export const consent = () => choice;
export function setConsent(yes) {
  choice = yes ? 'si' : 'no';
  try { sessionStorage.setItem('gh-consent', choice); } catch {}
  if (yes) { jar.set('gh_consent', 'si'); for (const id in mem) keep(id); } else for (const k in jar.all()) jar.del(k);
}
export const record = (id, diff) => mem[id]?.[diff];
export const bestRecord = id => DIFFS.map(d => ({ d, r: record(id, d.id) })).filter(o => o.r).sort((a, b) => b.r.score - a.r.score)[0];
export function submit(id, diff, res) {
  const old = record(id, diff), plays = (old?.plays || 0) + 1, best = !old || res.score > old.score;
  (mem[id] ||= {})[diff] = { ...(best ? res : old), plays };
  keep(id); return best;
}
