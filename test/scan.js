/* 鏡頭自動掃條碼。Android Chrome 用內建的辨識，iPhone 和其他瀏覽器用 ZXing */
'use strict';

function loadScript(src) {
  return new Promise(function (ok, bad) { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = function () { s.remove(); bad(new Error('辨識元件沒有載入，請確認網路')); }; document.head.appendChild(s); });
}
let zxingLoading = null;
function needZXing() {
  if (window.ZXing) return Promise.resolve();
  if (!zxingLoading) zxingLoading = loadScript('vendor/zxing.min.js').catch(function (e) { zxingLoading = null; throw e; });
  return zxingLoading;
}
let nativeDetector; // undefined＝還沒檢查、null＝不能用
async function getNative() {
  if (nativeDetector !== undefined) return nativeDetector;
  nativeDetector = null;
  try {
    const want = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'data_matrix', 'qr_code'];
    const has = await window.BarcodeDetector.getSupportedFormats();
    if (has.indexOf('ean_13') >= 0) nativeDetector = new window.BarcodeDetector({ formats: want.filter(function (f) { return has.indexOf(f) >= 0; }) });
  } catch (e) { nativeDetector = null; }
  return nativeDetector;
}

function zxRead(canvas, ctx, qr) {
  const Z = window.ZXing, w = canvas.width, h = canvas.height;
  const data = ctx.getImageData(0, 0, w, h).data, lum = new Uint8ClampedArray(w * h);
  for (let i = 0, j = 0; i < lum.length; i++, j += 4) lum[i] = (data[j] * 299 + data[j + 1] * 587 + data[j + 2] * 114) / 1000;
  const F = Z.BarcodeFormat, hints = new Map();
  hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, qr ? [F.QR_CODE] : [F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E, F.CODE_128].concat(zxRead.dm ? [F.DATA_MATRIX] : []));
  hints.set(Z.DecodeHintType.TRY_HARDER, true);
  const reader = new Z.MultiFormatReader(); reader.setHints(hints);
  const bins = [Z.HybridBinarizer, Z.GlobalHistogramBinarizer];
  for (let k = 0; k < bins.length; k++) {
    try { return reader.decode(new Z.BinaryBitmap(new bins[k](new Z.RGBLuminanceSource(lum, w, h)))).getText(); } catch (e) { /* 換下一種 */ }
  }
  return '';
}

/** 這串字是不是可以用的條碼：國際條碼檢查碼要對；二維條碼要讀得出商品碼 */
function goodCode(t, qr) {
  if (!t) return '';
  if (qr) return t;
  const s = String(t).trim();
  if (parseGs1(s)) return s;
  return gtinValid(s) ? s : '';
}

/**
 * 鏡頭卡片。o = { onfound(code), qr, tip, label }。
 * 掃到之後會暫停辨識（畫面還在），處理完呼叫 resume() 繼續掃下一個。
 */
function createScanner(o) {
  const video = h('video', { playsInline: true, muted: true, autoplay: true, 'aria-hidden': 'true' });
  const tip = h('div.tip', null, o.tip || '對準條碼就會自動辨識');
  const torch = h('button.cbtn.torch.hidden', { type: 'button', 'aria-label': '手電筒', onclick: function () { setTorch(!torchOn); } }, icon('torch'));
  const zoom = h('button.cbtn.zoom.hidden', { type: 'button', 'aria-label': '放大', onclick: function () { setZoom(zoomOn ? 1 : 2); } }, '1×');
  const el = h('div.cam', null, video, h('div.finder', null, h('b'), h('b'), h('b'), h('b')), tip,
    h('button.start', { type: 'button', onclick: function () { start(); } }, icon('barcode'), h('span', null, o.label || '掃條碼')),
    h('button.cbtn.close', { type: 'button', 'aria-label': '關閉鏡頭', onclick: function () { stop(); } }, icon('x')), torch, zoom);
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true });
  let stream = null, track = null, live = false, paused = false, run = 0, lastCode = '', lastAt = 0, seen = '', torchOn = false, zoomOn = false, frame = 0, idle = 0, same = false;

  async function start() {
    if (live) { resume(); return; }
    live = true; paused = false; act = idle = Date.now(); const me = ++run;
    el.classList.add('live'); tip.textContent = '打開鏡頭中…';
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw Object.assign(new Error('這個瀏覽器不能開鏡頭'), { name: 'NoCamera' });
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
      if (me !== run) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
      stream = s; track = s.getVideoTracks()[0]; video.srcObject = s;
      track.addEventListener('ended', function () { if (me === run) stop(); });
      await video.play().catch(function () { /* 部分手機會自己播 */ });
      const cap = track.getCapabilities ? track.getCapabilities() : {};
      if (cap.focusMode && cap.focusMode.indexOf('continuous') >= 0) track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(function () {});
      torch.classList.toggle('hidden', !cap.torch); zoom.classList.toggle('hidden', !(cap.zoom && cap.zoom.max >= 2));
      if (!(await getNative())) await needZXing();
      if (me !== run) return;
      el.classList.add('ready'); tip.textContent = o.tip || '對準條碼就會自動辨識'; idle = Date.now();
      if (o.onstart) o.onstart();
      loop(me);
    } catch (e) {
      if (me !== run) return;
      stop();
      const no = e.name === 'NotAllowedError' || e.name === 'SecurityError';
      toast(no ? '沒有相機權限：請在瀏覽器的網站設定允許相機，或改用「拍照辨識」' : e.name === 'NotFoundError' || e.name === 'NoCamera' ? '找不到鏡頭，可以改用「拍照辨識」或打字搜尋' : e.name === 'NotReadableError' ? '鏡頭被別的 App 佔用了，關掉再試一次' : '鏡頭打不開：' + e.message, { kind: 'bad' });
    }
  }
  function stop() {
    run++; live = false; paused = false; seen = '';
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    stream = null; track = null; torchOn = false; zoomOn = false; video.srcObject = null;
    torch.classList.remove('on'); zoom.textContent = '1×'; el.classList.remove('live', 'ready', 'hit');
    if (o.onstop) o.onstop();
  }
  function setTorch(v) { if (track) track.applyConstraints({ advanced: [{ torch: v }] }).then(function () { torchOn = v; torch.classList.toggle('on', v); }).catch(function () { toast('手電筒打不開', { kind: 'bad' }); }); }
  function setZoom(v) { if (track) track.applyConstraints({ advanced: [{ zoom: v }] }).then(function () { zoomOn = v > 1; zoom.textContent = v + '×'; zoom.classList.toggle('on', zoomOn); }).catch(function () {}); }

  async function loop(me) {
    while (live && me === run) {
      const t0 = performance.now();
      if (!paused && !document.hidden && video.readyState >= 2 && video.videoWidth) {
        let code = '';
        try { code = await read(); } catch (e) { code = ''; }
        if (me !== run) return;
        if (code && !paused) found(code);
        if (same && Date.now() - lastAt > 1800) { same = false; tip.textContent = o.tip || '對準條碼就會自動辨識'; }
        if (Date.now() - idle > 8000 && !paused) { tip.textContent = '掃不到嗎？靠近一點、避開反光，或直接打藥名搜尋'; idle = Date.now() + 1e9; }
        if (Date.now() - started() > 120000 && !paused) { stop(); return; } // 兩分鐘沒掃到東西就關鏡頭省電
      }
      const spent = performance.now() - t0;
      await new Promise(function (r) { setTimeout(r, Math.max(30, 110 - spent)); });
    }
  }
  let act = Date.now();
  function started() { return act; }
  async function read() {
    const det = await getNative();
    const vw = video.videoWidth, vh = video.videoHeight;
    if (det) {
      const list = await det.detect(video);
      for (let i = 0; i < list.length; i++) { const c = goodCode(list[i].rawValue, o.qr); if (c && (!o.qr || list[i].format === 'qr_code')) return c; }
      return '';
    }
    // ZXing：先看畫面中間（跟框框一樣的範圍），每幾次換成整個畫面、或轉 90 度
    frame++;
    const mode = frame % 4, whole = mode === 3 || o.qr, rot = mode === 2;
    const box = el.getBoundingClientRect(), scale = Math.max(box.width / vw, box.height / vh) || 1;
    let sw = Math.min(vw, (whole ? box.width : box.width * .86) / scale), sh = Math.min(vh, (whole ? box.height : box.height * .6) / scale);
    if (rot) { sw = Math.min(vw, box.width * .6 / scale); sh = Math.min(vh, box.height / scale); }
    const k = Math.min(1, 960 / Math.max(sw, sh)), dw = Math.round(sw * k), dh = Math.round(sh * k);
    canvas.width = rot ? dh : dw; canvas.height = rot ? dw : dh;
    if (rot) { ctx.setTransform(0, 1, -1, 0, dh, 0); }
    ctx.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, dw, dh);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const c = goodCode(zxRead(canvas, ctx, o.qr), o.qr);
    if (!c) return '';
    if (o.qr || c === seen) { seen = ''; return c; } // 一維條碼要連續讀到兩次一樣的才算，避免讀錯
    seen = c; return '';
  }
  function found(code) {
    const now = Date.now();
    if (code === lastCode && now - lastAt < 1800) { lastAt = now; act = now; idle = now; same = true; tip.textContent = '這盒剛剛掃過了，換下一盒'; return; } // 剛處理完同一盒還在畫面裡
    lastCode = code; lastAt = now; act = now; idle = now; paused = true;
    el.classList.add('hit'); beep(); buzz(35);
    setTimeout(function () { el.classList.remove('hit'); }, 420);
    o.onfound(code);
  }
  function resume() { if (!live) return; paused = false; lastAt = Date.now(); act = Date.now(); idle = Date.now(); seen = ''; tip.textContent = o.tip || '對準條碼就會自動辨識'; if (video.paused) video.play().catch(function () {}); }
  document.addEventListener('visibilitychange', function () { if (document.hidden && live) stop(); }); // 切到別的 App 就關鏡頭
  return { el: el, start: start, stop: stop, resume: resume, pause: function () { paused = true; }, isLive: function () { return live; } };
}

let audio = null;
function beep() {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
    const t = audio.currentTime, g = audio.createGain(), osc = audio.createOscillator();
    osc.frequency.value = 1560; g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.12, t + .008); g.gain.exponentialRampToValueAtTime(.0001, t + .11);
    osc.connect(g); g.connect(audio.destination); osc.start(t); osc.stop(t + .12);
  } catch (e) { /* 沒聲音也沒關係 */ }
}

/** 從照片找條碼（鏡頭不能用時的備案） */
async function decodePhoto(file, qr) {
  const img = await (window.createImageBitmap ? createImageBitmap(file, { imageOrientation: 'from-image' }).catch(function () { return imgTag(file); }) : imgTag(file));
  const det = await getNative();
  if (det) { try { const r = await det.detect(img); for (let i = 0; i < r.length; i++) { const c = goodCode(r[i].rawValue, qr); if (c) return c; } } catch (e) { /* 換 ZXing */ } }
  await needZXing();
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true });
  const sizes = [1280, 1920, 800];
  for (let i = 0; i < sizes.length; i++) for (let rot = 0; rot < 2; rot++) {
    const s = Math.min(1, sizes[i] / Math.max(img.width, img.height)), w = Math.round(img.width * s), hh = Math.round(img.height * s);
    canvas.width = rot ? hh : w; canvas.height = rot ? w : hh;
    if (rot) ctx.setTransform(0, 1, -1, 0, hh, 0); else ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(img, 0, 0, w, hh); ctx.setTransform(1, 0, 0, 1, 0, 0);
    const c = goodCode(zxRead(canvas, ctx, qr), qr);
    if (c) return c;
  }
  return '';
}
function imgTag(file) { return new Promise(function (ok, bad) { const u = URL.createObjectURL(file), i = new Image(); i.onload = function () { ok(i); }; i.onerror = function () { bad(new Error('讀不到這張照片')); }; i.src = u; }); }
/** 開相機拍一張 → 條碼（沒拍、找不到回傳空字串） */
function photoCode(qr) {
  return new Promise(function (done) {
    const inp = h('input', { type: 'file', accept: 'image/*', capture: 'environment', style: 'display:none' });
    inp.addEventListener('change', async function () {
      const f = inp.files && inp.files[0]; inp.remove();
      if (!f) { done(''); return; }
      const close = toast('辨識中…', { ms: 20000 });
      try { const c = await decodePhoto(f, qr); close(); if (!c) toast('照片裡找不到條碼：橫放、靠近一點、避開反光再拍一次', { kind: 'bad' }); done(c); }
      catch (e) { close(); toast(e.message, { kind: 'bad' }); done(''); }
    });
    inp.addEventListener('cancel', function () { inp.remove(); done(''); });
    document.body.appendChild(inp); inp.click();
  });
}
