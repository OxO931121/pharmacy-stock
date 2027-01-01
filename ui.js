/* 共用元件：建立畫面、底部卡片、提示、對話框、數字鍵盤 */
'use strict';

const $ = function (id) { return document.getElementById(id); };

/** 建立元素：h('div.row', { onclick }, '文字', 子元素)。文字一律當純文字，不會被當成 HTML */
function h(tag, props) {
  const parts = tag.split('.');
  const el = document.createElement(parts[0] || 'div');
  if (parts.length > 1) el.className = parts.slice(1).join(' ');
  Object.keys(props || {}).forEach(function (k) {
    const v = props[k];
    if (v === null || v === undefined || v === false) return;
    if (k === 'class') el.className += (el.className ? ' ' : '') + v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  });
  for (let i = 2; i < arguments.length; i++) add(el, arguments[i]);
  return el;
}
function add(el, c) {
  if (c === null || c === undefined || c === false) return;
  if (Array.isArray(c)) c.forEach(function (x) { add(el, x); });
  else el.appendChild(c.nodeType ? c : document.createTextNode(String(c)));
}

const ICONS = {
  grip: '<path d="M4 8h16M4 12.5h16M4 17h16"/>',
  barcode: '<path d="M3 8V6a3 3 0 0 1 3-3h2M16 3h2a3 3 0 0 1 3 3v2M21 16v2a3 3 0 0 1-3 3h-2M8 21H6a3 3 0 0 1-3-3v-2M7 8v8M10 8v8M13.5 8v8M17 8v8"/>',
  map: '<path d="M4 4v16M20 4v16M4 10h16M4 17h16M7 10V6.5h4V10M13.5 10V5H17v5M7 17v-4h6v4M15 17v-3h3"/>',
  shelf: '<path d="M6 3h12a1.5 1.5 0 0 1 1.5 1.5v15A1.5 1.5 0 0 1 18 21H6a1.5 1.5 0 0 1-1.5-1.5v-15A1.5 1.5 0 0 1 6 3ZM4.5 9h15M4.5 15h15M10.5 6h3M10.5 12h3M10.5 18h3"/>',
  pill: '<path d="M10.2 20.1a4.45 4.45 0 0 1-6.3-6.3l9.9-9.9a4.45 4.45 0 0 1 6.3 6.3l-9.9 9.9ZM8.9 8.9l6.2 6.2"/>',
  box: '<path d="M12 3l8 4.3v9.4L12 21l-8-4.3V7.3L12 3ZM4.2 7.4 12 11.7l7.8-4.3M12 11.7V21M8 5.2l7.9 4.3"/>',
  cal: '<path d="M6 5h12a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3ZM3 10h18M8 3v4M16 3v4M8 14h3M8 17h6"/>',
  edit: '<path d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17l-1 3ZM14 8l3 3"/>',
  more: '<path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z"/><path d="M8 12h.01M12 12h.01M16 12h.01" stroke-width="2.6"/>',
  search: '<path d="M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM20 20l-4.7-4.7"/>',
  x: '<path d="M5 5l14 14M19 5 5 19" stroke-width="3"/>', chev: '<path d="M8 4l8 8-8 8" stroke-width="2.6"/>', down: '<path d="M4 8l8 8 8-8" stroke-width="3"/>',
  torch: '<path d="M8 3h8v3l-2 4v9a2 2 0 0 1-4 0v-9L8 6V3ZM8 6h8M12 12v2"/>', plus: '<path d="M12 5v14M5 12h14"/>', undo: '<path d="M8 5 4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3"/>',
  back: '<path d="M9 5h9a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H9l-6-7 6-7ZM12 9.5l5 5M17 9.5l-5 5"/>', pin: '<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21Z"/><path d="M12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z"/>',
  share: '<path d="M12 15V3M8 7l4-4 4 4M7 11H6a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-1"/>', cam: '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a1 1 0 0 1 1-1Z"/><path d="M12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z"/>',
};
function icon(name, cls) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '1.8'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true');
  if (cls) s.setAttribute('class', cls);
  s.innerHTML = ICONS[name]; // 只放上面固定的圖示
  return s;
}
function tick(still) {
  const d = document.createElement('div');
  d.innerHTML = '<svg class="tick' + (still ? ' still' : '') + '" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11"/><path d="M7.5 12.5l3 3 6-6.5"/></svg>';
  return d.firstChild;
}

function buzz(p) { try { if (navigator.vibrate) navigator.vibrate(p || 12); } catch (e) { /* 不支援就算了 */ } }
function shake(el) { el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); buzz([20, 40, 20]); }
const reduceMotion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

/* ---------- 上方提示 ---------- */
function toast(text, opt) {
  opt = opt || {};
  const box = $('toasts');
  while (box.children.length > 1) box.firstChild.remove();
  const t = h('div.toast', { role: 'status' }, opt.kind === 'ok' ? tick() : opt.kind === 'bad' ? h('span.bang', null, '!') : null, h('span', null, text));
  let timer = 0;
  const close = function () { clearTimeout(timer); t.classList.add('out'); setTimeout(function () { t.remove(); }, 280); };
  if (opt.action) t.appendChild(h('button', { type: 'button', onclick: function () { close(); opt.onaction(); } }, opt.action));
  t.addEventListener('click', function (e) { if (e.target.tagName !== 'BUTTON') close(); });
  box.appendChild(t);
  timer = setTimeout(close, opt.ms || (opt.action ? 6000 : opt.kind === 'bad' ? 4500 : 2200));
  return close;
}

/* ---------- 對話框：buttons = [{ text, red, value }]，回傳按了哪個 ---------- */
function ask(title, text, buttons) {
  return new Promise(function (done) {
    const dim = h('div.dim', { style: 'z-index:30' });
    const box = h('div.alertBox', { role: 'alertdialog', 'aria-label': title });
    const close = function (v) {
      dim.classList.remove('on'); box.classList.remove('on'); document.removeEventListener('keydown', onkey, true);
      setTimeout(function () { dim.remove(); box.remove(); }, 300); done(v);
    };
    const onkey = function (e) { if (e.key === 'Escape') { e.stopPropagation(); close(buttons[0].value); } };
    add(box, [h('h3', null, title), h('p', null, text || ''), h('div.ab', null, buttons.map(function (b) {
      return h('button', { type: 'button', class: b.red ? 'red' : '', onclick: function () { close(b.value); } }, b.text);
    }))]);
    document.addEventListener('keydown', onkey, true);
    document.body.appendChild(dim); document.body.appendChild(box);
    void box.offsetWidth; dim.classList.add('on'); box.classList.add('on');
    box.querySelector('.ab').lastChild.focus({ preventScroll: true });
  });
}

/* ---------- 底部卡片：可以往下拖著關掉；可以疊兩層 ---------- */
const sheets = [];
/** openSheet({ title, sub, body, foot, keys, onclose }) → { close, setTitle, el } */
function openSheet(o) {
  const dim = h('div.dim');
  const title = h('h2', null);
  const sheet = h('div.sheet', { role: 'dialog', 'aria-modal': 'true', class: o.keys ? 'keys' : '' });
  const s = { el: sheet, closed: false };
  s.setTitle = function (t, sub, extra) { title.textContent = ''; add(title, [t, extra || null, sub ? h('div.sub', null, sub) : null]); sheet.setAttribute('aria-label', t); };
  s.setTitle(o.title || '', o.sub, o.extra);
  s.close = function (reason) {
    if (s.closed) return;
    s.closed = true;
    const i = sheets.indexOf(s); if (i >= 0) sheets.splice(i, 1);
    sheet.classList.remove('drag'); sheet.style.transform = ''; sheet.classList.remove('on'); dim.classList.remove('on'); dim.style.opacity = '';
    if (!sheets.length) $('app').classList.remove('pushed');
    if (document.activeElement && sheet.contains(document.activeElement)) document.activeElement.blur();
    setTimeout(function () { sheet.remove(); dim.remove(); }, reduceMotion.matches ? 0 : 520);
    if (o.onclose) o.onclose(reason);
  };
  const head = h('div.shead', null, title, h('button.xbtn', { type: 'button', 'aria-label': '關閉', onclick: function () { s.close('x'); } }, icon('x')));
  const grab = h('div.grab');
  add(sheet, [grab, head, h('div.sbody', null, o.body), o.foot ? h('div.sfoot', null, o.foot) : null]);
  dim.addEventListener('click', function () { s.close('dim'); });
  // 拖著標題往下關
  let y0 = 0, t0 = 0, dy = 0, on = false;
  const down = function (e) { if (e.target.closest('button') || e.button > 0) return; on = true; y0 = e.clientY; t0 = e.timeStamp; dy = 0; sheet.classList.add('drag'); try { e.currentTarget.setPointerCapture(e.pointerId); } catch (x) { /* 測試環境 */ } };
  const move = function (e) { if (!on) return; const d = e.clientY - y0; dy = d < 0 ? -Math.pow(-d, .62) : d; sheet.style.transform = 'translate3d(0,' + dy + 'px,0)'; dim.style.transition = 'none'; dim.style.opacity = String(Math.max(0, 1 - Math.max(0, dy) / sheet.offsetHeight)); };
  const up = function (e) {
    if (!on) return; on = false; sheet.classList.remove('drag'); dim.style.transition = '';
    const v = dy / Math.max(1, e.timeStamp - t0);
    if (dy > sheet.offsetHeight * .35 || (dy > 30 && v > .55)) s.close('drag'); else { sheet.style.transform = ''; dim.style.opacity = ''; }
  };
  [grab, head].forEach(function (x) { x.addEventListener('pointerdown', down); x.addEventListener('pointermove', move); x.addEventListener('pointerup', up); x.addEventListener('pointercancel', up); });
  document.body.appendChild(dim); document.body.appendChild(sheet);
  sheets.push(s);
  void sheet.offsetWidth; sheet.classList.add('on'); dim.classList.add('on'); $('app').classList.add('pushed');
  return s;
}
document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && sheets.length) sheets[sheets.length - 1].close('esc'); });

/* ---------- 數字鍵盤：直接畫在卡片裡，手機不會跳出系統鍵盤把畫面擠掉；電腦也可以直接打字 ---------- */
function numField(props) {
  const p = Object.assign({ type: 'text', inputMode: 'none', autocomplete: 'off', class: 'qin' }, props || {});
  return h('input', p);
}
/** fields()＝目前可以輸入的欄位（照順序）；onsubmit＝送出 */
function numPad(o) {
  let last = null;
  const cur = function () { const fs = o.fields(); const a = document.activeElement; if (fs.indexOf(a) >= 0) last = a; return last && fs.indexOf(last) >= 0 ? last : fs[0]; };
  const put = function (t) {
    const el = cur(); if (!el) return;
    el.focus({ preventScroll: true });
    let a = el.selectionStart == null ? el.value.length : el.selectionStart, b = el.selectionEnd == null ? el.value.length : el.selectionEnd;
    if (t === 'del') { if (a === b) a = Math.max(0, a - 1); el.setRangeText('', a, b, 'end'); }
    else if (t === 'clear') el.value = '';
    else el.setRangeText(t, a, b, 'end');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const go = h('button.go', { type: 'button' }, '送出');
  const isLast = function () { const fs = o.fields(); return fs.indexOf(cur()) >= fs.length - 1; };
  const next = function () { const fs = o.fields(), i = fs.indexOf(cur()); if (i < fs.length - 1) fs[i + 1].focus(); else o.onsubmit(); };
  const key = function (t, label, cls, aria) {
    const b = h('button', { type: 'button', class: cls || '', 'aria-label': aria || null }, label || t);
    b.addEventListener('pointerdown', function (e) { e.preventDefault(); buzz(6); put(t); });
    b.addEventListener('click', function (e) { if (e.detail === 0) put(t); }); // 用鍵盤或輔助工具按的
    if (t === 'del') { let r = 0, w = 0; b.addEventListener('pointerdown', function () { w = setTimeout(function () { r = setInterval(function () { put('del'); }, 70); }, 420); }); ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (n) { b.addEventListener(n, function () { clearTimeout(w); clearInterval(r); }); }); }
    return b;
  };
  const nextBtn = h('button.op.sm', { type: 'button' }, '下一格');
  nextBtn.addEventListener('pointerdown', function (e) { e.preventDefault(); });
  nextBtn.addEventListener('click', function () { const fs = o.fields(), i = fs.indexOf(cur()); if (fs.length) fs[(i + 1) % fs.length].focus(); });
  go.addEventListener('pointerdown', function (e) { e.preventDefault(); });
  go.addEventListener('click', function () { o.onsubmit(); });
  const pad = h('div.pad', null, key('7'), key('8'), key('9'), key('÷', '÷', 'op', '除'), key('4'), key('5'), key('6'), key('×', '×', 'op', '乘'), key('1'), key('2'), key('3'), key('-', '−', 'op', '減'),
    key('.'), key('0'), key('del', icon('back'), 'op', '刪除'), key('+', '+', 'op', '加'), h('div', { style: 'display:grid;grid-template-columns:1fr 1fr;gap:6px' }, key('(', '(', 'op sm'), key(')', ')', 'op sm')), nextBtn, go);
  return { el: pad, go: go, enter: function (e) { if (e.key === 'Enter') { e.preventDefault(); if (isLast()) o.onsubmit(); else next(); } }, watch: function (el) { el.addEventListener('focus', function () { last = el; }); } };
}

/* ---------- 搜尋框 ---------- */
function searchBox(placeholder, oninput, onenter) {
  const inp = h('input', { type: 'search', placeholder: placeholder, 'aria-label': placeholder, autocomplete: 'off', autocapitalize: 'off', spellcheck: false, enterKeyHint: 'search' });
  const box = h('div.search', null, icon('search'), inp);
  let timer = 0;
  const fire = function () { box.classList.toggle('has', !!inp.value); clearTimeout(timer); timer = setTimeout(function () { oninput(inp.value.trim()); }, 60); };
  box.appendChild(h('button.x', { type: 'button', 'aria-label': '清除', onclick: function () { inp.value = ''; fire(); inp.focus(); } }, icon('x')));
  inp.addEventListener('input', fire);
  inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { clearTimeout(timer); e.preventDefault(); if (onenter) onenter(inp.value.trim()); } });
  return { el: box, input: inp, set: function (v) { inp.value = v; box.classList.toggle('has', !!v); }, clear: function () { inp.value = ''; box.classList.remove('has'); clearTimeout(timer); oninput(''); } };
}
