# UPLOAD-KE-GITHUB-V66 — HP Penerima + Perbaikan Kontak

Paket ini berisi **5 file yang berubah** untuk v66. Struktur **RATA ROOT** sesuai repo
`abadi-transport/abadi-tms-online` (file langsung di root, TANPA folder `public/`, `js/`, `css/`).

Versi cache naik ke **v66** (`app.js?v=66`, service worker `asi-online-v66`).

---

## 1. Pemetaan file (lokal -> GitHub root)

| File di folder ini (= nama di GitHub root) | Asal lokal di project |
|---|---|
| `server.js`   | `abadi-tms-online/server.js` |
| `app.js`      | `abadi-tms-online/public/js/app.js` |
| `track.html`  | `abadi-tms-online/public/track.html` |
| `index.html`  | `abadi-tms-online/public/index.html` |
| `sw.js`       | `abadi-tms-online/public/sw.js` |

**File yang TIDAK berubah (tidak ikut paket, sudah ada di repo):**
`db.js`, `styles.css`, `live-track.js`, `master-data.js`, `wilayah-data.js`, `wilayah.js`,
`beranda.html`, `profil.html`, vendor (leaflet/jspdf/xlsx/qrcode), icons, assets.
Server mendukung struktur rata maupun `public/` — jadi upload rata ini aman.

---

## 2. Cara upload (manual, ±2 menit)

1. Buka repo **github.com/abadi-transport/abadi-tms-online**.
2. Klik **Add file -> Upload files**.
3. Seret **kelima file** dari folder ini (`server.js`, `app.js`, `track.html`, `index.html`, `sw.js`)
   ke halaman upload. GitHub menimpa file lama dengan nama sama.
4. Klik **Commit changes**.
5. Render **auto-deploy** (±2–3 menit). Tunggu sampai status service "Live".
6. Buka aplikasi, **Ctrl+F5** (atau tutup-buka) agar cache v66 aktif.

> Jangan upload folder `public/` — repo Anda rata root. Cukup 5 file di atas.

---

## 3. Isi perubahan v66 (5 item)

1. **HP Penerima (WA)** — kolom baru di form Pesanan & Surat Jalan, tampil di Detail SJ.
   Validasi hanya `08`/`+628`, 10–14 digit; nomor kantor (`021…`) ditolak.
   SJ lama kosong -> tanda "HP penerima belum diisi". SJ baru wajib isi valid sebelum
   status Dalam Perjalanan (gate di tombol "Mulai Muat").
2. **Lacak & Bagikan WA pakai HP Penerima** — verifikasi 4 digit lacak website mengecek
   HP Penerima dulu; SJ lama kosong -> fallback nomor pelanggan (tetap bisa dilacak).
   Bagikan Posisi (WA) kini ke HP Penerima; kosong/invalid -> pilih kontak manual + peringatan.
3. **Hubungi CS** — tombol di halaman lacak kini "Hubungi CS" (bukan "Hubungi Kantor"),
   membuka `wa.me/NOMORCS?text=...`. Kolom baru **"Nomor WA CS (Rian)"** di Pengaturan ->
   Data Perusahaan (`company.csWa`). Kosong/invalid -> tombol disembunyikan.
4. **Nomor Pelanggan tunggal** — form Pelanggan menolak nomor dobel bergaris miring
   ("Isi satu nomor saja"). Data lama tidak diubah otomatis.
5. **Saklar Chat untuk Owner** — Owner kini punya menu Pengaturan terbatas (hanya kartu
   Chat Pelanggan-Driver). Pengaturan sensitif tetap khusus Admin Utama.

---

## 4. Cara tes setelah deploy

**A. HP Penerima (Item 1)**
- Buat Pesanan baru -> isi "HP Penerima (WA)" dengan `0812-3456-7890` -> simpan.
  Coba isi `021-5551234` -> harus ditolak (nomor kantor). Coba `08123` -> ditolak (pendek).
- Buka Detail SJ terkait -> baris "HP Penerima (WA)" tampil.
- SJ lama (tanpa HP Penerima) -> Detail SJ menampilkan "HP penerima belum diisi".
- Sebagai driver, pada SJ baru tanpa HP Penerima, klik "Mulai Muat" -> diblokir + form SJ
  terbuka untuk mengisi. Setelah diisi valid, Mulai Muat berhasil.

**B. Lacak website 4 digit (Item 2)**
- Di halaman lacak (`track.html?no=NOMOR-SJ`), masukkan **4 digit terakhir HP Penerima**
  -> lacak + chat tampil. Masukkan 4 digit nomor pelanggan (untuk SJ yang punya HP Penerima)
  -> ditolak "Data tidak ditemukan".
- SJ lama tanpa HP Penerima -> 4 digit nomor pelanggan tetap bisa (fallback).
- Tautan/QR ber-token (`track.html?token=...`) -> tetap jalan tanpa 4 digit.

**C. Bagikan WA (Item 2)**
- Detail SJ -> "Bagikan Posisi (WA)". SJ ber-HP Penerima valid -> terbuka `wa.me/628...`
  (nomor penerima, bukan nomor kantor pengirim). SJ tanpa HP Penerima -> `wa.me/?text=`
  (pilih kontak manual) + peringatan "Nomor penerima tidak valid".

**D. Hubungi CS (Item 3)**
- Isi **Pengaturan -> Data Perusahaan -> Nomor WA CS (Rian)** dengan nomor Rian, simpan.
- Buka halaman lacak -> chat -> tombol "Hubungi CS" muncul, klik -> `wa.me/NOMORCS`.
- Kosongkan Nomor WA CS -> tombol "Hubungi CS" hilang.

**E. Nomor Pelanggan (Item 4)**
- Menu Pelanggan -> Tambah/Edit -> isi nomor `0812.../0813...` -> ditolak "Isi satu nomor saja".
- Nomor tunggal tetap diterima.

**F. Saklar Chat Owner (Item 5)**
- Login sebagai **Owner** -> menu Pengaturan -> hanya kartu "Chat Pelanggan-Driver".
  Matikan -> pelanggan/driver tidak bisa kirim chat (riwayat tetap dibaca). Nyalakan -> normal.
- Login Admin Utama -> Pengaturan tetap penuh (Perusahaan, Pengguna, Pajak, dll).

---

## 5. Rollback (kembali ke versi sebelum v66)

Bila bermasalah, timpa balik kelima file dengan versi dari backup
`ASI-BACKUP-sebelum-v66` (struktur lokal `public/`):

| File GitHub root | Ambil dari backup |
|---|---|
| `server.js`  | `ASI-BACKUP-sebelum-v66/server.js` |
| `app.js`     | `ASI-BACKUP-sebelum-v66/public/js/app.js` |
| `track.html` | `ASI-BACKUP-sebelum-v66/public/track.html` |
| `index.html` | `ASI-BACKUP-sebelum-v66/public/index.html` |
| `sw.js`      | `ASI-BACKUP-sebelum-v66/public/sw.js` |

Upload kelima file backup itu ke repo (menimpa) -> Commit -> Render deploy versi lama.
Data operasional tidak terpengaruh (paket ini hanya kode/tampilan).

---

## 6. Bukti uji (sebelum dikemas)

- Item 1: 19/19 · Item 2: 9/9 · Item 3: 12/12 · Item 4: 10/10 · Item 5: 12/12 (total 62).
- Smoke struktur RATA v66: **19/19** (aset dilayani via fallback flat, lacak HP Penerima +
  fallback, Hubungi CS, sensor chat).
- Regresi penuh hijau: headless v46–v55 (400), browser v56(42)/v57(25)/v58(32)/v59(33)/
  stage3(11)/v65(23), chat T1(37)/T2(14)/T3(16)/T4(18), **keamanan 42/42**,
  server suite (main/ubah-status/restore/rekonsiliasi 28/0).
- Data operasional beku; chat v64, pelacakan v63, jalur lacak v65 tidak rusak.