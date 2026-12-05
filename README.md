# Kehadiran Kelab Kelas Kemahiran al-Quran

Aplikasi web ringkas untuk mengurus senarai murid dan merekod kehadiran bagi 12 perjumpaan. Tarikh setiap sesi boleh ditetapkan dalam Tetapan dan disimpan pada tab `Tetapan` Google Sheets. Dashboard menunjukkan bilangan hadir, tidak hadir dan rekod yang belum lengkap.

## Jalankan aplikasi

```powershell
python -m http.server 8000
```

Buka `http://localhost:8000`. Aplikasi ini juga boleh dipasang sebagai PWA. Google Sheets ialah pangkalan data utama; sambungan internet diperlukan untuk log masuk, membaca dan menyimpan data.

## Sambung ke Google Sheets

1. Buka Google Sheet anda, kemudian pilih **Extensions > Apps Script**.
2. Gantikan kandungan editor dengan `Code.gs` dalam repositori ini dan simpan.
3. Pilih fungsi `sediakan` dalam editor Apps Script dan tekan **Run** untuk menyediakan tab `Kehadiran`, `Senarai`, `Log`, `Tetapan`, `Akaun`, dan `SesiLogMasuk`.
4. Pilih **Deploy > New deployment**, jenis **Web app**, tetapkan **Execute as: Me** dan akses **Anyone**. Endpoint mengesahkan sesi akaun sebelum membenarkan akses ke data.
5. URL Web App sedia ada telah dipraisi pada skrin log masuk. Jika menggunakan deployment lain, buka **Tetapan sambungan Google Sheets** dan masukkan URL `/exec` baharu.

Tab `Tetapan` akan diwujudkan secara automatik juga apabila aplikasi meminta data tetapan. Tab ini mengandungi 12 sesi dan tarikh dalam format tarikh Google Sheets dengan pemilih kalendar. Selepas mengubah `Code.gs`, deploy versi baharu pada deployment yang sama (**Manage deployments > Edit > New version > Deploy**).

## Akaun e-mel

Pendaftaran dan log masuk menggunakan tab Google Sheets `Akaun` dan `SesiLogMasuk`. Kata laluan disimpan sebagai hash PBKDF2 bersalt; kata laluan asal tidak ditulis ke Sheet. Token sesi mentah hanya disimpan dalam sesi tab pelayar, manakala Sheet menyimpan hash token dengan tempoh sah 24 jam. Pendaftaran terbuka; semua akaun berkongsi dan boleh mengubah data murid serta kehadiran dalam Sheet yang sama. Aliran ini tidak mengesahkan pemilikan alamat e-mel dan belum menyediakan tetapan semula kata laluan.

Selepas mengubah `Code.gs`, terbitkan versi baharu pada deployment Apps Script yang sama (**Manage deployments > Edit > New version > Deploy**). Jalankan semula `npm run build:vercel` sebelum deploy Vercel.

## Cara merekod kehadiran

1. Buka **Murid**, tambah nama dan kelas, atau muat senarai daripada tab `Senarai`.
2. Simpan senarai murid ke Google Sheets.
3. Buka **Tetapan**, masukkan tarikh untuk 12 sesi dan simpan ke Sheets.
4. Buka **Kehadiran**, pilih sesi dan tandakan setiap murid sebagai **Hadir** atau **Tidak hadir**. Gunakan **Tandakan semua hadir** apabila sesuai.
5. Simpan ke Google Sheets. Status bagi semua murid dalam tapisan kelas yang dipilih mesti ditandakan sebelum disimpan.
6. Buka **Dashboard** untuk melihat ringkasan 12 sesi. Tekan butang segar semula untuk memuat rekod terkini.

## Struktur Google Sheets

| Tab | Kandungan |
|---|---|
| `Kehadiran` | Rekod setiap murid mengikut sesi, tarikh, kelas dan status. |
| `Senarai` | Nama murid, kelas dan ID murid. |
| `Tetapan` | 12 sesi dan tarikh perjumpaan. |
| `Log` | Sejarah hantaran dan perubahan status. |
| `Akaun` | E-mel, salt, hash kata laluan dan bilangan iterasi; tiada kata laluan teks biasa. |
| `SesiLogMasuk` | Hash token sesi dan waktu tamat; token mentah tidak disimpan dalam Sheet. |
| `Jadual <kelas>` | Ringkasan kehadiran setiap kelas yang dijana selepas rekod dihantar. |

Semua pemprosesan pengecaman wajah telah dikeluarkan daripada aliran aplikasi. Data lama yang hanya tersimpan setempat tidak dimuat secara automatik; selaraskan rekod itu ke Google Sheets menggunakan versi aplikasi lama sebelum bertukar kepada versi ini.

## Semakan

```powershell
npm test
npm run build
```
