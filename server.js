/* ===== PT Abadi Transport Nusindo — Server Online (Node.js 22, tanpa dependensi) =====
   Mode penyimpanan:
   1. FILE (default): data di folder DATA_DIR (cocok untuk VPS / lokal / hosting ber-disk).
   2. SUPABASE: set env SUPABASE_URL + SUPABASE_SERVICE_KEY (cocok untuk Render gratis —
      data tetap aman walau server restart). Lihat README-DEPLOY.md.
*/
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || 8081);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
/* Folder public/ bila ada; jika upload GitHub meratakan struktur (semua file di root), pakai root. */
const PUB = fs.existsSync(path.join(__dirname, 'public', 'index.html')) ? path.join(__dirname, 'public') : __dirname;
/* Data master bersama (armada, wilayah, penawaran) — dukung struktur public/ maupun rata */
let MASTER;
try { MASTER = require('./public/js/master-data.js'); } catch (e) { MASTER = require('./master-data.js'); }
const SB_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SB_KEY = process.env.SUPABASE_SERVICE_KEY || '';
const SB_MODE = !!(SB_URL && SB_KEY);
const MAX_BODY = 60 * 1024 * 1024; // 60 MB (video)

/* ---------- seed state (sama dengan aplikasi offline) ---------- */
const seed = () => ({
  company: {
    name: 'PT ABADI TRANSPORT NUSINDO',
    npwp: '1000 0000 1138 4921',
    address: 'Jl. Raya Mataram–Sikur, Dasan Makmur, Desa Aik Dareq, Kec. Batukliang, Kab. Lombok Tengah, Provinsi Nusa Tenggara Barat',
    phone: '0878-6220-8609',
    website: 'www.abaditransportnusindo.com'
  },
  users: [
    { id: 'u_admin', name: 'Admin 1', role: 'admin', username: 'admin1', pin: '1111', phone: '' },
    { id: 'u_admin2', name: 'Admin 2', role: 'staff', username: 'admin2', pin: '2222', phone: '', perms: ['dashboard', 'orders', 'invoices'] },
    { id: 'u_admin3', name: 'Admin 3', role: 'staff', username: 'admin3', pin: '4444', phone: '', perms: ['dashboard', 'orders', 'invoices'] },
    { id: 'u_admin4', name: 'Admin 4', role: 'staff', username: 'admin4', pin: '5555', phone: '', perms: ['dashboard', 'orders', 'invoices'] },
    { id: 'u_admin5', name: 'Admin 5', role: 'staff', username: 'admin5', pin: '6666', phone: '', perms: ['dashboard', 'orders', 'invoices'] },
    { id: 'u_owner', name: 'Owner', role: 'owner', username: 'owner', pin: '7777', phone: '' },
    { id: 'u_drv1', name: 'Driver 1', role: 'driver', username: 'driver1', pin: '3333', phone: '' }
  ],
  customers: [], vehicles: [], destinations: [], orders: [], dispatches: [], sj: [], routes: [], positions: {},
  armadaTypes: MASTER.armadaTypes, wilayah: MASTER.wilayah, penawaran: MASTER.penawaran,
  expenses: [], invoices: [], payments: [], assets: [], debts: [],
  rentDebts: [],               // v71 Tahap 2: Hutang Sewa Lainnya (Gudang/Kantor/Alat/Lainnya) — input manual
  cashAccounts: [
    { id: 'ca_besar', name: 'Kas Besar (Total Omset)', type: 'besar', opening: 0, budget: 0, period: 'bulanan' },
    { id: 'ca_kecil', name: 'Kas Kecil (Operasional)', type: 'kecil', opening: 0, budget: 0, period: 'mingguan' },
    { id: 'ca_bank', name: 'Bank', type: 'bank', opening: 0, budget: 0, period: 'bulanan' }
  ],
  cashTx: [], audits: [], statusLog: [], finance: { modal: 0, kasAwal: 0 }, stock: [],
  tax: { pph23Rate: 2, ppnRate: 1.1, defaultPungut: true, pkp: false },
  chatEnabled: true,         // saklar chat pelanggan-driver (default ON; diatur Owner/Admin di Pengaturan)
  counters: { order: 1, dispatch: 1, sj: 1, invoice: 1, expense: 1, stock: 1, payment: 1, asset: 1, debt: 1, cash: 1, audit: 1 },
  session: null
});

let state = seed();
let mediaMeta = [];          // [{id,sjId,momen,kind,ts,mime,uploadedBy}]
let chats = {};              // sjId -> [{id,sjId,from,name,text,ts,readBy[]}]  (chat pelanggan-driver-kantor)
let sessions = {};           // token -> userId
const loginFails = {};       // v59: batas percobaan PIN salah (key -> {n, until})
const trackFails = {};       // v65: batas percobaan lacak No SJ + 4 digit salah (key -> {n, until}), 5x -> kunci 15 menit
let rev = 0;
const sseClients = new Set();

/* ---------- penyimpanan: file ---------- */
function fileEnsure() { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.mkdirSync(path.join(DATA_DIR, 'media'), { recursive: true }); }
function fileRead(name, fallback) { try { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, name), 'utf8')); } catch { return fallback; } }
function fileWrite(name, obj) { const p = path.join(DATA_DIR, name); const t = p + '.tmp'; fs.writeFileSync(t, JSON.stringify(obj)); fs.renameSync(t, p); }

/* ---------- penyimpanan: supabase (REST, tanpa dependensi) ---------- */
async function sb(pathname, method, body, headers) {
  const r = await fetch(SB_URL + pathname, {
    method,
    headers: Object.assign({ apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY, 'Content-Type': 'application/json' }, headers || {}),
    body: body === undefined ? undefined : (Buffer.isBuffer(body) ? body : JSON.stringify(body))
  });
  if (!r.ok && r.status !== 409) { const t = await r.text(); throw new Error('Supabase ' + r.status + ': ' + t.slice(0, 300)); }
  const ct = r.headers.get('content-type') || '';
  return ct.includes('json') ? r.json() : r.arrayBuffer();
}
async function sbLoadRow(id) { const rows = await sb('/rest/v1/app_state?id=eq.' + id + '&select=data,rev', 'GET'); return rows && rows[0]; }
async function sbSaveRow(id, data, r) { await sb('/rest/v1/app_state', 'POST', [{ id, data, rev: r }], { Prefer: 'resolution=merge-duplicates' }); }

/* ---------- persist (debounce) ---------- */
let persistT = null;
function persist() {
  clearTimeout(persistT);
  persistT = setTimeout(async () => {
    try {
      if (SB_MODE) { await sbSaveRow('main', state, rev); await sbSaveRow('sessions', sessions, 0); await sbSaveRow('chats', chats, 0); }
      else { fileWrite('state.json', { state, rev }); fileWrite('sessions.json', sessions); fileWrite('chats.json', chats); }
    } catch (e) { console.error('Gagal menyimpan:', e.message); }
  }, 400);
}
function persistMedia() {
  if (SB_MODE) {
    // upsert semua meta (jumlah kecil) — sederhana & idempoten
    sb('/rest/v1/app_media', 'POST', mediaMeta.map(m => ({ id: m.id, meta: m })), { Prefer: 'resolution=merge-duplicates' }).catch(e => console.error('media meta:', e.message));
  } else fileWrite('media.json', mediaMeta);
}
function bump(origin) { rev++; persist(); broadcast({ type: 'update', rev, origin }); }
function broadcast(obj) { const msg = 'data: ' + JSON.stringify(obj) + '\n\n'; for (const c of sseClients) { try { c.res.write(msg); } catch {} } }

/* ---------- util http ---------- */
function send(res, code, obj, headers) { const b = JSON.stringify(obj); res.writeHead(code, secHeaders(Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, headers || {}))); res.end(b); }
function readBody(req) { return new Promise((res, rej) => { const chunks = []; let n = 0; req.on('data', c => { n += c.length; if (n > MAX_BODY) { rej(new Error('body terlalu besar')); req.destroy(); } else chunks.push(c); }); req.on('end', () => res(Buffer.concat(chunks))); req.on('error', rej); }); }
function parseCookies(req) { const out = {}; (req.headers.cookie || '').split(';').forEach(p => { const i = p.indexOf('='); if (i > 0) out[p.slice(0, i).trim()] = p.slice(i + 1).trim(); }); return out; }
/* v61: sesi diverifikasi di SERVER tiap request. Token membawa epoch; bila epoch pengguna naik
   (PIN diganti / dicabut), semua sesi lama otomatis tidak valid → klien terlempar ke login. */
function authUser(req) {
  const t = parseCookies(req).sid; const sess = t && sessions[t];
  if (!sess) return null;
  const uid = typeof sess === 'string' ? sess : sess.uid;
  const epoch = typeof sess === 'string' ? 0 : (sess.epoch || 0);
  const u = uid ? state.users.find(x => x.id === uid) : null;
  if (!u || u.active === false) return null;
  if (epoch !== (u.sessEpoch || 0)) { delete sessions[t]; persist(); return null; }
  return u;
}
/* Naikkan epoch pengguna = cabut SEMUA sesi aktifnya di semua perangkat, lalu beri tahu klien. */
function revokeUserSessions(uid) {
  const u = state.users.find(x => x.id === uid); if (!u) return;
  u.sessEpoch = (u.sessEpoch || 0) + 1;
  for (const t in sessions) { const s = sessions[t]; const su = typeof s === 'string' ? s : s.uid; if (su === uid) delete sessions[t]; }
  persist(); broadcast({ type: 'force-logout', uid });
}
const clientIdOf = (req) => req.headers['x-client-id'] || '';

/* ---------- v60: keamanan ---------- */
/* PIN di-hash scrypt (KDF memory-hard, bawaan Node crypto — bukan teks biasa/MD5/SHA1 polos). */
const PIN_PREFIX = 'scrypt$';
function hashPin(pin) { const salt = crypto.randomBytes(16); const h = crypto.scryptSync(String(pin), salt, 64); return PIN_PREFIX + salt.toString('hex') + '$' + h.toString('hex'); }
function verifyPin(pin, stored) {
  const s = String(stored || '');
  if (s.startsWith(PIN_PREFIX)) { const parts = s.split('$'); if (parts.length !== 3) return false; try { const salt = Buffer.from(parts[1], 'hex'); const want = Buffer.from(parts[2], 'hex'); const got = crypto.scryptSync(String(pin), salt, 64); return got.length === want.length && crypto.timingSafeEqual(got, want); } catch { return false; } }
  return false; /* PIN lama teks-biasa tidak diterima lagi (sudah dimigrasi hash) */
}
const isHashedPin = (p) => String(p || '').startsWith(PIN_PREFIX);
/* Batas percobaan PIN: per AKUN (5 salah / 60 dtk) dan per IP (10 salah / 60 dtk). */
const accountFails = {}, ipFails = {};
const ACC_MAX = 5, IP_MAX = 10, LOCK_MS = 60000;
function lockCheck(map, key, now) { const r = map[key]; return r && r.until > now ? Math.ceil((r.until - now) / 1000) : 0; }
function lockBump(map, key, max, now) { const r = map[key] || { n: 0, until: 0 }; r.n++; if (r.n >= max) { r.until = now + LOCK_MS; r.n = 0; } map[key] = r; }
/* Header keamanan standar untuk semua respons. */
function secHeaders(extra) { return Object.assign({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'same-origin', 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' }, extra || {}); }
const isHttps = (req) => req.headers['x-forwarded-proto'] === 'https' || req.socket.encrypted === true;
/* Akses media: admin/owner semua; staff operasional; driver HANYA media SJ miliknya (anti-IDOR). */
function canAccessMedia(user, meta) {
  if (user.role === 'admin' || user.role === 'owner' || user.role === 'staff') return true;
  if (user.role === 'driver') return state.sj.some(s => s.id === meta.sjId && s.driverId === user.id);
  return false;
}
/* Kode lacak publik acak per SJ (resi berurutan tidak bisa ditebak). */
function ensureTrackTokens() { let changed = false; state.sj.forEach(s => { if (!s.trackToken) { s.trackToken = crypto.randomBytes(9).toString('hex'); changed = true; } }); return changed; }

/* ---------- CHAT pelanggan-driver-kantor (per Surat Jalan) ---------- */
/* Sensor nomor HP Indonesia SEBELUM disimpan: 08xxx / +628xxx / 628xxx, boleh dipisah
   spasi/strip/titik/kurung, termasuk angka terpisah-pisah. Diganti bintang-bintang. */
function censorPhones(text) {
  let hit = false;
  const src = String(text == null ? '' : text);
  const re = /(?<!\d)(\+?62|0)([\s.\-()]*)8((?:[\s.\-()]*\d){7,13})/g;
  const out = src.replace(re, (m, pre, sep, rest) => {
    const digits = (pre + '8' + rest).replace(/\D/g, '');
    if (digits.length >= 10 && digits.length <= 15) { hit = true; return '*'.repeat(Math.min(digits.length, 14)); }
    return m;
  });
  return { text: out, censored: hit };
}
const chatLockedStatus = (st) => st === 'selesai' || st === 'batal'; // Terkirim/Selesai/Dibatalkan -> terkunci
const chatEnabledNow = () => state.chatEnabled !== false;
const sjByTokenAny = (token) => state.sj.find(x => x.trackToken === token); // termasuk batal (riwayat tetap dibaca)
function sjDriverName(s) { const u = s && s.driverId ? state.users.find(x => x.id === s.driverId) : null; return (u && u.name) || (s && s.driverName) || 'Driver'; }
function sjCustomerName(s) { const c = s && s.customerId ? state.customers.find(x => x.id === s.customerId) : null; return (c && c.name) || 'Pelanggan'; }
/* Nomor WA kantor dari Pengaturan (company.phone), dinormalkan ke 62xxx. already-public di website. */
function officeWaNumber() {
  const raw = String((state.company && state.company.phone) || '').replace(/\D/g, '');
  if (!raw) return '';
  if (raw.startsWith('62')) return raw;
  if (raw.startsWith('0')) return '62' + raw.slice(1);
  return raw;
}
/* v66: Nomor WA CS (Rian) dari Pengaturan (company.csWa), dinormalkan ke 628xxx valid atau '' (tombol disembunyikan). */
function csWaNumber() {
  let d = String((state.company && state.company.csWa) || '').replace(/\D/g, '');
  d = d.replace(/^00/, '');
  if (d.startsWith('620')) d = '62' + d.slice(3);
  if (d.startsWith('6262')) d = d.slice(2);
  if (d.startsWith('0')) d = '62' + d.slice(1);
  else if (d.startsWith('8')) d = '62' + d;
  return /^628\d{7,12}$/.test(d) ? d : '';
}
/* Identitas pengirim chat: pelanggan (via token lacak, tanpa login) / driver / kantor (admin/owner/staff). */
function chatIdentity(req, url, body) {
  const token = String((body && body.token) || url.searchParams.get('token') || '').trim();
  if (token) {
    const s = sjByTokenAny(token);
    if (!s) return { error: [404, 'Kode lacak tidak ditemukan'] };
    return { role: 'pelanggan', sj: s, user: null };
  }
  const user = authUser(req);
  if (!user) return { error: [401, 'Belum login'] };
  const sjId = String((body && body.sjId) || url.searchParams.get('sjId') || '').trim();
  const s = state.sj.find(x => x.id === sjId);
  if (!s) return { error: [404, 'Surat jalan tidak ditemukan'] };
  if (user.role === 'driver') {
    if (s.driverId !== user.id) return { error: [403, 'Ini bukan penugasan Anda'] };
    return { role: 'driver', sj: s, user };
  }
  if (user.role === 'admin' || user.role === 'owner' || user.role === 'staff') return { role: 'kantor', sj: s, user };
  return { error: [403, 'Tidak berhak mengakses chat ini'] };
}
const chatListOf = (sjId) => (chats[sjId] = chats[sjId] || []);
function chatUnreadFor(role, sjId) { return chatListOf(sjId).filter(m => m.from !== role && !(m.readBy || []).includes(role)).length; }
/* Catatan Aktivitas (server-side, hanya Owner/Admin yang melihat): chat dimulai & pesan kena sensor. */
function logChatActivity(action, sj, who, reason) {
  if (!Array.isArray(state.statusLog)) state.statusLog = [];
  state.statusLog.push({ id: 'act_chat_' + Math.random().toString(36).slice(2, 10), ts: new Date().toISOString(), userId: who.id || 'pelanggan', user: who.name || 'Pelanggan', kind: 'activity', action, coll: 'chat', collLabel: 'Chat', ref: sj.no || sj.id, before: null, after: null, reason: reason || '' });
}

/* ---------- state untuk klien (PIN tidak pernah dikirim; driver tanpa data keuangan) ---------- */
/* v71 Tahap 2: field sewa truk di SJ — RAHASIA kantor, tidak pernah dikirim ke driver.
   Pemilik truk & tarif sewa rute juga disembunyikan dari driver (server-side, bukan hanya UI). */
const SEWA_FIELDS = ['sewaOwner', 'sewaNominal', 'sewaMalam', 'sewaTarifMalam', 'sewaDimuka', 'sewaDimukaAcc', 'bukti'];
const stripSewa = (s) => { const c = Object.assign({}, s); SEWA_FIELDS.forEach(k => delete c[k]); return c; };
function clientState(user) {
  const out = JSON.parse(JSON.stringify(state));
  out.session = user.id;
  out.users = out.users.map(u => { const c = Object.assign({}, u); delete c.pin; return c; });
  if (user.role === 'driver') {
    out.invoices = []; out.payments = []; out.expenses = []; out.debts = [];
    out.cashAccounts = []; out.cashTx = []; out.audits = []; out.assets = []; out.statusLog = [];
    out.finance = { modal: 0, kasAwal: 0 };
    /* driver hanya menerima penugasan miliknya sendiri */
    out.dispatches = out.dispatches.filter(d => d.driverId === user.id);
    /* v71: driver TIDAK menerima pemilik truk, no HP pemilik, tarif sewa rute, nominal sewa SJ, hutang sewa */
    out.rentDebts = [];
    out.vehicles = out.vehicles.map(v => { const c = Object.assign({}, v); delete c.ownerName; delete c.ownerPhone; return c; });
    out.routes = out.routes.map(r => { const c = Object.assign({}, r); delete c.sewa; return c; });
    out.sj = out.sj.map(stripSewa);
    /* v75: alasan/riwayat ubah ongkos = internal, tidak dikirim ke driver */
    out.orders = out.orders.map(o => { const c = Object.assign({}, o); delete c.ongkosOverride; return c; });
  }
  if (user.role === 'staff') {
    /* Admin Terbatas (Karim): operasional penuh. Keuangan sensitif DITUTUP di server:
       hutang, aset, opname, stok, modal, dan Catatan Aktivitas tidak dikirim.
 Biaya per-trip BOLEH dilihat/diinput; total bulanan tidak dihitung di klien admin. */
    out.debts = []; out.assets = []; out.audits = []; out.stock = [];
    out.rentDebts = []; /* v71: hutang sewa hanya Admin Utama & Owner */
    out.finance = { modal: 0, kasAwal: 0 };
    out.statusLog = [];
  }
  return out;
}

/* ---------- guard merge per peran (keamanan data) ---------- */
const PERM_COLLECTIONS = {
  orders: ['orders'], dispatch: ['dispatches'], sj: ['sj', 'positions'], tracking: ['positions'],
  routes: ['routes'], expenses: ['expenses', 'cashTx'], expShort: ['expenses', 'cashTx'], expLong: ['expenses', 'cashTx'],
  invoices: ['invoices'], payments: ['payments', 'invoices', 'cashTx'], debts: ['debts', 'expenses', 'cashTx'],
  rentdebts: ['rentDebts', 'cashTx'], /* v71: Hutang Sewa (truk otomatis dari SJ + lainnya manual) */
  cash: ['cashAccounts', 'cashTx'], audit: ['audits', 'stock', 'cashAccounts', 'cashTx'], stock: ['stock'], assets: ['assets']
};
function maxCounters(a, b) { const out = Object.assign({}, a); for (const k in (b || {})) out[k] = Math.max(Number(out[k]) || 0, Number(b[k]) || 0); return out; }
/* Catatan Aktivitas sisi-server (tahan utak-atik): setiap tambah/edit/batal/terima pembayaran
   oleh Admin Terbatas dicatat siapa, kapan, data apa, nilai sebelum & sesudah. Klien tidak bisa
   menulis/menghapus log ini — server yang menghasilkan dari diff state. Hanya Owner yang melihat. */
const ACT_COLL = { orders: 'Pesanan', dispatches: 'Penugasan', sj: 'Surat Jalan', invoices: 'Invoice', payments: 'Pembayaran', expenses: 'Biaya', customers: 'Pelanggan', vehicles: 'Armada' };
const actRef = (c, r) => r.no || r.si || r.ref || r.name || r.plate || r.id;
function logStaffActivity(before, after, user) {
  const log = (after.statusLog = (before.statusLog || []).slice());
  const snap = (r) => { const c = Object.assign({}, r); delete c.createdBy; return c; };
  for (const coll in ACT_COLL) {
    const oldArr = before[coll] || [], newArr = after[coll] || [];
    const oldById = new Map(oldArr.map(r => [r.id, r]));
    const newById = new Map(newArr.map(r => [r.id, r]));
    newArr.forEach(r => {
      const old = oldById.get(r.id);
      if (!old) {
        log.push({ id: 'act_' + Math.random().toString(36).slice(2, 10), ts: new Date().toISOString(), userId: user.id, user: user.name, kind: 'activity', action: 'tambah', coll, collLabel: ACT_COLL[coll], ref: actRef(coll, r), before: null, after: snap(r), reason: r.cancelReason || '' });
      } else if (JSON.stringify(old) !== JSON.stringify(r)) {
        let action = 'edit';
        if (coll === 'invoices' && old.status !== 'lunas' && r.status === 'lunas') action = 'terima-pembayaran';
        else if (r.status === 'batal' && old.status !== 'batal') action = 'batal';
        else if (coll === 'expenses' && r.batal && !old.batal) action = 'batal';
        log.push({ id: 'act_' + Math.random().toString(36).slice(2, 10), ts: new Date().toISOString(), userId: user.id, user: user.name, kind: 'activity', action, coll, collLabel: ACT_COLL[coll], ref: actRef(coll, r), before: snap(old), after: snap(r), reason: r.cancelReason || '' });
      }
    });
  }
}
/* ---------- v59: pengaman master & pengguna (server-side) ---------- */
/* Di mana sebuah master dipakai (untuk pesan tolak yang jelas). */
function masterUsage(coll, id, st) {
  const where = [];
  if (coll === 'customers') {
    const o = st.orders.filter(x => x.customerId === id).length;
    const s = st.sj.filter(x => x.customerId === id).length;
    const i = st.invoices.filter(x => x.customerId === id).length;
    if (o) where.push(o + ' pesanan'); if (s) where.push(s + ' surat jalan'); if (i) where.push(i + ' invoice');
  } else if (coll === 'vehicles') {
    const v = (st.vehicles || []).find(x => x.id === id) || {};
    const d = st.dispatches.filter(x => x.vehicleId === id).length;
    const s = st.sj.filter(x => v.plate && x.plate === v.plate).length;
    if (d) where.push(d + ' penugasan'); if (s) where.push(s + ' surat jalan');
  } else if (coll === 'users') {
    const d = st.dispatches.filter(x => x.driverId === id).length;
    const s = st.sj.filter(x => x.driverId === id).length;
    if (d) where.push(d + ' penugasan'); if (s) where.push(s + ' surat jalan');
  } else if (coll === 'debts') {
    const e = st.expenses.filter(x => x.debtId === id).length;
    const c = st.cashTx.filter(x => x.src === 'debt' && x.refId === id).length;
    if (e) where.push(e + ' biaya'); if (c) where.push(c + ' mutasi kas');
  }
  return where;
}
/* Hapus master (Pelanggan/Armada/Driver/Ekspedisi) HANYA owner & bila belum dipakai.
   Selain itu record dipertahankan — penghapusan ditolak di server (admin/staff tidak bisa). */
function guardMasterDeletions(before, out, user) {
  for (const coll of ['customers', 'vehicles', 'debts']) {
    if (!Array.isArray(out[coll]) || !Array.isArray(before[coll])) continue;
    const keep = new Set(out[coll].map(r => r.id));
    before[coll].forEach(r => {
      if (keep.has(r.id)) return;
      if (user.role !== 'owner' || masterUsage(coll, r.id, before).length) out[coll].push(r);
    });
  }
  if (Array.isArray(out.users) && Array.isArray(before.users)) {
    const keep = new Set(out.users.map(u => u.id));
    before.users.forEach(u => {
      if (keep.has(u.id) || u.role !== 'driver') return;
      if (user.role !== 'owner' || masterUsage('users', u.id, before).length) out.users.push(u);
    });
  }
}
/* Akun akses penuh (Owner & Admin Utama) dan akun sendiri tidak boleh dihapus/dinonaktifkan. */
function guardUserProtection(before, out, user) {
  if (!Array.isArray(out.users) || !Array.isArray(before.users)) return;
  const isFull = u => u.role === 'owner' || u.role === 'admin';
  const keep = new Set(out.users.map(u => u.id));
  before.users.forEach(old => {
    const cur = out.users.find(u => u.id === old.id);
    if (!cur) { if (isFull(old) || old.id === user.id) out.users.push(old); return; }
    if (cur.active === false && old.active !== false && (isFull(old) || old.id === user.id)) cur.active = true;
  });
}
/* Catatan Aktivitas untuk semua peran: kelola pengguna (reset PIN/edit/nonaktif/hapus) & hapus master.
   PIN tidak pernah disimpan mentah di log (disamarkan). */
function logPrivActivity(before, out, user) {
  const log = (out.statusLog = (out.statusLog || before.statusLog || []).slice());
  const push = (action, coll, collLabel, ref, b, a, reason) => log.push({ id: 'act_' + Math.random().toString(36).slice(2, 10), ts: new Date().toISOString(), userId: user.id, user: user.name, kind: 'activity', action, coll, collLabel, ref, before: b, after: a, reason: reason || '' });
  if (Array.isArray(out.users) && Array.isArray(before.users)) {
    const oldById = new Map(before.users.map(u => [u.id, u]));
    const newById = new Map(out.users.map(u => [u.id, u]));
    out.users.forEach(u => {
      const old = oldById.get(u.id);
      if (!old) { push('tambah-user', 'users', 'Pengguna', u.name, null, { name: u.name, role: u.role, username: u.username }); return; }
      if (u.pin && old.pin !== u.pin) push('reset-pin', 'users', 'Pengguna', u.name, { pin: '••••' }, { pin: '••••' }, 'PIN direset oleh ' + user.name);
      if (old.active !== false && u.active === false) push('nonaktifkan', 'users', 'Pengguna', u.name, { active: true }, { active: false });
      if (old.active === false && u.active !== false) push('aktifkan', 'users', 'Pengguna', u.name, { active: false }, { active: true });
      if (old.name !== u.name || (old.phone || '') !== (u.phone || '')) push('edit-user', 'users', 'Pengguna', u.name, { name: old.name, phone: old.phone || '' }, { name: u.name, phone: u.phone || '' });
    });
    before.users.forEach(old => { if (!newById.has(old.id)) push('hapus-user', 'users', 'Pengguna', old.name, { name: old.name, role: old.role }, null); });
  }
  const ML = { customers: 'Pelanggan', vehicles: 'Armada', debts: 'Ekspedisi / Hutang' };
  for (const coll in ML) {
    if (!Array.isArray(out[coll]) || !Array.isArray(before[coll])) continue;
    const keep = new Set(out[coll].map(r => r.id));
    before[coll].forEach(r => { if (!keep.has(r.id)) push('hapus', coll, ML[coll], r.name || r.creditor || r.plate || r.id, r, null); });
  }
}
function mergeState(incoming, user, deviceId) {
  const inc = JSON.parse(JSON.stringify(incoming || {}));
  delete inc.session;
  /* Darurat: artefak migrasi v10 (duplikat rusak) ditolak dari klien mana pun */
  const isM10 = (id) => /^(ord|sj|dsp)_m10_/.test(String(id || ''));
  if (Array.isArray(inc.orders)) inc.orders = inc.orders.filter(o => !isM10(o.id));
  if (Array.isArray(inc.sj)) inc.sj = inc.sj.filter(s => !isM10(s.id));
  if (Array.isArray(inc.dispatches)) inc.dispatches = inc.dispatches.filter(d => !isM10(d.id));
  const lockOkSrv = (d) => !d.lockDevice || d.lockDevice === deviceId;
  let out;
  if (user.role === 'admin') {
    out = Object.assign({}, state, inc);
  } else if (user.role === 'owner') {
    /* Owner: menulis semua modul operasional + master (pelanggan/armada/ekspedisi).
       TIDAK boleh mengubah Pengaturan (users/company/tax/finance/destinations). Hapus master dijaga guardMasterDeletions. */
    out = Object.assign({}, state);
    const allow = new Set(['statusLog', 'customers', 'vehicles', 'users', 'chatEnabled']); Object.values(PERM_COLLECTIONS).forEach(cs => cs.forEach(c => allow.add(c)));
    for (const c of allow) if (c in inc) out[c] = inc[c];
  } else if (user.role === 'staff') {
    /* Admin Terbatas (Karim): operasional penuh. DITOLAK di server: hutang, tarif rute,
       pengaturan (company/tax/finance/users), aset, stok, opname, kas akun. Hapus permanen TIDAK
       bisa — record lama selalu dipertahankan (union by id); pembatalan = status 'batal' + alasan.
       Invoice LUNAS terkunci untuk staff (hanya Owner/Admin Utama yang boleh mengubah). */
    out = Object.assign({}, state);
    const allowCols = ['orders', 'dispatches', 'sj', 'invoices', 'payments', 'expenses', 'customers', 'vehicles', 'cashTx'];
    for (const c of allowCols) {
      if (!Array.isArray(inc[c])) continue;
      const oldArr = state[c] || [];
      const oldById = new Map(oldArr.map(r => [r.id, r]));
      const merged = oldArr.map(r => {
        const u = inc[c].find(x => x.id === r.id);
        if (!u) return r;                                        /* tidak ada hapus permanen */
        if (c === 'invoices' && r.status === 'lunas') return r;  /* invoice lunas terkunci */
        return u;
      });
      inc[c].forEach(u => { if (u && u.id && !oldById.has(u.id)) merged.push(u); });
      out[c] = merged;
    }
    if (inc.positions && typeof inc.positions === 'object') out.positions = Object.assign({}, state.positions, inc.positions);
    /* Staff boleh MENAMBAH driver baru langsung (tanpa mengubah akun lain / PIN orang lain) */
    if (Array.isArray(inc.users)) {
      const ids = new Set(state.users.map(u => u.id));
      const newDrv = inc.users.filter(u => !ids.has(u.id) && u.role === 'driver');
      if (newDrv.length) out.users = state.users.concat(newDrv.map(u => Object.assign({}, u, { role: 'driver', pin: u.pin || '3333' })));
    }
    /* Catatan Aktivitas dihasilkan server (klien tidak bisa menulis/menghapus log ini) */
    logStaffActivity(state, out, user);
  } else { // driver: hanya data tugasnya sendiri
    out = Object.assign({}, state);
    const mineD = new Set(state.dispatches.filter(d => d.driverId === user.id).map(d => d.id));
    const mineSJ = new Set(state.sj.filter(s => s.driverId === user.id).map(s => s.id));
    if (Array.isArray(inc.dispatches)) out.dispatches = state.dispatches.map(d => {
      const u = inc.dispatches.find(x => x.id === d.id);
      if (!u || d.driverId !== user.id) return d;
      if (!lockOkSrv(d)) return d; /* terkunci di perangkat driver lain — tolak perubahan */
      if (!d.lockDevice && u.status !== 'pending') { u.lockDevice = deviceId; u.lockAt = new Date().toISOString(); }
      return u;
    });
    if (Array.isArray(inc.sj)) {
      out.sj = state.sj.map(s => {
        const u = inc.sj.find(x => x.id === s.id);
        if (!u || s.driverId !== user.id) return s;
        const ld = s.dispatchId ? state.dispatches.find(d => d.id === s.dispatchId) : null;
        if (ld && !lockOkSrv(ld)) return s;
        /* v71: field sewa tidak dikirim ke driver — pertahankan nilai server apa adanya
           (driver tidak bisa menghapus/mengubah nominal sewa, pemilik, dimuka). */
        SEWA_FIELDS.forEach(k => { if (s[k] !== undefined) u[k] = s[k]; else delete u[k]; });
        return u;
      });
      inc.sj.forEach(s => { if (s.driverId === user.id && !out.sj.some(x => x.id === s.id)) out.sj.push(stripSewa(s)); }); // autoSJ saat konfirmasi
    }
    if (Array.isArray(inc.orders)) out.orders = state.orders.map(o => { const u = inc.orders.find(x => x.id === o.id); if (!u) return o; const linked = state.dispatches.some(d => d.orderId === o.id && d.driverId === user.id); return linked ? Object.assign({}, o, { status: u.status }) : o; });
    if (inc.positions && typeof inc.positions === 'object') {
      out.positions = Object.assign({}, state.positions);
      for (const k in inc.positions) {
        if (!(mineSJ.has(k) || out.sj.some(s => s.id === k && s.driverId === user.id))) continue;
        const sj = out.sj.find(s => s.id === k);
        const ld = sj && sj.dispatchId ? state.dispatches.find(d => d.id === sj.dispatchId) : null;
        if (ld && !lockOkSrv(ld)) continue;
        out.positions[k] = inc.positions[k];
      }
    }
  }
  /* Kunci status pesanan (semua peran): Selesai/Terkirim TERKUNCI & status tidak boleh mundur,
     kecuali ada unlockReason (Buka Kunci oleh Admin Utama + alasan, tercatat di Audit Log). */
  if (Array.isArray(out.orders)) {
    const RANK = { baru: 0, diproses: 1, menunggu: 2, jalan: 3, tiba: 4, selesai: 5 };
    out.orders = out.orders.map(o => {
      const old = state.orders.find(x => x.id === o.id);
      if (!old || o.status === old.status) return o;
      const unlocked = !!o.unlockReason;
      if (old.status === 'selesai' && !unlocked) return Object.assign({}, o, { status: old.status });
      if (old.status !== 'batal' && o.status !== 'batal' && (RANK[o.status] ?? -1) < (RANK[old.status] ?? -1) && !unlocked) return Object.assign({}, o, { status: old.status });
      return o;
    });
  }
  /* v75: override ongkos manual HANYA Admin Utama/Owner — role lain yang memaksa lewat server DITOLAK
     (catatan override dikembalikan ke kondisi semula; ongkos yang ikut diubah paksa juga dikembalikan). */
  if (user.role !== 'admin' && user.role !== 'owner' && Array.isArray(out.orders)) {
    out.orders = out.orders.map(o => {
      const old = state.orders.find(x => x.id === o.id);
      const c = Object.assign({}, o);
      if (!old) { delete c.ongkosOverride; return c; }
      if (JSON.stringify(c.ongkosOverride || null) !== JSON.stringify(old.ongkosOverride || null)) {
        c.ongkosOverride = old.ongkosOverride;
        if (Number(c.ongkos) !== Number(old.ongkos)) c.ongkos = old.ongkos;
      }
      return c;
    });
  }
  /* SJ Selesai/Terkirim tidak boleh dimundurkan (melindungi koreksi status Bos dari perangkat ber-data lama) */
  if (Array.isArray(out.sj)) out.sj = out.sj.map(s => {
    const old = state.sj.find(x => x.id === s.id);
    if (old && old.status === 'selesai' && s.status !== 'selesai' && !s.unlockReason) return Object.assign({}, s, { status: 'selesai' });
    return s;
  });
  // PIN tidak dikirim ke klien — pertahankan PIN tersimpan; v60: hash PIN baru yang masih teks-biasa.
  // v61: PIN berubah (reset oleh admin/owner) -> naikkan epoch sesi pengguna itu (cabut semua sesi).
  if (Array.isArray(out.users)) out.users = out.users.map(u => {
    const old = state.users.find(x => x.id === u.id);
    if (old && (u.pin === undefined || u.pin === null || u.pin === '')) u.pin = old.pin;
    if (u.pin && !isHashedPin(u.pin)) u.pin = hashPin(u.pin);
    if (old) {
      if (u.sessEpoch === undefined && old.sessEpoch !== undefined) u.sessEpoch = old.sessEpoch; /* v76: jangan tambah epoch baru ke users lama (memicu render ulang palsu di perangkat lain) */
      if (u.pin !== old.pin) u.sessEpoch = (old.sessEpoch || 0) + 1;
    }
    return u;
  });
  /* v60: kode lacak acak per SJ (resi berurutan tak bisa ditebak). */
  if (Array.isArray(out.sj)) out.sj.forEach(s => { if (!s.trackToken) s.trackToken = crypto.randomBytes(9).toString('hex'); });
  /* v59: pengaman hapus master (owner-only & belum dipakai), proteksi akun penuh/sendiri, catatan aktivitas */
  guardMasterDeletions(state, out, user);
  guardUserProtection(state, out, user);
  logPrivActivity(state, out, user);
  /* Catatan Aktivitas chat dihasilkan SERVER (chat-dimulai / sensor-nomor) — klien tidak menulisnya,
     jadi pertahankan dari state lama agar tidak terhapus saat klien PUT state yang basi. */
  if (Array.isArray(state.statusLog)) {
    const outLog = (out.statusLog = out.statusLog || []);
    const ids = new Set(outLog.map(l => l.id));
    state.statusLog.forEach(l => { if (l && l.coll === 'chat' && !ids.has(l.id)) outLog.push(l); });
  }
  out.counters = maxCounters(state.counters, inc.counters);
  out.session = null;
  return out;
}

/* ---------- media ---------- */
function dataUrlToBuf(u) { const m = /^data:([^;]+);base64,(.*)$/s.exec(u || ''); if (!m) throw new Error('dataURL tidak valid'); return { mime: m[1], buf: Buffer.from(m[2], 'base64') }; }
async function mediaStore(id, buf, mime) {
  if (SB_MODE) await sb('/storage/v1/object/media/' + encodeURIComponent(id), 'POST', buf, { 'Content-Type': mime, 'x-upsert': 'true' });
  else fs.writeFileSync(path.join(DATA_DIR, 'media', id), buf);
}
async function mediaRead(id) {
  if (SB_MODE) { const ab = await sb('/storage/v1/object/media/' + encodeURIComponent(id), 'GET'); return Buffer.from(ab); }
  return fs.readFileSync(path.join(DATA_DIR, 'media', id));
}
async function mediaRemove(id) {
  if (SB_MODE) { await sb('/storage/v1/object/media/' + encodeURIComponent(id), 'DELETE'); await sb('/rest/v1/app_media?id=eq.' + encodeURIComponent(id), 'DELETE'); }
  else { try { fs.unlinkSync(path.join(DATA_DIR, 'media', id)); } catch {} }
}

/* ---------- routing API ---------- */
async function handleApi(req, res, url) {
  const p = url.pathname;
  const user = authUser(req);

  // publik: lacak pengiriman untuk pelanggan (tanpa login) — v60: wajib KODE ACAK (trackToken),
  // resi berurutan tidak bisa ditebak; data pribadi (nama pelanggan/driver/plat/ref pesanan) TIDAK dikirim.
  if (p === '/api/public/track' && req.method === 'GET') {
    const token = (url.searchParams.get('token') || '').trim();
    const no = (url.searchParams.get('no') || '').trim();
    const last4 = (url.searchParams.get('last4') || '').replace(/\D/g, '');
    let s = null;
    if (token) {
      /* Kode acak dari tautan/QR: tetap jalan tanpa 4 digit (perilaku lama). */
      s = state.sj.find(x => x.trackToken === token && x.status !== 'batal');
      if (!s) return send(res, 404, { ok: false, error: 'Kode lacak tidak ditemukan' });
    } else if (no) {
      /* v65: lacak dari website pakai No SJ + 4 digit terakhir HP penerima. */
      const now = Date.now();
      const key = 'no:' + no.toLowerCase();
      const lock = trackFails[key];
      if (lock && lock.until > now) return send(res, 429, { ok: false, error: 'Terlalu banyak percobaan salah. Coba lagi dalam ' + Math.ceil((lock.until - now) / 60000) + ' menit.' });
      s = state.sj.find(x => String(x.no || '').toLowerCase() === no.toLowerCase() && x.status !== 'batal');
      const cust = s ? state.customers.find(c => c.id === s.customerId) : null;
      /* v66: utamakan HP Penerima (toko tujuan); SJ lama kosong -> fallback nomor pelanggan agar tetap bisa dilacak. */
      const phoneSrc = (s && s.recipientPhone) ? s.recipientPhone : (cust && cust.phone);
      const expect = String(phoneSrc || '').replace(/\D/g, '').slice(-4);
      /* Pesan umum sama untuk SJ tidak ada / 4 digit salah — tidak membocorkan mana yang salah. */
      if (!s || !last4 || !expect || last4 !== expect) {
        const r = trackFails[key] || { n: 0, until: 0 }; r.n++; if (r.n >= 5) { r.until = now + 15 * 60000; r.n = 0; } trackFails[key] = r;
        return send(res, 404, { ok: false, error: 'Data tidak ditemukan' });
      }
      delete trackFails[key];
    } else {
      return send(res, 400, { ok: false, error: 'Kode lacak diperlukan. Minta tautan lacak resmi dari pengirim.' });
    }
    const d = s.dispatchId ? state.dispatches.find(x => x.id === s.dispatchId) : null;
    return send(res, 200, { ok: true, token: s.trackToken, no: s.no, status: s.status, origin: s.origin, dest: s.dest, date: s.date, positions: state.positions[s.id] || [], dispatchWhen: (d && d.when) || s.date, confirmAt: (d && d.confirmAt) || null, tibaAt: s.tibaAt || null, doneAt: s.doneAt || null });
  }

  /* ---- CHAT pelanggan-driver-kantor (per Surat Jalan) ----
     Pelanggan memakai token lacak (tanpa login); driver/kantor memakai sesi login.
     Nomor HP driver TIDAK pernah dikirim ke pelanggan; pesan disensor nomor HP sebelum disimpan. */
  if (p === '/api/chat/messages' && req.method === 'GET') {
    const id = chatIdentity(req, url, null);
    if (id.error) return send(res, id.error[0], { ok: false, error: id.error[1] });
    const s = id.sj;
    const counterpart = id.role === 'pelanggan' ? sjDriverName(s) : sjCustomerName(s);
    return send(res, 200, { ok: true, sjId: s.id, no: s.no, status: s.status, locked: chatLockedStatus(s.status), chatEnabled: chatEnabledNow(), myRole: id.role, counterpart, officeWa: officeWaNumber(), csWa: csWaNumber(), officeName: (state.company && state.company.name) || 'Kantor', messages: chatListOf(s.id) });
  }

  if (p === '/api/chat/send' && req.method === 'POST') {
    const b = JSON.parse((await readBody(req)).toString() || '{}');
    const id = chatIdentity(req, url, b);
    if (id.error) return send(res, id.error[0], { ok: false, error: id.error[1] });
    const s = id.sj;
    if (!chatEnabledNow()) return send(res, 403, { ok: false, error: 'Chat pelanggan-driver sedang dinonaktifkan oleh kantor.' });
    if (chatLockedStatus(s.status)) return send(res, 403, { ok: false, error: 'Pengiriman sudah ' + (s.status === 'batal' ? 'dibatalkan' : 'selesai/terkirim') + '. Chat terkunci — riwayat tetap bisa dibaca.' });
    let text = String(b.text || '').trim();
    if (!text) return send(res, 400, { ok: false, error: 'Pesan tidak boleh kosong' });
    if (text.length > 1000) text = text.slice(0, 1000);
    const wasEmpty = chatListOf(s.id).length === 0;
    const c = censorPhones(text);
    const name = id.role === 'pelanggan' ? sjCustomerName(s) : id.role === 'driver' ? (id.user.name || 'Driver') : 'Kantor';
    const msg = { id: 'msg_' + crypto.randomBytes(6).toString('hex'), sjId: s.id, from: id.role, name, text: c.text, ts: new Date().toISOString(), readBy: [id.role] };
    chatListOf(s.id).push(msg);
    const who = { id: id.user ? id.user.id : 'pelanggan', name };
    if (wasEmpty) logChatActivity('chat-dimulai', s, who, 'Chat pelanggan-driver dimulai untuk ' + (s.no || s.id));
    if (c.censored) logChatActivity('sensor-nomor', s, who, 'Nomor HP disensor otomatis pada pesan chat ' + (s.no || s.id));
    persist(); broadcast({ type: 'chat', sjId: s.id });
    return send(res, 200, { ok: true, message: msg, censored: c.censored });
  }

  if (p === '/api/chat/read' && req.method === 'POST') {
    const b = JSON.parse((await readBody(req)).toString() || '{}');
    const id = chatIdentity(req, url, b);
    if (id.error) return send(res, id.error[0], { ok: false, error: id.error[1] });
    let n = 0; chatListOf(id.sj.id).forEach(m => { m.readBy = m.readBy || []; if (!m.readBy.includes(id.role)) { m.readBy.push(id.role); n++; } });
    if (n) { persist(); broadcast({ type: 'chat', sjId: id.sj.id }); }
    return send(res, 200, { ok: true, marked: n });
  }

  if (p === '/api/chat/unread' && req.method === 'GET') {
    if (!user) return send(res, 401, { ok: false, error: 'Belum login' });
    const role = user.role === 'driver' ? 'driver' : (user.role === 'admin' || user.role === 'owner' || user.role === 'staff') ? 'kantor' : null;
    if (!role) return send(res, 403, { ok: false, error: 'Tidak berhak' });
    const sjs = user.role === 'driver' ? state.sj.filter(s => s.driverId === user.id) : state.sj;
    const counts = {}; let total = 0;
    sjs.forEach(s => { const n = chatUnreadFor(role, s.id); if (n) { counts[s.id] = n; total += n; } });
    return send(res, 200, { ok: true, counts, total });
  }

  if (p === '/api/state' && req.method === 'GET') {
    /* v60: tanpa login = 401 (tidak membocorkan data apa pun, termasuk daftar akun). */
    if (!user) return send(res, 401, { ok: false, error: 'Belum login' });
    return send(res, 200, { ok: true, rev, state: clientState(user) });
  }

  if (p === '/api/login' && req.method === 'POST') {
    const b = JSON.parse((await readBody(req)).toString() || '{}');
    /* v60: login Nama Akun (case-insensitive) + PIN ter-hash scrypt. Kunci per AKUN (5 salah) & per IP (10 salah), 60 dtk. */
    const uname = String(b.username || '').trim().toLowerCase();
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    const now = Date.now();
    const accKey = uname || String(b.userId || '');
    const accLock = lockCheck(accountFails, accKey, now);
    const ipLock = lockCheck(ipFails, ip, now);
    if (accLock || ipLock) return send(res, 429, { ok: false, error: 'Terlalu banyak percobaan salah. Coba lagi dalam ' + Math.max(accLock, ipLock) + ' detik.' });
    const u = (b.userId && state.users.find(x => x.id === b.userId))
      || state.users.find(x => String(x.username || '').toLowerCase() === uname)
      || state.users.find(x => String(x.name || '').toLowerCase() === uname);
    /* Pesan umum — tidak membocorkan apakah akun ada atau tidak. */
    if (!u || !verifyPin(b.pin, u.pin)) {
      if (accKey) lockBump(accountFails, accKey, ACC_MAX, now);
      lockBump(ipFails, ip, IP_MAX, now);
      return send(res, 401, { ok: false, error: 'Nama akun atau PIN salah' });
    }
    if (u.active === false) return send(res, 403, { ok: false, error: 'Akun ini dinonaktifkan — hubungi Admin 1' });
    delete accountFails[accKey]; delete ipFails[ip];
    const token = crypto.randomBytes(24).toString('hex');
    sessions[token] = { uid: u.id, epoch: u.sessEpoch || 0 }; persist();
    const secure = isHttps(req) ? '; Secure' : '';
    return send(res, 200, { ok: true, rev, state: clientState(u) }, { 'Set-Cookie': 'sid=' + token + '; Path=/; HttpOnly; SameSite=Lax' + secure + '; Max-Age=2592000' });
  }

  if (p === '/api/logout' && req.method === 'POST') {
    const t = parseCookies(req).sid; if (t) { delete sessions[t]; persist(); }
    return send(res, 200, { ok: true }, { 'Set-Cookie': 'sid=; Path=/; HttpOnly; SameSite=Lax' + (isHttps(req) ? '; Secure' : '') + '; Max-Age=0' });
  }

  if (!user) return send(res, 401, { ok: false, error: 'Belum login' });

  if (p === '/api/state' && req.method === 'PUT') {
    const b = JSON.parse((await readBody(req)).toString() || '{}');
    const oldUsers = state.users;
    state = mergeState(b.state, user, req.headers['x-device-id'] || '');
    /* v61: pengguna yang epoch sesinya naik (PIN direset) -> hapus sesi lamanya & beri tahu klien. */
    state.users.forEach(u => {
      const old = oldUsers.find(x => x.id === u.id);
      if (old && (u.sessEpoch || 0) > (old.sessEpoch || 0)) {
        for (const t in sessions) { const s = sessions[t]; if ((typeof s === 'string' ? s : s.uid) === u.id) delete sessions[t]; }
        broadcast({ type: 'force-logout', uid: u.id });
      }
    });
    bump(clientIdOf(req));
    return send(res, 200, { ok: true, rev });
  }

  if (p === '/api/pin' && req.method === 'POST') {
    const b = JSON.parse((await readBody(req)).toString() || '{}');
    if (!verifyPin(b.old, user.pin)) return send(res, 400, { ok: false, error: 'PIN lama salah' });
    if (!/^\d{4,6}$/.test(String(b.new || ''))) return send(res, 400, { ok: false, error: 'PIN baru harus 4–6 angka' });
    user.pin = hashPin(b.new); revokeUserSessions(user.id); bump(clientIdOf(req));
    return send(res, 200, { ok: true });
  }

  if (p === '/api/events' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 3000\n\n');
    const c = { res, uid: user.id, cid: url.searchParams.get('cid') || '' };
    sseClients.add(c);
    const hb = setInterval(() => { try { res.write(': hb\n\n'); } catch {} }, 25000);
    req.on('close', () => { clearInterval(hb); sseClients.delete(c); });
    return;
  }

  if (p === '/api/media' && req.method === 'POST') {
    const b = JSON.parse((await readBody(req)).toString() || '{}');
    if (!b.id || !b.sjId || !b.data) return send(res, 400, { ok: false, error: 'data media tidak lengkap' });
    const { mime, buf } = dataUrlToBuf(b.data);
    await mediaStore(b.id, buf, mime);
    mediaMeta = mediaMeta.filter(m => m.id !== b.id);
    mediaMeta.push({ id: b.id, sjId: b.sjId, momen: b.momen || '', kind: b.kind || 'photo', ts: b.ts || new Date().toISOString(), mime, uploadedBy: user.id });
    persistMedia(); bump(clientIdOf(req));
    return send(res, 200, { ok: true });
  }

  if (p === '/api/media' && req.method === 'GET') {
    const sjId = url.searchParams.get('sjId') || '';
    const list = mediaMeta.filter(m => (!sjId || m.sjId === sjId) && canAccessMedia(user, m)).map(m => ({ id: m.id, sjId: m.sjId, momen: m.momen, kind: m.kind, ts: m.ts, url: '/api/media/' + m.id + '/file' }));
    return send(res, 200, { ok: true, items: list });
  }

  const mFile = /^\/api\/media\/([\w-]+)\/file$/.exec(p);
  if (mFile && req.method === 'GET') {
    const meta = mediaMeta.find(m => m.id === mFile[1]);
    if (!meta) return send(res, 404, { ok: false });
    if (!canAccessMedia(user, meta)) return send(res, 403, { ok: false, error: 'Tidak berhak mengakses media ini' });
    try { const buf = await mediaRead(meta.id); res.writeHead(200, secHeaders({ 'Content-Type': meta.mime || 'application/octet-stream', 'Cache-Control': 'private, max-age=86400', 'Content-Length': buf.length })); return res.end(buf); }
    catch { return send(res, 404, { ok: false }); }
  }

  const mDel = /^\/api\/media\/([\w-]+)$/.exec(p);
  if (mDel && req.method === 'DELETE') {
    const meta = mediaMeta.find(m => m.id === mDel[1]);
    if (!meta) return send(res, 404, { ok: false });
    if (user.role !== 'admin' && user.role !== 'owner' && meta.uploadedBy !== user.id) return send(res, 403, { ok: false, error: 'Tidak berhak menghapus' });
    await mediaRemove(meta.id);
    mediaMeta = mediaMeta.filter(m => m.id !== meta.id);
    persistMedia(); bump(clientIdOf(req));
    return send(res, 200, { ok: true });
  }

  if (p === '/api/export' && req.method === 'GET') {
    if (user.role !== 'admin') return send(res, 403, { ok: false });
    const out = JSON.parse(JSON.stringify(state)); out.session = null;
    if (url.searchParams.get('media') === '1') {
      out._media = [];
      for (const m of mediaMeta) { try { const buf = await mediaRead(m.id); out._media.push({ id: m.id, sjId: m.sjId, momen: m.momen, kind: m.kind, ts: m.ts, data: 'data:' + m.mime + ';base64,' + buf.toString('base64') }); } catch {} }
    }
    return send(res, 200, out);
  }

  if (p === '/api/import' && req.method === 'POST') {
    if (user.role !== 'admin') return send(res, 403, { ok: false });
    const b = JSON.parse((await readBody(req)).toString() || '{}');
    if (!b.state || !Array.isArray(b.state.users)) return send(res, 400, { ok: false, error: 'File tidak valid' });
    const base = seed(); const inc = b.state; delete inc._media; delete inc.session;
    for (const k in base) if (!(k in inc)) inc[k] = base[k];
    /* Darurat: artefak migrasi v10 tidak boleh masuk lewat import */
    const isM10i = (id) => /^(ord|sj|dsp)_m10_/.test(String(id || ''));
    if (Array.isArray(inc.orders)) inc.orders = inc.orders.filter(o => !isM10i(o.id));
    if (Array.isArray(inc.sj)) inc.sj = inc.sj.filter(s => !isM10i(s.id));
    if (Array.isArray(inc.dispatches)) inc.dispatches = inc.dispatches.filter(d => !isM10i(d.id));
    /* Pesanan Selesai / Terkirim DIKUNCI — import tidak boleh menimpa/mundurkan statusnya */
    if (Array.isArray(inc.orders)) inc.orders = inc.orders.map(o => {
      const old = state.orders.find(x => x.id === o.id);
      if (old && old.status === 'selesai' && o.status !== 'selesai' && !o.unlockReason) return Object.assign({}, o, { status: 'selesai' });
      return o;
    });
    state = inc; bump(clientIdOf(req));
    return send(res, 200, { ok: true, rev });
  }

  return send(res, 404, { ok: false, error: 'Endpoint tidak ada' });
}

/* ---------- statis ---------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.json': 'application/json' };
function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  /* Domain resmi: www / apex -> website profil; app / onrender -> aplikasi ASI */
  const host = (req.headers.host || '').split(':')[0].toLowerCase();
  const isWebsite = host === 'www.abaditransportnusindo.com' || host === 'abaditransportnusindo.com';
  if (rel === '/') rel = isWebsite ? '/beranda.html' : '/index.html';
  const base = path.basename(rel);
  /* Jangan pernah sajikan kode server / data internal */
  if (rel.startsWith('/data/') || base === 'server.js' || base === 'package.json' || base === '.gitignore') {
    res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found');
  }
  let fp = path.normalize(path.join(PUB, rel));
  if (!fp.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  /* Fallback struktur rata: /js/app.js -> app.js di root */
  if (!fs.existsSync(fp)) {
    const flat = path.join(PUB, base);
    if (flat !== fp && flat.startsWith(PUB) && fs.existsSync(flat)) fp = flat;
  }
  fs.readFile(fp, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    const ext = path.extname(fp).toLowerCase();
    /* File inti aplikasi jangan di-cache browser agar update langsung terpakai; aset vendor boleh cache 1 jam */
    const noCache = ext === '.html' || /(^|[\/\\])(app\.js|db\.js|styles\.css|sw\.js|manifest\.webmanifest)$/.test(fp);
    res.writeHead(200, secHeaders({ 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': noCache ? 'no-cache, no-store, must-revalidate' : 'public, max-age=3600' }));
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    /* v60: di belakang proxy HTTPS, permintaan HTTP polos dialihkan ke HTTPS (HSTS aktif). */
    if (req.headers['x-forwarded-proto'] === 'http') { res.writeHead(301, secHeaders({ 'Location': 'https://' + (req.headers.host || '') + req.url })); return res.end(); }
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    return serveStatic(req, res, url);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, 500, { ok: false, error: e.message });
    else try { res.end(); } catch {}
  }
});

/* ---------- migrasi: 5 admin (1 penuh + 4 terbatas), Laba Rugi khusus Admin 1, PPN 11% -> 1,1% ---------- */
function migrate() {
  if (state.migrated_v5) return;
  const defs = [
    { id: 'u_admin3', name: 'Admin 3', username: 'admin3', pin: '4444' },
    { id: 'u_admin4', name: 'Admin 4', username: 'admin4', pin: '5555' },
    { id: 'u_admin5', name: 'Admin 5', username: 'admin5', pin: '6666' }
  ];
  defs.forEach(d => { if (!state.users.some(u => u.id === d.id)) state.users.push(Object.assign({}, d, { role: 'staff', phone: '', perms: ['dashboard', 'orders', 'invoices'] })); });
  state.users.forEach(u => { if (u.role === 'staff' && Array.isArray(u.perms)) u.perms = u.perms.filter(p => p !== 'reports'); });
  if (state.tax && state.tax.ppnRate === 11) state.tax.ppnRate = 1.1;
  state.migrated_v5 = true;
  persist();
}

/* ---------- migrasi v6: user Owner (lihat semua termasuk laporan, tanpa Pengaturan) ---------- */
function migrate6() {
  if (state.migrated_v6) return;
  if (!state.users.some(u => u.id === 'u_owner')) state.users.push({ id: 'u_owner', name: 'Owner', role: 'owner', username: 'owner', pin: '7777', phone: '' });
  state.migrated_v6 = true;
  persist();
}

/* ---------- migrasi v8: master Armada, Wilayah, Penawaran Ongkir (data lama tetap) ---------- */
function migrate8() {
  if (state.migrated_v8) return;
  if (!Array.isArray(state.armadaTypes) || !state.armadaTypes.length) state.armadaTypes = MASTER.armadaTypes;
  if (!Array.isArray(state.wilayah) || !state.wilayah.length) state.wilayah = MASTER.wilayah;
  if (!Array.isArray(state.penawaran) || !state.penawaran.length) state.penawaran = MASTER.penawaran;
  state.migrated_v8 = true;
  persist();
}

/* ---------- migrasi v9: perbaikan status ketimpa import manual + TOP/JT invoice + log status ---------- */
function migrate9() {
  if (state.migrated_v9) return;
  if (!Array.isArray(state.statusLog)) state.statusLog = [];
  const sjOfOrder = (o) => state.sj.filter(s => s.orderId === o.id || (s.dispatchId && (state.dispatches.find(d => d.id === s.dispatchId) || {}).orderId === o.id));
  let repaired = 0;
  state.orders.forEach(o => {
    if (o.status === 'selesai' || o.status === 'batal') return;
    const sjs = sjOfOrder(o);
    const done = sjs.some(s => s.status === 'selesai') || sjs.some(s => state.invoices.some(i => (i.sjIds || []).includes(s.id) && i.status === 'lunas'));
    if (done) {
      state.statusLog.push({ id: 'slog_rep_' + o.id, ts: new Date().toISOString(), user: 'Sistem (migrasi v9)', action: 'repair-status', ref: o.si || o.ref || o.id, reason: 'Status dikembalikan ke Selesai / Terkirim — Surat Jalan sudah selesai atau invoice sudah lunas (perbaikan data yang ketimpa import manual)' });
      o.status = 'selesai'; repaired++;
    }
  });
  /* Invoice: TOP default 30 hari & jatuh tempo wajib terisi (JT yang sudah ada TIDAK diubah) */
  state.invoices.forEach(i => {
    if (!i.top) i.top = 30;
    if (!i.due && i.date) { const d = new Date(i.date); d.setDate(d.getDate() + (Number(i.top) || 30)); i.due = d.toISOString().slice(0, 10); }
  });
  state.migrated_v9 = true;
  persist();
  if (repaired) console.log('Migrasi v9: ' + repaired + ' pesanan dikembalikan ke Selesai / Terkirim');
}

/* ---------- RESTORE DARURAT (1x, atas perintah Bos 23 Des 2026) ----------
   Migrasi v10 terbukti membuat duplikat. Fungsi ini HANYA:
   1. Menghapus artefak migrasi v10 (ID berawalan ord_m10_ / sj_m10_ / dsp_m10_).
   2. Membersihkan tautan orderId/dispatchId pada data asli yang menunjuk artefak terhapus.
   3. Mengembalikan status data asli (non-batal) ke "Dalam Perjalanan" sesuai kondisi sebelum migrasi.
   Data asli (46 pesanan / 46 SJ ber-ongkir benar) TIDAK dihapus dan ongkir TIDAK diubah.
   Tidak ada migrasi lain yang dijalankan. Flag migrated_v10 tetap true agar migrasi v10 tidak pernah jalan lagi. */
function cleanupM10() {
  if (state.cleaned_m10) return;
  const isM10 = (id) => /^(ord|sj|dsp)_m10_/.test(String(id || ''));
  const before = { o: state.orders.length, s: state.sj.length, d: state.dispatches.length };
  state.orders = state.orders.filter(o => !isM10(o.id));
  state.sj = state.sj.filter(s => !isM10(s.id));
  state.dispatches = state.dispatches.filter(d => !isM10(d.id));
  state.sj.forEach(s => { if (isM10(s.orderId)) s.orderId = ''; if (isM10(s.dispatchId)) s.dispatchId = null; });
  state.dispatches.forEach(d => { if (isM10(d.orderId)) d.orderId = ''; });
  /* Kondisi sebelum migrasi menurut Bos: semua masih Dalam Perjalanan */
  state.orders.forEach(o => { if (o.status !== 'batal') o.status = 'jalan'; });
  state.sj.forEach(s => { if (s.status !== 'batal') { s.status = 'jalan'; delete s.doneAt; } });
  state.dispatches.forEach(d => { if (d.status !== 'batal') d.status = 'muat'; });
  if (!Array.isArray(state.statusLog)) state.statusLog = [];
  state.statusLog.push({ id: 'slog_restore_' + Date.now(), ts: new Date().toISOString(), user: 'Sistem (restore darurat atas perintah Bos)', action: 'restore-m10', ref: (before.o - state.orders.length) + ' pesanan duplikat dihapus', reason: 'Restore pra-migrasi: hapus ' + (before.o - state.orders.length) + ' pesanan artefak, ' + (before.s - state.sj.length) + ' SJ artefak, ' + (before.d - state.dispatches.length) + ' penugasan artefak. Data asli dipertahankan, ongkir tidak diubah, status dikembalikan ke Dalam Perjalanan.' });
  state.cleaned_m10 = true;
  state.migrated_v10 = true;
  persist();
  console.log('RESTORE darurat selesai: pesanan ' + before.o + '->' + state.orders.length + ', SJ ' + before.s + '->' + state.sj.length + ', penugasan ' + before.d + '->' + state.dispatches.length);
}

/* ---------- OPERASI UBAH STATUS (1x, perintah Bos 23 Des 2026) ----------
   BUKAN migrasi dan BUKAN tombol: TIDAK membuat/menghapus record, TIDAK mengubah
   field apa pun selain `status`. Pesanan & SJ yang masih "jalan" (Dalam Perjalanan)
   diubah jadi "selesai" (Terkirim); Penugasan tertaut (No SI sama) ikut "selesai".
   Ongkir, tanggal, tujuan, driver, plat, No SJ/SI/Invoice, total invoice TIDAK disentuh.
   Jumlah data tetap. Audit Log: tepat 1 baris. Jalan sekali (flag), tidak terulang. */
function statusTerkirim43() {
  if (state.status_terkirim_done) return;
  const norm = (x) => String(x || '').trim().toLowerCase();
  const siOrder = (o) => norm(o.si || o.ref);
  const siSJ = (s) => norm(s.si || s.ref);
  let nO = 0, nS = 0, nD = 0;
  const siChanged = new Set();
  state.orders.forEach(o => { if (o.status === 'jalan') { o.status = 'selesai'; nO++; siChanged.add(siOrder(o)); } });
  state.sj.forEach(s => { if (s.status === 'jalan') { s.status = 'selesai'; nS++; siChanged.add(siSJ(s)); } });
  state.dispatches.forEach(d => {
    if (d.status === 'batal' || d.status === 'selesai') return;
    const o = state.orders.find(x => x.id === d.orderId);
    const s = state.sj.find(x => x.dispatchId === d.id || (o && x.orderId === o.id));
    const si = o ? siOrder(o) : (s ? siSJ(s) : '');
    if ((o && o.status === 'selesai') || (s && s.status === 'selesai') || siChanged.has(si)) { d.status = 'selesai'; nD++; }
  });
  state.status_terkirim_done = true;
  if (nO || nS || nD) {
    if (!Array.isArray(state.statusLog)) state.statusLog = [];
    state.statusLog.push({ id: 'slog_st43_' + Date.now(), ts: new Date().toISOString(), user: 'Admin Utama', action: 'ubah-status-terkirim', ref: nO + ' pesanan', reason: 'Ubah status ' + nO + ' pesanan jadi Terkirim oleh Admin Utama, 23 Des 2026, karena sudah terkirim semua - hanya ubah status' });
    console.log('Ubah status (hanya field status): ' + nO + ' pesanan, ' + nS + ' SJ, ' + nD + ' penugasan -> Terkirim');
  }
  persist();
}

/* ---------- PERBAIKAN REKONSILIASI (1x, keputusan final Bos 25 Des 2026) ----------
   HANYA 4 perubahan yang diperintahkan Bos, dicocokkan berdasarkan No persis:
   1. SJ-20261216-039.ref -> SI00221296   (sebelumnya kosong)
   2. SJ-20261216-041.ref -> SI00221843   (sebelumnya SI00222098)
   3. SJ-20261203-011.ref -> SI00224233   (sebelumnya SI00226987)
      + INV-20261203-022.ref typo SI0024233 -> SI00224233
   4. INV-20261203-023: amount & total 4.500.000 -> 4.200.000 (tarif final customer),
      PPh 23 dihitung ulang 2% x 4.200.000 = 84.000. Ongkos SJ-20261216-052 TIDAK disentuh.
   TIDAK membuat/menghapus record, TIDAK mengubah field/data lain.
   Guard: nilai lama diverifikasi dulu; bila sudah benar, dilewati. Audit Log 1 baris.
   Jalan sekali (flag fix_rekon_25des_done), restart tidak mengulang. */
function fixRekon25Des() {
  if (state.fix_rekon_25des_done) return;
  const changes = [];
  let applied = 0;
  const linkSI = (no, si) => {
    const s = state.sj.find(x => x.no === no);
    if (!s) { changes.push(no + ' tidak ditemukan (dilewati)'); return; }
    if (s.ref === si) { changes.push(no + ' sudah ' + si); return; }
    const old = s.ref || '(kosong)';
    s.ref = si; applied++;
    changes.push(no + '.ref ' + old + ' -> ' + si);
  };
  linkSI('SJ-20261216-039', 'SI00221296');
  linkSI('SJ-20261216-041', 'SI00221843');
  linkSI('SJ-20261203-011', 'SI00224233');
  const i22 = state.invoices.find(x => x.no === 'INV-20261203-022');
  if (i22 && String(i22.ref || '').includes('SI0024233')) {
    const old = i22.ref;
    i22.ref = String(i22.ref).split('SI0024233').join('SI00224233'); applied++;
    changes.push('INV-20261203-022.ref ' + old + ' -> ' + i22.ref);
  }
  const i23 = state.invoices.find(x => x.no === 'INV-20261203-023');
  if (i23 && Number(i23.amount) === 4500000) {
    const rate = (state.tax && Number(state.tax.pph23Rate)) || 2;
    const oldPph = i23.pph23Amt || 0;
    i23.amount = 4200000;
    i23.total = 4200000 + (Number(i23.ppnAmt) || 0);
    i23.pph23Amt = i23.pph23 ? Math.round(4200000 * rate / 100) : 0; applied++;
    changes.push('INV-20261203-023 amount/total 4500000 -> ' + i23.amount + '/' + i23.total + ', PPh23 ' + oldPph + ' -> ' + i23.pph23Amt);
  }
  state.fix_rekon_25des_done = true;
  if (applied) {
    if (!Array.isArray(state.statusLog)) state.statusLog = [];
    state.statusLog.push({ id: 'slog_rekon25_' + Date.now(), ts: new Date().toISOString(), user: 'Admin Utama (keputusan final Bos 25 Des 2026)', action: 'fix-rekonsiliasi', ref: '3 SJ + 2 invoice', reason: 'Perbaikan rekonsiliasi atas perintah Bos: ' + changes.join('; ') + '. Selain itu tidak ada data yang diubah.' });
  }
  persist();
  console.log('Perbaikan rekonsiliasi 25 Des (1x, ' + applied + ' perubahan): ' + changes.join(' | '));
}

/* ---------- v60: migrasi keamanan (1x) — hash PIN teks-biasa & kode lacak acak ---------- */
function migrateSecurity() {
  let pins = 0;
  state.users.forEach(u => { if (u.pin && !isHashedPin(u.pin)) { u.pin = hashPin(u.pin); pins++; } });
  const tok = ensureTrackTokens();
  if (pins || tok) { persist(); console.log('Migrasi keamanan v60: ' + pins + ' PIN di-hash scrypt' + (tok ? ', kode lacak acak dibuat' : '')); }
}

/* ---------- v61: cabut paksa sesi Karim (1x saat boot/deploy) ---------- */
function migrateRevokeKarim() {
  if (state.revoked_karim_v61) return;
  const k = state.users.find(u => /karim/i.test(u.name || '') || /karim/i.test(u.username || ''));
  if (k) {
    k.sessEpoch = (k.sessEpoch || 0) + 1;
    for (const t in sessions) { const s = sessions[t]; if ((typeof s === 'string' ? s : s.uid) === k.id) delete sessions[t]; }
    console.log('v61: SEMUA sesi login Karim dicabut paksa — wajib login ulang.');
  }
  state.revoked_karim_v61 = true; persist();
}

/* ---------- PERBAIKAN KEUANGAN TAHAP 1 (1x, perintah Bos 29 Des 2026) ----------
   1. Saldo awal BANK BCA Rp 60.000.000 fiktif -> 0.
   2. Pinjaman DIAN Rp 64.000.000 (2026-11-23) & Rp 41.300.000 (2026-12-02) sudah
      tercatat di debts tapi belum masuk kas: tambah 2 transaksi kas masuk ke BANK BCA
      (src 'debt', refId record debts; dicocokkan berdasarkan pokok + tanggal persis).
   TIDAK mengubah pembayaran, biaya, invoice, SJ, atau record debts itu sendiri.
   Guard: opening hanya diubah bila bukan 0; kas masuk dilewati bila sudah ada.
   Jalan sekali (flag fix_kas_pinjaman_done), restart tidak mengulang. Audit Log 1 baris. */
function fixKasPinjaman() {
  if (state.fix_kas_pinjaman_done) return;
  const changes = [];
  const bank = (state.cashAccounts || []).find(a => a.type === 'bank' && /bca/i.test(a.name || ''));
  if (!bank) {
    changes.push('Akun BANK BCA tidak ditemukan — tidak ada perubahan');
  } else {
    if (Number(bank.opening) !== 0) { changes.push('Saldo awal ' + bank.name + ' Rp ' + bank.opening + ' (fiktif) -> 0'); bank.opening = 0; }
    else changes.push('Saldo awal ' + bank.name + ' sudah 0');
    [{ principal: 64000000, date: '2026-11-23' }, { principal: 41300000, date: '2026-12-02' }].forEach((L, i) => {
      const d = (state.debts || []).find(x => Number(x.principal) === L.principal && x.date === L.date);
      if (!d) { changes.push('Pinjaman Rp ' + L.principal + ' tgl ' + L.date + ' tidak ditemukan di debts (dilewati)'); return; }
      if ((state.cashTx || []).some(t => t.src === 'debt' && t.refId === d.id && t.type === 'in')) { changes.push('Kas masuk pinjaman ' + d.creditor + ' sudah ada (dilewati)'); return; }
      state.cashTx.push({ id: 'ctx_loan' + (i + 1) + '_fixkas', date: d.date, accountId: bank.id, type: 'in', amount: d.principal, note: 'Pinjaman masuk dari ' + d.creditor + ' — sumber: catatan Hutang/Pinjaman (dana pembayar sewa)', ref: d.id, src: 'debt', refId: d.id });
      changes.push('Kas masuk BANK BCA: pinjaman ' + d.creditor + ' Rp ' + d.principal + ' tgl ' + d.date);
    });
  }
  state.fix_kas_pinjaman_done = true;
  if (!Array.isArray(state.statusLog)) state.statusLog = [];
  state.statusLog.push({ id: 'slog_fixkas_' + Date.now(), ts: new Date().toISOString(), user: 'Sistem (perbaikan keuangan Tahap 1, perintah Bos 29 Des 2026)', action: 'fix-kas-pinjaman', ref: 'BANK BCA + 2 pinjaman', reason: changes.join('; ') + '. Pembayaran, biaya, invoice, SJ tidak diubah.' });
  persist();
  console.log('Perbaikan keuangan Tahap 1 (1x): ' + changes.join(' | '));
}

/* ---------- PERBAIKAN KAS TAHAP 1 SISA (1x, perintah Bos 29 Des 2026, v70) ----------
   Pembayaran INV-20261203-007 & INV-20261203-010 salah masuk Kas Kecil; harusnya BANK BCA
   (saldo BCA asli di m-banking Rp 51.861.600). HANYA memindahkan accountId transaksi kas
   otomatis (src 'payment') milik 2 invoice itu dari akun Kas Kecil ke BANK BCA.
   Jumlah, tanggal, note, ref, src, refId transaksi TIDAK diubah. TIDAK mengubah invoice,
   pembayaran lain, biaya, SJ, debts, atau akun kas. Total kas riil tetap (hanya pindah akun).
   Guard: hanya pindah bila transaksi masih di akun Kas Kecil; bila sudah di BCA / di akun
   lain / tidak ditemukan, dilewati. Jalan sekali (flag fix_kas_inv007010_done), restart
   tidak mengulang. Audit Log 1 baris. */
function fixKasInv007010() {
  if (state.fix_kas_inv007010_done) return;
  const changes = [];
  let moved = 0, total = 0;
  const bank = (state.cashAccounts || []).find(a => a.type === 'bank' && /bca/i.test(a.name || ''));
  const kecil = (state.cashAccounts || []).find(a => a.type === 'kecil');
  if (!bank || !kecil) {
    changes.push('Akun BANK BCA / Kas Kecil tidak ditemukan — tidak ada perubahan');
  } else {
    ['INV-20261203-007', 'INV-20261203-010'].forEach(no => {
      const inv = (state.invoices || []).find(i => i.no === no);
      if (!inv) { changes.push(no + ' tidak ditemukan (dilewati)'); return; }
      const pays = (state.payments || []).filter(p => p.invoiceId === inv.id);
      if (!pays.length) { changes.push(no + ' belum ada pembayaran (dilewati)'); return; }
      pays.forEach(p => {
        const txs = (state.cashTx || []).filter(t => t.src === 'payment' && t.refId === p.id && t.type === 'in');
        if (!txs.length) { changes.push(no + ' tidak punya mutasi kas (dilewati)'); return; }
        txs.forEach(t => {
          if (t.accountId === bank.id) { changes.push(no + ' sudah di ' + bank.name + ' (dilewati)'); return; }
          if (t.accountId !== kecil.id) { changes.push(no + ' ada di akun lain (' + t.accountId + '), bukan Kas Kecil — dilewati'); return; }
          t.accountId = bank.id; moved++; total += Number(t.amount) || 0;
          changes.push(no + ': Rp ' + t.amount + ' pindah ' + kecil.name + ' -> ' + bank.name);
        });
      });
    });
  }
  state.fix_kas_inv007010_done = true;
  if (!Array.isArray(state.statusLog)) state.statusLog = [];
  state.statusLog.push({ id: 'slog_fixkas70_' + Date.now(), ts: new Date().toISOString(), user: 'Sistem (perbaikan Kas Tahap 1 sisa, perintah Bos 29 Des 2026)', action: 'fix-kas-inv007010', ref: '2 pembayaran invoice', reason: changes.join('; ') + '. Total dipindah Rp ' + total + '. Invoice, pembayaran lain, biaya, SJ tidak diubah; total kas tetap.' });
  persist();
  console.log('Perbaikan Kas v70 (1x, ' + moved + ' mutasi, Rp ' + total + '): ' + changes.join(' | '));
}

/* ---------- v77: bersihkan 2 transaksi kas yatim pembayaran sewa hasil tes (1x, perintah Bos 31 Des 2026, koreksi) ----------
   Data operasional SJ-20261231-116 (GAFUR) DAN SJ-20261230-115 (SAHLAN, penugasan TOMI) sudah dihapus manual,
   tapi mutasi pelunasan sewanya (masing-masing Rp 600.000 dari BANK BCA) tertinggal. Keduanya hasil tes.
   Yang dihapus HANYA mutasi src 'rent'/'rentdimuka' yang: (1) keterangannya menyebut SJ-20261231-116 atau
   SJ-20261230-115, DAN (2) refId-nya sudah tidak ada di sj maupun rentDebts. Saldo BCA kembali Rp 51.861.600.
   SEKALIAN audit (LAPOR SAJA, TIDAK hapus): transaksi kas otomatis lain (src payment/expense/debt/rent/rentdimuka)
   yang modul asalnya sudah tidak ada — daftarnya dicatat di Catatan Aktivitas untuk ditinjau Bos.
   Bila tidak ada yang dibersihkan & tidak ada yatim lain, server tidak menulis apa pun. */
function fixSewaYatim77() {
  if (state.fix_sewa_yatim77_done) return;
  const sjIds = new Set((state.sj || []).map(s => s.id));
  const rdIds = new Set((state.rentDebts || []).map(d => d.id));
  const yatim = (state.cashTx || []).filter(t => (t.src === 'rent' || t.src === 'rentdimuka') && /SJ-20261231-116|SJ-20261230-115/.test(t.note || '') && !sjIds.has(t.refId) && !rdIds.has(t.refId));
  /* audit yatim lain: sumber otomatis hilang — dilaporkan, TIDAK dihapus */
  const collIds = { payments: new Set((state.payments || []).map(x => x.id)), expenses: new Set((state.expenses || []).map(x => x.id)), debts: new Set((state.debts || []).map(x => x.id)) };
  const yatimLain = (state.cashTx || []).filter(t => {
    if (!t.src || yatim.includes(t)) return false;
    if (t.src === 'rent') return !sjIds.has(t.refId) && !rdIds.has(t.refId);
    if (t.src === 'rentdimuka') return !sjIds.has(t.refId);
    const coll = { payment: 'payments', expense: 'expenses', debt: 'debts' }[t.src];
    return coll ? !collIds[coll].has(t.refId) : false;
  });
  if (!yatim.length && !yatimLain.length) return; /* tidak ada apa-apa — jangan tulis apa pun (data & suite lama tak tersentuh) */
  let total = 0;
  yatim.forEach(t => { total += Number(t.amount) || 0; });
  if (yatim.length) state.cashTx = (state.cashTx || []).filter(t => !yatim.includes(t));
  state.fix_sewa_yatim77_done = true;
  const accName = id => ((state.cashAccounts || []).find(a => a.id === id) || {}).name || id;
  const daftar = yatimLain.map(t => (t.date || '?') + ' Rp ' + (Number(t.amount) || 0).toLocaleString('id-ID') + ' ' + accName(t.accountId) + ' — ' + (t.note || '(tanpa keterangan)') + ' [src:' + t.src + ', refId ' + t.refId + ' tidak ditemukan]');
  if (!Array.isArray(state.statusLog)) state.statusLog = [];
  state.statusLog.push({ id: 'slog_sewayatim77_' + Date.now(), ts: new Date().toISOString(), user: 'Sistem (pembersihan kas yatim sewa + audit, perintah Bos 31 Des 2026)', action: 'fix-sewa-yatim77', ref: 'SJ-20261231-116 & SJ-20261230-115', reason: (yatim.length ? 'Dihapus ' + yatim.length + ' mutasi yatim pembayaran sewa hasil tes (SJ-20261231-116 GAFUR & SJ-20261230-115 SAHLAN) total Rp ' + total.toLocaleString('id-ID') + ' — saldo akun terkait kembali. ' : 'Tidak ada mutasi yatim SJ-116/115 yang dihapus. ') + (yatimLain.length ? 'Audit: ' + yatimLain.length + ' transaksi kas otomatis LAIN yang modul asalnya sudah tidak ada (TIDAK dihapus, perlu ditinjau): ' + daftar.join(' | ') : 'Audit: tidak ada transaksi kas otomatis yatim lain.') });
  persist();
  console.log('v77 pembersihan kas yatim sewa (1x): ' + yatim.length + ' mutasi dihapus (Rp ' + total + '), ' + yatimLain.length + ' yatim lain dilaporkan');
}

/* ---------- boot ---------- */
(async () => {
  if (SB_MODE) {
    console.log('Mode penyimpanan: Supabase');
    try {
      await sb('/storage/v1/bucket', 'POST', { id: 'media', name: 'media', public: false }).catch(() => {});
      const row = await sbLoadRow('main');
      if (row && row.data) { state = row.data; rev = Number(row.rev) || 0; }
      const srow = await sbLoadRow('sessions');
      if (srow && srow.data) sessions = srow.data;
      const crow = await sbLoadRow('chats');
      if (crow && crow.data) chats = crow.data;
      const mrows = await sb('/rest/v1/app_media?select=meta', 'GET');
      if (Array.isArray(mrows)) mediaMeta = mrows.map(r => r.meta).filter(Boolean);
      const base = seed(); for (const k in base) if (!(k in state)) state[k] = base[k];
      migrate(); migrate6(); migrate8(); migrate9(); cleanupM10(); statusTerkirim43(); fixRekon25Des(); migrateSecurity(); migrateRevokeKarim(); fixKasPinjaman(); fixKasInv007010(); fixSewaYatim77();
      if (!row) persist();
    } catch (e) { console.error('Gagal memuat dari Supabase:', e.message); process.exit(1); }
  } else {
    console.log('Mode penyimpanan: file (' + DATA_DIR + ')');
    fileEnsure();
    const s = fileRead('state.json', null);
    if (s && s.state) { state = s.state; rev = Number(s.rev) || 0; }
    sessions = fileRead('sessions.json', {});
    chats = fileRead('chats.json', {});
    mediaMeta = fileRead('media.json', []);
    const base = seed(); for (const k in base) if (!(k in state)) state[k] = base[k];
    migrate(); migrate6(); migrate8(); migrate9(); cleanupM10(); statusTerkirim43(); fixRekon25Des(); migrateSecurity(); migrateRevokeKarim(); fixKasPinjaman(); fixKasInv007010(); fixSewaYatim77();
    if (!s) persist();
  }
  server.listen(PORT, HOST, () => console.log('Abadi Transport Online jalan di http://' + HOST + ':' + PORT));
})();