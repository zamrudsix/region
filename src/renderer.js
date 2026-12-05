'use strict';
const $ = (id) => document.getElementById(id);
const cv = $('cv'), ctx = cv.getContext('2d');
const layer = document.createElement('canvas'), lctx = layer.getContext('2d');
const t0 = performance.now();
let img = null, rect = null, vid = null, drag = null;
let recording = false, recStart = 0, audioPath = null;
let parts = [], pKey = '', mask = null, maskKey = '';

const setStatus = (t) => { $('status').textContent = t; };
const loopSec = () => Math.max(2, Math.min(60, +$('loopSec').value || 8));
function rng(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------- gambar & crop ---------- */
$('fImg').onchange = (e) => {
  const f = e.target.files[0]; if (!f) return;
  const i = new Image();
  i.onload = () => {
    img = i; cv.width = i.naturalWidth; cv.height = i.naturalHeight; rect = null;
    $('bCrop').disabled = true; $('bRec').disabled = false;
    setStatus('Drag di gambar untuk memilih area.');
  };
  i.src = URL.createObjectURL(f);
};
function pos(e) {
  const r = cv.getBoundingClientRect();
  return { x: (e.clientX - r.left) * cv.width / r.width, y: (e.clientY - r.top) * cv.height / r.height };
}
cv.onpointerdown = (e) => { if (!img) return; cv.setPointerCapture(e.pointerId); drag = pos(e); };
cv.onpointermove = (e) => {
  if (!drag) return;
  const p = pos(e);
  const x = Math.max(0, Math.min(drag.x, p.x)), y = Math.max(0, Math.min(drag.y, p.y));
  const x2 = Math.min(cv.width, Math.max(drag.x, p.x)), y2 = Math.min(cv.height, Math.max(drag.y, p.y));
  rect = { x: Math.round(x), y: Math.round(y), w: Math.round(x2 - x), h: Math.round(y2 - y) };
};
cv.onpointerup = () => {
  drag = null;
  if (rect && (rect.w < 8 || rect.h < 8)) rect = null;
  $('bCrop').disabled = !rect;
  if (rect) setStatus('Area: ' + rect.w + '×' + rect.h + ' px di (' + rect.x + ', ' + rect.y + ')');
};
$('bCrop').onclick = () => {
  if (!rect) return;
  const c = document.createElement('canvas'); c.width = rect.w; c.height = rect.h;
  c.getContext('2d').drawImage(img, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
  c.toBlob(async (b) => {
    const r = await window.api.saveFile({ name: 'crop.png', ext: 'png', bytes: await b.arrayBuffer() });
    if (r.ok) setStatus('Crop disimpan: ' + r.path);
  });
};
$('bCopy').onclick = async () => {
  try { await navigator.clipboard.writeText($('prompt').value); setStatus('Prompt disalin.'); }
  catch { $('prompt').select(); setStatus('Salin manual dengan Ctrl+C.'); }
};

/* ---------- klip AI ---------- */
$('fVid').onchange = (e) => {
  const f = e.target.files[0]; if (!f) return;
  const v = document.createElement('video');
  v.src = URL.createObjectURL(f); v.loop = true; v.muted = true; v.playsInline = true;
  v.onloadeddata = () => { vid = v; v.play(); $('bClr').disabled = false; setStatus('Klip terpasang di area crop.'); };
};
$('bClr').onclick = () => { if (vid) vid.pause(); vid = null; $('bClr').disabled = true; };

/* ---------- partikel (periodik: loop mulus) ---------- */
function initParts() {
  const mode = $('mode').value, n = +$('cnt').value, sp = +$('spd').value;
  const key = [mode, n, sp, rect.w, rect.h].join();
  if (key === pKey) return; pKey = key;
  const r = rng(12345); parts = [];
  for (let i = 0; i < n; i++) {
    parts.push({ x: r() * rect.w, y: r() * rect.h, r: r() * 2.2 + 0.8, k: 1 + Math.floor(r() * sp), m: 1 + Math.floor(r() * 2), d: r() * 6.283 });
  }
}
function drawParts(mode, p) {
  initParts();
  const S = Math.max(0.6, cv.width / 1280);
  for (const q of parts) {
    if (mode === 'snow') {
      const H = rect.h + 8;
      const y = ((q.y + p * q.k * H) % H) - 4;
      const x = q.x + Math.sin(6.283 * q.m * p + q.d) * 10 * S;
      lctx.fillStyle = 'rgba(255,255,255,' + (0.5 + q.r / 6) + ')';
      lctx.beginPath(); lctx.arc(x, y, q.r * S, 0, 6.283); lctx.fill();
    } else if (mode === 'rain') {
      const H = rect.h + 20;
      const y = ((q.y + p * (q.k + 2) * H) % H) - 10;
      lctx.strokeStyle = 'rgba(200,220,255,0.45)'; lctx.lineWidth = q.r * 0.6 * S;
      lctx.beginPath(); lctx.moveTo(q.x, y); lctx.lineTo(q.x - 3 * S, y - q.r * 8 * S); lctx.stroke();
    } else {
      const H = rect.h + 8;
      const y = rect.h + 4 - ((q.y + p * H) % H);
      const x = q.x + Math.sin(6.283 * q.m * p + q.d) * 6 * S;
      const a = 0.3 + 0.7 * Math.abs(Math.sin(Math.PI * q.m * 2 * p + q.d));
      lctx.fillStyle = 'rgba(255,220,150,' + a + ')';
      lctx.beginPath(); lctx.arc(x, y, q.r * S, 0, 6.283); lctx.fill();
    }
  }
}
function getMask() {
  const f = +$('fth').value, key = rect.w + 'x' + rect.h + 'f' + f;
  if (key === maskKey) return mask;
  maskKey = key; mask = document.createElement('canvas'); mask.width = rect.w; mask.height = rect.h;
  const m = mask.getContext('2d'); m.filter = 'blur(' + (f / 2) + 'px)'; m.fillStyle = '#fff';
  m.fillRect(f, f, Math.max(1, rect.w - 2 * f), Math.max(1, rect.h - 2 * f));
  return mask;
}
function drawLayer(now) {
  const mode = $('mode').value;
  if (!rect || (!vid && mode === 'none')) return;
  layer.width = rect.w; layer.height = rect.h;
  if (vid && vid.readyState > 1) {
    const s = Math.max(rect.w / vid.videoWidth, rect.h / vid.videoHeight);
    const dw = vid.videoWidth * s, dh = vid.videoHeight * s;
    lctx.drawImage(vid, (rect.w - dw) / 2, (rect.h - dh) / 2, dw, dh);
  }
  if (mode !== 'none') {
    const T = loopSec();
    const el = recording ? (now - recStart) / 1000 : (now - t0) / 1000;
    drawParts(mode, (el / T) % 1);
  }
  lctx.globalCompositeOperation = 'destination-in';
  lctx.drawImage(getMask(), 0, 0);
  lctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(layer, rect.x, rect.y);
}
function frame(now) {
  if (img) {
    ctx.drawImage(img, 0, 0);
    drawLayer(now);
    if (rect && !recording && $('box').checked) {
      ctx.save(); ctx.setLineDash([8, 6]); ctx.lineWidth = Math.max(2, cv.width / 500);
      ctx.strokeStyle = '#f5a623'; ctx.strokeRect(rect.x, rect.y, rect.w, rect.h); ctx.restore();
    }
  } else {
    ctx.fillStyle = '#111'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = '#888'; ctx.font = '20px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('Pilih gambar untuk mulai', cv.width / 2, cv.height / 2);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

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
  if (vid) { vid.currentTime = 0; try { await vid.play(); } catch { /* abaikan */ } }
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
