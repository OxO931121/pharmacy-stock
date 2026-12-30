/* 純邏輯：跟 Apps Script 的 scan.html／程式碼.gs 同一套規則（搜尋、算式、效期、條碼比對），改的時候兩邊要一起改 */
'use strict';

function norm(s) {
  return String(s == null ? '' : s).normalize('NFKC').replace(/\s+/g, '').toUpperCase();
}

function isBarcodeLike(s) { return /^\d{8,14}$/.test(String(s).trim()); }

function evalQty(raw) {
  let s = String(raw).normalize('NFKC').replace(/\s+/g, '')
    .replace(/[×xX]/g, '*').replace(/÷/g, '/').replace(/[−–—]/g, '-');
  if (s.charAt(0) === '=') s = s.slice(1);
  if (!s) return { ok: false, error: '空白' };
  if (!/^[0-9.+\-*\/()]+$/.test(s)) return { ok: false, error: '只能用數字和 + − × ÷ ( )' };
  let i = 0;
  const peek = function () { return s.charAt(i); };
  const number = function () {
    const m = /^(\d+(\.\d+)?|\.\d+)/.exec(s.slice(i));
    if (!m) throw new Error('算式不完整');
    i += m[0].length;
    return parseFloat(m[0]);
  };
  const factor = function () {
    const c = peek();
    if (c === '-') { i++; return -factor(); }
    if (c === '+') { i++; return factor(); }
    if (c === '(') {
      i++;
      const v = sum();
      if (peek() !== ')') throw new Error('括號沒有對上');
      i++;
      return v;
    }
    return number();
  };
  const product = function () {
    let v = factor();
    while (peek() === '*' || peek() === '/') {
      const op = s.charAt(i++);
      const r = factor();
      if (op === '/' && r === 0) throw new Error('不能除以 0');
      v = op === '*' ? v * r : v / r;
    }
    return v;
  };
  const sum = function () {
    let v = product();
    while (peek() === '+' || peek() === '-') {
      const op = s.charAt(i++);
      const r = product();
      v = op === '+' ? v + r : v - r;
    }
    return v;
  };
  try {
    const v = sum();
    if (i !== s.length) throw new Error(peek() === ')' ? '括號沒有對上' : '算式不完整');
    if (!isFinite(v)) throw new Error('算式看不懂');
    const value = Math.round(v * 10000) / 10000;
    if (value < 0) throw new Error('結果是負數');
    return { ok: true, value: value };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function parseExp(raw) {
  const t = String(raw == null ? '' : raw).normalize('NFKC').trim()
    .replace(/[年月\/\-]/g, '.').replace(/日$/, '').replace(/\s+/g, '').replace(/\.+$/, '');
  if (!t) return { ok: false, error: '請輸入效期' };
  if (/^(無效期|無|沒有效期|免)$/.test(t)) return { ok: true, value: '無效期' }; // 護膝、護腰這類沒有效期的商品
  let y = 0, m = 0, d = 0, r;
  const ymd = function (yy, mm, dd) { y = yy; m = mm; d = dd || 0; };
  if ((r = /^(\d{4})\.(\d{1,2})(?:\.(\d{1,2}))?$/.exec(t))) ymd(+r[1], +r[2], +r[3]);
  else if ((r = /^(1\d{2})\.(\d{1,2})(?:\.(\d{1,2}))?$/.exec(t))) ymd(+r[1] + 1911, +r[2], +r[3]);
  else if ((r = /^(\d{2})\.(\d{1,2})(?:\.(\d{1,2}))?$/.exec(t))) ymd(2000 + +r[1], +r[2], +r[3]);
  else if (/^\d{8}$/.test(t)) ymd(+t.slice(0, 4), +t.slice(4, 6), +t.slice(6));
  else if (/^1\d{6}$/.test(t)) ymd(+t.slice(0, 3) + 1911, +t.slice(3, 5), +t.slice(5));
  else if (/^\d{6}$/.test(t)) {
    if (+t.slice(2, 4) >= 1 && +t.slice(2, 4) <= 12) ymd(2000 + +t.slice(0, 2), +t.slice(2, 4), +t.slice(4));
    else ymd(+t.slice(0, 4), +t.slice(4), 0);
  } else if (/^1\d{4}$/.test(t)) ymd(+t.slice(0, 3) + 1911, +t.slice(3), 0);
  else if (/^\d{4}$/.test(t)) ymd(2000 + +t.slice(0, 2), +t.slice(2), 0);
  else return { ok: false, error: '看不懂，請輸入例如 2703、270315 或 2027.03.15' };
  if (y < 2000 || y > 2099) return { ok: false, error: '年份不對' };
  if (m < 1 || m > 12) return { ok: false, error: '月份不對' };
  const days = new Date(y, m, 0).getDate();
  if (d > days) return { ok: false, error: y + ' 年 ' + m + ' 月只有 ' + days + ' 天' };
  const p = function (n) { return (n < 10 ? '0' : '') + n; };
  return { ok: true, value: y + '.' + p(m) + (d ? '.' + p(d) : '') };
}

function parseGs1(raw) {
  const GS = String.fromCharCode(29);
  const t = String(raw == null ? '' : raw).replace(/^\](d2|C1|Q3|e0)/, '').replace(/[()]/g, '');
  if (!/^01\d{14}/.test(t)) return null;
  const out = { gtin: t.slice(2, 16), exp: '' };
  let i = 16;
  while (i < t.length) {
    if (t.charAt(i) === GS) { i++; continue; }
    const ai = t.slice(i, i + 2);
    if (/^(11|13|15|17)$/.test(ai)) {
      const v = t.slice(i + 2, i + 8);
      if (ai === '17' && /^\d{6}$/.test(v)) { const e = parseExp(v); if (e.ok) out.exp = e.value; }
      i += 8;
    } else if (/^(10|21)$/.test(ai)) {
      const end = t.indexOf(GS, i + 2);
      i = end === -1 ? t.length : end + 1;
    } else break;
  }
  if (out.gtin.charAt(0) === '0') out.gtin = out.gtin.slice(1);
  return out;
}

function gtinKey(raw) {
  const g = parseGs1(raw);
  const t = g ? g.gtin : String(raw == null ? '' : raw).normalize('NFKC').replace(/\s+/g, '');
  return /^\d{8,14}$/.test(t) ? ('00000000000000' + t).slice(-14) : t.toUpperCase();
}

function monthsLeft(exp, now) {
  const r = /^(\d{4})\.(\d{2})(?:\.(\d{2}))?$/.exec(exp || '');
  if (!r) return null;
  const y = +r[1], m = +r[2], d = r[3] ? +r[3] : new Date(y, m, 0).getDate();
  const t = now || new Date();
  return (y - t.getFullYear()) * 12 + (m - 1 - t.getMonth()) - (d < t.getDate() ? 1 : 0);
}

function monthsText(m) { return m === null ? '' : m < 0 ? '已過期' : m === 0 ? '不到 1 個月' : '剩 ' + m + ' 個月'; }

function fmtNum(n) { return String(Math.round(Number(n) * 10000) / 10000); }

/** 國際條碼最後一碼（檢查碼）對不對：掃描時擋掉讀錯的 */
function gtinValid(code) {
  const s = String(code);
  if (!/^(\d{8}|\d{12,14})$/.test(s)) return false;
  let sum = 0;
  for (let i = s.length - 2, w = 3; i >= 0; i--, w = 4 - w) sum += Number(s.charAt(i)) * w;
  return (10 - (sum % 10)) % 10 === Number(s.charAt(s.length - 1));
}

/** 在藥品清單裡搜尋：完全相同 > 開頭相同 > 包含 */
function searchItems(items, text, limit) {
  const k = norm(text);
  if (!k) return [];
  const scored = [];
  items.forEach(function (it, idx) {
    let best = 0;
    it.keys.concat(it.words).forEach(function (key) {
      if (key === k) best = Math.max(best, 3);
      else if (key.indexOf(k) === 0) best = Math.max(best, 2);
      else if (key.indexOf(k) !== -1) best = Math.max(best, 1);
    });
    if (best) scored.push({ it: it, score: best, idx: idx });
  });
  scored.sort(function (a, b) { return b.score - a.score || a.idx - b.idx; });
  return scored.slice(0, limit).map(function (x) { return x.it; });
}

/** 條碼、健保碼、代號或藥名 → 哪個藥：ok／multi／stale（條碼對應的藥不見了）／new（新條碼）／none */
function lookupItem(data, code) {
  let key = code, mapped = false;
  const hit = data.codes[norm(code)];
  if (hit !== undefined) { key = hit; mapped = true; }
  const k = norm(key);
  const cands = k ? data.items.filter(function (it) { return it.keys.indexOf(k) !== -1; }) : [];
  if (cands.length === 1) return { state: 'ok', item: cands[0] };
  if (cands.length > 1) return { state: 'multi', cands: cands };
  if (mapped) return { state: 'stale', key: key };
  if (isBarcodeLike(code)) return { state: 'new' };
  const found = searchItems(data.items, code, 30);
  if (found.length === 1) return { state: 'ok', fuzzy: true, item: found[0] };
  if (found.length > 1) return { state: 'multi', fuzzy: true, cands: found };
  return { state: 'none' };
}

/** 品名拆成「主要名稱」和「包裝單位」 */
function splitLabel(label) {
  const i = String(label).lastIndexOf(' · ');
  return i === -1 ? { name: String(label), unit: '' } : { name: label.slice(0, i), unit: label.slice(i + 3) };
}

/** 位置圖方塊上用的短名稱：立脂定 Atotin 20mg → 立脂定 20mg；高糖優美 Galvusmet 50/850 → 高糖優美 50/850；ACT 利克痛 → ACT 利克痛 */
const DOSE_UNIT = '(mg|g|mcg|ug|ml|iu|%|㎎|毫克|微克|公克|毫升)';
function shortName(label) { return shortWith_(label, doseOf_); }
/** 2026-12-30 以前的縮法：劑量沒寫 mg 這類單位就被漏掉。只用來認出當時自動取的名稱，好補上劑量 */
function oldShortName(label) { return shortWith_(label, function (t) { return t.filter(function (w) { return /^[\d.\/]+\s*(mg|g|mcg|ug|ml|iu|%|㎎)/i.test(w); })[0] || ''; }); }
/** 找劑量：先找有單位的（5/40mg、5/10毫克），再找「2 MG」這種分開寫的，最後是沒寫單位的 50/850、184/55/22 */
function doseOf_(t) {
  const unit = new RegExp('^[\\d.\\/]+' + DOSE_UNIT, 'i'), only = new RegExp('^' + DOSE_UNIT + '$', 'i');
  const a = t.filter(function (w) { return unit.test(w); })[0]; if (a) return a;
  for (let i = 0; i + 1 < t.length; i++) if (/^[\d.\/]+$/.test(t[i]) && only.test(t[i + 1])) return t[i] + t[i + 1];
  return t.filter(function (w) { return /^\d[\d.]*(\/\d[\d.]*)+$/.test(w); })[0] || '';
}
function shortWith_(label, dose) {
  const t = splitLabel(label).name.split(/\s+/).filter(Boolean);
  const cjk = function (w) { return /[\u3400-\u9fff]/.test(w); };
  const d = dose(t.slice(1));
  let main = t[0] || '';
  if (!cjk(main)) { const c = t.slice(1).filter(function (w) { return cjk(w) && w !== d; })[0]; if (c) main += ' ' + c; else return t.join(' ').slice(0, 24); }
  return (main + (d ? ' ' + d : '')).slice(0, 40);
}
