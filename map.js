/* 移動架位置圖：每層 24 × 6 格。方塊會「放在」層板上或別的方塊上面，拿走下面的，上面的會掉下來 */
'use strict';

const HUES = [212, 32, 145, 350, 265, 48, 185, 15, 300, 95];
const ROW_H = 19, GAP = 42; // 一格多高、層和層之間的距離；手機把間距縮小、方塊加高，總長度差不多
const ROW_H_S = 20.5, GAP_S = 35;
const newId = function () { return 'b_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); };

/* ---------- 資料和擺放規則（不碰畫面） ---------- */
/** 以前自動取的名稱漏了劑量（高糖優美）：認得出來就補上（高糖優美 50/850）；自己改過的名稱不動 */
function fullName(name, key) { const it = name && key ? itemByKey(key) : null; return it && name === oldShortName(it.label) ? shortName(it.label) : name; }
const MAP = {
  id: '', cols: 24, rows: 6, layers: 4, blocks: [], dirty: {}, removed: {}, layersDirty: false, loaded: false, saving: false, undo: [], timer: 0, tries: 0,

  open: function (id) {
    const c = store.get(id + '.map', null);
    MAP.id = id; MAP.undo = []; MAP.loaded = !!c; MAP.saving = false; clearTimeout(MAP.timer);
    MAP.blocks = c ? c.blocks : []; MAP.layers = c ? c.layers : 4; MAP.dirty = c && c.dirty || {}; MAP.removed = c && c.removed || {}; MAP.layersDirty = !!(c && c.layersDirty);
    if (MAP.pending()) MAP.later(800);
  },
  keep: function () { if (MAP.id) store.set(MAP.id + '.map', { blocks: MAP.blocks, layers: MAP.layers, dirty: MAP.dirty, removed: MAP.removed, layersDirty: MAP.layersDirty }); },
  pending: function () { return MAP.layersDirty || Object.keys(MAP.dirty).length > 0 || Object.keys(MAP.removed).length > 0; },
  get: function (id) { return MAP.blocks.filter(function (b) { return b.id === id; })[0]; },
  /** 一箱裡的藥（最多 3 種）。名稱和對應品項各用換行分開、順序一樣；key 空白＝自己取的名稱 */
  drugs: function (b) {
    const n = String(b.name || '').split('\n'), k = String(b.key || '').split('\n'), out = [];
    for (let i = 0; i < Math.max(n.length, k.length); i++) if (n[i] || k[i]) out.push({ name: fullName(n[i] || '', k[i]), key: k[i] || '' });
    return out;
  },
  setDrugs: function (b, list) { b.name = list.map(function (d) { return d.name; }).join('\n'); b.key = list.map(function (d) { return d.key; }).join('\n').replace(/^\n+$/, ''); },
  label: function (b) { return MAP.drugs(b).map(function (d) { return d.name; }).join('、') || '未命名'; },
  find: function (key) { const k = norm(key); return k ? MAP.blocks.filter(function (b) { return MAP.drugs(b).some(function (d) { return d.key && norm(d.key) === k; }); }) : []; },
  hits: function (b, x, y, w, h) { return x < b.x + b.w && b.x < x + w && y < b.y + b.h && b.y < y + h; },
  free: function (layer, x, y, w, h, skip) { return x >= 0 && y >= 0 && x + w <= MAP.cols && y + h <= MAP.rows && !MAP.blocks.some(function (b) { return b.id !== skip && b.layer === layer && MAP.hits(b, x, y, w, h); }); },
  /** 放在 (x, 大約 y) 會落在哪：被擋住就往上疊，下面是空的就掉下來；這個位置放不下就找左右最近的 */
  drop: function (layer, x, y, w, h, skip) {
    const at = function (xx) { let yy = Math.min(Math.max(0, y), MAP.rows - h); while (yy <= MAP.rows - h && !MAP.free(layer, xx, yy, w, h, skip)) yy++; if (yy > MAP.rows - h) { yy = Math.min(y, MAP.rows - h); while (yy >= 0 && !MAP.free(layer, xx, yy, w, h, skip)) yy--; if (yy < 0) return null; } while (yy > 0 && MAP.free(layer, xx, yy - 1, w, h, skip)) yy--; return { layer: layer, x: xx, y: yy }; };
    for (let d = 0; d < MAP.cols; d++) for (let s = d ? -1 : 1; s <= 1; s += 2) { const xx = x + d * s; if (xx < 0 || xx + w > MAP.cols) continue; const p = at(xx); if (p) return p; }
    return null;
  },
  /** a、b 互換後各自的位置。先試著保留各自的大小（靠左、靠右、置中）；放不下就連大小一起換，一定換得成 */
  swap: function (a, b) {
    const rect = function (o, l, x, y) { return { layer: l, x: x, y: y, w: o.w, h: o.h }; };
    const ok = function (r) { return r.x >= 0 && r.y >= 0 && r.x + r.w <= MAP.cols && r.y + r.h <= MAP.rows && !MAP.blocks.some(function (o) { return o !== a && o !== b && o.layer === r.layer && MAP.hits(o, r.x, r.y, r.w, r.h); }); };
    const good = function (p, q) { return ok(p) && ok(q) && !(p.layer === q.layer && MAP.hits(p, q.x, q.y, q.w, q.h)); };
    const tries = [];
    if (a.layer === b.layer) { // 同一層：兩個合起來占的範圍不變，只是順序對調
      const side = a.x + a.w <= b.x || b.x + b.w <= a.x, k = side ? 'x' : 'y', n = side ? 'w' : 'h', lo = a[k] < b[k] ? a : b, hi = lo === a ? b : a;
      const l = rect(lo, a.layer, hi.x, hi.y), g = rect(hi, a.layer, lo.x, lo.y); l[k] = hi[k] + hi[n] - lo[n]; g[k] = lo[k]; tries.push(lo === a ? [l, g] : [g, l]);
    }
    const at = function (o, s) { return [s.x, s.x + s.w - o.w, s.x + Math.round((s.w - o.w) / 2)]; };
    at(a, b).forEach(function (x) { at(b, a).forEach(function (y) { tries.push([rect(a, b.layer, x, b.y), rect(b, a.layer, y, a.y)]); }); });
    const t = tries.filter(function (p) { return good(p[0], p[1]); })[0];
    return t ? { a: t[0], b: t[1], sized: false } : { a: rect(b, b.layer, b.x, b.y), b: rect(a, a.layer, a.x, a.y), sized: true };
  },
  /** 整層往下掉：由低到高一個一個放 */
  settle: function (layer) {
    MAP.blocks.filter(function (b) { return b.layer === layer; }).sort(function (a, b) { return a.y - b.y; }).forEach(function (b) { while (b.y > 0 && MAP.free(layer, b.x, b.y - 1, b.w, b.h, b.id)) { b.y--; MAP.touch(b); } });
  },
  touch: function (b) { MAP.dirty[b.id] = 1; delete MAP.removed[b.id]; },
  snap: function () { MAP.undo.push(JSON.stringify({ blocks: MAP.blocks, layers: MAP.layers })); if (MAP.undo.length > 40) MAP.undo.shift(); },
  back: function () {
    if (!MAP.undo.length) return false;
    const o = JSON.parse(MAP.undo.pop()), was = {}; MAP.blocks.forEach(function (b) { was[b.id] = JSON.stringify(b); });
    o.blocks.forEach(function (b) { if (was[b.id] !== JSON.stringify(b)) MAP.touch(b); delete was[b.id]; });
    Object.keys(was).forEach(function (id) { MAP.removed[id] = 1; delete MAP.dirty[id]; });
    if (o.layers !== MAP.layers) MAP.layersDirty = true;
    MAP.blocks = o.blocks; MAP.layers = o.layers; MAP.changed(); return true;
  },
  changed: function () { MAP.keep(); MAP.later(900); renderStatus(); },
  later: function (ms) { clearTimeout(MAP.timer); MAP.timer = setTimeout(MAP.save, ms); },
  save: async function () {
    if (MAP.saving || !MAP.pending()) return;
    const id = MAP.id, up = MAP.blocks.filter(function (b) { return MAP.dirty[b.id]; }), rm = Object.keys(MAP.removed), sent = {}, lay = MAP.layersDirty ? MAP.layers : null;
    up.forEach(function (b) { sent[b.id] = JSON.stringify(b); });
    MAP.saving = true; renderStatus(); let r = null, err = null;
    try { r = await api('apiMapSave', id, { upsert: up, remove: rm, layers: lay }); } catch (e) { err = e; }
    if (id !== MAP.id) return;
    MAP.saving = false;
    if (err) { if (err.code === 'net') S.online = false; else if (MAP.tries === 0) toast('位置圖沒有存到：' + err.message + '，等一下會再試', { kind: 'bad' }); MAP.tries++; MAP.later(Math.min(30000, 2000 * MAP.tries)); renderStatus(); return; }
    S.online = true; MAP.tries = 0;
    up.forEach(function (b) { const n = MAP.get(b.id); if (n && JSON.stringify(n) === sent[b.id]) delete MAP.dirty[b.id]; });
    rm.forEach(function (x) { if (!MAP.get(x)) delete MAP.removed[x]; });
    if (lay === MAP.layers) MAP.layersDirty = false;
    if (!views.map.busy()) MAP.merge(r); else MAP.keep(); // 手指正在拖的時候不換掉資料，不然會彈回去
    if (MAP.pending()) MAP.later(400); renderStatus();
  },
  /** 後台的版本進來：手機上還沒存的改動優先 */
  merge: function (d) {
    const mine = {}; MAP.blocks.forEach(function (b) { if (MAP.dirty[b.id]) mine[b.id] = b; });
    MAP.cols = d.cols; MAP.rows = d.rows; if (!MAP.layersDirty) MAP.layers = d.layers;
    const out = d.blocks.filter(function (b) { return !MAP.removed[b.id] && !mine[b.id]; }).map(function (b) { return { id: b.id, layer: b.layer, x: b.x, y: b.y, w: b.w, h: b.h, name: b.name, key: b.key, color: b.color }; });
    Object.keys(mine).forEach(function (k) { out.push(mine[k]); });
    MAP.blocks = out; MAP.loaded = true; MAP.keep();
    if (views.map.el) views.map.render();
  },
  reveal: function (key) { setTimeout(function () { views.map.reveal(key); }, 260); },
};
async function loadMap() {
  const id = cur(); if (!S.st || !S.st.map || MAP.saving) return;
  try { const d = await api('apiMap', id); if (id === cur() && !MAP.saving && !views.map.busy()) MAP.merge(d); } catch (e) { if (e.code === 'net') { S.online = false; renderStatus(); } else if (!MAP.loaded && id === cur()) { MAP.err = e.message; views.map.render(); } }
}

/* ---------- 畫面 ---------- */
views.map = (function () {
  const v = { el: null };
  let scroll, map, ghost, pill, tipLbl, sb, tray, note, editBtn, undoBtn, layN, lessBtn, plusBtn, W = 0, zoom = 1, editing = false, sel = '', drag = null, els = {}, ro = null, zoomBtn;
  const slim = function () { return W < 500; };
  const layerH = function () { return MAP.rows * (slim() ? ROW_H_S : ROW_H) * (zoom > 1 ? 1.35 : 1); }, cw = function () { return W * zoom / MAP.cols; }, ch = function () { return layerH() / MAP.rows; };
  const top = function (l) { return 26 + (l - 1) * (layerH() + (slim() ? GAP_S : GAP)); };
  const place = function (el, b) { el.style.transform = 'translate3d(' + b.x * cw() + 'px,' + (top(b.layer) + (MAP.rows - b.y - b.h) * ch()) + 'px,0)'; el.style.width = b.w * cw() + 'px'; el.style.height = b.h * ch() + 'px'; };

  v.build = function () {
    els = {}; editing = false; sel = ''; drag = null;
    ghost = h('div.ghost');
    pill = h('button.pill2', { type: 'button', tabIndex: -1, onclick: function (e) { e.stopPropagation(); if (sel) blockSheet(sel); } }, icon('edit'), '編輯內容');
    map = h('div.map', null, ghost, pill); scroll = h('div.mapScroll', null, map);
    sb = searchBox('找藥在哪一層', function (t) { find(t); });
    note = h('div');
    editBtn = h('button.btn.small', { type: 'button', onclick: function () { setEdit(true); } }, '編輯位置');
    zoomBtn = h('button.btn.small', { type: 'button', 'aria-label': '放大或縮小', onclick: function () { zoom = zoom > 1 ? 1 : 2; zoomBtn.textContent = zoom > 1 ? '縮小' : '放大'; v.render(); } }, '放大');
    undoBtn = h('button.btn.small', { type: 'button', onclick: function () { sel = ''; if (MAP.back()) { buzz(); v.render(); } } }, icon('undo'), '復原');
    layN = h('span'); lessBtn = h('button', { type: 'button', 'aria-label': '少一層', onclick: function () { setLayers(-1); } }, '−'); plusBtn = h('button', { type: 'button', 'aria-label': '多一層', onclick: function () { setLayers(1); } }, '+');
    tray = h('div.tray', { 'aria-hidden': 'true' }, h('div.wrap', null,
      h('div.line', null, tipLbl = h('span.lbl', null, ''), undoBtn, h('button.btn.small.fill', { type: 'button', onclick: function () { setEdit(false); } }, '完成')),
      h('div.line', null, chip('小', 3, 2), chip('中', 5, 3), chip('大', 8, 4)),
      h('div.line', null, h('span.lbl', null, '層數'), h('div.stepper', null, lessBtn, layN, plusBtn))));
    v.el = h('section.view', { id: 'v-map' }, h('div.wrap', null, header(S.st.map + '位置圖', 'map'), sb.el, h('div.mapBar', null, zoomBtn, editBtn), note, scroll));
    tray.inert = true;
    setTimeout(function () { if (v.el && v.el.parentNode && !v.el.parentNode.contains(tray)) v.el.parentNode.appendChild(tray); }, 0);
    if (ro) ro.disconnect();
    if (window.ResizeObserver) { ro = new ResizeObserver(function () { const n = scroll.clientWidth; if (n && n !== W) { W = n; draw(true); } }); ro.observe(scroll); }
    map.addEventListener('click', function (e) { if (editing && !e.target.closest('.blk') && sel) { sel = ''; draw(); } });
    map.addEventListener('touchmove', function (e) { if (drag && drag.live && e.cancelable) e.preventDefault(); }, { passive: false }); // 方塊拿起來以後才不捲動
    map.addEventListener('contextmenu', function (e) { if (editing) e.preventDefault(); });
    v.el.addEventListener('dblclick', function (e) { e.preventDefault(); });
    return v.el;
  };
  v.show = function () { W = scroll.clientWidth || W; v.render(); };
  v.hide = function () { setEdit(false); sb.set(''); map.classList.remove('find'); };
  v.busy = function () { return !!drag; };
  /** 返回鍵：先結束編輯，再清掉搜尋 */
  v.back = function () { if (editing) { setEdit(false); return true; } if (sb.input.value) { sb.clear(); return true; } return false; };
  v.render = function () { if (!v.el || drag) return; draw(); find(sb.input.value.trim(), true); };

  function draw(noAnim) {
    if (!v.el) return;
    if (!W) W = scroll.clientWidth; if (!W) return;
    note.textContent = '';
    if (!MAP.blocks.length && !editing) note.appendChild(h('div.empty', { style: 'padding:8px 10px 18px' }, MAP.err && !MAP.loaded ? '位置圖載入失敗：' + MAP.err : MAP.loaded ? '還沒有方塊。按「編輯位置」，把方塊拖到層架上' : '位置圖載入中…'));
    map.classList.toggle('editing', editing); map.style.width = W * zoom + 'px'; map.style.height = top(MAP.layers) + layerH() + (editing ? 54 : 26) + 'px';
    const L = map.querySelectorAll('.layer');
    for (let i = 0; i < Math.max(MAP.layers, L.length); i++) {
      let l = L[i];
      if (i >= MAP.layers) { l.remove(); continue; }
      if (!l) { l = h('div.layer', null, h('div.bg'), h('div.board'), h('span.no', { style: 'transform:translateY(-24px)' }, '第 ' + (i + 1) + ' 層')); map.insertBefore(l, ghost); }
      l.style.top = top(i + 1) + 'px'; l.style.height = layerH() + 'px'; l.firstChild.style.backgroundSize = cw() + 'px ' + ch() + 'px';
    }
    const live = {};
    MAP.blocks.forEach(function (b) {
      if (b.layer > MAP.layers) return;
      live[b.id] = 1; let el = els[b.id];
      if (!el) { el = els[b.id] = makeBlock(b.id); place(el, b); map.appendChild(el); if (!noAnim) { el.classList.add('born'); setTimeout(function () { el.classList.remove('born'); }, 520); } }
      if (noAnim) { el.style.transition = 'none'; }
      place(el, b); paint(el, b); el.classList.toggle('sel', editing && sel === b.id);
      if (noAnim) { void el.offsetWidth; el.style.transition = ''; }
    });
    tidy();
    Object.keys(els).forEach(function (id) { if (!live[id]) { const el = els[id]; delete els[id]; el.classList.add('gone'); setTimeout(function () { el.remove(); }, 260); } });
    layN.textContent = MAP.layers; lessBtn.disabled = MAP.layers <= 1; plusBtn.disabled = MAP.layers >= 8; undoBtn.disabled = !MAP.undo.length;
    editBtn.classList.toggle('hidden', editing);
    const cb = editing && sel ? MAP.get(sel) : null; tipLbl.textContent = cb ? '拉藍點改大小，按「編輯內容」改藥品和數量' : '按住方塊再拖，拖到另一個上面就互換';
    const show = !!cb && cb.layer <= MAP.layers; if (show) placePill(cb); pill.classList.toggle('on', show); pill.tabIndex = show ? 0 : -1;
  }
  /** 「編輯內容」放在選起來的方塊下面，左右不超出位置圖 */
  function placePill(b) {
    const w = pill.offsetWidth || 104, x = Math.min(W * zoom - w - 4, Math.max(4, (b.x + b.w / 2) * cw() - w / 2)), y = top(b.layer) + (MAP.rows - b.y) * ch() + 5;
    const was = pill.classList.contains('on'); if (!was) pill.style.transition = 'none';
    pill.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)'; if (!was) { void pill.offsetWidth; pill.style.transition = ''; }
  }
  /** 這種藥在移動架上的數量；沒連到藥品就是 null */
  const locOf = function (key) { const it = key ? itemByKey(key) : null; return it && it.locs ? it.locs.filter(function (x) { return x.name === S.st.map; })[0] || null : null; };
  const isZero = function (loc) { return !!loc && Number(loc.qty) === 0 && !!loc.time; };
  /* 方塊裡的字：用實際的字型量寬度，算出放得下的最大字級。藥名和劑量各自一行，劑量絕不從中間拆開 */
  const pen = document.createElement('canvas').getContext('2d'); let widths = {}, font = '';
  /** 字級 1px 時有多寬 */
  function wide(t) { if (!font) font = getComputedStyle(document.body).fontFamily; if (widths[t] === undefined) { pen.font = '700 100px ' + font; widths[t] = pen.measureText(t).width / 100 * 1.015 + .01; } return widths[t]; }
  const widest = function (lines) { return Math.max.apply(null, lines.map(wide)); };
  /** 「易安穩 5/160mg」→ ['易安穩', '5/160mg']；沒有劑量就是 [名稱, ''] */
  function parts(name) { const m = /^(.*\S)\s+(\d\S*)$/.exec(name); return m ? [m[1], m[2]] : [name, '']; }
  /** 藥名切成 n 行，最寬的那行越短越好；中文哪裡都能斷，英文和數字不拆。切不了回傳 null */
  function cut(t, n) {
    if (n === 1) return [t];
    const k = t.match(/[\u2e80-\uffff]|[^\u2e80-\uffff\s]+|\s+/g) || []; let best = null;
    for (let i = 1; i < k.length; i++) {
      if (/^[)\]）」、，]/.test(k[i])) continue;
      const a = k.slice(0, i).join('').trim(), r = k.slice(i).join('').trim(); if (!a || !r) continue;
      const rest = cut(r, n - 1); if (!rest) continue;
      const c = [a].concat(rest), w = widest(c); if (!best || w < best.w - .01) best = { w: w, c: c };
    }
    return best && best.c;
  }
  /** 一種藥：試一行、藥名＋劑量兩行、藥名再折行，挑字最大的。手機上統一用兩行，看起來才整齊 */
  function oneFit(name, w, hh, max) {
    const p = parts(name), tries = p[1] ? [[name]] : []; let best = null;
    for (let n = 1; n <= 3; n++) { const c = cut(p[0], n); if (!c) break; tries.push(p[1] ? c.concat(p[1]) : c); }
    tries.forEach(function (lines) {
      const split = p[1] && lines.length > 1, nm = split ? lines.slice(0, -1) : lines; let a = Math.min(max, w / widest(nm)), d = split ? Math.min(max, w / wide(p[1])) : 0;
      if (split) { a = Math.min(a, d * 1.3); d = Math.min(d, a * 1.1); }
      const k = Math.min(1, hh / ((a * nm.length + d) * 1.15)); a *= k; d *= k;
      const score = Math.min(a, d || a) * (1 - .25 * (nm.length - 1) - (split ? .05 : 0)) * (slim() && p[1] && !split ? .75 : 1);
      if (!best || score > best.score + .01) best = { score: score, lines: lines.map(function (t, i) { return { t: t, fs: split && i === lines.length - 1 ? d : a }; }) };
    });
    return best.lines;
  }
  /** 一箱好幾種藥，每一種都要有名稱、劑量和數量。回傳 { fs, rows }；真的放不下回傳 null
   *  數量放在右邊；劑量太長就讓劑量自己用一整行（top），數量跟在藥名後面 */
  function rowsFit(list, w, hh) {
    const wpx = w * cw() - 13, hpx = hh * ch() - 5;
    const d = list.map(function (x) { const loc = locOf(x.key), q = loc ? fmtNum(loc.qty) : ''; return { name: x.name, p: parts(x.name), q: q, qw: q ? wide(q) + .45 : 0, none: isZero(loc) }; });
    for (let fs = 14; fs >= 8; fs -= .5) {
      const cap = wpx / fs, rows = d.map(function (x) {
        if (wide(x.name) + x.qw <= cap) return { lines: [x.name], top: false };
        const two = x.p[1] ? x.p : cut(x.name, 2); if (!two) return null;
        if (widest(two) + x.qw <= cap) return { lines: two, top: false };
        return wide(two[0]) + x.qw <= cap && wide(two[1]) <= cap ? { lines: two, top: true } : null;
      });
      if (!rows.every(Boolean) || rows.reduce(function (n, r) { return n + r.lines.length * fs * 1.15 + 2.5; }, 0) > hpx) continue;
      const top = rows.some(function (r) { return r.top; });
      return { fs: fs, rows: rows.map(function (r, i) { return { lines: r.lines, top: top && r.lines.length > 1, q: d[i].q, none: d[i].none }; }) };
    }
    return null;
  }
  const line = function (t, fs, cap) { const el = h('span.ln', fs ? { style: 'font-size:' + fs.toFixed(2) + 'px' } : null, t); el._cap = cap; return el; };
  function paint(el, b) {
    const list = MAP.drugs(b), inn = el.firstChild, wpx = b.w * cw() - 9, hpx = b.h * ch() - 5, many = list.length > 1, fit = many ? rowsFit(list, b.w, b.h) : null;
    inn.style.setProperty('--h', HUES[b.color % HUES.length]); el.style.setProperty('--d', '-' + (b.id.charCodeAt(b.id.length - 1) % 7) * 40 + 'ms');
    inn.textContent = ''; inn.classList.toggle('rows', !!fit); el.classList.toggle('sm', wpx < 56 || hpx < 44); el.classList.toggle('edge', b.x + b.w >= MAP.cols);
    el.classList.toggle('zero', list.length > 0 && list.every(function (d) { return isZero(locOf(d.key)); }));
    el.setAttribute('aria-label', MAP.label(b) + '，第 ' + b.layer + ' 層' + list.map(function (d) { const loc = locOf(d.key); return loc ? '，' + (many ? d.name + ' ' : S.st.map + ' ') + fmtNum(loc.qty) : ''; }).join(''));
    if (fit) {
      fit.rows.forEach(function (r) {
        const q = r.q ? h('span.q', null, r.q) : null, cap = wpx - 4;
        inn.appendChild(h('div.dr', { class: (r.none ? 'none' : '') + (r.top ? ' top' : ''), style: 'font-size:' + fit.fs + 'px;flex-grow:' + r.lines.length },
          r.top ? [h('div.hl', null, line(r.lines[0], 0, cap - wide(r.q || '') * fit.fs), q), line(r.lines[1], 0, cap)] : [h('span.nm', null, r.lines.map(function (t) { return line(t, 0, cap - wide(r.q || '') * fit.fs); })), q]));
      });
      return;
    }
    const loc = !many && list[0] ? locOf(list[0].key) : null, q = many ? '+' + (list.length - 1) + (wpx > 36 ? ' 種' : '') : loc ? fmtNum(loc.qty) : '', showQ = q !== '' && (many ? hpx > 26 : hpx > 34);
    const name = !list.length ? '未命名' : many && !showQ ? list.length + ' 種' : list[0].name;
    add(inn, [h('span.nm', null, oneFit(name, wpx, hpx - (showQ ? 14 : 0), slim() ? 16 : 17).map(function (x) { return line(x.t, x.fs, wpx); })), showQ ? h('span.q', null, q) : null]);
  }
  /** 保險：手機實際畫出來比量到的寬（例如換了系統字型），就再縮小，劑量不能被切掉 */
  function tidy() {
    const l = Array.from(map.querySelectorAll('.ln')), w = l.map(function (x) { return x.offsetWidth; });
    l.forEach(function (x, i) { if (w[i] > x._cap + 1) x.style.fontSize = Math.max(6, parseFloat(getComputedStyle(x).fontSize) * x._cap / w[i]) + 'px'; });
  }
  function makeBlock(id) {
    const el = h('div.blk', { role: 'button', tabIndex: 0 }, h('div.in'), h('div.hd2'));
    el.addEventListener('pointerdown', function (e) { if (!editing || e.button > 0) return; if (e.target.classList.contains('hd2')) startSize(e, id, el); else startDrag(e, id, el); });
    el.addEventListener('click', function () { if (!editing) tap(id); });
    el.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (editing) blockSheet(id); else tap(id); } });
    return el;
  }
  function tap(id) {
    const b = MAP.get(id); if (!b) return;
    const list = MAP.drugs(b), have = list.filter(function (d) { return d.key && itemByKey(d.key); });
    if (list.some(function (d) { return d.key; }) && !S.items) { toast('藥品清單載入中，請稍等…'); return; }
    if (list.length > 1 && have.length) { boxSheet(b); return; }
    if (have.length) { openItem(itemByKey(have[0].key), { loc: S.st.map }); return; }
    blockSheet(id, list.some(function (d) { return d.key; }) ? '這個藥已經不在後庫存裡，請重新選' : '還沒連到藥品。選好之後，點方塊就能直接盤點');
  }

  /** 一箱好幾種藥：一次填完每一種在移動架上的數量；留空白的不改 */
  function boxSheet(b) {
    const fields = [], err = h('div.err'), pad = numPad({ fields: function () { return fields; }, onsubmit: submit });
    const rows = MAP.drugs(b).map(function (d) {
      const q = qtyField(d, pad, err);
      if (!q) return h('div.qrow', null, h('div.m', null, h('div.t', null, d.name), h('div.s', null, d.key ? '已經不在後庫存' : '沒有連到藥品，不用盤')));
      fields.push(q.f); const it = q.f._it;
      return h('div.qrow', null, h('button.m.name', { type: 'button', 'aria-label': q.f._name + '，看全部庫位', onclick: function () { s.close('item'); setTimeout(function () { openItem(itemByKey(it.key) || it, { loc: S.st.map }); }, 200); } }, h('div.t', null, q.f._name, chevIcon()), q.sub), q.f);
    });
    const s = openSheet({ title: '這箱有 ' + rows.length + ' 種藥', sub: '第 ' + b.layer + ' 層，填' + S.st.map + '的數量', keys: true, foot: pad.el, body: [h('div.group', null, rows), err, h('div.hint', null, '沒盤的留空白。要改其他庫位或效期，點藥名')] });
    GUIDE.sheet(['box'], s);
    setTimeout(function () { if (!s.closed) fields[0].focus({ preventScroll: true }); }, 60);
    function submit() { if (!s.closed && sendQty(fields, err)) { s.close('sent'); views.map.render(); } }
  }
  /** 一種藥在移動架上的數量欄位；沒連到藥品就沒有 */
  function qtyField(d, pad, err) {
    const it = d.key ? itemByKey(d.key) : null, loc = locOf(d.key); if (!it || !loc) return null;
    const l = splitLabel(it.label), sub = h('div.s', null, loc.time ? '上次 ' + timeText(loc.time) : '還沒盤過'), txt = sub.textContent;
    const f = numField({ placeholder: fmtNum(loc.qty), 'aria-label': l.name + '的' + S.st.map + '數量' }); f._it = it; f._name = l.name;
    f.addEventListener('keydown', pad.enter); pad.watch(f);
    f.addEventListener('input', function () { const raw = f.value.trim(), q = raw && !/^\d+(\.\d+)?$/.test(raw) ? evalQty(raw) : null; err.textContent = ''; f.classList.remove('bad'); sub.textContent = !q ? txt : q.ok ? '＝ ' + fmtNum(q.value) : q.error; sub.className = 's' + (q && !q.ok ? ' m-red' : ''); });
    return { f: f, sub: sub };
  }
  /** 送出有填的；有錯就指出來，回傳 false */
  function sendQty(fields, err) {
    const v = fields.map(function (f) { const raw = f.value.trim(); return { f: f, raw: raw, q: raw ? evalQty(raw) : null }; }), bad = v.filter(function (x) { return x.q && !x.q.ok; })[0], fill = v.filter(function (x) { return x.raw; });
    if (bad) { bad.f.classList.add('bad'); shake(bad.f); bad.f.focus(); err.textContent = bad.f._name + '的數量看不懂：' + bad.q.error; return false; }
    if (!fill.length) { shake(fields[0]); fields[0].focus(); err.textContent = '請至少填一種藥的數量'; return false; }
    fill.forEach(function (x) { const it = itemByKey(x.f._it.key) || x.f._it; pushCount(it, it.locs.map(function (l) { return l.name === S.st.map ? { raw: x.raw, value: x.q.value } : { raw: '', value: Number(l.qty) || 0 }; }), {}); });
    buzz(18); toast(fill.length > 1 ? '已盤點 ' + fill.length + ' 種藥' : fill[0].f._name + '　' + S.st.map + ' ' + fmtNum(fill[0].q.value), { kind: 'ok' });
    return true;
  }
  const chevIcon = function () { return icon('chev'); };

  /* ----- 拖拉 ----- */
  const track = function (el, e, move, end) {
    const id = e.pointerId; try { el.setPointerCapture(id); } catch (x) { /* 測試環境 */ }
    const mv = function (ev) { if (ev.pointerId === id) move(ev); };
    const fin = function (ev) { if (ev.pointerId !== id) return; el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', fin); el.removeEventListener('pointercancel', fin); clearInterval(auto); end(ev, ev.type === 'pointercancel'); };
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', fin); el.addEventListener('pointercancel', fin);
  };
  let auto = 0;
  /** 手指靠近畫面上下（或放大時左右）邊緣就自動捲動 */
  function autoScroll(state, redo, fromTray) {
    clearInterval(auto); let hold = 0; // 要停在邊緣一下才捲，經過時不捲
    auto = setInterval(function () {
      if (!drag) { clearInterval(auto); return; }
      const box = v.el.getBoundingClientRect(), low = box.bottom - tray.offsetHeight, y = state.y, sx = scroll.getBoundingClientRect(); let dy = 0, dx = 0;
      if (y < box.top + 70) dy = -Math.min(14, (box.top + 70 - y) / 5); else if (y > low - 50) dy = Math.min(14, (y - low + 50) / 5);
      if (zoom > 1) { if (state.x < sx.left + 30) dx = -8; else if (state.x > sx.right - 30) dx = 8; }
      if (fromTray && y > low) dy = 0;
      hold = dy || dx ? hold + 1 : 0; if (hold < 16) return;
      const a = v.el.scrollTop, b = scroll.scrollLeft; v.el.scrollTop += dy; scroll.scrollLeft += dx;
      if (v.el.scrollTop !== a || scroll.scrollLeft !== b) redo();
    }, 16);
  }
  /** 方塊左上角在位置圖裡的座標 → 會落在哪一格 */
  function target(px, py, w, h, skip) {
    const mid = py + h * ch() / 2; let layer = 1, best = 1e9;
    for (let l = 1; l <= MAP.layers; l++) { const d = Math.abs(top(l) + layerH() / 2 - mid); if (d < best) { best = d; layer = l; } }
    const x = Math.min(MAP.cols - w, Math.max(0, Math.round(px / cw()))), y = Math.min(MAP.rows - h, Math.max(0, Math.round((top(layer) + layerH() - (py + h * ch())) / ch())));
    return MAP.drop(layer, x, y, w, h, skip);
  }
  /** 拖著的方塊疊到哪個方塊上（重疊超過較小那個的一半），放開就和它互換 */
  function over(b, px, py) {
    const w = b.w * cw(), hh = b.h * ch(); let hit = null, most = .5;
    MAP.blocks.forEach(function (o) {
      if (o.id === b.id || o.layer > MAP.layers) return;
      const x = o.x * cw(), y = top(o.layer) + (MAP.rows - o.y - o.h) * ch(), ow = o.w * cw(), oh = o.h * ch();
      const part = Math.max(0, Math.min(px + w, x + ow) - Math.max(px, x)) * Math.max(0, Math.min(py + hh, y + oh) - Math.max(py, y)) / Math.min(w * hh, ow * oh);
      if (part > most) { most = part; hit = o; }
    });
    return hit;
  }
  function showGhost(p, w, h, layer) {
    ghost.classList.toggle('on', !!p); if (!p) return;
    const b = { x: p.x, y: p.y, w: w, h: h, layer: p.layer || layer };
    if (!ghost._on) { ghost.style.transition = 'none'; place(ghost, b); void ghost.offsetWidth; ghost.style.transition = ''; ghost._on = 1; } else place(ghost, b);
  }
  const hideGhost = function () { ghost.classList.remove('on'); ghost._on = 0; };

  function startDrag(e, id, el) {
    if (drag) return;
    e.preventDefault(); const b = MAP.get(id), r0 = map.getBoundingClientRect(), bx = b.x * cw(), by = top(b.layer) + (MAP.rows - b.y - b.h) * ch();
    const gx = e.clientX - r0.left - bx, gy = e.clientY - r0.top - by, st = { x: e.clientX, y: e.clientY }, x0 = st.x, y0 = st.y;
    let moved = false, p = null, lastP = '', other = null, sw = null, far = false, off = false, timer = 0; const mouse = e.pointerType === 'mouse';
    drag = { id: id };
    const redo = function () {
      const r = map.getBoundingClientRect(), px = st.x - r.left - gx, py = st.y - r.top - gy;
      el.style.transform = 'translate3d(' + px + 'px,' + py + 'px,0)';
      const o = over(b, px, py);
      if (o !== other) { // 對方先讓到互換後的位置給你看，移開就回去
        if (other && els[other.id]) { place(els[other.id], other); els[other.id].classList.remove('swap'); }
        other = o; sw = o ? MAP.swap(b, o) : null;
        if (o && els[o.id]) { place(els[o.id], sw.b); els[o.id].classList.add('swap'); }
      }
      p = sw ? sw.a : target(px, py, b.w, b.h, id); showGhost(p, sw ? p.w : b.w, sw ? p.h : b.h);
      const k = p ? p.layer + ',' + p.x + ',' + p.y : ''; if (k !== lastP) { if (lastP) buzz(5); lastP = k; }
    };
    const lift = function () { moved = true; drag.live = true; el.classList.add('lift'); pill.classList.remove('on'); buzz(14); redo(); };
    if (!mouse) timer = setTimeout(function () { if (drag && !moved && !off) lift(); }, 300); // 手指按住 0.3 秒才拿起來（和商品櫃位一樣），滑鼠直接拖
    track(el, e, function (ev) {
      st.x = ev.clientX; st.y = ev.clientY;
      if (off) return; const d = Math.hypot(st.x - x0, st.y - y0);
      if (!moved) { if (d < (mouse ? 6 : 10)) return; if (!mouse) { off = true; clearTimeout(timer); return; } lift(); } // 手指還沒按滿就動了：是在滑動，不是要拖
      if (!far && d >= 6) { far = true; autoScroll(st, redo); }
      redo();
    }, function (ev, cancel) {
      clearTimeout(timer); drag = null; if (off) return; hideGhost(); el.classList.remove('lift'); void el.offsetWidth; if (other && els[other.id]) els[other.id].classList.remove('swap');
      if (!moved) { if (cancel) return; if (sel === id) blockSheet(id); else { sel = id; buzz(6); draw(); showPill(b); } return; }
      if (!cancel && sw) {
        MAP.snap(); Object.assign(b, sw.a); Object.assign(other, sw.b); MAP.touch(b); MAP.touch(other); MAP.settle(b.layer); MAP.settle(other.layer); MAP.changed(); buzz(10);
        if (sw.sized) toast('空間放不下原本的大小，兩個方塊的大小也一起換了');
      } else if (!cancel && p && (p.x !== b.x || p.y !== b.y || p.layer !== b.layer)) {
        MAP.snap(); const from = b.layer; b.layer = p.layer; b.x = p.x; b.y = p.y; MAP.touch(b); MAP.settle(from); MAP.settle(b.layer); MAP.changed(); buzz(10);
      } else if (!p && !cancel) { toast('這裡放不下', { kind: 'bad' }); }
      sel = id; draw(); showPill(b);
    });
  }
  function startSize(e, id, el) {
    if (drag) return;
    e.preventDefault(); e.stopPropagation(); const b = MAP.get(id), w0 = b.w, h0 = b.h, before = JSON.stringify({ blocks: MAP.blocks, layers: MAP.layers }), hd = el.lastChild; let changed = false;
    const m0 = map.getBoundingClientRect(), ox = e.clientX - m0.left - (b.x + b.w) * cw(), oy = e.clientY - m0.top - top(b.layer) - (MAP.rows - b.y - b.h) * ch(); // 手指離右上角多遠：沒有真的拉就不變大小
    drag = { id: id, live: true }; el.classList.add('sizing'); pill.classList.remove('on');
    track(hd, e, function (ev) {
      const r = map.getBoundingClientRect(), px = ev.clientX - r.left - ox, py = ev.clientY - r.top - oy, left = b.x * cw(), bot = top(b.layer) + layerH() - b.y * ch();
      const w = Math.min(MAP.cols - b.x, Math.max(2, Math.round((px - left) / cw()))), hh = Math.min(MAP.rows - b.y, Math.max(1, Math.round((bot - py) / ch())));
      let nw = b.w, nh = b.h;
      const ok = function (a, c) { return MAP.free(b.layer, b.x, b.y, a, c, id); };
      if (ok(w, hh)) { nw = w; nh = hh; } else { while (nw !== w && ok(nw + Math.sign(w - nw), nh)) nw += Math.sign(w - nw); while (nh !== hh && ok(nw, nh + Math.sign(hh - nh))) nh += Math.sign(hh - nh); }
      if (nw !== b.w || nh !== b.h) { b.w = nw; b.h = nh; changed = true; buzz(5); paint(el, b); }
      // 跟著手指走，不超過擋住的地方
      const rw = Math.min(Math.max(px - left, 2 * cw()), ok(nw + 1, nh) ? 1e9 : nw * cw() + 5), rh = Math.min(Math.max(bot - py, ch()), ok(nw, nh + 1) ? 1e9 : nh * ch() + 5);
      el.style.width = rw + 'px'; el.style.height = rh + 'px'; el.style.transform = 'translate3d(' + left + 'px,' + (bot - rh) + 'px,0)';
    }, function (ev, cancel) {
      drag = null; el.classList.remove('sizing'); void el.offsetWidth;
      if (cancel) { b.w = w0; b.h = h0; changed = false; }
      if (changed && (b.w !== w0 || b.h !== h0)) { MAP.undo.push(before); MAP.touch(b); MAP.settle(b.layer); MAP.changed(); }
      draw(); showPill(b);
    });
  }
  /** 下面的方塊樣本：拖上去或點一下 */
  function chip(name, w, hh) {
    const el = h('button.chip', { type: 'button', 'aria-label': '新增' + name + '方塊' }, h('i', { style: 'width:' + w * 5 + 'px;height:' + hh * 6 + 'px' }), name);
    el.addEventListener('click', function (e) { if (e.detail === 0) addAuto(w, hh); });
    el.addEventListener('pointerdown', function (e) {
      if (drag || e.button > 0) return; e.preventDefault();
      const st = { x: e.clientX, y: e.clientY }, x0 = st.x, y0 = st.y; let fly = null, p = null, lastP = '';
      const over = function () { return st.y < tray.getBoundingClientRect().top + 6; };
      const redo = function () {
        const r = map.getBoundingClientRect(), px = st.x - r.left - w * cw() / 2, py = st.y - r.top - hh * ch() * .75;
        fly.style.transform = 'translate3d(' + (st.x - w * cw() / 2) + 'px,' + (st.y - hh * ch() * .75) + 'px,0)';
        p = over() ? target(px, py, w, hh, '') : null; showGhost(p, w, hh);
        const k = p ? p.layer + ',' + p.x + ',' + p.y : ''; if (k !== lastP) { if (lastP) buzz(5); lastP = k; }
      };
      drag = { id: '' };
      track(el, e, function (ev) {
        st.x = ev.clientX; st.y = ev.clientY;
        if (!fly) { if (Math.hypot(st.x - x0, st.y - y0) < 6) return; fly = h('div.blk.lift', { style: 'position:fixed;z-index:50;pointer-events:none;width:' + w * cw() + 'px;height:' + hh * ch() + 'px' }, h('div.in', { style: '--h:' + HUES[nextColor()] }, name)); document.body.appendChild(fly); buzz(14); autoScroll(st, redo, true); }
        redo();
      }, function (ev, cancel) {
        drag = null; hideGhost(); if (fly) fly.remove();
        if (cancel) return;
        if (!fly) { addAuto(w, hh); return; }
        if (p) create(p, w, hh); else if (over()) toast('這裡放不下', { kind: 'bad' });
      });
    });
    return el;
  }
  const nextColor = function () { return MAP.blocks.length % HUES.length; };
  function addAuto(w, hh) { for (let l = 1; l <= MAP.layers; l++) { const p = MAP.drop(l, 0, 0, w, hh, ''); if (p) { create(p, w, hh); return; } } toast('每一層都滿了，先挪一點空間或加一層', { kind: 'bad' }); }
  function create(p, w, hh) {
    MAP.snap(); const b = { id: newId(), layer: p.layer, x: p.x, y: p.y, w: w, h: hh, name: '', key: '', color: nextColor() };
    MAP.blocks.push(b); MAP.touch(b); MAP.changed(); sel = b.id; draw(); buzz(12);
    scrollTo(b); setTimeout(function () { nameSheet(b.id, true); }, 260);
  }

  /* ----- 方塊設定 ----- */
  const MAXD = 3;
  /** 選這箱的第 at 種藥（at＝目前的數量就是再加一種） */
  function nameSheet(id, fresh, at) {
    const b = MAP.get(id); if (!b) return;
    at = at || 0; const now = MAP.drugs(b), more = at > 0 && at >= now.length;
    pickItem({ title: more ? '再放哪個藥？' : '放哪個藥？', sub: more ? '和 ' + MAP.label(b) + ' 同一箱' : '選藥品，或直接打名稱', empty: '打藥名、代號搜尋；不是後庫存的東西也可以直接取名',
      badge: S.st.map ? function (it) { const l = (it.locs || []).filter(function (x) { return x.name === S.st.map; })[0]; return h('span.v', null, l ? S.st.map + ' ' + fmtNum(l.qty) : qtyText(it.qty)); } : null,
      unit: function (it, unit) { // 其他庫位的數量、已經放在哪一層
        const rest = (it.locs || []).filter(function (x) { return x.name !== S.st.map; }).map(function (x) { return x.name + ' ' + fmtNum(x.qty); }), used = MAP.find(it.key).filter(function (x) { return x.id !== id; }).map(function (x) { return x.layer; }).filter(function (x, i, a) { return a.indexOf(x) === i; }).sort();
        return [[unit].concat(rest).filter(Boolean).join('　'), used.length ? h('div.m-orange', null, '已經放在第 ' + used.join('、') + ' 層') : null]; },
      extra: function (t) { return t ? h('button.btn', { type: 'button', style: 'margin-top:12px', onclick: function () { sheets[sheets.length - 1].close('pick'); set(t.slice(0, 40), ''); } }, '用「' + t.slice(0, 40) + '」當名稱') : null; },
      onpick: function (it) { set(shortName(it.label), it.key); },
      oncancel: function () { draw(); if (!fresh) back(); } });
    const back = function () { setTimeout(function () { if (editing && !sheets.length) blockSheet(id); }, 220); };
    function set(name, key) {
      const n = MAP.get(id); if (!n) return; const list = MAP.drugs(n);
      if (list.some(function (d, i) { return i !== at && (key ? norm(d.key) === norm(key) : !d.key && d.name === name); })) { toast('這箱已經有 ' + name, { kind: 'bad' }); if (!fresh) back(); return; }
      if (!fresh) MAP.snap();
      list[Math.min(at, list.length)] = { name: name, key: key }; MAP.setDrugs(n, list); if (list.length > 1) grow(n);
      MAP.touch(n); MAP.changed(); draw();
      const spots = key ? MAP.find(key).length : 0;
      if (!fresh) { back(); if (spots > 1) toast(name + ' 現在有 ' + spots + ' 個位置'); }
      else toast(spots > 1 ? name + ' 現在有 ' + spots + ' 個位置' : '已放 ' + name, { action: '同箱再加一種', ms: 5000, onaction: function () { const x = MAP.get(id); if (x && editing && !sheets.length) nameSheet(id, false, MAP.drugs(x).length); } });
    }
  }
  /** 放了第 2、3 種藥：旁邊或上面有空間，就拉大到每種都看得到；沒空間就維持原樣 */
  function grow(b) {
    const list = MAP.drugs(b); const good = 11; const size = function (w, hh) { const f = rowsFit(list, w, hh); return f ? f.fs : 0; }; if (size(b.w, b.h) >= good) return; let best = null;
    for (let w = b.w; w <= Math.min(MAP.cols, b.w + 8); w++) for (let hh = b.h; hh <= MAP.rows; hh++) {
      const cost = (w - b.w) + (hh - b.h) * 2; if (best && cost >= best.cost) continue;
      if (size(w, hh) < good) continue;
      for (let x = b.x; x >= Math.max(0, b.x - (w - b.w)); x--) if (MAP.free(b.layer, x, b.y, w, hh, b.id)) { best = { x: x, w: w, h: hh, cost: cost }; break; }
    }
    if (best) { b.x = best.x; b.w = best.w; b.h = best.h; }
  }
  let held = null; // 換藥時先收起設定卡片，已經打的數量留著
  function blockSheet(id, tip) {
    const b0 = MAP.get(id); if (!b0) return;
    const body = h('div', { style: 'padding-bottom:calc(10px + env(safe-area-inset-bottom, 0px))' });
    const draft = held && held.id === id ? held.v : {}, err = h('div.err'); held = null; let fields = [];
    const pad = numPad({ fields: function () { return fields; }, onsubmit: send }); pad.go.textContent = '送出數量';
    const sendBtn = h('button.btn.fill.sendq', { type: 'button', onclick: send }, '送出數量');
    const typed = function () { const any = fields.some(function (f) { return f.value.trim(); }); sendBtn.classList.toggle('hidden', !any); return any; };
    // 數字鍵只在填數量時出現，不擋住下面的設定
    body.addEventListener('focusin', function (e) { const on = fields.indexOf(e.target) >= 0; s.el.classList.toggle('typing', on); if (on) { const sb = s.el.querySelector('.sbody'), r = e.target.getBoundingClientRect(), o = sb.getBoundingClientRect(); if (r.bottom > o.bottom - 8) sb.scrollTop += r.bottom - o.bottom + 60; else if (r.top < o.top + 8) sb.scrollTop -= o.top - r.top + 40; } });
    body.addEventListener('focusout', function () { setTimeout(function () { if (fields.indexOf(document.activeElement) < 0) s.el.classList.remove('typing'); }, 30); });
    function send() { if (s.closed || !sendQty(fields, err)) return; Object.keys(draft).forEach(function (k) { delete draft[k]; }); if (document.activeElement) document.activeElement.blur(); again(); }
    /** 關掉時還有沒送出的數量：問一下，不要默默丟掉 */
    async function leave(why) {
      const left = fields.filter(function (f) { return f.value.trim(); }); if (!left.length || why === 'del') return;
      if (why === 'pick') { held = { id: id, v: draft }; return; }
      const good = left.filter(function (f) { return evalQty(f.value.trim()).ok; }); if (!good.length) { toast('數量沒有送出：算式不完整', { kind: 'bad' }); return; }
      if (await ask('數量還沒送出', good.map(function (f) { return f._name + '　' + f.placeholder + ' → ' + fmtNum(evalQty(f.value.trim()).value); }).join('\n'), [{ text: '不要送', red: true, value: false }, { text: '送出', value: true }])) { sendQty(good, err); draw(); }
    }
    const s = openSheet({ title: MAP.label(b0), sub: '第 ' + b0.layer + ' 層', keys: true, body: body, foot: pad.el, onclose: function (why) { draw(); leave(why); } });
    s.el.classList.add('opt');
    const again = function () { const b = MAP.get(id); if (!b) { s.close(); return; } s.setTitle(MAP.label(b), '第 ' + b.layer + ' 層'); fill(b); draw(); };
    const step = function (label, val, on) { return h('div.qrow', null, h('div.m', null, h('div.t', null, label)), h('div.stepper', null, h('button', { type: 'button', 'aria-label': label + '減', onclick: function () { on(-1); } }, '−'), h('span', null, val), h('button', { type: 'button', 'aria-label': label + '加', onclick: function () { on(1); } }, '+'))); };
    const size = function (dw, dh) { const b = MAP.get(id), w = b.w + dw, hh = b.h + dh; if (w < 2 || hh < 1) return; if (!MAP.free(b.layer, b.x, b.y, w, hh, id)) { const p = dw > 0 && b.x > 0 && MAP.free(b.layer, b.x - 1, b.y, w, hh, id); if (!p) { toast('旁邊沒有空間了', { kind: 'bad' }); return; } MAP.snap(); b.x--; } else MAP.snap(); b.w = w; b.h = hh; MAP.touch(b); MAP.settle(b.layer); MAP.changed(); buzz(6); again(); };
    function fill(b) {
      const list = MAP.drugs(b), pick = function (i) { s.close('pick'); setTimeout(function () { nameSheet(id, false, i); }, 200); };
      const change = function (f) { MAP.snap(); const n = MAP.get(id), l = MAP.drugs(n); f(l); MAP.setDrugs(n, l); MAP.touch(n); MAP.changed(); buzz(6); again(); };
      fields = []; err.textContent = '';
      const rows = list.map(function (d, i) {
        const it = d.key ? itemByKey(d.key) : null, q = qtyField(d, pad, err);
        if (q) { fields.push(q.f); q.f.addEventListener('input', function () { draft[d.key] = q.f.value; typed(); }); if (draft[d.key]) { q.f.value = draft[d.key]; q.f.dispatchEvent(new Event('input')); } }
        return h('div.drow', null, h('button.m', { type: 'button', 'aria-label': '換掉 ' + d.name, onclick: function () { pick(i); } }, h('div.t', null, d.name + ' ', h('span.swap', null, '更換')), q ? q.sub : h('div.s', null, it ? '' : d.key ? (S.items ? '這個藥已經不在後庫存' : '藥品清單載入中') : '自訂名稱，沒有連到藥品')),
          q ? q.f : null,
          i ? h('button.ib', { type: 'button', 'aria-label': d.name + ' 往上移', onclick: function () { change(function (l) { l.splice(i - 1, 0, l.splice(i, 1)[0]); }); } }, icon('down', 'up')) : null,
          list.length > 1 ? h('button.ib', { type: 'button', 'aria-label': '從這箱拿掉 ' + d.name, onclick: function () { delete draft[d.key]; change(function (l) { l.splice(i, 1); }); } }, icon('x')) : null);
      });
      if (list.length < MAXD) rows.push(h('button.row.addrow', { type: 'button', onclick: function () { pick(list.length); } }, icon('plus'), list.length ? '同一箱再加一種藥（' + list.length + '／' + MAXD + '）' : '選藥品或取名'));
      body.textContent = '';
      add(body, [tip ? h('div.hint', null, tip) : null, h('div.hd', null, h('span', null, '箱子裡的藥'), h('span', null, fields.length ? S.st.map + '數量' : '')), h('div.group', null, rows), err, sendBtn,
        h('div.hd', null, '大小'), h('div.group', null, step('寬', b.w, function (d) { size(d, 0); }), step('高', b.h, function (d) { size(0, d); })), h('div.hd', null, '顏色'),
        h('div.group', null, h('div.dots', null, HUES.map(function (hu, i) { return h('button', { type: 'button', class: b.color === i ? 'on' : '', style: '--h:' + hu, 'aria-label': '顏色 ' + (i + 1), onclick: function () { MAP.snap(); const n = MAP.get(id); n.color = i; MAP.touch(n); MAP.changed(); buzz(6); again(); } }); }))),
        h('div.btns', { style: 'margin-top:18px' }, h('button.btn', { type: 'button', onclick: function () { copy(id); s.close(); } }, '複製一個'), h('button.btn.red', { type: 'button', onclick: function () { s.close('del'); del(id); } }, '刪除'))]); typed();
    }
    fill(b0); if (editing) GUIDE.sheet(['block'], s);
  }
  function copy(id) {
    const b = MAP.get(id); let p = MAP.drop(b.layer, Math.min(MAP.cols - b.w, b.x + b.w), 0, b.w, b.h, '');
    for (let l = 1; !p && l <= MAP.layers; l++) p = MAP.drop(l, 0, 0, b.w, b.h, '');
    if (!p) { toast('沒有空間放了', { kind: 'bad' }); return; }
    MAP.snap(); const n = Object.assign({}, b, { id: newId() }, p); MAP.blocks.push(n); MAP.touch(n); MAP.changed(); sel = n.id; draw();
  }
  function del(id) {
    const b = MAP.get(id); if (!b) return;
    MAP.snap(); MAP.blocks = MAP.blocks.filter(function (x) { return x.id !== id; }); MAP.removed[id] = 1; delete MAP.dirty[id]; MAP.settle(b.layer); MAP.changed(); sel = ''; draw();
    const mark = MAP.undo.length; toast('已刪除 ' + MAP.label(b), { action: '復原', onaction: function () { if (MAP.undo.length === mark && MAP.back()) v.render(); else toast('後來又改過了，請用「復原」一步一步退回'); } });
  }
  function setLayers(d) {
    const n = MAP.layers + d; if (n < 1 || n > 8) return;
    if (d < 0 && MAP.blocks.some(function (b) { return b.layer > n; })) { toast('第 ' + MAP.layers + ' 層還有東西，先移走才能減少', { kind: 'bad' }); return; }
    MAP.snap(); MAP.layers = n; MAP.layersDirty = true; MAP.changed(); buzz(); draw();
    if (d > 0) setTimeout(function () { v.el.scrollTo({ top: v.el.scrollHeight, behavior: 'smooth' }); }, 60);
  }
  function setEdit(on) {
    if (on === editing) return;
    if (on && !MAP.loaded) { toast('位置圖還在載入'); return; }
    editing = on; sel = ''; if (on) { sb.set(''); map.classList.remove('find'); MAP.undo = []; }
    tray.classList.toggle('on', on); tray.setAttribute('aria-hidden', on ? 'false' : 'true'); tray.inert = !on; document.querySelector('.tabbar').classList.toggle('away', on); const sw = v.el.querySelector('.pages'); if (sw) sw.inert = on;
    v.el.style.paddingBottom = on ? '230px' : ''; buzz(); draw();
    if (on) GUIDE.visit('edit'); else if (MAP.pending()) MAP.later(0);
  }

  /** 「編輯內容」被底部工具列蓋住時，往上捲到看得到 */
  function showPill(b) {
    const y = map.getBoundingClientRect().top + top(b.layer) + (MAP.rows - b.y) * ch() + 5 + 36 + 10, over = y - (v.el.getBoundingClientRect().bottom - tray.offsetHeight);
    if (over > 0) v.el.scrollBy({ top: over, behavior: 'smooth' });
  }
  /** 把某個方塊捲到看得到的地方 */
  function scrollTo(b) {
    const r = map.getBoundingClientRect(), o = v.el.getBoundingClientRect(), low = editing ? tray.offsetHeight : 90, y = r.top - o.top + top(b.layer) + (MAP.rows - b.y - b.h / 2) * ch(), x = (b.x + b.w / 2) * cw();
    if (y < 90 || y > o.height - low - 60) v.el.scrollBy({ top: y - (o.height - low) / 2, behavior: 'smooth' });
    if (zoom > 1) scroll.scrollTo({ left: x - W / 2, behavior: 'smooth' });
  }

  /* ----- 找藥 ----- */
  function find(t, quiet) {
    const k = norm(t); map.classList.toggle('find', !!k); const hit = [];
    MAP.blocks.forEach(function (b) {
      const el = els[b.id]; if (!el) return; let on = false;
      if (k) {
        const list = MAP.drugs(b), hits = list.map(function (d) { const it = d.key ? itemByKey(d.key) : null; return norm(d.name).indexOf(k) >= 0 || norm(d.key).indexOf(k) >= 0 || !!(it && it.keys.concat(it.words).some(function (x) { return x.indexOf(k) >= 0; })); });
        on = hits.some(Boolean); el.querySelectorAll('.dr').forEach(function (x, i) { x.classList.toggle('off', on && !hits[i]); });
      } else el.querySelectorAll('.dr.off').forEach(function (x) { x.classList.remove('off'); });
      el.classList.toggle('match', on); if (on) hit.push(b);
    });
    if (quiet) return;
    note.textContent = '';
    if (k && !hit.length) note.appendChild(h('div.empty', { style: 'padding:0 0 14px' }, '位置圖上沒有「' + t + '」'));
    else if (hit.length) { note.appendChild(h('div.hint', null, icon('pin', 'ic'), '第 ' + hit.map(function (b) { return b.layer; }).filter(function (x, i, a) { return a.indexOf(x) === i; }).sort().join('、') + ' 層')); beat(hit); }
    else draw();
  }
  function beat(list) {
    list.forEach(function (b) { const el = els[b.id]; if (!el) return; el.classList.remove('beat'); void el.offsetWidth; el.classList.add('beat'); setTimeout(function () { el.classList.remove('beat'); }, 2200); });
    scrollTo(list[0]);
  }
  v.reveal = function (key) { const l = MAP.find(key); if (l.length && v.el) beat(l); };
  return v;
})();
