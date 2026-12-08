# Kehadiran Kelab Kelas Kemahiran al-Quran

Aplikasi web ringkas untuk mengurus senarai murid dan merekod kehadiran bagi 12 perjumpaan. Tarikh setiap sesi boleh ditetapkan dalam Tetapan dan disimpan pada tab `Tetapan` Google Sheets. Dashboard menunjukkan bilangan hadir, tidak hadir dan rekod yang belum lengkap.

## Jalankan aplikasi

```powershell
python -m http.server 8000
```

Buka `http://localhost:8000`. Aplikasi ini juga boleh dipasang sebagai PWA melalui banner pemasangan dalam pelayar yang menyokongnya; pemasangan memerlukan HTTPS atau `localhost`. Pada iOS, gunakan **Add to Home Screen** daripada menu kongsi Safari. Google Sheets ialah pangkalan data utama; sambungan internet diperlukan untuk log masuk, membaca dan menyimpan data.

## Sambung ke Google Sheets

1. Buka Google Sheet anda, kemudian pilih **Extensions > Apps Script**.
2. Gantikan kandungan editor dengan `Code.gs` dalam repositori ini. Tambah fail HTML bernama `AdminAccountDialog` dan salin kandungan daripada `AdminAccountDialog.html`.
3. Pilih fungsi `sediakan` dalam editor Apps Script dan tekan **Run** untuk menyediakan tab `Kehadiran`, `Senarai`, `Log`, `Tetapan`, `Akaun`, dan `SesiLogMasuk`.
4. Dalam **Project Settings > Script Properties**, tambah `ALLOWED_EMAILS` dengan senarai e-mel pengguna yang dibenarkan dan `ADMIN_EMAILS` dengan e-mel pentadbir Google Sheet, kedua-duanya dipisahkan koma. Tanpa `ALLOWED_EMAILS`, semua log masuk ditolak; tanpa `ADMIN_EMAILS`, tiada akaun boleh diwujudkan melalui menu.
5. Muat semula Google Sheet menggunakan akaun dalam `ADMIN_EMAILS`. Guna menu **Kelab al-Quran > Tambah akaun dibenarkan** untuk mencipta akaun bagi alamat dalam `ALLOWED_EMAILS`. Pendaftaran daripada skrin log masuk telah ditutup.
6. Pilih **Deploy > New deployment**, jenis **Web app**, tetapkan **Execute as: Me** dan akses **Anyone**. Akses ke data tetap memerlukan akaun berallowlist dan sesi yang sah.
7. Frontend dipinkan kepada deployment Apps Script sedia ada. Jika deployment ID berubah, kemas kini `TRUSTED_SCRIPT_URL` dalam `app-core.js` dan deploy semula frontend; URL endpoint tidak lagi boleh diubah dalam aplikasi.

Tab `Tetapan` akan diwujudkan secara automatik juga apabila aplikasi meminta data tetapan. Tab ini mengandungi 12 sesi dan tarikh dalam format tarikh Google Sheets dengan pemilih kalendar. Selepas mengubah `Code.gs`, deploy versi baharu pada deployment yang sama (**Manage deployments > Edit > New version > Deploy**).

## Akaun e-mel

Log masuk menggunakan tab Google Sheets `Akaun` dan `SesiLogMasuk`. Server hanya menerima e-mel dalam Script Property `ALLOWED_EMAILS`; senarai kosong atau e-mel yang dikeluarkan akan menolak log masuk dan membatalkan sesi sedia ada. Hanya pentadbir dalam `ADMIN_EMAILS` boleh mencipta akaun melalui menu Google Sheet. Kata laluan disimpan sebagai hash PBKDF2 bersalt; kata laluan asal tidak ditulis ke Sheet. Secara lalai, token sesi disimpan dalam sesi tab pelayar dan sah 24 jam. Jika **Kekal log masuk** dipilih, token disimpan pada peranti dan sah sehingga 30 hari; jangan gunakan pilihan ini pada peranti berkongsi dan log keluar selepas selesai. Sheet hanya menyimpan hash token. Semua akaun yang diluluskan berkongsi akses data aplikasi; gunakan allowlist hanya untuk kakitangan yang dipercayai. Aliran ini tidak mengesahkan pemilikan alamat e-mel dan belum menyediakan tetapan semula kata laluan.

Selepas mengubah `Code.gs`, terbitkan versi baharu pada deployment Apps Script yang sama (**Manage deployments > Edit > New version > Deploy**). Jalankan semula `npm run build:vercel` sebelum deploy Vercel.

## Cara merekod kehadiran

1. Buka **Murid**, tambah nama dan kelas, atau muat senarai daripada tab `Senarai`, kemudian simpan senarai.
2. Tekan **Daftar wajah** pada murid dan ambil sekurang-kurangnya 3 sampel. Kamera memproses video pada peranti; tiada gambar disimpan.
3. Buka **Tetapan**, masukkan tarikh untuk 12 sesi dan simpan ke Sheets.
4. Buka **Kehadiran**, pilih sesi dan tekan **Imbas wajah**. Nama padanan stabil disenaraikan untuk semakan guru; sahkan nama yang betul untuk merekodkan kehadiran.
5. Semak status dan tekan **Simpan ke Google Sheets**. Kehadiran manual masih boleh digunakan; status semua murid dalam tapisan mesti lengkap.
6. Buka **Dashboard** untuk melihat ringkasan. Tekan butang segar semula untuk memuat rekod terkini.

## Struktur Google Sheets

| Tab | Kandungan |
|---|---|
| `Kehadiran` | Rekod setiap murid mengikut sesi, tarikh, kelas dan status. |
| `Senarai` | Nama, kelas, ID murid dan templat angka wajah di lajur D. |
| `Tetapan` | 12 sesi dan tarikh perjumpaan. |
| `Log` | Sejarah hantaran dan perubahan status. |
| `Akaun` | E-mel, salt, hash kata laluan dan bilangan iterasi; tiada kata laluan teks biasa. |
| `SesiLogMasuk` | Hash token sesi dan waktu tamat; token mentah tidak disimpan dalam Sheet. |
| `Jadual <kelas>` | Ringkasan kehadiran setiap kelas yang dijana selepas rekod dihantar. |

Templat wajah ialah data biometrik sensitif. Semua akaun berdaftar berkongsi Sheet yang sama dan dapat mengaksesnya melalui aplikasi. Dapatkan kebenaran sekolah dan penjaga, hadkan perkongsian Sheet, dan padam templat apabila tidak lagi diperlukan. Sistem tidak menyediakan pengesanan liveness; guru perlu memerhati murid semasa mengimbas. Data wajah lama yang hanya tersimpan setempat tidak dimuat secara automatik.

## Semakan

```powershell
npm test
npm run build
```
