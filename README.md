# Region Animator v1.1.0

Aplikasi desktop (Electron) untuk menganimasikan **sebagian** gambar, lalu mengekspornya sebagai MP4 loop.

## Alur kerja

1. **Pilih gambar**, lalu drag untuk crop area yang mau digerakkan (misalnya jendela bersalju).
2. **Animasi otomatis via API**: pilih layanan (Google Gemini atau xAI Grok), simpan API key, tulis prompt, lalu klik **Animasikan crop dengan AI**.
3. Klip hasil AI otomatis dibuat **loop mulus** (crossfade ujung ke awal) dan menempel di posisi crop dengan tepi halus.
4. Tanpa AI: pakai efek bawaan **Salju / Hujan / Kilau** yang berulang sempurna.
5. **Render MP4**. Isi "Durasi total" untuk mengulang loop sampai berjam-jam, dan tambahkan audio musik bila perlu.

## Layanan AI yang didukung

| Layanan | Model | Catatan |
|---|---|---|
| Google Gemini | `gemini-omni-1.2-flash` | Endpoint `v1beta/interactions`. Model Veo 3.1 Preview sudah dimatikan Google pada 22 Okt 2026. Rasio output 16:9 atau 9:16. |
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

- `RegionAnimator-1.1.0-x64.msi` — installer **MSI**
- `RegionAnimator-Setup-1.1.0-x64.exe` — installer NSIS (alternatif)

### Uninstall

- Windows: **Settings → Apps → Installed apps → Region Animator → Uninstall**.
- Atau klik tautan **Hapus aplikasi (Uninstall)…** di bagian bawah panel aplikasi.
- Atau lewat terminal: `msiexec /x RegionAnimator-1.1.0-x64.msi`.
- Installer NSIS juga membuat `Uninstall Region Animator.exe` di folder instalasi dan menghapus data aplikasi (termasuk API key) saat uninstall. Pada MSI, data di `%APPDATA%\region-animator` tetap tersisa dan bisa dihapus manual.

## Build otomatis di GitHub

1. Upload seluruh isi folder ke repo (jangan upload `node_modules`).
2. Tab **Actions** → **Build Windows** → **Run workflow**, hasil ada di *Artifacts*.
3. Atau buat rilis dengan tag:

```bash
git tag v1.1.0
git push origin v1.1.0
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
