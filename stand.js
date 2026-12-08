/* 3D stand designer: table + back board at real size (1 unit = 1 cm), shared through Firebase under stand/. */
(() => {
'use strict';
// real-ish sizes in cm: [width, height, depth, shape, surface]
const DIMS = {
  matcha:[9,13,4,'box'], protein:[12,16,12,'box'], tea:[12,16,7,'box'], milk:[7,20,7,'box'], sugar:[12,18,8,'box'],
  water:[25,40,18,'box'], ice:[30,8,20,'box'], papercups:[9,25,9,'box'], cups250:[8,8.5,8,'box'], cups500:[9.5,12.6,9.5,'box'],
  straws:[8,22,8,'box'], napkins:[17,8,17,'box'], scoop:[10,25,0,'flat'], spoons:[4,20,0,'flat'], jugs:[18,27.3,18,'box'],
  shaker:[9,18,9,'box'], whisk:[6,28,0,'flat'], scale:[15,3,20,'box'], mjug:[12,15,12,'box'], coolbox:[45,30,30,'box'],
  wero:[15,19.2,0,'flat'], cashbox:[18.5,15.8,8,'box'], float:[10,3,10,'box'], saleslist:[21,30,0,'flat'], poster:[42,59,0,'card','board'],
  deco:[7,70,7,'box'], cloth:[40,40,0,'flat'], sign:[30,42,0,'card','board'], tape:[10,5,10,'box'], gloves:[24,9,12,'box'],
  sanitiser:[7,20,7,'box'], cleaning:[10,28,8,'box'], hairties:[8,8,0,'flat'], binbags:[12,12,12,'box'], kitchenroll:[12,24,12,'box'],
  canister:[25,40,18,'box'], marker:[2,14,0,'flat'], ipad:[25,18,0,'card'], fridge:[48,50,45,'box'], table:[40,30,0,'card'], board:[40,30,0,'card']
};
// background-free product photos (img/cut/<id>.png): height / width
const CUT = {binbags:.855,canister:1.21,cashbox:.854,deco:15.515,cleaning:1.022,coolbox:1.019,cups250:1.041,cups500:1.324,gloves:.684,hairties:1.056,ice:1.484,ipad:1.129,jugs:1.515,marker:.687,matcha:1.407,milk:2.585,mjug:.989,napkins:1.095,papercups:2.695,protein:1.579,saleslist:1.445,sanitiser:2.331,shaker:1.9,spoons:.926,straws:1.184,sugar:1.429,tape:.918,tea:1.08,water:1.214};
// how each cut-out becomes a 3D model: 'round' = turned from its outline (cups, jars, tubs), otherwise 'solid' = outline pushed out to its real depth
const FORM = {cups250:'round', cups500:'round', papercups:'round', jugs:'round', protein:'round', deco:'round', shaker:'round', sanitiser:'round', mjug:'round', tape:'round', kitchenroll:'round', marker:'round'};
const GLASS = new Set(['jugs', 'cups250', 'cups500', 'mjug', 'shaker']);
const WALL_W = 400, WALL_H = 235; // hall photo (img/hall.jpg) at real size, measured from the 150 cm display case
const DEF = {tw:160, td:80, th:75, bw:150, bh:100, bz:80, gap:45, cloth:'xmas', clothOn:true, boardOn:true, boardPaper:true, person:false, hq:true};
const CLOTHS = {xmas:'url(img/xmas.jpg) center/60px', red:'#a3222d', green:'#2f5a3a', grey:'#a59d92', cream:'#efe4d0', matcha:'#a9c98a', pink:'#f0bccb', white:'#f7f5f0', brown:'#8a5a33'};
const VIEWS = ['free','front','team','top','side'];

const A = () => window.SIP;
const t = (k, v) => A().t(k, v), esc = s => A().esc(s);
let T, OrbitControls, C, loading = null; // C = cannon-es physics
let world = null, staticBodies = [], settle = 0, envMap = null;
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
// cut-out of the real product: a photo the team uploaded (cuts/<item>, background removed on the iPad) wins over the built-in one
function cutOf(o) {
  if (o.img || !o.item) return null; const c = (A().S.cuts || {})[o.item]; if (c && c.src) return {src: c.src, a: c.a, form: c.form};
  const it = A().S.items[o.item]; return it && CUT[it.img] ? {src: `img/cut/${it.img}.png`, a: CUT[it.img], form: FORM[it.img] || 'solid'} : null;
}
// 'round' / 'solid' = real 3D model made from the cut-out (old 'box' / 'real' objects become one too)
function shapeOf(o) { if (o.surf === 'board') return 'board'; const s = o.shape || 'card', c = cutOf(o); if (s === 'box' || s === 'real') return c ? c.form : 'card'; if (s === 'round' || s === 'solid') return c ? s : 'card'; return s; }
const is3d = o => { const s = shapeOf(o); return s === 'round' || s === 'solid'; };
function srcOf(o) { if (is3d(o)) return cutOf(o).src; const it = o.item && A().S.items[o.item]; return o.img || (it ? A().imgSrc(it) : o.src) || ''; }
// real depth: from the size table, scaled with the width the team set
function depthOf(o) { const it = o.item && A().S.items[o.item], d = it && DIMS[it.img]; return Math.max(.8, round(d && d[0] ? d[2] * (o.w / d[0]) : (o.w || 10) * .6)); }
function save(id, v) { A().DB.update('stand/obj/' + id, v); }

/* ---------- boot ---------- */
function mount() {
  if (el) return;
  el = document.getElementById('stage');
  el.innerHTML = `<div class="sp-load">${esc(t('st_loading'))}</div>`;
  loading = loading || Promise.all([import('three'), import('three/addons/controls/OrbitControls.js'), import('three/addons/environments/RoomEnvironment.js'), import('cannon-es')])
    .then(([three, oc, re, cannon]) => { T = three; OrbitControls = oc.OrbitControls; C = cannon; build(re.RoomEnvironment); })
    .catch(e => { console.error(e); loading = null; const l = el.querySelector('.sp-load'); if (l) l.textContent = t('st_fail'); });
}

function build(RoomEnvironment) {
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
  // soft studio reflections so plastic, glass and tin look like the real thing
  const pm = new T.PMREMGenerator(renderer); envMap = pm.fromScene(new RoomEnvironment(), .04).texture; scene.environment = envMap; scene.environmentIntensity = .45;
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
  world = new C.World({gravity: new C.Vec3(0, -981, 0), allowSleep: true}); // cm/s²
  world.broadphase = new C.SAPBroadphase(world); world.solver.iterations = 14;
  world.defaultContactMaterial.friction = .55; world.defaultContactMaterial.restitution = .08;
  const ground = new C.Body({mass: 0, shape: new C.Plane()}); ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0); world.addBody(ground);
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
let paperImg = null, paperOk = false;
// the team's real wrapping paper (unrolled from Lucas's photo); one tile = 50 x 70 cm
function paperTex(w, h) {
  // rebuild the scene once the paper photo has loaded (a texture made before that stays black)
  if (!paperImg) { paperImg = new T.TextureLoader().load('img/xmas.jpg', () => { paperOk = true; if (ready) buildEnv(); }); paperImg.colorSpace = T.SRGBColorSpace; paperImg.anisotropy = 8; }
  if (!paperOk) return null;
  const t = paperImg.clone(); t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(w / 50, h / 70); t.needsUpdate = true; return t;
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
    const cm = cfg.cloth === 'xmas' ? new T.MeshStandardMaterial({map: paperTex(tw + 2, td + 2), color: paperOk ? '#ffffff' : '#a3222d', roughness: .55, side: T.DoubleSide}) : mat(CLOTHS[cfg.cloth] || CLOTHS.grey, {roughness: .95, side: T.DoubleSide}), drop = Math.min(th - 8, 55);
    box(tw + 2, .6, td + 2, cm, 0, th + .3, 0);
    box(tw + 2, drop, .4, cm, 0, th - drop / 2, td / 2 + 1.2);
    box(.4, drop, td + 2, cm, tw / 2 + 1.2, th - drop / 2, 0); box(.4, drop, td + 2, cm, -tw / 2 - 1.2, th - drop / 2, 0);
  }
  if (cfg.boardOn) {
    const z = boardZ(), H = bz + bh + 4;
    const face = cfg.boardPaper ? new T.MeshStandardMaterial({map: paperTex(bw, bh), color: paperOk ? '#ffffff' : '#a3222d', roughness: .55}) : mat('#c8c3ba', {roughness: .95}), grey = mat('#c8c3ba', {roughness: .95});
    box(bw, bh, 2, [grey, grey, grey, grey, face, grey], 0, bz + bh / 2, z);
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
  // physics: the table top and the board are solid, everything else falls to the floor
  if (world) {
    staticBodies.forEach(b => world.removeBody(b)); staticBodies = [];
    const add = (hx, hy, hz, x, y, z) => { const b = new C.Body({mass: 0, shape: new C.Box(new C.Vec3(hx, hy, hz))}); b.position.set(x, y, z); world.addBody(b); staticBodies.push(b); };
    add(tw / 2 + (cfg.clothOn ? 1 : 0), 2, td / 2 + (cfg.clothOn ? 1 : 0), 0, top() - 2, 0);
    if (cfg.boardOn) add(bw / 2, bh / 2, 1, 0, bz + bh / 2, boardZ());
    world.bodies.forEach(b => b.mass && b.wakeUp());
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

/* ---------- 3D models from cut-out photos ---------- */
// reads the outline of a cut-out: for each of N rows, the left/right edge of the main part (handles and gaps are ignored)
const modelCache = new Map();
function modelFor(src) {
  if (modelCache.has(src)) return modelCache.get(src);
  const p = new Promise(ok => {
    const im = new Image(); im.crossOrigin = 'anonymous';
    im.onload = () => {
      const W = im.naturalWidth, H = im.naturalHeight, c = document.createElement('canvas'); c.width = W; c.height = H;
      const x = c.getContext('2d', {willReadFrequently: true}); x.drawImage(im, 0, 0);
      let d; try { d = x.getImageData(0, 0, W, H).data; } catch { return ok(null); }
      const N = 96, rows = [], A_ = (k, y) => d[(y * W + k) * 4 + 3] > 128;
      let rs = 0, gs = 0, bs = 0, n = 0;
      for (let y = 0; y < H; y += 3) for (let k = 0; k < W; k += 3) { const i = (y * W + k) * 4; if (d[i + 3] > 200) { rs += d[i]; gs += d[i + 1]; bs += d[i + 2]; n++; } }
      for (let j = 0; j < N; j++) {
        const y = Math.min(H - 1, Math.floor((j + .5) / N * H)); let best = null, l = -1;
        for (let k = 0; k <= W; k++) { const on = k < W && A_(k, y); if (on && l < 0) l = k; if (!on && l >= 0) { const r = k - 1; if (!best || r - l > best.r - best.l) best = {l, r}; l = -1; } }
        rows.push(best);
      }
      // fill gaps so the outline has no holes
      for (let j = 0; j < N; j++) if (!rows[j]) { const a = rows.slice(0, j).reverse().find(Boolean), b = rows.slice(j + 1).find(Boolean); rows[j] = a && b ? {l: (a.l + b.l) / 2, r: (a.r + b.r) / 2} : null; }
      // colour texture with the edges smeared outwards, so the sides of the model pick up the product's own edge colours
      const f = document.createElement('canvas'); f.width = W; f.height = H; const fx = f.getContext('2d');
      fx.fillStyle = n ? `rgb(${rs / n | 0},${gs / n | 0},${bs / n | 0})` : '#ddd'; fx.fillRect(0, 0, W, H);
      const sp = Math.max(2, Math.round(W / 120));
      for (const [ox, oy] of [[-2, 0], [2, 0], [0, -2], [0, 2], [-1, -1], [1, 1], [-1, 1], [1, -1], [-1, 0], [1, 0], [0, -1], [0, 1]]) fx.drawImage(im, ox * sp, oy * sp);
      fx.drawImage(im, 0, 0);
      const tex = new T.CanvasTexture(f); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      ok({W, H, N, rows, tex});
    };
    im.onerror = () => ok(null); im.src = src;
  });
  modelCache.set(src, p); return p;
}
const rad = (m, j, w) => { const r = m.rows[Math.max(0, Math.min(m.N - 1, j))]; return r ? (r.r - r.l + 1) / 2 * w / m.W : 0; };
// round things (cups, jars, tubs, rolls): turned from the outline, the photo wraps around the front and mirrors on the back
function roundGeo(m, w, h) {
  const pts = [new T.Vector2(0, -h / 2)];
  for (let j = m.N - 1; j >= 0; j--) pts.push(new T.Vector2(Math.max(.05, rad(m, j, w)), h / 2 - (j + .5) / m.N * h));
  pts.push(new T.Vector2(0, h / 2));
  const g = new T.LatheGeometry(pts, 72), P = g.attributes.position, U = g.attributes.uv;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i), j = clamp(Math.floor((h / 2 - y) / h * m.N), 0, m.N - 1), r = m.rows[j], rr = Math.hypot(x, z), sn = rr > 1e-4 ? x / rr : 0;
    U.setXY(i, r ? ((r.l + r.r) / 2 + sn * (r.r - r.l) / 2) / m.W : .5, clamp((y + h / 2) / h, .002, .998));
  }
  return g;
}
// everything else (boxes, bags, cartons, tins): the outline pushed out to the real depth with soft edges
function solidGeo(m, w, h, d) {
  const L = [], Rr = [];
  for (let j = 0; j < m.N; j++) { const r = m.rows[j]; if (!r) continue; const y = h / 2 - (j + .5) / m.N * h; L.push(new T.Vector2((r.l / m.W - .5) * w, y)); Rr.push(new T.Vector2(((r.r + 1) / m.W - .5) * w, y)); }
  const bev = Math.min(.5, d / 5, w / 12), uv = (v, i) => new T.Vector2(clamp(v[i * 3] / w + .5, .002, .998), clamp(v[i * 3 + 1] / h + .5, .002, .998));
  const gen = {generateTopUV: (g, v, a, b, c) => [uv(v, a), uv(v, b), uv(v, c)], generateSideWallUV: (g, v, a, b, c, e) => [uv(v, a), uv(v, b), uv(v, c), uv(v, e)]};
  const g = new T.ExtrudeGeometry(new T.Shape([...L, ...Rr.reverse()]), {depth: Math.max(.1, d - 2 * bev), bevelEnabled: bev > .05, bevelThickness: bev, bevelSize: bev * .5, bevelOffset: -bev * .5, bevelSegments: 2, curveSegments: 1, UVGenerator: gen});
  g.translate(0, 0, -(d - 2 * bev) / 2); g.computeVertexNormals(); return g;
}

/* ---------- objects ---------- */
function keyOf(o) { return [o.surf, shapeOf(o), o.w, o.h, is3d(o) ? depthOf(o) : '', srcOf(o).slice(0, 80), srcOf(o).length, cfgKey].join('|'); }
function restPose(o) { // where a 3D item sits: its saved physics pose, or standing upright on the table
  const p = new T.Vector3(o.x || 0, o.fy != null ? o.fy : top() + (o.h || 10) / 2, o.y || 0), q = new T.Quaternion();
  if (Array.isArray(o.q) && o.q.length === 4) q.set(...o.q); else q.setFromEuler(new T.Euler(0, -(o.rot || 0) * Math.PI / 180, 0));
  return {p, q};
}
function place(mesh, o) {
  const s = o.surf === 'board' ? 'board' : 'table';
  if (mesh.userData.body) { const {p, q} = restPose(o), b = mesh.userData.body; b.position.set(p.x, p.y, p.z); b.quaternion.set(q.x, q.y, q.z, q.w); b.velocity.setZero(); b.angularVelocity.setZero(); b.sleep(); mesh.position.copy(p); mesh.quaternion.copy(q); return; }
  if (s === 'board') { mesh.position.set(o.x || 0, cfg.bz + (o.y || 0), boardZ() + 1.2 + ((o.at || 0) % 997) / 997 * .6); mesh.rotation.set(0, 0, -(o.rot || 0) * Math.PI / 180); }
  else { const lift = shapeOf(o) === 'flat' ? .2 : (o.h || 10) / 2; mesh.position.set(o.x || 0, top() + lift, o.y || 0); mesh.rotation.set(0, -(o.rot || 0) * Math.PI / 180, 0); }
}
async function makeMesh(id, o) {
  const w = o.w || 10, h = o.h || 10, shape = shapeOf(o);
  if (shape === 'round' || shape === 'solid') {
    const md = await modelFor(srcOf(o));
    if (md) {
      const it = A().S.items[o.item] || {}, glass = GLASS.has(it.img) && !(A().S.cuts || {})[o.item], d = shape === 'round' ? w : depthOf(o);
      const geo = shape === 'round' ? roundGeo(md, w, h) : solidGeo(md, w, h, d);
      const m = new T.MeshPhysicalMaterial({map: md.tex, roughness: glass ? .12 : shape === 'round' ? .38 : .5, metalness: 0, clearcoat: glass ? 1 : .35, clearcoatRoughness: .25, transparent: glass, opacity: glass ? .88 : 1});
      const mesh = new T.Mesh(geo, m); mesh.castShadow = mesh.receiveShadow = true; mesh.userData.id = id;
      if (world && o.surf !== 'board') mesh.userData.body = bodyFor(md, shape, w, h, d);
      place(mesh, o); return mesh;
    }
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
// physics body matching the model: a cylinder (wider end where the photo is wider) or a box
function bodyFor(md, shape, w, h, d) {
  const sh = shape === 'round' ? new C.Cylinder(Math.max(.5, rad(md, 4, w)), Math.max(.5, rad(md, md.N - 5, w)), h, 18) : new C.Box(new C.Vec3(w / 2, h / 2, d / 2));
  const vol = shape === 'round' ? Math.PI * Math.pow(w / 2, 2) * h : w * h * d;
  const b = new C.Body({mass: clamp(vol * .0006, .05, 25), shape: sh, linearDamping: .08, angularDamping: .2, allowSleep: true, sleepSpeedLimit: 2, sleepTimeLimit: .5});
  world.addBody(b); return b;
}
function avg(tex) { try { const c = document.createElement('canvas'); c.width = c.height = 1; const x = c.getContext('2d'); x.drawImage(tex.image, 0, 0, 1, 1); const d = x.getImageData(0, 0, 1, 1).data; return new T.Color(`rgb(${d[0]},${d[1]},${d[2]})`).lerp(new T.Color('#f6f1e8'), .45); } catch { return new T.Color('#f6f1e8'); } }
function outline(mesh, on) {
  const old = mesh.getObjectByName('sel'); if (old) { mesh.remove(old); old.geometry.dispose(); }
  if (on) { const l = new T.LineSegments(new T.EdgesGeometry(mesh.geometry, 35), new T.LineBasicMaterial({color: '#e0679f'})); l.name = 'sel'; l.scale.setScalar(1.03); mesh.add(l); }
}
function disposeMesh(mesh) { if (!mesh) return; objG.remove(mesh); mesh.geometry.dispose(); if (mesh.userData.body && world) world.removeBody(mesh.userData.body); }
function dropMesh(id) { const m = meshes.get(id); if (!m) return; disposeMesh(m.mesh); meshes.delete(id); }

function sync(force) {
  if (!ready) return;
  const S = A().S, nc = {...DEF, ...((S.stand && S.stand.cfg) || {})}, nk = JSON.stringify(nc);
  if (nk !== cfgKey || force) { cfg = nc; cfgKey = nk; buildEnv(); }
  const O = objs();
  for (const id of [...meshes.keys()]) if (!O[id]) { dropMesh(id); if (sel === id) select(null); }
  for (const [id, o] of Object.entries(O)) {
    if (drag && drag.id === id) continue;
    const k = keyOf(o), m = meshes.get(id);
    if (m && m.key === k) { if (m.mesh && !(settle && m.mesh.userData.body)) place(m.mesh, o); continue; }
    const entry = {key: k, mesh: null}; meshes.set(id, entry);
    makeMesh(id, o).then(mesh => { if (meshes.get(id) !== entry) { disposeMesh(mesh); return; } if (entry.mesh) disposeMesh(entry.mesh); entry.mesh = mesh; objG.add(mesh); if (sel === id) outline(mesh, true); });
    // keep the old mesh visible until the new one is ready
    if (m && m.mesh) { const old = m.mesh; if (old.userData.body) { world.removeBody(old.userData.body); old.userData.body = null; } setTimeout(() => disposeMesh(old), 400); entry.mesh = null; }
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
    physics(now);
    renderer.render(scene, camera);
  };
  raf = requestAnimationFrame(f);
}
/* ---------- physics ---------- */
let lastT = 0;
function physics(now) {
  if (!world) return;
  const dt = Math.min(.05, lastT ? (now - lastT) / 1000 : 1 / 60); lastT = now;
  if (drag && drag.body) { // the held item follows the finger and shoves whatever is in the way
    const b = drag.body, k = 14; b.velocity.set((drag.tx - b.position.x) * k, (drag.ty - b.position.y) * k, (drag.tz - b.position.z) * k); b.angularVelocity.setZero();
  }
  world.step(1 / 60, dt, 4);
  for (const m of objG.children) { const b = m.userData.body; if (b && b.sleepState !== C.Body.SLEEPING) { m.position.copy(b.position); m.quaternion.copy(b.quaternion); } }
  // once everything has come to rest after a move, save where things ended up (only on the iPad that moved them)
  if (settle && !drag && (now > settle + 6000 || world.bodies.every(b => !b.mass || b.sleepState === C.Body.SLEEPING || b.type !== C.Body.DYNAMIC))) { settle = 0; saveRest(); }
}
function saveRest() {
  const O = objs();
  for (const [id, e] of meshes) {
    const b = e.mesh && e.mesh.userData.body, o = O[id]; if (!b || !o) continue;
    const {p, q} = restPose(o), moved = p.distanceTo(b.position) > .3 || Math.abs(Math.abs(q.dot(new T.Quaternion(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w))) - 1) > 1e-4;
    if (moved) save(id, {x: round(b.position.x), y: round(b.position.z), fy: round(b.position.y), q: [b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w].map(v => Math.round(v * 1e4) / 1e4)});
  }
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
  const bx = o.surf === 'board' ? p.y - cfg.bz : p.z, body = m.userData.body;
  drag = {id, pid: e.pointerId, mesh: m, o: {...o}, dx: (o.x || 0) - p.x, dy: (o.y || 0) - bx, moved: false, body};
  if (body) { // pick it up: stand it upright, lift it 4 cm, and let it push the others around
    const yaw = new C.Quaternion(); yaw.setFromEuler(0, -(o.rot || 0) * Math.PI / 180, 0);
    body.type = C.Body.KINEMATIC; body.wakeUp(); body.quaternion.copy(yaw); world.bodies.forEach(x => x.mass && x.wakeUp());
    drag.dx = body.position.x - p.x; drag.dy = body.position.z - p.z; drag.tx = body.position.x; drag.tz = body.position.z; drag.ty = body.position.y; drag.lift = top() + (o.h || 10) / 2 + 4;
  }
  cv.style.cursor = 'grabbing';
}
function onMove(e) {
  if (!drag || e.pointerId !== drag.pid) return;
  e.preventDefault();
  const o = drag.o, p = planeHit(e, o); if (!p) return;
  if (o.surf === 'board') { o.x = round(clamp(p.x + drag.dx, -cfg.bw / 2, cfg.bw / 2)); o.y = round(clamp(p.y - cfg.bz + drag.dy, 0, cfg.bh)); }
  else { o.x = round(clamp(p.x + drag.dx, -cfg.tw / 2, cfg.tw / 2)); o.y = round(clamp(p.z + drag.dy, -cfg.td / 2, cfg.td / 2)); }
  drag.moved = true;
  if (drag.body) { drag.tx = o.x; drag.tz = o.y; drag.ty = drag.lift; } else place(drag.mesh, o);
}
function onUp(e) {
  if (drag && e.pointerId === drag.pid) {
    const d = drag; drag = null; cv.style.cursor = '';
    if (d.body) { // let go: it drops and keeps a bit of the swing, then physics takes over
      const b = d.body; if (!d.moved) { b.type = C.Body.DYNAMIC; b.updateMassProperties(); place(d.mesh, objs()[d.id] || d.o); return; }
      const v = b.velocity, sp = Math.hypot(v.x, v.z), cap = 120; if (sp > cap) { v.x *= cap / sp; v.z *= cap / sp; }
      v.y = Math.min(v.y, 0); b.type = C.Body.DYNAMIC; b.updateMassProperties(); b.wakeUp(); settle = performance.now(); return;
    }
    if (d.moved) save(d.id, {x: d.o.x, y: d.o.y}); return;
  }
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
  const board = o.surf === 'board', shape = shapeOf(o), shapes = (cutOf(o) ? ['round', 'solid'] : []).concat(['card', 'flat']);
  openPanel(`<div class="sp-head"><img src="${esc(srcOf(o))}" alt=""><div><b>${esc(nameOf(o))}</b><small>${esc(t(board ? 'st_onBoard' : 'st_onTable'))} · <span id="spDim">${o.w} × ${o.h}</span> cm</small></div></div>
    ${board ? '' : `<div class="sp-seg">${shapes.map(s => `<button data-sa="shape" data-v="${s}" class="${shape === s ? 'on' : ''}">${esc(t('sh_' + s))}</button>`).join('')}</div>`}
    ${slider('w', t('st_w'), o.w, 1, board ? cfg.bw : cfg.tw)}
    ${slider('h', t(shape === 'flat' ? 'st_len' : 'st_h'), o.h, 1, board ? cfg.bh : shape === 'flat' ? cfg.td : 150)}
    ${`<div class="sp-rot"><span>${esc(t('st_rot'))}</span><button data-sa="rot" data-v="-15">⟲</button><b>${o.rot || 0}°</b><button data-sa="rot" data-v="15">⟳</button></div>`}${is3d(o) && o.q ? `<div class="sp-acts"><button class="btn ghost" data-sa="upright">${esc(t('st_upright'))}</button></div>` : ''}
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
    <p class="sp-sub">${esc(t('st_board'))}</p>${sw('boardOn', c.boardOn, t('st_board'))}${c.boardOn ? sw('boardPaper', c.boardPaper, t('st_paper')) : ''}
    ${c.boardOn ? slider('bw', t('st_w'), c.bw, 40, 300, 1) + slider('bh', t('st_h'), c.bh, 30, 200, 1) + slider('bz', t('st_raise'), c.bz, 0, 150, 1) : ''}
    <div class="sp-acts"><button class="btn ${clearArm ? 'pink' : 'ghost'}" data-sa="clear">${esc(t(clearArm ? 'st_clearSure' : 'st_clear'))}</button></div>`, 'set');
}

/* ---------- actions ---------- */
function addItem(itemId) {
  const it = A().S.items[itemId]; if (!it) return;
  const c = cutOf({item: itemId}), d = DIMS[it.img] || DIMS[itemId] || [15, 15, 10, c ? 'box' : 'card'], surf = d[4] || 'table', a = c && c.a;
  // cut-out photos keep the photo's proportions: the longer real side decides the size
  const real = a && surf === 'table', w = real ? (d[0] >= d[1] ? d[0] : round(d[1] / a)) : d[0], h = real ? (d[0] >= d[1] ? round(d[0] * a) : d[1]) : d[1];
  const n = Object.keys(objs()).length;
  const o = {item: itemId, src: A().imgSrc(it).startsWith('data:') ? '' : A().imgSrc(it), name: it.name, surf, shape: real ? c.form : d[3] === 'box' ? 'card' : d[3], w, h, d: 1, rot: 0,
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
      const f = n.w / o.w; m.mesh.scale.set(f, sh === 'flat' ? 1 : n.h / o.h, sh === 'flat' ? n.h / o.h : is3d(o) ? f : 1); if (!m.mesh.userData.body) place(m.mesh, n); }
    el.querySelectorAll('#spPanel [data-k]').forEach(i => { if (i.type !== 'checkbox' && n[i.dataset.k] != null && i !== document.activeElement) i.value = n[i.dataset.k]; });
  }
  const dim = el.querySelector('#spDim'); if (dim) dim.textContent = `${n.w} × ${n.h}`;
  if (commit) save(sel, is3d(o) ? {w: n.w, h: n.h, d: n.d, rot: n.rot, fy: null, q: null} : {w: n.w, h: n.h, d: n.d, rot: n.rot});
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
    case 'shape': if (o) { const c = cutOf(o); save(sel, (val === 'round' || val === 'solid') && c && c.a ? {shape: val, h: round(o.w * c.a), q: null, fy: null} : {shape: val, q: null, fy: null}); } break;
    case 'rot': if (o) save(sel, {rot: ((((o.rot || 0) + Number(val)) + 540) % 360) - 180, q: null, fy: null}); break;
    case 'upright': if (o) save(sel, {q: null, fy: null, x: clamp(o.x || 0, -cfg.tw / 2, cfg.tw / 2), y: clamp(o.y || 0, -cfg.td / 2, cfg.td / 2)}); break;
    case 'dup': if (o) { const id = A().DB.push('stand/obj', {...o, x: (o.x || 0) + 6, y: (o.y || 0) + (o.surf === 'board' ? -6 : 6), at: Date.now(), by: A().me}); setTimeout(() => select(id), 300); } break;
    case 'surf': if (o) { const toB = o.surf !== 'board'; save(sel, toB ? {surf: 'board', x: 0, y: cfg.bh / 2, rot: 0, q: null, fy: null} : {surf: 'table', x: 0, y: 0, rot: 0, shape: cutOf(o) ? 'real' : 'card', q: null, fy: null}); } break;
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

/* ---------- team photo -> cut-out -> 3D model ---------- */
// runs on the iPad that uploaded the photo: AI background removal (model downloads once, ~55 MB, then cached), then saved to cuts/<item>
const BGR = 'https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.7.0/+esm';
async function cutFromFile(file, itemId) {
  const S = A();
  try {
    S.toast(t('st_making3d'));
    const {removeBackground} = await import(BGR);
    const blob = await removeBackground(file, {model: 'isnet_quint8', output: {format: 'image/png'}});
    const url = URL.createObjectURL(blob), im = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
    const W = im.naturalWidth, H = im.naturalHeight, c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d', {willReadFrequently: true}); x.drawImage(im, 0, 0); URL.revokeObjectURL(url);
    const d = x.getImageData(0, 0, W, H).data; let l = W, r = -1, tp = H, b = -1;
    for (let y = 0; y < H; y += 2) for (let k = 0; k < W; k += 2) if (d[(y * W + k) * 4 + 3] > 128) { if (k < l) l = k; if (k > r) r = k; if (y < tp) tp = y; if (y > b) b = y; }
    if (r <= l || b <= tp) throw new Error('nothing found');
    const cw = r - l + 2, ch = b - tp + 2, k = Math.min(1, 420 / Math.max(cw, ch)), o = document.createElement('canvas');
    o.width = Math.round(cw * k); o.height = Math.round(ch * k); o.getContext('2d').drawImage(c, l, tp, cw, ch, 0, 0, o.width, o.height);
    const it = S.S.items[itemId] || {};
    let src = o.toDataURL('image/webp', .85); if (!src.startsWith('data:image/webp')) src = o.toDataURL('image/png'); // webp keeps it small where the iPad supports it
    S.DB.set('cuts/' + itemId, {src, a: Math.round(ch / cw * 1000) / 1000, form: FORM[it.img] || 'solid', at: Date.now(), by: S.me});
    // items already on the stand switch to the new model
    for (const [id, ob] of Object.entries(objs())) if (ob.item === itemId && ob.surf !== 'board') save(id, {shape: 'real', h: round((ob.w || 10) * ch / cw), q: null, fy: null});
    S.toast(t('st_ready3d'));
  } catch (e) { console.error(e); S.toast(t('st_fail3d')); }
}

window.SipStand = {
  cutFromFile,
  show() { visible = true; document.body.classList.add('stand-on'); mount(); if (ready) { resize(); sync(); loop(); } },
  hide() { visible = false; document.body.classList.remove('stand-on'); cancelAnimationFrame(raf); },
  sync() { if (ready) sync(); },
  relabel() { if (!ready) return; el.querySelectorAll('[data-sv]').forEach(b => b.textContent = t('sv_' + b.dataset.sv)); el.querySelector('[data-sa=lib]').textContent = t('st_add'); hint(); if (panel === 'sel') drawSel(); else if (panel === 'set') drawSet(); else if (panel === 'lib') drawLib(); },
  _debug: () => ({scene, camera, controls, meshes, cfg, go, select, get sel() { return sel; }})
};
})();
