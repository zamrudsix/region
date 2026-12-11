'use strict';
const $ = (id) => document.getElementById(id);
const cv = $('cv'), ctx = cv.getContext('2d');
const layer = document.createElement('canvas'), lctx = layer.getContext('2d');
const t0 = performance.now();
const SUFFIX = ' Keep everything else perfectly still. Static camera, no zoom, no pan, no new objects, seamless loop.';
const DEFAULT_PROMPT = 'The candle flame flickers gently and realistically, with soft natural movement and subtle changes in its glow.';

let img = null, imgData = null, regions = [], active = null, nextId = 1;
let tool = 'rect', op = 'new';
let drag = null, tmpPts = [], cur = null;
let dragOp = 'new', dragTool = 'rect', downAt = null, polyOp = 'new';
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
const loopSec = () => Math.max(2, Math.min(600, (+$('loopSec').value || 8) * (+$('loopUnit').value || 1)));
const cycles = () => Math.max(1, Math.round(loopSec() / 8));
const MODES = [
  ['Tanpa efek', [['none', 'Tidak ada (hanya seleksi)']]],
  ['Api & cahaya', [['flame', 'Api / lilin bergoyang'], ['glowflick', 'Cahaya hangat berkedip (lilin/api)'], ['embers', 'Bara api naik'], ['glow', 'Neon menyala (glow)'], ['hue', 'Warna neon berganti'], ['stars', 'Bintang berkelip'], ['fireflies', 'Kunang-kunang'], ['shine', 'Kilau menyapu (cocok untuk teks)'], ['pulse', 'Denyut cahaya (cocok untuk teks)'], ['spark', 'Kilau debu cahaya']]],
  ['Alam', [['sway', 'Pohon / rumput / daun bergoyang'], ['leaves', 'Daun berjatuhan'], ['drift', 'Awan / langit bergeser'], ['water', 'Air beriak'], ['smoke', 'Asap / kabut naik'], ['snow', 'Salju'], ['rain', 'Hujan']]],
  ['Benda & makhluk', [['flag', 'Bendera / kain berkibar'], ['swing', 'Ayunan (lampu gantung, liontin)'], ['breathe', 'Napas / denyut lembut'], ['blink', 'Kedip mata (wajah)']]]
];
const MODE_NAME = Object.fromEntries(MODES.flatMap((g) => g[1]));
const FX = ['shine', 'pulse', 'blink', 'flame', 'sway', 'flag', 'water', 'swing', 'breathe', 'drift', 'glowflick', 'glow', 'hue'];
const isFx = (m) => FX.includes(m);
function guessFx(t) {
  t = t.toLowerCase();
  if (/blink|kedip|mata|eye/.test(t)) return 'blink';
  if (/candle|lilin|flame|fire|api\b|obor|torch/.test(t)) return 'flame';
  if (/tree|pohon|leaf|leaves|daun|grass|rumput|bush/.test(t)) return 'sway';
  if (/flag|bendera|kain|cloth|banner/.test(t)) return 'flag';
  if (/water|air\b|ripple|riak|sea|laut|lake|danau/.test(t)) return 'water';
  if (/smoke|asap|kabut|mist|fog/.test(t)) return 'smoke';
  if (/snow|salju/.test(t)) return 'snow';
  if (/rain|hujan/.test(t)) return 'rain';
  if (/star|bintang/.test(t)) return 'stars';
  return 'shine';
}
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
    prompt: '', vid: null, mode: $('defMode').value, cnt: 180, spd: 3, fth: 4,
    parts: [], pKey: '', mask: null, maskKey: '', tint: null, outline: null, depth: 90, str: 50, lid: null, lidKey: ''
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
  if (op === 'new') return newRegion();
  let r = A();
  if (!r) { if (op === 'subtract') return null; r = newRegion(); }
  return r;
}
function applySel(r, paint) {
  const c = r.sel.getContext('2d');
  $('hideSel').checked = false;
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
  if (op === 'new') setStatus(r.name + ' dibuat' + (r.mode !== 'none' ? ' dengan efek langsung: ' + MODE_NAME[r.mode] : '') + '. Area sebelumnya tetap. Tulis prompt lalu klik "Animasikan dengan AI", atau ganti efeknya.');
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
function ensureImgData() {
  if (!imgData) {
    const t = document.createElement('canvas'); t.width = img.naturalWidth; t.height = img.naturalHeight;
    const c = t.getContext('2d'); c.drawImage(img, 0, 0); imgData = c.getImageData(0, 0, t.width, t.height);
  }
  return imgData;
}
function wand(px, py) {
  const r = ensureRegion(); if (!r) return;
  ensureImgData();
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
function withOp(o, fn) { const saved = op; op = o; try { fn(); } finally { op = saved; } }
const modOp = (e) => (e.shiftKey ? 'add' : e.altKey ? 'subtract' : op);
function finishPoly() { const p = tmpPts; tmpPts = []; withOp(polyOp, () => commitPoly(p)); }
function pickRegionAt(p) {
  for (let i = regions.length - 1; i >= 0; i--) {
    const r = regions[i];
    if (r.sel.getContext('2d').getImageData(Math.floor(p.x), Math.floor(p.y), 1, 1).data[3] > 127) {
      active = r.id; updateList(); syncUI(); setStatus('Area dipilih: ' + r.name + '. Pengaturannya tampil di panel kiri.'); return;
    }
  }
}
cv.onpointerdown = (e) => {
  if (!img || e.button !== 0) return;
  const p = pos(e); dragOp = modOp(e); downAt = p; cur = p;
  if (e.ctrlKey || e.metaKey) { dragTool = 'ctrl'; cv.setPointerCapture(e.pointerId); drag = true; tmpPts = [p]; return; }
  dragTool = tool;
  if (tool === 'wand') { withOp(dragOp, () => wand(Math.floor(p.x), Math.floor(p.y))); return; }
  if (tool === 'poly') {
    if (tmpPts.length >= 3 && Math.hypot(p.x - tmpPts[0].x, p.y - tmpPts[0].y) < closeR()) { finishPoly(); return; }
    if (!tmpPts.length) polyOp = dragOp;
    tmpPts.push(p); return;
  }
  cv.setPointerCapture(e.pointerId);
  drag = true; tmpPts = tool === 'lasso' ? [p] : [p, p];
};
cv.onpointermove = (e) => {
  const p = pos(e); cur = p;
  if (!drag) return;
  if (dragTool === 'lasso' || dragTool === 'ctrl') tmpPts.push(p); else tmpPts[1] = p;
};
cv.onpointerup = (e) => {
  if (!drag) return;
  drag = false; cur = pos(e);
  const moved = Math.hypot(cur.x - downAt.x, cur.y - downAt.y), small = moved < closeR() / 3;
  const pts = tmpPts; tmpPts = [];
  if (dragTool === 'ctrl') {
    if (small) withOp(dragOp, () => wand(Math.floor(downAt.x), Math.floor(downAt.y)));
    else withOp(dragOp, () => commitPoly(pts));
    return;
  }
  if (small) { pickRegionAt(downAt); return; }
  withOp(dragOp, () => (dragTool === 'lasso' ? commitPoly(pts) : commitRect(pts[0], pts[1])));
};
cv.ondblclick = (e) => {
  if (!img || e.ctrlKey || e.metaKey) return;
  if (tool === 'poly' && tmpPts.length >= 4) { tmpPts.pop(); finishPoly(); return; }
  if (tool === 'wand' || tool === 'poly') return;
  const p = pos(e); withOp(modOp(e), () => wand(Math.floor(p.x), Math.floor(p.y)));
};
cv.oncontextmenu = (e) => { e.preventDefault(); if (tool === 'poly' && tmpPts.length) tmpPts.pop(); };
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
    (r.vid ? 'klip' : r.mode !== 'none' ? MODE_NAME[r.mode] : '') + '</span></div>').join('') ||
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
  $('str').value = r ? r.str : 50; $('depth').value = r ? r.depth : 90; $('cnt').value = r ? r.cnt : 180; $('spd').value = r ? r.spd : 3; $('fth').value = r ? r.fth : 4;
  $('bAI').disabled = !r || aiBusy; $('bWeb').disabled = !r; $('bCrop').disabled = !r; $('bClr').disabled = !(r && r.vid);
}
$('prompt').oninput = () => { const r = A(); if (r) r.prompt = $('prompt').value; };
$('mode').onchange = () => { const r = A(); if (r) { r.mode = $('mode').value; r.pKey = ''; updateList(); } };
$('cnt').oninput = () => { const r = A(); if (r) { r.cnt = +$('cnt').value; r.pKey = ''; } };
$('spd').oninput = () => { const r = A(); if (r) { r.spd = +$('spd').value; r.pKey = ''; } };
$('str').oninput = () => { const r = A(); if (r) r.str = +$('str').value; };
$('depth').oninput = () => { const r = A(); if (r) r.depth = +$('depth').value; };
$('fth').oninput = () => { const r = A(); if (r) { r.fth = +$('fth').value; r.maskKey = ''; } };

/* ---------- klip ---------- */
function setVideo(r, url, msg, kind, actions) {
  const v = document.createElement('video');
  v.src = url; v.loop = true; v.muted = true; v.playsInline = true;
  v.onloadeddata = () => { if (r.vid) r.vid.pause(); r.vid = v; if (isFx(r.mode)) r.mode = 'none'; v.play(); updateList(); syncUI(); setStatus(msg, kind, actions); };
}
$('fVid').onchange = (e) => {
  const f = e.target.files[0], r = A();
  if (!f) return;
  if (!r) { setStatus('Pilih atau buat area dulu.'); return; }
  setVideo(r, URL.createObjectURL(f), 'Klip terpasang di ' + r.name + '.');
};
$('bClr').onclick = () => { const r = A(); if (r && r.vid) { r.vid.pause(); r.vid = null; r.box = null; updateList(); syncUI(); } };

/* ---------- render area ---------- */
const pCount = (r) => ({ embers: Math.ceil(r.cnt / 2), leaves: Math.ceil(r.cnt / 6), fireflies: Math.ceil(r.cnt / 8), smoke: Math.ceil(r.cnt / 10) }[r.mode] || r.cnt);
function drawParts(r, b, p) {
  const key = r.mode + r.cnt + r.spd + b.w + 'x' + b.h;
  if (r.pKey !== key) {
    r.pKey = key; const g = rng(12345); r.parts = [];
    for (let i = 0, n = pCount(r); i < n; i++) r.parts.push({ x: g() * b.w, y: g() * b.h, r: g() * 2.2 + 0.8, k: 1 + Math.floor(g() * r.spd), m: 1 + Math.floor(g() * 2), m2: 1 + Math.floor(g() * 2), d: g() * 6.283, d2: g() * 6.283, c: Math.floor(g() * 4) });
  }
  const S = Math.max(0.6, cv.width / 1280), cyc = cycles(), TAU = Math.PI * 2;
  for (const q of r.parts) {
    switch (r.mode) {
      case 'snow': {
        const H = b.h + 8, y = ((q.y + p * cyc * q.k * H) % H) - 4, x = q.x + Math.sin(TAU * q.m * cyc * p + q.d) * 10 * S;
        lctx.fillStyle = 'rgba(255,255,255,' + (0.5 + q.r / 6) + ')'; lctx.beginPath(); lctx.arc(x, y, q.r * S, 0, TAU); lctx.fill(); break;
      }
      case 'rain': {
        const H = b.h + 20, y = ((q.y + p * cyc * (q.k + 2) * H) % H) - 10;
        lctx.strokeStyle = 'rgba(200,220,255,0.45)'; lctx.lineWidth = q.r * 0.6 * S;
        lctx.beginPath(); lctx.moveTo(q.x, y); lctx.lineTo(q.x - 3 * S, y - q.r * 8 * S); lctx.stroke(); break;
      }
      case 'spark': {
        const H = b.h + 8, y = b.h + 4 - ((q.y + p * cyc * H) % H), x = q.x + Math.sin(TAU * q.m * cyc * p + q.d) * 6 * S;
        const a = 0.3 + 0.7 * Math.abs(Math.sin(Math.PI * q.m * 2 * cyc * p + q.d));
        lctx.fillStyle = 'rgba(255,220,150,' + a + ')'; lctx.beginPath(); lctx.arc(x, y, q.r * S, 0, TAU); lctx.fill(); break;
      }
      case 'stars': {
        const a = 0.15 + 0.85 * Math.pow(Math.abs(Math.sin(Math.PI * q.m * cyc * p + q.d)), 3);
        lctx.fillStyle = 'rgba(255,250,220,' + a + ')'; lctx.beginPath(); lctx.arc(q.x, q.y, q.r * S * 0.9, 0, TAU); lctx.fill();
        if (q.r > 2.2) {
          lctx.strokeStyle = 'rgba(255,250,220,' + a * 0.7 + ')'; lctx.lineWidth = S; lctx.beginPath();
          lctx.moveTo(q.x - q.r * 3 * S, q.y); lctx.lineTo(q.x + q.r * 3 * S, q.y); lctx.moveTo(q.x, q.y - q.r * 3 * S); lctx.lineTo(q.x, q.y + q.r * 3 * S); lctx.stroke();
        }
        break;
      }
      case 'embers': {
        const H = b.h + 8, f = ((q.y + p * cyc * q.k * H) % H) / H, y = b.h + 4 - f * H, x = q.x + Math.sin(TAU * q.m * cyc * p + q.d) * 14 * S;
        const a = (1 - f) * (0.5 + 0.5 * Math.abs(Math.sin(Math.PI * q.m * 3 * cyc * p + q.d)));
        lctx.fillStyle = 'rgba(255,' + (110 + q.c * 30) + ',40,' + a + ')'; lctx.beginPath(); lctx.arc(x, y, q.r * S * 0.8 * (1 - f * 0.5), 0, TAU); lctx.fill(); break;
      }
      case 'fireflies': {
        const x = q.x + Math.sin(TAU * q.m * cyc * p + q.d) * 28 * S, y = q.y + Math.cos(TAU * q.m2 * cyc * p + q.d2) * 20 * S;
        const a = Math.pow(Math.abs(Math.sin(Math.PI * (q.m + 1) * cyc * p + q.d)), 2), rad = (6 + q.r * 3) * S;
        const gr = lctx.createRadialGradient(x, y, 0, x, y, rad);
        gr.addColorStop(0, 'rgba(220,255,120,' + a + ')'); gr.addColorStop(1, 'rgba(220,255,120,0)');
        lctx.fillStyle = gr; lctx.fillRect(x - rad, y - rad, rad * 2, rad * 2); break;
      }
      case 'leaves': {
        const H = b.h + 20, y = ((q.y + p * cyc * q.k * H) % H) - 10, x = q.x + Math.sin(TAU * q.m * cyc * p + q.d) * 24 * S;
        const cols = ['#b5651d', '#d98b2b', '#8a9a2b', '#a0412d'];
        lctx.save(); lctx.translate(x, y); lctx.rotate(TAU * q.m * cyc * p + q.d); lctx.globalAlpha = 0.9; lctx.fillStyle = cols[q.c % 4];
        lctx.beginPath(); lctx.ellipse(0, 0, q.r * 3.2 * S, q.r * 1.6 * S, 0, 0, TAU); lctx.fill(); lctx.restore(); break;
      }
      case 'smoke': {
        const H = b.h + 60, f = ((q.y + p * cyc * q.k * H) % H) / H, y = b.h + 30 - f * H, x = q.x + Math.sin(TAU * q.m * cyc * p + q.d) * 20 * S;
        const rad = (18 + q.r * 10) * S * (1 + f * 1.2), a = 0.13 * (1 - f) * (f < 0.1 ? f / 0.1 : 1);
        const gr = lctx.createRadialGradient(x, y, 0, x, y, rad);
        gr.addColorStop(0, 'rgba(225,225,230,' + a + ')'); gr.addColorStop(1, 'rgba(225,225,230,0)');
        lctx.fillStyle = gr; lctx.fillRect(x - rad, y - rad, rad * 2, rad * 2); break;
      }
      default: break;
    }
  }
}
function rowsWarp(b, m, dxFn, srcYFn) {
  const step = Math.max(1, Math.round(b.h / 450)), H = img.naturalHeight;
  for (let y = 0; y < b.h; y += step) {
    const sy = srcYFn ? Math.max(-b.y, Math.min(H - b.y - step, srcYFn(y))) : y;
    lctx.drawImage(img, b.x - m, b.y + sy, b.w + 2 * m, step, dxFn(y) - m, y, b.w + 2 * m, step);
  }
}
function blinkAmt(T, t) {
  const D = 0.32, n = Math.max(1, Math.round(T / 4));
  t = ((t % T) + T) % T;
  for (let i = 0; i < n; i++) {
    const jit = Math.sin((i + 1) * 12.9898) * 0.5 * (T / n) * 0.25;
    const s = Math.min(Math.max((i + 0.5) * (T / n) - D / 2 + jit, 0), T - D);
    const dt = t - s;
    if (dt >= 0 && dt < D) {
      const u = dt / D;
      if (u < 0.35) { const x = u / 0.35; return 1 - (1 - x) * (1 - x); }
      if (u < 0.45) return 1;
      const x = (u - 0.45) / 0.55; return 1 - x * x * (3 - 2 * x);
    }
  }
  return 0;
}
function getLid(r, b) {
  const key = r.ver + '|' + b.x + ',' + b.y + ',' + b.w + ',' + b.h;
  if (r.lid && r.lidKey === key) return r.lid;
  const id = ensureImgData(), W = id.width, H = id.height, bb = r.bbox;
  const sd = r.sel.getContext('2d').getImageData(bb.x, bb.y, bb.w, bb.h).data;
  const c = document.createElement('canvas'); c.width = b.w; c.height = b.h;
  const g = c.getContext('2d');
  const px = (x, y) => { x = Math.max(0, Math.min(W - 1, x)); y = Math.max(0, Math.min(H - 1, y)); const i = (y * W + x) * 4; return [id.data[i], id.data[i + 1], id.data[i + 2]]; };
  const avg = (x0, y, dir) => { let a = 0, e = 0, f = 0; for (let k = 2; k <= 6; k++) { const q = px(x0 + dir * k, y); a += q[0]; e += q[1]; f += q[2]; } return [Math.round(a / 5), Math.round(e / 5), Math.round(f / 5)]; };
  for (let y = 0; y < bb.h; y++) {
    let xl = -1, xr = -1;
    for (let x = 0; x < bb.w; x++) if (sd[(y * bb.w + x) * 4 + 3] > 127) { if (xl < 0) xl = x; xr = x; }
    if (xl < 0) continue;
    const cl = avg(bb.x + xl, bb.y + y, -1), cr = avg(bb.x + xr, bb.y + y, 1);
    const ox = bb.x - b.x + xl, oy = bb.y - b.y + y, w = xr - xl + 1;
    const gr = g.createLinearGradient(ox, 0, ox + w, 0);
    gr.addColorStop(0, 'rgb(' + cl.join(',') + ')'); gr.addColorStop(1, 'rgb(' + cr.join(',') + ')');
    g.fillStyle = gr; g.fillRect(ox, oy, w, 1.3);
  }
  const sm = document.createElement('canvas'); sm.width = b.w; sm.height = b.h;
  const sg = sm.getContext('2d'); sg.filter = 'blur(2px)'; sg.drawImage(c, 0, 0);
  r.lid = sm; r.lidKey = key; return sm;
}
function drawBlink(r, b, p) {
  const c = blinkAmt(loopSec(), p * loopSec());
  if (c <= 0.001) return;
  const bb = r.bbox, top = bb.y - b.y, hh = bb.h * (r.depth / 100) * c;
  lctx.save(); lctx.beginPath(); lctx.rect(0, top, b.w, hh); lctx.clip();
  lctx.drawImage(getLid(r, b), 0, 0);
  const sh = Math.max(2, bb.h * 0.14), y = top + hh;
  const gr = lctx.createLinearGradient(0, y - sh, 0, y);
  gr.addColorStop(0, 'rgba(60,35,25,0)'); gr.addColorStop(1, 'rgba(60,35,25,' + (0.4 * c) + ')');
  lctx.fillStyle = gr; lctx.fillRect(0, y - sh, b.w, sh);
  lctx.restore();
}
function drawFx(r, b, p) {
  const cyc = cycles(), sf = Math.max(1, Math.round(r.spd / 3)), K = r.str / 50, TAU = Math.PI * 2;
  const F = (mult) => TAU * cyc * sf * mult * p;
  const base = () => lctx.drawImage(img, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h);
  const wash = (col, a) => { lctx.save(); lctx.globalCompositeOperation = 'lighter'; lctx.fillStyle = 'rgba(' + col + ',' + Math.max(0, a) + ')'; lctx.fillRect(0, 0, b.w, b.h); lctx.restore(); };
  switch (r.mode) {
    case 'shine': {
      base();
      const q = (p * cyc * sf) % 1, bw = b.w * 0.35, k = -0.35, xs = -bw, xe = b.w - k * b.h, x = xs + q * (xe - xs);
      lctx.save(); lctx.globalCompositeOperation = 'lighter'; lctx.transform(1, 0, k, 1, 0, 0);
      const g = lctx.createLinearGradient(x, 0, x + bw, 0);
      g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,0.8)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      lctx.fillStyle = g; lctx.fillRect(x, 0, bw, b.h); lctx.restore(); break;
    }
    case 'pulse': base(); wash('255,255,255', 0.3 * (0.5 - 0.5 * Math.cos(F(1)))); break;
    case 'blink': base(); drawBlink(r, b, p); break;
    case 'flame': {
      const A = Math.max(2, b.w * 0.07 * K), m = Math.ceil(A) + 3, s = 1 + 0.05 * K * Math.sin(F(21));
      rowsWarp(b, m, (y) => A * Math.pow((b.h - y) / b.h, 1.6) * (0.6 * Math.sin(F(16) + y * 0.045) + 0.3 * Math.sin(F(27) + y * 0.08 + 1) + 0.25 * Math.sin(F(41) - y * 0.03 + 2)), (y) => b.h - (b.h - y) / s);
      wash('255,150,40', 0.05 + 0.07 * K * (0.5 + 0.5 * Math.sin(F(33) + 1))); break;
    }
    case 'sway': {
      const A = Math.max(2, Math.max(b.w, b.h) * 0.035 * K), m = Math.ceil(A * 1.4) + 3;
      rowsWarp(b, m, (y) => A * Math.pow((b.h - y) / b.h, 1.3) * (Math.sin(F(2) + (b.h - y) / b.h * 1.6) + 0.35 * Math.sin(F(5) + y * 0.05))); break;
    }
    case 'flag': {
      const A = Math.max(2, Math.min(b.w, b.h) * 0.09 * K), m = Math.ceil(A) + 3, step = 2, k = TAU * 1.5 / b.w;
      for (let x = 0; x < b.w; x += step) {
        const u = Math.pow(x / b.w, 0.8), ph = F(8) - k * x, dy = A * u * Math.sin(ph);
        lctx.drawImage(img, b.x + x, b.y - m, step, b.h + 2 * m, x, dy - m, step, b.h + 2 * m);
        const sh = 0.14 * u * Math.cos(ph);
        lctx.fillStyle = sh > 0 ? 'rgba(255,255,255,' + sh + ')' : 'rgba(0,0,0,' + (-sh) + ')'; lctx.fillRect(x, 0, step, b.h);
      }
      break;
    }
    case 'water': {
      const A = Math.max(1.5, Math.min(b.w, b.h) * 0.018 * K), m = Math.ceil(A * 1.5) + 3, k = TAU * 7 / b.h;
      rowsWarp(b, m, (y) => A * (0.4 + 0.6 * y / b.h) * (Math.sin(F(6) + y * k) + 0.4 * Math.sin(F(11) - y * k * 1.7)));
      wash('255,255,255', 0.025 + 0.03 * K * (0.5 + 0.5 * Math.sin(F(9)))); break;
    }
    case 'swing':
      lctx.save(); lctx.translate(b.w / 2, 0); lctx.rotate(0.05 * K * Math.sin(F(4))); lctx.drawImage(img, -(b.x + b.w / 2), -b.y); lctx.restore(); break;
    case 'breathe': {
      const s = 1 + 0.025 * K * Math.sin(F(2));
      lctx.save(); lctx.translate(b.w / 2, b.h / 2); lctx.scale(s, s); lctx.drawImage(img, -(b.x + b.w / 2), -(b.y + b.h / 2)); lctx.restore(); break;
    }
    case 'drift': {
      const A = Math.max(2, b.w * 0.05 * K);
      lctx.save(); lctx.translate(A * Math.sin(F(1)), A * 0.25 * Math.sin(F(1) + 1.2)); lctx.drawImage(img, -b.x, -b.y); lctx.restore(); break;
    }
    case 'glowflick': base(); wash('255,170,70', 0.2 * K * (0.5 + 0.25 * Math.sin(F(9)) + 0.15 * Math.sin(F(23) + 1) + 0.1 * Math.sin(F(37) + 2))); break;
    case 'glow':
      base(); lctx.save(); lctx.filter = 'blur(' + Math.max(3, Math.min(b.w, b.h) * 0.03) + 'px) brightness(1.5)';
      lctx.globalCompositeOperation = 'lighter'; lctx.globalAlpha = Math.min(1, (0.25 + 0.3 * K) * (0.55 + 0.45 * Math.sin(F(2))));
      base(); lctx.restore(); break;
    case 'hue': lctx.filter = 'hue-rotate(' + (360 * p * cyc * sf) + 'deg) saturate(1.25)'; base(); lctx.filter = 'none'; break;
    default: base();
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
    if (isFx(r.mode)) { if (!hasVid) drawFx(r, b, (el / T) % 1); }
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
    if (busy || !(r.vid || r.mode !== 'none')) {
      ctx.globalAlpha = busy ? 0.25 + 0.2 * Math.sin(now / 250) : on ? 0.32 : 0.14;
      ctx.drawImage(getTint(r), 0, 0);
    }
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
    const tt = drag ? dragTool : tool;
    if (tt === 'rect') { const a = tmpPts[0], b = tmpPts[1]; ctx.rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(a.x - b.x), Math.abs(a.y - b.y)); }
    else { tmpPts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); if (tt === 'poly' && cur) ctx.lineTo(cur.x, cur.y); }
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
  blink: 'The woman blinks her eyes naturally, a soft slow human blink with realistic eyelid motion, once or twice. Her head, face and body stay completely still.',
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
$('pEx').onchange = () => {
  const t = EXAMPLES[$('pEx').value], r = A();
  if (t && r) { r.prompt = t; $('prompt').value = t; }
  if ($('pEx').value === 'blink') { $('ctx').value = 2.8; setStatus('Konteks dinaikkan ke 2,8 supaya AI melihat wajah utuh. Yang tampil tetap hanya area seleksi (mata).'); }
};
window.api.onAiStatus((t) => setStatus(t, undefined, undefined, aiNote ? 'Prompt terkirim: «' + aiNote + '»' : ''));
$('bAIx').onclick = () => window.api.aiCancel();

function explainError(raw, prov) {
  const useFx = () => {
    const r = A(); if (!r) return;
    const m = guessFx(r.prompt);
    r.mode = m; r.pKey = ''; $('mode').value = m; updateList();
    setStatus('Selesai: efek "' + MODE_NAME[m] + '" (gratis) dipasang dan langsung terlihat di area.', 'ok');
  };
  const other = prov === 'gemini' ? 'xai' : 'gemini';
  const swap = () => { $('aiProv').value = other; fillProvider(); openSettings(); };
  const manual = () => $('bCrop').click();
  const acts = [{ label: 'Pakai efek bawaan (gratis)', fn: useFx }, { label: 'Pindah ke ' + (other === 'xai' ? 'Grok' : 'Gemini'), fn: swap }];
  const name = prov === 'gemini' ? 'Gemini Omni' : 'Grok Imagine';
  if (/429/.test(raw) && /free tier|limit: 0/i.test(raw))
    return { msg: 'API key ini masih Free Tier. Langganan Google AI Pro (Gemini Pro) tidak sama dengan billing API, jadi key tetap Free Tier dan model video ' + name + ' limit 0. Pilihan: pakai Gemini Pro lewat web secara manual, aktifkan billing API di aistudio.google.com (Set up billing, prepay minimal $5), pakai Grok, atau efek bawaan gratis.', actions: [{ label: 'Pakai Gemini Pro via web (manual)', fn: manual }, ...acts], raw: true };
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
  const { box, aspect } = buildSend(r, ASPECTS[$('aiProv').value], +$('ctx').value);
  r.box = box; // klip yang diunggah kemudian akan dipasang tepat di kotak ini
  try { await navigator.clipboard.writeText(r.prompt.trim() + ($('aiAuto').checked ? SUFFIX : '')); } catch { /* abaikan */ }
  const blob = await new Promise((res) => renderSend(box).toBlob(res, 'image/png'));
  const out = await window.api.saveFile({ name: r.name.replace(/\s+/g, '-') + '.png', ext: 'png', bytes: await blob.arrayBuffer() });
  if (out.ok) setStatus('Gambar disimpan dan prompt disalin. Upload gambar + tempel prompt di gemini.google.com atau aistudio.google.com (pilih rasio ' + aspect.k + '). Setelah videonya diunduh, klik "Pakai klip sendiri".', 'ok');
};
$('bAI').onclick = async () => {
  const r = A(); if (!r) return;
  if (!r.prompt.trim()) { setStatus('Isi prompt gerakan dulu untuk ' + r.name + '.', 'err'); $('prompt').focus(); return; }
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

/* ---------- Web AI tertanam ---------- */
let tabNow = 'canvas', webRegionId = null;
const SITE_NAME = { gemini: 'Gemini', grok: 'Grok' };
const stageRect = () => { const b = $('stage').getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; };
async function setTab(t) {
  tabNow = t;
  document.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
  $('webAct').hidden = t === 'canvas';
  if (t === 'canvas') { await window.api.webHide(); return; }
  $('webSite').value = t;
  const r = await window.api.webShow({ site: t, bounds: stageRect() });
  if (r && r.error) setStatus('Gagal: ' + r.error, 'err');
  else setStatus('Panel ' + SITE_NAME[t] + ' terbuka. Login sekali dengan akun Anda, lalu pilih area dan klik "Jalankan di web".');
}
document.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => setTab(b.dataset.tab); });
new ResizeObserver(() => { if (tabNow !== 'canvas') window.api.webBounds(stageRect()); }).observe($('stage'));
$('webSite').onchange = () => { if (tabNow !== 'canvas') setTab($('webSite').value); };
$('wReload').onclick = () => window.api.webReload();
function nextPending(cur) {
  return regions.find((x) => x !== cur && !x.vid && x.prompt.trim());
}
function placeWebClip(p, fromLatest) {
  const r = regions.find((x) => x.id === p.regionId) || A();
  if (!r) { setStatus('Video diterima tapi belum ada area. Pilih objek dulu lalu ambil lagi.', 'err'); return; }
  active = r.id;
  r.box = p.box || r.box || null;
  $('hideSel').checked = true;
  const nx = nextPending(r);
  const acts = [{ label: 'Tampilkan garis seleksi', fn: () => { $('hideSel').checked = false; setStatus('Garis seleksi ditampilkan.'); } }];
  if (nx) acts.push({ label: 'Lanjut: ' + nx.name, fn: () => { active = nx.id; updateList(); syncUI(); $('bWeb').click(); } });
  setTab('canvas');
  setVideo(r, URL.createObjectURL(new Blob([p.bytes], { type: 'video/mp4' })),
    'Selesai! Video dari web langsung bergerak di dalam seleksi ' + r.name + (p.note || '') + '. Tersimpan di ' + p.path, 'ok', acts);
}
window.api.onWebClip((p) => placeWebClip(p));
window.api.onWebStatus((s) => setStatus(s.text, s.kind || undefined));
$('wLatest').onclick = async () => {
  const p = await window.api.webLatest();
  if (p.error) { setStatus(p.error, 'err'); return; }
  placeWebClip(p, true);
};
$('bWeb').onclick = async () => {
  const r = A(); if (!r) return;
  if (!r.prompt.trim()) { setStatus('Isi prompt gerakan dulu untuk ' + r.name + '.', 'err'); $('prompt').focus(); return; }
  const site = $('webSite').value;
  const { box } = buildSend(r, ASPECTS[site === 'grok' ? 'xai' : 'gemini'], +$('ctx').value);
  const blob = await new Promise((res) => renderSend(box).toBlob(res, 'image/png'));
  const prompt = r.prompt.trim() + ($('aiAuto').checked ? SUFFIX : '');
  r.box = box; webRegionId = r.id;
  aiNote = r.prompt.trim().slice(0, 140);
  if (tabNow !== site) { await setTab(site); await new Promise((x) => setTimeout(x, 3500)); }
  setStatus('Mengirim gambar + prompt ke ' + SITE_NAME[site] + '…', 'busy', null, 'Prompt: «' + aiNote + '»');
  const res = await window.api.webSend({
    image: await blob.arrayBuffer(), prompt, autoSubmit: $('webAuto').checked,
    loop: $('aiLoop').checked, xfade: +$('aiX').value || 1, regionId: r.id, box
  });
  aiNote = '';
  if (res.error) setStatus('Gagal: ' + res.error, 'err'); else setStatus(res.msg, 'busy');
};

/* ---------- ekspor ---------- */
$('bAudio').onclick = async () => {
  const p = await window.api.pickAudio();
  if (p) { audioPath = p; $('audioName').textContent = p.split(/[\\/]/).pop(); }
};
window.api.onProgress((p) => { $('prog').style.width = Math.round(50 + p * 50) + '%'; });
const fmt = (t) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
$('bRec').onclick = async () => {
  if (!img || recording) return;
  if (tabNow !== 'canvas') await setTab('canvas');
  const T = loopSec(), fps = +$('fps').value, totalMin = +$('totalMin').value || 0;
  if (audioPath && totalMin <= 0) { setStatus('Isi "Durasi total (menit)" bila memakai audio.'); return; }
  if (!window.MediaRecorder) { setStatus('MediaRecorder tidak tersedia.'); return; }
  const outPath = await window.api.pickOutput();
  if (!outPath) { setStatus('Dibatalkan.'); return; }
  $('bRec').disabled = true; $('prog').style.width = '0';
  const mt = ['video/webm;codecs=vp9', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
  const rec = new MediaRecorder(cv.captureStream(fps), { mimeType: mt, videoBitsPerSecond: T > 60 ? 8000000 : 12000000 });
  const recId = await window.api.recBegin();
  let chain = Promise.resolve();
  rec.ondataavailable = (e) => { if (e.data.size) { const d = e.data; chain = chain.then(async () => window.api.recChunk(recId, await d.arrayBuffer())); } };
  const stopped = new Promise((r) => { rec.onstop = r; });
  for (const r of regions) if (r.vid) { r.vid.currentTime = 0; try { await r.vid.play(); } catch { /* abaikan */ } }
  recording = true; recStart = performance.now(); rec.start(1000);
  const tick = setInterval(() => {
    const el = (performance.now() - recStart) / 1000;
    setStatus('Merekam ' + fmt(Math.min(el, T)) + ' / ' + fmt(T) + ' (jangan tutup jendela)', 'busy');
    $('prog').style.width = Math.min(100, Math.round(el / T * 50)) + '%';
  }, 500);
  await new Promise((r) => setTimeout(r, T * 1000 + 150));
  rec.stop(); await stopped; await chain; clearInterval(tick); recording = false;
  setStatus('Mengonversi dengan ffmpeg…', 'busy');
  const res = await window.api.exportVideo({ recId, outPath, loopSec: T, fps, totalMin, audioPath });
  $('bRec').disabled = false;
  if (res.canceled) setStatus('Dibatalkan.');
  else if (res.error) setStatus('Gagal: ' + res.error, 'err');
  else { setStatus('Selesai: ' + res.path, 'ok'); window.api.reveal(res.path); }
};
function buildModeSelects() {
  const html = MODES.map((g) => '<optgroup label="' + g[0] + '">' + g[1].map((m) => '<option value="' + m[0] + '">' + m[1] + '</option>').join('') + '</optgroup>').join('');
  $('mode').innerHTML = html; $('defMode').innerHTML = html; $('defMode').value = 'shine';
}
buildModeSelects(); fillProvider(); updateList(); syncUI();
