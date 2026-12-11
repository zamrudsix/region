const { app, BrowserWindow, WebContentsView, Menu, ipcMain, dialog, shell, safeStorage, session, clipboard, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn, execFile } = require('child_process');

let ffmpegPath = require('ffmpeg-static');
if (ffmpegPath) ffmpegPath = ffmpegPath.replace('app.asar', 'app.asar.unpacked');

let win;
function createWindow() {
  win = new BrowserWindow({
    width: 1500, height: 920, minWidth: 1000, minHeight: 640,
    backgroundColor: '#0a0a0b',
    title: 'Region Animator',
    icon: path.join(__dirname, '..', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false
    }
  });
  win.loadFile(path.join(__dirname, 'index.html'));
}
app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

const send = (ch, v) => { if (win && !win.isDestroyed()) win.webContents.send(ch, v); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- ffmpeg ---------- */
function runFfmpeg(args, totalSec, onPct) {
  return new Promise((resolve, reject) => {
    if (!ffmpegPath) return reject(new Error('ffmpeg tidak ditemukan. Jalankan "npm install".'));
    const p = spawn(ffmpegPath, ['-progress', 'pipe:1', '-nostats', ...args], { windowsHide: true });
    let err = '';
    p.stdout.on('data', (d) => {
      let t = null;
      for (const m of String(d).matchAll(/out_time_us=(\d+)/g)) t = Number(m[1]) / 1e6;
      if (t != null && totalSec > 0 && onPct) onPct(Math.min(1, t / totalSec));
    });
    p.stderr.on('data', (d) => { err = (err + d).slice(-1500); });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err.trim() || 'ffmpeg gagal (kode ' + code + ')'))));
  });
}
function probeDuration(file) {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpegPath, ['-i', file], { windowsHide: true });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('close', () => {
      const m = /Duration:\s*(\d+):(\d+):(\d+\.\d+)/.exec(err);
      m ? resolve(+m[1] * 3600 + +m[2] * 60 + +m[3]) : reject(new Error('Durasi klip tidak terbaca.'));
    });
  });
}
// Loop mulus: ujung klip di-crossfade ke awal, sehingga frame terakhir menyambung ke frame pertama.
async function makeLoop(inFile, outFile, xf) {
  const L = await probeDuration(inFile);
  const d = Math.max(0.2, Math.min(xf, L / 3));
  const f = (n) => n.toFixed(3);
  const fc =
    '[0:v]fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p,split=3[h][m][t];' +
    `[h]trim=0:${f(d)},setpts=PTS-STARTPTS[head];` +
    `[m]trim=${f(d)}:${f(L - d)},setpts=PTS-STARTPTS[mid];` +
    `[t]trim=${f(L - d)}:${f(L)},setpts=PTS-STARTPTS[tail];` +
    `[tail][head]xfade=transition=fade:duration=${f(d)}:offset=0[bl];` +
    '[bl][mid]concat=n=2:v=1:a=0[v]';
  await runFfmpeg(['-y', '-i', inFile, '-filter_complex', fc, '-map', '[v]', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-an', outFile], L, null);
}

/* ---------- API key (terenkripsi Windows DPAPI via safeStorage) ---------- */
const keysFile = () => path.join(app.getPath('userData'), 'keys.json');
function readKeys() { try { return JSON.parse(fs.readFileSync(keysFile(), 'utf8')); } catch { return {}; } }
function getKey(p) {
  const e = readKeys()[p]; if (!e) return null;
  try { return safeStorage.decryptString(Buffer.from(e.data, 'base64')); } catch { return null; }
}
ipcMain.handle('keys:status', () => {
  const k = readKeys(); const out = {};
  for (const p of ['gemini', 'xai']) out[p] = k[p] ? k[p].hint : null;
  return out;
});
ipcMain.handle('keys:set', (_e, { provider, key }) => {
  if (!['gemini', 'xai'].includes(provider)) return { error: 'Layanan tidak dikenal.' };
  if (!safeStorage.isEncryptionAvailable()) return { error: 'Penyimpanan terenkripsi tidak tersedia di sistem ini.' };
  const k = readKeys(); const v = String(key).trim();
  k[provider] = { hint: v.length > 8 ? v.slice(0, 4) + '…' + v.slice(-4) : '••••', data: safeStorage.encryptString(v).toString('base64') };
  fs.mkdirSync(path.dirname(keysFile()), { recursive: true });
  fs.writeFileSync(keysFile(), JSON.stringify(k));
  return { ok: true };
});
ipcMain.handle('keys:delete', (_e, provider) => {
  const k = readKeys(); delete k[provider]; fs.writeFileSync(keysFile(), JSON.stringify(k)); return { ok: true };
});

ipcMain.handle('keys:test', async (_e, provider) => {
  const key = getKey(provider);
  if (!key) return { error: 'Key belum disimpan.' };
  try {
    const r = provider === 'gemini'
      ? await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', { headers: { 'x-goog-api-key': key } })
      : await fetch('https://api.x.ai/v1/models', { headers: { Authorization: 'Bearer ' + key } });
    if (r.ok) return { ok: true };
    return { error: 'HTTP ' + r.status + ([400, 401, 403].includes(r.status) ? ' (key tidak valid atau tidak punya akses)' : '') };
  } catch (e) { return { error: e.message }; }
});

/* ---------- AI video ---------- */
let aiAbort = null;
async function readJson(r) {
  const t = await r.text(); let j = null;
  try { j = JSON.parse(t); } catch { /* bukan JSON */ }
  if (!r.ok) {
    const msg = j && (typeof j.error === 'string' ? j.error : j.error && j.error.message) || t;
    throw new Error('HTTP ' + r.status + ': ' + String(msg).slice(0, 300));
  }
  return j;
}
function findVideo(o) {
  if (!o || typeof o !== 'object') return null;
  if (o.type === 'video' && (o.data || o.uri)) return o;
  for (const v of Object.values(o)) { const r = findVideo(v); if (r) return r; }
  return null;
}
function ticker(label) {
  const t0 = Date.now();
  const id = setInterval(() => send('ai:status', label + ' ' + Math.round((Date.now() - t0) / 1000) + ' dtk'), 1000);
  return () => clearInterval(id);
}

async function genGemini(key, req, img, signal) {
  const base = 'https://generativelanguage.googleapis.com/v1beta';
  send('ai:status', 'Mengirim gambar ke Gemini…');
  const body = {
    model: req.model || 'gemini-omni-1.2-flash',
    input: [
      { type: 'image', data: img.toString('base64'), mime_type: 'image/png' },
      { type: 'text', text: 'Animate this exact image, using it as the first frame with the same framing, composition and details. ' + req.prompt + ' No dialogue.' }
    ],
    response_format: { type: 'video', delivery: 'uri', aspect_ratio: req.aspect, resolution: req.resolution, duration: req.duration + 's' },
    generation_config: { video_config: { task: 'image_to_video' } }
  };
  const stop = ticker('Gemini sedang membuat video…');
  let j;
  try {
    const post = (b) => fetch(base + '/interactions', { method: 'POST', headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' }, body: JSON.stringify(b), signal });
    try { j = await readJson(await post(body)); }
    catch (e) {
      if (!/HTTP 400/.test(e.message) || !/video_config|task|generation_config/i.test(e.message)) throw e;
      delete body.generation_config;
      j = await readJson(await post(body));
    }
  } finally { stop(); }
  const v = findVideo(j);
  if (!v) throw new Error('Gemini tidak mengembalikan video: ' + JSON.stringify(j).slice(0, 300));
  if (v.data) return Buffer.from(v.data, 'base64');
  const id = /files\/([^:/?]+)/.exec(v.uri || '');
  if (id) {
    for (let i = 0; i < 120; i++) {
      send('ai:status', 'Menunggu file video siap…');
      try {
        const fr = await fetch(base + '/files/' + id[1], { headers: { 'x-goog-api-key': key }, signal });
        const fj = await fr.json();
        if (fj.state === 'ACTIVE') break;
        if (fj.state === 'FAILED') throw new Error('Gemini gagal memproses video.');
      } catch (e) { if (e.name === 'AbortError' || /gagal memproses/.test(e.message)) throw e; break; }
      await sleep(5000);
    }
  }
  send('ai:status', 'Mengunduh video…');
  const dl = await fetch(v.uri, { headers: { 'x-goog-api-key': key }, signal });
  if (!dl.ok) throw new Error('Unduh gagal: HTTP ' + dl.status);
  return Buffer.from(await dl.arrayBuffer());
}

async function genGrok(key, req, img, signal) {
  send('ai:status', 'Mengirim gambar ke Grok…');
  const H = { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
  const r = await fetch('https://api.x.ai/v1/videos/generations', {
    method: 'POST', headers: H, signal,
    body: JSON.stringify({
      model: req.model || 'grok-imagine-video-1.5',
      prompt: req.prompt,
      image: { url: 'data:image/png;base64,' + img.toString('base64') },
      duration: req.duration,
      resolution: req.resolution
    })
  });
  const { request_id } = await readJson(r);
  if (!request_id) throw new Error('Grok tidak mengembalikan request_id.');
  const t0 = Date.now();
  for (;;) {
    if (Date.now() - t0 > 15 * 60 * 1000) throw new Error('Waktu tunggu Grok habis (15 menit).');
    await sleep(5000);
    send('ai:status', 'Grok sedang membuat video… ' + Math.round((Date.now() - t0) / 1000) + ' dtk');
    const pr = await fetch('https://api.x.ai/v1/videos/' + request_id, { headers: { Authorization: 'Bearer ' + key }, signal });
    const d = await readJson(pr);
    if (d.status === 'done') {
      if (d.video && d.video.respect_moderation === false) throw new Error('Video diblokir oleh moderasi Grok.');
      send('ai:status', 'Mengunduh video…');
      const dl = await fetch(d.video.url, { signal });
      if (!dl.ok) throw new Error('Unduh gagal: HTTP ' + dl.status);
      return Buffer.from(await dl.arrayBuffer());
    }
    if (d.status === 'failed') throw new Error('Grok gagal: ' + ((d.error && (d.error.message || d.error.code)) || 'tidak diketahui'));
  }
}

ipcMain.handle('ai:generate', async (_e, req) => {
  aiAbort = new AbortController();
  try {
    const key = getKey(req.provider);
    if (!key) throw new Error('API key belum disimpan untuk layanan ini.');
    const img = Buffer.from(req.image);
    const buf = req.provider === 'gemini' ? await genGemini(key, req, img, aiAbort.signal) : await genGrok(key, req, img, aiAbort.signal);
    const dir = path.join(app.getPath('videos'), 'RegionAnimator');
    fs.mkdirSync(dir, { recursive: true });
    let file = path.join(dir, 'klip-' + Date.now() + '.mp4');
    fs.writeFileSync(file, buf);
    if (req.loop) {
      send('ai:status', 'Membuat loop mulus…');
      const out = file.replace(/\.mp4$/, '-loop.mp4');
      await makeLoop(file, out, req.xfade || 1);
      file = out;
    }
    return { ok: true, path: file, bytes: fs.readFileSync(file) };
  } catch (e) {
    const cause = e.cause ? ' (' + (e.cause.code || e.cause.message) + ')' : '';
    return { error: e.name === 'AbortError' ? 'Dibatalkan.' : e.message + cause };
  } finally { aiAbort = null; }
});
ipcMain.handle('ai:cancel', () => { if (aiAbort) aiAbort.abort(); });

/* ---------- file & ekspor ---------- */
ipcMain.handle('file:save', async (_e, { name, bytes, ext }) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: name, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
  if (r.canceled || !r.filePath) return { canceled: true };
  fs.writeFileSync(r.filePath, Buffer.from(bytes));
  return { ok: true, path: r.filePath };
});
ipcMain.handle('audio:pick', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg'] }] });
  return r.canceled ? null : r.filePaths[0];
});
const recs = new Map();
ipcMain.handle('export:pick', async () => {
  const r = await dialog.showSaveDialog(win, { defaultPath: 'animasi.mp4', filters: [{ name: 'MP4', extensions: ['mp4'] }] });
  return r.canceled || !r.filePath ? null : r.filePath;
});
ipcMain.handle('rec:begin', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'regionrec-')), file = path.join(dir, 'rec.webm');
  fs.writeFileSync(file, ''); const id = String(Date.now()) + Math.random().toString(36).slice(2, 6);
  recs.set(id, { dir, file }); return id;
});
ipcMain.handle('rec:chunk', (_e, id, buf) => {
  const r = recs.get(id); if (!r) return false;
  fs.appendFileSync(r.file, Buffer.from(buf)); return true;
});
ipcMain.handle('export:run', async (_e, { recId, webm, outPath, loopSec, fps, totalMin, audioPath }) => {
  let out = outPath;
  if (!out) {
    const r = await dialog.showSaveDialog(win, { defaultPath: 'animasi.mp4', filters: [{ name: 'MP4', extensions: ['mp4'] }] });
    if (r.canceled || !r.filePath) return { canceled: true };
    out = r.filePath;
  }
  const rec = recId ? recs.get(recId) : null;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'regionanim-'));
  const step1 = path.join(tmp, 'loop.mp4');
  const prog = (p) => send('export:progress', p);
  try {
    let src;
    if (rec) src = rec.file;
    else { src = path.join(tmp, 'in.webm'); fs.writeFileSync(src, Buffer.from(webm)); }
    const D = totalMin > 0 ? totalMin * 60 : 0;
    const needStep2 = D > 0 || !!audioPath;
    await runFfmpeg([
      '-y', '-i', src, '-t', String(loopSec),
      '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-r', String(fps),
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-an',
      '-movflags', '+faststart', needStep2 ? step1 : out
    ], loopSec, (p) => prog(needStep2 ? p * 0.5 : p));
    if (needStep2) {
      const total = D > 0 ? D : loopSec;
      const args = ['-y', '-stream_loop', '-1', '-i', step1];
      if (audioPath) args.push('-stream_loop', '-1', '-i', audioPath);
      args.push('-t', String(total), '-map', '0:v');
      if (audioPath) args.push('-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k');
      else args.push('-c:v', 'copy');
      args.push('-movflags', '+faststart', out);
      await runFfmpeg(args, total, (p) => prog(0.5 + p * 0.5));
    }
    prog(1);
    return { ok: true, path: out };
  } catch (e) { return { error: e.message }; }
  finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* abaikan */ }
    if (rec) { try { fs.rmSync(rec.dir, { recursive: true, force: true }); } catch { /* abaikan */ } recs.delete(recId); }
  }
});


/* ---------- Web AI tertanam (Gemini / Grok di dalam aplikasi) ---------- */
// Tampilan web asli (login pakai akun Anda sendiri, tanpa API key). Gambar + prompt dikirim lewat
// clipboard/paste, dan video yang diunduh dari halaman itu otomatis dikirim balik ke area terpilih.
const WEB_PART = 'persist:webai';
const WEB_SITES = {
  gemini: { url: 'https://gemini.google.com/app', lead: 'Using the attached image as the first frame, generate a short video. ' },
  grok: { url: 'https://grok.com/imagine', lead: '' }
};
let webView = null, webSite = null, webPending = null, webHooked = false;
const VIDEO_EXT = /\.(mp4|webm|mov|m4v)$/i;
const webStatus = (t, kind) => send('web:status', { text: t, kind: kind || '' });

function ensureWeb() {
  if (webView && !webView.webContents.isDestroyed()) return webView;
  const ses = session.fromPartition(WEB_PART);
  // Google menolak login jika User-Agent memuat "Electron", jadi dibuat seperti Chrome biasa.
  ses.setUserAgent(ses.getUserAgent().replace(/\sElectron\/\S+/, '').replace(/\sregion-animator\/\S+/i, ''));
  ses.registerPreloadScript({ type: 'frame', filePath: path.join(__dirname, 'web-preload.js') });
  ses.setPermissionRequestHandler((_wc, perm, cb) => cb(['clipboard-sanitized-write', 'fullscreen'].includes(perm)));
  webView = new WebContentsView({ webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false } });
  webView.setVisible(false);
  win.contentView.addChildView(webView);
  const wc = webView.webContents;
  wc.setWindowOpenHandler(({ url }) => { if (/^https:/i.test(url)) wc.loadURL(url); return { action: 'deny' }; });
  if (!webHooked) { webHooked = true; ses.on('will-download', onWebDownload); }
  return webView;
}
function onWebDownload(_e, item) {
  const name = item.getFilename() || 'unduhan';
  const isVid = /^video\//i.test(item.getMimeType() || '') || VIDEO_EXT.test(name);
  const dir = path.join(app.getPath('videos'), 'RegionAnimator');
  fs.mkdirSync(dir, { recursive: true });
  const ext = (/\.[A-Za-z0-9]{2,4}$/.exec(name) || ['.mp4'])[0];
  const file = path.join(dir, 'web-' + Date.now() + ext);
  item.setSavePath(file);
  if (isVid) webStatus('Mengunduh video dari web…', 'busy');
  item.once('done', async (_ev, state) => {
    if (state !== 'completed') { webStatus('Unduhan dibatalkan atau gagal.', 'err'); return; }
    if (!isVid) { webStatus('File "' + name + '" bukan video, tidak dipasang. Tersimpan di ' + file, ''); return; }
    try {
      let out = file;
      const o = webPending;
      let note = '';
      if (o && o.loop) {
        webStatus('Membuat loop mulus…', 'busy');
        try { const lp = file.replace(/\.[^.]+$/, '') + '-loop.mp4'; await makeLoop(file, lp, o.xfade || 1); out = lp; }
        catch (e) { note = ' (loop mulus gagal: ' + e.message.slice(0, 120) + ', dipakai klip asli)'; }
      }
      send('web:clip', { path: out, bytes: fs.readFileSync(out), regionId: o ? o.regionId : null, box: o ? o.box : null, note });
      webPending = null;
    } catch (e) { webStatus('Gagal memproses video: ' + e.message, 'err'); }
  });
}
const toRect = (b) => ({ x: Math.round(b.x), y: Math.round(b.y), width: Math.max(1, Math.round(b.w)), height: Math.max(1, Math.round(b.h)) });
ipcMain.handle('web:show', (_e, { site, bounds }) => {
  if (!WEB_SITES[site]) return { error: 'Situs tidak dikenal.' };
  const v = ensureWeb();
  v.setBounds(toRect(bounds)); v.setVisible(true);
  if (webSite !== site) { webSite = site; v.webContents.loadURL(WEB_SITES[site].url).catch(() => {}); }
  return { ok: true };
});
ipcMain.handle('web:bounds', (_e, b) => { if (webView) webView.setBounds(toRect(b)); });
ipcMain.handle('web:hide', () => { if (webView) webView.setVisible(false); });
ipcMain.handle('web:reload', () => { if (webView && webSite) webView.webContents.loadURL(WEB_SITES[webSite].url).catch(() => {}); });
ipcMain.handle('web:send', async (_e, { image, prompt, autoSubmit, loop, xfade, regionId, box }) => {
  if (!webView || !webSite) return { error: 'Panel web belum dibuka.' };
  const wc = webView.webContents;
  try {
    const img = nativeImage.createFromBuffer(Buffer.from(image));
    if (img.isEmpty()) return { error: 'Gambar kiriman tidak terbaca.' };
    webPending = { loop: !!loop, xfade, regionId, box };
    const text = WEB_SITES[webSite].lead + prompt;
    webStatus('Mengisi gambar dan prompt di halaman web…', 'busy');
    const sel = await wc.executeJavaScript(`(() => {
      const S = ['rich-textarea div[contenteditable="true"]','div.ql-editor[contenteditable="true"]','div[contenteditable="true"][role="textbox"]','textarea','div[contenteditable="true"]'];
      for (const s of S) { const el = document.querySelector(s); if (el && el.getClientRects().length) { el.focus(); return s; } }
      return null; })()`).catch(() => null);
    wc.focus();
    clipboard.writeImage(img);
    wc.paste();
    await sleep(2500);
    wc.insertText(text);
    await sleep(700);
    let msg;
    if (autoSubmit) {
      for (const type of ['keyDown', 'char', 'keyUp']) { wc.sendInputEvent({ type, keyCode: 'Return' }); await sleep(30); }
      msg = 'Gambar dan prompt terkirim ke ' + (webSite === 'gemini' ? 'Gemini' : 'Grok') + '. Tunggu video jadi, lalu klik tombol Unduh di halaman web: video otomatis dipasang di area.';
    } else {
      msg = 'Gambar dan prompt sudah terisi. Tekan Kirim di halaman web, lalu unduh videonya setelah jadi.';
    }
    if (!sel) msg += ' (Kolom prompt tidak terdeteksi otomatis. Bila kosong, klik kolom prompt di web lalu jalankan lagi.)';
    return { ok: true, msg };
  } catch (e) { return { error: e.message }; }
});
// Cadangan: ambil video terbaru dari folder Downloads (mis. diunduh lewat browser biasa).
ipcMain.handle('web:latest', async () => {
  const dir = app.getPath('downloads');
  let best = null;
  try {
    for (const n of fs.readdirSync(dir)) {
      if (!VIDEO_EXT.test(n)) continue;
      const f = path.join(dir, n), st = fs.statSync(f);
      if (Date.now() - st.mtimeMs < 6 * 3600 * 1000 && (!best || st.mtimeMs > best.t)) best = { f, t: st.mtimeMs };
    }
  } catch { /* abaikan */ }
  if (!best) return { error: 'Tidak ada video baru (6 jam terakhir) di folder Downloads.' };
  const o = webPending; webPending = null;
  return { ok: true, path: best.f, bytes: fs.readFileSync(best.f), regionId: o ? o.regionId : null, box: o ? o.box : null };
});

ipcMain.handle('file:reveal', (_e, p) => { shell.showItemInFolder(p); });
/* ---------- uninstall ---------- */
const regQuery = (args) => new Promise((res) => execFile('reg', args, { windowsHide: true }, (e, out) => res(e ? '' : String(out))));
async function findUninstaller() {
  const nsis = path.join(path.dirname(process.execPath), 'Uninstall Region Animator.exe');
  if (fs.existsSync(nsis)) return { nsis };
  const base = '\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall';
  const roots = ['HKCU' + base, 'HKLM' + base, 'HKLM\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall'];
  for (const root of roots) {
    const out = await regQuery(['query', root, '/s', '/f', 'Region Animator', '/d']);
    for (const line of out.split(/\r?\n/)) {
      const k = line.trim(); if (!/^HKEY/i.test(k)) continue;
      const g = /\{[0-9A-Fa-f-]{36}\}$/.exec(k);
      if (g) return { msi: g[0] };
      const o = await regQuery(['query', k, '/v', 'UninstallString']);
      const m = /UninstallString\s+REG_\w+\s+(.+)/.exec(o);
      if (m) return { cmd: m[1].trim() };
    }
  }
  return null;
}
ipcMain.handle('app:uninstall', async () => {
  if (process.platform !== 'win32') return { error: 'Uninstall hanya tersedia di Windows.' };
  if (!app.isPackaged) return { error: 'Aplikasi sedang berjalan dari source (belum diinstal), jadi tidak ada yang di-uninstall.' };
  const c = await dialog.showMessageBox(win, {
    type: 'warning', buttons: ['Uninstall', 'Batal'], defaultId: 1, cancelId: 1, title: 'Uninstall Region Animator',
    message: 'Hapus Region Animator dari komputer ini?', detail: 'Aplikasi akan ditutup, lalu uninstaller dijalankan.'
  });
  if (c.response !== 0) return { canceled: true };
  const u = await findUninstaller();
  if (!u) { shell.openExternal('ms-settings:appsfeatures'); return { ok: true }; }
  if (u.nsis) await shell.openPath(u.nsis);
  else if (u.msi) {
    // Tunggu aplikasi tertutup dulu supaya tidak ada file terpakai, dan tolak permintaan restart.
    spawn('cmd.exe', ['/c', 'ping -n 3 127.0.0.1 >nul & msiexec.exe /x ' + u.msi + ' /norestart REBOOT=ReallySuppress'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  }
  else spawn(u.cmd, [], { shell: true, detached: true, stdio: 'ignore' }).unref();
  setTimeout(() => app.quit(), 800);
  return { ok: true };
});
