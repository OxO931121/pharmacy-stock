/* 使用引導：第一次打開先歡迎，之後每個功能第一次進去時，把重點一個一個圈出來。看過就不再出現 */
'use strict';
const GUIDE = (function () {
  let on = null, again = false;
  const seen = function (k) { return !!store.get('guide', {})[k]; };
  const mark = function (k) { const g = store.get('guide', {}); g[k] = 1; store.set('guide', g); };
  const q = function (s) { return function () { return document.querySelector(s); }; };
  const blk = function () { return document.querySelector('#v-map .blk.sel') || document.querySelector('#v-map .blk'); };

  const TOURS = {
    count: [
      { el: q('#v-count .cam'), title: '掃條碼就能盤點', text: '點一下打開鏡頭，對準藥盒上的條碼，會自動帶出是哪個藥。盤完一個，鏡頭會繼續等下一個。' },
      { el: q('#v-count .search'), title: '沒有條碼就打字', text: '藥名、英文名、代號、健保碼，打一部分就找得到。' },
      { el: q('#v-count .status'), title: '不用等它存檔', text: '按下送出就可以盤下一個，背景會自己存。沒網路時會先留在手機，連上再送。' },
      { el: q('#v-count .storeBtn'), title: '換分店', text: '會記住你選的店，下次打開直接進來。' },
    ],
    item: [
      { el: function () { return document.querySelector('.sheet .group'); }, title: '填這次數到的數量', text: function () { return document.querySelectorAll('.sheet .group')[0].querySelectorAll('.qrow').length > 1 ? '灰色是上次的數字。沒盤的位置留空白就不會改，兩個位置會自動加起來。真的沒貨請填 0。' : '灰色是目前的數字。真的沒貨請填 0。'; } },
      { el: q('.sheet .pad'), title: '可以直接打算式', text: '例如 3×10+5，會自動算好。填完按「送出」。' },
    ],
    map: [
      { el: q('#v-map .search'), title: '找藥放在哪一層', text: '打藥名，位置圖會把它標出來。' },
      { el: function () { return blk() || document.querySelector('#v-map .layer'); }, title: '點方塊直接盤點', text: '方塊就是架上的藥品箱，下面的數字是移動架上的數量，點一下就能改。' },
      { el: q('#v-map .mapBar .btn:last-child'), title: '照實際的架子排', text: '按「編輯位置」可以新增、移動方塊。大家看到的是同一張圖。' },
    ],
    edit: [
      { el: q('.tray .chip:nth-child(2)'), also: q('#v-map .layer'), title: '把方塊拖到架上', text: '按住往上拖，放開就會落在層板上，也可以疊起來。放好後選是哪個藥。', demo: function () { const a = center(q('.tray .chip:nth-child(2)')()), b = center(q('#v-map .layer')()); return [a, { x: b.x, y: b.y + 20 }]; } },
      { el: function () { return blk() || document.querySelector('#v-map .layer'); }, title: '移動和調整大小', text: '拖方塊可以換位置、換層。點一下選起來後，拉右上角的藍點改大小；再點一下可以改名、換顏色、刪除。' },
      { el: q('.tray .line'), title: '放錯了按「復原」', text: '可以一步一步退回去。排好按「完成」，會自動存檔。' },
    ],
    prod: [
      { el: q('#v-prod .cam'), title: '掃商品看效期', text: '掃條碼就會列出這個商品在架上的每個效期。沒建過的商品，也是直接掃來新增。' },
      { el: q('#v-prod .search'), title: '也可以打品名', text: '找不到時，可以再到商品總表找。下面會列出 3 個月內要到期的商品。' },
    ],
  };
  function center(e) { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }

  /** 一步一步圈出來 */
  function tour(id) {
    if (on) return;
    const steps = TOURS[id].filter(function (s) { return s.el(); }); if (!steps.length) return;
    let i = 0, anim = null, stop = false;
    const hole = h('div.hole'), body = h('div'), dots = h('div.pg', null, steps.map(function () { return h('i'); }));
    const next = h('button.btn.fill', { type: 'button', onclick: function () { if (i < steps.length - 1) { i++; buzz(6); show(); } else end(); } });
    const skip = h('button.link', { type: 'button', onclick: end }, '略過');
    const tip = h('div.tipbox', { role: 'dialog', 'aria-modal': 'true', 'aria-live': 'polite' }, body, h('div.gb', null, skip, dots, next)), finger = h('div.finger', { hidden: true });
    const el = h('div.guide', null, hole, finger, tip);
    const key = function (e) { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); end(); } };
    const place = function () {
      const s = steps[i], t = s.el(); if (!t) { end(); return; }
      let r = t.getBoundingClientRect(), x = r.left, y = r.top, x2 = r.right, y2 = r.bottom;
      if (s.also && s.also()) { const a = s.also().getBoundingClientRect(); x = Math.min(x, a.left); y = Math.min(y, a.top); x2 = Math.max(x2, a.right); y2 = Math.max(y2, a.bottom); }
      const g = 7; x = Math.max(4, x - g); y = Math.max(4, y - g); x2 = Math.min(innerWidth - 4, x2 + g); y2 = Math.min(innerHeight - 4, y2 + g);
      Object.assign(hole.style, { left: x + 'px', top: y + 'px', width: x2 - x + 'px', height: y2 - y + 'px' });
      const th = tip.offsetHeight, below = innerHeight - y2, above = y;
      tip.style.top = (below > th + 28 ? y2 + 14 : above > th + 28 ? y - th - 14 : Math.max(14, (innerHeight - th) / 2)) + 'px';
    };
    const show = function () {
      const s = steps[i], t = s.el(), v = t && t.closest('.view'); if (anim) { anim.cancel(); anim = null; } finger.hidden = true;
      if (v) { const r = t.getBoundingClientRect(); if (r.top < 60 || r.bottom > innerHeight - 90) v.scrollTop += r.top - 90; }
      body.textContent = ''; body.appendChild(h('div.in2', null, h('h3', null, s.title), h('p', null, typeof s.text === 'function' ? s.text() : s.text)));
      dots.querySelectorAll('i').forEach(function (d, k) { d.classList.toggle('on', k === i); }); if (steps.length < 2) dots.hidden = true;
      next.textContent = i < steps.length - 1 ? '下一步' : '知道了'; skip.hidden = i === steps.length - 1;
      place(); next.focus({ preventScroll: true });
      if (s.demo && finger.animate && !reduceMotion.matches) setTimeout(function () {
        if (stop || steps[i] !== s) return; const p = s.demo(), T = function (a, k) { return 'translate(' + a.x + 'px,' + a.y + 'px) scale(' + k + ')'; };
        finger.hidden = false; anim = finger.animate([{ transform: T(p[0], 1.4), opacity: 0 }, { transform: T(p[0], 1), opacity: 1, offset: .15 }, { transform: T(p[0], .85), opacity: 1, offset: .25, easing: 'cubic-bezier(.4,0,.2,1)' }, { transform: T(p[1], .85), opacity: 1, offset: .75 }, { transform: T(p[1], 1.4), opacity: 0, offset: .9 }, { transform: T(p[1], 1.4), opacity: 0 }], { duration: 2400, iterations: Infinity });
      }, 550);
    };
    function end() {
      if (stop) return; stop = true; mark(id); on = null; if (anim) anim.cancel(); finger.hidden = true;
      window.removeEventListener('resize', place); document.removeEventListener('keydown', key, true); el.classList.remove('on'); setTimeout(function () { el.remove(); }, 320);
      const f = document.querySelector('.sheet.on .qin'); if (f) f.focus({ preventScroll: true });
    }
    on = { id: id, end: end }; document.body.appendChild(el); window.addEventListener('resize', place); document.addEventListener('keydown', key, true);
    show(); void el.offsetWidth; el.classList.add('on');
  }

  function welcome() {
    const feat = function (ic, t, s, i) { return h('div.feat', { style: 'animation-delay:' + (120 + i * 90) + 'ms' }, icon(ic), h('div', null, h('b', null, t), h('span', null, s))); };
    let go2 = false; const f = [];
    if (S.st.hasDrugs) f.push(['barcode', '掃一下就盤點', '鏡頭自動認條碼，填數量、送出，馬上換下一個。']);
    if (S.st.map) f.push(['map', S.st.map + '位置圖', '看得到每個藥放在第幾層，點方塊就能改數量。']);
    if (S.st.hasProducts) f.push(['cal', '商品效期', '每個商品的效期和數量，快到期的會列出來。']);
    const s = openSheet({ title: '歡迎使用庫存管理', sub: '不用登入，打開就能用', onclose: function () { mark('welcome'); if (go2) setTimeout(function () { visit(S.view); }, 420); else Object.keys(TOURS).forEach(mark); },
      body: h('div.welcome', null, f.map(function (x, i) { return feat(x[0], x[1], x[2], i); }), h('div.btns', { style: 'margin:16px 0 calc(6px + env(safe-area-inset-bottom, 0px))' }, h('button.btn', { type: 'button', onclick: function () { s.close(); } }, '直接開始'), h('button.btn.fill', { type: 'button', onclick: function () { go2 = true; s.close(); } }, '帶我看一次'))) });
  }
  function visit(name) {
    setTimeout(function () {
      if (on || sheets.length || heroEl || (name !== 'edit' && S.view !== name)) return;
      if (!seen('welcome')) { welcome(); return; }
      if (TOURS[name] && !seen(name)) tour(name);
    }, 520);
  }
  return {
    visit: visit,
    /** 卡片打開時的引導（鏡頭正在掃的時候也一樣，看完再填） */
    sheet: function (name, s) { if (!seen('welcome') || seen(name)) return; setTimeout(function () { if (!s.closed && sheets[sheets.length - 1] === s) tour(name); }, 620); },
    replay: function () { store.set('guide', { welcome: 1 }); go(S.st.hasDrugs ? 'count' : 'prod'); },
    busy: function () { return !!on; },
  };
})();
