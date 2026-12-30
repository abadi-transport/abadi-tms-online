/* ===== Aplikasi utama ===== */
(() => {
  const S = DB.get();
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const rid = (p) => p + '_' + Math.random().toString(36).slice(2, 8);
  const today = () => new Date().toISOString().slice(0, 10);
  const fmtDate = (d) => d ? new Date(d).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '-';
  const fmtDateShort = (d) => d ? new Date(d).toLocaleDateString('id-ID', { day: '2-digit', month: 'short' }) : '-';
  const rp = (n) => 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID');
  const num = (n) => (Number(n) || 0).toLocaleString('id-ID');
  const terbilang = (n) => { n = Math.round(Math.abs(Number(n) || 0)); if (n === 0) return 'nol'; const w = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas']; const s = (x) => { if (x < 12) return w[x]; if (x < 20) return s(x - 10) + ' belas'; if (x < 100) return s(Math.floor(x / 10)) + ' puluh' + (x % 10 ? ' ' + s(x % 10) : ''); if (x < 200) return 'seratus' + (x - 100 ? ' ' + s(x - 100) : ''); if (x < 1000) return s(Math.floor(x / 100)) + ' ratus' + (x % 100 ? ' ' + s(x % 100) : ''); if (x < 2000) return 'seribu' + (x - 1000 ? ' ' + s(x - 1000) : ''); if (x < 1e6) return s(Math.floor(x / 1000)) + ' ribu' + (x % 1000 ? ' ' + s(x % 1000) : ''); if (x < 1e9) return s(Math.floor(x / 1e6)) + ' juta' + (x % 1e6 ? ' ' + s(x % 1e6) : ''); return s(Math.floor(x / 1e9)) + ' miliar' + (x % 1e9 ? ' ' + s(x % 1e9) : ''); }; return s(n).replace(/\s+/g, ' ').trim(); };
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const save = () => DB.save();
  let USER = null;
  /* Identitas unik perangkat ini (untuk kunci penugasan driver) */
  const DEVICE_ID = (() => { let d = localStorage.getItem('asi_device_id'); if (!d) { d = 'dev_' + Math.random().toString(36).slice(2, 10); localStorage.setItem('asi_device_id', d); } return d; })();
  const lockOk = (d) => !d.lockDevice || d.lockDevice === DEVICE_ID;

  const STATUS = {
    order: { baru: ['Baru', 'b-wait'], diproses: ['Diproses', 'b-prog'], menunggu: ['Menunggu Driver', 'b-wait'], jalan: ['Dalam Perjalanan', 'b-prog'], tiba: ['Sampai Tujuan', 'b-prog'], selesai: ['Selesai / Terkirim', 'b-done'], batal: ['Batal', 'b-cancel'] },
    disp: { pending: ['Menunggu', 'b-wait'], diterima: ['Diterima', 'b-prog'], muat: ['Dimuat', 'b-prog'], bongkar: ['Dibongkar', 'b-prog'], selesai: ['Selesai', 'b-done'], batal: ['Dibatalkan', 'b-cancel'] },
    sj: { jalan: ['Dalam Perjalanan', 'b-prog'], tiba: ['Tiba/Bongkar', 'b-prog'], selesai: ['Selesai', 'b-done'], batal: ['Dibatalkan', 'b-cancel'] }
  };
  const badge = (map, k) => { const v = map[k] || [k, 'b-wait']; return `<span class="badge ${v[1]}">${v[0]}</span>`; };
  /* Urutan status pesanan DIKUNCI — tidak boleh mundur (kecuali Buka Kunci + alasan + audit) */
  const ORDER_RANK = { baru: 0, diproses: 1, menunggu: 2, jalan: 3, tiba: 4, selesai: 5 };
  const orderLocked = (o) => o && o.status === 'selesai';
  function advanceOrder(o, st) { if (!o || o.status === 'batal' || orderLocked(o)) return; if ((ORDER_RANK[st] ?? -1) > (ORDER_RANK[o.status] ?? -1)) o.status = st; }
  const addDays = (dateStr, days) => { const d = new Date(dateStr || today()); d.setDate(d.getDate() + (Number(days) || 0)); return d.toISOString().slice(0, 10); };
  /* Log status & buka kunci (audit) — terpisah dari opname */
  function logStatus(action, ref, reason) { (S.statusLog = S.statusLog || []).push({ id: rid('slog'), ts: new Date().toISOString(), user: USER ? USER.name : 'Sistem', action, ref, reason: reason || '' }); }

  /* ---------- toast / modal ---------- */
  let toastT;
  function toast(msg, err) { const t = $('#toast'); t.textContent = msg; t.className = 'toast show' + (err ? ' err' : ''); clearTimeout(toastT); toastT = setTimeout(() => t.className = 'toast', 2600); }
  /* ---------- Riwayat navigasi SPA untuk tombol Kembali (HP/PWA Android) ----------
     Setiap pindah halaman & buka popup dicatat ke history browser (pushState).
     popstate menggerakkan UI: tutup popup dulu, lalu mundur halaman sampai Dashboard.
     Tidak logout / reload / ulang login; filter (TBL) & scroll dipertahankan. */
  const HB = {
    inited: false, silent: false, entries: [], cur: 0,
    closeTimer: null, pendingNav: null, lastExitBack: 0,
    scrollEl() { return $('#view'); },
    top() { return this.entries[this.cur - 1] || null; },
    saveScroll() { const t = this.top(); const el = this.scrollEl(); if (t && t.type === 'page' && el) t.scroll = el.scrollTop; },
    init() {
      if (this.inited) return; this.inited = true;
      history.replaceState({ d: 0 }, '');                 /* batas keluar (d=0) */
      this.entries = [{ type: 'page', view: CUR, scroll: 0 }];
      this.cur = 1;
      history.pushState({ d: 1 }, '');                    /* halaman dasar (d=1) */
      window.addEventListener('popstate', (e) => this.onPop(e));
    },
    pushLayer(layer) {
      this.entries.length = this.cur;                     /* buang entri maju, sesuai perilaku browser */
      this.entries.push(layer);
      this.cur = this.entries.length;
      history.pushState({ d: this.cur }, '');
    },
    recordPage(v) {
      const t = this.top();
      if (t && t.type === 'page' && t.view === v) return; /* halaman sama dibuka ulang: jangan dobel catat */
      this.saveScroll();
      for (let i = this.cur - 1; i >= 0 && this.entries[i].type === 'popup'; i--) this.entries[i].dismissed = true;
      rawCloseModal(); closeDrawerUI();
      this.pushLayer({ type: 'page', view: v, scroll: 0 });
    },
    openPopup(layer) {
      if (this.closeTimer) { clearTimeout(this.closeTimer); this.closeTimer = null; }
      const t = this.top();
      if (t && t.type === 'popup') { this.entries[this.cur - 1] = layer; history.replaceState({ d: this.cur }, ''); return; } /* popup->popup: ganti, bukan tumpuk */
      this.saveScroll();
      this.pushLayer(layer);
    },
    userClose() {
      const t = this.top();
      if (!t || t.type !== 'popup') return;
      if (this.closeTimer) clearTimeout(this.closeTimer);
      this.closeTimer = setTimeout(() => { this.closeTimer = null; history.back(); }, 0); /* deferred agar popup->popup bisa batal */
    },
    applyDepth(d) {
      this.cur = d;
      const layer = this.entries[d - 1];
      if (!layer) return;
      if (layer.type === 'popup' && layer.dismissed) { history.back(); return; } /* popup yang sudah ditutup navigasi: lewati */
      let pi = d - 1; while (pi >= 0 && this.entries[pi].type !== 'page') pi--;
      const page = pi >= 0 ? this.entries[pi] : null;
      this.silent = true;
      try {
        if (layer.type === 'page') {
          rawCloseModal(); closeDrawerUI();
          if (CUR !== layer.view) renderView(layer.view);
          const el = this.scrollEl(); if (el) el.scrollTop = layer.scroll || 0;
        } else {
          if (page && CUR !== page.view) { renderView(page.view); const el = this.scrollEl(); if (el) el.scrollTop = page.scroll || 0; }
          if (layer.reopen) layer.reopen();
        }
      } finally { this.silent = false; }
    },
    onPop(e) {
      if (!this.inited) return;
      const d = (e.state && typeof e.state.d === 'number') ? e.state.d : 0;
      if (d <= 0) { this.handleExit(); return; }
      this.applyDepth(d);
      if (this.pendingNav) { const v = this.pendingNav; this.pendingNav = null; go(v); }
    },
    handleExit() {
      const now = Date.now();
      if (now - this.lastExitBack < 2000) { history.back(); return; } /* tekan kedua dalam 2 detik: baru keluar */
      this.lastExitBack = now;
      toast('Tekan Kembali sekali lagi untuk keluar');
      this.cur = 1;
      history.pushState({ d: 1 }, '');
      this.applyDepth(1);
    }
  };
  function rawModal(title, html, onOpen) { clearChatTimer(); $('#gpsWarn')?.classList.add('hidden'); $('#modalTitle').textContent = title; $('#modalBody').innerHTML = html; $('#modal').classList.remove('hidden'); if (onOpen) onOpen(); }
  function rawCloseModal() { clearChatTimer(); chatSjId = null; $('#modal').classList.add('hidden'); if (gpsWarnMsg) { const el = $('#gpsWarn'); if (el) { el.textContent = gpsWarnMsg; el.classList.remove('hidden'); } } }
  function closeDrawerUI() { $('.sidebar')?.classList.remove('open'); closeScrim(); }
  function closeDrawer() { closeDrawerUI(); if (HB.inited && !HB.silent) HB.userClose(); }
  function navTo(v) { const sb = $('.sidebar'); if (sb && sb.classList.contains('open')) { HB.pendingNav = v; closeDrawer(); } else go(v); }
  function modal(title, html, onOpen) {
    rawModal(title, html, onOpen);
    if (HB.inited && !HB.silent) HB.openPopup({ type: 'popup', kind: 'modal', reopen: () => rawModal(title, html, onOpen) });
  }
  function closeModal() {
    rawCloseModal();
    if (HB.inited && !HB.silent) HB.userClose();
  }
  $('#modalClose').onclick = closeModal;
  $('#modal').onclick = (e) => { if (e.target.id === 'modal') closeModal(); };

  /* ---------- auth ---------- */
  const roleLabel = (r) => r === 'admin' ? 'Admin (Akses Penuh)' : r === 'owner' ? 'Owner (Pemilik)' : r === 'staff' ? 'Admin Terbatas' : 'Driver';
  function initLogin() {
    /* v59: login ketik Nama Akun + PIN (tanpa daftar akun). "Ingat akun" hanya menyimpan NAMA (bukan PIN). */
    const nameEl = $('#loginName'), pinEl = $('#loginPin'), rem = $('#loginRemember'), swRow = $('#loginSwitchRow');
    const saved = localStorage.getItem('asi_login_name') || '';
    if (saved) { nameEl.value = saved; swRow.style.display = 'block'; rem.checked = true; setTimeout(() => pinEl.focus(), 300); }
    else setTimeout(() => nameEl.focus(), 300);
    $('#loginSwitch').onclick = (e) => { e.preventDefault(); localStorage.removeItem('asi_login_name'); nameEl.value = ''; swRow.style.display = 'none'; rem.checked = false; nameEl.focus(); };
    $('#loginForm').onsubmit = async (e) => {
      e.preventDefault();
      const username = nameEl.value.trim(); const pin = pinEl.value;
      if (!username) return toast('Isi nama akun Anda', true);
      if (!pin) return toast('Isi PIN', true);
      try {
        await DB.login(username, pin);
        USER = S.users.find(x => x.id === S.session);
        if (rem.checked) localStorage.setItem('asi_login_name', (USER && USER.username) || username.toLowerCase());
        else localStorage.removeItem('asi_login_name');
        enterApp();
      } catch (err) { toast(err.message || 'Nama akun atau PIN salah', true); pinEl.value = ''; pinEl.focus(); }
    };
  }
  function enterApp() {
    $('#login').classList.add('hidden'); $('#shell').classList.remove('hidden');
    $('#userTag').textContent = USER.name; $('#roleTag').textContent = roleLabel(USER.role);
    buildNav(); go(navFor(USER)[0] ? navFor(USER)[0][0] : 'dashboard');
    HB.init();
  }
  document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('#btnLogout')) DB.logout(); });
  function openPinForm() {
    if (!USER) return toast('Masuk dulu untuk mengganti PIN', true);
    modal('Ganti PIN Login — ' + USER.name, `
      <div class="field"><label>PIN Lama</label><input id="pin_old" type="password" inputmode="numeric" maxlength="6"></div>
      <div class="field"><label>PIN Baru (4–6 angka)</label><input id="pin_new" type="password" inputmode="numeric" maxlength="6"></div>
      <div class="field"><label>Ulangi PIN Baru</label><input id="pin_rep" type="password" inputmode="numeric" maxlength="6"></div>
      <div class="form-actions"><button class="btn" id="mCancel">Batal</button><button class="btn btn-navy" id="mSave">Simpan PIN Baru</button></div>`, () => {
      $('#mCancel').onclick = closeModal;
      $('#mSave').onclick = async () => {
        const np = $('#pin_new').value;
        if (!/^\d{4,6}$/.test(np)) return toast('PIN baru harus 4–6 angka', true);
        if (np !== $('#pin_rep').value) return toast('Ulangi PIN baru tidak cocok', true);
        try { await DB.changePin($('#pin_old').value, np); USER.pin = np; closeModal(); toast('PIN diganti — berlaku untuk semua perangkat'); }
        catch (e) { toast(e.message || 'Gagal mengganti PIN', true); }
      };
    });
  }
  document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('#btnPin')) openPinForm(); });
  /* Instal aplikasi: tersedia untuk SEMUA pengguna (admin 1/2/3/4/5 & driver) lewat sidebar */
  const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  document.addEventListener('click', (e) => {
    if (!(e.target.closest && e.target.closest('#btnInstall'))) return;
    if (isStandalone()) return toast('Aplikasi sudah terinstal di perangkat ini — buka dari ikon ASI di layar utama, lalu login sebagai pengguna ini.');
    if (deferredPrompt) { deferredPrompt.prompt(); deferredPrompt.userChoice.then(() => { deferredPrompt = null; }); return; }
    modal('📲 Install Aplikasi ASI', `
      <p style="margin-bottom:10px">Browser belum memunculkan prompt otomatis. Ikuti cara manual sesuai browser di HP ini:</p>
      <div class="card" style="margin-bottom:10px"><strong>Chrome (Android):</strong> ketuk menu <strong>⋮</strong> (pojok kanan atas) → pilih <strong>"Install aplikasi"</strong> atau <strong>"Tambahkan ke layar utama"</strong> → konfirmasi.</div>
      <div class="card" style="margin-bottom:10px"><strong>Samsung Internet:</strong> ketuk menu <strong>☰</strong> → <strong>"Tambahkan halaman ke"</strong> → <strong>"Layar utama"</strong>.</div>
      <div class="card" style="margin-bottom:10px"><strong>iPhone / Safari:</strong> ketuk tombol <strong>Share (kotak dengan panah ↑)</strong> → <strong>"Add to Home Screen"</strong>.</div>
      <p class="muted">Setelah terinstal, buka ikon <strong>ASI</strong> di layar utama → login dengan pengguna & PIN masing-masing (driver memakai PIN driver). Satu aplikasi bisa dipakai bergantian oleh admin & driver di perangkat yang sama.</p>
      <div class="form-actions"><button class="btn btn-navy" id="mOk">Mengerti</button></div>`, () => { $('#mOk').onclick = closeModal; });
  });
  window.addEventListener('appinstalled', () => toast('✅ Aplikasi ASI berhasil diinstal — buka dari layar utama'));

  /* ---------- nav & izin akses ---------- */
  const NAV_ADMIN = [
    ['dashboard', 'Dashboard', '📊'], ['orders', 'Pesanan', '📦'], ['dispatch', 'Penugasan Driver', '🧑‍✈️'],
    ['sj', 'Surat Jalan', '🚚'], ['tracking', 'Tracking', '📍'],
    ['routes', 'Ongkos & Rute', '🛣️'],
    ['expenses', 'Biaya Operasional', '💸'], ['expShort', 'Beban Jangka Pendek', '⏱️'], ['expLong', 'Beban Jangka Panjang', '📅'],
    ['invoices', 'Invoice & Penagihan', '🧾'], ['payments', 'Pembayaran Tagihan', '💰'], ['debts', 'Hutang & Pinjaman Bank', '🏦'],
    ['rentdebts', 'Hutang Sewa', '🚛'],
    ['cash', 'Kas & Bank', '💵'],
    ['romset', 'Laporan Omset', '📈'], ['rkeu', 'Laporan Keuangan', '📒'], ['reports', 'Laporan Neraca & Laba Rugi', '📑'],
    ['audit', 'Audit & Opname', '🔍'], ['stock', 'Stok & Persediaan', '📦'], ['assets', 'Inventaris & Aset', '🏢'],
    ['armada', 'Armada', '🚚'], ['pelanggan', 'Pelanggan', '👥'], ['driver', 'Master Driver', '🧑‍✈️'],
    ['settings', 'Pengaturan', '⚙️']
  ];
  const NAV_DRIVER = [
    ['dashboard', 'Beranda', '📊'], ['orders', 'Pesanan', '📦'], ['myjobs', 'Penugasan Saya', '🧑‍✈️'],
    ['sj', 'Surat Jalan', '🚚'], ['tracking', 'Tracking', '📍']
  ];
  const isAdmin = () => USER.role === 'admin';
  const isOwner = () => USER.role === 'owner';
  const isStaff = () => USER.role === 'staff';
  const isDriver = () => USER.role === 'driver';
  /* Admin Terbatas (Staff/Karim) v58: operasional PENUH tanpa owner.
     Tertutup: Laba Rugi/Keuangan, Pengaturan, Hutang, total biaya bulanan, ubah tarif rute. */
  const STAFF_NAV = [
    ['dashboard', 'Dashboard', '📊'], ['orders', 'Pesanan', '📦'], ['dispatch', 'Penugasan Driver', '🧑‍✈️'],
    ['sj', 'Surat Jalan', '🚚'], ['tracking', 'Tracking', '📍'], ['routes', 'Ongkir & Rute', '🛣️'],
    ['invoices', 'Invoice & Penagihan', '🧾'], ['payments', 'Pembayaran Tagihan', '💰'],
    ['expenses', 'Biaya per Trip', '💸'], ['pelanggan', 'Pelanggan', '👥'], ['armada', 'Armada', '🚚'],
    ['romset', 'Laporan Omset', '📈'], ['piutang', 'Laporan Piutang', '🧾']
  ];
  const canDelete = () => isAdmin(); /* hanya Admin Utama yang boleh hapus permanen */
  const canEditRoutes = () => isAdmin() || isOwner(); /* Admin Terbatas: lihat & pakai rute, TANPA ubah tarif */
  const canCancel = () => isAdmin() || isOwner() || isStaff(); /* Batalkan (soft, alasan wajib) — staff pengganti hapus */
  /* v59: Hapus master KHUSUS OWNER, hanya bila belum dipakai di transaksi mana pun. */
  const canDeleteMaster = () => isOwner();
  function masterUsed(coll, id) {
    const where = [];
    if (coll === 'customers') { const o = S.orders.filter(x => x.customerId === id).length, s = S.sj.filter(x => x.customerId === id).length, i = S.invoices.filter(x => x.customerId === id).length; if (o) where.push(o + ' pesanan'); if (s) where.push(s + ' surat jalan'); if (i) where.push(i + ' invoice'); }
    else if (coll === 'vehicles') { const v = find('vehicles', id) || {}; const d = S.dispatches.filter(x => x.vehicleId === id).length, s = S.sj.filter(x => v.plate && x.plate === v.plate).length; if (d) where.push(d + ' penugasan'); if (s) where.push(s + ' surat jalan'); }
    else if (coll === 'users') { const d = S.dispatches.filter(x => x.driverId === id).length, s = S.sj.filter(x => x.driverId === id).length; if (d) where.push(d + ' penugasan'); if (s) where.push(s + ' surat jalan'); }
    else if (coll === 'debts') { const e = S.expenses.filter(x => x.debtId === id).length, c = S.cashTx.filter(x => x.src === 'debt' && x.refId === id).length; if (e) where.push(e + ' biaya'); if (c) where.push(c + ' mutasi kas'); }
    return where;
  }
  function deleteMaster(coll, id, label) {
    if (!canDeleteMaster()) return toast('Hapus master hanya untuk Owner', true);
    const used = masterUsed(coll, id);
    if (used.length) return toast('Tidak bisa dihapus — ' + label + ' sudah dipakai di ' + used.join(', ') + '. Selesaikan/batalkan transaksi terkait dulu.', true);
    modal('Hapus ' + label, `<p>Yakin hapus <strong>${esc(label)}</strong> secara permanen?</p><p class="muted">Data ini belum dipakai di pesanan/pengiriman/invoice mana pun. Penghapusan tercatat di Catatan Aktivitas.</p>
      <div class="form-actions"><button class="btn" id="mCancel">Batal</button><button class="btn btn-danger" id="mOk">🗑 Hapus Permanen</button></div>`, () => {
      $('#mCancel').onclick = closeModal;
      $('#mOk').onclick = () => { S[coll] = S[coll].filter(x => x.id !== id); save(); closeModal(); go(CUR); toast(label + ' dihapus'); };
    });
  }
  const stamp = (rec) => { if (isStaff()) { rec.createdBy = USER.id; rec.createdByName = USER.name; rec.createdAt = new Date().toISOString(); } return rec; };
  const auditTag = (rec) => rec && rec.createdByName ? `<span class="muted">Dibuat oleh: ${esc(rec.createdByName)}${rec.createdAt ? ', ' + new Date(rec.createdAt).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''}</span>` : '';
  function navFor(u) {
    if (u.role === 'driver') return NAV_DRIVER;
    if (u.role === 'admin') return NAV_ADMIN;
    /* Owner: lihat semua (termasuk Laporan Keuangan & laba) + Catatan Aktivitas. v66: Pengaturan terbatas (hanya saklar Chat). */
    if (u.role === 'owner') return NAV_ADMIN.concat([['activity', 'Catatan Aktivitas', '📝']]);
    if (u.role === 'staff') return STAFF_NAV; /* operasional penuh (v58) */
    const p = Array.isArray(u.perms) ? u.perms : [];
    return NAV_ADMIN.filter(([id]) => p.includes(id) && !['reports', 'romset', 'rkeu'].includes(id));
  }
  function canView(v) { return navFor(USER).some(n => n[0] === v); }
  /* Sidebar SPS-style: kelompok Navy + accordion (tampilan saja, semua menu tetap ada) */
  const NAV_GROUP = {
    dashboard: 'OPERASIONAL', orders: 'OPERASIONAL', dispatch: 'OPERASIONAL', myjobs: 'OPERASIONAL', sj: 'OPERASIONAL', tracking: 'OPERASIONAL',
    routes: 'KEUANGAN', invoices: 'KEUANGAN', payments: 'KEUANGAN', expenses: 'KEUANGAN', expShort: 'KEUANGAN', expLong: 'KEUANGAN', debts: 'KEUANGAN', rentdebts: 'KEUANGAN', cash: 'KEUANGAN', romset: 'KEUANGAN', rkeu: 'KEUANGAN', reports: 'KEUANGAN', piutang: 'KEUANGAN',
    stock: 'LAINNYA / MASTER', assets: 'LAINNYA / MASTER', audit: 'LAINNYA / MASTER', activity: 'LAINNYA / MASTER', armada: 'LAINNYA / MASTER', pelanggan: 'LAINNYA / MASTER', driver: 'LAINNYA / MASTER', settings: 'LAINNYA / MASTER'
  };
  /* Sidebar accordion ala GarudaFood: awal HANYA kategori; klik baru buka anak (satu terbuka sekaligus) */
  const NAV_CATS = [
    { id: 'ops', label: 'Operasional', ico: '📦', ids: ['orders', 'dispatch', 'myjobs', 'sj', 'tracking', 'armada', 'pelanggan', 'driver'] },
    { id: 'keu', label: 'Keuangan', ico: '💰', ids: ['routes', 'expenses', 'expShort', 'expLong', 'invoices', 'payments', 'debts', 'rentdebts', 'cash', 'romset', 'rkeu', 'reports', 'piutang'] },
    { id: 'mst', label: 'Master / Lainnya', ico: '⚙️', ids: ['stock', 'assets', 'audit', 'activity', 'settings'], acts: true }
  ];
  let NAV_OPEN = null;
  function buildNav() {
    const items = navFor(USER);
    const has = (id) => items.some(n => n[0] === id);
    const dashLabel = (items.find(n => n[0] === 'dashboard') || ['', 'Dashboard'])[1];
    let html = `<div class="nav-item nav-dash" data-v="dashboard"><span class="ico">🏠</span><span class="nav-lbl">${dashLabel}</span></div>`;
    NAV_CATS.forEach(cat => {
      const kids = cat.ids.filter(has);
      const acts = cat.acts ? [['btnInstall', '📲', 'Install Aplikasi'], ['btnPin', '🔑', 'Ganti PIN'], ['btnLogout', '🚪', 'Keluar']] : [];
      if (!kids.length && !acts.length) return;
      const open = NAV_OPEN === cat.id;
      html += `<div class="nav-sec ${open ? '' : 'closed'}" data-cat="${cat.id}">
        <div class="nav-sec-head"><span class="nav-sec-ico">${cat.ico}</span><span>${cat.label}</span><span class="nav-chev">${open ? '⌄' : '›'}</span></div>
        <div class="nav-sec-body">`;
      kids.forEach(id => { const it = items.find(n => n[0] === id); html += `<div class="nav-item nav-kid" data-v="${id}"><span class="ico">${it[2]}</span><span class="nav-lbl">${it[1]}</span></div>`; });
      acts.forEach(([id, i, l]) => { html += `<div class="nav-item nav-kid nav-act" id="${id}"><span class="ico">${i}</span><span class="nav-lbl">${l}</span></div>`; });
      html += '</div></div>';
    });
    $('#nav').innerHTML = html;
    $$('#nav .nav-item[data-v]').forEach(n => n.onclick = () => navTo(n.dataset.v));
    $$('#nav .nav-sec-head').forEach(h => h.onclick = () => {
      const id = h.parentElement.dataset.cat;
      NAV_OPEN = NAV_OPEN === id ? null : id;
      syncNav();
    });
    syncNav();
  }
  function syncNav() {
    $$('#nav .nav-sec').forEach(sec => {
      const open = sec.dataset.cat === NAV_OPEN;
      sec.classList.toggle('closed', !open);
      const chev = sec.querySelector('.nav-chev'); if (chev) chev.textContent = open ? '⌄' : '›';
    });
    $$('#nav .nav-item').forEach(n => n.classList.toggle('active', n.dataset.v === CUR));
  }

  /* ---------- router ---------- */
  const VIEWS = {};
  let CUR = 'dashboard';
  let QUIET = false; /* v76: refresh senyap (data remote masuk) — tanpa animasi ulang, tanpa menutup sidebar */
  function go(v) {
    if (USER && USER.active === false) { DB.logout(); return; }
    if (!canView(v)) { toast('Anda tidak punya akses', true); const first = navFor(USER)[0]; v = first ? first[0] : 'dashboard'; if (!canView(v)) { $('#view').innerHTML = '<div class="empty">Tidak ada akses. Hubungi Admin 1.</div>'; return; } }
    if (HB.inited && !HB.silent) HB.recordPage(v);
    renderView(v);
  }
  function renderView(v) {
    CUR = v;
    liveDestroy();
    if (!QUIET) NAV_OPEN = (NAV_CATS.find(c => c.ids.includes(v)) || {}).id || null;
    syncNav();
    const label = ((USER && navFor(USER).find(n => n[0] === v)) || NAV_ADMIN.find(n => n[0] === v) || NAV_DRIVER.find(n => n[0] === v) || ['', v])[1];
    $('#pageTitle') && ($('#pageTitle').textContent = label);
    if (!QUIET) { $('.sidebar')?.classList.remove('open'); closeScrim(); }
    const grp = NAV_GROUP[v] || 'LAINNYA / MASTER';
    const crumb = v === 'dashboard' ? 'Home' : `Home / ${grp} / ${label}`;
    const view = $('#view');
    view.innerHTML = `<div class="page-head"><h1 class="page-title">${esc(label)}</h1><div class="breadcrumb">${esc(crumb)}</div></div>` + (VIEWS[v] ? VIEWS[v]() : '<div class="empty">Tidak tersedia</div>');
    if (QUIET) {
      /* v76: matikan animasi CSS (rise/v-anim) saat refresh senyap — halaman tidak "bergerak sendiri" */
      if (!document.querySelector('#quietStyle')) { const st = document.createElement('style'); st.id = 'quietStyle'; st.textContent = '.view.quiet *{animation:none!important;transition:none!important}'; document.head.appendChild(st); }
      view.classList.add('quiet');
    } else {
      view.classList.remove('quiet');
      view.classList.remove('v-anim'); void view.offsetWidth; view.classList.add('v-anim');
    }
    if (VIEWS[v + '_bind']) VIEWS[v + '_bind']();
    checkDriverNotify(); startAutoGPS(); refreshChatBadges(false);
  }
  $('#btnMenu').onclick = () => {
    const sb = $('.sidebar');
    if (window.matchMedia('(max-width:900px)').matches) {
      sb.classList.toggle('open');
      if (sb.classList.contains('open')) { makeScrim(); if (HB.inited && !HB.silent) HB.openPopup({ type: 'popup', kind: 'drawer', reopen: () => { $('.sidebar').classList.add('open'); makeScrim(); } }); }
      else closeDrawer();
    }
    else $('.shell').classList.toggle('side-collapsed');
  };
  /* Refresh: shimmer 500ms lalu data tampil lagi */
  $('#btnRefresh').onclick = () => { const v = $('#view'); v.classList.add('shimmer'); setTimeout(() => { v.classList.remove('shimmer'); go(CUR); }, 500); };
  /* Ripple halus + scale saat klik tombol/kartu (CSS transform saja) */
  document.addEventListener('pointerdown', (e) => {
    const t = e.target.closest && e.target.closest('.btn,.btn-primary,.quick-item,.kpi,.nav-item');
    if (!t) return;
    const r = document.createElement('span'); r.className = 'ripple';
    const rect = t.getBoundingClientRect(); const sz = Math.max(rect.width, rect.height);
    r.style.width = r.style.height = sz + 'px'; r.style.left = (e.clientX - rect.left - sz / 2) + 'px'; r.style.top = (e.clientY - rect.top - sz / 2) + 'px';
    t.appendChild(r); setTimeout(() => r.remove(), 550);
  });
  function makeScrim() { if (!$('.scrim')) { const d = document.createElement('div'); d.className = 'scrim'; d.onclick = () => closeDrawer(); $('.shell').appendChild(d); } }
  function closeScrim() { $('.scrim')?.remove(); }
  /* HP: geser kiri pada sidebar untuk menutup menu */
  (() => {
    const sb = $('.sidebar'); if (!sb) return;
    let sx = null, sy = null;
    sb.addEventListener('touchstart', e => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
    sb.addEventListener('touchend', e => {
      if (sx === null) return;
      const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
      if (dx < -50 && Math.abs(dx) > Math.abs(dy) * 1.5) { sb.classList.remove('open'); closeScrim(); }
      sx = sy = null;
    }, { passive: true });
  })();

  const find = (arr, id) => S[arr].find(x => x.id === id);
  const custName = (id) => find('customers', id)?.name || '-';
  const vehPlate = (id) => find('vehicles', id)?.plate || '';
  const destDatalist = () => `<datalist id="dl_dest">${(S.destinations || []).map(d => `<option value="${esc(d.name)}">${d.price ? 'Ongkos ' + rp(d.price) : ''}</option>`).join('')}</datalist>`;
  /* Ongkos standar per tujuan dari master Tujuan Pengiriman */
  const destPrice = (name) => { const d = (S.destinations || []).find(x => String(x.name).trim().toLowerCase() === String(name || '').trim().toLowerCase()); return (d && Number(d.price)) || 0; };
  /* Parse berat (ton) dari teks qty, mis. "8 TON" / "8.5 ton" / "8" */
  const parseTons = (q) => { const m = String(q || '').match(/([\d.,]+)/); return m ? Number(m[1].replace(',', '.')) || 0 : 0; };
  const armadaByCode = (code) => (S.armadaTypes || []).find(a => a.code === code);
  const norm = (x) => String(x || '').trim().toLowerCase();
  /* Penawaran aktif untuk pelanggan (cocokkan nama pelanggan ke field customer penawaran) */
  function penawaranFor(customerId) {
    const cn = norm(custName(customerId));
    const list = (S.penawaran || []).filter(p => cn && norm(p.customer).includes(cn));
    return (list.length ? list : (S.penawaran || [])).slice(-1)[0] || null;
  }
  const tujuanList = (customerId) => { const p = penawaranFor(customerId); return p ? p.items : []; };
  const hargaTujuan = (customerId, tujuan, armada) => { const it = tujuanList(customerId).find(i => norm(i.tujuan) === norm(tujuan)); return (it && it.prices && Number(it.prices[armada])) || 0; };
  /* Zona: 1 = dalam Lombok (NTB->NTB), 2 = Lombok->Bali, 3 = Lombok->Jawa */
  /* Zona otomatis dari nama tujuan/toko */
  const zonaTujuan = (dest) => { const d = norm(dest); if (/jawa|surabaya|malang|semarang|jakarta/.test(d)) return 'Zona 3 - Lombok -> Jawa'; if (/lombok|lotim|lotara|loteng|lotbar|mataram|sandubaya|praya|selong|terara|sakra|tanjung|gangga|gerung|bima|dompu|sumbawa|sape/.test(d)) return 'Zona 1 - Dalam Lombok'; return 'Zona 2 - Lombok -> Bali'; };
  const siLabel = (s) => { const v = sjSI(s); return v ? 'SI-' + v : '-'; };
  const destLabel = (x) => esc(x.dest) + (x.armada ? ' - ' + esc(x.armada) + ' ' + (armadaByCode(x.armada)?.maxTon || '') + ' Ton' : '');
  /* Ongkir otomatis dari Master Rute/Ongkir (1 rute = 4 harga armada) — satu-satunya sumber ongkir */
  function calcOngkir(customerId, tujuan, armada) {
    const r = routeByName(tujuan, customerId);
    if (r) { const base = Number(r.prices[armada]) || 0; return { base, discount: 0, total: base, item: { tujuan: r.name, prices: r.prices }, route: r }; }
    const it = tujuanList(customerId).find(i => norm(i.tujuan) === norm(tujuan));
    const base = (it && it.prices && Number(it.prices[armada])) || 0;
    return { base, discount: 0, total: base, item: it || null };
  }
  /* ===== MASTER RUTE TERPADU (tampilan saja — data lama TIDAK diubah) =====
     1 rute = 1 baris = 4 harga (CDD/CDDL/FUSO/TRONTON).
     Sumber: (a) item Master Penawaran (28 tujuan), (b) record S.routes format baru (prices),
     (c) record lama 1 harga per armada (mis. "DEPO MENGWI 8 TON") -> DIGABUNG tampilannya. */
  const DEFAULT_ORIGIN = 'Pabrik Terara, Terara, Lombok Timur, NTB';
  const ARM_BY_TON = { '8': 'CDD', '10': 'CDDL', '18': 'FUSO', '23': 'TRONTON' };
  function splitRouteName(name) {
    const s = String(name || '').trim().replace(/\)+$/, '');
    const m = s.match(/^(.*?)\s*[-(]?\s*(CDDL|CDD|FUSO|TRONTON)?\s*((?:8|10|18|23)\s*TON)?\s*$/i);
    if (!m || (!m[2] && !m[3])) return { base: s, arm: null };
    const arm = m[3] ? ARM_BY_TON[m[3].match(/\d+/)[0]] : m[2].toUpperCase();
    return { base: m[1].trim(), arm: ['CDD', 'CDDL', 'FUSO', 'TRONTON'].includes(arm) ? arm : null };
  }
  function routeList() {
    const map = new Map();
    (S.penawaran || []).forEach(p => (p.items || []).forEach(it => {
      map.set(norm(it.tujuan), { name: it.tujuan, origin: DEFAULT_ORIGIN, dest: it.tujuan, prices: { CDD: Number(it.prices.CDD) || 0, CDDL: Number(it.prices.CDDL) || 0, FUSO: Number(it.prices.FUSO) || 0, TRONTON: Number(it.prices.TRONTON) || 0 }, rateTon: Number(it.rateTon) || 0, customerId: '', zona: zonaTujuan(it.tujuan), fromPenawaran: true });
    }));
    /* Record lama (1 harga): gabung ke baris dasar sesuai nama — hanya tampilan, data tidak disentuh */
    (S.routes || []).forEach(r => {
      if (r.prices || r.deleted) return;
      const sp = splitRouteName(r.name); const key = norm(sp.base);
      let row = map.get(key);
      if (!row) { row = { name: sp.base, origin: DEFAULT_ORIGIN, dest: sp.base, prices: { CDD: 0, CDDL: 0, FUSO: 0, TRONTON: 0 }, rateTon: 0, customerId: '', zona: zonaTujuan(sp.base), fromOld: true }; map.set(key, row); }
      if (sp.arm && Number(r.price)) row.prices[sp.arm] = Number(r.price);
      else if (!sp.arm && Number(r.price) && !row.fromPenawaran) row.prices.CDD = Number(r.price);
      if (r.origin) row.origin = r.origin;
      if (r.dest) row.dest = r.dest;
      if (r.customerId) row.customerId = r.customerId;
      if (r.pricePerTon) row.rateTon = Number(r.pricePerTon);
      (row.oldIds = row.oldIds || []).push(r.id);
    });
    /* Record format baru (4 harga) menimpa baris dasar; tombstone (deleted) menyembunyikan */
    const tombs = new Set();
    (S.routes || []).forEach(r => {
      if (r.deleted) { tombs.add(norm(r.name)); return; }
      if (!r.prices) return;
      map.set(norm(r.name), { name: r.name, origin: r.origin || DEFAULT_ORIGIN, dest: r.dest || r.name, prices: { CDD: Number(r.prices.CDD) || 0, CDDL: Number(r.prices.CDDL) || 0, FUSO: Number(r.prices.FUSO) || 0, TRONTON: Number(r.prices.TRONTON) || 0 }, sewa: r.sewa ? { CDD: Number(r.sewa.CDD) || 0, CDDL: Number(r.sewa.CDDL) || 0, FUSO: Number(r.sewa.FUSO) || 0, TRONTON: Number(r.sewa.TRONTON) || 0 } : null, rateTon: Number(r.pricePerTon) || 0, customerId: r.customerId || '', zona: r.zona || zonaTujuan(r.dest || r.name), overrideId: r.id });
    });
    tombs.forEach(k => { const row = map.get(k); if (row && !row.overrideId) map.delete(k); });
    return [...map.values()];
  }
  function routeByName(name, customerId) {
    const list = routeList().filter(r => !r.customerId || !customerId || r.customerId === customerId);
    return list.find(r => norm(r.name) === norm(name)) || routeList().find(r => norm(r.name) === norm(name)) || null;
  }
  /* Zona otomatis dari Provinsi Asal & Tujuan: NTB->NTB=1, NTB->Bali=2, NTB->Jawa=3 */
  function zonaFromProvs(asalProv, tujuanProv) {
    const a = norm(asalProv), d = norm(tujuanProv);
    const isNtb = (x) => x.includes('ntb') || x.includes('nusa tenggara barat') || x.includes('lombok');
    if (isNtb(d) && isNtb(a)) return 'Zona 1 - Dalam Lombok';
    if (d.includes('bali')) return 'Zona 2 - Lombok -> Bali';
    if (d.includes('jawa')) return 'Zona 3 - Lombok -> Jawa';
    return zonaTujuan(tujuanProv);
  }
  const sjInvoices = (sjId) => S.invoices.filter(i => (i.sjIds || []).includes(sjId));
  /* Nomor SI/Ref: dari SJ, atau otomatis dari pesanan tertaut bila Ref. PO SJ kosong */
  const orderOfSJ = (s) => find('orders', s.orderId) || (s.dispatchId ? find('orders', find('dispatches', s.dispatchId)?.orderId) : null);
  const sjRef = (s) => s.ref || orderOfSJ(s)?.ref || '';
  /* No SI (Surat Instruksi) manual dari PO — otomatis terbawa ke SJ & invoice */
  const sjSI = (s) => { const o = orderOfSJ(s); return (o && (o.si || o.ref)) || s.si || s.ref || ''; };
  /* Deteksi "sudah di-invoice" tahan data lama: tertaut sjIds, ATAU legacy sjId,
     ATAU No SJ / No SI muncul di ref/desc invoice (invoice lama dibuat manual tanpa sjIds).
     Dipakai Neraca (Piutang Belum Ditagih) & Tab Belum Ditagih agar keduanya konsisten. */
  const sjIsInvoiced = (s) => {
    if (!s) return false;
    const no = String(s.no || '').toUpperCase();
    const si = String(sjSI(s) || '').toUpperCase();
    return S.invoices.some(i => {
      if ((i.sjIds || []).includes(s.id) || i.sjId === s.id) return true;
      const blob = String((i.ref || '') + ' ' + (i.desc || '')).toUpperCase();
      if (no && blob.includes(no)) return true;
      if (si && blob.split(/[^A-Z0-9]+/).includes(si)) return true;
      return false;
    });
  };
  /* Customer SJ: dari SJ itu sendiri, pesanan tertaut, atau pesanan yang No SI-nya cocok.
     Dipakai untuk tampilan kolom Pelanggan & pengelompokan invoice gabungan (data tidak diubah). */
  const sjCustId = (s) => {
    if (!s) return '';
    if (s.customerId) return s.customerId;
    const o = orderOfSJ(s);
    if (o && o.customerId) return o.customerId;
    const si = norm(sjSI(s));
    if (si) { const mo = S.orders.find(x => norm(x.si || x.ref) === si); if (mo && mo.customerId) return mo.customerId; }
    return '';
  };
  const sjCustName = (s) => {
    if (!s) return '';
    const id = sjCustId(s);
    if (id) { const n = custName(id); if (n && n !== '-') return n; }
    if (s.custName && s.custName !== '-') return s.custName;
    const o = orderOfSJ(s);
    if (o && o.custName && o.custName !== '-') return o.custName;
    return '';
  };
  /* Anti-dobel No SI / No PO: cari pesanan lain yang memakai nomor sama (kecuali diri sendiri saat edit) */
  const orderDup = (si, excludeId) => {
    const v = norm(si); if (!v) return null;
    return S.orders.find(x => x.id !== excludeId && (norm(x.si || x.ref) === v || (x.po && norm(x.po) === v))) || null;
  };
  /* v73 Tahap 3: Peringatan Double Pesanan — pesanan AKTIF lain (bukan Batal/Selesai) dengan
     Pelanggan + Tanggal Muat + Rute/Tujuan sama. Semua jenis kendaraan. Hanya peringatan, bukan larangan. */
  const orderDoubleList = (custId, date, dest, excludeId) => S.orders.filter(x => x.id !== excludeId && x.status !== 'batal' && x.status !== 'selesai' && x.customerId === custId && x.date === date && norm(x.dest) === norm(dest));
  /* v75 Tahap 4: ubah ongkos manual terkontrol — HANYA Admin Utama/Owner (server juga menolak role lain).
     Tercatat permanen: ongkos asal master, ongkos baru, alasan (wajib, internal), petugas, waktu; riwayat tidak hilang.
     Pesanan lama yang ongkosnya beda dari master TANPA catatan dibiarkan apa adanya (tidak dikarang alasannya). */
  const canOverrideOngkos = () => isAdmin() || isOwner();
  const ovOf = (o) => (o && o.ongkosOverride && Array.isArray(o.ongkosOverride.riwayat) && o.ongkosOverride.riwayat.length) ? o.ongkosOverride : null;
  function ongkosInfoModal(o) {
    const ov = ovOf(o); if (!ov) return;
    const rows = ov.riwayat.map((h, i) => `<tr><td>${i + 1}</td><td>${rp(h.dari)} → <strong>${rp(h.ke)}</strong></td><td>${esc(h.alasan)}</td><td>${esc(h.oleh)}</td><td>${new Date(h.ts).toLocaleString('id-ID')}</td></tr>`).join('');
    modal('Riwayat Ubah Ongkos — ' + (o.si || o.ref || o.id), `
      <p class="muted">Ongkos asal Master Rute: <strong>${rp(ov.asal)}</strong> · Ongkos sekarang: <strong>${rp(o.ongkos)}</strong>. Alasan hanya internal — tidak tampil di invoice/SJ/dokumen pelanggan &amp; driver.</p>
      <div class="tbl-wrap" style="min-width:0"><table style="min-width:0"><thead><tr><th>#</th><th>Perubahan</th><th>Alasan</th><th>Oleh</th><th>Waktu</th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="form-actions"><button class="btn" id="mCancel">Tutup</button></div>`, () => { $('#mCancel').onclick = closeModal; });
  }
  /* Sinkron otomatis SJ -> invoice belum lunas yang menagih SJ ini */
  function syncInvoiceFromSJ(sjId) {
    let n = 0;
    S.invoices.forEach(i => {
      if (!(i.sjIds || []).includes(sjId) || i.status === 'lunas') return;
      const sjs = i.sjIds.map(x => find('sj', x)).filter(Boolean);
      if (!sjs.length) return;
      const t = TAX();
      i.amount = sjs.reduce((a, s) => a + (Number(s.ongkos) || 0), 0);
      const refs = [...new Set(sjs.map(sjRef).filter(Boolean))];
      i.ref = (refs.length ? refs.join(', ') + ' | ' : '') + 'SJ: ' + sjs.map(s => s.no).join(', ');
      i.desc = sjs.map(s => `Jasa kirim ${s.no} (${s.origin}→${s.dest})`).join('; ');
      i.pph23Amt = i.pph23 ? Math.round(i.amount * t.pph / 100) : 0;
      i.ppnAmt = i.ppn ? Math.round(i.amount * t.ppn / 100) : 0;
      i.total = i.amount + i.ppnAmt;
      n++;
    });
    return n;
  }

  /* ---------- Timeline pengiriman ala Shopee (status terbaru di atas) ---------- */
  function sjSteps(s) {
    const d = s.dispatchId ? find('dispatches', s.dispatchId) : null;
    const o = d ? find('orders', d.orderId) : null;
    const pos = S.positions[s.id] || [];
    const st = s.status;
    return [
      { label: 'Pesanan diterima', desc: o ? 'Ref ' + o.ref : 'Pesanan pelanggan', ts: (o && o.date) || s.date, done: true },
      { label: 'Driver ditugaskan', desc: (find('users', s.driverId)?.name || s.driverName || 'Driver') + (s.plate ? ' · ' + s.plate : ''), ts: (d && d.when) || s.date, done: !!d || !!s.driverId },
      { label: 'Dikonfirmasi driver — Surat Jalan dibuat', desc: s.no, ts: (d && d.confirmAt) || s.date, done: st !== 'batal' },
      { label: 'Dalam perjalanan', desc: pos.length ? pos.length + ' titik GPS terkirim' : 'Menunggu posisi GPS driver', ts: pos[0] && pos[0].ts, done: pos.length > 0 || st === 'tiba' || st === 'selesai' },
      { label: 'Tiba di tujuan — bongkar', desc: s.dest, ts: s.tibaAt || ((st === 'tiba' || st === 'selesai') ? (pos.slice(-1)[0] || {}).ts : null), done: st === 'tiba' || st === 'selesai' },
      { label: 'Selesai — terkirim', desc: 'Dokumentasi & invoice tersedia', ts: s.doneAt, done: st === 'selesai' }
    ];
  }
  function timelineHtml(s) {
    if (s.status === 'batal') return '<div class="tl-batal">⛔ Pengiriman ini dibatalkan.</div>';
    const steps = sjSteps(s);
    let cur = -1; steps.forEach((x, i) => { if (x.done) cur = i; });
    return '<div class="tl">' + steps.slice().reverse().map((x) => {
      const i = steps.indexOf(x);
      const cls = x.done ? (i === cur ? 'tl-item done current' : 'tl-item done') : 'tl-item';
      const t = x.ts ? new Date(x.ts).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
      return `<div class="${cls}"><div class="tl-dot"></div><div class="tl-body"><div class="tl-label">${esc(x.label)}</div>${x.desc ? `<div class="tl-desc">${esc(x.desc)}</div>` : ''}${t ? `<div class="tl-time">${t}</div>` : ''}</div></div>`;
    }).join('') + '</div>';
  }

  /* ===================== DASHBOARD ===================== */
  VIEWS.dashboard = () => {
    const now = new Date(), y = now.getFullYear(), m = now.getMonth();
    const inv = S.invoices, exp = S.expenses;
    const sum = (arr, f) => arr.reduce((a, b) => a + (f(b) ? b.amount : 0), 0);
    /* Omzet REAL dari pengiriman (Surat Jalan, kecuali yang dibatalkan) — bukan dari invoice */
    const sjOk = S.sj.filter(s => s.status !== 'batal');
    const sjVal = (arr) => arr.reduce((a, s) => a + (Number(s.ongkos) || 0), 0);
    const sjBln = sjOk.filter(s => new Date(s.date).getFullYear() === y && new Date(s.date).getMonth() === m);
    const sjThn = sjOk.filter(s => new Date(s.date).getFullYear() === y);
    const omzetBln = sjVal(sjBln), omzetThn = sjVal(sjThn);
    /* Pengiriman yang belum masuk invoice mana pun (belum tertagih) — pakai deteksi robust sjIsInvoiced (konsisten dgn tab Belum Ditagih) */
    const uninv = sjOk.filter(s => s.status === 'selesai' && !sjIsInvoiced(s));
    const uninvVal = sjVal(uninv);
    const piutang = inv.filter(i => i.status !== 'lunas').reduce((a, b) => a + b.amount, 0);
    const biayaBln = sum(exp, e => new Date(e.date).getFullYear() === y && new Date(e.date).getMonth() === m);
    const activeSj = S.sj.filter(s => s.status !== 'selesai' && s.status !== 'batal').length;
    const myJobs = S.dispatches.filter(d => isDriver() ? (d.driverId === USER.id && d.status !== 'selesai') : d.status === 'pending').length;
    const newJobs = isDriver() ? S.dispatches.filter(d => d.driverId === USER.id && d.status === 'pending') : [];
    const doneBln = S.sj.filter(s => s.status === 'selesai' && new Date(s.date).getFullYear() === y && new Date(s.date).getMonth() === m).length;
    /* Angka operasional khusus Admin Terbatas (tanpa keuangan) */
    const baruHariIni = S.orders.filter(o => o.date === today() && o.status === 'baru').length;
    const tungguDriver = S.orders.filter(o => (o.status === 'baru' || o.status === 'diproses' || o.status === 'menunggu') && !S.dispatches.some(d => d.orderId === o.id && d.status !== 'batal' && d.status !== 'selesai')).length;
    const selesaiHariIni = S.sj.filter(s => s.status === 'selesai' && (s.doneAt ? s.doneAt.slice(0, 10) === today() : s.date === today())).length;
    const h = now.getHours();
    const greet = h < 11 ? 'Selamat pagi' : h < 15 ? 'Selamat siang' : h < 18 ? 'Selamat sore' : 'Selamat malam';
    const firstName = esc((USER.name || 'Pengguna').split(' ')[0]);
    const totalKirim = sjOk.length;
    const terkirim = S.sj.filter(s => s.status === 'selesai').length;
    /* Pecah status sesuai data asli SJ (total tetap = totalKirim, Terkirim tetap 57).
       'Dalam Perjalanan' lama menyesatkan: belum terkirim ≠ sedang jalan. */
    const sjBucket = (s) => { const st = s.status; if (st === 'selesai') return 'terkirim'; if (st === 'tiba' || st === 'bongkar') return 'tiba'; if (st === 'jalan') return 'jalan'; if (st === 'diproses' || st === 'muat' || st === 'diterima') return 'ditugaskan'; return 'menunggu'; };
    const buckets = { menunggu: [], ditugaskan: [], jalan: [], tiba: [], terkirim: [] };
    sjOk.forEach(s => buckets[sjBucket(s)].push(s));
    const statusDefs = [['menunggu', 'Menunggu', 'belum ditugaskan'], ['ditugaskan', 'Ditugaskan', 'menunggu driver'], ['jalan', 'Dalam Perjalanan', 'sedang dikirim'], ['tiba', 'Sampai Tujuan', 'tiba / bongkar'], ['terkirim', 'Terkirim', 'selesai']];
    const statusStrip = `<div class="status-strip rise" style="animation-delay:.3s">${statusDefs.map(([k, l, sub]) => `<button class="status-card sc-${k}" data-status="${k}"><span class="sc-lbl">${l}</span><span class="sc-val" data-cu="${buckets[k].length}">${buckets[k].length}</span><span class="sc-sub">${sub}</span></button>`).join('')}</div>`;
    /* Aksi cepat ala aplikasi */
    const quick = isDriver()
      ? [['myjobs', '🧑‍✈️', 'Tugas Saya'], ['sj', '🚚', 'Surat Jalan'], ['tracking', '📍', 'Lacak Armada'], ['orders', '📦', 'Pesanan']]
      : [['orders', '📦', 'Pesanan'], ['dispatch', '🧑‍✈️', 'Penugasan'], ['sj', '🚚', 'Surat Jalan'], ['invoices', '🧾', 'Invoice']];
    const quickHtml = `<div class="quick-grid rise" style="animation-delay:.5s">${quick.map(([v, ic, l]) => `<button class="quick-item" data-go="${v}"><span class="q-ico">${ic}</span><span class="q-lbl">${l}</span></button>`).join('')}</div>`;
    let kpiI = 0;
    const kpiCard = (lbl, val, sub, valStyle, raw, prefix) => { const d = (1 + kpiI++) * 80; return `<div class="kpi rise" style="animation-delay:${d}ms"><div class="lbl">${lbl}</div><div class="val"${valStyle ? ` style="${valStyle}"` : ''}${raw !== undefined ? ` data-cu="${raw}" data-prefix="${prefix || ''}"` : ''}>${val}</div><div class="sub">${sub}</div></div>`; };
    const latestSj = (isDriver() ? S.sj.filter(s => s.driverId === USER.id) : sjOk).slice(-5).reverse();
    const latestCards = `<div class="card rise" style="margin-top:14px"><div class="section-title">Pengiriman Terbaru</div><div class="rec-list">${latestSj.map(s => `
      <div class="rec-card">
        <div class="rec-head"><div><strong>${esc(s.no)}</strong><div class="muted">${fmtDate(s.date)} · ${esc(custName(s.customerId))} · Ref ${esc(sjSI(s) || '-')}</div></div>${badge(STATUS.sj, s.status)}</div>
        <div class="rec-body">
          <div class="rec-field"><span>Tujuan</span><strong>${destLabel(s)}</strong></div>
          <div class="rec-field"><span>Driver</span><strong>${esc(find('users', s.driverId)?.name || s.driverName || '-')}${s.plate ? ' · ' + esc(s.plate) : ''}</strong></div>
          ${!isDriver() ? `<div class="rec-field"><span>Ongkir</span><strong class="money">${rp(Number(s.ongkos) || 0)}</strong></div>` : ''}
        </div>
        <div class="rec-actions"><button class="btn btn-sm" data-view="${s.id}">Detail</button></div>
      </div>`).join('') || '<div class="empty">Belum ada pengiriman.</div>'}</div></div>`;
    /* ===== DESAIN BARU DASHBOARD gaya aplikasi mobile (v56) — isi data ASI, angka tidak berubah ===== */
    const revSelesai = sjVal(sjOk.filter(s => s.status === 'selesai'));
    const expAll = sum(exp, () => true);
    const labaBerjalan = revSelesai - expAll;
    const totalHutang = S.debts.reduce((a, d) => a + (d.principal - (d.paid || 0)), 0);
    const pctTerkirim = totalKirim ? Math.round(terkirim / totalKirim * 100) : 0;
    const sisaCount = buckets.tiba.length + buckets.menunggu.length + buckets.ditugaskan.length;
    const donut = (() => { const r = 34, c = 2 * Math.PI * r, off = c * (1 - pctTerkirim / 100); return `<svg viewBox="0 0 90 90" class="d2-donut-svg"><circle cx="45" cy="45" r="${r}" fill="none" stroke="#E5E7EB" stroke-width="9"/><circle cx="45" cy="45" r="${r}" fill="none" stroke="#FF7A00" stroke-width="9" stroke-linecap="round" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}" transform="rotate(-90 45 45)"/><text x="45" y="43" text-anchor="middle" class="d2-donut-pct">${pctTerkirim}%</text><text x="45" y="57" text-anchor="middle" class="d2-donut-lbl">Terkirim</text></svg>`; })();
    const statusCard = (k, lbl, num, ico, tone, cap) => `<button class="d2-card d2-${tone}" ${k ? `data-status="${k}"` : ''}><span class="d2-ico">${ico}</span><span class="d2-num" data-cu="${num}">${num}</span><span class="d2-lbl">${lbl}</span><span class="d2-cap">${cap}</span></button>`;
    const finCard = (attr, lbl, val, cap, tone) => `<button class="d2-fin d2-${tone}" ${attr}><span class="d2-fin-lbl">${lbl}</span><span class="d2-fin-val" data-cu="${val}" data-prefix="Rp ">${rp(val)}</span><span class="d2-cap">${cap}</span></button>`;
    const headHtml = `<div class="d2-head"><img src="icons/logo-atn.jpg" class="d2-logo" alt="ASI"><div class="d2-hid"><div class="d2-co">${esc(S.company.name)}</div><div class="d2-user">${esc(USER.name || 'Pengguna')} · ${esc(roleLabel(USER.role))}</div></div><div class="d2-date">${now.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div></div>`;
    let body;
    if (isAdmin() || isOwner()) {
      body = `${headHtml}
      ${newJobs.length ? '' : ''}
      <button class="d2-main" data-go="romset"><div class="d2-main-l"><span class="d2-lbl">Omzet Bulan Ini</span><span class="d2-big" data-cu="${omzetBln}" data-prefix="Rp ">${rp(omzetBln)}</span><span class="d2-sub">Omzet Tahun Berjalan: <strong>${rp(omzetThn)}</strong> · ${sjBln.length} pengiriman bulan ini</span></div>${donut}</button>
      <div class="d2-grid4">
        ${statusCard('all', 'Total Pengiriman', totalKirim, '📦', 'blue', 'semua pengiriman')}
        ${statusCard('terkirim', 'Terkirim', terkirim, '✅', 'green', 'selesai / terkirim')}
        ${statusCard('jalan', 'Dalam Perjalanan', buckets.jalan.length, '🚚', 'orange', 'sedang dikirim')}
        ${statusCard('sisa', 'Sampai Tujuan / Menunggu', sisaCount, '📍', 'purple', 'tiba / belum jalan')}
      </div>
      <div class="d2-grid2">
        ${finCard('data-goinv="belum"', 'Piutang Belum Lunas', piutang, inv.filter(i => i.status !== 'lunas').length + ' invoice belum lunas', 'orange')}
        ${finCard('data-gouninv="1"', 'Belum Ditagih', uninvVal, uninv.length + ' SJ siap ditagih', 'blue')}
      </div>
      <div class="d2-chart"><div class="d2-chart-head"><span class="d2-chart-title">Omzet per Bulan — Tahun ${y}</span><div class="chip-row" style="margin:0"><button class="chip ${DASH_CHART === 'bulan' ? 'active' : ''}" data-chart="bulan">Bulan Ini</button><button class="chip ${DASH_CHART === 'tahun' ? 'active' : ''}" data-chart="tahun">Tahun Ini</button></div></div><div id="dashChart">${dashChartHtml(y, m)}</div></div>
      <div class="d2-grid2">
        ${finCard('data-go="rkeu"', 'Margin Berjalan', labaBerjalan, 'Pendapatan terkirim − beban tercatat (belum termasuk semua biaya)', 'green')}
        ${finCard('data-go="debts"', 'Hutang Usaha', totalHutang, S.debts.length + ' pinjaman aktif', 'purple')}
      </div>
      ${canView('rentdebts') ? (() => {
        /* v74: kartu ringkasan Hutang Sewa — klik membuka daftar dengan filter status sesuai */
        const rx = rentAll().map(x => Object.assign({ st: rentStatus(x) }, x));
        const belum = rx.filter(x => x.st !== 'lunas'), siap = rx.filter(x => x.st === 'siap'), tunggu = rx.filter(x => x.st === 'menunggu');
        const sum = a => a.reduce((t, x) => t + x.sisa, 0);
        return `<div class="card" style="margin-top:10px;padding:12px"><div class="section-title">🚛 Hutang Sewa</div>
        <button class="d2-fin d2-orange" data-rentf="belum" style="width:100%;margin-bottom:8px"><span class="d2-fin-lbl">Total Belum Lunas</span><span class="d2-fin-val">${rp(sum(belum))}</span><span class="d2-cap">${belum.length} transaksi · klik untuk lihat daftar</span></button>
        <div class="d2-grid2">
          <button class="d2-fin d2-green" data-rentf="siap"><span class="d2-fin-lbl">Siap Dilunasi</span><span class="d2-fin-val">${rp(sum(siap))}</span><span class="d2-cap">${siap.length} transaksi · bukti lengkap</span></button>
          <button class="d2-fin d2-purple" data-rentf="menunggu"><span class="d2-fin-lbl">Menunggu Bukti</span><span class="d2-fin-val">${rp(sum(tunggu))}</span><span class="d2-cap">${tunggu.length} transaksi · bukti kurang</span></button>
        </div></div>`;
      })() : ''}`;
    } else if (isStaff()) {
      /* Dashboard Admin Terbatas (v58): kartu OPERASIONAL — tanpa laba / total biaya / hutang. */
      const pesananHariIni = S.orders.filter(o => o.date === today() && o.status !== 'batal').length;
      const jtOpen = S.invoices.filter(i => i.status !== 'lunas' && i.status !== 'batal' && i.due && new Date(i.due).getTime() < Date.now());
      const piutangJT = jtOpen.reduce((a, i) => a + (Number(i.total || i.amount) || 0), 0);
      body = `${headHtml}
      <div class="d2-grid4">
        ${statusCard('all', 'Total Pengiriman', totalKirim, '📦', 'blue', 'semua pengiriman')}
        ${statusCard('terkirim', 'Terkirim', terkirim, '✅', 'green', 'selesai')}
        ${statusCard('jalan', 'Dalam Perjalanan', buckets.jalan.length, '🚚', 'orange', 'sedang dikirim')}
        ${statusCard('sisa', 'Sampai Tujuan / Menunggu', sisaCount, '📍', 'purple', 'tiba / belum jalan')}
      </div>
      <div class="d2-grid4">
        ${kpiCard('Pesanan Hari Ini', pesananHariIni, 'pesanan masuk hari ini', '', pesananHariIni)}
        ${kpiCard('Menunggu Driver', tungguDriver, 'belum ditugaskan', 'color:var(--orange)', tungguDriver)}
      </div>
      <div class="d2-grid2">
        ${finCard('data-gouninv="1"', 'Belum Ditagih', uninvVal, uninv.length + ' SJ siap ditagih', 'blue')}
        ${finCard('data-go="piutang"', 'Piutang Jatuh Tempo', piutangJT, jtOpen.length + ' invoice lewat jatuh tempo', 'orange')}
      </div>`;
    } else {
      const myActiveSj = S.sj.filter(s => s.driverId === USER.id && s.status !== 'selesai' && s.status !== 'batal').length;
      body = `${headHtml}
      ${newJobs.length ? `<div class="d2-alert"><span>🔔</span><div><strong>Penugasan baru untuk Anda!</strong><br><span class="muted">${newJobs.map(d => esc(d.no)).join(', ')} — segera konfirmasi.</span></div><button class="btn btn-orange btn-sm" id="dashGoJobs">Konfirmasi →</button></div>` : ''}
      <div class="d2-grid4">
        ${kpiCard('Tugas Aktif Saya', myJobs, 'belum selesai', '', myJobs)}
        ${kpiCard('Menunggu Konfirmasi', newJobs.length, 'segera konfirmasi', 'color:var(--orange)', newJobs.length)}
        ${kpiCard('Surat Jalan Aktif', myActiveSj, 'dalam perjalanan', '', myActiveSj)}
        ${kpiCard('Selesai Bulan Ini', doneBln, 'terkirim bulan ini', '', doneBln)}
      </div>
      ${quickHtml}
      ${latestCards}`;
    }
    return `<div class="dash2">${body}</div>`;
  };
  let DASH_CHART = 'tahun';
  function dashChartHtml(y, m) {
    const terk = S.sj.filter(s => s.status === 'selesai' && s.status !== 'batal');
    if (DASH_CHART === 'bulan') {
      const days = new Date(y, m + 1, 0).getDate();
      const vals = Array.from({ length: days }, (_, i) => terk.filter(s => { const d = new Date(s.date); return d.getFullYear() === y && d.getMonth() === m && d.getDate() === i + 1; }).reduce((a, s) => a + (Number(s.ongkos) || 0), 0));
      return chartBars(vals.map((v, i) => [String(i + 1), v]), 'Tanggal ' + (m + 1) + '/' + y);
    }
    const vals = Array.from({ length: 12 }, (_, i) => terk.filter(s => { const d = new Date(s.date); return d.getFullYear() === y && d.getMonth() === i; }).reduce((a, s) => a + (Number(s.ongkos) || 0), 0));
    const lbl = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    return chartBars(vals.map((v, i) => [lbl[i], v]), 'Tahun ' + y);
  }
  function chartBars(data, title) {
    const max = Math.max(1, ...data.map(d => d[1]));
    const W = 640, H = 150, pad = 24, bw = (W - pad * 2) / data.length;
    const bars = data.map(([l, v], i) => { const h = Math.round((v / max) * (H - 34)); const x = pad + i * bw + bw * 0.18; const y = H - 20 - h; return `<rect x="${x.toFixed(1)}" y="${y}" width="${(bw * 0.64).toFixed(1)}" height="${h}" rx="3" fill="${v ? '#FF7A00' : '#E5E7EB'}"><title>${l}: Rp ${Math.round(v).toLocaleString('id-ID')}</title></rect><text x="${(x + bw * 0.32).toFixed(1)}" y="${H - 6}" text-anchor="middle" class="d2-bar-lbl">${l}</text>`; }).join('');
    return `<svg viewBox="0 0 ${W} ${H}" class="d2-chart-svg" preserveAspectRatio="xMidYMid meet">${bars}</svg><div class="muted" style="text-align:center;font-size:11px">${title} · puncak Rp ${Math.round(max).toLocaleString('id-ID')}</div>`;
  }
  VIEWS.dashboard_bind = () => {
    const j = $('#dashGoJobs'); if (j) j.onclick = () => go('myjobs');
    $$('#view [data-go]').forEach(x => x.onclick = () => go(x.dataset.go));
    $$('#view [data-view]').forEach(b => b.onclick = () => sjDetail(b.dataset.view));
    const gu = $('#view [data-gouninv]'); if (gu) gu.onclick = () => { TBL.invoices.f = 'uninv'; TBL.invoices.page = 1; go('invoices'); };
    const gi = $('#view [data-goinv]'); if (gi) gi.onclick = () => { TBL.invoices.f = gi.dataset.goinv || 'belum'; TBL.invoices.page = 1; go('invoices'); };
    $$('#view [data-rentf]').forEach(b => b.onclick = () => { RENT.f = b.dataset.rentf; go('rentdebts'); }); /* v74: kartu dashboard -> filter Hutang Sewa */
    $$('#view [data-chart]').forEach(b => b.onclick = () => { DASH_CHART = b.dataset.chart; const now = new Date(); const c = $('#dashChart'); if (c) c.innerHTML = dashChartHtml(now.getFullYear(), now.getMonth()); $$('#view [data-chart]').forEach(x => x.classList.toggle('active', x.dataset.chart === DASH_CHART)); });
    /* Kartu status diklik → daftar pengiriman dengan status itu (toko, tanggal, driver, No SJ/SI) */
    $$('#view [data-status]').forEach(c => c.onclick = () => {
      const k = c.dataset.status;
      const sjOk2 = S.sj.filter(s => s.status !== 'batal');
      const bk = (s) => { const st = s.status; if (st === 'selesai') return 'terkirim'; if (st === 'tiba' || st === 'bongkar') return 'tiba'; if (st === 'jalan') return 'jalan'; if (st === 'diproses' || st === 'muat' || st === 'diterima') return 'ditugaskan'; return 'menunggu'; };
      const list = k === 'all' ? sjOk2 : k === 'sisa' ? sjOk2.filter(s => ['tiba', 'menunggu', 'ditugaskan'].includes(bk(s))) : sjOk2.filter(s => bk(s) === k);
      const lbl = { all: 'Semua Pengiriman', menunggu: 'Menunggu', ditugaskan: 'Ditugaskan', jalan: 'Dalam Perjalanan', tiba: 'Sampai Tujuan', terkirim: 'Terkirim', sisa: 'Sampai Tujuan / Menunggu' }[k];
      modal('Pengiriman — ' + lbl + ' (' + list.length + ')', `<div class="tbl-wrap gf-wrap gf-scroll-all"><table class="gf-table"><thead><tr><th>No SJ / SI</th><th>Toko Tujuan</th><th>Tanggal</th><th>Driver</th><th>Status</th></tr></thead>
        <tbody>${list.slice().reverse().map(s => `<tr><td>${linkBtn('data-view', s.id, s.no)}<span class="sub-info">SI ${esc(sjSI(s) || '-')}</span></td><td>${esc(s.dest || '-')}</td><td>${fmtDate(s.date)}</td><td>${esc(find('users', s.driverId)?.name || s.driverName || '-')}${s.plate ? `<span class="sub-info">${esc(s.plate)}</span>` : ''}</td><td>${badge(STATUS.sj, s.status)}</td></tr>`).join('') || '<tr><td colspan="5"><div class="empty">Tidak ada pengiriman dengan status ini</div></td></tr>'}</tbody></table></div>`, () => {
        $$('#modalBody [data-view]').forEach(b => b.onclick = () => { closeModal(); sjDetail(b.dataset.view); });
      });
    });
    countUps();
  };
  /* Count-up angka KPI 0 → nilai asli, 600ms (tampilan saja, data tidak berubah).
     v76: saat refresh senyap, langsung set nilai akhir — animasi hanya sekali saat pertama masuk. */
  function countUps() {
    if (QUIET) { $$('#view [data-cu]').forEach(el => { el.textContent = (el.dataset.prefix || '') + (Number(el.dataset.cu) || 0).toLocaleString('id-ID'); }); return; }
    $$('#view [data-cu]').forEach(el => {
      const target = Number(el.dataset.cu) || 0, prefix = el.dataset.prefix || '';
      const t0 = performance.now(), dur = 600;
      const step = (t) => { const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3); el.textContent = prefix + Math.round(target * e).toLocaleString('id-ID'); if (p < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    });
  }

  /* ===================== TABEL RINGKAS (mode ringkas global v55 — data beku) =====================
     Pagination: default tampil SEMUA dalam satu daftar scroll (data <100 baris),
     atau pilihan 25/50/100 per halaman. per=0 berarti Semua. */
  const PAGE_PER = 25;
  const TBL = { orders: { page: 1, q: '', tab: 'aktif', per: 0 }, dispatch: { page: 1, q: '', tab: 'aktif', per: 0 }, sj: { page: 1, q: '', f: 'semua', per: 0 }, invoices: { page: 1, q: '', f: 'semua', per: 0, sort: 'terbaru' } };
  const perOf = (kind, total) => { const p = TBL[kind].per; return (!p || p === 0) ? total : p; };
  function gfPager(kind, total) {
    const st = TBL[kind]; const per = perOf(kind, total);
    const pages = Math.max(1, Math.ceil(total / per));
    if (st.page > pages) st.page = pages;
    const from = total ? (st.page - 1) * per + 1 : 0, to = Math.min(total, st.page * per);
    const opts = [[0, 'Semua'], [25, '25'], [50, '50'], [100, '100']];
    const sel = `<div class="pg-per"><span>Tampil:</span>${opts.map(([v, l]) => `<button class="pg-per-btn ${(st.per || 0) === v ? 'on' : ''}" data-per="${v}">${l}</button>`).join('')}</div>`;
    let nums = '';
    if (per < total) for (let i = 1; i <= pages; i++) nums += `<button class="pg-num ${i === st.page ? 'pg-on' : ''}" data-pg="${i}">${i}</button>`;
    const info = per >= total ? `Menampilkan semua ${total} data` : `Menampilkan ${from}-${to} dari ${total} data`;
    return `<div class="gf-pager">${sel}${nums ? `<div class="pg-nums">${nums}</div>` : ''}<div class="pg-info">${info}</div></div>`;
  }
  const pageSlice = (kind, rows) => { const st = TBL[kind]; const per = perOf(kind, rows.length); const pages = Math.max(1, Math.ceil(rows.length / per)); if (st.page > pages) st.page = pages; return rows.slice((st.page - 1) * per, st.page * per); };
  const gfChips = (kind, opts) => `<div class="chip-row" style="margin:0">${opts.map(([f, l]) => `<button class="chip ${TBL[kind].f === f ? 'active' : ''}" data-tf="${f}">${l}</button>`).join('')}</div>`;
  const gfTabs = (kind, opts) => `<div class="gf-tabs">${opts.map(([t, l]) => `<button class="gf-tab ${TBL[kind].tab === t ? 'on' : ''}" data-tab="${t}">${l}</button>`).join('')}</div>`;
  const gfSearch = (kind, ph) => `<input id="tblSearch" class="search" placeholder="${ph}" value="${esc(TBL[kind].q)}">`;
  const actBtn = (kind, id) => `<button class="btn btn-sm gf-act" data-act="${kind}:${id}" title="Aksi">⋮</button>`;
  const noCell = (n) => `<td class="gf-no">${n}</td>`;
  const linkBtn = (attr, id, label) => `<button class="gf-link" ${attr}="${id}">${esc(label)}</button>`;
  function openActions(title, html, binder) {
    modal(title, `<div class="action-list">${html}</div>`, () => {
      binder($('#modalBody'));
      /* v72: auto-close HANYA bila daftar Aksi masih tampil. Bila klik membuka modal lain
         (Edit/Detail/dll yang mengganti isi modal), jangan tutup — dulu form Edit ikut tertutup ("mental"). */
      $$('#modalBody button').forEach(b => b.addEventListener('click', () => setTimeout(() => { if ($('#modalBody .action-list')) closeModal(); }, 0)));
    });
  }
  function refreshTbl(kind) {
    const w = $('#tblWrap'); if (!w) return;
    w.classList.add('pg-out');
    setTimeout(() => { w.innerHTML = TABLE_RENDER[kind](); w.classList.remove('pg-out'); w.classList.remove('pg-anim'); void w.offsetWidth; w.classList.add('pg-anim'); bindTbl(kind); }, 150);
  }
  function bindTbl(kind) {
    const w = $('#tblWrap'); if (!w) return;
    $$('[data-pg]', w).forEach(b => b.onclick = () => { TBL[kind].page = Number(b.dataset.pg); refreshTbl(kind); });
    $$('[data-per]', w).forEach(b => b.onclick = () => { TBL[kind].per = Number(b.dataset.per); TBL[kind].page = 1; refreshTbl(kind); });
    $$('[data-act]', w).forEach(b => b.onclick = () => { const [k, id] = b.dataset.act.split(':'); openActionsFor(k, id); });
    $$('[data-odetail]', w).forEach(b => b.onclick = () => ordDetail(b.dataset.odetail));
    $$('[data-idetail]', w).forEach(b => b.onclick = () => invDetail(b.dataset.idetail));
    $$('[data-view]', w).forEach(b => b.onclick = () => sjDetail(b.dataset.view));
    BIND_ACTIONS[kind](w);
  }
  function bindTblShell(kind) {
    $$('#view [data-tf]').forEach(b => b.onclick = () => { TBL[kind].f = b.dataset.tf; TBL[kind].page = 1; if (kind === 'invoices') { go('invoices'); return; } $$('#view [data-tf]').forEach(x => x.classList.toggle('active', x.dataset.tf === TBL[kind].f)); refreshTbl(kind); });
    $$('#view [data-tab]').forEach(b => b.onclick = () => { TBL[kind].tab = b.dataset.tab; TBL[kind].page = 1; $$('#view [data-tab]').forEach(x => x.classList.toggle('on', x.dataset.tab === TBL[kind].tab)); refreshTbl(kind); });
    const s = $('#tblSearch'); if (s) s.oninput = () => { TBL[kind].q = s.value; TBL[kind].page = 1; refreshTbl(kind); };
    bindTbl(kind);
  }
  const TABLE_RENDER = { orders: () => ordersTableHtml(), dispatch: () => dispatchTableHtml(), sj: () => sjTableHtml(), invoices: () => invoicesTableHtml() };
  const BIND_ACTIONS = { orders: bindOrdActions, dispatch: bindDispActions, sj: bindSjActions, invoices: bindInvActions };
  function openActionsFor(kind, id) {
    if (kind === 'orders') {
      const o = find('orders', id); const done = o.status === 'selesai' || o.status === 'batal';
      openActions('Aksi Pesanan — ' + (o.si || o.ref), `
        <button class="btn" data-odetail="${id}">👁 Detail</button>
        ${!isDriver() ? `<button class="btn" data-edit="${id}">✏️ Edit</button>${!done ? `<button class="btn" data-ocancel="${id}">⛔ Batalkan</button>` : ''}${canDelete() ? `<button class="btn btn-danger" data-del="${id}">🗑 Hapus</button>` : ''}` : ''}`, bindOrdActions);
    } else if (kind === 'dispatch') {
      const d = find('dispatches', id);
      openActions('Aksi Penugasan — ' + d.no, `
        ${d.status === 'pending' ? `<button class="btn" data-sj="${id}">🚚 Buat Surat Jalan</button>` : ''}
        <button class="btn" data-edit="${id}">✏️ Edit</button>
        ${d.lockDevice ? `<button class="btn" data-unlock="${id}">🔓 Otorisasi Perangkat</button>` : ''}
        ${d.status !== 'selesai' && d.status !== 'batal' ? `<button class="btn" data-cancel="${id}">⛔ Batalkan</button>` : ''}
        ${canDelete() ? `<button class="btn btn-danger" data-ddel="${id}">🗑 Hapus</button>` : ''}`, bindDispActions);
    } else if (kind === 'sj') {
      const s = find('sj', id);
      openActions('Aksi Surat Jalan — ' + s.no, `
        <button class="btn" data-view="${id}">👁 Detail</button>
        <button class="btn" data-print="${id}">🖨 Cetak Driver</button>
        <button class="btn" data-sjpdf="${id}">⬇ PDF Driver</button>
        ${!isDriver() ? `<button class="btn" data-printo="${id}">🖨 Cetak+Ongkos</button><button class="btn" data-sjpdfo="${id}">⬇ PDF+Ongkos</button><button class="btn" data-sjedit="${id}">✏️ Edit</button>${s.status !== 'selesai' && s.status !== 'batal' ? `<button class="btn" data-sjcancel="${id}">⛔ Batalkan</button>` : ''}${canDelete() ? `<button class="btn btn-danger" data-sjdel="${id}">🗑 Hapus</button>` : ''}` : ''}`, bindSjActions);
    } else if (kind === 'invoices') {
      const i = find('invoices', id);
      const lunasLock = isStaff() && i.status === 'lunas'; /* invoice lunas: hanya Owner/Admin Utama */
      openActions('Aksi Invoice — ' + i.no, `
        <button class="btn" data-idetail="${id}">👁 Detail</button>
        <button class="btn" data-print="${id}">🖨 Cetak</button>
        <button class="btn" data-invpdf="${id}">⬇ PDF</button>
        ${lunasLock ? '<button class="btn" disabled title="Invoice lunas hanya bisa diubah Owner/Admin Utama">🔒 Lunas (terkunci)</button>' : `<button class="btn" data-edit="${id}">✏️ Edit</button>`}
        ${i.status !== 'lunas' && i.status !== 'batal' ? `<button class="btn" data-pay="${id}">💰 Lunasi</button><button class="btn" data-icancel="${id}">⛔ Batalkan</button>` : ''}
        ${canDelete() ? `<button class="btn btn-danger" data-del="${id}">🗑 Hapus</button>` : ''}`, bindInvActions);
    } else if (kind === 'uninv') {
      const s = find('sj', id);
      openActions('Aksi — ' + s.no + ' (belum ditagih)', `
        <button class="btn btn-navy" data-uninv="${id}">🧾 → Invoice</button>
        <button class="btn" data-view="${id}">👁 Detail SJ</button>`, bindInvActions);
    }
  }
  /* Card ringkas 3 baris untuk HP (data sama dengan tabel) */
  function mCard(n, badgeHtml, l2, l3, actHtml) {
    return `<div class="m-card rise"><div class="m-r1"><span class="m-no">${n}</span>${badgeHtml}</div><div class="m-r2">${l2}</div><div class="m-r3">${l3}${actHtml ? `<span class="m-act">${actHtml}</span>` : ''}</div></div>`;
  }

  /* ===================== PESANAN ===================== */
  let PAY_SEARCH = '';
  const ordIsDone = (o) => o.status === 'selesai' || o.status === 'batal';
  const ordSJ = (o) => S.sj.find(s => s.orderId === o.id);
  function ordersFiltered() {
    const st = TBL.orders, q = norm(st.q);
    return S.orders.slice().reverse().filter(o => {
      const done = ordIsDone(o);
      if (st.tab === 'aktif' && done) return false;
      if (st.tab === 'riwayat' && !done) return false;
      if (!q) return true;
      const d = S.dispatches.find(x => x.orderId === o.id && x.status !== 'batal');
      const drv = (d && (find('users', d.driverId)?.name || d.driverName)) || '';
      return norm(o.si || o.ref).includes(q) || norm(o.dest).includes(q) || norm(custName(o.customerId)).includes(q) || norm(drv).includes(q);
    });
  }
  /* Ongkir per baris dari SJ asli (bukan Rp 0); kosong tampil "-" */
  const ordOngkir = (o) => { const s = ordSJ(o); const v = s ? (Number(s.ongkos) || 0) : (Number(o.ongkos) || 0); return v || 0; };
  /* v75: tanda kecil "Ongkos diubah" — klik/hover menampilkan ongkos asal, ongkos baru, alasan (internal, bukan driver) */
  const ovMark = (o) => { const ov = ovOf(o); if (!ov || isDriver()) return ''; const last = ov.riwayat[ov.riwayat.length - 1]; return ` <span class="badge b-wait" data-onginfo="${o.id}" style="cursor:pointer" title="Ongkos asal: ${rp(ov.asal)} → sekarang: ${rp(o.ongkos)} · Alasan: ${esc(last.alasan)}">Ongkos diubah</span>`; };
  function ordersTableHtml() {
    const rows = ordersFiltered(), slice = pageSlice('orders', rows);
    const showOngkos = !isDriver();
    const base = (TBL.orders.page - 1) * perOf('orders', rows.length);
    const emptyMsg = TBL.orders.tab === 'aktif' ? 'Tidak ada pesanan aktif. Semua sudah terkirim dan pindah ke Surat Jalan & Invoice.' : 'Tidak ada data cocok';
    const tr = slice.map((o, i) => { const ong = ordOngkir(o);
      return `<tr class="rise" style="animation-delay:${i * 50}ms">${noCell(base + i + 1)}<td>${linkBtn('data-odetail', o.id, o.si || o.ref || '-')}</td><td>${fmtDate(o.date)}</td><td>${esc(custName(o.customerId))}</td><td>${esc(o.dest || '-')}</td>${showOngkos ? `<td class="money">${ong ? rp(ong) : '<span class="muted">-</span>'}${ovMark(o)}</td>` : ''}<td>${badge(STATUS.order, o.status)}</td><td>${isDriver() ? '' : actBtn('orders', o.id)}</td></tr>`; }).join('');
    const mc = slice.map((o, i) => { const ong = ordOngkir(o);
      return mCard(base + i + 1, badge(STATUS.order, o.status), `<strong>${esc(o.dest || '-')}</strong>${showOngkos ? ' · ' + (ong ? rp(ong) : '-') : ''}${showOngkos ? ovMark(o) : ''}`, `${fmtDate(o.date)} · ${esc(custName(o.customerId))}`, isDriver() ? '' : actBtn('orders', o.id)); }).join('');
    return `<div class="tbl-wrap gf-wrap"><table class="gf-table"><thead><tr><th>No</th><th>No Pesanan SI</th><th>Tanggal</th><th>Pelanggan</th><th>Tujuan</th>${showOngkos ? '<th>Ongkir</th>' : ''}<th>Status</th><th>Aksi</th></tr></thead>
      <tbody>${tr || `<tr><td colspan="8"><div class="empty">${emptyMsg}</div></td></tr>`}</tbody></table>
      <div class="m-cards">${mc || `<div class="empty">${emptyMsg}</div>`}</div></div>${gfPager('orders', rows.length)}`;
  }
  VIEWS.orders = () => {
    const all = S.orders;
    const aktif = all.filter(o => !ordIsDone(o)).length;
    const jalan = all.filter(o => ['jalan', 'tiba'].includes(o.status)).length;
    const riwayat = all.filter(ordIsDone).length;
    return `<div class="toolbar" style="flex-wrap:wrap"><div class="pill">Pesanan Aktif: ${aktif} | Dalam Perjalanan: ${jalan} | Riwayat Terkirim: ${riwayat}</div><div class="spacer"></div>${isDriver() ? '<div class="pill">Mode lihat</div>' : '<button class="btn btn-orange btn-sm" id="addOrder">+ Pesanan</button>'}</div>
    <div class="toolbar" style="flex-wrap:wrap">${gfTabs('orders', [['aktif', 'Aktif'], ['riwayat', 'Riwayat Terkirim']])}<div class="spacer"></div>${gfSearch('orders', 'Search No SI / Tujuan / Driver / Pelanggan…')}</div>
    <div id="tblWrap">${ordersTableHtml()}</div>`;
  };

  /* Pembatalan berantai: pesanan -> penugasan -> surat jalan (yang sudah selesai tetap dipertahankan).
     v58: alasan wajib, data TIDAK dihapus permanen (status 'batal' + alasan + petugas). */
  function cancelOrderCascade(id, reason) {
    const tag = (r) => { r.cancelReason = reason || ''; r.cancelledBy = USER ? USER.name : ''; r.cancelledAt = new Date().toISOString(); };
    const o = find('orders', id); o.status = 'batal'; tag(o);
    let nd = 0, ns = 0;
    S.dispatches.filter(d => d.orderId === id && d.status !== 'selesai' && d.status !== 'batal').forEach(d => { d.status = 'batal'; tag(d); nd++; });
    const dspIds = S.dispatches.filter(d => d.orderId === id).map(d => d.id);
    S.sj.filter(s => dspIds.includes(s.dispatchId) && s.status !== 'selesai' && s.status !== 'batal').forEach(s => { s.status = 'batal'; tag(s); ns++; });
    save();
    return { nd, ns };
  }
  /* Modal Batalkan dengan alasan WAJIB (pengganti hapus untuk Admin Terbatas). onConfirm(reason) dipanggil setelah valid. */
  function cancelForm(title, label, onConfirm) {
    modal('Batalkan — ' + title, `
      <p>${label}</p>
      <p class="muted">Data tidak dihapus permanen — status menjadi <strong>Batal</strong> dan tercatat di Catatan Aktivitas beserta alasan.</p>
      <div class="field"><label>Alasan pembatalan (wajib)</label><textarea id="cx_reason" rows="3" placeholder="Tulis alasan pembatalan…"></textarea></div>
      <div class="form-actions"><button class="btn" id="cxCancel">Kembali</button><button class="btn btn-danger" id="cxOk">⛔ Batalkan</button></div>`, () => {
      $('#cxCancel').onclick = closeModal;
      $('#cxOk').onclick = () => {
        const reason = $('#cx_reason').value.trim();
        if (!reason) return toast('Alasan pembatalan wajib diisi', true);
        closeModal(); onConfirm(reason);
      };
    });
  }
  VIEWS.orders_bind = () => {
    if (!isDriver()) $('#addOrder').onclick = () => orderForm();
    bindTblShell('orders');
  };
  function bindOrdActions(root) {
    if (isDriver()) return;
    $$('[data-edit]', root).forEach(b => b.onclick = () => orderForm(find('orders', b.dataset.edit)));
    $$('[data-onginfo]', root).forEach(b => b.onclick = () => ongkosInfoModal(find('orders', b.dataset.onginfo))); /* v75 */
    $$('[data-ocancel]', root).forEach(b => b.onclick = () => {
      const o = find('orders', b.dataset.ocancel);
      const dspIds = S.dispatches.filter(x => x.orderId === o.id).map(x => x.id);
      const paidSj = S.sj.find(s => dspIds.includes(s.dispatchId) && rentPayExists(s.id));
      if (paidSj) return toast(rentPayBlockMsg(paidSj), true); /* v77 */
      cancelForm('Pesanan ' + (o.si || o.ref), 'Batalkan pesanan ini? Penugasan driver & surat jalan terkait yang belum selesai akan IKUT DIBATALKAN otomatis.', (reason) => {
        const r = cancelOrderCascade(b.dataset.ocancel, reason);
        go('orders'); toast(`Pesanan dibatalkan — ${r.nd} penugasan & ${r.ns} surat jalan ikut dibatalkan`);
      });
    });
    $$('[data-del]', root).forEach(b => b.onclick = () => {
      const id = b.dataset.del;
      if (S.dispatches.some(d => d.orderId === id)) return toast('Pesanan punya penugasan/surat jalan — gunakan Batalkan agar ikut dibatalkan berantai', true);
      if (confirm('Hapus pesanan ini?')) { S.orders = S.orders.filter(o => o.id !== id); save(); go('orders'); }
    });
  }
  function ordDetail(id) {
    const o = find('orders', id); if (!o) return;
    const s = ordSJ(o); const d = S.dispatches.find(x => x.orderId === id && x.status !== 'batal');
    const row = (l, v) => `<tr><td style="width:40%">${l}</td><td><strong>${esc(v ?? '-')}</strong></td></tr>`;
    modal('Detail Pesanan — ' + (o.si || o.ref), `
      <table>${row('No PO / Ref / SI', o.si || o.ref)}${row('Tanggal', fmtDate(o.date))}${row('Pelanggan', custName(o.customerId))}${row('Asal', o.origin)}${row('Tujuan', o.dest)}${row('Kendaraan', o.armada)}${row('Berat', o.qty)}${row('Ongkir', isDriver() ? '-' : rp(Number(o.ongkos) || 0))}${row('Status', (STATUS.order[o.status] || [o.status])[0])}${row('Driver', (d && (find('users', d.driverId)?.name || d.driverName)) || '-')}${row('No SJ', s ? s.no : '-')}${row('TOP', (o.top || 30) + ' hari')}${row('Jatuh Tempo', o.arrive ? fmtDate(o.arrive) : '-')}</table>
      <div class="form-actions"><button class="btn" id="mCancel">Tutup</button>${!isDriver() ? `<button class="btn btn-orange" data-edit="${id}">Edit</button>` : ''}</div>`, () => {
      $('#mCancel').onclick = closeModal;
      bindOrdActions($('#modalBody'));
      $$('#modalBody [data-edit]').forEach(b => b.addEventListener('click', () => setTimeout(closeModal, 0)));
    });
  }
  function orderForm(o = {}) {
    const isNew = !o.id;
    const custDatalist = `<datalist id="dl_cust">${S.customers.map(c => `<option value="${esc(c.name)}">`).join('')}</datalist>`;
    const initCust = find('customers', o.customerId);
    const routeOpts = (cid, sel) => {
      const list = routeList().filter(r => !r.customerId || !cid || r.customerId === cid);
      let h = '<option value="">— Pilih Rute —</option>' + list.map(r => `<option value="${esc(r.name)}" ${norm(r.name) === norm(sel) ? 'selected' : ''}>${esc(r.name)}</option>`).join('');
      if (sel && !list.some(r => norm(r.name) === norm(sel))) h += `<option value="${esc(sel)}" selected>${esc(sel)} (data lama)</option>`;
      return h;
    };
    const armadaOpts = (sel) => (S.armadaTypes || []).map(a => `<option value="${a.code}" ${a.code === sel ? 'selected' : ''}>${a.name} (max ${a.maxTon} Ton)</option>`).join('');
    const defTop = o.top || penawaranFor(o.customerId)?.top || 30;
    const locked = orderLocked(o) && !o.unlockReason;
    modal(isNew ? 'Pesanan / PO Baru' : 'Edit Pesanan / PO', `
      <div class="field"><label>No PO / Ref — No SI dari TRITEGUH / GarudaFood * (wajib, unik, ketik manual)</label><input id="f_si" value="${esc(o.si || o.ref)}" placeholder="mis. SIO0224449"></div>
      <div class="field"><label>Pelanggan * (cari dari master)</label><input id="f_custname" list="dl_cust" value="${esc(initCust?.name || '')}" placeholder="Ketik nama PT…">${custDatalist}<input type="hidden" id="f_cust" value="${esc(o.customerId || '')}"></div>
      <div id="f_custinfo" class="muted" style="margin:-4px 0 10px"></div>
      <div class="field"><label>Nama Rute * (Master Ongkos &amp; Rute — asal, tujuan &amp; ongkir otomatis)</label><select id="f_rute">${routeOpts(o.customerId, o.dest)}</select></div>
      <div class="grid g2"><div class="field"><label>Asal Muat (otomatis dari rute)</label><input id="f_origin" value="${esc(o.origin || DEFAULT_ORIGIN)}" readonly style="background:#f4f7fb"></div>
      <div class="field"><label>Tujuan Lengkap (otomatis dari rute)</label><input id="f_destfull" value="${esc(o.destFull || o.dest || '')}" readonly style="background:#f4f7fb"></div></div>
      <input type="hidden" id="f_dest" value="${esc(o.dest || '')}">
      <div class="grid g2"><div class="field"><label>Jenis Kendaraan * (ongkir otomatis dari rute)</label><select id="f_armada"><option value="">— Pilih Armada —</option>${armadaOpts(o.armada)}</select></div>
      <div class="field"><label>Berat Muatan (Ton)</label><input id="f_qty" value="${esc(o.qty)}" placeholder="mis. 8"></div></div>
      <div class="grid g2"><div class="field"><label>Tanggal Muat</label><input id="f_date" type="date" value="${o.date || today()}"></div>
      <div class="field"><label>Tanggal Tiba</label><input id="f_arrive" type="date" value="${o.arrive || ''}"></div></div>
      <div class="field"><label>TOP (Term of Payment)</label><select id="f_top">${[7, 14, 30].map(d => `<option value="${d}" ${Number(defTop) === d ? 'selected' : ''}>${d} Hari</option>`).join('')}</select></div>
      <div class="field"><label>HP Penerima (WA) — nomor toko tujuan, bukan telepon kantor pengirim</label><input id="f_recipientPhone" value="${esc(o.recipientPhone || '')}" placeholder="08xx-xxxx-xxxx (wajib sebelum Dalam Perjalanan)"><div class="muted" style="margin-top:4px">Nomor HP Indonesia (08 / +628, 10–14 digit). Dipakai untuk verifikasi lacak &amp; Bagikan WA ke penerima.</div></div>
      <div class="card" style="background:#f7f9fc;margin-bottom:12px">
        <div id="f_ongkirCalc" class="money" style="font-size:13px;line-height:1.7"></div>
        <div class="field" style="margin-top:8px"><label>Ongkos Total (Rp) — OTOMATIS dari Master Rute, tidak bisa diketik manual</label><input id="f_ongkos" type="number" value="${o.ongkos || ''}" readonly style="background:#f4f7fb"></div>
        <div id="f_ongkosNote" class="muted" style="margin-top:4px"></div>
        ${canOverrideOngkos() ? '<button class="btn btn-sm btn-orange" id="mOngkos" type="button" style="margin-top:6px">Ubah Ongkos</button>' : ''}
      </div>
      ${isNew ? '' : `<div class="field"><label>Status Pengiriman ${locked ? '🔒 (Selesai / Terkirim — DIKUNCI)' : '(tidak boleh mundur)'}</label>
        ${o.status === 'batal' ? '<div class="pill">Dibatalkan</div>' : `<div style="display:flex;gap:8px"><select id="f_status" style="flex:1" ${locked ? 'disabled' : ''}>${Object.keys(STATUS.order).filter(k => k !== 'batal').map(k => `<option value="${k}" ${k === (o.status || 'baru') ? 'selected' : ''}>${STATUS.order[k][0]}</option>`).join('')}</select>${locked && (isAdmin() || isOwner()) ? '<button class="btn btn-sm btn-orange" id="mUnlock" type="button">🔓 Buka Kunci</button>' : ''}</div>`}
        ${locked ? '<p class="muted" style="margin-top:4px">Pesanan Selesai / Terkirim dikunci — tidak bisa diubah statusnya. Admin Utama dapat membuka kunci dengan alasan (tercatat di Audit Log).</p>' : ''}</div>`}
      <div class="form-actions"><button class="btn" id="mCancel">Batal</button><button class="btn btn-navy" id="mSave">Simpan Pesanan</button></div>
      <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-sm" id="mAddCust">+ Pelanggan Baru</button><button class="btn btn-sm" id="mAddRoute">+ Rute Baru</button><button class="btn btn-sm btn-orange" id="mImportSI">📥 Import SI Order</button></div>`, () => {
      $('#mCancel').onclick = closeModal;
      /* v75: override ongkos manual terkontrol (Admin Utama/Owner) — panel isian di dalam form, data isian lain tidak hilang */
      let pendingOverride; /* undefined = tanpa perubahan; null = kembali ke master; objek = override baru */
      let lastCust = o.customerId || '';
      const effOv = () => pendingOverride !== undefined ? pendingOverride : ovOf(o);
      const updOngkosNote = () => { const el = $('#f_ongkosNote'); if (!el) return; const ov = effOv(); if (!ov) { el.innerHTML = ''; return; } const h = ov.riwayat[ov.riwayat.length - 1]; el.innerHTML = `Ongkos manual aktif — asal master: <strong>${rp(ov.asal)}</strong> · alasan terakhir: ${esc(h.alasan)} (oleh ${esc(h.oleh)})`; };
      const mo = $('#mOngkos');
      if (mo) mo.onclick = () => {
        $('#ovPanel')?.remove();
        const master = calcOngkir($('#f_cust').value, $('#f_dest').value, $('#f_armada').value).total;
        const cur = Number($('#f_ongkos').value) || 0;
        const div = document.createElement('div');
        div.id = 'ovPanel'; div.className = 'card';
        div.style.cssText = 'background:#F5F7FA;border:1px solid #FF7A00;margin-bottom:12px';
        div.innerHTML = `<div class="section-title" style="color:#FF7A00">Ubah Ongkos Manual</div>
          <p class="muted">Tarif Master Rute: <strong>${rp(master)}</strong> · ongkos sekarang: <strong>${rp(cur)}</strong>. Tercatat permanen (ongkos asal, ongkos baru, alasan, petugas, waktu); riwayat tidak hilang. Alasan hanya internal — tidak tampil di invoice/SJ/dokumen pelanggan.</p>
          <div class="field"><label>Ongkos Baru (Rp) *</label><input id="ov_val" type="number" value="${cur || master || ''}"></div>
          <div class="field"><label>Alasan Ubah (wajib — tidak bisa kosong/spasi)</label><textarea id="ov_reason" rows="2" placeholder="mis. kesepakatan khusus pelanggan"></textarea></div>
          <div class="form-actions"><button class="btn" id="ovCancel" type="button">Batal</button><button class="btn btn-orange" id="ovSave" type="button">Terapkan Ongkos</button></div>`;
        const actions = $('#modalBody .form-actions');
        actions.parentNode.insertBefore(div, actions);
        $('#ovCancel').onclick = () => div.remove();
        $('#ovSave').onclick = () => {
          const val = Number($('#ov_val').value) || 0;
          const reason = $('#ov_reason').value.trim();
          if (val <= 0) return toast('Ongkos baru wajib diisi (> 0)', true);
          if (!reason) return toast('Alasan ubah wajib diisi — tidak bisa kosong atau cuma spasi', true);
          const base = effOv();
          pendingOverride = { asal: base && base.asal != null ? base.asal : master, riwayat: [...((base && base.riwayat) || []), { dari: cur, ke: val, alasan: reason, oleh: USER.name, olehId: USER.id, ts: new Date().toISOString() }] };
          $('#f_ongkos').value = val;
          div.remove(); updOngkosNote();
          toast('Ongkos manual diterapkan di form — klik Simpan Pesanan untuk menyimpan');
        };
      };
      const custInfo = () => { const c = find('customers', $('#f_cust').value); $('#f_custinfo').innerHTML = c ? `HP: ${esc(c.phone || '-')} · Alamat: ${esc(c.address || '-')}` : ''; };
      const matchCust = () => { const c = S.customers.find(x => norm(x.name) === norm($('#f_custname').value)); $('#f_cust').value = c ? c.id : ''; custInfo(); const cur = $('#f_rute').value; $('#f_rute').innerHTML = routeOpts($('#f_cust').value, cur); const changed = $('#f_cust').value !== lastCust; lastCust = $('#f_cust').value; applyRoute(changed && !!effOv()); };
      const capCheck = () => { const a = armadaByCode($('#f_armada').value); const t = parseTons($('#f_qty').value); if (a && t && t > a.maxTon) { toast('Muatan melebihi kapasitas ' + a.name + ' (max ' + a.maxTon + ' Ton)', true); return false; } return true; };
      /* force=true hanya saat rute/armada berubah (pesanan lama yang dibuka TIDAK diubah ongkosnya) */
      const recalc = (force) => { const cid = $('#f_cust').value, dest = $('#f_dest').value, arm = $('#f_armada').value; const r = calcOngkir(cid, dest, arm); const a = armadaByCode(arm); const rt = routeByName(dest, cid); const zona = rt ? rt.zona : zonaTujuan(dest); $('#f_ongkirCalc').innerHTML = `Ongkir ${arm || '(pilih armada)'}: ${rp(r.base)}<br><strong>Total: ${rp(r.total)}</strong> <span class="muted">${r.item ? '(' + esc(r.item.tujuan) + ' · ' + zona + ')' : '(rute belum dipilih / harga belum ada di Master Ongkos & Rute)'}</span>${a ? '<br><span class="muted">Kapasitas ' + a.name + ': max ' + a.maxTon + ' Ton</span>' : ''}`; if (force) $('#f_ongkos').value = r.total || ''; return r; };
      const applyRoute = (force) => { const rt = routeByName($('#f_rute').value, $('#f_cust').value); if (rt) { $('#f_dest').value = rt.name; $('#f_origin').value = rt.origin || DEFAULT_ORIGIN; $('#f_destfull').value = rt.dest || rt.name; } else if (!$('#f_rute').value) { $('#f_dest').value = ''; }
        /* v75: rute/pelanggan diganti saat ongkos manual aktif -> tanya dulu, jangan diam-diam menimpa */
        if (force && effOv()) { const master = calcOngkir($('#f_cust').value, $('#f_dest').value, $('#f_armada').value).total; const manual = Number($('#f_ongkos').value) || 0; if (master && master !== manual) { const back = confirm('Rute/pelanggan berubah saat ongkos manual aktif.\n\nOK = kembali ke tarif master rute baru (' + rp(master) + ')\nBatal = tetap ongkos manual (' + rp(manual) + ')'); if (back) { pendingOverride = null; updOngkosNote(); recalc(true); return; } recalc(false); return; } }
        recalc(force); };
      $('#f_custname').addEventListener('change', matchCust);
      $('#f_custname').addEventListener('input', matchCust);
      $('#f_rute').addEventListener('change', () => applyRoute(true));
      $('#f_armada').addEventListener('change', () => { capCheck(); recalc(true); });
      $('#f_qty').addEventListener('input', () => { capCheck(); });
      $('#mAddCust').onclick = () => customerForm(() => { $('#f_custname').value = S.customers.slice(-1)[0]?.name || ''; matchCust(); });
      $('#mAddRoute').onclick = () => routeForm(null, (d) => { $('#f_rute').innerHTML = routeOpts($('#f_cust').value, d.name); $('#f_rute').value = d.name; applyRoute(true); });
      $('#mImportSI').onclick = () => importSIOrder($('#f_cust').value);
      const unlockBtn = $('#mUnlock');
      if (unlockBtn) unlockBtn.onclick = () => {
        const reason = (prompt('Pesanan Selesai / Terkirim DIKUNCI.\nIsi ALASAN buka kunci (wajib, tercatat di Audit Log):') || '').trim();
        if (!reason) return toast('Buka kunci dibatalkan — alasan wajib diisi', true);
        o.unlockReason = reason; o.unlockBy = USER.name; o.unlockAt = new Date().toISOString();
        logStatus('buka-kunci', o.si || o.ref, reason);
        save(); closeModal(); orderForm(o); toast('🔓 Kunci dibuka — status bisa diubah, tercatat di Audit Log');
      };
      custInfo(); updOngkosNote(); if (isNew) applyRoute(true); else recalc(false);
      /* v73: panel peringatan double — disisipkan di atas tombol form; isian tidak disentuh sama sekali */
      let dblConfirmed = null;
      const showDoubleWarn = (list, sig) => {
        $('#dblWarn')?.remove();
        const rows = list.map(x => `<tr><td>${esc(x.si || x.ref || x.id)}</td><td>${esc(custName(x.customerId))}</td><td>${fmtDate(x.date)}</td><td>${esc(x.dest || '-')}</td><td>${esc(x.armada || '-')}</td><td>${badge(STATUS.order, x.status)}</td></tr>`).join('');
        const div = document.createElement('div');
        div.id = 'dblWarn';
        div.className = 'card';
        div.style.cssText = 'background:#F5F7FA;border:1px solid #FF7A00;margin-bottom:12px';
        div.innerHTML = `<div class="section-title" style="color:#FF7A00">⚠ Kemungkinan Double Pesanan</div>
          <p class="muted">Ada pesanan aktif lain dengan Pelanggan + Tanggal Muat + Rute/Tujuan yang sama. Ini peringatan, bukan larangan — pesanan kembar yang memang sengaja tetap bisa disimpan.</p>
          <div class="tbl-wrap" style="min-width:0"><table style="min-width:0"><thead><tr><th>No Pesanan</th><th>Pelanggan</th><th>Tgl Muat</th><th>Rute/Tujuan</th><th>Kendaraan</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>
          <div class="form-actions"><button class="btn" id="dblBack" type="button">Batal, Cek Dulu</button><button class="btn btn-orange" id="dblGo" type="button">Tetap Simpan</button></div>`;
        const actions = $('#modalBody .form-actions');
        actions.parentNode.insertBefore(div, actions);
        $('#dblBack').onclick = () => div.remove();
        $('#dblGo').onclick = () => { dblConfirmed = sig; div.remove(); $('#mSave').click(); };
      };
      $('#mSave').onclick = () => {
        const si = $('#f_si').value.trim(); if (!si) return toast('No PO / Ref (No SI dari TRITEGUH) wajib diisi', true);
        const dup = orderDup(si, o.id);
        if (dup) {
          alert('No SI / No PO "' + si + '" SUDAH DIPAKAI — simpan DITOLAK (anti-dobel).\n\nPesanan lama yang memakai nomor ini:\n• No SI/PO: ' + (dup.si || dup.ref) + '\n• Tanggal: ' + fmtDate(dup.date) + '\n• Toko/Tujuan: ' + (dup.dest || '-') + '\n• Status: ' + ((STATUS.order[dup.status] || [dup.status])[0]) + '\n\nGunakan No SI/PO lain, atau edit pesanan lama tersebut bila memang perlu.');
          return;
        }
        const custId = $('#f_cust').value; if (!custId) return toast('Pilih pelanggan dari master (atau + Pelanggan Baru)', true);
        const dest = $('#f_dest').value.trim(); if (!dest) return toast('Pilih Nama Rute dari Master Ongkos & Rute', true);
        const arm = $('#f_armada').value; if (!arm) return toast('Pilih jenis kendaraan', true);
        if (!capCheck()) return;
        const ongkos = Number($('#f_ongkos').value) || 0;
        if (!ongkos) return toast('Harga rute + kendaraan ini belum ada di Master Ongkos & Rute — lengkapi dulu di menu Ongkos & Rute (jangan 0)', true);
        /* Status: terkunci bila Selesai; tidak boleh mundur tanpa Buka Kunci */
        let status = o.status || 'baru';
        if (!isNew && o.status !== 'batal') {
          const sel = $('#f_status'); const ns = sel ? sel.value : status;
          if (orderLocked(o) && !o.unlockReason) return toast('Pesanan Selesai / Terkirim DIKUNCI — klik Buka Kunci + isi alasan dulu', true);
          if (ns !== status && (ORDER_RANK[ns] ?? -1) < (ORDER_RANK[status] ?? -1) && !o.unlockReason) return toast('Status tidak boleh mundur (' + STATUS.order[status][0] + ' → ' + STATUS.order[ns][0] + '). Gunakan Buka Kunci bila memang perlu.', true);
          status = ns;
        }
        const rtSel = routeByName(dest, custId);
        const recipientPhone = $('#f_recipientPhone').value.trim();
        if (recipientPhone && !recipientPhoneValid(recipientPhone)) return toast(RECIPIENT_PHONE_MSG, true);
        if (status === 'jalan' && !recipientPhoneValid(recipientPhone)) return toast('Isi HP Penerima (WA) yang valid sebelum status Dalam Perjalanan.', true);
        /* v73: peringatan double pesanan (pesanan baru, atau edit yang jadi sama dengan pesanan aktif lain; diri sendiri dikecualikan) */
        const dbl = orderDoubleList(custId, $('#f_date').value, dest, o.id);
        const dblSig = custId + '|' + $('#f_date').value + '|' + norm(dest);
        if (dbl.length && dblConfirmed !== dblSig) { showDoubleWarn(dbl, dblSig); return; }
        const data = Object.assign({}, o, { id: o.id || rid('ord'), ref: si, si, date: $('#f_date').value, arrive: $('#f_arrive').value, top: Number($('#f_top').value) || 30, customerId: custId, qty: $('#f_qty').value, origin: $('#f_origin').value, dest, destFull: $('#f_destfull').value || dest, armada: arm, zona: (rtSel && rtSel.zona) || zonaTujuan(dest), status, ongkos, recipientPhone });
        /* v75: terapkan override ongkos manual (riwayat lama tetap ada); null = kembali ke tarif master */
        const ovFinal = pendingOverride !== undefined ? pendingOverride : ovOf(o);
        if (ovFinal) data.ongkosOverride = ovFinal; else delete data.ongkosOverride;
        if (isNew) { stamp(data); S.orders.push(data); sjForOrder(data); }
        else {
          if (status !== o.status) logStatus('ubah-status', si, STATUS.order[o.status][0] + ' → ' + STATUS.order[status][0] + (o.unlockReason ? ' (buka kunci: ' + o.unlockReason + ')' : ''));
          S.orders[S.orders.findIndex(x => x.id === data.id)] = data;
          const sj = S.sj.find(s => s.orderId === data.id);
          if (sj) { sj.si = si; sj.ref = si; sj.armada = arm; sj.origin = data.origin; sj.dest = data.dest; sj.cargo = (data.cargo || '') + (data.qty ? ' (' + data.qty + ')' : ''); sj.ongkos = ongkos; syncInvoiceFromSJ(sj.id); }
        }
        save();
        closeModal(); go('orders'); toast(isNew ? 'Pesanan disimpan — No SJ otomatis terbit, muncul di Penugasan Driver' : 'Pesanan tersimpan — SJ & invoice terkait ikut diperbarui');
      };
    });
  }
  /* Impor SI Order: tempel teks SI TRITEGUH (bisa banyak sekaligus) -> otomatis jadi Pesanan */
  function importSIOrder(custId) {
    modal('📥 Import SI Order TRITEGUH', `
      <div class="field"><label>Pelanggan</label><select id="imp_cust">${S.customers.map(c => `<option value="${c.id}" ${c.id === custId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
      <div class="field"><label>Tempel teks SI (bisa lebih dari satu, pisahkan baris kosong). Contoh: SIO0224449 / DEPO MENGWI / FUSO / 18 Ton</label><textarea id="imp_text" rows="7" placeholder="SIO0224449&#10;Tujuan: DEPO MENGWI&#10;Armada: FUSO&#10;Berat: 18 Ton&#10;&#10;SIO0224243&#10;Tujuan: TOKO KARYA ANUGERAH LOMBOK&#10;Armada: CDD&#10;Berat: 8 Ton"></textarea></div>
      <p class="muted">Untuk screenshot SI: salin teksnya lalu tempel di sini. Sistem otomatis mengisi No SI, Tujuan, Armada, Berat & ongkir dari penawaran.</p>
      <div class="form-actions"><button class="btn" id="mCancel">Batal</button><button class="btn btn-navy" id="mImp">Import Jadi Pesanan</button></div>`, () => {
      $('#mCancel').onclick = closeModal;
      $('#mImp').onclick = () => {
        const cid = $('#imp_cust').value; if (!cid) return toast('Pilih pelanggan', true);
        const blocks = $('#imp_text').value.split(/\n\s*\n/).map(b => b.trim()).filter(Boolean);
        if (!blocks.length) return toast('Tempel teks SI dulu', true);
        let made = 0, skipped = 0;
        blocks.forEach(b => {
          const si = (b.match(/SIO?\d+/i) || [])[0]; if (!si) { skipped++; return; }
          if (S.orders.some(x => x.si && norm(x.si) === norm(si))) { skipped++; return; }
          const arm = ((b.match(/TRONTON|CDDL|CDD|FUSO/i) || [])[0] || '').toUpperCase();
          const tons = (b.match(/([\d.,]+)\s*(?:Ton|T\b)/i) || [])[1] || '';
          const item = tujuanList(cid).find(i => b.toUpperCase().includes(i.tujuan.toUpperCase()));
          const dest = item ? item.tujuan : '';
          const ongkos = item && arm ? (Number(item.prices[arm]) || 0) : 0;
          const a = armadaByCode(arm);
          if (a && tons && Number(String(tons).replace(',', '.')) > a.maxTon) { skipped++; return; }
          const data = { id: rid('ord'), ref: si, si, date: today(), arrive: '', top: penawaranFor(cid)?.top || 30, customerId: cid, cargo: '', qty: tons ? tons + ' Ton' : '', origin: DEFAULT_ORIGIN, dest, armada: arm, zona: zonaTujuan(dest), note: 'Import SI', status: 'baru', ongkos };
          stamp(data); S.orders.push(data); if (dest && arm && ongkos) sjForOrder(data); made++;
        });
        save(); closeModal(); go('orders');
        toast(made + ' pesanan diimport' + (skipped ? ' (' + skipped + ' dilewati: duplikat/tanpa No SI/lebih kapasitas)' : '') + '. Lengkapi tujuan/armada/harga bila kosong.');
      };
    });
  }

  /* ===================== PENUGASAN DRIVER ===================== */
  const orderRef = (id) => find('orders', id)?.ref || '-';
  function dispatchFiltered() {
    const st = TBL.dispatch, q = norm(st.q);
    return S.dispatches.slice().reverse().filter(d => {
      const done = d.status === 'selesai' || d.status === 'batal';
      if (st.tab === 'aktif' && done) return false;
      if (st.tab === 'riwayat' && !done) return false;
      if (!q) return true;
      const o = find('orders', d.orderId); const s = S.sj.find(x => x.dispatchId === d.id || (o && x.orderId === o.id));
      const drv = find('users', d.driverId)?.name || d.driverName || '';
      return norm(orderRef(d.orderId)).includes(q) || norm(d.no).includes(q) || (s && norm(s.no).includes(q)) || norm(o?.dest).includes(q) || norm(drv).includes(q) || norm(vehPlate(d.vehicleId)).includes(q);
    });
  }
  function dispatchTableHtml() {
    const rows = dispatchFiltered(), slice = pageSlice('dispatch', rows);
    const base = (TBL.dispatch.page - 1) * perOf('dispatch', rows.length);
    const emptyMsg = TBL.dispatch.tab === 'aktif' ? 'Tidak ada penugasan aktif. Semua sudah selesai dan pindah ke Surat Jalan & Invoice.' : 'Tidak ada data cocok';
    const tr = slice.map((d, i) => { const o = find('orders', d.orderId); const s = S.sj.find(x => x.dispatchId === d.id || (o && x.orderId === o.id));
      const drv = find('users', d.driverId)?.name || d.driverName || '-';
      const nopol = vehPlate(d.vehicleId) || (s && s.plate) || '-';
      return `<tr class="rise" style="animation-delay:${i * 50}ms">${noCell(base + i + 1)}<td>${esc(orderRef(d.orderId))}${s ? '<br>' + linkBtn('data-view', s.id, s.no) : ''}</td><td>${fmtDate(d.when)}</td><td>${esc(o?.dest || '-')}</td><td>${drv === '-' ? '<span class="muted">-</span>' : esc(drv)}</td><td>${esc(nopol)}</td><td>${badge(STATUS.disp, d.status)}${d.lockDevice ? ' 🔒' : ''}</td><td>${actBtn('dispatch', d.id)}</td></tr>`; }).join('');
    const mc = slice.map((d, i) => { const o = find('orders', d.orderId); const drv = find('users', d.driverId)?.name || d.driverName || '-';
      return mCard(base + i + 1, badge(STATUS.disp, d.status), `<strong>${esc(o?.dest || '-')}</strong>`, `${fmtDate(d.when)} · ${esc(drv)}`, actBtn('dispatch', d.id)); }).join('');
    return `<div class="tbl-wrap gf-wrap"><table class="gf-table"><thead><tr><th>No</th><th>No Pesanan / SJ</th><th>Tanggal</th><th>Tujuan</th><th>Driver</th><th>Nopol</th><th>Status</th><th>Aksi</th></tr></thead>
      <tbody>${tr || `<tr><td colspan="8"><div class="empty">${emptyMsg}</div></td></tr>`}</tbody></table>
      <div class="m-cards">${mc || `<div class="empty">${emptyMsg}</div>`}</div></div>${gfPager('dispatch', rows.length)}`;
  }
  VIEWS.dispatch = () => {
    const all = S.dispatches;
    const aktif = all.filter(d => d.status !== 'selesai' && d.status !== 'batal').length;
    const jalan = all.filter(d => !['selesai', 'batal', 'pending'].includes(d.status)).length;
    const riwayat = all.filter(d => d.status === 'selesai' || d.status === 'batal').length;
    return `<div class="toolbar" style="flex-wrap:wrap"><div class="pill">Penugasan Aktif: ${aktif} | Dalam Perjalanan: ${jalan} | Riwayat: ${riwayat}</div><div class="spacer"></div><button class="btn btn-orange btn-sm" id="addDisp">+ Penugasan</button></div>
    <div class="toolbar" style="flex-wrap:wrap">${gfTabs('dispatch', [['aktif', 'Aktif'], ['riwayat', 'Riwayat']])}<div class="spacer"></div>${gfSearch('dispatch', 'Search No / Tujuan / Driver / Nopol…')}</div>
    <div id="tblWrap">${dispatchTableHtml()}</div>`;
  };
  VIEWS.dispatch_bind = () => {
    $('#addDisp').onclick = () => dispatchForm();
    bindTblShell('dispatch');
  };
  function bindDispActions(root) {
    $$('[data-edit]', root).forEach(b => b.onclick = () => dispatchForm(find('dispatches', b.dataset.edit)));
    $$('[data-sj]', root).forEach(b => b.onclick = () => { const d = find('dispatches', b.dataset.sj); const ex = S.sj.find(s => s.dispatchId === d.id || s.orderId === d.orderId); sjForm(ex || null, d); });
    $$('[data-unlock]', root).forEach(b => b.onclick = () => {
      if (!confirm('Buka kunci perangkat tugas ini? Perangkat driver berikutnya yang memproses tugas akan mengunci ulang otomatis.')) return;
      const d = find('dispatches', b.dataset.unlock); d.lockDevice = null; d.lockAt = null; save(); go('dispatch'); toast('🔓 Otorisasi dibuka — driver dapat memproses tugas dari perangkat barunya');
    });
    $$('[data-cancel]', root).forEach(b => b.onclick = () => {
      const d = find('dispatches', b.dataset.cancel);
      const paidSj = S.sj.find(s => s.dispatchId === d.id && rentPayExists(s.id));
      if (paidSj) return toast(rentPayBlockMsg(paidSj), true); /* v77 */
      cancelForm('Penugasan ' + d.no, 'Batalkan penugasan ini? Surat jalan terkait yang belum selesai ikut dibatalkan.', (reason) => {
        const tag = (r) => { r.cancelReason = reason; r.cancelledBy = USER ? USER.name : ''; r.cancelledAt = new Date().toISOString(); };
        d.status = 'batal'; tag(d);
        S.sj.filter(s => s.dispatchId === d.id && s.status !== 'selesai' && s.status !== 'batal').forEach(s => { s.status = 'batal'; tag(s); });
        S.sj.filter(s => s.dispatchId === d.id && s.status === 'batal').forEach(s => syncSewaDimukaTx(s)); /* v71: mutasi dimuka ikut terbalik */
        save(); go('dispatch'); toast('Penugasan & surat jalan terkait dibatalkan');
      });
    });
    $$('[data-ddel]', root).forEach(b => b.onclick = () => {
      const id = b.dataset.ddel;
      if (S.sj.some(s => s.dispatchId === id)) return toast('Penugasan sudah punya Surat Jalan — hapus surat jalannya dulu', true);
      if (confirm('Hapus penugasan ini permanen?')) { S.dispatches = S.dispatches.filter(d => d.id !== id); save(); go('dispatch'); toast('Penugasan dihapus'); }
    });
  }
  function dispatchForm(d = {}) {
    const isNew = !d.id;
    const orderArmada = (find('orders', d.orderId) || {}).armada || '';
    /* v71: sewa truk disimpan di SJ terkait; prefill pemilik dari armada & nominal dari rute pesanan.
       Guard d.id/d.orderId: penugasan BARU tidak boleh mewarisi sewa dari SJ lama yang kebetulan tanpa dispatchId. */
    const sjEx = (d.id && S.sj.find(x => x.dispatchId === d.id)) || (d.orderId && S.sj.find(x => x.orderId === d.orderId));
    const ordEx = find('orders', d.orderId);
    const sewaInit = Object.assign({}, sjEx || {});
    if (!sewaInit.sewaOwner) { const v = find('vehicles', d.vehicleId); if (v && v.ownerName) sewaInit.sewaOwner = v.ownerName; }
    const vCur = find('vehicles', d.vehicleId); if (vCur && vCur.ownerName) sewaInit.sewaOwner = vCur.ownerName; /* v76: edit selalu menampilkan pemilik armada terkini */
    if (!sewaInit.sewaNominal && ordEx) { const p = sewaRoutePrice(ordEx.dest, ordEx.customerId, ordEx.armada); if (p) sewaInit.sewaNominal = p; }
    const drvOpts = (arm, sel) => S.users.filter(u => u.role === 'driver' && (!arm || u.armadaType === arm)).map(u => `<option value="${u.id}" ${u.id === sel ? 'selected' : ''}>${esc(u.name)}${u.armadaType ? ' · ' + u.armadaType : ''}${u.phone ? ' · ' + esc(u.phone) : ''}</option>`).join('');
    modal(isNew ? 'Buat Penugasan Driver' : 'Edit Penugasan', `
      <div class="field"><label>Pesanan * (hanya yang Baru / belum ditugaskan)</label><select id="f_order">${S.orders.filter(o => ((o.status === 'baru' || o.status === 'diproses' || o.status === 'menunggu') && !S.dispatches.some(x => x.orderId === o.id && x.status !== 'batal' && x.status !== 'selesai')) || o.id === d.orderId).map(o => `<option value="${o.id}" ${o.id === d.orderId ? 'selected' : ''}>${esc(o.si || o.ref)} — ${esc(custName(o.customerId))} — ${esc(o.dest)}${o.armada ? ' (' + o.armada + ')' : ''}</option>`).join('') || '<option value="">(tidak ada pesanan baru)</option>'}</select></div>
      <div class="field"><label>Driver ${orderArmada ? '(khusus armada ' + orderArmada + ')' : ''} *</label>
        <div style="display:flex;gap:8px"><select id="f_drv" style="flex:1"><option value="">— Driver luar / tanpa akun —</option>${drvOpts(orderArmada, d.driverId)}</select><button class="btn btn-sm btn-orange" id="mAddDrv" type="button">+ Driver Baru</button></div></div>
      <div class="field"><label>Armada (plat kendaraan)</label><select id="f_veh"><option value="">—</option>${S.vehicles.map(v => `<option value="${v.id}" ${v.id === d.vehicleId ? 'selected' : ''}>${esc(v.plate)}</option>`).join('')}</select></div>
      <div class="field"><label>Nama Driver (opsional — wajib bila driver luar)</label><input id="f_drvname" value="${esc(d.driverName || '')}" placeholder="mis. Pak Hasan (driver lepas)"></div>
      <div class="field"><label>Jadwal Muat</label><input id="f_when" type="date" value="${d.when || today()}"></div>
      ${canSewa() ? sewaFormHtml(sewaInit, Number(ordEx?.ongkos) || 0) : ''}
      <div class="form-actions"><button class="btn" id="mCancel">Batal</button><button class="btn btn-navy" id="mSave">Simpan</button></div>`, () => {
      $('#mCancel').onclick = closeModal;
      const refreshDrv = (sel) => { const arm = (find('orders', $('#f_order').value) || {}).armada || ''; $('#f_drv').innerHTML = '<option value="">— Driver luar / tanpa akun —</option>' + drvOpts(arm, sel); };
      const sewaCalc = canSewa() && $('#sw_owner') ? sewaFormBind(() => Number(find('orders', $('#f_order').value)?.ongkos) || 0) : null;
      const updSewa = () => {
        if (!sewaCalc) return;
        const v = find('vehicles', $('#f_veh').value);
        if (v && v.ownerName) $('#sw_owner').value = v.ownerName;
        const ord = find('orders', $('#f_order').value);
        if (ord) { const p = sewaRoutePrice(ord.dest, ord.customerId, ord.armada); if (p) $('#sw_nominal').value = p; }
        sewaCalc();
      };
      $('#f_order').onchange = () => { refreshDrv(''); updSewa(); };
      $('#f_veh').onchange = updSewa;
      if (isNew) updSewa();
      $('#mAddDrv').onclick = () => driverForm(null, () => { const nu = S.users.slice(-1)[0]; refreshDrv(nu && nu.role === 'driver' ? nu.id : ''); });
      $('#mSave').onclick = () => {
        const drvId = $('#f_drv').value; const drvName = $('#f_drvname').value.trim();
        if (!$('#f_order').value) return toast('Pilih pesanan', true);
        const ord = find('orders', $('#f_order').value);
        if (isNew && orderLocked(ord)) return toast('Pesanan sudah Selesai / Terkirim — tidak bisa ditugaskan lagi', true);
        if (!drvId && !drvName) return toast('Pilih driver terdaftar atau isi nama driver', true);
        if (sewaCalc && !sewaFormValid()) return;
        const data = { id: d.id || rid('dsp'), no: d.no || DB.nextNo('dispatch', 'TGS-'), orderId: $('#f_order').value, driverId: drvId, driverName: drvName || find('users', drvId)?.name || '', vehicleId: $('#f_veh').value, when: $('#f_when').value, status: d.status || 'pending', confirmAt: d.confirmAt || null, lockDevice: d.lockDevice || null, lockAt: d.lockAt || null };
        if (isNew) { stamp(data); S.dispatches.push(data); advanceOrder(ord, 'diproses'); } else S.dispatches[S.dispatches.findIndex(x => x.id === data.id)] = data;
        const sjRec = autoSJ(data);
        if (sewaCalc && sjRec) { Object.assign(sjRec, sewaFormRead()); syncSewaDimukaTx(sjRec); }
        save(); closeModal(); go('dispatch'); toast('Penugasan tersimpan');
      };
    });
  }

  /* ---- SJ dibuat otomatis saat Pesanan disimpan (data sama, tanpa input ulang) ---- */
  function sjForOrder(o) {
    const exist = S.sj.find(s => s.orderId === o.id);
    if (exist) return exist;
    const s = { id: rid('sj'), no: DB.nextNo('sj', 'SJ-'), orderId: o.id, date: o.date || today(), customerId: o.customerId, custName: custName(o.customerId), ref: o.si || o.ref || '', si: o.si || '', armada: o.armada || '', zona: o.zona || '', origin: o.origin, dest: o.dest, cargo: (o.cargo || '') + (o.qty ? ' (' + o.qty + ')' : ''), plate: '', driverId: '', driverName: '', driverPhone: '', recipientPhone: o.recipientPhone || '', routeId: o.routeId || '', ongkos: Number(o.ongkos) || 0, dispatchId: null, status: 'jalan' };
    stamp(s); S.sj.push(s); return s;
  }
  /* ---- Tautkan SJ ke penugasan & isi driver (dipanggil saat penugasan dibuat / driver konfirmasi) ---- */
  function autoSJ(d) {
    const o = find('orders', d.orderId); if (!o) return null;
    let s = S.sj.find(x => x.dispatchId === d.id) || S.sj.find(x => x.orderId === d.orderId);
    if (!s) s = sjForOrder(o);
    const drv = find('users', d.driverId);
    s.dispatchId = d.id;
    s.driverId = d.driverId || s.driverId || '';
    s.driverName = drv?.name || d.driverName || s.driverName || '';
    s.driverPhone = drv?.phone || s.driverPhone || '';
    s.plate = vehPlate(d.vehicleId) || vehPlate(drv?.vehicleId) || drv?.plate || s.plate || '';
    if (o.ongkos && !s.ongkos) s.ongkos = Number(o.ongkos);
    if (o.recipientPhone && !s.recipientPhone) s.recipientPhone = o.recipientPhone;
    return s;
  }

  /* ---- Driver: Tugas Saya (konfirmasi, muat, bongkar, posisi) ---- */
  VIEWS.myjobs = () => {
    const mine = S.dispatches.filter(d => d.driverId === USER.id).slice().reverse();
    const gpsOn = S.sj.some(s => s.driverId === USER.id && s.status === 'jalan');
    return `<div class="section-title">Tugas Anda</div>
    ${gpsOn ? `<div class="card" style="margin-bottom:12px;border-left:4px solid var(--ok);padding:12px 16px"><strong>📍 GPS otomatis aktif</strong> — posisi armada dikirim otomatis tiap ±30 detik selama pengiriman berlangsung. Pastikan izin lokasi di browser diizinkan & HP tidak mode hemat baterai.</div>` : ''}` + (mine.map(d => {
      const o = find('orders', d.orderId); const sj = S.sj.find(s => s.dispatchId === d.id);
      if (!lockOk(d)) return `<div class="card" style="margin-bottom:12px;border-left:4px solid var(--bad)">
        <div style="display:flex;justify-content:space-between;align-items:center"><div><strong>${esc(d.no)}</strong> — ${esc(o?.ref || '-')} ${badge(STATUS.disp, d.status)}</div><div style="font-size:22px">🔒</div></div>
        <p class="muted" style="margin-top:6px">Tugas ini terkunci di perangkat driver lain dan hanya bisa diproses di perangkat yang ditugaskan. Bila perlu pindah perangkat, minta Admin 1 menekan <strong>🔓 Otorisasi Perangkat</strong> di menu Penugasan Driver.</p></div>`;
      return `<div class="card" style="margin-bottom:12px">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <div><strong>${esc(d.no)}</strong> — ${esc(o?.ref || '-')} ${badge(STATUS.disp, d.status)}</div>
          <div class="muted">${esc(o?.dest || '')}</div></div>
        <div class="muted" style="margin:6px 0">Muatan: ${esc(o?.cargo || '-')} · Pelanggan: ${esc(custName(o?.customerId))}</div>
        ${sj ? `<div class="muted" style="margin:6px 0">Surat Jalan: <strong>${esc(sj.no)}</strong> ${badge(STATUS.sj, sj.status)}</div>` : ''}
        <div class="row-actions">
          ${d.status === 'pending' ? `<button class="btn btn-sm btn-navy" data-accept="${d.id}">Konfirmasi Pesanan</button>` : ''}
          ${d.status === 'diterima' ? `<button class="btn btn-sm" data-muat="${d.id}">Mulai Muat</button>` : ''}
          ${d.status === 'muat' && sj ? `<button class="btn btn-sm" data-bongkar="${sj.id}">Bongkar + Upload</button>` : ''}
          ${sj ? `<button class="btn btn-sm btn-orange" data-chat="${sj.id}">💬 Chat<span class="chat-badge" data-chatbadge="${sj.id}" style="display:none"></span></button>
                  <button class="btn btn-sm" data-track="${sj.id}">Update Posisi</button>
                  <button class="btn btn-sm" data-media="${sj.id}">Foto/Video Muat-Bongkar</button>
                  <button class="btn btn-sm btn-navy" data-washare="${sj.id}">💬 Bagikan Posisi (WA)</button>
                  <button class="btn btn-sm btn-orange" data-walive="${sj.id}">📍 Kirim Lokasi Terkini (WA)</button>` : ''}
          ${d.status === 'bongkar' ? `<button class="btn btn-sm btn-navy" data-done="${d.id}">Tandai Selesai</button>` : ''}
          ${['pending', 'diterima', 'muat'].includes(d.status) ? `<button class="btn btn-sm btn-danger" data-dcancel="${d.id}">Batalkan</button>` : ''}
        </div></div>`;
    }).join('') || '<div class="empty">Belum ada tugas.</div>');
  };
  VIEWS.myjobs_bind = () => {
    /* Kunci perangkat: tugas aktif hanya bisa diproses di satu perangkat driver; admin bisa otorisasi ulang */
    const guard = (d) => {
      if (!lockOk(d)) { toast('🔒 Tugas ini terkunci di perangkat driver lain — minta Admin 1 menekan "Otorisasi Perangkat" di menu Penugasan Driver', true); return false; }
      if (!d.lockDevice) { d.lockDevice = DEVICE_ID; d.lockAt = new Date().toISOString(); }
      return true;
    };
    /* Rantai status pesanan ikut maju: diterima→Menunggu Driver, muat→Dalam Perjalanan, bongkar→Sampai Tujuan, selesai→Selesai/Terkirim */
    const ORD_FROM_DISP = { diterima: 'menunggu', muat: 'jalan', bongkar: 'tiba', selesai: 'selesai' };
    const set = (id, st) => { const d = find('dispatches', id); if (!guard(d)) return; d.status = st; if (st === 'diterima') d.confirmAt = new Date().toISOString(); advanceOrder(find('orders', d.orderId), ORD_FROM_DISP[st]); save(); go('myjobs'); toast('Status diperbarui'); };
    $$('#view [data-accept]').forEach(b => b.onclick = () => { const d = find('dispatches', b.dataset.accept); if (!guard(d)) return; d.status = 'diterima'; d.confirmAt = new Date().toISOString(); advanceOrder(find('orders', d.orderId), 'menunggu'); const s = autoSJ(d); save(); go('myjobs'); toast('Pesanan dikonfirmasi' + (s ? ' — Surat Jalan ' + s.no + ' otomatis dibuat' : '')); });
    $$('#view [data-muat]').forEach(b => b.onclick = () => {
      const d = find('dispatches', b.dataset.muat);
      const sj = S.sj.find(s => s.dispatchId === d.id);
      const o = find('orders', d.orderId);
      const rp = recipientPhoneOf(sj) || recipientPhoneOf(o);
      if (!recipientPhoneValid(rp)) {
        toast('Isi HP Penerima (WA) yang valid dulu sebelum Mulai Muat / Dalam Perjalanan.', true);
        if (sj) sjForm(sj, d); else if (o) orderForm(o);
        return;
      }
      if (sj && !recipientPhoneOf(sj) && recipientPhoneOf(o)) sj.recipientPhone = o.recipientPhone;
      set(b.dataset.muat, 'muat');
    });
    $$('#view [data-dcancel]').forEach(b => b.onclick = () => {
      const d = find('dispatches', b.dataset.dcancel); if (!guard(d)) return;
      if (!confirm('Batalkan tugas ini? Surat jalan terkait ikut dibatalkan dan dapat dihapus oleh admin.')) return;
      d.status = 'batal';
      S.sj.filter(s => s.dispatchId === d.id && s.status !== 'selesai' && s.status !== 'batal').forEach(s => s.status = 'batal');
      save(); go('myjobs'); toast('Tugas dibatalkan — surat jalan dibatalkan, admin dapat menghapusnya');
    });
    $$('#view [data-done]').forEach(b => b.onclick = () => { const d = find('dispatches', b.dataset.done); if (!guard(d)) return; if (!confirm('Yakin menandai Selesai / Terkirim? Status ini tidak bisa dibatalkan sendiri.')) return; set(b.dataset.done, 'selesai'); const sj = S.sj.find(s => s.dispatchId === b.dataset.done); if (sj) { sj.status = 'selesai'; sj.doneAt = new Date().toISOString(); save(); } });
    $$('#view [data-bongkar]').forEach(b => b.onclick = () => { const sj = find('sj', b.dataset.bongkar); const d = find('dispatches', sj.dispatchId); if (!guard(d)) return; if (!confirm('Yakin menandai Sampai Tujuan? Status ini tidak bisa dibatalkan sendiri.')) return; d.status = 'bongkar'; sj.status = 'tiba'; sj.tibaAt = new Date().toISOString(); advanceOrder(find('orders', d.orderId), 'tiba'); save(); mediaForm(sj.id); });
    $$('#view [data-track]').forEach(b => b.onclick = () => positionForm(b.dataset.track));
    $$('#view [data-media]').forEach(b => b.onclick = () => mediaForm(b.dataset.media));
    $$('#view [data-chat]').forEach(b => b.onclick = () => chatForm(b.dataset.chat));
    $$('#view [data-washare]').forEach(b => b.onclick = () => waSharePos(b.dataset.washare));
    $$('#view [data-walive]').forEach(b => b.onclick = () => {
      const sjId = b.dataset.walive;
      if (!navigator.geolocation) { waSharePos(sjId); return; }
      toast('Mengambil posisi GPS terkini…');
      navigator.geolocation.getCurrentPosition((p) => {
        const arr = S.positions[sjId] = S.positions[sjId] || [];
        arr.push({ lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6), ts: new Date().toISOString(), note: 'Lokasi terkini driver' });
        save(); waSharePos(sjId);
      }, () => { toast('GPS gagal — memakai posisi terakhir yang tersimpan', true); waSharePos(sjId); }, { enableHighAccuracy: true, timeout: 8000 });
    });
  };

  /* ===================== SURAT JALAN ===================== */
  function sjFiltered() {
    const st = TBL.sj, q = norm(st.q);
    const list = isDriver() ? S.sj.filter(s => s.driverId === USER.id) : S.sj;
    return list.slice().reverse().filter(s => {
      if (st.f === 'selesai' && s.status !== 'selesai') return false;
      if (st.f === 'jalan' && s.status !== 'jalan' && s.status !== 'tiba') return false;
      if (st.f === 'belum' && sjInvoices(s.id).length) return false;
      if (!q) return true;
      const drv = find('users', s.driverId)?.name || s.driverName || '';
      return norm(s.no).includes(q) || norm(sjSI(s)).includes(q) || norm(s.dest).includes(q) || norm(custName(s.customerId)).includes(q) || norm(drv).includes(q) || norm(s.plate).includes(q);
    });
  }
  function sjTableHtml() {
    const rows = sjFiltered(), slice = pageSlice('sj', rows);
    const showOngkos = !isDriver();
    const base = (TBL.sj.page - 1) * perOf('sj', rows.length);
    const tr = slice.map((s, i) => { const drv = find('users', s.driverId)?.name || s.driverName || '-';
      return `<tr class="rise" style="animation-delay:${i * 30}ms">${noCell(base + i + 1)}<td>${linkBtn('data-view', s.id, s.no)}<span class="sub-info">SI ${esc(sjSI(s) || '-')}</span></td><td>${fmtDate(s.date)}</td><td>${esc(custName(s.customerId))}</td><td>${esc(s.dest || '-')}</td><td>${drv === '-' ? '<span class="muted">-</span>' : esc(drv)}${s.plate ? `<span class="sub-info">${esc(s.plate)}</span>` : ''}</td>${showOngkos ? `<td class="money">${rp(Number(s.ongkos) || 0)}</td>` : ''}<td>${badge(STATUS.sj, s.status)}</td><td>${actBtn('sj', s.id)}</td></tr>`; }).join('');
    const mc = slice.map((s, i) => { const drv = find('users', s.driverId)?.name || s.driverName || '-';
      return mCard(base + i + 1, badge(STATUS.sj, s.status), `<strong>${esc(s.dest || '-')}</strong>${showOngkos ? ' · ' + rp(Number(s.ongkos) || 0) : ''}`, `${fmtDate(s.date)} · ${esc(drv)}`, actBtn('sj', s.id)); }).join('');
    return `<div class="tbl-wrap gf-wrap"><table class="gf-table"><thead><tr><th>No</th><th>No SJ</th><th>Tanggal</th><th>Pelanggan</th><th>Tujuan</th><th>Driver</th>${showOngkos ? '<th>Ongkir</th>' : ''}<th>Status</th><th>Aksi</th></tr></thead>
      <tbody>${tr || '<tr><td colspan="9"><div class="empty">Tidak ada data cocok</div></td></tr>'}</tbody></table>
      <div class="m-cards">${mc || '<div class="empty">Tidak ada data cocok</div>'}</div></div>${gfPager('sj', rows.length)}`;
  }
  VIEWS.sj = () => {
    const list = isDriver() ? S.sj.filter(s => s.driverId === USER.id) : S.sj;
    const ongkir = list.filter(s => s.status !== 'batal').reduce((a, s) => a + (Number(s.ongkos) || 0), 0);
    return `<div class="toolbar" style="flex-wrap:wrap"><div class="pill">Total: ${list.length} | Terkirim: ${list.filter(s => s.status === 'selesai').length} | Dalam Perjalanan: ${list.filter(s => s.status === 'jalan' || s.status === 'tiba').length}${!isDriver() ? ' | Total Ongkir: ' + rp(ongkir) : ''}</div><div class="spacer"></div>${!isDriver() ? '<button class="btn btn-orange btn-sm" id="addSj">+ Surat Jalan</button>' : ''}</div>
    <div class="toolbar" style="flex-wrap:wrap">${gfChips('sj', [['semua', 'Semua'], ['selesai', 'Selesai'], ['jalan', 'Dalam Perjalanan'], ['belum', 'Belum Ditagih']])}<div class="spacer"></div>${gfSearch('sj', 'Search No SJ / SI / Tujuan / Driver…')}</div>
    <div id="tblWrap">${sjTableHtml()}</div>`;
  };
  VIEWS.sj_bind = () => {
    $('#addSj') && ($('#addSj').onclick = () => sjForm());
    bindTblShell('sj');
  };
  function bindSjActions(root) {
    $$('[data-print]', root).forEach(b => b.onclick = () => printSJ(b.dataset.print, false));
    $$('[data-sjpdf]', root).forEach(b => b.onclick = () => downloadSJ(b.dataset.sjpdf, false));
    $$('[data-printo]', root).forEach(b => b.onclick = () => printSJ(b.dataset.printo, true));
    $$('[data-sjpdfo]', root).forEach(b => b.onclick = () => downloadSJ(b.dataset.sjpdfo, true));
    $$('[data-view]', root).forEach(b => b.onclick = () => sjDetail(b.dataset.view));
    $$('[data-sjedit]', root).forEach(b => b.onclick = () => sjForm(find('sj', b.dataset.sjedit)));
    $$('[data-sjcancel]', root).forEach(b => b.onclick = () => {
      const s = find('sj', b.dataset.sjcancel); if (!s) return;
      if (sjInvoices(s.id).length) return toast('SJ ini sudah ditagih di invoice — batalkan invoice-nya dulu', true);
      if (rentPayExists(s.id)) return toast(rentPayBlockMsg(s), true); /* v77 */
      cancelForm('Surat Jalan ' + s.no, 'Batalkan surat jalan ini? Data tetap tersimpan dengan status Batal.', (reason) => {
        s.status = 'batal'; s.cancelReason = reason; s.cancelledBy = USER ? USER.name : ''; s.cancelledAt = new Date().toISOString();
        syncSewaDimukaTx(s); /* v71: mutasi dimuka ikut terbalik */
        save(); go(CUR); toast('Surat jalan dibatalkan');
      });
    });
    $$('[data-sjdel]', root).forEach(b => b.onclick = async () => {
      const id = b.dataset.sjdel; const s = find('sj', id);
      if (!s) return;
      const linked = sjInvoices(id);
      if (linked.length) return toast('SJ ini ditagih di invoice ' + linked.map(i => i.no).join(', ') + ' — hapus/edit invoice-nya dulu', true);
      if (rentPayExists(id)) return toast(rentPayBlockMsg(s), true); /* v77: tidak boleh ada transaksi kas yatim */
      if (!confirm('Hapus surat jalan ' + s.no + '? Foto/video & posisi terkait ikut dihapus.')) return;
      S.sj = S.sj.filter(x => x.id !== id); delete S.positions[id];
      S.cashTx = S.cashTx.filter(t => !(t.src === 'rentdimuka' && t.refId === id)); /* v71: mutasi dimuka ikut hilang */
      for (const m of await DB.listMedia(id)) await DB.delMedia(m.id);
      save(); go(CUR); toast('Surat jalan dihapus');
    });
  }
  function sjForm(s = {}, disp) {
    const isNew = !s.id;
    const d = disp || (s.dispatchId ? find('dispatches', s.dispatchId) : null);
    const o = d ? find('orders', d.orderId) : null;
    /* v71: prefill sewa — pemilik dari plat/armada, nominal dari rute + jenis kendaraan pesanan */
    const sewaInit = Object.assign({}, s);
    if (!sewaInit.sewaOwner) { const v = vehByPlate(s.plate || vehPlate(d?.vehicleId)); if (v && v.ownerName) sewaInit.sewaOwner = v.ownerName; }
    if (!sewaInit.sewaNominal) { const p = sewaRoutePrice(s.dest || o?.dest, s.customerId || o?.customerId, s.armada || o?.armada); if (p) sewaInit.sewaNominal = p; }
    modal(isNew ? 'Buat Surat Jalan' : 'Edit Surat Jalan', `
      <div class="grid g2"><div class="field"><label>No. SJ (otomatis dari sistem)</label><input id="f_no" value="${esc(s.no || '')}" placeholder="otomatis saat disimpan" readonly style="background:#f4f7fb"></div>
      <div class="field"><label>Tanggal</label><input id="f_date" type="date" value="${s.date || today()}"></div></div>
      <div class="grid g2"><div class="field"><label>Pelanggan</label><input id="f_custn" value="${esc(custName(s.customerId) || (o ? custName(o.customerId) : ''))}"></div>
      <div class="field"><label>No PO / Ref / SI (dari PO)</label><input id="f_ref" value="${esc(s.si || s.ref || (o ? (o.si || o.ref) : ''))}"></div></div>
      <div class="grid g2"><div class="field"><label>Asal</label><input id="f_origin" value="${esc(s.origin || (o ? o.origin : ''))}"></div>
      <div class="field"><label>Tujuan (pilih dari master / ketik bebas)</label><input id="f_dest" list="dl_dest" value="${esc(s.dest || (o ? o.dest : ''))}">${destDatalist()}</div></div>
      <div class="field"><label>Uraian Muatan</label><textarea id="f_cargo" rows="2">${esc(s.cargo || (o ? o.cargo : ''))}</textarea></div>
      <div class="field"><label>Pilih Driver Terdaftar (otomatis isi nama, plat &amp; no HP)</label><select id="f_drvsel"><option value="">— Driver luar / isi manual —</option>${S.users.filter(u => u.role === 'driver').map(u => `<option value="${u.id}" ${u.id === (s.driverId || d?.driverId) ? 'selected' : ''}>${esc(u.name)}${u.phone ? ' · ' + esc(u.phone) : ''}${u.vehicleId ? ' · ' + esc(vehPlate(u.vehicleId)) : ''}</option>`).join('')}</select></div>
      <div class="grid g2"><div class="field"><label>Plat Armada</label><input id="f_plate" value="${esc(s.plate || vehPlate(d?.vehicleId) || vehPlate(find('users', d?.driverId)?.vehicleId))}"></div>
      <div class="field"><label>Nama Driver</label><input id="f_driver" value="${esc(find('users', s.driverId)?.name || s.driverName || (d ? (find('users', d.driverId)?.name || d.driverName || '') : ''))}"></div></div>
      <div class="grid g2"><div class="field"><label>No. HP Driver</label><input id="f_phone" value="${esc(s.driverPhone || find('users', s.driverId || d?.driverId)?.phone || '')}" placeholder="08xx-xxxx-xxxx"></div>
      <div class="field"><label>Rute (Master Ongkos &amp; Rute)</label><select id="f_route"><option value="">—</option>${routeList().map(r => `<option value="${esc(r.name)}" ${norm(r.name) === norm(s.dest || (o ? o.dest : '')) ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></div></div>
      <div class="field"><label>HP Penerima (WA) — nomor toko tujuan ${(!isNew && !recipientPhoneOf(s)) ? '<span style="color:var(--bad)">⚠ HP penerima belum diisi</span>' : ''}</label><input id="f_recipientPhone" value="${esc(s.recipientPhone || (o ? o.recipientPhone : '') || '')}" placeholder="08xx-xxxx-xxxx (wajib sebelum Dalam Perjalanan)"></div>
      <div class="field"><label>Ongkos Kirim (otomatis dari Pesanan / Master Rute — tidak tampil di driver)</label><input id="f_ongkos" type="number" value="${s.ongkos || destPrice(s.dest || (o ? o.dest : '')) || ''}" ${(s.orderId || o) ? 'readonly style="background:#f4f7fb"' : ''}></div>
      ${canSewa() ? sewaFormHtml(sewaInit, s.ongkos || destPrice(s.dest || (o ? o.dest : '')) || 0) : ''}
      <div class="form-actions"><button class="btn" id="mCancel">Batal</button><button class="btn btn-navy" id="mSave">Simpan</button></div>`, () => {
      const sewaCalc = canSewa() && $('#sw_owner') ? sewaFormBind(() => Number($('#f_ongkos').value) || 0) : null;
      const updSewaOwner = () => { if (!sewaCalc) return; const v = vehByPlate($('#f_plate').value); if (v && v.ownerName) $('#sw_owner').value = v.ownerName; };
      $('#f_drvsel').onchange = () => {
        const u = find('users', $('#f_drvsel').value); if (!u) return;
        $('#f_driver').value = u.name; $('#f_phone').value = u.phone || '';
        if (u.vehicleId) $('#f_plate').value = vehPlate(u.vehicleId);
        updSewaOwner();
      };
      $('#f_plate').addEventListener('change', updSewaOwner);
      $('#f_route').onchange = () => { const r = routeByName($('#f_route').value, s.customerId || o?.customerId); if (r) { $('#f_dest').value = r.name; const arm = s.armada || o?.armada || ''; const p = arm ? (Number(r.prices[arm]) || 0) : 0; if (p) $('#f_ongkos').value = p; if (sewaCalc) { const sp = arm && r.sewa ? (Number(r.sewa[arm]) || 0) : 0; if (sp) $('#sw_nominal').value = sp; sewaCalc(); } } };
      $('#f_dest').addEventListener('change', () => { const p = destPrice($('#f_dest').value); if (p && !Number($('#f_ongkos').value)) $('#f_ongkos').value = p; if (sewaCalc) sewaCalc(); });
      $('#mCancel').onclick = closeModal;
      $('#mSave').onclick = () => {
        const drvSel = $('#f_drvsel').value;
        const recipientPhone = $('#f_recipientPhone').value.trim();
        if (recipientPhone && !recipientPhoneValid(recipientPhone)) return toast(RECIPIENT_PHONE_MSG, true);
        if (isNew && !recipientPhoneValid(recipientPhone)) return toast('SJ baru wajib mengisi HP Penerima (WA) yang valid sebelum Dalam Perjalanan.', true);
        if (sewaCalc && !sewaFormValid()) return;
        const data = Object.assign({}, s, { id: s.id || rid('sj'), no: $('#f_no').value.trim() || s.no || DB.nextNo('sj', 'SJ-'), date: $('#f_date').value, customerId: s.customerId || o?.customerId, custName: $('#f_custn').value, ref: $('#f_ref').value, si: $('#f_ref').value, origin: $('#f_origin').value, dest: $('#f_dest').value, cargo: $('#f_cargo').value, plate: $('#f_plate').value, driverId: drvSel || s.driverId || d?.driverId, driverName: $('#f_driver').value, driverPhone: $('#f_phone').value, recipientPhone, routeId: $('#f_route').value, ongkos: Number($('#f_ongkos').value) || 0, dispatchId: d?.id || s.dispatchId, status: s.status || 'jalan' });
        if (sewaCalc) Object.assign(data, sewaFormRead());
        if (isNew) { S.sj.push(data); if (d) { d.status = 'muat'; save(); } } else S.sj[S.sj.findIndex(x => x.id === data.id)] = data;
        if (sewaCalc) syncSewaDimukaTx(data);
        const nSync = isNew ? 0 : syncInvoiceFromSJ(data.id);
        save(); closeModal(); go(isDriver() ? 'myjobs' : 'sj'); toast('Surat jalan tersimpan' + (nSync ? ` — ${nSync} invoice terkait ikut diperbarui` : ''));
      };
    });
  }
  async function sjDetail(id) {
    const s = find('sj', id); const media = await DB.listMedia(id); const pos = (S.positions[id] || []).slice(-1)[0];
    modal('Detail Surat Jalan ' + s.no, `
      <p>No SJ: <strong>${esc(s.no)}</strong> (Otomatis) · No PO / Ref / SI: <strong>${esc(sjSI(s) || '-')}</strong> (Manual dari PO)<br><strong>${esc(s.custName)}</strong> · ${esc(s.origin)} → ${destLabel(s)}</p>
      <p class="muted">Driver: ${esc(s.driverName || '-')}${s.driverPhone ? ' · HP: ' + esc(s.driverPhone) : ''} · Plat: ${esc(s.plate || '-')}</p>
      <p class="muted">HP Penerima (WA): ${recipientPhoneOf(s) ? '<strong>' + esc(recipientPhoneOf(s)) + '</strong>' : '<span style="color:var(--bad)">⚠ HP penerima belum diisi</span>'}</p>
      <p class="muted">${!isDriver() ? 'Ongkos: ' + rp(s.ongkos) + ' · ' : ''}Status: ${STATUS.sj[s.status][0]} · ${pos ? 'Posisi terakhir ' + new Date(pos.ts).toLocaleString('id-ID') : 'Belum ada posisi'}</p>
      ${canSewa() && sewaTotal(s) > 0 ? `<p class="muted">Sewa Truk: <strong>${rp(sewaTotal(s))}</strong> (dimuka ${rp(sewaDimukaOf(s))} · dibayar ${rp(rentPaid(s.id))} · sisa <strong>${rp(sewaSisa(s))}</strong>) · Pemilik: ${esc(s.sewaOwner || '-')} · Margin Kotor: ${rp((Number(s.ongkos) || 0) - sewaTotal(s))}</p>` : ''}
      ${!isDriver() && sjInvoices(s.id).length ? `<p class="muted">Ditagih di invoice: <strong>${sjInvoices(s.id).map(i => esc(i.no)).join(', ')}</strong></p>` : ''}
      <div class="row-actions" style="margin:12px 0">
        <button class="btn btn-sm btn-navy" id="dPrint">Cetak Driver</button>
        ${!isDriver() ? `<button class="btn btn-sm" id="dPrintO">Cetak+Ongkos</button><button class="btn btn-sm" id="dPdfO">⬇ PDF+Ongkos</button>` : ''}
        <button class="btn btn-sm" id="dMedia">Foto/Video (${media.length})</button>
        <button class="btn btn-sm" id="dTrack">Update Posisi</button>
        <button class="btn btn-sm btn-orange" id="dChat">💬 Chat</button>
        <button class="btn btn-sm" id="dCopy">🔗 Salin Tautan Lacak</button>
        <button class="btn btn-sm btn-navy" id="dWa">💬 Bagikan Posisi (WA)</button>
        ${canView('invoices') ? `<button class="btn btn-sm" id="dInv">→ Invoice</button>` : ''}
        ${!isDriver() ? `<button class="btn btn-sm btn-orange" id="dCorrect">🛠 Koreksi Status</button>` : ''}
      </div>
      <div class="thumb-grid">${media.map(m => `<div class="thumb"><span class="tag">${m.momen}</span>${m.kind === 'video' ? `<video src="${m.url}" muted></video>` : `<img src="${m.url}">`}</div>`).join('') || '<div class="muted">Belum ada media.</div>'}</div>`, () => {
      $('#dPrint').onclick = () => { closeModal(); printSJ(id, false); };
      $('#dPrintO') && ($('#dPrintO').onclick = () => { closeModal(); printSJ(id, true); });
      $('#dPdfO') && ($('#dPdfO').onclick = () => { closeModal(); downloadSJ(id, true); });
      $('#dMedia').onclick = () => { closeModal(); mediaForm(id); };
      $('#dTrack').onclick = () => { closeModal(); positionForm(id); };
      $('#dChat').onclick = () => { closeModal(); chatForm(id); };
      $('#dWa').onclick = () => waSharePos(id);
      $('#dCopy').onclick = () => copyTrackLink(id);
      $('#dInv') && ($('#dInv').onclick = () => { closeModal(); invoiceForm({ customerId: s.customerId, sjIds: [s.id], date: s.date }); });
      $('#dCorrect') && ($('#dCorrect').onclick = () => { closeModal(); sjCorrectForm(s); });
    });
  }
  /* Koreksi status SJ khusus Admin (wajib alasan, tercatat di Audit). Driver tidak bisa. */
  function sjCorrectForm(s) {
    const opts = ['jalan', 'tiba', 'selesai', 'batal'].filter(k => k !== s.status).map(k => `<option value="${k}">${STATUS.sj[k][0]}</option>`).join('');
    modal('Koreksi Status Surat Jalan — ' + s.no, `
      <p class="muted">Status saat ini: <strong>${STATUS.sj[s.status][0]}</strong>. Koreksi hanya oleh Admin, wajib alasan, dan tercatat di Audit (No SJ, status lama→baru, alasan, petugas, tanggal jam).</p>
      <div class="field"><label>Status baru *</label><select id="cs_status">${opts}</select></div>
      <div class="field"><label>Alasan koreksi * (wajib — tidak bisa simpan tanpa alasan)</label><textarea id="cs_reason" rows="3" placeholder="mis. Driver salah klik, truk masih dalam perjalanan, belum dibongkar"></textarea></div>
      <div class="form-actions"><button class="btn" id="mCancel">Batal</button><button class="btn btn-orange" id="mSave">Simpan Koreksi</button></div>`, () => {
      $('#mCancel').onclick = closeModal;
      $('#mSave').onclick = () => {
        const reason = $('#cs_reason').value.trim();
        if (!reason) return toast('Alasan koreksi wajib diisi — tidak bisa disimpan tanpa alasan', true);
        correctSjStatus(s, $('#cs_status').value, reason);
        closeModal(); go(CUR); toast('Status SJ dikoreksi — tercatat di Audit');
      };
    });
  }
  function correctSjStatus(s, ns, reason) {
    if (ns === 'batal' && rentPayExists(s.id)) return toast(rentPayBlockMsg(s), true); /* v77 */
    const old = s.status;
    s.status = ns;
    if (ns === 'selesai') s.doneAt = new Date().toISOString();
    const d = find('dispatches', s.dispatchId);
    const dmap = { jalan: 'muat', tiba: 'bongkar', selesai: 'selesai', batal: 'batal' };
    if (d && dmap[ns]) d.status = dmap[ns];
    const o = find('orders', s.orderId);
    if (o) o.status = ns === 'batal' ? 'batal' : ns === 'selesai' ? 'selesai' : ns;
    syncSewaDimukaTx(s); /* v71: batal -> mutasi dimuka hilang; aktif lagi -> dipulihkan sesuai nominal & sumber */
    logStatus('koreksi-status-sj', s.no, 'Koreksi status SJ: ' + STATUS.sj[old][0] + ' → ' + STATUS.sj[ns][0] + ' oleh ' + (USER ? USER.name : 'Admin') + '. Alasan: ' + reason);
    save();
  }

  /* ---- Print: withOngkos=false → salinan driver (tanpa ongkos); true → salinan internal (dengan ongkos, tersinkron invoice) ---- */
  async function printSJ(id, withOngkos) {
    const s = find('sj', id); const c = S.company;
    const invs = sjInvoices(id);
    $('#printArea').innerHTML = `<div class="sj-doc">
      <div class="sj-head"><img class="print-logo" src="icons/logo-atn.jpg" alt=""><div><div class="co">${esc(c.name)}</div><div class="addr">${esc(c.address)}<br>Telp/HP: ${esc(c.phone)} · ${esc(c.website)} · NPWP: ${esc(c.npwp)}</div></div><div style="text-align:center">${qrSvg(sjQr(s).payload, 70)}<div style="font-size:7pt;margin-top:2px">Verifikasi: ${sjQr(s).code}</div></div></div>
      <div class="sj-title">SURAT JALAN</div>
      ${withOngkos ? '<div style="text-align:center;font-size:8pt;margin:-4px 0 8px">SALINAN INTERNAL — dengan ongkos (tersinkron Invoice)</div>' : ''}
      <div class="sj-meta"><div>No SJ: <strong>${esc(s.no)}</strong> (Otomatis)<br>Tanggal: ${fmtDate(s.date)}</div><div>No PO / Ref / SI: <strong>${esc(sjSI(s) || '-')}</strong> (Manual dari PO)<br>Pelanggan: ${esc(s.custName)}</div></div>
      <table class="sj-table"><tr><th>Asal</th><td colspan="3">${esc(s.origin)}</td></tr>
      <tr><th>Tujuan</th><td colspan="3">${esc(s.dest)}</td></tr>
      <tr><th>Uraian Muatan</th><td>${esc(s.cargo)}</td><th>Plat / Driver</th><td>${esc(s.plate)} / ${esc(s.driverName)}</td></tr>
      <tr><th>No. HP Driver</th><td colspan="3">${esc(s.driverPhone || find('users', s.driverId)?.phone || '-')}</td></tr>
      ${withOngkos ? `<tr><th>Ongkos Kirim</th><td colspan="3"><strong>${rp(s.ongkos)}</strong>${invs.length ? ' · Ditagih di invoice: ' + invs.map(i => esc(i.no)).join(', ') : ''}</td></tr>` : ''}</table>
      <div class="sj-sign"><div class="box">Pengirim<div class="line">(        )</div></div>
      <div class="box">Driver<div class="line">${esc(s.driverName)}</div></div>
      <div class="box">Penerima<div class="line">(        )</div></div></div></div>`;
    const _im = $('#printArea .print-logo'); if (_im && !_im.complete) await new Promise(r => { _im.onload = _im.onerror = r; });
    window.print();
  }

  /* ---- QR verifikasi dokumen (anti-pemalsuan) ---- */
  const docHash = (str) => { let h = 5381; for (let i = 0; i < str.length; i++) h = ((h * 33) ^ str.charCodeAt(i)) >>> 0; return h.toString(16).padStart(8, '0'); };
  function verifySalt() { if (!S.verifySalt) { S.verifySalt = Math.random().toString(36).slice(2) + Date.now().toString(36); save(); } return S.verifySalt; }
  function sjQr(s) { const code = docHash([s.no, s.date, s.dest, s.cargo, s.plate, s.driverName, verifySalt()].join('~')); return { code, payload: `ABADI-TMS|SJ|${s.no}|${s.date}|${s.dest}|${code}` }; }
  function invQr(i) { const code = docHash([i.no, i.date, i.amount, i.total || i.amount, i.customerId, verifySalt()].join('~')); return { code, payload: `ABADI-TMS|INV|${i.no}|${i.date}|${i.total || i.amount}|${code}` }; }
  function qrSvg(payload, px) { const qr = qrcode(0, 'M'); qr.addData(payload); qr.make(); const n = qr.getModuleCount(); let path = ''; for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) path += `M${c},${r}h1v1h-1z`; return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="${px}" height="${px}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`; }
  function pdfQr(doc, payload, x, y, mm) { const qr = qrcode(0, 'M'); qr.addData(payload); qr.make(); const n = qr.getModuleCount(); const cell = mm / n; doc.setFillColor(255, 255, 255); doc.rect(x - 1, y - 1, mm + 2, mm + 2, 'F'); doc.setFillColor(0, 0, 0); for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) doc.rect(x + c * cell, y + r * cell, cell + 0.05, cell + 0.05, 'F'); }

  /* ---- Download PDF langsung (jsPDF, offline) ---- */
  let _logoData = null;
  async function logoData() {
    if (_logoData) return _logoData;
    const b = await (await fetch('icons/logo-atn.jpg')).blob();
    _logoData = await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); });
    return _logoData;
  }
  async function pdfHeader(title, q) {
    const { jsPDF } = window.jspdf;
    if (window.jspdfAutoTable && window.jspdfAutoTable.applyPlugin) window.jspdfAutoTable.applyPlugin(jsPDF);
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const c = S.company; const W = 210, M = 14;
    try { doc.addImage(await logoData(), 'JPEG', M, 8, 24, 16); } catch (e) {}
    const X = M + 28;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.setTextColor(0, 66, 130);
    doc.text(c.name, X, 18);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(40);
    const addr = doc.splitTextToSize(c.address, q ? W - M - X - 32 : W - M - X);
    doc.text(addr, X, 23);
    let y = 23 + addr.length * 3.2;
    doc.text(`Telp/HP: ${c.phone} · ${c.website} · NPWP: ${c.npwp}`, X, y + 1);
    y += 3;
    /* QR kecil di kanan atas kop — tidak turun melewati garis kop */
    if (q) { pdfQr(doc, q.payload, W - M - 18, 8, 18); doc.setFont('helvetica', 'normal'); doc.setFontSize(6.5); doc.setTextColor(40); doc.text('Verifikasi: ' + q.code, W - M - 9, 28.5, { align: 'center' }); y = Math.max(y, 31); }
    doc.setDrawColor(0, 66, 130); doc.setLineWidth(0.8); doc.line(M, y, W - M, y);
    doc.setLineWidth(0.3); doc.line(M, y + 1, W - M, y + 1);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.setTextColor(0);
    doc.text(title, W / 2, y + 9, { align: 'center' });
    return { doc, y: y + 13, M, W };
  }
  function pdfSign(doc, y, M, W, labels, names) {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(0);
    const col = (W - 2 * M) / labels.length;
    labels.forEach((t, i) => { const x = M + col * i + col / 2; doc.text(t, x, y, { align: 'center' }); doc.setLineWidth(0.2); doc.line(x - 20, y + 22, x + 20, y + 22); doc.text(names[i] || '(        )', x, y + 26, { align: 'center' }); });
  }
  async function downloadSJ(id, withOngkos) {
    const s = find('sj', id);
    const { doc, y, M, W } = await pdfHeader('SURAT JALAN', sjQr(s));
    if (withOngkos) { doc.setFontSize(7.5); doc.setFont('helvetica', 'normal'); doc.setTextColor(90); doc.text('SALINAN INTERNAL — dengan ongkos (tersinkron Invoice)', W / 2, y + 1, { align: 'center' }); doc.setTextColor(0); }
    doc.setFontSize(9); doc.setFont('helvetica', 'normal');
    doc.text(`No SJ: ${s.no} (Otomatis)`, M, y + 6); doc.text(`Tanggal: ${fmtDate(s.date)}`, M, y + 11);
    doc.text(`No PO / Ref / SI: ${sjSI(s) || '-'} (Manual dari PO)`, W - M, y + 6, { align: 'right' });
    doc.text(`Pelanggan: ${s.custName || custName(s.customerId) || '-'}`, W - M, y + 11, { align: 'right' });
    const th = { fontStyle: 'bold', fillColor: [238, 242, 248] };
    const body = [
      [{ content: 'Asal', styles: th }, s.origin || '-'],
      [{ content: 'Tujuan', styles: th }, s.dest || '-'],
      [{ content: 'Uraian Muatan', styles: th }, s.cargo || '-'],
      [{ content: 'Plat / Driver', styles: th }, `${s.plate || '-'} / ${s.driverName || '-'}`],
      [{ content: 'No. HP Driver', styles: th }, s.driverPhone || find('users', s.driverId)?.phone || '-']
    ];
    if (withOngkos) { const invs = sjInvoices(id); body.push([{ content: 'Ongkos Kirim', styles: th }, rp(s.ongkos) + (invs.length ? ' · Ditagih di invoice: ' + invs.map(i => i.no).join(', ') : '')]); }
    doc.autoTable({ startY: y + 15, margin: { left: M, right: M }, theme: 'grid', styles: { fontSize: 9, cellPadding: 2.5, textColor: 0 }, body });
    pdfSign(doc, doc.lastAutoTable.finalY + 25, M, W, ['Pengirim', 'Driver', 'Penerima'], ['', s.driverName || '', '']);
    doc.save((s.no || 'surat-jalan') + (withOngkos ? '-internal' : '-driver') + '.pdf');
    toast('PDF Surat Jalan (' + (withOngkos ? 'internal + ongkos' : 'driver') + ') diunduh');
  }
  async function downloadInvoice(id) {
    const i = find('invoices', id); const cust = find('customers', i.customerId) || {};
    const sjs = (i.sjIds || []).map(x => find('sj', x)).filter(Boolean);
    const sjsTotal = sjs.reduce((a, s) => a + (Number(s.ongkos) || 0), 0);
    const { doc, y, M, W } = await pdfHeader('INVOICE / FAKTUR PENAGIHAN', invQr(i));
    doc.setFontSize(9); doc.setFont('helvetica', 'normal');
    doc.text(`No Invoice: ${i.no}`, M, y + 4); doc.text(`Tanggal: ${fmtDate(i.date)}`, M, y + 9); doc.text(`Jatuh Tempo: ${fmtDate(i.due)}${i.top ? ' (TOP ' + i.top + ' Hari)' : ''}`, M, y + 14);
    doc.setFontSize(9);
    doc.text('Kepada:', W - M, y + 4, { align: 'right' });
    doc.setFont('helvetica', 'bold'); doc.text(cust.name || '-', W - M, y + 9, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    if (cust.npwp) doc.text('NPWP: ' + cust.npwp, W - M, y + 14, { align: 'right' });
    const right = { halign: 'right' };
    doc.autoTable({ startY: y + 26, margin: { left: M, right: M }, theme: 'grid', styles: { fontSize: 9, cellPadding: 2.5, textColor: 0 },
      head: [['Uraian', 'Ref (SJ / SI)', 'Jumlah']], headStyles: { fillColor: [238, 242, 248], textColor: 0 },
      columnStyles: { 2: right },
      body: [
        ...(sjs.length ? [[`Jasa pengiriman — ${sjs.length} Surat Jalan (rincian pada lampiran)`, [...new Set(sjs.map(sjSI).filter(Boolean))].join(', ') || sjs[0].no, rp(sjsTotal)]] : [[i.desc || 'Jasa pengiriman', i.ref || '', rp(i.amount)]]),
        [{ content: 'TOTAL TAGIHAN', colSpan: 2, styles: { fontStyle: 'bold' } }, { content: rp(i.total || i.amount), styles: { fontStyle: 'bold' } }],
        [{ content: `PPh 23 ${((S.tax && S.tax.pph23Rate) || 2)}% (dipotong pemotong)`, colSpan: 2 }, '(' + rp(i.pph23Amt || 0) + ')'],
        [{ content: 'Dibayar Bersih', colSpan: 2, styles: { fontStyle: 'bold' } }, { content: rp((i.total || i.amount) - (i.pph23Amt || 0)), styles: { fontStyle: 'bold' } }]
      ] });
    let yy = doc.lastAutoTable.finalY + 6;
    if (sjs.length) {
      doc.setFontSize(10); doc.setFont('helvetica', 'bold');
      doc.text('LAMPIRAN — RINCIAN SURAT JALAN', M, yy); yy += 3;
      doc.setFont('helvetica', 'normal');
      doc.autoTable({ startY: yy, margin: { left: M, right: M }, theme: 'grid', styles: { fontSize: 8.5, cellPadding: 2, textColor: 0 },
        head: [['No SJ', 'No SI', 'Toko Tujuan', 'Tanggal Kirim', 'Ongkos']], headStyles: { fillColor: [238, 242, 248], textColor: 0 },
        columnStyles: { 4: right },
        body: [
          ...sjs.map(s => [s.no, sjSI(s) || '-', s.dest || '-', fmtDate(s.date), rp(Number(s.ongkos) || 0)]),
          [{ content: 'TOTAL', colSpan: 4, styles: { fontStyle: 'bold' } }, { content: rp(sjsTotal), styles: { fontStyle: 'bold' } }]
        ] });
      yy = doc.lastAutoTable.finalY + 6;
    }
    doc.setFontSize(8.5);
    const terb = doc.splitTextToSize('Terbilang: ' + terbilang(i.total || i.amount) + ' Rupiah. Mohon pembayaran sebelum jatuh tempo.', W - 2 * M);
    doc.text(terb, M, yy); yy += terb.length * 3.5 + 3;
    if ((i.total || i.amount) > 5000000) {
      doc.setFont('helvetica', 'bold');
      doc.text('Catatan: Total tagihan di atas Rp 5.000.000 — wajib materai.', M, yy); yy += 5;
      doc.setFont('helvetica', 'normal');
    }
    const bank = find('cashAccounts', i.bankAccId) || S.cashAccounts.find(a => a.type === 'bank' && a.rekening);
    if (bank) {
      doc.setFontSize(9.5);
      doc.text('Pembayaran melalui: ' + bank.name, M, yy);
      if (bank.rekening) { doc.setFont('helvetica', 'bold'); doc.text('No. Rekening: ' + bank.rekening, M, yy + 5); doc.setFont('helvetica', 'normal'); }
      doc.text('a.n. ' + (bank.holder || S.company.name), M, yy + 10); yy += 14;
    }
    pdfSign(doc, yy + 12, M, W, ['Hormat Kami', 'Tanda Terima'], [S.company.name, '']);
    doc.save((i.no || 'invoice') + '.pdf');
    toast('PDF Invoice diunduh');
  }

  /* ===================== MEDIA (foto/video) ===================== */
  async function mediaForm(sjId) {
    const list = await DB.listMedia(sjId);
    modal('Dokumentasi Muat & Bongkar', `
      <div class="chip-row"><button class="btn btn-sm btn-navy" id="mMuat">+ Foto/Video Muat</button><button class="btn btn-sm" id="mBongkar">+ Foto/Video Bongkar</button><button class="btn btn-sm" id="mSj">+ Foto SJ (ditandatangani)</button></div>
      <input type="file" id="mFile" accept="image/*,video/*" capture="environment" class="hidden">
      <div class="thumb-grid" id="mGrid">${list.map(m => thumb(m)).join('') || '<div class="muted">Belum ada media.</div>'}</div>`, () => {
      const trigger = (momen) => { $('#mFile').dataset.momen = momen; $('#mFile').click(); };
      $('#mMuat').onclick = () => trigger('Muat'); $('#mBongkar').onclick = () => trigger('Bongkar'); $('#mSj').onclick = () => trigger('SJ'); /* v77: sumber foto SJ untuk checklist bukti */
      $('#mFile').onchange = async (e) => {
        const f = e.target.files[0]; if (!f) return;
        const kind = f.type.startsWith('video') ? 'video' : 'photo';
        const url = URL.createObjectURL(f);
        await DB.putMedia({ id: rid('med'), sjId, momen: $('#mFile').dataset.momen, kind, url, blob: f, ts: new Date().toISOString() });
        toast('Media tersimpan'); mediaForm(sjId);
      };
      $$('#mGrid [data-mdel]').forEach(b => b.onclick = async () => { await DB.delMedia(b.dataset.mdel); mediaForm(sjId); });
    });
  }
  const thumb = (m) => `<div class="thumb"><span class="tag">${m.momen}</span>${m.kind === 'video' ? `<video src="${m.url}" controls muted></video>` : `<img src="${m.url}">`}<button class="del" data-mdel="${m.id}">✕</button></div>`;

  /* ===================== TRACKING / GPS ===================== */
  function positionForm(sjId) {
    const s = find('sj', sjId);
    modal('Update Posisi — ' + s.no, `
      <p class="muted">Posisi dikirim ke server — admin & pelanggan dapat melacak secara real-time.</p>
      <div class="field"><label>Catatan posisi</label><input id="p_note" placeholder="mis. TOL BATURAJA KM 12"></div>
      <div class="grid g2"><div class="field"><label>Latitude</label><input id="p_lat" type="number" step="0.000001"></div>
      <div class="field"><label>Longitude</label><input id="p_lng" type="number" step="0.000001"></div></div>
      <div class="form-actions"><button class="btn" id="pCancel">Batal</button><button class="btn btn-navy" id="pGps">📍 Pakai GPS</button><button class="btn btn-navy" id="pSave">Simpan</button></div>`, () => {
      $('#pCancel').onclick = closeModal;
      $('#pGps').onclick = () => {
        if (!navigator.geolocation) return toast('GPS tidak didukung', true);
        navigator.geolocation.getCurrentPosition(
          (p) => { $('#p_lat').value = p.coords.latitude.toFixed(6); $('#p_lng').value = p.coords.longitude.toFixed(6); toast('Posisi GPS diperoleh'); },
          () => toast('Gagal mengambil GPS — isi manual', true), { enableHighAccuracy: true, timeout: 8000 });
      };
      $('#pSave').onclick = () => {
        const lat = Number($('#p_lat').value), lng = Number($('#p_lng').value);
        if (!lat || !lng) return toast('Isi koordinat / pakai GPS', true);
        (S.positions[sjId] = S.positions[sjId] || []).push({ lat, lng, ts: new Date().toISOString(), note: $('#p_note').value });
        save(); closeModal(); toast('Posisi diperbarui'); if (isDriver()) go('myjobs'); else go('tracking');
      };
    });
  }

  VIEWS.tracking = () => `
    <div class="card"><div class="section-title">Lacak Pengiriman</div>
      <div class="grid g2"><div class="field"><label>Masukkan No. Surat Jalan</label><input id="t_no" placeholder="SJ-..."></div>
      <div class="field" style="display:flex;align-items:flex-end"><button class="btn btn-navy" id="t_find">Cari</button></div></div>
      <div id="t_result"></div></div>
    <div class="card" style="margin-top:14px"><div class="section-title">Peta Armada Aktif <span class="pill">🛰 Satelit · ● Live</span></div>
      <select id="t_pick" style="max-width:300px;margin-bottom:10px"><option value="">Pilih surat jalan…</option>${S.sj.filter(s => s.status !== 'selesai' && s.status !== 'batal').map(s => `<option value="${s.id}">${esc(s.no)} — ${esc(s.custName)}</option>`).join('')}</select>
      <div id="t_map" class="map-box" style="height:440px"></div>
      <div id="liveInfo" class="muted" style="margin-top:8px"></div></div>`;
  VIEWS.tracking_bind = () => {
    const shareBtn = (id, no) => `<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-navy" data-washare="${id}">💬 Bagikan Posisi ke Pelanggan (WA)</button><a class="btn" href="track.html?token=${encodeURIComponent((find('sj', id) || {}).trackToken || '')}" target="_blank" rel="noopener">📍 Buka Halaman Lacak ↗</a></div>`;
    const bindShare = () => $$('#t_result [data-washare]').forEach(b => b.onclick = () => waSharePos(b.dataset.washare));
    let searchId = null;
    const show = (id) => { searchId = id; const s = find('sj', id); const pos = S.positions[id] || [];
      $('#t_result').innerHTML = `<div style="margin-top:12px">${badge(STATUS.sj, s.status)} <strong>${esc(s.custName)}</strong> ${esc(s.origin)}→${esc(s.dest)}${pos.length ? `<br><span class="muted">Posisi terakhir: ${esc(pos.slice(-1)[0].note || '')} (${new Date(pos.slice(-1)[0].ts).toLocaleString('id-ID')}) · ${pos.length} titik</span>` : ''}</div>${timelineHtml(s)}${pos.length ? mapCanvas(pos) : '<p class="muted" style="margin-top:10px">Belum ada data posisi.</p>'}${shareBtn(id, s.no)}`; bindShare(); };
    $('#t_find').onclick = () => { const no = $('#t_no').value.trim(); const s = S.sj.find(x => x.no.toLowerCase() === no.toLowerCase()); if (!s) return toast('Surat jalan tidak ditemukan', true); show(s.id); };
    const pick = (id) => { if (!id) { liveDestroy(); $('#t_map').innerHTML = ''; $('#liveInfo').innerHTML = ''; return; } $('#t_map').innerHTML = '<div id="liveMapEl" class="map-leaflet" style="height:100%"></div>'; liveInit($('#liveMapEl'), id); };
    $('#t_pick').onchange = () => pick($('#t_pick').value);
    /* Peta otomatis: langsung tampilkan armada aktif pertama tanpa perlu memilih */
    const firstActive = S.sj.find(s => s.status !== 'selesai' && s.status !== 'batal');
    if (firstActive) { $('#t_pick').value = firstActive.id; pick(firstActive.id); }
    TRACK_REFRESH = () => { liveUpdate(false); if (searchId && $('#t_result')) show(searchId); };
  };
  const ONLINE = typeof DB.init === 'function';
  function mapCanvas(points) {
    if (!points.length) return '<div class="map-box"><div class="map-fallback">Belum ada titik posisi.</div></div>';
    const id = rid('c');
    const useLeaflet = !!window.L && navigator.onLine;
    setTimeout(() => { const el = $('#' + id); if (!el) return; useLeaflet ? drawLeaflet(el, points) : drawMap(el, points); }, 0);
    return `<div class="map-box">${useLeaflet ? `<div id="${id}" class="map-leaflet"></div>` : `<canvas id="${id}" class="map-canvas"></canvas>`}<div class="track-info"><strong>${points.length} titik</strong> · Terakhir: ${new Date(points.slice(-1)[0].ts).toLocaleString('id-ID')}${useLeaflet ? ' · peta OpenStreetMap' : ' · mode offline (peta skema)'}</div></div>`;
  }
  /* Layer peta: default SATELIT (Esri) + pilihan peta jalan (OSM) */
  function baseLayers(map) {
    const street = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' });
    const sat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Tiles &copy; Esri — Maxar, Earthstar Geographics' });
    sat.addTo(map);
    L.control.layers({ '🛰 Satelit': sat, '🗺 Peta Jalan': street }, null, { position: 'topright', collapsed: false }).addTo(map);
  }
  /* Peta jelas Leaflet (online); fallback canvas saat offline */
  function drawLeaflet(el, pts) {
    const map = L.map(el, { scrollWheelZoom: false });
    baseLayers(map);
    const ll = pts.map(p => [p.lat, p.lng]);
    if (ll.length > 1) L.polyline(ll, { color: '#F37226', weight: 4 }).addTo(map);
    pts.forEach((p, i) => L.circleMarker([p.lat, p.lng], { radius: i === pts.length - 1 ? 8 : 4, color: '#004282', fillColor: i === pts.length - 1 ? '#004282' : '#fff', fillOpacity: 1, weight: 2 }).addTo(map));
    const last = pts[pts.length - 1];
    L.marker([last.lat, last.lng], { icon: L.divIcon({ className: '', html: '<div class="map-pin">🚚</div>', iconSize: [30, 30], iconAnchor: [15, 15] }) }).addTo(map)
      .bindPopup(`<strong>Posisi terakhir</strong><br>${new Date(last.ts).toLocaleString('id-ID')}<br>${esc(last.note || '')}`);
    if (ll.length > 1) map.fitBounds(L.latLngBounds(ll).pad(0.25)); else map.setView(ll[0], 15);
    setTimeout(() => map.invalidateSize(), 100);
    return map;
  }

  /* ---- Peta LIVE armada (ala Gojek, v62): truk halus + berputar, jejak mengikuti jalan (OSRM),
     sisa jarak/ETA, kecepatan, umur posisi, peringatan basi > 2 menit ---- */
  let LIVE = null, liveTimer = null, TRACK_REFRESH = null;
  function bearingDeg(a, b) { const y = Math.sin((b[1] - a[1]) * Math.PI / 180) * Math.cos(b[0] * Math.PI / 180); const x = Math.cos(a[0] * Math.PI / 180) * Math.sin(b[0] * Math.PI / 180) - Math.sin(a[0] * Math.PI / 180) * Math.cos(b[0] * Math.PI / 180) * Math.cos((b[1] - a[1]) * Math.PI / 180); return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360; }
  function truckIcon(heading, stale) { return L.divIcon({ className: '', html: window.LT ? LT.truckHtml(heading, stale) : '<div class="map-pin live-truck">🚚</div>', iconSize: [38, 38], iconAnchor: [19, 19] }); }
  function liveInit(el, sjId) {
    liveDestroy();
    if (!window.L || !navigator.onLine) { el.innerHTML = '<div class="map-fallback">Peta live membutuhkan internet.</div>'; return; }
    const map = L.map(el, { scrollWheelZoom: false, zoomControl: true });
    baseLayers(map);
    const trail = L.polyline([], { color: '#F37226', weight: 5 }).addTo(map);          /* jejak dilewati */
    const routeLine = L.polyline([], { color: '#004282', weight: 4, dashArray: '8 8', opacity: .7 }).addTo(map); /* sisa rute */
    const truck = L.marker([-8.65, 116.32], { icon: truckIcon(0, false), zIndexOffset: 1000 }).addTo(map);
    map.setView([-8.65, 116.32], 9);
    const s = find('sj', sjId);
    LIVE = { map, trail, routeLine, truck, sjId, last: null, raf: null, dest: null, route: null, lastRouteFetch: 0, heading: 0, follow: true, followBtn: null };
    /* Tahap 3 #15: peta mengikuti truk, berhenti saat digeser manual; tombol "Ikuti Truk" untuk kembali */
    const fb = document.createElement('button');
    fb.type = 'button'; fb.className = 'btn-follow'; fb.textContent = '🎯 Ikuti Truk'; fb.style.display = 'none';
    el.parentNode.style.position = 'relative'; el.parentNode.appendChild(fb);
    fb.onclick = () => { if (!LIVE) return; LIVE.follow = true; fb.style.display = 'none'; if (LIVE.last) LIVE.map.panTo(LIVE.last, { animate: true }); };
    LIVE.followBtn = fb;
    map.on('dragstart', () => { if (LIVE) { LIVE.follow = false; if (LIVE.followBtn) LIVE.followBtn.style.display = 'block'; } });
    if (window.LT && s && s.dest) LT.geocode(s.dest, (c) => { if (LIVE && LIVE.sjId === sjId) { LIVE.dest = c; liveRoute(); } });
    setTimeout(() => map.invalidateSize(), 100);
    liveUpdate(true);
    liveTimer = setInterval(() => liveUpdate(false), 5000);
  }
  function liveRoute() {
    if (!LIVE || !LIVE.dest || !window.LT) return;
    const pts = S.positions[LIVE.sjId] || []; const last = pts[pts.length - 1]; if (!last) return;
    LT.route({ lat: last.lat, lng: last.lng }, LIVE.dest, (r) => { if (!LIVE) return; LIVE.route = r; LIVE.routeLine.setLatLngs(r ? r.latlngs : []); liveInfo(); });
  }
  function liveUpdate(fit) {
    if (!LIVE || !LIVE.map) return;
    const pts = S.positions[LIVE.sjId] || [];
    if (!pts.length) { const info = $('#liveInfo'); if (info) info.innerHTML = 'Menunggu posisi GPS driver…'; return; }
    const last = pts[pts.length - 1];
    const stale = (Date.now() - new Date(last.ts).getTime()) > 120000;
    if (window.LT) LT.matchTrail(pts, (ll) => { if (LIVE) LIVE.trail.setLatLngs(ll); });
    else LIVE.trail.setLatLngs(pts.map(p => [p.lat, p.lng]));
    const target = [last.lat, last.lng];
    const from = LIVE.last || target;
    if (typeof last.heading === 'number' && isFinite(last.heading)) LIVE.heading = last.heading;
    else if (from[0] !== target[0] || from[1] !== target[1]) LIVE.heading = bearingDeg(from, target);
    if (LIVE.raf) cancelAnimationFrame(LIVE.raf);
    const start = performance.now(), dur = 1500;
    const step = (now) => { if (!LIVE) return; const t = Math.min(1, (now - start) / dur); const e = t < .5 ? 2 * t * t : -1 + (4 - 2 * t) * t; LIVE.truck.setLatLng([from[0] + (target[0] - from[0]) * e, from[1] + (target[1] - from[1]) * e]); if (t < 1) LIVE.raf = requestAnimationFrame(step); };
    LIVE.raf = requestAnimationFrame(step);
    LIVE.truck.setIcon(truckIcon(LIVE.heading, stale));
    LIVE.truck.bindPopup(`<strong>Posisi terakhir</strong><br>${new Date(last.ts).toLocaleString('id-ID')}<br>${esc(last.note || '')}`);
    LIVE.last = target;
    if (fit) { if (pts.length > 1) LIVE.map.fitBounds(L.latLngBounds(pts.map(p => [p.lat, p.lng])).pad(0.3)); else LIVE.map.setView(target, 15); }
    else if (LIVE.follow && !LIVE.map.getBounds().pad(-0.25).contains(target)) LIVE.map.panTo(target, { animate: true, duration: 1 });
    if (Date.now() - LIVE.lastRouteFetch > 30000) { LIVE.lastRouteFetch = Date.now(); liveRoute(); }
    liveInfo();
  }
  function liveInfo() {
    const info = $('#liveInfo'); if (!info || !LIVE) return;
    const pts = S.positions[LIVE.sjId] || []; const last = pts[pts.length - 1];
    if (!last) { info.innerHTML = 'Menunggu posisi GPS driver…'; return; }
    const stale = (Date.now() - new Date(last.ts).getTime()) > 120000;
    const speed = (typeof last.speed === 'number' && last.speed >= 0) ? (last.speed * 3.6).toFixed(0) + ' km/j' : '—';
    let html = '';
    if (stale) html += `<div class="lt-stale">⚠ GPS driver tidak update sejak ${window.LT ? LT.fmtClock(last.ts) : new Date(last.ts).toLocaleTimeString('id-ID')} — bukan live</div>`;
    html += '<div class="lt-stats"><span>🚚 ' + speed + '</span><span>📍 ' + (window.LT ? LT.fmtAge(last.ts) : new Date(last.ts).toLocaleTimeString('id-ID')) + '</span>';
    if (LIVE.route) html += '<span>📏 sisa ' + LT.fmtDist(LIVE.route.distance) + '</span><span>⏱ ETA ' + LT.fmtETA(LIVE.route.duration) + '</span>';
    html += '<span>' + (stale ? '<span style="color:#9CA3AF;font-weight:700">● TERPUTUS</span>' : '<span style="color:var(--ok);font-weight:700">● LIVE</span>') + '</span></div>';
    info.innerHTML = html;
  }
  function liveDestroy() { if (liveTimer) { clearInterval(liveTimer); liveTimer = null; } if (LIVE && LIVE.raf) cancelAnimationFrame(LIVE.raf); if (LIVE && LIVE.followBtn) LIVE.followBtn.remove(); if (LIVE && LIVE.map) LIVE.map.remove(); LIVE = null; }

  /* ===================== NOTIFIKASI SUARA DRIVER ===================== */
  let AC = null;
  function beep() {
    try {
      AC = AC || new (window.AudioContext || window.webkitAudioContext)();
      if (AC.state === 'suspended') AC.resume();
      const t0 = AC.currentTime;
      [0, 0.22, 0.44].forEach((t, i) => {
        const o = AC.createOscillator(), g = AC.createGain();
        o.connect(g); g.connect(AC.destination);
        o.type = 'sine'; o.frequency.value = i === 1 ? 988 : 784;
        g.gain.setValueAtTime(0.0001, t0 + t);
        g.gain.exponentialRampToValueAtTime(0.5, t0 + t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + t + 0.2);
        o.start(t0 + t); o.stop(t0 + t + 0.22);
      });
    } catch (e) {}
  }
  document.addEventListener('click', () => { if (AC && AC.state === 'suspended') AC.resume(); }, { passive: true });
  const knownDispatch = new Set();
  function checkDriverNotify() {
    if (!isDriver()) return;
    const mine = S.dispatches.filter(d => d.driverId === USER.id && d.status === 'pending');
    const fresh = mine.filter(d => !knownDispatch.has(d.id));
    mine.forEach(d => knownDispatch.add(d.id));
    if (fresh.length) {
      beep(); if (navigator.vibrate) navigator.vibrate([300, 120, 300]);
      toast('🔔 Penugasan baru: ' + fresh.map(d => d.no).join(', ') + ' — buka Tugas Saya untuk konfirmasi');
    }
  }

  /* ===================== CHAT PELANGGAN-DRIVER-KANTOR (Tahap 3) ===================== */
  let chatTimer = null, chatSjId = null, chatMeta = null, chatMsgs = [], chatLastTotal = -1;
  function clearChatTimer() { if (chatTimer) { clearInterval(chatTimer); chatTimer = null; } }
  const DRIVER_QUICK = ['Siap, dalam perjalanan', 'Sudah dekat', 'Sudah sampai lokasi', 'Mohon ditunggu'];
  const OFFICE_QUICK = ['Baik, kami bantu pantau', 'Mohon ditunggu', 'Sudah kami proses'];
  const chatRole = () => isDriver() ? 'driver' : 'kantor';
  async function chatForm(sjId) {
    clearChatTimer(); chatSjId = sjId; chatMsgs = []; chatMeta = null;
    const s = find('sj', sjId); if (!s) return toast('Surat jalan tidak ditemukan', true);
    const quick = isDriver() ? DRIVER_QUICK : OFFICE_QUICK;
    const warn = isDriver() ? '<div class="chat-warn">⚠ Jangan mengetik saat berkendara.</div>' : '';
    modal('Chat — ' + s.no, `
      <div class="chat-wrap">
        <div class="chat-subhead"><strong id="chatCounterpart">…</strong> <span class="muted" id="chatStatus"></span></div>
        ${warn}
        <div class="chat-body" id="chatBody"><div class="chat-empty">Memuat pesan…</div></div>
        <div id="chatNote"></div>
        <div class="chat-quick" id="chatQuick">${quick.map(q => `<button type="button" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>
        <div class="chat-input"><input id="chatText" placeholder="Tulis pesan…" maxlength="1000" autocomplete="off"><button class="btn btn-orange btn-sm" id="chatSend" type="button">Kirim</button></div>
      </div>`, () => {
      $$('#modalBody [data-q]').forEach(b => b.onclick = () => chatSend(b.dataset.q));
      $('#chatSend').onclick = () => chatSend($('#chatText').value);
      $('#chatText').addEventListener('keydown', e => { if (e.key === 'Enter') chatSend($('#chatText').value); });
      chatRefresh(true);
      chatTimer = setInterval(() => chatRefresh(false), 3000);
    });
  }
  async function chatRefresh(markRead) {
    if (!chatSjId || !$('#chatBody')) return;
    try {
      const d = await DB.chatMessages(chatSjId);
      chatMeta = d;
      $('#chatCounterpart') && ($('#chatCounterpart').textContent = d.counterpart || 'Pelanggan');
      $('#chatStatus') && ($('#chatStatus').textContent = '· ' + ((STATUS.sj[d.status] || [d.status])[0]));
      const changed = JSON.stringify(d.messages) !== JSON.stringify(chatMsgs);
      chatMsgs = d.messages || [];
      renderChatBody();
      const locked = d.locked || !d.chatEnabled;
      $('#chatNote') && ($('#chatNote').innerHTML = locked ? `<div class="chat-note">${!d.chatEnabled ? 'Chat sedang dinonaktifkan oleh kantor.' : 'Pengiriman sudah selesai/dibatalkan — chat terkunci. Riwayat tetap bisa dibaca.'}</div>` : '');
      if ($('#chatText')) { $('#chatText').disabled = locked; $('#chatSend').disabled = locked; $('#chatQuick').style.display = locked ? 'none' : 'flex'; $('#chatText').placeholder = locked ? 'Chat terkunci' : 'Tulis pesan…'; }
      if (markRead || changed) { try { await DB.chatRead(chatSjId); } catch {} refreshChatBadges(false); }
    } catch (e) {}
  }
  function renderChatBody() {
    const body = $('#chatBody'); if (!body) return;
    const me = chatRole();
    if (!chatMsgs.length) { body.innerHTML = '<div class="chat-empty">Belum ada pesan. Mulai percakapan dengan pesan cepat di bawah.</div>'; return; }
    body.innerHTML = chatMsgs.map(m => {
      const mine = m.from === me;
      const sender = mine ? '' : `<div class="chat-sender">${esc(m.from === 'kantor' ? 'Kantor' : (m.name || ''))}</div>`;
      return `<div class="chat-msg ${mine ? 'chat-mine' : 'chat-theirs'}">${sender}${esc(m.text)}<div class="chat-meta">${new Date(m.ts).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</div></div>`;
    }).join('');
    body.scrollTop = body.scrollHeight;
  }
  async function chatSend(text) {
    text = String(text || '').trim(); if (!text || !chatSjId) return;
    if (chatMeta && (chatMeta.locked || !chatMeta.chatEnabled)) return;
    $('#chatText') && ($('#chatText').value = '');
    try { await DB.chatSend(chatSjId, text); await chatRefresh(false); }
    catch (e) { toast(e.message || 'Gagal mengirim', true); }
  }
  /* Badge belum dibaca + notifikasi bunyi/getar saat ada pesan masuk baru. */
  async function refreshChatBadges(notify) {
    if (!USER) return;
    try {
      const d = await DB.chatUnread();
      const counts = d.counts || {};
      $$('[data-chatbadge]').forEach(el => { const n = counts[el.dataset.chatbadge] || 0; el.textContent = n ? n : ''; el.style.display = n ? 'inline-flex' : 'none'; });
      const total = d.total || 0;
      if (notify && chatLastTotal >= 0 && total > chatLastTotal) { beep(); if (navigator.vibrate) navigator.vibrate([200, 100, 200]); toast('💬 Pesan chat baru masuk'); }
      chatLastTotal = total;
    } catch (e) {}
  }

  /* ===================== GPS OTOMATIS DRIVER (v62: ala ojek online) ===================== */
  let gpsWatch = null, gpsSjId = null, gpsErrShown = false, gpsPoorShown = false, gpsLastSend = 0, wakeLock = null, gpsWarnMsg = '';
  function distM(a, b) { const R = 6371000, dLa = (b.lat - a.lat) * Math.PI / 180, dLo = (b.lng - a.lng) * Math.PI / 180; const x = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); }
  async function requestWakeLock() { try { if ('wakeLock' in navigator) { wakeLock = await navigator.wakeLock.request('screen'); } } catch (e) {} }
  function releaseWakeLock() { if (wakeLock) { try { wakeLock.release(); } catch (e) {} wakeLock = null; } }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && gpsWatch !== null) requestWakeLock(); });
  /* Peringatan GPS menetap di layar driver (bukan toast sesaat) */
  function setGpsWarn(msg) { gpsWarnMsg = msg; const el = $('#gpsWarn'); if (el && $('#modal').classList.contains('hidden')) { el.textContent = msg; el.classList.remove('hidden'); } }
  function clearGpsWarn() { gpsWarnMsg = ''; const el = $('#gpsWarn'); if (el) el.classList.add('hidden'); }
  function startAutoGPS() {
    if (!isDriver() || !navigator.geolocation) return;
    const active = S.sj.find(s => s.driverId === USER.id && s.status === 'jalan');
    if (!active) { stopAutoGPS(); return; }
    const ld = active.dispatchId ? find('dispatches', active.dispatchId) : null;
    if (ld && !lockOk(ld)) { stopAutoGPS(); return; }
    if (gpsWatch !== null && gpsSjId === active.id) return;
    stopAutoGPS();
    gpsSjId = active.id; gpsLastSend = 0; gpsPoorShown = false;
    requestWakeLock();
    gpsWatch = navigator.geolocation.watchPosition((p) => {
      const acc = p.coords.accuracy;
      /* Tahap 2: buang titik akurasi > 50 m + peringatan menetap di layar driver */
      if (acc > 50) { gpsPoorShown = true; setGpsWarn('⚠ Akurasi GPS buruk (>50 m) — titik diabaikan sampai sinyal membaik. Dekati area terbuka.'); return; }
      if (gpsPoorShown) { gpsPoorShown = false; }
      clearGpsWarn();
      const lat = +p.coords.latitude.toFixed(6), lng = +p.coords.longitude.toFixed(6);
      const arr = S.positions[active.id] = S.positions[active.id] || [];
      const last = arr[arr.length - 1];
      const now = Date.now();
      /* Tahap 2: buang loncatan tak masuk akal — kecepatan tersirat > 140 km/jam */
      if (last) { const d = distM(last, { lat, lng }); const dt = (now - new Date(last.ts).getTime()) / 1000; if (dt > 0 && d / dt > 140 / 3.6) return; }
      /* B1: kirim tiap bergerak >= 10 m ATAU tiap 5 detik, mana lebih dulu */
      const moved = !last || distM(last, { lat, lng }) >= 10;
      const elapsed = (now - gpsLastSend) >= 5000;
      if (moved || elapsed) {
        arr.push({ lat, lng, ts: new Date().toISOString(), speed: p.coords.speed, heading: p.coords.heading, accuracy: acc, note: 'GPS otomatis' });
        if (arr.length > 500) arr.splice(0, arr.length - 500);
        gpsLastSend = now; save();
      }
    }, (err) => {
      gpsErrShown = true;
      if (err && err.code === 1) setGpsWarn('⚠ Izin lokasi dimatikan — aktifkan lokasi/GPS di browser agar posisi terkirim otomatis.');
      else setGpsWarn('⚠ GPS otomatis gagal — pakai Update Posisi manual.');
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  }
  function stopAutoGPS() { if (gpsWatch !== null) { navigator.geolocation.clearWatch(gpsWatch); gpsWatch = null; gpsSjId = null; } releaseWakeLock(); clearGpsWarn(); }

  /* ===================== BAGIKAN POSISI KE PELANGGAN (WA) ===================== */
  function waSharePos(sjId) {
    const s = find('sj', sjId); if (!s) return;
    const pos = S.positions[sjId] || []; const last = pos[pos.length - 1];
    const mapsUrl = last ? `https://maps.google.com/?q=${last.lat},${last.lng}` : '';
    const base = location.href.split('/').slice(0, -1).join('/');
    const trackUrl = ONLINE ? base + '/track.html?token=' + encodeURIComponent(s.trackToken || '') : '';
    const stLabel = (STATUS.sj[s.status] || [s.status])[0];
    let msg = `*PT ABADI TRANSPORT NUSINDO*\nPengiriman *${s.no}*\nRute: ${s.origin} → ${s.dest}\nStatus: ${stLabel}\nArmada: ${s.plate || '-'} · Driver: ${s.driverName || '-'}`;
    if (last) msg += `\n\n📍 Posisi terakhir armada (${new Date(last.ts).toLocaleString('id-ID')}):\n${mapsUrl}`;
    if (trackUrl) msg += `\n\n🔎 Lacak posisi live:\n${trackUrl}`;
    if (!last && !trackUrl) msg += `\n\n(Posisi belum tersedia — driver akan memperbarui saat perjalanan.)`;
    /* v66: tujuan utama HP Penerima (toko tujuan), BUKAN nomor kantor pengirim. Kosong/invalid -> pilih kontak manual + peringatan. */
    const ph = waNumber(s.recipientPhone);
    if (!ph) toast('Nomor penerima tidak valid, pilih kontak manual', true);
    window.open('https://wa.me/' + ph + '?text=' + encodeURIComponent(msg), '_blank');
  }
  /* v65: bersihkan & validasi nomor WA Indonesia. Hasil 10-15 digit diawali 628, atau '' (tidak valid).
     08xxx -> 628xxx, +62/62 tetap, buang duplikasi kode negara (0062/6262/620). */
  function waNumber(raw) {
    let d = String(raw || '').replace(/\D/g, '');
    d = d.replace(/^00/, '');
    if (d.startsWith('620')) d = '62' + d.slice(3);
    if (d.startsWith('6262')) d = d.slice(2);
    if (d.startsWith('0')) d = '62' + d.slice(1);
    else if (d.startsWith('8')) d = '62' + d;
    return /^628\d{7,12}$/.test(d) ? d : '';
  }
  /* v66: validasi HP Penerima (WA) — nomor HP Indonesia 08 / +628, 10-14 digit. Telepon kantor (021 dll) ditolak. */
  function recipientPhoneValid(raw) {
    const d = String(raw || '').replace(/\D/g, '');
    if (!/^(08|628)/.test(d)) return false;
    return d.length >= 10 && d.length <= 14;
  }
  const RECIPIENT_PHONE_MSG = 'Nomor HP Penerima tidak valid — gunakan nomor HP Indonesia (08xx / +628xx, 10–14 digit), bukan telepon kantor (021 dll).';
  const recipientPhoneOf = (s) => String(s && s.recipientPhone || '').trim();
  /* v65: salin tautan lacak lengkap ke clipboard (fallback bila clipboard API tidak tersedia). */
  function copyTrackLink(sjId) {
    const s = find('sj', sjId); if (!s) return;
    const base = location.href.split('/').slice(0, -1).join('/');
    const url = base + '/track.html?token=' + encodeURIComponent(s.trackToken || '');
    const done = () => toast('Tautan lacak tersalin');
    const fallback = () => { const ta = document.createElement('textarea'); ta.value = url; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); done(); } catch { toast('Gagal menyalin — salin manual: ' + url, true); } document.body.removeChild(ta); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done).catch(fallback);
    else fallback();
  }
  function drawMap(cv, pts) {
    const dpr = devicePixelRatio || 1; const w = cv.clientWidth, h = cv.clientHeight; cv.width = w * dpr; cv.height = h * dpr; const x = cv.getContext('2d'); x.scale(dpr, dpr);
    const lats = pts.map(p => p.lat), lngs = pts.map(p => p.lng);
    const minLa = Math.min(...lats), maxLa = Math.max(...lats), minLo = Math.min(...lngs), maxLo = Math.max(...lngs);
    const pad = 40, sx = (v) => pad + (v - minLo) / ((maxLo - minLo) || 1) * (w - 2 * pad);
    const sy = (v) => h - pad - (v - minLa) / ((maxLa - minLa) || 1) * (h - 2 * pad);
    x.strokeStyle = '#F37226'; x.lineWidth = 3; x.beginPath();
    pts.forEach((p, i) => { const X = sx(p.lng), Y = sy(p.lat); i ? x.lineTo(X, Y) : x.moveTo(X, Y); }); x.stroke();
    pts.forEach((p, i) => { const X = sx(p.lng), Y = sy(p.lat); x.beginPath(); x.arc(X, Y, i === pts.length - 1 ? 8 : 5, 0, 7); x.fillStyle = i === pts.length - 1 ? '#004282' : '#fff'; x.fill(); x.strokeStyle = '#004282'; x.stroke(); });
  }

  /* ===================== ONGKOS & RUTE (1 RUTE = 1 BARIS = 4 HARGA) ===================== */
  /* ---- Ongkos & Rute ringkas (v56): 1 baris ≤32px, cari + filter zona + sortir A-Z, data harga beku ---- */
  const RT = { q: '', zona: '', sort: 'az' };
  const shortOrigin = (o) => String(o || DEFAULT_ORIGIN).replace(/^TRMS\s*-\s*/i, '').split(',')[0].replace(/\s*-\s*/g, ' ').trim() || 'Lombok';
  const zonaLabel = (z) => { const s = String(z || ''); if (/dalam lombok/i.test(s)) return 'Dalam Lombok'; if (/bali/i.test(s)) return 'Bali'; if (/jawa/i.test(s)) return 'Jawa'; if (/sumbawa/i.test(s)) return 'Sumbawa'; return s.replace(/^Zona\s*\d+\s*-\s*/i, '').replace(/^Lombok\s*->\s*/i, '') || '-'; };
  VIEWS.routes = () => {
    const all = routeList();
    const custIds = [...new Set(all.map(r => r.customerId || ''))];
    const uniform = custIds.length <= 1;
    const custOnce = uniform && custIds[0] ? custName(custIds[0]) : '';
    const zonas = [...new Set(all.map(r => zonaLabel(r.zona)))];
    let list = all.slice();
    if (RT.zona) list = list.filter(r => zonaLabel(r.zona) === RT.zona);
    if (RT.q) { const q = norm(RT.q); list = list.filter(r => norm(r.name).includes(q) || norm(r.dest).includes(q)); }
    list.sort((a, b) => RT.sort === 'az' ? String(a.name).localeCompare(String(b.name)) : String(b.name).localeCompare(String(a.name)));
    const zonaChips = `<div class="chip-row" style="margin:0"><button class="chip ${!RT.zona ? 'active' : ''}" data-rzona="">Semua Zona</button>${zonas.map(z => `<button class="chip ${RT.zona === z ? 'active' : ''}" data-rzona="${esc(z)}">${esc(z)}</button>`).join('')}</div>`;
    return `
    <div class="toolbar rt-toolbar"><div class="pill">${all.length} Rute</div>${uniform && custOnce ? `<div class="pill">Customer: <strong>${esc(custOnce)}</strong></div>` : ''}<input id="rtSearch" class="search" placeholder="🔎 Cari toko / tujuan…" value="${esc(RT.q)}"><button class="btn btn-sm" id="rtSort" title="Urutkan nama">${RT.sort === 'az' ? 'A → Z' : 'Z → A'}</button><div class="spacer"></div>${canEditRoutes() ? '<button class="btn btn-orange btn-sm" id="addRoute">+ Tambah Rute</button>' : '<span class="pill muted">Mode lihat · tarif dikunci Owner</span>'}</div>
    <div class="toolbar rt-toolbar2">${zonaChips}</div>
    <div class="tbl-wrap gf-wrap gf-scroll-all gf-wrap-mobile"><table class="gf-table tbl-rute tbl-mobile"><thead><tr><th>Tujuan</th><th>Asal</th><th>Zona</th><th class="r">CDD 8T</th><th class="r">CDDL 10T</th><th class="r">FUSO 18T</th><th class="r">TRONTON 23T</th><th>Aksi</th></tr></thead>
    <tbody>${list.map(r => `<tr>
      <td class="rt-dest" title="${esc(r.dest || r.name)}">${esc(r.name)}${!uniform && r.customerId ? `<span class="sub-info">${esc(custName(r.customerId))}</span>` : ''}</td>
      <td class="rt-asal">${esc(shortOrigin(r.origin))}</td>
      <td><span class="zona-tag">${esc(zonaLabel(r.zona))}</span></td>
      <td class="money r">${num(r.prices.CDD)}</td><td class="money r">${num(r.prices.CDDL)}</td><td class="money r">${num(r.prices.FUSO)}</td><td class="money r">${num(r.prices.TRONTON)}</td>
      <td class="rt-act">${canEditRoutes() ? `<button class="icon-btn" data-redit="${esc(r.name)}" title="Edit">✏️</button>` : ''}${canDelete() ? `<button class="icon-btn icon-del" data-rdel="${esc(r.name)}" title="Hapus">🗑</button>` : ''}${!canEditRoutes() && !canDelete() ? '<span class="muted" title="Hanya lihat">👁</span>' : ''}</td></tr>`).join('') || '<tr><td colspan="8"><div class="empty">Tidak ada rute cocok</div></td></tr>'}</tbody></table></div>
    <p class="muted" style="margin-top:6px">Menampilkan ${list.length} dari ${all.length} rute · 1 rute = 4 harga armada. Ubah harga di sini tidak mengubah pesanan lama.</p>`;
  };
  VIEWS.routes_bind = () => {
    const ar = $('#addRoute'); if (ar) ar.onclick = () => routeForm();
    const s = $('#rtSearch'); if (s) s.oninput = () => { RT.q = s.value; const pos = s.selectionStart; go('routes'); const n = $('#rtSearch'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) {} } };
    $('#rtSort').onclick = () => { RT.sort = RT.sort === 'az' ? 'za' : 'az'; go('routes'); };
    $$('#view [data-rzona]').forEach(b => b.onclick = () => { RT.zona = b.dataset.rzona; go('routes'); });
    $$('#view [data-redit]').forEach(b => b.onclick = () => routeForm(routeList().find(r => r.name === b.dataset.redit)));
    $$('#view [data-rdel]').forEach(b => b.onclick = () => {
      const name = b.dataset.rdel; const row = routeList().find(r => r.name === name); if (!row) return;
      if (!confirm('Hapus rute "' + name + '" dari Master Ongkos & Rute? Pesanan/SJ/Invoice lama tidak berubah.')) return;
      if (row.overrideId) S.routes = S.routes.filter(r => r.id !== row.overrideId);
      if (row.fromPenawaran || row.oldIds) S.routes.push({ id: rid('rt'), name, deleted: true });
      save(); go('routes'); toast('Rute dihapus dari tampilan master — data transaksi lama tetap aman');
    });
  };
  /* Form Rute — urutan wajib: Nama → Asal → Tujuan → Zona → Kendaraan → 4 Ongkos → Pelanggan. Simpan 1x = 1 rute. */
  function routeForm(row = null, cb) {
    row = row || {};
    const p = row.prices || {};
    const sw = row.sewa || {};
    const custOpts = S.customers.map(c => `<option value="${c.id}" ${c.id === row.customerId ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
    modal(!row.name ? 'Tambah Rute / Ongkir Baru' : 'Edit Rute / Ongkir — ' + row.name, `
    <div class="field"><label>[1] Nama Rute * (wajib)</label><input id="r_name" value="${esc(row.name || '')}" placeholder="mis. DEPO MENGWI / TOKO KARYA ANUGERAH LOMBOK"></div>
    <div class="form-sec"><div class="form-sec-title">[2] Asal Muat (opsional — kosong = default Pabrik Terara)</div>
      ${wpHtml('ra', 'Cari desa / toko asal…')}
      <div class="field"><label>Teks Asal Lengkap</label><input id="r_origin" value="${esc(row.origin || DEFAULT_ORIGIN)}"></div></div>
    <div class="form-sec"><div class="form-sec-title">[3] Tujuan Pengiriman (opsional — kosong = pakai Nama Rute)</div>
      ${wpHtml('rt', 'Cari desa / tujuan… mis. MENGWI')}
      <div class="field"><label>Teks Tujuan Lengkap</label><input id="r_dest" value="${esc(row.dest || '')}" placeholder="mis. DEPO MENGWI, Mengwi, Badung, Bali"></div></div>
    <div class="field"><label>[4] Zona (otomatis dari Provinsi Asal &amp; Tujuan)</label><input id="r_zona" value="${esc(row.zona || '')}" readonly style="background:#f4f7fb"></div>
    <div class="field"><label>[5] Jenis Kendaraan (4 jenis tetap)</label>
      <div class="muted" style="line-height:1.8">🚚 CDD — max 8 Ton &nbsp;·&nbsp; 🚚 CDDL — max 10 Ton &nbsp;·&nbsp; 🚚 FUSO — max 18 Ton &nbsp;·&nbsp; 🚚 TRONTON — max 23 Ton</div></div>
    <div class="field"><label>[6] Ongkos per Kendaraan * (wajib isi 4 kolom — 1x simpan jadi 1 rute)</label>
      <div class="grid g2">
        <div class="field"><label>Ongkos CDD 8 Ton (Rp) *</label><input id="r_pCDD" type="number" value="${p.CDD || ''}" placeholder="mis. 4000000"></div>
        <div class="field"><label>Ongkos CDDL 10 Ton (Rp) *</label><input id="r_pCDDL" type="number" value="${p.CDDL || ''}" placeholder="mis. 5000000"></div>
        <div class="field"><label>Ongkos FUSO 18 Ton (Rp) *</label><input id="r_pFUSO" type="number" value="${p.FUSO || ''}" placeholder="mis. 9000000"></div>
        <div class="field"><label>Ongkos TRONTON 23 Ton (Rp) *</label><input id="r_pTRONTON" type="number" value="${p.TRONTON || ''}" placeholder="mis. 11500000"></div>
      </div>
      <div class="field"><label>Harga per Ton (Rp, opsional — otomatis = Ongkos CDD ÷ 8)</label><input id="r_perton" type="number" value="${row.rateTon || ''}" placeholder="otomatis"></div></div>
    <div class="form-sec"><div class="form-sec-title">[6b] Tarif Sewa Truk per Kendaraan (opsional — boleh kosong/0 dulu, diisi admin)</div>
      <div class="grid g2">
        <div class="field"><label>Sewa CDD 8 Ton (Rp)</label><input id="r_sCDD" type="number" value="${sw.CDD || ''}" placeholder="0"></div>
        <div class="field"><label>Sewa CDDL 10 Ton (Rp)</label><input id="r_sCDDL" type="number" value="${sw.CDDL || ''}" placeholder="0"></div>
        <div class="field"><label>Sewa FUSO 18 Ton (Rp)</label><input id="r_sFUSO" type="number" value="${sw.FUSO || ''}" placeholder="0"></div>
        <div class="field"><label>Sewa TRONTON 23 Ton (Rp)</label><input id="r_sTRONTON" type="number" value="${sw.TRONTON || ''}" placeholder="0"></div>
      </div>
      <p class="muted">Dipakai otomatis sebagai Nominal Sewa Truk di Penugasan/SJ sesuai rute + jenis kendaraan. Tidak terlihat driver.</p></div>
    <div class="field"><label>[7] Khusus Pelanggan (opsional)</label><select id="r_cust"><option value="">— Semua Pelanggan —</option>${custOpts}</select></div>
    <div class="form-actions"><button class="btn" id="mCancel">Batal</button><button class="btn btn-orange" id="mSave">Simpan Rute (1 baris, 4 harga)</button></div>`, () => {
    $('#mCancel').onclick = closeModal;
    const updZona = () => {
      const a = wpA.get(), t = wpT.get();
      const asalProv = a.provName || 'NTB';
      const tujuanProv = t.provName || '';
      $('#r_zona').value = tujuanProv ? zonaFromProvs(asalProv, tujuanProv) : zonaTujuan($('#r_dest').value || $('#r_name').value);
    };
    const wpA = wpBind('ra', (i) => { if (i.full) $('#r_origin').value = i.full; updZona(); });
    const wpT = wpBind('rt', (i) => { if (i.full) { $('#r_dest').value = i.full; if (!$('#r_name').value) $('#r_name').value = i.desa; } updZona(); });
    $('#r_name').addEventListener('input', updZona);
    $('#r_dest').addEventListener('input', updZona);
    $('#r_pCDD').addEventListener('input', () => { if (!$('#r_perton').value) $('#r_perton').value = Math.round((Number($('#r_pCDD').value) || 0) / 8) || ''; });
    updZona();
    $('#mSave').onclick = () => {
      const name = $('#r_name').value.trim(); if (!name) return toast('Nama Rute wajib diisi', true);
      const prices = { CDD: Number($('#r_pCDD').value) || 0, CDDL: Number($('#r_pCDDL').value) || 0, FUSO: Number($('#r_pFUSO').value) || 0, TRONTON: Number($('#r_pTRONTON').value) || 0 };
      const kosong = ['CDD', 'CDDL', 'FUSO', 'TRONTON'].filter(k => !prices[k]);
      if (kosong.length) return toast('Wajib isi 4 kolom ongkos — masih kosong: ' + kosong.join(', '), true);
      const d = { id: row.overrideId || rid('rt'), name, origin: $('#r_origin').value.trim() || DEFAULT_ORIGIN, dest: $('#r_dest').value.trim() || name, prices, sewa: { CDD: Number($('#r_sCDD').value) || 0, CDDL: Number($('#r_sCDDL').value) || 0, FUSO: Number($('#r_sFUSO').value) || 0, TRONTON: Number($('#r_sTRONTON').value) || 0 }, pricePerTon: Number($('#r_perton').value) || Math.round(prices.CDD / 8), customerId: $('#r_cust').value, zona: $('#r_zona').value || zonaTujuan(name), format: 2 };
      if (row.overrideId) { const i = S.routes.findIndex(x => x.id === row.overrideId); if (i >= 0) S.routes[i] = d; else S.routes.push(d); }
      else { S.routes = S.routes.filter(r => !(r.deleted && norm(r.name) === norm(name))); stamp(d); S.routes.push(d); }
      save(); closeModal(); toast('Rute "' + name + '" tersimpan — 1 baris dengan 4 harga armada');
      if (cb) cb(d); else go('routes');
    };
  }); }

  /* ===================== BIAYA OPERASIONAL ===================== */
  const expJenis = (e) => e.jenis === 'panjang' ? 'panjang' : 'pendek';
  const jenisBadge = (e) => expJenis(e) === 'panjang' ? '<span class="badge b-prog">Jangka Panjang</span>' : '<span class="badge b-wait">Jangka Pendek</span>';
  function expensesView(filter) {
    const list = filter ? S.expenses.filter(e => expJenis(e) === filter) : S.expenses;
    const now = new Date(); const bln = list.filter(e => { const d = new Date(e.date); return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear(); }).reduce((a, b) => a + b.amount, 0);
    const staff = isStaff();
    const title = filter === 'panjang' ? 'Beban Jangka Panjang' : filter === 'pendek' ? 'Beban Jangka Pendek' : (staff ? 'Biaya per Trip' : 'Biaya bulan ini');
    /* Admin Terbatas: TIDAK ada total biaya per bulan/periode — hanya jumlah catatan & biaya per trip. */
    const sumPill = staff ? `<div class="pill">${title}: ${list.length} catatan</div>` : `<div class="pill">${title}: ${rp(bln)}</div>`;
    const tripOf = (e) => { const s = e.sjId ? find('sj', e.sjId) : null; return s ? s.no : (e.tripRef || '-'); };
    return `<div class="toolbar">${sumPill}<div class="spacer"></div><button class="btn btn-navy" id="addExp">+ Input Biaya</button></div>
    <div class="tbl-wrap gf-wrap gf-scroll-all gf-wrap-mobile"><table class="gf-table tbl-mobile"><thead><tr><th>Tanggal</th><th>Trip / SJ</th><th>Kategori</th><th>Jenis Beban</th><th>Uraian</th><th class="r">Jumlah</th><th></th></tr></thead>
    <tbody>${list.slice().reverse().map(e => `<tr><td>${fmtDate(e.date)}</td><td>${esc(tripOf(e))}</td><td>${esc(e.category)}</td><td>${jenisBadge(e)}${e.batal ? ' <span class="badge b-cancel">Batal</span>' : ''}</td><td>${esc(e.note)}</td><td class="money">${rp(e.amount)}</td>
    <td><div class="row-actions"><button class="btn btn-sm" data-eedit="${e.id}">Edit</button>${staff ? (e.batal ? '' : `<button class="btn btn-sm" data-ecancel="${e.id}">⛔ Batalkan</button>`) : `<button class="btn btn-sm btn-danger" data-del="${e.id}">Hapus</button>`}</div></td></tr>`).join('') || '<tr><td colspan="7"><div class="empty">Belum ada biaya</div></td></tr>'}</tbody></table></div>`;
  }
  VIEWS.expenses = () => expensesView(null);
  VIEWS.expShort = () => expensesView('pendek');
  VIEWS.expLong = () => expensesView('panjang');
  VIEWS.expenses_bind = VIEWS.expShort_bind = VIEWS.expLong_bind = () => {
    const defJenis = CUR === 'expLong' ? 'panjang' : 'pendek';
    $('#addExp').onclick = () => expForm({}, defJenis);
    $$('#view [data-eedit]').forEach(b => b.onclick = () => expForm(find('expenses', b.dataset.eedit), defJenis));
    $$('#view [data-ecancel]').forEach(b => b.onclick = () => {
      const e = find('expenses', b.dataset.ecancel); if (!e) return;
      cancelForm('Biaya ' + (e.no || e.category), 'Batalkan biaya ini? Data tetap tersimpan dengan status Batal.', (reason) => {
        e.batal = true; e.cancelReason = reason; e.cancelledBy = USER ? USER.name : ''; e.cancelledAt = new Date().toISOString();
        save(); go(CUR); toast('Biaya dibatalkan');
      });
    });
    $$('#view [data-del]').forEach(b => b.onclick = () => { if (confirm('Hapus biaya? Mutasi kas terkait ikut dihapus.')) { S.expenses = S.expenses.filter(e => e.id !== b.dataset.del); S.cashTx = S.cashTx.filter(t => !(t.src === 'expense' && t.refId === b.dataset.del)); save(); go(CUR); } });
  };
  const EXP_CATS = ['BBM', 'Gaji Driver', 'Perawatan/Service', 'Bayar Tol', 'Retribusi/Parkir', 'Administrasi', 'Asuransi', 'Sewa/Kontrak', 'Perizinan/Legal', 'Pajak', 'Bunga Pinjaman', 'Penyusutan', 'Lainnya'];
  function expForm(e = {}, defJenis = 'pendek') {
    const linked = S.cashTx.find(t => t.src === 'expense' && t.refId === e.id);
    /* Sumber dana: kas perusahaan atau pinjaman (Sahlan/Dian dll). Biaya lama = dari pinjaman.
       Admin Terbatas: hanya kas (hutang tertutup); biaya per-trip boleh ditautkan ke Surat Jalan. */
    const srcSel = isStaff() ? 'kas' : (e.id ? (e.srcKind === 'kas' ? 'kas' : (e.debtId || 'pinjaman')) : 'kas');
    modal(e.id ? 'Edit Biaya' : 'Input Biaya Operasional', `
    <div class="grid g2"><div class="field"><label>Tanggal</label><input id="e_date" type="date" value="${e.date || today()}"></div>
    <div class="field"><label>Kategori</label><select id="e_cat">${EXP_CATS.map(c => `<option ${c === e.category ? 'selected' : ''}>${c}</option>`).join('')}</select></div></div>
    <div class="field"><label>Trip / Surat Jalan (biaya per pengiriman)</label><select id="e_sj"><option value="">— umum / tanpa trip —</option>${S.sj.filter(s => s.status !== 'batal').slice().reverse().map(s => `<option value="${s.id}" ${e.sjId === s.id ? 'selected' : ''}>${esc(s.no)} — ${esc(s.dest || '-')}</option>`).join('')}</select></div>
    <div class="field"><label>Jenis Beban</label><select id="e_jenis"><option value="pendek" ${(e.jenis || defJenis) !== 'panjang' ? 'selected' : ''}>Jangka Pendek (rutin/bulanan)</option><option value="panjang" ${(e.jenis || defJenis) === 'panjang' ? 'selected' : ''}>Jangka Panjang (tahunan/multi-tahun)</option></select></div>
    <div class="field"><label>Jumlah (Rp)</label><input id="e_amt" type="number" value="${e.amount || ''}"></div>
    <div class="field"><label>Uraian</label><input id="e_note" value="${esc(e.note)}"></div>
    <div class="field"><label>Sumber Dana *</label><select id="e_src">
      <option value="kas" ${srcSel === 'kas' ? 'selected' : ''}>Kas/BCA Perusahaan (memotong saldo kas)</option>
      ${isStaff() ? '' : `<option value="pinjaman" ${srcSel === 'pinjaman' ? 'selected' : ''}>Pinjaman (biaya lama — tidak memotong BCA)</option>
      ${S.debts.map(dd => `<option value="${dd.id}" ${srcSel === dd.id ? 'selected' : ''}>Pinjaman ${esc(dd.creditor)} (tidak memotong BCA)</option>`).join('')}`}
    </select></div>
    <div class="field"><label>Bayar dari Akun (khusus sumber Kas/BCA)</label><select id="e_acc"><option value="">— Pilih akun kas/bank —</option>${S.cashAccounts.map(a => `<option value="${a.id}" ${linked && linked.accountId === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></div>
    <div class="form-actions"><button class="btn" id="mCancel">Batal</button><button class="btn btn-navy" id="mSave">Simpan</button></div>`, () => {
    $('#mCancel').onclick = closeModal;
    const syncSrc = () => { $('#e_acc').disabled = $('#e_src').value !== 'kas'; };
    $('#e_src').onchange = syncSrc; syncSrc();
    $('#mSave').onclick = () => {
      const a = Number($('#e_amt').value) || 0; if (!a) return toast('Isi jumlah', true);
      const prev = e.id ? S.expenses.find(x => x.id === e.id) : null;
      const prevSrc = prev ? (prev.srcKind || 'pinjaman') : null;
      const prevAmt = prev ? prev.amount : 0;
      const prevDebt = prev ? (prev.debtId || '') : '';
      const src = $('#e_src').value;
      const d = { id: e.id || rid('exp'), no: e.no || DB.nextNo('expense', 'BIAYA-'), date: $('#e_date').value, category: $('#e_cat').value, jenis: $('#e_jenis').value, amount: a, note: $('#e_note').value, sjId: $('#e_sj').value || '' };
      d.srcKind = src === 'kas' ? 'kas' : 'pinjaman';
      d.debtId = (src !== 'kas' && src !== 'pinjaman') ? src : (src === 'pinjaman' ? prevDebt : '');
      if (!e.id) S.expenses.push(d); else S.expenses[S.expenses.findIndex(x => x.id === d.id)] = d;
      S.cashTx = S.cashTx.filter(t => !(t.src === 'expense' && t.refId === d.id));
      if (src === 'kas') {
        const accId = $('#e_acc').value;
        if (!accId) return toast('Pilih akun kas/BCA untuk sumber Kas Perusahaan', true);
        S.cashTx.push({ id: rid('ctx'), date: d.date, accountId: accId, type: 'out', amount: a, note: 'Biaya ' + d.category + (d.note ? ': ' + d.note : ''), ref: d.no, src: 'expense', refId: d.id });
        if (prev && prevSrc === 'pinjaman' && prevDebt) { const pd = find('debts', prevDebt); if (pd) pd.principal = Math.max(0, pd.principal - prevAmt); }
      } else {
        const debt = d.debtId ? find('debts', d.debtId) : null;
        if (!prev || prevSrc === 'kas') { if (debt) debt.principal += a; }
        else if (prevDebt && prevDebt !== d.debtId) { const pd = find('debts', prevDebt); if (pd) pd.principal = Math.max(0, pd.principal - prevAmt); if (debt) debt.principal += a; }
        else if (debt && a !== prevAmt) debt.principal += (a - prevAmt);
        /* Biaya lama tanpa debtId: pokok pinjaman tidak diubah (sudah tercatat di master hutang) */
      }
      save(); closeModal(); go(CUR); toast('Biaya tersimpan' + (src === 'kas' ? ' — pengeluaran kas otomatis tercatat' : ' — dibayar dari pinjaman, saldo BCA tidak berkurang'));
    };
  }); }

  /* ===================== INVOICE & PENAGIHAN ===================== */
  const invStatus = { belum: ['Draf', 'b-wait'], terkirim: ['Ditagih', 'b-prog'], lunas: ['Lunas', 'b-lunas'], batal: ['Batal', 'b-cancel'] };
  /* ---- Invoice gabungan dari tab Belum Ditagih: maks 5 SJ, customer wajib sama ---- */
  let UNINV_SEL = [];
  const UNINV_MAX = 5;
  let UNINV_VIEW = 'tabel';
  try { UNINV_VIEW = localStorage.getItem('asiUninvView') === 'grid' ? 'grid' : 'tabel'; } catch (e) {}
  const uninvSelSjs = () => UNINV_SEL.map(id => find('sj', id)).filter(s => s && s.status === 'selesai' && !sjIsInvoiced(s));
  function uninvSelInfo() {
    const sjs = uninvSelSjs();
    const total = sjs.reduce((a, s) => a + (Number(s.ongkos) || 0), 0);
    const t = TAX();
    const pph = Math.round(total * t.pph / 100);
    const ppn = (S.tax && S.tax.pkp) ? Math.round(total * t.ppn / 100) : 0;
    const custIds = [...new Set(sjs.map(sjCustId))];
    const mixed = custIds.length > 1;
    const names = custIds.map(id => id ? custName(id) : '(tanpa customer)');
    return { sjs, count: sjs.length, total, pph, ppn, net: total + ppn - pph, custIds, mixed, names };
  }
  /* Murni (bisa diuji): bangun 1 invoice gabungan dari ids SJ. Tidak menulis apa pun. */
  function buildCombinedInvoice(ids) {
    const sjs = (ids || []).map(id => find('sj', id)).filter(Boolean);
    if (!sjs.length) return { ok: false, error: 'Pilih minimal 1 SJ di tab Belum Ditagih' };
    if (sjs.length > UNINV_MAX) return { ok: false, error: 'Maksimal ' + UNINV_MAX + ' SJ per invoice gabungan — lebih dari ' + UNINV_MAX + ' tidak bisa dicentang' };
    if (sjs.some(s => s.status !== 'selesai')) return { ok: false, error: 'Hanya SJ berstatus Terkirim yang bisa ditagih' };
    if (sjs.some(s => sjIsInvoiced(s))) return { ok: false, error: 'Ada SJ yang sudah masuk invoice lain — terkunci, tidak bisa dipilih lagi' };
    const cids = [...new Set(sjs.map(sjCustId))];
    if (cids.length > 1) return { ok: false, error: 'Customer berbeda (' + cids.map(id => id ? custName(id) : '(kosong)').join(', ') + ') — invoice gabungan hanya untuk customer yang sama' };
    const amount = sjs.reduce((a, s) => a + (Number(s.ongkos) || 0), 0);
    if (!amount) return { ok: false, error: 'Total ongkos SJ terpilih masih Rp 0' };
    const t = TAX();
    const pph23 = !(S.tax && S.tax.defaultPungut === false);
    const ppn = !!(S.tax && S.tax.pkp);
    const pph23Amt = pph23 ? Math.round(amount * t.pph / 100) : 0;
    const ppnAmt = ppn ? Math.round(amount * t.ppn / 100) : 0;
    const refs = [...new Set(sjs.map(sjSI).filter(Boolean))];
    const firstOrd = sjs.map(orderOfSJ).find(Boolean);
    const top = Number(firstOrd && firstOrd.top || 30);
    const date = today();
    const inv = { id: rid('inv'), no: DB.nextNo('invoice', 'INV-'), date, top, due: addDays(date, top), customerId: cids[0] || '', bankAccId: (S.cashAccounts.find(a => a.type === 'bank' && a.rekening) || {}).id || '', sjIds: sjs.map(s => s.id), ref: (refs.length ? refs.join(', ') + ' | ' : '') + 'SJ: ' + sjs.map(s => s.no).join(', '), desc: 'Invoice gabungan ' + sjs.length + ' SJ — ' + sjs.map(s => s.dest).join('; '), amount, pph23, pph23Amt, ppn, ppnAmt, total: amount + ppnAmt, status: 'belum' };
    stamp(inv);
    return { ok: true, invoice: inv };
  }
  /* Belum Ditagih: HANYA SJ berstatus Terkirim (selesai) yang belum punya invoice.
     SJ sudah di-invoice & yang masih Dalam Perjalanan TIDAK tampil di sini. */
  const invUninv = () => S.sj.filter(s => s.status === 'selesai' && !sjIsInvoiced(s));
  const invMatch = (i, q) => !q || norm(i.no).includes(q) || norm(i.ref).includes(q) || norm(custName(i.customerId)).includes(q) || (i.sjIds || []).some(sid => { const s = find('sj', sid); return s && (norm(s.no).includes(q) || norm(sjSI(s)).includes(q) || norm(s.dest).includes(q)); });
  function invoicesFiltered() {
    const st = TBL.invoices, q = norm(st.q);
    if (st.f === 'uninv') return invUninv().slice().reverse().filter(s => !q || norm(s.no).includes(q) || norm(sjSI(s)).includes(q) || norm(s.dest).includes(q) || norm(sjCustName(s)).includes(q)).map(s => ({ uninv: true, s }));
    return S.invoices.slice().reverse().filter(i => {
      if (st.f === 'belum' && i.status === 'lunas') return false;
      if (st.f === 'lunas' && i.status !== 'lunas') return false;
      return invMatch(i, q);
    }).map(i => ({ uninv: false, i }));
  }
  const payBadge = (i) => i.status === 'lunas' ? '<span class="badge b-lunas">✓ Lunas</span>' : '<span class="badge b-belum">Belum Lunas</span>';
  function invoicesTableHtml() {
    const rows = invoicesFiltered();
    const isUninv = TBL.invoices.f === 'uninv';
    const vw = $('#view'); if (vw) vw.classList.toggle('uninv-compact', isUninv);
    if (isUninv) UNINV_SEL = UNINV_SEL.filter(id => { const s = find('sj', id); return s && s.status === 'selesai' && !sjIsInvoiced(s); });
    /* Belum Ditagih: tampil SEMUA sekaligus (tanpa pagination), sortir, kolom pelanggan kondisional */
    let list, base = 0;
    if (isUninv) {
      const sort = TBL.invoices.sort || 'terbaru';
      list = rows.slice().sort((a, b) => {
        const sa = a.s, sb = b.s;
        if (sort === 'tertua') return String(sa.date).localeCompare(String(sb.date)) || String(sa.no).localeCompare(String(sb.no));
        if (sort === 'ongkos') return (Number(sb.ongkos) || 0) - (Number(sa.ongkos) || 0);
        return String(sb.date).localeCompare(String(sa.date)) || String(sb.no).localeCompare(String(sa.no));
      });
    } else { list = pageSlice('invoices', rows); base = (TBL.invoices.page - 1) * perOf('invoices', rows.length); }
    const custIds = isUninv ? [...new Set(list.map(r => sjCustId(r.s)))] : [];
    const uniformCust = isUninv && custIds.length <= 1;
    const showCust = !isUninv || !uniformCust;
    const custOnce = uniformCust && custIds[0] ? custName(custIds[0]) : '';
    const pickCell = (s) => { const idx = UNINV_SEL.indexOf(s.id); return `<td class="gf-pick">${idx >= 0 ? `<span class="pick-num">${idx + 1}</span>` : ''}<input type="checkbox" class="uninv-pick" value="${s.id}" ${idx >= 0 ? 'checked' : ''} title="Pilih untuk invoice gabungan (maks 5)"></td>`; };
    const custCell = (s) => { const n = sjCustName(s); return n ? esc(n) : '<span class="muted">(kosong di data)</span>'; };
    const sjCell = (s) => `${linkBtn('data-view', s.id, s.no)}<span class="si-inline">SI ${esc(sjSI(s) || '-')}</span>`;
    const tr = list.map((r, i) => {
      if (r.uninv) { const s = r.s; const picked = UNINV_SEL.includes(s.id);
        return `<tr class="rise ${picked ? 'row-picked' : ''}" style="animation-delay:${i * 20}ms">${pickCell(s)}${noCell(i + 1)}<td class="rt-dest">${sjCell(s)}</td><td class="nowrap">${fmtDateShort(s.date)}</td><td class="rt-dest" title="${esc(s.dest || '')}">${esc(s.dest || '-')}</td>${showCust ? `<td>${custCell(s)}</td>` : ''}<td class="money r">${rp(Number(s.ongkos) || 0)}</td><td>${actBtn('uninv', s.id)}</td></tr>`; }
      const i2 = r.i; const sjs = (i2.sjIds || []).map(x => find('sj', x)).filter(Boolean);
      const sjLabel = sjs.length ? sjs[0].no + (sjs.length > 1 ? ' +' + (sjs.length - 1) : '') : (i2.ref || '-');
      return `<tr class="rise" style="animation-delay:${i * 20}ms">${noCell(base + i + 1)}<td>${linkBtn('data-idetail', i2.id, i2.no)}</td><td>${fmtDate(i2.date)}</td><td>${esc(custName(i2.customerId))}</td><td>${esc(sjLabel)}</td><td class="money">${rp(i2.total || i2.amount)}</td><td>${payBadge(i2)}</td><td>${actBtn('invoices', i2.id)}</td></tr>`;
    }).join('');
    const mc = list.map((r, i) => {
      if (r.uninv) { const s = r.s; const idx = UNINV_SEL.indexOf(s.id); return mCard(i + 1, `<label class="m-pick">${idx >= 0 ? `<span class="pick-num">${idx + 1}</span>` : ''}<input type="checkbox" class="uninv-pick" value="${s.id}" ${idx >= 0 ? 'checked' : ''}></label><span class="badge b-wait">Belum Ditagih</span>`, `<strong>${esc(s.dest || '-')}</strong> · ${rp(Number(s.ongkos) || 0)}`, `${fmtDateShort(s.date)} · ${esc(s.no)} · SI ${esc(sjSI(s) || '-')}${showCust ? ' · ' + custCell(s) : ''}`, actBtn('uninv', s.id)); }
      const i2 = r.i; return mCard(base + i + 1, payBadge(i2), `<strong>${esc(i2.no)}</strong> · ${rp(i2.total || i2.amount)}`, `${fmtDate(i2.date)} · ${esc(custName(i2.customerId))}`, actBtn('invoices', i2.id));
    }).join('');
    /* Tampilan Grid 2 kolom untuk Belum Ditagih (pilihan tersimpan) */
    const grid = !isUninv ? '' : list.map((r, i) => {
      const s = r.s; const idx = UNINV_SEL.indexOf(s.id); const picked = idx >= 0;
      return `<div class="ug-card ${picked ? 'row-picked' : ''} rise" style="animation-delay:${i * 20}ms">
        <label class="ug-pick">${picked ? `<span class="pick-num">${idx + 1}</span>` : ''}<input type="checkbox" class="uninv-pick" value="${s.id}" ${picked ? 'checked' : ''}></label>
        <div class="ug-body"><div class="ug-no">${linkBtn('data-view', s.id, s.no)}<span class="si-inline">SI ${esc(sjSI(s) || '-')}</span></div>
        <div class="ug-dest" title="${esc(s.dest || '')}">${esc(s.dest || '-')}</div>
        <div class="ug-meta"><span>${fmtDateShort(s.date)}</span><strong class="money">${rp(Number(s.ongkos) || 0)}</strong></div></div>
        ${actBtn('uninv', s.id)}</div>`;
    }).join('');
    const cols = isUninv ? (showCust ? 8 : 7) : 8;
    const head = isUninv
      ? `<th>Pilih</th><th>No</th><th>No SJ / SI</th><th>Tanggal</th><th>Toko Tujuan</th>${showCust ? '<th>Pelanggan</th>' : ''}<th class="r">Ongkos</th><th>Aksi</th>`
      : '<th>No</th><th>No Invoice</th><th>Tanggal</th><th>Pelanggan</th><th>No SJ</th><th>Tagihan</th><th>Status Bayar</th><th>Aksi</th>';
    const sortBar = isUninv ? `<div class="uninv-tools"><div class="chip-row" style="margin:0">${[['terbaru', 'Terbaru'], ['tertua', 'Tertua'], ['ongkos', 'Ongkos terbesar']].map(([v, l]) => `<button class="chip ${(TBL.invoices.sort || 'terbaru') === v ? 'active' : ''}" data-sort="${v}">${l}</button>`).join('')}</div>${uniformCust && custOnce ? `<div class="uninv-cust">Customer: <strong>${esc(custOnce)}</strong></div>` : ''}</div>` : '';
    const body = isUninv && UNINV_VIEW === 'grid'
      ? `<div class="uninv-grid">${grid || '<div class="empty">Tidak ada data cocok</div>'}</div>`
      : `<div class="tbl-wrap gf-wrap ${isUninv ? 'gf-scroll-all' : ''}"><table class="gf-table ${isUninv ? 'tbl-uninv' : ''}"><thead><tr>${head}</tr></thead>
      <tbody>${tr || `<tr><td colspan="${cols}"><div class="empty">Tidak ada data cocok</div></td></tr>`}</tbody></table>
      <div class="m-cards">${mc || '<div class="empty">Tidak ada data cocok</div>'}</div></div>`;
    return `${isUninv ? sortBar + uninvSelBar() : ''}${body}${isUninv ? `<div class="gf-pager"><div class="pg-info">Menampilkan semua ${list.length} SJ belum ditagih</div></div>` : gfPager('invoices', rows.length)}`;
  }
  /* Ringkasan pilihan invoice gabungan di atas daftar Belum Ditagih */
  function uninvSelBar() {
    const info = uninvSelInfo();
    const t = TAX();
    const full = info.count >= UNINV_MAX;
    const disabled = !info.count || info.mixed;
    const warn = info.mixed
      ? `<div class="uninv-warn">⚠ Customer berbeda: ${info.names.map(esc).join(' & ')} — tombol Buat Invoice terkunci. Invoice gabungan hanya untuk customer yang sama.</div>`
      : (full ? `<div class="uninv-note">Maksimal ${UNINV_MAX} SJ per invoice tercapai — SJ ke-6 tidak bisa dicentang.</div>` : '');
    return `<div class="uninv-bar">
      <div class="uninv-sum">Terpilih: <strong>${info.count}/${UNINV_MAX}</strong> SJ · Total Ongkos: <strong>${rp(info.total)}</strong> · PPh 23 (${t.pph}%): <strong>${rp(info.pph)}</strong> · Nilai Bersih Diterima: <strong>${rp(info.net)}</strong></div>
      <div class="uninv-act"><button class="btn btn-orange btn-sm" id="uninvMake" ${disabled ? 'disabled' : ''}>🧾 Buat Invoice Gabungan</button><button class="btn btn-sm" id="uninvClear" ${!info.count ? 'disabled' : ''}>Bersihkan Pilihan</button></div>
      ${warn}</div>`;
  }
  VIEWS.invoices = () => {
    const blm = S.invoices.filter(i => i.status !== 'lunas').reduce((a, b) => a + (Number(b.amount) || 0), 0);
    const lst = S.invoices.filter(i => i.status === 'lunas').reduce((a, b) => a + (Number(b.amount) || 0), 0);
    const pphTotal = S.invoices.reduce((a, b) => a + (b.pph23Amt || 0), 0);
    const uninv = invUninv();
    const uninvVal = uninv.reduce((a, s) => a + (Number(s.ongkos) || 0), 0);
    const isUninv = TBL.invoices.f === 'uninv';
    if (isUninv) {
      /* Tab Belum Ditagih ringkas: judul disembunyikan, ringkasan 1 baris kecil, tab+cari+toggle 1 baris */
      return `<div class="inv-sumline"><span class="mini-pill">Belum Lunas <strong>${rp(blm)}</strong></span><span class="mini-pill">Lunas <strong>${rp(lst)}</strong></span><span class="mini-pill">PPh 23 <strong>${rp(pphTotal)}</strong></span><span class="mini-pill mp-orange">Belum Ditagih <strong>${rp(uninvVal)} · ${uninv.length} SJ</strong></span><div class="spacer"></div><button class="btn btn-orange btn-sm" id="addInv">+ Invoice</button></div>
      <div class="inv-ctrl">${gfChips('invoices', [['semua', 'Semua'], ['belum', 'Belum Lunas'], ['lunas', 'Sudah Lunas'], ['uninv', 'Belum Ditagih']])}${gfSearch('invoices', 'Cari No SJ / SI / toko…')}<button class="btn btn-sm" id="uViewToggle" title="Ganti tampilan">${UNINV_VIEW === 'grid' ? '▦ Tabel' : '▤ Grid 2 kolom'}</button></div>
      <div id="tblWrap">${invoicesTableHtml()}</div>`;
    }
    return `<div class="toolbar" style="flex-wrap:wrap"><div class="pill">Belum Lunas: ${rp(blm)}</div><div class="pill">Sudah Lunas: ${rp(lst)}</div><div class="pill">PPh 23: ${rp(pphTotal)}</div><div class="pill" style="border-color:var(--orange);color:var(--orange)">Belum Ditagih: ${rp(uninvVal)} (${uninv.length} SJ)</div><div class="spacer"></div><button class="btn btn-orange btn-sm" id="addInv">+ Invoice</button></div>
    <div class="toolbar" style="flex-wrap:wrap">${gfChips('invoices', [['semua', 'Semua'], ['belum', 'Belum Lunas'], ['lunas', 'Sudah Lunas'], ['uninv', 'Belum Ditagih']])}<div class="spacer"></div>${gfSearch('invoices', 'Search No Invoice / SI / SJ / Pelanggan…')}</div>
    <div id="tblWrap">${invoicesTableHtml()}</div>`;
  };
  VIEWS.invoices_bind = () => {
    $('#addInv').onclick = () => invoiceForm();
    const vt = $('#uViewToggle'); if (vt) vt.onclick = () => { UNINV_VIEW = UNINV_VIEW === 'grid' ? 'tabel' : 'grid'; try { localStorage.setItem('asiUninvView', UNINV_VIEW); } catch (e) {} vt.textContent = UNINV_VIEW === 'grid' ? '▦ Tabel' : '▤ Grid 2 kolom'; refreshTbl('invoices'); };
    bindTblShell('invoices');
  };
  function bindInvActions(root) {
    $$('[data-uninv]', root).forEach(b => b.onclick = () => { const s = find('sj', b.dataset.uninv); invoiceForm({ customerId: sjCustId(s), sjIds: [s.id], date: s.date }); });
    $$('[data-sort]', root).forEach(b => b.onclick = () => { TBL.invoices.sort = b.dataset.sort; refreshTbl('invoices'); });
    /* Checkbox pilihan invoice gabungan (maks 5, customer sama) */
    $$('.uninv-pick', root).forEach(c => c.onchange = () => {
      const id = c.value;
      if (c.checked) {
        if (UNINV_SEL.includes(id)) return;
        if (UNINV_SEL.length >= UNINV_MAX) { c.checked = false; toast('Maksimal ' + UNINV_MAX + ' SJ per invoice gabungan — lebih dari ' + UNINV_MAX + ' tidak bisa dicentang', true); return; }
        UNINV_SEL.push(id);
      } else UNINV_SEL = UNINV_SEL.filter(x => x !== id);
      refreshTbl('invoices');
    });
    const mk = $('#uninvMake'); if (mk) mk.onclick = () => {
      const r = buildCombinedInvoice(UNINV_SEL);
      if (!r.ok) return toast(r.error, true);
      S.invoices.push(r.invoice); UNINV_SEL = [];
      save(); refreshTbl('invoices');
      toast('Invoice gabungan ' + r.invoice.no + ' dibuat — ' + r.invoice.sjIds.length + ' SJ tertaut & terkunci dari Belum Ditagih');
    };
    const cl = $('#uninvClear'); if (cl) cl.onclick = () => { UNINV_SEL = []; refreshTbl('invoices'); };
    $$('[data-edit]', root).forEach(b => b.onclick = () => { const i = find('invoices', b.dataset.edit); if (isStaff() && i.status === 'lunas') return toast('Invoice sudah LUNAS — hanya Owner/Admin Utama yang boleh mengubah', true); invoiceForm(i); });
    $$('[data-icancel]', root).forEach(b => b.onclick = () => {
      const i = find('invoices', b.dataset.icancel); if (!i) return;
      if (i.status === 'lunas') return toast('Invoice sudah LUNAS — tidak bisa dibatalkan oleh Admin Terbatas', true);
      cancelForm('Invoice ' + i.no, 'Batalkan invoice ini? Data tetap tersimpan dengan status Batal; SJ terkait kembali bisa ditagih.', (reason) => {
        i.status = 'batal'; i.cancelReason = reason; i.cancelledBy = USER ? USER.name : ''; i.cancelledAt = new Date().toISOString();
        save(); go('invoices'); toast('Invoice dibatalkan');
      });
    });
    $$('[data-print]', root).forEach(b => b.onclick = () => printInvoice(b.dataset.print));
    $$('[data-invpdf]', root).forEach(b => b.onclick = () => downloadInvoice(b.dataset.invpdf));
    $$('[data-pay]', root).forEach(b => b.onclick = () => paymentForm(find('invoices', b.dataset.pay)));
    $$('[data-view]', root).forEach(b => b.onclick = () => sjDetail(b.dataset.view));
    $$('[data-del]', root).forEach(b => b.onclick = () => { const i = find('invoices', b.dataset.del); if (isStaff() && i.status === 'lunas') return toast('Invoice LUNAS tidak bisa dihapus Admin Terbatas', true); if (confirm('Hapus invoice?')) { S.invoices = S.invoices.filter(i => i.id !== b.dataset.del); save(); go('invoices'); } });
  }
  function invDetail(id) {
    const i = find('invoices', id); if (!i) return;
    const sjs = (i.sjIds || []).map(x => find('sj', x)).filter(Boolean);
    const row = (l, v) => `<tr><td style="width:40%">${l}</td><td><strong>${esc(v ?? '-')}</strong></td></tr>`;
    modal('Detail Invoice — ' + i.no, `
      <table>${row('No Invoice', i.no)}${row('Tanggal', fmtDate(i.date))}${row('Jatuh Tempo', fmtDate(i.due))}${row('Pelanggan', custName(i.customerId))}${row('Ref', i.ref)}${row('Nilai Jasa (DPP)', rp(i.amount))}${row('PPN', rp(i.ppnAmt || 0))}${row('PPh 23', rp(i.pph23Amt || 0))}${row('Total Tagihan', rp(i.total || i.amount))}${row('Status', i.status === 'lunas' ? 'Lunas' : 'Belum Lunas')}${i.payRef ? row('Ref Pembayaran', i.payRef) : ''}${i.paidAt ? row('Tgl Bayar', fmtDate(i.paidAt)) : ''}</table>
      ${sjs.length ? `<div class="section-title" style="margin-top:12px">Surat Jalan Ditagih</div><table>${sjs.map(s => `<tr><td>${esc(s.no)}</td><td>${esc(s.dest)}</td><td class="money">${rp(Number(s.ongkos) || 0)}</td></tr>`).join('')}</table>` : ''}
      <div class="form-actions"><button class="btn" id="mCancel">Tutup</button><button class="btn" data-print="${id}">Cetak</button><button class="btn" data-invpdf="${id}">PDF</button><button class="btn btn-orange" data-edit="${id}">Edit</button>${i.status !== 'lunas' ? `<button class="btn btn-navy" data-pay="${id}">Lunasi</button>` : ''}</div>`, () => {
      $('#mCancel').onclick = closeModal;
      bindInvActions($('#modalBody'));
      $$('#modalBody [data-print],#modalBody [data-invpdf],#modalBody [data-edit],#modalBody [data-pay]').forEach(b => b.addEventListener('click', () => setTimeout(closeModal, 0)));
    });
  }
  const TAX = () => ({ pph: (S.tax && S.tax.pph23Rate) || 2, ppn: (S.tax && S.tax.ppnRate) || 1.1 });
  function invoiceForm(i = {}) {
    const t = TAX();
    const defPungut = i.pph23 !== undefined ? i.pph23 : !(S.tax && S.tax.defaultPungut === false);
    const defPpn = i.ppn !== undefined ? i.ppn : !!(S.tax && S.tax.pkp);
    const firstOrd = (i.sjIds || []).map(x => orderOfSJ(find('sj', x))).find(Boolean);
    const defTop = Number(i.top || firstOrd?.top || penawaranFor(i.customerId)?.top || 30);
    const defDue = i.due || addDays(i.date || today(), defTop);
    modal(!i.id ? 'Buat Invoice / Penagihan' : 'Edit Invoice', `
    <div class="grid g2"><div class="field"><label>No. Invoice</label><input id="i_no" value="${esc(i.no || '')}" placeholder="otomatis"></div>
    <div class="field"><label>Tanggal</label><input id="i_date" type="date" value="${i.date || today()}"></div></div>
    <div class="field"><label>Pelanggan (Ditagih ke)</label><select id="i_cust">${S.customers.map(c => `<option value="${c.id}" ${c.id === i.customerId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
    <div class="field"><label>Surat Jalan yang Ditagih — boleh pilih lebih dari satu (multi SJ)</label>
      <div style="max-height:170px;overflow:auto;border:1px solid #d7dee8;border-radius:8px;padding:8px">
      ${S.sj.filter(s => s.status !== 'batal').slice().reverse().map(s => { const taken = S.invoices.find(x => x.id !== i.id && (x.sjIds || []).includes(s.id)); const locked = taken && taken.status === 'lunas'; return `<label style="display:flex;gap:8px;align-items:center;padding:4px 0"><input type="checkbox" class="i_sj" value="${s.id}" style="width:auto" ${(i.sjIds || []).includes(s.id) ? 'checked' : ''} ${locked ? 'disabled' : ''}> <span>${esc(s.no)} · Ref: ${esc(sjRef(s) || '-')} · ${esc(s.custName || custName(s.customerId))} · ${esc(s.dest)} · <strong>${rp(s.ongkos)}</strong>${taken ? (locked ? ` <span class="muted">(lunas di ${esc(taken.no)} — tidak bisa dipindah)</span>` : ` <span class="muted">(ditagih di ${esc(taken.no)} — akan DIPINDAH ke invoice ini)</span>`) : ''}</span></label>`; }).join('') || '<span class="muted">Belum ada surat jalan.</span>'}
      </div>
      <p class="muted" style="margin-top:4px">Centang SJ → Ref, Uraian, dan Nilai Jasa terisi otomatis dari ongkos SJ terpilih. SJ yang sudah ditagih di invoice belum lunas akan dipindahkan ke invoice ini (invoice lama dihitung ulang). Bila ongkos SJ masih Rp 0, isi Nilai Jasa manual sebelum Simpan.</p></div>
    <div class="field"><label>Rekening Penerima Pembayaran (tampil di invoice)</label><select id="i_bank"><option value="">— Tidak ditampilkan —</option>${S.cashAccounts.filter(a => a.type === 'bank').map(a => `<option value="${a.id}" ${a.id === (i.bankAccId || (S.cashAccounts.find(x => x.type === 'bank' && x.rekening) || {}).id) ? 'selected' : ''}>${esc(a.name)}${a.rekening ? ' — ' + esc(a.rekening) : ''}</option>`).join('')}</select></div>
    <div class="field"><label>Ref. PO &amp; No. SJ (otomatis dari SJ terpilih)</label><input id="i_ref" value="${esc(i.ref)}"></div>
    <div class="grid g2"><div class="field"><label>TOP (Term of Payment)</label><select id="i_top">${[7, 14, 30].map(d => `<option value="${d}" ${defTop === d ? 'selected' : ''}>${d} Hari</option>`).join('')}</select></div>
    <div class="field"><label>Jatuh Tempo (otomatis: Tanggal + TOP)</label><input id="i_due" type="date" value="${defDue}" readonly style="background:#f4f7fb"></div></div>
    <div class="field"><label>Uraian Penagihan</label><input id="i_desc" value="${esc(i.desc)}" placeholder="mis. Jasa pengiriman Mataram–Bima"></div>
    <div class="field"><label>Nilai Jasa / DPP</label><input id="i_amt" type="number" value="${i.amount || ''}"></div>
    <div class="card" style="background:#f7f9fc;margin-bottom:12px">
      <div class="grid g2" style="margin-bottom:8px">
        <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="i_pph23" style="width:auto" ${defPungut ? 'checked' : ''}> Pungut PPh 23 (${t.pph}%)</label>
        <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="i_ppn" style="width:auto" ${defPpn ? 'checked' : ''}> Kenakan PPN (${t.ppn}%)</label>
      </div>
      <div id="i_calc" class="money" style="font-size:13px;line-height:1.7"></div>
      <p class="muted" style="margin-top:6px">PPh 23 dipotong/dipungut pelanggan (pemotong) dari nilai jasa — bukan tambahan tagihan.</p>
    </div>
    <div class="field"><label>Status</label><select id="i_st">${Object.keys(invStatus).map(k => `<option value="${k}" ${k === (i.status || 'belum') ? 'selected' : ''}>${invStatus[k][0]}</option>`).join('')}</select></div>
    <div class="form-actions"><button class="btn" id="mCancel">Batal</button><button class="btn btn-navy" id="mSave">Simpan</button></div>`, () => {
      const calc = () => {
        const dpp = Number($('#i_amt').value) || 0;
        const pph = $('#i_pph23').checked ? Math.round(dpp * t.pph / 100) : 0;
        const ppn = $('#i_ppn').checked ? Math.round(dpp * t.ppn / 100) : 0;
        $('#i_calc').innerHTML = `Nilai Jasa (DPP): ${rp(dpp)}<br>PPN ${t.ppn}%: ${rp(ppn)}<br><strong>Total Tagihan: ${rp(dpp + ppn)}</strong><br>PPh 23 ${t.pph}% (dipotong): ${rp(pph)}<br>Diterima bersih: ${rp(dpp + ppn - pph)}`;
        return { dpp, pph, ppn, total: dpp + ppn };
      };
      $('#i_amt').addEventListener('input', calc);
      $('#i_pph23').addEventListener('change', calc);
      $('#i_ppn').addEventListener('change', calc);
      /* Jatuh tempo otomatis: Tanggal Invoice + TOP — langsung berubah saat TOP/tanggal diganti */
      const recalcDue = () => { $('#i_due').value = addDays($('#i_date').value, Number($('#i_top').value) || 30); };
      $('#i_date').addEventListener('change', recalcDue);
      $('#i_top').addEventListener('change', recalcDue);
      const applySjSel = () => {
        const ids = $$('.i_sj:checked').map(c => c.value);
        if (!ids.length) { calc(); return; }
        const sjs = ids.map(x => find('sj', x)).filter(Boolean);
        const refs = [...new Set(sjs.map(sjRef).filter(Boolean))];
        $('#i_ref').value = (refs.length ? refs.join(', ') + ' | ' : '') + 'SJ: ' + sjs.map(s => s.no).join(', ');
        $('#i_desc').value = sjs.map(s => `Jasa kirim ${s.no} (${s.origin}→${s.dest})`).join('; ');
        $('#i_amt').value = sjs.reduce((a, s) => a + (Number(s.ongkos) || 0), 0);
        const cid = sjs[0].customerId;
        if (cid && sjs.every(s => s.customerId === cid)) $('#i_cust').value = cid;
        const ord = sjs.map(orderOfSJ).find(Boolean);
        if (ord && ord.top) { $('#i_top').value = ord.top; recalcDue(); }
        calc();
      };
      $$('.i_sj').forEach(c => c.addEventListener('change', applySjSel));
      if (!i.id && (i.sjIds || []).length) applySjSel(); else calc();
      $('#mCancel').onclick = closeModal;
      $('#mSave').onclick = () => {
        if (isStaff() && i.id && i.status === 'lunas') return toast('Invoice sudah LUNAS — hanya Owner/Admin Utama yang boleh mengubah', true);
        const c = calc();
        const selIds = $$('.i_sj:checked').map(x => x.value);
        if (!c.dpp) return toast(selIds.length ? 'Ongkos SJ terpilih masih Rp 0 — isi Nilai Jasa manual atau lengkapi ongkos di Surat Jalan' : 'Isi nilai jasa / pilih SJ', true);
        /* Pindahkan SJ yang sudah ditagih di invoice lain (belum lunas) ke invoice ini.
           Admin Terbatas: tidak memindahkan/menghapus invoice lain (data aman, server menjaga). */
        const others = isStaff() ? [] : S.invoices.filter(x => x.id !== i.id && (x.sjIds || []).some(sid => selIds.includes(sid)));
        if (others.some(o => o.status === 'lunas')) return toast('Ada SJ yang sudah LUNAS di invoice lain — batalkan centangnya', true);
        if (others.length && !confirm('Sebagian SJ sudah ditagih di ' + others.map(o => o.no).join(', ') + '.\n\nPindahkan ke invoice ini? Invoice lama akan dihitung ulang (dihapus bila tidak tersisa SJ).')) return;
        others.forEach(o => { o.sjIds = o.sjIds.filter(sid => !selIds.includes(sid)); });
        const top = Number($('#i_top').value) || 30;
        const d = { id: i.id || rid('inv'), no: $('#i_no').value.trim() || i.no || DB.nextNo('invoice', 'INV-'), date: $('#i_date').value, top, due: $('#i_due').value || addDays($('#i_date').value, top), customerId: $('#i_cust').value, bankAccId: $('#i_bank').value, sjIds: selIds, ref: $('#i_ref').value, desc: $('#i_desc').value, amount: c.dpp, pph23: $('#i_pph23').checked, pph23Amt: c.pph, ppn: $('#i_ppn').checked, ppnAmt: c.ppn, total: c.total, status: $('#i_st').value };
        if (!i.id) { stamp(d); S.invoices.push(d); } else S.invoices[S.invoices.findIndex(x => x.id === d.id)] = d;
        let nDel = 0;
        others.forEach(o => { if (o.sjIds.length) syncInvoiceFromSJ(o.sjIds[0]); else { S.invoices = S.invoices.filter(x => x.id !== o.id); nDel++; } });
        save(); closeModal(); go('invoices');
        toast('Invoice tersimpan' + (d.sjIds.length ? ` — ${d.sjIds.length} surat jalan tertaut` : '') + (others.length ? ` — ${others.length} invoice lama disesuaikan` : '') + (nDel ? ` (${nDel} kosong dihapus)` : ''));
      };
    }); }
  async function printInvoice(id) {
    const i = find('invoices', id); const c = S.company; const cust = find('customers', i.customerId) || {};
    const sjs = (i.sjIds || []).map(x => find('sj', x)).filter(Boolean);
    const sjsTotal = sjs.reduce((a, s) => a + (Number(s.ongkos) || 0), 0);
    $('#printArea').innerHTML = `<div class="sj-doc">
      <div class="sj-head"><img class="print-logo" src="icons/logo-atn.jpg" alt=""><div><div class="co">${esc(c.name)}</div><div class="addr">${esc(c.address)}<br>Telp/HP: ${esc(c.phone)} · ${esc(c.website)} · NPWP: ${esc(c.npwp)}</div></div><div style="text-align:center">${qrSvg(invQr(i).payload, 70)}<div style="font-size:7pt;margin-top:2px">Verifikasi: ${invQr(i).code}</div></div></div>
      <div class="sj-title">INVOICE / FAKTUR PENAGIHAN</div>
      <div class="sj-meta"><div>No Invoice: <strong>${esc(i.no)}</strong><br>Tanggal: ${fmtDate(i.date)}<br>Jatuh Tempo: ${fmtDate(i.due)}${i.top ? ' (TOP ' + i.top + ' Hari)' : ''}</div>
      <div><strong>Kepada:</strong><br>${esc(cust.name || '-')}${cust.npwp ? '<br>NPWP: ' + esc(cust.npwp) : ''}<br>${esc(cust.address || '')}</div></div>
      <table class="sj-table"><tr><th style="width:55%">Uraian</th><th>Ref (SJ / SI)</th><th class="right">Jumlah</th></tr>
      ${sjs.length ? `<tr><td>Jasa pengiriman — ${sjs.length} Surat Jalan (rincian pada lampiran)</td><td>${esc([...new Set(sjs.map(sjSI).filter(Boolean))].join(', ') || sjs[0].no)}<br><span style="color:#666;font-size:8pt">${esc(sjs[0].no)}${sjs.length > 1 ? ' s/d ' + esc(sjs[sjs.length - 1].no) : ''}</span></td><td class="right">${rp(sjsTotal)}</td></tr>` : `<tr><td>${esc(i.desc || 'Jasa pengiriman')}</td><td>${esc(i.ref)}</td><td class="right">${rp(i.amount)}</td></tr>`}
      <tr><td colspan="2"><strong>TOTAL TAGIHAN</strong></td><td class="right"><strong>${rp(i.total || i.amount)}</strong></td></tr>
      <tr><td colspan="2">PPh 23 ${((S.tax && S.tax.pph23Rate) || 2)}% (dipotong pemotong)</td><td class="right">(${rp(i.pph23Amt || 0)})</td></tr>
      <tr><td colspan="2"><strong>Dibayar Bersih</strong></td><td class="right"><strong>${rp((i.total || i.amount) - (i.pph23Amt || 0))}</strong></td></tr></table>
      ${sjs.length ? `<div class="sj-title" style="font-size:11pt;margin-top:14px">LAMPIRAN — RINCIAN SURAT JALAN</div>
      <table class="sj-table"><tr><th>No SJ</th><th>No SI</th><th>Toko Tujuan</th><th>Tanggal Kirim</th><th class="right">Ongkos</th></tr>
      ${sjs.map(s => `<tr><td>${esc(s.no)}</td><td>${esc(sjSI(s) || '-')}</td><td>${esc(s.dest || '-')}</td><td>${fmtDate(s.date)}</td><td class="right">${rp(Number(s.ongkos) || 0)}</td></tr>`).join('')}
      <tr><td colspan="4"><strong>TOTAL</strong></td><td class="right"><strong>${rp(sjsTotal)}</strong></td></tr></table>` : ''}
      <p style="font-size:9pt;margin-top:10px">Terbilang: <em>${terbilang(i.total || i.amount)} Rupiah</em>. Mohon pembayaran sebelum jatuh tempo.</p>
      ${(i.total || i.amount) > 5000000 ? '<p style="font-size:9pt;margin-top:6px"><strong>Catatan: Total tagihan di atas Rp 5.000.000 — wajib materai.</strong></p>' : ''}
      ${(() => { const bank = find('cashAccounts', i.bankAccId) || S.cashAccounts.find(a => a.type === 'bank' && a.rekening); return bank ? `<p style="font-size:10pt;margin-top:6px">Pembayaran melalui: <strong>${esc(bank.name)}</strong>${bank.rekening ? '<br>No. Rekening: <strong>' + esc(bank.rekening) + '</strong>' : ''}<br>a.n. ${esc(bank.holder || c.name)}</p>` : ''; })()}
      <div class="sj-sign"><div class="box">Hormat Kami<div class="line">${esc(c.name)}</div></div>
      <div class="box">Tanda Terima<div class="line">(        )</div></div></div></div>`;
    const _im = $('#printArea .print-logo'); if (_im && !_im.complete) await new Promise(r => { _im.onload = _im.onerror = r; });
    window.print();
  }

  /* ===================== PEMBAYARAN TAGIHAN ===================== */
  const invNet = (i) => (i.total || i.amount || 0) - (i.pph23Amt || 0);
  VIEWS.payments = () => {
    const tot = S.payments.reduce((a, b) => a + (b.amount || 0), 0);
    const todayIn = S.payments.filter(p => p.date === today()).reduce((a, b) => a + (b.amount || 0), 0);
    const q = norm(PAY_SEARCH);
    const matchPay = (p) => { const i = find('invoices', p.invoiceId) || {}; if (!q) return true; return norm(i.no).includes(q) || norm(i.ref).includes(q) || norm(custName(i.customerId)).includes(q) || norm(p.ref).includes(q) || (i.sjIds || []).some(sid => { const s = find('sj', sid); return s && (norm(s.no).includes(q) || norm(sjSI(s)).includes(q)); }); };
    const list = S.payments.filter(matchPay);
    return `<div class="toolbar">${isStaff() ? `<div class="pill" style="border-color:var(--ok);color:var(--ok)">Kas Masuk Hari Ini: ${rp(todayIn)}</div>` : `<div class="pill">Total Diterima: ${rp(tot)}</div>`}<div class="pill">${S.payments.length} pembayaran</div><div class="spacer"></div><button class="btn btn-navy" id="addPay">+ Input Pembayaran</button></div>
    <div class="field" style="margin-bottom:12px"><input id="paySearch" placeholder="🔎 Cari: No. Invoice, No PO / Ref (No SI SIO…), No. SJ, pelanggan, atau kode bukti…" value="${esc(PAY_SEARCH)}"></div>
    <div class="tbl-wrap"><table><thead><tr><th>Tgl Bayar</th><th>No. Invoice</th><th>Pelanggan</th><th>Jumlah Diterima</th><th>Metode</th><th>Kode Referensi / Bukti</th><th></th></tr></thead>
    <tbody>${list.slice().reverse().map(p => { const i = find('invoices', p.invoiceId) || {}; return `<tr><td>${fmtDate(p.date)}</td><td><strong>${esc(i.no || '-')}</strong></td><td>${esc(custName(i.customerId))}</td><td class="money">${rp(p.amount)}</td><td>${esc(p.method)}</td><td><strong>${esc(p.ref)}</strong>${p.note ? `<br><span class="muted">${esc(p.note)}</span>` : ''}</td>
    <td><div class="row-actions"><button class="btn btn-sm" data-bukti="${p.id}">Bukti</button>${canDelete() ? `<button class="btn btn-sm btn-danger" data-pdel="${p.id}">Hapus</button>` : ''}</div></td></tr>`; }).join('') || '<tr><td colspan="7"><div class="empty">Belum ada pembayaran tercatat</div></td></tr>'}</tbody></table></div>`;
  };
  VIEWS.payments_bind = () => {
    const ps = $('#paySearch'); if (ps) ps.addEventListener('input', () => { PAY_SEARCH = ps.value; const pos = ps.selectionStart; go('payments'); const np = $('#paySearch'); if (np) { np.focus(); try { np.setSelectionRange(pos, pos); } catch (e) {} } });
    $('#addPay').onclick = () => paymentForm();
    $$('#view [data-bukti]').forEach(b => b.onclick = () => payProof(b.dataset.bukti));
    $$('#view [data-pdel]').forEach(b => b.onclick = async () => {
      if (!confirm('Hapus pembayaran ini? Invoice terkait kembali berstatus Ditagih dan mutasi kas terkait ikut dihapus.')) return;
      const p = find('payments', b.dataset.pdel); const i = find('invoices', p.invoiceId);
      if (i) { i.status = 'terkirim'; delete i.paidAt; delete i.payRef; }
      S.payments = S.payments.filter(x => x.id !== p.id);
      S.cashTx = S.cashTx.filter(t => !(t.src === 'payment' && t.refId === p.id));
      for (const m of await DB.listMedia(p.id)) await DB.delMedia(m.id);
      save(); go('payments'); toast('Pembayaran dihapus');
    });
  };
  function paymentForm(inv) {
    const open = S.invoices.filter(i => i.status !== 'lunas');
    if (!open.length) return toast('Tidak ada invoice yang belum lunas', true);
    const sel = inv && inv.status !== 'lunas' ? inv : open[0];
    modal('Input Pembayaran Tagihan', `
      <div class="field"><label>Invoice yang Dibayar</label><select id="p_inv">${open.map(i => `<option value="${i.id}" ${i.id === sel.id ? 'selected' : ''}>${esc(i.no)} — ${esc(custName(i.customerId))} — ${rp(invNet(i))}</option>`).join('')}</select></div>
      <div class="grid g2"><div class="field"><label>Tanggal Bayar</label><input id="p_date" type="date" value="${today()}"></div>
      <div class="field"><label>Jumlah Diterima (bersih setelah PPh 23)</label><input id="p_amt" type="number" value="${invNet(sel)}"></div></div>
      <div class="grid g2"><div class="field"><label>Metode Pembayaran</label><select id="p_meth"><option>Transfer Bank</option><option>Tunai</option><option>Giro / Cek</option><option>Lainnya</option></select></div>
      <div class="field"><label>Kode Referensi / No. Bukti Pembayaran *</label><input id="p_ref" placeholder="mis. TRX-BCA-00123 / No. kuitansi"></div></div>
      <div class="field"><label>Masuk ke Akun (otomatis catat pemasukan kas)</label><select id="p_acc">${S.cashAccounts.filter(a => a.type !== 'besar').map(a => `<option value="${a.id}" ${a.id === 'ca_bank' ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}<option value="">— Tidak masuk akun kas/bank —</option></select></div>
      <div class="field"><label>Foto Bukti Pembayaran (opsional)</label><input type="file" id="p_file" accept="image/*"></div>
      <div class="field"><label>Catatan</label><input id="p_note" placeholder="opsional"></div>
      <div class="form-actions"><button class="btn" id="mCancel">Batal</button><button class="btn btn-navy" id="mSave">Simpan Pembayaran</button></div>`, () => {
      $('#p_inv').onchange = () => { $('#p_amt').value = invNet(find('invoices', $('#p_inv').value)); };
      $('#mCancel').onclick = closeModal;
      $('#mSave').onclick = async () => {
        const ref = $('#p_ref').value.trim(); if (!ref) return toast('Kode referensi / bukti wajib diisi', true);
        const amt = Number($('#p_amt').value) || 0; if (!amt) return toast('Isi jumlah diterima', true);
        const i = find('invoices', $('#p_inv').value);
        const p = { id: rid('pay'), no: DB.nextNo('payment', 'PAY-'), invoiceId: i.id, date: $('#p_date').value, amount: amt, method: $('#p_meth').value, ref, note: $('#p_note').value };
        stamp(p);
        const f = $('#p_file').files[0];
        if (f) await DB.putMedia({ id: rid('m'), sjId: p.id, momen: 'bukti', kind: 'image', ts: new Date().toISOString(), blob: f, url: URL.createObjectURL(f) });
        S.payments.push(p); i.status = 'lunas'; i.paidAt = p.date; i.payRef = ref;
        const accId = $('#p_acc').value;
        if (accId) S.cashTx.push({ id: rid('ctx'), date: p.date, accountId: accId, type: 'in', amount: amt, note: 'Pelunasan invoice ' + i.no, ref, src: 'payment', refId: p.id });
        save(); closeModal(); go('payments'); toast('Pembayaran tercatat — invoice Lunas' + (accId ? ', pemasukan kas otomatis' : ''));
      };
    });
  }
  async function payProof(pid) {
    const p = find('payments', pid); const i = find('invoices', p.invoiceId) || {}; const media = await DB.listMedia(pid);
    modal('Bukti Pembayaran — ' + (i.no || ''), `
      <p><strong>${esc(custName(i.customerId))}</strong> · ${fmtDate(p.date)} · ${esc(p.method)}</p>
      <p>Kode Referensi: <strong>${esc(p.ref)}</strong><br>Jumlah Diterima: <strong>${rp(p.amount)}</strong>${p.note ? '<br>Catatan: ' + esc(p.note) : ''}</p>
      <div class="thumb-grid">${media.map(m => `<div class="thumb"><img src="${m.url}"></div>`).join('') || '<div class="muted">Tidak ada foto bukti — hanya kode referensi.</div>'}</div>`);
  }

  /* ===================== INVENTARIS & ASET ===================== */
  const assetDep = (a) => { if (a.kind !== 'aset' || !a.life) return 0; const months = Math.max(0, (Date.now() - new Date(a.date)) / 864e5 / 30.44); return Math.min(a.cost, Math.round(a.cost * months / (a.life * 12))); };
  VIEWS.assets = () => {
    const cost = S.assets.reduce((a, b) => a + b.cost, 0);
    const dep = S.assets.reduce((a, b) => a + assetDep(b), 0);
    return `<div class="toolbar"><div class="pill">Nilai Perolehan: ${rp(cost)}</div><div class="pill">Akum. Penyusutan: ${rp(dep)}</div><div class="pill">Nilai Buku: ${rp(cost - dep)}</div><div class="spacer"></div><button class="btn btn-navy" id="addAsset">+ Tambah Aset/Inventaris</button></div>
    <div class="tbl-wrap"><table><thead><tr><th>Nama</th><th>Jenis</th><th>Tgl Perolehan</th><th>Nilai Perolehan</th><th>Masa Manfaat</th><th>Penyusutan</th><th>Nilai Buku</th><th></th></tr></thead>
    <tbody>${S.assets.slice().reverse().map(a => `<tr><td><strong>${esc(a.name)}</strong></td><td>${a.kind === 'aset' ? '<span class="badge b-prog">Aset Tetap</span>' : '<span class="badge b-wait">Inventaris</span>'}</td><td>${fmtDate(a.date)}</td><td class="money">${rp(a.cost)}</td><td>${a.kind === 'aset' ? (a.life || 0) + ' thn' : '-'}</td><td class="money">${rp(assetDep(a))}</td><td class="money"><strong>${rp(a.cost - assetDep(a))}</strong></td>
    <td><div class="row-actions"><button class="btn btn-sm" data-aedit="${a.id}">Edit</button>${canDelete() ? `<button class="btn btn-sm btn-danger" data-adel="${a.id}">Hapus</button>` : ''}</div></td></tr>`).join('') || '<tr><td colspan="8"><div class="empty">Belum ada inventaris/aset</div></td></tr>'}</tbody></table></div>
    <p class="muted" style="margin-top:8px">Penyusutan garis lurus otomatis untuk Aset Tetap (per bulan sejak tanggal perolehan). Nilai buku masuk ke Neraca di Laporan Keuangan.</p>`;
  };
  VIEWS.assets_bind = () => {
    $('#addAsset').onclick = () => assetForm();
    $$('#view [data-aedit]').forEach(b => b.onclick = () => assetForm(find('assets', b.dataset.aedit)));
    $$('#view [data-adel]').forEach(b => b.onclick = () => { if (confirm('Hapus aset/inventaris?')) { S.assets = S.assets.filter(a => a.id !== b.dataset.adel); save(); go('assets'); } });
  };
  function assetForm(a = {}) { modal(a.id ? 'Edit Aset/Inventaris' : 'Tambah Inventaris & Aset', `
    <div class="field"><label>Nama</label><input id="a_name" value="${esc(a.name)}" placeholder="mis. Truk DR 1234 AB / Komputer Kantor"></div>
    <div class="grid g2"><div class="field"><label>Jenis</label><select id="a_kind"><option value="aset" ${a.kind !== 'inventaris' ? 'selected' : ''}>Aset Tetap (disusutkan)</option><option value="inventaris" ${a.kind === 'inventaris' ? 'selected' : ''}>Inventaris (tanpa penyusutan)</option></select></div>
    <div class="field"><label>Tanggal Perolehan</label><input id="a_date" type="date" value="${a.date || today()}"></div></div>
    <div class="grid g2"><div class="field"><label>Nilai Perolehan (Rp)</label><input id="a_cost" type="number" value="${a.cost || ''}"></div>
    <div class="field"><label>Masa Manfaat (tahun, utk Aset Tetap)</label><input id="a_life" type="number" value="${a.life || 4}"></div></div>
    <div class="form-actions"><button class="btn" id="mCancel">Batal</button><button class="btn btn-navy" id="mSave">Simpan</button></div>`, () => {
    $('#mCancel').onclick = closeModal;
    $('#mSave').onclick = () => { const name = $('#a_name').value.trim(); const cost = Number($('#a_cost').value) || 0; if (!name || !cost) return toast('Nama & nilai perolehan wajib', true); const d = { id: a.id || rid('ast'), kind: $('#a_kind').value, name, date: $('#a_date').value, cost, life: Number($('#a_life').value) || 4 }; if (!a.id) S.assets.push(d); else S.assets[S.assets.findIndex(x => x.id === d.id)] = d; save(); closeModal(); go('assets'); toast('Aset/inventaris tersimpan'); };
  }); }

  /* ===================== HUTANG & PINJAMAN BANK ===================== */
  const debtSisa = (d) => Math.max(0, (d.principal || 0) - (d.paid || 0));
  const debtKindLabel = (k) => k === 'bank' ? 'Hutang Bank' : k === 'nonbank' ? 'Pinjaman Non-Bank' : 'Jangka Panjang';
  VIEWS.debts = () => {
    const bank = S.debts.filter(d => d.kind === 'bank').reduce((a, b) => a + debtSisa(b), 0);
    const nonbank = S.debts.filter(d => d.kind === 'nonbank').reduce((a, b) => a + debtSisa(b), 0);
    const panjang = S.debts.filter(d => d.kind !== 'bank' && d.kind !== 'nonbank').reduce((a, b) => a + debtSisa(b), 0);
    return `<div class="toolbar"><div class="pill">Hutang Bank: ${rp(bank)}</div><div class="pill">Pinjaman Non-Bank: ${rp(nonbank)}</div><div class="pill">Jangka Panjang: ${rp(panjang)}</div><div class="spacer"></div><button class="btn btn-navy" id="addDebt">+ Tambah Hutang</button></div>
    <div class="tbl-wrap"><table><thead><tr><th>Kreditur</th><th>Jenis</th><th>Tgl</th><th>Jatuh Tempo</th><th>Pokok</th><th>Dibayar</th><th>Sisa</th><th></th></tr></thead>
    <tbody>${S.debts.slice().reverse().map(d => `<tr><td><strong>${esc(d.creditor)}</strong>${d.desc ? `<br><span class="muted">${esc(d.desc)}</span>` : ''}</td><td><span class="badge ${d.kind === 'bank' ? 'b-prog' : d.kind === 'nonbank' ? 'b-belum' : 'b-wait'}">${debtKindLabel(d.kind)}</span></td><td>${fmtDate(d.date)}</td><td>${fmtDate(d.dueDate)}</td><td class="money">${rp(d.principal)}</td><td class="money">${rp(d.paid || 0)}</td><td class="money"><strong>${rp(debtSisa(d))}</strong></td>
    <td><div class="row-actions"><button class="btn btn-sm btn-navy" data-dpay="${d.id}">Bayar Angsuran</button><button class="btn btn-sm" data-dedit="${d.id}">Edit</button>${canDeleteMaster() ? `<button class="btn btn-sm btn-danger" data-ddel="${d.id}">Hapus</button>` : ''}</div></td></tr>`).join('') || '<tr><td colspan="8"><div class="empty">Belum ada hutang tercatat</div></td></tr>'}</tbody></table></div>
    <p class="muted" style="margin-top:8px">Gunakan "Bayar Angsuran" untuk membayar lewat akun Bank/Kas — saldo akun, sisa hutang, dan Neraca otomatis terupdate. Bunga (bila diisi) otomatis tercatat sebagai biaya operasional.</p>`;
  };
  VIEWS.debts_bind = () => {
    $('#addDebt').onclick = () => debtForm();
    $$('#view [data-dpay]').forEach(b => b.onclick = () => debtPayForm(find('debts', b.dataset.dpay)));
    $$('#view [data-dedit]').forEach(b => b.onclick = () => debtForm(find('debts', b.dataset.dedit)));
    $$('#view [data-ddel]').forEach(b => b.onclick = () => { const d = find('debts', b.dataset.ddel); if (d) deleteMaster('debts', d.id, 'Ekspedisi/Hutang ' + d.creditor); });
  };
  function debtPayForm(d) {
    const sisa = debtSisa(d);
    if (sisa <= 0) return toast('Hutang ini sudah lunas', true);
    modal('Bayar Angsuran — ' + d.creditor, `
      <p class="muted">Sisa hutang: <strong>${rp(sisa)}</strong></p>
      <div class="grid g2"><div class="field"><label>Tanggal Bayar</label><input id="dp_date" type="date" value="${today()}"></div>
      <div class="field"><label>Bayar dari Akun</label><select id="dp_acc">${S.cashAccounts.map(a => `<option value="${a.id}" ${a.id === 'ca_bank' ? 'selected' : ''}>${esc(a.name)} — ${rp(cashSaldo(a))}</option>`).join('')}</select></div></div>
      <div class="grid g2"><div class="field"><label>Angsuran Pokok (Rp)</label><input id="dp_amt" type="number" value="${Math.min(sisa, d.principal)}" max="${sisa}"></div>
      <div class="field"><label>Bunga (Rp, opsional — jadi biaya)</label><input id="dp_int" type="number" value="0"></div></div>
      <div class="field"><label>No. Referensi Bukti Bayar</label><input id="dp_ref" placeholder="mis. TRX-BRI-00456"></div>
      <div class="form-actions"><button class="btn" id="mCancel">Batal</button><button class="btn btn-navy" id="mSave">Simpan Pembayaran</button></div>`, () => {
      $('#mCancel').onclick = closeModal;
      $('#mSave').onclick = () => {
        const pokok = Number($('#dp_amt').value) || 0; const bunga = Number($('#dp_int').value) || 0;
        if (!pokok && !bunga) return toast('Isi jumlah angsuran', true);
        if (pokok > sisa) return toast('Angsuran pokok melebihi sisa hutang', true);
        const accId = $('#dp_acc').value; const date = $('#dp_date').value; const ref = $('#dp_ref').value;
        d.paid = (d.paid || 0) + pokok;
        if (pokok) S.cashTx.push({ id: rid('ctx'), date, accountId: accId, type: 'out', amount: pokok, note: 'Angsuran pokok ' + d.creditor, ref, src: 'debt', refId: d.id });
        if (bunga) {
          const ex = { id: rid('exp'), no: DB.nextNo('expense', 'BIAYA-'), date, category: 'Bunga Pinjaman', jenis: 'pendek', amount: bunga, note: 'Bunga ' + d.creditor };
          S.expenses.push(ex);
          S.cashTx.push({ id: rid('ctx'), date, accountId: accId, type: 'out', amount: bunga, note: 'Bunga pinjaman ' + d.creditor, ref: ex.no, src: 'expense', refId: ex.id });
        }
        save(); closeModal(); go('debts'); toast('Angsuran tercatat — saldo akun & Neraca otomatis terupdate');
      };
    });
  }
  function debtForm(d = {}) { modal(d.id ? 'Edit Hutang' : 'Tambah Hutang / Pinjaman', `
    <div class="grid g2"><div class="field"><label>Kreditur / Bank</label><input id="d_cred" value="${esc(d.creditor)}" placeholder="mis. Bank BRI / PT Leasing"></div>
    <div class="field"><label>Jenis Hutang</label><select id="d_kind"><option value="bank" ${d.kind === 'bank' ? 'selected' : ''}>Hutang Bank</option><option value="nonbank" ${d.kind === 'nonbank' ? 'selected' : ''}>Pinjaman Non-Bank</option><option value="panjang" ${d.kind !== 'bank' && d.kind !== 'nonbank' ? 'selected' : ''}>Hutang Jangka Panjang</option></select></div></div>
    <div class="field"><label>Keterangan</label><input id="d_desc" value="${esc(d.desc)}" placeholder="mis. Kredit investasi truk"></div>
    <div class="grid g2"><div class="field"><label>Tanggal Pinjam</label><input id="d_date" type="date" value="${d.date || today()}"></div>
    <div class="field"><label>Jatuh Tempo</label><input id="d_due" type="date" value="${d.dueDate || ''}"></div></div>
    <div class="grid g2"><div class="field"><label>Pokok Pinjaman (Rp)</label><input id="d_prin" type="number" value="${d.principal || ''}"></div>
    <div class="field"><label>Sudah Dibayar (Rp)</label><input id="d_paid" type="number" value="${d.paid || 0}"></div></div>
    <div class="form-actions"><button class="btn" id="mCancel">Batal</button><button class="btn btn-navy" id="mSave">Simpan</button></div>`, () => {
    $('#mCancel').onclick = closeModal;
    $('#mSave').onclick = () => { const creditor = $('#d_cred').value.trim(); const principal = Number($('#d_prin').value) || 0; if (!creditor || !principal) return toast('Kreditur & pokok wajib', true); const rec = { id: d.id || rid('dbt'), kind: $('#d_kind').value, creditor, desc: $('#d_desc').value, date: $('#d_date').value, dueDate: $('#d_due').value, principal, paid: Number($('#d_paid').value) || 0 }; if (!d.id) S.debts.push(rec); else S.debts[S.debts.findIndex(x => x.id === rec.id)] = rec; save(); closeModal(); go('debts'); toast('Hutang tersimpan'); };
  }); }

  /* ===================== HUTANG SEWA (v71 Tahap 2) =====================
     Sewa truk dicatat di SJ (sewaOwner/sewaNominal/sewaMalam/sewaTarifMalam/sewaDimuka).
     Hutang lahir otomatis bila Sisa Belum Dibayar > 0. Pembayaran = mutasi kas src:'rent'
     (mengurangi saldo BCA/Kas Kecil + sisa hutang). Perusahaan hanya bayar ke driver —
     driver yang urus ke pemilik truk. Tidak ada dana operasional / nota BBM.
     Nominal sewa, pemilik & margin HANYA Admin Utama/Owner (staff & driver tidak melihat;
     server juga tidak mengirim field ini ke driver). Data lama tanpa field sewa = Rp 0. */
  const SEWA_MALAM_DEFAULT = 100000;
  const canSewa = () => isAdmin() || isOwner();
  const sewaTarifMalam = (s) => (s.sewaTarifMalam === undefined || s.sewaTarifMalam === null || s.sewaTarifMalam === '') ? SEWA_MALAM_DEFAULT : Number(s.sewaTarifMalam) || 0;
  const sewaMenginap = (s) => (Number(s.sewaMalam) || 0) * sewaTarifMalam(s);
  const sewaTotal = (s) => (Number(s.sewaNominal) || 0) + sewaMenginap(s);
  const sewaDimukaOf = (s) => Number(s.sewaDimuka) || 0;
  const rentPaid = (refId) => (S.cashTx || []).filter(t => t.src === 'rent' && t.refId === refId && t.type === 'out').reduce((a, t) => a + (Number(t.amount) || 0), 0);
  const sewaSisa = (s) => Math.max(0, sewaTotal(s) - sewaDimukaOf(s) - rentPaid(s.id));
  const rentDebtSisa = (d) => Math.max(0, (Number(d.nominal) || 0) - rentPaid(d.id));
  const sewaTrukTotal = () => S.sj.filter(s => s.status !== 'batal').reduce((a, s) => a + sewaSisa(s), 0);
  const sewaLainTotal = () => (S.rentDebts || []).reduce((a, d) => a + rentDebtSisa(d), 0);
  const totalHutangSewa = () => sewaTrukTotal() + sewaLainTotal();
  /* v74: alur bukti — 3 bukti wajib per hutang sewa (foto muat, foto bongkar, foto SJ ditandatangani).
     Tanda = tanggal terima; bisa dibatalkan. Status otomatis: Menunggu Bukti / Siap Dilunasi / Lunas.
     Pelunasan (tombol Bayar) hanya aktif bila Siap Dilunasi — berlaku semua rute, termasuk lokal Lombok
     tanpa dimuka. Data lama Lunas tetap Lunas (sisa 0); data lama belum lunas mulai Menunggu Bukti.
     Perhitungan dimuka/50% TIDAK diubah. */
  const BUKTI_KEYS = [['muat', 'Foto muat'], ['bongkar', 'Foto bongkar'], ['sj', 'Foto SJ ditandatangani penerima']];
  const buktiOf = (r) => r.bukti || {};
  const buktiCount = (r) => BUKTI_KEYS.filter(([k]) => buktiOf(r)[k]).length;
  const buktiLengkap = (r) => buktiCount(r) === 3;
  const buktiKurang = (r) => BUKTI_KEYS.filter(([k]) => !buktiOf(r)[k]).map(([, l]) => l);
  const rentAll = () => [...S.sj.filter(s => s.status !== 'batal' && sewaTotal(s) > 0).map(s => ({ kind: 'sj', rec: s, sisa: sewaSisa(s) })), ...(S.rentDebts || []).map(d => ({ kind: 'lain', rec: d, sisa: rentDebtSisa(d) }))];
  /* v77: cegah transaksi kas yatim — SJ/penugasan/pesanan dengan pembayaran sewa tidak boleh dihapus/dibatalkan
     sebelum pembayarannya dibatalkan lewat menu Hutang Sewa (Riwayat → Batalkan). */
  const rentPayExists = (refId) => (S.cashTx || []).some(t => t.src === 'rent' && t.refId === refId);
  const rentPayBlockMsg = (s) => 'SJ ' + s.no + ' sudah punya pembayaran hutang sewa (' + rp(rentPaid(s.id)) + '). Batalkan pembayarannya dulu di menu Hutang Sewa (tombol Riwayat → Batalkan), baru hapus/batalkan.';
  const rentStatus = (x) => x.sisa <= 0 ? 'lunas' : buktiLengkap(x.rec) ? 'siap' : 'menunggu';
  const RENT_STATUS_LABEL = { lunas: 'Lunas', siap: 'Siap Dilunasi', menunggu: 'Menunggu Bukti' };
  const RENT = { f: 'semua' };
  const ownerNames = () => [...new Set(S.vehicles.map(v => String(v.ownerName || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const ownerDatalist = () => `<datalist id="dl_owner">${ownerNames().map(n => `<option value="${esc(n)}">`).join('')}</datalist>`;
  const vehByPlate = (plate) => S.vehicles.find(v => norm(v.plate) === norm(plate));
  const sewaRoutePrice = (routeName, customerId, arm) => { const r = routeByName(routeName, customerId); return (r && r.sewa && arm) ? (Number(r.sewa[arm]) || 0) : 0; };
  /* Blok form sewa bersama (Penugasan & SJ) — hanya dirender untuk Admin Utama/Owner */
  function sewaFormHtml(s, ongkos) {
    const total = sewaTotal(s), dimuka = sewaDimukaOf(s);
    return `<div class="form-sec" id="sewaSec"><div class="form-sec-title">Sewa Truk &amp; Klaim Menginap (khusus kantor — tidak terlihat driver)</div>
      <div class="grid g2"><div class="field"><label>Pemilik Truk (otomatis dari armada/plat)</label><input id="sw_owner" value="${esc(s.sewaOwner || '')}" list="dl_owner" placeholder="nama pemilik truk">${ownerDatalist()}</div>
      <div class="field"><label>Nominal Sewa Truk (Rp — otomatis dari rute, bisa diubah)</label><input id="sw_nominal" type="number" value="${s.sewaNominal || ''}" placeholder="0"></div></div>
      <div class="grid g2"><div class="field"><label>Klaim Menginap — Jumlah Malam (diisi admin)</label><input id="sw_malam" type="number" value="${s.sewaMalam || ''}" placeholder="0"></div>
      <div class="field"><label>Tarif per Malam (Rp, default 100.000)</label><input id="sw_tarif" type="number" value="${s.sewaTarifMalam != null && s.sewaTarifMalam !== '' ? s.sewaTarifMalam : SEWA_MALAM_DEFAULT}"></div></div>
      <div class="grid g2"><div class="field"><label>Total Sewa (sewa + menginap)</label><input id="sw_total" value="${rp(total)}" readonly style="background:#f4f7fb"></div>
      <div class="field"><label>Bayar Dimuka ke Driver (Rp)</label><div style="display:flex;gap:6px"><input id="sw_dimuka" type="number" value="${s.sewaDimuka || ''}" placeholder="0" style="flex:1"><button class="btn btn-sm btn-orange" id="sw_50" type="button" title="Isi setengah Total Sewa sekali klik">50%</button></div>
      <div id="sw_dimukaAccWrap" style="display:${dimuka > 0 ? 'block' : 'none'};margin-top:6px"><label>Sumber Bayar Dimuka (wajib bila &gt; 0)</label><select id="sw_dimukaAcc"><option value="">— pilih sumber bayar —</option>${S.cashAccounts.filter(a => a.type !== 'besar').map(a => `<option value="${a.id}" ${a.id === s.sewaDimukaAcc ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></div></div></div>
      <div class="grid g2"><div class="field"><label>Sisa Belum Dibayar</label><input id="sw_sisa" value="${rp(Math.max(0, total - dimuka))}" readonly style="background:#f4f7fb"></div>
      <div class="field"><label>Margin Kotor (Ongkir − Total Sewa)</label><input id="sw_margin" value="${rp((Number(ongkos) || 0) - total)}" readonly style="background:#f4f7fb"></div></div>
      <p class="muted">Perusahaan hanya bayar ke driver — driver yang urus ke pemilik truk. Sisa &gt; 0 otomatis masuk menu Hutang Sewa. Semua rute bisa bayar dimuka.</p></div>`;
  }
  function sewaFormBind(getOngkos) {
    const calc = () => {
      const total = (Number($('#sw_nominal').value) || 0) + (Number($('#sw_malam').value) || 0) * (Number($('#sw_tarif').value) || 0);
      const dimuka = Number($('#sw_dimuka').value) || 0;
      $('#sw_total').value = rp(total);
      $('#sw_sisa').value = rp(Math.max(0, total - dimuka));
      $('#sw_margin').value = rp((Number(getOngkos()) || 0) - total);
      $('#sw_dimukaAccWrap').style.display = dimuka > 0 ? 'block' : 'none';
    };
    ['sw_nominal', 'sw_malam', 'sw_tarif', 'sw_dimuka'].forEach(id => $('#' + id).addEventListener('input', calc));
    $('#sw_50').onclick = () => { const total = (Number($('#sw_nominal').value) || 0) + (Number($('#sw_malam').value) || 0) * (Number($('#sw_tarif').value) || 0); $('#sw_dimuka').value = Math.round(total / 2); calc(); };
    calc();
    return calc;
  }
  const sewaFormRead = () => ({ sewaOwner: $('#sw_owner').value.trim(), sewaNominal: Number($('#sw_nominal').value) || 0, sewaMalam: Number($('#sw_malam').value) || 0, sewaTarifMalam: $('#sw_tarif').value === '' ? SEWA_MALAM_DEFAULT : Number($('#sw_tarif').value) || 0, sewaDimuka: Number($('#sw_dimuka').value) || 0, sewaDimukaAcc: $('#sw_dimukaAcc').value });
  /* v71 koreksi Bos: Bayar Dimuka = pembayaran beneran -> mutasi kas keluar otomatis (src 'rentdimuka').
     Satu mutasi per SJ: berubah nominal/sumber -> dikoreksi; dimuka 0 / SJ batal / dihapus -> mutasi hilang.
     Terpisah dari pelunasan tombol Bayar (src 'rent') supaya tidak dobel hitung di sisa hutang. */
  function sewaFormValid() {
    if ((Number($('#sw_dimuka').value) || 0) > 0 && !$('#sw_dimukaAcc').value) { toast('Pilih Sumber Bayar Dimuka (BCA / Kas Kecil) — wajib bila nominal > 0', true); return false; }
    return true;
  }
  function syncSewaDimukaTx(s) {
    const i = S.cashTx.findIndex(t => t.src === 'rentdimuka' && t.refId === s.id);
    const amt = sewaDimukaOf(s);
    if (!amt || s.status === 'batal' || !s.sewaDimukaAcc) { if (i >= 0) S.cashTx.splice(i, 1); return; }
    const note = 'Bayar dimuka sewa ' + s.no + ', plat ' + (s.plate || '-') + ', driver ' + (s.driverName || '-') + ', pemilik ' + (s.sewaOwner || '-');
    if (i >= 0) { const t = S.cashTx[i]; t.amount = amt; t.accountId = s.sewaDimukaAcc; t.date = s.date || today(); t.note = note; }
    else S.cashTx.push({ id: rid('ctx'), date: s.date || today(), accountId: s.sewaDimukaAcc, type: 'out', amount: amt, note, ref: '', src: 'rentdimuka', refId: s.id });
  }
  VIEWS.rentdebts = () => {
    const all = rentAll().map(x => Object.assign({ st: rentStatus(x) }, x));
    const match = x => RENT.f === 'semua' || (RENT.f === 'belum' ? x.st !== 'lunas' : x.st === RENT.f);
    const truk = all.filter(x => x.kind === 'sj' && match(x)).sort((a, b) => String(b.rec.date).localeCompare(String(a.rec.date)));
    const lain = all.filter(x => x.kind === 'lain' && match(x)).reverse();
    const trukSisa = sewaTrukTotal(), lainSisa = sewaLainTotal();
    const stBadge = (st) => st === 'lunas' ? '<span class="badge b-lunas">Lunas</span>' : st === 'siap' ? '<span class="badge b-prog">Siap Dilunasi</span>' : '<span class="badge b-wait">Menunggu Bukti</span>';
    /* v74: Bayar hanya aktif bila Siap Dilunasi (3 bukti lengkap); bila kurang, nonaktif + alasan */
    const payCell = (x) => {
      if (x.sisa <= 0) return '';
      const attr = x.kind === 'sj' ? 'data-rpay' : 'data-lpay';
      if (x.st === 'siap') return `<button class="btn btn-sm btn-navy" ${attr}="${x.rec.id}">Bayar</button>`;
      const kurang = buktiKurang(x.rec).join(', ');
      return `<button class="btn btn-sm" disabled title="Bukti kurang: ${esc(kurang)}">Bayar</button><span class="sub-info">Kurang: ${esc(kurang)}</span>`;
    };
    const buktiBtn = (x) => `<button class="btn btn-sm" ${x.kind === 'sj' ? 'data-rbukti' : 'data-lbukti'}="${x.rec.id}">Bukti ${buktiCount(x.rec)}/3</button>`;
    const riwayatBtn = (x) => `<button class="btn btn-sm" ${x.kind === 'sj' ? 'data-rriwayat' : 'data-lriwayat'}="${x.rec.id}">Riwayat</button>`; /* v77 */
    const chips = [['semua', 'Semua'], ['belum', 'Belum Lunas'], ['menunggu', 'Menunggu Bukti'], ['siap', 'Siap Dilunasi'], ['lunas', 'Lunas']].map(([f, l]) => `<button class="chip ${RENT.f === f ? 'active' : ''}" data-rf="${f}">${l}</button>`).join('');
    return `<div class="toolbar" style="flex-wrap:wrap"><div class="pill">Sewa Truk Belum Lunas: ${rp(trukSisa)}</div><div class="pill">Sewa Lainnya Belum Lunas: ${rp(lainSisa)}</div><div class="pill">Total: ${rp(trukSisa + lainSisa)}</div><div class="spacer"></div><button class="btn btn-navy btn-sm" id="addRentDebt">+ Hutang Sewa Lainnya</button></div>
    <div class="toolbar" style="flex-wrap:wrap"><div class="chip-row" style="margin:0">${chips}</div></div>
    <div class="section-title" style="margin-top:10px">Sewa Truk per Surat Jalan (otomatis dari penugasan dengan sisa belum dibayar)</div>
    <div class="tbl-wrap gf-wrap gf-scroll-all gf-wrap-mobile"><table class="gf-table tbl-mobile"><thead><tr><th>Tanggal</th><th>No SJ</th><th>Plat</th><th>Driver</th><th>Pemilik</th><th>Rute</th><th class="r">Total Sewa</th><th class="r">Dimuka</th><th class="r">Dibayar</th><th class="r">Sisa</th><th>Status</th><th></th></tr></thead>
    <tbody>${truk.map(x => { const s = x.rec; return `<tr><td>${fmtDate(s.date)}</td><td><strong>${esc(s.no)}</strong></td><td>${esc(s.plate || '-')}</td><td>${esc(s.driverName || '-')}</td><td>${esc(s.sewaOwner || '-')}</td><td>${esc(s.dest || '-')}</td><td class="money">${rp(sewaTotal(s))}</td><td class="money">${rp(sewaDimukaOf(s))}</td><td class="money">${rp(rentPaid(s.id))}</td><td class="money"><strong>${rp(x.sisa)}</strong></td><td>${stBadge(x.st)}</td><td><div class="row-actions">${buktiBtn(x)}${riwayatBtn(x)}${payCell(x)}</div></td></tr>`; }).join('') || '<tr><td colspan="12"><div class="empty">Tidak ada hutang sewa truk cocok filter</div></td></tr>'}</tbody></table></div>
    <div class="section-title" style="margin-top:14px">Hutang Sewa Lainnya (Gudang / Kantor / Alat / Lainnya)</div>
    <div class="tbl-wrap gf-wrap gf-scroll-all gf-wrap-mobile"><table class="gf-table tbl-mobile"><thead><tr><th>Jenis</th><th>Pemilik / Vendor</th><th>Periode</th><th class="r">Nominal</th><th>Jatuh Tempo</th><th class="r">Dibayar</th><th class="r">Sisa</th><th>Status</th><th></th></tr></thead>
    <tbody>${lain.map(x => { const d = x.rec; return `<tr><td><span class="badge b-wait">${esc(d.jenis || 'Lainnya')}</span></td><td><strong>${esc(d.vendor)}</strong></td><td>${esc(d.periode || '-')}</td><td class="money">${rp(d.nominal)}</td><td>${fmtDate(d.dueDate)}</td><td class="money">${rp(rentPaid(d.id))}</td><td class="money"><strong>${rp(x.sisa)}</strong></td><td>${stBadge(x.st)}</td><td><div class="row-actions">${buktiBtn(x)}${riwayatBtn(x)}${payCell(x)}<button class="btn btn-sm" data-ledit="${d.id}">Edit</button></div></td></tr>`; }).join('') || '<tr><td colspan="9"><div class="empty">Tidak ada hutang sewa lainnya cocok filter</div></td></tr>'}</tbody></table></div>
    <p class="muted" style="margin-top:8px">Pelunasan hanya bisa setelah 3 bukti diterima (foto muat, foto bongkar, foto SJ ditandatangani penerima) — berlaku semua rute termasuk lokal Lombok tanpa dimuka. Pembayaran (boleh sebagian) mengurangi saldo BCA/Kas Kecil dan sisa hutang. Kas Aman di Kas &amp; Bank otomatis berkurang sebesar total hutang sewa belum lunas.</p>`;
  };
  VIEWS.rentdebts_bind = () => {
    $('#addRentDebt').onclick = () => rentDebtForm();
    $$('#view [data-rf]').forEach(b => b.onclick = () => { RENT.f = b.dataset.rf; go('rentdebts'); });
    $$('#view [data-rpay]').forEach(b => b.onclick = () => rentPayForm('sj', find('sj', b.dataset.rpay)));
    $$('#view [data-lpay]').forEach(b => b.onclick = () => rentPayForm('lain', (S.rentDebts || []).find(d => d.id === b.dataset.lpay)));
    $$('#view [data-rbukti]').forEach(b => b.onclick = () => buktiForm('sj', find('sj', b.dataset.rbukti)));
    $$('#view [data-lbukti]').forEach(b => b.onclick = () => buktiForm('lain', (S.rentDebts || []).find(d => d.id === b.dataset.lbukti)));
    $$('#view [data-rriwayat]').forEach(b => b.onclick = () => rentHistoryForm('sj', find('sj', b.dataset.rriwayat))); /* v77 */
    $$('#view [data-lriwayat]').forEach(b => b.onclick = () => rentHistoryForm('lain', (S.rentDebts || []).find(d => d.id === b.dataset.lriwayat)));
    $$('#view [data-ledit]').forEach(b => b.onclick = () => rentDebtForm((S.rentDebts || []).find(d => d.id === b.dataset.ledit)));
  };
  /* v74: checklist 3 bukti wajib — tandai diterima (tanggal terima) / batalkan tanda */
  async function buktiForm(kind, rec) {
    if (!rec) return;
    /* v77: tampilkan foto muat/bongkar/SJ yang diupload driver — admin lihat dulu sebelum Tandai Diterima */
    const media = kind === 'sj' ? await DB.listMedia(rec.id) : [];
    const photoFor = (k) => media.filter(m => norm(m.momen) === k && m.kind !== 'video');
    const thumbs = (k) => {
      const list = photoFor(k);
      if (!list.length) return '<span class="muted">Belum ada foto dari driver</span>';
      return `<div class="thumb-grid" style="margin:0">${list.map(m => `<div class="thumb" data-bzoom="${m.id}" style="cursor:pointer" title="Klik untuk lihat besar"><img src="${m.url}"></div>`).join('')}</div>`;
    };
    const title = kind === 'sj' ? 'Bukti — Sewa Truk ' + rec.no : 'Bukti — Sewa ' + (rec.jenis || 'Lainnya') + ' ' + rec.vendor;
    const sisa = kind === 'sj' ? sewaSisa(rec) : rentDebtSisa(rec);
    const st = sisa <= 0 ? 'lunas' : buktiLengkap(rec) ? 'siap' : 'menunggu';
    const rows = BUKTI_KEYS.map(([k, label]) => {
      const at = buktiOf(rec)[k];
      return `<tr><td>${label}</td><td>${thumbs(k)}</td><td>${at ? '<span class="badge b-lunas">Diterima ' + fmtDate(at) + '</span>' : '<span class="badge b-belum">Belum diterima</span>'}</td><td>${at ? '<button class="btn btn-sm" data-bundo="' + k + '">Batalkan Tanda</button>' : '<button class="btn btn-sm btn-navy" data-bmark="' + k + '">Tandai Diterima</button>'}</td></tr>`;
    }).join('');
    modal(title, `
      <p class="muted">Status: <strong>${RENT_STATUS_LABEL[st]}</strong> · Sisa: <strong>${rp(sisa)}</strong>. Pelunasan hanya bisa setelah 3 bukti diterima. Periksa foto dari driver di bawah sebelum menandai diterima.</p>
      <div class="tbl-wrap" style="min-width:0"><table style="min-width:0"><thead><tr><th>Bukti wajib</th><th>Foto driver</th><th>Status</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
      <div id="buktiBig" style="display:none;margin-top:10px;text-align:center"><img id="buktiBigImg" style="max-width:100%;border:1px solid #FF7A00"><div class="muted" style="margin-top:4px">Klik gambar untuk menutup</div></div>
      <div class="form-actions"><button class="btn" id="mCancel">Tutup</button></div>`, () => {
      $('#mCancel').onclick = () => { closeModal(); go('rentdebts'); };
      $$('#modalBody [data-bzoom]').forEach(t => t.onclick = () => { const m = media.find(x => x.id === t.dataset.bzoom); if (!m) return; $('#buktiBigImg').src = m.url; $('#buktiBig').style.display = 'block'; });
      $('#buktiBigImg').onclick = () => { $('#buktiBig').style.display = 'none'; };
      $$('#modalBody [data-bmark]').forEach(b => b.onclick = () => { rec.bukti = Object.assign({}, buktiOf(rec)); rec.bukti[b.dataset.bmark] = today(); save(); buktiForm(kind, rec); });
      $$('#modalBody [data-bundo]').forEach(b => b.onclick = () => { rec.bukti = Object.assign({}, buktiOf(rec)); rec.bukti[b.dataset.bundo] = ''; save(); buktiForm(kind, rec); });
    });
  }
  /* v77: riwayat pembayaran hutang sewa per SJ/vendor + Batalkan (saldo kas/bank kembali, sisa hutang bertambah) */
  function rentHistoryForm(kind, rec) {
    if (!rec) return;
    const pays = (S.cashTx || []).filter(t => t.src === 'rent' && t.refId === rec.id).slice().reverse();
    const label = kind === 'sj' ? 'Sewa Truk ' + rec.no + (rec.sewaOwner ? ' — ' + rec.sewaOwner : '') : 'Sewa ' + (rec.jenis || 'Lainnya') + ' — ' + rec.vendor;
    const rows = pays.map(t => `<tr><td>${fmtDate(t.date)}</td><td class="money">${rp(t.amount)}</td><td>${esc(cashAccName(t.accountId))}</td><td>${esc(t.ref || '-')}</td><td><button class="btn btn-sm btn-danger" data-rpayundo="${t.id}">Batalkan</button></td></tr>`).join('');
    modal('Riwayat Pembayaran — ' + label, `
      <p class="muted">Total dibayar: <strong>${rp(rentPaid(rec.id))}</strong>${kind === 'sj' ? ' · Bayar dimuka (dicatat di penugasan): ' + rp(sewaDimukaOf(rec)) : ''}. Membatalkan pembayaran mengembalikan saldo kas/bank dan menambah sisa hutang (status bisa kembali ke Siap Dilunasi / Menunggu Bukti).</p>
      <div class="tbl-wrap" style="min-width:0"><table style="min-width:0"><thead><tr><th>Tanggal</th><th>Nominal</th><th>Akun</th><th>Ref</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="5"><div class="empty">Belum ada pembayaran pelunasan</div></td></tr>'}</tbody></table></div>
      <div class="form-actions"><button class="btn" id="mCancel">Tutup</button></div>`, () => {
      $('#mCancel').onclick = () => { closeModal(); go('rentdebts'); };
      $$('#modalBody [data-rpayundo]').forEach(b => b.onclick = () => {
        const t = S.cashTx.find(x => x.id === b.dataset.rpayundo); if (!t) return;
        if (!confirm('Batalkan pembayaran ' + rp(t.amount) + ' tanggal ' + fmtDate(t.date) + '? Saldo ' + cashAccName(t.accountId) + ' dikembalikan.')) return;
        S.cashTx = S.cashTx.filter(x => x.id !== t.id);
        logStatus('batal-bayar-sewa', label, 'Pembayaran hutang sewa ' + rp(t.amount) + ' tanggal ' + t.date + ' dibatalkan oleh ' + (USER ? USER.name : '') + ' — saldo ' + cashAccName(t.accountId) + ' dikembalikan, sisa hutang bertambah');
        save(); rentHistoryForm(kind, rec); toast('Pembayaran dibatalkan — saldo ' + cashAccName(t.accountId) + ' kembali');
      });
    });
  }
  function rentPayForm(kind, rec) {
    if (!rec) return;
    const sisa = kind === 'sj' ? sewaSisa(rec) : rentDebtSisa(rec);
    if (sisa <= 0) return toast('Hutang sewa ini sudah lunas', true);
    /* v74: gerbang bukti — pelunasan hanya bila 3 bukti lengkap (Siap Dilunasi) */
    if (!buktiLengkap(rec)) return toast('Belum bisa dibayar — bukti kurang: ' + buktiKurang(rec).join(', '), true);
    const label = kind === 'sj' ? 'Sewa Truk ' + rec.no + (rec.sewaOwner ? ' — ' + rec.sewaOwner : '') : 'Sewa ' + (rec.jenis || 'Lainnya') + ' — ' + rec.vendor;
    const bankDef = (S.cashAccounts.find(a => a.type === 'bank') || S.cashAccounts[0] || {}).id;
    modal('Bayar / Pelunasan — ' + label, `
      <p class="muted">Sisa hutang: <strong>${rp(sisa)}</strong> · Perusahaan bayar ke driver, driver yang urus ke pemilik.</p>
      <div class="grid g2"><div class="field"><label>Tanggal Bayar</label><input id="rp_date" type="date" value="${today()}"></div>
      <div class="field"><label>Bayar dari (BCA / Kas Kecil)</label><select id="rp_acc">${S.cashAccounts.filter(a => a.type !== 'besar').map(a => `<option value="${a.id}" ${a.id === bankDef ? 'selected' : ''}>${esc(a.name)} — ${rp(cashSaldo(a))}</option>`).join('')}</select></div></div>
      <div class="grid g2"><div class="field"><label>Nominal Bayar (Rp — boleh sebagian)</label><input id="rp_amt" type="number" value="${sisa}"></div>
      <div class="field"><label>No. Referensi (opsional)</label><input id="rp_ref" placeholder="mis. TRX-BCA-00123"></div></div>
      <div class="form-actions"><button class="btn" id="mCancel">Batal</button><button class="btn btn-navy" id="mSave">Simpan Pembayaran</button></div>`, () => {
      $('#mCancel').onclick = closeModal;
      $('#mSave').onclick = () => {
        const amount = Number($('#rp_amt').value) || 0;
        if (!amount) return toast('Isi nominal pembayaran', true);
        if (amount > sisa) return toast('Nominal melebihi sisa hutang (' + rp(sisa) + ')', true);
        const date = $('#rp_date').value, accountId = $('#rp_acc').value, ref = $('#rp_ref').value;
        S.cashTx.push({ id: rid('ctx'), date, accountId, type: 'out', amount, note: 'Bayar hutang sewa: ' + label, ref, src: 'rent', refId: rec.id });
        save(); closeModal(); go('rentdebts'); toast('Pembayaran sewa tercatat — saldo ' + cashAccName(accountId) + ' & sisa hutang berkurang');
      };
    });
  }
  function rentDebtForm(d = {}) {
    const isNew = !d.id;
    modal(isNew ? 'Tambah Hutang Sewa Lainnya' : 'Edit Hutang Sewa — ' + d.vendor, `
      <div class="grid g2"><div class="field"><label>Jenis *</label><select id="rd_jenis">${['Gudang', 'Kantor', 'Alat', 'Lainnya'].map(j => `<option ${d.jenis === j ? 'selected' : ''}>${j}</option>`).join('')}</select></div>
      <div class="field"><label>Nama Pemilik / Vendor *</label><input id="rd_vendor" value="${esc(d.vendor || '')}" placeholder="mis. H. Sanusi (sewa gudang)"></div></div>
      <div class="grid g2"><div class="field"><label>Periode</label><input id="rd_periode" value="${esc(d.periode || '')}" placeholder="mis. Jan–Des 2027"></div>
      <div class="field"><label>Jatuh Tempo</label><input id="rd_due" type="date" value="${d.dueDate || ''}"></div></div>
      <div class="field"><label>Nominal (Rp) *</label><input id="rd_nominal" type="number" value="${d.nominal || ''}"></div>
      <div class="form-actions"><button class="btn" id="mCancel">Batal</button><button class="btn btn-navy" id="mSave">Simpan</button></div>`, () => {
      $('#mCancel').onclick = closeModal;
      $('#mSave').onclick = () => {
        const vendor = $('#rd_vendor').value.trim(); const nominal = Number($('#rd_nominal').value) || 0;
        if (!vendor || !nominal) return toast('Nama pemilik/vendor & nominal wajib', true);
        if (!isNew && nominal < rentPaid(d.id)) return toast('Nominal tidak boleh lebih kecil dari yang sudah dibayar (' + rp(rentPaid(d.id)) + ')', true);
        const rec = { id: d.id || rid('rdb'), jenis: $('#rd_jenis').value, vendor, periode: $('#rd_periode').value.trim(), dueDate: $('#rd_due').value, nominal, date: d.date || today() };
        if (isNew) { stamp(rec); (S.rentDebts = S.rentDebts || []).push(rec); } else Object.assign(d, rec);
        save(); closeModal(); go('rentdebts'); toast('Hutang sewa lainnya tersimpan');
      };
    });
  }

  /* ===================== KAS & BANK / KAS KECIL / KAS BESAR ===================== */
  const totalOmset = () => S.invoices.reduce((a, b) => a + b.amount, 0);
  function cashSaldo(acc) {
    let base = acc.type === 'besar' ? totalOmset() + (acc.opening || 0) : (acc.opening || 0);
    S.cashTx.forEach(t => {
      if (t.type === 'transfer') { if (t.accountId === acc.id) base -= t.amount; if (t.toAccountId === acc.id) base += t.amount; }
      else if (t.accountId === acc.id) base += t.type === 'in' ? t.amount : -t.amount;
    });
    return base;
  }
  function periodRange(p) {
    const n = new Date();
    if (p === 'harian') { const a = new Date(n.getFullYear(), n.getMonth(), n.getDate()); const b = new Date(a); b.setDate(b.getDate() + 1); return [a, b]; }
    if (p === 'mingguan') { const a = new Date(n.getFullYear(), n.getMonth(), n.getDate()); a.setDate(a.getDate() - ((a.getDay() + 6) % 7)); const b = new Date(a); b.setDate(b.getDate() + 7); return [a, b]; }
    return [new Date(n.getFullYear(), n.getMonth(), 1), new Date(n.getFullYear(), n.getMonth() + 1, 1)];
  }
  const periodLabel = { harian: 'Harian', mingguan: 'Mingguan', bulanan: 'Bulanan' };
  function cashUsed(acc) { const [a, b] = periodRange(acc.period); return S.cashTx.filter(t => t.accountId === acc.id && t.type !== 'in' && new Date(t.date) >= a && new Date(t.date) < b).reduce((x, t) => x + t.amount, 0); }
  const cashAccName = (id) => S.cashAccounts.find(a => a.id === id)?.name || '-';
  function cashView() {
    const accs = S.cashAccounts;
    const tx = S.cashTx;
    /* v68: pisahkan saldo kas riil (bank + kas kecil) dari info omzet invoice (akun 'besar').
       Hanya tampilan — cashSaldo/totalOmset/data tidak diubah. */
    const realAccs = accs.filter(a => a.type !== 'besar');
    const besarAccs = accs.filter(a => a.type === 'besar');
    const totalRiil = realAccs.reduce((x, a) => x + cashSaldo(a), 0);
    const omzet = totalOmset();
    const piutangOmzet = S.invoices.filter(i => i.status !== 'lunas').reduce((x, i) => x + i.amount, 0);
    const diterima = S.payments.reduce((x, p) => x + (Number(p.amount) || 0), 0);
    const pphDipungut = S.invoices.filter(i => i.status === 'lunas').reduce((x, i) => x + (Number(i.pph23Amt) || 0), 0);
    /* v71 Tahap 2: Kas Aman = Total Kas Riil − SEMUA hutang sewa belum lunas (truk + lainnya).
       Hanya tampilan — cashSaldo/totalOmset/data tidak diubah. Rincian per SJ/vendor di menu Hutang Sewa. */
    const hutangSewaTruk = sewaTrukTotal();
    const hutangSewaLain = sewaLainTotal();
    const hutangSewa = hutangSewaTruk + hutangSewaLain;
    const kasAman = totalRiil - hutangSewa;
    return `<div class="toolbar"><button class="btn btn-navy" id="cIn">+ Penerimaan</button><button class="btn btn-navy" id="cOut">+ Pengeluaran</button><button class="btn" id="cTrf">⇄ Transfer</button><div class="spacer"></div><button class="btn btn-sm" id="cAddAcc">+ Akun Bank</button></div>
    <div class="grid g3"><div class="card"><div class="section-title">Total Kas Riil</div>
      <div class="kpi accent"><div class="lbl">Uang yang benar-benar ada (bank + kas kecil)</div><div class="val">${rp(totalRiil)}</div></div>
      <p class="muted" style="margin-top:6px">${realAccs.map(a => esc(a.name)).join(' + ') || 'Belum ada akun kas/bank'}</p></div>
    ${realAccs.map(a => { const saldo = cashSaldo(a); const used = a.type === 'kecil' ? cashUsed(a) : 0; return `<div class="card"><div class="section-title">${esc(a.name)}</div>
      <div class="kpi"><div class="lbl">Saldo</div><div class="val">${rp(saldo)}</div></div>
      ${a.type === 'kecil' ? `<table style="margin-top:8px;min-width:0"><tr><td>Budget ${periodLabel[a.period] || 'Bulanan'}</td><td class="money right">${rp(a.budget || 0)}</td></tr>
      <tr><td>Terpakai periode ini</td><td class="money right">(${rp(used)})</td></tr>
      <tr><td><strong>Sisa Budget</strong></td><td class="money right" style="color:${(a.budget || 0) - used < 0 ? 'var(--orange)' : 'inherit'}"><strong>${rp((a.budget || 0) - used)}</strong></td></tr></table>` : ''}
      ${a.rekening ? `<p class="muted" style="margin-top:6px">No. Rek: <strong>${esc(a.rekening)}</strong>${a.holder ? ' a.n. ' + esc(a.holder) : ''}</p>` : ''}
      <div class="row-actions" style="margin-top:8px"><button class="btn btn-sm" data-cacc="${a.id}">Atur Akun${a.type === 'kecil' ? ' / Budget' : ''}</button>${a.type === 'bank' ? `<button class="btn btn-sm btn-danger" data-cadel="${a.id}">Hapus</button>` : ''}</div></div>`; }).join('')}</div>
    <div class="card" style="margin-top:14px"><div class="section-title">Kas Aman &amp; Hutang Sewa</div>
      <table style="margin-top:2px;min-width:0"><tr><td>Piutang (belum dibayar)</td><td class="money right">${rp(piutangOmzet)}</td></tr>
      <tr><td>Pengurang: Hutang Sewa Truk (belum lunas)</td><td class="money right">(${rp(hutangSewaTruk)})</td></tr>
      <tr><td>Pengurang: Hutang Sewa Lainnya (belum lunas)</td><td class="money right">(${rp(hutangSewaLain)})</td></tr>
      <tr><td>Total Hutang Sewa belum lunas</td><td class="money right">${rp(hutangSewa)}</td></tr>
      <tr><td><strong>Kas Aman = kas riil − hutang sewa</strong></td><td class="money right"><strong>${rp(kasAman)}</strong></td></tr></table>
      <p class="muted" style="margin-top:6px">Kas Aman = Total Kas Riil (bank + kas kecil) dikurangi semua hutang sewa belum lunas (truk + lainnya). Rincian per SJ / vendor ada di menu Hutang Sewa.</p></div>
    ${besarAccs.map(a => { const extra = cashSaldo(a) - omzet; return `<div class="card" style="margin-top:14px"><div class="section-title">Total Omzet Invoice (bukan saldo kas)</div>
      <table style="margin-top:2px;min-width:0"><tr><td>Total omzet invoice</td><td class="money right"><strong>${rp(omzet)}</strong></td></tr>
      <tr><td>Sudah diterima (pembayaran bersih)</td><td class="money right">${rp(diterima)}</td></tr>
      ${pphDipungut > 0 ? `<tr><td>PPh 23 dipungut (invoice lunas)</td><td class="money right">${rp(pphDipungut)}</td></tr>` : ''}
      <tr><td>Piutang (belum dibayar)</td><td class="money right" style="color:var(--orange)">${rp(piutangOmzet)}</td></tr>
      ${extra !== 0 ? `<tr><td>Tambahan/mutasi manual akun</td><td class="money right">${rp(extra)}</td></tr>` : ''}</table>
      <p class="muted" style="margin-top:6px">Akun "${esc(a.name)}" mencatat total tagihan invoice, bukan uang di kas. Jangan dijumlahkan dengan saldo bank/kas kecil di atas.</p>
      <div class="row-actions" style="margin-top:8px"><button class="btn btn-sm" data-cacc="${a.id}">Atur Akun</button></div></div>`; }).join('')}
    <div class="tbl-wrap" style="margin-top:14px"><table><thead><tr><th>Tanggal</th><th>Akun</th><th>Jenis</th><th>Jumlah</th><th>Uraian / Ref</th><th></th></tr></thead>
    <tbody>${tx.slice().reverse().map(t => `<tr><td>${fmtDate(t.date)}</td><td>${esc(cashAccName(t.accountId))}${t.type === 'transfer' ? ' → ' + esc(cashAccName(t.toAccountId)) : ''}</td>
    <td>${t.type === 'in' ? '<span class="badge b-lunas">Masuk</span>' : t.type === 'out' ? '<span class="badge b-belum">Keluar</span>' : '<span class="badge b-prog">Transfer</span>'}${t.src ? ` <span class="badge b-wait" title="Terintegrasi otomatis">Otomatis: ${t.src === 'payment' ? 'Invoice' : t.src === 'expense' ? 'Biaya' : t.src === 'rent' ? 'Hutang Sewa' : t.src === 'rentdimuka' ? 'Dimuka Sewa' : t.type === 'in' ? 'Pinjaman Masuk' : 'Angsuran Hutang'}</span>` : ''}</td>
    <td class="money">${rp(t.amount)}</td><td>${esc(t.note || '')}${t.ref ? ` <span class="muted">(${esc(t.ref)})</span>` : ''}</td>
    <td>${t.src ? '<span class="muted">Kelola di modul asal</span>' : `<button class="btn btn-sm btn-danger" data-ctxdel="${t.id}">Hapus</button>`}</td></tr>`).join('') || '<tr><td colspan="6"><div class="empty">Belum ada transaksi kas</div></td></tr>'}</tbody></table></div>`;
  }
  VIEWS.cash = () => cashView();
  VIEWS.cash_bind = () => {
    const defAcc = S.cashAccounts[0]?.id;
    $('#cIn').onclick = () => cashTxForm('in', defAcc);
    $('#cOut').onclick = () => cashTxForm('out', defAcc);
    $('#cTrf').onclick = () => cashTxForm('transfer', defAcc);
    $('#cAddAcc').onclick = () => cashAccForm({});
    $$('#view [data-cacc]').forEach(b => b.onclick = () => cashAccForm(S.cashAccounts.find(a => a.id === b.dataset.cacc)));
    $$('#view [data-cadel]').forEach(b => b.onclick = () => {
      const id = b.dataset.cadel;
      if (S.cashTx.some(t => t.accountId === id || t.toAccountId === id)) return toast('Akun masih memiliki transaksi — hapus/pindahkan transaksinya dulu (mutasi otomatis dihapus lewat modul asalnya)', true);
      if (confirm('Hapus akun bank ini?')) { S.cashAccounts = S.cashAccounts.filter(a => a.id !== id); save(); go(CUR); toast('Akun bank dihapus'); }
    });
    $$('#view [data-ctxdel]').forEach(b => b.onclick = () => { if (confirm('Hapus transaksi kas?')) { S.cashTx = S.cashTx.filter(t => t.id !== b.dataset.ctxdel); save(); go(CUR); } });
  };
  function cashTxForm(type, defAcc) {
    const title = type === 'in' ? 'Penerimaan Kas' : type === 'out' ? 'Pengeluaran Kas' : 'Transfer Antar Akun';
    modal(title, `
      <div class="grid g2"><div class="field"><label>Tanggal</label><input id="ct_date" type="date" value="${today()}"></div>
      <div class="field"><label>${type === 'transfer' ? 'Dari Akun' : 'Akun'}</label><select id="ct_acc">${S.cashAccounts.map(a => `<option value="${a.id}" ${a.id === defAcc ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></div></div>
      ${type === 'transfer' ? `<div class="field"><label>Ke Akun</label><select id="ct_to">${S.cashAccounts.map(a => `<option value="${a.id}" ${a.id === 'ca_kecil' && defAcc !== 'ca_kecil' ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></div>` : ''}
      <div class="field"><label>Jumlah (Rp)</label><input id="ct_amt" type="number"></div>
      <div class="grid g2"><div class="field"><label>Uraian</label><input id="ct_note" placeholder="${type === 'out' ? 'mis. BBM operasional harian' : ''}"></div>
      <div class="field"><label>No. Referensi (opsional)</label><input id="ct_ref"></div></div>
      <div class="form-actions"><button class="btn" id="mCancel">Batal</button><button class="btn btn-navy" id="mSave">Simpan</button></div>`, () => {
      $('#mCancel').onclick = closeModal;
      $('#mSave').onclick = () => {
        const amount = Number($('#ct_amt').value) || 0; if (!amount) return toast('Isi jumlah', true);
        const accountId = $('#ct_acc').value; const toAccountId = type === 'transfer' ? $('#ct_to').value : undefined;
        if (type === 'transfer' && accountId === toAccountId) return toast('Akun asal & tujuan harus berbeda', true);
        S.cashTx.push({ id: rid('ctx'), date: $('#ct_date').value, accountId, type, toAccountId, amount, note: $('#ct_note').value, ref: $('#ct_ref').value });
        save(); closeModal(); go(CUR); toast('Transaksi kas tersimpan');
      };
    });
  }
  function cashAccForm(a) {
    const isNew = !a.id;
    modal(isNew ? 'Tambah Akun Bank' : 'Atur Akun — ' + a.name, `
      <div class="field"><label>Nama Akun</label><input id="ca_name" value="${esc(a.name || '')}" placeholder="mis. Bank BRI Operasional"></div>
      ${a.type !== 'besar' ? `<div class="field"><label>Saldo Awal (Rp)</label><input id="ca_open" type="number" value="${a.opening || 0}"></div>` : `<div class="field"><label>Tambahan Saldo di Luar Omset (Rp)</label><input id="ca_open" type="number" value="${a.opening || 0}"></div>`}
      ${a.type === 'bank' || isNew ? `<div class="grid g2"><div class="field"><label>No. Rekening</label><input id="ca_rek" value="${esc(a.rekening || '')}" placeholder="mis. 1234-5678-90"></div>
      <div class="field"><label>Atas Nama</label><input id="ca_holder" value="${esc(a.holder || '')}" placeholder="mis. PT Abadi Transport Nusindo"></div></div>` : ''}
      ${a.type === 'kecil' || isNew ? `<div class="grid g2"><div class="field"><label>Budget Operasional (Rp)</label><input id="ca_budget" type="number" value="${a.budget || 0}"></div>
      <div class="field"><label>Periode Budget</label><select id="ca_period"><option value="harian" ${a.period === 'harian' ? 'selected' : ''}>Harian</option><option value="mingguan" ${a.period === 'mingguan' || isNew ? 'selected' : ''}>Mingguan</option><option value="bulanan" ${a.period === 'bulanan' ? 'selected' : ''}>Bulanan</option></select></div></div>` : ''}
      <div class="form-actions"><button class="btn" id="mCancel">Batal</button><button class="btn btn-navy" id="mSave">Simpan</button></div>`, () => {
      $('#mCancel').onclick = closeModal;
      $('#mSave').onclick = () => {
        const name = $('#ca_name').value.trim(); if (!name) return toast('Nama wajib', true);
        if (isNew) S.cashAccounts.push({ id: rid('ca'), name, type: 'bank', opening: Number($('#ca_open').value) || 0, budget: Number($('#ca_budget').value) || 0, period: $('#ca_period').value, rekening: $('#ca_rek').value.trim(), holder: $('#ca_holder').value.trim() });
        else { a.name = name; a.opening = Number($('#ca_open').value) || 0; if ($('#ca_budget')) { a.budget = Number($('#ca_budget').value) || 0; a.period = $('#ca_period').value; } if ($('#ca_rek')) { a.rekening = $('#ca_rek').value.trim(); a.holder = $('#ca_holder').value.trim(); } }
        save(); closeModal(); go(CUR); toast('Akun kas disimpan');
      };
    });
  }

  /* ===================== AUDIT & OPNAME ===================== */
  VIEWS.audit = () => {
    return `<div class="toolbar"><div class="pill">${S.audits.length} opname tercatat</div><div class="spacer"></div><button class="btn btn-navy" id="opStok">+ Opname Stok</button><button class="btn btn-navy" id="opKas">+ Opname Kas</button></div>
    <div class="tbl-wrap"><table><thead><tr><th>No.</th><th>Tanggal</th><th>Jenis</th><th>Petugas</th><th>Item</th><th>Selisih</th><th>Penyesuaian</th><th></th></tr></thead>
    <tbody>${S.audits.slice().reverse().map(a => { const diff = a.items.reduce((x, i) => x + Math.abs(i.diff), 0); return `<tr><td><strong>${esc(a.no)}</strong></td><td>${fmtDate(a.date)}</td><td>${a.type === 'stok' ? '<span class="badge b-prog">Opname Stok</span>' : '<span class="badge b-wait">Opname Kas</span>'}</td><td>${esc(a.officer)}</td><td>${a.items.length}</td><td class="money">${a.type === 'stok' ? num(diff) : rp(diff)}</td><td>${a.adjusted ? '<span class="badge b-lunas">Disesuaikan</span>' : '<span class="badge b-wait">Tidak</span>'}</td>
    <td><div class="row-actions"><button class="btn btn-sm" data-opview="${a.id}">Detail</button><button class="btn btn-sm btn-danger" data-opdel="${a.id}">Hapus</button></div></td></tr>`; }).join('') || '<tr><td colspan="8"><div class="empty">Belum ada opname/audit</div></td></tr>'}</tbody></table></div>
    <p class="muted" style="margin-top:8px">Opname membandingkan catatan sistem dengan hitungan fisik. Centang "sesuaikan" saat menyimpan agar stok/saldo kas mengikuti fisik (tercatat sebagai penyesuaian opname).</p>
    <div class="card" style="margin-top:14px"><div class="section-title">Log Status &amp; Buka Kunci (Audit)</div>
    <div class="tbl-wrap"><table><thead><tr><th>Waktu</th><th>Pengguna</th><th>Aksi</th><th>No PO / SI</th><th>Keterangan / Alasan</th></tr></thead>
    <tbody>${(S.statusLog || []).slice().reverse().map(l => `<tr><td>${new Date(l.ts).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</td><td>${esc(l.user)}</td><td>${l.action === 'buka-kunci' ? '<span class="badge b-wait">🔓 Buka Kunci</span>' : l.action === 'koreksi-status-sj' ? '<span class="badge b-prog">🛠 Koreksi SJ</span>' : l.action === 'repair-status' ? '<span class="badge b-prog">Perbaikan Data</span>' : l.action === 'fix-rekonsiliasi' ? '<span class="badge b-prog">Rekonsiliasi</span>' : '<span class="badge b-prog">Ubah Status</span>'}</td><td><strong>${esc(l.ref)}</strong></td><td><div class="clamp2">${esc(l.reason)}</div><button class="btn btn-sm btn-ghost reason-more" data-reason="${esc(l.reason)}">lihat selengkapnya</button></td></tr>`).join('') || '<tr><td colspan="5"><div class="empty">Belum ada log status</div></td></tr>'}</tbody></table></div>
    <p class="muted" style="margin-top:8px">Pesanan Selesai / Terkirim dikunci. Perubahan status mundur hanya bisa lewat Buka Kunci oleh Admin Utama dengan alasan — semuanya tercatat di sini.</p></div>`;
  };
  VIEWS.audit_bind = () => {
    $('#opStok').onclick = () => auditForm('stok');
    $('#opKas').onclick = () => auditForm('kas');
    $$('#view [data-opview]').forEach(b => b.onclick = () => auditDetail(b.dataset.opview));
    $$('#view [data-opdel]').forEach(b => b.onclick = () => { if (confirm('Hapus catatan opname? (penyesuaian yang sudah dibuat tidak dibatalkan)')) { S.audits = S.audits.filter(a => a.id !== b.dataset.opdel); save(); go('audit'); } });
    $$('#view [data-reason]').forEach(b => b.onclick = () => modal('Keterangan / Alasan Lengkap', `<p style="white-space:pre-wrap;font-size:13.5px;line-height:1.6">${esc(b.dataset.reason)}</p>`));
  };
  function auditForm(type) {
    const items = type === 'stok' ? S.stock.map(s => ({ refId: s.id, name: s.name, system: s.qty })) : S.cashAccounts.map(a => ({ refId: a.id, name: a.name, system: cashSaldo(a) }));
    if (!items.length) return toast(type === 'stok' ? 'Belum ada barang stok' : 'Belum ada akun kas', true);
    modal(type === 'stok' ? 'Opname Stok (Fisik vs Sistem)' : 'Opname Kas (Fisik vs Sistem)', `
      <div class="tbl-wrap"><table><thead><tr><th>${type === 'stok' ? 'Barang' : 'Akun'}</th><th>Sistem</th><th>Fisik</th><th>Selisih</th></tr></thead>
      <tbody>${items.map((it, ix) => `<tr><td>${esc(it.name)}</td><td class="money">${type === 'stok' ? num(it.system) : rp(it.system)}</td>
      <td><input type="number" class="opv" data-ix="${ix}" data-sys="${it.system}" value="${it.system}" style="width:110px"></td><td class="money opd" id="opd_${ix}">0</td></tr>`).join('')}</tbody></table></div>
      <div class="field" style="margin-top:10px"><label>Catatan</label><input id="op_note" placeholder="mis. opname rutin akhir bulan"></div>
      <label style="display:flex;gap:8px;align-items:center;margin:8px 0"><input type="checkbox" id="op_adj" style="width:auto"> Sesuaikan ${type === 'stok' ? 'stok' : 'saldo kas'} dengan hitungan fisik</label>
      <div class="form-actions"><button class="btn" id="mCancel">Batal</button><button class="btn btn-navy" id="mSave">Simpan Opname</button></div>`, () => {
      const upd = () => $$('.opv').forEach(inp => { const d = (Number(inp.value) || 0) - Number(inp.dataset.sys); $('#opd_' + inp.dataset.ix).textContent = type === 'stok' ? num(d) : rp(d); });
      $$('.opv').forEach(inp => inp.addEventListener('input', upd)); upd();
      $('#mCancel').onclick = closeModal;
      $('#mSave').onclick = () => {
        const rec = { id: rid('opn'), no: DB.nextNo('audit', 'OPN-'), date: today(), type, officer: USER.name, note: $('#op_note').value, adjusted: $('#op_adj').checked, items: [] };
        $$('.opv').forEach(inp => { const it = items[Number(inp.dataset.ix)]; const physical = Number(inp.value) || 0; rec.items.push({ ...it, physical, diff: physical - it.system }); });
        if (rec.adjusted) rec.items.forEach(it => {
          if (it.diff === 0) return;
          if (type === 'stok') { const s = find('stock', it.refId); if (s) s.qty = Math.max(0, it.physical); }
          else S.cashTx.push({ id: rid('ctx'), date: today(), accountId: it.refId, type: it.diff > 0 ? 'in' : 'out', amount: Math.abs(it.diff), note: 'Penyesuaian opname ' + rec.no, ref: rec.no });
        });
        S.audits.push(rec); save(); closeModal(); go('audit'); toast('Opname tersimpan' + (rec.adjusted ? ' — saldo/stok disesuaikan' : ''));
      };
    });
  }
  function auditDetail(id) {
    const a = find('audits', id);
    modal('Detail Opname ' + a.no, `
      <p>${a.type === 'stok' ? 'Opname Stok' : 'Opname Kas'} · ${fmtDate(a.date)} · Petugas: <strong>${esc(a.officer)}</strong>${a.note ? '<br>Catatan: ' + esc(a.note) : ''}</p>
      <div class="tbl-wrap"><table><thead><tr><th>Item</th><th>Sistem</th><th>Fisik</th><th>Selisih</th></tr></thead>
      <tbody>${a.items.map(it => `<tr><td>${esc(it.name)}</td><td class="money">${a.type === 'stok' ? num(it.system) : rp(it.system)}</td><td class="money">${a.type === 'stok' ? num(it.physical) : rp(it.physical)}</td><td class="money" style="color:${it.diff !== 0 ? 'var(--orange)' : 'inherit'}">${a.type === 'stok' ? num(it.diff) : rp(it.diff)}</td></tr>`).join('')}</tbody></table></div>
      <p class="muted" style="margin-top:8px">${a.adjusted ? 'Penyesuaian otomatis sudah diterapkan saat opname disimpan.' : 'Tidak ada penyesuaian otomatis.'}</p>`);
  }

  /* ===================== STOK ===================== */
  VIEWS.stock = () => `
    <div class="toolbar"><div class="spacer"></div><button class="btn btn-navy" id="addStock">+ Tambah Barang</button></div>
    <div class="tbl-wrap"><table><thead><tr><th>Barang</th><th>Satuan</th><th>Stok</th><th>Min.</th><th>Nilai</th><th></th></tr></thead>
    <tbody>${S.stock.map(s => `<tr><td><strong>${esc(s.name)}</strong></td><td>${esc(s.unit)}</td>
    <td>${num(s.qty)} ${s.qty <= s.min ? '<span class="badge b-cancel">Menipis</span>' : ''}</td><td>${num(s.min)}</td><td class="money">${rp(s.qty * s.price)}</td>
    <td><div class="row-actions"><button class="btn btn-sm" data-mv="${s.id}">± Stok</button><button class="btn btn-sm" data-edit="${s.id}">Edit</button><button class="btn btn-sm btn-danger" data-del="${s.id}">Hapus</button></div></td></tr>`).join('') || '<tr><td colspan="6"><div class="empty">Belum ada stok</div></td></tr>'}</tbody></table></div>`;
  VIEWS.stock_bind = () => {
    $('#addStock').onclick = () => stockForm();
    $$('#view [data-edit]').forEach(b => b.onclick = () => stockForm(find('stock', b.dataset.edit)));
    $$('#view [data-del]').forEach(b => b.onclick = () => { if (confirm('Hapus barang?')) { S.stock = S.stock.filter(s => s.id !== b.dataset.del); save(); go('stock'); } });
    $$('#view [data-mv]').forEach(b => b.onclick = () => moveForm(find('stock', b.dataset.mv)));
  };
  function stockForm(s = {}) { modal(!s.id ? 'Tambah Barang' : 'Edit Barang', `
    <div class="field"><label>Nama Barang</label><input id="s_name" value="${esc(s.name)}"></div>
    <div class="grid g3"><div class="field"><label>Satuan</label><input id="s_unit" value="${esc(s.unit || 'pcs')}"></div>
    <div class="field"><label>Stok</label><input id="s_qty" type="number" value="${s.qty ?? ''}"></div>
    <div class="field"><label>Stok Min.</label><input id="s_min" type="number" value="${s.min ?? 0}"></div></div>
    <div class="field"><label>Harga/Unit (nilai)</label><input id="s_price" type="number" value="${s.price || ''}"></div>
    <div class="form-actions"><button class="btn" id="mCancel">Batal</button><button class="btn btn-navy" id="mSave">Simpan</button></div>`, () => {
    $('#mCancel').onclick = closeModal;
    $('#mSave').onclick = () => { const d = { id: s.id || rid('stk'), name: $('#s_name').value, unit: $('#s_unit').value, qty: Number($('#s_qty').value) || 0, min: Number($('#s_min').value) || 0, price: Number($('#s_price').value) || 0 }; if (!d.name) return toast('Nama wajib', true); if (!s.id) S.stock.push(d); else S.stock[S.stock.findIndex(x => x.id === d.id)] = d; save(); closeModal(); go('stock'); };
  }); }
  function moveForm(s) { modal('Pergerakan Stok — ' + s.name, `
    <p class="muted">Stok saat ini: ${num(s.qty)} ${esc(s.unit)}</p>
    <div class="grid g2"><div class="field"><label>Tipe</label><select id="mv_t"><option value="in">Masuk (+)</option><option value="out">Keluar (−)</option></select></div>
    <div class="field"><label>Jumlah</label><input id="mv_q" type="number"></div></div>
    <div class="form-actions"><button class="btn" id="mCancel">Batal</button><button class="btn btn-navy" id="mSave">Simpan</button></div>`, () => {
    $('#mCancel').onclick = closeModal;
    $('#mSave').onclick = () => { const q = Number($('#mv_q').value) || 0; s.qty = Math.max(0, s.qty + ($('#mv_t').value === 'in' ? q : -q)); save(); closeModal(); go('stock'); toast('Stok diperbarui'); };
  }); }

  /* ===================== LAPORAN KEUANGAN ===================== */
  /* Periode laporan yang dipilih: bulanan (pilih bulan) atau tahunan (pilih tahun) */
  let REP = { mode: 'bulan', ym: today().slice(0, 7), year: new Date().getFullYear() };
  function reportStats() {
    const now = new Date();
    let y, mStart, mEnd, mLabel;
    if (REP.mode === 'tahun') {
      y = Number(REP.year) || now.getFullYear();
      mStart = new Date(y, 0, 1); mEnd = new Date(y + 1, 0, 1);
      mLabel = 'Tahun ' + y;
    } else {
      const [yy, mm] = (REP.ym || today().slice(0, 7)).split('-').map(Number);
      y = yy || now.getFullYear();
      mStart = new Date(y, (mm || 1) - 1, 1); mEnd = new Date(y, mm || 1, 1);
      mLabel = mStart.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
    }
    const inRange = (d, a, b) => { const t = new Date(d); return t >= a && t < b; };
    /* Pendapatan diakui saat pengiriman TERKIRIM (selesai) sebesar ongkos — sudah/belum invoice alike.
       Dalam Perjalanan TIDAK diakui sebagai pendapatan. */
    const rev = (a, b) => S.sj.filter(s => s.status === 'selesai' && inRange(s.date, a, b)).reduce((x, s) => x + (Number(s.ongkos) || 0), 0);
    const exps = (a, b) => S.expenses.filter(e => inRange(e.date, a, b)).reduce((x, e) => x + e.amount, 0);
    const rB = rev(mStart, mEnd), eB = exps(mStart, mEnd);
    const rY = S.sj.filter(s => s.status === 'selesai' && new Date(s.date).getFullYear() === y).reduce((x, s) => x + (Number(s.ongkos) || 0), 0);
    const eY = S.expenses.filter(e => new Date(e.date).getFullYear() === y).reduce((x, e) => x + e.amount, 0);
    const pphB = S.invoices.filter(i => inRange(i.date, mStart, mEnd)).reduce((x, i) => x + (i.pph23Amt || 0), 0);
    const pphY = S.invoices.filter(i => new Date(i.date).getFullYear() === y).reduce((x, i) => x + (i.pph23Amt || 0), 0);
    const byCat = {}; S.expenses.filter(e => inRange(e.date, mStart, mEnd)).forEach(e => byCat[e.category] = (byCat[e.category] || 0) + e.amount);
    const eBPendek = S.expenses.filter(e => inRange(e.date, mStart, mEnd) && expJenis(e) === 'pendek').reduce((x, e) => x + e.amount, 0);
    const eBPanjang = eB - eBPendek;
    const open = S.invoices.filter(i => i.status !== 'lunas');
    const aging = { a: 0, b: 0, c: 0 }; const t = Date.now();
    open.forEach(i => { const d = (t - new Date(i.date)) / 864e5; const v = i.total || i.amount; if (d <= 30) aging.a += v; else if (d <= 60) aging.b += v; else aging.c += v; });
    aging.total = aging.a + aging.b + aging.c;
    return { y, mLabel, mode: REP.mode, rB, eB, rY, eY, pphB, pphY, byCat, aging, eBPendek, eBPanjang };
  }
  function neraca() {
    /* Piutang Usaha = tagihan belum lunas bersih setelah PPh 23 yang dipungut (porsi PPh jadi aset Uang Muka) */
    const piutang = S.invoices.filter(i => i.status !== 'lunas').reduce((a, b) => a + ((b.total || b.amount) - (b.pph23Amt || 0)), 0);
    /* Piutang Belum Ditagih = total ongkos TERKIRIM − yang sudah di-invoice.
       SJ yang sudah punya invoice (tertaut sjIds ATAU No SJ/SI di ref invoice) dikeluarkan.
       Dalam Perjalanan tidak termasuk. */
    const piutangBelum = S.sj.filter(s => s.status === 'selesai' && !sjIsInvoiced(s)).reduce((a, s) => a + (Number(s.ongkos) || 0), 0);
    const persediaan = S.stock.reduce((a, b) => a + b.qty * b.price, 0);
    /* Uang Muka PPh 23 = PPh yang dipungut dari SEMUA invoice yang sudah diterbitkan */
    const pphMuka = S.invoices.reduce((a, b) => a + (b.pph23Amt || 0), 0);
    const ppnHutang = S.invoices.reduce((a, b) => a + (b.ppnAmt || 0), 0);
    const cost = S.assets.reduce((a, b) => a + b.cost, 0);
    const dep = S.assets.reduce((a, b) => a + assetDep(b), 0);
    const hutBank = S.debts.filter(d => d.kind === 'bank').reduce((a, b) => a + debtSisa(b), 0);
    const hutNonBank = S.debts.filter(d => d.kind === 'nonbank').reduce((a, b) => a + debtSisa(b), 0);
    const hutPanjang = S.debts.filter(d => d.kind !== 'bank' && d.kind !== 'nonbank').reduce((a, b) => a + debtSisa(b), 0);
    const expAll = S.expenses.reduce((a, b) => a + b.amount, 0);
    /* Biaya dibayar dari pinjaman TIDAK memotong kas; hanya biaya bersumber kas yang memotong */
    const expKas = S.expenses.filter(e => e.srcKind === 'kas').reduce((a, b) => a + b.amount, 0);
    const loanDrawn = S.expenses.filter(e => e.srcKind !== 'kas').reduce((a, b) => a + b.amount, 0);
    const revAll = S.sj.filter(s => s.status === 'selesai').reduce((a, s) => a + (Number(s.ongkos) || 0), 0);
    const manualNet = S.cashTx.filter(t => !t.src).reduce((a, t) => a + (t.type === 'in' ? t.amount : t.type === 'out' ? -t.amount : 0), 0);
    const kas = (S.finance.kasAwal || 0) + S.payments.reduce((a, b) => a + b.amount, 0) + (S.debts.reduce((a, b) => a + b.principal, 0) - loanDrawn) - expKas - cost - S.debts.reduce((a, b) => a + (b.paid || 0), 0) + manualNet;
    const modal = S.finance.modal || 0;
    const laba = revAll - expAll - dep;
    const asetLancar = kas + piutang + piutangBelum + persediaan + pphMuka;
    const asetTetap = cost - dep;
    const totalAset = asetLancar + asetTetap;
    const liab = hutBank + hutNonBank + hutPanjang + ppnHutang;
    const ekuitas = modal + laba;
    return { kas, piutang, piutangBelum, persediaan, pphMuka, cost, dep, asetTetap, asetLancar, totalAset, hutBank, hutNonBank, hutPanjang, ppnHutang, liab, modal, laba, ekuitas, selisih: totalAset - liab - ekuitas };
  }
  VIEWS.reports = () => {
    const { y, mLabel, mode, rB, eB, rY, eY, pphB, pphY, byCat, aging, eBPendek, eBPanjang } = reportStats();
    const n = neraca();
    return `<div class="toolbar" style="flex-wrap:wrap">
      <div class="field" style="margin:0"><label style="font-size:11px">Jenis Laporan</label><select id="repMode" style="width:auto"><option value="bulan" ${mode !== 'tahun' ? 'selected' : ''}>Bulanan</option><option value="tahun" ${mode === 'tahun' ? 'selected' : ''}>Tahunan</option></select></div>
      ${mode === 'tahun'
        ? `<div class="field" style="margin:0"><label style="font-size:11px">Tahun</label><input id="repYear" type="number" min="2000" max="2100" value="${y}" style="width:110px"></div>`
        : `<div class="field" style="margin:0"><label style="font-size:11px">Bulan</label><input id="repYm" type="month" value="${REP.ym}" style="width:auto"></div>`}
      <div class="spacer"></div><button class="btn btn-navy" id="repPdf">🖨 Cetak / PDF</button><button class="btn btn-navy" id="repXls">⬇ Download Excel</button></div>
    <div class="grid g2">
      <div class="card"><div class="section-title">Laporan Laba Rugi — ${mLabel}</div>
        <table><tr><td>Pendapatan Jasa Kirim (DPP — diakui saat Terkirim)</td><td class="money right">${rp(rB)}</td></tr>
        <tr><td>Beban Operasional</td><td class="money right">(${rp(eB)})</td></tr>
        <tr><td class="muted">— Beban Jangka Pendek</td><td class="money right muted">(${rp(eBPendek)})</td></tr>
        <tr><td class="muted">— Beban Jangka Panjang</td><td class="money right muted">(${rp(eBPanjang)})</td></tr>
        <tr><td><strong>Laba / (Rugi)</strong></td><td class="money right"><strong>${rp(rB - eB)}</strong></td></tr>
        <tr><td class="muted">PPh 23 dipungut periode ini</td><td class="money right muted">${rp(pphB)}</td></tr></table></div>
      ${mode === 'tahun' ? '' : `<div class="card"><div class="section-title">Tahun ${y} (setahun penuh)</div>
        <table><tr><td>Total Omzet (DPP)</td><td class="money right">${rp(rY)}</td></tr>
        <tr><td>Total Beban</td><td class="money right">(${rp(eY)})</td></tr>
        <tr><td><strong>Laba Kotor</strong></td><td class="money right"><strong>${rp(rY - eY)}</strong></td></tr>
        <tr><td class="muted">PPh 23 dipungut tahun ini</td><td class="money right muted">${rp(pphY)}</td></tr></table></div>`}
    </div>
    <div class="card" style="margin-top:14px"><div class="section-title">Umur Piutang (Belum Lunas)</div>
      <table><tr><td>1–30 hari</td><td class="money right">${rp(aging.a)}</td></tr><tr><td>31–60 hari</td><td class="money right">${rp(aging.b)}</td></tr><tr><td>&gt;60 hari</td><td class="money right">${rp(aging.c)}</td></tr><tr><td><strong>Total Piutang</strong></td><td class="money right"><strong>${rp(aging.total)}</strong></td></tr></table>
    </div>
    <div class="card" style="margin-top:14px"><div class="section-title">Rincian Beban — ${mLabel}</div>
      <table>${Object.entries(byCat).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="money right">${rp(v)}</td></tr>`).join('') || '<tr><td class="muted">Tidak ada</td></tr>'}</table></div>
    <div class="card" style="margin-top:14px"><div class="section-title">Neraca (Posisi Keuangan)</div>
      <div class="grid g2">
        <table>
          <tr><td colspan="2"><strong>ASET LANCAR</strong></td></tr>
          <tr><td>Kas &amp; Bank</td><td class="money right">${rp(n.kas)}</td></tr>
          <tr><td>Piutang Usaha</td><td class="money right">${rp(n.piutang)}</td></tr>
          <tr><td>Piutang Belum Ditagih</td><td class="money right">${rp(n.piutangBelum)}</td></tr>
          <tr><td>Persediaan</td><td class="money right">${rp(n.persediaan)}</td></tr>
          <tr><td>Uang Muka PPh 23</td><td class="money right">${rp(n.pphMuka)}</td></tr>
          <tr><td colspan="2" style="padding-top:6px"><strong>ASET TETAP</strong></td></tr>
          <tr><td>Inventaris &amp; Aset (perolehan)</td><td class="money right">${rp(n.cost)}</td></tr>
          <tr><td>Akum. Penyusutan</td><td class="money right">(${rp(n.dep)})</td></tr>
          <tr><td><strong>TOTAL ASET</strong></td><td class="money right"><strong>${rp(n.totalAset)}</strong></td></tr>
        </table>
        <table>
          <tr><td colspan="2"><strong>LIABILITAS</strong></td></tr>
          <tr><td>Hutang Bank</td><td class="money right">${rp(n.hutBank)}</td></tr>
          <tr><td>Pinjaman Non-Bank</td><td class="money right">${rp(n.hutNonBank)}</td></tr>
          <tr><td>Hutang Jangka Panjang</td><td class="money right">${rp(n.hutPanjang)}</td></tr>
          <tr><td>Hutang PPN (PPN Keluaran)</td><td class="money right">${rp(n.ppnHutang)}</td></tr>
          <tr><td colspan="2" style="padding-top:6px"><strong>EKUITAS</strong></td></tr>
          <tr><td>Modal Disetor</td><td class="money right">${rp(n.modal)}</td></tr>
          <tr><td>Laba Berjalan (setelah penyusutan)</td><td class="money right">${rp(n.laba)}</td></tr>
          <tr><td><strong>TOTAL LIABILITAS &amp; EKUITAS</strong></td><td class="money right"><strong>${rp(n.liab + n.ekuitas)}</strong></td></tr>
        </table>
      </div>
      ${n.selisih !== 0 ? `<p class="muted" style="margin-top:8px">Selisih pembukuan: <strong>${rp(n.selisih)}</strong> — sesuaikan <em>Modal Disetor / Saldo Kas Awal</em> di Pengaturan → Modal &amp; Kas agar neraca seimbang.</p>` : '<p class="muted" style="margin-top:8px">Neraca seimbang ✓</p>'}
    </div>`;
  };
  VIEWS.reports_bind = () => {
    $('#repPdf').onclick = printReport;
    $('#repXls').onclick = exportExcel;
    $('#repMode').onchange = () => { REP.mode = $('#repMode').value; go('reports'); };
    const ym = $('#repYm'); if (ym) ym.onchange = () => { REP.ym = ym.value || today().slice(0, 7); go('reports'); };
    const yr = $('#repYear'); if (yr) yr.onchange = () => { REP.year = Number(yr.value) || new Date().getFullYear(); go('reports'); };
  };
  /* ===== Laporan Piutang (v58) — boleh untuk Admin Terbatas; TANPA laba/biaya ===== */
  VIEWS.piutang = () => {
    const open = S.invoices.filter(i => i.status !== 'lunas' && i.status !== 'batal');
    const total = open.reduce((a, i) => a + (Number(i.total || i.amount) || 0), 0);
    const t = Date.now();
    const overdue = open.filter(i => i.due && new Date(i.due).getTime() < t);
    const overdueVal = overdue.reduce((a, i) => a + (Number(i.total || i.amount) || 0), 0);
    const rows = open.slice().sort((a, b) => String(a.due || a.date).localeCompare(String(b.due || b.date))).map(i => {
      const age = Math.floor((t - new Date(i.date)) / 864e5);
      const jt = i.due ? Math.floor((t - new Date(i.due)) / 864e5) : null;
      const late = jt !== null && jt > 0;
      return `<tr class="rise"><td><strong>${esc(i.no)}</strong></td><td>${fmtDate(i.date)}</td><td>${esc(custName(i.customerId))}</td><td>${i.due ? fmtDate(i.due) : '-'}</td><td>${age} hari</td><td>${late ? `<span class="badge b-cancel">Telat ${jt} hari</span>` : '<span class="badge b-wait">Belum JT</span>'}</td><td class="money">${rp(i.total || i.amount)}</td><td>${payBadge(i)}</td></tr>`;
    }).join('');
    return `<div class="toolbar" style="flex-wrap:wrap"><div class="pill">Piutang Belum Lunas: <strong>${rp(total)}</strong></div><div class="pill" style="border-color:var(--orange);color:var(--orange)">Jatuh Tempo: <strong>${rp(overdueVal)}</strong> (${overdue.length} invoice)</div><div class="spacer"></div><div class="pill">${open.length} invoice terbuka</div></div>
    <div class="tbl-wrap gf-wrap gf-scroll-all gf-wrap-mobile"><table class="gf-table tbl-mobile"><thead><tr><th>No Invoice</th><th>Tanggal</th><th>Pelanggan</th><th>Jatuh Tempo</th><th>Umur</th><th>Status JT</th><th class="r">Tagihan</th><th>Bayar</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="8"><div class="empty">Tidak ada piutang terbuka.</div></td></tr>'}</tbody></table></div>`;
  };
  VIEWS.piutang_bind = () => {};
  /* ===== Catatan Aktivitas (v58) — HANYA Owner. Siapa/kapan/data apa/nilai sebelum & sesudah.
     Log dihasilkan SERVER (tahan utak-atik); klien tidak bisa menulis/menghapus. ===== */
  const ACT_BADGE = { tambah: '<span class="badge b-done">＋ Tambah</span>', edit: '<span class="badge b-prog">✎ Edit</span>', batal: '<span class="badge b-cancel">⛔ Batal</span>', hapus: '<span class="badge b-cancel">🗑 Hapus</span>', 'terima-pembayaran': '<span class="badge b-lunas">💰 Terima Pembayaran</span>', 'reset-pin': '<span class="badge b-wait">🔑 Reset PIN</span>', 'edit-user': '<span class="badge b-prog">✎ Edit Pengguna</span>', 'tambah-user': '<span class="badge b-done">＋ Tambah Pengguna</span>', 'hapus-user': '<span class="badge b-cancel">🗑 Hapus Pengguna</span>', nonaktifkan: '<span class="badge b-cancel">⛔ Nonaktifkan</span>', aktifkan: '<span class="badge b-done">✅ Aktifkan</span>', 'chat-dimulai': '<span class="badge b-prog">💬 Chat Dimulai</span>', 'sensor-nomor': '<span class="badge b-wait">🛡 Sensor Nomor</span>' };
  /* v59: Catatan Aktivitas bahasa manusia — hanya field yang berubah, bukan JSON mentah. */
  const ACT_FIELD = { name: 'Nama', status: 'Status', amount: 'Nilai', total: 'Total', phone: 'HP', note: 'Uraian', category: 'Kategori', date: 'Tanggal', dest: 'Tujuan', origin: 'Asal', active: 'Status Akun', pin: 'PIN', role: 'Peran', username: 'Nama Akun', ongkos: 'Ongkos', creditor: 'Kreditur', principal: 'Pokok Pinjaman', paid: 'Sudah Dibayar', plate: 'Plat', sjId: 'Trip/SJ', jenis: 'Jenis Beban', cancelReason: 'Alasan Batal', company: 'Perusahaan', address: 'Alamat', npwp: 'NPWP', price: 'Ongkos Standar', qty: 'Berat', armada: 'Armada', customerId: 'Pelanggan', driverName: 'Driver', due: 'Jatuh Tempo' };
  const ACT_SKIP = new Set(['id', 'no', 'createdBy', 'createdByName', 'createdAt', 'cancelledBy', 'cancelledAt', 'unlockReason', 'unlockBy', 'unlockAt', 'batal']);
  const ACT_MONEY = new Set(['amount', 'total', 'ongkos', 'principal', 'paid', 'price']);
  const actVal = (k, v, coll) => {
    if (v === undefined || v === null || v === '') return '(kosong)';
    if (k === 'pin') return '••••';
    if (k === 'active') return v === false ? 'Nonaktif' : 'Aktif';
    if (k === 'status') { const m = coll === 'invoices' ? invStatus : coll === 'sj' ? STATUS.sj : coll === 'orders' ? STATUS.order : coll === 'dispatches' ? STATUS.disp : null; return m && m[v] ? m[v][0] : String(v); }
    if (k === 'role') return roleLabel(v);
    if (k === 'sjId') { const s = find('sj', v); return s ? s.no : String(v); }
    if (k === 'customerId') return custName(v);
    if (ACT_MONEY.has(k)) return rp(v);
    return String(v);
  };
  const actSide = (obj, coll, keys) => {
    if (!obj) return '<span class="muted">—</span>';
    const ks = (keys || Object.keys(obj)).filter(k => !ACT_SKIP.has(k)).slice(0, 6);
    return ks.map(k => `<div>${esc(ACT_FIELD[k] || k)}: <strong>${esc(actVal(k, obj[k], coll))}</strong></div>`).join('') || '<span class="muted">—</span>';
  };
  const actChanged = (l) => (l.before && l.after) ? [...new Set([...Object.keys(l.before), ...Object.keys(l.after)])].filter(k => !ACT_SKIP.has(k) && JSON.stringify(l.before[k]) !== JSON.stringify(l.after[k])) : null;
  VIEWS.activity = () => {
    const logs = (S.statusLog || []).filter(l => l.kind === 'activity').slice().reverse();
    return `<div class="toolbar"><div class="pill">Catatan Aktivitas — ${logs.length} perubahan tercatat</div><div class="spacer"></div><div class="pill muted">Dicatat otomatis oleh server · hanya Owner</div></div>
    <div class="tbl-wrap gf-wrap gf-scroll-all gf-wrap-mobile"><table class="gf-table tbl-mobile"><thead><tr><th>Waktu</th><th>Pengguna</th><th>Aksi</th><th>Data</th><th>Sebelum</th><th>Sesudah</th><th>Alasan</th></tr></thead>
    <tbody>${logs.map(l => { const ch = actChanged(l); const isChat = l.coll === 'chat'; const bCell = isChat ? '<span class="muted">—</span>' : l.action === 'reset-pin' ? 'PIN: ••••' : (l.before == null ? '<span class="muted">(baru)</span>' : actSide(l.before, l.coll, ch)); const aCell = isChat ? '<span class="muted">—</span>' : l.action === 'reset-pin' ? 'PIN: •••• (direset)' : (l.after == null ? '<span class="muted">(dihapus)</span>' : actSide(l.after, l.coll, ch)); return `<tr class="rise"><td>${new Date(l.ts).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</td><td>${esc(l.user)}</td><td>${ACT_BADGE[l.action] || esc(l.action)}</td><td><strong>${esc(l.collLabel || l.coll)}</strong><br><span class="muted">${esc(l.ref)}</span></td><td>${bCell}</td><td>${aCell}</td><td><div class="clamp2">${esc(l.reason || '-')}</div></td></tr>`; }).join('') || '<tr><td colspan="7"><div class="empty">Belum ada aktivitas tercatat.</div></td></tr>'}</tbody></table></div>`;
  };
  VIEWS.activity_bind = () => {};
  async function printReport() {
    const st = reportStats(); const c = S.company;
    const row = (l, v, b) => `<tr><td>${b ? '<strong>' + l + '</strong>' : l}</td><td class="right">${b ? '<strong>' + rp(v) + '</strong>' : rp(v)}</td></tr>`;
    $('#printArea').innerHTML = `<div class="sj-doc">
      <div class="sj-head"><img class="print-logo" src="icons/logo-atn.jpg" alt=""><div><div class="co">${esc(c.name)}</div><div class="addr">${esc(c.address)}<br>Telp/HP: ${esc(c.phone)} · ${esc(c.website)} · NPWP: ${esc(c.npwp)}</div></div></div>
      <div class="sj-title">LAPORAN KEUANGAN ${st.mode === 'tahun' ? 'TAHUNAN' : 'BULANAN'}</div>
      <div class="sj-meta"><div>Periode: <strong>${st.mLabel}</strong>${st.mode === 'tahun' ? '' : ' &amp; Tahun ' + st.y}</div><div>Dicetak: ${fmtDate(today())}</div></div>
      <table class="sj-table"><tr><th colspan="2">Laba Rugi — ${st.mLabel}</th></tr>
      ${row('Pendapatan Jasa Kirim (DPP — diakui saat Terkirim)', st.rB)}${row('Beban Operasional', -st.eB)}${row('— Beban Jangka Pendek', -st.eBPendek)}${row('— Beban Jangka Panjang', -st.eBPanjang)}${row('Laba / (Rugi)', st.rB - st.eB, true)}${row('PPh 23 dipungut periode ini', st.pphB)}</table>
      ${st.mode === 'tahun' ? '' : `<table class="sj-table" style="margin-top:10px"><tr><th colspan="2">Tahun ${st.y} (setahun penuh)</th></tr>
      ${row('Total Omzet (DPP)', st.rY)}${row('Total Beban', -st.eY)}${row('Laba Kotor', st.rY - st.eY, true)}${row('PPh 23 dipungut tahun ini', st.pphY)}</table>`}
      <table class="sj-table" style="margin-top:10px"><tr><th colspan="2">Umur Piutang (Belum Lunas)</th></tr>
      ${row('1–30 hari', st.aging.a)}${row('31–60 hari', st.aging.b)}${row('>60 hari', st.aging.c)}${row('Total Piutang', st.aging.total, true)}</table>
      <table class="sj-table" style="margin-top:10px"><tr><th colspan="2">Rincian Beban — ${st.mLabel}</th></tr>
      ${Object.entries(st.byCat).map(([k, v]) => row(esc(k), v)).join('') || '<tr><td colspan="2">Tidak ada</td></tr>'}</table>
      ${(() => { const n = neraca(); return `<table class="sj-table" style="margin-top:10px"><tr><th colspan="2">NERACA — ASET</th></tr>
      ${row('Kas & Bank', n.kas)}${row('Piutang Usaha', n.piutang)}${row('Piutang Belum Ditagih', n.piutangBelum)}${row('Persediaan', n.persediaan)}${row('Uang Muka PPh 23', n.pphMuka)}${row('Inventaris & Aset (perolehan)', n.cost)}${row('Akum. Penyusutan', -n.dep)}${row('TOTAL ASET', n.totalAset, true)}</table>
      <table class="sj-table" style="margin-top:10px"><tr><th colspan="2">NERACA — LIABILITAS & EKUITAS</th></tr>
      ${row('Hutang Bank', n.hutBank)}${row('Pinjaman Non-Bank', n.hutNonBank)}${row('Hutang Jangka Panjang', n.hutPanjang)}${row('Hutang PPN (PPN Keluaran)', n.ppnHutang)}${row('Modal Disetor', n.modal)}${row('Laba Berjalan (setelah penyusutan)', n.laba)}${row('TOTAL LIABILITAS & EKUITAS', n.liab + n.ekuitas, true)}
      ${n.selisih !== 0 ? row('Selisih pembukuan (sesuaikan Modal/Kas Awal)', n.selisih) : ''}</table>`; })()}
      <div class="sj-sign"><div class="box">Mengetahui<div class="line">(        )</div></div><div class="box">Dibuat oleh<div class="line">${esc(USER.name)}</div></div></div></div>`;
    const _im = $('#printArea .print-logo'); if (_im && !_im.complete) await new Promise(r => { _im.onload = _im.onerror = r; });
    window.print();
  }
  function exportExcel() {
    const st = reportStats();
    const wb = XLSX.utils.book_new();
    const add = (name, aoa) => { const ws = XLSX.utils.aoa_to_sheet(aoa); ws['!cols'] = aoa[0].map((_, ci) => ({ wch: Math.min(40, Math.max(12, ...aoa.map(r => String(r[ci] ?? '').length + 2))) })); XLSX.utils.book_append_sheet(wb, ws, name); };
    add('Ringkasan', [
      [S.company.name], ['Laporan Keuangan ' + (st.mode === 'tahun' ? 'Tahunan' : 'Bulanan'), st.mLabel + (st.mode === 'tahun' ? '' : ' & Tahun ' + st.y)], ['Dicetak', today()], [],
      ['LABA RUGI — ' + st.mLabel.toUpperCase()],
      ['Pendapatan Jasa Kirim (DPP — diakui saat Terkirim)', st.rB], ['Beban Operasional', st.eB], ['— Beban Jangka Pendek', st.eBPendek], ['— Beban Jangka Panjang', st.eBPanjang], ['Laba / (Rugi)', st.rB - st.eB], ['PPh 23 dipungut', st.pphB], [],
      ...(st.mode === 'tahun' ? [] : [
        ['TAHUN ' + st.y + ' (SETAHUN PENUH)'],
        ['Total Omzet (DPP)', st.rY], ['Total Beban', st.eY], ['Laba Kotor', st.rY - st.eY], ['PPh 23 dipungut', st.pphY], []
      ]),
      ['UMUR PIUTANG (BELUM LUNAS)'],
      ['1–30 hari', st.aging.a], ['31–60 hari', st.aging.b], ['>60 hari', st.aging.c], ['Total Piutang', st.aging.total], [],
      ['RINCIAN BEBAN — ' + st.mLabel.toUpperCase()],
      ...Object.entries(st.byCat)
    ]);
    add('Invoice', [
      ['No. Invoice', 'Tanggal', 'Jatuh Tempo', 'Pelanggan', 'Ref SJ/PO', 'SJ Terkait', 'Uraian', 'DPP', 'PPN', 'PPh 23', 'Total Tagihan', 'Status', 'Tgl Bayar', 'Ref Pembayaran', 'Rekening Penerima'],
      ...S.invoices.map(i => [i.no, i.date, i.due || '', custName(i.customerId), i.ref || '', (i.sjIds || []).map(x => find('sj', x)?.no || '').filter(Boolean).join(', '), i.desc || '', i.amount, i.ppnAmt || 0, i.pph23Amt || 0, i.total || i.amount, i.status, i.paidAt || '', i.payRef || '', (find('cashAccounts', i.bankAccId) || {}).rekening || ''])
    ]);
    add('Pembayaran', [
      ['No. Pembayaran', 'Tgl Bayar', 'No. Invoice', 'Pelanggan', 'Jumlah Diterima', 'Metode', 'Kode Referensi / Bukti', 'Catatan'],
      ...S.payments.map(p => { const i = find('invoices', p.invoiceId) || {}; return [p.no, p.date, i.no || '', custName(i.customerId), p.amount, p.method, p.ref, p.note || '']; })
    ]);
    add('Biaya Operasional', [
      ['No.', 'Tanggal', 'Kategori', 'Jenis Beban', 'Jumlah', 'Catatan'],
      ...S.expenses.map(e => [e.no, e.date, e.category, expJenis(e) === 'panjang' ? 'Jangka Panjang' : 'Jangka Pendek', e.amount, e.note || ''])
    ]);
    add('Aset & Inventaris', [
      ['Nama', 'Jenis', 'Tgl Perolehan', 'Nilai Perolehan', 'Masa Manfaat (thn)', 'Akum. Penyusutan', 'Nilai Buku'],
      ...S.assets.map(a => [a.name, a.kind === 'aset' ? 'Aset Tetap' : 'Inventaris', a.date, a.cost, a.kind === 'aset' ? a.life : 0, assetDep(a), a.cost - assetDep(a)])
    ]);
    add('Hutang', [
      ['Kreditur', 'Jenis', 'Keterangan', 'Tgl Pinjam', 'Jatuh Tempo', 'Pokok', 'Dibayar', 'Sisa'],
      ...S.debts.map(d => [d.creditor, debtKindLabel(d.kind), d.desc || '', d.date, d.dueDate || '', d.principal, d.paid || 0, debtSisa(d)])
    ]);
    add('Kas & Bank', [
      ['Akun', 'Jenis', 'Saldo', 'Budget', 'Periode Budget', 'Terpakai Periode Ini'],
      ...S.cashAccounts.map(a => [a.name, a.type === 'besar' ? 'Kas Besar (Omset)' : a.type === 'kecil' ? 'Kas Kecil' : 'Bank', cashSaldo(a), a.budget || 0, periodLabel[a.period] || '-', a.type === 'kecil' ? cashUsed(a) : 0])
    ]);
    add('Transaksi Kas', [
      ['Tanggal', 'Akun', 'Jenis', 'Ke Akun', 'Jumlah', 'Uraian', 'Referensi', 'Sumber'],
      ...S.cashTx.map(t => [t.date, cashAccName(t.accountId), t.type === 'in' ? 'Masuk' : t.type === 'out' ? 'Keluar' : 'Transfer', t.toAccountId ? cashAccName(t.toAccountId) : '', t.amount, t.note || '', t.ref || '', t.src === 'payment' ? 'Otomatis: Invoice' : t.src === 'expense' ? 'Otomatis: Biaya' : t.src === 'debt' ? (t.type === 'in' ? 'Otomatis: Pinjaman Masuk' : 'Otomatis: Angsuran Hutang') : 'Manual'])
    ]);
    add('Opname & Audit', [
      ['No.', 'Tanggal', 'Jenis', 'Petugas', 'Item', 'Sistem', 'Fisik', 'Selisih', 'Disesuaikan', 'Catatan'],
      ...S.audits.flatMap(a => a.items.map(it => [a.no, a.date, a.type === 'stok' ? 'Opname Stok' : 'Opname Kas', a.officer, it.name, it.system, it.physical, it.diff, a.adjusted ? 'Ya' : 'Tidak', a.note || '']))
    ]);
    const n = neraca();
    add('Neraca', [
      ['NERACA — Posisi Keuangan', today()], [],
      ['ASET LANCAR'], ['Kas & Bank', n.kas], ['Piutang Usaha', n.piutang], ['Piutang Belum Ditagih', n.piutangBelum], ['Persediaan', n.persediaan], ['Uang Muka PPh 23', n.pphMuka], [],
      ['ASET TETAP'], ['Inventaris & Aset (perolehan)', n.cost], ['Akum. Penyusutan', -n.dep], [],
      ['TOTAL ASET', n.totalAset], [],
      ['LIABILITAS'], ['Hutang Bank', n.hutBank], ['Pinjaman Non-Bank', n.hutNonBank], ['Hutang Jangka Panjang', n.hutPanjang], ['Hutang PPN (PPN Keluaran)', n.ppnHutang], [],
      ['EKUITAS'], ['Modal Disetor', n.modal], ['Laba Berjalan (setelah penyusutan)', n.laba], [],
      ['TOTAL LIABILITAS & EKUITAS', n.liab + n.ekuitas],
      ['Selisih pembukuan', n.selisih]
    ]);
    add('Piutang', [
      ['No. Invoice', 'Tanggal', 'Pelanggan', 'Umur (hari)', 'Total Tagihan', 'Status'],
      ...S.invoices.filter(i => i.status !== 'lunas').map(i => [i.no, i.date, custName(i.customerId), Math.floor((Date.now() - new Date(i.date)) / 864e5), i.total || i.amount, i.status])
    ]);
    XLSX.writeFile(wb, 'laporan-keuangan-' + (st.mode === 'tahun' ? 'tahun-' + st.y : 'bulan-' + REP.ym) + '.xlsx');
    toast('File Excel diunduh');
  }

  /* ===================== ARMADA & PELANGGAN RINGKAS (tampilan saja — data beku) ===================== */
  const VEH_STATUS = { tersedia: ['Tersedia', 'b-tersedia'], jalan: ['Dalam Perjalanan', 'b-prog'], perawatan: ['Perawatan', 'b-wait'] };
  /* Status dibaca dari data asli; bila tidak ada field status, diturunkan dari pengiriman aktif (tanpa menulis apa pun) */
  function vehStatus(v) {
    const st = norm(v.status);
    if (st === 'perawatan' || st === 'maintenance' || st === 'service') return 'perawatan';
    if (st === 'jalan' || st === 'dalam perjalanan' || st === 'dalam_perjalanan') return 'jalan';
    if (st === 'tersedia' || st === 'available') return 'tersedia';
    const onTrip = S.dispatches.some(d => d.vehicleId === v.id && d.status !== 'selesai' && d.status !== 'batal') || S.sj.some(s => s.status !== 'selesai' && s.status !== 'batal' && v.plate && norm(s.plate) === norm(v.plate));
    return onTrip ? 'jalan' : 'tersedia';
  }
  function vehDriver(v) {
    if (v.driverName) return v.driverName;
    const u = S.users.find(x => x.role === 'driver' && x.vehicleId === v.id);
    if (u) return u.name;
    const s = S.sj.find(x => x.status !== 'selesai' && x.status !== 'batal' && v.plate && norm(x.plate) === norm(v.plate));
    return (s && s.driverName) || '-';
  }
  function vehTon(v) {
    if (v.capacity != null && v.capacity !== '') return v.capacity;
    if (v.maxTon != null && v.maxTon !== '') return v.maxTon;
    if (v.muatan != null && v.muatan !== '') return v.muatan;
    const a = (S.armadaTypes || []).find(x => norm(v.type).includes(norm(x.code)));
    return a ? a.maxTon : '';
  }
  const armadaRows = () => S.vehicles.map(v => ({ v, name: v.name || v.plate, status: vehStatus(v), driver: vehDriver(v), ton: vehTon(v) }));
  function armadaFiltered() {
    const q = norm(ARM.q);
    return armadaRows().filter(r => (ARM.filter === 'semua' || r.status === ARM.filter) && (!q || norm(r.name).includes(q) || norm(r.v.plate).includes(q) || norm(r.driver).includes(q)));
  }
  const pelTotal = (c) => S.sj.filter(s => s.customerId === c.id && s.status !== 'batal').length;
  function shortAddr(a) {
    const s = String(a || '').trim(); if (!s) return '-';
    const parts = s.split(',').map(x => x.trim()).filter(Boolean);
    if (parts.length >= 2) return parts[0] + ', ' + parts[1];
    return s.length > 32 ? s.slice(0, 32) + '…' : s;
  }
  const pelRows = () => S.customers.map(c => ({ c, company: c.company || c.name, total: pelTotal(c), short: shortAddr(c.address) }));
  function pelFiltered() { const q = norm(PEL.q); return pelRows().filter(r => !q || norm(r.c.name).includes(q) || norm(r.company).includes(q) || norm(r.c.phone).includes(q)); }
  function pagerHtml(page, pages, attr) {
    if (pages <= 1) return '';
    let h = '<div class="pager">';
    h += `<button class="btn btn-sm" ${attr}="${page - 1}" ${page <= 1 ? 'disabled' : ''}>‹</button>`;
    for (let i = 1; i <= pages; i++) h += `<button class="btn btn-sm ${i === page ? 'pg-active' : ''}" ${attr}="${i}">${i}</button>`;
    h += `<button class="btn btn-sm" ${attr}="${page + 1}" ${page >= pages ? 'disabled' : ''}>›</button></div>`;
    return h;
  }
  const ARM = { page: 1, filter: 'semua', q: '' };
  const PEL = { page: 1, q: '' };
  const ARM_PER = 6, PEL_PER = 5;
  function armListHtml() {
    const rows = armadaFiltered();
    const pages = Math.max(1, Math.ceil(rows.length / ARM_PER));
    if (ARM.page > pages) ARM.page = pages;
    const slice = rows.slice((ARM.page - 1) * ARM_PER, ARM.page * ARM_PER);
    return `<div class="arm-grid pg-anim">${slice.map((r, i) => `
      <div class="arm-card rise" style="animation-delay:${i * 50}ms">
        <div class="arm-head"><strong>🚚 ${esc(r.name)}</strong><span class="badge ${VEH_STATUS[r.status][1]}">${VEH_STATUS[r.status][0]}</span></div>
        <div class="arm-row"><strong>${esc(r.v.plate)}</strong>${r.v.type ? ' | ' + esc(r.v.type) : ''}</div>
        <div class="arm-row">Driver: ${esc(r.driver)} | Muatan: ${r.ton !== '' ? esc(r.ton) + ' Ton' : '-'}</div>
        ${!isDriver() && r.v.ownerName ? `<div class="arm-row">Pemilik: ${esc(r.v.ownerName)}${r.v.ownerPhone ? ' · ' + esc(r.v.ownerPhone) : ''}</div>` : ''}
        <div class="arm-actions"><button class="btn btn-sm btn-navy" data-vdetail="${r.v.id}">Detail</button><button class="btn btn-sm btn-orange" data-vedit="${r.v.id}">Edit</button>${canDeleteMaster() ? `<button class="btn btn-sm btn-danger" data-vdel="${r.v.id}">Hapus</button>` : ''}</div>
      </div>`).join('') || '<div class="empty">Tidak ada armada cocok</div>'}</div>
    ${pagerHtml(ARM.page, pages, 'data-ap')}`;
  }
  VIEWS.armada = () => {
    const all = armadaRows();
    const cnt = (st) => all.filter(r => r.status === st).length;
    return `<div class="toolbar" style="flex-wrap:wrap">
      <div class="pill">Total Armada: ${all.length} | Tersedia: ${cnt('tersedia')} | Dalam Perjalanan: ${cnt('jalan')} | Perawatan: ${cnt('perawatan')}</div>
      <div class="spacer"></div><button class="btn btn-navy btn-sm" id="addVeh">+ Tambah Armada</button></div>
    <div class="toolbar" style="flex-wrap:wrap">
      <div class="chip-row" style="margin:0">${[['semua', 'Semua'], ['tersedia', 'Tersedia'], ['jalan', 'Dalam Perjalanan'], ['perawatan', 'Perawatan']].map(([f, l]) => `<button class="chip ${ARM.filter === f ? 'active' : ''}" data-af="${f}">${l}</button>`).join('')}</div>
      <div class="spacer"></div><input id="armSearch" class="search" placeholder="Search Nopol / Nama Driver…" value="${esc(ARM.q)}"></div>
    <div id="armList">${armListHtml()}</div>`;
  };
  VIEWS.armada_bind = () => {
    const rebind = () => {
      $$('#armList [data-ap]').forEach(b => b.onclick = () => { ARM.page = Number(b.dataset.ap); $('#armList').innerHTML = armListHtml(); rebind(); });
      $$('#armList [data-vdetail]').forEach(b => b.onclick = () => vehDetail(b.dataset.vdetail));
      $$('#armList [data-vedit]').forEach(b => b.onclick = () => vehForm(find('vehicles', b.dataset.vedit)));
      $$('#armList [data-vdel]').forEach(b => b.onclick = () => { const v = find('vehicles', b.dataset.vdel); if (v) deleteMaster('vehicles', v.id, 'Armada ' + (v.name || v.plate)); });
    };
    $('#addVeh').onclick = () => vehForm(null);
    $$('#view [data-af]').forEach(b => b.onclick = () => { ARM.filter = b.dataset.af; ARM.page = 1; go('armada'); });
    $('#armSearch').oninput = () => { ARM.q = $('#armSearch').value; ARM.page = 1; $('#armList').innerHTML = armListHtml(); rebind(); };
    rebind();
  };
  /* v59: Master Driver — owner boleh hapus driver yang belum dipakai di penugasan/SJ. */
  VIEWS.driver = () => {
    const drv = S.users.filter(u => u.role === 'driver');
    return `<div class="toolbar"><div class="pill">Total Driver: ${drv.length}</div><div class="spacer"></div><button class="btn btn-navy btn-sm" id="addDrv">+ Tambah Driver</button></div>
    <div class="tbl-wrap gf-wrap gf-scroll-all gf-wrap-mobile"><table class="gf-table tbl-mobile"><thead><tr><th>Nama</th><th>Nama Akun</th><th>HP</th><th>Plat</th><th>Aksi</th></tr></thead>
    <tbody>${drv.map(u => `<tr><td><strong>${esc(u.name)}</strong>${u.active === false ? ' <span class="badge b-cancel">NONAKTIF</span>' : ''}</td><td>${esc(u.username || '-')}</td><td>${esc(u.phone || '-')}</td><td>${esc(u.plate || vehPlate(u.vehicleId) || '-')}</td><td><div class="row-actions"><button class="btn btn-sm btn-orange" data-dred="${u.id}">Edit</button>${canDeleteMaster() ? `<button class="btn btn-sm btn-danger" data-drdel="${u.id}">Hapus</button>` : ''}</div></td></tr>`).join('') || '<tr><td colspan="5"><div class="empty">Belum ada driver</div></td></tr>'}</tbody></table></div>`;
  };
  VIEWS.driver_bind = () => {
    $('#addDrv').onclick = () => driverForm(null, () => go('driver'));
    $$('#view [data-dred]').forEach(b => b.onclick = () => driverForm(find('users', b.dataset.dred), () => go('driver')));
    $$('#view [data-drdel]').forEach(b => b.onclick = () => { const u = find('users', b.dataset.drdel); if (u) deleteMaster('users', u.id, 'Driver ' + u.name); });
  };
  function vehDetail(id) {
    const v = find('vehicles', id); if (!v) return;
    const r = armadaRows().find(x => x.v.id === id);
    const activeSj = S.sj.filter(s => s.status !== 'selesai' && s.status !== 'batal' && ((v.plate && norm(s.plate) === norm(v.plate)) || S.dispatches.some(d => d.id === s.dispatchId && d.vehicleId === v.id)));
    const row = (l, val) => `<tr><td style="width:40%">${l}</td><td><strong>${esc(val ?? '-')}</strong></td></tr>`;
    modal('Detail Armada — ' + (v.name || v.plate), `
      <table>${row('Nama Armada', v.name || v.plate)}${row('Nopol', v.plate)}${row('Jenis Kendaraan', v.type)}${row('Status', VEH_STATUS[r.status][0])}${row('Driver', r.driver)}${row('Muatan', r.ton !== '' ? r.ton + ' Ton' : '-')}${!isDriver() && v.ownerName ? row('Pemilik Truk', v.ownerName) : ''}${!isDriver() && v.ownerPhone ? row('No HP Pemilik', v.ownerPhone) : ''}${v.phone ? row('No. HP', v.phone) : ''}${v.note ? row('Catatan', v.note) : ''}</table>
      ${activeSj.length ? `<div class="section-title" style="margin-top:12px">Pengiriman Aktif</div><table>${activeSj.map(s => `<tr><td>${esc(s.no)}</td><td>${esc(s.origin)} → ${esc(s.dest)}</td><td>${badge(STATUS.sj, s.status)}</td></tr>`).join('')}</table>` : '<p class="muted" style="margin-top:10px">Tidak ada pengiriman aktif untuk armada ini.</p>'}
      <div class="form-actions"><button class="btn" id="mCancel">Tutup</button><button class="btn btn-orange" id="mEdit">Edit</button></div>`, () => {
      $('#mCancel').onclick = closeModal;
      $('#mEdit').onclick = () => vehForm(v);
    });
  }
  function vehForm(v) {
    const isNew = !v;
    modal(isNew ? 'Tambah Armada' : 'Edit Armada — ' + (v.name || v.plate), `
      <div class="field"><label>Nama Armada (opsional)</label><input id="v_name" value="${esc(v?.name || '')}" placeholder="mis. Truk Fuso 1"></div>
      <div class="grid g2"><div class="field"><label>Nopol *</label><input id="v_plate" value="${esc(v?.plate || '')}" placeholder="DR 1234 AB"></div>
      <div class="field"><label>Jenis Kendaraan</label><input id="v_type" value="${esc(v?.type || '')}" placeholder="CDD / CDDL / FUSO / TRONTON"></div></div>
      <div class="grid g2"><div class="field"><label>Status</label><select id="v_status">${Object.keys(VEH_STATUS).map(k => `<option value="${k}" ${(v ? vehStatus(v) : 'tersedia') === k ? 'selected' : ''}>${VEH_STATUS[k][0]}</option>`).join('')}</select></div>
      <div class="field"><label>Muatan (Ton)</label><input id="v_ton" type="number" value="${v ? vehTon(v) : ''}" placeholder="mis. 18"></div></div>
      <div class="field"><label>Nama Driver (opsional)</label><input id="v_driver" value="${esc(v?.driverName || '')}" placeholder="mis. Pak Hasan"></div>
      <div class="grid g2"><div class="field"><label>Pemilik Truk (nama saja)</label><input id="v_owner" value="${esc(v?.ownerName || '')}" list="dl_owner" placeholder="mis. H. Mahmud">${ownerDatalist()}</div>
      <div class="field"><label>No HP Pemilik (opsional)</label><input id="v_ownerphone" value="${esc(v?.ownerPhone || '')}" placeholder="08xx-xxxx-xxxx"></div></div>
      <p class="muted">Nama pemilik yang pernah diinput muncul sebagai pilihan — pakai ejaan sama karena hutang sewa dikelompokkan per nama pemilik. Kolom ini tidak terlihat akun driver.</p>
      <div class="form-actions"><button class="btn" id="mCancel">Batal</button><button class="btn btn-navy" id="mSave">Simpan</button></div>`, () => {
      $('#mCancel').onclick = closeModal;
      $('#mSave').onclick = () => {
        const p = $('#v_plate').value.trim(); if (!p) return toast('Nopol wajib', true);
        const data = { name: $('#v_name').value.trim(), plate: p, type: $('#v_type').value.trim(), status: $('#v_status').value, capacity: $('#v_ton').value !== '' ? Number($('#v_ton').value) : '', driverName: $('#v_driver').value.trim(), ownerName: $('#v_owner').value.trim(), ownerPhone: $('#v_ownerphone').value.trim() };
        if (isNew) { S.vehicles.push(Object.assign({ id: rid('v') }, data)); }
        else Object.assign(v, data);
        save(); closeModal(); go('armada'); toast(isNew ? 'Armada ditambahkan' : 'Armada disimpan');
      };
    });
  }
  function pelListHtml() {
    const rows = pelFiltered();
    const pages = Math.max(1, Math.ceil(rows.length / PEL_PER));
    if (PEL.page > pages) PEL.page = pages;
    const slice = rows.slice((PEL.page - 1) * PEL_PER, PEL.page * PEL_PER);
    return `<div class="tbl-wrap pg-anim"><table class="pel-table"><thead><tr><th>Nama Pelanggan</th><th>Perusahaan</th><th>No. Telp</th><th>Alamat Singkat</th><th>Total Pengiriman</th><th>Aksi</th></tr></thead>
      <tbody>${slice.map((r, i) => `<tr class="rise" style="animation-delay:${i * 50}ms"><td><strong>${esc(r.c.name)}</strong></td><td>${esc(r.company)}</td><td>${esc(r.c.phone || '-')}</td><td>${esc(r.short)}</td><td style="text-align:center">${r.total}x</td><td><div class="row-actions"><button class="btn btn-sm btn-navy" data-pdetail="${r.c.id}">Detail</button><button class="btn btn-sm btn-orange" data-pedit="${r.c.id}">Edit</button>${canDeleteMaster() ? `<button class="btn btn-sm btn-danger" data-pdel="${r.c.id}">Hapus</button>` : ''}</div></td></tr>`).join('') || '<tr><td colspan="6"><div class="empty">Tidak ada pelanggan cocok</div></td></tr>'}</tbody></table></div>
    ${pagerHtml(PEL.page, pages, 'data-pp')}`;
  }
  VIEWS.pelanggan = () => `<div class="toolbar" style="flex-wrap:wrap">
      <div class="pill">Total Pelanggan: ${S.customers.length}</div>
      <div class="spacer"></div><input id="pelSearch" class="search" placeholder="Search Nama / Perusahaan…" value="${esc(PEL.q)}">
      <button class="btn btn-navy btn-sm" id="addCust">+ Tambah Pelanggan</button></div>
    <div id="pelList">${pelListHtml()}</div>`;
  VIEWS.pelanggan_bind = () => {
    const rebind = () => {
      $$('#pelList [data-pp]').forEach(b => b.onclick = () => { PEL.page = Number(b.dataset.pp); $('#pelList').innerHTML = pelListHtml(); rebind(); });
      $$('#pelList [data-pdetail]').forEach(b => b.onclick = () => pelDetail(b.dataset.pdetail));
      $$('#pelList [data-pedit]').forEach(b => b.onclick = () => customerForm(null, find('customers', b.dataset.pedit)));
      $$('#pelList [data-pdel]').forEach(b => b.onclick = () => { const c = find('customers', b.dataset.pdel); if (c) deleteMaster('customers', c.id, 'Pelanggan ' + c.name); });
    };
    $('#addCust').onclick = () => customerForm();
    $('#pelSearch').oninput = () => { PEL.q = $('#pelSearch').value; PEL.page = 1; $('#pelList').innerHTML = pelListHtml(); rebind(); };
    rebind();
  };
  function pelDetail(id) {
    const c = find('customers', id); if (!c) return;
    const sjs = S.sj.filter(s => s.customerId === id && s.status !== 'batal').slice(-5).reverse();
    const row = (l, val) => `<tr><td style="width:40%">${l}</td><td><strong>${esc(val ?? '-')}</strong></td></tr>`;
    modal('Detail Pelanggan — ' + c.name, `
      <table>${row('Nama Pelanggan', c.name)}${row('Perusahaan', c.company || c.name)}${row('No. Telp', c.phone)}${row('NPWP', c.npwp)}${row('Alamat Lengkap', c.address)}${row('Total Pengiriman', pelTotal(c) + 'x')}</table>
      ${sjs.length ? `<div class="section-title" style="margin-top:12px">Pengiriman Terakhir</div><table>${sjs.map(s => `<tr><td>${esc(s.no)}</td><td>${fmtDate(s.date)}</td><td>${esc(s.dest)}</td><td>${badge(STATUS.sj, s.status)}</td></tr>`).join('')}</table>` : ''}
      <div class="form-actions"><button class="btn" id="mCancel">Tutup</button><button class="btn btn-orange" id="mEdit">Edit</button></div>`, () => {
      $('#mCancel').onclick = closeModal;
      $('#mEdit').onclick = () => customerForm(null, c);
    });
  }

  /* ===================== PENGATURAN ===================== */
  /* v66: kartu saklar Chat Pelanggan-Driver (dipakai Admin Utama & Owner). */
  function chatToggleCard() { return `<div class="card"><div class="section-title">Chat Pelanggan-Driver</div>
        <label style="display:flex;gap:10px;align-items:center;font-size:14px"><input type="checkbox" id="chatEnabled" style="width:auto" ${S.chatEnabled !== false ? 'checked' : ''}> <strong>Aktifkan chat pelanggan-driver</strong></label>
        <p class="muted" style="margin-top:8px">Bila ON, pelanggan dapat mengirim pesan ke driver lewat halaman lacak (tanpa login), dan driver/kantor dapat membalas. Nomor HP otomatis disensor. Bila OFF, chat terkunci untuk semua pengiriman (riwayat tetap dibaca). Default: ON.</p>
        <div class="pill" style="margin-top:8px;border-color:${S.chatEnabled !== false ? 'var(--ok)' : 'var(--bad)'};color:${S.chatEnabled !== false ? 'var(--ok)' : 'var(--bad)'}">Status saat ini: ${S.chatEnabled !== false ? 'ON (aktif)' : 'OFF (nonaktif)'}</div></div>`; }
  VIEWS.settings = () => {
    /* v66: Owner hanya melihat saklar Chat di Pengaturan; pengaturan sensitif tetap khusus Admin Utama. */
    if (isOwner()) return `<div class="grid g2">${chatToggleCard()}</div>`;
    return `
    <div class="grid g2">
      <div class="card"><div class="section-title">Data Perusahaan</div>
        <div class="field"><label>Nama</label><input id="c_name" value="${esc(S.company.name)}"></div>
        <div class="field"><label>NPWP</label><input id="c_npwp" value="${esc(S.company.npwp)}"></div>
        <div class="field"><label>Alamat</label><textarea id="c_addr" rows="2">${esc(S.company.address)}</textarea></div>
        <div class="grid g2"><div class="field"><label>Telepon</label><input id="c_phone" value="${esc(S.company.phone)}"></div>
        <div class="field"><label>Website</label><input id="c_web" value="${esc(S.company.website)}"></div></div>
        <div class="field"><label>Nomor WA CS (Rian) — untuk tombol "Hubungi CS" di lacak pelanggan</label><input id="c_csWa" value="${esc(S.company.csWa || '')}" placeholder="08xx-xxxx-xxxx"><div class="muted" style="margin-top:4px">Nomor HP Indonesia (08 / +628). Kosong/invalid → tombol "Hubungi CS" disembunyikan di website lacak.</div></div>
        <button class="btn btn-navy btn-sm" id="saveCo">Simpan Perusahaan</button></div>
      ${(isAdmin() || isOwner()) ? chatToggleCard() : ''}
      ${isAdmin() ? `<div class="card"><div class="section-title">Pengguna &amp; Hak Akses</div>
        <div class="tbl-wrap gf-wrap gf-scroll-all"><table class="gf-table users-table"><thead><tr><th>Nama</th><th>Peran</th><th>HP</th><th>Plat</th><th>Aksi</th></tr></thead>
        <tbody>${S.users.map(u => `<tr><td><strong>${esc(u.name)}</strong>${u.active === false ? ' <span class="badge b-cancel">NONAKTIF</span>' : ''}${u.role === 'staff' ? `<span class="sub-info">${(u.perms || []).length} modul diizinkan</span>` : ''}</td><td><span class="badge ${u.role === 'admin' || u.role === 'owner' ? 'b-prog' : u.role === 'staff' ? 'b-wait' : 'b-done'}">${roleLabel(u.role)}</span></td><td>${esc(u.phone || '-')}</td><td>${esc(vehPlate(u.vehicleId) || u.plate || '-')}</td><td><div class="row-actions">${u.role === 'driver' ? `<button class="btn btn-sm" data-dedit="${u.id}">Edit Data</button>` : ''}${(u.role === 'owner' || u.role === 'admin' || u.role === 'staff') ? `<button class="btn btn-sm btn-orange" data-uedit="${u.id}">Edit</button>` : ''}${u.role === 'staff' ? `<button class="btn btn-sm" data-perm="${u.id}">Izin</button>` : ''}${u.id !== USER.id && u.role !== 'admin' && u.role !== 'owner' ? `<button class="btn btn-sm ${u.active === false ? 'btn-navy' : 'btn-orange'}" data-utoggle="${u.id}">${u.active === false ? '✅ Aktifkan' : '⛔ Nonaktifkan'}</button><button class="btn btn-sm btn-danger" data-udel="${u.id}">Hapus</button>` : ''}</div></td></tr>`).join('')}</tbody></table></div>
        <div class="grid g2" style="margin-top:10px"><input id="u_name" placeholder="Nama pengguna"><input id="u_pin" placeholder="PIN" maxlength="6"></div>
        <div class="field" style="margin-top:8px"><label>No. HP (khusus driver — otomatis tersinkron ke Surat Jalan)</label><input id="u_phone" placeholder="08xx-xxxx-xxxx"></div>
        <div class="field" style="margin-top:8px"><label>Peran baru</label><select id="u_role"><option value="staff">Admin Terbatas (Staff — operasional saja)</option><option value="admin">Admin Utama (Bos — akses penuh)</option><option value="owner">Owner (Pemilik — lihat semua + saklar Chat)</option><option value="driver">Driver</option></select></div>
        <button class="btn btn-sm btn-navy" id="uAdd" style="margin-top:8px">+ Tambah Pengguna</button>
        <p class="muted" style="margin-top:8px">Admin 1 membuat &amp; mengatur izin Admin 2. Pembatasan ini di level aplikasi/perangkat (bukan keamanan server).</p></div>` : ''}
      <div class="card"><div class="section-title">Pelanggan</div>
        <p class="muted">${S.customers.length} pelanggan terdaftar — tampilan tabel ringkas, search &amp; detail.</p>
        <button class="btn btn-sm btn-navy" data-go="pelanggan" style="margin-top:8px">Buka Halaman Pelanggan →</button></div>
      <div class="card"><div class="section-title">Armada</div>
        <p class="muted">${S.vehicles.length} armada terdaftar — grid ringkas, filter status &amp; pagination.</p>
        <button class="btn btn-sm btn-navy" data-go="armada" style="margin-top:8px">Buka Halaman Armada →</button></div>
      <div class="card"><div class="section-title">Tujuan Pengiriman (Master)</div>
        ${(S.destinations || []).map(d => `<div class="list-item"><div><strong>${esc(d.name)}</strong>${d.price ? `<br><span class="muted">Ongkos standar: ${rp(d.price)}</span>` : ''}</div><div class="row-actions"><button class="btn btn-sm" data-tedit="${d.id}">Edit</button><button class="btn btn-sm" data-tdel="${d.id}">Hapus</button></div></div>`).join('') || '<div class="muted">Belum ada. Tambahkan tujuan pengiriman beserta ongkos standarnya.</div>'}
        <div class="grid g2" style="margin-top:10px"><input id="t_dest" placeholder="mis. Bima — Pelabuhan Sape"><input id="t_price" type="number" placeholder="Ongkos standar (Rp)"></div>
        <button class="btn btn-sm btn-navy" id="tAdd" style="margin-top:8px">+ Tambah Tujuan</button>
        <p class="muted" style="margin-top:8px">Tujuan &amp; ongkos standar otomatis terisi di Surat Jalan, Penugasan Driver, dan Invoice saat tujuan dipilih. Ongkos tetap disembunyikan dari driver.</p></div>
      <div class="card"><div class="section-title">Pajak (PPh 23)</div>
        <div class="grid g2"><div class="field"><label>Tarif PPh 23 (%)</label><input id="t_pph" type="number" value="${(S.tax && S.tax.pph23Rate) || 2}"></div>
        <div class="field"><label>Tarif PPN/PKP (%)</label><input id="t_ppn" type="number" step="0.1" value="${(S.tax && S.tax.ppnRate) || 1.1}"></div></div>
        <label style="display:flex;gap:8px;align-items:center;margin-bottom:8px"><input type="checkbox" id="t_def" style="width:auto" ${!(S.tax && S.tax.defaultPungut === false) ? 'checked' : ''}> Default pungut PPh 23 pada faktur baru</label>
        <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="t_pkp" style="width:auto" ${S.tax && S.tax.pkp ? 'checked' : ''}> Perusahaan PKP (default kenakan PPN)</label>
        <button class="btn btn-navy btn-sm" id="saveTax" style="margin-top:12px">Simpan Pajak</button>
        <p class="muted" style="margin-top:8px">PPh 23 = tarif % × DPP (nilai jasa kirim). Verifikasi tarif &amp; kewajiban pemotongan dengan DJP/konsultan pajak.</p></div>
      <div class="card"><div class="section-title">Modal &amp; Kas (Neraca)</div>
        <div class="field"><label>Modal Disetor (Rp)</label><input id="fin_modal" type="number" value="${(S.finance && S.finance.modal) || 0}"></div>
        <div class="field"><label>Saldo Kas &amp; Bank Awal (Rp)</label><input id="fin_kas" type="number" value="${(S.finance && S.finance.kasAwal) || 0}"></div>
        <button class="btn btn-navy btn-sm" id="saveFin" style="margin-top:4px">Simpan Modal &amp; Kas</button>
        <p class="muted" style="margin-top:8px">Kas berjalan dihitung otomatis dari pembayaran masuk, pinjaman, biaya, pembelian aset, dan angsuran. Jika Neraca menunjukkan selisih, sesuaikan nilai di sini.</p></div>
    </div>
    <div class="card" style="margin-top:14px"><div class="section-title">Data &amp; Instalasi</div>
      <label style="display:flex;gap:8px;align-items:center;margin-bottom:10px"><input type="checkbox" id="incMedia" style="width:auto"> Sertakan foto/video dokumentasi (file jadi lebih besar)</label>
      <div class="row-actions"><button class="btn btn-sm" id="expJson">⬇ Export Data (JSON)</button>
      <button class="btn btn-sm btn-navy" id="installBtn">📲 Install Aplikasi</button></div>
      <div class="pill" style="margin-top:10px;border-color:var(--orange);color:var(--orange)">⚠️ Import manual sudah tidak dipakai — input hanya di ASI Online</div>
      <p class="muted" style="margin-top:10px">Data tersimpan terpusat di server dan tersinkron otomatis ke semua perangkat. Export JSON hanya untuk cadangan (backup). Aplikasi dapat di-install dari menu browser (Tambah ke Layar Utama / Install).</p></div>`;
  };
  VIEWS.settings_bind = () => {
    $('#chatEnabled') && ($('#chatEnabled').onchange = (e) => { S.chatEnabled = e.target.checked; save(); toast(S.chatEnabled ? 'Chat pelanggan-driver diaktifkan (ON)' : 'Chat pelanggan-driver dinonaktifkan (OFF)'); go('settings'); });
    if (isOwner()) return; /* v66: Owner hanya saklar Chat; binding pengaturan lain khusus Admin Utama. */
    $('#saveCo').onclick = () => { S.company = { name: $('#c_name').value, npwp: $('#c_npwp').value, address: $('#c_addr').value, phone: $('#c_phone').value, website: $('#c_web').value, csWa: $('#c_csWa').value.trim() }; save(); toast('Perusahaan disimpan'); };
    $('#saveTax').onclick = () => { S.tax = { pph23Rate: Number($('#t_pph').value) || 2, ppnRate: Number($('#t_ppn').value) || 1.1, defaultPungut: $('#t_def').checked, pkp: $('#t_pkp').checked }; save(); toast('Pengaturan pajak disimpan'); };
    $('#saveFin').onclick = () => { S.finance = { modal: Number($('#fin_modal').value) || 0, kasAwal: Number($('#fin_kas').value) || 0 }; save(); toast('Modal & kas awal disimpan'); };
    $('#uAdd').onclick = () => { const n = $('#u_name').value.trim(); if (!n) return toast('Nama wajib diisi', true); const role = $('#u_role').value; const u = { id: rid('u'), name: n, role, username: n.toLowerCase().replace(/\s/g, ''), pin: $('#u_pin').value || '0000', phone: $('#u_phone').value.trim() }; if (role === 'staff') u.perms = ['orders', 'dispatch', 'sj', 'tracking', 'routes', 'invoices', 'payments']; S.users.push(u); save(); go('settings'); toast(role === 'staff' ? 'Admin Terbatas ditambahkan — akses operasional (tanpa keuangan/pengaturan)' : role === 'admin' ? 'Admin Utama ditambahkan — akses penuh' : role === 'owner' ? 'Owner ditambahkan — akses penuh + saklar Chat (Pengaturan sensitif khusus Admin Utama)' : 'Driver ditambahkan'); };
    $$('#view [data-udel]').forEach(b => b.onclick = () => { if (confirm('Hapus pengguna?')) { S.users = S.users.filter(u => u.id !== b.dataset.udel); save(); go('settings'); } });
    $$('#view [data-utoggle]').forEach(b => b.onclick = () => {
      const u = find('users', b.dataset.utoggle); if (!u) return;
      const off = u.active !== false;
      if (off && !confirm('Nonaktifkan akun ' + u.name + '? Akun tidak bisa login sampai diaktifkan kembali.')) return;
      u.active = off ? false : true; save(); go('settings');
      toast(off ? 'Akun ' + u.name + ' dinonaktifkan' : 'Akun ' + u.name + ' diaktifkan kembali');
    });
    $$('#view [data-perm]').forEach(b => b.onclick = () => permForm(find('users', b.dataset.perm)));
    $$('#view [data-dedit]').forEach(b => b.onclick = () => driverForm(find('users', b.dataset.dedit)));
    $$('#view [data-uedit]').forEach(b => b.onclick = () => userEditForm(find('users', b.dataset.uedit)));
    $('#tAdd').onclick = () => { const n = $('#t_dest').value.trim(); if (!n) return toast('Isi nama tujuan', true); if ((S.destinations || []).some(d => d.name.toLowerCase() === n.toLowerCase())) return toast('Tujuan sudah ada', true); const pr = Number($('#t_price').value) || 0; (S.destinations = S.destinations || []).push({ id: rid('dst'), name: n, price: pr }); save(); go('settings'); toast(pr ? 'Tujuan + ongkos standar ditambahkan' : 'Tujuan ditambahkan — isi ongkos standar lewat Edit agar otomatis terisi di SJ/invoice'); };
    $$('#view [data-tedit]').forEach(b => b.onclick = () => {
      const d = find('destinations', b.dataset.tedit); if (!d) return;
      modal('Edit Tujuan — ' + d.name, `<div class="field"><label>Nama Tujuan</label><input id="ed_name" value="${esc(d.name)}"></div><div class="field"><label>Ongkos Standar (Rp) — otomatis terisi di Surat Jalan &amp; Invoice</label><input id="ed_price" type="number" value="${d.price || 0}"></div><div class="form-actions"><button class="btn" id="mCancel">Batal</button><button class="btn btn-navy" id="mSave">Simpan</button></div>`, () => {
        $('#mCancel').onclick = closeModal;
        $('#mSave').onclick = () => { const n = $('#ed_name').value.trim(); if (!n) return toast('Nama wajib', true); d.name = n; d.price = Number($('#ed_price').value) || 0; save(); closeModal(); go('settings'); toast('Tujuan disimpan — ongkos standar berlaku untuk SJ/invoice baru'); };
      });
    });
    $$('#view [data-tdel]').forEach(b => b.onclick = () => { if (confirm('Hapus tujuan ini dari master?')) { S.destinations = S.destinations.filter(d => d.id !== b.dataset.tdel); save(); go('settings'); } });
    $$('#view [data-go]').forEach(b => b.onclick = () => go(b.dataset.go));
    $('#expJson').onclick = async () => { toast('Menyiapkan export…'); const data = await DB.exportAll($('#incMedia').checked); const blob = new Blob([JSON.stringify(data)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'abadi-tms-backup-' + today() + '.json'; a.click(); toast('File backup diunduh'); };
    $('#installBtn').onclick = () => deferredPrompt ? deferredPrompt.prompt() : toast('Gunakan menu browser → Install / Tambahkan ke Layar Utama');
  };
  function customerForm(cb, edit) { modal(edit ? 'Edit Pelanggan — ' + edit.name : 'Tambah Pelanggan', `
    <div class="field"><label>Nama Pelanggan</label><input id="cu_name" value="${esc(edit?.name || '')}"></div>
    <div class="field"><label>Perusahaan (opsional)</label><input id="cu_company" value="${esc(edit?.company || '')}" placeholder="mis. PT TRITEGUH MANUNGGAL SEJATI"></div>
    <div class="grid g2"><div class="field"><label>Kontak/Telp</label><input id="cu_phone" value="${esc(edit?.phone || '')}" placeholder="08xx-xxxx-xxxx"><div class="muted" style="margin-top:4px">Satu nomor saja (tanpa garis miring / nomor ganda).</div></div>
    <div class="field"><label>NPWP</label><input id="cu_npwp" value="${esc(edit?.npwp || '')}"></div></div>
    <div class="field"><label>Alamat</label><textarea id="cu_addr" rows="2">${esc(edit?.address || '')}</textarea></div>
    <div class="form-actions"><button class="btn" id="mCancel">Batal</button><button class="btn btn-navy" id="mSave">Simpan</button></div>`, () => {
    $('#mCancel').onclick = closeModal;
    $('#mSave').onclick = () => { const n = $('#cu_name').value.trim(); if (!n) return toast('Nama wajib', true);
      const phone = $('#cu_phone').value.trim();
      /* v66: tolak nomor dobel (garis miring) — satu pelanggan satu nomor. Data lama tidak diubah otomatis. */
      if (/\//.test(phone)) return toast('Isi satu nomor saja', true);
      const data = { name: n, company: $('#cu_company').value.trim(), phone, npwp: $('#cu_npwp').value, address: $('#cu_addr').value };
      if (edit) Object.assign(edit, data); else S.customers.push(Object.assign({ id: rid('cus') }, data));
      save(); closeModal(); toast(edit ? 'Pelanggan disimpan' : 'Pelanggan ditambahkan'); if (cb) cb(); else go('pelanggan'); };
  }); }

  /* Data driver: nama, no HP, plat default — otomatis tersinkron ke Surat Jalan */
  /* v59: Edit Pengguna (Owner/Admin 1/Admin Terbatas) — nama, HP, Reset PIN. Reset PIN tercatat di server. */
  function userEditForm(u) {
    modal('Edit Pengguna — ' + u.name, `
      <div class="field"><label>Nama</label><input id="ue_name" value="${esc(u.name)}"></div>
      <div class="field"><label>No. HP</label><input id="ue_phone" value="${esc(u.phone || '')}" placeholder="08xx-xxxx-xxxx"></div>
      <div class="field"><label>Reset PIN (kosongkan kalau tidak diganti)</label><input id="ue_pin" type="password" inputmode="numeric" maxlength="6" placeholder="••••"></div>
      <p class="muted">Peran: ${roleLabel(u.role)}. Reset PIN pengguna lain tercatat di Catatan Aktivitas.</p>
      <div class="form-actions"><button class="btn" id="mCancel">Batal</button><button class="btn btn-navy" id="mSave">Simpan</button></div>`, () => {
      $('#mCancel').onclick = closeModal;
      $('#mSave').onclick = () => {
        const n = $('#ue_name').value.trim(); if (!n) return toast('Nama wajib', true);
        u.name = n; u.phone = $('#ue_phone').value.trim();
        const pin = $('#ue_pin').value.trim();
        if (pin) { if (!/^\d{4,6}$/.test(pin)) return toast('PIN baru harus 4–6 angka', true); u.pin = pin; }
        save(); closeModal(); go('settings'); toast('Pengguna disimpan' + (pin ? ' — PIN direset' : ''));
      };
    });
  }
  function driverForm(u, cb) {
    const isNew = !u;
    if (isNew) u = { id: rid('u'), role: 'driver', name: '', phone: '', vehicleId: '', armadaType: '', plate: '', pin: '' };
    const armadaOpts = (S.armadaTypes || []).map(a => `<option value="${a.code}" ${a.code === u.armadaType ? 'selected' : ''}>${a.name} (max ${a.maxTon} Ton)</option>`).join('');
    modal(isNew ? 'Tambah Driver Baru' : 'Data Driver — ' + u.name, `
      <div class="field"><label>Nama Driver *</label><input id="d_name" value="${esc(u.name)}"></div>
      <div class="grid g2"><div class="field"><label>No. HP</label><input id="d_phone" value="${esc(u.phone || '')}" placeholder="08xx-xxxx-xxxx"></div>
      <div class="field"><label>Jenis Armada *</label><select id="d_arm"><option value="">— Pilih —</option>${armadaOpts}</select></div></div>
      <div class="grid g2"><div class="field"><label>No. Plat</label><input id="d_plate" value="${esc(u.plate || vehPlate(u.vehicleId))}" placeholder="DR 1234 AB"></div>
      <div class="field"><label>PIN Login ${isNew ? '(default 3333)' : '(kosongkan = tetap)'}</label><input id="d_pin" type="password" inputmode="numeric" maxlength="6" placeholder="${isNew ? '3333' : '••••'}"></div></div>
      <p class="muted">${isNew ? 'Driver baru langsung masuk Master Driver & bisa ditugaskan hari ini juga. Tercatat: Ditambah oleh ' + esc(USER.name) + '.' : 'Data ini otomatis terisi saat membuat Surat Jalan / penugasan.'}</p>
      <div class="form-actions"><button class="btn" id="mCancel">Batal</button><button class="btn btn-navy" id="mSave">Simpan</button></div>`, () => {
      $('#mCancel').onclick = closeModal;
      $('#mSave').onclick = () => {
        const n = $('#d_name').value.trim(); if (!n) return toast('Nama wajib', true);
        const arm = $('#d_arm').value; if (!arm) return toast('Pilih jenis armada', true);
        u.name = n; u.phone = $('#d_phone').value.trim(); u.armadaType = arm; u.plate = $('#d_plate').value.trim();
        const pin = $('#d_pin').value.trim();
        if (isNew) { u.username = n.toLowerCase().replace(/\s/g, ''); u.pin = pin || '3333'; u.role = 'driver'; stamp(u); S.users.push(u); }
        else if (pin) u.pin = pin;
        let ns = 0;
        S.sj.filter(s => s.driverId === u.id && s.status !== 'selesai' && s.status !== 'batal').forEach(s => { s.driverName = u.name; s.driverPhone = u.phone; if (u.plate) s.plate = u.plate; ns++; });
        save(); closeModal(); if (cb) cb(); else go('settings'); toast(isNew ? 'Driver baru ditambahkan — langsung bisa ditugaskan' : 'Data driver disimpan' + (ns ? ` — ${ns} SJ aktif diperbarui` : ''));
      };
    });
  }

  function permForm(u) {
    const cur = Array.isArray(u.perms) ? u.perms : [];
    modal('Atur Izin Akses — ' + u.name, `
      <p class="muted" style="margin-bottom:10px">Centang modul yang boleh diakses ${esc(u.name)}. Perubahan berlaku saat pengguna login ulang. <strong>Laporan Keuangan (Laba Rugi/Neraca) hanya untuk Admin 1 &amp; Owner</strong> — tidak dapat diizinkan ke admin terbatas.</p>
      <div class="grid g2">${NAV_ADMIN.filter(([id]) => !['reports', 'romset', 'rkeu'].includes(id)).map(([id, l]) => `<label style="display:flex;gap:8px;align-items:center;padding:6px 0"><input type="checkbox" class="pm" value="${id}" style="width:auto" ${cur.includes(id) ? 'checked' : ''}> ${l}</label>`).join('')}</div>
      <div class="form-actions"><button class="btn" id="mCancel">Batal</button><button class="btn btn-navy" id="mSave">Simpan Izin</button></div>`, () => {
      $('#mCancel').onclick = closeModal;
      $('#mSave').onclick = () => { u.perms = $$('.pm:checked').map(c => c.value); save(); closeModal(); go('settings'); toast('Izin ' + u.name + ' disimpan'); };
    });
  }

  /* ===================== LAPORAN PERIODE (ala SPS CMC — data asli ASI, tanpa dummy) ===================== */
  const dmy = (iso) => iso ? String(iso).slice(8, 10) + '/' + String(iso).slice(5, 7) + '/' + String(iso).slice(0, 4) : '-';
  const RPT = {
    omset: { from: today().slice(0, 7) + '-01', to: today(), mode: 'terkirim', rows: null, search: '' },
    keu: { from: today().slice(0, 7) + '-01', to: today(), mode: 'laba', rows: null, search: '' }
  };
  const OMSET_COLS = ['Tanggal', 'No SI', 'Customer', 'Rute (Asal → Tujuan)', 'Kendaraan', 'Berat (Ton)', 'Ongkos (Rp)', 'Status'];
  const KEU_COLS = ['Tanggal', 'Keterangan', 'Kategori', 'Masuk (Rp)', 'Keluar (Rp)', 'Saldo (Rp)'];
  /* Baris laporan omzet: dari Surat Jalan asli (kecuali batal), filter periode + jenis */
  function romsetRows(from, to, mode) {
    let list = S.sj.filter(s => s.status !== 'batal' && s.date >= from && s.date <= to);
    if (mode === 'terkirim') list = list.filter(s => s.status === 'selesai');
    if (mode === 'belum') list = list.filter(s => s.status !== 'selesai');
    return list.slice().sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0).map(s => {
      const o = orderOfSJ(s); const a = armadaByCode(s.armada);
      return { date: s.date, si: sjSI(s) || s.ref || '-', cust: custName(s.customerId), rute: (s.origin || '-') + ' → ' + (s.dest || '-'), kend: s.armada ? s.armada + (a ? ' ' + a.maxTon + ' Ton' : '') : '-', berat: parseTons(o?.qty || s.cargo), ongkos: Number(s.ongkos) || 0, status: s.status === 'selesai' ? 'Terkirim' : (STATUS.sj[s.status] || [s.status])[0] };
    });
  }
  /* Baris laporan keuangan: Masuk = omzet SJ, Keluar = biaya operasional/beban (data asli) */
  function rkeuRows(from, to, mode) {
    const om = S.sj.filter(s => s.status !== 'batal' && s.date >= from && s.date <= to).map(s => ({ date: s.date, ket: 'Omset kirim ' + (s.no || '') + ' — ' + (s.dest || '') + ' (' + custName(s.customerId) + ')', kat: 'Omset', masuk: Number(s.ongkos) || 0, keluar: 0 }));
    const ex = S.expenses.filter(e => e.date >= from && e.date <= to).map(e => ({ date: e.date, ket: (e.category || 'Biaya') + (e.note ? ' — ' + e.note : ''), kat: expJenis(e) === 'panjang' ? 'Beban Jangka Panjang' : 'Biaya Operasional', masuk: 0, keluar: Number(e.amount) || 0 }));
    let rows = mode === 'omset' ? om : mode === 'biaya' ? ex : om.concat(ex);
    rows.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
    if (mode === 'laba') {
      const m = om.reduce((a, r) => a + r.masuk, 0), k = ex.reduce((a, r) => a + r.keluar, 0);
      rows = [
        { date: to, ket: 'Total Omset (Masuk)', kat: 'Omset', masuk: m, keluar: 0 },
        { date: to, ket: 'Total Biaya & Beban (Keluar)', kat: 'Biaya', masuk: 0, keluar: k },
        { date: to, ket: 'Laba Bersih (Masuk − Keluar)', kat: 'Laba', masuk: m - k, keluar: 0 }
      ];
    }
    let saldo = 0; rows.forEach(r => { saldo += r.masuk - r.keluar; r.saldo = saldo; });
    return rows;
  }
  /* Kalender "Pilih Tanggal" (DD/MM/YYYY, bulan digeser < >, Batal / Oke) */
  function openCal(curISO, cb) {
    const base = curISO ? new Date(curISO + 'T00:00:00') : new Date();
    const ym = { y: base.getFullYear(), m: base.getMonth() };
    let sel = curISO || null;
    const render = () => {
      const first = new Date(ym.y, ym.m, 1);
      const startDow = first.getDay();
      const days = new Date(ym.y, ym.m + 1, 0).getDate();
      $('#calTitle').textContent = first.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
      let cells = '';
      for (let i = 0; i < startDow; i++) cells += '<span class="cal-cell empty"></span>';
      for (let d = 1; d <= days; d++) { const iso = `${ym.y}-${String(ym.m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`; cells += `<button type="button" class="cal-cell${iso === sel ? ' sel' : ''}" data-d="${iso}">${d}</button>`; }
      $('#calGrid').innerHTML = cells;
      $$('#calGrid .cal-cell[data-d]').forEach(b => b.onclick = () => { sel = b.dataset.d; render(); });
    };
    modal('Pilih Tanggal', `
      <div class="cal">
        <div class="cal-head"><button class="btn btn-sm" id="calPrev" type="button">‹</button><strong id="calTitle"></strong><button class="btn btn-sm" id="calNext" type="button">›</button></div>
        <div class="cal-dow"><span>M</span><span>S</span><span>S</span><span>R</span><span>K</span><span>J</span><span>S</span></div>
        <div class="cal-grid" id="calGrid"></div>
        <div class="form-actions"><button class="btn" id="calCancel" type="button">Batal</button><button class="btn btn-navy" id="calOk" type="button">Oke</button></div>
      </div>`, () => {
      render();
      $('#calPrev').onclick = () => { ym.m--; if (ym.m < 0) { ym.m = 11; ym.y--; } render(); };
      $('#calNext').onclick = () => { ym.m++; if (ym.m > 11) { ym.m = 0; ym.y++; } render(); };
      $('#calCancel').onclick = closeModal;
      $('#calOk').onclick = () => { if (!sel) return toast('Pilih tanggal dulu', true); closeModal(); cb(sel); };
    });
  }
  const calField = (id, iso) => `<input id="${id}" class="cal-input" readonly value="${dmy(iso)}" data-iso="${iso}">`;
  function bindCal(id) { $('#' + id).onclick = () => openCal($('#' + id).dataset.iso, (iso) => { $('#' + id).dataset.iso = iso; $('#' + id).value = dmy(iso); }); }
  const rptDisp = (kind, r) => kind === 'omset' ? [dmy(r.date), r.si, r.cust, r.rute, r.kend, String(r.berat), rp(r.ongkos), r.status] : [dmy(r.date), r.ket, r.kat, rp(r.masuk), rp(r.keluar), rp(r.saldo)];
  const rptRaw = (kind, r) => kind === 'omset' ? [r.date, r.si, r.cust, r.rute, r.kend, r.berat, r.ongkos, r.status] : [r.date, r.ket, r.kat, r.masuk, r.keluar, r.saldo];
  function rptTotals(kind, rows) {
    if (kind === 'omset') { const tB = rows.reduce((a, r) => a + (Number(r.berat) || 0), 0), tO = rows.reduce((a, r) => a + r.ongkos, 0); return { tB, tO, n: rows.length, disp: ['Total', '', '', '', '', String(tB), rp(tO), rows.length + ' pengiriman'], raw: ['Total', '', '', '', '', tB, tO, rows.length] }; }
    const tM = rows.reduce((a, r) => a + r.masuk, 0), tK = rows.reduce((a, r) => a + r.keluar, 0);
    return { tM, tK, laba: tM - tK, disp: ['Total', '', '', rp(tM), rp(tK), rp(tM - tK)], raw: ['Total', '', '', tM, tK, tM - tK] };
  }
  function rptResultHtml(kind) {
    const R = RPT[kind]; if (!R.rows) return '';
    const cols = kind === 'omset' ? OMSET_COLS : KEU_COLS;
    const q = norm(R.search);
    const rows = q ? R.rows.filter(r => rptDisp(kind, r).some(c => norm(c).includes(q))) : R.rows;
    const T = rptTotals(kind, R.rows);
    return `<div class="card rpt-result rise">
      <div class="rpt-bar">
        <div class="row-actions">
          <button class="btn btn-util" data-x="copy">Copy</button><button class="btn btn-util" data-x="csv">CSV</button><button class="btn btn-util" data-x="excel">Excel</button><button class="btn btn-util" data-x="pdf">PDF</button><button class="btn btn-util" data-x="print">Print</button>
        </div>
        <div class="spacer"></div>
        <label class="rpt-search">Search: <input id="rptSearch" value="${esc(R.search)}" placeholder="Cari No SI / rute / customer…"></label>
      </div>
      <div class="tbl-wrap"><table class="rpt-table"><thead><tr>${cols.map(c => `<th>${c}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(r => `<tr>${rptDisp(kind, r).map((c, i) => `<td${(kind === 'omset' && (i === 5 || i === 6)) || (kind === 'keu' && i >= 3) ? ' class="money right"' : ''}>${esc(c)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${cols.length}"><div class="empty">Tidak ada data pada periode ini</div></td></tr>`}</tbody></table></div>
      <div class="rpt-totals">${kind === 'omset' ? `Total Berat: <strong>${T.tB} Ton</strong> &nbsp;·&nbsp; Total Omset: <strong>${rp(T.tO)}</strong> &nbsp;·&nbsp; Total Pengiriman: <strong>${T.n}</strong>` : `Total Masuk: <strong>${rp(T.tM)}</strong> &nbsp;·&nbsp; Total Keluar: <strong>${rp(T.tK)}</strong> &nbsp;·&nbsp; Laba Bersih: <strong>${rp(T.laba)}</strong>`}<span class="muted"> (periode ${dmy(R.from)} s/d ${dmy(R.to)})</span></div>
    </div>`;
  }
  function rptBindResult(kind) {
    const R = RPT[kind];
    const s = $('#rptSearch'); if (s) s.oninput = () => { R.search = s.value; const res = $('#rptResult'); res.innerHTML = rptResultHtml(kind); rptBindResult(kind); const ns = $('#rptSearch'); ns.focus(); ns.setSelectionRange(ns.value.length, ns.value.length); };
    $$('#rptResult [data-x]').forEach(b => b.onclick = () => rptExport(kind, b.dataset.x));
  }
  function rptExport(kind, how) {
    const R = RPT[kind]; if (!R.rows) return toast('Klik View dulu', true);
    const cols = kind === 'omset' ? OMSET_COLS : KEU_COLS;
    const disp = R.rows.map(r => rptDisp(kind, r));
    const raw = R.rows.map(r => rptRaw(kind, r));
    const T = rptTotals(kind, R.rows);
    const title = kind === 'omset' ? 'LAPORAN OMSET' : 'LAPORAN KEUANGAN';
    const per = `Periode ${dmy(R.from)} s/d ${dmy(R.to)} · ${S.company.name}`;
    const fname = `laporan-${kind === 'omset' ? 'omset' : 'keuangan'}-${R.from}-sd-${R.to}`;
    if (how === 'copy') {
      const txt = [cols, ...disp, T.disp].map(r => r.join('\t')).join('\n');
      (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => toast('Laporan disalin ke clipboard')).catch(() => { const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); toast('Laporan disalin ke clipboard'); });
      return;
    }
    if (how === 'csv') {
      const csv = [cols, ...disp, T.disp].map(r => r.map(c => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\r\n');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' })); a.download = fname + '.csv'; a.click(); toast('CSV diunduh'); return;
    }
    if (how === 'excel') {
      const wb = XLSX.utils.book_new();
      const aoa = [[title], [per], ['Dicetak', today()], [], cols, ...raw, T.raw];
      const ws = XLSX.utils.aoa_to_sheet(aoa); ws['!cols'] = cols.map((_, ci) => ({ wch: Math.min(42, Math.max(12, ...aoa.map(r => String(r[ci] ?? '').length + 2))) }));
      XLSX.utils.book_append_sheet(wb, ws, kind === 'omset' ? 'Omset' : 'Keuangan');
      XLSX.writeFile(wb, fname + '.xlsx'); toast('Excel diunduh — isi sama dengan tabel'); return;
    }
    if (how === 'pdf') {
      const doc = new jspdf.jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      doc.setFontSize(13); doc.setFont('helvetica', 'bold'); doc.text(title, 14, 14);
      doc.setFontSize(9); doc.setFont('helvetica', 'normal'); doc.text(per, 14, 20); doc.text('Dicetak: ' + dmy(today()), 14, 25);
      doc.autoTable({ startY: 29, head: [cols], body: disp, foot: [T.disp], styles: { fontSize: 8, cellPadding: 2 }, headStyles: { fillColor: [30, 58, 95] }, footStyles: { fillColor: [245, 247, 250], textColor: [26, 26, 26], fontStyle: 'bold' } });
      doc.save(fname + '.pdf'); toast('PDF diunduh'); return;
    }
    if (how === 'print') {
      const c = S.company;
      $('#printArea').innerHTML = `<div class="sj-doc">
        <div class="sj-head"><img class="print-logo" src="icons/logo-atn.jpg" alt=""><div><div class="co">${esc(c.name)}</div><div class="addr">${esc(c.address)}<br>Telp/HP: ${esc(c.phone)} · NPWP: ${esc(c.npwp)}</div></div></div>
        <div class="sj-title">${title}</div>
        <div class="sj-meta"><div>Periode: <strong>${dmy(R.from)} s/d ${dmy(R.to)}</strong></div><div>Dicetak: ${dmy(today())}</div></div>
        <table class="sj-table"><tr>${cols.map(x => `<th>${x}</th>`).join('')}</tr>
        ${disp.map(r => `<tr>${r.map(x => `<td>${esc(x)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${cols.length}">Tidak ada data pada periode ini</td></tr>`}
        <tr><td colspan="${cols.length - (kind === 'omset' ? 3 : 3)}"><strong>Total</strong></td>${kind === 'omset' ? `<td><strong>${T.tB}</strong></td><td><strong>${rp(T.tO)}</strong></td><td><strong>${T.n}</strong></td>` : `<td><strong>${rp(T.tM)}</strong></td><td><strong>${rp(T.tK)}</strong></td><td><strong>${rp(T.laba)}</strong></td>`}</tr></table>
        <div class="sj-sign"><div class="box">Mengetahui<div class="line">(        )</div></div><div class="box">Dibuat oleh<div class="line">${esc(USER.name)}</div></div></div></div>`;
      const _im = $('#printArea .print-logo'); if (_im && !_im.complete) _im.onload = _im.onerror = () => window.print(); else window.print();
    }
  }
  function reportView(kind) {
    const R = RPT[kind];
    const radios = kind === 'omset'
      ? [['semua', 'Semua Omset'], ['terkirim', 'Omset Terkirim Saja'], ['belum', 'Omset Belum Terkirim']]
      : [['semua', 'Semua (Omset + Biaya + Laba)'], ['omset', 'Omset Saja'], ['biaya', 'Biaya Operasional Saja'], ['laba', 'Laba / Rugi Saja']];
    return `<div class="card rpt-filter">
      <div class="grid g2">
        <div class="field"><label>Kode Cabang</label><select id="rp_cab"><option>PABRIK TERARA - LOMBOK TIMUR</option></select></div>
        <div class="field"><label>Tanggal Periode</label><div class="rpt-dates">${calField('rp_from', R.from)}<span class="rpt-sd">s/d</span>${calField('rp_to', R.to)}</div></div>
      </div>
      <div class="field"><label>Jenis Laporan</label><div class="rpt-radios">${radios.map(([v, l]) => `<label class="rpt-radio"><input type="radio" name="rp_mode" value="${v}" ${R.mode === v ? 'checked' : ''}> ${l}</label>`).join('')}</div></div>
      <div class="form-actions"><button class="btn btn-navy" id="rpView">View</button></div>
    </div>
    <div id="rptResult">${rptResultHtml(kind)}</div>`;
  }
  function reportBind(kind) {
    bindCal('rp_from'); bindCal('rp_to');
    $('#rpView').onclick = () => {
      const R = RPT[kind];
      const from = $('#rp_from').dataset.iso, to = $('#rp_to').dataset.iso;
      if (from > to) return toast('Tanggal Dari tidak boleh setelah Tanggal Sampai', true);
      R.from = from; R.to = to; R.mode = ($('input[name="rp_mode"]:checked') || {}).value || R.mode; R.search = '';
      R.rows = kind === 'omset' ? romsetRows(from, to, R.mode) : rkeuRows(from, to, R.mode);
      const res = $('#rptResult'); res.innerHTML = rptResultHtml(kind); rptBindResult(kind);
    };
    rptBindResult(kind);
  }
  VIEWS.romset = () => reportView('omset');
  VIEWS.romset_bind = () => reportBind('omset');
  VIEWS.rkeu = () => reportView('keu');
  VIEWS.rkeu_bind = () => reportBind('keu');

  /* ---------- koneksi & install ---------- */
  let deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; });
  function conn() { const d = $('#connDot'); if (d) { d.className = 'dot ' + (navigator.onLine ? 'online' : 'offline'); d.title = navigator.onLine ? 'Online' : 'Offline'; } }
  window.addEventListener('online', conn); window.addEventListener('offline', conn);

  /* ---------- service worker ---------- */
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').then(reg => { reg.update().catch(() => {}); setInterval(() => reg.update().catch(() => {}), 60000); }).catch(() => {});
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (reloaded) return; reloaded = true; location.reload(); });
  }

  /* ---------- boot (online: muat state dari server) + splash 1,5 detik ---------- */
  const BOOT_T0 = Date.now();
  function afterSplash(fn) {
    const wait = Math.max(0, 1500 - (Date.now() - BOOT_T0));
    setTimeout(() => {
      const sp = $('#splash'); if (!sp) return fn();
      sp.classList.add('fade');
      setTimeout(() => { sp.classList.add('hidden'); fn(); }, 450);
    }, wait);
  }
  DB.init().then((authed) => {
    conn();
    afterSplash(() => {
      if (authed && S.session && (USER = S.users.find(u => u.id === S.session) || null)) enterApp();
      else { $('#login').classList.remove('hidden'); initLogin(); }
    });
  }).catch(() => { toast('Gagal terhubung ke server — periksa internet', true); afterSplash(() => { $('#login').classList.remove('hidden'); initLogin(); }); });

  /* perubahan dari perangkat lain: segarkan tampilan otomatis (real-time).
     v76: update posisi GPS saja (non-struktural) TIDAK render ulang; perubahan data lain
     dirender senyap — sidebar tetap terbuka, tanpa animasi ulang, scroll dipertahankan,
     modal/form yang terbuka tidak disentuh (guard di bawah). */
  window.addEventListener('remote-update', (e) => {
    if (!USER) return;
    USER = S.users.find(u => u.id === S.session) || USER;
    if ($('#shell').classList.contains('hidden') || !$('#modal').classList.contains('hidden')) return;
    if (CUR === 'tracking' && TRACK_REFRESH) { TRACK_REFRESH(); return; }
    if (e.detail && e.detail.structural === false) return;
    const view = $('#view'); const scroll = view.scrollTop;
    QUIET = true; try { renderView(CUR); } finally { QUIET = false; }
    view.scrollTop = scroll;
  });
  window.addEventListener('sync-error', (e) => toast('Gagal menyimpan ke server: ' + e.detail, true));

  /* chat real-time: SSE 'chat' -> segarkan jendela chat terbuka + badge + notifikasi bunyi/getar */
  window.addEventListener('chat-update', (e) => {
    if (!USER) return;
    if (chatSjId && e.detail && e.detail.sjId === chatSjId) chatRefresh(false);
    refreshChatBadges(true);
  });
  /* fallback poll badge chat (bila SSE terlewat) — bunyi hanya saat unread bertambah */
  setInterval(() => { if (USER && !$('#shell').classList.contains('hidden')) refreshChatBadges(true); }, 6000);
})();
