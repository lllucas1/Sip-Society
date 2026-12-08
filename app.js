{
'use strict';
const P = window.SIP_PEOPLE, DAYS = window.SIP_DAYS, MENU = window.SIP_MENU, CATS = window.SIP_CATS;
const PBY = Object.fromEntries(P.map(p => [p.id, p]));
const CAP = 100, FLOAT = 20;
const SALE_START = Date.UTC(2026, 11, 10, 7, 55), SALE_END = Date.UTC(2026, 11, 10, 12, 25); // 08:55-13:25 Luxembourg
const PHOTOS = new Set(['matcha','protein','tea','milk','sugar','water','ice','papercups','cups250','cups500','straws','napkins','scoop','spoons','jugs','shaker','whisk','scale','mjug','coolbox','wero','cashbox','float','saleslist','poster','deco','table','fridge','cloth','sign','tape','gloves','sanitiser','cleaning','hairties']);
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const eur = n => '€' + (Number(n) || 0).toFixed(2);
const num = v => { const n = parseFloat(String(v).replace(',', '.').replace(/[^\d.]/g, '')); return isFinite(n) ? Math.round(n * 100) / 100 : null; };
const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
             set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const ago = t => { const s = (Date.now() - t) / 1000; if (s < 60) return 'just now'; if (s < 3600) return Math.floor(s / 60) + ' min ago'; if (s < 86400) return Math.floor(s / 3600) + ' h ago';
  return new Date(t).toLocaleDateString('en-GB', {weekday:'short', day:'numeric', month:'short'}); };
const lux = () => new Intl.DateTimeFormat('en-CA', {timeZone:'Europe/Luxembourg', year:'numeric', month:'2-digit', day:'2-digit'}).format(new Date());

/* ---------- state + storage ---------- */
let S = {items:{}, tasks:{}, notes:{}, sales:{}, log:{}};
let me = ls.get('sip-me', null);
let view = (['today','materials','money'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'today');
const todayId = (DAYS.find(d => d.date === lux()) || (lux() > DAYS[DAYS.length-1].date ? DAYS[DAYS.length-1] : DAYS[0])).id;
let ui = {day: todayId, mode: 'mine', teamSel: null, filter: 'all', pay: ls.get('sip-pay', 'cash'), loaded: false};
const draft = {};

const hashKey = (location.hash.match(/k=([\w-]{12,})/) || [])[1];
if (hashKey) ls.set('sip-key', hashKey);
const KEY = hashKey || ls.get('sip-key', null);
const CFG = window.SIP_FIREBASE && window.SIP_FIREBASE.databaseURL ? window.SIP_FIREBASE : null;
let mode = CFG ? 'fb' : 'local';
let root = null;

const setPath = (obj, path, val) => { const k = path.split('/'); let o = obj; k.slice(0, -1).forEach(p => { o = o[p] = o[p] || {}; }); if (val === null) delete o[k.at(-1)]; else o[k.at(-1)] = val; };
const DB = {
  set(p, v) { if (mode === 'fb') return root.child(p).set(v); setPath(S, p, v); localSave(); },
  update(p, v) { if (mode === 'fb') return root.child(p).update(v); const cur = p.split('/').reduce((o, k) => (o || {})[k], S) || {}; setPath(S, p, {...cur, ...v}); localSave(); },
  remove(p) { if (mode === 'fb') return root.child(p).remove(); setPath(S, p, null); localSave(); },
  push(p, v) { const id = uid(); this.set(p + '/' + id, v); return id; }
};
let bc; try { bc = new BroadcastChannel('sip'); bc.onmessage = () => { S = norm(ls.get('sip-demo', null)); render(); }; } catch {}
function localSave() { ls.set('sip-demo', S); bc && bc.postMessage(1); render(); }
function norm(v) { v = v || {}; return {items: v.items || {}, tasks: v.tasks || {}, notes: v.notes || {}, sales: v.sales || {}, log: v.log || {}, meta: v.meta || {}}; }
function log(t) { DB.push('log', {t, by: me, at: Date.now()}); }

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
    const timer = setTimeout(() => { if (!ui.loaded) toast('Still connecting… check the wifi'); }, 10000);
    root.on('value', snap => {
      clearTimeout(timer);
      const v = snap.val();
      if (!seeded && !(v && v.meta && v.meta.seeded)) {
        seeded = true;
        root.child('meta/seeded').transaction(cur => cur ? undefined : Date.now(), (err, ok) => { if (!err && ok) root.update(window.SIP_SEED); });
      }
      S = norm(v); ui.loaded = true; ls.set('sip-cache', S); render();
    }, err => { $('#app').innerHTML = `<div class="gate"><h1>Can't reach the data</h1><p class="muted">${esc(err.message)}</p></div>`; });
    const cached = ls.get('sip-cache', null); if (cached) { S = norm(cached); ui.loaded = true; render(); }
  } catch (e) { $('#app').innerHTML = `<div class="gate"><h1>Something broke</h1><p class="muted">${esc(e.message)}</p></div>`; }
}
function gate() {
  $('#app').innerHTML = `<div class="gate"><h1>Open the team link</h1><p class="muted">This page needs the Sip Society team link (the one that ends with #k=…). Ask Lucas to send it, then open it once on this iPad.</p></div>`;
  $('#tabs').style.display = $('#fab').style.display = 'none';
}
function setSync(s) { const el = $('#sync'); el.className = 'sync ' + (s === 'on' ? 'on' : s === 'off' ? 'off' : ''); el.title = s === 'on' ? 'Live: changes reach everyone' : s === 'off' ? 'Offline: changes are saved and sent when wifi is back' : 'Demo mode: only on this device'; }

/* ---------- helpers ---------- */
const list = o => Object.entries(o || {}).map(([id, v]) => ({id, ...v}));
const av = (id, cls = '') => { const p = PBY[id]; return p ? `<span class="av ${cls}" style="--c:${p.c};background:${p.c}">${esc(p.name[0])}</span>` : `<span class="av ${cls}" style="background:var(--tea-l)">★</span>`; };
const pname = id => id === 'all' ? 'Everyone' : PBY[id] ? PBY[id].name : 'Someone';
const imgSrc = it => (it.img && String(it.img).startsWith('data:image/')) ? it.img : PHOTOS.has(it.img) ? `img/${it.img}.jpg` : CUP;
const CUP = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#fffaf2"/><path d="M38 34h44l-5 56a6 6 0 0 1-6 5H49a6 6 0 0 1-6-5z" fill="#ead9c0"/><path d="M60 34h22l-5 56a6 6 0 0 1-6 5H60z" fill="#c9a27e"/><path d="M38 34h22v61h-11a6 6 0 0 1-6-5z" fill="#a9c76c"/><path d="M34 34h52" stroke="#6b4428" stroke-width="4" stroke-linecap="round"/><path d="M62 34l6-16" stroke="#6b4428" stroke-width="4" stroke-linecap="round"/></svg>`);
const STAT = {buy:['To buy','buy'], home:['From home','home'], ready:['Ready','ready']};
const TIMES = {'08:05':'08:05','08:55':'08:55 · sale','10:00':'10:00','12:35':'12:35','13:25':'13:25','evening':'After school','any':'Anytime'};
const tsort = (a, b) => (a.time || 'zz').localeCompare(b.time || 'zz') || (a.order ?? 999) - (b.order ?? 999) || (a.at || 0) - (b.at || 0);
const timeKey = t => t === 'evening' ? '18:00' : t === 'any' ? '23:59' : t;

/* ---------- top bar ---------- */
$('#brand').innerHTML = `<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="20" fill="#fffaf2"/><path d="M12 11h16l-1.8 19a2.2 2.2 0 0 1-2.2 2h-8a2.2 2.2 0 0 1-2.2-2z" fill="#c9a27e"/><path d="M12 11h8v21h-4a2.2 2.2 0 0 1-2.2-2z" fill="#86ad3e"/><path d="M10.5 11h19" stroke="#6b4428" stroke-width="2.2" stroke-linecap="round"/><path d="M21 11l3-6" stroke="#6b4428" stroke-width="2" stroke-linecap="round"/><circle cx="30" cy="30" r="3" fill="#e0679f"/></svg><b>Sip Society</b>`;
function topbar() { const p = PBY[me]; $('#meBtn').innerHTML = p ? `${av(me, 'sm')}<span>${esc(p.name)}</span>` : 'Who are you?'; }

/* ---------- render ---------- */
function render() {
  topbar();
  if (!ui.loaded) return;
  if (!me) return pick();
  const a = document.activeElement, fid = a && a.id, sel = a && a.selectionStart;
  const html = view === 'today' ? today() : view === 'materials' ? materials() : money();
  $('#app').innerHTML = `<div class="view${ui.anim === view ? '' : ' fresh'}">${html}</div>`;
  if (ui.anim !== view) { ui.anim = view; } else $('#app .view').style.animation = 'none';
  document.querySelectorAll('#tabs .tab').forEach(t => t.classList.toggle('on', t.dataset.v === view));
  movePill();
  if (fid) { const el = document.getElementById(fid); if (el) { el.focus(); try { el.setSelectionRange(sel, sel); } catch {} } }
  if (sheetOpen === 'sale') sale(true);
}
function movePill() { const on = $('#tabs .tab.on'), pill = $('#pill'); if (on) { pill.style.left = on.offsetLeft + 'px'; pill.style.width = on.offsetWidth + 'px'; } }
addEventListener('resize', movePill);

function countdown() {
  const n = Date.now();
  if (n >= SALE_END) return `<div class="count"><b>Done</b><small>Sale is over. Well played</small></div>`;
  if (n >= SALE_START) { const m = Math.ceil((SALE_END - n) / 60000); return `<div class="count" style="background:var(--matcha-d)"><b>Open</b><small>${Math.floor(m/60)} h ${m%60} min left</small></div>`; }
  const m = Math.floor((SALE_START - n) / 60000), d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60);
  return `<div class="count"><b>${d ? d + 'd ' + h + 'h' : h + 'h ' + (m % 60) + 'm'}</b><small>until the sale · Thu 08:55</small></div>`;
}

function taskRow(t, i) {
  return `<div class="task${t.done ? ' done' : ''}" style="--i:${i}">
    <button class="chk" data-act="toggle" data-id="${esc(t.id)}" aria-label="${t.done ? 'Mark not done' : 'Mark done'}" aria-pressed="${!!t.done}"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></button>
    <div class="tx">${esc(t.text)}<div class="small muted">${t.who === 'all' ? 'Everyone' : esc(pname(t.who))}${t.done && t.doneBy && t.doneBy !== t.who ? ' · ticked by ' + esc(pname(t.doneBy)) : ''}</div></div>
    ${t.who === 'all' ? '' : av(t.who, 'sm')}
    <button class="x" data-act="deltask" data-id="${esc(t.id)}" aria-label="Delete task"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
  </div>`;
}
function groupTasks(ts) {
  if (!ts.length) return `<div class="empty">Nothing here. Enjoy it.</div>`;
  ts.sort((a, b) => timeKey(a.time || 'any').localeCompare(timeKey(b.time || 'any')) || tsort(a, b));
  let out = '', last = null, i = 0;
  ts.forEach(t => { const k = t.time || 'any'; if (k !== last) { out += `<div class="day">${esc(TIMES[k] || k)}</div>`; last = k; } out += taskRow(t, i++); });
  return out;
}
function today() {
  const p = PBY[me], tasks = list(S.tasks), day = DAYS.find(d => d.id === ui.day);
  const dayT = tasks.filter(t => t.day === ui.day);
  const mine = dayT.filter(t => t.who === me || t.who === 'all');
  const left = mine.filter(t => !t.done).length;
  let body;
  if (ui.mode === 'mine') body = groupTasks(mine);
  else {
    const strip = P.map(q => { const ts = dayT.filter(t => t.who === q.id || t.who === 'all'), d = ts.filter(t => t.done).length, f = ts.length ? d / ts.length : 0, C = 2 * Math.PI * 26;
      return `<button class="mate${ui.teamSel === q.id ? ' sel' : ''}" data-act="teamsel" data-id="${q.id}"><span class="ring"><svg viewBox="0 0 62 62"><circle class="bg" cx="31" cy="31" r="26"/><circle class="fg" cx="31" cy="31" r="26" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - f)}"/></svg>${av(q.id)}</span><b>${esc(q.name)}</b><small>${d}/${ts.length} · ${esc(q.role)}</small></button>`; }).join('');
    const who = ui.teamSel;
    body = `<div class="team">${strip}</div>` + groupTasks(dayT.filter(t => !who || t.who === who || t.who === 'all'));
  }
  const feed = [...list(S.notes).map(n => ({...n, kind: 'note'})), ...list(S.log).map(n => ({...n, kind: 'auto'}))].sort((a, b) => b.at - a.at).slice(0, 30);
  return `
  <section class="hello"><div><h1>Hi <em>${esc(p.name)}</em></h1><p>${esc(p.role)} · ${left ? `${left} thing${left > 1 ? 's' : ''} left for ${esc(day.long.split(' ·')[0])}` : `all done for ${esc(day.long.split(' ·')[0])}`}</p></div>${countdown()}</section>
  <div class="grid2">
    <section>
      <div class="sec" style="flex-wrap:wrap"><div class="seg" role="tablist">${DAYS.map(d => `<button class="${d.id === ui.day ? 'on' : ''}" data-act="day" data-id="${d.id}">${esc(d.label)}</button>`).join('')}</div>
        <div class="seg sp"><button class="${ui.mode === 'mine' ? 'on' : ''}" data-act="mode" data-id="mine">Mine</button><button class="${ui.mode === 'team' ? 'on' : ''}" data-act="mode" data-id="team">Team</button></div></div>
      <div class="stag">${body}</div>
      <form class="add" data-form="task">
        <input class="in" id="newTask" placeholder="Add a task for ${esc(day.label)}…" value="${esc(draft.newTask || '')}" autocomplete="off" enterkeyhint="done">
        <select class="in" id="newWho" aria-label="For who">${[...P.map(q => [q.id, q.name]), ['all', 'Everyone']].map(([v, n]) => `<option value="${v}"${(draft.newWho || me) === v ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>
        <button class="btn">Add</button>
      </form>
    </section>
    <section>
      <div class="sec"><h2>What's new</h2></div>
      <form class="add" data-form="note" style="margin:0 0 14px"><input class="in" id="newNote" placeholder="Tell the team something…" value="${esc(draft.newNote || '')}" autocomplete="off" enterkeyhint="send"><button class="btn pink">Post</button></form>
      <div class="feed stag">${feed.length ? feed.map((n, i) => `<div class="note ${n.kind}" style="--i:${i}">${av(n.by, 'sm')}<div class="bub">${esc(n.t)}<div class="meta">${esc(pname(n.by))} · ${esc(ago(n.at))}</div></div></div>`).join('') : '<div class="empty">No news yet. Post the first note.</div>'}</div>
    </section>
  </div>`;
}

function matCard(it, i) {
  const st = STAT[it.status] || STAT.buy;
  return `<button class="mat ${esc(it.status)}" style="--i:${i}" data-act="item" data-id="${esc(it.id)}">
    <div class="ph"><img src="${esc(imgSrc(it))}" alt="" loading="lazy"></div>
    ${it.status === 'ready' ? '<span class="tick"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>' : ''}
    <div class="bd"><div class="nm">${esc(it.name)}</div><div class="small muted">${it.qty ? '× ' + esc(it.qty) : '&nbsp;'}</div>
    <div class="ft"><span class="st ${st[1]}">${st[0]}</span>${it.who ? av(it.who, 'sm') : ''}${it.paid != null && it.paid > 0 ? `<span class="price">${eur(it.paid)}</span>` : it.status === 'buy' && it.plan ? `<span class="price muted">~${eur(it.plan)}</span>` : ''}</div></div></button>`;
}
function materials() {
  const all = list(S.items).sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || (a.at || 0) - (b.at || 0));
  const F = {all: () => true, buy: i => i.status === 'buy', home: i => i.status === 'home', ready: i => i.status === 'ready', mine: i => i.who === me};
  const items = all.filter(F[ui.filter]);
  const chips = [['all','All'],['buy','To buy'],['home','From home'],['ready','Ready'],['mine','Mine']].map(([k, n]) => `<button class="chip${ui.filter === k ? ' on' : ''}" data-act="filter" data-id="${k}">${n} <i>${all.filter(F[k]).length}</i></button>`).join('');
  const ready = all.filter(i => i.status === 'ready').length;
  let i = 0, groups = '';
  CATS.forEach(([c, n]) => { const g = items.filter(x => (x.cat || 'stand') === c); if (g.length) groups += `<div class="sec" style="margin-top:20px"><h2>${esc(n)}</h2></div><div class="mats stag">${g.map(x => matCard(x, i++)).join('')}</div>`; });
  return `<section class="hello"><div><h1>Materials</h1><p>${ready} of ${all.length} ready · tap anything to update it</p></div>
    <button class="btn" data-act="newitem" style="align-self:end">+ Add product</button></section>
    <div class="filters">${chips}</div>${groups || '<div class="empty">Nothing in this filter.</div>'}`;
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
  const row = (i, val) => `<tr class="tap" data-act="item" data-id="${esc(i.id)}"><td>${esc(i.name)}</td><td>${i.who ? esc(pname(i.who)) : ''}</td><td class="n">${val}</td></tr>`;
  return `<section class="hello"><div><h1>Money</h1><p>Updates by itself when someone enters a price</p></div><button class="btn ghost" data-act="copy" style="align-self:end">Copy summary</button></section>
  <div class="big stag">
    <div class="kpi" style="--i:0"><small>Spent</small><b>${eur(T.spent)}</b></div>
    <div class="kpi" style="--i:1"><small>Still to buy (planned)</small><b>${eur(T.toBuy)}</b></div>
    <div class="kpi green" style="--i:2"><small>Left of €${CAP}</small><b>${eur(left)}</b></div>
  </div>
  <div class="card" style="margin-bottom:18px"><div class="meter"><span class="b" style="width:${w(T.spent + T.toBuy)}%"></span><span class="a" style="width:${w(T.spent)}%"></span></div>
    <div class="legend"><span><i style="background:var(--tea)"></i>Spent</span><span><i style="background:var(--blush)"></i>Still to buy</span><span><i style="background:var(--latte)"></i>Free</span></div></div>
  ${noPrice.length ? `<div class="warn">Bought without a price: ${noPrice.map(i => esc(i.name)).join(', ')}. Tap it in Materials and add what it cost.</div>` : ''}
  ${left < 0 ? `<div class="warn">Over the €${CAP} cap by ${eur(-left)}. Cut something before you buy it.</div>` : ''}
  <div class="grid2">
    <div class="card"><div class="sec"><h2>Bought</h2></div><table><thead><tr><th>Item</th><th>By</th><th class="n">Paid</th></tr></thead><tbody>${bought.map(i => row(i, eur(i.paid))).join('') || '<tr><td colspan="3" class="muted">Nothing bought yet</td></tr>'}</tbody><tfoot><tr><td>Total</td><td></td><td class="n">${eur(T.spent)}</td></tr></tfoot></table></div>
    <div class="card"><div class="sec"><h2>Still to buy</h2></div><table><thead><tr><th>Item</th><th>Who</th><th class="n">Planned</th></tr></thead><tbody>${buy.map(i => row(i, i.plan ? eur(i.plan) : '–')).join('') || '<tr><td colspan="3" class="muted">All bought</td></tr>'}</tbody><tfoot><tr><td>Total</td><td></td><td class="n">${eur(T.toBuy)}</td></tr></tfoot></table></div>
  </div>
  <div class="card" style="margin-top:18px"><div class="sec"><h2>Sale day</h2><span class="sp muted small">${T.sales.length} drinks</span></div>
    <div class="big" style="margin-bottom:10px"><div class="kpi"><small>Takings</small><b>${eur(T.take)}</b></div><div class="kpi"><small>Profit (takings − spent)</small><b>${eur(T.take - T.spent)}</b></div><div class="kpi"><small>Cash box should hold</small><b>${eur(FLOAT + T.cash)}</b></div></div>
    <p class="muted small" style="margin:0 0 8px">Cash ${eur(T.cash)} · Wero ${eur(T.wero)} · the €${FLOAT} float is included in the cash box figure. The signed paper list stays the official record.</p>
    <table><tbody>${per.map(m => `<tr><td>${esc(m.name)} ${esc(m.size)}</td><td class="n">${m.n} × ${eur(m.price)}</td><td class="n">${eur(m.n * m.price)}</td></tr>`).join('')}</tbody></table></div>`;
}

/* ---------- who am I ---------- */
function pick() {
  $('#app').innerHTML = '';
  const el = document.createElement('div'); el.className = 'pick';
  el.innerHTML = `<div class="in2"><p class="slogan">Your daily dose of good sips.</p><h1>Who's using this iPad?</h1><p>Tap your name. You can switch any time at the top right.</p><div class="people stag">${P.map((p, i) => `<button class="person" style="--i:${i}" data-act="iam" data-id="${p.id}">${av(p.id, 'lg')}<b>${esc(p.name)}</b><small>${esc(p.role)}</small></button>`).join('')}</div></div>`;
  document.body.appendChild(el);
}

/* ---------- sheets ---------- */
let sheetOpen = null;
function openSheet(html, kind) { $('#sheetBody').innerHTML = html; sheetOpen = kind; $('#sheet').classList.add('open'); $('#scrim').classList.add('open'); $('#sheet').scrollTop = 0; }
function closeSheet() { sheetOpen = null; $('#sheet').classList.remove('open'); $('#scrim').classList.remove('open'); }
let edit = null;
function itemSheet(id) {
  const it = id ? {...S.items[id], id} : {id: null, name: '', qty: '', cat: 'ing', status: 'buy', plan: null, paid: null, who: me, note: '', img: ''};
  if (id && !S.items[id]) return;
  edit = {...it, origStatus: it.status, origPaid: it.paid};
  drawItem();
}
function drawItem() {
  const e = edit, showPaid = e.status === 'ready' && (e.origStatus === 'buy' || e.paid != null || e.plan > 0) || e.paid != null;
  openSheet(`
    <div class="hero"><img src="${esc(imgSrc(e))}" alt="">
      <div style="flex:1"><input class="in" id="eName" value="${esc(e.name)}" placeholder="Product name" style="font-size:22px;font-weight:800;height:56px;width:100%">
      <div class="row" style="margin-top:8px"><input class="in" id="eQty" value="${esc(e.qty)}" placeholder="How many" style="flex:1"><label class="btn ghost" style="display:grid;place-items:center">Photo<input type="file" accept="image/*" id="ePhoto" hidden></label></div></div></div>
    <span class="lbl">Status</span>
    <div class="statusbtns">${Object.entries(STAT).map(([k, [n]]) => `<button class="sbtn ${k}${e.status === k ? ' on' : ''}" data-act="estat" data-id="${k}">${n}<small>${k === 'buy' ? 'still needs buying' : k === 'home' ? 'someone brings it' : k === 'ready' && e.origStatus === 'buy' ? 'bought ✓' : 'got it ✓'}</small></button>`).join('')}</div>
    ${showPaid || e.status === 'buy' ? `<span class="lbl">${e.status === 'buy' ? 'Planned price' : 'How much did it cost?'}</span>
      <div class="row" style="flex-wrap:wrap"><div class="euro"><input class="in" id="ePrice" inputmode="decimal" value="${e.status === 'buy' ? (e.plan ?? '') : (e.paid ?? '')}" placeholder="0.00"></div>
      ${e.status !== 'buy' && e.plan ? `<span class="muted small">Planned ${eur(e.plan)}</span>` : ''}</div>` : ''}
    <span class="lbl">Who's on it</span>
    <div class="who">${P.map(p => `<button class="${e.who === p.id ? 'on' : ''}" data-act="ewho" data-id="${p.id}">${av(p.id, 'sm')}${esc(p.name)}</button>`).join('')}<button class="${!e.who ? 'on' : ''}" data-act="ewho" data-id="">Nobody</button></div>
    <span class="lbl">Category</span>
    <div class="who">${CATS.map(([k, n]) => `<button class="${e.cat === k ? 'on' : ''}" data-act="ecat" data-id="${k}" style="padding:0 16px">${esc(n)}</button>`).join('')}</div>
    <span class="lbl">Note</span><textarea class="in" id="eNote" style="width:100%" placeholder="Anything the others should know">${esc(e.note || '')}</textarea>
    <div class="acts">${e.id ? `<button class="del" data-act="edel">${ui.delArm ? 'Tap again to delete' : 'Delete'}</button>` : ''}<span class="sp"></span><button class="btn ghost" data-act="close">Cancel</button><button class="btn" data-act="esave">Save</button></div>`, 'item');
}
function grabEdit() { const v = id => document.getElementById(id); if (!v('eName')) return; edit.name = v('eName').value.trim(); edit.qty = v('eQty').value.trim(); edit.note = v('eNote').value.trim();
  if (v('ePrice')) { const n = num(v('ePrice').value); if (edit.status === 'buy') edit.plan = n; else edit.paid = n; } }
function saveItem() {
  grabEdit(); const e = edit;
  if (!e.name) return toast('Give it a name first');
  const data = {name: e.name, qty: e.qty, cat: e.cat, status: e.status, plan: e.plan ?? null, paid: e.paid ?? null, who: e.who || '', note: e.note, img: e.img || '', at: Date.now(), by: me};
  if (e.id) { data.order = S.items[e.id].order ?? 999; DB.set('items/' + e.id, data); } else { data.order = 900 + Object.keys(S.items).length; DB.push('items', data); log(`${pname(me)} added ${e.name}`); }
  if (e.id && e.status !== e.origStatus) log(e.status === 'ready' && e.origStatus === 'buy' ? `${pname(me)} bought ${e.name}${e.paid != null ? ' for ' + eur(e.paid) : ''}` : `${e.name}: ${STAT[e.status][0].toLowerCase()}`);
  else if (e.id && e.paid !== e.origPaid && e.paid != null) log(`${e.name} cost ${eur(e.paid)}`);
  if (e.status === 'ready' && e.origStatus !== 'ready') burst(innerWidth / 2, innerHeight - 120);
  closeSheet(); toast('Saved for everyone');
}
function resizePhoto(file) { return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => { const im = new Image(); im.onload = () => { const s = 320, c = document.createElement('canvas'); c.width = c.height = s; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, s, s);
  const k = Math.min(s / im.width, s / im.height), w = im.width * k, h = im.height * k; x.drawImage(im, (s - w) / 2, (s - h) / 2, w, h); ok(c.toDataURL('image/jpeg', .72)); }; im.onerror = no; im.src = r.result; }; r.onerror = no; r.readAsDataURL(file); }); }

function sale(refresh) {
  const T = totals(), last = T.sales.sort((a, b) => b.at - a.at);
  const html = `<h2>Sale counter</h2><p class="muted small" style="margin:4px 0 0">Tap a drink each time you sell one. Matcha contains milk: ask about allergies.</p>
    <div class="paytog"><button class="${ui.pay === 'cash' ? 'on' : ''}" data-act="pay" data-id="cash">Cash</button><button class="${ui.pay === 'wero' ? 'on' : ''}" data-act="pay" data-id="wero">Wero</button></div>
    <div class="drinks">${MENU.map(m => `<button class="drink ${m.kind}" data-act="sell" data-id="${m.id}"><span class="cnt">${T.sales.filter(s => s.m === m.id).length}</span><b>${esc(m.name)}<br>${esc(m.size)}</b><span class="pr">${eur(m.price)}</span></button>`).join('')}</div>
    <div class="tot"><div><small>Takings</small><b>${eur(T.take)}</b></div><div><small>Cash</small><b>${eur(T.cash)}</b></div><div><small>Wero</small><b>${eur(T.wero)}</b></div></div>
    <div class="acts"><button class="btn ghost" data-act="undo"${last.length ? '' : ' disabled'}>Undo last</button><span class="sp"></span><button class="btn" data-act="close">Done</button></div>
    <div class="feed" style="margin-top:14px">${last.slice(0, 5).map(s => { const m = MENU.find(x => x.id === s.m) || {}; return `<div class="small muted">${esc(m.name || '')} ${esc(m.size || '')} · ${eur(s.price)} · ${esc(s.pay)} · ${esc(pname(s.by))} · ${esc(ago(s.at))}</div>`; }).join('')}</div>`;
  if (refresh) { const y = $('#sheet').scrollTop; $('#sheetBody').innerHTML = html; $('#sheet').scrollTop = y; } else openSheet(html, 'sale');
}

/* ---------- fx ---------- */
let tt; function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => el.classList.remove('show'), 2200); }
function burst(x, y) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (let i = 0; i < 10; i++) { const l = document.createElement('i'); l.className = 'leaf'; const a = Math.random() * Math.PI * 2, d = 40 + Math.random() * 50;
    l.style.cssText = `left:${x}px;top:${y}px;--dx:${Math.cos(a) * d}px;--dy:${Math.sin(a) * d - 20}px;--r:${Math.random() * 360}deg;background:${['#86ad3e','#4e6a2c','#e0679f','#c9a27e'][i % 4]}`;
    document.body.appendChild(l); setTimeout(() => l.remove(), 900); }
}

/* ---------- events ---------- */
document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-act]'); if (!b) { if (ev.target.id === 'scrim') closeSheet(); return; }
  const id = b.dataset.id, act = b.dataset.act;
  if (act !== 'edel') ui.delArm = false;
  switch (act) {
    case 'iam': me = id; ls.set('sip-me', me); document.querySelector('.pick')?.remove(); ui.anim = null; render(); break;
    case 'day': ui.day = id; render(); break;
    case 'mode': ui.mode = id; render(); break;
    case 'teamsel': ui.teamSel = ui.teamSel === id ? null : id; render(); break;
    case 'toggle': { const t = S.tasks[id]; if (!t) break; const done = !t.done; DB.update('tasks/' + id, {done, doneBy: done ? me : null, doneAt: done ? Date.now() : null});
      if (done) { const r = b.getBoundingClientRect(); burst(r.left + r.width / 2, r.top + r.height / 2); if (t.who !== me) log(`${pname(me)} ticked off “${t.text}”`); } break; }
    case 'deltask': { const t = S.tasks[id]; if (!t) break; if (b.dataset.arm) { DB.remove('tasks/' + id); toast('Task deleted'); } else { b.dataset.arm = 1; b.style.color = '#b4655c'; toast('Tap ✕ again to delete'); setTimeout(() => delete b.dataset.arm, 3000); } break; }
    case 'filter': ui.filter = id; render(); break;
    case 'item': itemSheet(id); break;
    case 'newitem': itemSheet(null); break;
    case 'estat': grabEdit(); edit.status = id; drawItem(); if (id === 'ready' && edit.origStatus === 'buy') setTimeout(() => document.getElementById('ePrice')?.focus(), 350); break;
    case 'ewho': grabEdit(); edit.who = id; drawItem(); break;
    case 'ecat': grabEdit(); edit.cat = id; drawItem(); break;
    case 'esave': saveItem(); break;
    case 'edel': if (ui.delArm) { DB.remove('items/' + edit.id); log(`${pname(me)} removed ${edit.name}`); ui.delArm = false; closeSheet(); toast('Deleted'); } else { ui.delArm = true; grabEdit(); drawItem(); } break;
    case 'close': closeSheet(); break;
    case 'pay': ui.pay = id; ls.set('sip-pay', id); sale(true); break;
    case 'sell': { const m = MENU.find(x => x.id === id); DB.push('sales', {m: id, price: m.price, pay: ui.pay, by: me, at: Date.now()});
      const f = document.createElement('span'); f.className = 'float'; f.textContent = '+' + eur(m.price); f.style.left = '16px'; f.style.top = '40px'; b.appendChild(f); setTimeout(() => f.remove(), 900);
      if (mode === 'local') sale(true); break; }
    case 'undo': { const l = list(S.sales).sort((a, b) => b.at - a.at)[0]; if (l) { DB.remove('sales/' + l.id); toast('Removed the last drink'); if (mode === 'local') sale(true); } break; }
    case 'copy': { const T = totals(), txt = `Sip Society – money (${new Date().toLocaleString('en-GB')})\nSpent: ${eur(T.spent)}\nStill to buy (planned): ${eur(T.toBuy)}\nLeft of €${CAP}: ${eur(CAP - T.spent - T.toBuy)}\n\nBought:\n${T.items.filter(i => i.paid > 0).map(i => `- ${i.name}: ${eur(i.paid)}${i.who ? ' (' + pname(i.who) + ')' : ''}`).join('\n')}\n\nSales: ${T.sales.length} drinks, ${eur(T.take)} (cash ${eur(T.cash)}, Wero ${eur(T.wero)})\nProfit: ${eur(T.take - T.spent)}`;
      navigator.clipboard?.writeText(txt).then(() => toast('Copied. Paste it anywhere'), () => toast('Copy was blocked on this device')); break; }
  }
});
document.addEventListener('submit', ev => {
  ev.preventDefault(); const f = ev.target.dataset.form;
  if (f === 'task') { const t = $('#newTask').value.trim(); if (!t) return; const who = $('#newWho').value;
    DB.push('tasks', {day: ui.day, time: 'any', who, text: t, done: false, order: 999, at: Date.now(), by: me}); if (who !== me) log(`${pname(me)} gave ${pname(who)} a task: “${t}”`);
    draft.newTask = ''; $('#newTask').value = ''; toast('Task added'); render(); }
  if (f === 'note') { const t = $('#newNote').value.trim(); if (!t) return; DB.push('notes', {t, by: me, at: Date.now()}); draft.newNote = ''; $('#newNote').value = ''; render(); }
});
document.addEventListener('input', ev => { if (['newTask','newNote','newWho'].includes(ev.target.id)) draft[ev.target.id] = ev.target.value; });
document.addEventListener('change', async ev => { if (ev.target.id === 'newWho') draft.newWho = ev.target.value;
  if (ev.target.id === 'ePhoto' && ev.target.files[0]) { try { grabEdit(); edit.img = await resizePhoto(ev.target.files[0]); drawItem(); } catch { toast('Could not read that photo'); } } });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && sheetOpen) closeSheet(); });
$('#tabs').addEventListener('click', e => { const t = e.target.closest('.tab'); if (!t) return; view = t.dataset.v; history.replaceState(null, '', '#' + view + (KEY ? '' : '')); render(); scrollTo({top: 0, behavior: 'smooth'}); });
$('#meBtn').addEventListener('click', () => { if (!ui.loaded) return; me = null; render(); });
$('#fab').addEventListener('click', () => { if (me) sale(false); });
setInterval(() => { if (view === 'today' && !sheetOpen && !document.activeElement?.matches('input,textarea,select')) render(); }, 60000);

start();
}
