/* 移動架位置圖：每層 24 × 6 格。方塊會「放在」層板上或別的方塊上面，拿走下面的，上面的會掉下來 */
'use strict';

const HUES = [212, 32, 145, 350, 265, 48, 185, 15, 300, 95];
const ROW_H = 19, GAP = 22; // 一格多高、層和層之間的距離
const newId = function () { return 'b_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); };

/* ---------- 資料和擺放規則（不碰畫面） ---------- */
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
  find: function (key) { const k = norm(key); return k ? MAP.blocks.filter(function (b) { return b.key && norm(b.key) === k; }) : []; },
  hits: function (b, x, y, w, h) { return x < b.x + b.w && b.x < x + w && y < b.y + b.h && b.y < y + h; },
  free: function (layer, x, y, w, h, skip) { return x >= 0 && y >= 0 && x + w <= MAP.cols && y + h <= MAP.rows && !MAP.blocks.some(function (b) { return b.id !== skip && b.layer === layer && MAP.hits(b, x, y, w, h); }); },
  /** 放在 (x, 大約 y) 會落在哪：被擋住就往上疊，下面是空的就掉下來；這個位置放不下就找左右最近的 */
  drop: function (layer, x, y, w, h, skip) {
    const at = function (xx) { let yy = Math.min(Math.max(0, y), MAP.rows - h); while (yy <= MAP.rows - h && !MAP.free(layer, xx, yy, w, h, skip)) yy++; if (yy > MAP.rows - h) { yy = Math.min(y, MAP.rows - h); while (yy >= 0 && !MAP.free(layer, xx, yy, w, h, skip)) yy--; if (yy < 0) return null; } while (yy > 0 && MAP.free(layer, xx, yy - 1, w, h, skip)) yy--; return { layer: layer, x: xx, y: yy }; };
    for (let d = 0; d < MAP.cols; d++) for (let s = d ? -1 : 1; s <= 1; s += 2) { const xx = x + d * s; if (xx < 0 || xx + w > MAP.cols) continue; const p = at(xx); if (p) return p; }
    return null;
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
    MAP.merge(r); if (MAP.pending()) MAP.later(400); renderStatus();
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
  let scroll, map, ghost, sb, tray, note, editBtn, undoBtn, layN, lessBtn, plusBtn, W = 0, zoom = 1, editing = false, sel = '', drag = null, els = {}, ro = null, zoomBtn;
  const layerH = function () { return MAP.rows * ROW_H * (zoom > 1 ? 1.35 : 1); }, cw = function () { return W * zoom / MAP.cols; }, ch = function () { return layerH() / MAP.rows; };
  const top = function (l) { return 26 + (l - 1) * (layerH() + GAP + 20); };
  const place = function (el, b) { el.style.transform = 'translate3d(' + b.x * cw() + 'px,' + (top(b.layer) + (MAP.rows - b.y - b.h) * ch()) + 'px,0)'; el.style.width = b.w * cw() + 'px'; el.style.height = b.h * ch() + 'px'; };

  v.build = function () {
    els = {}; editing = false; sel = ''; drag = null;
    ghost = h('div.ghost'); map = h('div.map', null, ghost); scroll = h('div.mapScroll', null, map);
    sb = searchBox('找藥在哪一層', function (t) { find(t); });
    note = h('div');
    editBtn = h('button.btn.small', { type: 'button', onclick: function () { setEdit(true); } }, '編輯位置');
    zoomBtn = h('button.btn.small', { type: 'button', 'aria-label': '放大或縮小', onclick: function () { zoom = zoom > 1 ? 1 : 2; zoomBtn.textContent = zoom > 1 ? '縮小' : '放大'; v.render(); } }, '放大');
    undoBtn = h('button.btn.small', { type: 'button', onclick: function () { sel = ''; if (MAP.back()) { buzz(); v.render(); } } }, icon('undo'), '復原');
    layN = h('span'); lessBtn = h('button', { type: 'button', 'aria-label': '少一層', onclick: function () { setLayers(-1); } }, '−'); plusBtn = h('button', { type: 'button', 'aria-label': '多一層', onclick: function () { setLayers(1); } }, '+');
    tray = h('div.tray', { 'aria-hidden': 'true' }, h('div.wrap', null,
      h('div.line', null, h('span.lbl', null, '拖方塊到層架上，或點一下自動放'), undoBtn, h('button.btn.small.fill', { type: 'button', onclick: function () { setEdit(false); } }, '完成')),
      h('div.line', null, chip('小', 3, 2), chip('中', 5, 3), chip('大', 8, 4)),
      h('div.line', null, h('span.lbl', null, '層數'), h('div.stepper', null, lessBtn, layN, plusBtn))));
    v.el = h('section.view', { id: 'v-map' }, h('div.wrap', null, header(S.st.map + '位置圖'), sb.el, h('div.mapBar', null, zoomBtn, editBtn), note, scroll));
    tray.inert = true;
    setTimeout(function () { if (v.el && v.el.parentNode && !v.el.parentNode.contains(tray)) v.el.parentNode.appendChild(tray); }, 0);
    if (ro) ro.disconnect();
    if (window.ResizeObserver) { ro = new ResizeObserver(function () { const n = scroll.clientWidth; if (n && n !== W) { W = n; draw(true); } }); ro.observe(scroll); }
    map.addEventListener('click', function (e) { if (editing && !e.target.closest('.blk') && sel) { sel = ''; draw(); } });
    v.el.addEventListener('dblclick', function (e) { e.preventDefault(); });
    return v.el;
  };
  v.show = function () { W = scroll.clientWidth || W; v.render(); };
  v.hide = function () { setEdit(false); sb.set(''); map.classList.remove('find'); };
  v.busy = function () { return !!drag; };
  v.render = function () { if (!v.el || drag) return; draw(); find(sb.input.value.trim(), true); };

  function draw(noAnim) {
    if (!v.el) return;
    if (!W) W = scroll.clientWidth; if (!W) return;
    note.textContent = '';
    if (!MAP.blocks.length && !editing) note.appendChild(h('div.empty', { style: 'padding:8px 10px 18px' }, MAP.err && !MAP.loaded ? '位置圖載入失敗：' + MAP.err : MAP.loaded ? '還沒有方塊。按「編輯位置」，把方塊拖到層架上' : '位置圖載入中…'));
    map.classList.toggle('editing', editing); map.style.width = W * zoom + 'px'; map.style.height = top(MAP.layers) + layerH() + 26 + 'px';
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
    Object.keys(els).forEach(function (id) { if (!live[id]) { const el = els[id]; delete els[id]; el.classList.add('gone'); setTimeout(function () { el.remove(); }, 260); } });
    layN.textContent = MAP.layers; lessBtn.disabled = MAP.layers <= 1; plusBtn.disabled = MAP.layers >= 8; undoBtn.disabled = !MAP.undo.length;
    editBtn.classList.toggle('hidden', editing);
  }
  function paint(el, b) {
    const it = b.key ? itemByKey(b.key) : null, loc = it && it.locs ? it.locs.filter(function (x) { return x.name === S.st.map; })[0] : null;
    const q = loc ? fmtNum(loc.qty) : '', wpx = b.w * cw() - 9, hpx = b.h * ch() - 5, inn = el.firstChild;
    const name = b.name || '未命名', useH = hpx - (q !== '' && hpx > 34 ? 13 : 0); let fs = 17;
    while (fs > 8 && nameLines(name, wpx / fs) * fs * 1.16 > useH) fs -= .5; // 字縮到整個名字放得下為止
    inn.style.setProperty('--h', HUES[b.color % HUES.length]); el.style.setProperty('--d', '-' + (b.id.charCodeAt(b.id.length - 1) % 7) * 40 + 'ms');
    const nm = inn.firstChild, qq = nm.nextSibling;
    nm.textContent = name; nm.style.fontSize = fs + 'px'; nm.style.webkitLineClamp = String(Math.max(1, Math.floor(useH / (fs * 1.14))));
    qq.textContent = q === '' ? '' : q; qq.style.display = q !== '' && hpx > 34 ? '' : 'none';
    el.classList.toggle('sm', wpx < 56 || hpx < 44); el.classList.toggle('zero', q === '0' && !!loc.time); el.setAttribute('aria-label', name + '，第 ' + b.layer + ' 層' + (q !== '' ? '，' + S.st.map + ' ' + q : ''));
  }
  /** 這個名字在一行 cap 個字寬的方塊裡要幾行；中文可以斷在任何地方，英文和數字盡量不拆 */
  const wide = function (s) { let n = 0; for (const c of s) n += /[\u2e80-\uffff]/.test(c) ? 1 : /[mwMW]/.test(c) ? .95 : /[A-Z]/.test(c) ? .74 : .66; return n * 1.03; };
  function nameLines(name, cap) {
    let lines = 1, at = 0; cap *= .94;
    (name.match(/[\u2e80-\uffff]|[^\u2e80-\uffff\s]+/g) || []).forEach(function (t, i, all) {
      const w = wide(t); if (w > cap) { lines = 99; return; }
      const gap = at && !/[\u2e80-\uffff]/.test(t) ? .3 : 0; if (at + gap + w > cap) { lines++; at = w; } else at += gap + w;
    });
    return lines;
  }
  function makeBlock(id) {
    const el = h('div.blk', { role: 'button', tabIndex: 0 }, h('div.in', null, h('span.nm'), h('span.q')), h('div.hd2'));
    el.addEventListener('pointerdown', function (e) { if (!editing || e.button > 0) return; if (e.target.classList.contains('hd2')) startSize(e, id, el); else startDrag(e, id, el); });
    el.addEventListener('click', function () { if (!editing) tap(id); });
    el.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (editing) blockSheet(id); else tap(id); } });
    return el;
  }
  function tap(id) {
    const b = MAP.get(id); if (!b) return;
    const it = b.key ? itemByKey(b.key) : null;
    if (it) { openItem(it, { loc: S.st.map }); return; }
    if (b.key && !S.items) { toast('藥品清單載入中，請稍等…'); return; }
    blockSheet(id, b.key ? '這個藥已經不在後庫存裡，請重新選' : '還沒連到藥品。選好之後，點方塊就能直接盤點');
  }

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
    let moved = false, p = null, lastP = '';
    drag = { id: id };
    const redo = function () {
      const r = map.getBoundingClientRect(), px = st.x - r.left - gx, py = st.y - r.top - gy;
      el.style.transform = 'translate3d(' + px + 'px,' + py + 'px,0)';
      p = target(px, py, b.w, b.h, id); showGhost(p, b.w, b.h);
      const k = p ? p.layer + ',' + p.x + ',' + p.y : ''; if (k !== lastP) { if (lastP) buzz(5); lastP = k; }
    };
    track(el, e, function (ev) {
      st.x = ev.clientX; st.y = ev.clientY;
      if (!moved && Math.hypot(st.x - x0, st.y - y0) < 6) return;
      if (!moved) { moved = true; el.classList.add('lift'); buzz(14); autoScroll(st, redo); }
      redo();
    }, function (ev, cancel) {
      drag = null; hideGhost(); el.classList.remove('lift'); void el.offsetWidth;
      if (!moved) { if (cancel) return; if (sel === id) blockSheet(id); else { sel = id; buzz(6); draw(); } return; }
      if (!cancel && p && (p.x !== b.x || p.y !== b.y || p.layer !== b.layer)) {
        MAP.snap(); const from = b.layer; b.layer = p.layer; b.x = p.x; b.y = p.y; MAP.touch(b); MAP.settle(from); MAP.settle(b.layer); MAP.changed(); buzz(10);
      } else if (!p && !cancel) { toast('這裡放不下', { kind: 'bad' }); }
      sel = id; draw();
    });
  }
  function startSize(e, id, el) {
    if (drag) return;
    e.preventDefault(); e.stopPropagation(); const b = MAP.get(id), w0 = b.w, h0 = b.h, before = JSON.stringify({ blocks: MAP.blocks, layers: MAP.layers }), hd = el.lastChild; let changed = false;
    drag = { id: id }; el.classList.add('sizing');
    track(hd, e, function (ev) {
      const r = map.getBoundingClientRect(), px = ev.clientX - r.left, py = ev.clientY - r.top, left = b.x * cw(), bot = top(b.layer) + layerH() - b.y * ch();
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
      draw();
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
  function nameSheet(id, fresh) {
    const b = MAP.get(id); if (!b) return;
    pickItem({ title: '放哪個藥？', sub: '選藥品，或直接打名稱', empty: '打藥名、代號搜尋；不是後庫存的東西也可以直接取名',
      extra: function (t) { return t ? h('button.btn', { type: 'button', style: 'margin-top:12px', onclick: function () { set(t.slice(0, 40), ''); sheets[sheets.length - 1].close('pick'); } }, '用「' + t.slice(0, 40) + '」當名稱') : null; },
      onpick: function (it) { set(shortName(it.label), it.key); },
      oncancel: function () { const n = MAP.get(id); if (fresh && n && !n.name) draw(); } });
    function set(name, key) { const n = MAP.get(id); if (!n) return; if (!fresh) MAP.snap(); n.name = name; n.key = key; MAP.touch(n); MAP.changed(); draw(); if (key && MAP.find(key).length > 1) toast(name + ' 現在有 ' + MAP.find(key).length + ' 個位置'); }
  }
  function blockSheet(id, tip) {
    const b0 = MAP.get(id); if (!b0) return;
    const body = h('div', { style: 'padding-bottom:calc(10px + env(safe-area-inset-bottom, 0px))' });
    const s = openSheet({ title: b0.name || '未命名', sub: '第 ' + b0.layer + ' 層', body: body, onclose: function () { draw(); } });
    const again = function () { const b = MAP.get(id); if (!b) { s.close(); return; } s.setTitle(b.name || '未命名', '第 ' + b.layer + ' 層'); fill(b); draw(); };
    const step = function (label, val, on) { return h('div.qrow', null, h('div.m', null, h('div.t', null, label)), h('div.stepper', null, h('button', { type: 'button', 'aria-label': label + '減', onclick: function () { on(-1); } }, '−'), h('span', null, val), h('button', { type: 'button', 'aria-label': label + '加', onclick: function () { on(1); } }, '+'))); };
    const size = function (dw, dh) { const b = MAP.get(id), w = b.w + dw, hh = b.h + dh; if (w < 2 || hh < 1) return; if (!MAP.free(b.layer, b.x, b.y, w, hh, id)) { const p = dw > 0 && b.x > 0 && MAP.free(b.layer, b.x - 1, b.y, w, hh, id); if (!p) { toast('旁邊沒有空間了', { kind: 'bad' }); return; } MAP.snap(); b.x--; } else MAP.snap(); b.w = w; b.h = hh; MAP.touch(b); MAP.settle(b.layer); MAP.changed(); buzz(6); again(); };
    function fill(b) {
      const it = b.key ? itemByKey(b.key) : null;
      body.textContent = '';
      add(body, [tip ? h('div.hint', null, tip) : null, h('div.group', null, h('button.row', { type: 'button', onclick: function () { s.close(); setTimeout(function () { nameSheet(id); }, 200); } }, h('div.m', null, h('div.t', null, '名稱和藥品'), h('div.s', null, it ? splitLabel(it.label).name : b.key ? '這個藥已經不在後庫存' : b.name ? '自訂名稱，沒有連到藥品' : '還沒選')), chev())),
        h('div.hd', null, '大小'), h('div.group', null, step('寬', b.w, function (d) { size(d, 0); }), step('高', b.h, function (d) { size(0, d); })), h('div.hd', null, '顏色'),
        h('div.group', null, h('div.dots', null, HUES.map(function (hu, i) { return h('button', { type: 'button', class: b.color === i ? 'on' : '', style: '--h:' + hu, 'aria-label': '顏色 ' + (i + 1), onclick: function () { MAP.snap(); const n = MAP.get(id); n.color = i; MAP.touch(n); MAP.changed(); buzz(6); again(); } }); }))),
        h('div.btns', { style: 'margin-top:18px' }, h('button.btn', { type: 'button', onclick: function () { copy(id); s.close(); } }, '複製一個'), h('button.btn.red', { type: 'button', onclick: function () { s.close(); del(id); } }, '刪除'))]);
    }
    fill(b0);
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
    const mark = MAP.undo.length; toast('已刪除 ' + (b.name || '方塊'), { action: '復原', onaction: function () { if (MAP.undo.length === mark && MAP.back()) v.render(); else toast('後來又改過了，請用「復原」一步一步退回'); } });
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
    tray.classList.toggle('on', on); tray.setAttribute('aria-hidden', on ? 'false' : 'true'); tray.inert = !on; document.querySelector('.tabbar').classList.toggle('away', on);
    v.el.style.paddingBottom = on ? '230px' : ''; buzz(); draw();
    if (on) GUIDE.visit('edit'); else if (MAP.pending()) MAP.later(0);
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
      if (k) { const it = b.key ? itemByKey(b.key) : null; on = norm(b.name).indexOf(k) >= 0 || norm(b.key).indexOf(k) >= 0 || !!(it && it.keys.concat(it.words).some(function (x) { return x.indexOf(k) >= 0; })); }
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
