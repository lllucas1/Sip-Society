{
'use strict';
const P = window.SIP_PEOPLE, DAYS = window.SIP_DAYS, MENU = window.SIP_MENU, CATS = window.SIP_CATS.map(c => c[0]), I18N = window.SIP_I18N;
const PBY = Object.fromEntries(P.map(p => [p.id, p]));
const CAP = 100, FLOAT = 20;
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
const eur = n => lang === 'en' ? '€' + (Number(n) || 0).toFixed(2) : (Number(n) || 0).toFixed(2).replace('.', ',') + ' €';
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
function norm(v) { v = v || {}; return {items: v.items || {}, tasks: v.tasks || {}, notes: v.notes || {}, sales: v.sales || {}, log: v.log || {}, meta: v.meta || {}, stand: v.stand || {}}; }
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
const logo = big => `<span class="brandmark${big ? ' xl' : ''}"><img class="cuplogo" src="img/cup.svg" alt=""><span class="logo${big ? ' xl' : ''}"><span class="lw">Sip S<span class="o">o</span>ciety</span>${sparkle('-10px', '-9px', big ? 18 : 11)}${sparkle('calc(100% + 2px)', '58%', big ? 14 : 9, true)}</span></span>`;
$('#brand').innerHTML = logo(false);
function topbar() {
  const p = PBY[me];
  $('#meBtn').innerHTML = p ? `${av(me, 'sm')}<span>${esc(p.name)}</span>` : esc(t('whoAreYou'));
  $('#langBtn').textContent = lang.toUpperCase();
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-t]').forEach(el => el.textContent = t(el.dataset.t));
  if (syncState) setSync(syncState);
}

/* ---------- render ---------- */
function render() {
  topbar();
  if (!ui.loaded) return;
  if (!me) return pick();
  document.querySelector('.pick')?.remove();
  if (view === 'stand' && PHONE.matches) view = 'today';
  const st = view === 'stand';
  $('#app').hidden = st; $('#stage').hidden = !st;
  if (st) { window.SipStand.show(); window.SipStand.sync(); document.querySelectorAll('#tabs .tab').forEach(x => x.classList.toggle('on', x.dataset.v === view)); movePill(); if (sheetOpen === 'sale') sale(true); ui.anim = view; return; }
  window.SipStand.hide();
  const a = document.activeElement, fid = a && a.id, sel = a && a.selectionStart;
  const html = view === 'today' ? today() : view === 'materials' ? materials() : money();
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
  return {items, sales, spent, toBuy, take, cash, wero: take - cash};
}
function money() {
  const T = totals();
  const bought = T.items.filter(i => i.paid != null && (i.paid > 0 || i.plan > 0)).sort((a, b) => (b.at || 0) - (a.at || 0));
  const buy = T.items.filter(i => i.status === 'buy' && i.paid == null);
  const noPrice = T.items.filter(i => i.status === 'ready' && i.paid == null && i.plan > 0);
  const left = CAP - T.spent - T.toBuy, w = v => Math.max(0, Math.min(100, v / CAP * 100));
  const per = MENU.map(m => ({...m, n: T.sales.filter(s => s.m === m.id).length}));
  const row = (i, val) => `<tr class="tap" data-act="item" data-id="${esc(i.id)}"><td>${esc(tr(i, 'name'))}</td><td>${i.who ? esc(pname(i.who)) : ''}</td><td class="n">${val}</td></tr>`;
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
  <div class="card" style="margin-top:18px"><div class="sec"><h2>${esc(t('saleDay'))}</h2><span class="sp muted small">${esc(t('drinks', {n: T.sales.length}))}</span></div>
    <div class="big" style="margin-bottom:10px"><div class="kpi"><small>${esc(t('takings'))}</small><b>${eur(T.take)}</b></div><div class="kpi"><small>${esc(t('profit'))}</small><b>${eur(T.take - T.spent)}</b></div><div class="kpi"><small>${esc(t('cashBox'))}</small><b>${eur(FLOAT + T.cash)}</b></div></div>
    <p class="muted small" style="margin:0 0 8px">${esc(t('cashNote', {c: eur(T.cash), w: eur(T.wero), f: FLOAT}))}</p>
    <table><tbody>${per.map(m => `<tr><td>${esc(m.name)} ${esc(m.size)}</td><td class="n">${m.n} × ${eur(m.price)}</td><td class="n">${eur(m.n * m.price)}</td></tr>`).join('')}</tbody></table></div>`;
}

/* ---------- who am I ---------- */
function pick() {
  $('#app').innerHTML = '';
  let el = document.querySelector('.pick'); if (!el) { el = document.createElement('div'); el.className = 'pick'; document.body.appendChild(el); }
  el.innerHTML = `<div class="in2">${logo(true)}<p class="slogan">Your daily dose of good sips.</p><h1>${esc(t('pickTitle'))}</h1><p>${esc(t('pickSub'))}</p>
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
    <span class="lbl">${esc(t('who'))}</span>
    <div class="who">${P.map(p => `<button class="${e.who === p.id ? 'on' : ''}" data-act="ewho" data-id="${p.id}">${av(p.id, 'sm')}${esc(p.name)}</button>`).join('')}<button class="${!e.who ? 'on' : ''}" data-act="ewho" data-id="" style="padding:0 16px">${esc(t('nobody'))}</button></div>
    ${e.id ? '' : `<span class="lbl">${esc(t('cat'))}</span>
    <div class="who">${CATS.map(k => `<button class="${e.cat === k ? 'on' : ''}" data-act="ecat" data-id="${k}" style="padding:0 16px">${esc(t('c_' + k))}</button>`).join('')}</div>`}
    <span class="lbl">${esc(t('note'))}</span><textarea class="in" id="eNote" style="width:100%" placeholder="${esc(t('notePh2'))}">${esc(e.note || '')}</textarea>
    <div class="acts">${e.id ? `<button class="del" data-act="edel">${esc(t(ui.delArm ? 'delAgain' : 'del'))}</button>` : ''}<span class="sp"></span><button class="btn ghost" data-act="close">${esc(t('cancel'))}</button><button class="btn" data-act="esave">${esc(t('save'))}</button></div>`, 'item');
}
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
  const data = {name, qty: e.qty, cat: e.cat, status: e.status, plan: e.plan ?? null, paid: e.paid ?? null, who: e.who || '', note, img: e.img || '', at: Date.now(), by: me, tr: trs};
  let id = e.id;
  if (id) { data.order = old.order ?? 999; DB.set('items/' + id, data); } else { data.order = 900 + Object.keys(S.items).length; id = DB.push('items', data); log('added', {id, x: name}); }
  if (e.id && e.status !== e.origStatus) { if (e.status === 'ready' && e.origStatus === 'buy') log(e.paid != null ? 'boughtFor' : 'bought', {id, x: name, v: e.paid}); else log('status', {id, x: name, s: e.status}); }
  else if (e.id && e.paid !== e.origPaid && e.paid != null) log('cost', {id, x: name, v: e.paid});
  if (e.status === 'ready' && e.origStatus !== 'ready') burst(innerWidth / 2, innerHeight - 120);
  closeSheet(); toast(t('t_saved'));
}
function resizePhoto(file) { return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => { const im = new Image(); im.onload = () => { const s = 320, c = document.createElement('canvas'); c.width = c.height = s; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, s, s);
  const k = Math.min(s / im.width, s / im.height), w = im.width * k, h = im.height * k; x.drawImage(im, (s - w) / 2, (s - h) / 2, w, h); ok(c.toDataURL('image/jpeg', .72)); }; im.onerror = no; im.src = r.result; }; r.onerror = no; r.readAsDataURL(file); }); }

function sale(refresh) {
  const T = totals(), last = T.sales.sort((a, b) => b.at - a.at);
  const html = `<h2>${esc(t('saleTitle'))}</h2><p class="muted small" style="margin:4px 0 0">${esc(t('saleSub'))}</p>
    <div class="paytog"><button class="${ui.pay === 'cash' ? 'on' : ''}" data-act="pay" data-id="cash">${esc(t('cash'))}</button><button class="${ui.pay === 'wero' ? 'on' : ''}" data-act="pay" data-id="wero">Wero</button></div>
    <div class="drinks">${MENU.map(m => `<button class="drink ${m.kind}" data-act="sell" data-id="${m.id}"><span class="cnt">${T.sales.filter(s => s.m === m.id).length}</span><b>${esc(m.name)}<br>${esc(m.size)}</b><span class="pr">${eur(m.price)}</span></button>`).join('')}</div>
    <div class="tot"><div><small>${esc(t('takings'))}</small><b>${eur(T.take)}</b></div><div><small>${esc(t('cash'))}</small><b>${eur(T.cash)}</b></div><div><small>Wero</small><b>${eur(T.wero)}</b></div></div>
    <div class="acts"><button class="btn ghost" data-act="undo"${last.length ? '' : ' disabled'}>${esc(t('undo'))}</button><span class="sp"></span><button class="btn" data-act="close">${esc(t('done'))}</button></div>
    <div class="feed" style="margin-top:14px">${last.slice(0, 5).map(s => { const m = MENU.find(x => x.id === s.m) || {}; return `<div class="small muted">${esc(m.name || '')} ${esc(m.size || '')} · ${eur(s.price)} · ${esc(s.pay === 'cash' ? t('cash') : 'Wero')} · ${esc(pname(s.by))} · ${esc(ago(s.at))}</div>`; }).join('')}</div>`;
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
    case 'lang': lang = id; ls.set('sip-lang', lang); ui.anim = view; render(); window.SipStand.relabel(); break;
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
    case 'edel': if (ui.delArm) { DB.remove('items/' + edit.id); log('removed', {x: S.items[edit.id] ? S.items[edit.id].name : edit.name}); ui.delArm = false; closeSheet(); toast(t('t_deleted')); } else { ui.delArm = true; grabEdit(); drawItem(); } break;
    case 'close': closeSheet(); break;
    case 'pay': ui.pay = id; ls.set('sip-pay', id); sale(true); break;
    case 'sell': { const m = MENU.find(x => x.id === id); DB.push('sales', {m: id, price: m.price, pay: ui.pay, by: me, at: Date.now()});
      const f = document.createElement('span'); f.className = 'float'; f.textContent = '+' + eur(m.price); f.style.left = '16px'; f.style.top = '40px'; b.appendChild(f); setTimeout(() => f.remove(), 900);
      if (mode === 'local') sale(true); break; }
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
  if (ev.target.id === 'ePhoto' && ev.target.files[0]) { try { grabEdit(); edit.img = await resizePhoto(ev.target.files[0]); drawItem(); } catch { toast(t('t_photo')); } } });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && sheetOpen) closeSheet(); });
$('#tabs').addEventListener('click', e => { const x = e.target.closest('.tab'); if (!x) return; view = x.dataset.v; render(); scrollTo({top: 0, behavior: 'smooth'}); });
$('#meBtn').addEventListener('click', () => { if (!ui.loaded) return; me = null; render(); });
$('#langBtn').addEventListener('click', () => { const ks = Object.keys(I18N); lang = ks[(ks.indexOf(lang) + 1) % ks.length]; ls.set('sip-lang', lang); render(); window.SipStand.relabel(); if (sheetOpen === 'item') { grabEdit(); drawItem(); } });
$('#fab').addEventListener('click', () => { if (me && !PHONE.matches) sale(false); });
setInterval(() => { if (view === 'today' && !sheetOpen && !document.activeElement?.matches('input,textarea,select')) render(); }, 60000);

// the 3D stand (stand.js) reads state and writes through this
window.SIP = {get S() { return S; }, get me() { return me; }, DB, t, tr, esc, toast, imgSrc};
start();
}
