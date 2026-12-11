'use strict';
const $ = (id) => document.getElementById(id);
const cv = $('cv'), ctx = cv.getContext('2d');
const layer = document.createElement('canvas'), lctx = layer.getContext('2d');
const t0 = performance.now();
const SUFFIX = ' Keep everything else perfectly still. Static camera, no zoom, no pan, no new objects, seamless loop.';
const DEFAULT_PROMPT = 'The candle flame flickers gently and realistically, with soft natural movement and subtle changes in its glow.';

let img = null, imgData = null, regions = [], active = null, nextId = 1;
let tool = 'rect', op = 'replace';
let drag = null, tmpPts = [], cur = null;
let recording = false, recStart = 0, audioPath = null, aiBusy = false, aiRegionId = null, lastMsg = '', aiNote = '';

const A = () => regions.find((r) => r.id === active) || null;
function setStatus(t, kind, actions, detail) {
  lastMsg = t; $('status').textContent = t + (detail ? ' — ' + detail : '');
  const k = kind || (aiBusy ? 'busy' : /^(Gagal|✗)/.test(t) ? 'err' : /^(Selesai|✓)/.test(t) ? 'ok' : '');
  const bn = $('banner'); bn.className = 'banner' + (k ? ' ' + k : ''); bn.textContent = '';
  const m = document.createElement('span'); m.className = 'bmsg'; m.textContent = t;
  if (detail) { const d = document.createElement('small'); m.appendChild(document.createElement('br')); d.textContent = detail; m.appendChild(d); }
  bn.appendChild(m);
  (actions || []).forEach((x) => { const btn = document.createElement('button'); btn.textContent = x.label; btn.onclick = x.fn; bn.appendChild(btn); });
}
const loopSec = () => Math.max(2, Math.min(60, +$('loopSec').value || 8));
function rng(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------- gambar ---------- */
$('fImg').onchange = (e) => {
  const f = e.target.files[0]; if (!f) return;
  const i = new Image();
  i.onload = () => {
    img = i; imgData = null; regions = []; active = null; nextId = 1;
    cv.width = i.naturalWidth; cv.height = i.naturalHeight;
    $('bRec').disabled = false; updateList(); syncUI();
    setStatus('Pilih alat seleksi, lalu tandai objek yang mau digerakkan.');
  };
  i.src = URL.createObjectURL(f);
};

/* ---------- region ---------- */
function newRegion() {
  const sc = document.createElement('canvas'); sc.width = cv.width; sc.height = cv.height;
  const r = {
    id: nextId, name: 'Area ' + nextId, sel: sc, bbox: null, box: null, ver: 0,
    prompt: DEFAULT_PROMPT, vid: null, mode: 'none', cnt: 180, spd: 3, fth: 4,
    parts: [], pKey: '', mask: null, maskKey: '', tint: null, outline: null
  };
  nextId++; regions.push(r); active = r.id; return r;
}
function computeBBox(r) {
  const w = r.sel.width, h = r.sel.height;
  const d = r.sel.getContext('2d').getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (d[row + x * 4 + 3] > 127) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
  }
  r.bbox = x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
function ensureRegion() {
  let r = A();
  if (!r) { if (op === 'subtract') return null; r = newRegion(); }
  return r;
}
function applySel(r, paint) {
  const c = r.sel.getContext('2d');
  if (op === 'replace') c.clearRect(0, 0, r.sel.width, r.sel.height);
  c.save(); c.fillStyle = '#fff';
  c.globalCompositeOperation = op === 'subtract' ? 'destination-out' : 'source-over';
  paint(c); c.restore();
  r.ver++; r.tint = null; r.outline = null; r.mask = null; r.maskKey = ''; r.parts = []; r.pKey = '';
  computeBBox(r);
  if (!r.bbox) {
    regions = regions.filter((x) => x !== r); active = null;
    updateList(); syncUI(); setStatus('Seleksi kosong, area dihapus.'); return;
  }
  const b = r.bbox, x = r.box;
  if (x && !(b.x >= x.x && b.y >= x.y && b.x + b.w <= x.x + x.w && b.y + b.h <= x.y + x.h)) {
    r.box = null; if (r.vid) { r.vid.pause(); r.vid = null; setStatus('Seleksi keluar dari area klip, klip dilepas. Jalankan AI lagi.'); }
  }
  updateList(); syncUI();
}
function commitPoly(pts) {
  if (pts.length < 3) return;
  const r = ensureRegion(); if (!r) return;
  applySel(r, (c) => { c.beginPath(); pts.forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y))); c.closePath(); c.fill(); });
}
function commitRect(a, b) {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.abs(a.x - b.x), h = Math.abs(a.y - b.y);
  if (w < 4 || h < 4) return;
  const r = ensureRegion(); if (!r) return;
  applySel(r, (c) => c.fillRect(x, y, w, h));
}
function wand(px, py) {
  const r = ensureRegion(); if (!r) return;
  if (!imgData) {
    const t = document.createElement('canvas'); t.width = img.naturalWidth; t.height = img.naturalHeight;
    const c = t.getContext('2d'); c.drawImage(img, 0, 0); imgData = c.getImageData(0, 0, t.width, t.height);
  }
  const { data, width: w, height: h } = imgData;
  const tol = +$('tol').value, t2 = tol * tol;
  const s = py * w + px, r0 = data[s * 4], g0 = data[s * 4 + 1], b0 = data[s * 4 + 2];
  const vis = new Uint8Array(w * h), out = new ImageData(w, h), od = out.data;
  const stack = [s]; vis[s] = 1;
  const test = (n) => {
    if (vis[n]) return; vis[n] = 1;
    const i = n * 4, dr = data[i] - r0, dg = data[i + 1] - g0, db = data[i + 2] - b0;
    if (dr * dr + dg * dg + db * db <= t2) stack.push(n);
  };
  while (stack.length) {
    const p = stack.pop(), x = p % w, y = (p / w) | 0, i = p * 4;
    od[i] = od[i + 1] = od[i + 2] = od[i + 3] = 255;
    if (x > 0) test(p - 1); if (x < w - 1) test(p + 1); if (y > 0) test(p - w); if (y < h - 1) test(p + w);
  }
  const t = document.createElement('canvas'); t.width = w; t.height = h; t.getContext('2d').putImageData(out, 0, 0);
  applySel(r, (c) => c.drawImage(t, 0, 0));
}

/* ---------- alat & pointer ---------- */
const HINTS = {
  rect: 'Drag untuk membuat kotak.',
  lasso: 'Tahan dan gambar mengelilingi objek, lepas untuk menutup.',
  poly: 'Klik titik demi titik. Klik titik awal, double-click, atau Enter untuk menutup. Esc membatalkan.',
  wand: 'Klik benda atau warna yang mau dipilih (api, langit, salju). Naikkan toleransi untuk area lebih luas.'
};
function mark(sel, el) { document.querySelectorAll(sel).forEach((b) => b.classList.toggle('on', b === el)); }
document.querySelectorAll('[data-tool]').forEach((b) => {
  b.onclick = () => { tool = b.dataset.tool; tmpPts = []; drag = null; mark('[data-tool]', b); $('toolHint').textContent = HINTS[tool]; };
});
document.querySelectorAll('[data-op]').forEach((b) => { b.onclick = () => { op = b.dataset.op; mark('[data-op]', b); }; });
$('toolHint').textContent = HINTS.rect;

function pos(e) {
  const r = cv.getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(cv.width - 1, (e.clientX - r.left) * cv.width / r.width)),
    y: Math.max(0, Math.min(cv.height - 1, (e.clientY - r.top) * cv.height / r.height))
  };
}
const closeR = () => 12 * cv.width / cv.getBoundingClientRect().width;
function finishPoly() { const p = tmpPts; tmpPts = []; commitPoly(p); }
cv.onpointerdown = (e) => {
  if (!img) return;
  const p = pos(e);
  if (tool === 'wand') { wand(Math.floor(p.x), Math.floor(p.y)); return; }
  if (tool === 'poly') {
    if (tmpPts.length >= 3 && Math.hypot(p.x - tmpPts[0].x, p.y - tmpPts[0].y) < closeR()) { finishPoly(); return; }
    tmpPts.push(p); return;
  }
  cv.setPointerCapture(e.pointerId);
  drag = true; tmpPts = tool === 'lasso' ? [p] : [p, p];
};
cv.onpointermove = (e) => {
  const p = pos(e); cur = p;
  if (!drag) return;
  if (tool === 'lasso') tmpPts.push(p); else tmpPts[1] = p;
};
cv.onpointerup = () => {
  if (!drag) return;
  drag = null;
  if (tool === 'lasso') commitPoly(tmpPts); else commitRect(tmpPts[0], tmpPts[1]);
  tmpPts = [];
};
cv.ondblclick = () => { if (tool === 'poly' && tmpPts.length >= 4) { tmpPts.pop(); finishPoly(); } };
window.addEventListener('keydown', (e) => {
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
  if (e.key === 'Enter' && tool === 'poly' && tmpPts.length >= 3) finishPoly();
  else if (e.key === 'Escape') { tmpPts = []; drag = null; }
  else if (e.key === 'Delete') $('bDel').click();
});

/* ---------- daftar area & kontrol ---------- */
function updateList() {
  $('regList').innerHTML = regions.map((r) =>
    '<div class="reg' + (r.id === active ? ' on' : '') + '" data-id="' + r.id + '"><span>' + r.name + '</span><span class="tag">' +
    (r.vid ? 'klip' : r.mode !== 'none' ? 'efek' : '') + '</span></div>').join('') ||
    '<p class="hint">Belum ada area. Pilih objek di gambar.</p>';
}
$('regList').onclick = (e) => {
  const d = e.target.closest('.reg'); if (!d) return;
  active = +d.dataset.id; updateList(); syncUI();
};
$('bNew').onclick = () => { active = null; updateList(); syncUI(); setStatus('Pilih objek berikutnya di gambar.'); };
$('bDel').onclick = () => {
  const r = A(); if (!r) return;
  if (r.vid) r.vid.pause();
  regions = regions.filter((x) => x !== r); active = null; updateList(); syncUI();
};
function syncUI() {
  const r = A();
  $('prompt').value = r ? r.prompt : '';
  $('mode').value = r ? r.mode : 'none';
  $('cnt').value = r ? r.cnt : 180; $('spd').value = r ? r.spd : 3; $('fth').value = r ? r.fth : 4;
  $('bAI').disabled = !r || aiBusy; $('bCrop').disabled = !r; $('bClr').disabled = !(r && r.vid);
}
$('prompt').oninput = () => { const r = A(); if (r) r.prompt = $('prompt').value; };
$('mode').onchange = () => { const r = A(); if (r) { r.mode = $('mode').value; r.pKey = ''; updateList(); } };
$('cnt').oninput = () => { const r = A(); if (r) { r.cnt = +$('cnt').value; r.pKey = ''; } };
$('spd').oninput = () => { const r = A(); if (r) { r.spd = +$('spd').value; r.pKey = ''; } };
$('fth').oninput = () => { const r = A(); if (r) { r.fth = +$('fth').value; r.maskKey = ''; } };

/* ---------- klip ---------- */
function setVideo(r, url, msg, kind, actions) {
  const v = document.createElement('video');
  v.src = url; v.loop = true; v.muted = true; v.playsInline = true;
  v.onloadeddata = () => { if (r.vid) r.vid.pause(); r.vid = v; v.play(); updateList(); syncUI(); setStatus(msg, kind, actions); };
}
$('fVid').onchange = (e) => {
  const f = e.target.files[0], r = A();
  if (!f) return;
  if (!r) { setStatus('Pilih atau buat area dulu.'); return; }
  setVideo(r, URL.createObjectURL(f), 'Klip terpasang di ' + r.name + '.');
};
$('bClr').onclick = () => { const r = A(); if (r && r.vid) { r.vid.pause(); r.vid = null; r.box = null; updateList(); syncUI(); } };

/* ---------- render area ---------- */
function drawParts(r, b, p) {
  if (r.pKey !== r.mode + r.cnt + r.spd + b.w + 'x' + b.h) {
    r.pKey = r.mode + r.cnt + r.spd + b.w + 'x' + b.h;
    const g = rng(12345); r.parts = [];
    for (let i = 0; i < r.cnt; i++) r.parts.push({ x: g() * b.w, y: g() * b.h, r: g() * 2.2 + 0.8, k: 1 + Math.floor(g() * r.spd), m: 1 + Math.floor(g() * 2), d: g() * 6.283 });
  }
  const S = Math.max(0.6, cv.width / 1280);
  for (const q of r.parts) {
    if (r.mode === 'snow') {
      const H = b.h + 8, y = ((q.y + p * q.k * H) % H) - 4, x = q.x + Math.sin(6.283 * q.m * p + q.d) * 10 * S;
      lctx.fillStyle = 'rgba(255,255,255,' + (0.5 + q.r / 6) + ')';
      lctx.beginPath(); lctx.arc(x, y, q.r * S, 0, 6.283); lctx.fill();
    } else if (r.mode === 'rain') {
      const H = b.h + 20, y = ((q.y + p * (q.k + 2) * H) % H) - 10;
      lctx.strokeStyle = 'rgba(200,220,255,0.45)'; lctx.lineWidth = q.r * 0.6 * S;
      lctx.beginPath(); lctx.moveTo(q.x, y); lctx.lineTo(q.x - 3 * S, y - q.r * 8 * S); lctx.stroke();
    } else {
      const H = b.h + 8, y = b.h + 4 - ((q.y + p * H) % H), x = q.x + Math.sin(6.283 * q.m * p + q.d) * 6 * S;
      const a = 0.3 + 0.7 * Math.abs(Math.sin(Math.PI * q.m * 2 * p + q.d));
      lctx.fillStyle = 'rgba(255,220,150,' + a + ')';
      lctx.beginPath(); lctx.arc(x, y, q.r * S, 0, 6.283); lctx.fill();
    }
  }
}
function drawFx(r, b, p) {
  lctx.drawImage(img, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h);
  if (r.mode === 'shine') {
    const q = (p * Math.max(1, Math.round(r.spd / 3))) % 1;
    const bw = b.w * 0.35, k = -0.35, xs = -bw, xe = b.w - k * b.h;
    const x = xs + q * (xe - xs);
    lctx.save(); lctx.globalCompositeOperation = 'lighter'; lctx.transform(1, 0, k, 1, 0, 0);
    const g = lctx.createLinearGradient(x, 0, x + bw, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,0.8)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    lctx.fillStyle = g; lctx.fillRect(x, 0, bw, b.h); lctx.restore();
  } else {
    lctx.save(); lctx.globalCompositeOperation = 'lighter';
    lctx.fillStyle = 'rgba(255,255,255,' + (0.3 * (0.5 - 0.5 * Math.cos(6.283 * p))) + ')';
    lctx.fillRect(0, 0, b.w, b.h); lctx.restore();
  }
}
function getMask(r, b) {
  const key = r.ver + '|' + b.x + ',' + b.y + ',' + b.w + ',' + b.h + '|' + r.fth;
  if (r.mask && r.maskKey === key) return r.mask;
  const m = document.createElement('canvas'); m.width = b.w; m.height = b.h;
  const c = m.getContext('2d'); c.filter = 'blur(' + r.fth + 'px)';
  c.drawImage(r.sel, -b.x, -b.y);
  r.mask = m; r.maskKey = key; return m;
}
function drawRegion(r, now) {
  const hasVid = r.vid && r.vid.readyState > 1, fx = r.mode !== 'none';
  if (!r.bbox || (!hasVid && !fx)) return;
  const b = r.box || r.bbox;
  layer.width = b.w; layer.height = b.h;
  if (hasVid) {
    const s = Math.max(b.w / r.vid.videoWidth, b.h / r.vid.videoHeight);
    const dw = r.vid.videoWidth * s, dh = r.vid.videoHeight * s;
    lctx.drawImage(r.vid, (b.w - dw) / 2, (b.h - dh) / 2, dw, dh);
  }
  if (fx) {
    const T = loopSec(), el = recording ? (now - recStart) / 1000 : (now - t0) / 1000;
    if (r.mode === 'shine' || r.mode === 'pulse') drawFx(r, b, (el / T) % 1);
    else drawParts(r, b, (el / T) % 1);
  }
  lctx.globalCompositeOperation = 'destination-in';
  lctx.drawImage(getMask(r, b), 0, 0);
  lctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(layer, b.x, b.y);
}
function getTint(r) {
  if (r.tint) return r.tint;
  const t = document.createElement('canvas'); t.width = r.sel.width; t.height = r.sel.height;
  const c = t.getContext('2d'); c.drawImage(r.sel, 0, 0);
  c.globalCompositeOperation = 'source-in'; c.fillStyle = '#f5a623'; c.fillRect(0, 0, t.width, t.height);
  r.tint = t; return t;
}
function getOutline(r) {
  if (r.outline) return r.outline;
  const w = r.sel.width, h = r.sel.height, d = Math.max(2, Math.round(w / 700));
  const e = document.createElement('canvas'); e.width = w; e.height = h;
  const c = e.getContext('2d'); c.drawImage(r.sel, 0, 0); c.globalCompositeOperation = 'destination-in';
  for (const [dx, dy] of [[d, 0], [-d, 0], [0, d], [0, -d]]) c.drawImage(r.sel, dx, dy);
  const o = document.createElement('canvas'); o.width = w; o.height = h;
  const oc = o.getContext('2d'); oc.drawImage(r.sel, 0, 0);
  oc.globalCompositeOperation = 'destination-out'; oc.drawImage(e, 0, 0);
  oc.globalCompositeOperation = 'source-in'; oc.fillStyle = '#f5a623'; oc.fillRect(0, 0, w, h);
  r.outline = o; return o;
}
function drawOverlay(now) {
  const hide = $('hideSel').checked, lw = Math.max(2, cv.width / 600);
  ctx.save();
  for (const r of regions) {
    if (!r.bbox) continue;
    const on = r.id === active, busy = aiBusy && r.id === aiRegionId;
    if ((hide || (!on && !$('box').checked)) && !busy) continue;
    ctx.globalAlpha = busy ? 0.25 + 0.2 * Math.sin(now / 250) : on ? 0.32 : 0.14;
    ctx.drawImage(getTint(r), 0, 0);
    ctx.globalAlpha = on || busy ? 1 : 0.55;
    ctx.drawImage(getOutline(r), 0, 0);
    if (busy) {
      const fs = Math.max(16, Math.round(cv.width / 64));
      ctx.globalAlpha = 1; ctx.font = '600 ' + fs + 'px "Segoe UI",system-ui,sans-serif';
      const text = '⏳ ' + lastMsg, tw = ctx.measureText(text).width;
      const cx = Math.min(cv.width - tw / 2 - 14, Math.max(tw / 2 + 14, r.bbox.x + r.bbox.w / 2));
      const cy = r.bbox.y > fs * 3 ? r.bbox.y - fs : r.bbox.y + r.bbox.h + fs * 1.6;
      ctx.fillStyle = 'rgba(0,0,0,0.78)'; ctx.fillRect(cx - tw / 2 - 10, cy - fs, tw + 20, fs * 1.8);
      ctx.fillStyle = '#f5a623'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(text, cx, cy - fs + fs * 0.9);
    }
  }
  ctx.globalAlpha = 1; ctx.lineWidth = lw; ctx.setLineDash([8, 6]); ctx.strokeStyle = '#ffffff';
  if (tmpPts.length) {
    ctx.beginPath();
    if (tool === 'rect') { const a = tmpPts[0], b = tmpPts[1]; ctx.rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(a.x - b.x), Math.abs(a.y - b.y)); }
    else { tmpPts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); if (tool === 'poly' && cur) ctx.lineTo(cur.x, cur.y); }
    ctx.stroke();
  }
  ctx.restore();
}
function frame(now) {
  if (img) {
    ctx.drawImage(img, 0, 0);
    for (const r of regions) drawRegion(r, now);
    if (!recording) drawOverlay(now);
  } else {
    ctx.fillStyle = '#111'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = '#888'; ctx.font = '20px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('Pilih gambar untuk mulai', cv.width / 2, cv.height / 2);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

/* ---------- AI (Gemini / Grok) ---------- */
const MODELS = {
  gemini: [['gemini-omni-1.2-flash', 'Gemini Omni 1.2 Flash']],
  xai: [['grok-imagine-video-1.5', 'Grok Imagine Video 1.5'], ['grok-imagine-video-1.5-lite', 'Grok Imagine 1.5 Lite (lebih murah)']]
};
const RES = { gemini: ['720p', '1080p'], xai: ['480p', '720p', '1080p'] };
const ASPECTS = {
  gemini: [{ k: '16:9', v: 16 / 9 }, { k: '9:16', v: 9 / 16 }],
  xai: [{ k: '16:9', v: 16 / 9 }, { k: '9:16', v: 9 / 16 }, { k: '1:1', v: 1 }, { k: '4:3', v: 4 / 3 }, { k: '3:4', v: 3 / 4 }]
};
const EXAMPLES = {
  text: 'The letters glow with a soft pulsing neon light and a bright shine sweeps across them, keeping the exact same shapes and colors.',
  candle: 'The candle flame flickers gently and realistically, with soft natural movement and subtle changes in its glow.',
  fire: 'The flames dance naturally and realistically, with embers and a softly changing warm glow.',
  snow: 'Snow falls gently and continuously, drifting slowly in the wind.',
  rain: 'Rain falls steadily with fine streaks and small ripples.',
  smoke: 'Wisps of smoke rise and drift slowly and naturally.',
  cloud: 'The clouds drift slowly across the sky.',
  water: 'The water ripples gently with soft moving reflections.'
};
function fillProvider() {
  const p = $('aiProv').value;
  $('aiModel').innerHTML = MODELS[p].map((m) => '<option value="' + m[0] + '">' + m[1] + '</option>').join('');
  $('aiRes').innerHTML = RES[p].map((x) => '<option' + (x === '720p' ? ' selected' : '') + '>' + x + '</option>').join('');
  refreshKeys();
}
async function refreshKeys() {
  const k = await window.api.keysStatus(), p = $('aiProv').value;
  $('keyHint').textContent = k[p] ? 'API key tersimpan: ' + k[p] : 'Belum ada API key. Klik "Atur API key".';
  $('hGemini').textContent = k.gemini ? 'Tersimpan: ' + k.gemini : 'Belum ada key.';
  $('hXai').textContent = k.xai ? 'Tersimpan: ' + k.xai : 'Belum ada key.';
}
const dlg = $('dlg');
const openSettings = () => { refreshKeys(); $('uMsg').textContent = ''; dlg.showModal(); };
$('bSet').onclick = openSettings; $('bSet2').onclick = openSettings;
$('dClose').onclick = () => dlg.close();
for (const [prov, id] of [['gemini', 'Gemini'], ['xai', 'Xai']]) {
  $('s' + id).onclick = async () => {
    const v = $('k' + id).value.trim(); if (!v) return;
    const r = await window.api.keysSet({ provider: prov, key: v });
    $('k' + id).value = ''; await refreshKeys(); if (r.error) $('h' + id).textContent = r.error;
  };
  $('t' + id).onclick = async () => {
    $('h' + id).textContent = 'Menguji koneksi…';
    const r = await window.api.keysTest(prov);
    $('h' + id).textContent = r.ok ? '✓ Key valid, koneksi berhasil.' : '✗ ' + r.error;
  };
  $('d' + id).onclick = async () => { await window.api.keysDelete(prov); refreshKeys(); };
}
$('bUninst').onclick = async () => {
  const r = await window.api.uninstall();
  if (r && r.error) $('uMsg').textContent = r.error;
};
$('aiProv').onchange = fillProvider;
$('pEx').onchange = () => { const t = EXAMPLES[$('pEx').value], r = A(); if (t && r) { r.prompt = t; $('prompt').value = t; } };
window.api.onAiStatus((t) => setStatus(t, undefined, undefined, aiNote ? 'Prompt terkirim: «' + aiNote + '»' : ''));
$('bAIx').onclick = () => window.api.aiCancel();

function explainError(raw, prov) {
  const useFx = () => {
    const r = A(); if (!r) return;
    r.mode = 'shine'; r.pKey = ''; $('mode').value = 'shine'; updateList();
    setStatus('Selesai: efek "Kilau menyapu" (gratis) dipasang dan langsung terlihat di area.', 'ok');
  };
  const other = prov === 'gemini' ? 'xai' : 'gemini';
  const swap = () => { $('aiProv').value = other; fillProvider(); openSettings(); };
  const acts = [{ label: 'Pakai efek bawaan (gratis)', fn: useFx }, { label: 'Pindah ke ' + (other === 'xai' ? 'Grok' : 'Gemini'), fn: swap }];
  const name = prov === 'gemini' ? 'Gemini Omni' : 'Grok Imagine';
  if (/429/.test(raw) && /free tier|limit: 0/i.test(raw))
    return { msg: 'Akun API Gemini kamu masih Free Tier, dan model video ' + name + ' tidak tersedia di tier gratis (limit 0). Aktifkan billing/upgrade di aistudio.google.com, atau pakai Grok, atau efek bawaan yang gratis.', actions: acts, raw: true };
  if (/429/.test(raw))
    return { msg: 'Batas permintaan atau kuota API tercapai. Tunggu beberapa menit lalu coba lagi, atau cek kuota dan saldo akun.', actions: acts, raw: true };
  if (/HTTP (401|403)|API key|permission/i.test(raw))
    return { msg: 'API key ditolak atau tidak punya akses ke model video ini. Cek key di Pengaturan (ada tombol Tes koneksi).', actions: [{ label: 'Buka Pengaturan', fn: openSettings }, ...acts.slice(0, 1)], raw: true };
  if (/HTTP 404/.test(raw))
    return { msg: 'Model tidak ditemukan untuk akun ini. Coba model lain atau layanan lain.', actions: acts, raw: true };
  if (/HTTP 400/.test(raw) && /safety|blocked|policy|moderasi/i.test(raw))
    return { msg: 'Permintaan diblokir oleh filter keamanan. Ubah area seleksi atau prompt-nya.', actions: [], raw: true };
  return { msg: raw, actions: [], raw: false };
}

// Kotak kiriman: sekitar objek + konteks, dengan rasio yang didukung layanan.
function buildSend(r, list, ctxF) {
  const b = r.bbox, cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  let w = Math.max(64, b.w * ctxF), h = Math.max(64, b.h * ctxF);
  const target = w / h;
  let best = list[0];
  for (const a of list) if (Math.abs(Math.log(a.v / target)) < Math.abs(Math.log(best.v / target))) best = a;
  if (w / h < best.v) w = h * best.v; else h = w / best.v;
  const iw = cv.width, ih = cv.height;
  let x = cx - w / 2, y = cy - h / 2;
  if (w <= iw) x = Math.max(0, Math.min(iw - w, x));
  if (h <= ih) y = Math.max(0, Math.min(ih - h, y));
  return { box: { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) }, aspect: best };
}
function renderSend(box) {
  const long = Math.max(box.w, box.h);
  const s = long < 720 ? 720 / long : long > 1920 ? 1920 / long : 1;
  const c = document.createElement('canvas'); c.width = Math.round(box.w * s); c.height = Math.round(box.h * s);
  const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
  const a = document.createElement('canvas'); a.width = a.height = 1;
  a.getContext('2d').drawImage(img, 0, 0, 1, 1);
  const px = a.getContext('2d').getImageData(0, 0, 1, 1).data;
  g.fillStyle = 'rgb(' + px[0] + ',' + px[1] + ',' + px[2] + ')'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, box.x, box.y, box.w, box.h, 0, 0, c.width, c.height);
  return c;
}
$('bCrop').onclick = async () => {
  const r = A(); if (!r) return;
  const { box } = buildSend(r, ASPECTS[$('aiProv').value], +$('ctx').value);
  const blob = await new Promise((res) => renderSend(box).toBlob(res, 'image/png'));
  const out = await window.api.saveFile({ name: r.name.replace(/\s+/g, '-') + '.png', ext: 'png', bytes: await blob.arrayBuffer() });
  if (out.ok) setStatus('Gambar disimpan: ' + out.path);
};
$('bAI').onclick = async () => {
  const r = A(); if (!r) return;
  const prov = $('aiProv').value;
  const ks = await window.api.keysStatus();
  if (!ks[prov]) { setStatus('Masukkan API key dulu.'); openSettings(); return; }
  const { box, aspect } = buildSend(r, ASPECTS[prov], +$('ctx').value);
  const blob = await new Promise((res) => renderSend(box).toBlob(res, 'image/png'));
  const prompt = r.prompt.trim() + ($('aiAuto').checked ? SUFFIX : '');
  const dur = Math.max(3, Math.min(15, Math.round(+$('aiDur').value || 6)));
  aiNote = r.prompt.trim().slice(0, 140);
  aiBusy = true; aiRegionId = r.id; $('bAI').disabled = true; $('bAIx').disabled = false; setStatus('Prompt sudah dikirim ke ' + (prov === 'gemini' ? 'Gemini' : 'Grok') + '. Menunggu video jadi…', 'busy', null, 'Prompt terkirim: «' + aiNote + '»');
  const res = await window.api.aiGenerate({
    provider: prov, model: $('aiModel').value, prompt, image: await blob.arrayBuffer(),
    aspect: aspect.k, resolution: $('aiRes').value, duration: dur,
    loop: $('aiLoop').checked, xfade: +$('aiX').value || 1
  });
  aiBusy = false; aiRegionId = null; aiNote = ''; $('bAIx').disabled = true; syncUI();
  if (res.error) { const f = explainError(res.error, prov); setStatus('Gagal: ' + f.msg, 'err', f.actions, f.raw ? 'Detail: ' + res.error : ''); return; }
  if (!regions.includes(r)) return;
  r.box = box;
  $('hideSel').checked = true;
  setVideo(r, URL.createObjectURL(new Blob([res.bytes], { type: 'video/mp4' })),
    'Selesai! Hasil AI langsung tampil bergerak di dalam bentuk seleksi (garis seleksi disembunyikan). Tersimpan di ' + res.path, 'ok',
    [{ label: 'Tampilkan garis seleksi', fn: () => { $('hideSel').checked = false; setStatus('Garis seleksi ditampilkan.'); } }]);
};

/* ---------- ekspor ---------- */
$('bAudio').onclick = async () => {
  const p = await window.api.pickAudio();
  if (p) { audioPath = p; $('audioName').textContent = p.split(/[\\/]/).pop(); }
};
window.api.onProgress((p) => { $('prog').style.width = Math.round(p * 100) + '%'; });
$('bRec').onclick = async () => {
  if (!img || recording) return;
  const T = loopSec(), fps = +$('fps').value, totalMin = +$('totalMin').value || 0;
  if (audioPath && totalMin <= 0) { setStatus('Isi "Durasi total (menit)" bila memakai audio.'); return; }
  if (!window.MediaRecorder) { setStatus('MediaRecorder tidak tersedia.'); return; }
  $('bRec').disabled = true; $('prog').style.width = '0';
  const mt = ['video/webm;codecs=vp9', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
  const rec = new MediaRecorder(cv.captureStream(fps), { mimeType: mt, videoBitsPerSecond: 12000000 });
  const chunks = []; rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const stopped = new Promise((r) => { rec.onstop = r; });
  for (const r of regions) if (r.vid) { r.vid.currentTime = 0; try { await r.vid.play(); } catch { /* abaikan */ } }
  recording = true; recStart = performance.now(); rec.start(1000);
  const tick = setInterval(() => setStatus('Merekam… ' + Math.max(0, Math.ceil(T - (performance.now() - recStart) / 1000)) + ' dtk'), 250);
  await new Promise((r) => setTimeout(r, T * 1000 + 150));
  rec.stop(); await stopped; clearInterval(tick); recording = false;
  setStatus('Mengonversi dengan ffmpeg…');
  const buf = await new Blob(chunks, { type: 'video/webm' }).arrayBuffer();
  const res = await window.api.exportVideo({ webm: buf, loopSec: T, fps, totalMin, audioPath });
  $('bRec').disabled = false;
  if (res.canceled) setStatus('Dibatalkan.');
  else if (res.error) setStatus('Gagal: ' + res.error);
  else { setStatus('Selesai: ' + res.path); window.api.reveal(res.path); }
};
fillProvider(); updateList(); syncUI();
