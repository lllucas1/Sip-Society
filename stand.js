/* 3D stand designer: table + back board at real size (1 unit = 1 cm), shared through Firebase under stand/. */
(() => {
'use strict';
// real-ish sizes in cm: [width, height, depth, shape, surface]
const DIMS = {
  matcha:[9,13,4,'box'], protein:[12,16,12,'box'], tea:[12,16,7,'box'], milk:[7,20,7,'box'], sugar:[12,18,8,'box'],
  water:[25,40,18,'box'], ice:[30,8,20,'box'], papercups:[9,25,9,'box'], cups250:[8,30,8,'box'], cups500:[9,35,9,'box'],
  straws:[8,22,8,'box'], napkins:[17,8,17,'box'], scoop:[10,25,0,'flat'], spoons:[4,20,0,'flat'], jugs:[20,30,20,'box'],
  shaker:[9,18,9,'box'], whisk:[6,28,0,'flat'], scale:[15,3,20,'box'], mjug:[12,15,12,'box'], coolbox:[45,30,30,'box'],
  wero:[15,21,0,'card'], cashbox:[22,17,9,'box'], float:[10,3,10,'box'], saleslist:[21,30,0,'flat'], poster:[42,59,0,'card','board'],
  deco:[7,70,7,'box'], cloth:[40,40,0,'flat'], sign:[30,42,0,'card','board'], tape:[10,5,10,'box'], gloves:[24,9,12,'box'],
  sanitiser:[7,20,7,'box'], cleaning:[10,28,8,'box'], hairties:[8,8,0,'flat'], binbags:[12,12,12,'box'], kitchenroll:[12,24,12,'box'],
  canister:[25,40,18,'box'], marker:[2,14,0,'flat'], ipad:[25,18,0,'card'], fridge:[48,50,45,'box'], table:[40,30,0,'card'], board:[40,30,0,'card']
};
// background-free product photos (img/cut/<id>.png): height / width
const CUT = {binbags:.855,canister:1.21,cashbox:.854,deco:15.515,cleaning:1.022,coolbox:1.019,cups250:1.041,cups500:1.324,gloves:.684,hairties:1.056,ice:1.484,ipad:1.129,jugs:1.515,marker:.687,matcha:1.407,milk:2.585,mjug:.989,napkins:1.095,papercups:2.695,protein:1.579,saleslist:1.445,sanitiser:2.331,shaker:1.9,spoons:.926,straws:1.184,sugar:1.429,tape:.918,tea:1.08,water:1.214};
const WALL_W = 400, WALL_H = 235; // hall photo (img/hall.jpg) at real size, measured from the 150 cm display case
const DEF = {tw:160, td:80, th:75, bw:150, bh:100, bz:80, gap:45, cloth:'grey', clothOn:true, boardOn:true, person:false, hq:true};
const CLOTHS = {grey:'#a59d92', cream:'#efe4d0', matcha:'#a9c98a', pink:'#f0bccb', white:'#f7f5f0', brown:'#8a5a33'};
const VIEWS = ['free','front','team','top','side'];

const A = () => window.SIP;
const t = (k, v) => A().t(k, v), esc = s => A().esc(s);
let T, OrbitControls, loading = null;
let el, cv, renderer, scene, camera, controls, envG, objG, personG, raf = 0, visible = false, ready = false;
let cfg = {...DEF}, cfgKey = '', sel = null, drag = null, panel = null, delArm = false, clearArm = false, zoomTo = null, tween = null, view = 'free', down = null;
const meshes = new Map(); // id -> {mesh, key}
const texCache = new Map(); // src -> Promise<{tex, aspect}>

/* ---------- data ---------- */
const objs = () => (A().S.stand && A().S.stand.obj) || {};
const top = () => cfg.th + (cfg.clothOn ? 0.6 : 0);
const boardZ = () => -cfg.td / 2 - cfg.gap;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const round = v => Math.round(v * 10) / 10;
function nameOf(o) { const it = o.item && A().S.items[o.item]; return it ? A().tr(it, 'name') : (o.name || t('st_photo')); }
function cutOf(o) { const it = !o.img && o.item && A().S.items[o.item]; return it && CUT[it.img] ? it.img : null; }
// 'real' = standing cut-out photo of the actual product (old 'box' objects become one too)
function shapeOf(o) { if (o.surf === 'board') return 'board'; const s = o.shape || 'card'; return s === 'box' || s === 'real' ? (cutOf(o) ? 'real' : 'card') : s; }
function srcOf(o) { if (shapeOf(o) === 'real') return `img/cut/${cutOf(o)}.png`; const it = o.item && A().S.items[o.item]; return o.img || (it ? A().imgSrc(it) : o.src) || ''; }
function save(id, v) { A().DB.update('stand/obj/' + id, v); }

/* ---------- boot ---------- */
function mount() {
  if (el) return;
  el = document.getElementById('stage');
  el.innerHTML = `<div class="sp-load">${esc(t('st_loading'))}</div>`;
  loading = loading || Promise.all([import('three'), import('three/addons/controls/OrbitControls.js')])
    .then(([three, oc]) => { T = three; OrbitControls = oc.OrbitControls; build(); })
    .catch(e => { console.error(e); loading = null; const l = el.querySelector('.sp-load'); if (l) l.textContent = t('st_fail'); });
}

function build() {
  el.innerHTML = `<canvas class="sp-cv"></canvas>
    <div class="sp-views">${VIEWS.map(v => `<button data-sv="${v}">${esc(t('sv_' + v))}</button>`).join('')}</div>
    <div class="sp-tools"><button class="sp-round" data-sa="set" aria-label="${esc(t('st_set'))}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2.2"/><circle cx="10" cy="17" r="2.2"/></svg></button><button class="btn" data-sa="lib">${esc(t('st_add'))}</button></div>
    <div class="sp-hint" id="spHint"></div>
    <div class="sp-panel" id="spPanel"></div>`;
  cv = el.querySelector('.sp-cv');
  renderer = new T.WebGLRenderer({canvas: cv, antialias: true, alpha: false, powerPreference: 'high-performance'});
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  scene = new T.Scene();
  scene.background = new T.Color('#cfcabe');
  scene.fog = new T.Fog('#cfcabe', 900, 2200);
  camera = new T.PerspectiveCamera(45, 1, 5, 4000);
  controls = new OrbitControls(camera, cv);
  Object.assign(controls, {enableDamping: true, dampingFactor: .08, rotateSpeed: .7, panSpeed: .8, zoomSpeed: .9, minDistance: 40, maxDistance: 900, maxPolarAngle: Math.PI / 2 - .03, screenSpacePanning: true});
  controls.addEventListener('start', () => { zoomTo = null; tween = null; });

  const hemi = new T.HemisphereLight('#fbfaf6', '#a8957d', 1.35); scene.add(hemi);
  const sun = new T.DirectionalLight('#fffaf0', 1.45); sun.position.set(120, 380, 300); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, {left: -260, right: 260, top: 260, bottom: -260, near: 50, far: 900}); sun.shadow.bias = -0.0006; sun.shadow.normalBias = .6; sun.shadow.radius = 4;
  scene.add(sun);
  const floor = new T.Mesh(new T.PlaneGeometry(3000, 3000), new T.MeshStandardMaterial({map: tileTex(), roughness: .6}));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  envG = new T.Group(); objG = new T.Group(); personG = new T.Group(); scene.add(envG, objG, personG);

  // capture phase so object drags win over orbiting, and wheel zoom is ours (smooth)
  el.addEventListener('pointerdown', onDown, true);
  addEventListener('pointermove', onMove, {passive: false});
  addEventListener('pointerup', onUp); addEventListener('pointercancel', onUp);
  el.addEventListener('wheel', onWheel, {capture: true, passive: false});
  el.addEventListener('click', onClick);
  el.addEventListener('input', onInput);
  el.addEventListener('change', onChange);
  new ResizeObserver(resize).observe(el);
  ready = true;
  sync(true);
  resize();
  go('front', true);
  if (visible) loop();
}

/* ---------- scene pieces ---------- */
function tileTex(band) {
  // 1 canvas = 100 x 100 cm; hall floor: beige 12.5 x 25 cm tiles, brown band of 25 x 12.5 cm tiles along the wall
  const c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d'), u = 512 / 100;
  x.fillStyle = band ? '#7d6450' : '#8e7a62'; x.fillRect(0, 0, 512, 512);
  const tones = band ? ['#a98564', '#a07c5b', '#b18d6b', '#9c7958'] : ['#e4cfa5', '#dcc59a', '#e8d6b0', '#d9c196', '#e1caa0'];
  const tw = (band ? 25 : 12.5) * u, th = (band ? 12.5 : 25) * u;
  for (let r = 0; r * th < 512; r++) for (let k = 0; k * tw < 512; k++) { x.fillStyle = tones[(r * 7 + k * 3) % tones.length]; x.fillRect(k * tw + 1.6, r * th + 1.6, tw - 3.2, th - 3.2); }
  const tx = new T.CanvasTexture(c); tx.wrapS = tx.wrapT = T.RepeatWrapping; tx.colorSpace = T.SRGBColorSpace; tx.anisotropy = 8;
  if (!band) tx.repeat.set(30, 30); return tx;
}
const mat = (c, o = {}) => new T.MeshStandardMaterial({color: c, roughness: .7, ...o});
function box(w, h, d, m, x, y, z) { const b = new T.Mesh(new T.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; envG.add(b); return b; }
function cyl(r, h, m, x, y, z) { const b = new T.Mesh(new T.CylinderGeometry(r, r, h, 16), m); b.position.set(x, y, z); b.castShadow = true; envG.add(b); return b; }

let hallTex = null;
function hall() {
  // the real hall wall from Lucas's photo, behind the board, with mirrored copies on the sides
  const z = boardZ() - 70;
  if (!hallTex) { hallTex = new T.TextureLoader().load('img/hall.jpg'); hallTex.colorSpace = T.SRGBColorSpace; hallTex.wrapS = T.MirroredRepeatWrapping; hallTex.repeat.set(3, 1); hallTex.offset.set(-1, 0); hallTex.anisotropy = 8; }
  const wall = new T.Mesh(new T.PlaneGeometry(WALL_W * 3, WALL_H), new T.MeshBasicMaterial({map: hallTex, toneMapped: false}));
  wall.position.set(0, WALL_H / 2, z); envG.add(wall);
  const upper = new T.Mesh(new T.PlaneGeometry(WALL_W * 3, 260), new T.MeshBasicMaterial({color: '#bfc3b8', toneMapped: false}));
  upper.position.set(0, WALL_H + 130, z); envG.add(upper);
  const bt = tileTex(true); bt.repeat.set(WALL_W * 3 / 100, .6);
  const band = new T.Mesh(new T.PlaneGeometry(WALL_W * 3, 60), new T.MeshStandardMaterial({map: bt, roughness: .6}));
  band.rotation.x = -Math.PI / 2; band.position.set(0, .05, z + 30); band.receiveShadow = true; envG.add(band);
}
function buildEnv() {
  envG.children.forEach(o => { o.geometry && o.geometry.dispose(); }); envG.clear(); personG.clear();
  hall();
  const {tw, td, th, bw, bh, bz} = cfg, red = mat('#8f2232', {metalness: .3, roughness: .45}), wood = mat('#e2d2b8', {roughness: .55});
  box(tw, 3.5, td, wood, 0, th - 1.75, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(1.8, th - 3.5, red, sx * (tw / 2 - 5), (th - 3.5) / 2, sz * (td / 2 - 5));
  box(tw - 10, 3, 2, red, 0, th - 8, td / 2 - 5); box(tw - 10, 3, 2, red, 0, th - 8, -td / 2 + 5);
  if (cfg.clothOn) {
    const cm = mat(CLOTHS[cfg.cloth] || CLOTHS.grey, {roughness: .95, side: T.DoubleSide}), drop = Math.min(th - 8, 55);
    box(tw + 2, .6, td + 2, cm, 0, th + .3, 0);
    box(tw + 2, drop, .4, cm, 0, th - drop / 2, td / 2 + 1.2);
    box(.4, drop, td + 2, cm, tw / 2 + 1.2, th - drop / 2, 0); box(.4, drop, td + 2, cm, -tw / 2 - 1.2, th - drop / 2, 0);
  }
  if (cfg.boardOn) {
    const z = boardZ(), H = bz + bh + 4;
    box(bw, bh, 2, mat('#c8c3ba', {roughness: .95}), 0, bz + bh / 2, z);
    for (const s of [-1, 1]) { cyl(2.2, H, red, s * (bw / 2 + 3), H / 2, z); box(6, 3, 55, red, s * (bw / 2 + 3), 1.5, z); }
    cyl(2.2, bw + 6, red, 0, bz + bh + 2, z).rotation.z = Math.PI / 2;
    cyl(2.2, bw + 6, red, 0, bz - 2, z).rotation.z = Math.PI / 2;
  }
  if (cfg.person) {
    const pm = mat('#9bbd6e', {transparent: true, opacity: .4, roughness: .9, depthWrite: false});
    const px = -tw / 4, pz = cfg.boardOn ? boardZ() + cfg.gap / 2 + 2 : -td / 2 - 30;
    const body = new T.Mesh(new T.CapsuleGeometry(17, 100, 6, 16), pm); body.position.set(px, 17 + 50 + 10, pz); body.scale.z = .6;
    const head = new T.Mesh(new T.SphereGeometry(11, 20, 16), pm); head.position.set(px, 165 - 11, pz);
    body.castShadow = head.castShadow = true; personG.add(body, head);
  }
  const hq = Math.min(screen.width, screen.height) >= 700;
  renderer.shadowMap.enabled = hq;
  scene.traverse(o => { if (o.material) o.material.needsUpdate = true; });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, hq ? 2 : 1.25));
}

/* ---------- textures: trim the white margins of product photos ---------- */
function texFor(src) {
  if (!src) return Promise.resolve(null);
  if (texCache.has(src)) return texCache.get(src);
  const p = new Promise(ok => {
    const im = new Image(); im.crossOrigin = 'anonymous';
    im.onload = () => {
      if (src.includes('/cut/')) { const tex = new T.Texture(im); tex.needsUpdate = true; tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = renderer.capabilities.getMaxAnisotropy(); return ok({tex, aspect: im.naturalHeight / im.naturalWidth}); }
      const W = im.naturalWidth, H = im.naturalHeight, c = document.createElement('canvas'); c.width = W; c.height = H;
      const x = c.getContext('2d', {willReadFrequently: true}); x.drawImage(im, 0, 0);
      let l = W, r = 0, tp = H, b = 0;
      try { const d = x.getImageData(0, 0, W, H).data;
        for (let y = 0; y < H; y += 2) for (let k = 0; k < W; k += 2) { const i = (y * W + k) * 4; if (d[i] < 238 || d[i + 1] < 238 || d[i + 2] < 238) { if (k < l) l = k; if (k > r) r = k; if (y < tp) tp = y; if (y > b) b = y; } }
      } catch { l = 0; r = W; tp = 0; b = H; }
      if (r <= l || b <= tp) { l = 0; r = W; tp = 0; b = H; }
      const cw = r - l + 2, ch = b - tp + 2, o = document.createElement('canvas'); o.width = cw; o.height = ch;
      o.getContext('2d').drawImage(c, l, tp, cw, ch, 0, 0, cw, ch);
      const tex = new T.CanvasTexture(o); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      ok({tex, aspect: ch / cw});
    };
    im.onerror = () => ok(null); im.src = src;
  });
  texCache.set(src, p); return p;
}

/* ---------- objects ---------- */
function keyOf(o) { return [o.surf, shapeOf(o), o.w, o.h, srcOf(o), cfgKey].join('|'); }
function place(mesh, o) {
  const s = o.surf === 'board' ? 'board' : 'table';
  if (s === 'board') { mesh.position.set(o.x || 0, cfg.bz + (o.y || 0), boardZ() + 1.2 + ((o.at || 0) % 997) / 997 * .6); mesh.rotation.set(0, 0, -(o.rot || 0) * Math.PI / 180); }
  else { const lift = shapeOf(o) === 'flat' ? .2 : (o.h || 10) / 2; mesh.position.set(o.x || 0, top() + lift, o.y || 0); mesh.rotation.set(0, -(o.rot || 0) * Math.PI / 180, 0); }
}
async function makeMesh(id, o) {
  const w = o.w || 10, h = o.h || 10, shape = shapeOf(o);
  if (shape === 'real') {
    const m = new T.MeshStandardMaterial({color: '#ffffff', roughness: .7, alphaTest: .45, side: T.DoubleSide});
    const mesh = new T.Mesh(new T.PlaneGeometry(w, h), m); mesh.castShadow = true; mesh.userData = {id, bill: true};
    mesh.customDepthMaterial = new T.MeshDepthMaterial({depthPacking: T.RGBADepthPacking, alphaTest: .45});
    place(mesh, o);
    const r = await texFor(srcOf(o));
    if (r) { m.map = r.tex; m.needsUpdate = true; mesh.customDepthMaterial.map = r.tex; mesh.customDepthMaterial.needsUpdate = true; }
    return mesh;
  }
  const plain = mat('#f6f1e8', {roughness: .8});
  const ph = new T.MeshStandardMaterial({color: '#ffffff', roughness: .6});
  let geo, mats;
  if (shape === 'board') { geo = new T.BoxGeometry(w, h, .4); mats = [plain, plain, plain, plain, ph, plain]; }
  else if (shape === 'flat') { geo = new T.BoxGeometry(w, .4, h); mats = [plain, plain, ph, plain, plain, plain]; }
  else { geo = new T.BoxGeometry(w, h, .6); mats = [plain, plain, plain, plain, ph, ph]; }
  const mesh = new T.Mesh(geo, mats); mesh.castShadow = true; mesh.receiveShadow = true; mesh.userData.id = id;
  place(mesh, o);
  const r = await texFor(srcOf(o));
  if (r) { ph.map = r.tex; ph.needsUpdate = true; const side = new T.MeshStandardMaterial({color: avg(r.tex), roughness: .8}); mesh.material = mesh.material.map(m => m === plain ? side : m); }
  return mesh;
}
function avg(tex) { try { const c = document.createElement('canvas'); c.width = c.height = 1; const x = c.getContext('2d'); x.drawImage(tex.image, 0, 0, 1, 1); const d = x.getImageData(0, 0, 1, 1).data; return new T.Color(`rgb(${d[0]},${d[1]},${d[2]})`).lerp(new T.Color('#f6f1e8'), .45); } catch { return new T.Color('#f6f1e8'); } }
function outline(mesh, on) {
  const old = mesh.getObjectByName('sel'); if (old) { mesh.remove(old); old.geometry.dispose(); }
  if (on) { const l = new T.LineSegments(new T.EdgesGeometry(mesh.geometry), new T.LineBasicMaterial({color: '#e0679f'})); l.name = 'sel'; l.scale.setScalar(1.03); mesh.add(l); }
}
function dropMesh(id) { const m = meshes.get(id); if (!m) return; objG.remove(m.mesh); m.mesh.geometry.dispose(); meshes.delete(id); }

function sync(force) {
  if (!ready) return;
  const S = A().S, nc = {...DEF, ...((S.stand && S.stand.cfg) || {})}, nk = JSON.stringify(nc);
  if (nk !== cfgKey || force) { cfg = nc; cfgKey = nk; buildEnv(); }
  const O = objs();
  for (const id of [...meshes.keys()]) if (!O[id]) { dropMesh(id); if (sel === id) select(null); }
  for (const [id, o] of Object.entries(O)) {
    if (drag && drag.id === id) continue;
    const k = keyOf(o), m = meshes.get(id);
    if (m && m.key === k) { if (m.mesh) place(m.mesh, o); continue; }
    const entry = {key: k, mesh: null}; meshes.set(id, entry);
    makeMesh(id, o).then(mesh => { if (meshes.get(id) !== entry) { mesh.geometry.dispose(); return; } if (entry.mesh) objG.remove(entry.mesh); entry.mesh = mesh; objG.add(mesh); if (sel === id) outline(mesh, true); });
    // keep the old mesh visible until the new one is ready
    if (m && m.mesh) { const old = m.mesh; setTimeout(() => { objG.remove(old); old.geometry.dispose(); }, 400); entry.mesh = null; }
  }
  if (panel === 'sel' && sel && !busy()) drawSel();
  if (panel === 'set' && !busy()) drawSet();
  hint();
}
const busy = () => { const a = document.activeElement; return a && el.contains(a) && a.matches('input'); };
function hint() { const n = Object.keys(objs()).length, h = el.querySelector('#spHint'); if (h) h.textContent = n ? t('st_count', {n}) : t('st_hint'); }

/* ---------- camera ---------- */
function preset(v) {
  const {tw, td, th} = cfg, bz = boardZ();
  if (v === 'front') return [[0, 158, td / 2 + 210], [0, th + 25, bz / 2]];
  if (v === 'team') return [[0, 172, cfg.boardOn ? bz + 14 : -td / 2 - 45], [0, th, td / 4]];
  if (v === 'top') return [[0, Math.max(tw, td + cfg.gap) * 1.9 + th, .1], [0, th, bz / 3]];
  if (v === 'side') return [[tw / 2 + 230, 150, 20], [0, th + 25, bz / 2]];
  return [[tw * .95, 205, td / 2 + 230], [0, th + 20, bz / 3]];
}
function go(v, instant) {
  view = v; el.querySelectorAll('[data-sv]').forEach(b => b.classList.toggle('on', b.dataset.sv === v));
  const [p, q] = preset(v), P = new T.Vector3(...p), Q = new T.Vector3(...q);
  // portrait screens need more distance to fit the table width (not for the team view, which is a fixed spot)
  if (camera.aspect < 1 && v !== 'team') P.sub(Q).multiplyScalar(Math.min(1.6, 1 / Math.pow(camera.aspect, .8))).add(Q);
  zoomTo = null;
  if (instant) { camera.position.copy(P); controls.target.copy(Q); controls.update(); return; }
  tween = {a: camera.position.clone(), b: P, ta: controls.target.clone(), tb: Q, t0: performance.now(), dur: 850};
}
const ease = x => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
function onWheel(e) {
  if (e.target !== cv) return;
  e.preventDefault(); e.stopPropagation();
  tween = null;
  const d = camera.position.distanceTo(controls.target), base = zoomTo ?? d;
  zoomTo = clamp(base * Math.exp(e.deltaY * (e.ctrlKey ? .01 : .0016)), controls.minDistance, controls.maxDistance);
}
function loop() {
  cancelAnimationFrame(raf);
  const f = now => {
    if (!visible) return;
    raf = requestAnimationFrame(f);
    if (tween) { const k = clamp((now - tween.t0) / tween.dur, 0, 1), e = ease(k); camera.position.lerpVectors(tween.a, tween.b, e); controls.target.lerpVectors(tween.ta, tween.tb, e); if (k >= 1) tween = null; }
    if (zoomTo != null) { const off = camera.position.clone().sub(controls.target), d = off.length(), nd = d + (zoomTo - d) * .16; off.setLength(nd); camera.position.copy(controls.target).add(off); if (Math.abs(nd - zoomTo) < .3) zoomTo = null; }
    controls.update();
    for (const m of objG.children) if (m.userData.bill) m.rotation.set(0, Math.atan2(camera.position.x - m.position.x, camera.position.z - m.position.z), 0);
    renderer.render(scene, camera);
  };
  raf = requestAnimationFrame(f);
}
function resize() { if (!renderer) return; const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return; renderer.setSize(w, h, false); camera.aspect = w / h; frame(); }
// with a side panel open, shift the picture left so the stand stays visible
function frame() { const w = el.clientWidth, h = el.clientHeight, off = panel && w > 900 ? Math.min(210, w * .18) : 0; if (off) camera.setViewOffset(w, h, off, 0, w, h); else camera.clearViewOffset(); camera.updateProjectionMatrix(); }

/* ---------- picking + dragging ---------- */
let _ray; const ray = () => _ray || (_ray = new T.Raycaster());
function ndc(e) { const b = cv.getBoundingClientRect(); return new T.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1); }
function hit(e) { const r = ray(); r.setFromCamera(ndc(e), camera); const h = r.intersectObjects(objG.children, false)[0]; return h ? h.object : null; }
function planeHit(e, o) {
  const r = ray(); r.setFromCamera(ndc(e), camera);
  const pl = o.surf === 'board' ? new T.Plane(new T.Vector3(0, 0, 1), -boardZ()) : new T.Plane(new T.Vector3(0, 1, 0), -top());
  const p = new T.Vector3(); return r.ray.intersectPlane(pl, p) ? p : null;
}
function onDown(e) {
  if (e.target !== cv) return;
  down = {x: e.clientX, y: e.clientY, id: e.pointerId};
  if (drag) return;
  const m = hit(e); if (!m) return;
  const id = m.userData.id, o = objs()[id]; if (!o) return;
  const p = planeHit(e, o); if (!p) return;
  e.stopPropagation();
  select(id);
  const bx = o.surf === 'board' ? p.y - cfg.bz : p.z;
  drag = {id, pid: e.pointerId, mesh: m, o: {...o}, dx: (o.x || 0) - p.x, dy: (o.y || 0) - bx, moved: false};
  cv.style.cursor = 'grabbing';
}
function onMove(e) {
  if (!drag || e.pointerId !== drag.pid) return;
  e.preventDefault();
  const o = drag.o, p = planeHit(e, o); if (!p) return;
  if (o.surf === 'board') { o.x = round(clamp(p.x + drag.dx, -cfg.bw / 2, cfg.bw / 2)); o.y = round(clamp(p.y - cfg.bz + drag.dy, 0, cfg.bh)); }
  else { o.x = round(clamp(p.x + drag.dx, -cfg.tw / 2, cfg.tw / 2)); o.y = round(clamp(p.z + drag.dy, -cfg.td / 2, cfg.td / 2)); }
  drag.moved = true; place(drag.mesh, o);
}
function onUp(e) {
  if (drag && e.pointerId === drag.pid) { const d = drag; drag = null; cv.style.cursor = ''; if (d.moved) save(d.id, {x: d.o.x, y: d.o.y}); return; }
  if (down && e.pointerId === down.id && e.target === cv && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6 && !hit(e)) { select(null); }
  down = null;
}

/* ---------- panels ---------- */
function select(id) {
  if (sel && meshes.get(sel) && meshes.get(sel).mesh) outline(meshes.get(sel).mesh, false);
  sel = id; delArm = false;
  if (id && meshes.get(id) && meshes.get(id).mesh) outline(meshes.get(id).mesh, true);
  if (id) { panel = 'sel'; drawSel(); } else if (panel === 'sel') closePanel();
}
function closePanel() { panel = null; const p = el.querySelector('#spPanel'); p.classList.remove('open'); frame(); }
function openPanel(html, kind) { const was = panel; panel = kind; if (!was) frame(); const p = el.querySelector('#spPanel'); p.innerHTML = `<button class="sp-x" data-sa="close" aria-label="Close">×</button>${html}`; p.classList.add('open'); }
const slider = (k, label, v, min, max, step = .5) => `<label class="sp-row"><span>${esc(label)}</span><input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${v}"><input type="number" inputmode="decimal" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${v}"><i>cm</i></label>`;
function drawSel() {
  const o = objs()[sel]; if (!o) return closePanel();
  const board = o.surf === 'board', shape = shapeOf(o), shapes = (o.item && !o.img && CUT[(A().S.items[o.item] || {}).img] ? ['real'] : []).concat(['card', 'flat']);
  openPanel(`<div class="sp-head"><img src="${esc(srcOf(o))}" alt=""><div><b>${esc(nameOf(o))}</b><small>${esc(t(board ? 'st_onBoard' : 'st_onTable'))} · <span id="spDim">${o.w} × ${o.h}</span> cm</small></div></div>
    ${board ? '' : `<div class="sp-seg">${shapes.map(s => `<button data-sa="shape" data-v="${s}" class="${shape === s ? 'on' : ''}">${esc(t('sh_' + s))}</button>`).join('')}</div>`}
    ${slider('w', t('st_w'), o.w, 1, board ? cfg.bw : cfg.tw)}
    ${slider('h', t(shape === 'flat' ? 'st_len' : 'st_h'), o.h, 1, board ? cfg.bh : shape === 'flat' ? cfg.td : 150)}
    ${shape === 'real' ? '' : `<div class="sp-rot"><span>${esc(t('st_rot'))}</span><button data-sa="rot" data-v="-15">⟲</button><b>${o.rot || 0}°</b><button data-sa="rot" data-v="15">⟳</button></div>`}
    <div class="sp-acts"><button class="btn ghost" data-sa="surf">${esc(t(board ? 'st_toTable' : 'st_toBoard'))}</button><button class="btn ${delArm ? 'pink' : 'ghost'}" data-sa="del">${esc(t(delArm ? 'st_delSure' : 'st_del'))}</button></div>`, 'sel');
}
function drawLib() {
  const items = Object.entries(A().S.items).map(([id, v]) => ({id, ...v})).sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  openPanel(`<h3>${esc(t('st_libT'))}</h3><div class="sp-lib">
    <label class="sp-tile sp-up"><input type="file" accept="image/*" id="spFile" hidden><span>📷</span><b>${esc(t('st_photo'))}</b><small>${esc(t('st_photoSub'))}</small></label>
    ${items.map(it => `<button class="sp-tile" data-sa="add" data-v="${esc(it.id)}"><img src="${esc(A().imgSrc(it))}" alt="" loading="lazy"><b>${esc(A().tr(it, 'name'))}</b></button>`).join('')}</div>`, 'lib');
}
function drawSet() {
  const c = cfg, sw = (k, on, lab) => `<button class="sp-sw ${on ? 'on' : ''}" data-sa="tog" data-v="${k}"><i></i>${esc(lab)}</button>`;
  openPanel(`<h3>${esc(t('st_set'))}</h3>
    <p class="sp-sub">${esc(t('st_table'))}</p>${slider('tw', t('st_w'), c.tw, 60, 400, 1)}${slider('td', t('st_d'), c.td, 40, 160, 1)}${slider('th', t('st_h'), c.th, 50, 110, 1)}
    ${sw('clothOn', c.clothOn, t('st_cloth'))}
    ${c.clothOn ? `<div class="sp-dots">${Object.entries(CLOTHS).map(([k, v]) => `<button data-sa="cloth" data-v="${k}" class="${c.cloth === k ? 'on' : ''}" style="background:${v}" aria-label="${k}"></button>`).join('')}</div>` : ''}
    <p class="sp-sub">${esc(t('st_board'))}</p>${sw('boardOn', c.boardOn, t('st_board'))}
    ${c.boardOn ? slider('bw', t('st_w'), c.bw, 40, 300, 1) + slider('bh', t('st_h'), c.bh, 30, 200, 1) + slider('bz', t('st_raise'), c.bz, 0, 150, 1) : ''}
    <div class="sp-acts"><button class="btn ${clearArm ? 'pink' : 'ghost'}" data-sa="clear">${esc(t(clearArm ? 'st_clearSure' : 'st_clear'))}</button></div>`, 'set');
}

/* ---------- actions ---------- */
function addItem(itemId) {
  const it = A().S.items[itemId]; if (!it) return;
  const d = DIMS[it.img] || DIMS[itemId] || [15, 15, 10, 'card'], surf = d[4] || 'table', a = !String(it.img).startsWith('data:') && CUT[it.img];
  // cut-out photos keep the photo's proportions: the longer real side decides the size
  const real = a && surf === 'table', w = real ? (d[0] >= d[1] ? d[0] : round(d[1] / a)) : d[0], h = real ? (d[0] >= d[1] ? round(d[0] * a) : d[1]) : d[1];
  const n = Object.keys(objs()).length;
  const o = {item: itemId, src: A().imgSrc(it).startsWith('data:') ? '' : A().imgSrc(it), name: it.name, surf, shape: real ? 'real' : d[3] === 'box' ? 'card' : d[3], w, h, d: 1, rot: 0,
    x: surf === 'board' ? ((n % 5) - 2) * 20 : ((n % 7) - 3) * 12, y: surf === 'board' ? cfg.bh / 2 : -cfg.td / 4 + (n % 3) * 12, lock: true, at: Date.now(), by: A().me};
  const id = A().DB.push('stand/obj', o); afterAdd(id);
}
function afterAdd(id) { closePanel(); A().toast(t('st_added')); setTimeout(() => { if (objs()[id]) select(id); }, 350); }
async function addPhoto(file) {
  try {
    const url = await shrink(file, 900), r = await texFor(url), aspect = r ? r.aspect : 1, w = 30;
    const id = A().DB.push('stand/obj', {img: url, name: t('st_photo'), surf: 'board', shape: 'card', w, h: round(w * aspect), d: 1, rot: 0, x: 0, y: cfg.bh / 2, lock: true, at: Date.now(), by: A().me});
    afterAdd(id);
  } catch (e) { console.error(e); A().toast(t('t_photo')); }
}
function shrink(file, max) { return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => { const im = new Image(); im.onload = () => { const k = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); ok(c.toDataURL('image/jpeg', .8)); }; im.onerror = no; im.src = r.result; }; r.onerror = no; r.readAsDataURL(file); }); }

function liveSel(k, v, commit) {
  const O = objs(), o = O[sel]; if (!o) return;
  const n = {...o};
  if (k === 'rot') n.rot = Math.round(v);
  else {
    const old = o[k] || 1; n[k] = round(v);
    if (old > 0) { const f = n[k] / old; for (const q of ['w', 'h', 'd']) if (q !== k && o[q]) n[q] = round(o[q] * f); }
  }
  const m = meshes.get(sel);
  if (!commit && m && m.mesh) {
    { const sh = shapeOf(o);
      m.mesh.scale.set(n.w / o.w, sh === 'flat' ? 1 : n.h / o.h, sh === 'flat' ? n.h / o.h : 1); place(m.mesh, n); }
    el.querySelectorAll('#spPanel [data-k]').forEach(i => { if (i.type !== 'checkbox' && n[i.dataset.k] != null && i !== document.activeElement) i.value = n[i.dataset.k]; });
  }
  const dim = el.querySelector('#spDim'); if (dim) dim.textContent = `${n.w} × ${n.h}`;
  if (commit) save(sel, {w: n.w, h: n.h, d: n.d, rot: n.rot});
}
function setCfg(k, v) { A().DB.update('stand/cfg', {[k]: v}); }

function onClick(e) {
  const v = e.target.closest('[data-sv]'); if (v) { go(v.dataset.sv); return; }
  const b = e.target.closest('[data-sa]'); if (!b) return;
  const a = b.dataset.sa, val = b.dataset.v, o = objs()[sel];
  if (a !== 'del') delArm = false; if (a !== 'clear') clearArm = false;
  switch (a) {
    case 'close': closePanel(); if (sel) select(null); break;
    case 'lib': if (sel) select(null); drawLib(); break;
    case 'set': if (sel) select(null); panel === 'set' ? closePanel() : drawSet(); break;
    case 'add': addItem(val); break;
    case 'shape': if (o) { const it = A().S.items[o.item] || {}, a = CUT[it.img]; save(sel, val === 'real' && a ? {shape: val, h: round(o.w * a)} : {shape: val}); } break;
    case 'rot': if (o) save(sel, {rot: ((((o.rot || 0) + Number(val)) + 540) % 360) - 180}); break;
    case 'dup': if (o) { const id = A().DB.push('stand/obj', {...o, x: (o.x || 0) + 6, y: (o.y || 0) + (o.surf === 'board' ? -6 : 6), at: Date.now(), by: A().me}); setTimeout(() => select(id), 300); } break;
    case 'surf': if (o) { const toB = o.surf !== 'board'; save(sel, toB ? {surf: 'board', x: 0, y: cfg.bh / 2, rot: 0} : {surf: 'table', x: 0, y: 0, rot: 0, shape: 'card'}); } break;
    case 'del': if (!o) break; if (delArm) { A().DB.remove('stand/obj/' + sel); select(null); A().toast(t('st_removed')); } else { delArm = true; drawSel(); setTimeout(() => { if (delArm && panel === 'sel') { delArm = false; drawSel(); } }, 3000); } break;
    case 'tog': setCfg(val, !cfg[val]); break;
    case 'cloth': setCfg('cloth', val); break;
    case 'clear': if (clearArm) { A().DB.remove('stand/obj'); clearArm = false; closePanel(); A().toast(t('st_cleared')); } else { clearArm = true; drawSet(); setTimeout(() => { if (clearArm && panel === 'set') { clearArm = false; drawSet(); } }, 3000); } break;
  }
}
function onInput(e) {
  const k = e.target.dataset.k; if (!k || e.target.type === 'checkbox') return;
  const v = parseFloat(String(e.target.value).replace(',', '.')); if (!isFinite(v)) return;
  if (panel === 'sel') liveSel(k, v, false);
  else if (panel === 'set') e.target.closest('.sp-row').querySelectorAll('input').forEach(i => { if (i !== e.target) i.value = v; });
}
function onChange(e) {
  if (e.target.id === 'spFile' && e.target.files[0]) { addPhoto(e.target.files[0]); return; }
  const k = e.target.dataset.k; if (!k) return;
  if (k === 'lock') { save(sel, {lock: e.target.checked}); return; }
  const v = parseFloat(String(e.target.value).replace(',', '.')); if (!isFinite(v)) return;
  const min = parseFloat(e.target.min), max = parseFloat(e.target.max), c = clamp(v, min, max);
  if (panel === 'sel') liveSel(k, c, true); else if (panel === 'set') setCfg(k, c);
  e.target.blur && e.target.type === 'number' && e.target.blur();
}

window.SipStand = {
  show() { visible = true; document.body.classList.add('stand-on'); mount(); if (ready) { resize(); sync(); loop(); } },
  hide() { visible = false; document.body.classList.remove('stand-on'); cancelAnimationFrame(raf); },
  sync() { if (ready) sync(); },
  relabel() { if (!ready) return; el.querySelectorAll('[data-sv]').forEach(b => b.textContent = t('sv_' + b.dataset.sv)); el.querySelector('[data-sa=lib]').textContent = t('st_add'); hint(); if (panel === 'sel') drawSel(); else if (panel === 'set') drawSet(); else if (panel === 'lib') drawLib(); },
  _debug: () => ({scene, camera, controls, meshes, cfg, go, select, get sel() { return sel; }})
};
})();
