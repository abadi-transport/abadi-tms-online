# Abadi Transport ONLINE — Panduan Deploy (Bahasa Indonesia)

Aplikasi operasional & ekspedisi **PT Abadi Transport Nusindo** versi **online multi-perangkat**:
data terpusat di server, semua perangkat (admin & driver) sinkron **real-time**, pelanggan bisa
melacak armada lewat link tanpa login.

Semua fitur versi offline tetap ada: pesanan → penugasan → surat jalan otomatis, PPh 23,
invoice + QR anti-palsu, pembayaran, biaya, hutang, kas & bank, aset, neraca, opname,
cetak/PDF/Excel, ganti PIN, admin berjenjang (Admin 1 / Admin 2 / Driver).

**Login awal (SEGERA GANTI lewat tombol "Ganti PIN"):**
| Pengguna | PIN |
|---|---|
| Admin 1 (akses penuh) | 1111 |
| Admin 2 (terbatas) | 2222 |
| Driver 1 | 3333 |

---

## PILIHAN 1 — GRATIS: Render + Supabase (disarankan)

Render = hosting aplikasi (gratis). Supabase = database & penyimpanan foto/video (gratis).
Kombinasi ini membuat **data tetap aman** walau server Render tidur/restart.

### Langkah 1 — Buat database Supabase (5 menit)
1. Buka https://supabase.com → **Start your project** → daftar/login (bisa pakai akun GitHub/Google).
2. **New project** → isi nama (mis. `abadi-transport`) → password database (catat) → region **Southeast Asia (Singapore)** → Create.
3. Tunggu project siap → buka menu **SQL Editor** → tempel SQL ini → **Run**:
   ```sql
   create table if not exists app_state (id text primary key, data jsonb not null, rev bigint not null default 0);
   create table if not exists app_media (id text primary key, meta jsonb not null);
   ```
4. Buka **Project Settings → API**. Catat dua nilai:
   - **Project URL** (mis. `https://abcdxyz.supabase.co`)
   - **service_role key** (klik reveal/copy — RAHASIA, jangan dibagikan)

### Langkah 2 — Unggah kode ke GitHub (5 menit)
1. Buka https://github.com → daftar/login → **New repository** → nama `abadi-tms-online` → Create.
2. Di halaman repo baru: **uploading an existing file** → seret **seluruh isi folder ini**
   (`server.js`, `package.json`, folder `public/`, dll — JANGAN sertakan folder `data/` bila ada) → Commit.

### Langkah 3 — Deploy di Render (5 menit)
1. Buka https://render.com → daftar/login (bisa pakai akun GitHub).
2. **New → Web Service** → pilih repo `abadi-tms-online`.
3. Isi:
   - **Name**: `abadi-transport` (bebas)
   - **Region**: Singapore
   - **Branch**: `main`
   - **Runtime**: Node
   - **Build Command**: *(kosongkan)*
   - **Start Command**: `node server.js`
   - **Instance Type**: **Free**
4. **Environment Variables** → tambahkan:
   | Key | Value |
   |---|---|
   | `SUPABASE_URL` | Project URL dari Langkah 1 |
   | `SUPABASE_SERVICE_KEY` | service_role key dari Langkah 1 |
   | `NODE_VERSION` | `22` |
5. **Create Web Service** → tunggu deploy selesai → muncul alamat seperti
   `https://abadi-transport.onrender.com`.
6. Buka alamat itu → login **Admin 1 / 1111** → **ganti PIN semua pengguna** (tambah driver lewat Pengaturan).

> Catatan paket gratis Render: server "tidur" setelah ±15 menit tanpa akses; pembukaan
> pertama setelah tidur butuh ±30–60 detik. Data TETAP aman karena tersimpan di Supabase.
> Foto/video tersimpan di bucket Supabase `media` (dibuat otomatis oleh server).

### Langkah 4 — Pindahkan data dari aplikasi offline (opsional)
1. Di aplikasi **offline** (85zee9r2.qwenwork.page): Admin → **Pengaturan → Export Data**
   (centang "Sertakan foto/video" bila ingin media ikut).
2. Di aplikasi **online** yang baru: Admin → **Pengaturan → Import Data** → pilih file JSON tadi.
   Semua data (pesanan, SJ, invoice, kas, aset, foto/video) pindah ke server.

---

## PILIHAN 2 — VPS / komputer sendiri (mode file, tanpa Supabase)

Cocok bila punya VPS atau komputer kantor yang selalu menyala.

```bash
# butuh Node.js 22+ (https://nodejs.org)
node server.js
# aplikasi jalan di http://localhost:8081
```

- Data tersimpan di folder `data/` di samping `server.js` (state, sesi, foto/video).
- Ubah port: set env `PORT=80` (atau port lain). Folder data: env `DATA_DIR`.
- **Backup rutin**: Admin → Pengaturan → Export Data (JSON, bisa termasuk media).
- Agar bisa diakses dari internet: pasang di VPS + domain, atau pakai tunnel
  (mis. Cloudflare Tunnel / ngrok) dari komputer kantor.

---

## Tracking pelanggan (tanpa login)

Bagikan link ke pelanggan:
```
https://ALAMAT-APLIKASI/track.html?no=SJ-20261127-001
```
Pelanggan melihat status, rute, armada, posisi terakhir driver di peta, dan halaman
menyegarkan otomatis tiap 15 detik. Di menu **Tracking** aplikasi juga ada tombol
"Bagikan link lacak ke pelanggan".

## Keamanan yang sudah built-in

- PIN **tidak pernah dikirim** ke browser; verifikasi login di server (cookie HttpOnly).
- **Driver** hanya bisa mengubah tugas/posisi/SJ miliknya sendiri — tidak bisa menyentuh
  invoice, biaya, kas, hutang, atau pengguna (divalidasi di server, bukan hanya tampilan).
- Driver tidak menerima data keuangan perusahaan sama sekali.
- **Admin 2** hanya bisa menulis modul yang diizinkan Admin 1 (Pengaturan → Atur Izin).
- Ganti PIN berlaku langsung untuk semua perangkat.

## Struktur folder

```
abadi-tms-online/
├── server.js            # server Node.js (tanpa dependensi eksternal)
├── package.json
├── README-DEPLOY.md     # panduan ini
└── public/              # aplikasi web (UI sama dengan versi offline)
    ├── index.html       # aplikasi utama (login multi-pengguna)
    ├── track.html       # halaman lacak publik untuk pelanggan
    ├── sw.js            # service worker network-only (agar bisa di-install)
    ├── manifest.webmanifest
    ├── css/ icons/
    └── js/ (app.js, db.js, vendor: SheetJS, jsPDF, QR)
```