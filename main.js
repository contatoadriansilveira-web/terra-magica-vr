import * as THREE from 'three';
import { VRButton } from './lib/VRButton.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as skClone } from 'three/addons/utils/SkeletonUtils.js';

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

const SUN = new THREE.Vector3(0.45, 0.55, 0.35).normalize();
const HORIZON = 0xb8ddff;
const scene = new THREE.Scene();
scene.background = new THREE.Color(HORIZON);
scene.fog = new THREE.FogExp2(HORIZON, 0.0009);

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 3000);
const rig = new THREE.Group();   // origem = piso do carrinho
rig.add(camera);
scene.add(rig);
camera.position.set(0, 1.25, 0.2);

scene.add(new THREE.HemisphereLight(0xcfe6ff, 0x6f9a52, 1.9));
const sunLight = new THREE.DirectionalLight(0xfff0d0, 2.6);
sunLight.position.copy(SUN).multiplyScalar(400);
scene.add(sunLight);

// ---------- céu de dia com nuvens naturais ----------
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { time: { value: 0 }, sunDir: { value: SUN } },
  vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `
    varying vec3 vD; uniform float time; uniform vec3 sunDir;
    float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
    float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
    float fbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<5;i++){ s+=a*noise(p); p=p*2.03+vec2(1.7,9.2); a*=.5; } return s; }
    void main(){
      vec3 d = normalize(vD);
      float y = max(d.y, 0.0);
      vec3 zen = vec3(0.13,0.40,0.92), hor = vec3(0.72,0.87,1.0);
      vec3 col = mix(hor, zen, pow(y, 0.5));
      float sd = max(dot(d, sunDir), 0.);
      col += vec3(1.,.9,.7)*(pow(sd,1200.)*4. + pow(sd,14.)*0.22);
      if (d.y > 0.01) {
        vec2 uv = d.xz/(d.y+0.14)*1.5 + vec2(time*0.010, time*0.004);
        float n = fbm(uv);
        float cover = smoothstep(0.50, 0.74, n);
        float n2 = fbm(uv + sunDir.xz*0.10);
        float shade = clamp(0.62 + (n - n2)*5.0, 0., 1.);
        vec3 cc = mix(vec3(0.66,0.72,0.86), vec3(1.0), shade);
        cc += vec3(1.,.85,.6)*pow(sd,6.)*0.25;
        cover *= smoothstep(0.01, 0.16, d.y);
        col = mix(col, cc, cover*0.96);
      }
      col = mix(col, hor, smoothstep(0.22, 0.0, d.y)*0.75);
      gl_FragColor = vec4(col,1.);
    }`,
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(2000, 32, 16), skyMat);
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
  const g = new THREE.PlaneGeometry(2200, 2200, 160, 160);
  g.rotateX(-Math.PI / 2);
  const pa = g.attributes.position, col = new Float32Array(pa.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pa.count; i++) {
    const x = pa.getX(i), z = pa.getZ(i);
    pa.setY(i, groundH(x, z));
    const n = Math.sin(x * 0.02 + z * 0.015) * 0.5 + Math.sin(x * 0.07) * Math.cos(z * 0.05) * 0.5;
    c.setHSL(0.27 + 0.03 * n, 0.55, 0.36 + 0.07 * n);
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

// ---------- carregamento dos modelos 3D (pack gratuito do jogo "magia") ----------
const loadStatus = { ok: 0, fail: [] };
const gltfLoader = new GLTFLoader();
const gl = async (url) => { try { const g = await gltfLoader.loadAsync(url); loadStatus.ok++; return g; } catch (e) { loadStatus.fail.push(url); console.warn('falhou', url, e); return null; } };
const NAT = './assets/nature/', EXT = './assets/extra/';
const natNames = ['CommonTree_1', 'CommonTree_3', 'CommonTree_4', 'CommonTree_5', 'Pine_1', 'Pine_2', 'Pine_3', 'TwistedTree_1', 'GiantPine_1', 'CherryBlossom_1', 'TallThick_1',
  'Bush_Common', 'Bush_Common_Flowers', 'Bush_Large_Flowers', 'Flower_1_Group', 'Flower_2_Group', 'Flower_3_Group', 'Flower_4_Group', 'Flower_7_Group', 'Fern_1',
  'Grass_Common_Short', 'Grass_Common_Tall', 'Mushroom_Common', 'Mushroom_RedCap', 'Mushroom_Laetiporus', 'Rock_Big_1', 'Rock_Big_2', 'Rock_Medium_1', 'Rock_Medium_2', 'Rock_Medium_3'];
const extNames = ['Mountain_Single', 'Mountain_Group_1', 'Mountain_Group_2', 'MountainLarge_Single', 'Cloud1', 'Cloud2', 'Cloud3', 'Mage', 'Fox', 'Deer'];
const [natG, extG] = await Promise.all([
  Promise.all(natNames.map((n) => gl(NAT + n + '.gltf'))),
  Promise.all(extNames.map((n) => gl(EXT + n + '.glb'))),
]);
const MODEL = {}, RAW = {};
natNames.forEach((n, i) => { if (natG[i]) RAW[n] = natG[i]; });
extNames.forEach((n, i) => { if (extG[i]) RAW[n] = extG[i]; });

const lamCache = new Map();
function lam(m, extra = {}) {
  const k = m.uuid + JSON.stringify(extra); if (lamCache.has(k)) return lamCache.get(k);
  const n = new THREE.MeshLambertMaterial({ map: m.map || null, color: m.color ? m.color.clone() : 0xffffff, side: THREE.DoubleSide, vertexColors: !!m.vertexColors, alphaTest: m.alphaTest || (m.transparent && m.map ? 0.4 : 0), ...extra });
  lamCache.set(k, n); return n;
}
// converte um GLTF numa lista de "partes" (geometria + material) com a base em y=0
function toParts(name, extra) {
  const g = RAW[name]; if (!g) return null;
  const root = g.scene; root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const parts = [];
  root.traverse((o) => { if (o.isMesh) { const geo = o.geometry.clone(); geo.applyMatrix4(o.matrixWorld); geo.translate(0, -box.min.y, 0); parts.push({ geo, mat: lam(o.material, extra) }); } });
  return { parts, h: box.max.y - box.min.y, w: Math.max(box.max.x - box.min.x, box.max.z - box.min.z) };
}
natNames.forEach((n) => { const m = toParts(n); if (m) MODEL[n] = m; });

const SECT = 8;
const sectorOf = (x, z) => (((Math.atan2(z, x) + Math.PI) / (Math.PI * 2)) * SECT) | 0;
const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpV = new THREE.Vector3(), tmpS = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), tmpC = new THREE.Color();
// instancia um modelo em vários pontos; agrupa por setor para o frustum culling funcionar
function plant(name, spots, opt = {}) {
  const m = MODEL[name]; if (!m || !spots.length) return;
  const by = Array.from({ length: SECT }, () => []);
  for (const s of spots) by[sectorOf(s.x, s.z)].push(s);
  for (const list of by) {
    if (!list.length) continue;
    m.parts.forEach((p, pi) => {
      const im = new THREE.InstancedMesh(p.geo, p.mat, list.length);
      list.forEach((s, k) => {
        const sc = opt.height ? (opt.height[0] + rnd() * (opt.height[1] - opt.height[0])) / m.h : rr(opt.scale?.[0] ?? 1, opt.scale?.[1] ?? 1);
        tmpQ.setFromAxisAngle(UP, rnd() * 6.283); if (opt.tilt) tmpQ.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(rr(-opt.tilt, opt.tilt), 0, rr(-opt.tilt, opt.tilt))));
        tmpM.compose(tmpV.set(s.x, s.y - 0.05, s.z), tmpQ, tmpS.set(sc, sc * rr(0.92, 1.12), sc));
        im.setMatrixAt(k, tmpM);
        const b = rr(0.88, 1.12); tmpC.setRGB(b * rr(0.95, 1.05), b, b * rr(0.9, 1.0)); if (opt.tint) tmpC.multiply(opt.tint[(rnd() * opt.tint.length) | 0]);
        im.setColorAt(k, tmpC);
      });
      im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.computeBoundingSphere(); scene.add(im);
    });
  }
}

// ---------- posicionamento ----------
const nearTrack = (x, z, d) => { const d2 = d * d; for (let i = 0; i < N; i += 6) { const dx = P[i].x - x, dz = P[i].z - z; if (dx * dx + dz * dz < d2) return true; } return false; };
function scatterAlong(count, minOff, maxOff, gap) {
  const out = []; let g = 0;
  while (out.length < count && g++ < count * 40) {
    const i = (rnd() * N) | 0, a = rnd() < 0.5 ? -1 : 1, off = rr(minOff, maxOff);
    const x = P[i].x + Rr[i].x * a * off, z = P[i].z + Rr[i].z * a * off;
    if (nearTrack(x, z, gap)) continue;
    out.push({ x, z, y: groundH(x, z), i });
  }
  return out;
}
function scatterArea(count, rMin, rMax, gap) {
  const out = []; let g = 0;
  while (out.length < count && g++ < count * 40) {
    const a = rnd() * 6.283, r = rr(rMin, rMax), x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (nearTrack(x, z, gap)) continue;
    out.push({ x, z, y: groundH(x, z) });
  }
  return out;
}
const pickN = (arr, n) => Array.from({ length: n }, () => arr[(rnd() * arr.length) | 0]);
const split = (spots, weights) => { const out = weights.map(() => []); spots.forEach((s) => { let r = rnd() * weights.reduce((a, b) => a + b, 0), k = 0; while (r > weights[k]) { r -= weights[k]; k++; } out[k].push(s); }); return out; };

// ---------- floresta com árvores 3D de verdade ----------
{
  const near = scatterAlong(430, 13, 80, 11);
  const kinds = [['CommonTree_3', [9, 14]], ['CommonTree_4', [10, 15]], ['CommonTree_5', [9, 13]], ['CommonTree_1', [11, 16]], ['Pine_1', [14, 21]], ['Pine_2', [13, 20]], ['Pine_3', [15, 22]],
    ['TwistedTree_1', [10, 14]], ['CherryBlossom_1', [9, 13]], ['TallThick_1', [18, 26]], ['GiantPine_1', [28, 38]]];
  const parts = split(near, [10, 10, 9, 5, 13, 13, 7, 2, 6, 0, 2]);
  parts.forEach((list, k) => plant(kinds[k][0], list, { height: kinds[k][1] }));
  // floresta mais distante (fica entre a pista e as montanhas)
  const far = scatterArea(170, 20, 480, 75);
  const fk = [['Pine_1', [16, 24]], ['Pine_2', [15, 22]], ['CommonTree_3', [11, 16]], ['CommonTree_5', [10, 15]]];
  split(far, [3, 3, 2, 2]).forEach((list, k) => plant(fk[k][0], list, { height: fk[k][1] }));
}
// ---------- sub-bosque: grama, flores, samambaias, arbustos, pedras ----------
{
  const grass = scatterAlong(620, 2.5, 26, 2.5);
  plant('Grass_Common_Tall', grass.filter((_, k) => k % 2), { scale: [1.2, 2.2] });
  plant('Grass_Common_Short', grass.filter((_, k) => !(k % 2)), { scale: [1.4, 2.4] });
  const fl = scatterAlong(150, 3, 22, 3); const flk = ['Flower_1_Group', 'Flower_2_Group', 'Flower_3_Group', 'Flower_4_Group', 'Flower_7_Group'];
  split(fl, flk.map(() => 1)).forEach((list, k) => plant(flk[k], list, { scale: [1.5, 2.6] }));
  plant('Fern_1', scatterAlong(140, 3, 24, 3), { scale: [1.6, 2.8] });
  const bu = scatterAlong(95, 6, 40, 5); const buk = ['Bush_Common', 'Bush_Common_Flowers', 'Bush_Large_Flowers'];
  split(bu, [1, 1, 1]).forEach((list, k) => plant(buk[k], list, { scale: [1.6, 2.8] }));
  const rk = scatterAlong(70, 6, 45, 6); const rkn = ['Rock_Big_1', 'Rock_Big_2', 'Rock_Medium_1', 'Rock_Medium_2', 'Rock_Medium_3'];
  split(rk, [2, 2, 3, 3, 3]).forEach((list, k) => plant(rkn[k], list, { scale: [1.4, 3.2] }));
  // cogumelos grandes e coloridos (mágicos)
  const mu = scatterAlong(130, 5, 32, 4.5); const mk = ['Mushroom_Common', 'Mushroom_RedCap', 'Mushroom_Laetiporus'];
  split(mu, [3, 4, 1]).forEach((list, k) => plant(mk[k], list, { scale: [2.2, 6.0] }));
}

// ---------- montanhas no horizonte ----------
{
  const mk = ['MountainLarge_Single', 'Mountain_Group_1', 'Mountain_Single', 'Mountain_Group_2'];
  const NM = 22;
  for (let k = 0; k < NM; k++) {
    const name = mk[k % mk.length]; const m = toParts(name); if (!m) continue;
    const a = (k / NM) * 6.283 + rr(-0.08, 0.08), r = rr(950, 1250);
    const g = new THREE.Group();
    m.parts.forEach((p) => g.add(new THREE.Mesh(p.geo, p.mat.clone())));
    const width = rr(320, 560);
    const sc = width / m.w;
    g.scale.set(sc, sc * rr(0.4, 0.65), sc);
    g.position.set(Math.cos(a) * r, -12, Math.sin(a) * r); g.rotation.y = rnd() * 6.283;
    g.traverse((o) => { if (o.isMesh) o.material.color.lerp(new THREE.Color(k % 3 ? 0x4f8f6a : 0x6f8fb8), 0.5); });  // tom azulado de longe
    scene.add(g);
  }
}

// ---------- nuvens 3D (low-poly) à deriva ----------
const cloudPivots = [];
{
  const cn = ['Cloud1', 'Cloud2', 'Cloud3'];
  for (let k = 0; k < 22; k++) {
    const m = toParts(cn[k % 3], { emissive: new THREE.Color(0xd2dcec), color: new THREE.Color(0xffffff) }); if (!m) continue;
    const pv = new THREE.Group(); const c = new THREE.Group();
    m.parts.forEach((p) => c.add(new THREE.Mesh(p.geo, p.mat)));
    const sc = rr(100, 230) / m.w; c.scale.set(sc * rr(1, 1.5), sc * rr(0.45, 0.7), sc);
    c.position.set(rr(380, 1000), rr(170, 330), 0); c.rotation.y = rnd() * 6.283;
    pv.add(c); pv.rotation.y = rnd() * 6.283; pv.userData.sp = rr(0.004, 0.012);
    scene.add(pv); cloudPivots.push(pv);
  }
}

// ---------- arco-íris mágico ----------
{
  const cols = [0xff4d4d, 0xff9a3d, 0xffe14d, 0x5be05b, 0x4dc3ff, 0x5c6bff, 0xb04dff];
  const g = new THREE.Group();
  cols.forEach((c, k) => {
    const ring = new THREE.Mesh(new THREE.RingGeometry(420 + k * 9, 429 + k * 9, 96, 1, 0, Math.PI), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false, fog: false }));
    g.add(ring);
  });
  g.position.set(Math.cos(1.0) * 760, -20, Math.sin(1.0) * 760); g.lookAt(0, -20, 0);
  scene.add(g);
}

// ---------- borboletas ----------
const butterMat = new THREE.ShaderMaterial({
  side: THREE.DoubleSide, transparent: true, depthWrite: false,
  uniforms: { time: { value: 0 } },
  vertexShader: `
    attribute vec3 iBase; attribute float iPh; attribute vec3 iCol; attribute float iSize;
    uniform float time; varying vec2 vUv; varying vec3 vCol; varying float vSide;
    void main(){
      float t = time + iPh*100.;
      vec3 c = iBase + vec3(sin(t*.31)*7.+sin(t*.13)*5., sin(t*.5)*1.4, cos(t*.27)*7.+cos(t*.17)*5.);
      vec3 v = vec3(cos(t*.31)*7.*.31+cos(t*.13)*5.*.13, cos(t*.5)*1.4*.5, -sin(t*.27)*7.*.27-sin(t*.17)*5.*.17);
      float yaw = atan(v.x, v.z); float cy = cos(yaw), sy = sin(yaw);
      float fl = sin(t*15.)*0.95;
      vec3 p = position; float w = abs(p.x);
      p.y += w*sin(fl); p.x = sign(p.x)*w*cos(fl);
      p *= iSize;
      vec3 wp = vec3(p.x*cy + p.z*sy, p.y, -p.x*sy + p.z*cy);
      vec4 mv = modelViewMatrix*vec4(c+wp,1.);
      gl_Position = projectionMatrix*mv; vUv = uv; vCol = iCol; vSide = sign(position.x);
    }`,
  fragmentShader: `
    varying vec2 vUv; varying vec3 vCol; varying float vSide;
    void main(){
      vec2 p = vec2(vUv.x, vUv.y) - vec2(0.55, 0.5);
      float r = length(p*vec2(0.9,1.15));
      if (r > 0.5) discard;
      float edge = smoothstep(0.38, 0.5, r);
      float spot = smoothstep(0.09, 0.05, length(p - vec2(0.12,0.12)));
      vec3 col = mix(vCol, vec3(1.0,0.97,0.85), spot*0.9);
      col = mix(col, vec3(0.12,0.06,0.18), edge*0.85);
      col *= 0.8 + 0.4*(1.0 - r*1.6);
      if (vUv.x < 0.07) col = vec3(0.1,0.05,0.12);
      gl_FragColor = vec4(col, 1.0);
    }`,
});
{
  const n = 420;
  const base = new THREE.BufferGeometry();
  // duas asas (esquerda/direita); uv.x = distância ao corpo, uv.y = ao longo do corpo
  const pos = [], uv = [], idx = [];
  const wing = (s, o) => { pos.push(0, 0, -0.5, s * 1, 0, -0.5, s * 1, 0, 0.5, 0, 0, 0.5); uv.push(0, 0, 1, 0, 1, 1, 0, 1); idx.push(o, o + 1, o + 2, o, o + 2, o + 3); };
  wing(-1, 0); wing(1, 4);
  base.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); base.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); base.setIndex(idx);
  const g = new THREE.InstancedBufferGeometry(); g.index = base.index; g.attributes.position = base.attributes.position; g.attributes.uv = base.attributes.uv; g.instanceCount = n;
  const ib = new Float32Array(n * 3), ip = new Float32Array(n), ic = new Float32Array(n * 3), is = new Float32Array(n), c = new THREE.Color();
  const palette = [0xffb3e6, 0x8fd9ff, 0xffe066, 0xc9a6ff, 0xff9f5a, 0x9bffb0, 0xffffff];
  for (let k = 0; k < n; k++) {
    const i = (rnd() * N) | 0, a = rr(-1, 1) * 26;
    ib.set([P[i].x + Rr[i].x * a + rr(-6, 6), groundH(P[i].x, P[i].z) + rr(1.5, 9) + (rnd() < 0.3 ? Math.max(0, P[i].y - 10) * rnd() : 0), P[i].z + Rr[i].z * a + rr(-6, 6)], k * 3);
    ip[k] = rnd(); c.set(palette[(rnd() * palette.length) | 0]); ic.set([c.r, c.g, c.b], k * 3); is[k] = rr(0.75, 1.3);
  }
  g.setAttribute('iBase', new THREE.InstancedBufferAttribute(ib, 3)); g.setAttribute('iPh', new THREE.InstancedBufferAttribute(ip, 1));
  g.setAttribute('iCol', new THREE.InstancedBufferAttribute(ic, 3)); g.setAttribute('iSize', new THREE.InstancedBufferAttribute(is, 1));
  const mesh = new THREE.Mesh(g, butterMat); mesh.frustumCulled = false; scene.add(mesh);
}

// ---------- portais mágicos ao longo da pista ----------
const portals = [];
[0.06, 0.19, 0.31, 0.44, 0.57, 0.7, 0.83, 0.95].forEach((f, k) => {
  const i = (f * N) | 0;
  const hue = [0.55, 0.85, 0.12, 0.38][k % 4];
  const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color().setHSL(hue, 0.9, 0.62), transparent: true, opacity: 0.8, depthWrite: false, fog: false });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(5, 0.25, 8, 48), mat);
  ring.applyMatrix4(basis(i)); ring.position.copy(P[i]).addScaledVector(Uu[i], 1.6);
  const inner = new THREE.Mesh(new THREE.TorusGeometry(4, 0.09, 6, 48), mat);
  inner.applyMatrix4(basis(i)); inner.position.copy(ring.position);
  scene.add(ring, inner); portals.push(ring, inner);
});

// ---------- landmarks: torre do mago, clareira das fadas, árvore ancestral ----------
function alongside(frac, off) { const i = (frac * N) | 0; return P[i].clone().addScaledVector(Rr[i], off).setY(0).setY(groundH(P[i].x + Rr[i].x * off, P[i].z + Rr[i].z * off)); }
const mixers = [];
function placeAnimal(name, pos, lookAtPos, height, clipRx) {
  const g = RAW[name]; if (!g) return null;
  const obj = skClone(g.scene); obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj), h = box.max.y - box.min.y, s = height / h;
  const holder = new THREE.Group(); obj.scale.setScalar(s); obj.position.y = -box.min.y * s;
  obj.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; if (o.material && o.material.fog !== undefined) o.material.fog = true; } });
  holder.add(obj); holder.position.copy(pos); holder.lookAt(lookAtPos.x, pos.y, lookAtPos.z); scene.add(holder);
  const clip = g.animations.find((a) => clipRx.test(a.name)) || g.animations[0];
  if (clip) { const mx = new THREE.AnimationMixer(obj); mx.clipAction(clip).play(); mixers.push(mx); }
  return holder;
}
const wizardTop = new THREE.Group();
{ // Torre do Mago Florybaldo
  const base = alongside(0.30, 28);
  const g = new THREE.Group(); g.position.copy(base); scene.add(g);
  const stone = new THREE.MeshLambertMaterial({ color: 0xeadcc4 });
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(4, 6, 38, 12), stone); tower.position.y = 19; g.add(tower);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 4.6, 1.2, 12), new THREE.MeshLambertMaterial({ color: 0xc89a5a })); band.position.y = 30; g.add(band);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(7.5, 16, 12), new THREE.MeshLambertMaterial({ color: 0x3a6ad0 })); roof.position.y = 46; g.add(roof);
  const win = new THREE.MeshBasicMaterial({ color: 0xffd36b });
  for (let k = 0; k < 6; k++) { const w = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.4, 0.3), win); const a = k * 1.05; w.position.set(Math.sin(a) * 4.6, 8 + k * 4.5, Math.cos(a) * 4.6); w.rotation.y = a; g.add(w); }
  const orb = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW, color: 0xfff0a0, depthWrite: false, fog: false }));
  orb.scale.set(18, 18, 1); orb.position.y = 56; g.add(orb); wizardTop.userData.orb = orb;
  const t = P[(0.3 * N) | 0];
  placeAnimal('Mage', alongside(0.30, 12), new THREE.Vector3(t.x, 0, t.z), 5.2, /spellcast_long|spellcasting|cheer/i);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW, color: 0xa8fff0, depthWrite: false })); sp.scale.set(4, 4, 1); sp.position.copy(alongside(0.30, 12)).add(new THREE.Vector3(0, 6.2, 0)); scene.add(sp); wizardTop.userData.sp = sp;
}
const fairies = [];
{ // Clareira das Fadas
  const c = alongside(0.62, -24);
  for (let k = 0; k < 12; k++) {
    const f = new THREE.Group();
    const col = new THREE.Color().setHSL(rnd(), 0.9, 0.68);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW, color: col, depthWrite: false }));
    glow.scale.set(3.4, 3.4, 1); f.add(glow);
    const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW, color: 0xffffff, depthWrite: false })); core.scale.set(1.1, 1.1, 1); f.add(core);
    const wm = new THREE.MeshBasicMaterial({ color: 0xfff4ff, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false });
    const wing = new THREE.Mesh(new THREE.CircleGeometry(0.9, 10).scale(0.6, 1, 1), wm);
    const wl = wing.clone(), wr = wing.clone(); wl.position.x = -0.55; wr.position.x = 0.55; f.add(wl, wr);
    f.userData = { c: c.clone().add(new THREE.Vector3(rr(-8, 8), 0, rr(-8, 8))), ph: rnd() * 6.28, rad: rr(3, 10), h: rr(3, 12), wl, wr };
    scene.add(f); fairies.push(f);
  }
  const t = P[(0.62 * N) | 0];
  placeAnimal('Deer', alongside(0.62, -16), new THREE.Vector3(t.x, 0, t.z), 3.2, /idle$/i);
  placeAnimal('Fox', alongside(0.625, -12), new THREE.Vector3(t.x, 0, t.z), 1.4, /idle$/i);
  // anel de cogumelos gigantes (modelos do pack)
  const mk = ['Mushroom_RedCap', 'Mushroom_Common'];
  const ring = Array.from({ length: 10 }, (_, k) => { const a = (k / 10) * 6.283, x = c.x + Math.cos(a) * 15, z = c.z + Math.sin(a) * 15; return { x, z, y: groundH(x, z) }; });
  plant(mk[0], ring.filter((_, k) => k % 2), { scale: [9, 13] });
  plant(mk[1], ring.filter((_, k) => !(k % 2)), { scale: [9, 13] });
}
{ // Árvore Ancestral (GiantPine do pack, bem grande)
  const b = alongside(0.80, 40);
  plant('GiantPine_1', [{ x: b.x, z: b.z, y: b.y }], { height: [75, 75] });
  plant('CommonTree_1', [{ x: b.x + 25, z: b.z + 8, y: groundH(b.x + 25, b.z + 8) }, { x: b.x - 22, z: b.z - 14, y: groundH(b.x - 22, b.z - 14) }], { height: [34, 40] });
}

// ---------- poeira de fada dourada ----------
const fireMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  uniforms: { time: { value: 0 }, scale: { value: 700 } },
  vertexShader: `uniform float time; uniform float scale; attribute float ph; attribute vec3 tint; varying vec3 vC; varying float vA;
    void main(){ vec3 p = position + vec3(sin(time*.6+ph*7.)*1.5, sin(time*.8+ph*3.)*2., cos(time*.5+ph*5.)*1.5);
      vec4 mv = modelViewMatrix*vec4(p,1.); gl_Position = projectionMatrix*mv; gl_PointSize = (0.6+1.0*fract(ph*13.7))*scale/ -mv.z;
      vC = tint; vA = 0.55+0.45*sin(time*2.5+ph*40.); }`,
  fragmentShader: `varying vec3 vC; varying float vA; void main(){ float d = length(gl_PointCoord-.5); if(d>.5) discard; float a = pow(1.-d*2., 1.4)*vA; gl_FragColor = vec4(mix(vC, vec3(1.), smoothstep(.3,0.,d)), a); }`,
});
{
  const n = 1800, pos = new Float32Array(n * 3), ph = new Float32Array(n), tint = new Float32Array(n * 3), c = new THREE.Color();
  const pal = [0xffe27a, 0xffb8f0, 0xa8f0ff, 0xffffff, 0xd9b8ff];
  for (let k = 0; k < n; k++) {
    const i = (rnd() * N) | 0, a = rr(-1, 1) * 30, hgt = rr(-2, 20);
    pos.set([P[i].x + Rr[i].x * a + rr(-8, 8), P[i].y + hgt, P[i].z + Rr[i].z * a + rr(-8, 8)], k * 3);
    ph[k] = rnd(); c.set(pal[(rnd() * pal.length) | 0]); tint.set([c.r, c.g, c.b], k * 3);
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

  skyMat.uniforms.time.value = now / 1000; fireMat.uniforms.time.value = now / 1000; butterMat.uniforms.time.value = now / 1000;
  cloudPivots.forEach((c) => { c.rotation.y += dt * c.userData.sp * 0.1; });
  mixers.forEach((m) => m.update(dt));
  fireMat.uniforms.scale.value = renderer.xr.isPresenting ? 450 : renderer.domElement.height * 0.35;
  portals.forEach((p, k) => { p.rotation.z += dt * (k % 2 ? 0.6 : -0.4); });
  wizardTop.userData.orb.scale.setScalar(18 + 2.5 * Math.sin(now / 400)); wizardTop.userData.sp.scale.setScalar(4 + 0.5 * Math.sin(now / 250));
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
const pv = document.getElementById('preview'); pv.disabled = false; pv.textContent = loadStatus.fail.length ? `Ver prévia (faltaram ${loadStatus.fail.length} modelos)` : 'Ver prévia na tela';
document.body.appendChild(VRButton.createButton(renderer));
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
  loaded: () => loadStatus, sizes: () => Object.fromEntries(Object.entries(MODEL).map(([k, m]) => [k, +m.h.toFixed(1)])), seek: (t) => { rideT = t; }, seekFrac: (f) => { rideT = tc[(f * N) | 0]; }, look: (y, p) => { yaw = y; pitch = p; }, preview: () => document.getElementById('preview').click(),
};
