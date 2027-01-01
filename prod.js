/* 商品效期：掃商品或搜尋 → 看在架的效期、改數量、加新效期 */
'use strict';

function hasKey(p, key) { return p.key === key || (p.key2 && p.key2 === key) || !!(p.more && p.more.some(function (c) { return gtinKey(c) === key; })); }
function prodByKey(key) { return S.prod ? S.prod.products.filter(function (p) { return p.key === key; })[0] || S.prod.products.filter(function (p) { return hasKey(p, key); })[0] || null : null; }
/** 畫面上顯示的條碼：「無條碼-XXX」補過條碼就顯示補的那個 */
function codeText(p) { return /^無條碼/.test(p.barcode) ? p.barcode2 || '還沒有條碼' : p.barcode; }
function lotsOf(key) { return S.prod.lots.filter(function (l) { return l.key === key && Number(l.qty) > 0; }).sort(function (a, b) { return a.exp < b.exp ? -1 : a.exp > b.exp ? 1 : 0; }); }
function expClass(m) { return m === null ? '' : m <= 3 ? 'm-red' : m <= 12 ? 'm-orange' : ''; }
function dayText(t) { const s = timeText(t); return s.slice(0, 2) === '今天' ? '今天' : s.split(' ')[0]; }
function searchProds(text, limit) {
  const k = norm(text), gk = gtinKey(text), out = [];
  if (!k) return [];
  S.prod.products.forEach(function (p, i) {
    const n = norm(p.name); let s = 0;
    if (n === k || hasKey(p, gk)) s = 3; else if (n.indexOf(k) === 0) s = 2; else if (n.indexOf(k) !== -1 || p.barcode.indexOf(k) !== -1 || (p.barcode2 && p.barcode2.indexOf(k) !== -1) || (p.more && p.more.some(function (c) { return c.indexOf(k) !== -1; }))) s = 1;
    if (s) out.push({ p: p, s: s, i: i });
  });
  return out.sort(function (a, b) { return b.s - a.s || a.i - b.i; }).slice(0, limit).map(function (x) { return x.p; });
}
/** 還沒送出的效期：重新載入後補回畫面 */
function reapplyProd() { if (S.prod) Q.jobs.forEach(function (j) { if (j.kind === 'prod' && j.store === cur() && j.state === 'wait') applyProd(j.local); }); }
function applyProd(l) {
  if (!S.prod || !l) return;
  const have = prodByKey(l.p.key);
  if (!have) S.prod.products.push(Object.assign({}, l.p, { cat: l.p.cat || l.cat, isNew: undefined })); else if (l.cat && (!have.cat || l.recat)) have.cat = l.cat;
  l.entries.forEach(function (e) { const lot = S.prod.lots.filter(function (x) { return x.key === l.p.key && x.exp === e.exp; })[0]; if (lot) lot.qty = String(e.value); else S.prod.lots.push({ barcode: l.p.barcode, key: l.p.key, name: l.p.name, exp: e.exp, qty: String(e.value), time: '', note: '' }); });
}
function doneProd(job, r, line) {
  if (job.fn === 'apiProductCat') { line.detail = '分類 ' + (r.oldCat || '（沒有）') + ' → ' + r.cat; if (job.store === cur() && S.prod) store.set(cur() + '.prod', S.prod); return; }
  line.detail = r.results.map(function (x) { return x.isNew ? x.exp + ' 新增 ' + x.newQty : x.exp + '：' + x.oldQty + ' → ' + x.newQty; }).join('、');
  if (job.store !== cur() || !S.prod) return;
  if (!Q.jobs.some(function (j) { return j.kind === 'prod' && j.key === job.key; })) S.prod.lots = S.prod.lots.filter(function (l) { return l.key !== job.key; }).concat(r.lots);
  store.set(cur() + '.prod', S.prod); if (Date.now() - S.prodAt > 45000 && !Q.jobs.length) loadProd();
}

views.prod = (function () {
  const v = { el: null }; let list, sb, scanner, near = false, master = null, seq = 0;
  v.build = function () {
    zxingDataMatrix(); master = null; near = false;
    scanner = createScanner({ label: '掃商品條碼', onfound: function (c) { sb.set(''); v.lookup(c); } });
    sb = searchBox('品名或條碼', function () { master = null; v.render(); }, function (t) { if (t) v.lookup(t); });
    list = h('div'); v.scanner = scanner;
    v.el = h('section.view', { id: 'v-prod' }, h('div.wrap', null, header('商品效期', 'prod'), scanner.el, h('div.camAlt', null, h('button.link', { type: 'button', onclick: async function () { const c = await photoCode(); if (c) v.lookup(c); } }, '鏡頭不能用？拍照辨識')), sb.el, list));
    return v.el;
  };
  function zxingDataMatrix() { zxRead.dm = true; } // 商品的二維條碼可能帶效期
  v.show = function () { v.render(); };
  v.hide = function () { scanner.stop(); };
  v.back = function () { if (!sb.input.value) return false; sb.clear(); return true; };
  v.clear = function () { sb.set(''); master = null; };
  v.render = function (newId) {
    const t = sb.input.value.trim(); list.textContent = '';
    if (!S.prod) { list.appendChild(h('div.empty', null, S.loading.prod ? '第一次使用，正在載入商品…' : '商品還沒載入，連上網路後會自動載入')); return; }
    if (t) {
      const f = searchProds(t, 40);
      if (f.length) list.appendChild(h('div.group', null, f.map(row)));
      if (master && master.t === t) {
        const more = master.list.filter(function (p) { return !f.some(function (x) { return x.key === p.key; }); });
        if (more.length) { list.appendChild(h('div.hd', null, h('span', null, '商品總表'), h('span', null, master.total > master.list.length ? '共 ' + master.total + ' 個，打完整一點可以縮小' : ''))); list.appendChild(h('div.group', null, more.map(row))); }
        else if (!f.length) list.appendChild(h('div.empty', null, '商品總表裡也沒有「' + t + '」。新商品請直接掃條碼建檔'));
      } else list.appendChild(h('button.btn', { type: 'button', style: 'margin-top:12px', onclick: function () { findMaster(t); } }, icon('search'), '到商品總表找「' + t + '」'));
      return;
    }
    const soon = S.prod.lots.filter(function (l) { return Number(l.qty) > 0; }).map(function (l) { return { l: l, m: monthsLeft(l.exp) }; }).filter(function (x) { return x.m !== null && x.m <= 3; }).sort(function (a, b) { return a.l.exp < b.l.exp ? -1 : 1; });
    const mine = S.log.filter(function (l) { return l.store === cur() && l.kind === 'prod'; });
    if (mine.length) { list.appendChild(h('div.hd', null, '最近盤點')); list.appendChild(h('div.group', null, mine.slice(0, near ? 3 : 8).map(function (l) { return logRow(l, l.id === newId); }))); }
    if (soon.length) {
      list.appendChild(h('div.hd', null, h('span', null, '3 個月內到期'), h('span', null, soon.length + ' 筆')));
      list.appendChild(h('div.group.near', null, soon.slice(0, near ? 999 : 6).map(function (x) { return h('button.row', { type: 'button', onclick: function () { const p = prodByKey(x.l.key); if (p) openProduct(p); } }, h('div.m', null, h('div.t', null, x.l.name), h('div.s', { class: expClass(x.m) }, x.l.exp + '　' + monthsText(x.m))), placePill(x.l.key, x.l.exp), h('span.v.big', null, x.l.qty), chev()); })));
      if (soon.length > 6) list.appendChild(h('button.btn', { type: 'button', style: 'margin-top:12px', onclick: function () { near = !near; v.render(); } }, near ? '收起來' : '全部列出來'));
    } else if (!mine.length) list.appendChild(h('div.empty', null, '3 個月內沒有要到期的商品。掃條碼或打品名開始盤點'));
  };
  function row(p) {
    const lots = lotsOf(p.key), m = lots.length ? monthsLeft(lots[0].exp) : null;
    return h('button.row', { type: 'button', onclick: function () { if (document.activeElement) document.activeElement.blur(); openProduct(p); } }, h('div.m', null, h('div.t', null, p.name), h('div.s', { class: expClass(m) }, lots.length ? '最近 ' + lots[0].exp + (m === null ? '' : '　' + monthsText(m)) : p.cat ? '沒有在架的效期' : '還沒管效期')), h('span.v', null, lots.length ? lots.length + ' 個效期' : ''), placePill(p.key), chev());
  }
  async function findMaster(t) {
    const me = ++seq, close = toast('到商品總表找…', { ms: 60000 });
    try { const d = await api('apiProductFind', cur(), t, 30); if (me === seq && sb.input.value.trim() === t) { master = { t: t, list: d.products.map(function (p) { return prodByKey(p.key) || p; }), total: d.total || d.products.length }; v.render(); } } catch (e) { toast(e.message, { kind: 'bad' }); }
    close();
  }
  v.lookup = async function (raw) {
    const again = function () { scanner.resume(); };
    if (!S.prod) { toast('商品載入中，請稍等…'); await loadProd(); if (!S.prod) { toast('商品還沒載入，連上網路再試', { kind: 'bad' }); again(); return; } }
    const g = parseGs1(raw), code = g ? g.gtin : String(raw).normalize('NFKC').replace(/\s+/g, ''), exp = g ? g.exp : '';
    if (g || isBarcodeLike(code)) {
      const key = gtinKey(code); let p = prodByKey(key);
      if (!p) {
        const close = toast('到商品總表找…', { ms: 60000 });
        try { const d = await api('apiProductFind', cur(), code, 1); if (d.exact) p = prodByKey(d.products[0].key) || d.products[0]; } catch (e) { close(); toast('要連上網路才能找新商品', { kind: 'bad' }); again(); return; }
        close();
      }
      openProduct(p || { barcode: code, key: key, name: '', isNew: true }, { exp: exp, onclose: again }); return;
    }
    const f = searchProds(code, 2); if (f.length === 1) openProduct(f[0]); else if (!f.length) findMaster(raw); else sb.input.blur();
  };
  return v;
})();

/** 改分類：選了就存，不用填數量。每家店共用同一份商品資料。標題旁的「編輯」可以新增、排序、刪除分類 */
function pickCat(p, done) {
  const can = serverHas(15); // 後台 V2.15 才有分類編輯
  const wrap = h('div'); let ed = null;
  const swap = h('button.edbtn', { type: 'button', onclick: function () { if (ed) { ed.save(); ed = null; pick(); } else edit(); } });
  const s = openSheet({ title: '改分類', sub: p.name, extra: can ? swap : null, body: [wrap], onclose: function () { if (ed) ed.save(); } }), box = s.el.querySelector('.sbody');
  pick(); if (can) GUIDE.sheet(['catPick'], s);
  return s;

  function pick() {
    swap.textContent = '編輯'; swap.setAttribute('aria-label', '編輯分類清單'); s.setTitle('改分類', p.name, can ? swap : null); wrap.textContent = '';
    add(wrap, [h('div.group', null, S.prod.cats.map(function (c) {
      return h('button.row', { type: 'button', 'aria-current': c === p.cat ? 'true' : 'false', onclick: function () {
        s.close('pick'); if (c === p.cat) return;
        const old = p.cat, local = { p: { barcode: p.barcode, barcode2: p.barcode2, key: p.key, key2: p.key2, more: p.more, name: p.name, cat: p.cat, unit: p.unit }, cat: c, recat: true, entries: [] };
        applyProd(local); store.set(cur() + '.prod', S.prod); done(c);
        enqueue({ store: cur(), kind: 'prod', fn: 'apiProductCat', key: p.key, title: p.name, local: local, detail: '分類 ' + old + ' → ' + c, args: [cur(), p.barcode, c] });
        buzz(14); toast('分類改成 ' + c, { kind: 'ok' });
      } }, h('div.m', null, h('div.t', null, c)), c === p.cat ? tick(true) : null);
    })), h('div.hint', { style: 'padding-bottom:calc(8px + env(safe-area-inset-bottom, 0px))' }, '每家店共用，其他店也會一起改')]);
    // 分類多的時候，打開就停在目前的分類
    const on = wrap.querySelector('[aria-current=true]');
    box.scrollTop = on ? on.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - (box.clientHeight - on.offsetHeight) / 2 : 0;
  }
  function edit() {
    swap.textContent = '完成'; swap.setAttribute('aria-label', '完成編輯'); s.setTitle('編輯分類', '按住右邊的三條線，上下拖曳排順序', swap); wrap.textContent = '';
    ed = catEditor(box); wrap.appendChild(ed.el); box.scrollTop = 0;
  }
}

/** 分類清單編輯：新增、刪除馬上存；順序在 save() 時存（按完成或關掉卡片） */
function catEditor(box) {
  let base = S.prod.cats.slice(), list = base.slice(), busy = false;
  const inp = h('input.qin.txt', { type: 'text', placeholder: '新的分類名稱', 'aria-label': '新的分類名稱', autocomplete: 'off', maxlength: '20' });
  inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); addCat(); } });
  const g = h('div.group.cats');
  const el = h('div', null, h('div.btns', { style: 'margin-bottom:14px' }, inp, h('button.btn.fill', { type: 'button', style: 'flex:0 0 88px', onclick: addCat }, '新增')), g,
    h('div.hint', { style: 'padding-bottom:calc(8px + env(safe-area-inset-bottom, 0px))' }, '每家店共用，試算表的主畫面也照這個順序'));
  draw();
  return { el: el, save: save };

  function draw(flash) {
    g.textContent = '';
    list.forEach(function (c) {
      const grip = h('button.grip', { type: 'button', 'aria-label': '移動 ' + c + '，按上下鍵也可以' }, icon('grip'));
      const r = h('div.row.crow', { class: c === flash ? 'new' : '' }, h('button.minus', { type: 'button', 'aria-label': '刪除分類 ' + c, onclick: function () { delCat(c); } }, h('i')), h('div.m', null, h('div.t', null, c)), grip);
      grip.addEventListener('pointerdown', function (e) { drag(e, r, grip); });
      grip.addEventListener('keydown', function (e) {
        const d = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0, i = list.indexOf(c); if (!d || i + d < 0 || i + d >= list.length) return;
        e.preventDefault(); list.splice(i, 1); list.splice(i + d, 0, c); draw(); g.children[i + d].querySelector('.grip').focus();
      });
      g.appendChild(r);
      if (c === flash) requestAnimationFrame(function () { box.scrollTop = r.offsetTop - box.clientHeight / 2; });
    });
  }
  function drag(e, r, grip) {
    if (e.button > 0 || busy) return; e.preventDefault();
    const rows = Array.from(g.children), from = rows.indexOf(r), hh = r.offsetHeight, tops = rows.map(function (x) { return x.offsetTop; }), y0 = e.clientY, s0 = box.scrollTop;
    let y = y0, to = from, raf = 0, live = true;
    try { grip.setPointerCapture(e.pointerId); } catch (x) { /* 測試環境 */ }
    g.classList.add('sorting'); r.classList.add('lift'); buzz(8);
    const place = function () {
      const min = tops[0] - tops[from], max = tops[tops.length - 1] - tops[from], dy = Math.max(min - 12, Math.min(max + 12, y - y0 + box.scrollTop - s0)), mid = tops[from] + dy + hh / 2;
      r.style.transform = 'translate3d(0,' + dy + 'px,0) scale(1.02)';
      let n = 0; rows.forEach(function (x, i) { if (i !== from && tops[i] + x.offsetHeight / 2 < mid) n++; });
      if (n !== to) { to = n; buzz(5); rows.forEach(function (x, i) { if (i !== from) x.style.transform = i > from && i <= to ? 'translate3d(0,' + -hh + 'px,0)' : i < from && i >= to ? 'translate3d(0,' + hh + 'px,0)' : ''; }); }
    };
    const tickScroll = function () { // 拖到上下邊緣時自動捲動
      if (!live) return; const b = box.getBoundingClientRect(), up = b.top + 56 - y, dn = y - (Math.min(b.bottom, innerHeight) - 56), v = up > 0 ? -Math.min(14, 2 + up / 5) : dn > 0 ? Math.min(14, 2 + dn / 5) : 0;
      if (v) { box.scrollTop += v; place(); } raf = requestAnimationFrame(tickScroll);
    };
    const move = function (ev) { if (ev.pointerId !== e.pointerId) return; y = ev.clientY; place(); };
    const end = function (ev) {
      if (!live || (ev.pointerId !== undefined && ev.pointerId !== e.pointerId)) return; live = false; cancelAnimationFrame(raf);
      grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', end); grip.removeEventListener('pointercancel', end);
      if (ev.type === 'pointercancel') to = from;
      r.classList.add('drop'); r.style.transform = 'translate3d(0,' + (tops[to] - tops[from]) + 'px,0)';
      if (to === from) rows.forEach(function (x) { if (x !== r) x.style.transform = ''; });
      const c = list.splice(from, 1)[0]; list.splice(to, 0, c);
      setTimeout(function () { g.classList.remove('sorting'); draw(); }, reduceMotion.matches ? 0 : 200);
    };
    grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', end); grip.addEventListener('pointercancel', end);
    raf = requestAnimationFrame(tickScroll);
  }
  function use(cats) { if (S.prod) { S.prod.cats = cats; store.set(cur() + '.prod', S.prod); } }
  /** 回傳後台的結果；沒存成就提示並回傳 null */
  async function send(op, value) {
    if (busy) return null; busy = true;
    const close = toast('儲存中…', { ms: 60000 }); let r = null;
    try { r = await api('apiCats', cur(), op, value); } catch (e) { toast(e.code === 'net' ? '要連上網路才能改' : '沒有改：' + e.message, { kind: 'bad' }); }
    close(); busy = false;
    if (r && !r.ok) { toast(r.message, { kind: 'bad' }); r = null; }
    if (r) { base = r.cats.slice(); use(r.cats); }
    return r;
  }
  async function addCat() {
    const v = inp.value.replace(/\s+/g, ' ').trim(); if (!v) { shake(inp); return; }
    const before = list.slice(), r = await send('add', v); if (!r) return;
    const name = r.cats.filter(function (c) { return before.indexOf(c) === -1; })[0] || v;
    if (list.indexOf(name) === -1) list.splice(list[list.length - 1] === '其他' ? list.length - 1 : list.length, 0, name); // 還沒存的順序保留
    inp.value = ''; inp.blur(); draw(name); toast('新增了 ' + name, { kind: 'ok' });
  }
  async function delCat(c) {
    if (busy || !await ask('刪除「' + c + '」？', '底下還有商品的分類不能刪。', [{ text: '取消', value: false }, { text: '刪除', red: true, value: true }])) return;
    const r = await send('del', c); if (!r) return;
    list = list.filter(function (x) { return x !== c; }); draw(); toast('刪掉了', { kind: 'ok' });
  }
  async function save() {
    if (list.join('\n') === base.join('\n')) return;
    const prev = base.slice(); use(list.slice());
    const r = await send('order', list.slice());
    if (r) toast('順序改好了', { kind: 'ok' }); else use(prev);
  }
}

/** 後台回來的商品資料套到手機上：品名、條碼 */
function applyEdit(p, q) {
  const set = function (x) { x.name = q.name; x.barcode2 = q.barcode2; x.key2 = q.key2; x.more = q.more; };
  set(p); if (!S.prod) return;
  S.prod.products.forEach(function (x) { if (x.key === q.key) set(x); });
  S.prod.lots.forEach(function (l) { if (l.key === q.key) l.name = q.name; });
  store.set(cur() + '.prod', S.prod); refreshViews();
}
/** 編輯商品：改品名、加條碼、刪掉加的條碼。直接存（要連網路），每家店共用 */
function editProduct(p, done) {
  let busy = false;
  const name = h('textarea.qin.txt.area', { rows: '2', 'aria-label': '品名', autocomplete: 'off', maxlength: '100' }); name.value = p.name;
  const saveBtn = h('button.btn.fill', { type: 'button', disabled: true, onclick: saveName }, '儲存品名'), list = h('div.group.codes');
  const clean = function () { return name.value.replace(/\s+/g, ' ').trim(); };
  name.addEventListener('input', function () { saveBtn.disabled = !clean() || clean() === p.name; });
  name.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); if (!saveBtn.disabled) saveName(); } });
  const inp = h('input.qin.txt', { type: 'text', inputMode: 'numeric', placeholder: '或手動輸入條碼', 'aria-label': '要加的條碼', autocomplete: 'off' });
  inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') addCode(inp.value); });
  const sc = createScanner({ label: '掃要加的條碼', onfound: addCode });
  const s = openSheet({ title: '編輯商品', sub: '每家店共用，其他店也會一起改', onclose: function () { sc.stop(); },
    body: [h('div.hd', { style: 'margin-top:0' }, '品名'), name, h('div.btns', { style: 'margin-top:10px' }, saveBtn), h('div.hd', null, '條碼'), list,
      h('div.hd', null, '加條碼'), sc.el, h('div.camAlt', null, h('button.link', { type: 'button', onclick: async function () { const c = await photoCode(); if (c) addCode(c); } }, '拍照辨識')),
      h('div.btns', { style: 'padding-bottom:calc(8px + env(safe-area-inset-bottom, 0px))' }, inp, h('button.btn.fill', { type: 'button', style: 'flex:0 0 88px', onclick: function () { addCode(inp.value); } }, '加入'))] });
  codes(); GUIDE.sheet(['prodEdit'], s);

  function codes() {
    const none = /^無條碼/.test(p.barcode), extra = [p.barcode2].concat(p.more || []).filter(Boolean);
    list.textContent = '';
    if (!none) list.appendChild(h('div.qrow', null, h('div.m', null, h('div.t.num', null, p.barcode)), h('span.v', null, '主要')));
    extra.forEach(function (c) { list.appendChild(h('div.qrow', null, h('div.m', null, h('div.t.num', null, c)), h('button.link.red', { type: 'button', 'aria-label': '刪除條碼 ' + c, onclick: function () { delCode(c); } }, '刪除'))); });
    if (none && !extra.length) list.appendChild(h('div.qrow', null, h('div.m', null, h('div.s', null, '還沒有條碼，在下面加一個，之後就能用掃的'))));
  }
  /** 回傳後台的結果；沒存成就提示並回傳 null */
  async function send(op, value, force) {
    if (busy) return null; busy = true;
    const close = toast('儲存中…', { ms: 60000 }); let r = null;
    try { r = await api('apiProductEdit', cur(), p.barcode, op, value, !!force); } catch (e) { close(); busy = false; toast(e.code === 'net' ? '要連上網路才能改' : '沒有改：' + e.message, { kind: 'bad' }); return null; }
    close(); busy = false;
    if (r.confirm) { const y = await ask('確定嗎？', r.message, [{ text: '取消', value: false }, { text: '確定', value: true }]); return y ? send(op, value, true) : null; }
    if (!r.ok) { toast(r.message, { kind: 'bad' }); return null; }
    applyEdit(p, r.product); if (!s.closed) codes(); done(); return r;
  }
  function note(detail) { // 記在「最近盤點」，手機上看得到剛剛改了什麼
    S.log.unshift({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), store: cur(), kind: 'prod', title: p.name, detail: detail, key: p.key, time: nowText(), state: 'ok' });
    S.log = S.log.slice(0, 60); saveQ(); refreshViews();
  }
  async function saveName() {
    const v = clean(); saveBtn.disabled = true; const r = await send('name', v);
    if (!r) { saveBtn.disabled = clean() === p.name; return; }
    name.value = p.name; if (!r.already) note('品名改了，原本是 ' + r.oldName); name.blur(); toast('品名改好了', { kind: 'ok' });
  }
  async function addCode(raw) {
    const g = parseGs1(raw), code = g ? g.gtin : String(raw || '').normalize('NFKC').replace(/\s+/g, '');
    if (!isBarcodeLike(code)) { shake(inp); toast('條碼是 8 到 14 位數字', { kind: 'bad' }); sc.resume(); return; }
    const r = await send('addCode', code); if (!r) { sc.resume(); return; }
    inp.value = ''; sc.stop(); if (r.already) { toast('這個條碼本來就是這個商品的', { kind: 'ok' }); return; }
    note('加了條碼 ' + code); toast('已加入，之後掃這個也找得到', { kind: 'ok' });
  }
  async function delCode(c) {
    if (!await ask('刪除這個條碼？', c + '\n刪掉後，掃這個條碼就找不到「' + p.name + '」。', [{ text: '取消', value: false }, { text: '刪除', red: true, value: true }])) return;
    const r = await send('delCode', c); if (!r) return;
    note('刪了條碼 ' + c); toast('刪掉了', { kind: 'ok' });
  }
}

/** 商品卡片：在架效期（留空＝不改）＋新效期 */
function openProduct(p, opt) {
  opt = opt || {};
  const cats = (S.prod && S.prod.cats) || [], needCat = (p.isNew || !p.cat) && cats.length > 0, lots = p.isNew ? [] : lotsOf(p.key);
  const old = [], news = [], err = h('div.err'), newBox = h('div.group.newlots'), nameIn = h('input.qin.txt', { type: 'text', placeholder: '品名', 'aria-label': '品名', autocomplete: 'off' });
  nameIn.addEventListener('input', function () { nameIn.classList.remove('bad'); err.textContent = ''; });
  const fields = function () { const a = old.map(function (x) { return x.f; }); news.forEach(function (n) { a.push(n.e, n.q); }); return a; };
  const pad = numPad({ fields: fields, onsubmit: submit });
  const watch = function (f) { f.addEventListener('keydown', pad.enter); pad.watch(f); f.addEventListener('input', function () { f.classList.remove('bad'); err.textContent = ''; }); return f; };
  const spots = [], respot = function () { spots.forEach(function (b) { b.set(); }); };
  const rows = lots.map(function (l) {
    const pos = lotPlace(p, l, lots.length > 1, function () { posBtn.done(); }); if (pos) spots.push(pos);
    const m = monthsLeft(l.exp), f = watch(numField({ placeholder: l.qty, 'aria-label': l.exp + ' 的數量', style: 'width:96px' })); old.push({ f: f, l: l });
    return h('div.qrow', null, h('div.m', null, h('div.t', null, l.exp), h('div.s', null, m === null ? null : h('span', { class: expClass(m) }, monthsText(m) + '　'), h('span', { style: 'white-space:nowrap' }, '上次 ' + l.qty + (l.time ? '（' + dayText(l.time) + '）' : '')), (l.note ? '　' + l.note : '')), pos), h('button.btn.small', { type: 'button', onclick: function () { f.value = l.qty; f.dispatchEvent(new Event('input')); buzz(6); } }, '同上次'), f);
  });
  const catSel = needCat ? h('select.qin.txt', { 'aria-label': '分類' }, [h('option', { value: '' }, '請選分類')].concat(cats.map(function (c) { return h('option', { value: c }, c); }))) : null;
  if (catSel) catSel.addEventListener('change', function () { catSel.classList.remove('bad'); err.textContent = ''; });
  function addNew(val, focus) {
    const n = { e: watch(numField({ placeholder: '效期', 'aria-label': '新效期', style: 'width:auto;flex:1;text-align:left', value: val || '' })), q: watch(numField({ placeholder: '數量', 'aria-label': '新效期的數量', style: 'width:96px' })), s: h('div.s', { style: 'font-size:13px;color:var(--text2);flex-basis:100%;padding-left:4px' }) };
    const show = function () { const t = n.e.value.trim(), e = t ? parseExp(t) : null, m = e && e.ok ? monthsLeft(e.value) : null; n.s.textContent = !e ? (news[0] === n ? '例如 2703 = 2027.03' : '') : e.ok ? '→ ' + e.value + '　' + monthsText(m) + (lots.some(function (l) { return l.exp === e.value; }) ? '（已經有，會改成新的數量）' : '') : e.error; n.s.className = 's ' + (e && !e.ok ? 'm-red' : expClass(m)); };
    n.e.addEventListener('input', show); news.push(n); newBox.appendChild(h('div.qrow', { style: 'flex-wrap:wrap;row-gap:4px' }, n.e, n.q, n.s)); show(); if (focus) n.e.focus();
  }
  addNew(opt.exp);
  const catBtn = !p.isNew && p.cat && cats.length ? h('button.catchip', { type: 'button', 'aria-label': '改分類，現在是' + p.cat, onclick: function () { pickCat(p, function (c) { p.cat = c; catBtn.firstChild.textContent = c; catBtn.setAttribute('aria-label', '改分類，現在是' + c); }); } }, h('span', null, p.cat), icon('down')) : null;
  const posBtn = placeChip(p, respot);
  const info = function () { return [catBtn, posBtn, h('span', null, [catBtn ? '' : p.cat, codeText(p), p.unit].filter(Boolean).join('　'))]; };
  const pen = p.isNew ? null : h('button.pen', { type: 'button', 'aria-label': '編輯商品：改品名、加條碼', onclick: function () { if (document.activeElement) document.activeElement.blur(); editProduct(p, function () { s.setTitle(p.name, info(), pen); }); } }, icon('edit'));
  const s = openSheet({ title: p.isNew ? '新商品' : p.name, extra: pen, sub: info(), keys: true, onclose: function (why) { if (opt.onclose) opt.onclose(why); }, foot: pad.el,
    body: [p.isNew ? h('div', { style: 'margin-bottom:10px' }, nameIn) : null, catSel ? h('div', { style: 'margin-bottom:10px' }, catSel) : null, rows.length ? h('div.group.lots', null, rows) : null,
      h('div.hd.newhd', null, h('span', null, '新的效期'), h('span', { style: 'display:flex;gap:16px' }, h('button.link', { type: 'button', style: 'padding:0;min-height:0', onclick: function () { const n = news[news.length - 1]; n.e.value = '無效期'; n.e.dispatchEvent(new Event('input')); n.q.focus(); } }, '沒有效期'), h('button.link', { type: 'button', style: 'padding:0;min-height:0', onclick: function () { addNew('', true); } }, '再加一個'))), newBox, err] });
  GUIDE.sheet(['prodNew', 'prodLots', 'prodItem', 'prodPos'], s);
  setTimeout(function () { if (s.closed) return; if (p.isNew) nameIn.focus({ preventScroll: true }); else (opt.exp ? news[0].q : fields()[0]).focus({ preventScroll: true }); }, 80);

  function fail(el, t) { if (el) { el.classList.add('bad'); shake(el); el.focus(); } err.textContent = t; }
  function submit() {
    if (s.closed) return;
    const name = p.isNew ? nameIn.value.trim() : p.name, cat = catSel ? catSel.value : '', entries = [];
    if (p.isNew && !name) { fail(nameIn, '請輸入品名'); return; }
    if (catSel && !cat) { fail(catSel, '請選分類'); return; }
    for (let i = 0; i < old.length; i++) { const t = old[i].f.value.trim(); if (!t) continue; const q = evalQty(t); if (!q.ok) { fail(old[i].f, '數量看不懂：' + q.error); return; } entries.push({ exp: old[i].l.exp, qty: t, value: q.value }); }
    for (let i = 0; i < news.length; i++) {
      const n = news[i], et = n.e.value.trim(), qt = n.q.value.trim(); if (!et && !qt) continue;
      const e = parseExp(et), q = evalQty(qt);
      if (!et || !e.ok) { fail(n.e, et ? '效期' + e.error : '請輸入效期'); return; }
      if (!qt || !q.ok) { fail(n.q, qt ? '數量看不懂：' + q.error : '請輸入數量'); return; }
      const dup = entries.filter(function (x) { return x.exp === e.value; })[0]; if (dup) { dup.qty = qt; dup.value = q.value; } else entries.push({ exp: e.value, qty: qt, value: q.value });
    }
    if (!entries.length) { fail(fields()[0], '請至少填一個效期的數量'); return; }
    const local = { p: { barcode: p.barcode, barcode2: p.barcode2, key: p.key, key2: p.key2, more: p.more, name: name, cat: p.cat, unit: p.unit }, cat: cat, entries: entries };
    applyProd(local); store.set(cur() + '.prod', S.prod); if (S.view === 'prod') views.prod.clear();
    enqueue({ store: cur(), kind: 'prod', fn: 'apiProductSave', key: p.key, title: name, local: local, detail: entries.map(function (x) { return x.exp + ' → ' + fmtNum(x.value); }).join('、'),
      args: [cur(), p.barcode, p.isNew ? name : '', entries.map(function (x) { return { exp: x.exp, qty: x.qty }; }), cat] });
    buzz(18); s.close('sent');
  }
}
