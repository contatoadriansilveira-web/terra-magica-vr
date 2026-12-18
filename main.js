import * as THREE from 'three';
import { VRButton } from './lib/VRButton.js';

/* ------------------------------------------------------------------
   Terra Mágica – Floresta Encantada  (protótipo de montanha-russa VR)
   Tudo procedural: sem assets externos. Os modelos/texturas gerados por
   IA (ver /ai-notebooks) entram depois no lugar dos placeholders.
------------------------------------------------------------------- */

const RIDE_SECONDS = 120;   // duração do passeio
const PAUSE_SECONDS = 6;    // tempo parado na estação antes de reiniciar
const G = 9.8;

// ---------- utilidades ----------
let seed = 1234567;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const rr = (a, b) => a + (b - a) * rnd();
const gauss = (x) => Math.exp(-x * x);
const groundH = (x, z) => 1.4 * Math.sin(x * 0.035) * Math.cos(z * 0.03) + 0.8 * Math.sin(x * 0.09 + z * 0.07);

// ---------- renderer / cena ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.xr.enabled = true;
renderer.xr.setFoveation(1);
document.body.appendChild(renderer.domElement);
document.body.appendChild(VRButton.createButton(renderer));

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0a0620);
scene.fog = new THREE.FogExp2(0x1a0f3a, 0.0042);

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 2200);
const rig = new THREE.Group();   // origem = piso do carrinho
rig.add(camera);
scene.add(rig);
camera.position.set(0, 1.25, 0.2);

scene.add(new THREE.HemisphereLight(0x9a86ff, 0x1c3a2a, 1.25));
const moon = new THREE.DirectionalLight(0xbfd0ff, 1.1);
moon.position.set(-200, 300, -150);
scene.add(moon);

// ---------- céu ----------
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { time: { value: 0 } },
  vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `
    varying vec3 vD; uniform float time;
    float h(vec3 p){ return fract(sin(dot(p,vec3(12.9898,78.233,37.719)))*43758.5453); }
    void main(){
      vec3 d = normalize(vD);
      float y = clamp(d.y, -0.2, 1.0);
      vec3 col = mix(vec3(0.30,0.14,0.45), vec3(0.02,0.01,0.09), smoothstep(0.0,0.75,y));
      col += vec3(0.5,0.25,0.5) * smoothstep(0.25,0.0,abs(y))*0.35;
      // estrelas
      vec3 g = floor(d*220.);
      float s = step(0.9965, h(g)) * smoothstep(0.05,0.3,y);
      col += vec3(s) * (0.6+0.4*sin(time*2.+h(g)*50.));
      // aurora
      float band = sin(d.x*5. + sin(d.z*3.+time*0.15)*2. + time*0.12);
      float a = smoothstep(0.12,0.35,y)*smoothstep(0.85,0.4,y) * (0.5+0.5*band);
      col += mix(vec3(0.1,0.9,0.6), vec3(0.6,0.3,1.0), 0.5+0.5*sin(d.x*3.+time*0.1)) * a * 0.45;
      // lua
      float m = smoothstep(0.994,0.997, dot(d, normalize(vec3(-0.5,0.55,-0.45))));
      col = mix(col, vec3(1.0,0.97,0.85), m);
      gl_FragColor = vec4(col,1.);
    }`,
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 16), skyMat);
scene.add(sky);

// ---------- textura de brilho ----------
function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
const GLOW = glowTexture();

// ---------- traçado da pista ----------
const ctrl = [];
const NCTRL = 160;
for (let i = 0; i < NCTRL; i++) {
  const t = (i / NCTRL) * Math.PI * 2;
  const r = 175 + 45 * Math.sin(3 * t + 0.6) + 25 * Math.cos(5 * t);
  let y = 7 + 2 * Math.sin(9 * t);
  y += 30 * Math.exp(-(((t - 1.1) / (t < 1.1 ? 0.42 : 0.2)) ** 2));      // subida longa + queda
  y += 14 * gauss((t - 2.4) / 0.25) + 18 * gauss((t - 3.7) / 0.3) + 12 * gauss((t - 4.9) / 0.22);
  ctrl.push(new THREE.Vector3(r * Math.cos(t), y, r * Math.sin(t)));
}
const curve = new THREE.CatmullRomCurve3(ctrl, true, 'centripetal');
const N = 3200;
const pts = curve.getSpacedPoints(N);   // N+1 pontos, último == primeiro
pts.pop();

const P = pts, T = [], v = new Float32Array(N), ds = new Float32Array(N);
for (let i = 0; i < N; i++) {
  const a = P[(i + N - 1) % N], b = P[(i + 1) % N];
  T.push(b.clone().sub(a).normalize());
  ds[i] = P[i].distanceTo(P[(i + 1) % N]);
}
let iCrest = 0;
for (let i = 0; i < N; i++) if (P[i].y > P[iCrest].y) iCrest = i;
const hCrest = P[iCrest].y;
const V_LIFT = 6, V_MIN = 4;
for (let i = 0; i < N; i++) {
  if (i < iCrest) v[i] = i < N * 0.02 ? 3 + (V_LIFT - 3) * (i / (N * 0.02)) : V_LIFT;
  else v[i] = Math.sqrt(V_MIN * V_MIN + 2 * G * Math.max(0, hCrest - P[i].y) * 0.8);
  if (i > N * 0.93) v[i] = Math.min(v[i], 3 + (V_LIFT - 3) * ((N - 1 - i) / (N * 0.07)));
}
// ajusta a escala para o passeio durar exatamente RIDE_SECONDS
let tRaw = 0;
for (let i = 0; i < N; i++) tRaw += ds[i] / v[i];
const kScale = tRaw / RIDE_SECONDS;
for (let i = 0; i < N; i++) v[i] *= kScale;
const tc = new Float32Array(N + 1);
for (let i = 0; i < N; i++) tc[i + 1] = tc[i] + ds[i] / v[i];
const TRACK_LEN = P.reduce((s, _, i) => s + ds[i], 0);

// quadros (frames) com inclinação nas curvas
const Rr = [], Uu = [];
const lat = new Float32Array(N);
for (let i = 0; i < N; i++) {
  const t0 = T[(i + N - 3) % N], t1 = T[(i + 3) % N];
  const R0 = new THREE.Vector3().crossVectors(T[i], new THREE.Vector3(0, 1, 0)).normalize();
  const dT = t1.clone().sub(t0).multiplyScalar(1 / (ds[i] * 6));
  lat[i] = v[i] * v[i] * dT.dot(R0);
}
const latS = new Float32Array(N);
for (let i = 0; i < N; i++) { let s = 0; for (let k = -25; k <= 25; k++) s += lat[(i + k + N) % N]; latS[i] = s / 51; }
for (let i = 0; i < N; i++) {
  const R0 = new THREE.Vector3().crossVectors(T[i], new THREE.Vector3(0, 1, 0)).normalize();
  const bank = THREE.MathUtils.clamp(latS[i] / G * 0.9, -0.9, 0.9);
  const U = new THREE.Vector3(0, 1, 0).addScaledVector(R0, -bank).normalize();
  const R = new THREE.Vector3().crossVectors(T[i], U).normalize();
  Rr.push(R); Uu.push(new THREE.Vector3().crossVectors(R, T[i]).normalize());
}
const basis = (i) => new THREE.Matrix4().makeBasis(Rr[i], Uu[i], T[i].clone().negate());

// ---------- chão ----------
{
  const g = new THREE.PlaneGeometry(1500, 1500, 120, 120);
  g.rotateX(-Math.PI / 2);
  const pa = g.attributes.position, col = new Float32Array(pa.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pa.count; i++) {
    const x = pa.getX(i), z = pa.getZ(i);
    pa.setY(i, groundH(x, z));
    c.setHSL(0.38 + 0.1 * Math.sin(x * 0.02 + z * 0.015), 0.5, 0.1 + 0.05 * Math.sin(x * 0.07) * Math.cos(z * 0.05));
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  scene.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true })));
}

// ---------- pista ----------
const woodMat = new THREE.MeshLambertMaterial({ color: 0x8a5a33 });
const railMat = new THREE.MeshLambertMaterial({ color: 0xe8c36a, emissive: 0x3a2a05 });
{
  const step = 3;
  const mk = (off) => new THREE.CatmullRomCurve3(
    P.filter((_, i) => i % step === 0).map((p, k) => {
      const i = k * step;
      return p.clone().addScaledVector(Rr[i], off.x).addScaledVector(Uu[i], off.y);
    }), true);
  for (const x of [-0.62, 0.62]) scene.add(new THREE.Mesh(new THREE.TubeGeometry(mk({ x, y: 0.1 }), 1100, 0.07, 6, true), railMat));
  scene.add(new THREE.Mesh(new THREE.TubeGeometry(mk({ x: 0, y: -0.45 }), 1100, 0.13, 6, true), woodMat));

  // dormentes
  const tieIdx = []; for (let i = 0; i < N; i += 3) tieIdx.push(i);
  const ties = new THREE.InstancedMesh(new THREE.BoxGeometry(1.6, 0.08, 0.22), woodMat, tieIdx.length);
  const m = new THREE.Matrix4();
  tieIdx.forEach((i, k) => { m.copy(basis(i)).setPosition(P[i].x, P[i].y - 0.05, P[i].z); ties.setMatrixAt(k, m); });
  scene.add(ties);

  // pilares de madeira
  const sup = []; for (let i = 0; i < N; i += 28) { const h = P[i].y - groundH(P[i].x, P[i].z) - 0.6; if (h > 1.5) sup.push([i, h]); }
  const pg = new THREE.BoxGeometry(0.4, 1, 0.4); pg.translate(0, -0.5, 0);
  const pil = new THREE.InstancedMesh(pg, woodMat, sup.length);
  sup.forEach(([i, h], k) => {
    m.compose(new THREE.Vector3(P[i].x, P[i].y - 0.55, P[i].z), new THREE.Quaternion(), new THREE.Vector3(1, h, 1));
    pil.setMatrixAt(k, m);
  });
  scene.add(pil);
}

// ---------- floresta ----------
const nearTrack = (x, z, d) => { const d2 = d * d; for (let i = 0; i < N; i += 6) { const dx = P[i].x - x, dz = P[i].z - z; if (dx * dx + dz * dz < d2) return true; } return false; };
{
  const spots = [];
  while (spots.length < 1500) { // floresta densa ao redor
    const a = rnd() * 6.283, r = 30 + rnd() * 560;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (!nearTrack(x, z, 14)) spots.push([x, z]);
  }
  let guard = 0;
  while (spots.length < 2300 && guard++ < 6000) { // faixa de árvores ao longo da pista
    const i = (rnd() * N) | 0, a = rnd() < 0.5 ? -1 : 1, off = rr(14, 55);
    const x = P[i].x + Rr[i].x * a * off, z = P[i].z + Rr[i].z * a * off;
    if (!nearTrack(x, z, 13)) spots.push([x, z]);
  }
  const n = spots.length;
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.5, 0.8, 7, 6).translate(0, 3.5, 0), new THREE.MeshLambertMaterial({ color: 0x4a2e22 }), n);
  const layers = [[3.4, 9, 6], [2.6, 8, 10.5], [1.8, 7, 14.5]].map(([r, h, y]) =>
    new THREE.InstancedMesh(new THREE.ConeGeometry(r, h, 7).translate(0, y + h / 2 - 1, 0), new THREE.MeshLambertMaterial({ color: 0xffffff }), n));
  const m = new THREE.Matrix4(), c = new THREE.Color();
  spots.forEach(([x, z], k) => {
    const s = rr(0.7, 1.9) * (rnd() < 0.06 ? 1.8 : 1);
    m.compose(new THREE.Vector3(x, groundH(x, z) - 0.2, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6), new THREE.Vector3(s, s * rr(0.9, 1.3), s));
    trunk.setMatrixAt(k, m);
    c.setHSL(rr(0.33, 0.52) , rr(0.4, 0.65), rr(0.12, 0.22));
    layers.forEach((l) => { l.setMatrixAt(k, m); l.setColorAt(k, c); });
  });
  scene.add(trunk); layers.forEach((l) => scene.add(l));
}

// ---------- cogumelos brilhantes ----------
{
  const spots = []; let guard = 0;
  while (spots.length < 420 && guard++ < 8000) {
    const i = (rnd() * N) | 0, a = rnd() < 0.5 ? -1 : 1, off = rr(5, 30);
    const x = P[i].x + Rr[i].x * a * off, z = P[i].z + Rr[i].z * a * off;
    if (!nearTrack(x, z, 4.5)) spots.push([x, z]);
  }
  const n = spots.length;
  const stem = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.25, 0.35, 1, 6).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ color: 0xf2e6d0 }), n);
  const cap = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 6, 0, 6.283, 0, 1.6).translate(0, 1, 0), new THREE.MeshBasicMaterial({ color: 0xffffff }), n);
  const palette = [0x38f2ff, 0xff5ad9, 0xffc14a, 0x9cff5a, 0xa77bff].map((h) => new THREE.Color(h));
  const m = new THREE.Matrix4();
  spots.forEach(([x, z], k) => {
    const s = rr(0.8, 3.2);
    const pos = new THREE.Vector3(x, groundH(x, z) - 0.05, z);
    m.compose(pos, new THREE.Quaternion(), new THREE.Vector3(s, s, s)); stem.setMatrixAt(k, m);
    m.compose(pos.clone().setY(pos.y + s * 0.9), new THREE.Quaternion(), new THREE.Vector3(s * 1.3, s * 0.8, s * 1.3)); cap.setMatrixAt(k, m);
    cap.setColorAt(k, palette[(rnd() * palette.length) | 0]);
  });
  scene.add(stem, cap);
}

// ---------- portais mágicos ao longo da pista ----------
const portals = [];
[0.06, 0.19, 0.31, 0.44, 0.57, 0.7, 0.83, 0.95].forEach((f, k) => {
  const i = (f * N) | 0;
  const hue = [0.55, 0.8, 0.12, 0.35][k % 4];
  const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color().setHSL(hue, 1, 0.6), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(5, 0.22, 8, 48), mat);
  ring.applyMatrix4(basis(i)); ring.position.copy(P[i]).addScaledVector(Uu[i], 1.6);
  const inner = new THREE.Mesh(new THREE.TorusGeometry(4, 0.08, 6, 48), mat);
  inner.applyMatrix4(basis(i)); inner.position.copy(ring.position);
  scene.add(ring, inner); portals.push(ring, inner);
});

// ---------- landmarks: torre do mago, clareira das fadas, árvore ancestral ----------
function alongside(frac, off) { const i = (frac * N) | 0; return P[i].clone().addScaledVector(Rr[i], off).setY(0).setY(groundH(P[i].x + Rr[i].x * off, P[i].z + Rr[i].z * off)); }
const wizardTop = new THREE.Group();
{ // Torre do Mago Florybaldo (placeholder procedural)
  const base = alongside(0.30, 26);
  const g = new THREE.Group(); g.position.copy(base); scene.add(g);
  const stone = new THREE.MeshLambertMaterial({ color: 0x6a5f8f });
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(4, 6, 38, 10), stone); tower.position.y = 19; g.add(tower);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(7.5, 16, 10), new THREE.MeshLambertMaterial({ color: 0x3a2a9a })); roof.position.y = 46; g.add(roof);
  const win = new THREE.MeshBasicMaterial({ color: 0xffd36b });
  for (let k = 0; k < 6; k++) { const w = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.4, 0.3), win); const a = k * 1.05; w.position.set(Math.sin(a) * 4.6, 8 + k * 5, Math.cos(a) * 4.6); w.rotation.y = a; g.add(w); }
  const orb = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW, color: 0xb98cff, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  orb.scale.set(26, 26, 1); orb.position.y = 56; g.add(orb); wizardTop.add(orb);
  wizardTop.userData.orb = orb;
  // Florybaldo (placeholder): troque por .glb gerado por IA
  const w = new THREE.Group(); w.position.set(-9, 0, 4); g.add(w);
  const robe = new THREE.Mesh(new THREE.ConeGeometry(1.6, 4.2, 10), new THREE.MeshLambertMaterial({ color: 0x4b2c9b })); robe.position.y = 2.1; w.add(robe);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.7, 12, 10), new THREE.MeshLambertMaterial({ color: 0xf0c8a0 })); head.position.y = 4.7; w.add(head);
  const beard = new THREE.Mesh(new THREE.ConeGeometry(0.6, 1.8, 8), new THREE.MeshLambertMaterial({ color: 0xf4f4ff })); beard.position.set(0, 3.8, 0.35); beard.rotation.x = Math.PI; w.add(beard);
  const hat = new THREE.Mesh(new THREE.ConeGeometry(0.9, 2.6, 10), new THREE.MeshLambertMaterial({ color: 0x2a1a7a })); hat.position.y = 6.2; w.add(hat);
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 0.12, 14), new THREE.MeshLambertMaterial({ color: 0x2a1a7a })); brim.position.y = 5.0; w.add(brim);
  const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 6, 6), woodMat); staff.position.set(1.8, 3, 0.4); w.add(staff);
  const so = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW, color: 0x7affd8, blending: THREE.AdditiveBlending, depthWrite: false })); so.scale.set(3, 3, 1); so.position.set(1.8, 6.2, 0.4); w.add(so);
  w.scale.setScalar(1.6); w.lookAt(P[(0.3 * N) | 0].x, 0, P[(0.3 * N) | 0].z);
}
const fairies = [];
{ // Clareira das Fadas
  const c = alongside(0.62, -22);
  for (let k = 0; k < 10; k++) {
    const f = new THREE.Group();
    const col = new THREE.Color().setHSL(rnd(), 1, 0.65);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW, color: col, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.scale.set(2.2, 2.2, 1); f.add(glow);
    const wm = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.55, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    const wing = new THREE.Mesh(new THREE.CircleGeometry(0.7, 8).scale(0.6, 1, 1), wm);
    const wl = wing.clone(), wr = wing.clone(); wl.position.x = -0.5; wr.position.x = 0.5; f.add(wl, wr);
    f.userData = { c: c.clone().add(new THREE.Vector3(rr(-8, 8), 0, rr(-8, 8))), ph: rnd() * 6.28, rad: rr(3, 10), h: rr(3, 12), wl, wr };
    scene.add(f); fairies.push(f);
  }
  // anel de cogumelos gigantes
  const gm = new THREE.MeshBasicMaterial({ color: 0xff5ad9 }), st = new THREE.MeshLambertMaterial({ color: 0xf2e6d0 });
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * 6.283, s = rr(2.5, 4.5);
    const x = c.x + Math.cos(a) * 14, z = c.z + Math.sin(a) * 14, y = groundH(x, z);
    const s1 = new THREE.Mesh(new THREE.CylinderGeometry(0.4 * s, 0.6 * s, 3 * s, 8), st); s1.position.set(x, y + 1.5 * s, z);
    const cp = new THREE.Mesh(new THREE.SphereGeometry(2 * s, 14, 8, 0, 6.283, 0, 1.6), gm.clone()); cp.material.color.setHSL(0.8 + 0.04 * k, 1, 0.6); cp.position.set(x, y + 3 * s, z);
    scene.add(s1, cp);
  }
}
{ // Árvore Ancestral
  const b = alongside(0.80, 34);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(5, 9, 70, 12), new THREE.MeshLambertMaterial({ color: 0x4a2e22 })); trunk.position.copy(b).setY(b.y + 35); scene.add(trunk);
  for (let k = 0; k < 7; k++) { const s = new THREE.Mesh(new THREE.SphereGeometry(rr(14, 22), 10, 8), new THREE.MeshLambertMaterial({ color: new THREE.Color().setHSL(0.4 + 0.05 * k, 0.5, 0.18) })); s.position.set(b.x + rr(-14, 14), b.y + 70 + rr(-6, 10), b.z + rr(-14, 14)); scene.add(s); }
}

// ---------- vagalumes / poeira de fada ----------
const fireMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  uniforms: { time: { value: 0 }, scale: { value: 700 } },
  vertexShader: `uniform float time; uniform float scale; attribute float ph; attribute vec3 tint; varying vec3 vC; varying float vA;
    void main(){ vec3 p = position + vec3(sin(time*.6+ph*7.)*1.5, sin(time*.8+ph*3.)*2., cos(time*.5+ph*5.)*1.5);
      vec4 mv = modelViewMatrix*vec4(p,1.); gl_Position = projectionMatrix*mv; gl_PointSize = (0.5+1.2*fract(ph*13.7))*scale/ -mv.z;
      vC = tint; vA = 0.5+0.5*sin(time*2.+ph*40.); }`,
  fragmentShader: `varying vec3 vC; varying float vA; void main(){ float d = length(gl_PointCoord-.5); if(d>.5) discard; gl_FragColor = vec4(vC, (1.-d*2.)*vA); }`,
});
{
  const n = 2600, pos = new Float32Array(n * 3), ph = new Float32Array(n), tint = new Float32Array(n * 3), c = new THREE.Color();
  for (let k = 0; k < n; k++) {
    const i = (rnd() * N) | 0, a = rr(-1, 1) * 40, hgt = rr(-3, 26);
    pos.set([P[i].x + Rr[i].x * a + rr(-8, 8), P[i].y + hgt, P[i].z + Rr[i].z * a + rr(-8, 8)], k * 3);
    ph[k] = rnd(); c.setHSL(rr(0.1, 0.9), 0.9, 0.65); tint.set([c.r, c.g, c.b], k * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('ph', new THREE.BufferAttribute(ph, 1)); g.setAttribute('tint', new THREE.BufferAttribute(tint, 3));
  const pts = new THREE.Points(g, fireMat); pts.frustumCulled = false; scene.add(pts);
}

// ---------- carrinho (referência fixa = menos enjoo) ----------
{
  const body = new THREE.MeshLambertMaterial({ color: 0x7a2cc8 });
  const trim = new THREE.MeshLambertMaterial({ color: 0xffd36b });
  const floor = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.1, 2.6), body); floor.position.set(0, 0.05, 0); rig.add(floor);
  for (const x of [-0.75, 0.75]) { const w = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.55, 2.6), body); w.position.set(x, 0.35, 0); rig.add(w); const t = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.06, 2.6), trim); t.position.set(x, 0.65, 0); rig.add(t); }
  const front = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.7, 0.1), body); front.position.set(0, 0.4, -1.3); rig.add(front);
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.4, 8), trim); bar.rotation.z = Math.PI / 2; bar.position.set(0, 0.85, -0.65); rig.add(bar);
  for (const x of [-0.5, 0.5]) { const a = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.45, 8), trim); a.position.set(x, 0.62, -0.65); rig.add(a); }
  const seat = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.12, 0.7), new THREE.MeshLambertMaterial({ color: 0x2a1a5a })); seat.position.set(0, 0.35, 0.3); rig.add(seat);
  const back = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.7, 0.1), new THREE.MeshLambertMaterial({ color: 0x2a1a5a })); back.position.set(0, 0.75, 0.68); rig.add(back);
}

// ---------- vinheta de conforto (presa à câmera) ----------
const vigMat = new THREE.ShaderMaterial({
  transparent: true, depthTest: false, depthWrite: false, uniforms: { k: { value: 0 } },
  vertexShader: `varying vec2 vU; void main(){ vU = uv-.5; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `varying vec2 vU; uniform float k; void main(){ float r = length(vU)*2.; float a = smoothstep(1.0-0.55*k-0.05, 1.18, r)*k; gl_FragColor = vec4(0.,0.,0.,clamp(a,0.,0.96)); }`,
});
const vig = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.62), vigMat);
vig.position.set(0, 0, -0.2); vig.renderOrder = 999; vig.frustumCulled = false; camera.add(vig);

// ---------- áudio (sintetizado, placeholder p/ trilha gerada por IA) ----------
let audio = null;
function startAudio() {
  if (audio) { audio.ctx.resume(); return; }
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const master = ctx.createGain(); master.gain.value = 0.35; master.connect(ctx.destination);
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.connect(master);
  const chords = [[220, 261.6, 329.6], [174.6, 220, 261.6], [261.6, 329.6, 392], [196, 246.9, 293.7]];
  const oscs = chords[0].map((f) => { const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f; const g = ctx.createGain(); g.gain.value = 0.16; o.connect(g); g.connect(lp); o.start(); return o; });
  let ci = 0;
  setInterval(() => { ci = (ci + 1) % 4; oscs.forEach((o, k) => o.frequency.setTargetAtTime(chords[ci][k], ctx.currentTime, 0.6)); }, 8000);
  const scale = [523.3, 587.3, 659.3, 784, 880, 1046.5, 1174.7];
  setInterval(() => {
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine';
    o.frequency.value = scale[(Math.random() * scale.length) | 0] * (Math.random() < 0.3 ? 2 : 1);
    g.gain.setValueAtTime(0.0001, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 1.4);
    o.connect(g); g.connect(master); o.start(); o.stop(ctx.currentTime + 1.5);
  }, 360);
  const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = nb.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const ns = ctx.createBufferSource(); ns.buffer = nb; ns.loop = true;
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 600; bp.Q.value = 0.6;
  const wg = ctx.createGain(); wg.gain.value = 0; ns.connect(bp); bp.connect(wg); wg.connect(master); ns.start();
  audio = { ctx, wg, bp };
}

// ---------- legendas (prévia no desktop) ----------
const hud = document.getElementById('hud');
const chapters = [
  [0, 'Estação Terra Mágica'], [0.03, 'Subida pela Floresta Encantada'], [iCrest / N, 'A Queda do Mago Florybaldo'],
  [0.31, 'Portais de luz'], [0.55, 'Clareira das Fadas'], [0.78, 'Árvore Ancestral'], [0.92, 'De volta à estação'],
];

// ---------- loop do passeio ----------
let rideT = 0, last = 0, previewMode = false, yaw = 0, pitch = 0, lastSeg = 0;
const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pp = new THREE.Vector3();
function placeRig(t) {
  while (lastSeg < N - 1 && tc[lastSeg + 1] <= t) lastSeg++;
  while (lastSeg > 0 && tc[lastSeg] > t) lastSeg--;
  const i = lastSeg, j = (i + 1) % N, f = THREE.MathUtils.clamp((t - tc[i]) / (tc[i + 1] - tc[i]), 0, 1);
  pp.lerpVectors(P[i], P[j], f);
  const R = Rr[i].clone().lerp(Rr[j], f).normalize(), U = Uu[i].clone().lerp(Uu[j], f).normalize(), Tn = T[i].clone().lerp(T[j], f).normalize();
  m4.makeBasis(R, U, Tn.clone().negate()); m4.decompose(sc, q, sc);
  rig.quaternion.copy(q); rig.position.copy(pp).addScaledVector(U, 0.12);
  return { i: i + f, speed: v[i], g: latS[i] / G };
}
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.1); last = now;
  const total = RIDE_SECONDS + PAUSE_SECONDS;
  rideT = (rideT + dt) % total;
  const t = Math.min(rideT, RIDE_SECONDS - 0.001);
  const s = placeRig(t);
  const cur = rideT >= RIDE_SECONDS ? 0 : s.i / N;

  skyMat.uniforms.time.value = now / 1000; fireMat.uniforms.time.value = now / 1000;
  fireMat.uniforms.scale.value = renderer.xr.isPresenting ? 450 : renderer.domElement.height * 0.35;
  portals.forEach((p, k) => { p.rotation.z += dt * (k % 2 ? 0.6 : -0.4); });
  wizardTop.userData.orb.scale.setScalar(24 + 3 * Math.sin(now / 400));
  fairies.forEach((f) => { const u = f.userData, a = now / 1000 * 0.8 + u.ph; f.position.set(u.c.x + Math.cos(a) * u.rad, groundH(u.c.x, u.c.z) + u.h + Math.sin(a * 2) * 1.2, u.c.z + Math.sin(a) * u.rad); u.wl.rotation.y = u.wr.rotation.y = Math.sin(now / 40 + u.ph) * 0.9; u.wl.rotation.y *= -1; f.lookAt(camera.getWorldPosition(pp)); });

  // vinheta: cresce com velocidade angular/lateral e queda
  const vy = (T[(Math.floor(s.i) + 6) % N].y - T[Math.floor(s.i)].y);
  const target = Math.min(1, Math.abs(s.g) * 1.6 + Math.abs(vy) * 5 + (s.speed > 14 ? 0.25 : 0));
  vigMat.uniforms.k.value += (target * 0.8 - vigMat.uniforms.k.value) * Math.min(1, dt * 2.5);

  if (audio) { audio.wg.gain.value = Math.min(0.45, s.speed * 0.018); audio.bp.frequency.value = 300 + s.speed * 60; }

  if (!renderer.xr.isPresenting && previewMode) {
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    let cap = chapters[0][1]; for (const [f, name] of chapters) if (cur >= f) cap = name;
    hud.textContent = `${cap}  ·  ${Math.floor(rideT)}s / ${RIDE_SECONDS}s  ·  ${(s.speed * 3.6).toFixed(0)} km/h  (arraste para olhar)`;
  }
  skyMat.uniforms.time.value = now / 1000;
  sky.position.copy(renderer.xr.isPresenting ? rig.position : camera.getWorldPosition(pp));
  renderer.render(scene, camera);
}
renderer.setAnimationLoop(frame);

// ---------- UI ----------
const startEl = document.getElementById('start');
document.getElementById('preview').onclick = () => { previewMode = true; startEl.style.display = 'none'; rideT = 0; startAudio(); };
renderer.xr.addEventListener('sessionstart', () => { startEl.style.display = 'none'; rideT = 0; startAudio(); camera.rotation.set(0, 0, 0); });
renderer.xr.addEventListener('sessionend', () => { startEl.style.display = 'flex'; });
let drag = false, px = 0, py = 0;
renderer.domElement.addEventListener('pointerdown', (e) => { drag = true; px = e.clientX; py = e.clientY; });
addEventListener('pointerup', () => (drag = false));
addEventListener('pointermove', (e) => { if (!drag) return; yaw -= (e.clientX - px) * 0.005; pitch = THREE.MathUtils.clamp(pitch - (e.clientY - py) * 0.005, -1.4, 1.4); px = e.clientX; py = e.clientY; });
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

window.__ride = {
  info: () => ({ trackLength: TRACK_LEN, seconds: tc[N], maxSpeedKmh: Math.max(...v) * 3.6, minY: Math.min(...P.map((p) => p.y)), maxY: hCrest }),
  seek: (t) => { rideT = t; }, preview: () => document.getElementById('preview').click(),
};
