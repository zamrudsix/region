# Region Animator v1.9.2

Aplikasi desktop (Electron) untuk menganimasikan **sebagian** gambar, lalu mengekspornya sebagai MP4 loop.

## Alur kerja

1. **Pilih gambar**.
2. **Pilih objek** dengan salah satu alat:
   - **Kotak**: drag persegi.
   - **Lasso**: gambar bebas mengelilingi objek.
   - **Poligon**: klik titik demi titik (klik titik awal, double-click, atau Enter untuk menutup).
   - **Tongkat ajaib**: klik api, langit, atau salju, lalu area dengan warna serupa terpilih otomatis. Atur *toleransi* sesuai kebutuhan.
   - Mode **Baru** (default): tiap seleksi otomatis jadi **area baru**, area lama tetap di tempatnya dengan hasil akhirnya. Mode **Tambah / Kurangi / Ganti** mengubah bentuk area yang sedang dipilih di daftar. Tiap area punya prompt dan animasi sendiri.
   - Area baru langsung diberi **efek langsung** (default Kilau menyapu) sehingga hasilnya terlihat seketika. Ubah lewat "Efek langsung untuk area baru".
3. **Tulis prompt gerakan** (misalnya "api lilin bergoyang natural dan realistis") lalu klik **Animasikan dengan AI**. Aplikasi mengirim gambar objek **beserta konteks sekitarnya** (atur lewat slider *Konteks*) ke Gemini atau Grok.
4. Klip hasil AI dibuat **loop mulus** dan hanya ditampilkan **di dalam bentuk seleksi**. Gerakan lain yang dibuat AI di luar objek tidak ikut terlihat.
5. Tanpa AI: pakai efek bawaan **Salju / Hujan / Kilau** (juga terbatas pada bentuk seleksi) atau klip buatan sendiri.
6. **Render MP4**. Isi "Durasi total" untuk mengulang loop sampai berjam-jam, dan tambahkan audio bila perlu.

## Jalankan langsung di Gemini / Grok web (tanpa API key)

Tab **Gemini web** dan **Grok web** di atas kanvas menampilkan situs aslinya di dalam aplikasi (seperti tampilan web Gemini/Grok), memakai langganan akun Anda sendiri.

1. Buka tab **Gemini web** atau **Grok web**, login sekali (sesi tersimpan).
2. Buat area (mis. mata, telinga) dan tulis prompt tiap area, lalu klik **▶ Jalankan di web**. Aplikasi mengisi gambar objek + prompt dan menekan Enter (bisa dimatikan lewat "Kirim otomatis").
3. Setelah video jadi, klik **Unduh** di halaman web. Video **otomatis dipasang** di area itu, dijadikan loop mulus, dan hanya bergerak di dalam bentuk seleksi.
4. Banner menawarkan **Lanjut: Area berikutnya** untuk area lain yang sudah punya prompt (mata, lalu telinga, dst).
5. Cadangan: tombol **Ambil video terbaru dari Downloads** bila video diunduh di luar aplikasi.

Catatan: pengisian otomatis meniru paste dan Enter, sehingga bisa perlu penyesuaian bila Google/xAI mengubah tampilan situs. Bila kolom prompt tak terdeteksi, klik kolom prompt di web lalu jalankan lagi. Passkey/security key dimatikan di panel web (supaya tidak muncul jendela Windows Security), jadi login Google memakai email + password; akun yang hanya bisa masuk dengan security key tidak cocok untuk panel ini. Login Google di jendela tertanam juga bisa ditolak Google; bila terjadi, pakai Grok atau cara manual "Simpan gambar kiriman + salin prompt".

## Layanan AI yang didukung

| Layanan | Model | Catatan |
|---|---|---|
| Google Gemini | `gemini-omni-1.2-flash` | **Butuh akun berbayar** (Free Tier mengembalikan error 429, limit 0). Endpoint `v1beta/interactions`. Model Veo 3.1 Preview sudah dimatikan Google pada 22 Okt 2026. Rasio output 16:9 atau 9:16. |
| xAI Grok | `grok-imagine-video-1.5`, `grok-imagine-video-1.5-lite` | Endpoint `v1/videos/generations`. Rasio output mengikuti gambar crop. |

- API key disimpan **terenkripsi** (Windows DPAPI lewat `safeStorage`) di folder data aplikasi dan tidak pernah dikirim ke jendela antarmuka.
- Klip hasil AI juga disimpan di `Videos\RegionAnimator` sehingga bisa dipakai ulang lewat "Atau pakai klip sendiri".
- Setiap generate memakai **kredit API milik Anda**. Gemini dan Grok bisa mensyaratkan akun berbayar. Claude (Anthropic) tidak membuat video, jadi tidak termasuk.

## Gemini Pro vs API key

Langganan **Google AI Pro/Ultra** tidak otomatis membuat API key berbayar. API key baru mulai di **Free Tier**, dan model video Gemini Omni tidak tersedia di sana (error 429, limit 0). Pilihan:

1. **Manual dengan langganan Pro** (tanpa biaya API): klik **Simpan gambar kiriman + salin prompt**, upload gambar dan tempel prompt di gemini.google.com atau aistudio.google.com, unduh videonya, lalu klik **Pakai klip sendiri**. Klip otomatis dipasang di posisi dan bentuk seleksi.
2. **Aktifkan billing API**: aistudio.google.com → API keys → **Set up billing** (tautkan akun Cloud Billing, prepay minimal $5). Setelah itu key bisa dipakai langsung dari aplikasi.
3. Pakai **Grok** atau **efek bawaan** yang gratis.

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

- `RegionAnimator-Setup-1.9.2-x64.exe` — installer dengan wizard: pilih **untuk semua pengguna / hanya saya**, lalu **pilih folder instalasi** (tombol Browse).
- `RegionAnimator-1.9.2-x64.msi` — pembungkus MSI yang menjalankan wizard yang sama (cocok untuk deployment Group Policy/Intune). Untuk instalasi senyap ke folder tertentu, set `msiWrapped.wrappedInstallerArgs` di `package.json`, misalnya `"/S /D=C:\\Apps\\RegionAnimator"`.

> MSI native bawaan electron-builder tidak punya halaman pilih folder, karena itu target `msi` diganti `msi-wrapped`.

### API key

Klik tombol **⚙ API Key & Pengaturan** di kiri atas aplikasi, tempel key Gemini (aistudio.google.com/apikey) dan/atau Grok (console.x.ai), lalu **Simpan** dan **Tes koneksi**. Key disimpan terenkripsi (Windows DPAPI).

### Uninstall

- Dari dalam aplikasi: **⚙ API Key & Pengaturan → Uninstall Region Animator…** (aplikasi menutup diri lalu menjalankan uninstaller bawaan).
- Dari Windows: **Settings → Apps → Installed apps → Region Animator → Uninstall**.
- Lewat terminal untuk MSI: `msiexec /x RegionAnimator-1.9.2-x64.msi /norestart REBOOT=ReallySuppress` (tanpa restart).
- Uninstall dari dalam aplikasi menutup aplikasi dulu, lalu menjalankan uninstaller dengan opsi tanpa restart.
- Installer NSIS membuat `Uninstall Region Animator.exe` di folder instalasi dan ikut menghapus data aplikasi (termasuk API key). Pada MSI, data di `%APPDATA%\region-animator` tetap tersisa dan bisa dihapus manual.

## Build otomatis di GitHub

1. Upload seluruh isi folder ke repo (jangan upload `node_modules`).
2. Tab **Actions** → **Build Windows** → **Run workflow**, hasil ada di *Artifacts*.
3. Atau buat rilis dengan tag:

```bash
git tag v1.9.2
git push origin v1.9.2
```

File `.msi` dan `.exe` otomatis terlampir di halaman **Releases**.

## Struktur

```
src/main.js       Electron: API Gemini/Grok, panel web tertanam, ffmpeg, penyimpanan key, dialog
src/preload.js    jembatan aman ke renderer
src/renderer.js   crop, efek, komposit, perekaman canvas, panel AI
src/index.html    antarmuka
src/styles.css    tema gelap-emas
.github/workflows/build.yml   build MSI + EXE otomatis
```

## Efek bawaan (gratis, tanpa API)

Semua efek berulang sempurna per "panjang loop" dan hanya tampil di dalam bentuk seleksi. Atur **Kekuatan efek** dan **Kecepatan** per area.

| Kategori | Efek |
|---|---|
| Api & cahaya | Api / lilin bergoyang, Cahaya hangat berkedip, Bara api naik, Neon menyala (glow), Warna neon berganti, Bintang berkelip, Kunang-kunang, Kilau menyapu, Denyut cahaya, Kilau debu |
| Alam | Pohon / rumput / daun bergoyang, Daun berjatuhan, Awan / langit bergeser, Air beriak, Asap / kabut naik, Salju, Hujan |
| Benda & makhluk | Bendera / kain berkibar, Ayunan (lampu gantung, liontin), Napas / denyut lembut, Kedip mata |

Tips: **api lilin**: seleksi nyala api plus sedikit ruang kosong di atasnya. **Pohon**: seleksi dari tajuk sampai pangkal batang (pangkal diam, ujung bergoyang). **Bendera**: tiang di sisi kiri seleksi.

## Pintasan mouse dan keyboard

| Aksi | Fungsi |
|---|---|
| Seret kiri | Gambar seleksi dengan alat yang dipilih (Kotak / Lasso / Poligon) |
| Klik 2× | Tongkat ajaib di titik itu (alat Poligon: menutup bentuk) |
| Ctrl + klik | Tongkat ajaib (tanpa ganti alat) |
| Ctrl + seret | Lasso bebas (tanpa ganti alat) |
| Shift + seleksi | Tambahkan ke area aktif |
| Alt + seleksi | Kurangi dari area aktif |
| Klik biasa pada area (alat Kotak/Lasso) | Pilih area itu |
| Klik kanan | Hapus titik poligon terakhir |
| Enter / Esc / Delete | Tutup poligon / batal / hapus area aktif |

## Kedip mata

Pilih efek **Kedip mata** (gratis, tanpa API) pada area mata: kelopak menutup dan membuka beberapa kali per loop dengan jeda acak natural. Seleksi tiap mata sendiri dengan Lasso yang rapat. Atur **Tutupan kelopak** sesuai kebutuhan. Untuk hasil lebih realistis gunakan AI dengan contoh prompt **Mata berkedip natural** (Konteks otomatis dinaikkan supaya AI melihat wajah utuh).

## Panjang loop dan durasi

- **Panjang loop** bisa detik atau menit (maks 10 menit). Perekaman real-time dan ditulis langsung ke disk, jadi loop menitan tidak memenuhi memori.
- Kecepatan efek tetap natural pada loop panjang.
- **Durasi total** (hingga 24 jam) mengulang loop lewat ffmpeg dengan cepat tanpa merekam ulang. Untuk video berjam-jam, pakai loop pendek.

## Catatan

- Render memakai perekaman canvas real-time (durasi = panjang loop), lalu ffmpeg mengonversi ke MP4 H.264. Jangan minimize jendela saat merekam.
- Windows SmartScreen bisa memperingatkan karena aplikasi belum ditandatangani. Pilih *More info → Run anyway*.
