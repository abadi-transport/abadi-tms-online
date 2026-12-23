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
  cashAccounts: [
    { id: 'ca_besar', name: 'Kas Besar (Total Omset)', type: 'besar', opening: 0, budget: 0, period: 'bulanan' },
    { id: 'ca_kecil', name: 'Kas Kecil (Operasional)', type: 'kecil', opening: 0, budget: 0, period: 'mingguan' },
    { id: 'ca_bank', name: 'Bank', type: 'bank', opening: 0, budget: 0, period: 'bulanan' }
  ],
  cashTx: [], audits: [], statusLog: [], finance: { modal: 0, kasAwal: 0 }, stock: [],
  tax: { pph23Rate: 2, ppnRate: 1.1, defaultPungut: true, pkp: false },
  counters: { order: 1, dispatch: 1, sj: 1, invoice: 1, expense: 1, stock: 1, payment: 1, asset: 1, debt: 1, cash: 1, audit: 1 },
  session: null
});

let state = seed();
let mediaMeta = [];          // [{id,sjId,momen,kind,ts,mime,uploadedBy}]
let sessions = {};           // token -> userId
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
      if (SB_MODE) { await sbSaveRow('main', state, rev); await sbSaveRow('sessions', sessions, 0); }
      else { fileWrite('state.json', { state, rev }); fileWrite('sessions.json', sessions); }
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
function send(res, code, obj, headers) { const b = JSON.stringify(obj); res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }, headers || {})); res.end(b); }
function readBody(req) { return new Promise((res, rej) => { const chunks = []; let n = 0; req.on('data', c => { n += c.length; if (n > MAX_BODY) { rej(new Error('body terlalu besar')); req.destroy(); } else chunks.push(c); }); req.on('end', () => res(Buffer.concat(chunks))); req.on('error', rej); }); }
function parseCookies(req) { const out = {}; (req.headers.cookie || '').split(';').forEach(p => { const i = p.indexOf('='); if (i > 0) out[p.slice(0, i).trim()] = p.slice(i + 1).trim(); }); return out; }
function authUser(req) { const t = parseCookies(req).sid; const uid = t && sessions[t]; const u = uid ? state.users.find(x => x.id === uid) : null; return u && u.active === false ? null : u; }
const clientIdOf = (req) => req.headers['x-client-id'] || '';

/* ---------- state untuk klien (PIN tidak pernah dikirim; driver tanpa data keuangan) ---------- */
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
  }
  if (user.role === 'staff') {
    /* Admin Terbatas: tanpa data keuangan (biaya, hutang, aset, opname, stok, modal) */
    out.expenses = []; out.debts = []; out.assets = []; out.audits = []; out.stock = [];
    out.finance = { modal: 0, kasAwal: 0 };
  }
  return out;
}

/* ---------- guard merge per peran (keamanan data) ---------- */
const PERM_COLLECTIONS = {
  orders: ['orders'], dispatch: ['dispatches'], sj: ['sj', 'positions'], tracking: ['positions'],
  routes: ['routes'], expenses: ['expenses', 'cashTx'], expShort: ['expenses', 'cashTx'], expLong: ['expenses', 'cashTx'],
  invoices: ['invoices'], payments: ['payments', 'invoices', 'cashTx'], debts: ['debts', 'expenses', 'cashTx'],
  cash: ['cashAccounts', 'cashTx'], audit: ['audits', 'stock', 'cashAccounts', 'cashTx'], stock: ['stock'], assets: ['assets']
};
function maxCounters(a, b) { const out = Object.assign({}, a); for (const k in (b || {})) out[k] = Math.max(Number(out[k]) || 0, Number(b[k]) || 0); return out; }
function mergeState(incoming, user, deviceId) {
  const inc = JSON.parse(JSON.stringify(incoming || {}));
  delete inc.session;
  const lockOkSrv = (d) => !d.lockDevice || d.lockDevice === deviceId;
  let out;
  if (user.role === 'admin') {
    out = Object.assign({}, state, inc);
  } else if (user.role === 'owner') {
    /* Owner: menulis semua modul operasional, TIDAK boleh mengubah Pengaturan (users/company/tax/finance/customers/vehicles/destinations) */
    out = Object.assign({}, state);
    const allow = new Set(['statusLog']); Object.values(PERM_COLLECTIONS).forEach(cs => cs.forEach(c => allow.add(c)));
    for (const c of allow) if (c in inc) out[c] = inc[c];
  } else if (user.role === 'staff') {
    /* Admin Terbatas: HANYA koleksi operasional — keuangan & pengaturan ditolak di server */
    out = Object.assign({}, state);
    const staffPerms = ['orders', 'dispatch', 'sj', 'tracking', 'routes', 'invoices', 'payments'];
    const allow = new Set(['customers', 'vehicles', 'statusLog']);
    staffPerms.forEach(p => (PERM_COLLECTIONS[p] || []).forEach(c => allow.add(c)));
    for (const c of allow) if (c in inc) out[c] = inc[c];
    /* Staff boleh MENAMBAH driver baru langsung (tanpa persetujuan Admin Utama, tanpa mengubah akun lain) */
    if (Array.isArray(inc.users)) {
      const ids = new Set(state.users.map(u => u.id));
      const newDrv = inc.users.filter(u => !ids.has(u.id) && u.role === 'driver');
      if (newDrv.length) out.users = state.users.concat(newDrv.map(u => Object.assign({}, u, { role: 'driver' })));
    }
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
        return u;
      });
      inc.sj.forEach(s => { if (s.driverId === user.id && !out.sj.some(x => x.id === s.id)) out.sj.push(s); }); // autoSJ saat konfirmasi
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
  /* ===== 1 SUMBER KEBENARAN = PESANAN: sinkron status lintas koleksi di server ===== */
  const RANK_O = { baru: 0, diproses: 1, menunggu: 2, jalan: 3, tiba: 4, selesai: 5 };
  const SJ_TO_ORD = { siap: 'menunggu', jalan: 'jalan', tiba: 'tiba', selesai: 'selesai' };
  const ORD_TO_SJ = { baru: 'siap', diproses: 'siap', menunggu: 'siap', jalan: 'jalan', tiba: 'tiba', selesai: 'selesai', batal: 'batal' };
  const ORD_TO_DISP = { baru: 'pending', diproses: 'pending', menunggu: 'pending', jalan: 'muat', tiba: 'bongkar', selesai: 'selesai', batal: 'batal' };
  const RANK_D = { pending: 0, diterima: 1, muat: 2, bongkar: 3, selesai: 4 };
  const orderOf = (s) => out.orders.find(x => x.id === s.orderId) || out.orders.find(x => x.id === (out.dispatches.find(d => d.id === s.dispatchId) || {}).orderId);
  /* SJ berubah (mis. driver) -> Pesanan ikut MAJU (tidak boleh mundur) */
  if (Array.isArray(out.sj)) out.sj.forEach(s => {
    const old = state.sj.find(x => x.id === s.id);
    if (!old || old.status === s.status) return;
    const o = orderOf(s);
    if (!o || o.status === 'batal' || o.status === 'selesai') return;
    if (s.status === 'batal') { o.status = 'batal'; return; }
    const t = SJ_TO_ORD[s.status];
    if (t && (RANK_O[t] ?? -1) > (RANK_O[o.status] ?? -1)) o.status = t;
  });
  /* Pesanan berubah -> SJ & Penugasan ikut (cermin status pesanan) */
  if (Array.isArray(out.orders)) out.orders.forEach(o => {
    const old = state.orders.find(x => x.id === o.id);
    if (!old || old.status === o.status) return;
    const s = out.sj.find(x => x.orderId === o.id) || out.sj.find(x => x.dispatchId && (out.dispatches.find(d => d.id === x.dispatchId) || {}).orderId === o.id);
    if (s && (s.status !== 'batal' || o.status === 'batal')) {
      s.status = ORD_TO_SJ[o.status] || s.status;
      if (s.status === 'tiba' && !s.tibaAt) s.tibaAt = new Date().toISOString();
      if (s.status === 'selesai' && !s.doneAt) s.doneAt = new Date().toISOString();
    }
    const d = out.dispatches.find(x => x.orderId === o.id && x.status !== 'batal');
    if (d) {
      const t = ORD_TO_DISP[o.status];
      if (t === 'batal' || t === 'selesai') d.status = t;
      else if ((RANK_D[t] ?? -1) > (RANK_D[d.status] ?? -1)) d.status = t;
    }
  });
  // PIN tidak dikirim ke klien — pertahankan PIN tersimpan saat admin menyimpan users
  if (Array.isArray(out.users)) out.users = out.users.map(u => { const old = state.users.find(x => x.id === u.id); if (old && (u.pin === undefined || u.pin === null || u.pin === '')) u.pin = old.pin; return u; });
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

  // publik: lacak pengiriman untuk pelanggan (tanpa login)
  if (p === '/api/public/track' && req.method === 'GET') {
    const no = (url.searchParams.get('no') || '').trim().toLowerCase();
    const s = state.sj.find(x => String(x.no).toLowerCase() === no && x.status !== 'batal');
    if (!s) return send(res, 404, { ok: false, error: 'Surat jalan tidak ditemukan' });
    const d = s.dispatchId ? state.dispatches.find(x => x.id === s.dispatchId) : null;
    const o = d ? state.orders.find(x => x.id === d.orderId) : null;
    return send(res, 200, { ok: true, company: state.company.name, no: s.no, status: s.status, origin: s.origin, dest: s.dest, plate: s.plate, driverName: s.driverName || (state.users.find(u => u.id === s.driverId) || {}).name || '', custName: s.custName, date: s.date, positions: state.positions[s.id] || [], orderDate: (o && o.date) || s.date, orderRef: (o && o.ref) || '', dispatchWhen: (d && d.when) || s.date, confirmAt: (d && d.confirmAt) || null, tibaAt: s.tibaAt || null, doneAt: s.doneAt || null });
  }

  if (p === '/api/state' && req.method === 'GET') {
    if (!user) return send(res, 200, { ok: false, users: state.users.map(u => ({ id: u.id, name: u.name, role: u.role })) });
    return send(res, 200, { ok: true, rev, state: clientState(user) });
  }

  if (p === '/api/login' && req.method === 'POST') {
    const b = JSON.parse((await readBody(req)).toString() || '{}');
    const u = state.users.find(x => x.id === b.userId);
    if (!u || String(b.pin) !== String(u.pin)) return send(res, 401, { ok: false, error: 'PIN salah' });
    if (u.active === false) return send(res, 403, { ok: false, error: 'Akun ini dinonaktifkan oleh Admin 1 — hubungi admin' });
    const token = crypto.randomBytes(24).toString('hex');
    sessions[token] = u.id; persist();
    return send(res, 200, { ok: true, rev, state: clientState(u) }, { 'Set-Cookie': 'sid=' + token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000' });
  }

  if (p === '/api/logout' && req.method === 'POST') {
    const t = parseCookies(req).sid; if (t) { delete sessions[t]; persist(); }
    return send(res, 200, { ok: true }, { 'Set-Cookie': 'sid=; Path=/; HttpOnly; Max-Age=0' });
  }

  if (!user) return send(res, 401, { ok: false, error: 'Belum login' });

  if (p === '/api/state' && req.method === 'PUT') {
    const b = JSON.parse((await readBody(req)).toString() || '{}');
    state = mergeState(b.state, user, req.headers['x-device-id'] || '');
    bump(clientIdOf(req));
    return send(res, 200, { ok: true, rev });
  }

  if (p === '/api/pin' && req.method === 'POST') {
    const b = JSON.parse((await readBody(req)).toString() || '{}');
    if (String(b.old) !== String(user.pin)) return send(res, 400, { ok: false, error: 'PIN lama salah' });
    if (!/^\d{4,6}$/.test(String(b.new || ''))) return send(res, 400, { ok: false, error: 'PIN baru harus 4–6 angka' });
    user.pin = String(b.new); bump(clientIdOf(req));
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
    const list = mediaMeta.filter(m => !sjId || m.sjId === sjId).map(m => ({ id: m.id, sjId: m.sjId, momen: m.momen, kind: m.kind, ts: m.ts, url: '/api/media/' + m.id + '/file' }));
    return send(res, 200, { ok: true, items: list });
  }

  const mFile = /^\/api\/media\/([\w-]+)\/file$/.exec(p);
  if (mFile && req.method === 'GET') {
    const meta = mediaMeta.find(m => m.id === mFile[1]);
    if (!meta) return send(res, 404, { ok: false });
    try { const buf = await mediaRead(meta.id); res.writeHead(200, { 'Content-Type': meta.mime || 'application/octet-stream', 'Cache-Control': 'private, max-age=86400', 'Content-Length': buf.length }); return res.end(buf); }
    catch { return send(res, 404, { ok: false }); }
  }

  const mDel = /^\/api\/media\/([\w-]+)$/.exec(p);
  if (mDel && req.method === 'DELETE') {
    const meta = mediaMeta.find(m => m.id === mDel[1]);
    if (!meta) return send(res, 404, { ok: false });
    if (user.role !== 'admin' && meta.uploadedBy !== user.id) return send(res, 403, { ok: false, error: 'Tidak berhak menghapus' });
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
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': noCache ? 'no-cache, no-store, must-revalidate' : 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  try {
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

/* ---------- migrasi v10: 1 SUMBER KEBENARAN = PESANAN ----------
   - Setiap SJ yang belum punya Pesanan -> buatkan Pesanan dari data SJ (status ikut SJ).
   - Setiap SJ ber-driver yang belum punya Penugasan -> buatkan Penugasan.
   - Setiap Pesanan yang belum punya SJ -> buatkan SJ (agar jumlah Pesanan = SJ = Dashboard).
   Tidak membuat duplikat; data lama tidak diubah selain penautan & status maju. */
function migrate10() {
  if (state.migrated_v10) return;
  if (!Array.isArray(state.statusLog)) state.statusLog = [];
  const norm = (x) => String(x || '').trim().toLowerCase();
  const RANK_O = { baru: 0, diproses: 1, menunggu: 2, jalan: 3, tiba: 4, selesai: 5 };
  const SJ_TO_ORD = { siap: 'menunggu', jalan: 'jalan', tiba: 'tiba', selesai: 'selesai', batal: 'batal' };
  const ORD_TO_SJ = { baru: 'siap', diproses: 'siap', menunggu: 'siap', jalan: 'jalan', tiba: 'tiba', selesai: 'selesai', batal: 'batal' };
  const SJ_TO_DISP = { siap: 'pending', jalan: 'muat', tiba: 'bongkar', selesai: 'selesai', batal: 'batal' };
  const pad = (n) => String(n).padStart(3, '0');
  const dcomp = (d) => { const x = new Date(d || Date.now()); return '' + x.getFullYear() + String(x.getMonth() + 1).padStart(2, '0') + String(x.getDate()).padStart(2, '0'); };
  let madeO = 0, madeD = 0, madeS = 0, linked = 0;
  const findOrderForSJ = (s) => {
    if (s.orderId) { const o = state.orders.find(x => x.id === s.orderId); if (o) return o; }
    if (s.dispatchId) { const d = state.dispatches.find(x => x.id === s.dispatchId); if (d) { const o = state.orders.find(x => x.id === d.orderId); if (o) return o; } }
    const key = norm(s.si || s.ref);
    if (key) { const o = state.orders.find(x => norm(x.si || x.ref) === key && x.date === s.date && norm(x.dest) === norm(s.dest)); if (o) return o; }
    return null;
  };
  state.sj.forEach(s => {
    let o = findOrderForSJ(s);
    if (!o) {
      o = { id: 'ord_m10_' + s.id, ref: s.si || s.ref || s.no, si: s.si || s.ref || '', date: s.date || new Date().toISOString().slice(0, 10), arrive: '', top: 30, customerId: s.customerId, cargo: s.cargo || '', qty: '', origin: s.origin || 'Terara', dest: s.dest || '', armada: s.armada || '', zona: s.zona || '', note: 'Migrasi otomatis dari Surat Jalan ' + s.no, status: SJ_TO_ORD[s.status] || 'jalan', ongkos: Number(s.ongkos) || 0 };
      state.orders.push(o); madeO++;
    }
    if (s.orderId !== o.id) { s.orderId = o.id; linked++; }
    /* status pesanan ikut SJ (hanya maju) */
    const t = SJ_TO_ORD[s.status];
    if (t && o.status !== 'batal' && (RANK_O[t] ?? -1) > (RANK_O[o.status] ?? -1)) o.status = t;
    /* penugasan dari driver SJ */
    const hasDrv = !!(s.driverId || s.driverName);
    let d = state.dispatches.find(x => x.orderId === o.id && x.status !== 'batal') || (s.dispatchId ? state.dispatches.find(x => x.id === s.dispatchId) : null);
    if (!d && hasDrv) {
      state.counters.dispatch = state.counters.dispatch || 1;
      d = { id: 'dsp_m10_' + s.id, no: 'TGS-' + dcomp(s.date) + '-' + pad(state.counters.dispatch++), orderId: o.id, driverId: s.driverId || '', driverName: s.driverName || '', vehicleId: '', when: s.date, status: SJ_TO_DISP[s.status] || 'muat', confirmAt: (s.date || new Date().toISOString().slice(0, 10)) + 'T00:00:00Z', lockDevice: null, lockAt: null };
      state.dispatches.push(d); madeD++;
    }
    if (d) { if (s.dispatchId !== d.id) s.dispatchId = d.id; if (d.orderId !== o.id) d.orderId = o.id; }
  });
  /* Pesanan tanpa SJ -> buatkan SJ agar jumlah sama */
  state.orders.forEach(o => {
    if (o.status === 'batal') return;
    if (state.sj.some(s => s.orderId === o.id)) return;
    state.counters.sj = state.counters.sj || 1;
    const cust = state.customers.find(c => c.id === o.customerId);
    state.sj.push({ id: 'sj_m10_' + o.id, no: 'SJ-' + dcomp(o.date) + '-' + pad(state.counters.sj++), orderId: o.id, date: o.date, customerId: o.customerId, custName: cust ? cust.name : '', ref: o.si || o.ref || '', si: o.si || '', armada: o.armada || '', zona: o.zona || '', origin: o.origin || 'Terara', dest: o.dest || '', cargo: (o.cargo || '') + (o.qty ? ' (' + o.qty + ')' : ''), plate: '', driverId: '', driverName: '', driverPhone: '', routeId: '', ongkos: Number(o.ongkos) || 0, dispatchId: null, status: ORD_TO_SJ[o.status] || 'siap' });
    madeS++;
  });
  state.statusLog.push({ id: 'slog_m10_' + Date.now(), ts: new Date().toISOString(), user: 'Sistem (migrasi v10)', action: 'migrasi-sj-pesanan', ref: madeO + ' pesanan baru', reason: '1 sumber kebenaran: ' + madeO + ' pesanan dibuat dari SJ, ' + madeD + ' penugasan dibuat dari driver SJ, ' + madeS + ' SJ dibuat dari pesanan, ' + linked + ' SJ ditautkan ke pesanan' });
  state.migrated_v10 = true;
  persist();
  console.log('Migrasi v10: ' + madeO + ' pesanan dari SJ, ' + madeD + ' penugasan, ' + madeS + ' SJ dari pesanan, ' + linked + ' penautan');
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
      const mrows = await sb('/rest/v1/app_media?select=meta', 'GET');
      if (Array.isArray(mrows)) mediaMeta = mrows.map(r => r.meta).filter(Boolean);
      const base = seed(); for (const k in base) if (!(k in state)) state[k] = base[k];
      migrate(); migrate6(); migrate8(); migrate9(); migrate10();
      if (!row) persist();
    } catch (e) { console.error('Gagal memuat dari Supabase:', e.message); process.exit(1); }
  } else {
    console.log('Mode penyimpanan: file (' + DATA_DIR + ')');
    fileEnsure();
    const s = fileRead('state.json', null);
    if (s && s.state) { state = s.state; rev = Number(s.rev) || 0; }
    sessions = fileRead('sessions.json', {});
    mediaMeta = fileRead('media.json', []);
    const base = seed(); for (const k in base) if (!(k in state)) state[k] = base[k];
    migrate(); migrate6(); migrate8(); migrate9(); migrate10();
    if (!s) persist();
  }
  server.listen(PORT, HOST, () => console.log('Abadi Transport Online jalan di http://' + HOST + ':' + PORT));
})();