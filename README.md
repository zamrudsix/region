# Region Animator

Aplikasi desktop (Electron) untuk menganimasikan **sebagian** gambar:

1. Pilih gambar, lalu drag untuk crop area (misalnya jendela bersalju).
2. Simpan crop, upload ke Gemini / Grok / Veo dengan prompt bawaan, lalu unduh klip animasinya.
3. Upload klip itu kembali. Klip menempel di posisi crop dengan tepi halus.
4. Tanpa AI: pakai efek bawaan **Salju / Hujan / Kilau** yang berulang mulus.
5. Render **MP4**. Isi "Durasi total" untuk mengulang loop sampai berjam-jam (tanpa encode ulang), dan bisa ditambah audio musik.

## Jalankan dari source

Butuh [Node.js](https://nodejs.org) 20+.

```bash
npm install
npm start
```

## Bangun aplikasi Windows (.exe)

Lokal:

```bash
npm run dist
```

Hasil ada di folder `release/` (installer NSIS + versi portable).

## Build otomatis di GitHub

1. Upload seluruh isi folder ini ke repo GitHub (jangan upload `node_modules`).
2. Buka tab **Actions** → **Build Windows** → **Run workflow**. Hasilnya ada di bagian *Artifacts*.
3. Atau buat rilis dengan tag:

```bash
git tag v1.0.0
git push origin v1.0.0
```

File `.exe` otomatis terlampir di halaman **Releases**.

## Struktur

```
src/main.js       proses utama Electron, ffmpeg, dialog file
src/preload.js    jembatan aman ke renderer
src/renderer.js   crop, efek, komposit, perekaman canvas
src/index.html    antarmuka
src/styles.css    tema gelap-emas
.github/workflows/build.yml   build Windows otomatis
```

## Catatan

- Render memakai perekaman canvas real-time (durasi = panjang loop), lalu ffmpeg mengonversi ke MP4 H.264. Jangan minimize jendela saat merekam.
- Efek bawaan periodik tepat pada "panjang loop", jadi sambungan antar-ulangan tidak terlihat. Untuk klip AI, kualitas sambungan bergantung pada klipnya (minta "seamless loop" di prompt).
- Windows SmartScreen bisa memperingatkan karena aplikasi belum ditandatangani. Pilih *More info → Run anyway*.
