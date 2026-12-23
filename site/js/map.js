// THE FOG — the live map. A particle nebula for the shielded pools, a visible network around it,
// and turnstile comets that go dark the moment they reach the fog.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { POOLS } from './core/util.js';

const n2 = x => x.toLocaleString('en-US', { maximumFractionDigits: 2 });
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// Pool geography: nested shells, Ironwood the bright heart-cloud, sealed Orchard an outer husk.
const SHELL = { ironwood: [5.5, 15], sapling: [15.5, 19], orchard: [19.5, 23.5], sprout: [24, 25] };
const FOG_EDGE = 26;

export function initMap(canvas, state, { onPool, onHover }) {
  const test = document.createElement('canvas').getContext('webgl2') || document.createElement('canvas').getContext('webgl');
  if (!test) throw new Error('no webgl');
  const mobile = matchMedia('(max-width: 760px)').matches || navigator.hardwareConcurrency <= 4;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, alpha: false, powerPreference: 'high-performance' });
  renderer.setClearColor(0x090b0e, 1);
  let dpr = Math.min(devicePixelRatio || 1, mobile ? 1.5 : 2);
  renderer.setPixelRatio(dpr);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 1000);
  camera.position.set(0, 36, 84);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.dampingFactor = 0.06; controls.autoRotate = true; controls.autoRotateSpeed = 0.35;
  controls.minDistance = 30; controls.maxDistance = 190; controls.enablePan = false;
  controls.addEventListener('start', () => (controls.autoRotate = false));

  const r = rng(42);
  // ---------- nebula ----------
  const N = mobile ? 22000 : 52000;
  const pos = new Float32Array(N * 3), seed = new Float32Array(N * 4);
  const weights = { ironwood: 0.62, sapling: 0.16, orchard: 0.17, sprout: 0.05 };
  let i = 0;
  const poolIdx = { ironwood: 0, sapling: 1, orchard: 2, sprout: 3 };
  for (const k of POOLS) {
    const n = Math.round(N * weights[k]);
    const [a, b] = SHELL[k];
    for (let j = 0; j < n && i < N; j++, i++) {
      const u = r() * 2 - 1, th = r() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      const rad = a + (b - a) * Math.pow(r(), k === 'ironwood' ? 0.7 : 1);
      // clumpy: push some points into filaments
      const fil = 1 + 0.18 * Math.sin(th * 3 + u * 5) * Math.sin(th * 7);
      pos[i * 3] = Math.cos(th) * s * rad * fil; pos[i * 3 + 1] = u * rad * 0.62; pos[i * 3 + 2] = Math.sin(th) * s * rad * fil;
      seed[i * 4] = r(); seed[i * 4 + 1] = poolIdx[k]; seed[i * 4 + 2] = r(); seed[i * 4 + 3] = r();
    }
  }
  const nebGeo = new THREE.BufferGeometry();
  nebGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  nebGeo.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
  nebGeo.setDrawRange(0, i);
  const nebMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uScale: { value: new THREE.Vector4(1, 1, 1, 1) }, uSel: { value: -1 }, uPx: { value: renderer.getPixelRatio() } },
    vertexShader: `attribute vec4 seed; uniform float uTime, uSel, uPx; uniform vec4 uScale; varying float vA; varying vec3 vC;
      void main(){
        vec3 p = position; float pool = seed.y; float rad = length(p.xz);
        float sc = pool < .5 ? uScale.x : pool < 1.5 ? uScale.y : pool < 2.5 ? uScale.z : uScale.w;
        p *= sc;
        float w = uTime*(0.06 + 0.5/(rad+4.)) + seed.x*6.283*0.02;            // differential rotation
        float c = cos(w), s = sin(w); p.xz = mat2(c,-s,s,c)*p.xz;
        p += 0.6*vec3(sin(uTime*.3+seed.z*20.), sin(uTime*.23+seed.w*20.), cos(uTime*.27+seed.x*20.));
        if (pool > 1.5 && pool < 2.5) p *= 1. + 0.04*fract(uTime*0.05 + seed.z);  // Orchard: drifting outward
        vec4 mv = modelViewMatrix*vec4(p,1.);
        gl_Position = projectionMatrix*mv;
        float sel = uSel < -.5 ? 1. : (abs(uSel-pool) < .5 ? 1.6 : .35);
        bool puff = seed.z < .72;
        gl_PointSize = (puff ? (10. + seed.w*34.) : (1.2 + seed.w*2.4))*uPx*(60./-mv.z)*(pool > 1.5 && pool < 2.5 ? .85 : 1.);
        vA = (puff ? (0.016 + 0.028*seed.x) : (0.3 + 0.4*seed.x))*sel;
        vA *= smoothstep(4., 12., length(p));   // the heart stays dark
        vC = pool > 1.5 && pool < 2.5 ? mix(vec3(.79,.8,.82), vec3(1.,.36,.21), .35*seed.x) : mix(vec3(.62,.66,.72), vec3(.93,.94,.95), seed.z);
      }`,
    fragmentShader: `varying float vA; varying vec3 vC; float puffA(float r){ return exp(-r*r*14.)*smoothstep(.5,.4,r); } void main(){ vec2 d = gl_PointCoord-.5; float a = puffA(length(d)); gl_FragColor = vec4(vC, a*vA); }`,
  });
  scene.add(new THREE.Points(nebGeo, nebMat));

  // the seal at the heart
  const seal = new THREE.Group();
  [2.2, 3.1].forEach((rr, k) => { const m = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.04, 6, 96), new THREE.MeshBasicMaterial({ color: k ? 0xc9cdd2 : 0xff5b36, transparent: true, opacity: k ? 0.35 : 0.9 })); seal.add(m); });
  scene.add(seal);

  // ---------- the visible side ----------
  const NN = mobile ? 1400 : 2600;
  const nodes = new Float32Array(NN * 3), ncol = new Float32Array(NN * 3);
  const NV = [];
  for (let k = 0; k < NN; k++) {
    const a = r() * Math.PI * 2, d = 34 + Math.pow(r(), 0.85) * 62;
    const v = new THREE.Vector3(Math.cos(a) * d, (r() - 0.5) * 7 * (d / 60), Math.sin(a) * d); NV.push(v);
    nodes.set([v.x, v.y, v.z], k * 3); const c = 0.45 + r() * 0.35; ncol.set([c, c, c * 1.04], k * 3);
  }
  const nodeGeo = new THREE.BufferGeometry(); nodeGeo.setAttribute('position', new THREE.BufferAttribute(nodes, 3)); nodeGeo.setAttribute('color', new THREE.BufferAttribute(ncol, 3));
  const dotTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d'); const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, '#fff'); gr.addColorStop(.5, '#fff'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c); })();
  const nodePts = new THREE.Points(nodeGeo, new THREE.PointsMaterial({ size: 0.75, map: dotTex, vertexColors: true, transparent: true, depthWrite: false }));
  scene.add(nodePts);
  const lp = [];
  for (let k = 0; k < NN * 0.7; k++) { const a = NV[(r() * NN) | 0]; let best = null, bd = 1e9; for (let j = 0; j < 24; j++) { const b = NV[(r() * NN) | 0]; const d = a.distanceTo(b); if (d < bd && d > 0.01) { bd = d; best = b; } } if (best && bd < 9) lp.push(a.x, a.y, a.z, best.x, best.y, best.z); }
  const lineGeo = new THREE.BufferGeometry(); lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
  scene.add(new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ color: 0x8b9097, transparent: true, opacity: 0.12, depthWrite: false })));
  // which visible payment each node shows on hover (aggregate facts only: amount + block)
  const nodeInfo = new Array(NN).fill(null);

  // ---------- comets: crossings at the turnstile ----------
  const MC = 160, TAIL = 14;
  const cpos = new Float32Array(MC * TAIL * 3), ccol = new Float32Array(MC * TAIL * 3);
  const comets = Array.from({ length: MC }, () => ({ alive: false }));
  const cgeo = new THREE.BufferGeometry(); cgeo.setAttribute('position', new THREE.BufferAttribute(cpos, 3)); cgeo.setAttribute('color', new THREE.BufferAttribute(ccol, 3));
  scene.add(new THREE.Points(cgeo, new THREE.PointsMaterial({ size: 1.15, map: dotTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
  const tmp = new THREE.Vector3(), A = new THREE.Vector3(), B = new THREE.Vector3(), M = new THREE.Vector3();
  const shellPoint = (k, out) => { const [a, b] = SHELL[k]; const u = Math.random() * 2 - 1, th = Math.random() * 6.283, s = Math.sqrt(1 - u * u); const rr = (a + b) / 2; return out.set(Math.cos(th) * s * rr, u * rr * 0.62, Math.sin(th) * s * rr); };
  function spawn(f) {
    const c = comets.find(x => !x.alive); if (!c) return;
    const node = NV[(Math.random() * NN) | 0];
    c.kind = f.kind; c.t = 0; c.dur = f.kind === 'migrate' ? 3.5 : 4 + Math.random() * 2; c.alive = true;
    c.big = Math.min(3, 1 + Math.log10(1 + f.amount) / 2);
    if (f.kind === 'shield') { c.a = node.clone(); c.b = shellPoint(f.to, new THREE.Vector3()); }
    else if (f.kind === 'deshield') { c.a = shellPoint(f.from, new THREE.Vector3()); c.b = node.clone(); }
    else { c.a = shellPoint('orchard', new THREE.Vector3()); c.b = shellPoint('ironwood', new THREE.Vector3()); }
    c.m = c.a.clone().add(c.b).multiplyScalar(0.5); c.m.y += (Math.random() - 0.5) * 30; c.m.multiplyScalar(1.15);
  }
  const bez = (c, t, out) => { const u = 1 - t; return out.set(0, 0, 0).addScaledVector(c.a, u * u).addScaledVector(c.m, 2 * u * t).addScaledVector(c.b, t * t); };

  // transparent payments: small pulses along the visible network
  const NPUL = mobile ? 120 : 260, ppos = new Float32Array(NPUL * 3);
  const pulses = Array.from({ length: NPUL }, () => ({ e: (Math.random() * (lp.length / 6)) | 0, o: Math.random(), s: 0.05 + Math.random() * 0.15 }));
  const pgeo = new THREE.BufferGeometry(); pgeo.setAttribute('position', new THREE.BufferAttribute(ppos, 3));
  scene.add(new THREE.Points(pgeo, new THREE.PointsMaterial({ size: 0.9, map: dotTex, color: 0xeceef0, transparent: true, opacity: 0.8, depthWrite: false })));

  // ---------- sizing, breathing ----------
  const base = { ...state.snap.pools };
  let scaleTarget = new THREE.Vector4(1, 1, 1, 1);
  function breathe() {
    const s = state.snap.pools;
    const f = k => Math.max(0.92, Math.min(1.08, Math.sqrt((s[k] || 1) / (base[k] || 1)) ** 6));
    scaleTarget.set(f('ironwood'), f('sapling'), f('orchard'), f('sprout'));
  }
  function resize() { const w = canvas.clientWidth, h = canvas.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  const ro = new ResizeObserver(resize); ro.observe(canvas); resize();

  // ---------- interaction ----------
  const ray = new THREE.Raycaster(); ray.params.Points.threshold = 1.2;
  const mouse = new THREE.Vector2(); let hoverIdx = -1;
  canvas.addEventListener('pointermove', e => {
    const rc = canvas.getBoundingClientRect(); mouse.set(((e.clientX - rc.left) / rc.width) * 2 - 1, -((e.clientY - rc.top) / rc.height) * 2 + 1);
    ray.setFromCamera(mouse, camera);
    const hit = ray.intersectObject(nodePts)[0];
    const closest = ray.ray.distanceToPoint(new THREE.Vector3());
    if (hit) {
      hoverIdx = hit.index;
      const inf = nodeInfo[hit.index] || pickInfo(hit.index);
      onHover(`<b>Visible payment</b><br>${n2(inf.amount)} ZEC · block ${inf.height.toLocaleString('en-US')}<br><em>On the open side, anyone can see this one.</em>`, e.clientX - rc.left, e.clientY - rc.top);
    } else if (closest < FOG_EDGE) {
      hoverIdx = -1;
      const p = poolAt(closest);
      onHover(`<b>${p[0].toUpperCase() + p.slice(1)}</b> · ${Math.round(state.snap.pools[p]).toLocaleString('en-US')} ZEC<br><em>Inside: nothing to see. Click for pool stats.</em>`, e.clientX - rc.left, e.clientY - rc.top);
    } else { hoverIdx = -1; onHover(null); }
  });
  canvas.addEventListener('pointerleave', () => onHover(null));
  let downAt = 0; canvas.addEventListener('pointerdown', () => (downAt = performance.now()));
  canvas.addEventListener('click', e => {
    if (performance.now() - downAt > 300) return; // a drag, not a click
    const rc = canvas.getBoundingClientRect(); mouse.set(((e.clientX - rc.left) / rc.width) * 2 - 1, -((e.clientY - rc.top) / rc.height) * 2 + 1);
    ray.setFromCamera(mouse, camera); const d = ray.ray.distanceToPoint(new THREE.Vector3());
    if (d < FOG_EDGE) onPool(poolAt(d)); else onPool(null);
  });
  const poolAt = d => (d < SHELL.ironwood[1] ? 'ironwood' : d < SHELL.sapling[1] ? 'sapling' : d < SHELL.orchard[1] ? 'orchard' : 'sprout');
  const recentT = [];
  function pickInfo(idx) { const f = recentT.length ? recentT[idx % recentT.length] : { amount: 1 + (idx % 37) / 7, height: state.snap.height }; nodeInfo[idx] = f; return f; }

  // ---------- loop ----------
  let visible = true, last = performance.now(), frames = 0, fpsT = last, t = 0;
  const io = new IntersectionObserver(es => { visible = es[0].isIntersecting; }); io.observe(canvas);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) controls.autoRotate = false;
  function frame(now) {
    requestAnimationFrame(frame);
    if (!visible || document.hidden) { last = now; return; }
    const dt = Math.min(0.05, (now - last) / 1000); last = now; t += reduced ? dt * 0.2 : dt;
    // adaptive quality: drop resolution if we can't hold ~50fps
    frames++; if (now - fpsT > 2000) { const fps = frames * 1000 / (now - fpsT); frames = 0; fpsT = now; if (fps < 45 && dpr > 1) { dpr = Math.max(1, dpr - 0.25); renderer.setPixelRatio(dpr); nebMat.uniforms.uPx.value = dpr; resize(); } }
    controls.update();
    nebMat.uniforms.uTime.value = t;
    nebMat.uniforms.uScale.value.lerp(scaleTarget, 0.02);
    seal.rotation.y = t * 0.4; seal.rotation.x = Math.sin(t * 0.3) * 0.3; seal.children[1].rotation.x = t * 0.7;
    // comets
    for (let c = 0; c < MC; c++) {
      const cm = comets[c];
      for (let k = 0; k < TAIL; k++) {
        const o = (c * TAIL + k) * 3;
        if (!cm.alive) { ccol[o] = ccol[o + 1] = ccol[o + 2] = 0; continue; }
        const tt = Math.max(0, cm.t / cm.dur - k * 0.012);
        bez(cm, tt, tmp); cpos[o] = tmp.x; cpos[o + 1] = tmp.y; cpos[o + 2] = tmp.z;
        const rad = tmp.length();
        // the fog swallows the light: comets go dark inside it
        const vis = cm.kind === 'migrate' ? 0.22 : Math.min(1, Math.max(0, (rad - FOG_EDGE + 4) / 8));
        const fade = (1 - k / TAIL) * vis * cm.big * 0.6;
        const col = cm.kind === 'deshield' ? [1, 0.36, 0.21] : cm.kind === 'migrate' ? [1, 0.36, 0.21] : [0.93, 0.94, 0.95];
        ccol[o] = col[0] * fade; ccol[o + 1] = col[1] * fade; ccol[o + 2] = col[2] * fade;
      }
      if (cm.alive) { cm.t += dt; if (cm.t > cm.dur + 0.5) cm.alive = false; }
    }
    cgeo.attributes.position.needsUpdate = cgeo.attributes.color.needsUpdate = true;
    for (let k = 0; k < NPUL; k++) { const p = pulses[k]; const e = p.e * 6; const f = (p.o + t * p.s) % 1; ppos[k * 3] = lp[e] + (lp[e + 3] - lp[e]) * f; ppos[k * 3 + 1] = lp[e + 1] + (lp[e + 4] - lp[e + 1]) * f; ppos[k * 3 + 2] = lp[e + 2] + (lp[e + 5] - lp[e + 2]) * f; }
    pgeo.attributes.position.needsUpdate = true;
    // highlight hovered node
    renderer.render(scene, camera);
  }
  requestAnimationFrame(frame);
  // seed a few comets so it opens mid-flow
  for (const b of state.blocks.slice(-4)) addBlock(b);

  function addBlock(b) {
    for (const f of b.flows) { if (f.kind === 'transparent') { recentT.push({ amount: f.amount, height: b.height }); if (recentT.length > 400) recentT.shift(); } else spawn(f); }
    if (hoverIdx < 0) nodeInfo.fill(null, 0, Math.min(NN, 200));
    breathe();
  }
  return { addBlock, select: k => { nebMat.uniforms.uSel.value = k == null ? -1 : { ironwood: 0, sapling: 1, orchard: 2, sprout: 3 }[k]; } };
}
