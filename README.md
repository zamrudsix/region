# Region Animator v1.5.1

Aplikasi desktop (Electron) untuk menganimasikan **sebagian** gambar, lalu mengekspornya sebagai MP4 loop.

## Alur kerja

1. **Pilih gambar**.
2. **Pilih objek** dengan salah satu alat:
   - **Kotak**: drag persegi.
   - **Lasso**: gambar bebas mengelilingi objek.
   - **Poligon**: klik titik demi titik (klik titik awal, double-click, atau Enter untuk menutup).
   - **Tongkat ajaib**: klik api, langit, atau salju, lalu area dengan warna serupa terpilih otomatis. Atur *toleransi* sesuai kebutuhan.
   - Mode **Ganti / Tambah / Kurangi** untuk merapikan seleksi. Tombol **+ Area baru** untuk objek berikutnya. Tiap area punya prompt dan animasi sendiri.
3. **Tulis prompt gerakan** (misalnya "api lilin bergoyang natural dan realistis") lalu klik **Animasikan dengan AI**. Aplikasi mengirim gambar objek **beserta konteks sekitarnya** (atur lewat slider *Konteks*) ke Gemini atau Grok.
4. Klip hasil AI dibuat **loop mulus** dan hanya ditampilkan **di dalam bentuk seleksi**. Gerakan lain yang dibuat AI di luar objek tidak ikut terlihat.
5. Tanpa AI: pakai efek bawaan **Salju / Hujan / Kilau** (juga terbatas pada bentuk seleksi) atau klip buatan sendiri.
6. **Render MP4**. Isi "Durasi total" untuk mengulang loop sampai berjam-jam, dan tambahkan audio bila perlu.

## Layanan AI yang didukung

| Layanan | Model | Catatan |
|---|---|---|
| Google Gemini | `gemini-omni-1.2-flash` | **Butuh akun berbayar** (Free Tier mengembalikan error 429, limit 0). Endpoint `v1beta/interactions`. Model Veo 3.1 Preview sudah dimatikan Google pada 22 Okt 2026. Rasio output 16:9 atau 9:16. |
| xAI Grok | `grok-imagine-video-1.5`, `grok-imagine-video-1.5-lite` | Endpoint `v1/videos/generations`. Rasio output mengikuti gambar crop. |

- API key disimpan **terenkripsi** (Windows DPAPI lewat `safeStorage`) di folder data aplikasi dan tidak pernah dikirim ke jendela antarmuka.
- Klip hasil AI juga disimpan di `Videos\RegionAnimator` sehingga bisa dipakai ulang lewat "Atau pakai klip sendiri".
- Setiap generate memakai **kredit API milik Anda**. Gemini dan Grok bisa mensyaratkan akun berbayar. Claude (Anthropic) tidak membuat video, jadi tidak termasuk.

## Jalankan dari source

Butuh [Node.js](https://nodejs.org) 20+.

```bash
npm install
npm start
```

## Bangun installer Windows

```bash
npm run dist
```

Hasil di folder `release/`:

- `RegionAnimator-Setup-1.5.1-x64.exe` — installer dengan wizard: pilih **untuk semua pengguna / hanya saya**, lalu **pilih folder instalasi** (tombol Browse).
- `RegionAnimator-1.5.1-x64.msi` — pembungkus MSI yang menjalankan wizard yang sama (cocok untuk deployment Group Policy/Intune). Untuk instalasi senyap ke folder tertentu, set `msiWrapped.wrappedInstallerArgs` di `package.json`, misalnya `"/S /D=C:\\Apps\\RegionAnimator"`.

> MSI native bawaan electron-builder tidak punya halaman pilih folder, karena itu target `msi` diganti `msi-wrapped`.

### API key

Klik tombol **⚙ API Key & Pengaturan** di kiri atas aplikasi, tempel key Gemini (aistudio.google.com/apikey) dan/atau Grok (console.x.ai), lalu **Simpan** dan **Tes koneksi**. Key disimpan terenkripsi (Windows DPAPI).

### Uninstall

- Dari dalam aplikasi: **⚙ API Key & Pengaturan → Uninstall Region Animator…** (aplikasi menutup diri lalu menjalankan uninstaller bawaan).
- Dari Windows: **Settings → Apps → Installed apps → Region Animator → Uninstall**.
- Lewat terminal untuk MSI: `msiexec /x RegionAnimator-1.5.1-x64.msi`.
- Installer NSIS membuat `Uninstall Region Animator.exe` di folder instalasi dan ikut menghapus data aplikasi (termasuk API key). Pada MSI, data di `%APPDATA%\region-animator` tetap tersisa dan bisa dihapus manual.

## Build otomatis di GitHub

1. Upload seluruh isi folder ke repo (jangan upload `node_modules`).
2. Tab **Actions** → **Build Windows** → **Run workflow**, hasil ada di *Artifacts*.
3. Atau buat rilis dengan tag:

```bash
git tag v1.5.1
git push origin v1.5.1
```

File `.msi` dan `.exe` otomatis terlampir di halaman **Releases**.

## Struktur

```
src/main.js       Electron: API Gemini/Grok, ffmpeg, penyimpanan key, dialog
src/preload.js    jembatan aman ke renderer
src/renderer.js   crop, efek, komposit, perekaman canvas, panel AI
src/index.html    antarmuka
src/styles.css    tema gelap-emas
.github/workflows/build.yml   build MSI + EXE otomatis
```

## Catatan

- Render memakai perekaman canvas real-time (durasi = panjang loop), lalu ffmpeg mengonversi ke MP4 H.264. Jangan minimize jendela saat merekam.
- Windows SmartScreen bisa memperingatkan karena aplikasi belum ditandatangani. Pilih *More info → Run anyway*.
