// Repertorio: los temas de songs/, listados en songs/songs.json (lo genera repertorio.py).
import { parseMidi, pickTrack, makeClock, buildCharts, midiBpm, autoSync, DIFFS } from './midi.js';
import { audio } from './audio.js';

export const songs = [];

// Carga una imagen y recorta los márgenes transparentes.
async function loadImage(src) {
  const im = new Image(); im.src = src; await im.decode();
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
}

function analyse(song) {
  const m = song.midiData;
  if (!(song.track >= 0 && m.tracks[song.track]?.notes.length)) song.track = pickTrack(m);
  if (!song.bpm) song.bpm = Math.round(midiBpm(m) * 1000) / 1000;
  Object.assign(song, buildCharts(m, song.track, makeClock(m, song.bpm, song.offset || 0)));
  if (song.final > song.end) song.end = song.final;
}

async function get(url, opts) {
  const r = await fetch(url, opts); if (!r.ok) throw new Error(`No se pudo cargar ${url} (${r.status})`);
  return r.arrayBuffer();
}

// Algunos alojamientos no sirven archivos .mid: se admite una copia en base64 junto al original (notas.mid.json).
const getMidi = url => get(url).catch(async () => Uint8Array.from(atob(JSON.parse(new TextDecoder().decode(await get(url.replace(/(?=\?|$)/, '.json'))))[0]), c => c.charCodeAt(0)).buffer);

// Al arrancar solo se cargan el MIDI y la portada: el MP3 y las demás imágenes esperan a que se elija el tema.
async function prepare(song) {
  const [midi, cover] = await Promise.all([getMidi(song.midi), song.imagenes?.length ? loadImage(song.imagenes[0]).catch(() => null) : null]);
  song.midiData = parseMidi(midi); song.images = cover ? [cover] : [];
  song.titulo ||= (song.carpeta || 'Sin título').replace(/[-_]+/g, ' ').replace(/^./, c => c.toUpperCase()); song.artista ||= 'Cividade Hill';
  analyse(song);
  return song;
}

// Resto del carrusel. Devuelve true solo la vez que llegan imágenes nuevas.
export function moreImages(song) {
  return song.rest ||= Promise.allSettled((song.imagenes || []).slice(1).map(loadImage)).then(r => {
    const ok = r.filter(x => x.value).map(x => x.value); song.images.push(...ok); return ok.length > 0;
  });
}

async function download(song, signal) {
  const r = await fetch(song.audio, { signal }); if (!r.ok) throw new Error(`No se pudo cargar ${song.audio} (${r.status})`);
  const total = +r.headers.get('content-length') || 0; song.progress = 0;
  if (!total || !r.body) return r.arrayBuffer();
  const parts = [], rd = r.body.getReader(); let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; song.progress = Math.min(1, n / total); }
  return new Blob(parts).arrayBuffer();
}
// Descarga el MP3 una sola vez y cancela la descarga de cualquier otro tema.
async function fetchAudio(song) {
  for (const s of songs) if (s !== song && s.loading) { s.abort.abort(); s.loading = null; }
  if (song.mp3) return;
  if (!song.loading) {
    song.abort = new AbortController(); song.progress = 0;
    const job = song.loading = download(song, song.abort.signal).then(b => { song.mp3 = b; }).finally(() => { if (song.loading === job) song.loading = null; });
  }
  try { await song.loading; } catch (e) { e.descarga = true; throw e; }
}

export async function decode(song) {
  await fetchAudio(song);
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
  const errors = [], list = JSON.parse(new TextDecoder().decode(await get('songs/songs.json', { cache: 'no-cache' })));
  const all = await Promise.allSettled(list.map(s => prepare({ ...s, synced: s.bpm !== undefined || s.offset !== undefined })));
  all.forEach((r, i) => { if (r.value) songs.push(r.value); else { console.error(r.reason); errors.push(list[i].titulo || list[i].carpeta); } });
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
