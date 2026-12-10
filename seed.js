// Starting data. Written to the shared database once, on the very first open.
window.SIP_PEOPLE = [
  {id:'lucas',    name:'Lucas',    role:'Finance',       code:'RF', c:'#2b4a32'},
  {id:'trevinia', name:'Trevinia', role:'Production',    code:'RP', c:'#5e8c31'},
  {id:'mathilde', name:'Mathilde', role:'Stand',         code:'RS', c:'#d98f86'},
  {id:'lila',     name:'Lila',     role:'Communication', code:'RV', c:'#8a5a33'},
  {id:'iara',     name:'Iara',     role:'Marketing',     code:'RM', c:'#e3a96b'}
];
window.SIP_DAYS = [
  {id:'tue', label:'Tue 8',  long:'Tuesday 8 Dec',   date:'2026-12-08'},
  {id:'wed', label:'Wed 9',  long:'Wednesday 9 Dec', date:'2026-12-09'},
  {id:'thu', label:'Thu 10', long:'Thursday 10 Dec · sale day', date:'2026-12-10'},
  {id:'fri', label:'Fri 11', long:'Friday 11 Dec',   date:'2026-12-11'}
];
window.SIP_MENU = [
  {id:'tea-s',    kind:'tea',    name:'Ice Tea',  size:'250 ml', price:1.00},
  {id:'tea-l',    kind:'tea',    name:'Ice Tea',  size:'450 ml', price:1.50},
  {id:'matcha-s', kind:'matcha', name:'Matcha',   size:'200 ml', price:2.00},
  {id:'matcha-l', kind:'matcha', name:'Matcha',   size:'350 ml', price:3.00}
];
// Flavours (from the printed price poster). Lucas can change all of this in the Desk:
// the database's `menu` node then wins over these defaults on every page (display, till, team app, Desk).
window.SIP_FLAVOURS = {
  tea:    [{id:'peach', fr:'Pêche', en:'Peach', de:'Pfirsich', add:0}, {id:'lemon', fr:'Citron', en:'Lemon', de:'Zitrone', add:0}, {id:'hibiscus', fr:'Hibiscus', en:'Hibiscus', de:'Hibiskus', add:0}],
  matcha: [{id:'classic', fr:'Classique', en:'Classic', de:'Klassisch', add:0}, {id:'strawberry', fr:'Fraise', en:'Strawberry', de:'Erdbeere', add:0}]
};
// Stand-in drink photos, one per default flavour (credits in README). A flavour added later in the Desk
// gets its kind's first photo until the team uploads their own cut-out in the till.
window.SIP_PHOTOS = {tea: ['peach', 'lemon', 'hibiscus'], matcha: ['classic', 'strawberry']};
window.sipPhoto = (kind, f) => { const l = window.SIP_PHOTOS[kind] || window.SIP_PHOTOS.tea;
  return `img/menu/${kind in window.SIP_PHOTOS ? kind : 'tea'}-${l.includes(f) ? f : l[0]}.webp`; };
// lactose-free milk, only for drinks with milk
window.SIP_LF = {kinds:['matcha'], add:0};
// One menu for every page: sizes with prices, flavours per kind, the lactose-free option, and the price of a drink.
window.SipMenu = function (db) {
  db = db || {};
  const num = v => (v === '' || v == null || !isFinite(+v)) ? null : Math.round(+v * 100) / 100;
  const sizes = window.SIP_MENU.map((m, i) => { const o = db[m.id] || {}, p = num(o.price); return {...m, price: p > 0 ? p : m.price, ord: i}; });
  const fl = {};
  Object.keys(window.SIP_FLAVOURS).forEach(k => {
    const d = db.flavours && db.flavours[k];
    fl[k] = d ? Object.entries(d).map(([id, v]) => ({id, fr: v.fr || v.en || id, en: v.en || v.fr || id, de: v.de || v.en || v.fr || id, add: num(v.add) || 0, ord: +v.ord || 0})).sort((a, b) => a.ord - b.ord)
      : window.SIP_FLAVOURS[k].map((f, i) => ({...f, ord: i}));
  });
  const lf = {kinds: window.SIP_LF.kinds, add: num(db.lf && db.lf.add) ?? window.SIP_LF.add, on: !(db.lf && db.lf.on === false)};
  const M = {sizes, fl, lf,
    size: id => sizes.find(m => m.id === id),
    flavour: (kind, id) => (fl[kind] || []).find(f => f.id === id),
    hasLf: kind => lf.on && lf.kinds.includes(kind),
    // price of one drink: size + flavour supplement + lactose-free supplement
    unit: (id, f, l) => { const m = sizes.find(x => x.id === id); if (!m) return 0; const fv = (fl[m.kind] || []).find(x => x.id === f);
      return Math.round(((m.price || 0) + (fv ? fv.add : 0) + (l && lf.kinds.includes(m.kind) ? lf.add : 0)) * 100) / 100; },
    fname: (kind, id, lang) => { const f = (fl[kind] || []).find(x => x.id === id); return f ? (f[lang] || f.en) : id || ''; },
    // sales per flavour: one row per kind + flavour (sales made before flavours existed get f = null)
    byFlavour: sales => { const rows = []; Object.entries(fl).forEach(([k, a]) => { [...a.map(f => f.id), null].forEach(f => {
      const ss = sales.filter(x => { const m = sizes.find(y => y.id === x.m); return m && m.kind === k && (a.some(z => z.id === x.f) ? x.f : null) === f; });
      if (f !== null || ss.length) rows.push({kind: k, f, n: ss.length, lf: ss.filter(x => x.lf).length, cash: ss.filter(x => x.pay === 'cash').length, wero: ss.filter(x => x.pay === 'wero').length, rev: Math.round(ss.reduce((t, x) => t + (+x.price || 0), 0) * 100) / 100}); }); });
      return rows; },
    // the whole menu as stored in the database: menu/<size id>/price, menu/flavours, menu/lf (written in full on every edit)
    toDb: () => ({...Object.fromEntries(sizes.map(m => [m.id, {...(db[m.id] || {}), price: m.price}])),
      flavours: Object.fromEntries(Object.entries(fl).map(([k, a]) => [k, Object.fromEntries(a.map((f, i) => [f.id, {fr: f.fr, en: f.en, de: f.de, add: f.add, ord: i}]))])),
      lf: {add: lf.add, on: lf.on}})
  };
  return M;
};
window.SIP_CATS = [
  ['ing','Ingredients'],['serve','Serving'],['prep','Prep tools'],['money','Money'],['stand','Stand'],['hyg','Hygiene']
];
(function(){
  // [id, name, qty, cat, status, planned €, paid €, who, note]
  const I = [
    ['matcha','Matcha 40 g','2 boxes','ing','buy',6.98,null,'trevinia','Weigh after the trial. Under ~75 g left: buy a 3rd box (€3.49).'],
    ['protein','Protein matcha (free)','1','ing','ready',0,0,'trevinia','For the trial batch and the video only. Not sold as matcha.'],
    ['tea','Iced tea sachets','2 boxes','ing','buy',3.90,null,'trevinia','Test: does 1 sachet make 500 ml? If only 250 ml, buy 1 more box.'],
    ['milk','Milk 1 L','10','ing','buy',13.00,null,'trevinia','Straight into the school fridge (HACCP).'],
    ['sugar','Sugar 1 kg','2','ing','buy',2.60,null,'trevinia','Or bring it from home and set the price to 0.'],
    ['water','Water for the tea','~10 L','ing','home',0,null,'trevinia','Tap water.'],
    ['ice','Ice','~8 kg','ing','home',0,null,'','Sorted by the team. Frozen at home, cool box on Thursday.'],
    ['papercups','Paper cups 350 ml','40 (2 packs of 20)','serve','ready',null,2.76,'lucas','Bought at Action, 2 × €1.38. 40 cups, all 350 ml: fine for every size except the 500 ml tea.'],
    ['cups250','Plastic cups 250 ml','50','serve','buy',6.00,null,'trevinia','Only if the paper cups don’t cover the small size. Price is a guess.'],
    ['cups500','Plastic cups 500 ml','50','serve','buy',9.00,null,'trevinia','Only if the paper cups don’t cover the big size. Price is a guess.'],
    ['straws','Paper straws','100','serve','buy',1.58,null,'trevinia',''],
    ['napkins','Napkins','1 pack','serve','home',0,null,'mathilde',''],
    ['scoop','Ice scoop','1','serve','home',0,null,'trevinia','No hands in the ice.'],
    ['spoons','Stirring spoons','2','serve','home',0,null,'trevinia',''],
    ['jugs','Glass jars (clip lid)','2','prep','ready',null,13.90,'lucas','2 × 4.67 L clip jars at €6.95 (Action). No tap: pour with the measuring jug.'],
    ['shaker','Shaker or jar with lid','2','prep','home',0,null,'trevinia','Shake the matcha so it doesn’t clump.'],
    ['whisk','Whisk','1','prep','home',0,null,'trevinia',''],
    ['scale','Kitchen scale','1','prep','home',0,null,'trevinia','1.1 g (small) / 2 g (big) of matcha.'],
    ['mjug','Measuring jug','1','prep','home',0,null,'trevinia',''],
    ['coolbox','Cool box','1','prep','home',0,null,'trevinia','For the ice. The school fridge has no freezer.'],
    ['wero','Wero QR code','1','money','ready',0,null,'lucas','Printed. Tape it to the table.'],
    ['cashbox','Cash box','1','money','ready',0,2.95,'lucas','Christmas tin box 18.5 × 13.5 cm, bought at Action.'],
    ['float','Float in coins','€20','money','home',0,null,'lucas','10× €0.50, 5× €1, 5× €2.'],
    ['saleslist','Sales list + 2 pens','1','money','home',0,null,'lucas','Signed by 2 people (four-eyes).'],
    ['poster','Poster','1','stand','ready',0,null,'iara',''],
    ['deco','Wrapping paper (deco)','1 roll (500 × 70 cm)','stand','ready',null,0.99,'mathilde','Bought at Action. Christmas theme: tablecloth and board cover.'],
    ['table','Table','1','stand','ready',0,null,'','From the school, free.'],
    ['fridge','Fridge','1','stand','ready',0,null,'','From the school, free. No freezer.'],
    ['cloth','Tablecloth','1','stand','home',0,null,'mathilde',''],
    ['sign','Price sign','1','stand','home',0,null,'mathilde','Sizes + prices + “contains milk”.'],
    ['tape','Tape','1','stand','home',0,null,'mathilde',''],
    ['gloves','Gloves','1 box','hyg','home',0,null,'mathilde',''],
    ['sanitiser','Hand sanitiser','1','hyg','home',0,null,'mathilde',''],
    ['cleaning','Cleaning spray + cloths','1','hyg','home',0,null,'mathilde',''],
    ['hairties','Hair ties','a few','hyg','home',0,null,'mathilde',''],
    ['binbags','Bin bags','2','hyg','home',0,null,'mathilde','One for recycling, one for the rest. We tell the jury we sort waste at the stand.'],
    ['kitchenroll','Kitchen roll','1','hyg','home',0,null,'mathilde','For spills on the table.'],
    ['canister','Water canister or big bottles','~10 L','prep','home',0,null,'trevinia','To carry the tea water to the stand.'],
    ['marker','Marker pen','1','serve','home',0,null,'lila','Write S / L on the cups so nobody mixes up the sizes.'],
    ['ipad','iPad + charger','1','money','home',0,null,'lucas','For this app and the sale counter.'],
    ['board','Back board','1','stand','ready',0,null,'','From the school, free. Poster and menu go on it.']
  ];
  // [day, time, who ('all' = everyone), text, done]
  const T = [
    ['tue','08:05','all','Final materials list (stand, cups, napkins)',true],
    ['tue','08:05','lucas','Wero code',true],
    ['tue','08:05','lucas','CHIDA documentation',false],
    ['tue','08:05','lucas','Price list',false],
    ['tue','08:05','lucas','Cash box ready',false],
    ['tue','08:05','lucas','Invoices: collect the receipts and split the €22.10',false],
    ['tue','08:05','lila','Sales arguments (worksheet 6)',true],
    ['tue','08:05','iara','Finish the poster',false],
    ['tue','12:35','all','Promo video: shoot, cut, music',false],
    ['tue','evening','trevinia','Tea test: does 1 sachet make 500 ml?',false],
    ['tue','evening','trevinia','Buy the ingredients (needed for the production video Wed 10:00)',false],
    ['wed','08:05','all','Stand simulation in the classroom',false],
    ['wed','08:05','all','Sales training + sale simulation',false],
    ['wed','10:00','all','Test client: groups test each other (worksheets 7 + 8)',false],
    ['wed','10:00','lila','Hand out the posters',false],
    ['wed','10:00','trevinia','Production video: make a batch on camera (use the protein matcha)',false],
    ['wed','10:00','trevinia','Weigh the real matcha after the trial (under 75 g: 3rd box)',false],
    ['wed','10:00','lucas','Get the stand documents printed (sales list, price list)',false],
    ['wed','10:00','all','Finish the report (planning part)',false],
    ['wed','10:00','iara','Post the promo video',false],
    ['wed','evening','mathilde','Make the price sign (sizes + “contains milk”)',false],
    ['wed','evening','mathilde','Pack the stand kit: tablecloth, tape, deco, poster',false],
    ['wed','evening','mathilde','Pack the hygiene kit: gloves, sanitiser, spray, hair ties',false],
    ['wed','evening','lucas','Get the €20 float in coins',false],
    ['wed','evening','trevinia','Pack shaker, whisk, scale, measuring jug, cool box',false],
    ['thu','08:05','all','Set up the stand',false],
    ['thu','08:05','trevinia','Brew the tea, fill both jugs, milk into the fridge',false],
    ['thu','08:05','mathilde','Table: cloth, poster, Wero QR taped, price sign, hygiene kit',false],
    ['thu','08:05','lucas','Count the float with a 2nd person, start the sales list',false],
    ['thu','08:05','lila','Shift plan: nobody alone with the cash box',false],
    ['thu','08:55','all','SALE until 13:25. Tap every drink in the counter',false],
    ['thu','08:55','iara','Story / post: “we’re open in the hall”',false],
    ['thu','13:25','all','Take down the stand',false],
    ['thu','13:25','lucas','CHIDA + result with the teacher, count the cash with a 2nd person, sign the sales list',false],
    ['fri','08:05','lucas','Invoice reimbursement with the teacher',false],
    ['fri','08:05','all','Worksheet 9 (everyone hands it in)',false],
    ['fri','08:05','all','Individual reflection on the project',false],
    ['fri','08:05','all','Report',false]
  ];
  const now = Date.now(), items = {}, tasks = {};
  const TI = window.SIP_TR_ITEMS || {}, TT = window.SIP_TR_TASKS || {};
  I.forEach((r,i)=>{ const tr = {}; ['fr','de'].forEach(l => { const x = (TI[l]||{})[r[0]]; if (x) tr[l] = {name:x[0], note:x[1]}; });
    items[r[0]] = {name:r[1],qty:r[2],cat:r[3],status:r[4],plan:r[5],paid:r[6],who:r[7],note:r[8],img:r[0],order:i,at:now,tr}; });
  T.forEach((r,i)=>{ const tr = {}; ['fr','de'].forEach(l => { if (TT[l] && TT[l][i]) tr[l] = TT[l][i]; });
    tasks['t'+String(i).padStart(3,'0')] = {day:r[0],time:r[1],who:r[2],text:r[3],done:r[4],order:i,at:now,tr}; });
  window.SIP_SEED = {items, tasks};
})();
