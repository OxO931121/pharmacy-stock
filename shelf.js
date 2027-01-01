/* 商品櫃位：店內平面圖、每個櫃位每一層放什麼、快到期的在哪裡、掃描放入 */
'use strict';

/* ---------- 資料：改動先存在手機、畫面馬上變，背景再送；斷線會留著 ---------- */
const SHELF = {
  id: '', plan: null, base: null, items: [], layers: {}, def: 5, max: 12, ops: [], by: {}, saving: false, timer: 0, tries: 0, err: '',

  open: function (id) {
    clearTimeout(SHELF.timer); SHELF.id = id; SHELF.saving = false; SHELF.tries = 0; SHELF.err = '';
    SHELF.ops = store.get(id + '.shelfq', []); SHELF.use(store.get(id + '.shelf', null)); if (SHELF.ops.length) SHELF.later(800);
  },
  close: function () { clearTimeout(SHELF.timer); SHELF.id = ''; SHELF.use(null); SHELF.ops = []; },
  /** 後台的版本進來，再把手機上還沒送的改動疊上去 */
  use: function (d) {
    SHELF.base = d; SHELF.plan = d ? d.plan : null; SHELF.def = d ? d.defLayers : 5; SHELF.max = d ? d.maxLayers : 12;
    SHELF.items = d ? d.items.map(function (x) { return Object.assign({}, x, { exp: x.exp || '' }); }) : []; SHELF.layers = Object.assign({}, d ? d.layers : {});
    SHELF.ops.forEach(SHELF.apply); SHELF.index();
  },
  apply: function (o) {
    if (o.op === 'layers') { SHELF.layers[o.cab] = o.n; return; }
    // 舊版網頁留下來的改動沒有 exp：當作那個位置的全部
    const key = gtinKey(o.code), same = function (x) { return x.key === key && x.cab === o.cab && x.layer === o.layer && (o.exp === undefined || x.exp === o.exp); };
    if (o.op === 'del') { SHELF.items = SHELF.items.filter(function (x) { return !same(x); }); return; }
    if (!SHELF.items.some(same)) SHELF.items.push({ code: o.code, key: key, name: o.name, cab: o.cab, layer: o.layer, exp: o.exp || '' });
    if (o.layer > SHELF.count(o.cab)) SHELF.layers[o.cab] = o.layer;
  },
  index: function () { SHELF.by = {}; SHELF.items.forEach(function (x) { (SHELF.by[x.key] = SHELF.by[x.key] || []).push(x); }); },
  /** 這個商品放在哪些地方 */
  at: function (key) { return SHELF.by[key] || []; },
  /** 平面圖上的這個櫃位：[編號, 種類, x, y, 寬, 高, 角度, 預設層數] */
  cab: function (id) { return (SHELF.plan ? SHELF.plan.cabs : []).filter(function (c) { return c[0] === id; })[0] || []; },
  /** 這個櫃位有幾層：抽屜固定照平面圖（4 層）；其他的，手機改過的 → 平面圖寫的 → 預設 */
  count: function (cab) { const c = SHELF.cab(cab); return c[1] === 'draw' && c[7] || SHELF.layers[cab] || SHELF.cab(cab)[7] || SHELF.def; },
  inCab: function (cab, layer) { return SHELF.items.filter(function (x) { return x.cab === cab && (!layer || x.layer === layer); }); },
  cabs: function () { return SHELF.plan ? SHELF.plan.cabs.map(function (c) { return c[0]; }) : []; },
  do: function (ops) {
    ops.forEach(function (o) { SHELF.ops.push(o); SHELF.apply(o); }); SHELF.index(); store.set(SHELF.id + '.shelfq', SHELF.ops);
    SHELF.later(500); renderStatus(); refreshViews();
  },
  /** exp＝只放這個效期；空白＝沒有另外指定位置的效期都在這裡 */
  put: function (p, cab, layer, exp) { SHELF.last = { cab: cab, layer: layer }; return { op: 'put', code: p.barcode, name: p.name, cab: cab, layer: layer, exp: exp || '' }; },
  del: function (x) { return { op: 'del', code: x.code, cab: x.cab, layer: x.layer, exp: x.exp }; },
  back: function (x) { return { op: 'put', code: x.code, name: x.name, cab: x.cab, layer: x.layer, exp: x.exp }; },
  /** 把一個位置搬到某一層的第 i 個（i 不含它自己）。後台照存入的先後排，所以排在它後面的要拿起來重放一次 */
  move: function (x, layer, i) {
    const rest = SHELF.inCab(x.cab, layer).filter(function (y) { return !sameLot(x, y); }).slice(i), put = function (y) { return SHELF.back(Object.assign({}, y, { layer: layer })); };
    SHELF.do([SHELF.del(x)].concat(rest.map(SHELF.del), put(x), rest.map(put)));
  },
  last: null, onchange: null,
  show: function () { refreshViews(); if (SHELF.onchange) SHELF.onchange(); },
  later: function (ms) { clearTimeout(SHELF.timer); SHELF.timer = setTimeout(SHELF.save, ms); },
  save: async function () {
    if (SHELF.saving || !SHELF.ops.length || !SHELF.id) return;
    const id = SHELF.id, n = Math.min(SHELF.ops.length, 200), part = SHELF.ops.slice(0, n); SHELF.saving = true; renderStatus();
    let r = null, err = null; try { r = await api('apiShelfSave', id, part); } catch (e) { err = e; }
    if (id !== SHELF.id) return; // 換店了：沒送完的留在手機，下次進來再送
    SHELF.saving = false;
    if (err && (err.code === 'net' || err.code === 'key' || ++SHELF.tries < 3)) { if (err.code === 'net') { S.online = false; SHELF.tries++; } SHELF.later(Math.min(30000, 2000 * Math.max(1, SHELF.tries))); renderStatus(); return; }
    SHELF.tries = 0; SHELF.ops.splice(0, n); store.set(id + '.shelfq', SHELF.ops);
    if (err) { toast('位置沒有存到：' + err.message, { kind: 'bad' }); SHELF.load(); } else { S.online = true; store.set(id + '.shelf', r); SHELF.use(r); SHELF.show(); }
    if (SHELF.ops.length) SHELF.later(300); renderStatus();
  },
  load: async function () {
    const id = SHELF.id; if (!id || SHELF.saving) return;
    try { const d = await api('apiShelf', id); if (id !== SHELF.id || SHELF.saving) return; SHELF.err = ''; store.set(id + '.shelf', d); SHELF.use(d); SHELF.show(); }
    catch (e) { if (id !== SHELF.id) return; if (e.code === 'net') { S.online = false; renderStatus(); } if (!SHELF.plan) { SHELF.err = e.message; refreshViews(); } }
  },
};
/** 每一層的叫法：抽屜是「抽1-2」，其他是「第 2 層」 */
const isDraw = function (cab) { return SHELF.cab(cab)[1] === 'draw'; };
const layerText = function (cab, n) { return isDraw(cab) ? cab + '-' + n : '第 ' + n + ' 層'; };
const placeText = function (x) { return isDraw(x.cab) ? layerText(x.cab, x.layer) : x.cab + ' ' + layerText(x.cab, x.layer); };
/** 兩個位置記的是不是同一個商品的同一個效期 */
const sameLot = function (a, b) { return a.key === b.key && a.exp === b.exp; };
const spotText = function (x) { return placeText(x) + (x.exp ? '（' + x.exp + '）' : ''); };
/** 這個商品有沒有把某個效期另外放 */
const splitBy = function (key) { return SHELF.at(key).some(function (x) { return x.exp; }); };
/** 這一筆效期放在哪些位置：有指定這個效期的就是那裡，沒有就看沒指定效期的位置 */
const lotSpots = function (key, exp) { const l = SHELF.at(key), own = l.filter(function (x) { return x.exp === exp; }); return own.length ? own : l.filter(function (x) { return !x.exp; }); };
/** 這個位置放了哪幾筆效期 */
function spotLots(x) { const own = SHELF.at(x.key).map(function (y) { return y.exp; }); return S.prod ? lotsOf(shelfProd(x).key).filter(function (l) { return x.exp ? l.exp === x.exp : own.indexOf(l.exp) < 0; }) : []; }
const countProds = function (l) { const k = {}; l.forEach(function (x) { k[x.key] = 1; }); return Object.keys(k).length; };
const placeShort = function (key, exp) { const l = exp ? lotSpots(key, exp) : SHELF.at(key); return l.length ? l[0].cab + '-' + l[0].layer + (l.length > 1 ? ' 等 ' + l.length + ' 處' : '') : ''; };
const placePill = function (key, exp) { const t = S.st && S.st.shelf ? placeShort(key, exp) : ''; return t ? h('span.pill.pos', null, t) : null; };
/** 櫃位上的商品 → 商品資料。不在這家店清單裡的（只掃過位置、還沒盤過效期），先用記下來的品名 */
function shelfProd(x) { return prodByKey(x.key) || { barcode: x.code, barcode2: '', key: x.key, key2: '', name: x.name || x.code, cat: '', unit: '' }; }
/** 架上有沒有貨。沒庫存的不畫在層架上，位置還留著，補貨後回到原位。商品還沒載入時先當作有 */
function inStock(x) { return !S.prod || spotLots(x).length > 0; }
/** 3 個月內到期（含已過期）的效期，快的在前面 */
function soonLots() { return S.prod ? S.prod.lots.filter(function (l) { return Number(l.qty) > 0; }).map(function (l) { return { l: l, m: monthsLeft(l.exp) }; }).filter(function (x) { return x.m !== null && x.m <= 3; }).sort(function (a, b) { return a.l.exp < b.l.exp ? -1 : 1; }) : []; }

/* ---------- 平面圖 ---------- */
function svg(tag, attrs, kids) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  Object.keys(attrs || {}).forEach(function (k) { if (attrs[k] !== null && attrs[k] !== undefined) e.setAttribute(k, attrs[k]); });
  (kids || []).forEach(function (c) { if (c) e.appendChild(c.nodeType ? c : document.createTextNode(String(c))); }); return e;
}
/** o：tap(id)、cls(id)、badge(id) 紅色數字、sub(id) 小字 */
function shelfPlan(o) {
  const P = SHELF.plan, el = svg('svg', { viewBox: '0 0 ' + P.w + ' ' + P.h, class: 'plan', role: 'group', 'aria-label': '店內平面圖，大門在上面' });
  (P.marks || []).forEach(function (m) {
    const w = m[4], hh = m[5]; el.appendChild(svg('g', { class: 'mk ' + m[1] }, [m[1] === 'door' ? svg('ellipse', { cx: m[2], cy: m[3], rx: w / 2, ry: hh / 2 }) : svg('rect', { x: m[2] - w / 2, y: m[3] - hh / 2, width: w, height: hh, rx: 10 }), svg('text', { x: m[2], y: m[3] + 5 }, [m[0]])]));
  });
  const tops = [];
  P.cabs.forEach(function (c) {
    const id = c[0], w = c[4], hh = c[5], small = hh < 40 || w < 40, sub = o.sub ? o.sub(id) : '', n = o.badge ? o.badge(id) : 0;
    const g = svg('g', { class: 'cab ' + c[1] + ' ' + (o.cls ? o.cls(id) : ''), transform: 'translate(' + c[2] + ' ' + c[3] + ')', role: 'button', tabindex: 0, 'data-id': id, 'aria-label': id + ' 櫃位' + (sub !== '' ? '，' + sub + ' 個商品' : '') + (n ? '，' + n + ' 個快到期' : '') }, [
      svg('rect', { x: -w / 2 + 1.5, y: -hh / 2 + 1.5, width: w - 3, height: hh - 3, rx: small ? 9 : 11, transform: c[6] ? 'rotate(' + c[6] + ')' : null }),
      svg('text', { class: 'n', y: sub !== '' ? (small ? 1 : 1) : 6, 'font-size': small ? 15 : 19 }, [id]), sub !== '' ? svg('text', { class: 's', y: small ? 13 : 18, 'font-size': small ? 11 : 13 }, [sub]) : null]);
    const go = function () { buzz(6); o.tap(id); };
    g.addEventListener('click', go); g.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    el.appendChild(g);
    if (n) { const a = (c[6] || 0) * Math.PI / 180, dx = w / 2 - 6, dy = -hh / 2 + 5, x = c[2] + dx * Math.cos(a) - dy * Math.sin(a), y = c[3] + dx * Math.sin(a) + dy * Math.cos(a), bw = n > 9 ? 22 : 17; tops.push(svg('g', { class: 'bd', transform: 'translate(' + Math.min(P.w - bw / 2 - 1, x) + ' ' + Math.max(9.5, y) + ')', 'aria-hidden': 'true' }, [svg('rect', { x: -bw / 2, y: -8.5, width: bw, height: 17, rx: 8.5 }), svg('text', { y: 4.3 }, [n > 99 ? '99' : n])])); }
  });
  tops.forEach(function (x) { el.appendChild(x); }); return el;
}

/* ---------- 分頁 ---------- */
views.shelf = (function () {
  const v = { el: null }; let sb, body, mode = 'plan', seg;
  v.build = function () {
    mode = 'plan'; body = h('div');
    sb = searchBox('找商品放在哪裡', function () { if (sb.input.value.trim()) mode = 'plan'; v.render(); });
    seg = h('div.seg.two', { role: 'group', 'aria-label': '顯示' }, [['plan', '平面圖'], ['soon', '快到期']].map(function (x) { return h('button', { type: 'button', 'data-m': x[0], onclick: function () { if (mode === x[0]) return; mode = x[0]; if (mode === 'soon') sb.set(''); buzz(6); v.render(); } }, x[1]); }));
    v.el = h('section.view', { id: 'v-shelf' }, h('div.wrap', null, header('商品櫃位', 'shelf'), sb.el, seg, body)); return v.el;
  };
  v.show = function () { v.render(); };
  v.back = function () { if (sb.input.value) { sb.clear(); return true; } if (mode !== 'plan') { mode = 'plan'; v.render(); return true; } return false; };
  v.find = function (t) { mode = 'plan'; sb.set(t); go('shelf'); };
  v.render = function () {
    if (!v.el) return; const t = sb.input.value.trim(), y = v.el.scrollTop; body.textContent = '';
    seg.style.setProperty('--i', mode === 'plan' ? 0 : 1); seg.querySelectorAll('button').forEach(function (b) { const on = b.dataset.m === mode; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    if (!SHELF.plan) { body.appendChild(h('div.empty', null, SHELF.err ? '平面圖載入失敗：' + SHELF.err : '平面圖載入中…')); return; }
    const soon = soonLots(); if (mode === 'soon') drawSoon(soon); else drawPlan(t, soon);
    v.el.scrollTop = y;
  };
  function drawPlan(t, soon) {
    const hit = t && S.prod ? searchProds(t, 40) : [], on = {}, near = {}; hit.forEach(function (p) { SHELF.at(p.key).forEach(function (x) { on[x.cab] = 1; }); });
    // 還沒盤過效期、只記過位置的商品也要找得到
    if (t) { const k = norm(t); SHELF.items.forEach(function (x) { if (!hit.some(function (p) { return p.key === x.key; }) && !prodByKey(x.key) && norm(x.name).indexOf(k) >= 0) { hit.push(shelfProd(x)); on[x.cab] = 1; } }); }
    soon.forEach(function (x) { const seen = {}; lotSpots(x.l.key, x.l.exp).forEach(function (a) { if (!seen[a.cab]) { seen[a.cab] = 1; near[a.cab] = (near[a.cab] || 0) + 1; } }); });
    const num = {}; SHELF.items.filter(inStock).forEach(function (x) { (num[x.cab] = num[x.cab] || []).push(x); });
    Object.keys(num).forEach(function (c) { num[c] = countProds(num[c]); });
    body.appendChild(h('div.planBox', null, shelfPlan({ tap: function (id) { if (document.activeElement) document.activeElement.blur(); openCab(id, t ? hit.map(function (p) { return p.key; }) : null); }, sub: function (id) { return num[id] || ''; }, badge: function (id) { return t ? 0 : near[id] || 0; }, cls: function (id) { return t ? on[id] ? 'hit' : 'off' : num[id] ? '' : 'none'; } })));
    if (t) {
      if (!S.prod) body.appendChild(h('div.empty', null, '商品載入中…'));
      else if (!hit.length) body.appendChild(h('div.empty', null, '沒有「' + t + '」'));
      else { body.appendChild(h('div.hd', null, hit.length + ' 個商品')); body.appendChild(h('div.group', null, hit.map(prodRow))); }
      return;
    }
    body.appendChild(h('div.hint', null, '小字＝有庫存的商品數，紅色數字＝3 個月內到期。第 1 層是最上面。'));
    const un = unplaced(); body.appendChild(h('div.group', { style: 'margin-top:12px' }, h('button.row', { type: 'button', onclick: unplacedSheet }, h('div.m', null, h('div.t', null, '還沒設櫃位的商品'), h('div.s', null, '架上有貨，但還不知道放在哪裡')), h('span.v', null, S.prod ? un.length : '…'), chev())));
  }
  function drawSoon(soon) {
    if (!S.prod) { body.appendChild(h('div.empty', null, '商品載入中…')); return; }
    if (!soon.length) { body.appendChild(h('div.empty', null, '3 個月內沒有要到期的商品')); return; }
    const line = function (x, a) { const p = prodByKey(x.l.key); return h('button.row', { type: 'button', onclick: function () { if (p) openProduct(p); } }, h('div.m', null, h('div.t', null, x.l.name), h('div.s', { class: expClass(x.m) }, x.l.exp + '　' + monthsText(x.m))), a ? h('span.pill.pos', null, layerText(a.cab, a.layer)) : null, h('span.v.big', null, x.l.qty), chev()); };
    body.appendChild(h('div.hint', null, '照櫃位排，從大門開始走一圈。數量改成 0 就會從這裡消失。'));
    SHELF.cabs().forEach(function (id) {
      const l = []; soon.forEach(function (x) { lotSpots(x.l.key, x.l.exp).forEach(function (a) { if (a.cab === id) l.push([x, a]); }); }); if (!l.length) return;
      l.sort(function (a, b) { return a[1].layer - b[1].layer || (a[0].l.exp < b[0].l.exp ? -1 : 1); });
      body.appendChild(h('div.hd', null, h('b.cabNo', null, id), h('span', null, l.length + ' 筆'))); body.appendChild(h('div.group', null, l.map(function (x) { return line(x[0], x[1]); })));
    });
    const no = soon.filter(function (x) { return !lotSpots(x.l.key, x.l.exp).length; });
    if (no.length) { body.appendChild(h('div.hd', null, h('span', null, '還沒設櫃位'), h('span', null, no.length + ' 筆'))); body.appendChild(h('div.group', null, no.map(function (x) { return line(x, null); }))); }
  }
  function prodRow(p) {
    const lots = S.prod ? lotsOf(p.key) : [], m = lots.length ? monthsLeft(lots[0].exp) : null;
    return h('button.row', { type: 'button', onclick: function () { if (document.activeElement) document.activeElement.blur(); openProduct(p); } }, h('div.m', null, h('div.t', null, p.name), h('div.s', { class: expClass(m) }, lots.length ? '最近 ' + lots[0].exp + (m === null ? '' : '　' + monthsText(m)) : '沒有在架的效期')), placePill(p.key) || h('span.pill', null, '還沒設櫃位'), chev());
  }
  return v;
})();

function unplaced() { // 架上有貨、還沒設位置的商品（或其中某個效期），照分類排
  if (!S.prod) return []; const has = {}; S.prod.lots.forEach(function (l) { if (Number(l.qty) > 0 && !lotSpots(l.key, l.exp).length) has[l.key] = 1; });
  return S.prod.products.filter(function (p) { return has[p.key]; });
}
function unplacedSheet() {
  if (!S.prod) { toast('商品載入中，請稍等…'); return; }
  const wrap = h('div'), s = openSheet({ title: '還沒設櫃位', body: [wrap] });
  const draw = function () {
    const l = unplaced(), box = s.el.querySelector('.sbody'), y = box ? box.scrollTop : 0; s.setTitle('還沒設櫃位', l.length ? '剩 ' + l.length + ' 個。到櫃位前用「掃描放入」比較快' : ''); wrap.textContent = '';
    if (!l.length) { wrap.appendChild(h('div.empty', null, '架上的商品都設好位置了')); return; }
    const cats = S.prod.cats.concat(['']); cats.forEach(function (c) {
      const g = l.filter(function (p) { return c ? p.cat === c : S.prod.cats.indexOf(p.cat) < 0; }); if (!g.length) return;
      add(wrap, [h('div.hd', null, h('span', null, c || '沒有分類'), h('span', null, g.length + ' 個')), h('div.group', null, g.map(function (p) { const e = splitBy(p.key) ? lotsOf(p.key).filter(function (k) { return !lotSpots(p.key, k.exp).length; })[0] : null; return h('button.row', { type: 'button', onclick: function () { placeSheet(p, { done: draw, exp: e ? e.exp : '' }); } }, h('div.m', null, h('div.t', null, p.name), e ? h('div.s', null, e.exp + ' 這批還沒設') : null), chev()); }))]);
    }); if (box) box.scrollTop = y;
  }; draw();
}

/* ---------- 層架上的商品：盒子、扁盒、瓶子 ---------- */
/** 樣子是從品名猜的（試算表沒有記包裝），只影響外觀 */
function packShape(name) {
  if (/貼|繃|膠帶|敷料|膏|紗布/.test(name)) return 'flat';
  if (/錠|膠囊|粉|片|棒|盒|口罩/.test(name)) return '';
  return /液|水|乳|露|噴|糖漿|油|酒精|凝膠|滴|洗|瓶|罐/.test(name) ? 'bot' : '';
}
/** 顏色照商品分類，同一類同一色 */
function packHue(cat) { const i = S.prod ? S.prod.cats.indexOf(cat) : -1; return i < 0 ? null : Math.round(205 + i * 137.5) % 360; }
/** 架上的字很小，先拿掉品名開頭的「(30#/盒)」；同一層有另一個只差這段的就不拿 */
function packName(name, layer) { const cut = function (t) { return t.replace(/^\s*[(（][^)）]*[)）]\s*/, '') || t; }, c = cut(name); return layer.some(function (x) { const n = shelfProd(x).name; return n !== name && cut(n) === c; }) ? name : c; }
function packView(x, layer, today, hit, tap) {
  const p = shelfProd(x), lots = spotLots(x), m = lots.length ? monthsLeft(lots[0].exp) : null, near = m !== null && m <= 3, hue = packHue(p.cat);
  const ok = lots.length > 0 && lots.every(function (k) { return String(k.time).slice(0, 10) === today; }), sum = fmtNum(lots.reduce(function (t, k) { return t + Number(k.qty); }, 0));
  const el = h('button.pack', { type: 'button', class: (hit ? 'hit ' : '') + (lots.length ? '' : 'none'), title: p.name, 'aria-label': p.name + (x.exp ? '，只放 ' + x.exp : '') + (lots.length ? '，' + sum + ' 個，最近 ' + lots[0].exp + (m === null ? '' : ' ' + monthsText(m)) : '，沒有在架的效期') + (ok ? '，今天盤過' : ''), onclick: function () { tap(p); } },
    h('span.nm', null, packName(p.name, layer)), x.exp ? h('span.ex', null, x.exp) : null,
    h('span.pk', { class: packShape(p.name), style: hue === null ? null : '--h:' + hue + ';--s:62%' }, h('i.q', null, lots.length ? sum : '—'), near ? h('i.dt', { class: m < 1 ? '' : 'o' }) : null, ok ? tick(true) : null));
  el.spot = x; return { el: el, ok: ok, near: near };
}
/** 拖動層架上的商品：手機按住一下再拖（馬上滑＝捲動），滑鼠直接拖。drop(x, 層, 第幾個)；busy()＝正在拖或剛放開 */
let dragEnded = 0; // 放開時會重畫，所以記在外面，免得放開那一下被當成點商品
function dragPacks(rack, box, drop) {
  let d = null;
  const finish = function (ok) {
    if (!d) return; const g = d; d = null; clearTimeout(g.timer); cancelAnimationFrame(g.raf);
    ['pointermove', 'pointerup', 'pointercancel'].forEach(function (n) { document.removeEventListener(n, on[n]); }); document.removeEventListener('keydown', on.key, true);
    if (!g.live) return; dragEnded = Date.now(); g.ghost.remove(); g.bar.remove(); g.el.classList.remove('held'); rack.classList.remove('dragging'); rack.querySelectorAll('.lay.over').forEach(function (l) { l.classList.remove('over'); });
    drop(g.el.spot, ok && g.to ? g.to.layer : 0, ok && g.to ? g.to.i : 0);
  };
  const place = function () { // 手指在哪一層、哪兩個商品中間
    const lays = [].slice.call(rack.querySelectorAll('.lay')); let lay = lays[0]; lays.forEach(function (l) { if (d.y >= l.getBoundingClientRect().top) lay = l; });
    const goods = lay.querySelector('.goods'), all = [].slice.call(goods.querySelectorAll('.pack')).filter(function (e) { return e !== d.el; });
    let i = 0; all.forEach(function (e, k) { const b = e.getBoundingClientRect(); if (d.x > b.left + b.width / 2) i = k + 1; });
    lays.forEach(function (l) { l.classList.toggle('over', l === lay); });
    const at = all[i] ? all[i].offsetLeft - 5 : all.length ? all[i - 1].offsetLeft + all[i - 1].offsetWidth + 2 : 12;
    if (d.bar.parentNode !== goods) goods.appendChild(d.bar); d.bar.style.left = at + 'px';
    const n = Number(goods.dataset.l); if (!d.to || d.to.layer !== n || d.to.i !== i) { if (d.to) buzz(4); d.to = { layer: n, i: i }; } d.goods = goods;
  };
  const tickle = function () { // 拖到邊邊自動捲
    if (!d) return; if (!rack.isConnected) { finish(false); return; }
    const b = box.getBoundingClientRect(), g = d.goods.getBoundingClientRect(), sp = function (v, a, z, m) { return v < a + m ? -Math.min(12, (a + m - v) / 4) : v > z - m ? Math.min(12, (v - z + m) / 4) : 0; };
    box.scrollTop += sp(d.y, b.top, b.bottom, 48); d.goods.scrollLeft += sp(d.x, g.left, g.right, 34);
    place(); d.raf = requestAnimationFrame(tickle);
  };
  const lift = function () {
    const b = d.el.getBoundingClientRect(); d.live = true; d.dx = d.x - b.left; d.dy = d.y - b.top; d.ghost = d.el.cloneNode(true); d.ghost.classList.add('ghostPack'); d.ghost.setAttribute('aria-hidden', 'true'); d.bar = h('i.slotBar');
    document.body.appendChild(d.ghost); d.el.classList.add('held'); rack.classList.add('dragging'); buzz(14); follow(); place(); d.raf = requestAnimationFrame(tickle);
  };
  const follow = function () { d.ghost.style.transform = 'translate3d(' + (d.x - d.dx) + 'px,' + (d.y - d.dy) + 'px,0)'; };
  const on = {
    pointermove: function (e) {
      if (!d || e.pointerId !== d.id) return; d.x = e.clientX; d.y = e.clientY;
      if (d.live) { follow(); return; }
      if (Math.hypot(d.x - d.x0, d.y - d.y0) > (d.mouse ? 5 : 9)) { if (d.mouse) lift(); else finish(false); }
    },
    pointerup: function (e) { if (d && e.pointerId === d.id) { if (d.live) place(); finish(true); } },
    pointercancel: function (e) { if (d && e.pointerId === d.id) finish(false); },
    key: function (e) { if (e.key === 'Escape' && d && d.live) { e.preventDefault(); e.stopPropagation(); finish(false); } },
  };
  rack.addEventListener('pointerdown', function (e) {
    const el = e.target.closest('.pack'); if (!el || e.button > 0) return; if (d) { finish(false); return; } // 第二根手指：取消
    d = { el: el, id: e.pointerId, mouse: e.pointerType === 'mouse', x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, live: false, to: null };
    if (!d.mouse) d.timer = setTimeout(function () { if (d) lift(); }, 300);
    ['pointermove', 'pointerup', 'pointercancel'].forEach(function (n) { document.addEventListener(n, on[n]); }); document.addEventListener('keydown', on.key, true);
  });
  rack.addEventListener('touchmove', function (e) { if (d && d.live && e.cancelable) e.preventDefault(); }, { passive: false }); // 拿起來以後不要捲動
  rack.addEventListener('contextmenu', function (e) { if (d && !d.mouse) e.preventDefault(); });
  return { busy: function () { return !!(d && d.live) || Date.now() - dragEnded < 350; }, live: function () { return !!(d && d.live); } };
}

/* ---------- 一個櫃位：每一層放什麼 ---------- */
function openCab(id, hits) {
  let edit = false; const wrap = h('div');
  const swap = h('button.edbtn', { type: 'button', onclick: function () { edit = !edit; buzz(6); draw(); } });
  const s = openSheet({ title: id + ' 櫃位', extra: swap, body: [wrap], onclose: function () { SHELF.onchange = null; refreshViews(); } });
  const today = nowText().slice(0, 10);
  let dg = null;
  const dropped = function (x, layer, i) {
    const me = function (y) { return sameLot(x, y); }, old = SHELF.inCab(id, x.layer), was = old.findIndex(me), same = layer === x.layer;
    if (s.closed || !layer || was < 0 || (same && i === old.filter(inStock).findIndex(me))) { draw(); return; } // 沒有換位置，或拖的時候別人已經拿掉
    if (!same && SHELF.inCab(id, layer).some(me)) { draw(); toast(layerText(id, layer) + ' 已經有這個商品', { kind: 'bad' }); return; }
    // i 是畫面上的第幾個；中間可能有沒庫存、沒畫出來的，換成實際的第幾個
    const rest = SHELF.inCab(id, layer).filter(function (y) { return !me(y); }), vis = rest.filter(inStock), at = i < vis.length ? rest.indexOf(vis[i]) : vis.length ? rest.indexOf(vis[vis.length - 1]) + 1 : rest.length;
    const from = x.layer; SHELF.move(x, layer, at); buzz(10); draw();
    if (!same) toast('搬到 ' + layerText(id, layer), { action: '復原', onaction: function () { SHELF.move(Object.assign({}, x, { layer: layer }), from, was); draw(); } });
  };
  const draw = function (fresh) {
    if (s.closed || dg && dg.live()) return; const all = SHELF.inCab(id), shown = all.filter(inStock), gone = all.length - shown.length, n = SHELF.count(id), box = s.el.querySelector('.sbody'), y = box.scrollTop; let done = 0, near = 0;
    const groups = [], rack = h('div.rack'), left = {}; wrap.querySelectorAll('.goods').forEach(function (g) { left[g.dataset.l] = g.scrollLeft; }); wrap.textContent = '';
    for (let i = 1; i <= n; i++) (function (layer) {
      const full = SHELF.inCab(id, layer), l = edit ? full : full.filter(inStock);
      if (!edit) {
        rack.appendChild(h('div.lay', null, h('div.lh', null, h('b', null, layerText(id, layer) + (layer === 1 ? '（最上面）' : '')), l.length ? h('span', null, countProds(l) + ' 個商品') : null, h('button.link', { type: 'button', 'aria-label': '掃描放入' + layerText(id, layer), onclick: function () { scanInto(id, layer, draw); } }, '掃描放入')),
          h('div.goods', { 'data-l': layer }, l.length ? l.map(function (x) { const g = packView(x, l, today, hits && hits.indexOf(x.key) >= 0, function (p) { if (dg && dg.busy()) return; openProduct(p, { onclose: function () { setTimeout(draw, 0); } }); }); if (g.ok) done++; if (g.near) near++; return g.el; }) : h('div.nil', null, full.length ? '目前沒有庫存' : '還沒放商品')), h('div.plank')));
        return;
      }
      groups.push(h('div.hd.lay', null, h('b', null, layerText(id, layer) + (layer === 1 ? '（最上面）' : ''))));
      groups.push(h('div.group', null, l.length ? l.map(function (x) {
        const p = shelfProd(x), g = packView(x, l, today); if (g.ok) done++; if (g.near) near++;
        return h('div.row.crow.pl', null, h('button.minus', { type: 'button', 'aria-label': '從這層拿掉 ' + p.name, onclick: function () { SHELF.do([SHELF.del(x)]); draw(); toast('拿掉了 ' + p.name, { action: '復原', onaction: function () { SHELF.do([SHELF.back(x)]); draw(); } }); } }, h('i')), h('button.m', { type: 'button', 'aria-label': '搬動 ' + p.name, onclick: function () { placeSheet(p, { from: x, done: draw }); } }, h('div.t', null, p.name), h('div.s', null, (x.exp ? '只放 ' + x.exp + '　' : splitBy(x.key) ? '放其他效期　' : '') + (inStock(x) ? '點這裡搬到別的位置' : '沒有庫存，層架上不顯示'))), chev());
      }) : h('div.row.nil', null, '還沒放商品')));
    })(i);
    dg = edit ? null : dragPacks(rack, box, dropped);
    add(wrap, edit ? groups : [rack, gone ? h('div.group', { style: 'margin-top:12px' }, h('button.row', { type: 'button', onclick: function () { edit = true; buzz(6); draw(); } }, h('div.m', null, h('div.t', null, '沒有庫存，先不顯示'), h('div.s', null, '位置還留著，補貨後會回到原位')), h('span.v', null, gone), chev())) : null, shown.length ? h('div.hint.rackHint', null, '按住商品可以拖到別的位置或別層。盒子上的數字是架上數量，左右滑看整層。紅點：過期或不到 1 個月；橘點：3 個月內到期。') : null]);
    rack.querySelectorAll('.goods').forEach(function (g) { g.scrollLeft = left[g.dataset.l] || 0; });
    const used = all.reduce(function (t, x) { return Math.max(t, x.layer); }, 1);
    const set = function (d) { const k = n + d; if (k < 1 || k > SHELF.max) return; if (k < used) { toast(layerText(id, n) + ' 還有商品，先搬走才能減', { kind: 'bad' }); return; } SHELF.do([{ op: 'layers', cab: id, n: k }]); buzz(6); draw(); };
    if (isDraw(id)) wrap.appendChild(h('div', { style: 'height:calc(14px + env(safe-area-inset-bottom, 0px))' })); // 抽屜的層數是固定的，不給改
    else wrap.appendChild(h('div.group', { style: 'margin:20px 0 calc(10px + env(safe-area-inset-bottom, 0px))' }, h('div.qrow', null, h('div.m', null, h('div.t', null, '這個櫃位有幾層')), h('div.stepper', null, h('button', { type: 'button', 'aria-label': '少一層', onclick: function () { set(-1); } }, '−'), h('span', null, n), h('button', { type: 'button', 'aria-label': '多一層', onclick: function () { set(1); } }, '+')))));
    swap.textContent = edit ? '完成' : '編輯'; swap.classList.toggle('hidden', !all.length && !edit);
    const cnt = countProds(edit ? all : shown); s.setTitle(id + ' 櫃位', all.length ? [cnt + ' 個商品', near ? '　' : null, near ? h('span.m-orange', null, near + ' 個快到期') : null, done ? '　今天盤了 ' + done + ' 個' : ''] : '到櫃位前面，按「掃描放入」一個一個掃', swap);
    box.scrollTop = y; if (!fresh && hits) { const r = wrap.querySelector('.pack.hit'); if (r) { const g = r.parentNode; g.scrollLeft = r.offsetLeft - (g.clientWidth - r.offsetWidth) / 2; box.scrollTop = r.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - 90; } hits = null; }
  };
  SHELF.onchange = draw; draw(); GUIDE.sheet(['cab'], s);
}

/* ---------- 選位置 ---------- */
/** opt.from＝正在搬的那個位置；opt.exp＝先選好這個效期；opt.done＝改完要做的事 */
function placeSheet(p, opt) {
  opt = opt || {}; if (!SHELF.plan) { toast('平面圖載入中，請稍等…'); return; }
  let cab = opt.from ? opt.from.cab : '', exp = opt.from ? opt.from.exp : opt.exp || ''; const wrap = h('div'), s = openSheet({ title: opt.from ? '搬到哪裡？' : '放在哪裡？', sub: p.name + (opt.from && exp ? '　' + exp : ''), body: [wrap] });
  const mine = function () { return SHELF.at(p.key).filter(function (x) { return x.exp === exp; }); };
  /** 有兩個以上的效期（或已經分開放）時，先選這次要放哪個效期 */
  const expPick = function () {
    if (opt.from || !serverHas(24)) return null; const split = splitBy(p.key), l = lotsOf(p.key).map(function (k) { return k.exp; }); if (l.length < 2 && !split && !exp) return null;
    SHELF.at(p.key).forEach(function (x) { if (x.exp && l.indexOf(x.exp) < 0) l.push(x.exp); }); if (exp && l.indexOf(exp) < 0) l.push(exp);
    return h('div.expPick', { role: 'group', 'aria-label': '放哪個效期' }, [''].concat(l).map(function (e) { const on = e === exp; return h('button', { type: 'button', class: on ? 'on' : '', 'aria-pressed': on ? 'true' : 'false', onclick: function () { exp = e; buzz(6); draw(); } }, e || (split ? '其他效期' : '全部效期')); }));
  };
  const draw = function () {
    const all = SHELF.at(p.key), at = mine(), here = {}, split = splitBy(p.key); at.forEach(function (x) { here[x.cab] = 1; }); wrap.textContent = '';
    if (all.length && !opt.from) wrap.appendChild(h('div.group.now', null, all.map(function (x) { return h('div.qrow', null, h('div.m', null, h('div.t', null, placeText(x)), h('div.s', null, x.exp ? '只放 ' + x.exp : split ? '放其他效期' : '現在的位置')), h('button.link.red', { type: 'button', 'aria-label': '拿掉 ' + spotText(x), onclick: function () { SHELF.do([SHELF.del(x)]); draw(); if (opt.done) opt.done(); } }, '拿掉')); })));
    const pick = expPick(); if (pick) wrap.appendChild(pick);
    const L = SHELF.last; if (L && !opt.from && !at.some(function (x) { return x.cab === L.cab && x.layer === L.layer; })) wrap.appendChild(h('button.btn', { type: 'button', style: 'margin:0 0 12px', onclick: function () { put(L.cab, L.layer); } }, '跟上一個一樣：' + placeText(L)));
    wrap.appendChild(h('div.planBox.pick', null, shelfPlan({ tap: function (id) { cab = id; draw(); const e = wrap.querySelector('.lays'); if (e) e.scrollIntoView({ block: 'nearest', behavior: reduceMotion.matches ? 'auto' : 'smooth' }); }, cls: function (id) { return id === cab ? 'sel' : here[id] ? 'hit still' : ''; } })));
    const box = h('div.lays'); wrap.appendChild(box);
    if (!cab) { box.appendChild(h('div.hint', { style: 'justify-content:center' }, '先點櫃位，再選第幾層')); return; }
    const b = []; for (let i = 1; i <= SHELF.count(cab); i++) (function (k) { const on = at.some(function (x) { return x.cab === cab && x.layer === k; }); b.push(h('button.btn', { type: 'button', class: on ? '' : 'fill', disabled: on, 'aria-label': placeText({ cab: cab, layer: k }), onclick: function () { put(cab, k); } }, isDraw(cab) ? layerText(cab, k) : k)); })(i);
    add(box, [h('div.hd', null, h('b.cabNo', null, cab), h('span', null, '第幾層？' + (isDraw(cab) ? layerText(cab, 1) : '1') + ' 是最上面')), h('div.layBtns', { class: isDraw(cab) ? 'wide' : '' }, b)]);
  };
  async function put(c, k) {
    const at = mine(), ops = [SHELF.put(p, c, k, exp)]; let old = opt.from ? [opt.from] : [];
    if (!opt.from && at.length) { const a = await ask((exp ? exp + ' ' : '') + '原本放在 ' + at.map(placeText).join('、'), '要搬過來，還是兩邊都有放？', [{ text: '取消', value: '' }, { text: '兩邊都有', value: 'add' }, { text: '搬過來', value: 'move' }]); if (!a) return; if (a === 'move') old = at.slice(); }
    SHELF.do(old.map(SHELF.del).concat(ops)); buzz(14); s.close('ok'); toast((exp ? exp + ' ' : '') + (old.length ? '搬到 ' : '放在 ') + placeText({ cab: c, layer: k }), { kind: 'ok' }); if (opt.done) opt.done();
  }
  draw();
}
/** 商品卡片上，每個效期各自的位置按鈕。只有一個效期、也沒有分開放時不顯示 */
function lotPlace(p, l, many, done) {
  if (!S.st.shelf || p.isNew || !serverHas(24) || (!many && !splitBy(p.key))) return null;
  const b = h('button.lotpos', { type: 'button', onclick: function () { if (document.activeElement) document.activeElement.blur(); placeSheet(p, { exp: l.exp, done: done }); } });
  b.set = function () { const t = placeShort(p.key, l.exp); b.textContent = ''; add(b, [icon('pin'), h('span', null, t || '設櫃位')]); b.setAttribute('aria-label', l.exp + (t ? ' 放在 ' + lotSpots(p.key, l.exp).map(placeText).join('、') + '，點一下可以改' : ' 還沒設櫃位，點一下設定')); }; b.set(); return b;
}
/** 商品卡片上的位置按鈕 */
function placeChip(p, done) {
  if (!S.st.shelf || p.isNew) return null;
  const lab = h('span'), b = h('button.catchip.poschip', { type: 'button', onclick: function () { if (document.activeElement) document.activeElement.blur(); placeSheet(p, { done: b.done }); } }, icon('pin'), lab);
  const set = function () { const t = placeShort(p.key); lab.textContent = t || '設櫃位'; b.setAttribute('aria-label', t ? '櫃位 ' + SHELF.at(p.key).map(spotText).join('、') + '，點一下可以改' : '還沒設櫃位，點一下設定'); }; set(); b.done = function () { set(); if (done) done(); }; return b;
}

/* ---------- 掃描放入：一直掃，掃到就放好 ---------- */
function scanInto(cab, layer, redraw) {
  let n = 0, busy = false; const no = {}; const list = h('div.group'), cnt = h('div.hd'), res = h('div'), num = h('span');
  const sc = createScanner({ label: '開始掃', onfound: found });
  const sb = searchBox('或打品名、條碼', function (t) { drawFind(t); }, function (t) { if (isBarcodeLike(t)) { sb.set(''); drawFind(''); found(t); } });
  const step = function (d) { const k = layer + d; if (k < 1 || k > SHELF.count(cab)) return; layer = k; buzz(6); head(); };
  const s = openSheet({ title: '', body: [h('div.group', { style: 'margin-bottom:12px' }, h('div.qrow', null, h('div.m', null, h('div.t', null, '放到第幾層')), h('div.stepper', null, h('button', { type: 'button', 'aria-label': '上一層', onclick: function () { step(-1); } }, '−'), num, h('button', { type: 'button', 'aria-label': '下一層', onclick: function () { step(1); } }, '+')))), sc.el, sb.el, res, cnt, list],
    onclose: function () { sc.stop(); redraw(); const k = Object.keys(no).length; if (n) toast('放好 ' + n + ' 個' + (k ? '，其中 ' + k + ' 個沒有庫存，層架上先不顯示' : ''), { kind: 'ok' }); } });
  const head = function () { s.setTitle(placeText({ cab: cab, layer: layer }), '一直掃就好，掃到就放進這一層'); num.textContent = layer; cnt.textContent = n ? '這次放入 ' + n + ' 個' : ''; };
  head(); GUIDE.sheet(['into'], s);
  function drawFind(t) {
    res.textContent = ''; if (!t || !S.prod) return; const f = searchProds(t, 8);
    res.appendChild(f.length ? h('div.group', { style: 'margin-bottom:12px' }, f.map(function (p) { return h('button.row', { type: 'button', onclick: function () { sb.set(''); drawFind(''); sb.input.blur(); place(p); } }, h('div.m', null, h('div.t', null, p.name), h('div.s', null, SHELF.at(p.key).map(spotText).join('、') || '還沒設櫃位')), icon('plus', 'plus')); })) : h('div.hint', { style: 'margin-bottom:12px' }, '清單裡沒有，用掃條碼的試試'));
  }
  function place(p) {
    const at = SHELF.at(p.key), here = at.filter(function (x) { return x.cab === cab && x.layer === layer; })[0], other = at.filter(function (x) { return x !== here; }), gen = other.filter(function (x) { return !x.exp; });
    if (here) { toast(p.name + ' 已經在這一層'); sc.resume(); return; }
    const op = SHELF.put(p, cab, layer), lay = layer, me = { key: p.key, cab: cab, layer: lay, exp: '' }; SHELF.do([op]); n++; head(); const tag = lay + '|' + p.key, empty = !inStock(me); if (empty) no[tag] = 1;
    const r = h('div.row.in', null, tick(), h('div.m', null, h('div.t', null, p.name), h('div.s', null, layerText(cab, lay) + (empty ? '　沒有庫存，層架上先不顯示' : '') + (other.length ? '　原本在 ' + other.map(spotText).join('、') : ''))),
      gen.length ? h('button.link', { type: 'button', onclick: function (e) { SHELF.do(gen.map(SHELF.del)); e.currentTarget.parentNode.querySelector('.s').textContent = layerText(cab, lay) + '　已從原本的位置搬過來'; e.currentTarget.remove(); buzz(6); } }, '搬過來') : null,
      h('button.link.red', { type: 'button', 'aria-label': '不要放 ' + p.name, onclick: function () { SHELF.do([{ op: 'del', code: op.code, cab: cab, layer: lay, exp: '' }]); r.remove(); n--; delete no[tag]; head(); } }, '取消'));
    list.insertBefore(r, list.firstChild); buzz(14); sc.resume();
  }
  async function found(raw) {
    if (busy) return; const g = parseGs1(raw), code = g ? g.gtin : String(raw || '').normalize('NFKC').replace(/\s+/g, '');
    if (!S.prod) { toast('商品載入中，請稍等…'); sc.resume(); return; }
    if (!isBarcodeLike(code)) { toast('這不是商品條碼', { kind: 'bad' }); sc.resume(); return; }
    const key = gtinKey(code); let p = prodByKey(key);
    if (!p) {
      busy = true; const close = toast('到商品總表找…', { ms: 60000 });
      try { const d = await api('apiProductFind', cur(), code, 1); if (d.exact) p = prodByKey(d.products[0].key) || d.products[0]; } catch (e) { close(); busy = false; toast(e.code === 'net' ? '要連上網路才能找新商品' : e.message, { kind: 'bad' }); sc.resume(); return; }
      close(); busy = false; if (s.closed) return;
    }
    if (p) { place(p); return; }
    if (!await ask('總表沒有這個條碼', code + '\n要現在建檔嗎？', [{ text: '跳過', value: false }, { text: '建檔', value: true }])) { sc.resume(); return; }
    openProduct({ barcode: code, key: key, name: '', isNew: true }, { onclose: function (why) { setTimeout(function () { const q = why === 'sent' && prodByKey(key); if (q && !s.closed) place(q); else sc.resume(); }, 0); } });
  }
}
