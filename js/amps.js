// Marcador 3D: dos cabezales de amplificador anclados a la cámara.
// Izquierda: puntos en LED, potenciómetro del multiplicador y pilotos de racha. Derecha: vúmetro de rock y válvulas de Bueu Power.
import * as THREE from 'three';

const W = 2.4, H = 1.55, D = .7, DIST = 3, OFF = '#1c0705', MULT = ['#ff5a2a', '#ffb01f', '#3fe06a', '#c77bff'], CYAN = '#35d6ff';
const lerp = (a, b, k) => a + (b - a) * k;

function rounded(w, h, d, r, bevel = .03) {
  const s = new THREE.Shape(), x = w / 2 - bevel, y = h / 2 - bevel; r = Math.min(r, x, y);
  s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.quadraticCurveTo(x, -y, x, -y + r); s.lineTo(x, y - r); s.quadraticCurveTo(x, y, x - r, y);
  s.lineTo(-x + r, y); s.quadraticCurveTo(-x, y, -x, y - r); s.lineTo(-x, -y + r); s.quadraticCurveTo(-x, -y, -x + r, -y);
  return new THREE.ExtrudeGeometry(s, { depth: Math.max(.001, d - bevel * 2), bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 6 }).translate(0, 0, -d / 2 + bevel);
}
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); draw?.(g, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return { c, g, t };
}

/* Dígitos de siete segmentos, con los segmentos apagados visibles como en un LED real. */
const SEG = { 0: 63, 1: 6, 2: 91, 3: 79, 4: 102, 5: 109, 6: 125, 7: 7, 8: 127, 9: 111, ' ': 0 };
function digit(g, x, y, w, h, ch, on, off) {
  const t = w * .2, m = h / 2, bar = (a, b, l) => [[a + t * .55, b], [a + t, b - t / 2], [a + l - t, b - t / 2], [a + l - t * .55, b], [a + l - t, b + t / 2], [a + t, b + t / 2]];
  const col = (a, b, l) => [[a, b + t * .55], [a + t / 2, b + t], [a + t / 2, b + l - t], [a, b + l - t * .55], [a - t / 2, b + l - t], [a - t / 2, b + t]];
  const T = t / 2, P = [bar(0, T, w), col(w - T, T, m - T), col(w - T, m, m - T), bar(0, h - T, w), col(T, m, m - T), col(T, T, m - T), bar(0, m, w)], bits = SEG[ch] ?? 0;
  P.forEach((p, i) => { g.fillStyle = bits >> i & 1 ? on : off; g.beginPath(); p.forEach(([a, b], k) => g[k ? 'lineTo' : 'moveTo'](x + a + (h - b) * .1, y + b)); g.fill(); });
}

export class Amps {
  constructor(cam) {
    this.root = new THREE.Group(); this.root.visible = false; cam.add(this.root); this.cam = cam; this.in = 0; this.last = {}; this.shown = 0; this.needle = 0; this.vel = 0; this.knobA = 0; this.t = 0;
    const grain = canvasTex(256, 256, (g, w, h) => { const d = g.createImageData(w, h); for (let i = 0; i < w * h; i++) { const x = i % w, y = i / w | 0, v = 120 + 60 * Math.sin(x * .9 + Math.sin(y * .5) * 2) * Math.cos(y * .8) + Math.random() * 60; d.data.set([v, v, v, 255], i * 4); } g.putImageData(d, 0, 0); }).t;
    grain.wrapS = grain.wrapT = THREE.RepeatWrapping; grain.repeat.set(2, 2);
    const brushed = canvasTex(256, 128, (g, w, h) => { g.fillStyle = '#b8b1aa'; g.fillRect(0, 0, w, h); for (let i = 0; i < 700; i++) { g.fillStyle = `rgba(${Math.random() > .5 ? '255,255,255' : '40,34,30'},${Math.random() * .13})`; g.fillRect(0, Math.random() * h, w, 1); } }).t;
    const cloth = canvasTex(128, 128, (g, w) => { g.fillStyle = '#17130f'; g.fillRect(0, 0, w, w); for (let i = 0; i < w; i += 8) for (let j = 0; j < w; j += 8) { g.fillStyle = (i + j) / 8 % 2 ? '#3d342a' : '#0b0908'; g.fillRect(i, j, 7, 7); } }).t;
    cloth.wrapS = cloth.wrapT = THREE.RepeatWrapping; cloth.repeat.set(7, 4.5);
    const S = (o) => new THREE.MeshStandardMaterial(o);
    this.mat = {
      tolex: S({ color: '#1d1a1f', roughness: .62, metalness: .1, bumpMap: grain, bumpScale: 2.5 }), cloth: S({ map: cloth, roughness: .95 }),
      steel: S({ map: brushed, metalness: .75, roughness: .38 }), chrome: S({ color: '#e2ddd8', metalness: 1, roughness: .16 }), black: S({ color: '#0a090b', roughness: .35, metalness: .3 }),
      piping: S({ color: '#d9cfc0', metalness: .5, roughness: .4 }), knob: S({ color: '#121013', roughness: .3, metalness: .2 }), pointer: new THREE.MeshBasicMaterial({ color: '#fff4e6' }),
    };
    this.L = this.cabinet(); this.R = this.cabinet(); this.left(); this.right();
  }
  add(g, geo, mat, x = 0, y = 0, z = 0) { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; }
  cabinet() {
    const g = new THREE.Group(), M = this.mat, z = D / 2; this.root.add(g);
    this.add(g, rounded(W, H, D, .14, .05), M.tolex);
    const f = this.add(g, rounded(W - .16, H - .16, .04, .08, .012), M.piping, 0, 0, z); f.scale.z = .8;
    this.add(g, rounded(W - .22, H - .22, .05, .06, .012), M.cloth, 0, 0, z + .004);
    for (const x of [-1, 1]) for (const y of [-1, 1]) { // cantoneras y patas
      this.add(g, rounded(.3, .3, .1, .13, .03), M.chrome, x * (W / 2 - .11), y * (H / 2 - .11), z - .035);
      this.add(g, new THREE.SphereGeometry(.024, 10, 8), M.black, x * (W / 2 - .1), y * (H / 2 - .1), z + .02);
      if (y < 0) this.add(g, new THREE.CylinderGeometry(.09, .075, .08, 16), M.black, x * (W / 2 - .3), -H / 2 - .035, .1);
    }
    return g;
  }
  screw(g, x, y, z) { const m = this.add(g, new THREE.CylinderGeometry(.03, .03, .02, 12).rotateX(Math.PI / 2), this.mat.chrome, x, y, z); this.add(m, new THREE.BoxGeometry(.045, .008, .004), this.mat.black, 0, 0, .011).rotation.z = x * 9; }
  plate(g, w, h, x, y) { const z = D / 2 + .045; this.add(g, rounded(w, h, .05, .05, .012), this.mat.steel, x, y, z); for (const a of [-1, 1]) for (const b of [-1, 1]) this.screw(g, x + a * (w / 2 - .055), y + b * (h / 2 - .055), z + .03); return z + .026; }
  // Ventana hundida con contenido luminoso dibujado en un lienzo.
  screen(g, w, h, x, y, z, px, boost = 1.35) {
    this.add(g, rounded(w + .07, h + .07, .06, .04, .015), this.mat.black, x, y, z + .01);
    const t = canvasTex(Math.round(px * w), Math.round(px * h)), m = new THREE.MeshBasicMaterial({ map: t.t }); m.color.setScalar(boost);
    const q = this.add(g, new THREE.PlaneGeometry(w, h), m, x, y, z + .042); const gl = this.add(g, new THREE.PlaneGeometry(w, h), this.glass ||= new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, map: canvasTex(128, 64, (c, a, b) => { const k = c.createLinearGradient(0, 0, a * .7, b); k.addColorStop(0, 'rgba(255,255,255,.22)'); k.addColorStop(.32, 'rgba(255,255,255,.07)'); k.addColorStop(.34, 'rgba(255,255,255,0)'); c.fillStyle = k; c.fillRect(0, 0, a, b); }).t }), x, y, z + .075);
    gl.renderOrder = 32; return { ...t, m, q };
  }

  left() {
    const g = this.L, z = this.plate(g, W - .3, .62, 0, .36); this.score = this.screen(g, 1.84, .42, 0, .36, z, 300);
    const z2 = this.plate(g, W - .3, .66, 0, -.33);
    const print = canvasTex(256, 256, (c, w) => { // serigrafía alrededor del potenciómetro
      c.translate(w / 2, w / 2); c.fillStyle = c.strokeStyle = '#171214'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '800 44px Barlow,sans-serif';
      for (let i = 0; i < 4; i++) { const a = this.angle(i + 1), x = Math.sin(a), y = -Math.cos(a); c.lineWidth = 7; c.beginPath(); c.moveTo(x * 76, y * 76); c.lineTo(x * 88, y * 88); c.stroke(); c.fillText(i + 1, x * 108, y * 108); }
    });
    this.add(g, new THREE.PlaneGeometry(.64, .64), new THREE.MeshBasicMaterial({ map: print.t, transparent: true, depthWrite: false }), -.72, -.35, z2 + .004).renderOrder = 31;
    const k = this.knob = new THREE.Group(); k.position.set(-.72, -.35, z2); g.add(k);
    this.add(k, new THREE.CylinderGeometry(.165, .185, .05, 32).rotateX(Math.PI / 2), this.mat.chrome, 0, 0, .025);
    const flutes = new THREE.Shape(); for (let i = 0; i <= 60; i++) { const a = i / 60 * Math.PI * 2, r = .142 + .008 * Math.cos(a * 15); flutes[i ? 'lineTo' : 'moveTo'](Math.sin(a) * r, Math.cos(a) * r); }
    this.add(k, new THREE.ExtrudeGeometry(flutes, { depth: .13, bevelSize: .012, bevelThickness: .02, bevelSegments: 2 }), this.mat.knob, 0, 0, .05);
    this.add(k, new THREE.BoxGeometry(.03, .12, .012), this.mat.pointer, 0, .08, .203);
    this.mult = this.screen(g, .56, .4, -.06, -.33, z2, 300);
    this.jewels = []; const jw = new THREE.SphereGeometry(.05, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), rg = new THREE.TorusGeometry(.055, .013, 8, 20);
    for (let i = 0; i < 10; i++) { const x = .42 + i % 5 * .134, y = -.2 - (i / 5 | 0) * .135; this.add(g, rg, this.mat.black, x, y, z2 + .008); this.jewels.push(this.add(g, jw, new THREE.MeshStandardMaterial({ roughness: .3, metalness: 0, envMapIntensity: .35 }), x, y, z2 + .004)); }
    this.streak = this.screen(g, .5, .15, .69, -.5, z2, 300);
    // rótulo luminoso de la banda sobre el cabezal
    this.sign = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }); new THREE.TextureLoader().load('assets/logo.png', t => { t.colorSpace = THREE.SRGBColorSpace; this.sign.map = t; this.sign.needsUpdate = true; });
    this.add(g, new THREE.PlaneGeometry(1.3, .636), this.sign, 0, H / 2 + .33, 0).renderOrder = 31;
    this.posts = [-.32, .2].map(x => this.add(g, new THREE.CylinderGeometry(.014, .014, .3, 8), this.mat.chrome, x, H / 2 + .1, -.03));
  }
  right() {
    const g = this.R, z = this.plate(g, W - .3, 1.28, 0, 0), w = 1.86, h = .84, y = .15; this.vu = this.screen(g, w, h, 0, y, z, 260, 1);
    this.face(false); const n = this.pin = new THREE.Group(); n.position.set(0, y - h / 2 + .07, z + .058); g.add(n);
    this.add(n, new THREE.BoxGeometry(.018, .66, .008).translate(0, .33, 0), new THREE.MeshBasicMaterial({ color: '#160b08' }));
    this.add(g, new THREE.CylinderGeometry(.1, .1, .05, 24).rotateX(Math.PI / 2), this.mat.black, 0, y - h / 2 + .05, z + .062);
    this.plateText = this.screen(g, 1.5, .2, 0, -.47, z, 300);
    this.pilot = this.add(g, new THREE.SphereGeometry(.05, 16, 10), new THREE.MeshStandardMaterial({ color: '#ff2a10', emissive: '#ff2a10', roughness: .15 }), .93, -.47, z + .02);
    // válvulas de vacío: cada una es un sexto del Bueu Power
    const V = a => a.map(([x, y]) => new THREE.Vector2(x, y)), glass = new THREE.LatheGeometry(V([[.088, .06], [.105, .16], [.107, .34], [.09, .43], [.05, .48], [.018, .505], [.0001, .52]]), 24), base = new THREE.CylinderGeometry(.092, .098, .09, 20);
    const gm = new THREE.MeshStandardMaterial({ color: '#dfeaf0', transparent: true, opacity: .24, roughness: .04, metalness: .3, depthWrite: false });
    this.add(g, rounded(2, .07, .42, .03, .012), this.mat.steel, 0, H / 2 + .02, 0);
    const halo = canvasTex(64, 64, (c, s) => { const k = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); k.addColorStop(0, '#fff'); k.addColorStop(.4, '#555'); k.addColorStop(1, '#000'); c.fillStyle = k; c.fillRect(0, 0, s, s); }).t;
    this.tubes = [0, 1, 2, 3, 4, 5].map(i => {
      const v = new THREE.Group(); v.position.set((i - 2.5) * .33, H / 2 + .09, 0); g.add(v);
      this.add(v, base, this.mat.black, 0, .02, 0); this.add(v, new THREE.CylinderGeometry(.048, .048, .22, 14), new THREE.MeshStandardMaterial({ color: '#4a4648', metalness: .8, roughness: .4 }), 0, .23, -.01);
      const core = new THREE.MeshBasicMaterial(), a = this.add(v, new THREE.CylinderGeometry(.02, .02, .25, 8), core, -.045, .23, .05); this.add(v, a.geometry, core, .045, .23, .05); this.add(v, new THREE.SphereGeometry(.028, 10, 8), core, 0, .38, .02);
      const hm = new THREE.SpriteMaterial({ map: halo, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: false }), hs = new THREE.Sprite(hm); hs.position.set(0, .26, .1); hs.renderOrder = 33; v.add(hs);
      this.add(v, glass, gm).renderOrder = 32; return { core, hm, hs, k: 0 };
    });
  }
  angle(v) { return (v - 2.5) * .62; }
  face() {
    const { g, c, t } = this.vu, w = c.width, h = c.height, cx = w / 2, cy = h * .92, r = h * .7, A = 1.05;
    const k = g.createRadialGradient(cx, h, h * .1, cx, h * .7, w * .6); k.addColorStop(0, '#fff3cf'); k.addColorStop(.6, '#f0cf8e'); k.addColorStop(1, '#b9803c'); g.fillStyle = k; g.fillRect(0, 0, w, h);
    const P = a => [cx + Math.sin(a) * r, cy - Math.cos(a) * r];
    [['#c4120c', -A, -A / 3], ['#d99a00', -A / 3, A / 3], ['#128a30', A / 3, A]].forEach(([col, a, b]) => { g.strokeStyle = col; g.lineWidth = h * .11; g.beginPath(); g.arc(cx, cy, r, a - Math.PI / 2 + .012, b - Math.PI / 2 - .012); g.stroke(); });
    g.strokeStyle = '#1a0f0a'; for (let i = 0; i <= 20; i++) { const a = -A + i * A / 10, [x, y] = P(a), l = i % 5 ? .1 : .17; g.lineWidth = i % 5 ? 2 : 4; g.beginPath(); g.moveTo(x + Math.sin(a) * h * .06, y - Math.cos(a) * h * .06); g.lineTo(x + Math.sin(a) * h * (.06 + l * .6), y - Math.cos(a) * h * (.06 + l * .6)); g.stroke(); }
    g.fillStyle = '#1a0f0a'; g.textAlign = 'center'; g.font = `italic 800 ${h * .17}px Barlow,sans-serif`; g.fillText('Surtidito', cx, h * .62); t.needsUpdate = true;
  }
  set(k, v, f) { if (this.last[k] !== v) { this.last[k] = v; f(v); } }
  led(s, text, n, color) { // texto LED alineado a la derecha
    const { g, c, t } = s, w = c.width, h = c.height; g.fillStyle = '#0c0504'; g.fillRect(0, 0, w, h); const dh = h * .74, cw = Math.min(dh * .72, (w - h * .2) / n), dw = cw * .74, str = String(text).padStart(n, ' ').slice(-n);
    for (let i = 0; i < n; i++) digit(g, (w - cw * n) / 2 + i * cw, h * .13, dw, dh, str[i], color, '#241009'); t.needsUpdate = true;
  }
  reset() { this.last = {}; this.key = ''; this.shown = 0; this.in = 0; this.needle = 0; this.vel = 0; this.face(); }

  // Coloca un cabezal según su centro y ancho en píxeles, sea cual sea el campo de visión.
  place(g, cx, cy, wpx, ry, rx) {
    const u = 2 * DIST * Math.tan(this.cam.fov * Math.PI / 360) / innerHeight; g.position.set((cx - innerWidth / 2) * u, (innerHeight / 2 - cy) * u, -DIST); g.scale.setScalar(wpx * u / W);
    // se compensa la perspectiva de la esquina para que el frontal quede legible
    g.rotation.set(rx - Math.atan2(g.position.y, DIST) * -.75, ry - Math.atan2(g.position.x, DIST) * .75, 0);
  }
  // Rectángulo real que ocupa en pantalla, con válvulas y rótulo incluidos.
  bounds(g) {
    const p = this.tmp ||= new THREE.Vector3(), f = innerHeight / 2 / Math.tan(this.cam.fov * Math.PI / 360), b = { l: 1e9, t: 1e9, r: -1e9, b: -1e9 }; g.updateMatrix();
    for (const x of [-1.26, 1.26]) for (const [y, z] of [[-.86, .44], [-.86, -.38], [.82, .44], [.82, -.38], [1.44, .12], [1.44, -.12]]) {
      p.set(x, y, z).applyMatrix4(g.matrix); const X = innerWidth / 2 + p.x / -p.z * f, Y = innerHeight / 2 - p.y / -p.z * f;
      b.l = Math.min(b.l, X); b.r = Math.max(b.r, X); b.t = Math.min(b.t, Y); b.b = Math.max(b.b, Y);
    }
    return b;
  }
  // Lo ajusta a un hueco: nunca se sale de él, pegado al lado (dx) y al borde (dy) indicados.
  fit(g, box, want, dx, dy, ry, rx) {
    const bw = box.r - box.l, bh = box.b - box.t; let a = Math.min(want, bw), cx = dx < 0 ? box.l + a / 2 : box.r - a / 2, cy = dy < 0 ? box.t + a * .5 : box.b - a * .4;
    for (let k = 0; k < 5; k++) {
      this.place(g, cx, cy, a, ry, rx); const b = this.bounds(g), m = Math.min(1, Math.min(want, bw) / (b.r - b.l), bh / (b.b - b.t));
      if (m < .995) { a *= m; continue; }
      cx += dx < 0 ? box.l - b.l : box.r - b.r; cy += dy < 0 ? box.t - b.t : box.b - b.b;
    }
    this.place(g, cx, cy, a, ry, rx); return { cx, cy, a, ry, rx, box: this.bounds(g) };
  }
  showSign(v) { this.sign.visible = v; for (const p of this.posts) p.visible = v; }
  // f: rectángulo de los trastes en pantalla. El marcador va a los lados si cabe junto a ellos; si no, arriba.
  plan(f) {
    const w = innerWidth, h = innerHeight, touch = document.body.classList.contains('tactile'), key = [w, h, touch, this.cam.fov.toFixed(1), f.l | 0, f.t | 0].join();
    if (key === this.key) return; this.key = key;
    const gap = Math.min(f.l, w - f.r) - 18, sp = touch ? 72 : 0, want = Math.min(w * .22, h * .5, 390);
    this.top = gap < 128; this.showSign(!this.top);
    let bueu;
    if (this.top) {
      const pause = touch ? 62 : 0, far = h * (w < h ? .3 : .34), max = Math.min((w - pause - 26) / 2, 270);
      this.pl = this.fit(this.L, { l: 8, t: 10, r: 8 + max, b: far }, max, -1, -1, .1, .06);
      this.pr = this.fit(this.R, { l: w - pause - 8 - max, t: 10, r: w - pause - 8, b: far }, max, 1, -1, -.1, .06);
      bueu = Math.max(this.pr.box.b + 10, Math.min(h * .45, f.t - sp - 16));
    } else {
      const t = touch ? 70 + sp + 10 : 20, b = h - Math.max(8, h * .03);
      this.pl = this.fit(this.L, { l: 8, t: 20, r: f.l - 10, b }, want, -1, 1, .26, .02);
      this.pr = this.fit(this.R, { l: f.r + 10, t, r: w - 8, b }, want, 1, 1, -.26, .02);
      bueu = Math.max(68, this.pr.box.t - sp - 8);
    }
    document.documentElement.style.setProperty('--sp-top', Math.round(bueu) + 'px');
  }
  layout(pulse) {
    const o = (1 - this.in) ** 3, k = 1 + pulse * .012;
    for (const [g, p, d] of [[this.L, this.pl, -1], [this.R, this.pr, 1]]) {
      this.place(g, p.cx, p.cy, p.a, p.ry, p.rx); const u = g.scale.x * W / p.a; if (this.top) g.position.y += o * 260 * u; else g.position.x += d * o * p.a * 1.6 * u; g.scale.multiplyScalar(k);
    }
  }
  update(dt, e, pulse, on, frets) {
    this.root.visible = !!(on && e); if (!this.root.visible) return;
    this.t += dt; this.in = Math.min(1, this.in + dt * 1.4); this.plan(frets); this.layout(pulse);
    this.shown = e.score - this.shown < 1 ? e.score : this.shown + (e.score - this.shown) * Math.min(1, dt * 16);
    const c = e.spOn ? CYAN : MULT[e.mult - 1];
    this.set('s', Math.round(this.shown) + c, () => this.led(this.score, Math.round(this.shown), 7, e.spOn ? CYAN : '#ff5a2a'));
    this.set('m', e.total + c, () => { this.led(this.mult, e.total, 2, c); const { g, c: k, t } = this.mult; g.fillStyle = c; g.font = `italic 800 ${k.height * .52}px Barlow,sans-serif`; g.fillText('x', k.width * .1, k.height * .8); t.needsUpdate = true; this.flash = 1; });
    this.flash = Math.max(0, (this.flash || 0) - dt * 3); this.mult.m.color.setScalar(1.35 + this.flash * 1.6);
    this.set('k', e.streak, v => this.led(this.streak, v, 4, '#ff5a2a'));
    this.knobA = lerp(this.knobA, this.angle(e.mult), Math.min(1, dt * 9)); this.knob.rotation.z = -this.knobA;
    const f = e.streak >= 30 ? 10 : e.streak % 10; this.set('p', f + c, () => this.jewels.forEach((j, i) => { j.material.color.set(i < f ? c : OFF); j.material.emissive.set(i < f ? c : '#000'); j.material.emissiveIntensity = .85; }));
    // aguja con inercia, como la de un vúmetro real
    const goal = (e.rock - .5) * 2.1 + pulse * .05; this.vel += ((goal - this.needle) * 90 - this.vel * 11) * Math.min(dt, .03); this.needle = Math.max(-1.12, Math.min(1.12, this.needle + this.vel * Math.min(dt, .03))); this.pin.rotation.z = -this.needle;
    const low = e.rock < .25; this.vu.m.color.set(low ? '#ff7a5a' : '#ffffff').multiplyScalar(low ? .7 + .3 * Math.sin(this.t * 10) : .85 + pulse * .12); this.pilot.material.emissiveIntensity = .5 + pulse * 1.6;
    const ready = e.sp >= .5 && !e.spOn, hot = ready || e.spOn; const blink = ready ? .75 + .25 * Math.sin(this.t * 11) : 1;
    this.tubes.forEach((v, i) => { v.k = lerp(v.k, Math.max(0, Math.min(1, e.sp * 6 - i)), Math.min(1, dt * 8)); const fl = .92 + .08 * Math.sin(this.t * 31 + i * 5); v.core.color.set(hot ? CYAN : '#ff7a1c').multiplyScalar(.12 + v.k * 2.2 * fl * blink); v.hm.color.set(hot ? CYAN : '#ff6a14').multiplyScalar(v.k * .75 * fl * blink); v.hs.scale.setScalar(.75); });
    this.set('n', hot ? (e.spOn ? 2 : 1) : 0, v => { const { g, c: k, t } = this.plateText; g.fillStyle = '#0c0504'; g.fillRect(0, 0, k.width, k.height); g.fillStyle = v ? CYAN : '#8a4a30'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `italic 800 ${k.height * .82}px Barlow,sans-serif`; g.fillText('BUEU POWER', k.width / 2, k.height * .55); t.needsUpdate = true; });
    this.plateText.m.color.setScalar(hot ? 1.1 + .5 * blink : 1); this.sign.color.setScalar(.75 + pulse * .55);
  }
}
