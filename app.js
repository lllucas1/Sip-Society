{
'use strict';
const P = window.SIP_PEOPLE, DAYS = window.SIP_DAYS, CATS = window.SIP_CATS.map(c => c[0]), I18N = window.SIP_I18N;
const PBY = Object.fromEntries(P.map(p => [p.id, p]));
// prices and flavours live in the team database (menu); everything here, the till, the display and the Desk read the same menu
let M = window.SipMenu(null), MENU = M.sizes;
const CAP = 100;
const SALE_START = Date.UTC(2026, 11, 10, 7, 55), SALE_END = Date.UTC(2026, 11, 10, 12, 25); // 08:55-13:25 Luxembourg
const PHOTOS = new Set(['matcha','protein','tea','milk','sugar','water','ice','papercups','cups250','cups500','straws','napkins','scoop','spoons','jugs','shaker','whisk','scale','mjug','coolbox','wero','cashbox','float','saleslist','poster','deco','table','fridge','cloth','sign','tape','gloves','sanitiser','cleaning','hairties','binbags','kitchenroll','canister','marker','ipad','board']);
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
             set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };

/* ---------- language ---------- */
let lang = ls.get('sip-lang', null) || ((navigator.language || 'en').slice(0, 2) === 'fr' ? 'fr' : (navigator.language || '').slice(0, 2) === 'de' ? 'de' : 'en');
if (!I18N[lang]) lang = 'en';
const t = (k, v = {}) => String(I18N[lang][k] ?? I18N.en[k] ?? k).replace(/\{(\w+)\}/g, (_, x) => v[x] ?? '');
const eur = n => { const v = Number(n) || 0, a = Math.abs(v).toFixed(2), s = v < -0.004 ? '−' : ''; return lang === 'en' ? s + '€' + a : s + a.replace('.', ',') + ' €'; };
const num = v => { const n = parseFloat(String(v).replace(',', '.').replace(/[^\d.]/g, '')); return isFinite(n) ? Math.round(n * 100) / 100 : null; };
const tr = (o, f) => (o.tr && o.tr[lang] && (f ? o.tr[lang][f] : o.tr[lang])) || o[f || 'text'] || '';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const ago = ts => { const s = (Date.now() - ts) / 1000; if (s < 60) return t('ago_now'); if (s < 3600) return t('ago_m', {n: Math.floor(s / 60)}); if (s < 86400) return t('ago_h', {n: Math.floor(s / 3600)});
  return new Date(ts).toLocaleDateString(t('locale'), {weekday:'short', day:'numeric', month:'short'}); };
const lux = () => new Intl.DateTimeFormat('en-CA', {timeZone:'Europe/Luxembourg', year:'numeric', month:'2-digit', day:'2-digit'}).format(new Date());

/* ---------- state + storage ---------- */
let S = {items:{}, tasks:{}, notes:{}, sales:{}, log:{}};
let me = ls.get('sip-me', null);
let view = 'today';
const todayId = (DAYS.find(d => d.date === lux()) || (lux() > DAYS[DAYS.length-1].date ? DAYS[DAYS.length-1] : DAYS[0])).id;
let ui = {day: todayId, mode: 'mine', teamSel: null, filter: 'all', pay: ls.get('sip-pay', 'cash'), loaded: false};
const draft = {};

const hashKey = (location.hash.match(/k=([\w-]{12,})/) || [])[1];
if (hashKey) ls.set('sip-key', hashKey);
const KEY = hashKey || ls.get('sip-key', null);
const CFG = window.SIP_FIREBASE && window.SIP_FIREBASE.databaseURL ? window.SIP_FIREBASE : null;
let mode = CFG ? 'fb' : 'local', root = null, syncState = 'local';

const setPath = (obj, path, val) => { const k = path.split('/'); let o = obj; k.slice(0, -1).forEach(p => { o = o[p] = o[p] || {}; }); if (val === null) delete o[k.at(-1)]; else o[k.at(-1)] = val; };
const DB = {
  set(p, v) { if (mode === 'fb') return root.child(p).set(v); setPath(S, p, v); localSave(); },
  update(p, v) { if (mode === 'fb') return root.child(p).update(v); const cur = p.split('/').reduce((o, k) => (o || {})[k], S) || {}; setPath(S, p, {...cur, ...v}); localSave(); },
  remove(p) { if (mode === 'fb') return root.child(p).remove(); setPath(S, p, null); localSave(); },
  push(p, v) { const id = uid(); this.set(p + '/' + id, v); return id; }
};
let bc; try { bc = new BroadcastChannel('sip'); bc.onmessage = () => { S = norm(ls.get('sip-demo', null)); render(); }; } catch {}
function localSave() { ls.set('sip-demo', S); bc && bc.postMessage(1); render(); }
function norm(v) { v = v || {}; return {items: v.items || {}, tasks: v.tasks || {}, notes: v.notes || {}, sales: v.sales || {}, log: v.log || {}, meta: v.meta || {}, stand: v.stand || {}, finance: v.finance || {}, cuts: v.cuts || {}, receipts: v.receipts || {}, board: v.board || {}, menu: v.menu || null}; }
// log entries are stored as a key + values so each iPad shows them in its own language
function log(k, v) { DB.push('log', {k, v: v || {}, by: me, at: Date.now()}); }

function start() {
  if (mode === 'local') {
    const saved = ls.get('sip-demo', null);
    S = norm(saved || window.SIP_SEED);
    if (!saved) ls.set('sip-demo', S);
    ui.loaded = true; setSync('local'); render(); return;
  }
  if (!KEY) { gate(); return; }
  try {
    firebase.initializeApp(CFG);
    const db = firebase.database();
    root = db.ref('t/' + KEY);
    db.ref('.info/connected').on('value', s => setSync(s.val() ? 'on' : 'off'));
    let seeded = false;
    const timer = setTimeout(() => { if (!ui.loaded) toast(t('t_wifi')); }, 10000);
    root.on('value', snap => {
      clearTimeout(timer);
      const v = snap.val();
      if (!seeded && !(v && v.meta && v.meta.seeded)) {
        seeded = true;
        root.child('meta/seeded').transaction(cur => cur ? undefined : Date.now(), (err, ok) => { if (!err && ok) root.update(window.SIP_SEED); });
      }
      S = norm(v); ui.loaded = true; ls.set('sip-cache', S); render();
    }, err => { $('#app').innerHTML = `<div class="gate"><h1>Oops</h1><p class="muted">${esc(err.message)}</p></div>`; });
    const cached = ls.get('sip-cache', null); if (cached) { S = norm(cached); ui.loaded = true; render(); }
  } catch (e) { $('#app').innerHTML = `<div class="gate"><h1>Oops</h1><p class="muted">${esc(e.message)}</p></div>`; }
}
function gate() {
  $('#app').innerHTML = `<div class="gate"><h1>${esc(t('gateT'))}</h1><p class="muted">${esc(t('gateS'))}</p></div>`;
  $('#tabs').style.display = $('#fab').style.display = 'none';
}
function setSync(s) { syncState = s; const el = $('#sync'); el.className = 'sync ' + (s === 'on' ? 'on' : s === 'off' ? 'off' : ''); el.title = t(s === 'on' ? 'syncOn' : s === 'off' ? 'syncOff' : 'syncLocal'); }

/* ---------- helpers ---------- */
const list = o => Object.entries(o || {}).map(([id, v]) => ({id, ...v}));
const av = (id, cls = '') => { const p = PBY[id]; return p ? `<span class="av ${cls}" style="background:${p.c}">${esc(p.name[0])}</span>` : `<span class="av ${cls}" style="background:var(--tea-l)">★</span>`; };
const pname = id => id === 'all' ? t('everyone') : PBY[id] ? PBY[id].name : t('someone');
const role = id => t('r_' + id);
const imgSrc = it => (it.img && String(it.img).startsWith('data:image/')) ? it.img : PHOTOS.has(it.img) ? `img/${it.img}.jpg` : CUP;
const CUP = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#fffaf2"/><path d="M38 34h44l-5 56a6 6 0 0 1-6 5H49a6 6 0 0 1-6-5z" fill="#c9a27e"/><path d="M38 34h22v61h-11a6 6 0 0 1-6-5z" fill="#86ad3e"/><path d="M34 34h52" stroke="#5a3305" stroke-width="4" stroke-linecap="round"/><path d="M62 34l6-16" stroke="#5a3305" stroke-width="4" stroke-linecap="round"/></svg>`);
const STATS = ['buy', 'home', 'ready'];
// phones get no 3D stand and no sale counter (iPad-only tools); keep in sync with the CSS media query
const PHONE = matchMedia('(max-width: 640px), (max-height: 500px)');
PHONE.addEventListener?.('change', () => { if (PHONE.matches && sheetOpen === 'sale') closeSheet(); render(); });
const timeLabel = k => k === 'evening' ? t('after') : k === 'any' ? t('any') : k === '08:55' ? '08:55 · ' + t('saleTag') : k;
const timeKey = k => k === 'evening' ? '18:00' : k === 'any' ? '23:59' : k;
const dayName = id => t('D_' + id);
const logText = n => { if (n.t) return n.t; const v = n.v || {}, it = v.id && S.items[v.id], x = it ? tr(it, 'name') : v.x || '', p = pname(n.by);
  if (n.k === 'ticked') { const tk = S.tasks[v.id]; return t('l_ticked', {p, x: tk ? tr(tk) : v.x}); }
  if (n.k === 'gave') return t('l_gave', {p, q: pname(v.q), x: v.x});
  if (n.k === 'status') return t('l_status', {x, s: t('s_' + v.s).toLowerCase()});
  return t('l_' + n.k, {p, x, v: eur(v.v)}); };

/* ---------- top bar ---------- */
const sparkle = (x, y, s, pink) => `<svg class="spark${pink ? ' p' : ''}" style="left:${x};top:${y};width:${s}px;height:${s}px" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 0C11 7 13 9 20 10C13 11 11 13 10 20C9 13 7 11 0 10C7 9 9 7 10 0Z" fill="currentColor"/></svg>`;
const logo = big => `<span class="brandmark${big ? ' xl' : ''}"><img class="cuplogo" src="img/logo-mark.jpg" alt="Sip Society logo"><span class="logo${big ? ' xl' : ''}"><span class="lw">Sip S<span class="o">o</span>ciety</span>${sparkle('-10px', '-9px', big ? 18 : 11)}${sparkle('calc(100% + 2px)', '58%', big ? 14 : 9, true)}</span></span>`;
$('#brand').innerHTML = logo(false);
function topbar() {
  const p = PBY[me];
  $('#meBtn').innerHTML = p ? `${av(me, 'sm')}<span>${esc(p.name)}</span>` : esc(t('whoAreYou'));
  $('#langBtn').textContent = lang.toUpperCase();
  document.documentElement.lang = lang;
  document.body.classList.toggle('rf', me === 'lucas');
  document.querySelectorAll('[data-t]').forEach(el => el.textContent = t(el.dataset.t));
  // the sale-day pages share this team key
  document.querySelectorAll('[data-site]').forEach(a => a.href = a.dataset.site + location.hash);
  if (syncState) setSync(syncState);
}

/* ---------- render ---------- */
function render() {
  M = window.SipMenu(S.menu); MENU = M.sizes;
  topbar();
  if (!ui.loaded) return;
  if (!me) return pick();
  document.querySelector('.pick')?.remove();
  if (view === 'stand' && PHONE.matches) view = 'today';
  if (view === 'desk' && me !== 'lucas') view = 'today';
  const st = view === 'stand', wb = view === 'board';
  $('#app').hidden = st || wb; $('#stage').hidden = !st; $('#board').hidden = !wb;
  if (wb) { window.SipStand.hide(); window.SipBoard.show(); window.SipBoard.sync(); document.querySelectorAll('#tabs .tab').forEach(x => x.classList.toggle('on', x.dataset.v === view)); movePill(); if (sheetOpen === 'sale') sale(true); return; }
  window.SipBoard.hide();
  if (st) { window.SipStand.show(); window.SipStand.sync(); document.querySelectorAll('#tabs .tab').forEach(x => x.classList.toggle('on', x.dataset.v === view)); movePill(); if (sheetOpen === 'sale') sale(true); ui.anim = view; return; }
  window.SipStand.hide();
  const a = document.activeElement, fid = a && a.id, sel = a && a.selectionStart;
  const html = view === 'today' ? today() : view === 'materials' ? materials() : view === 'desk' ? desk() : money();
  $('#app').innerHTML = `<div class="view">${html}</div>`;
  if (ui.anim === view) $('#app .view').style.animation = 'none', $('#app .view').querySelectorAll('.stag>*').forEach(e => e.style.animation = 'none');
  ui.anim = view;
  document.querySelectorAll('#tabs .tab').forEach(x => x.classList.toggle('on', x.dataset.v === view));
  movePill();
  if (fid) { const el = document.getElementById(fid); if (el) { el.focus(); try { el.setSelectionRange(sel, sel); } catch {} } }
  if (sheetOpen === 'sale') sale(true);
}
function movePill() { const on = $('#tabs .tab.on'), pill = $('#pill'); if (on) { pill.style.left = on.offsetLeft + 'px'; pill.style.width = on.offsetWidth + 'px'; } }
addEventListener('resize', movePill);

function countdown() {
  const n = Date.now();
  if (n >= SALE_END) return `<div class="count"><b>${esc(t('over'))}</b><small>${esc(t('overSub'))}</small></div>`;
  if (n >= SALE_START) { const m = Math.ceil((SALE_END - n) / 60000); return `<div class="count" style="background:var(--matcha-d)"><b>${esc(t('open'))}</b><small>${esc(t('leftTime', {h: Math.floor(m / 60), m: m % 60}))}</small></div>`; }
  const m = Math.floor((SALE_START - n) / 60000), d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60);
  return `<div class="count"><b>${d ? d + 'd ' + h + 'h' : h + 'h ' + (m % 60) + 'm'}</b><small>${esc(t('untilSale'))}</small></div>`;
}

function taskRow(x, i) {
  return `<div class="task${x.done ? ' done' : ''}" style="--i:${i}">
    <button class="chk" data-act="toggle" data-id="${esc(x.id)}" aria-pressed="${!!x.done}" aria-label="${esc(tr(x))}"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></button>
    <div class="tx">${esc(tr(x))}<div class="small muted">${esc(pname(x.who))}${x.done && x.doneBy && x.doneBy !== x.who ? ' · ' + esc(t('tickedBy')) + ' ' + esc(pname(x.doneBy)) : ''}</div></div>
    ${x.who === 'all' ? '' : av(x.who, 'sm')}
    ${x.by ? `<button class="x" data-act="deltask" data-id="${esc(x.id)}" aria-label="${esc(t('del'))}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>` : '<span class="x"></span>'}
  </div>`;
}
function groupTasks(ts) {
  if (!ts.length) return `<div class="empty">${esc(t('noTasks'))}</div>`;
  ts.sort((a, b) => timeKey(a.time || 'any').localeCompare(timeKey(b.time || 'any')) || (a.order ?? 999) - (b.order ?? 999) || (a.at || 0) - (b.at || 0));
  let out = '', last = null, i = 0;
  ts.forEach(x => { const k = x.time || 'any'; if (k !== last) { out += `<div class="day">${esc(timeLabel(k))}</div>`; last = k; } out += taskRow(x, i++); });
  return out;
}
function today() {
  const p = PBY[me], tasks = list(S.tasks), dn = dayName(ui.day);
  const dayT = tasks.filter(x => x.day === ui.day);
  const mine = dayT.filter(x => x.who === me || x.who === 'all');
  const left = mine.filter(x => !x.done).length;
  let body;
  if (ui.mode === 'mine') body = groupTasks(mine);
  else {
    const strip = P.map(q => { const ts = dayT.filter(x => x.who === q.id || x.who === 'all'), d = ts.filter(x => x.done).length, f = ts.length ? d / ts.length : 0, C = 2 * Math.PI * 26;
      return `<button class="mate${ui.teamSel === q.id ? ' sel' : ''}" data-act="teamsel" data-id="${q.id}"><span class="ring"><svg viewBox="0 0 62 62"><circle class="bg" cx="31" cy="31" r="26"/><circle class="fg" cx="31" cy="31" r="26" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - f)}"/></svg>${av(q.id)}</span><b>${esc(q.name)}</b><small>${d}/${ts.length} · ${esc(role(q.id))}</small></button>`; }).join('');
    const who = ui.teamSel;
    body = `<div class="team">${strip}</div>` + groupTasks(dayT.filter(x => !who || x.who === who || x.who === 'all'));
  }
  // messages + useful auto lines (bought, prices, new tasks); "ticked off" lines were just noise
  const feed = [...list(S.notes).map(n => ({...n, kind: 'note', txt: n.t})), ...list(S.log).filter(n => n.k !== 'ticked').map(n => ({...n, kind: 'auto', txt: logText(n)}))].sort((a, b) => b.at - a.at).slice(0, 30);
  return `
  <section class="hello"><div><h1>${esc(t('hi'))} <em>${esc(p.name)}</em></h1><p>${esc(role(me))} · ${esc(left ? t('left', {n: left, day: dn}) : t('allDone', {day: dn}))}</p></div>${countdown()}</section>
  <div class="grid2">
    <section>
      <div class="sec" style="flex-wrap:wrap"><div class="seg">${DAYS.map(d => `<button class="${d.id === ui.day ? 'on' : ''}" data-act="day" data-id="${d.id}">${esc(t('d_' + d.id))}</button>`).join('')}</div>
        <div class="seg sp"><button class="${ui.mode === 'mine' ? 'on' : ''}" data-act="mode" data-id="mine">${esc(t('mine'))}</button><button class="${ui.mode === 'team' ? 'on' : ''}" data-act="mode" data-id="team">${esc(t('team'))}</button></div></div>
      <div class="stag">${body}</div>
      <form class="add" data-form="task">
        <input class="in" id="newTask" placeholder="${esc(t('addTask', {day: t('d_' + ui.day)}))}" value="${esc(draft.newTask || '')}" autocomplete="off" enterkeyhint="done">
        <select class="in" id="newWho" aria-label="${esc(t('forWho'))}">${[...P.map(q => [q.id, q.name]), ['all', t('everyone')]].map(([v, n]) => `<option value="${v}"${(draft.newWho || me) === v ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>
        <button class="btn">${esc(t('add'))}</button>
      </form>
    </section>
    <section>
      <div class="sec"><h2>${esc(t('news'))}</h2></div>
      <form class="add" data-form="note" style="margin:0 0 14px"><input class="in" id="newNote" placeholder="${esc(t('notePh'))}" value="${esc(draft.newNote || '')}" autocomplete="off" enterkeyhint="send"><button class="btn pink">${esc(t('post'))}</button></form>
      <div class="feed stag">${feed.length ? feed.map((n, i) => `<div class="note ${n.kind}" style="--i:${i}">${av(n.by, 'sm')}<div class="bub">${esc(n.txt)}<div class="meta">${esc(pname(n.by))} · ${esc(ago(n.at))}</div></div></div>`).join('') : `<div class="empty">${esc(t('noNews'))}</div>`}</div>
    </section>
  </div>`;
}

function matCard(it, i) {
  const st = STATS.includes(it.status) ? it.status : 'buy';
  return `<button class="mat ${st}" style="--i:${i}" data-act="item" data-id="${esc(it.id)}">
    <div class="ph"><img src="${esc(imgSrc(it))}" alt="" loading="lazy"></div>
    ${st === 'ready' ? '<span class="tick"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>' : ''}
    <div class="bd"><div class="nm">${esc(tr(it, 'name'))}</div><div class="small muted">${it.qty ? '× ' + esc(it.qty) : '&nbsp;'}</div>
    <div class="ft"><span class="st ${st}">${esc(t('s_' + st))}</span>${it.who ? av(it.who, 'sm') : ''}${it.paid != null && it.paid > 0 ? `<span class="price">${eur(it.paid)}</span>` : st === 'buy' && it.plan ? `<span class="price muted">~${eur(it.plan)}</span>` : ''}</div></div></button>`;
}
function materials() {
  const all = list(S.items).sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || (a.at || 0) - (b.at || 0));
  const F = {all: () => true, mine: i => i.who === me, buy: i => i.status === 'buy'};
  if (!F[ui.filter]) ui.filter = 'all';
  const items = all.filter(F[ui.filter]);
  const chips = Object.keys(F).map(k => `<button class="chip${ui.filter === k ? ' on' : ''}" data-act="filter" data-id="${k}">${esc(t('f_' + k))} <i>${all.filter(F[k]).length}</i></button>`).join('');
  const ready = all.filter(i => i.status === 'ready').length;
  let i = 0, groups = '';
  CATS.forEach(c => { const g = items.filter(x => (CATS.includes(x.cat) ? x.cat : 'stand') === c); if (g.length) groups += `<div class="sec" style="margin-top:20px"><h2>${esc(t('c_' + c))}</h2></div><div class="mats stag">${g.map(x => matCard(x, i++)).join('')}</div>`; });
  return `<section class="hello"><div><h1>${esc(t('materials'))}</h1><p>${esc(t('matSub', {r: ready, n: all.length}))}</p></div>
    <button class="btn" data-act="newitem" style="align-self:end">${esc(t('addProduct'))}</button></section>
    <div class="filters">${chips}</div>${groups || `<div class="empty">${esc(t('emptyFilter'))}</div>`}`;
}

function totals() {
  const items = list(S.items), sales = list(S.sales);
  const spent = items.reduce((s, i) => s + (Number(i.paid) || 0), 0);
  const toBuy = items.filter(i => i.status === 'buy' && i.paid == null).reduce((s, i) => s + (Number(i.plan) || 0), 0);
  const take = sales.reduce((s, x) => s + (Number(x.price) || 0), 0);
  const cash = sales.filter(x => x.pay === 'cash').reduce((s, x) => s + (Number(x.price) || 0), 0);
  const added = list(S.finance?.cashAdds).reduce((n, a) => n + (Number.isSafeInteger(a.cents) && a.cents > 0 ? a.cents : 0), 0) / 100;
  return {items, sales, spent, toBuy, take, cash, added, wero: take - cash};
}
function money() {
  const T = totals();
  const bought = T.items.filter(i => i.paid != null && (i.paid > 0 || i.plan > 0)).sort((a, b) => (b.at || 0) - (a.at || 0));
  const buy = T.items.filter(i => i.status === 'buy' && i.paid == null);
  const noPrice = T.items.filter(i => i.status === 'ready' && i.paid == null && i.plan > 0);
  const left = CAP - T.spent - T.toBuy, w = v => Math.max(0, Math.min(100, v / CAP * 100));
  const per = MENU.map(m => {
    const ss = T.sales.filter(s => s.m === m.id);
    return {...m, n: ss.length, rev: ss.reduce((n, s) => n + (+s.price || 0), 0)};
  });
  const row = (i, val) => `<tr class="tap" data-act="item" data-id="${esc(i.id)}"><td>${esc(tr(i, 'name'))}${i.rc && (S.receipts || {})[i.rc] ? ' <span title="' + esc(t('rcpt')) + '">🧾</span>' : ''}</td><td>${i.who ? esc(pname(i.who)) : ''}</td><td class="n">${val}</td></tr>`;
  return `<section class="hello"><div><h1>${esc(t('money'))}</h1><p>${esc(t('moneySub'))}</p></div><button class="btn ghost" data-act="copy" style="align-self:end">${esc(t('copy'))}</button></section>
  <div class="big stag">
    <div class="kpi" style="--i:0"><small>${esc(t('spent'))}</small><b>${eur(T.spent)}</b></div>
    <div class="kpi" style="--i:1"><small>${esc(t('toBuy'))}</small><b>${eur(T.toBuy)}</b></div>
    <div class="kpi green" style="--i:2"><small>${esc(t('leftOf', {c: CAP}))}</small><b>${eur(left)}</b></div>
  </div>
  <div class="card" style="margin-bottom:18px"><div class="meter"><span class="b" style="width:${w(T.spent + T.toBuy)}%"></span><span class="a" style="width:${w(T.spent)}%"></span></div>
    <div class="legend"><span><i style="background:var(--tea)"></i>${esc(t('spent'))}</span><span><i style="background:var(--blush)"></i>${esc(t('stillBuy'))}</span><span><i style="background:var(--latte)"></i>${esc(t('free'))}</span></div></div>
  ${noPrice.length ? `<div class="warn">${esc(t('noPrice', {x: noPrice.map(i => tr(i, 'name')).join(', ')}))}</div>` : ''}
  ${left < 0 ? `<div class="warn">${esc(t('overCap', {c: CAP, x: eur(-left)}))}</div>` : ''}
  <div class="grid2">
    <div class="card"><div class="sec"><h2>${esc(t('bought'))}</h2></div><table><thead><tr><th>${esc(t('item'))}</th><th>${esc(t('by'))}</th><th class="n">${esc(t('paid'))}</th></tr></thead><tbody>${bought.map(i => row(i, eur(i.paid))).join('') || `<tr><td colspan="3" class="muted">${esc(t('nothingBought'))}</td></tr>`}</tbody><tfoot><tr><td>${esc(t('total'))}</td><td></td><td class="n">${eur(T.spent)}</td></tr></tfoot></table></div>
    <div class="card"><div class="sec"><h2>${esc(t('stillBuy'))}</h2></div><table><thead><tr><th>${esc(t('item'))}</th><th>${esc(t('who'))}</th><th class="n">${esc(t('planned'))}</th></tr></thead><tbody>${buy.map(i => row(i, i.plan ? eur(i.plan) : '–')).join('') || `<tr><td colspan="3" class="muted">${esc(t('allBought'))}</td></tr>`}</tbody><tfoot><tr><td>${esc(t('total'))}</td><td></td><td class="n">${eur(T.toBuy)}</td></tr></tfoot></table></div>
  </div>
  <div class="card" style="margin-top:18px"><div class="sec"><h2>${esc(t('saleDay'))}</h2><span class="sp muted small">${esc(t('drinks', {n: T.sales.length}))}</span>${T.sales.length ? `<button class="btn ghost" data-act="sreset" data-id="all" style="margin-left:10px">↺ ${esc(t('resetAll'))}</button>` : ''}</div>
    <div class="big" style="margin-bottom:10px"><div class="kpi"><small>${esc(t('takings'))}</small><b>${eur(T.take)}</b></div><div class="kpi"><small>${esc(t('profit'))}</small><b>${eur(T.take - T.spent)}</b></div><div class="kpi"><small>${esc(t('cashBox'))}</small><b>${eur(T.added + T.cash)}</b></div></div>
    <p class="muted small" style="margin:0 0 8px">${esc(t('cashNote', {c: eur(T.cash), w: eur(T.wero), f: eur(T.added)}))}</p>
    <table><tbody>${per.map(m => `<tr><td>${esc(m.name)} ${esc(m.size)}</td><td class="n">${m.n}</td><td class="n">${eur(m.rev)}</td><td class="n" style="width:44px">${m.n ? `<button class="x" data-act="sreset" data-id="${m.id}" title="${esc(t('resetOne', {x: m.name + ' ' + m.size}))}" aria-label="${esc(t('resetOne', {x: m.name + ' ' + m.size}))}">↺</button>` : ''}</td></tr>`).join('')}</tbody></table>
    <h3 style="margin:16px 0 6px">${esc(t('perFl'))}</h3><table><tbody>${M.byFlavour(T.sales).map(r => `<tr><td>${esc(KN[r.kind])} ${esc(r.f ? M.fname(r.kind, r.f, lang) : t('noFl'))}</td><td class="n">${r.n}${M.hasLf(r.kind) && r.lf ? ` <span class="muted small">(${r.lf} ${esc(t('lfS'))})</span>` : ''}</td><td class="n">${eur(r.rev)}</td></tr>`).join('')}</tbody></table></div>`;
}

const KN = {tea: 'Ice Tea', matcha: 'Matcha'};
// menu editor (Desk, Lucas only): prices per size, flavours (names in FR/EN/DE + supplement), lactose-free option. Every edit writes the whole menu.
function menuCard() {
  const v = x => esc(String(x ?? '').replace('.', lang === 'en' ? '.' : ','));
  const sizes = MENU.map(m => `<tr><td>${esc(m.name)}</td><td>${esc(m.size)}</td><td class="n"><span class="euro"><input class="in mi" data-menu="size/${m.id}" inputmode="decimal" value="${v(m.price.toFixed(2))}" aria-label="${esc(m.name + ' ' + m.size)}"></span></td></tr>`).join('');
  const fl = Object.keys(M.fl).map(k => `<h3 style="margin:16px 0 6px">${esc(KN[k])} · ${esc(t('flavours'))}</h3><table class="flt"><thead><tr><th>FR</th><th>EN</th><th>DE</th><th class="n">${esc(t('supp'))}</th><th></th></tr></thead><tbody>
    ${M.fl[k].map(f => `<tr>${['fr', 'en', 'de'].map(l => `<td><input class="in mi" data-menu="fl/${k}/${esc(f.id)}/${l}" value="${esc(f[l])}" aria-label="${esc(l)}"></td>`).join('')}
      <td class="n"><input class="in mi sm" data-menu="fl/${k}/${esc(f.id)}/add" inputmode="decimal" value="${v(f.add ? f.add.toFixed(2) : '0')}"></td>
      <td>${M.fl[k].length > 1 ? `<button class="x" data-act="flrm" data-k="${k}" data-id="${esc(f.id)}" title="${esc(t('rmFl'))}" aria-label="${esc(t('rmFl'))}">✕</button>` : ''}</td></tr>`).join('')}</tbody></table>
    <button class="btn ghost" data-act="fladd" data-k="${k}" style="margin-top:8px">${esc(t('addFl'))}</button>`).join('');
  const lf = `<h3 style="margin:16px 0 6px">${esc(t('lfT'))} <span class="muted small">· Matcha</span></h3><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
    <button class="btn ${M.lf.on ? '' : 'ghost'}" data-act="lftog">${esc(t(M.lf.on ? 'lfOn' : 'lfOff'))}</button>
    <label class="small muted">${esc(t('supp'))} <input class="in mi sm" data-menu="lf/add" inputmode="decimal" value="${v(M.lf.add ? M.lf.add.toFixed(2) : '0')}"></label></div>`;
  return `<div class="menued"><table><tbody>${sizes}</tbody></table>${fl}${lf}</div>`;
}
function saveMenu(change, what) { const m = M.toDb(); change(m); DB.set('menu', m); log('menu', {x: what}); toast(t('t_menu')); }

/* ---------- desk: Lucas's finance terminal (only shown to the RF profile) ---------- */
const SKU = {'tea-s': 'TEA-S', 'tea-l': 'TEA-L', 'matcha-s': 'MTC-S', 'matcha-l': 'MTC-L'};
// Recipe (bill of materials). pack = units in what was bought (from the material list), use = per drink.
// null = not known yet: shown as a gap, never guessed. Lucas overrides any cell; overrides live in finance/bom.
const BOM = {
  // cups: 350 ml paper cups (40 bought) for every size except the 500 ml tea. No 200 ml cups yet: add them here once bought
  unit: {matcha: 'g', milk: 'ml', sugar: 'g', tea: 'sach', papercups: 'pc', cups250: 'pc', cups500: 'pc', straws: 'pc'},
  pack: {matcha: 80, milk: 10000, sugar: 2000, tea: null, papercups: 40, cups250: 50, cups500: 50, straws: 100},
  use: {
    'tea-s':    {tea: .5, sugar: null, papercups: 1, straws: 1},
    'tea-l':    {tea: 1, sugar: null, cups500: 1, straws: 1},
    'matcha-s': {matcha: 1.1, milk: null, sugar: null, papercups: 1, straws: 1},
    'matcha-l': {matcha: 2, milk: null, sugar: null, papercups: 1, straws: 1}
  }
};
const BUCKET = 15 * 60000, NB = Math.round((SALE_END - SALE_START) / BUCKET);
const DK = {CMP: 'CM%', CASHD: 'CASH Δ', TKT: 'AVG TKT', MA: 'MA3', RR: 'RR/h', NET: 'NET P&L'};
const ING = Object.keys(BOM.unit), ingName = id => id === 'papercups' ? 'cups350' : id;

function deskData() {
  const T = totals(), F = S.finance || {}, ob = F.bom || {}, now = Date.now();
  const has = (o, a, b) => o && o[a] != null && (b === undefined || o[a][b] != null);
  const pack = id => has(ob.pack, id) ? +ob.pack[id] : BOM.pack[id];
  const use = (m, id) => has(ob.use, m, id) ? +ob.use[m][id] : BOM.use[m][id];
  const uc = {};
  ING.forEach(id => { const it = S.items[id], pr = !it ? null : it.paid != null ? +it.paid : it.plan != null ? +it.plan : null, pk = pack(id);
    uc[id] = pr == null || !pk ? null : pr / pk; });
  const sku = MENU.map(m => {
    const parts = [], gaps = []; let cogs = 0;
    ING.forEach(id => { const q = use(m.id, id); if (q === undefined || q === 0) return;
      if (q == null || uc[id] == null) { gaps.push(id); return; } const c = q * uc[id]; cogs += c; parts.push({id, q, c}); });
    const ss = T.sales.filter(s => s.m === m.id), n = ss.length, cash = ss.filter(s => s.pay === 'cash').length;
    const cm = m.price - cogs;
    return {...m, code: SKU[m.id] || m.id, parts, gaps, cogs, cm, cmp: cm / m.price, n, cash, wero: ss.filter(s => s.pay === 'wero').length, rev: ss.reduce((s, x) => s + (Number(x.price) || 0), 0)};
  });
  const committed = T.spent + T.toBuy, sold = T.sales.length;
  const eqMix = !sold, tkt = sold ? T.take / sold : MENU.reduce((s, m) => s + m.price, 0) / MENU.length;
  const bep = committed > 0 ? Math.ceil(committed / tkt - 1e-9) : 0;
  // 15-minute buckets across the sale window
  const b = Array(NB).fill(0); let oow = 0;
  T.sales.forEach(s => { const i = Math.floor((s.at - SALE_START) / BUCKET); if (s.at >= SALE_START && i < NB) b[i]++; else oow++; });
  const elapsed = now <= SALE_START ? 0 : now >= SALE_END ? NB : Math.ceil((now - SALE_START) / BUCKET);
  const done = now <= SALE_START ? 0 : now >= SALE_END ? NB : Math.floor((now - SALE_START) / BUCKET);
  const ma = b.map((_, i) => i < 2 ? null : (b[i] + b[i - 1] + b[i - 2]) / 3);
  const rr = done ? b.slice(Math.max(0, done - 4), done).reduce((s, x) => s + x, 0) / (Math.min(4, done) / 4) : null;
  const rec = F.recon && F.recon.counted != null ? +F.recon.counted : null, expCash = T.added + T.cash;
  const mUse = sku.reduce((s, k) => s + k.n * (use(k.id, 'matcha') || 0), 0), mPack = pack('matcha');
  return {T, F, sku, uc, pack, use, ob, committed, sold, eqMix, tkt, bep, b, oow, elapsed, done, ma, rr, rec, expCash,
    vr: rec == null ? null : rec - expCash, net: T.take - T.spent, mLeft: mPack ? mPack - mUse : null,
    unpriced: T.items.filter(i => i.status === 'ready' && i.paid == null && i.plan > 0)};
}

const sg = n => n == null || !isFinite(n) ? '—' : (n > 0 ? '+' : n < 0 ? '−' : '') + eur(Math.abs(n));
const pc = (n, d = 1) => n == null || !isFinite(n) ? '—' : (n * 100).toFixed(d).replace('-', '−') + '%';
const fx = (n, d = 2) => n == null || !isFinite(n) ? '—' : (+n).toFixed(d);

function deskReviews(D) {
  const R = [], add = (c, x) => R.push({c, x});
  const cp = D.committed / CAP;
  if (cp > 1) add('dn', `CAP BREACH ${pc(cp)} — over by ${eur(D.committed - CAP)}, cut a buy`);
  else if (cp > .9) add('dn', `COMMIT ${pc(cp)} OF CAP — freeze discretionary buys, ${eur(CAP - D.committed)} headroom`);
  else add('up', `COMMIT ${pc(cp)} OF CAP — ${eur(CAP - D.committed)} headroom`);
  if (D.unpriced.length) add('dn', `UNPRICED ×${D.unpriced.length}: ${D.unpriced.map(i => tr(i, 'name')).join(', ')} — spend understated`);
  const gap = [...new Set(D.sku.flatMap(k => k.gaps))];
  if (gap.length) add('nt', `BOM GAP: ${gap.map(g => g.toUpperCase()).join('·')} — COGS is a floor, CM a ceiling`);
  // rank by € margin per cup, not %: a customer buys one cup, so the bigger € margin is the one to push
  const by = [...D.sku].sort((a, b) => b.cm - a.cm), hi = by[0], lo = by[by.length - 1];
  if (hi && lo && hi !== lo) add('up', `${hi.code} CM ${fx(hi.cm)}/u (${pc(hi.cmp, 0)}) vs ${lo.code} ${fx(lo.cm)}/u — upsell ${hi.code}`);
  if (D.sold) {
    if (D.T.take >= D.committed) add('up', `BEP CLEARED — ${D.sold}u sold vs ${D.bep}u needed, NET ${sg(D.net)}`);
    else add('nt', `BEP ${D.bep}u @ ${D.tkt.toFixed(2)} AVG TKT — ${D.sold}u done, ${Math.max(0, D.bep - D.sold)}u to go`);
  } else add('nt', `BEP ${D.bep}u @ ${D.tkt.toFixed(2)} AVG TKT (MIX=EQ, no prints yet)`);
  const i = D.done - 1;
  if (i >= 3 && D.ma[i] != null && D.ma[i - 1]) { const ch = D.b[i] / D.ma[i - 1] - 1;
    add(ch >= 0 ? 'up' : 'dn', `VEL ${ch >= 0 ? '+' : '−'}${Math.abs(ch * 100).toFixed(0)}% vs MA3 at ${bucketLabel(i)} (${D.b[i]}u vs ${D.ma[i - 1].toFixed(1)})`); }
  if (D.rr && D.T.take < D.committed && D.elapsed < NB) add('nt', `RR ${D.rr.toFixed(1)}u/h — ETA BEP ${((D.bep - D.sold) / D.rr).toFixed(1)}h`);
  if (D.sold) { const cs = D.T.cash / D.T.take; add('nt', `TND ${pc(cs, 0)} CASH / ${pc(1 - cs, 0)} WERO`); }
  if (D.vr != null) add(Math.abs(D.vr) > .5 ? 'dn' : 'up', Math.abs(D.vr) > .5 ? `CASH Δ ${sg(D.vr)} OUTSIDE ±€0.50 — recount with 2nd person` : `CASH Δ ${sg(D.vr)} — box reconciles`);
  if (D.mLeft != null && D.use('matcha-l', 'matcha')) add(D.mLeft < 10 ? 'dn' : 'nt', `INV MATCHA ${fx(D.mLeft, 1)}g ≈ ${Math.floor(Math.max(0, D.mLeft) / D.use('matcha-l', 'matcha'))} MTC-L left`);
  return R.slice(0, 7);
}
const bucketLabel = i => new Date(SALE_START + i * BUCKET).toLocaleTimeString('en-GB', {timeZone: 'Europe/Luxembourg', hour: '2-digit', minute: '2-digit'});

const CATC = {ing: '#5e8c31', serve: '#d98f86', prep: '#c9a27e', money: '#f6cfa6', stand: '#e0679f', hyg: '#86ad3e'};
const SKUC = {'tea-s': '#c9a27e', 'tea-l': '#8a5a33', 'matcha-s': '#86ad3e', 'matcha-l': '#2b4a32'};
if (!ui.plan) ui.plan = ls.get('sip-plan', Object.fromEntries(MENU.map(m => [m.id, 10])));
const setPlan = (id, v) => { ui.plan[id] = Math.max(0, Math.min(999, Math.round(v) || 0)); ls.set('sip-plan', ui.plan); };
function desk() {
  const D = deskData(), G = ui.gloss, now = Date.now();
  const L = c => `<span class="k" title="${esc(t('g_' + c))}">${esc(DK[c] || c)}</span>${G ? `<em class="gm">${esc(t('g_' + c))}</em>` : ''}`;
  const cls = n => n > 0 ? 'up' : n < 0 ? 'dn' : '';
  const cp = D.committed / CAP;
  const card = (title, body, x = '') => `<section class="card dc ${x}"><div class="dt-h">${title}</div>${body}</section>`;
  // ticker chips
  const tk = [
    ['COMMIT', pc(cp), cp > .9 ? 'dn' : 'up'], ['NET', sg(D.net), cls(D.net)], ['BEP', D.bep + 'u', ''], ['TKT', fx(D.tkt), ''],
    ...D.sku.map(k => [null, `${k.code} CM ${fx(k.cm)}${k.gaps.length ? '*' : ''}`, cls(k.cm)]),
    ['CASHD', sg(D.vr), D.vr == null ? '' : Math.abs(D.vr) > .5 ? 'dn' : 'up'], ['INV', D.mLeft == null ? '—' : fx(D.mLeft, 1) + 'g matcha', '']
  ].map(([k, v, c]) => `<span class="ti">${k ? `<b>${esc(DK[k] || k)}</b>` : ''}<i class="${c}">${esc(v)}</i></span>`).join('');
  // 1 · cap gauge
  const pt = f => { const a = Math.PI * (1 - Math.min(1, Math.max(0, f))); return [100 + 80 * Math.cos(a), 100 - 80 * Math.sin(a)]; };
  const arc = 'M20 100 A80 80 0 0 1 180 100', [tx1, ty1] = pt(.9);
  const gauge = `<svg viewBox="0 0 200 122" class="gauge${cp > .9 ? ' hot' : ''}" role="img" aria-label="${esc(pc(cp))}">
    <path d="${arc}" pathLength="100" class="g0"/><path d="${arc}" pathLength="100" class="g2" stroke-dasharray="${Math.min(100, cp * 100)} 100"/><path d="${arc}" pathLength="100" class="g1" stroke-dasharray="${Math.min(100, D.T.spent / CAP * 100)} 100"/>
    <line x1="${tx1}" y1="${ty1}" x2="${100 + (tx1 - 100) * 1.16}" y2="${100 + (ty1 - 100) * 1.16}" class="gt"/>
    <text x="100" y="86" class="gv">${esc(pc(cp, 1))}</text><text x="100" y="108" class="gs">${esc(eur(D.committed))} / ${esc(eur(CAP))}</text></svg>
    <div class="lg"><span><i style="background:var(--tea)"></i>Spent ${esc(eur(D.T.spent))}</span><span><i style="background:var(--tea-l)"></i>Still to buy ${esc(eur(D.T.toBuy))}</span><span><i style="background:var(--pink)"></i>90%</span></div>`;
  const kp = `<div class="kp">
    <div><small>${L('NET')}</small><b class="${cls(D.net)}">${esc(sg(D.net))}</b><span>${esc(eur(D.T.take))} − ${esc(eur(D.T.spent))}</span></div>
    <div><small>${L('BEP')}</small><b>${D.bep}<u> drinks</u></b><span>${Math.max(0, D.bep - D.sold)} to go${D.eqMix ? ' · equal mix' : ''}</span></div>
    <div><small>${L('RR')}</small><b>${D.rr == null ? '—' : fx(D.rr, 1)}</b><span>${D.rr && D.bep > D.sold && D.elapsed < NB ? 'break-even in ' + fx((D.bep - D.sold) / D.rr, 1) + ' h' : 'drinks / hour'}</span></div>
    <div><small>${L('TKT')}</small><b>${esc(eur(D.tkt))}</b><span>${D.eqMix ? 'menu average' : D.sold + ' sold'}</span></div></div>`;
  // 2 · takings vs break-even (cumulative, with projection at the current pace)
  const W = PHONE.matches ? 360 : 600, H = PHONE.matches ? 230 : 210, l = 40, r = 10, tp = 14, bt = 26, span = SALE_END - SALE_START;
  const ins = D.T.sales.filter(s => s.at >= SALE_START && s.at <= SALE_END).sort((a, b) => a.at - b.at);
  let cum = 0; const steps = [[SALE_START, 0]]; ins.forEach(s => { steps.push([s.at, cum]); cum += Number(s.price) || 0; steps.push([s.at, cum]); });
  const tEnd = Math.min(Math.max(now, SALE_START), SALE_END); if (ins.length) steps.push([Math.max(tEnd, ins.at(-1).at), cum]);
  const revRate = D.done ? ins.filter(s => s.at >= SALE_START + (D.done - Math.min(4, D.done)) * BUCKET && s.at < SALE_START + D.done * BUCKET).reduce((a, s) => a + (Number(s.price) || 0), 0) / (Math.min(4, D.done) / 4) : 0;
  const proj = now > SALE_START && now < SALE_END && revRate ? cum + revRate * (SALE_END - now) / 3600000 : null;
  const ym = Math.max(10, D.committed, cum, proj || 0) * 1.12, TX = x => l + (x - SALE_START) / span * (W - l - r), TY = v => H - bt - v / ym * (H - bt - tp);
  const cross = ins.length && cum >= D.committed ? (() => { let c = 0; for (const s of ins) { c += Number(s.price) || 0; if (c >= D.committed) return s.at; } })() : null;
  const ticks = [0, 1, 2, 3, 4].map(h => SALE_START + h * 3600000 + 5 * 60000).filter(x => x <= SALE_END);
  const cumChart = `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Takings vs break-even">
    ${[0, .5, 1].map(f => `<line x1="${l}" x2="${W - r}" y1="${TY(ym / 1.12 * f)}" y2="${TY(ym / 1.12 * f)}" class="grid"/><text x="${l - 6}" y="${TY(ym / 1.12 * f) + 4}" class="ax" text-anchor="end">${Math.round(ym / 1.12 * f)}</text>`).join('')}
    ${ticks.map(x => `<text x="${TX(x)}" y="${H - 8}" class="ax" text-anchor="middle">${new Date(x).toLocaleTimeString('en-GB', {timeZone: 'Europe/Luxembourg', hour: '2-digit', minute: '2-digit'})}</text>`).join('')}
    <line x1="${l}" x2="${W - r}" y1="${TY(D.committed)}" y2="${TY(D.committed)}" class="bep"/><text x="${W - r}" y="${TY(D.committed) - 6}" class="bepl" text-anchor="end">break-even ${esc(eur(D.committed))}</text>
    ${ins.length ? `<polygon points="${steps.map(([x, y]) => `${TX(x).toFixed(1)},${TY(y).toFixed(1)}`).join(' ')} ${TX(steps.at(-1)[0]).toFixed(1)},${TY(0)}" class="cuma"/><polyline points="${steps.map(([x, y]) => `${TX(x).toFixed(1)},${TY(y).toFixed(1)}`).join(' ')}" class="cum"/>` : ''}
    ${proj != null ? `<line x1="${TX(now)}" y1="${TY(cum)}" x2="${TX(SALE_END)}" y2="${TY(proj)}" class="proj"/><text x="${TX(SALE_END) - 4}" y="${TY(proj) - 8}" class="projl" text-anchor="end">pace → ${esc(eur(proj))}</text>` : ''}
    ${cross ? `<circle cx="${TX(cross)}" cy="${TY(D.committed)}" r="6" class="crs"/>` : ''}
    ${!ins.length ? `<text x="${(W + l) / 2}" y="${H / 2}" class="np" text-anchor="middle">No sales yet · opens Thu 08:55</text>` : ''}</svg>`;
  // 3 · sales speed per 15 min (bars + dotted moving average)
  const ymax = Math.max(4, ...D.b), n = D.elapsed || 0, bw = (W - l - r) / NB;
  const X = i => l + (i + .5) * bw, Y = v => H - bt - v / ymax * (H - bt - tp);
  const mpts = D.ma.slice(0, n).map((v, i) => v == null ? null : `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).filter(Boolean).join(' ');
  const vel = `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Sales speed">
    ${[0, Math.round(ymax / 2), ymax].map(v => `<line x1="${l}" x2="${W - r}" y1="${Y(v)}" y2="${Y(v)}" class="grid"/><text x="${l - 6}" y="${Y(v) + 4}" class="ax" text-anchor="end">${v}</text>`).join('')}
    ${D.b.map((v, i) => `${i % 4 === 0 ? `<text x="${X(i)}" y="${H - 8}" class="ax" text-anchor="middle">${bucketLabel(i)}</text>` : ''}${i < n ? `<rect x="${(X(i) - bw * .36).toFixed(1)}" y="${Y(v).toFixed(1)}" width="${(bw * .72).toFixed(1)}" height="${(H - bt - Y(v)).toFixed(1)}" rx="4" class="${i === D.done ? 'bar now' : 'bar'}"><title>${bucketLabel(i)} · ${v}</title></rect>` : ''}`).join('')}
    ${mpts ? `<polyline points="${mpts}" class="ma"/>` : ''}
    ${!D.b.some(Boolean) ? `<text x="${(W + l) / 2}" y="${H / 2}" class="np" text-anchor="middle">No sales in the sale window yet</text>` : ''}</svg>`;
  // 4 · mix + payment
  const mx = Math.max(1, ...D.sku.map(k => k.n)), cs = D.T.take ? D.T.cash / D.T.take : 0;
  const mix = D.sku.map(k => `<div class="hb"><span class="nm"><i style="background:${SKUC[k.id]}"></i>${esc(k.name)} ${esc(k.size)}</span><span class="tr2"><i class="c" style="width:${k.cash / mx * 100}%"></i><i class="w" style="width:${k.wero / mx * 100}%"></i></span><span class="v">${k.n} · ${esc(eur(k.rev))}</span></div>`).join('')
    + `<div class="hb tot"><span class="nm">${L('TND')}</span><span class="tr2"><i class="c" style="width:${cs * 100}%"></i><i class="w" style="width:${D.T.take ? (1 - cs) * 100 : 0}%"></i></span><span class="v">${pc(cs, 0)} / ${D.T.take ? pc(1 - cs, 0) : '—'}</span></div>
    <div class="lg"><span><i style="background:var(--matcha)"></i>Cash ${esc(eur(D.T.cash))}</span><span><i style="background:var(--peach)"></i>Wero ${esc(eur(D.T.wero))}</span></div>`;
  // 4b · flavour mix (from the same sales; supplements show in the revenue)
  const fr = M.byFlavour(D.T.sales), fmx = Math.max(1, ...fr.map(r => r.n));
  const flmix = fr.map(r => `<div class="hb"><span class="nm"><i style="background:${r.kind === 'tea' ? 'var(--tea-l)' : 'var(--matcha)'}"></i>${esc(KN[r.kind])} ${esc(r.f ? M.fname(r.kind, r.f, 'en') : 'not recorded')}</span><span class="tr2"><i class="c" style="width:${r.cash / fmx * 100}%"></i><i class="w" style="width:${r.wero / fmx * 100}%"></i></span><span class="v">${r.n}${r.lf ? ` (${r.lf} LF)` : ''} · ${esc(eur(r.rev))}</span></div>`).join('');
  // 5 · price split into cost and margin, per drink
  const pmax = Math.max(...MENU.map(m => m.price));
  const split = D.sku.map(k => `<div class="hb"><span class="nm">${esc(k.code)}</span><span class="tr2 big"><i class="cost${k.gaps.length ? ' gap' : ''}" style="width:${k.cogs / pmax * 100}%"></i><i class="mrg" style="width:${Math.max(0, k.cm) / pmax * 100}%"></i></span><span class="v">${esc(eur(k.cm))} · ${pc(k.cmp, 0)}</span></div>`).join('')
    + `<div class="lg"><span><i style="background:var(--blush-d)"></i>Cost per cup</span><span><i style="background:var(--matcha)"></i>Margin</span><span><i class="hatch"></i>Recipe incomplete</span></div>`;
  const ue = D.sku.map(k => `<tr class="tap" data-act="drow" data-id="${k.id}"><td><b>${esc(k.code)}</b></td><td class="n">${esc(eur(k.price))}</td><td class="n">${fx(k.cogs, 3)}${k.gaps.length ? '<sup>+?</sup>' : ''}</td><td class="n ${cls(k.cm)}">${fx(k.cm)}</td><td class="n">${pc(k.cmp)}</td><td class="n">${k.n}</td><td class="n">${esc(eur(k.rev))}</td></tr>
    ${ui.deskRow === k.id ? `<tr class="fm"><td colspan="7">COGS = ${k.parts.map(p => `${ingName(p.id)} ${fx(p.q, 2)} ${BOM.unit[p.id]} × ${fx(D.uc[p.id], 4)}`).join(' + ') || '0'} = <b>${fx(k.cogs, 3)}</b>${k.gaps.length ? ` · missing: ${k.gaps.map(ingName).join(', ')}` : ''}</td></tr>` : ''}`).join('');
  // 6 · where the money went: donut by category + spend by owner
  const catAmt = CATS.map(c => ({c, v: D.T.items.filter(i => (CATS.includes(i.cat) ? i.cat : 'stand') === c).reduce((s, i) => s + (i.paid != null ? +i.paid || 0 : i.status === 'buy' ? +i.plan || 0 : 0), 0)})).filter(x => x.v > 0);
  const ctot = catAmt.reduce((s, x) => s + x.v, 0); let acc = 0;
  const donut = `<div class="donut"><svg viewBox="0 0 120 120" role="img" aria-label="Spend by category"><circle cx="60" cy="60" r="44" class="d0"/>
    ${catAmt.map(x => { const f = x.v / (ctot || 1), seg = `<circle cx="60" cy="60" r="44" pathLength="100" stroke="${CATC[x.c]}" stroke-dasharray="${Math.max(0, f * 100 - .8)} 100" stroke-dashoffset="${-acc * 100}" class="d1"><title>${esc(t('c_' + x.c))} ${esc(eur(x.v))}</title></circle>`; acc += f; return seg; }).join('')}
    <text x="60" y="58" class="dv">${esc(eur(ctot))}</text><text x="60" y="74" class="ds">committed</text></svg>
    <div class="dl">${catAmt.sort((a, b) => b.v - a.v).map(x => `<div><i style="background:${CATC[x.c]}"></i><span>${esc(t('c_' + x.c))}</span><b>${esc(eur(x.v))}</b><small>${pc(x.v / (ctot || 1), 0)}</small></div>`).join('') || `<div class="muted">Nothing priced yet</div>`}</div></div>`;
  const own = P.map(p => ({p, paid: D.T.items.filter(i => i.who === p.id).reduce((s, i) => s + (+i.paid || 0), 0), open: D.T.items.filter(i => i.who === p.id && i.status === 'buy' && i.paid == null).reduce((s, i) => s + (+i.plan || 0), 0)})).filter(x => x.paid + x.open > 0);
  const omax = Math.max(1, ...own.map(x => x.paid + x.open));
  const owners = own.map(x => `<div class="hb"><span class="nm">${av(x.p.id, 'xs')}${esc(x.p.name)}</span><span class="tr2"><i style="width:${x.paid / omax * 100}%;background:var(--tea)"></i><i style="width:${x.open / omax * 100}%;background:var(--tea-l)"></i></span><span class="v">${esc(eur(x.paid))}${x.open ? ` + ${esc(eur(x.open))}` : ''}</span></div>`).join('')
    + `<div class="lg"><span><i style="background:var(--tea)"></i>Paid (reimburse Fri)</span><span><i style="background:var(--tea-l)"></i>Still to buy</span></div>`;
  // 7 · what-if planner: how many of each drink → takings, profit, stock check
  const pl = ui.plan, pq = id => +pl[id] || 0, pn = MENU.reduce((s, m) => s + pq(m.id), 0);
  const prev = MENU.reduce((s, m) => s + pq(m.id) * m.price, 0), pprof = prev - D.committed;
  const need = ING.map(id => ({id, need: MENU.reduce((s, m) => { const q = D.use(m.id, id); return s + (q ? q * pq(m.id) : 0); }, 0), have: D.pack(id), unk: MENU.some(m => pq(m.id) && D.use(m.id, id) === null)})).filter(x => x.need > 0 || x.unk);
  const planner = `<div class="pl">${MENU.map(m => `<div class="pst"><span class="nm"><i style="background:${SKUC[m.id]}"></i>${esc(m.name)} ${esc(m.size)}<small>${esc(eur(m.price))}</small></span>
      <button class="sb" data-act="plan" data-id="${m.id}" data-d="-5" aria-label="−5">−5</button><button class="sb" data-act="plan" data-id="${m.id}" data-d="-1" aria-label="−1">−</button>
      <input class="pin" id="plan-${m.id}" data-plan="${m.id}" inputmode="numeric" value="${pq(m.id)}" aria-label="${esc(m.name + ' ' + m.size)}">
      <button class="sb" data-act="plan" data-id="${m.id}" data-d="1" aria-label="+1">+</button><button class="sb" data-act="plan" data-id="${m.id}" data-d="5" aria-label="+5">+5</button></div>`).join('')}
    <div class="pa"><button class="chip" data-act="planset" data-id="sold">Use sold so far</button><button class="chip" data-act="planset" data-id="bep">Just break even</button><button class="chip" data-act="planset" data-id="zero">Reset</button></div></div>
    <div class="po"><div><small>Drinks</small><b>${pn}</b></div><div><small>Takings</small><b>${esc(eur(prev))}</b></div><div class="${pprof >= 0 ? 'ok' : 'bad'}"><small>Profit</small><b>${esc(sg(pprof))}</b></div></div>
    <div class="pbar"><span style="width:${Math.min(100, prev / Math.max(prev, D.committed, 1) * 100)}%"></span><i style="left:${Math.min(100, D.committed / Math.max(prev, D.committed, 1) * 100)}%"></i></div>
    <div class="small muted" style="margin:2px 0 12px">Takings bar · the pink line is break-even (${esc(eur(D.committed))})</div>
    <div class="dt-h sm">Enough stock?</div>${need.map(x => { const f = x.have ? x.need / x.have : 0, over = x.have && x.need > x.have;
      return `<div class="hb"><span class="nm">${esc(ingName(x.id))}</span><span class="tr2"><i style="width:${Math.min(100, f * 100)}%;background:${over ? 'var(--pink)' : 'var(--matcha)'}"></i></span><span class="v ${over ? 'dn' : ''}">${x.unk ? '? recipe' : `${fx(x.need, x.need % 1 ? 1 : 0)} / ${x.have ?? '?'} ${BOM.unit[x.id]}`}${over ? ' · short' : ''}</span></div>`; }).join('') || '<div class="muted small">Add some drinks above.</div>'}`;
  // 8 · review, recipe, cash check
  const rv = deskReviews(D);
  const cell = (path, val, def) => `<input class="bin" data-bom="${path}" id="bom-${path.replace(/\//g, '-')}" inputmode="decimal" value="${val == null ? '' : esc(val)}" placeholder="${def == null ? '?' : esc(def)}" autocomplete="off">`;
  const ov = (m, id) => D.ob.use && D.ob.use[m] && D.ob.use[m][id] != null ? D.ob.use[m][id] : null;
  const bom = ING.map(id => `<tr><td><b>${ingName(id)}</b> <small class="muted">${BOM.unit[id]}</small></td><td>${cell('pack/' + id, D.ob.pack && D.ob.pack[id] != null ? D.ob.pack[id] : null, BOM.pack[id])}</td><td class="n">${fx(D.uc[id], 4)}</td>
    ${MENU.map(m => `<td>${cell('use/' + m.id + '/' + id, ov(m.id, id), BOM.use[m.id][id] === undefined ? 0 : BOM.use[m.id][id])}</td>`).join('')}</tr>`).join('');
  const clock = new Date().toLocaleTimeString('en-GB', {timeZone: 'Europe/Luxembourg', hour: '2-digit', minute: '2-digit'});
  return `<section class="hello"><div><h1>Desk</h1><p>${esc(role(me))} · ${clock} · ${D.sold} sold${D.oow ? ` · ${D.oow} outside sale hours` : ''}</p></div>
    <button class="btn ghost q${G ? ' on' : ''}" data-act="gloss" aria-pressed="${!!G}" style="align-self:end">${G ? 'Hide meanings' : '? Meanings'}</button></section>
  <div class="desk">
  <div class="tape"><div class="tr">${tk}${tk}</div></div>
  <div class="dg">
    ${card(`Spending cap <span class="muted">· ${L('COMMIT')} / ${L('CAP')}</span>`, gauge)}
    ${card('Key numbers', kp)}
    ${card(`Takings vs break-even <span class="muted">· ${D.T.take >= D.committed && D.sold ? 'cleared ✓' : esc(eur(Math.max(0, D.committed - D.T.take))) + ' to go'}</span>`, cumChart, 'wide')}
    ${card(`Sales speed <span class="muted">· ${L('VEL')} per 15 min · dotted = ${L('MA')}</span>`, vel, 'wide')}
    ${card(`Drink mix <span class="muted">· ${L('MIX')}</span>`, mix)}
    ${card('Flavour mix <span class="muted">· sales per flavour</span>', flmix)}
    ${card(`Price split <span class="muted">· ${L('COGS')} vs ${L('CM')}</span>`, split)}
    ${card(`Unit economics <span class="muted">· tap a row for the formula</span>`, `<div class="sx"><table class="ut"><thead><tr><th></th><th class="n">${L('PX')}</th><th class="n">${L('COGS')}</th><th class="n">${L('CM')}</th><th class="n">${L('CMP')}</th><th class="n">${L('Q')}</th><th class="n">${L('REV')}</th></tr></thead><tbody>${ue}</tbody></table></div>`, 'wide')}
    ${card('Where the money went', donut)}
    ${card('Spend by owner', owners)}
    ${card('What-if planner <span class="muted">· only on this iPad</span>', planner, 'wide')}
    ${card('Desk review', `<ul class="rv">${rv.map(x => `<li class="${x.c}"><i>${x.c === 'up' ? '▲' : x.c === 'dn' ? '▼' : '●'}</i>${esc(x.x)}</li>`).join('')}</ul>`)}
    ${card(`Cash check <span class="muted">· ${L('CASHD')}</span>`, `<div class="rc"><span>Cash added (not sales)</span><b>${esc(eur(D.T.added))}</b><span>+ cash sales</span><b>${esc(eur(D.T.cash))}</b><span>= should be in the box</span><b>${esc(eur(D.expCash))}</b></div>
      <label class="rcin"><span>Counted</span><span class="euro"><input class="in" id="deskCount" data-recon="1" inputmode="decimal" value="${D.rec == null ? '' : esc(D.rec)}" placeholder="0.00" autocomplete="off"></span></label>
      <div class="rcv ${D.vr == null ? '' : Math.abs(D.vr) > .5 ? 'dn' : 'up'}">${D.vr == null ? 'Type the counted cash to check the box' : `${L('VAR')} ${esc(sg(D.vr))} · ${pc(D.vr / D.expCash)} · ${Math.abs(D.vr) > .5 ? 'recount with a 2nd person' : 'box is right ✓'}`}</div>`)}
    ${card(`Menu &amp; flavours <span class="muted">· the till, the customer display and finance all follow · old sales keep their price</span>`, menuCard(), 'wide')}
    ${card(`Recipe <span class="muted">· ${L('BOM')} · grey = default, ? = unknown, clear a box to reset</span>`, `<div class="sx"><table class="ut bom"><thead><tr><th></th><th>Pack</th><th class="n">€/unit</th>${MENU.map(m => `<th>${esc(SKU[m.id])}</th>`).join('')}</tr></thead><tbody>${bom}</tbody></table></div>`, 'wide')}
  </div></div>`;
}
document.addEventListener('change', ev => {
  const el = ev.target;
  if (el.dataset.bom) { const v = el.value.trim(), n = num(v), p = 'finance/bom/' + el.dataset.bom; if (v === '' || n == null) DB.remove(p); else DB.set(p, n); }
  if (el.dataset.plan) { setPlan(el.dataset.plan, num(el.value)); render(); }
  if (el.dataset.menu) { const [kind, a, b, c] = el.dataset.menu.split('/'), raw = el.value.trim();
    if (kind === 'size' && raw === '') { const m = SIP_MENU.find(x => x.id === a); saveMenu(d => { delete d[a]; }, `${m.name} ${m.size} → ${eur(m.price)}`); return; } // empty box = back to the default price
    if (kind === 'size' || c === 'add' || kind === 'lf') { const n = raw === '' ? 0 : num(raw);
      if (n == null || n < 0 || n > 50 || (kind === 'size' && !n)) { toast(t('t_badPrice')); render(); return; }
      if (kind === 'size') { const m = MENU.find(x => x.id === a); saveMenu(d => { d[a] = {...d[a], price: n, at: Date.now(), by: me}; }, `${m.name} ${m.size} → ${eur(n)}`); }
      else if (kind === 'lf') saveMenu(d => { d.lf.add = n; }, `${t('lfT')} +${eur(n)}`);
      else saveMenu(d => { d.flavours[a][b].add = n; }, `${KN[a]} ${M.fname(a, b, lang)} +${eur(n)}`); }
    else if (raw) saveMenu(d => { d.flavours[a][b][c] = raw; }, `${KN[a]} ${raw}`);
    else render();
    return; }
  if (el.dataset.recon) { const v = el.value.trim(), n = num(v); if (v === '' || n == null) DB.remove('finance/recon'); else DB.set('finance/recon', {counted: n, at: Date.now(), by: me}); }
});

/* ---------- who am I ---------- */
function pick() {
  $('#app').innerHTML = '';
  let el = document.querySelector('.pick'); if (!el) { el = document.createElement('div'); el.className = 'pick'; document.body.appendChild(el); }
  el.innerHTML = `<div class="in2"><img class="biglogo" src="img/logo-mark.jpg" alt="Sip Society · your daily dose of good sips."><h1>${esc(t('pickTitle'))}</h1><p>${esc(t('pickSub'))}</p>
    <div class="people stag">${P.map((p, i) => `<button class="person" style="--i:${i}" data-act="iam" data-id="${p.id}">${av(p.id, 'lg')}<b>${esc(p.name)}</b><small>${esc(role(p.id))}</small></button>`).join('')}</div>
    <div class="seg" style="margin-top:26px">${Object.keys(I18N).map(l => `<button class="${l === lang ? 'on' : ''}" data-act="lang" data-id="${l}">${l.toUpperCase()}</button>`).join('')}</div></div>`;
}

/* ---------- sheets ---------- */
let sheetOpen = null;
function openSheet(html, kind) { const fresh = sheetOpen !== kind; $('#sheetBody').innerHTML = html; sheetOpen = kind; $('#sheet').classList.add('open'); $('#scrim').classList.add('open'); if (fresh) $('#sheet').scrollTop = 0; }
function closeSheet() { sheetOpen = null; $('#sheet').classList.remove('open'); $('#scrim').classList.remove('open'); }
let edit = null;
function itemSheet(id) {
  if (id && !S.items[id]) return;
  const it = id ? {...S.items[id], id} : {id: null, name: '', qty: '', cat: 'ing', status: 'buy', plan: null, paid: null, who: me, note: '', img: ''};
  const shownName = id ? tr(it, 'name') : '', shownNote = id ? tr(it, 'note') : '';
  edit = {...it, name: shownName, note: shownNote, shownName, shownNote, origStatus: it.status, origPaid: it.paid};
  sheetOpen = null; drawItem();
}
function drawItem() {
  const e = edit, showPaid = e.paid != null || (e.status === 'ready' && (e.origStatus === 'buy' || e.plan > 0));
  const sub = k => t(k === 'buy' ? 'sub_buy' : k === 'home' ? 'sub_home' : e.origStatus === 'buy' ? 'sub_bought' : 'sub_ready');
  openSheet(`
    <div class="hero"><img src="${esc(imgSrc(e))}" alt="">
      <div style="flex:1"><input class="in" id="eName" value="${esc(e.name)}" placeholder="${esc(t('name'))}" style="font-size:22px;font-weight:800;height:56px;width:100%">
      <div class="row" style="margin-top:8px"><input class="in" id="eQty" value="${esc(e.qty)}" placeholder="${esc(t('qty'))}" style="flex:1"><label class="btn ghost" style="display:grid;place-items:center">${esc(t('photo'))}<input type="file" accept="image/*" id="ePhoto" hidden></label></div></div></div>
    <span class="lbl">${esc(t('status'))}</span>
    <div class="statusbtns">${STATS.map(k => `<button class="sbtn ${k}${e.status === k ? ' on' : ''}" data-act="estat" data-id="${k}">${esc(t('s_' + k))}<small>${esc(sub(k))}</small></button>`).join('')}</div>
    ${showPaid || e.status === 'buy' ? `<span class="lbl">${esc(t(e.status === 'buy' ? 'planned' : 'cost'))}</span>
      <div class="row" style="flex-wrap:wrap"><div class="euro"><input class="in" id="ePrice" inputmode="decimal" value="${esc(e.status === 'buy' ? (e.plan ?? '') : (e.paid ?? ''))}" placeholder="0.00"></div>
      ${e.status !== 'buy' && e.plan ? `<span class="muted small">${esc(t('plannedX', {x: eur(e.plan)}))}</span>` : ''}</div>` : ''}
    ${e.status !== 'buy' ? rcptBlock(e) : ''}
    <span class="lbl">${esc(t('who'))}</span>
    <div class="who">${P.map(p => `<button class="${e.who === p.id ? 'on' : ''}" data-act="ewho" data-id="${p.id}">${av(p.id, 'sm')}${esc(p.name)}</button>`).join('')}<button class="${!e.who ? 'on' : ''}" data-act="ewho" data-id="" style="padding:0 16px">${esc(t('nobody'))}</button></div>
    ${e.id ? '' : `<span class="lbl">${esc(t('cat'))}</span>
    <div class="who">${CATS.map(k => `<button class="${e.cat === k ? 'on' : ''}" data-act="ecat" data-id="${k}" style="padding:0 16px">${esc(t('c_' + k))}</button>`).join('')}</div>`}
    <span class="lbl">${esc(t('note'))}</span><textarea class="in" id="eNote" style="width:100%" placeholder="${esc(t('notePh2'))}">${esc(e.note || '')}</textarea>
    <div class="acts">${e.id ? `<button class="del" data-act="edel">${esc(t(ui.delArm ? 'delAgain' : 'del'))}</button>` : ''}<span class="sp"></span><button class="btn ghost" data-act="close">${esc(t('cancel'))}</button><button class="btn" data-act="esave">${esc(t('save'))}</button></div>`, 'item');
}
// receipts: one photo can cover several items (one shop trip), each item points to it with rc
function rcptBlock(e) {
  const R_ = S.receipts || {}, mine = e.rc && R_[e.rc], others = Object.entries(R_).filter(([k]) => k !== e.rc).sort((a, b) => b[1].at - a[1].at);
  return `<span class="lbl">${esc(t('rcpt'))}</span><div class="rcpt">
    ${mine ? `<button class="rthumb" data-act="rview" data-id="${esc(e.rc)}"><img src="${esc(mine.src)}" alt=""></button><button class="btn ghost" data-act="runlink">${esc(t('rcptOff'))}</button>`
      : `<label class="btn ghost">🧾 ${esc(t('rcptAdd'))}<input type="file" accept="image/*" id="eRcpt" hidden></label>`}
    ${!mine && others.length ? `<span class="muted small" style="flex-basis:100%">${esc(t('rcptPick'))}</span>${others.slice(0, 6).map(([k, r]) => `<button class="rthumb sm" data-act="rpick" data-id="${esc(k)}"><img src="${esc(r.src)}" alt=""></button>`).join('')}` : ''}</div>`;
}
function viewRcpt(id) {
  const r = (S.receipts || {})[id]; if (!r) return;
  const used = Object.values(S.items).filter(i => i.rc === id).map(i => tr(i, 'name'));
  const o = document.createElement('div'); o.className = 'rview'; o.innerHTML = `<div class="rv-top"><span>${esc(used.join(' · ') || t('rcpt'))}</span><button class="btn" data-rclose>${esc(t('done'))}</button></div><div class="rv-img"><img src="${esc(r.src)}" alt=""></div>`;
  o.addEventListener('click', ev => { if (ev.target.closest('[data-rclose]') || ev.target === o) o.remove(); }); document.body.appendChild(o);
}
function rcptPhoto(file) { return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => { const im = new Image(); im.onload = () => { const k = Math.min(1, 1400 / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); ok(c.toDataURL('image/jpeg', .7)); }; im.onerror = no; im.src = r.result; }; r.onerror = no; r.readAsDataURL(file); }); }
function grabEdit() { const v = id => document.getElementById(id); if (!v('eName')) return; edit.name = v('eName').value.trim(); edit.qty = v('eQty').value.trim(); edit.note = v('eNote').value.trim();
  if (v('ePrice')) { const n = num(v('ePrice').value); if (edit.status === 'buy') edit.plan = n; else edit.paid = n; } }
function saveItem() {
  grabEdit(); const e = edit;
  if (!e.name) return toast(t('t_name'));
  const old = e.id ? S.items[e.id] : null;
  // keep the original text + translations unless someone actually changed it
  const name = old && e.name === e.shownName ? old.name : e.name, note = old && e.note === e.shownNote ? (old.note || '') : e.note;
  let trs = old && old.tr ? JSON.parse(JSON.stringify(old.tr)) : null;
  if (trs && (name !== old.name || note !== (old.note || ''))) trs = null;
  const data = {name, qty: e.qty, cat: e.cat, status: e.status, plan: e.plan ?? null, paid: e.paid ?? null, who: e.who || '', note, img: e.img || '', rc: e.rc || null, at: Date.now(), by: me, tr: trs};
  let id = e.id;
  if (id) { data.order = old.order ?? 999; DB.set('items/' + id, data); } else { data.order = 900 + Object.keys(S.items).length; id = DB.push('items', data); log('added', {id, x: name}); }
  if (e.id && e.status !== e.origStatus) { if (e.status === 'ready' && e.origStatus === 'buy') log(e.paid != null ? 'boughtFor' : 'bought', {id, x: name, v: e.paid}); else log('status', {id, x: name, s: e.status}); }
  else if (e.id && e.paid !== e.origPaid && e.paid != null) log('cost', {id, x: name, v: e.paid});
  if (e.status === 'ready' && e.origStatus !== 'ready') burst(innerWidth / 2, innerHeight - 120);
  closeSheet(); toast(t('t_saved'));
  // a new photo becomes a cut-out 3D model for the stand (runs in the background on this iPad)
  if (e.file && window.SipStand && !PHONE.matches) SipStand.cutFromFile(e.file, id);
}
function resizePhoto(file) { return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => { const im = new Image(); im.onload = () => { const s = 320, c = document.createElement('canvas'); c.width = c.height = s; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, s, s);
  const k = Math.min(s / im.width, s / im.height), w = im.width * k, h = im.height * k; x.drawImage(im, (s - w) / 2, (s - h) / 2, w, h); ok(c.toDataURL('image/jpeg', .72)); }; im.onerror = no; im.src = r.result; }; r.onerror = no; r.readAsDataURL(file); }); }

const sfl = k => ui.fl && ui.fl[k] && M.flavour(k, ui.fl[k]) ? ui.fl[k] : (M.fl[k] && M.fl[k][0] ? M.fl[k][0].id : null);
function sale(refresh) {
  M = window.SipMenu(S.menu); MENU = M.sizes;
  const T = totals(), last = T.sales.sort((a, b) => b.at - a.at);
  const html = `<h2>${esc(t('saleTitle'))}</h2><p class="muted small" style="margin:4px 0 0">${esc(t('saleSub'))}</p>
    <div class="paytog"><button class="${ui.pay === 'cash' ? 'on' : ''}" data-act="pay" data-id="cash">${esc(t('cash'))}</button><button class="${ui.pay === 'wero' ? 'on' : ''}" data-act="pay" data-id="wero">Wero</button></div>
    ${Object.keys(M.fl).map(k => (M.fl[k].length > 1 || M.hasLf(k)) ? `<div class="seg flseg">${M.fl[k].length > 1 ? M.fl[k].map(f => `<button class="${sfl(k) === f.id ? 'on' : ''}" data-act="sfl" data-k="${k}" data-id="${esc(f.id)}">${esc(f[lang] || f.en)}</button>`).join('') : ''}${M.hasLf(k) ? `<button class="${ui.lf ? 'on' : ''}" data-act="slf">${esc(t('lfT'))}</button>` : ''}</div>` : '').join('')}
    <div class="drinks">${MENU.map(m => { const fl = sfl(m.kind), lf = M.hasLf(m.kind) && ui.lf; return `<button class="drink ${m.kind}" data-act="sell" data-id="${m.id}"><span class="cnt">${T.sales.filter(s => s.m === m.id).length}</span><b>${esc(m.name)} ${esc(M.fname(m.kind, fl, lang))}<br>${esc(m.size)}${lf ? ' · ' + esc(t('lfS')) : ''}</b><span class="pr">${eur(M.unit(m.id, fl, lf))}</span></button>`; }).join('')}</div>
    <div class="tot"><div><small>${esc(t('takings'))}</small><b>${eur(T.take)}</b></div><div><small>${esc(t('cash'))}</small><b>${eur(T.cash)}</b></div><div><small>Wero</small><b>${eur(T.wero)}</b></div></div>
    <div class="acts"><button class="btn ghost" data-act="undo"${last.length ? '' : ' disabled'}>${esc(t('undo'))}</button><span class="sp"></span><button class="btn" data-act="close">${esc(t('done'))}</button></div>
    <div class="feed" style="margin-top:14px">${last.slice(0, 5).map(s => { const m = MENU.find(x => x.id === s.m) || {}; return `<div class="small muted">${esc(m.name || '')}${s.f ? ' ' + esc(M.fname(m.kind, s.f, lang)) : ''} ${esc(m.size || '')}${s.lf ? ' · ' + esc(t('lfS')) : ''} · ${eur(s.price)} · ${esc(s.pay === 'free' ? ({en:'Free',fr:'Offert',de:'Gratis'}[lang] || 'Free') : s.pay === 'cash' ? t('cash') : 'Wero')} · ${esc(pname(s.by))} · ${esc(ago(s.at))}</div>`; }).join('')}</div>`;
  if (refresh) { const y = $('#sheet').scrollTop; $('#sheetBody').innerHTML = html; $('#sheet').scrollTop = y; } else openSheet(html, 'sale');
}

/* ---------- fx ---------- */
let tt; function toast(x) { const el = $('#toast'); el.textContent = x; el.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => el.classList.remove('show'), 2200); }
function burst(x, y) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (let i = 0; i < 10; i++) { const l = document.createElement('i'); l.className = 'leaf'; const a = Math.random() * Math.PI * 2, d = 40 + Math.random() * 50;
    l.style.cssText = `left:${x}px;top:${y}px;--dx:${Math.cos(a) * d}px;--dy:${Math.sin(a) * d - 20}px;--r:${Math.random() * 360}deg;background:${['#86ad3e','#2b4a32','#e0679f','#c9a27e'][i % 4]}`;
    document.body.appendChild(l); setTimeout(() => l.remove(), 900); }
}

/* ---------- events ---------- */
document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-act]'); if (!b) { if (ev.target.id === 'scrim') closeSheet(); return; }
  const id = b.dataset.id, act = b.dataset.act;
  if (act !== 'edel') ui.delArm = false;
  switch (act) {
    case 'iam': me = id; ls.set('sip-me', me); ui.anim = null; render(); break;
    case 'lang': lang = id; ls.set('sip-lang', lang); ui.anim = view; render(); window.SipStand.relabel(); window.SipBoard.relabel(); break;
    case 'day': ui.day = id; render(); break;
    case 'mode': ui.mode = id; render(); break;
    case 'teamsel': ui.teamSel = ui.teamSel === id ? null : id; render(); break;
    case 'toggle': { const x = S.tasks[id]; if (!x) break; const done = !x.done; DB.update('tasks/' + id, {done, doneBy: done ? me : null, doneAt: done ? Date.now() : null});
      if (done) { const r = b.getBoundingClientRect(); burst(r.left + r.width / 2, r.top + r.height / 2); } break; }
    case 'deltask': { if (!S.tasks[id]) break; if (b.dataset.arm) { DB.remove('tasks/' + id); toast(t('t_taskDel')); } else { b.dataset.arm = 1; b.style.color = '#b4655c'; toast(t('t_tapX')); setTimeout(() => delete b.dataset.arm, 3000); } break; }
    case 'filter': ui.filter = id; render(); break;
    case 'item': itemSheet(id); break;
    case 'newitem': itemSheet(null); break;
    case 'estat': grabEdit(); edit.status = id; drawItem(); if (id === 'ready' && edit.origStatus === 'buy') setTimeout(() => document.getElementById('ePrice')?.focus(), 350); break;
    case 'ewho': grabEdit(); edit.who = id; drawItem(); break;
    case 'ecat': grabEdit(); edit.cat = id; drawItem(); break;
    case 'esave': saveItem(); break;
    case 'rview': viewRcpt(id); break;
    case 'rpick': grabEdit(); edit.rc = id; drawItem(); break;
    case 'runlink': grabEdit(); edit.rc = null; drawItem(); break;
    case 'edel': if (ui.delArm) { DB.remove('items/' + edit.id); log('removed', {x: S.items[edit.id] ? S.items[edit.id].name : edit.name}); ui.delArm = false; closeSheet(); toast(t('t_deleted')); } else { ui.delArm = true; grabEdit(); drawItem(); } break;
    case 'close': closeSheet(); break;
    case 'gloss': ui.gloss = !ui.gloss; render(); break;
    case 'plan': setPlan(id, (+ui.plan[id] || 0) + +b.dataset.d); render(); break;
    case 'planset': { const T = totals(), c = T.spent + T.toBuy;
      if (id === 'zero') MENU.forEach(m => setPlan(m.id, 0));
      if (id === 'sold') MENU.forEach(m => setPlan(m.id, T.sales.filter(s => s.m === m.id).length));
      if (id === 'bep') { const cur = MENU.reduce((a, m) => a + (+ui.plan[m.id] || 0) * m.price, 0);
        // keep the current mix and scale it up or down to just cover the spend; no mix yet → equal numbers of each
        if (cur > 0) MENU.forEach(m => setPlan(m.id, Math.ceil((+ui.plan[m.id] || 0) * c / cur)));
        else { const k = Math.ceil(c / MENU.reduce((a, m) => a + m.price, 0)); MENU.forEach(m => setPlan(m.id, k)); } }
      render(); break; }
    case 'fladd': { const k = b.dataset.k, fid = 'f' + Date.now().toString(36);
      saveMenu(d => { const n = Object.keys(d.flavours[k]).length; d.flavours[k][fid] = {fr: I18N.fr.newFl, en: I18N.en.newFl, de: I18N.de.newFl, add: 0, ord: n}; }, `${KN[k]} + ${t('newFl')}`); break; }
    case 'flrm': { if (!b.dataset.arm) { b.dataset.arm = 1; b.style.color = '#b4655c'; toast(t('t_tapRm')); setTimeout(() => { delete b.dataset.arm; b.style.color = ''; }, 3000); break; }
      const k = b.dataset.k, nm = M.fname(k, id, lang); saveMenu(d => { delete d.flavours[k][id]; }, `${KN[k]} − ${nm}`); break; }
    case 'lftog': saveMenu(d => { d.lf.on = !M.lf.on; }, `${t('lfT')}: ${t(M.lf.on ? 'lfOff' : 'lfOn')}`); break;
    case 'sfl': ui.fl = {...ui.fl, [b.dataset.k]: id}; sale(true); break;
    case 'slf': ui.lf = !ui.lf; sale(true); break;
    case 'drow': ui.deskRow = ui.deskRow === id ? null : id; render(); break;
    case 'pay': ui.pay = id; ls.set('sip-pay', id); sale(true); break;
    case 'sell': { const m = MENU.find(x => x.id === id), fl = sfl(m.kind), lf = M.hasLf(m.kind) && ui.lf || null, price = M.unit(id, fl, lf);
      DB.push('sales', {m: id, price, f: fl, lf, pay: ui.pay, by: me, at: Date.now()});
      const f = document.createElement('span'); f.className = 'float'; f.textContent = '+' + eur(price); f.style.left = '16px'; f.style.top = '40px'; b.appendChild(f); setTimeout(() => f.remove(), 900);
      if (mode === 'local') sale(true); break; }
    // reset all sales (plus display orders and their numbering) or one drink's sales; second tap within 3 s confirms
    case 'sreset': { if (!b.dataset.arm) { b.dataset.arm = 1; b.style.color = '#b4655c'; toast(t('t_tapR')); setTimeout(() => { delete b.dataset.arm; b.style.color = ''; }, 3000); break; }
      const m = MENU.find(x => x.id === id), x = m ? m.name + ' ' + m.size : t('allSales'), ids = list(S.sales).filter(s => id === 'all' || s.m === id).map(s => s.id);
      if (mode === 'fb') { const up = {}; ids.forEach(i => { up['sales/' + i] = null; }); if (id === 'all') { up.orders = null; up['display/seq'] = null; } root.update(up); }
      else { ids.forEach(i => delete S.sales[i]); localSave(); }
      log('salesReset', {x}); toast(t('t_reset', {x})); break; }
    case 'undo': { const l = list(S.sales).sort((a, c) => c.at - a.at)[0]; if (l) { DB.remove('sales/' + l.id); toast(t('t_undo')); if (mode === 'local') sale(true); } break; }
    case 'copy': { const T = totals(), txt = `${t('sum_title')} (${new Date().toLocaleString(t('locale'))})\n${t('spent')}: ${eur(T.spent)}\n${t('toBuy')}: ${eur(T.toBuy)}\n${t('leftOf', {c: CAP})}: ${eur(CAP - T.spent - T.toBuy)}\n\n${t('bought')}:\n${T.items.filter(i => i.paid > 0).map(i => `- ${tr(i, 'name')}: ${eur(i.paid)}${i.who ? ' (' + pname(i.who) + ')' : ''}`).join('\n')}\n\n${t('sum_sales', {n: T.sales.length, t: eur(T.take), c: eur(T.cash), w: eur(T.wero)})}\n${t('sum_profit')}: ${eur(T.take - T.spent)}`;
      if (navigator.clipboard) navigator.clipboard.writeText(txt).then(() => toast(t('t_copied')), () => toast(t('t_copyNo'))); else toast(t('t_copyNo')); break; }
  }
});
document.addEventListener('submit', ev => {
  ev.preventDefault(); const f = ev.target.dataset.form;
  if (f === 'task') { const x = $('#newTask').value.trim(); if (!x) return; const who = $('#newWho').value;
    DB.push('tasks', {day: ui.day, time: 'any', who, text: x, done: false, order: 999, at: Date.now(), by: me}); if (who !== me) log('gave', {q: who, x});
    draft.newTask = ''; $('#newTask').value = ''; toast(t('t_task')); render(); }
  if (f === 'note') { const x = $('#newNote').value.trim(); if (!x) return; DB.push('notes', {t: x, by: me, at: Date.now()}); draft.newNote = ''; $('#newNote').value = ''; render(); }
});
document.addEventListener('input', ev => { if (['newTask','newNote'].includes(ev.target.id)) draft[ev.target.id] = ev.target.value; });
document.addEventListener('change', async ev => { if (ev.target.id === 'newWho') draft.newWho = ev.target.value;
  if (ev.target.id === 'eRcpt' && ev.target.files[0]) { try { grabEdit(); const src = await rcptPhoto(ev.target.files[0]); edit.rc = DB.push('receipts', {src, at: Date.now(), by: me}); drawItem(); toast(t('t_rcpt')); } catch { toast(t('t_photo')); } }
  if (ev.target.id === 'ePhoto' && ev.target.files[0]) { try { grabEdit(); edit.file = ev.target.files[0]; edit.img = await resizePhoto(edit.file); drawItem(); } catch { toast(t('t_photo')); } } });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && sheetOpen) closeSheet(); });
$('#tabs').addEventListener('click', e => { const x = e.target.closest('.tab'); if (!x) return; view = x.dataset.v; render(); scrollTo({top: 0, behavior: 'smooth'}); });
$('#meBtn').addEventListener('click', () => { if (!ui.loaded) return; me = null; render(); });
$('#langBtn').addEventListener('click', () => { const ks = Object.keys(I18N); lang = ks[(ks.indexOf(lang) + 1) % ks.length]; ls.set('sip-lang', lang); render(); window.SipStand.relabel(); window.SipBoard.relabel(); if (sheetOpen === 'item') { grabEdit(); drawItem(); } });
$('#fab').addEventListener('click', () => { if (me && !PHONE.matches) sale(false); });
setInterval(() => { if ((view === 'today' || view === 'desk') && !sheetOpen && !document.activeElement?.matches('input,textarea,select')) render(); }, 60000);

// the 3D stand (stand.js) reads state and writes through this
window.SIP = {get S() { return S; }, get me() { return me; }, DB, t, tr, esc, toast, imgSrc};
start();
}
