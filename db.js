/* ===== Data layer ONLINE: server API + SSE real-time (pengganti localStorage/IndexedDB) ===== */
const DB = (() => {
  const clientId = 'c' + Math.random().toString(36).slice(2, 10);
  /* Identitas unik perangkat (persisten) — untuk kunci penugasan driver di server */
  const deviceId = (() => { let d = localStorage.getItem('asi_device_id'); if (!d) { d = 'dev_' + Math.random().toString(36).slice(2, 10); localStorage.setItem('asi_device_id', d); } return d; })();
  let state = {};
  let rev = 0;
  let authed = false;
  let pushT = null;
  let es = null;

  async function api(path, method, body) {
    const r = await fetch(path, {
      method: method || 'GET',
      headers: { 'Content-Type': 'application/json', 'X-Client-Id': clientId, 'X-Device-Id': deviceId },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    if (r.status === 401 && authed) { location.reload(); throw new Error('Sesi berakhir'); }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || ('HTTP ' + r.status));
    return d;
  }

  function applyState(fresh) {
    for (const k in state) delete state[k];
    Object.assign(state, fresh);
  }

  async function init() {
    const d = await api('/api/state');
    if (d.ok) { applyState(d.state); rev = d.rev; authed = true; openEvents(); }
    else { applyState({}); authed = false; }   /* v59: server tidak mengirim daftar akun ke halaman login */
    return authed;
  }

  async function login(username, pin) {
    const d = await api('/api/login', 'POST', { username, pin });
    applyState(d.state); rev = d.rev; authed = true; openEvents();
    return d;
  }

  async function logout() { try { await api('/api/logout', 'POST', {}); } catch {} location.reload(); }

  async function changePin(oldPin, newPin) { return api('/api/pin', 'POST', { old: oldPin, new: newPin }); }

  /* ---- sinkronisasi perubahan ke server (debounce) ---- */
  let dirty = false; /* v76: ada perubahan lokal yang belum terkirim */
  function save() {
    if (!authed) return;
    dirty = true;
    clearTimeout(pushT);
    pushT = setTimeout(push, 350);
  }
  async function push() {
    if (!authed) return;
    try { const d = await api('/api/state', 'PUT', { state, rev }); rev = d.rev; }
    catch (e) { window.dispatchEvent(new CustomEvent('sync-error', { detail: e.message })); }
    finally { dirty = false; }
  }
  /* v76: sidik jari data struktural (tanpa posisi GPS) — update posisi saja tidak perlu render ulang */
  const sig = (s) => { const c = Object.assign({}, s); delete c.positions; delete c.session; return JSON.stringify(c); };
  window.addEventListener('beforeunload', () => {
    if (!authed || !pushT) return;
    clearTimeout(pushT);
    try { fetch('/api/state', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Client-Id': clientId, 'X-Device-Id': deviceId }, body: JSON.stringify({ state, rev }), keepalive: true }); } catch {}
  });

  /* ---- SSE: perubahan dari perangkat lain -> segarkan otomatis ---- */
  function openEvents() {
    if (es) es.close();
    es = new EventSource('/api/events?cid=' + clientId);
    es.onmessage = async (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      /* v61: server mencabut sesi pengguna ini (PIN ganti / dicabut) -> langsung ke halaman login. */
      if (m.type === 'force-logout') { if (m.uid === state.session) location.reload(); return; }
      /* chat pelanggan-driver-kantor: beri tahu app agar segarkan badge / jendela chat */
      if (m.type === 'chat') { window.dispatchEvent(new CustomEvent('chat-update', { detail: { sjId: m.sjId } })); return; }
      if (m.type !== 'update' || m.origin === clientId) return;
      /* v76: jangan timpa perubahan lokal yang belum terkirim (save debounce 350ms) —
         dulu update GPS driver tepat saat admin menyimpan membuat isian (mis. Pemilik Truk) hilang. */
      if (dirty) return;
      try { const d = await api('/api/state'); if (d.ok) { const before = sig(state); applyState(d.state); rev = d.rev; window.dispatchEvent(new CustomEvent('remote-update', { detail: { structural: before !== sig(state) } })); } } catch {}
    };
    /* Bila koneksi SSE putus (server restart / sesi dicabut), cek sesi; 401 -> muat ulang ke login. */
    es.onerror = async () => { try { const r = await fetch('/api/state', { headers: { 'X-Client-Id': clientId } }); if (r.status === 401 && authed) location.reload(); } catch {} };
  }

  function get() { return state; }

  function nextNo(kind, prefix) {
    const c = state.counters;
    const n = (c[kind] || 1);
    c[kind] = n + 1; save();
    const d = new Date(), p = (x) => String(x).padStart(2, '0');
    return `${prefix}${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${String(n).padStart(3, '0')}`;
  }

  /* ---- media di server ---- */
  function blobToDataURL(blob) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); }); }
  async function putMedia(rec) {
    const data = await blobToDataURL(rec.blob);
    return api('/api/media', 'POST', { id: rec.id, sjId: rec.sjId, momen: rec.momen, kind: rec.kind, ts: rec.ts, data });
  }
  async function listMedia(sjId) { const d = await api('/api/media?sjId=' + encodeURIComponent(sjId || '')); return d.items || []; }
  async function getMedia(id) { const list = await listMedia(); return list.find(m => m.id === id); }
  async function delMedia(id) { return api('/api/media/' + encodeURIComponent(id), 'DELETE'); }

  /* ---- export / import (admin) ---- */
  async function exportAll(includeMedia) { return api('/api/export?media=' + (includeMedia ? '1' : '0')); }
  async function importAll(obj) {
    const media = obj._media; delete obj._media;
    await api('/api/import', 'POST', { state: obj });
    if (Array.isArray(media)) for (const it of media) { try { await api('/api/media', 'POST', { id: it.id, sjId: it.sjId, momen: it.momen, kind: it.kind, ts: it.ts, data: it.data }); } catch {} }
    const d = await api('/api/state'); if (d.ok) { applyState(d.state); rev = d.rev; }
  }

  /* ---- chat pelanggan-driver-kantor (per Surat Jalan; driver/kantor via sesi) ---- */
  async function chatMessages(sjId) { return api('/api/chat/messages?sjId=' + encodeURIComponent(sjId)); }
  async function chatSend(sjId, text) { return api('/api/chat/send', 'POST', { sjId, text }); }
  async function chatRead(sjId) { return api('/api/chat/read', 'POST', { sjId }); }
  async function chatUnread() { return api('/api/chat/unread'); }

  return { get, save, nextNo, init, login, logout, changePin, putMedia, getMedia, delMedia, listMedia, exportAll, importAll, chatMessages, chatSend, chatRead, chatUnread };
})();