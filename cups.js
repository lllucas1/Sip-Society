// Real 3D cups for the customer display.
// Each drink cut-out becomes a turned (lathe-like) solid: its outline gives the radius at every height and the
// photo is wrapped around it, so a full 360° turn shows a round cup instead of a flat card. A straw that sticks
// out of the top becomes its own tilted tube. One shared WebGL renderer draws every cup into a small 2D canvas
// that replaces the <img> in the page, so all the page's CSS (layout, bob, parallax, fades) keeps working.
// If WebGL or the module fails to load, the flat photos simply stay.
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js';

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const MAXPX = 1400;
let R;
try {
  R = new THREE.WebGLRenderer({antialias: true, alpha: true, preserveDrawingBuffer: true});
  R.setPixelRatio(1); R.setSize(MAXPX, MAXPX, false); R.setClearColor(0x000000, 0);
  R.outputColorSpace = THREE.LinearSRGBColorSpace; // photo colours pass straight through
} catch { R = null; }
// if the iPad drops the 3D context (low memory, long sleep) the flat photos come back instead of empty spaces
if (R) R.domElement.addEventListener('webglcontextlost', () => { R = null;
  document.querySelectorAll('canvas.cup3d').forEach(c => c.remove()); document.querySelectorAll('img[data-cup]').forEach(i => delete i.dataset.cup); });

const cam = new THREE.OrthographicCamera(0, 1, 0, -1, -4000, 4000);
const scene = new THREE.Scene();
const models = new Map(); // src -> {status, group, W, H}
const spin = new Map();   // key -> {a, w}

const VERT = `attribute float aTh; attribute float aR; varying float vTh; varying float vR; varying vec2 vUv; varying vec3 vN;
void main(){ vTh = aTh; vR = aR; vUv = uv; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;
// Front: the photo itself (true projection, so at rest it is exactly the photo). Back: the photo's middle, softened into each row's own colour, so there is no mirror seam
// and the cup's outermost pixels are never stretched across it. The photo already carries its light; the shader
// only adds what a turning cup needs: falloff to the sides, a fixed soft highlight and a warm rim.
const FRAG = `uniform sampler2D map; uniform sampler2D avg; uniform float cx; uniform float W;
varying float vTh; varying float vR; varying vec2 vUv; varying vec3 vN;
void main(){
  float a = abs(vTh), s = vTh < 0. ? -1. : 1.;
  float af = min(a, 1.5708);
  vec4 front = texture2D(map, vec2((cx + s * vR * sin(af) * .99) / W, vUv.y));
  vec4 row = texture2D(avg, vec2(.5, vUv.y));
  vec4 mid = texture2D(map, vec2((cx + s * vR * .5 * sin(a)) / W, vUv.y));
  vec4 back = mix(row, vec4(mid.rgb, row.a), .45 * mid.a);
  // the outline comes from the geometry, so only the row decides what is solid (no holes where the photo's edge is soft)
  if (row.a < .45) discard;
  vec4 c = vec4(mix(back.rgb, front.rgb, smoothstep(1.62, 1.08, a) * front.a), 1.);
  vec3 n = normalize(vN); float nz = clamp(n.z, 0., 1.);
  vec3 col = c.rgb * (.8 + .2 * nz);
  col += pow(max(dot(n, normalize(vec3(-.5, .22, 1.))), 0.), 24.) * .16;
  col += pow(1. - nz, 3.) * .1 * vec3(1., .86, .66);
  gl_FragColor = vec4(col, 1.);
}`;
const SVERT = `attribute vec3 color; varying vec3 vC; varying vec3 vN;
void main(){ vC = color; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;
const SFRAG = `varying vec3 vC; varying vec3 vN;
void main(){ vec3 n = normalize(vN); float nz = clamp(n.z, 0., 1.);
  gl_FragColor = vec4(vC * (.55 + .45 * nz) + pow(max(dot(n, normalize(vec3(-.5, .22, 1.))), 0.), 30.) * .35, 1.); }`;

// outline of the cut-out, row by row
function analyse(img) {
  const H = Math.min(320, img.naturalHeight), s = H / img.naturalHeight, W = Math.max(8, Math.round(img.naturalWidth * s));
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d', {willReadFrequently: true}); g.drawImage(img, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data; // throws on a cross-origin picture: the flat photo stays
  const runs = [];
  for (let y = 0; y < H; y++) {
    const rr = []; let st = -1;
    for (let x = 0; x <= W; x++) { const on = x < W && d[(y * W + x) * 4 + 3] > 110;
      if (on && st < 0) st = x; if (!on && st >= 0) { if (x - st > 1) rr.push([st, x - 1]); st = -1; } }
    runs.push(rr);
  }
  const wid = runs.map(rr => rr.length ? rr[rr.length - 1][1] - rr[0][0] : 0), maxW = Math.max(...wid);
  const mids = []; runs.forEach((rr, y) => { if (wid[y] > maxW * .55) mids.push((rr[0][0] + rr[rr.length - 1][1]) / 2); });
  mids.sort((a, b) => a - b); const cx = mids[mids.length >> 1] ?? W / 2;
  // body: rows whose outline spans the axis; anything else above it is a straw
  const body = [], straw = [];
  runs.forEach((rr, y) => {
    const hit = rr.find(([a, b]) => a <= cx + 1 && b >= cx - 1);
    if (hit) { const lo = cx - hit[0], hi = hit[1] - cx; // a straw touching the rim only widens one side: then trust the other
      body.push({y, r: (Math.abs(lo - hi) < maxW * .04 ? Math.max(lo, hi) : Math.min(lo, hi)) + .5}); }
    else if (rr.length) { const big = rr.reduce((m, q) => q[1] - q[0] > m[1] - m[0] ? q : m); straw.push({y, c: (big[0] + big[1]) / 2, w: (big[1] - big[0] + 1) / 2}); }
  });
  // smooth the outline so the edge doesn't step
  const sm = body.map((b, i) => { const n = body.slice(Math.max(0, i - 2), i + 3).map(q => q.r).sort((a, c) => a - c); return {y: b.y, r: n[n.length >> 1]}; });
  // each row's own colour (middle of the cup), used for the back
  const avg = new Uint8Array(H * 4);
  sm.forEach(({y, r}) => { let R = 0, G = 0, B = 0, A = 0, n = 0, mx = 0;
    for (let x = Math.max(0, Math.round(cx - r * .6)); x <= Math.min(W - 1, Math.round(cx + r * .6)); x++) { const i = (y * W + x) * 4, al = d[i + 3] / 255; R += d[i] * al; G += d[i + 1] * al; B += d[i + 2] * al; A += al; n++; mx = Math.max(mx, al); }
    if (A > 0) avg.set([R / A, G / A, B / A, 255 * mx], y * 4); });
  straw.forEach(q => { const i = (q.y * W + Math.round(q.c)) * 4; q.col = [d[i] / 255, d[i + 1] / 255, d[i + 2] / 255]; });
  return {W, H, cx, body: sm, straw, avg};
}

function buildModel(img) {
  const P = analyse(img), {W, H, cx} = P;
  const tex = new THREE.Texture(img); tex.colorSpace = THREE.NoColorSpace; tex.anisotropy = 4; tex.needsUpdate = true;
  const avg = new THREE.DataTexture(P.avg, 1, H); avg.flipY = true; avg.magFilter = avg.minFilter = THREE.LinearFilter; avg.needsUpdate = true;
  const mat = new THREE.ShaderMaterial({uniforms: {map: {value: tex}, avg: {value: avg}, cx: {value: cx}, W: {value: W}}, vertexShader: VERT, fragmentShader: FRAG});
  const group = new THREE.Group(); group.position.set(cx, 0, 0);
  const mesh = (pos, uvOrCol, idx, extra, m) => { const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    for (const [k, v, n] of extra) geo.setAttribute(k, new THREE.Float32BufferAttribute(v, n)); geo.setIndex(idx); geo.computeVertexNormals(); group.add(new THREE.Mesh(geo, m)); };
  const M = 72, rows = P.body;
  if (rows.length > 2) {
    const pos = [], uv = [], th = [], rr = [], idx = [];
    rows.forEach(({y, r}) => { for (let j = 0; j <= M; j++) { const t = -Math.PI + 2 * Math.PI * j / M;
      pos.push(r * Math.sin(t), -(y + .5), r * Math.cos(t)); uv.push(0, 1 - (y + .5) / H); th.push(t); rr.push(r); } });
    for (let i = 0; i < rows.length - 1; i++) { if (rows[i + 1].y - rows[i].y > 3) continue;
      for (let j = 0; j < M; j++) { const a = i * (M + 1) + j, b = a + M + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); } }
    mesh(pos, null, idx, [['uv', uv, 2], ['aTh', th, 1], ['aR', rr, 1]], mat);
  }
  // straw: a solid tube that leans the way it does in the photo and turns with the cup
  if (P.straw.length > 4) {
    const K = 16, pos = [], col = [], idx = [], S = P.straw, smat = new THREE.ShaderMaterial({vertexShader: SVERT, fragmentShader: SFRAG});
    S.forEach(({y, c, w, col: cc}) => { const d = c - cx; for (let j = 0; j <= K; j++) { const ph = -Math.PI + 2 * Math.PI * j / K;
      pos.push(d + w * Math.sin(ph), -(y + .5), w * Math.cos(ph)); col.push(...cc); } });
    for (let i = 0; i < S.length - 1; i++) { if (S[i + 1].y - S[i].y > 3) continue;
      for (let j = 0; j < K; j++) { const a = i * (K + 1) + j, b = a + K + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); } }
    mesh(pos, null, idx, [['color', col, 3]], smat);
  }
  return {group, W, H};
}

function model(src) {
  let m = models.get(src); if (m) return m;
  m = {status: 'loading'}; models.set(src, m);
  const img = new Image(); if (/^https?:/.test(src) && !src.startsWith(location.origin)) img.crossOrigin = 'anonymous';
  img.onload = () => { try { Object.assign(m, buildModel(img), {status: 'ready'}); } catch (e) { console.warn('cups: flat photo kept', e); m.status = 'fail'; } };
  img.onerror = () => { m.status = 'fail'; };
  img.src = src;
  return m;
}

const keyOf = img => (img.closest('[data-id]')?.dataset.id || '') + '|' + img.getAttribute('src');
const phase = k => { let h = 0; for (const ch of k) h = (h * 31 + ch.charCodeAt(0)) | 0; return (h % 628) / 100; };

function draw(cv, m, a) {
  const w = cv.width, h = cv.height;
  cam.left = 0; cam.right = m.W; cam.top = 0; cam.bottom = -m.H; cam.updateProjectionMatrix();
  m.group.rotation.y = a; scene.add(m.group);
  R.setViewport(0, 0, w, h); R.setScissor(0, 0, w, h); R.setScissorTest(true); R.clear(); R.render(scene, cam);
  scene.remove(m.group);
  const g = cv.getContext('2d'); g.clearRect(0, 0, w, h); g.drawImage(R.domElement, 0, MAXPX - h, w, h, 0, 0, w, h);
}

// put a canvas in place of every drink photo whose model is ready
function sync() {
  if (!R) return;
  document.querySelectorAll('#app .glass > img').forEach(img => {
    if (img.dataset.cup) return;
    const src = img.getAttribute('src'), m = model(src);
    if (m.status !== 'ready') return;
    const hpx = img.offsetHeight; if (!hpx) return;
    const k = Math.min(MAXPX / m.H, MAXPX / m.W, (hpx * Math.min(2, devicePixelRatio || 1)) / m.H);
    const cv = document.createElement('canvas'); cv.width = Math.round(m.W * k); cv.height = Math.round(m.H * k);
    cv.className = 'cup3d'; cv.setAttribute('aria-hidden', 'true'); cv._m = m; cv._k = keyOf(img);
    img.dataset.cup = '1'; img.after(cv);
    const s = spin.get(cv._k) || {a: calm() ? 0 : phase(cv._k), w: 0, last: null}; spin.set(cv._k, s);
    draw(cv, m, s.a); s.last = s.a; cv._drawn = s.a;
  });
}

let t0 = performance.now();
function frame(now) {
  const dt = Math.min(.05, (now - t0) / 1000); t0 = now;
  if (R) {
    sync();
    const still = document.body.classList.contains('still') && !calm(), done = new Set();
    document.querySelectorAll('#app canvas.cup3d').forEach(cv => {
      const s = spin.get(cv._k); if (!s) return;
      if (!done.has(cv._k) && !s.hold) { done.add(cv._k);
        // a full slow turn while nobody touches the screen; a touch lets it glide back to face the customer
        const target = still ? Math.PI * 2 / 11 : 0;
        s.w += (target - s.w) * Math.min(1, dt * 1.6); s.a += s.w * dt;
        if (!still) { const front = Math.round(s.a / (Math.PI * 2)) * Math.PI * 2; s.a += (front - s.a) * Math.min(1, dt * 2.2); }
      }
      if (Math.abs(cv._drawn - s.a) > 1e-4) { draw(cv, cv._m, s.a); cv._drawn = s.a; }
    });
  }
  requestAnimationFrame(frame);
}
if (R) { window.SipCups = {sync, turn: (a, k) => spin.forEach((s, kk) => { if (!k || kk.startsWith(k + '|')) { s.a = a; s.w = 0; s.hold = true; } })}; requestAnimationFrame(frame); sync(); }
