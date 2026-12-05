# Kehadiran Kelab Kelas Kemahiran al-Quran

Aplikasi web ringkas untuk mengurus senarai murid dan merekod kehadiran bagi 12 perjumpaan. Tarikh setiap sesi boleh ditetapkan dalam Tetapan dan disimpan pada tab `Tetapan` Google Sheets. Dashboard menunjukkan bilangan hadir, tidak hadir dan rekod yang belum lengkap.

## Jalankan aplikasi

```powershell
python -m http.server 8000
```

Buka `http://localhost:8000`. Aplikasi ini juga boleh dipasang sebagai PWA. Rekod setempat disimpan pada peranti; sambungan internet diperlukan untuk menyegerak dengan Google Sheets.

## Sambung ke Google Sheets

1. Buka Google Sheet anda, kemudian pilih **Extensions > Apps Script**.
2. Gantikan kandungan editor dengan `Code.gs` dalam repositori ini dan simpan.
3. Pilih fungsi `sediakan` dalam editor Apps Script dan tekan **Run** untuk menyediakan tab `Kehadiran`, `Senarai`, `Log`, dan `Tetapan`.
4. Pilih **Deploy > New deployment**, jenis **Web app**, tetapkan **Execute as: Me** dan akses mengikut polisi sekolah.
5. URL Web App sedia ada telah dipraisi dalam aplikasi. Jika menggunakan deployment lain, masukkan URL `/exec` baharu di **Tetapan > Google Sheets**.

Tab `Tetapan` akan diwujudkan secara automatik juga apabila aplikasi meminta data tetapan. Tab ini mengandungi 12 sesi dan tarikh dalam format tarikh Google Sheets dengan pemilih kalendar. Selepas mengubah `Code.gs`, deploy versi baharu pada deployment yang sama (**Manage deployments > Edit > New version > Deploy**).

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
| `Jadual <kelas>` | Ringkasan kehadiran setiap kelas yang dijana selepas rekod dihantar. |

Semua pemprosesan pengecaman wajah telah dikeluarkan daripada aliran aplikasi. Apabila aplikasi baharu dibuka, data deskriptor wajah lama yang tersimpan bersama senarai murid setempat akan dibuang; rekod nama, kelas dan kehadiran dikekalkan.

## Semakan

```powershell
npm test
npm run build
```
