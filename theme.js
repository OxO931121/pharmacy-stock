/* 外觀：auto（跟著手機）、light、dark。放在樣式前面先跑，打開時才不會閃一下 */
'use strict';
const THEME = (function () {
  const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : { matches: false };
  const t = { list: ['auto', 'light', 'dark'], mode: 'auto' };
  try { const m = localStorage.getItem('ps.theme'); if (t.list.indexOf(m) > 0) t.mode = m; } catch (e) { /* 用自動 */ }
  const apply = function () {
    const dark = t.mode === 'dark' || (t.mode === 'auto' && mq.matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    const c = document.querySelector('meta[name=theme-color]'); if (c) c.content = dark ? '#000000' : '#f2f2f7';
  };
  t.set = function (m) {
    t.mode = m; try { localStorage.setItem('ps.theme', m); } catch (e) { /* 只有這次有效 */ }
    if (document.startViewTransition && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(apply); else apply(); // 淡入淡出
  };
  if (mq.addEventListener) mq.addEventListener('change', apply);
  apply(); return t;
})();
