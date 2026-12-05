const { app, BrowserWindow, Menu, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');

let ffmpegPath = require('ffmpeg-static');
if (ffmpegPath) ffmpegPath = ffmpegPath.replace('app.asar', 'app.asar.unpacked');

let win;
function createWindow() {
  win = new BrowserWindow({
    width: 1500,
    height: 900,
    minWidth: 1000,
    minHeight: 640,
    backgroundColor: '#0a0a0b',
    title: 'Region Animator',
    icon: path.join(__dirname, '..', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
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

const send = (p) => { if (win && !win.isDestroyed()) win.webContents.send('export:progress', p); };

/* ---------- ffmpeg ---------- */
function runFfmpeg(args, totalSec, onPct) {
  return new Promise((resolve, reject) => {
    if (!ffmpegPath) return reject(new Error('ffmpeg tidak ditemukan. Jalankan "npm install".'));
    const p = spawn(ffmpegPath, ['-progress', 'pipe:1', '-nostats', ...args], { windowsHide: true });
    let err = '';
    p.stdout.on('data', (d) => {
      let t = null;
      for (const m of String(d).matchAll(/out_time_us=(\d+)/g)) t = Number(m[1]) / 1e6;
      if (t != null && totalSec > 0) onPct(Math.min(1, t / totalSec));
    });
    p.stderr.on('data', (d) => { err = (err + d).slice(-1500); });
    p.on('error', (e) => reject(e));
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err.trim() || 'ffmpeg gagal (kode ' + code + ')'))));
  });
}

/* ---------- IPC ---------- */
ipcMain.handle('file:save', async (_e, { name, bytes, ext }) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: name, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
  if (r.canceled || !r.filePath) return { canceled: true };
  fs.writeFileSync(r.filePath, Buffer.from(bytes));
  return { ok: true, path: r.filePath };
});

ipcMain.handle('audio:pick', async () => {
  const r = await dialog.showOpenDialog(win, {
    properties: ['openFile'],
    filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg'] }]
  });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('export:run', async (_e, { webm, loopSec, fps, totalMin, audioPath }) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: 'animasi.mp4', filters: [{ name: 'MP4', extensions: ['mp4'] }] });
  if (r.canceled || !r.filePath) return { canceled: true };
  const out = r.filePath;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'regionanim-'));
  const inWebm = path.join(tmp, 'in.webm');
  const step1 = path.join(tmp, 'loop.mp4');
  try {
    fs.writeFileSync(inWebm, Buffer.from(webm));
    const D = totalMin > 0 ? totalMin * 60 : 0;
    const needStep2 = D > 0 || !!audioPath;
    await runFfmpeg([
      '-y', '-i', inWebm, '-t', String(loopSec),
      '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-r', String(fps),
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-an',
      '-movflags', '+faststart', needStep2 ? step1 : out
    ], loopSec, (p) => send(needStep2 ? p * 0.5 : p));
    if (needStep2) {
      const total = D > 0 ? D : loopSec;
      const args = ['-y', '-stream_loop', '-1', '-i', step1];
      if (audioPath) args.push('-stream_loop', '-1', '-i', audioPath);
      args.push('-t', String(total), '-map', '0:v');
      if (audioPath) args.push('-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k');
      else args.push('-c:v', 'copy');
      args.push('-movflags', '+faststart', out);
      await runFfmpeg(args, total, (p) => send(0.5 + p * 0.5));
    }
    send(1);
    return { ok: true, path: out };
  } catch (e) {
    return { error: e.message };
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* abaikan */ }
  }
});

ipcMain.handle('file:reveal', (_e, p) => { shell.showItemInFolder(p); });
ipcMain.handle('open:external', (_e, url) => {
  if (/^https:\/\//i.test(url)) return shell.openExternal(url);
});
