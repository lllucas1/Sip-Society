// Whiteboard-style arranging for the till and the customer display.
// Any element with data-move="<key>" can be dragged (and scaled with its corner handle) while arrange mode is on.
// Uses the CSS `translate` and `scale` properties, so it stacks on top of the 3D `transform`s already on the page.
window.SipMove = function (opts) {
  const {root, load, save} = opts;
  let on = false, layout = load() || {};
  const apply = () => root.querySelectorAll('[data-move]').forEach(el => {
    const l = layout[el.dataset.move] || {};
    el.style.translate = l.x || l.y ? `${l.x || 0}px ${l.y || 0}px` : '';
    el.style.scale = l.s && l.s !== 1 ? String(l.s) : '';
    el.classList.toggle('mv-on', on);
    if (on && !el.querySelector(':scope > .mv-h')) el.insertAdjacentHTML('beforeend', '<span class="mv-h" aria-hidden="true"></span>');
    if (!on) el.querySelectorAll(':scope > .mv-h').forEach(h => h.remove());
  });
  let drag = null;
  root.addEventListener('pointerdown', e => {
    if (!on) return;
    const el = e.target.closest('[data-move]'); if (!el) return;
    e.preventDefault(); e.stopPropagation();
    const k = el.dataset.move, l = layout[k] = layout[k] || {x: 0, y: 0, s: 1};
    const r = el.getBoundingClientRect();
    drag = {el, k, l, sx: e.clientX, sy: e.clientY, x0: l.x || 0, y0: l.y || 0, s0: l.s || 1, size: e.target.classList.contains('mv-h'),
      cx: r.left + r.width / 2, cy: r.top + r.height / 2, d0: Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2)) || 1};
    el.setPointerCapture && el.setPointerCapture(e.pointerId);
  }, true);
  root.addEventListener('pointermove', e => {
    if (!drag) return;
    const {l} = drag, k = root.getBoundingClientRect().width / (root.offsetWidth || 1) || 1; // the stage may be scaled
    if (drag.size) l.s = Math.max(.4, Math.min(2.5, drag.s0 * Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy) / drag.d0));
    else { l.x = Math.round(drag.x0 + (e.clientX - drag.sx) / k); l.y = Math.round(drag.y0 + (e.clientY - drag.sy) / k); }
    drag.el.style.translate = `${l.x || 0}px ${l.y || 0}px`; drag.el.style.scale = String(l.s || 1);
  }, true);
  const end = () => { if (!drag) return; drag = null; save(layout); };
  root.addEventListener('pointerup', end, true); root.addEventListener('pointercancel', end, true);
  // while arranging, taps must not press the buttons underneath
  root.addEventListener('click', e => { if (on && e.target.closest('[data-move]') && !e.target.closest('[data-mv-keep]')) { e.preventDefault(); e.stopPropagation(); } }, true);
  return {
    apply,
    get on() { return on; },
    toggle(v) { on = v ?? !on; apply(); return on; },
    set(l) { layout = l || {}; if (!drag) apply(); },
    reset() { layout = {}; save(layout); apply(); }
  };
};
