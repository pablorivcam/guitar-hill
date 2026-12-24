// Escenario 3D: mástil, notas, fuego, público, focos y pantalla de fondo.
import * as THREE from 'three';
import { EffectComposer } from '../vendor/three/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/three/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../vendor/three/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from '../vendor/three/postprocessing/ShaderPass.js';
import { OutputPass } from '../vendor/three/postprocessing/OutputPass.js';
import { RoomEnvironment } from '../vendor/three/environments/RoomEnvironment.js';

import { Amps } from './amps.js';

export const COLORS = ['#12c93c', '#f0141e', '#ffd000', '#1f6bff', '#ff7a0a'];
const LANE = COLORS.map(c => new THREE.Color(c)), CYAN = new THREE.Color('#35d6ff'), WHITE = new THREE.Color('#ffffff');
const FAR = 36, NEAR = 3.4, HALF = 2.62, MAXN = 160, MAXP = 1100;
const NOISE = `
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*vn(p);p=p*2.03+17.;a*=.5;}return s;}`;

export class Stage {
  constructor(canvas) {
    const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1; r.autoClear = false;
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(48, 1, .1, 120);
    const pm = new THREE.PMREMGenerator(r); this.scene.environment = pm.fromScene(new RoomEnvironment(), .03).texture; this.scene.environmentIntensity = .75;
    const key = new THREE.DirectionalLight('#fff2e2', 2.2); key.position.set(-3, 8, 4); this.scene.add(key);
    this.time = 0; this.flip = 1; this.speed = 15; this.scroll = 0; this.shake = 0; this.spMix = 0; this.view = 'menu'; this.camT = 0;
    this.pressed = [0, 0, 0, 0, 0]; this.fire = [0, 0, 0, 0, 0]; this.quality = 'auto'; this.ratio = 1; this.slow = 0;
    this.backdrop(); this.lights(); this.crowd(); this.highway(); this.frets(); this.gems(); this.tails(); this.particles();
    this.scene.add(this.cam); this.amps = new Amps(this.cam);
    this.composer = new EffectComposer(r, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }));
    this.composer.addPass(new RenderPass(this.scene, this.cam));
    // Un solo píxel NaN o infinito se extendería por toda la pantalla al desenfocar el resplandor: se limpia antes.
    this.composer.addPass(new ShaderPass({
      uniforms: { tDiffuse: { value: null } }, vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: 'varying vec2 v;uniform sampler2D tDiffuse;float k(float x){return x>0.&&x<1e4?min(x,12.):x>=1e4?12.:0.;}void main(){vec3 c=texture2D(tDiffuse,v).rgb;gl_FragColor=vec4(k(c.r),k(c.g),k(c.b),1.);}',
    }));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), .55, .55, .92); this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    addEventListener('resize', () => this.resize()); this.resize();
  }
  resize() {
    const w = innerWidth, h = innerHeight, px = Math.min(devicePixelRatio || 1, matchMedia('(pointer: coarse)').matches ? 1.5 : 2) * this.ratio;
    this.r.setPixelRatio(px); this.r.setSize(w, h, false); this.composer.setPixelRatio(px); this.composer.setSize(w, h);
    this.cam.aspect = w / h; this.bd.uniforms.uAspect.value = w / h;
  }
  setQuality(q) { this.quality = q; this.ratio = q === 'baja' ? .65 : 1; this.bloom.enabled = q !== 'baja'; this.slow = 0; this.resize(); }
  adapt(dt) { // en "auto" baja la resolución si el equipo no llega
    if (this.quality !== 'auto' || dt > .25) return;
    this.slow = this.slow * .985 + (dt > .022 ? 1 : 0) * .015;
    if (this.slow > .5 && this.ratio > .5) { this.ratio -= .17; this.slow = 0; if (this.ratio < .7) this.bloom.enabled = false; this.resize(); }
  }

  /* ---------- Fondo: logo con humo o carrusel de imágenes ---------- */
  backdrop() {
    const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); blank.needsUpdate = true; this.blank = blank;
    this.bd = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, defines: { TAPS: 14 },
      uniforms: { uA: { value: blank }, uB: { value: blank }, uLogo: { value: blank }, uFa: { value: new THREE.Vector4(1, .5, .5, 1) }, uFb: { value: new THREE.Vector4(1, .5, .5, 1) }, uMix: { value: 0 }, uImg: { value: 0 }, uAspect: { value: 1 }, uTime: { value: 0 }, uBeat: { value: 0 }, uSp: { value: 0 }, uLogoPos: { value: new THREE.Vector3(.5, .7, .62) }, uDim: { value: 1 } },
      vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,1.,1.);}',
      fragmentShader: `varying vec2 vUv;uniform sampler2D uA,uB,uLogo;uniform vec4 uFa,uFb;uniform vec3 uLogoPos;uniform float uMix,uImg,uAspect,uTime,uBeat,uSp,uDim;${NOISE}
      // f = zoom, centro x, centro y, proporción de la imagen
      vec2 fit(vec2 uv,vec4 f){uv.y=(uv.y-.28)/.72;float A=uAspect/.72;vec2 s=A>f.w?vec2(1.,f.w/A):vec2(A/f.w,1.);s/=f.x;vec2 c=clamp(f.yz,s*.5,1.-s*.5);return c+(uv-.5)*s;}
      vec3 shot(sampler2D t,vec4 f,float blur){vec3 s=vec3(0);float j=h21(gl_FragCoord.xy+uTime);
        for(int i=0;i<TAPS;i++){float k=(float(i)+j)/float(TAPS);float a=k*39.;vec2 o=vec2(cos(a),sin(a))*sqrt(k)*blur*.035;s+=texture2D(t,fit((vUv-.5)*(1.-blur*.4*k)+.5+o,f)).rgb;}return s/float(TAPS);}
      float logo(vec2 o){vec2 p=(vUv-uLogoPos.xy+o)*vec2(uAspect,1.);float w=min(uLogoPos.z*uAspect,1.25)*(1.+uBeat*.025);p/=vec2(w,w*.4893);p+=.5;if(p.x<0.||p.y<0.||p.x>1.||p.y>1.)return 0.;return texture2D(uLogo,p).a;}
      void main(){
        vec2 q=(vUv-.5)*vec2(uAspect,1.);float n=fbm(q*2.2+vec2(uTime*.05,-uTime*.09)+fbm(q*3.+uTime*.06));vec3 c;
        if(uImg>.5){
          vec3 a=uMix<1.?shot(uA,uFa,uMix):vec3(0),b=uMix>0.?shot(uB,uFb,1.-uMix):vec3(0);
          c=mix(a,b,smoothstep(.25,.75,uMix));
          float l=dot(c,vec3(.3,.6,.1));c=mix(vec3(l),c,.85);c=pow(max(c,0.),vec3(1.35));
          float grain=h21(floor(gl_FragCoord.xy/1.5)+fract(uTime)*91.);c*=.9+.22*(grain-.5);
          c*=mix(vec3(.44,.34,.32),vec3(.40,.38,.38),l)*(.82+.35*uBeat);
          c+=vec3(.5,.05,.02)*pow(max(n,0.),2.5)*.5;
        }else{
          float glow=0.;for(int i=0;i<12;i++){float a=float(i)*.524;glow+=logo(vec2(cos(a),sin(a)*1.6)*.016)+logo(vec2(cos(a+.3),sin(a+.3)*1.6)*.04)*.7;}glow/=20.;
          c=mix(vec3(.012,.010,.014),vec3(.34,.035,.018),pow(max(n,0.),1.7)*(1.1+uBeat*.7));
          c+=vec3(.9,.12,.05)*glow*(.35+.65*uBeat);
          float j=(h21(vec2(floor(vUv.y*90.),floor(uTime*18.)))-.5)*uBeat*.004;
          c=mix(c,vec3(.95,.92,.88),logo(vec2(j,0))*(.72+.2*uBeat));
        }
        c=mix(c,c*vec3(.35,.8,1.5)+vec3(0.,.03,.08)*n,uSp*.75);
        c*=smoothstep(.26,.6,vUv.y)*(1.-.55*dot(vUv-vec2(.5,.6),vUv-vec2(.5,.6))*2.);
        gl_FragColor=vec4(c*uDim,1.);}`,
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.bd); m.frustumCulled = false; m.renderOrder = -100; this.scene.add(m);
    this.shots = []; this.shotAt = 0;
    new THREE.TextureLoader().load('assets/logo.png', t => { this.bd.uniforms.uLogo.value = t; });
  }
  setImages(images = []) {
    for (const t of new Set((this.shots || []).map(s => s.tex))) t.dispose();
    const U = this.bd.uniforms; this.shots = []; U.uMix.value = 0; U.uImg.value = images.length ? 1 : 0;
    U.uA.value = U.uB.value = this.blank;
    if (!images.length) return;
    // Con pocas imágenes se alternan encuadres distintos de cada una para que el carrusel no pare.
    const frames = images.length > 3 ? [[1.04, .5, .58]] : images.length > 1 ? [[1.04, .5, .58], [1.4, .62, .6]] : [[1.02, .5, .47], [1.55, .36, .58], [1.55, .76, .6], [1.25, .52, .54]];
    const tex = images.map(c => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; return { t, a: c.width / c.height }; });
    for (const f of frames) for (const { t, a } of tex) this.shots.push({ tex: t, f, a });
    this.shot = 0; this.shotAge = 0; U.uA.value = this.shots[0].tex;
  }
  carousel(dt, beat) {
    if (!this.shots.length) return;
    const U = this.bd.uniforms, hold = Math.max(5, beat * 16), trans = Math.min(1.6, beat * 3);
    this.shotAge += dt;
    const n = this.shots.length, A = this.shots[this.shot], B = this.shots[(this.shot + 1) % n], k = Math.max(0, (this.shotAge - hold + trans) / trans);
    const age = this.shotAge, ease = k * k * (3 - 2 * k);
    U.uFa.value.set(A.f[0] * (1 + (age + trans) * .012 + ease * .5), A.f[1], A.f[2], A.a);
    U.uFb.value.set(B.f[0] * (1 + Math.max(0, age - hold + trans) * .012 + (1 - ease) * .35), B.f[1], B.f[2], B.a);
    U.uB.value = B.tex; U.uMix.value = Math.min(1, ease);
    if (k >= 1) { this.shot = (this.shot + 1) % n; this.shotAge = 0; U.uA.value = B.tex; U.uMix.value = 0; U.uFa.value.copy(U.uFb.value); }
  }

  /* ---------- Focos y público ---------- */
  lights() {
    const g = new THREE.PlaneGeometry(1, 1); g.translate(0, -.5, 0);
    this.beams = [];
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        uniforms: { c: { value: new THREE.Color() }, p: { value: 0 } },
        vertexShader: 'varying vec2 v;void main(){v=uv;vec3 q=position;q.x*=mix(1.,.05,uv.y);gl_Position=projectionMatrix*modelViewMatrix*vec4(q,1.);}',
        fragmentShader: 'varying vec2 v;uniform vec3 c;uniform float p;void main(){float x=abs(v.x-.5)*2.;float a=pow(max(1.-x,0.),1.6)*pow(max(v.y,0.),1.8)*.55+smoothstep(.965,1.,v.y)*2.*max(1.-x,0.);gl_FragColor=vec4(c*a*p,1.);}',
      }));
      m.position.set((i - 3.5) * 5.2, 15.5, -27); m.scale.set(8, 24, 1); m.renderOrder = -50; this.scene.add(m); this.beams.push(m);
    }
  }
  crowd() {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 256; const g = c.getContext('2d');
    g.lineCap = g.lineJoin = 'round'; g.strokeStyle = g.fillStyle = '#fff';
    const line = (w, ...p) => { g.lineWidth = w; g.beginPath(); g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.stroke(); };
    const horns = (x, y) => { g.beginPath(); g.ellipse(x, y, 11, 12, 0, 0, 7); g.fill(); line(6, x - 8, y, x - 11, y - 27); line(6, x + 8, y, x + 11, y - 24); line(6, x - 10, y + 4, x + 5, y + 5); };
    const fist = (x, y) => { g.beginPath(); g.ellipse(x, y, 12, 14, 0, 0, 7); g.fill(); };
    for (let k = 0; k < 4; k++) {
      g.save(); g.translate(k * 256 + 128, 0);
      g.beginPath(); g.ellipse(0, 126, 23, 29, 0, 0, 7); g.fill(); line(24, 0, 145, 0, 175);
      g.beginPath(); g.moveTo(-58, 256); g.quadraticCurveTo(-62, 172, -22, 166); g.lineTo(22, 166); g.quadraticCurveTo(62, 172, 58, 256); g.fill();
      if (k === 0) { line(22, 48, 190, 74, 128, 58, 62); horns(57, 46); }
      if (k === 1) { line(22, -48, 190, -80, 130, -62, 66); fist(-61, 52); line(22, 48, 190, 82, 134, 68, 74); fist(67, 60); }
      if (k === 2) { line(22, -48, 190, -70, 124, -50, 58); horns(-49, 42); g.beginPath(); g.ellipse(0, 138, 32, 40, 0, 0, 7); g.fill(); }
      if (k === 3) { line(22, 48, 190, 66, 120, 88, 60); fist(90, 46); }
      g.restore();
    }
    const N = 230, geo = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1)), o = [];
    let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (let i = 0; i < N; i++) { const z = -26 + 25 * i / N + rnd(), side = i % 2 ? 1 : -1; o.push([side * (4.3 + rnd() * (5 + (-z) * .75)), -3 - rnd() * .5, z, rnd()]); }
    o.sort((a, b) => a[2] - b[2]);
    geo.setAttribute('o', new THREE.InstancedBufferAttribute(new Float32Array(o.flat()), 4)); geo.instanceCount = N;
    this.crowdM = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { m: { value: new THREE.CanvasTexture(c) }, t: { value: 0 }, b: { value: 0 }, e: { value: 0 }, c: { value: new THREE.Color('#ff5a30') } },
      vertexShader: `attribute vec4 o;varying vec2 v;varying float d,h;uniform float t,b,e;void main(){float k=floor(o.w*3.999);float f=o.w*40.;float up=abs(sin(b*3.14159+f*.06))*(.18+.45*e);
        v=vec2((uv.x+k)*.25,uv.y);h=uv.y;d=-o.z/26.;vec3 p=vec3(position.x*3.4+sin(t*1.7+f)*.12*(uv.y+.2),(position.y+.5)*3.6+up,0.)+o.xyz;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
      fragmentShader: 'varying vec2 v;varying float d,h;uniform sampler2D m;uniform vec3 c;uniform float e;void main(){float a=texture2D(m,v).a;if(a<.05)discard;float r=a-texture2D(m,v+vec2(.004,.022)).a;vec3 k=mix(vec3(.004,.003,.005),vec3(.05,.022,.022),d)+c*max(r,0.)*(.07+.2*e)*h;gl_FragColor=vec4(k,a*smoothstep(0.,.12,h));}',
    });
    const m = new THREE.Mesh(geo, this.crowdM); m.frustumCulled = false; m.renderOrder = -40; this.scene.add(m);
  }

  /* ---------- Mástil ---------- */
  highway() {
    const c = document.createElement('canvas'); c.width = 512; c.height = 1536; const g = c.getContext('2d');
    g.fillStyle = '#17151a'; g.fillRect(0, 0, 512, 1536);
    let s = 3; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
    for (let i = 0; i < 900; i++) { const v = rnd() * 40 | 0; g.strokeStyle = `rgba(${v + 30},${v + 22},${v + 24},${rnd() * .3})`; g.lineWidth = rnd() * 3; const x = rnd() * 512, y = rnd() * 1536; g.beginPath(); g.moveTo(x, y); g.lineTo(x + rnd() * 10 - 5, y + rnd() * 380); g.stroke(); }
    for (let i = 0; i < 60; i++) { g.strokeStyle = `rgba(200,190,185,${rnd() * .09})`; g.lineWidth = .8; const x = rnd() * 512, y = rnd() * 1536; g.beginPath(); g.moveTo(x, y); g.lineTo(x + rnd() * 160 - 80, y + rnd() * 200 - 100); g.stroke(); }
    const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const im = new Image(); im.onload = () => { // el logo de la banda, pintado en el mástil
      g.save(); g.translate(256, 768); g.rotate(-Math.PI / 2); g.globalAlpha = .3; g.drawImage(im, -470, -230, 940, 460); g.restore(); tex.needsUpdate = true;
    }; im.src = 'assets/logo.png';
    this.hw = new THREE.ShaderMaterial({
      transparent: true, uniforms: { map: { value: tex }, s: { value: 0 }, sp: { value: 0 }, b: { value: 0 }, t: { value: 0 }, danger: { value: 0 }, press: { value: [0, 0, 0, 0, 0] }, col: { value: LANE } },
      vertexShader: 'varying vec3 w;void main(){vec4 p=modelMatrix*vec4(position,1.);w=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}',
      fragmentShader: `varying vec3 w;uniform sampler2D map;uniform float s,sp,b,t,danger,press[5];uniform vec3 col[5];${NOISE}
      float ln(float x,float k){float f=fwidth(x);return (1.-smoothstep(k,k+f*1.5,abs(x)))*min(1.,k*2./f+.25);}
      void main(){float z=-w.z,u=w.x/5.24+.5;vec3 c=texture2D(map,vec2(u,(z+s)/15.72)).rgb*1.15;
        c+=vec3(.35,.6,.9)*sp*(.10+.25*pow(vn(vec2(w.x*2.,(z+s)*.7-t*3.))+1e-4,3.));
        c+=vec3(.8,.02,0.)*danger*(.12+.12*sin(t*9.))*smoothstep(1.4,2.6,abs(w.x));
        for(int i=0;i<5;i++){float d=w.x-(float(i)-2.);
          c=mix(c,mix(vec3(.50,.47,.45),vec3(.4,.85,1.),sp),ln(d,.011)*.55);
          c+=col[i]*press[i]*(1.-smoothstep(.1,.5,abs(d)))*exp(-max(z,0.)*.22)*.55*step(-.3,z);}
        for(int i=0;i<4;i++)c*=1.-.45*ln(w.x-(float(i)-1.5),.012);
        c*=1.-.35*smoothstep(1.9,2.6,abs(w.x));c*=1.+.18*b;
        float a=(1.-smoothstep(${(FAR * .62).toFixed(1)},${FAR.toFixed(1)},z));gl_FragColor=vec4(c,a*.97);}`,
    });
    const p = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2, FAR + NEAR), this.hw); p.rotation.x = -Math.PI / 2; p.position.z = (NEAR - FAR) / 2; p.renderOrder = 0; this.scene.add(p);
    this.rail = new THREE.ShaderMaterial({
      transparent: true, uniforms: { sp: this.hw.uniforms.sp, b: this.hw.uniforms.b },
      vertexShader: 'varying vec3 w,n;void main(){vec4 p=modelMatrix*vec4(position,1.);w=p.xyz;n=normal;gl_Position=projectionMatrix*viewMatrix*p;}',
      fragmentShader: `varying vec3 w,n;uniform float sp,b;void main(){float z=-w.z,x=(abs(w.x)-${HALF.toFixed(2)})/.2;vec3 c=mix(vec3(.05),vec3(.62,.6,.6),pow(max(0.,1.-abs(x-.35)*2.2),3.))*(n.y>.5?1.:.35);
        c+=mix(vec3(1.5,.18,.06),vec3(.2,1.2,2.2),sp)*(1.-smoothstep(0.,.16,abs(x-.82)))*(.55+.9*b)*step(.5,n.y);gl_FragColor=vec4(c,1.-smoothstep(${(FAR * .62).toFixed(1)},${FAR.toFixed(1)},z));}`,
    });
    for (const k of [-1, 1]) { const m = new THREE.Mesh(new THREE.BoxGeometry(.2, .22, FAR + NEAR), this.rail); m.position.set(k * (HALF + .1), .01, (NEAR - FAR) / 2); m.renderOrder = 1; this.scene.add(m); }
    this.lines = new THREE.InstancedMesh(new THREE.PlaneGeometry(HALF * 2, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, opacity: .5, depthWrite: false }), 60);
    this.lines.frustumCulled = false; this.lines.renderOrder = 2; this.scene.add(this.lines); this.lines.setColorAt(0, WHITE);
  }

  /* ---------- Trastes de la línea de golpeo ---------- */
  frets() {
    const V = (...a) => { const o = []; for (let i = 0; i < a.length; i += 2) o.push(new THREE.Vector2(a[i], a[i + 1])); return o; };
    const ring = new THREE.LatheGeometry(V(.49, .0, .46, .12, .41, .16, .36, .13, .34, .02), 40), cup = new THREE.LatheGeometry(V(.35, .03, 0, .03), 32);
    const head = new THREE.LatheGeometry(V(.25, -.1, .24, .04, .21, .1, .15, .125, 0, .13), 32), steel = new THREE.LatheGeometry(V(.335, .0, .32, .05, .285, .06, .25, .0), 32);
    const chrome = new THREE.MeshStandardMaterial({ color: '#c9c6c4', metalness: 1, roughness: .22 }), black = new THREE.MeshStandardMaterial({ color: '#08080a', roughness: .6 });
    const bar = new THREE.Mesh(new THREE.BoxGeometry(HALF * 2, .05, .62), new THREE.MeshStandardMaterial({ color: '#141216', metalness: .8, roughness: .35 })); bar.position.y = .01; bar.renderOrder = 3; this.scene.add(bar);
    this.btn = LANE.map((c, i) => {
      const g = new THREE.Group(), rm = new THREE.MeshStandardMaterial({ color: c, metalness: .35, roughness: .25, emissive: c, emissiveIntensity: .25 }), hm = new THREE.MeshStandardMaterial({ color: '#1b1a1d', metalness: .6, roughness: .3, emissive: c, emissiveIntensity: .12 });
      const h = new THREE.Mesh(head, hm); g.add(new THREE.Mesh(ring, rm), new THREE.Mesh(cup, black), new THREE.Mesh(steel, chrome), h); g.position.y = .03; g.children.forEach(m => m.renderOrder = 6); this.scene.add(g);
      const flame = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 2.6).translate(0, 1.05, 0), new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, uniforms: { l: { value: 0 }, t: { value: 0 }, c: { value: new THREE.Color() }, k: { value: i * 7.3 } },
        vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: `varying vec2 v;uniform float l,t,k;uniform vec3 c;${NOISE}void main(){float y=v.y*1.12-.1;vec2 p=vec2((v.x-.5)*2.,y);float n=fbm(vec2(p.x*2.6+k,p.y*2.4-t*4.5));p.x+=(n-.5)*.9*y;
          float w=mix(.52,.08,smoothstep(0.,1.,y/max(l,.05)));float f=(1.-smoothstep(w*.15,w,abs(p.x)))*smoothstep(-.1,.03,y)*(1.-smoothstep(l*.25,l*1.05+.001,y+(n-.5)*.35));
          vec3 q=mix(c*1.1,vec3(1.,.62,.18),smoothstep(.15,.6,f));q=mix(q,vec3(1.,.95,.8),smoothstep(.6,1.,f));gl_FragColor=vec4(q*f*1.05*smoothstep(0.,.25,l),1.);}`,
      })); flame.position.set(0, .1, .05); flame.renderOrder = 20; this.scene.add(flame);
      return { g, h, rm, hm, flame, c };
    });
  }

  /* ---------- Notas ---------- */
  gems() {
    const V = (...a) => { const o = []; for (let i = 0; i < a.length; i += 2) o.push(new THREE.Vector2(a[i], a[i + 1])); return o; };
    const glow = (k, o) => { const m = new THREE.MeshStandardMaterial(o); m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', `totalEmissiveRadiance+=diffuseColor.rgb*${k.toFixed(2)};`); }; return m; };
    const star = new THREE.Shape(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 + Math.PI / 2, r = i % 2 ? .24 : .5; star[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
    const sg = new THREE.ExtrudeGeometry(star, { depth: .09, bevelEnabled: true, bevelSize: .05, bevelThickness: .06, bevelSegments: 3 }).rotateX(-Math.PI / 2).translate(0, .06, 0);
    const mk = (geo, mat) => { const m = new THREE.InstancedMesh(geo, mat, MAXN); m.frustumCulled = false; m.renderOrder = 8; m.count = 0; m.setColorAt(0, WHITE); this.scene.add(m); return m; };
    this.gm = {
      base: mk(new THREE.LatheGeometry(V(.47, 0, .48, .06, .44, .12, .38, .13), 36), glow(.05, { color: '#d8d5d2', metalness: 1, roughness: .2 })),
      body: mk(new THREE.LatheGeometry(V(.41, .06, .39, .17, .33, .23, .2, .26), 36), glow(.32, { metalness: .15, roughness: .22 })),
      cap: mk(new THREE.LatheGeometry(V(.215, .24, .2, .31, .14, .345, .0001, .355), 28), glow(.25, { color: '#f4efe9', metalness: .1, roughness: .25 })),
      star: mk(sg, glow(.4, { metalness: .25, roughness: .2 })),
    };
  }
  tails() {
    const geo = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1, 1, 40).rotateX(-Math.PI / 2));
    this.ta = new THREE.InstancedBufferAttribute(new Float32Array(MAXN * 4), 4); this.tc = new THREE.InstancedBufferAttribute(new Float32Array(MAXN * 3), 3);
    geo.setAttribute('a', this.ta); geo.setAttribute('c', this.tc); geo.instanceCount = 0; this.tg = geo;
    this.tm = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { t: { value: 0 }, w: { value: 0 } }, // a = x, z inicial, z final, estado (0 espera, 1 sostenida, 2 soltada)
      vertexShader: 'attribute vec4 a;attribute vec3 c;varying vec3 k;varying vec2 v;varying float s,z;uniform float t,w;void main(){v=uv;k=c;s=a.w;float zz=mix(a.y,a.z,uv.y);z=-zz;float on=step(.5,a.w)*step(a.w,1.5);float x=a.x+position.x*(.2+.1*on)+on*sin(zz*2.2+t*26.)*(.008+.2*w);gl_Position=projectionMatrix*viewMatrix*vec4(x,.075,zz,1.);}',
      fragmentShader: `varying vec3 k;varying vec2 v;varying float s,z;uniform float t;void main(){float e=max(0.,1.-abs(v.x-.5)*2.);float on=step(.5,s)*step(s,1.5);vec3 q=k*(.4+.6*e);q=mix(q,k*1.25+vec3(.6)*pow(e,3.)*(.8+.2*sin(z*5.-t*40.)),on);if(s>1.5)q=vec3(.12);gl_FragColor=vec4(q,smoothstep(0.,.25,e)*(1.-smoothstep(${(FAR * .62).toFixed(1)},${FAR.toFixed(1)},z)));}`,
    });
    const m = new THREE.Mesh(geo, this.tm); m.frustumCulled = false; m.renderOrder = 5; this.scene.add(m);
  }

  /* ---------- Chispas ---------- */
  particles() {
    const g = this.pg = new THREE.BufferGeometry(); this.pp = new Float32Array(MAXP * 3); this.pc = new Float32Array(MAXP * 4); this.pv = new Float32Array(MAXP * 3); this.pl = new Float32Array(MAXP * 3); this.pi = 0;
    g.setAttribute('position', new THREE.BufferAttribute(this.pp, 3)); g.setAttribute('c', new THREE.BufferAttribute(this.pc, 4));
    this.pmat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { h: { value: 800 } },
      vertexShader: 'attribute vec4 c;varying vec3 k;uniform float h;void main(){k=c.rgb;vec4 p=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*p;gl_PointSize=c.a*h/-p.z;if(c.a<=0.)gl_Position=vec4(2.,2.,2.,1.);}',
      fragmentShader: 'varying vec3 k;void main(){float d=length(gl_PointCoord-.5)*2.;float a=pow(max(0.,1.-d),1.8);gl_FragColor=vec4(k*a*1.6,1.);}',
    });
    const m = new THREE.Points(g, this.pmat); m.frustumCulled = false; m.renderOrder = 21; this.scene.add(m);
  }
  spawn(x, y, z, vx, vy, vz, life, size, c, k = 1) {
    const i = this.pi = (this.pi + 1) % MAXP;
    this.pp.set([x, y, z], i * 3); this.pv.set([vx, vy, vz], i * 3); this.pl.set([life, life, size], i * 3); this.pc.set([c.r * k, c.g * k, c.b * k, size], i * 4);
  }
  x(lane) { return (lane - 2) * this.flip; }
  color(l, sp) { return sp ? CYAN : LANE[l]; }
  burst(lane, sp, big) {
    const x = this.x(lane), c = this.color(lane, sp), R = Math.random; this.fire[lane] = 1; this.btn[lane].flame.material.uniforms.c.value.copy(c);
    for (let i = 0; i < (big ? 26 : 16); i++) { const a = R() * 6.28, v = 1 + R() * 3; this.spawn(x + Math.cos(a) * .3, .25, Math.sin(a) * .25, Math.cos(a) * v, 2.5 + R() * 5, Math.sin(a) * v * .6, .3 + R() * .4, .06 + R() * .1, i % 3 ? c : WHITE, 1.4); }
  }
  power() { for (let i = 0; i < 260; i++) { const s = Math.random() < .5 ? -1 : 1, z = 1 - Math.random() * 26; this.spawn(s * HALF, .2, z, s * Math.random() * 1.5, 3 + Math.random() * 7, 0, .6 + Math.random() * .8, .12 + Math.random() * .16, CYAN, 1.5); } this.shake = .35; }
  press(l, on) { this.pressed[l] = on ? 1 : 0; }
  clear() { this.pressed.fill(0); this.fire.fill(0); this.pl.fill(0); this.pc.fill(0); }

  /* ---------- Fotograma ---------- */
  render(dt, s) {
    // s: { t, engine, beats, beat, energy, whammy, dim }
    this.time += dt; const T = this.time, e = s.engine, t = s.t, M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();
    const phase = ((t / s.beat) % 1 + 1) % 1, pulse = Math.exp(-phase * 5) * (.35 + .65 * s.energy);
    this.spMix += ((e?.spOn ? 1 : 0) - this.spMix) * Math.min(1, dt * 6); const sp = this.spMix;

    const B = this.bd.uniforms; B.uTime.value = T; B.uBeat.value = pulse; B.uSp.value = sp; B.uDim.value += ((s.dim ?? 1) - B.uDim.value) * Math.min(1, dt * 5); this.carousel(dt, s.beat);
    const portrait = this.cam.aspect < 1, menu = this.view === 'menu';
    B.uLogoPos.value.set(menu && !portrait ? .75 : .5, portrait ? .85 : menu ? .755 : .83, portrait ? .8 : menu ? .43 : .36);

    this.beams.forEach((m, i) => { m.rotation.z = Math.sin(T * .55 + i * 1.9) * .38 + (3.5 - i) * -.05; const u = m.material.uniforms; u.p.value = (i % 2 === Math.floor(t / s.beat) % 2 ? .35 + .8 * pulse : .22) * (menu ? .6 : 1); u.c.value.set(i % 3 === 0 ? '#ffe9d6' : '#ff3414').lerp(C.set('#2bb8ff'), sp); });
    const K = this.crowdM.uniforms; K.t.value = T; K.b.value = t / s.beat; K.e.value = Math.min(1, s.energy * .8 + sp * .3); K.c.value.set('#ff5a30').lerp(CYAN, sp);

    const H = this.hw.uniforms; H.s.value = t * this.speed; H.sp.value = sp; H.b.value = pulse; H.t.value = T; H.danger.value = e && !s.demo ? Math.max(0, 1 - e.rock / .22) : 0;
    let n = 0;
    for (const b of s.beats) { const z = -(b.t - t) * this.speed; if (z > NEAR) continue; if (z < -FAR * .9 || n >= 60) break; M.compose(P.set(0, .012, z), Q.identity(), S.set(1, 1, b.bar ? .13 : .05)); this.lines.setMatrixAt(n, M); this.lines.setColorAt(n++, C.setScalar((b.bar ? .8 : .33) * Math.min(1, 1.25 + z / (FAR * .75)))); }
    this.lines.count = n; this.lines.instanceMatrix.needsUpdate = this.lines.instanceColor.needsUpdate = true;

    // Notas y colas
    const cnt = { base: 0, body: 0, cap: 0, star: 0 }; let tails = 0;
    const put = (k, c) => { const m = this.gm[k]; if (cnt[k] < MAXN) { m.setMatrixAt(cnt[k], M); m.setColorAt(cnt[k]++, c); } };
    if (e) {
      let i = e.head; while (i > 0 && (e.notes[i - 1].end > t - .4 || i > e.head - 12)) i--;
      for (; i < e.notes.length; i++) {
        const o = e.notes[i], z = -(o.t - t) * this.speed; if (z < -FAR) break;
        const isSp = o.sp >= 0 && !e.phrases[o.sp].failed;
        for (const l of o.lanes) {
          const c = this.color(l, e.spOn);
          if (o.beats && !o.complete && tails < MAXN) {
            const z1 = -(o.end - t) * this.speed, z0 = o.holding ? 0 : o.state === 1 ? -((o.dropAt ?? o.t) - t) * this.speed : z;
            if (z1 < NEAR && z0 > z1) { this.ta.setXYZW(tails, this.x(l), Math.min(z0, NEAR), Math.max(z1, -FAR), o.holding ? 1 : o.state ? 2 : 0); this.tc.setXYZ(tails++, c.r, c.g, c.b); }
          }
          if (o.state === 1 || z > NEAR) continue;
          const k = Math.min(1, (z + FAR) / 4), dead = o.state === 2;
          Q.identity(); if (isSp) Q.setFromAxisAngle(P.set(0, 1, 0), T * 2.5);
          M.compose(P.set(this.x(l), .02, z), Q, S.set(k, k * 1.15, k));
          C.copy(c); if (dead) C.multiplyScalar(.18);
          if (isSp) { put('star', C); put('cap', C.set(dead ? '#444444' : '#ffffff')); }
          else { put('base', C.set(dead ? '#333333' : o.hopo ? '#ffffff' : '#9a9693')); C.copy(c); if (dead) C.multiplyScalar(.18); else if (o.hopo) C.lerp(WHITE, .25); put('body', C); put('cap', C.set(dead ? '#333333' : '#ffffff')); }
        }
      }
      for (const o of e.active) for (const l of o.lanes) { this.fire[l] = Math.max(this.fire[l], .5 + Math.random() * .12); if (Math.random() < dt * 40) this.spawn(this.x(l), .2, 0, (Math.random() - .5) * 3, 2 + Math.random() * 4, (Math.random() - .5) * 2, .35, .09, this.color(l, e.spOn), 1.5); }
    }
    for (const k in cnt) { const m = this.gm[k]; m.count = cnt[k]; m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true; }
    this.tg.instanceCount = tails; this.ta.needsUpdate = this.tc.needsUpdate = true; this.tm.uniforms.t.value = T; this.tm.uniforms.w.value = s.whammy ? 1 : 0;

    // Trastes
    for (let l = 0; l < 5; l++) {
      const b = this.btn[l], f = this.fire[l] = Math.max(0, this.fire[l] - dt * 3.6), p = this.pressed[l]; b.p = (b.p || 0) + (p - (b.p || 0)) * Math.min(1, dt * 30);
      b.g.position.x = b.flame.position.x = this.x(l); b.h.position.y = -.07 * b.p + .16 * f + .03;
      const c = this.color(l, sp > .5); b.rm.color.copy(c); b.rm.emissive.copy(c); b.hm.emissive.copy(c); b.rm.emissiveIntensity = .22 + .35 * b.p + .3 * f; b.hm.emissiveIntensity = .1 + .7 * b.p + .5 * f;
      const u = b.flame.material.uniforms; u.l.value = f; u.t.value = T; b.flame.visible = f > .02; b.flame.quaternion.copy(this.cam.quaternion);
      H.press.value[this.flip > 0 ? l : 4 - l] = b.p;
    }
    H.col.value = this.flip > 0 ? LANE : this.rev ||= [...LANE].reverse();

    // Chispas
    for (let i = 0; i < MAXP; i++) {
      if (this.pl[i * 3] <= 0) continue; const j = i * 3; this.pl[j] -= dt; const k = Math.max(0, this.pl[j] / this.pl[j + 1]);
      this.pv[j + 1] -= 11 * dt; for (let a = 0; a < 3; a++) this.pp[j + a] += this.pv[j + a] * dt; this.pc[i * 4 + 3] = this.pl[j + 2] * k;
    }
    this.pg.attributes.position.needsUpdate = this.pg.attributes.c.needsUpdate = true;

    // Cámara
    const V = menu ? (portrait ? [-3.2, 4.2, 6.4, .6, .3, -6, 60] : [-6.4, 3.1, 5.6, -.6, 1.7, -6.5, 50]) : [0, 3.75, 5.6, 0, .85, -5.2, 50];
    if (!portrait || menu) V[6] = Math.max(V[6], 0); else V[6] = Math.min(88, 2 * Math.atan(.44 / this.cam.aspect) * 180 / Math.PI);
    if (!menu && !portrait) V[6] = Math.max(50, 2 * Math.atan(.44 / this.cam.aspect) * 180 / Math.PI);
    const L = this.cv ||= [...V], a = 1 - Math.exp(-dt * 3.2); for (let i = 0; i < 7; i++) L[i] += (V[i] - L[i]) * a;
    this.shake = Math.max(0, this.shake - dt); const q = this.calm ? 0 : this.shake * .25;
    this.cam.position.set(L[0] + (Math.random() - .5) * q + (menu ? Math.sin(T * .3) * .35 : 0), L[1] + (Math.random() - .5) * q, L[2]); this.cam.fov = L[6]; this.cam.lookAt(L[3], L[4], L[5]); this.cam.updateProjectionMatrix();
    this.pmat.uniforms.h.value = this.r.domElement.height / 2 / Math.tan(L[6] * Math.PI / 360);
    this.amps.update(dt, e, pulse, s.hud, s.hud && this.fretBox());
    this.composer.render(dt); this.adapt(dt);
  }
  // Rectángulo que ocupan los cinco trastes en pantalla.
  fretBox() {
    const b = { l: 1e9, t: 1e9, r: -1e9, b: -1e9 }, v = this.fv ||= new THREE.Vector3(); this.cam.updateMatrixWorld();
    for (const x of [-2.5, 2.5]) for (const z of [-.5, .5]) for (const y of [0, .2]) { v.set(x, y, z).project(this.cam); const X = (v.x + 1) / 2 * innerWidth, Y = (1 - v.y) / 2 * innerHeight; b.l = Math.min(b.l, X); b.r = Math.max(b.r, X); b.t = Math.min(b.t, Y); b.b = Math.max(b.b, Y); }
    return b;
  }
  // Posición en pantalla de un traste, para los controles táctiles.
  screenX(lane) { return (new THREE.Vector3(this.x(lane), 0, 0).project(this.cam).x + 1) / 2 * innerWidth; }
}
