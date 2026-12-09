/* Shared whiteboard: draw with a finger or Apple Pencil, add photos, everything syncs live under board/. */
(() => {
'use strict';
const W = 2400, H = 1600; // board size in board units
const COLORS = ['#3b2a1e', '#5e8c31', '#c0392b', '#e0679f', '#2f6fb3', '#e3a96b', '#ffffff'];
const SIZES = [3, 8, 18];
const A = () => window.SIP;
const t = k => A().t(k), esc = s => A().esc(s);
let el, cv, ctx, vw = 0, vh = 0, dpr = 1, visible = false, dirty = true, raf = 0, fitted = false;
let cam = {x: 0, y: 0, z: .5}, tool = 'pen', color = COLORS[0], size = 1, penSeen = false, clearArm = false;
let cur = null, ptrs = new Map(), pinch = null, act = null, sel = null;
const imgs = new Map();

const data = () => A().S.board || {};
const strokes = () => Object.entries(data().strokes || {}).sort((a, b) => a[1].at - b[1].at);
const pics = () => Object.entries(data().pics || {}).sort((a, b) => a[1].at - b[1].at);
const toWorld = (sx, sy) => ({x: sx / cam.z + cam.x, y: sy / cam.z + cam.y});
const pts = s => { const a = String(s.p || '').split(',').map(Number), o = []; for (let i = 0; i + 1 < a.length; i += 2) o.push([a[i], a[i + 1]]); return o; };

function mount() {
  if (el) return;
  el = document.getElementById('board');
  el.innerHTML = `<canvas class="wb-cv"></canvas>
    <div class="wb-bar">
      <div class="wb-tools">${[['pen', '<path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 6l3 3"/>'], ['eraser', '<path d="M8 20h12"/><path d="M4 15l9-9 6 6-7 7H8z"/>'], ['move', '<path d="M12 3v18M3 12h18"/><path d="M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>']]
        .map(([k, p]) => `<button data-wt="${k}" aria-label="${esc(t('wb_' + k))}" title="${esc(t('wb_' + k))}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg></button>`).join('')}
        <label class="wb-pic" title="${esc(t('wb_pic'))}" aria-label="${esc(t('wb_pic'))}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5-5-9 8"/></svg><input type="file" accept="image/*" id="wbFile" hidden></label></div>
      <div class="wb-cols">${COLORS.map(c => `<button data-wc="${c}" style="--c:${c}" aria-label="${c}"></button>`).join('')}</div>
      <div class="wb-sizes">${SIZES.map((s, i) => `<button data-ws="${i}" aria-label="${s}"><i style="width:${4 + i * 5}px;height:${4 + i * 5}px"></i></button>`).join('')}</div>
      <div class="wb-acts"><button data-wa="undo" title="${esc(t('wb_undo'))}" aria-label="${esc(t('wb_undo'))}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg></button><button data-wa="fit" title="${esc(t('wb_fit'))}" aria-label="${esc(t('wb_fit'))}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button><button data-wa="clear" class="wb-clear"></button></div>
    </div>
    <div class="wb-hint" id="wbHint"></div>
    <button class="wb-del" id="wbDel" hidden></button>`;
  cv = el.querySelector('.wb-cv'); ctx = cv.getContext('2d');
  cv.addEventListener('pointerdown', down); addEventListener('pointermove', move, {passive: false}); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  cv.addEventListener('wheel', wheel, {passive: false});
  el.addEventListener('click', click); el.addEventListener('change', change);
  new ResizeObserver(resize).observe(el);
  labels(); resize();
}
function labels() {
  if (!el) return;
  el.querySelectorAll('[data-wt]').forEach(b => b.classList.toggle('on', b.dataset.wt === tool));
  el.querySelectorAll('[data-wc]').forEach(b => b.classList.toggle('on', b.dataset.wc === color));
  el.querySelectorAll('[data-ws]').forEach(b => b.classList.toggle('on', +b.dataset.ws === size));
  const c = el.querySelector('.wb-clear'); c.textContent = t(clearArm ? 'wb_clearSure' : 'wb_clear'); c.classList.toggle('arm', clearArm);
  el.querySelector('#wbHint').textContent = t(penSeen ? 'wb_hintPen' : 'wb_hint');
  const d = el.querySelector('#wbDel'); d.textContent = t('wb_del');
}
function resize() {
  if (!el) return; vw = el.clientWidth; vh = el.clientHeight; if (!vw || !vh) return;
  dpr = Math.min(devicePixelRatio || 1, 2); cv.width = vw * dpr; cv.height = vh * dpr; cv.style.width = vw + 'px'; cv.style.height = vh + 'px';
  if (!fitted) { fit(); fitted = true; } dirty = true;
}
function fit() { const z = Math.min(vw / W, (vh - 90) / H) * .96; cam = {z, x: -(vw / z - W) / 2, y: -((vh + 60) / z - H) / 2}; dirty = true; }

/* ---------- drawing ---------- */
function img(src) {
  let i = imgs.get(src); if (i) return i.complete && i.naturalWidth ? i : null;
  i = new Image(); i.onload = () => { dirty = true; }; i.src = src; imgs.set(src, i); return null;
}
function line(p, c, w) {
  if (!p.length) return;
  ctx.strokeStyle = c; ctx.fillStyle = c; ctx.lineWidth = w; ctx.lineCap = ctx.lineJoin = 'round';
  if (p.length < 3) { ctx.beginPath(); ctx.arc(p[0][0], p[0][1], w / 2, 0, 7); ctx.fill(); return; }
  ctx.beginPath(); ctx.moveTo(p[0][0], p[0][1]);
  for (let i = 1; i < p.length - 1; i++) ctx.quadraticCurveTo(p[i][0], p[i][1], (p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2);
  ctx.lineTo(p[p.length - 1][0], p[p.length - 1][1]); ctx.stroke();
}
function draw() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = '#e9e0d1'; ctx.fillRect(0, 0, vw, vh);
  ctx.setTransform(dpr * cam.z, 0, 0, dpr * cam.z, -cam.x * cam.z * dpr, -cam.y * cam.z * dpr);
  ctx.shadowColor = 'rgba(107,68,40,.18)'; ctx.shadowBlur = 30 * cam.z; ctx.shadowOffsetY = 8 * cam.z;
  ctx.fillStyle = '#fffaf2'; ctx.fillRect(0, 0, W, H); ctx.shadowColor = 'transparent';
  ctx.fillStyle = '#e3d6c2'; for (let x = 40; x < W; x += 40) for (let y = 40; y < H; y += 40) ctx.fillRect(x - 1.2, y - 1.2, 2.4, 2.4);
  for (const [id, p] of pics()) {
    const i = img(p.src);
    ctx.save(); ctx.shadowColor = 'rgba(60,40,20,.25)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 5;
    ctx.fillStyle = '#fff'; ctx.fillRect(p.x - 8, p.y - 8, p.w + 16, p.h + 16); ctx.restore();
    if (i) ctx.drawImage(i, p.x, p.y, p.w, p.h); else { ctx.fillStyle = '#efe6d8'; ctx.fillRect(p.x, p.y, p.w, p.h); }
    if (sel === id) { ctx.strokeStyle = '#e0679f'; ctx.lineWidth = 3 / cam.z; ctx.strokeRect(p.x - 10, p.y - 10, p.w + 20, p.h + 20); ctx.fillStyle = '#e0679f'; ctx.beginPath(); ctx.arc(p.x + p.w + 10, p.y + p.h + 10, 14 / cam.z, 0, 7); ctx.fill(); }
  }
  for (const [, s] of strokes()) line(pts(s), s.c, s.s);
  if (cur) line(cur.p, cur.c, cur.s);
  placeDel();
}
function placeDel() {
  const b = el.querySelector('#wbDel'), p = sel && (data().pics || {})[sel];
  if (!p || tool !== 'move') { b.hidden = true; return; }
  b.hidden = false; b.style.left = Math.max(8, (p.x - cam.x) * cam.z - 10) + 'px'; b.style.top = Math.max(76, (p.y - cam.y) * cam.z - 52) + 'px';
}
function loop() { cancelAnimationFrame(raf); const f = () => { if (!visible) return; raf = requestAnimationFrame(f); if (dirty && vw) { dirty = false; draw(); } }; raf = requestAnimationFrame(f); }

/* ---------- input ---------- */
function rel(e) { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
function picAt(w) { const P = pics(); for (let i = P.length - 1; i >= 0; i--) { const [id, p] = P[i]; if (w.x >= p.x - 10 && w.x <= p.x + p.w + 10 && w.y >= p.y - 10 && w.y <= p.y + p.h + 10) return id; } return null; }
function down(e) {
  if (e.pointerType === 'pen' && !penSeen) { penSeen = true; labels(); }
  cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, rel(e));
  if (ptrs.size === 2) { cur = null; act = null; const [a, b] = [...ptrs.values()]; pinch = {d: Math.hypot(a[0] - b[0], a[1] - b[1]), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], cam: {...cam}}; return; }
  if (ptrs.size > 2) return;
  const [sx, sy] = rel(e), w = toWorld(sx, sy);
  // with an Apple Pencil around, fingers only move the board (no stray lines from your palm)
  const mode = penSeen && e.pointerType === 'touch' ? 'move' : tool;
  if (mode === 'pen') { cur = {p: [[Math.round(w.x), Math.round(w.y)]], c: color, s: SIZES[size] * (color === '#ffffff' ? 2.5 : 1)}; dirty = true; return; }
  if (mode === 'eraser') { act = {k: 'erase'}; erase(w); return; }
  const p = sel && (data().pics || {})[sel];
  if (p && Math.hypot(w.x - (p.x + p.w + 10), w.y - (p.y + p.h + 10)) < 30 / cam.z) { act = {k: 'size', id: sel, p: {...p}, w}; return; }
  const hitId = picAt(w);
  if (hitId) { sel = hitId; act = {k: 'drag', id: hitId, p: {...data().pics[hitId]}, w}; dirty = true; return; }
  if (sel) { sel = null; dirty = true; }
  act = {k: 'pan', s: [sx, sy], cam: {...cam}};
}
function move(e) {
  if (!ptrs.has(e.pointerId)) return;
  e.preventDefault(); ptrs.set(e.pointerId, rel(e));
  if (pinch && ptrs.size === 2) {
    const [a, b] = [...ptrs.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], c = pinch.cam;
    const z = Math.min(4, Math.max(.15, c.z * d / pinch.d)), wx = pinch.m[0] / c.z + c.x, wy = pinch.m[1] / c.z + c.y;
    cam = {z, x: wx - m[0] / z, y: wy - m[1] / z}; dirty = true; return;
  }
  const [sx, sy] = rel(e), w = toWorld(sx, sy);
  if (cur) { const l = cur.p[cur.p.length - 1], x = Math.round(w.x), y = Math.round(w.y); if (Math.hypot(x - l[0], y - l[1]) >= 2) { cur.p.push([x, y]); dirty = true; } return; }
  if (!act) return;
  if (act.k === 'erase') erase(w);
  else if (act.k === 'pan') { cam.x = act.cam.x - (sx - act.s[0]) / cam.z; cam.y = act.cam.y - (sy - act.s[1]) / cam.z; dirty = true; }
  else if (act.k === 'drag' || act.k === 'size') {
    const P = data().pics[act.id]; if (!P) { act = null; return; }
    if (act.k === 'drag') { P.x = Math.round(act.p.x + w.x - act.w.x); P.y = Math.round(act.p.y + w.y - act.w.y); }
    else { const k = Math.max(60, act.p.w + w.x - act.w.x) / act.p.w; P.w = Math.round(act.p.w * k); P.h = Math.round(act.p.h * k); }
    act.moved = true; dirty = true;
  }
}
function up(e) {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.delete(e.pointerId);
  if (pinch) { if (ptrs.size < 2) pinch = null; return; }
  if (cur) { const c = cur; cur = null; if (c.p.length) A().DB.push('board/strokes', {c: c.c, s: c.s, p: c.p.flat().join(','), by: A().me, at: Date.now()}); dirty = true; }
  if (act && (act.k === 'drag' || act.k === 'size') && act.moved) { const P = data().pics[act.id]; if (P) A().DB.update('board/pics/' + act.id, {x: P.x, y: P.y, w: P.w, h: P.h, at: Date.now()}); }
  act = null;
}
function erase(w) {
  const r = 14 / cam.z + 6;
  for (const [id, s] of strokes()) if (pts(s).some(([x, y]) => Math.hypot(x - w.x, y - w.y) < r + s.s / 2)) { A().DB.remove('board/strokes/' + id); dirty = true; }
}
function wheel(e) {
  e.preventDefault(); const [sx, sy] = rel(e);
  // trackpad: two-finger scroll pans, pinch (ctrlKey) zooms; a mouse wheel (big steps) zooms
  if (!e.ctrlKey && Math.abs(e.deltaY) < 50) { cam.x += e.deltaX / cam.z; cam.y += e.deltaY / cam.z; dirty = true; return; }
  const z = Math.min(4, Math.max(.15, cam.z * Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0015)))), wx = sx / cam.z + cam.x, wy = sy / cam.z + cam.y;
  cam = {z, x: wx - sx / z, y: wy - sy / z}; dirty = true;
}
function click(e) {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'wbDel') { if (sel) { A().DB.remove('board/pics/' + sel); sel = null; dirty = true; } return; }
  if (b.dataset.wt) { tool = b.dataset.wt; if (tool !== 'move') sel = null; }
  if (b.dataset.wc) { color = b.dataset.wc; if (tool !== 'pen') tool = 'pen'; }
  if (b.dataset.ws) { size = +b.dataset.ws; if (tool !== 'pen') tool = 'pen'; }
  const a = b.dataset.wa;
  if (a !== 'clear') clearArm = false;
  if (a === 'fit') fit();
  if (a === 'undo') { // your own last line or photo
    const mine = [...strokes().map(([id, s]) => ['strokes', id, s]), ...pics().map(([id, p]) => ['pics', id, p])].filter(x => x[2].by === A().me).sort((x, y) => y[2].at - x[2].at)[0];
    if (mine) A().DB.remove(`board/${mine[0]}/${mine[1]}`);
  }
  if (a === 'clear') { if (clearArm) { A().DB.remove('board'); clearArm = false; sel = null; A().toast(t('wb_cleared')); } else { clearArm = true; setTimeout(() => { if (clearArm) { clearArm = false; labels(); } }, 3000); } }
  labels(); dirty = true;
}
async function change(e) {
  if (e.target.id !== 'wbFile' || !e.target.files[0]) return;
  try {
    const src = await shrink(e.target.files[0], 1200), i = await new Promise((ok, no) => { const m = new Image(); m.onload = () => ok(m); m.onerror = no; m.src = src; });
    const c = toWorld(vw / 2, vh / 2), w = Math.min(520, W / 3), h = Math.round(w * i.naturalHeight / i.naturalWidth);
    const id = A().DB.push('board/pics', {src, x: Math.round(c.x - w / 2), y: Math.round(c.y - h / 2), w, h, by: A().me, at: Date.now()});
    tool = 'move'; sel = id; labels(); dirty = true;
  } catch { A().toast(t('t_photo')); }
  e.target.value = '';
}
function shrink(file, max) { return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => { const im = new Image(); im.onload = () => { const k = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); ok(c.toDataURL('image/jpeg', .78)); }; im.onerror = no; im.src = r.result; }; r.onerror = no; r.readAsDataURL(file); }); }

window.SipBoard = {
  show() { visible = true; mount(); resize(); dirty = true; loop(); },
  hide() { visible = false; cancelAnimationFrame(raf); },
  sync() { if (sel && !(data().pics || {})[sel]) sel = null; dirty = true; },
  relabel() { if (!el) return; el.querySelectorAll('[data-wt]').forEach(b => b.title = b.ariaLabel = t('wb_' + b.dataset.wt)); labels(); },
  _debug: () => ({cam, get tool() { return tool; }})
};
})();
