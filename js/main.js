import { Stage, COLORS } from './stage.js';
import { Engine } from './engine.js';
import { audio } from './audio.js';
import { DIFFS } from './midi.js';
import { songs, loadLibrary, decode, moreImages, record, bestRecord, submit, consent, setConsent } from './library.js';

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)], body = document.body;
const h = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const k in props) k in e && k !== 'style' ? e[k] = props[k] : e.setAttribute(k, props[k]); e.append(...kids.flat().filter(k => k != null)); return e; };
const num = n => Math.round(n).toLocaleString('es-ES', { useGrouping: 'always' });
const clock = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const STAR = 'M10 0l3 6.500 7 .9-5.200 4.900 1.400 7.100L10 16l-6.200 3.400 1.400-7.100L0 7.400l7-.9z';
const stars = n => { const w = h('span', { className: 'stars', role: 'img', 'aria-label': `${n} de 5 estrellas` }); w.innerHTML = Array.from({ length: 5 }, (_, i) => `<svg viewBox="0 0 20 20" class="${i < n ? 'f' : ''}"><path d="${STAR}"/></svg>`).join(''); return w; };

/* ---------- Ajustes ---------- */
const defaults = { v: 2, music: 90, fx: 60, speed: 5, latency: 0, mode: 'directo', noFail: false, lefty: false, quality: 'auto', bg: 'auto', diff: 'medio', keys: { f0: 'KeyA', f1: 'KeyS', f2: 'KeyD', f3: 'KeyF', f4: 'KeyG', pick: 'ArrowDown', sp: 'Space', wham: 'ArrowRight' } };
let cfg = structuredClone(defaults);
try { const c = JSON.parse(localStorage.getItem('gh-config')); if (c && c.v !== 2) { delete c.mode; c.v = 2; } /* la púa pasó a estar desactivada de serie */ if (c) cfg = { ...cfg, ...c, keys: { ...cfg.keys, ...c.keys } }; } catch {}
const store = () => { try { localStorage.setItem('gh-config', JSON.stringify(cfg)); } catch {} };
const apply = () => { audio.volumes(cfg.music / 100, cfg.fx / 100); stage.speed = 7 + cfg.speed * 1.9; stage.flip = cfg.lefty ? -1 : 1; if (stage.quality !== cfg.quality) stage.setQuality(cfg.quality); };
const names = { Space: 'Espacio', ArrowDown: '↓', ArrowUp: '↑', ArrowLeft: '←', ArrowRight: '→', Enter: 'Intro', ShiftLeft: 'Mayús izq.', ShiftRight: 'Mayús der.', Comma: ',', Period: '.', Semicolon: 'Ñ' };
const keyName = c => names[c] || c.replace(/^(Key|Digit|Numpad)/, '');

/* ---------- Estado ---------- */
const stage = new Stage($('#gl'));
stage.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
let screen = 'load', song = null, eng = null, demo = null, mode = 'menu', resumeAt = -99, lead = 0, previewing = false, wham = false, timer = 0, ticket = 0;
let demoT = 0;

// Aplausos al cambiar de pantalla; el final de canción tiene su propia ovación.
const QUIET = ['load', 'cookies', 'pause', 'calib', 'fail', 'result'];
function show(id) {
  if (id && id !== screen && !QUIET.includes(id) && screen !== 'calib') audio.applause(.7);
  screen = id; if (AMBIENT.includes(id) && mode === 'menu') ambient(); $$('.screen').forEach(s => s.classList.toggle('on', s.id === id));
  if (!id) { document.activeElement?.blur(); return; }
  const s = $('#' + id); s.scrollTop = 0;
  (s.querySelector('[aria-current=true],[data-first]') || s.querySelector('.big button, button, input'))?.focus({ preventScroll: true });
}
function go(id) {
  if (id === 'title') { stage.setImages([]); shown = null; }
  if (id === 'songs') { renderSongs(); }
  if (id === 'options') renderOptions();
  show(id);
  if (id === 'songs') select(song || songs[0]);
}

/* ---------- Demostración del menú y preescucha ---------- */
function startDemo(s, t) {
  if (!s) return; const c = s.charts.experto || Object.values(s.charts)[0]; if (!c) return;
  stage.clear();
  demo = new Engine(s, c, { auto: true, noFail: true }, { hit: n => n.lanes.forEach(l => stage.burst(l, false)), fret: (l, d) => stage.press(l, d) });
  demo.song = s; demo.time = t; for (const n of demo.notes) if (n.t < t) n.state = 1;
  while (demo.notes[demo.head]?.state === 1) demo.head++;
  demoT = t;
}
function stopPreview() { if (previewing) { audio.stop(); previewing = false; } }
// Música de fondo: la canción de cabecera suena baja en los menús. En el repertorio manda la preescucha;
// en la pausa y al calibrar hay silencio para no confundir el ritmo.
const AMBIENT = ['title', 'options', 'bye', 'result', 'fail'], LOW = .3;
const theme = () => songs.find(s => s.id === 'fillo-da-mina-nai') || songs[0];
let sounding = null;
const follow = s => { if (mode === 'menu' && (demo?.song !== s || Math.abs(demoT - audio.time()) > .2)) startDemo(s, audio.time()); };
async function ambient(restart) {
  const s = theme(), id = ++ticket; if (!s || !audio.ctx) return;
  if (previewing && sounding === s && !restart) { audio.level(LOW); follow(s); return; }
  stopPreview();
  try {
    const b = await decode(s); if (id !== ticket || !AMBIENT.includes(screen)) return;
    const at = !restart && mode === 'menu' && demo?.song === s && demoT < s.end - 10 ? Math.max(0, demoT) : 0;
    audio.play(b, at, { fade: 1.2, vol: LOW }); previewing = true; sounding = s; if (mode === 'menu') startDemo(s, at);
  } catch (e) { if (id === ticket) console.warn('Sin música de menú', e); }
}
async function preview(s, restart) {
  if (previewing && sounding === s && !restart) { ticket++; audio.level(1); follow(s); return; }
  stopPreview(); const id = ++ticket, at = s.end * .3; startDemo(s, at);
  if (!audio.ctx) return;
  if (!s.mp3) { await new Promise(r => setTimeout(r, 250)); if (id !== ticket) return; } // al recorrer la lista deprisa no se descarga nada
  try { const b = await decode(s); if (id !== ticket || screen !== 'songs' || song !== s) return; audio.play(b, at, { fade: .8 }); previewing = true; sounding = s; startDemo(s, at); }
  catch (e) { if (id === ticket) audioError(e); }
}
function audioError(e) {
  $('#detail p.err')?.remove(); $('#detail').append(h('p', { className: 'err' }, e.descarga ? 'No se ha podido descargar la canción. Comprueba la conexión y vuelve a intentarlo.' : 'El navegador no puede leer el audio de esta canción.'));
}

/* ---------- Repertorio ---------- */
let shown = null;
const visuals = s => cfg.bg === 'logo' ? [] : s.images;
function thumb(s) {
  if (!s.images[0]) return h('img', { src: 'assets/logo.png', alt: '', style: 'object-fit:contain;padding:4px' });
  const c = h('canvas', { width: 120, height: 120 }), i = s.images[0], k = Math.min(i.width, i.height); c.getContext('2d').drawImage(i, (i.width - k) / 2, (i.height - k) / 2, k, k, 0, 0, 120, 120); return c;
}
function renderSongs() {
  $('#songList').replaceChildren(...songs.map(s => {
    const b = bestRecord(s.id);
    return h('button', { className: 'song', onclick: () => song === s && shown === s ? play() : select(s), 'aria-current': String(s === song) }, thumb(s), h('span', {}, h('b', {}, s.titulo), h('small', {}, s.artista)), h('em', {}, b ? num(b.r.score) : ''));
  }));
}
// Avisa de los temas que quedan por debajo de lo que se ve en la lista.
function moreSongs() {
  const L = $('#songList'), end = L.getBoundingClientRect().bottom, n = $$('.song').filter(e => e.getBoundingClientRect().bottom > end + 12).length;
  const b = $('#more'); b.hidden = !n; b.textContent = n === 1 ? '↓ 1 canción más' : `↓ ${n} canciones más`; L.classList.toggle('sigue', n > 0);
}
$('#songList').addEventListener('scroll', moreSongs, { passive: true }); addEventListener('resize', moreSongs);
$('#more').onclick = () => { const L = $('#songList'); L.scrollBy({ top: L.clientHeight * .8, behavior: stage.calm ? 'auto' : 'smooth' }); };
function select(s) {
  if (!s) { $('#detail').replaceChildren(h('p', {}, 'Todavía no hay canciones en el repertorio.')); return; }
  song = s; $$('.song').forEach((e, i) => e.setAttribute('aria-current', String(songs[i] === s)));
  $('.song[aria-current=true]')?.scrollIntoView({ block: 'nearest' }); moreSongs();
  renderDetail();
  if (shown !== s) { stage.setImages(visuals(s)); shown = s; }
  if (cfg.bg !== 'logo') { const first = !s.rest; moreImages(s).then(ok => { if (ok && first && shown === s && mode === 'menu') stage.setImages(visuals(s)); }); }
  preview(s);
}
function renderDetail() {
  const s = song, ok = DIFFS.filter(d => s.charts[d.id]); if (!s.charts[cfg.diff]) cfg.diff = ok[0].id;
  const c = s.charts[cfg.diff], k = cfg.keys, touch = body.classList.contains('tactile');
  const kb = (c, col) => h('kbd', col ? { style: `--k:${col}` } : {}, keyName(c));
  $('#detail').replaceChildren(...[
    h('h3', {}, s.titulo), h('p', {}, `${s.artista} · ${clock(s.end)} · ${Math.round(s.bpm)} BPM · ${num(c.notes.length)} notas`),
    h('div', { className: 'diffs', role: 'group', 'aria-label': 'Dificultad' }, ok.map(d => h('button', { 'aria-pressed': String(d.id === cfg.diff), onclick: () => { cfg.diff = d.id; store(); audio.move(); renderDetail(); $('.diffs [aria-pressed=true]').focus(); } }, d.nombre))),
    h('button', { className: 'cta', id: 'playBtn', onclick: play }, 'Tocar'), ' ',
    h('table', {}, h('caption', {}, consent() === 'si' ? 'Tus récords' : 'Récords de esta sesión'), h('tbody', {}, ok.map(d => { const r = record(s.id, d.id); return h('tr', { className: d.id === cfg.diff ? 'sel' : '' }, h('th', { scope: 'row' }, d.nombre), h('td', {}, r ? stars(r.stars) : ''), h('td', {}, r ? `${r.pct} %` : ''), h('td', {}, r ? num(r.score) : 'Sin tocar')); }))),
    touch ? h('p', { className: 'keys' }, 'Toca cada traste cuando la nota cruce la línea y mantén el dedo en las notas largas. Con varias notas a la vez, usa varios dedos. En vertical los trastes quedan más juntos; en horizontal hay más sitio para los pulgares.') : h('div', { className: 'keys' },
      h('span', {}, [0, 1, 2, 3, 4].map(i => kb(k['f' + i], COLORS[i])), ' trastes'), cfg.mode === 'pua' ? h('span', {}, kb(k.pick), kb('Enter'), ' púa') : null, h('span', {}, kb(k.sp), ' Bueu Power'),
      h('span', { style: 'flex-basis:100%' }, cfg.mode === 'pua' ? 'Mantén los trastes de la nota y dale a la púa al cruzar la línea. ¿Prefieres tocar sin púa? Cámbialo en Opciones.' : 'Pulsa los trastes justo cuando la nota cruce la línea y mantenlos en las notas largas. Si quieres tocar con púa, actívala en Opciones.')),
  ].filter(Boolean));
}

/* ---------- Partida ---------- */
const later = (f, ms) => { clearTimeout(timer); timer = setTimeout(f, ms); };
async function play() {
  const s = song; audio.init(); audio.ok(); stopPreview(); const id = ++ticket; clearTimeout(timer);
  const btn = $('#playBtn'); if (btn) { btn.disabled = true; btn.textContent = 'Cargando…'; }
  const wait = setInterval(() => { if (btn && s.loading && s.progress) btn.textContent = `Cargando… ${Math.floor(s.progress * 100)} %`; }, 120);
  let buf;
  try { [buf] = await Promise.all([decode(s), cfg.bg === 'logo' ? null : moreImages(s)]); }
  catch (e) { if (id === ticket) { renderDetail(); audioError(e); } return; }
  finally { clearInterval(wait); if (btn) { btn.disabled = false; btn.textContent = 'Tocar'; } }
  if (id !== ticket) return; // mientras se descargaba se ha elegido otro tema o se ha salido
  stage.clear(); stage.setImages(visuals(s)); shown = s; stage.view = 'play';
  eng = new Engine(s, s.charts[cfg.diff], { direct: cfg.mode === 'directo', noFail: cfg.noFail }, {
    hit: n => { n.lanes.forEach(l => stage.burst(l, eng.spOn, n.lanes.length > 1)); },
    miss: lost => { audio.miss(); audio.choke(); if (lost >= 20) stage.shake = .15; },
    fret: (l, d) => stage.press(l, d), streak: n => pop(`${n} notas`),
    ready: () => { audio.ready(); pop('Bueu Power listo'); }, phrase: () => audio.ready(),
    power: on => { if (on) { audio.power(); stage.power(); pop('Bueu Power'); } },
    fail: () => { audio.collapse(); mode = 'ending'; stage.shake = .6; later(() => { audio.stop(); mode = 'over'; $('#failMsg').textContent = `Has llegado al ${Math.min(99, Math.max(0, Math.floor(eng.time / s.end * 100)))} % de ${s.titulo} en ${s.charts[cfg.diff].diff.nombre}.`; body.classList.remove('playing'); show('fail'); later(ambient, 900); }, 1900); },
    end: finish,
  });
  audio.applause(.8);
  eng.time = -9; mode = 'play'; resumeAt = -99; wham = false; hud(true); body.classList.add('playing'); show('');
  const beat = 60 / s.bpm; audio.play(buf, -beat * 8);
  for (let i = 4; i > 0; i--) audio.tick && setTimeout(() => mode === 'play' && eng.time < 0 && audio.tick(i === 4), (beat * (8 - i) + .06) * 1000);
  $('#card b').textContent = s.titulo; $('#card span').textContent = s.artista; $('#card').classList.add('on'); setTimeout(() => $('#card').classList.remove('on'), 4200);
}
function finish() {
  mode = 'over'; const r = eng.result(), first = !record(song.id, cfg.diff), best = submit(song.id, cfg.diff, r);
  body.classList.remove('playing');
  $('#res').replaceChildren(stars(r.stars), h('div', { className: 'pts' }, num(r.score)), best && !first ? h('div', { className: 'new' }, 'Nuevo récord') : '', h('p', {}, h('b', {}, song.titulo), ` · ${song.charts[cfg.diff].diff.nombre}`), h('p', {}, `${r.pct} % de notas (${r.hits} de ${r.total}) · Mejor racha: ${r.best}`));
  show('result'); later(() => { audio.stop(); ambient(); }, 2600); audio.applause(1 + r.stars * .12);
}
function pause() {
  if (mode !== 'play' || eng.done) return; mode = 'pause'; pausedAt = Math.max(audio.time(), resumeAt); audio.stop(); audio.smooth = pausedAt;
  for (let l = 0; l < 5; l++) if (eng.held >> l & 1) eng.fret(l, false, eng.time);
  eng.strum = null; show('pause');
}
let pausedAt = 0;
function resume() { // retrocede dos segundos para volver a coger el ritmo
  audio.resume(); mode = 'play'; resumeAt = pausedAt; show(''); audio.play(song.buffer, pausedAt - 2); if (pausedAt > 0) pop('Prepárate');
}
function leave() { clearTimeout(timer); if (!previewing) audio.stop(); mode = 'menu'; eng = null; stage.view = 'menu'; stage.clear(); body.classList.remove('playing', 'sp-ready', 'sp-on'); go('songs'); }
function retry() { clearTimeout(timer); audio.stop(); play(); }

/* ---------- Marcador ---------- */
const last = {};
const set = (k, v, f) => { if (last[k] !== v) { last[k] = v; f(v); } };
function pop(t) { const p = $('#pop'); p.textContent = t; p.classList.remove('on'); void p.offsetWidth; p.classList.add('on'); }
function hud(reset) { // los contadores son 3D (amps.js); aquí solo quedan la barra de progreso y el botón táctil
  if (reset) { for (const k in last) delete last[k]; $('#pop').classList.remove('on'); stage.amps.reset(); }
  const e = eng; body.classList.toggle('sp-ready', e.sp >= .5 && !e.spOn); body.classList.toggle('sp-on', e.spOn);
  set('t', Math.round(Math.min(1, Math.max(0, e.time / song.end)) * 500), v => $('#prog i').style.transform = `scaleX(${v / 500})`);
}

/* ---------- Bucle ---------- */
const songTime = () => audio.time() - cfg.latency / 1000;
let prev = performance.now(); const NOBEATS = [];
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(.1, (now - prev) / 1000); prev = now;
  pads();
  if (eng && mode !== 'menu') {
    const t = mode === 'pause' ? pausedAt : songTime();
    if (mode === 'play' && t >= resumeAt) { eng.whammy = wham; eng.update(t); }
    if (mode === 'over' && previewing && audio.time() > sounding.end) ambient(true);
    if (body.classList.contains('playing')) hud();
    stage.render(dt, { t: mode === 'over' ? eng.time : t, engine: eng, beats: song.beats, beat: 60 / song.bpm, energy: audio.energy(), whammy: wham && eng.active.length, hud: body.classList.contains('playing') });
  } else {
    if (previewing) demoT = audio.time(); else demoT += dt;
    if (demo && demoT > demo.song.end - 4) { const s = demo.song; !previewing ? startDemo(s, 14) : screen === 'songs' ? preview(s, true) : ambient(true); }
    demo?.update(demoT);
    stage.render(dt, { t: demoT, engine: demo, beats: demo?.song.beats || NOBEATS, beat: demo ? 60 / demo.song.bpm : .5, energy: previewing ? audio.energy() : .5, demo: true });
  }
}

/* ---------- Controles ---------- */
const ready = () => mode === 'play' && eng && !eng.done && songTime() >= resumeAt;
function fret(l, d, direct) { if (!ready()) { if (eng && !d) eng.fret(l, false, eng.time); else if (eng && mode === 'play') { eng.held |= 1 << l; stage.press(l, true); } return; } eng.opts.direct = direct; eng.fret(l, d, songTime()); }
const strum = () => { if (ready()) { eng.opts.direct = false; eng.pick(songTime()); } };

let binding = null, tapCal = null;
addEventListener('keydown', e => {
  if (binding) { e.preventDefault(); if (e.code !== 'Escape') { const old = Object.keys(cfg.keys).find(k => cfg.keys[k] === e.code); if (old) cfg.keys[old] = cfg.keys[binding]; cfg.keys[binding] = e.code; store(); } const b = binding; binding = null; renderOptions(); $(`[data-bind=${b}]`).focus(); return; }
  if (tapCal) { if (e.code === 'Escape') endCal(); else if (!e.repeat && document.activeElement?.id !== 'calStop' || e.code === 'Space') { e.preventDefault(); tapCal(); } return; }
  if (mode === 'play') {
    const k = Object.keys(cfg.keys).find(k => cfg.keys[k] === e.code);
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (k || /^(Arrow|Space|Enter|Tab)/.test(e.code)) e.preventDefault();
    if (e.repeat) return;
    if (e.code === 'Escape' || e.code === 'KeyP' && !k) return pause();
    if (k?.[0] === 'f') fret(+k[1], true, cfg.mode === 'directo');
    else if (k === 'sp') ready() && eng.power(); else if (k === 'wham') wham = true;
    else if (k === 'pick' || e.code === 'Enter' || e.code === 'ArrowUp') cfg.mode === 'pua' && strum();
    return;
  }
  if (/INPUT|SELECT/.test(e.target.tagName) && !(e.key === 'Escape' || /^Arrow(Up|Down)$/.test(e.key) && e.target.type === 'range')) return;
  if (e.key === 'Escape') { e.preventDefault(); back(); }
  else if (e.key.startsWith('Arrow') && !(e.target.type === 'range' && /Left|Right/.test(e.key))) { e.preventDefault(); nav(e.key.slice(5)); }
});
addEventListener('keyup', e => { const k = Object.keys(cfg.keys).find(k => cfg.keys[k] === e.code); if (k === 'wham') wham = false; if (eng && k?.[0] === 'f') fret(+k[1], false, cfg.mode === 'directo'); });
addEventListener('blur', () => pause()); document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(); ticket++; stopPreview(); } else if (screen === 'songs' && song) preview(song); else if (AMBIENT.includes(screen)) ambient(); });

function back() {
  if (screen === 'cookies' || screen === 'load') return;
  audio.move();
  if (screen === 'pause') resume(); else if (screen === 'songs' || screen === 'options' || screen === 'bye') go('title'); else if (screen === 'fail' || screen === 'result') leave();
}
// Navegación espacial entre los botones visibles.
function nav(dir) {
  const s = $('.screen.on'); if (!s) return; const all = [...s.querySelectorAll('button,input,select')].filter(e => e.offsetParent && !e.disabled && e.id !== 'more'), cur = document.activeElement;
  if (!all.includes(cur)) return all[0]?.focus();
  const a = cur.getBoundingClientRect(), v = dir === 'Up' || dir === 'Down', sg = dir === 'Down' || dir === 'Right' ? 1 : -1; let best = null, bd = 1e9;
  for (const e of all) { if (e === cur) continue; const b = e.getBoundingClientRect(), dx = b.left + b.width / 2 - a.left - a.width / 2, dy = b.top + b.height / 2 - a.top - a.height / 2, m = (v ? dy : dx) * sg, off = v ? Math.max(0, b.left - a.right, a.left - b.right) : Math.abs(dy); if (m < 6) continue; const d = m + off * 2.5; if (d < bd) { bd = d; best = e; } }
  if (best) { best.focus(); audio.click(); if (best.classList.contains('song')) select(songs[$$('.song').indexOf(best)]); }
}

/* Mandos: el de PlayStation usa L2 L1 R1 R2 X; las guitarras, sus trastes y la palanca. */
const padWas = {};
function pads() {
  let list; try { list = navigator.getGamepads?.() || []; } catch { return; }
  for (const p of list) {
    if (!p?.connected) continue; const was = padWas[p.index] ||= [], b = p.buttons.map(x => x.pressed || x.value > .4), g = /guitar|hero|rock ?band/i.test(p.id);
    const edge = i => b[i] && !was[i], ch = i => !!b[i] !== !!was[i];
    if (p.axes[1] < -.6) b[12] = true; if (p.axes[1] > .6) b[13] = true; if (p.axes[0] < -.6) b[14] = true; if (p.axes[0] > .6) b[15] = true;
    if (mode === 'play') {
      (g ? [0, 1, 3, 2, 4] : [6, 4, 5, 7, 0]).forEach((i, l) => { if (ch(i)) fret(l, !!b[i], !g); });
      if (g && (edge(12) || edge(13))) strum();
      if (edge(8) || !g && edge(3)) ready() && eng.power(); if (ch(g ? 6 : 1)) wham = !!b[g ? 6 : 1]; if (g && Math.abs(p.axes[2] ?? 0) > .3 && p.axes[2] > -.9) wham = true;
      if (edge(9)) pause();
    } else if (screen !== 'load') {
      if (edge(12)) nav('Up'); if (edge(13)) nav('Down'); if (edge(14)) nav('Left'); if (edge(15)) nav('Right');
      if (edge(0)) { const a = document.activeElement; a && a !== body ? a.click() : nav('Down'); } if (edge(1)) back(); if (edge(9) && screen === 'pause') resume();
    }
    padWas[p.index] = b;
  }
}

/* Táctil: cada dedo toca el traste más cercano. */
const fingers = new Map(), gl = $('#gl');
const tactile = () => { if (!body.classList.contains('tactile')) { body.classList.add('tactile'); if (screen === 'songs') renderDetail(); } };
if (matchMedia('(pointer: coarse)').matches) tactile();
gl.addEventListener('pointerdown', e => {
  if (mode !== 'play' || !eng) return; if (e.pointerType !== 'mouse') tactile(); e.preventDefault(); audio.resume();
  if (e.clientY < innerHeight * .45) return;
  let l = 0, d = 1e9; for (let i = 0; i < 5; i++) { const k = Math.abs(stage.screenX(i) - e.clientX); if (k < d) { d = k; l = i; } }
  fingers.set(e.pointerId, l); fret(l, true, true);
});
const lift = e => { const l = fingers.get(e.pointerId); if (l === undefined) return; fingers.delete(e.pointerId); if (![...fingers.values()].includes(l) && eng) fret(l, false, true); };
addEventListener('pointerup', lift); addEventListener('pointercancel', lift); gl.addEventListener('contextmenu', e => e.preventDefault());
$('#tSp').onpointerdown = () => ready() && eng.power(); $('#tPause').onclick = pause;

/* ---------- Opciones ---------- */
function renderOptions() {
  const set = (k, v) => { cfg[k] = v; store(); apply(); };
  const range = (t, k, min, max, step, fmt, sub) => { const o = h('output', {}, fmt(cfg[k])); return h('label', { className: 'opt' }, h('span', {}, t, sub ? h('small', {}, sub) : null), h('div', {}, h('input', { type: 'range', id: 'o-' + k, min, max, step, value: cfg[k], oninput: e => { set(k, +e.target.value); o.textContent = fmt(cfg[k]); } }), o)); };
  const seg = (t, k, opts, sub) => h('div', { className: 'opt' }, h('span', {}, t, sub ? h('small', {}, sub) : null), h('div', { className: 'seg', role: 'group', 'aria-label': t }, opts.map(([v, n]) => h('button', { type: 'button', 'aria-pressed': String(cfg[k] === v), onclick: e => { set(k, v); audio.move(); for (const b of e.currentTarget.parentNode.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); } }, n))));
  const bind = (k, n, c) => h('button', { className: 'bind' + (binding === k ? ' wait' : ''), 'data-bind': k, 'aria-label': n, ...(c ? { style: `--k:${c}` } : {}), onclick: e => { e.preventDefault(); binding = k; e.currentTarget.classList.add('wait'); e.currentTarget.textContent = 'Pulsa'; } }, (c ? '' : n + ': ') + keyName(cfg.keys[k]));
  $('#opts').replaceChildren(
    seg('Forma de tocar', 'mode', [['directo', 'Solo trastes'], ['pua', 'Traste y púa']], 'Sin púa, como con el mando; con ella, como con la guitarra.'),
    range('Velocidad de las notas', 'speed', 1, 10, 1, v => v),
    range('Música', 'music', 0, 100, 5, v => v + ' %'), range('Efectos', 'fx', 0, 100, 5, v => v + ' %'),
    h('div', { className: 'opt' }, h('span', {}, 'Retardo de audio', h('small', {}, 'Ajústalo si usas Bluetooth o televisor.')), h('div', {}, h('input', { type: 'range', id: 'o-latency', 'aria-label': 'Retardo de audio', min: -100, max: 400, step: 5, value: cfg.latency, oninput: e => { set('latency', +e.target.value); $('#latOut').textContent = cfg.latency + ' ms'; } }), h('output', { id: 'latOut' }, cfg.latency + ' ms'), h('button', { className: 'act', onclick: startCal }, 'Calibrar'))),
    seg('Sin fallo', 'noFail', [[false, 'No'], [true, 'Sí']], 'La canción sigue aunque el público te abuchee.'),
    seg('Fondo', 'bg', [['auto', 'Imágenes de la canción'], ['logo', 'Siempre el logo']]),
    seg('Gráficos', 'quality', [['auto', 'Automáticos'], ['alta', 'Altos'], ['baja', 'Ligeros']]),
    h('div', { className: 'opt' }, h('span', {}, 'Guardar puntuaciones', h('small', {}, 'Con cookies en este navegador. Si eliges No, se borran las guardadas.')), h('div', { className: 'seg', role: 'group', 'aria-label': 'Guardar puntuaciones' }, [[true, 'Sí'], [false, 'No']].map(([v, n]) => h('button', { type: 'button', id: v ? 'ckOn' : 'ckOff', 'aria-pressed': String((consent() === 'si') === v), onclick: e => { setConsent(v); for (const b of e.currentTarget.parentNode.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); } }, n)))),
    seg('Modo zurdo', 'lefty', [[false, 'No'], [true, 'Sí']]),
    !document.documentElement.requestFullscreen ? '' : h('div', { className: 'opt' }, h('span', {}, 'Pantalla completa'), h('div', {}, h('button', { className: 'act', onclick: () => { (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.() ?? Promise.resolve()).catch(() => {}); } }, 'Activar o quitar'))),
    h('div', { className: 'opt wide' }, h('span', {}, 'Teclas', h('small', {}, 'Pulsa una y luego la tecla nueva. Los mandos funcionan al conectarlos: L2 L1 R1 R2 y X son los trastes.')), h('div', {}, [0, 1, 2, 3, 4].map(i => bind('f' + i, ['Verde', 'Rojo', 'Amarillo', 'Azul', 'Naranja'][i], COLORS[i])), bind('pick', 'Púa'), bind('sp', 'Bueu Power'), bind('wham', 'Palanca'), h('button', { className: 'act', onclick: () => { cfg.keys = { ...defaults.keys }; store(); renderOptions(); } }, 'Restablecer'))),
  );
}
function startCal() {
  audio.init(); stopPreview(); ticket++; show('calib'); const c = audio.ctx, t0 = c.currentTime + .8, P = .6, d = []; $('#calNum').textContent = '0 / 12';
  for (let i = 0; i < 40; i++) { const o = new OscillatorNode(c, { type: 'square', frequency: i % 4 ? 900 : 1400 }), g = new GainNode(c, { gain: .25 }); g.gain.setValueAtTime(.25, t0 + i * P); g.gain.exponentialRampToValueAtTime(.001, t0 + i * P + .06); o.connect(g).connect(c.destination); o.start(t0 + i * P); o.stop(t0 + i * P + .07); cal.push(o); }
  tapCal = () => {
    const t = c.currentTime - t0 - (c.outputLatency || c.baseLatency || 0); if (t < -.2) return; let e = t % P; if (e > P * .75) e -= P; d.push(e); $('#calNum').textContent = `${d.length} / 12`;
    if (d.length >= 12) { const s = d.slice(2).sort((a, b) => a - b), m = (s[4] + s[5]) / 2; cfg.latency = Math.max(-100, Math.min(400, Math.round(m * 200) * 5)); store(); endCal(); }
  };
}
const cal = [];
function endCal() { tapCal = null; cal.splice(0).forEach(o => { try { o.stop(); } catch {} }); go('options'); $('#o-latency').focus(); }
$('#calStop').onclick = endCal; $('#calib').addEventListener('pointerdown', e => { if (e.target.id !== 'calStop') tapCal?.(); });

/* ---------- Sonido de los botones ---------- */
let over = null;
document.addEventListener('pointerover', e => { if (e.pointerType === 'touch') return; const b = e.target.closest?.('button'); if (b && b !== over && !b.disabled) audio.click(); over = b; });
for (const [id, yes] of [['ckYes', true], ['ckNo', false]]) $('#' + id).onclick = () => { audio.init(); setConsent(yes); go('title'); };

// El navegador no deja sonar nada hasta la primera pulsación: ahí arranca la música.
const wake = () => { if (audio.ctx || screen === 'load') return; audio.init(); if (AMBIENT.includes(screen)) ambient(); };
addEventListener('pointerup', wake, true); addEventListener('keydown', wake, true);

/* ---------- Arranque ---------- */
document.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; audio.init(); if (b.id !== 'playBtn') audio.click(); if (b.dataset.go) { go(b.dataset.go); } else if (b.dataset.act) ({ retry, leave })[b.dataset.act](); });
$('#resume').onclick = resume;
$('#quit').onclick = () => { window.close(); setTimeout(() => show('bye'), 120); };
window.gh = { seek(t) { audio.play(song.buffer, t); for (const n of eng.notes) if (n.t < t) n.state = 1; eng.time = t; }, get eng() { return eng; }, stage, audio, songs, cfg, get mode() { return mode; } }; // útil para depurar
document.fonts?.load('italic 800 40px Barlow').catch(() => {});
apply(); requestAnimationFrame(frame);
loadLibrary().then(err => { song = songs[0]; if (song) startDemo(song, 14); consent() ? go('title') : show('cookies'); if (err.length) console.warn('Canciones no cargadas:', err); })
  .catch(e => { console.error(e); $('#loadMsg').textContent = location.protocol === 'file:' ? 'Abre el juego desde un servidor web, no con doble clic en el archivo.' : 'No se ha podido cargar el repertorio. Recarga la página dentro de unos minutos.'; });
