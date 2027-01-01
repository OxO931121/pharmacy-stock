/* 使用引導：第一次打開先歡迎，之後每個功能第一次進去時，把重點一個一個圈出來。看過就不再出現 */
'use strict';
const GUIDE = (function () {
  let on = null, again = false;
  const seen = function (k) { return !!store.get('guide', {})[k]; };
  const mark = function (k) { const g = store.get('guide', {}); g[k] = 1; store.set('guide', g); };
  const q = function (s) { return function () { return document.querySelector(s); }; };
  const blk = function () { return document.querySelector('#v-map .blk.sel') || document.querySelector('#v-map .blk'); };

  /** 最上面那張卡片裡的東西 */
  const c = function (s) { return function () { const t = sheets[sheets.length - 1]; return t ? t.el.querySelector(s) : null; }; };
  const TOURS = {
    count: [
      { el: q('#v-count .cam'), title: '掃條碼就能盤點', text: '點一下打開鏡頭，對準藥盒上的條碼，會自動帶出是哪個藥。盤完一個，鏡頭會繼續等下一個。' },
      { el: q('#v-count .search'), title: '沒有條碼就打字', text: '藥名、英文名、代號、健保碼，打一部分就找得到。' },
      { el: q('#v-count .pages'), title: '移動櫃也在「藥品」裡', text: '按「移動櫃」看每個藥放在第幾層。下次點「藥品」，會回到你上次看的那一頁。' },
      { el: q('#v-count .status'), title: '不用等它存檔', text: '按下送出就可以盤下一個，背景會自己存。沒網路時會先留在手機，連上再送。' },
      { el: q('#v-count .storeBtn'), title: '換分店', text: '會記住你選的店，下次打開直接進來。' },
    ],
    item: [
      { el: function () { return document.querySelector('.sheet .group'); }, title: '填這次數到的數量', text: function () { return document.querySelectorAll('.sheet .group')[0].querySelectorAll('.qrow').length > 1 ? '灰色是上次的數字。沒盤的位置留空白就不會改，兩個位置會自動加起來。真的沒貨請填 0。' : '灰色是目前的數字。真的沒貨請填 0。'; } },
      { el: q('.sheet .pad'), title: '可以直接打算式', text: '例如 3×10+5，會自動算好。「下一格」跳到下一個位置，填完按「送出」。' },
      { el: function () { const e = c('[aria-label="效期"]')(); return e && e.closest('.group'); }, title: '效期可以不填', text: '要記的話打 2703，就是 2027 年 3 月。' },
    ],
    newcode: [{ el: c('.search'), title: '新的條碼，選一次就好', text: '第一次掃到的條碼，要先選是哪個藥。送出後就會記住，下次掃直接帶出來。' }],
    bind: [
      { el: c('.cam'), title: '掃這個藥的條碼', text: '掃到就會自動存，不用再按儲存。同一個藥可以綁好幾個條碼。' },
      { el: c('.btns'), title: '掃不到就用打的', text: '輸入條碼下面的數字，按「儲存」。' },
    ],
    more: [
      { el: q('#v-more .group:not(.upd)'), title: '先把條碼綁好', text: '還沒綁條碼的藥會列在這裡，一個一個掃，之後盤點就不用打字。', when: function () { return S.st.hasDrugs; } },
      { el: q('#v-more .seg'), title: '深色或淺色', text: '「自動」會跟著手機切換。' },
      { el: q('#v-more .use'), title: '給同事用、放到桌面', text: '同事掃 QR code 就能用。加到手機桌面後，像 App 一樣點圖示就開。這份教學也可以在這裡重看。' },
    ],
    box: [
      { el: c('.group'), title: '這箱有好幾種藥', text: '一次填完每一種在架上的數量。沒盤的留空白，就不會改。' },
      { el: c('.name'), title: '點藥名看完整資料', text: '要改其他位置的數量或效期，點藥名進去。' },
    ],
    block: [
      { el: c('.group'), title: '箱子裡放什麼', text: '一箱最多放 3 種藥。點名稱可以換藥，右邊填架上的數量，填完按「送出數量」才會存。' },
      { el: c('.stepper'), title: '大小可以在這裡微調', text: '也可以關掉這張卡片，直接拉方塊右上角的藍點。', of: '.group' },
    ],
    map: [
      { el: q('#v-map .search'), title: '找藥放在哪一層', text: '打藥名，位置圖會把它標出來。' },
      { el: function () { return blk() || document.querySelector('#v-map .layer'); }, title: '點方塊直接盤點', text: '方塊就是架上的藥品箱，下面的數字是移動架上的數量，點一下就能改。' },
      { el: q('#v-map .mapBar .btn:last-child'), title: '照實際的架子排', text: '按「編輯位置」可以新增、移動方塊。大家看到的是同一張圖。' },
    ],
    edit: [
      { el: q('.tray .chip:nth-child(2)'), also: q('#v-map .layer'), title: '把方塊拖到架上', text: '按住往上拖，放開就會落在層板上，也可以疊起來。放好後選是哪個藥。', demo: function () { const a = center(q('.tray .chip:nth-child(2)')()), b = center(q('#v-map .layer')()); return [a, { x: b.x, y: b.y + 20 }]; } },
      { el: function () { return blk() || document.querySelector('#v-map .layer'); }, title: '移動和調整大小', text: '按住方塊再拖，可以換位置、換層，拖到另一個方塊上就互換。點一下選起來後，拉右上角的藍點改大小，按「編輯內容」改藥品、數量和顏色。' },
      { el: q('.tray .line'), title: '放錯了按「復原」', text: '可以一步一步退回去。排好按「完成」，會自動存檔。' },
    ],
    prod: [
      { el: q('#v-prod .cam'), title: '掃商品看效期', text: '掃條碼就會列出這個商品在架上的每個效期。包裝上的二維條碼如果有效期，會自動帶入。' },
      { el: q('#v-prod .search'), title: '也可以打品名', text: '找不到時，按下面的「到商品總表找」。總表也沒有的，直接掃條碼就能新增。' },
      { el: q('#v-prod .pages'), title: '櫃位也在「商品」裡', text: '按「櫃位」看店裡的平面圖，找商品放在哪裡。' },
      { el: q('#v-prod .near'), title: '快到期的先看這裡', text: '3 個月內要到期的會列出來，點一下就能改數量。' },
    ],
    shelf: [
      { el: q('#v-shelf .planBox'), title: '店裡的平面圖', text: '從店裡往外看，大門在上面。點櫃位可以看每一層放什麼。', },
      { el: q('#v-shelf .search'), title: '找商品放在哪裡', text: '打品名，平面圖會把那個櫃位亮起來。' },
      { el: q('#v-shelf .seg'), title: '收快到期的商品', text: '「快到期」會照櫃位排好，走一圈就能收完。' },
    ],
    cab: [
      { el: c('.lay .link'), title: '到櫃位前面，一直掃就好', text: '按「掃描放入」，把這一層的商品一個一個掃過去，掃到就記好位置。' },
      { el: c('.stepper'), title: '先調好有幾層', text: '第 1 層是最上面。層數跟實際不一樣，在這裡加減。', of: '.group' },
    ],
    into: [
      { el: c('.stepper'), title: '掃完一層換下一層', text: '不用關掉，按「+」就會改放到下一層。', of: '.group' },
      { el: c('.cam'), title: '掃到就放好', text: '不用按別的。原本放在別的地方的商品，可以按「搬過來」。' },
    ],
    prodPos: [{ el: c('.poschip'), title: '商品放在哪個櫃位', text: 'H-3 就是 H 櫃位第 3 層。點一下可以改，也可以記好幾個位置；有兩個以上的效期時，每個效期可以放不同櫃位。' }],
    prodNew: [
      { el: c('[aria-label="品名"]'), title: '新商品：先打品名', text: '總表裡沒有這個條碼。照包裝上的名稱打，只要建一次。' },
    ],
    catPick: [
      { el: c('.edbtn'), title: '沒有想要的分類？', text: '點「編輯」可以新增分類、拖曳調整順序。沒有商品的分類也可以刪掉。' },
    ],
    prodEdit: [
      { el: c('.area'), title: '改品名', text: '改好按「儲存品名」。每家店和已經記的效期都會一起改。' },
      { el: c('.codes'), title: '這個商品的條碼', text: '主要條碼不能改。後來加的可以刪掉。' },
      { el: c('.cam'), title: '加條碼', text: '廠商換包裝、條碼變了，就掃新的條碼。無條碼的商品也可以在這裡補。' },
    ],
    prodLots: [
      { el: c('.lots'), title: '架上有的效期', text: '每一行是一個效期。右邊填這次數到的數量，灰色是上次的數字。沒盤到的留空白，賣完的填 0。' },
      { el: c('.lots .btn'), title: '數量沒變就按這個', text: '「同上次」會幫你填好上次的數字，盤點時間也會更新。' },
    ],
    prodItem: [
      { el: c('.pen'), title: '品名錯了，或換了新條碼', text: '點鉛筆可以改品名、加條碼。同一個商品的新舊包裝，掃哪個條碼都找得到。' },
      { el: c('.catchip'), title: '分類放錯了可以改', text: '點這裡選新的分類，選了就會存，不用填數量。每家店會一起改。' },
      { el: c('select'), title: '選分類', text: '第一次盤的商品要選一次，之後就不用。' },
      { el: c('.newlots'), title: '架上有新的效期', text: '左邊打效期，2703 就是 2027 年 3 月，要到日就打 270315。右邊打數量。下面會顯示還剩幾個月。' },
      { el: c('.newhd'), title: '好幾個效期，或沒有效期', text: '還有別的效期按「再加一個」。商品上沒印效期，按「沒有效期」，填數量就好。' },
      { el: c('.pad'), title: '填完一次送出', text: '「下一格」跳到下一個欄位，數量可以打算式，例如 2×12+3。全部填好按「送出」。' },
    ],
  };
  function center(e) { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }

  /** 一步一步圈出來 */
  function tour(id) {
    if (on) return;
    const ids = [].concat(id), steps = [].concat.apply([], ids.map(function (k) { return TOURS[k]; })).filter(function (s) { return (!s.when || s.when()) && s.el(); }); if (!steps.length) return;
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
      if (s.of && t.closest(s.of)) { const a = t.closest(s.of).getBoundingClientRect(); x = a.left; y = a.top; x2 = a.right; y2 = a.bottom; }
      if (s.also && s.also()) { const a = s.also().getBoundingClientRect(); x = Math.min(x, a.left); y = Math.min(y, a.top); x2 = Math.max(x2, a.right); y2 = Math.max(y2, a.bottom); }
      const g = 7; x = Math.max(4, x - g); y = Math.max(4, y - g); x2 = Math.min(innerWidth - 4, x2 + g); y2 = Math.min(innerHeight - 4, y2 + g);
      Object.assign(hole.style, { left: x + 'px', top: y + 'px', width: x2 - x + 'px', height: y2 - y + 'px' });
      const th = tip.offsetHeight, below = innerHeight - y2, above = y;
      tip.style.top = (below > th + 28 ? y2 + 14 : above > th + 28 ? y - th - 14 : Math.max(14, (innerHeight - th) / 2)) + 'px';
    };
    const show = function () {
      const s = steps[i], t = s.el(), v = t && t.closest('.view'); if (anim) { anim.cancel(); anim = null; } finger.hidden = true;
      const sb = t && t.closest('.sbody'); if (sb) { const r = t.getBoundingClientRect(), o = sb.getBoundingClientRect(); if (r.top < o.top || r.bottom > o.bottom) sb.scrollTop += r.top - o.top - Math.max(8, (o.height - r.height) / 2); }
      if (v) { const r = t.getBoundingClientRect(); if (r.top < 60 || r.bottom > innerHeight - 90) v.scrollTop += r.top - 90; }
      body.textContent = ''; body.appendChild(h('div.in2', null, h('h3', null, s.title), h('p', null, typeof s.text === 'function' ? s.text() : s.text)));
      dots.querySelectorAll('i').forEach(function (d, k) { d.classList.toggle('on', k === i); }); if (steps.length < 2) dots.hidden = true;
      next.textContent = i < steps.length - 1 ? '下一步' : '知道了'; skip.hidden = i === steps.length - 1;
      next.focus({ preventScroll: true }); place(); setTimeout(function () { if (!stop && steps[i] === s) place(); }, 60); setTimeout(function () { if (!stop && steps[i] === s) place(); }, 420); // 焦點離開輸入框時鍵盤和卡片會移動，再對準一次
      if (s.demo && finger.animate && !reduceMotion.matches) setTimeout(function () {
        if (stop || steps[i] !== s) return; const p = s.demo(), T = function (a, k) { return 'translate(' + a.x + 'px,' + a.y + 'px) scale(' + k + ')'; };
        finger.hidden = false; anim = finger.animate([{ transform: T(p[0], 1.4), opacity: 0 }, { transform: T(p[0], 1), opacity: 1, offset: .15 }, { transform: T(p[0], .85), opacity: 1, offset: .25, easing: 'cubic-bezier(.4,0,.2,1)' }, { transform: T(p[1], .85), opacity: 1, offset: .75 }, { transform: T(p[1], 1.4), opacity: 0, offset: .9 }, { transform: T(p[1], 1.4), opacity: 0 }], { duration: 2400, iterations: Infinity });
      }, 550);
    };
    function end() {
      if (stop) return; stop = true; ids.forEach(function (k) { if (TOURS[k].some(function (s) { return steps.indexOf(s) >= 0; })) mark(k); }); on = null; if (anim) anim.cancel(); finger.hidden = true;
      window.removeEventListener('resize', place); document.removeEventListener('keydown', key, true); el.classList.remove('on'); setTimeout(function () { el.remove(); }, 320);
      const t = sheets[sheets.length - 1], f = t && t.el.querySelector('.qin, .search input'); if (f) f.focus({ preventScroll: true });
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
    if (S.st.shelf) f.push(['shelf', '商品櫃位', '店裡的平面圖，看得到每個商品放在哪個櫃位第幾層。']);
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
    sheet: function (names, s) {
      if (!seen('welcome')) return;
      setTimeout(function () { const l = names.filter(function (k) { return !seen(k); }); if (l.length && !s.closed && sheets[sheets.length - 1] === s && !document.querySelector('.alertBox.on')) tour(l); }, 620);
    },
    end: function () { if (on) on.end(); },
    replay: function () { store.set('guide', { welcome: 1 }); go(S.st.hasDrugs ? 'count' : 'prod'); },
    busy: function () { return !!on; },
  };
})();
