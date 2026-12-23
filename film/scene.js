// THE FOG — the film. One deterministic scene; renderAt(t) draws the frame at t seconds.
// Rendered frame-by-frame in headless Chromium (film/render.mjs) and encoded with ffmpeg.
//
// Timeline (s):  A glass 0–6.5 · B edge 6.5–12 · C dive 12–18 · D emerge 18–24.5 · E map 24.5–32

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

THREE.ColorManagement.enabled = false;
export const DURATION = 32;

const Q = new URLSearchParams(location.search);
let W = +Q.get('w') || 1280, H = +Q.get('h') || 720;
const portrait = H > W;

// ---------- palette ----------
const C = {
  paper: new THREE.Color('#e4e6e8'), dusk: new THREE.Color('#1a1e23'), ink: new THREE.Color('#050608'),
  mist: new THREE.Color('#c3c8ce'), silver: new THREE.Color('#9aa0a7'), inkLine: new THREE.Color('#20262d'),
  signal: new THREE.Color('#ff5b36'), white: new THREE.Color('#f3f5f7'),
};

// ---------- helpers ----------
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// ---------- renderer ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.setPixelRatio(1);
renderer.setSize(W, H);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(portrait ? 68 : 40, W / H, 0.1, 2000);

const R = 30, CAV = 11; // fog radius, dark cavity radius

// round point sprite
const dot = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, '#fff'); gr.addColorStop(0.45, '#fff'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); return t; })();
const pointsMat = (size, opts = {}) => new THREE.PointsMaterial({ size, map: dot, vertexColors: true, transparent: true, alphaTest: 0.35, depthWrite: true, sizeAttenuation: true, ...opts });

// ---------- A: the glass chain ----------
const chain = new THREE.Group(); scene.add(chain);
const rnd = rng(7);
const BLOCKS = [];
const glassMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide,
  uniforms: { uCol: { value: new THREE.Color() }, uA: { value: 0.1 } },
  vertexShader: `varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
  fragmentShader: `uniform vec3 uCol; uniform float uA; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.-abs(dot(vN,vV)), 2.5); gl_FragColor = vec4(uCol, uA*(0.25+f*1.6)); }`,
});
const edgeMat = new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.9 });
const boxG = new THREE.BoxGeometry(5, 5, 5), edgeG = new THREE.EdgesGeometry(boxG);
for (let i = 0; i < 15; i++) {
  const x = -63 + i * 9;
  const m = new THREE.Mesh(boxG, glassMat); m.position.set(x, 0, 95); chain.add(m);
  const e = new THREE.LineSegments(edgeG, edgeMat); e.position.copy(m.position); chain.add(e);
  // inner lattice: the block's contents, visible to all
  const inner = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(3.2, 3.2, 3.2)), edgeMat); inner.position.copy(m.position); inner.rotation.set(0.4, i * 0.3, 0.2); chain.add(inner);
  BLOCKS.push(m.position.clone());
}
// links between blocks
{ const p = []; for (let i = 0; i < BLOCKS.length - 1; i++) p.push(BLOCKS[i].x + 2.5, 0, 95, BLOCKS[i + 1].x - 2.5, 0, 95); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); chain.add(new THREE.LineSegments(g, edgeMat)); }
// addresses + payments (transparent tx graph)
const NODES = [], EDGES = [];
for (let i = 0; i < 340; i++) NODES.push(V(lerp(-80, 80, rnd()), lerp(-9, 12, rnd()) * (0.4 + rnd()), lerp(72, 118, rnd())));
for (let i = 0; i < 380; i++) { const a = NODES[(rnd() * NODES.length) | 0]; const b = BLOCKS[(rnd() * BLOCKS.length) | 0]; const c = NODES[(rnd() * NODES.length) | 0]; if (a.distanceTo(b) < 34) EDGES.push([a, b]); if (b.distanceTo(c) < 34) EDGES.push([b, c]); }
const txLineMat = new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3 });
{ const p = []; for (const [a, b] of EDGES) p.push(a.x, a.y, a.z, b.x, b.y, b.z); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); chain.add(new THREE.LineSegments(g, txLineMat)); }
const nodeGeo = new THREE.BufferGeometry();
{ const p = [], c = []; for (const n of NODES) { p.push(n.x, n.y, n.z); c.push(1, 1, 1); } nodeGeo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); nodeGeo.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); }
const nodeMat = pointsMat(0.55); chain.add(new THREE.Points(nodeGeo, nodeMat));
// pulses: payments travelling in the open
const NP = 260, pulseGeo = new THREE.BufferGeometry();
pulseGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(NP * 3), 3));
pulseGeo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(NP * 3), 3));
const pulseSeed = Array.from({ length: NP }, () => [(rnd() * EDGES.length) | 0, rnd(), 0.25 + rnd() * 0.5, rnd() < 0.1]);
const pulseMat = pointsMat(0.5); chain.add(new THREE.Points(pulseGeo, pulseMat));

// ---------- dust ----------
{
  const p = [], c = []; const r = rng(3);
  for (let i = 0; i < 2600; i++) { p.push(lerp(-160, 160, r()), lerp(-60, 80, r()), lerp(-180, 160, r())); const k = 0.5 + r() * 0.5; c.push(k, k, k); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  var dustMat = pointsMat(0.28, { opacity: 0.6 }); scene.add(new THREE.Points(g, dustMat));
}

// ---------- the coin ----------
const coinMat = new THREE.MeshBasicMaterial({ color: C.signal.clone().multiplyScalar(1.6) });
const coinG = new THREE.SphereGeometry(0.32, 20, 14);
const coin = new THREE.Mesh(coinG, coinMat); scene.add(coin);
const TRAIL = 48;
function makeTrail() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(TRAIL * 3), 3));
  const c = new Float32Array(TRAIL * 3); for (let i = 0; i < TRAIL; i++) { const k = (1 - i / TRAIL) ** 2; c[i * 3] = C.signal.r * k; c[i * 3 + 1] = C.signal.g * k; c[i * 3 + 2] = C.signal.b * k; }
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  const l = new THREE.Line(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  scene.add(l); return l;
}
const coinTrail = makeTrail();
const HES = V(0, 1, 38.5);
function coinPos(t, out = new THREE.Vector3()) {
  if (t < 6.5) return out.copy(BLOCKS[6]);
  if (t < 9.6) { const u = ease((t - 6.5) / 3.1); const a = BLOCKS[6], b = HES; out.lerpVectors(a, b, u); out.y += Math.sin(u * Math.PI) * 5; out.x += Math.sin(u * Math.PI) * -3; return out; }
  if (t < 11.2) { const u = (t - 9.6) / 1.6; out.copy(HES); out.z += Math.sin(u * Math.PI) * 1.6; out.y += Math.sin(u * 6.28) * 0.25; out.x += Math.sin(u * 9.4) * 0.18; return out; }
  if (t < 16.6) { const u = (t - 11.2) / 5.4; const k = u < 0.6 ? (u / 0.6) ** 1.6 * 0.82 : 0.82 + (1 - (1 - (u - 0.6) / 0.4) ** 2) * 0.18; out.lerpVectors(HES, V(0, 0, 0.4), k); out.x += Math.sin(k * 5) * 0.6 * (1 - k); return out; }
  return out.set(0, 0, 0.4);
}

// ---------- the seal (the proof) ----------
const seal = new THREE.Group(); scene.add(seal);
const sealMat = new THREE.MeshBasicMaterial({ color: C.white, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
const sealAccent = new THREE.MeshBasicMaterial({ color: C.signal, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
const rings = [[1.25, 0.03], [1.9, 0.018], [2.5, 0.04], [3.3, 0.012], [3.65, 0.025]].map(([r, tb], i) => { const m = new THREE.Mesh(new THREE.TorusGeometry(r, tb, 8, 160), i === 0 ? sealAccent : sealMat); seal.add(m); return m; });
const ticks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.03, 0.28, 0.03), sealMat, 96);
{ const m = new THREE.Matrix4(), q = new THREE.Quaternion(); for (let i = 0; i < 96; i++) { const a = (i / 96) * Math.PI * 2; const L = i % 8 === 0 ? 1.8 : 1; q.setFromAxisAngle(V(0, 0, 1), a); m.compose(V(-Math.sin(a) * 2.9, Math.cos(a) * 2.9, 0), q, V(1, L, 1)); ticks.setMatrixAt(i, m); } }
seal.add(ticks);
// arc being "drawn": the proof being checked
const arcPts = []; for (let i = 0; i <= 256; i++) { const a = (i / 256) * Math.PI * 2 + Math.PI / 2; arcPts.push(V(Math.cos(a) * 3.0, Math.sin(a) * 3.0, 0)); }
const arc = new THREE.Line(new THREE.BufferGeometry().setFromPoints(arcPts), new THREE.LineBasicMaterial({ color: C.signal, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
seal.add(arc);
// inner glyph: a hexagon and a triangle — geometry with no information in it
const glyph = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints((() => { const p = []; for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283, b = (i + 1) / 6 * 6.283; p.push(V(Math.cos(a) * 0.8, Math.sin(a) * 0.8, 0), V(Math.cos(b) * 0.8, Math.sin(b) * 0.8, 0)); } for (let i = 0; i < 3; i++) { const a = i / 3 * 6.283 + 1.57, b = (i + 1) / 3 * 6.283 + 1.57; p.push(V(Math.cos(a) * 0.55, Math.sin(a) * 0.55, 0), V(Math.cos(b) * 0.55, Math.sin(b) * 0.55, 0)); } return p; })()), sealMat);
seal.add(glyph);

// ---------- D: emergence — identical coins ----------
const NE = 9;
const EMERGE = Array.from({ length: NE }, (_, i) => {
  const y = 1 - (i + 0.5) / NE * 2, rr = Math.sqrt(1 - y * y), a = i * 2.399963 + 0.6; // golden-angle spread over the sphere
  const dir = V(Math.cos(a) * rr, y * 0.7, Math.sin(a) * rr).normalize();
  if (dir.z < -0.2) dir.z *= 0.4; // favour the side we can see
  dir.normalize();
  const m = new THREE.Mesh(coinG, coinMat); scene.add(m);
  return { dir, t0: 17.6 + ((i * 4) % NE) * 0.17, mesh: m, trail: makeTrail() };
});
const emergePos = (e, t, out = new THREE.Vector3()) => { const u = clamp((t - e.t0) / 6.5); const r = lerp(CAV * 0.8, 44, 1 - (1 - u) ** 1.8); return out.copy(e.dir).multiplyScalar(r); };

// ---------- E: the map — network around the fog + turnstile streams ----------
const mapGroup = new THREE.Group(); scene.add(mapGroup);
const mapNodeMat = pointsMat(1.5, { opacity: 0 }); const mapLineMat = new THREE.LineBasicMaterial({ color: C.silver, transparent: true, opacity: 0 });
{
  const r = rng(11), p = [], c = [], P = [];
  for (let i = 0; i < 4200; i++) { const a = r() * 6.283, d = lerp(R * 1.7, 150, Math.pow(r(), 0.8)); const v = V(Math.cos(a) * d, (r() - 0.5) * 6 * (d / 80), Math.sin(a) * d); P.push(v); p.push(v.x, v.y, v.z); const k = 0.55 + r() * 0.45; c.push(k, k, k); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  mapGroup.add(new THREE.Points(g, mapNodeMat));
  const L = []; for (let i = 0; i < 2600; i++) { const a = P[(r() * P.length) | 0]; let best = null, bd = 1e9; for (let j = 0; j < 30; j++) { const b = P[(r() * P.length) | 0]; const d = a.distanceTo(b); if (d < bd && d > 0.1) { bd = d; best = b; } } if (best && bd < 11) L.push(a.x, a.y, a.z, best.x, best.y, best.z); }
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(L, 3)); mapGroup.add(new THREE.LineSegments(lg, mapLineMat));
}
const NF = 700, flowGeo = new THREE.BufferGeometry();
flowGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(NF * 3), 3));
flowGeo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(NF * 3), 3));
const flowSeed = (() => { const r = rng(21); return Array.from({ length: NF }, (_, i) => ({ a: r() * 6.283, sp: 0.05 + r() * 0.08, off: r(), into: i % 5 !== 0, sig: r() < 0.06, y: (r() - 0.5) * 4 })); })();
const flowMat = pointsMat(1.8, { opacity: 0, blending: THREE.AdditiveBlending });
mapGroup.add(new THREE.Points(flowGeo, flowMat));

// ---------- render targets + fog ----------
const rtScene = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 0 });
rtScene.depthTexture = new THREE.DepthTexture(W, H); rtScene.depthTexture.type = THREE.UnsignedIntType;
const FOG_SCALE = +Q.get('fog') || 0.5;
const rtFog = new THREE.WebGLRenderTarget(Math.round(W * FOG_SCALE), Math.round(H * FOG_SCALE), { type: THREE.HalfFloatType });

const fogMat = new THREE.ShaderMaterial({
  uniforms: {
    tDepth: { value: rtScene.depthTexture }, uProjInv: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() }, uCamPos: { value: new THREE.Vector3() },
    uTime: { value: 0 }, uDens: { value: 0.12 }, uGal: { value: 0 }, uAmb: { value: new THREE.Color() }, uCoin: { value: new THREE.Vector3() }, uCoinI: { value: 0 },
    uSealI: { value: 0 }, uLights: { value: Array.from({ length: 10 }, () => new THREE.Vector4()) }, uKey: { value: new THREE.Vector3(0.35, 0.8, 0.45).normalize() }, uCav: { value: CAV }, uR: { value: R }, uRes: { value: new THREE.Vector2(rtFog.width, rtFog.height) }, uSteps: { value: 48 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy,0.,1.); }`,
  fragmentShader: /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tDepth; uniform mat4 uProjInv, uCamWorld; uniform vec3 uCamPos;
uniform float uTime, uDens, uGal, uCoinI, uSealI, uCav, uR; uniform vec3 uAmb, uCoin, uKey; uniform vec2 uRes; uniform int uSteps; uniform vec4 uLights[10];
float hash(vec3 p){ p = fract(p*0.3183099 + .1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float noise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x), mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x), mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y), f.z); }
float fbm(vec3 p){ float a = .5, s = 0.; for(int i=0;i<4;i++){ s += a*noise(p); p = p*2.03 + vec3(1.7,9.2,3.1); a *= .5; } return s; }
vec3 vpos(vec2 uv, float d){ vec4 v = uProjInv*vec4(uv*2.-1., d*2.-1., 1.); return v.xyz/v.w; }
float density(vec3 p){
  float ca = cos(uTime*0.035*uGal), sa = sin(uTime*0.035*uGal);
  p.xz = mat2(ca,-sa,sa,ca)*p.xz;
  float rs = length(p);
  float rf = length(vec3(p.x, p.y*mix(1.,3.2,uGal), p.z));
  float rr = mix(rs, rf, uGal);
  float outer = uR*mix(1.22, 2.1, uGal);
  float cav = uCav*mix(1., .55, uGal);
  float shell = smoothstep(outer, outer*0.72, rr) * smoothstep(cav*0.75, cav*1.5, rr);
  if (shell < 0.002) return 0.;
  float rc = length(p.xz), ang = atan(p.z, p.x);
  float arms = mix(1., 0.06 + 1.5*pow(0.5+0.5*sin(2.*ang + rc*0.16 + 0.6*sin(rc*0.05)), 3.0), uGal);
  vec3 q = p*0.125; q.x += uTime*0.03; q.y -= uTime*0.018;
  float w = fbm(q*0.55 + 3.1);
  float n = fbm(q*1.2 + w*2.1);
  float fil = noise(q*5.3 + w*3.);
  return shell*arms*smoothstep(0.32, 0.74, n + 0.2*shell + 0.08*fil)*uDens;
}
void main(){
  float d = texture2D(tDepth, vUv).x;
  vec3 vd = normalize(vpos(vUv, 1.0));
  float maxT = d < 0.99999 ? length(vpos(vUv, d)) : 1e5;
  vec3 rd = normalize((uCamWorld*vec4(vd,0.)).xyz), ro = uCamPos;
  float bound = uR*mix(1.3, 2.25, uGal);
  float b = dot(ro, rd), c = dot(ro,ro) - bound*bound, h = b*b - c;
  if (h < 0.) { gl_FragColor = vec4(0.,0.,0.,1.); return; }
  h = sqrt(h);
  float t0 = max(0., -b - h), t1 = min(maxT, -b + h);
  if (t1 <= t0) { gl_FragColor = vec4(0.,0.,0.,1.); return; }
  float stepL = (t1 - t0)/float(uSteps);
  float t = t0 + stepL*hash(vec3(gl_FragCoord.xy, 3.7));
  vec3 col = vec3(0.); float T = 1.;
  vec3 coinC = vec3(1.0, 0.36, 0.21);
  for (int i=0;i<96;i++){
    if (i >= uSteps || T < 0.01) break;
    vec3 p = ro + rd*t;
    float den = density(p);
    if (den > 0.0005) {
      float r = length(p);
      float depthIn = smoothstep(uR*0.5, uR*1.15, r);              // light can't reach deep inside
      float top = 0.55 + 0.45*clamp(p.y/uR*0.8 + 0.5, 0., 1.);
      float sh = exp(-density(p + uKey*2.4)*24.);                // one-tap self shadow
      vec3 L = uAmb*depthIn*top*mix(1., 1.4, uGal)*(0.1 + 1.25*sh);
      L *= mix(vec3(0.78,0.84,0.95), vec3(1.05,1.02,1.0), sh);      // cool in the shade, silver in the light
      vec3 dc = p - uCoin; L += coinC*uCoinI/(1. + dot(dc,dc)*0.45);
      for (int k=0;k<10;k++){ if (uLights[k].w <= 0.) continue; vec3 e = p - uLights[k].xyz; L += coinC*uLights[k].w/(1. + dot(e,e)*0.6); }
      L += coinC*uSealI/(1. + r*r*0.035);
      float a = 1. - exp(-den*stepL);
      col += T*a*L; T *= 1. - a;
    }
    t += stepL;
  }
  gl_FragColor = vec4(col, T);
}`,
  depthTest: false, depthWrite: false,
});
const fogQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), fogMat); const fogScene = new THREE.Scene(); fogScene.add(fogQuad);
const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

// ---------- post ----------
const composer = new EffectComposer(renderer); composer.setPixelRatio(1); composer.setSize(W, H);
const compositePass = new ShaderPass({
  uniforms: { tScene: { value: rtScene.texture }, tFog: { value: rtFog.texture } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `uniform sampler2D tScene, tFog; varying vec2 vUv; void main(){ vec4 s = texture2D(tScene, vUv); vec4 f = texture2D(tFog, vUv); gl_FragColor = vec4(s.rgb*f.a + f.rgb, 1.); }`,
});
compositePass.uniforms.tScene.value = rtScene.texture; compositePass.uniforms.tFog.value = rtFog.texture; // ShaderPass clones uniforms
composer.addPass(compositePass);
const bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.9, 0.4, 0.82); composer.addPass(bloom);
const gradePass = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uGrain: { value: 0.07 }, uCA: { value: 0.0025 }, uVig: { value: 0.35 }, uFade: { value: 0 }, uFlash: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uGrain, uCA, uVig, uFade, uFlash; varying vec2 vUv;
  float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
  void main(){
    vec2 c = vUv - .5; float r2 = dot(c,c);
    vec3 col;
    col.r = texture2D(tDiffuse, vUv + c*uCA*(1.+r2*4.)).r;
    col.g = texture2D(tDiffuse, vUv).g;
    col.b = texture2D(tDiffuse, vUv - c*uCA*(1.+r2*4.)).b;
    col += vec3(1.,.5,.35)*uFlash;
    col = col/(1.+col*0.08);                       // gentle shoulder
    col *= 1. - uVig*smoothstep(.12, .75, r2*1.6);
    float g = h(vUv*vec2(1731.,977.) + fract(uTime*7.31)) - .5;
    col += g*uGrain*(0.55 + 0.45*(1.-dot(col, vec3(.33))));
    col *= 1. - uFade;
    gl_FragColor = vec4(col, 1.);
  }`,
});
composer.addPass(gradePass);

// ---------- camera choreography ----------
const K = [ // t, position, look-at
  [0.0, [-38, 7, 120], [-22, 0, 95]],
  [3.2, [-20, 3.5, 109], [-8, 0, 95]],
  [6.5, [-13, 2.8, 104], [-6, 0.5, 94]],
  [8.2, [-12, 6, 80], [-2, 3, 62]],
  [9.8, [-6, 3.5, 50], [0, 1, 38]],
  [11.2, [-2.5, 2.4, 45], [0, 1, 30]],
  [12.6, [0.3, 1.9, 36], [0, 0.6, 22]],
  [14.2, [0, 1.3, 21], [0, 0.3, 8]],
  [15.8, [0, 0.8, 10.5], [0, 0, 0]],
  [17.2, [0, 0.5, 6.2], [0, 0, 0]],
  [18.3, [0.3, 1.0, 13], [0, 0, 0]],
  [19.7, [2, 3, 42], [0, 0, 0]],
  [21.4, [14, 7, 70], [0, 0, 0]],
  [23.0, [42, 11, 66], [0, 0, 0]],
  [24.6, [70, 18, 42], [0, 0, 0]],
  [27.0, [92, 54, -6], [0, 0, 0]],
  [29.6, [44, 112, -30], [0, 0, 0]],
  [32.0, [6, 128, 22], [0, 0, 4]],
];
const camCurve = new THREE.CatmullRomCurve3(K.map(k => V(...k[1])), false, 'centripetal');
const lookCurve = new THREE.CatmullRomCurve3(K.map(k => V(...k[2])), false, 'centripetal');
function curveU(t) { for (let i = 0; i < K.length - 1; i++) if (t <= K[i + 1][0]) return (i + (t - K[i][0]) / (K[i + 1][0] - K[i][0])) / (K.length - 1); return 1; }

// ---------- the frame ----------
const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
const bg = new THREE.Color();
function setTrail(line, fn, t) { const a = line.geometry.attributes.position; for (let i = 0; i < TRAIL; i++) { fn(t - i * 0.035, tmp2); a.setXYZ(i, tmp2.x, tmp2.y, tmp2.z); } a.needsUpdate = true; }

export function renderAt(t) {
  t = clamp(t, 0, DURATION);
  const dark = sstep(3.8, 9.0, t);             // exposure: white glass → night
  const map = sstep(24.8, 28.5, t);
  const gal = sstep(24.5, 30.5, t);

  // camera (+ a hand-held breath)
  const u = curveU(t);
  camCurve.getPoint(u, camera.position); lookCurve.getPoint(u, tmp);
  camera.position.x += Math.sin(t * 0.7) * 0.12; camera.position.y += Math.sin(t * 0.53 + 1) * 0.1;
  camera.lookAt(tmp);
  camera.fov = (portrait ? 68 : 40) + sstep(11.5, 15.5, t) * 8 - sstep(17, 19, t) * 8;
  camera.updateProjectionMatrix();

  // ground colour
  bg.copy(C.paper).lerp(C.dusk, sstep(3.8, 7.0, t)).lerp(C.ink, sstep(6.5, 10.5, t));
  renderer.setClearColor(bg, 1);

  // glass chain
  const lineCol = C.inkLine.clone().lerp(C.silver, dark);
  edgeMat.color.copy(lineCol); edgeMat.opacity = lerp(0.85, 0.55, dark) * (1 - map * 0.4);
  txLineMat.color.copy(lineCol); txLineMat.opacity = lerp(0.28, 0.16, dark);
  glassMat.uniforms.uCol.value.copy(C.inkLine).lerp(C.mist, dark); glassMat.uniforms.uA.value = lerp(0.16, 0.07, dark);
  { const c = nodeGeo.attributes.color; for (let i = 0; i < c.count; i++) c.setXYZ(i, lineCol.r, lineCol.g, lineCol.b); c.needsUpdate = true; }
  { // pulses — payments in plain sight
    const p = pulseGeo.attributes.position, c = pulseGeo.attributes.color;
    for (let i = 0; i < NP; i++) { const [e, off, sp, sig] = pulseSeed[i]; const [a, b] = EDGES[e]; const f = (off + t * sp) % 1; tmp2.lerpVectors(a, b, f); p.setXYZ(i, tmp2.x, tmp2.y, tmp2.z); const col = sig ? C.signal : lineCol; c.setXYZ(i, col.r, col.g, col.b); }
    p.needsUpdate = c.needsUpdate = true;
  }
  dustMat.opacity = lerp(0.35, 0.55, dark);
  { const col = C.inkLine.clone().lerp(C.silver, dark); dustMat.color.copy(col); }

  // coin
  const coinVis = t >= 6.0 && t < 16.9;
  coin.visible = coinVis; coinTrail.visible = coinVis && t > 6.5;
  coinPos(t, coin.position);
  const pulse = 1 + 0.25 * Math.sin(t * 9);
  coin.scale.setScalar(sstep(6.0, 6.6, t) * (1 - sstep(16.3, 16.9, t) * 0.9) * pulse);
  setTrail(coinTrail, coinPos, t);

  // seal
  const sealOn = sstep(13.6, 15.4, t) * (1 - sstep(19.5, 21.5, t) * 0.75);
  const flash = Math.exp(-(((t - 16.75) / 0.28) ** 2));
  seal.visible = sealOn > 0.01;
  sealMat.opacity = sealOn * (0.55 + flash * 0.45) * (1 - map * 0.5); sealAccent.opacity = sealOn;
  rings.forEach((m, i) => { m.rotation.z = t * (i % 2 ? -0.25 : 0.18) * (1 + i * 0.3); m.rotation.x = Math.sin(t * 0.3 + i) * 0.08 * (1 - sstep(15.5, 16.6, t)); });
  ticks.rotation.z = -t * 0.12;
  arc.geometry.setDrawRange(0, Math.floor(257 * sstep(14.6, 16.7, t)));
  arc.material.opacity = sealOn;
  glyph.rotation.z = t * 0.5;
  seal.scale.setScalar(lerp(0.6, 1, sstep(13.6, 16, t)) * (1 + flash * 0.12) * lerp(1, 1.6, map));

  // emergence — seven identical coins; which one is yours?
  for (const e of EMERGE) {
    const vis = t > e.t0 && t < 28;
    e.mesh.visible = vis; e.trail.visible = vis;
    if (!vis) continue;
    emergePos(e, t, e.mesh.position);
    e.mesh.scale.setScalar(2.2 * sstep(e.t0, e.t0 + 0.5, t) * (1 - sstep(26, 28, t)) * (1 + 0.25 * Math.sin(t * 9)));
    setTrail(e.trail, (tt, o) => emergePos(e, Math.max(e.t0, tt), o), t);
  }

  // map
  mapNodeMat.opacity = map; mapLineMat.opacity = map * 0.32; flowMat.opacity = map;
  mapGroup.visible = map > 0.001;
  if (mapGroup.visible) {
    const p = flowGeo.attributes.position, c = flowGeo.attributes.color;
    for (let i = 0; i < NF; i++) {
      const f = flowSeed[i]; let k = (f.off + t * f.sp) % 1; if (!f.into) k = 1 - k;
      const rr = lerp(150, R * 1.15, k), a = f.a + k * 2.4;
      p.setXYZ(i, Math.cos(a) * rr, f.y * (1 - k), Math.sin(a) * rr);
      const fade = sstep(0, 0.15, k) * (1 - sstep(0.85, 1, k)) * map;
      const col = f.sig ? C.signal : f.into ? C.white : C.mist;
      c.setXYZ(i, col.r * fade, col.g * fade, col.b * fade);
    }
    p.needsUpdate = c.needsUpdate = true;
  }

  // fog uniforms
  const fu = fogMat.uniforms;
  fu.uTime.value = t; fu.uGal.value = gal;
  fu.uDens.value = lerp(0.1, 0.17, dark) * lerp(0.0, 1, sstep(2.2, 7.5, t)) * lerp(1, 0.9, gal);
  fu.uAmb.value.copy(C.mist).multiplyScalar(lerp(1.9, 0.62, dark) * (1 - sstep(13, 16, t) * 0.6 + sstep(18, 21, t) * 0.75));
  fu.uCoin.value.copy(coin.position); fu.uCoinI.value = coinVis ? 1.7 * sstep(6, 7, t) : 0;
  EMERGE.forEach((e, i) => fu.uLights.value[i].set(e.mesh.position.x, e.mesh.position.y, e.mesh.position.z, e.mesh.visible ? 1.1 * e.mesh.scale.x : 0));
  fu.uSealI.value = sealOn * 0.3 + flash * 3.5 + map * 0.5;

  // post
  bloom.strength = lerp(0.12, 0.95, dark) + flash * 0.6;
  bloom.threshold = lerp(0.95, 0.7, dark);
  gradePass.uniforms.uTime.value = t;
  gradePass.uniforms.uFlash.value = flash * 0.18;
  gradePass.uniforms.uVig.value = lerp(0.18, 0.5, dark);
  gradePass.uniforms.uFade.value = sstep(0, 0.6, 0.6 - t) ;

  // draw
  renderer.setRenderTarget(rtScene); renderer.render(scene, camera);
  camera.updateMatrixWorld();
  fu.uProjInv.value.copy(camera.projectionMatrixInverse); fu.uCamWorld.value.copy(camera.matrixWorld); fu.uCamPos.value.copy(camera.position);
  renderer.setRenderTarget(rtFog); renderer.render(fogScene, quadCam);
  renderer.setRenderTarget(null);
  composer.render();
}

window.FILM = { renderAt, DURATION, ready: true, gl: renderer.getContext() };
if (!Q.has('render')) { // live preview: plays in real time
  const t0 = performance.now(); const start = +Q.get('t') || 0;
  const loop = () => { renderAt(start + ((performance.now() - t0) / 1000) % DURATION); requestAnimationFrame(loop); };
  if (Q.has('still')) renderAt(start); else loop();
}
