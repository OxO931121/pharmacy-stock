/* 主程式：連線、資料、送出佇列、藥品盤點、條碼綁定、換分店 */
'use strict';

/* ---------- 手機上的儲存（存不進去也能用，只是重開要重新載入） ---------- */
/* 根目錄永遠是正式版，測試版在 test/。舊的測試連結（&t=1）會轉去 test/（toTest）。兩邊在手機上的資料用不同開頭存，不會混到 */
const ENV = { test: false, get pre() { return ENV.test ? 'ps.' : 'pp.'; }, get api() { return ENV.test ? CONFIG.apiTest : CONFIG.api; } };
const store = {
  get: function (k, d) { try { const v = localStorage.getItem(ENV.pre + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set: function (k, v) { try { localStorage.setItem(ENV.pre + k, JSON.stringify(v)); return true; } catch (e) { return false; } },
  del: function (k) { try { localStorage.removeItem(ENV.pre + k); } catch (e) { /* 略過 */ } },
};

/* ---------- 後台 ---------- */
let KEY = '';
function ApiError(msg, code) { const e = new Error(msg); e.code = code; return e; }
/** 呼叫後台。code：net＝連不上、key＝密鑰失效、error＝後台說不行 */
async function api(fn) {
  const args = [].slice.call(arguments, 1);
  const ctl = new AbortController(), timer = setTimeout(function () { ctl.abort(); }, 60000);
  let r;
  try {
    const res = await fetch(ENV.api, { method: 'POST', body: JSON.stringify({ key: KEY, fn: fn, args: args }), credentials: 'omit', redirect: 'follow', signal: ctl.signal });
    r = JSON.parse(await res.text());
  } catch (e) { throw ApiError('連不上，請檢查網路', 'net'); } finally { clearTimeout(timer); }
  if (r.ok) return r.result;
  if (r.code === 'key') { keyLost(); }
  throw ApiError(r.error || '後台沒有回應', r.code || 'error');
}

/* ---------- 狀態 ---------- */
const S = {
  stores: [], test: false, st: null, view: 'count',
  items: null, itemsAt: 0, prod: null, prodAt: 0, loading: {}, online: true, log: [],
};
const views = {}; // 每個分頁：{ el, show(), hide(), render() }

function nowText() { const d = new Date(), p = function (n) { return String(n).padStart(2, '0'); }; return d.getFullYear() + '/' + p(d.getMonth() + 1) + '/' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); }
function timeText(t) {
  if (!t) return '還沒盤過';
  const n = nowText();
  return t.slice(0, 10) === n.slice(0, 10) ? '今天 ' + t.slice(11, 16) : (t.slice(0, 4) === n.slice(0, 4) ? t.slice(5) : t.slice(0, 10));
}
function qtyText(q) { return q === '' || q === null || q === undefined ? '—' : String(q); }

/* ---------- 送出佇列：按下去畫面馬上好，背景依序送；斷線、關掉再開都會繼續送 ----------
 * 盤點是「把庫存改成這個數字」，重送不會重複加，所以重試是安全的 */
const Q = { jobs: [], running: false, timer: 0, wait: 0 };
const OLD_MS = 6 * 3600 * 1000; // 放超過 6 小時的不自動送：這段時間同事可能盤過了
function saveQ() { store.set('queue', Q.jobs); store.set('log', S.log.slice(0, 60)); renderStatus(); }
function enqueue(job) {
  job.id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  job.at = Date.now(); job.time = nowText(); job.state = 'wait'; job.tries = 0;
  Q.jobs.push(job);
  S.log.unshift({ id: job.id, store: job.store, kind: job.kind, title: job.title, detail: job.detail, key: job.key, time: job.time, state: 'wait' });
  S.log = S.log.slice(0, 60);
  saveQ(); renderLog(job.id); pump();
}
function logOf(id) { return S.log.filter(function (l) { return l.id === id; })[0] || {}; }
async function pump() {
  clearTimeout(Q.timer);
  if (Q.running) return;
  const job = Q.jobs.filter(function (j) { return j.state === 'wait'; })[0];
  if (!job) { renderStatus(); return; }
  if (Date.now() - job.at > OLD_MS && !job.sure) { job.state = 'old'; logOf(job.id).state = 'old'; saveQ(); renderLog(); pump(); return; }
  Q.running = true; renderStatus();
  let r = null, err = null;
  try { r = await api.apply(null, [job.fn].concat(job.args)); } catch (e) { err = e; }
  Q.running = false;
  const line = logOf(job.id);
  if (err && (err.code === 'net' || err.code === 'key')) { // 連不上：留著，慢慢重試
    S.online = err.code === 'key'; job.tries++;
    Q.wait = Math.min(30000, 1500 * Math.pow(1.7, job.tries)); Q.timer = setTimeout(pump, Q.wait);
    saveQ(); return;
  }
  if (err && ++job.tries < 3) { Q.timer = setTimeout(pump, 1200 * job.tries); saveQ(); return; }
  S.online = true;
  Q.jobs = Q.jobs.filter(function (j) { return j !== job; });
  if (err || !r || !r.ok) {
    line.state = 'bad'; line.err = err ? err.message : String(r && (r.status || r.message) || '沒有寫入').replace(/^[❓⚠️\s]+/, '');
    toast((job.title || '這筆') + ' 沒有寫入：' + line.err, { kind: 'bad' });
    if (job.store === cur()) { if (job.kind === 'prod') loadProd(true); else loadItems(true); }
  } else { line.state = 'ok'; if (job.kind === 'prod') doneProd(job, r, line); else doneCount(job, r, line); later(job, r); }
  saveQ(); renderLog(job.id); pump();
}
/** 連續盤點停下來 4 秒後，請後台整理叫貨清單／重畫商品表（不用等它） */
const tidy = {};
function later(job, r) {
  const k = job.kind + job.store, t = tidy[k] = tidy[k] || { n: false };
  t.n = t.n || !!(r && r.newProduct); clearTimeout(t.timer);
  t.timer = setTimeout(function go() {
    if (Q.running || Q.jobs.some(function (j) { return j.state === 'wait'; })) { t.timer = setTimeout(go, 4000); return; }
    const p = job.kind === 'prod' ? api('apiFitLayout', job.store, t.n) : api('apiRefreshOrders', job.store); t.n = false; p.catch(function () { /* 下次盤點會再做 */ });
  }, 4000);
}
window.addEventListener('online', function () { Q.jobs.forEach(function (j) { j.tries = Math.min(j.tries, 1); }); pump(); syncAll(); });
window.addEventListener('offline', function () { S.online = false; renderStatus(); });

function cur() { return S.st ? S.st.id : ''; }

/* ---------- 資料：先用手機上存的，再到背景更新 ---------- */
async function loadItems(force) {
  const id = cur();
  if (!S.st || !S.st.hasDrugs || (S.loading.items && !force)) return;
  const tag = S.loading.items = {}; renderStatus();
  try {
    const d = await api('apiItems', id);
    if (id !== cur() || S.loading.items !== tag) return;
    S.items = d; S.itemsAt = Date.now(); S.online = true; reapply(); store.set(id + '.items', d);
    refreshViews();
  } catch (e) { if (id === cur()) { if (e.code === 'net') S.online = false; if (!S.items) S.itemsErr = e.message; refreshViews(); } }
  finally { if (S.loading.items === tag) { S.loading.items = null; renderStatus(); if (views[S.view] && views[S.view].el && !S.items) views[S.view].render(); } }
}
async function loadProd(force) {
  const id = cur();
  if (!S.st || !S.st.hasProducts || (S.loading.prod && !force)) return;
  const tag = S.loading.prod = {}; renderStatus();
  try {
    const d = await api('apiProducts', id);
    if (id !== cur() || S.loading.prod !== tag) return;
    S.prod = d; S.prodAt = Date.now(); S.online = true; reapplyProd(); store.set(id + '.prod', d); refreshViews();
  } catch (e) { if (id === cur() && e.code === 'net') S.online = false; }
  finally { if (S.loading.prod === tag) { S.loading.prod = null; renderStatus(); } }
}
function syncAll() { if (!S.st) return; loadItems(); loadProd(); if (S.st.map) loadMap(); if (S.st.shelf) { if (SHELF.ops.length) SHELF.later(100); else SHELF.load(); } }
function refreshViews() { Object.keys(views).forEach(function (k) { if (k === S.view) views[k].render(); else views[k].dirty = true; }); }
document.addEventListener('visibilitychange', function () {
  if (document.hidden || !S.st) return;
  pump(); if (Date.now() - Math.max(S.itemsAt, S.prodAt) > 60000) syncAll();
});

function itemByKey(key) { return S.items ? S.items.items.filter(function (i) { return i.key === key; })[0] || null : null; }
/** 還沒送出的盤點：重新載入清單後，把畫面上的數量改回剛剛填的 */
function reapply() { Q.jobs.forEach(function (j) { if (j.kind === 'count' && j.store === cur() && j.state === 'wait') { const it = itemByKey(j.key); if (it) { it.qty = j.after.qty; if (j.after.locs) it.locs = j.after.locs; } } }); }

/* ---------- 狀態列 ---------- */
function renderStatus() {
  const n = Q.jobs.filter(function (j) { return j.state === 'wait'; }).length, m = typeof MAP !== 'undefined' && MAP.pending(), sh = typeof SHELF !== 'undefined' && SHELF.ops.length > 0;
  const busy = Q.running || S.loading.items || S.loading.prod;
  let cls = '', t = '';
  if (!S.online || navigator.onLine === false) { cls = 'bad'; t = '離線中' + (n || m || sh ? '，' + (n ? n + ' 筆' : m ? '位置圖' : '櫃位') + '存在手機，連上會自動送' : '，先顯示上次的資料'); }
  else if (n) { cls = 'busy'; t = n + ' 筆送出中…'; }
  else if (m) { cls = 'busy'; t = '位置圖儲存中…'; }
  else if (sh) { cls = 'busy'; t = '櫃位儲存中…'; }
  else if (busy) { cls = 'busy'; t = S.items || S.prod ? '更新中…' : '載入中…'; }
  else { const at = Math.max(S.itemsAt, S.prodAt); t = at ? '已同步' : '等待同步'; if (!at) cls = 'wait'; }
  document.querySelectorAll('.status').forEach(function (s) { s.className = 'status ' + cls; s.lastChild.textContent = t; });
}
/** page：這一頁的名稱。入口裡有兩頁時，標題用入口的名稱，下面放切換鈕 */
function header(title, page) {
  const sw = page ? pageSwitch(page) : null; if (sw) title = tabOf(page)[1];
  const btn = h('button.storeBtn', { type: 'button', onclick: chooseStore, 'aria-label': '切換分店' }, h('span.storeName', null, S.st ? S.st.label : ''), icon('down'));
  return [h('div.top', null, h('h1', null, title), S.test ? h('span.testTag', null, '測試版') : null, btn),
    h('button.status', { type: 'button', 'aria-label': '同步狀態，點一下重新同步', onclick: function () { S.online = true; pump(); syncAll(); renderStatus(); } }, h('i'), h('span', null, '')), sw];
}
const chev = function () { return icon('chev', 'chev'); };

/* ========== 藥品盤點 ========== */
views.count = (function () {
  const v = { el: null };
  let list, camBox, sb, scanner;
  v.build = function () {
    scanner = createScanner({ label: '掃藥盒條碼', onfound: function (code) { sb.set(''); v.lookup(code, true); } });
    sb = searchBox('藥名、代號、健保碼或條碼', function () { v.render(); }, function (t) { if (t) v.lookup(t); });
    list = h('div'); camBox = h('div', null, scanner.el);
    v.scanner = scanner;
    v.el = h('section.view', { id: 'v-count' }, h('div.wrap', null, header('藥品盤點', 'count'), camBox,
      h('div.camAlt', null, h('button.link', { type: 'button', onclick: async function () { const c = await photoCode(); if (c) v.lookup(c); } }, '鏡頭不能用？拍照辨識')), sb.el, list));
    return v.el;
  };
  v.show = function () { v.render(); };
  v.hide = function () { scanner.stop(); };
  v.back = function () { if (!sb.input.value) return false; sb.clear(); return true; };
  v.clear = function () { sb.set(''); }; // 送出後清掉搜尋，直接看到剛剛那筆
  v.render = function (newId) {
    const text = sb.input.value.trim();
    list.textContent = '';
    if (text) {
      if (!S.items) { list.appendChild(h('div.empty', null, S.loading.items ? '藥品清單載入中…' : S.itemsErr || '還沒有藥品清單，連上網路後會自動載入')); return; }
      const found = searchItems(S.items.items, text, 40);
      if (!found.length) {
        list.appendChild(h('div.empty', null, isBarcodeLike(text) ? '這個條碼還沒綁過藥品' : '找不到「' + text + '」，藥名、英文名、代號打一部分都可以'));
        if (isBarcodeLike(text)) list.appendChild(h('button.btn', { type: 'button', onclick: function () { v.lookup(text); } }, '綁定這個條碼'));
        return;
      }
      list.appendChild(h('div.group', null, found.map(itemRow)));
      return;
    }
    const mine = S.log.filter(function (l) { return l.store === cur() && l.kind !== 'prod'; });
    if (!mine.length) {
      list.appendChild(h('div.empty', null, S.items ? '掃條碼或打藥名開始盤點。盤過的會列在這裡' : S.loading.items ? '第一次使用，正在載入藥品清單…' : S.itemsErr || ''));
      if (!S.items && !S.loading.items && S.itemsErr) list.appendChild(h('button.btn', { type: 'button', onclick: function () { S.itemsErr = ''; loadItems(); v.render(); } }, '再試一次'));
      return;
    }
    const today = nowText().slice(0, 10), n = mine.filter(function (l) { return l.time.slice(0, 10) === today; }).length;
    list.appendChild(h('div.hd', null, h('span', null, '最近盤點'), h('span', null, n ? '今天 ' + n + ' 筆' : '')));
    list.appendChild(h('div.group', null, mine.slice(0, 30).map(function (l) { return logRow(l, l.id === newId); })));
  };
  /** 條碼、代號或藥名 → 打開那個藥 */
  v.lookup = async function (code, fromCam) {
    const again = function () { scanner.resume(); };
    if (!S.items) {
      toast('藥品清單載入中，請稍等…'); await loadItems();
      if (!S.items) { toast('藥品清單還沒載入，連上網路再試', { kind: 'bad' }); again(); return; }
    }
    let r = lookupItem(S.items, code);
    if ((r.state === 'new' || r.state === 'stale') && S.online) { // 同事可能剛綁好：再問一次後台
      const close = toast('查詢新條碼…', { ms: 15000 });
      try { const s = await api('apiLookup', cur(), code); if (s.state === 'ok') { S.items.codes[norm(code)] = s.item.key; r = { state: 'ok', item: itemByKey(s.item.key) || s.item }; } } catch (e) { /* 照新條碼處理 */ }
      close();
    }
    if (r.state === 'ok') openItem(r.item, { code: isBarcodeLike(code) ? code : '', onclose: again });
    else if (r.state === 'multi') pickItem({ title: '選一個藥', sub: '找到 ' + r.cands.length + ' 個', cands: r.cands, onpick: function (it) { openItem(it, { onclose: again }); }, oncancel: again });
    else if (r.state === 'new' || r.state === 'stale') pickItem({ guide: 'newcode', title: '這是哪個藥？', sub: '新條碼 ' + code + '，選好之後就會記住', onpick: function (it) { openItem(it, { code: code, pick: it.key, onclose: again }); }, oncancel: again });
    else { toast('找不到「' + code + '」', { kind: 'bad' }); again(); }
  };
  return v;
})();

function itemRow(it) {
  const l = splitLabel(it.label);
  return h('button.row', { type: 'button', onclick: function () { if (document.activeElement) document.activeElement.blur(); openItem(it, {}); } },
    h('div.m', null, h('div.t', null, l.name), h('div.s', null, l.unit || '沒有包裝單位')), h('span.v.big', null, qtyText(it.qty)), chev());
}
function logRow(l, isNew) {
  const st = l.state === 'ok' ? tick(!isNew) : l.state === 'wait' ? h('span.spin') : h('span.bang', null, '!');
  const sub = l.state === 'bad' ? '沒有寫入：' + (l.err || '') : l.state === 'old' ? '放太久了，還沒送出，點一下決定' : l.detail;
  return h('button.row', { type: 'button', class: isNew ? 'in' : '', onclick: function () { tapLog(l); } }, h('span.ic', null, st),
    h('div.m', null, h('div.t', null, l.title), h('div.s', { class: l.state === 'bad' || l.state === 'old' ? 'm-red' : '' }, sub)), h('span.s.num', { style: 'font-size:13px;color:var(--text3)' }, timeText(l.time)));
}
async function tapLog(l) {
  if (l.state === 'old') {
    const job = Q.jobs.filter(function (j) { return j.id === l.id; })[0];
    const a = await ask('要送出這筆嗎？', l.title + '（' + l.detail + '）是 ' + timeText(l.time) + ' 填的，這段時間可能有人盤過了。', [{ text: '丟掉', red: true, value: 'drop' }, { text: '照樣送出', value: 'send' }]);
    if (!job) return;
    if (a === 'send') { job.sure = true; job.state = 'wait'; l.state = 'wait'; } else { Q.jobs = Q.jobs.filter(function (j) { return j !== job; }); S.log = S.log.filter(function (x) { return x !== l; }); }
    saveQ(); renderLog(); pump(); return;
  }
  if (l.kind === 'prod') { const p = S.prod && prodByKey(l.key); if (p) openProduct(p); else toast('找不到這個商品', { kind: 'bad' }); return; }
  const it = itemByKey(l.key); if (it) openItem(it, {}); else toast('找不到這個藥，可能已經從後庫存移除', { kind: 'bad' });
}
function renderLog(id) { if (S.view === 'count' && views.count.el) views.count.render(id); if (S.view === 'prod' && views.prod.el) views.prod.render(id); }

/* ---------- 一個藥的盤點卡片 ---------- */
/** opt = { code: 掃到的條碼, pick: 新條碼要綁的藥, loc: 先跳到哪個庫位, onclose } */
function openItem(it, opt) {
  opt = opt || {};
  const l = splitLabel(it.label), locs = it.locs && it.locs.length ? it.locs : null;
  const fields = [], rows = [], total = h('b', null, qtyText(it.qty)), err = h('div.err');
  const pad = numPad({ fields: function () { return fields.concat([exp]); }, onsubmit: submit });
  const add1 = function (name, sub, ph, loc) {
    const f = numField({ placeholder: ph, 'aria-label': name + '的數量' }); f.dataset.loc = loc || '';
    f.addEventListener('input', update); f.addEventListener('keydown', pad.enter); pad.watch(f); fields.push(f);
    const s = h('div.s', null, sub); rows.push(h('div.qrow', null, h('div.m', null, h('div.t', null, name), s), f));
    f._sub = s; f._txt = sub;
  };
  if (locs) locs.forEach(function (x) { add1(x.name, (x.time ? '上次 ' + timeText(x.time) : '還沒盤過'), fmtNum(x.qty), x.name); });
  else add1('數量', '目前 ' + qtyText(it.qty), qtyText(it.qty));
  const exp = numField({ placeholder: '選填', 'aria-label': '效期' }); exp.addEventListener('keydown', pad.enter); pad.watch(exp);
  const expSub = h('div.s', null, '例如 2703 = 2027.03');
  exp.addEventListener('input', function () { const e = exp.value.trim() ? parseExp(exp.value) : null; expSub.textContent = !e ? '例如 2703 = 2027.03' : e.ok ? '→ ' + e.value + '　' + monthsText(monthsLeft(e.value)) : e.error; expSub.className = 's' + (e && !e.ok ? ' m-red' : ''); exp.classList.remove('bad'); });
  const hints = [];
  if (opt.pick) hints.push(h('div.hint', null, icon('barcode', 'ic'), '送出後會記住條碼 ' + opt.code));
  else if (it.barcodes && !it.barcodes.length) hints.push(h('div.hint', null, '還沒綁條碼', h('button.link', { type: 'button', onclick: function () { bindSheet(it); } }, '現在綁定')));
  const spots = S.st.map && typeof MAP !== 'undefined' ? MAP.find(it.key) : [];
  if (spots.length) hints.push(h('div.hint.spot', null, icon('pin', 'ic'), h('span', null, S.st.map + '第 ' + spots.map(function (b) { return b.layer; }).filter(function (x, i, a) { return a.indexOf(x) === i; }).join('、') + ' 層' + mates(spots, it.key)), h('button.link', { type: 'button', onclick: function () { s.close('map'); go('map'); MAP.reveal(it.key); } }, '看位置')));
  const s = openSheet({ title: l.name, sub: l.unit, keys: true, onclose: function (why) { if (opt.onclose && why !== 'map') opt.onclose(); },
    body: [hints, h('div.group', null, rows), locs ? h('div.total', null, h('span', null, '合計'), total) : null, err, h('div.group', { style: 'margin-top:10px' }, h('div.qrow', null, h('div.m', null, h('div.t', null, '效期'), expSub), exp))], foot: pad.el });
  GUIDE.sheet(['item'], s);
  const first = fields.filter(function (f) { return opt.loc && f.dataset.loc === opt.loc; })[0] || fields[0];
  setTimeout(function () { if (!s.closed) first.focus({ preventScroll: true }); }, 60);

  function read() { return fields.map(function (f, i) { const raw = f.value.trim(), q = raw ? evalQty(raw) : { ok: true, value: locs ? Number(locs[i].qty) || 0 : null }; return { f: f, raw: raw, ok: q.ok, value: q.value, error: q.error }; }); }
  function update() {
    err.textContent = '';
    const v = read();
    v.forEach(function (x) { const calc = x.raw && !/^\d+(\.\d+)?$/.test(x.raw); x.f.classList.remove('bad'); x.f._sub.textContent = calc ? (x.ok ? '＝ ' + fmtNum(x.value) : x.error) : x.f._txt; x.f._sub.className = 's' + (calc && !x.ok ? ' m-red' : ''); });
    if (!locs) return;
    const all = v.every(function (x) { return x.ok; }), t = all ? fmtNum(v.reduce(function (a, x) { return a + x.value; }, 0)) : '—';
    if (total.textContent !== t) { total.textContent = t; total.classList.remove('bump'); void total.offsetWidth; total.classList.add('bump'); }
  }
  function submit() {
    if (s.closed) return;
    const v = read(), bad = v.filter(function (x) { return !x.ok; })[0], e = exp.value.trim() ? parseExp(exp.value) : null;
    if (bad) { bad.f.classList.add('bad'); shake(bad.f); bad.f.focus(); err.textContent = '數量看不懂：' + bad.error; return; }
    if (!v.some(function (x) { return x.raw; })) { shake(fields[0]); fields[0].focus(); err.textContent = locs ? '請至少填一個庫位的數量' : '請輸入數量'; return; }
    if (e && !e.ok) { exp.classList.add('bad'); shake(exp); exp.focus(); err.textContent = '效期' + e.error; return; }
    const sum = pushCount(it, v, { exp: e ? e.value : '', code: opt.code, pick: opt.pick });
    buzz(18); s.close('sent');
    if (S.view === 'map') { toast(l.name + '　' + fmtNum(sum), { kind: 'ok' }); views.map.render(); }
  }
  return s;
}
/** 一個藥的盤點：畫面先改好，再排隊送出。v＝每個庫位 { raw: 打的字（空白＝不改）, value: 數字 }，順序跟 it.locs 一樣 */
function pushCount(it, v, o) {
  const l = splitLabel(it.label), locs = it.locs && it.locs.length ? it.locs : null, sum = Number(fmtNum(v.reduce(function (a, x) { return a + (x.value || 0); }, 0))), t = nowText(), old = it.qty;
  let send = null, after = { qty: String(sum) };
  if (locs) { send = {}; v.forEach(function (x, i) { send[locs[i].name] = x.raw; }); after.locs = v.map(function (x, i) { return { name: locs[i].name, qty: x.value, time: x.raw ? t : locs[i].time }; }); }
  const live = itemByKey(it.key) || it; live.qty = after.qty; if (after.locs) live.locs = after.locs;
  if (o.pick && S.items) { S.items.codes[norm(o.code)] = it.key; if (live.barcodes && live.barcodes.indexOf(o.code) < 0) live.barcodes = live.barcodes.concat([o.code]); }
  store.set(cur() + '.items', S.items); if (S.view === 'count') views.count.clear();
  enqueue({ store: cur(), kind: 'count', fn: 'apiSubmit', key: it.key, title: l.name, after: after,
    detail: qtyText(old) + ' → ' + fmtNum(sum) + (locs ? '（' + v.map(function (x, i) { return locs[i].name + ' ' + fmtNum(x.value); }).join('、') + '）' : ''),
    args: [cur(), o.code || it.key, locs ? '' : v[0].raw, o.exp || '', o.pick || '', send] });
  return sum;
}
function doneCount(job, r, line) {
  line.detail = r.oldQty + ' → ' + r.newQty + (r.locs ? '（' + r.locs.map(function (x) { return x.name + ' ' + fmtNum(x.qty); }).join('、') + '）' : '') + (/已綁定條碼/.test(r.status) ? '，已記住條碼' : '');
  if (job.store !== cur()) return;
  const more = Q.jobs.some(function (j) { return j.kind === 'count' && j.store === job.store && j.key === job.key; });
  const it = itemByKey(job.key);
  if (it && !more) { it.qty = r.newQty; if (r.locs) it.locs = r.locs; }
  store.set(cur() + '.items', S.items);
  if (Date.now() - S.itemsAt > 45000 && !Q.jobs.length) loadItems();
}

/** 「，和 A、B 同一箱」 */
function mates(spots, key) {
  const n = []; spots.forEach(function (b) { MAP.drugs(b).forEach(function (d) { if (norm(d.key) !== norm(key) && n.indexOf(d.name) < 0) n.push(d.name); }); });
  return n.length ? '，和 ' + n.join('、') + ' 同一箱' : '';
}

/* ---------- 選藥 ---------- */
/** o = { title, sub, cands（沒給就用搜尋）, onpick, oncancel, extra } */
function pickItem(o) {
  let done = false;
  const list = h('div', { style: 'min-height:42vh' });
  const draw = function (arr, empty) { list.textContent = ''; const more = o.extra ? o.extra(sb ? sb.input.value.trim() : '') : null; if (!arr.length) { add(list, [more, empty ? h('div.empty', null, empty) : null]); return; }
    list.appendChild(h('div.group', null, arr.map(function (it) { const l = splitLabel(it.label); return h('button.row', { type: 'button', onclick: function () { done = true; s.close('pick'); o.onpick(it); } }, h('div.m', null, h('div.t', null, l.name), h('div.s', null, o.unit ? o.unit(it, l.unit) : l.unit)), o.badge ? o.badge(it) : h('span.v', null, qtyText(it.qty)), chev()); }))); add(list, more); };
  const find = function (t) { const all = S.items ? S.items.items : []; draw(t ? searchItems(all, t, 40) : (o.all || []), t ? '找不到「' + t + '」' : o.empty || '打藥名、代號或健保碼'); };
  const sb = o.cands ? null : searchBox('搜尋藥品', find, function (t) { const f = searchItems(S.items ? S.items.items : [], t, 2); if (f.length === 1) list.querySelector('.group .row').click(); });
  const s = openSheet({ title: o.title, sub: o.sub, body: [sb ? sb.el : null, list], onclose: function () { if (!done && o.oncancel) o.oncancel(); } });
  if (o.guide) GUIDE.sheet([o.guide], s);
  if (o.cands) draw(o.cands); else { find(''); setTimeout(function () { if (!s.closed) sb.input.focus({ preventScroll: true }); }, 380); }
  return s;
}

/* ---------- 綁條碼 ---------- */
function bindSheet(it, after) {
  const l = splitLabel(it.label), have = h('div.hint'), inp = h('input.qin.txt', { type: 'text', inputMode: 'numeric', placeholder: '或手動輸入條碼', 'aria-label': '條碼', autocomplete: 'off' });
  const showHave = function () { const b = (itemByKey(it.key) || it).barcodes || []; have.textContent = b.length ? '已綁定：' + b.join('、') : '還沒有綁定條碼'; };
  const sc = createScanner({ label: '掃這個藥的條碼', onfound: save });
  let busy = false;
  const s = openSheet({ title: '綁定條碼', sub: l.name, onclose: function () { sc.stop(); if (after) after(); },
    body: [have, sc.el, h('div.camAlt', null, h('button.link', { type: 'button', onclick: async function () { const c = await photoCode(); if (c) save(c); } }, '拍照辨識')), h('div.btns', null, inp, h('button.btn.fill', { type: 'button', style: 'flex:0 0 88px', onclick: function () { save(inp.value.trim()); } }, '儲存'))] });
  inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') save(inp.value.trim()); });
  showHave(); GUIDE.sheet(['bind'], s);
  async function save(raw, force) {
    if (busy) return;
    const g = parseGs1(raw), code = g ? g.gtin : raw;
    if (!isBarcodeLike(code)) { shake(inp); toast('條碼是 8 到 14 位數字', { kind: 'bad' }); sc.resume(); return; }
    busy = true; let r = null;
    const close = toast('綁定中…', { ms: 60000 });
    try { r = await api('apiBind', cur(), it.key, code, !!force); } catch (e) { close(); busy = false; toast('沒有綁定：' + e.message, { kind: 'bad' }); sc.resume(); return; }
    close(); busy = false;
    if (r.confirm) { const y = await ask('確定要綁定嗎？', r.message, [{ text: '取消', value: false }, { text: '綁定', value: true }]); if (y) return save(code, true); sc.resume(); return; }
    if (!r.ok) { toast(r.message, { kind: 'bad' }); sc.resume(); return; }
    if (S.items) { S.items.codes[norm(code)] = r.item.key; const m = itemByKey(r.item.key); if (m) m.barcodes = r.item.barcodes; S.items.items.forEach(function (x) { if (x !== m && x.barcodes) x.barcodes = x.barcodes.filter(function (b) { return b !== code; }); }); store.set(cur() + '.items', S.items); }
    toast(r.already ? '這個條碼本來就綁在這個藥' : '已綁定，下次直接掃就找得到', { kind: 'ok' }); inp.value = ''; showHave(); s.close('ok');
  }
}

/* ========== 更多 ========== */
views.more = (function () {
  const v = { el: null }; let body;
  v.build = function () { body = h('div'); v.el = h('section.view', { id: 'v-more' }, h('div.wrap', null, header('更多'), body)); return v.el; };
  v.show = function () { v.render(); };
  v.render = function () {
    body.textContent = '';
    const row = function (t, s, on, right) { return h('button.row', { type: 'button', onclick: on }, h('div.m', null, h('div.t', null, t), s ? h('div.s', null, s) : null), right || null, chev()); };
    if (UPD.ready) body.appendChild(h('div.group.upd', null, row('有新版本', '按這裡更新，還沒送出的資料會留著', function () { location.reload(); })));
    const g = [];
    if (S.st.hasDrugs) {
      const un = S.items ? S.items.items.filter(function (i) { return i.barcodes && !i.barcodes.length; }) : null;
      g.push(row('還沒綁條碼的藥', '一個一個掃，之後盤點直接掃就找得到', function () { unbound(); }, h('span.v', null, un ? un.length : '…')));
      g.push(row('幫任何一個藥加條碼', '同一個藥可以綁好幾個條碼', function () { pickItem({ title: '選要綁條碼的藥', onpick: function (it) { bindSheet(it); }, badge: function (i) { return h('span.v', null, (i.barcodes || []).length + ' 個'); } }); }));
    }
    if (g.length) { body.appendChild(h('div.hd', null, '條碼')); body.appendChild(h('div.group', null, g)); }
    const seg = h('div.seg', { role: 'group', 'aria-label': '外觀', style: '--i:' + THEME.list.indexOf(THEME.mode) }, ['自動', '淺色', '深色'].map(function (t, i) { const m = THEME.list[i]; return h('button', { type: 'button', class: THEME.mode === m ? 'on' : '', 'aria-pressed': THEME.mode === m ? 'true' : 'false', onclick: function () {
      if (THEME.mode === m) return; buzz(6); seg.style.setProperty('--i', i); seg.querySelectorAll('button').forEach(function (b, k) { b.classList.toggle('on', k === i); b.setAttribute('aria-pressed', k === i ? 'true' : 'false'); }); THEME.set(m);
    } }, t); }));
    body.appendChild(h('div.hd', null, '外觀'));
    body.appendChild(h('div.group', null, h('div.qrow', null, h('div.m', null, h('div.t', null, '顏色'), h('div.s', null, '自動＝跟著手機')), seg)));
    body.appendChild(h('div.hd', null, '使用'));
    body.appendChild(h('div.group.use', null, row('給同事用', '同事掃 QR code 就能用，不用登入', shareSheet), installRow(row), row('使用教學', '再看一次怎麼用', function () { GUIDE.replay(); }), row('重新同步', S.itemsAt || S.prodAt ? '上次 ' + new Date(Math.max(S.itemsAt, S.prodAt)).toTimeString().slice(0, 5) : '還沒同步過', function () { S.online = true; pump(); syncAll(); toast('重新同步中…'); }), row('檢查更新', '現在是 ' + CONFIG.version, UPD.manual)));
    body.appendChild(h('div.empty', { style: 'font-size:13px' }, (S.test ? '測試版：資料寫進「測試用副本」，不會改到正式庫存' : ''), h('br'), h('span.ver', { onclick: verTap, onpointerdown: verHold, onpointerup: verFree, onpointerleave: verFree, onpointercancel: verFree, oncontextmenu: function (e) { e.preventDefault(); } }, '版本 ' + CONFIG.version)));
  };
  return v;
})();
function unbound() {
  const un = (S.items ? S.items.items : []).filter(function (i) { return i.barcodes && !i.barcodes.length; });
  if (!un.length) { toast(S.items ? '每個藥都綁好條碼了' : '藥品清單還在載入', { kind: S.items ? 'ok' : '' }); return; }
  pickItem({ title: '還沒綁條碼', sub: '剩 ' + un.length + ' 個', all: un, onpick: function (it) { bindSheet(it, function () { views.more.render(); if (S.view === 'more') unbound(); }); }, badge: function (i) { return h('span.v', null, (i.barcodes || []).length ? '已綁' : ''); } });
}
let installEvt = null;
window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); installEvt = e; if (S.view === 'more') views.more.render(); });
const standalone = function () { return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true; };
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function installRow(row) {
  if (standalone()) return null;
  return row('加到手機桌面', '之後像 App 一樣點圖示就開', async function () {
    if (installEvt) { installEvt.prompt(); const r = await installEvt.userChoice; if (r.outcome === 'accepted') installEvt = null; return; }
    ask('加到手機桌面', isIOS ? '用 Safari 打開這頁，點下面的「分享」，選「加入主畫面」。' : '點瀏覽器右上角（或下方）的選單，選「加到主畫面」或「安裝應用程式」。', [{ text: '知道了', value: 1 }]);
  });
}
function hashOf(s) { return '#k=' + KEY + (ENV.test ? '&t=1' : '') + (s ? '&s=' + encodeURIComponent(s) : ''); }
function shareUrl() { return location.origin + location.pathname + hashOf(S.st && S.st.key); }
async function shareSheet() {
  const cv = h('canvas.qr', { 'aria-label': '給同事掃的 QR code' });
  openSheet({ title: '給同事用', sub: '同事用手機相機掃這個 QR code 就能用', body: [cv, h('div.hint', { style: 'justify-content:center;text-align:center' }, '有這個連結就能改' + (S.test ? '測試版的' : '') + '庫存，只給自己店裡的人'),
    h('div.btns', null, h('button.btn', { type: 'button', onclick: async function () { try { await navigator.clipboard.writeText(shareUrl()); toast('連結已複製', { kind: 'ok' }); } catch (e) { ask('連結', shareUrl(), [{ text: '關閉', value: 0 }]); } } }, '複製連結'),
      navigator.share ? h('button.btn.fill', { type: 'button', onclick: function () { navigator.share({ title: '庫存管理', url: shareUrl() }).catch(function () {}); } }, icon('share'), '傳給同事') : null)] });
  try {
    await needZXing(); const Z = window.ZXing, m = new Z.QRCodeWriter().encode(shareUrl(), Z.BarcodeFormat.QR_CODE, 0, 0, new Map([[Z.EncodeHintType.MARGIN, 0]]));
    const n = m.getWidth(), k = Math.max(4, Math.floor(600 / n)); cv.width = cv.height = n * k; const c = cv.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, n * k, n * k); c.fillStyle = '#000';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (m.get(x, y)) c.fillRect(x * k, y * k, k, k);
  } catch (e) { cv.replaceWith(h('div.empty', null, 'QR code 畫不出來，請用複製連結')); }
}

/* ========== 分頁、分店、啟動 ========== */
/** 底部三個入口，每個入口裡有一或兩頁：[畫面, 名稱, 圖示, 這家店要有什麼才顯示] */
const TABS = [
  ['drug', '藥品', 'pill', [['count', '盤點', 'barcode', 'hasDrugs'], ['map', '移動櫃', 'map', 'map']]],
  ['goods', '商品', 'box', [['prod', '效期', 'cal', 'hasProducts'], ['shelf', '櫃位', 'shelf', 'shelf']]],
  ['more', '更多', 'more', [['more', '更多', 'more', null]]],
];
/** 這家店在某個入口裡看得到的頁 */
function pagesOf(t) { return t[3].filter(function (p) { return !p[3] || S.st[p[3]]; }); }
function tabOf(name) { return TABS.filter(function (t) { return t[3].some(function (p) { return p[0] === name; }); })[0]; }
/** 入口裡有兩頁時，標題下面的切換鈕；只有一頁就不顯示 */
function pageSwitch(name) {
  const t = tabOf(name), ps = pagesOf(t); if (ps.length < 2) return null;
  return h('div.pages', { role: 'group', 'aria-label': t[1] }, ps.map(function (p) { const on = p[0] === name; return h('button', { type: 'button', class: on ? 'on' : '', 'data-p': p[0], 'aria-pressed': on ? 'true' : 'false', onclick: function () { if (S.view !== p[0]) { buzz(6); go(p[0]); } } }, icon(p[2]), p[1]); }));
}
/** 點底部入口：回到這個入口上次看的那頁；已經在裡面就捲回最上面 */
function goTab(t) {
  const ps = pagesOf(t), has = function (n) { return ps.some(function (p) { return p[0] === n; }); }, last = store.get('page.' + t[0], '');
  go(has(S.view) ? S.view : has(last) ? last : ps[0][0]);
}
function go(name) {
  if (S.view !== name && views[S.view] && views[S.view].el && views[S.view].hide) views[S.view].hide(); // 這家店沒有的分頁沒有畫面，不能收
  const same = S.view === name, tab = tabOf(name)[0]; S.view = name;
  Object.keys(views).forEach(function (k) { if (views[k].el) views[k].el.classList.toggle('on', k === name); });
  document.querySelectorAll('.tabbar button').forEach(function (b) { const on = b.dataset.v === tab; b.classList.toggle('on', on); b.setAttribute('aria-current', on ? 'page' : 'false'); });
  const v = views[name]; if (same) v.el.scrollTo({ top: 0, behavior: 'smooth' });
  v.dirty = false; v.show(); renderStatus(); store.set('view', name); store.set('page.' + tab, name); GUIDE.visit(name);
}
function buildStore() {
  const app = $('app'), tabs = TABS.filter(function (t) { return pagesOf(t).length; }), pages = [].concat.apply([], tabs.map(pagesOf)).map(function (p) { return p[0]; });
  Object.keys(views).forEach(function (k) { if (views[k].el && views[k].hide) views[k].hide(); views[k].el = null; });
  app.textContent = '';
  pages.forEach(function (p) { app.appendChild(views[p].build()); });
  app.appendChild(h('nav.tabbar', null, tabs.map(function (t) { return h('button', { type: 'button', class: t[0] === 'more' && UPD.ready ? 'dot' : '', 'data-v': t[0], onclick: function () { goTab(t); } }, icon(t[2]), h('span', null, t[1])); })));
  const want = store.get('view', ''); go(pages.indexOf(want) >= 0 ? want : pages[0]);
}
function enter(st) {
  if (S.st && views[S.view] && views[S.view].el && views[S.view].hide) views[S.view].hide(); // 先收好（關鏡頭、結束編輯），再換店
  S.st = st; store.set('store', st.id); S.itemsErr = '';
  history.replaceState(history.state, '', hashOf(st.key)); // 重新整理、加到主畫面都會留在這家店
  S.items = st.hasDrugs ? store.get(st.id + '.items', null) : null; S.prod = st.hasProducts ? store.get(st.id + '.prod', null) : null; S.itemsAt = S.prodAt = 0; S.loading = {};
  reapply(); reapplyProd(); if (st.map) MAP.open(st.id); if (st.shelf) SHELF.open(st.id); else SHELF.close();
  buildStore(); syncAll(); pump();
}
function chooseStore() {
  const s = openSheet({ title: '切換分店', body: h('div', { style: 'padding-bottom:calc(8px + env(safe-area-inset-bottom, 0px))' }, storeButtons(function (st) { s.close(); if (st.id !== cur()) setTimeout(function () { enter(st); }, 180); })) });
}
function storeButtons(onpick) {
  return S.stores.map(function (st, i) { return h('button.big', { type: 'button', style: 'animation-delay:' + i * 60 + 'ms', onclick: function () { buzz(); onpick(st); } }, st.label, st.id === cur() ? tick(true) : h('small', null, [st.hasDrugs ? '藥品' : '', st.hasProducts ? '商品效期' : ''].filter(Boolean).join('＋'))); });
}
let heroEl = null;
function hero(kids) {
  if (heroEl) heroEl.remove();
  heroEl = h('div.hero', null, h('img.logo', { src: 'icon-192.png', alt: '' }), kids); document.body.appendChild(heroEl);
}
function byeHero() { if (!heroEl) return; const e = heroEl; heroEl = null; e.classList.add('bye'); setTimeout(function () { e.remove(); }, 500); }

function readHash() { const p = new URLSearchParams(location.hash.slice(1)); return { k: (p.get('k') || '').trim(), s: p.get('s') || '', t: p.get('t') === '1' }; }
/* ---------- 返回鍵：一次退一層，到最外層要按兩次才離開 ----------
 * 1. Android 的 Chrome 系列：用 CloseWatcher 接住返回鍵，沒碰過螢幕也有效。
 * 2. 其他瀏覽器和 App 內建的瀏覽器：在紀錄裡多放幾格，按返回只會退掉一格。
 *    只在碰螢幕時放，每次碰都補滿。三星瀏覽器也走這條。 */
/* 診斷：記下返回時手機實際發生什麼，程式被關掉也留著。更多 → 連點版本號 10 下可以看 */
const DIAG = {
  list: (function () { try { return JSON.parse(localStorage.getItem('ps_diag')) || []; } catch (e) { return []; } })(),
  add: function (t) { const d = new Date(), p = function (n, l) { return String(n).padStart(l || 2, '0'); }; DIAG.list.push(p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()) + '.' + p(d.getMilliseconds(), 3) + ' ' + t); DIAG.list = DIAG.list.slice(-60); try { localStorage.setItem('ps_diag', JSON.stringify(DIAG.list)); } catch (e) { /* 記不了就算了 */ } },
  env: function () {
    const m = ['standalone', 'fullscreen', 'minimal-ui', 'browser'].filter(function (x) { return window.matchMedia('(display-mode: ' + x + ')').matches; }).join('+') || '?';
    return ['版本 ' + CONFIG.version + (ENV.test ? ' 測試版' : ''), '開啟方式 ' + m + (/; wv\)/.test(navigator.userAgent) ? '（App 內建瀏覽器）' : '') + (/^android-app/.test(document.referrer) ? ' 來自 ' + document.referrer : ''), 'CloseWatcher ' + ('CloseWatcher' in window ? '有' : '沒有') + (BACK.w ? '，已掛上' : '，沒用'), '返回紀錄 第 ' + backAt() + ' 格，共 ' + history.length + (window.navigation ? '，可返回=' + navigation.canGoBack : ''), DIAG.os || '', navigator.userAgent];
  },
};
const BACK = { spare: 6, quiet: 0, leaving: 0, w: null, fresh: true };
function backAt() { return (history.state && history.state.ps) || 0; }
/** 放返回用的格子。只能在手指碰螢幕的當下放：沒碰就放，瀏覽器會把整頁標成「可跳過」，
 *  三星瀏覽器會當成沒有上一頁，之後按返回就直接關掉程式（2026-12-30 實機紀錄） */
function armBack(e) {
  clearTimeout(BACK.leaving); BACK.leaving = 0;
  try {
    let i = backAt(); if (!history.state || history.state.ps === undefined) history.replaceState({ ps: 0 }, '', location.href);
    const ua = navigator.userActivation;
    if (e && e.isTrusted && (!ua || ua.isActive)) {
      const to = Math.max(BACK.spare, BACK.fresh ? i + 1 : 0), from = i; BACK.fresh = false; // 重新整理後第一次碰也要放一格，瀏覽器才會重新判斷
      while (i < to) history.pushState({ ps: ++i }, '', location.href);
      if (i > from) DIAG.add('碰螢幕，補返回紀錄 ' + from + ' → ' + i + (window.navigation ? '，可返回=' + navigation.canGoBack : ''));
    }
  } catch (x) { DIAG.add('放返回紀錄失敗：' + x.message); }
  watchBack();
}
function watchBack() {
  if (BACK.w || !('CloseWatcher' in window) || !/Android/i.test(navigator.userAgent) || /SamsungBrowser/i.test(navigator.userAgent)) return; // 三星有 CloseWatcher 但返回時不會通知
  try { BACK.w = new CloseWatcher(); BACK.w.onclose = function () { BACK.w = null; DIAG.add('返回：CloseWatcher 收到'); onBack(); }; } catch (e) { BACK.w = null; }
}
function onBack() {
  if (stepBack()) { watchBack(); return; }
  DIAG.add('最外層，提示再按一次'); toast('再按一次返回就會離開', { ms: 2500 });
  if (backAt() > 0) { BACK.quiet = Date.now(); history.go(-backAt()); } // 先安靜地退到底，下一次返回才會真的離開
  clearTimeout(BACK.leaving); BACK.leaving = setTimeout(armBack, 2500);
}
/** 有東西可以退就退，回傳 true */
function stepBack() {
  if (GUIDE.busy()) { GUIDE.end(); return true; }
  if (document.querySelector('.alertBox.on')) { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return true; }
  if (sheets.length) { sheets[sheets.length - 1].close('back'); return true; }
  if (!S.st || heroEl) return false;
  const v = views[S.view];
  if (v && v.back && v.back()) return true;
  if (v && v.scanner && v.scanner.isLive()) { v.scanner.stop(); return true; }
  // 先退回這個入口的第一頁，再退回第一個入口
  const near = pagesOf(tabOf(S.view))[0][0], home = pagesOf(TABS.filter(function (t) { return pagesOf(t).length; })[0])[0][0];
  if (S.view !== near) { go(near); return true; }
  if (S.view !== home) { go(home); return true; }
  return false;
}
window.addEventListener('popstate', function () {
  DIAG.add('返回：popstate，第 ' + backAt() + ' 格' + (BACK.quiet ? '（自己退的）' : ''));
  if (!history.state || history.state.ps === undefined) return; // 只管自己放的格子
  if (KEY && S.st) history.replaceState(history.state, '', hashOf(S.st.key)); // 退到的那一格網址可能是舊的
  if (BACK.quiet && Date.now() - BACK.quiet < 1500) { BACK.quiet = 0; return; }
  onBack();
});
['click', 'touchend'].forEach(function (n) { document.addEventListener(n, armBack, true); });
armBack();
DIAG.add('── 打開 ' + CONFIG.version + '，紀錄 ' + history.length + ' 格' + (BACK.w ? '，CloseWatcher 已掛上' : '，不用 CloseWatcher'));
try { navigator.userAgentData.getHighEntropyValues(['platformVersion', 'model']).then(function (x) { DIAG.os = x.platform + ' ' + x.platformVersion + ' ' + x.model; }).catch(function () { /* 不給就算了 */ }); } catch (e) { /* 沒有這個功能 */ }
document.addEventListener('pointerup', function () { DIAG.add('第一次碰螢幕'); }, { once: true, capture: true });
window.addEventListener('pagehide', function () { DIAG.add('頁面被關掉或離開，停在第 ' + backAt() + ' 格' + (BACK.w ? '，CloseWatcher 還掛著但沒收到' : '')); });
document.addEventListener('visibilitychange', function () { DIAG.add(document.hidden ? '畫面看不到了' : '畫面回來了'); });
/** 連點版本號 10 下才打開（隔超過 1.5 秒就重算） */
let verN = 0, verAt = 0;
function verTap() { const t = Date.now(); verN = t - verAt < 1500 ? verN + 1 : 1; verAt = t; if (verN >= 10) { verN = 0; diagSheet(); } }
/** 隱藏入口：按住版本號 1 秒切到測試版。密鑰用這支手機開過測試版時存的，不寫在程式裡 */
let verT = 0;
function verFree() { clearTimeout(verT); verT = 0; }
function verHold() { verFree(); verT = setTimeout(testDoor, 1000); }
async function testDoor() {
  verFree(); buzz(); let k = null; try { k = localStorage.getItem('ps.key'); } catch (e) { /* 當作沒開過 */ }
  if (!k) { ask('這支手機還沒開過測試版', '先用測試版的連結打開一次，之後就能從這裡切換。', [{ text: '知道了', value: 0 }]); return; }
  if (await ask('切換到測試版？', '測試版用的是測試資料，不會改到正式庫存。要回來時，到「更多」按「回正式版」。', [{ text: '取消', value: false }, { text: '切換', value: true }])) location.href = 'test/';
}
function diagSheet() {
  const text = function () { return DIAG.env().join('\n') + '\n\n' + DIAG.list.slice().reverse().join('\n'); }, box = h('pre.diag', null, text());
  openSheet({ title: '返回鍵診斷', sub: '最新的在最上面，截圖或複製給 Claude', body: [box, h('div.btns', { style: 'padding-bottom:calc(8px + env(safe-area-inset-bottom, 0px))' }, h('button.btn', { type: 'button', onclick: function () { DIAG.list = []; DIAG.add('清空，重新記錄'); box.textContent = text(); } }, '清空'), h('button.btn.fill', { type: 'button', onclick: async function () { try { await navigator.clipboard.writeText(text()); toast('已複製', { kind: 'ok' }); } catch (e) { toast('複製不了，請用截圖', { kind: 'bad' }); } } }, '複製'))] });
}

let lost = false;
function keyLost() { if (lost) return; lost = true; askKey('連結失效了', '店裡換了新的 QR code，請重新掃一次。' + (Q.jobs.length ? '還沒送出的 ' + Q.jobs.length + ' 筆都還在。' : '')); }
function askKey(title, text) {
  const inp = h('input.qin.txt', { type: 'text', placeholder: '或貼上連結', 'aria-label': '連結', autocomplete: 'off', autocapitalize: 'off', style: 'margin-bottom:10px;height:50px' });
  const use = function (t) {
    const m = /[#&]k=([\w-]{8,64})/.exec(t), s = /[#&]s=([^&]+)/.exec(t); let sn = ''; try { sn = s ? decodeURIComponent(s[1]) : ''; } catch (e) { sn = ''; }
    if (!m) { toast('這不是庫存管理的 QR code', { kind: 'bad' }); return false; }
    sc.stop(); if (/[#&]t=1(&|$)/.test(t)) { toTest(m[1], sn); return true; } KEY = m[1]; lost = false; history.replaceState(history.state, '', hashOf(sn));
    boot(); return true;
  };
  const sc = createScanner({ qr: true, label: '掃店裡的 QR code', tip: '對準 QR code', onfound: function (t) { if (!use(t)) setTimeout(sc.resume, 1500); } });
  hero([h('h1', null, title), h('p', null, text), sc.el, inp, h('button.btn', { type: 'button', onclick: function () { if (!use(inp.value)) shake(inp); } }, '繼續')]);
  inp.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !use(inp.value)) shake(inp); });
}
/** 後台是不是 V2.n 以上（後台比網頁晚更新時，先不顯示它還不會的功能） */
function serverHas(n) { const m = /^V2\.(\d+)/.exec(S.version || ''); return !!m && Number(m[1]) >= n; }
function useStart(d) { S.stores = d.stores; S.test = d.test; S.version = d.version; }

/** 測試版的連結交給 test/，這裡（正式版）不記，主畫面圖示才會固定開正式版 */
function toTest(k, s) { location.replace('test/#k=' + k + '&t=1' + (s ? '&s=' + encodeURIComponent(s) : '')); }

async function boot() {
  const hs = readHash();
  let old = false; try { old = !!hs.k && localStorage.getItem('ps.key') === JSON.stringify(hs.k); localStorage.removeItem('ps_env'); } catch (e) { /* 讀不到就只看 &t=1 */ }
  if (hs.k && (hs.t || old)) { toTest(hs.k, hs.s); return; } // 舊的測試連結（有的沒有 &t=1，用存過的密鑰認出來）
  if (hs.k) { KEY = hs.k; store.set('key', KEY); } else KEY = store.get('key', '');
  Q.jobs = store.get('queue', []); S.log = store.get('log', []);
  if (!KEY) { askKey('庫存管理', '用店裡的 QR code 打開就能用，不用登入'); return; }
  if (!hs.k || hs.t !== ENV.test) history.replaceState(history.state, '', hashOf(hs.s)); // 加到主畫面時網址要帶著密鑰（iPhone 的主畫面 App 讀不到瀏覽器存的資料）
  const had = store.get('start', null), pickId = store.get('store', '');
  const choose = function () {
    const st = (hs.s && S.stores.filter(function (x) { return x.key === hs.s; })[0]) || S.stores.filter(function (x) { return x.id === pickId; })[0];
    if (st) { byeHero(); enter(st); return; }
    hero([h('h1', null, '你在哪一家店？'), h('p', null, '選一次就好，之後會直接打開'), storeButtons(function (x) { byeHero(); enter(x); })]);
  };
  if (had) { useStart(had); choose(); } else hero([h('h1', null, '庫存管理'), h('p', null, '第一次使用，準備中…'), h('div.spin', { style: 'width:28px;height:28px;margin:0 auto' })]);
  try {
    const d = await api('apiStart'); store.set('start', d);
    const changed = !had || JSON.stringify(had.stores) !== JSON.stringify(d.stores) || had.test !== d.test; useStart(d);
    if (!had) choose(); else if (changed && S.st) { const st = d.stores.filter(function (x) { return x.id === cur(); })[0]; if (st) enter(st); }
    if (S.view === 'more' && S.st) views.more.render();
  } catch (e) {
    if (e.code === 'key') return;
    if (!had) hero([h('h1', null, '連不上'), h('p', null, e.message), h('button.btn.fill', { type: 'button', onclick: boot }, '再試一次')]);
    else { S.online = e.code !== 'net'; renderStatus(); }
  }
}

if (isIOS) { const m = document.querySelector('link[rel=manifest]'); if (m) m.remove(); } // iPhone 照現在的網址（帶密鑰）加到主畫面
/* 換新版：打開時、切回來時都檢查。提示錯過也沒關係，「更多」會留一個更新按鈕 */
const UPD = { ready: false, reg: null, at: 0, had: false };
UPD.offer = function () {
  clearTimeout(UPD.wait); if (sheets.length) { UPD.wait = setTimeout(UPD.offer, 1500); return; } // 卡片打開時會蓋住上面的按鈕，關掉再提示
  toast('有新版本', { action: '更新', ms: 12000, onaction: function () { location.reload(); } });
};
UPD.check = function () { if (!UPD.reg) return Promise.resolve(); UPD.at = Date.now(); return UPD.reg.update(); };
/** 「更多」裡按的檢查：回傳前先等新版下載完 */
UPD.manual = async function () {
  if (UPD.ready || !UPD.reg) { location.reload(); return; } // 瀏覽器不支援離線存檔：重開就是新版
  const close = toast('檢查中…', { ms: 30000 });
  try { await UPD.check(); } catch (e) { close(); toast('連不上，等一下再試', { kind: 'bad' }); return; }
  if (UPD.reg.installing || UPD.reg.waiting) { setTimeout(close, 30000); UPD.closeWait = close; return; } // 下載完會自己跳「有新版本」
  close(); if (!UPD.ready) toast('已經是最新版 ' + CONFIG.version, { kind: 'ok' });
};
if ('serviceWorker' in navigator && window.isSecureContext) {
  UPD.had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then(function (r) { UPD.reg = r; UPD.at = Date.now(); }).catch(function () { /* 不能離線打開而已 */ });
  navigator.serviceWorker.addEventListener('controllerchange', function () {
    if (!UPD.had) { UPD.had = true; return; } // 第一次安裝，不是更新
    if (!document.querySelector('.view.on h1')) { location.reload(); return; } // 畫面本來就沒出來：直接換新版
    UPD.ready = true; if (UPD.closeWait) UPD.closeWait();
    const b = document.querySelector('.tabbar [data-v=more]'); if (b) b.classList.add('dot');
    if (S.view === 'more') views.more.render();
    UPD.offer();
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) return;
    if (UPD.ready) UPD.offer(); else if (Date.now() - UPD.at > 60000) UPD.check().catch(function () { /* 沒網路，下次再看 */ });
  });
}
/* 最後一道保護：出錯而且畫面是空的，就給「重新載入」，不要整片空白 */
function rescue() {
  setTimeout(function () {
    if (heroEl || document.querySelector('.view.on h1')) return;
    hero([h('h1', null, '畫面沒有載入'), h('p', null, '重新載入就好，還沒送出的資料都在。'), h('button.btn.fill', { type: 'button', onclick: async function () { try { const l = await caches.keys(); await Promise.all(l.map(function (k) { return caches.delete(k); })); } catch (e) { /* 沒有快取 */ } store.del('view'); location.reload(); } }, '重新載入')]);
  }, 300);
}
window.addEventListener('error', rescue); window.addEventListener('unhandledrejection', rescue);
window.addEventListener('hashchange', function () { const x = readHash(); if (x.k && (x.k !== KEY || x.t !== ENV.test)) location.reload(); });
