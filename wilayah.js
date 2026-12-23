/* ===== WILAYAH INDONESIA — picker berjenjang & cari desa (ASI ATN) =====
   Data: WILAYAH_RAW (Kepmendagri 2025, dibundel offline di wilayah-data.js).
   Aturan: Prov -> Kab -> Kec -> Desa; ganti level atas = reset level bawah. */
const WILAYAH = (() => {
  const R = (typeof WILAYAH_RAW !== 'undefined') ? WILAYAH_RAW : { prov: [], kab: [], kec: [], desa: {} };
  const PROV_DISP = { 'Nusa Tenggara Barat': 'NTB', 'Nusa Tenggara Timur': 'NTT', 'DKI Jakarta': 'DKI Jakarta', 'Daerah Istimewa Yogyakarta': 'DI Yogyakarta', 'Kepulauan Bangka Belitung': 'Bangka Belitung' };
  const provDisp = (n) => PROV_DISP[n] || n;
  const kabDisp = (n) => String(n).replace(/^(Kabupaten|Kota)\s+/i, '');
  const provs = R.prov.map(([id, name]) => ({ id, name, disp: provDisp(name) }));
  const provById = {}; provs.forEach(p => provById[p.id] = p);
  const kabByProv = {}, kabById = {};
  R.kab.forEach(([id, name]) => { const p = id.split('.')[0]; const k = { id, name, disp: kabDisp(name), provId: p }; (kabByProv[p] = kabByProv[p] || []).push(k); kabById[id] = k; });
  const kecByKab = {}, kecById = {};
  R.kec.forEach(([id, name]) => { const k = id.split('.').slice(0, 2).join('.'); const c = { id, name, kabId: k }; (kecByKab[k] = kecByKab[k] || []).push(c); kecById[id] = c; });
  const desaByKec = {}, desaFlat = [];
  Object.keys(R.desa).forEach(kc => {
    desaByKec[kc] = R.desa[kc].map(([suf, name]) => { const d = { id: kc + '.' + suf, name, kecId: kc }; desaFlat.push({ id: d.id, name, n: name.toLowerCase().replace(/\s+/g, ''), kecId: kc }); return d; });
  });
  const normQ = (q) => String(q || '').toLowerCase().replace(/\s+/g, '');
  /* Cari desa: abaikan spasi & huruf besar-kecil; hasil diperingkat (awal nama dulu) */
  function search(q, limit) {
    const nq = normQ(q); if (nq.length < 2) return [];
    const hits = [];
    for (const d of desaFlat) {
      const i = d.n.indexOf(nq);
      if (i >= 0) hits.push({ d, rank: (i === 0 ? 0 : 1) * 1000 + d.name.length });
      if (hits.length > 400) break;
    }
    hits.sort((a, b) => a.rank - b.rank);
    return hits.slice(0, limit || 8).map(h => {
      const kec = kecById[h.d.kecId], kab = kabById[kec.kabId], prov = provById[kab.provId];
      return { desaId: h.d.id, desa: h.d.name, kec: kec.name, kab: kab.disp, prov: prov.disp, provId: prov.id, kabId: kab.id, kecId: kec.id, full: h.d.name + ', ' + kec.name + ', ' + kab.disp + ', ' + prov.disp };
    });
  }
  function byDesaId(id) {
    const kc = String(id).split('.').slice(0, 3).join('.');
    const d = (desaByKec[kc] || []).find(x => x.id === id); if (!d) return null;
    const kec = kecById[kc], kab = kabById[kec.kabId], prov = provById[kab.provId];
    return { desaId: id, desa: d.name, kec: kec.name, kab: kab.disp, prov: prov.disp, provId: prov.id, kabId: kab.id, kecId: kec.id, full: d.name + ', ' + kec.name + ', ' + kab.disp + ', ' + prov.disp };
  }
  return { provs, kabByProv, kecByKab, desaByKec, kabById, kecById, provById, search, byDesaId, provDisp, kabDisp };
})();

/* Picker wilayah reusable: HTML + bind. pfx = prefix id (mis. 'ra' utk asal, 'rt' utk tujuan).
   wpBind mengembalikan { get, set, clear } dan memanggil onChange(info) tiap perubahan. */
function wpHtml(pfx, searchPh) {
  const opts = (arr) => arr.map(x => `<option value="${x.id}">${x.disp || x.name}</option>`).join('');
  return `
  <div class="field"><label>🔎 Cari Desa / Tujuan (ketik min. 2 huruf, mis. AIK MEL / MENGWI)</label>
    <input id="${pfx}_cari" placeholder="${searchPh || 'Ketik nama desa…'}" autocomplete="off">
    <div id="${pfx}_hasil" class="wp-hasil"></div></div>
  <div class="grid g2">
    <div class="field"><label>Provinsi</label><select id="${pfx}_prov"><option value="">— Pilih Provinsi —</option>${opts(WILAYAH.provs)}</select></div>
    <div class="field"><label>Kab/Kota</label><select id="${pfx}_kab"><option value="">—</option></select></div></div>
  <div class="grid g2">
    <div class="field"><label>Kecamatan</label><select id="${pfx}_kec"><option value="">—</option></select></div>
    <div class="field"><label>Desa/Kelurahan</label><select id="${pfx}_desa"><option value="">—</option></select></div></div>`;
}
function wpBind(pfx, onChange) {
  const el = (s) => document.getElementById(pfx + '_' + s);
  const fillKab = () => { const p = el('prov').value; el('kab').innerHTML = '<option value="">— Pilih Kab/Kota —</option>' + (WILAYAH.kabByProv[p] || []).map(k => `<option value="${k.id}">${k.disp}</option>`).join(''); el('kec').innerHTML = '<option value="">—</option>'; el('desa').innerHTML = '<option value="">—</option>'; };
  const fillKec = () => { const k = el('kab').value; el('kec').innerHTML = '<option value="">— Pilih Kecamatan —</option>' + (WILAYAH.kecByKab[k] || []).map(c => `<option value="${c.id}">${c.name}</option>`).join(''); el('desa').innerHTML = '<option value="">—</option>'; };
  const fillDesa = () => { const c = el('kec').value; el('desa').innerHTML = '<option value="">— Pilih Desa —</option>' + (WILAYAH.desaByKec[c] || []).map(d => `<option value="${d.id}">${d.name}</option>`).join(''); };
  const info = () => {
    const provId = el('prov').value, kabId = el('kab').value, kecId = el('kec').value, desaId = el('desa').value;
    const prov = WILAYAH.provById[provId], kab = WILAYAH.kabById[kabId], kec = WILAYAH.kecById[kecId];
    const d = desaId ? WILAYAH.byDesaId(desaId) : null;
    return { provId, kabId, kecId, desaId, provName: prov ? prov.disp : '', kabName: kab ? kab.disp : '', kecName: kec ? kec.name : '', desaName: d ? d.desa : '', full: d ? d.full : '' };
  };
  const fire = () => { if (onChange) onChange(info()); };
  el('prov').onchange = () => { fillKab(); fire(); };
  el('kab').onchange = () => { fillKec(); fire(); };
  el('kec').onchange = () => { fillDesa(); fire(); };
  el('desa').onchange = fire;
  const hasil = el('hasil');
  el('cari').addEventListener('input', () => {
    const rs = WILAYAH.search(el('cari').value, 8);
    hasil.innerHTML = rs.map(r => `<button type="button" class="wp-item" data-desa="${r.desaId}">${r.full}</button>`).join('') || (el('cari').value.trim().length >= 2 ? '<div class="muted" style="padding:6px">Tidak ada desa cocok — coba ejaan lain (data resmi Kemendagri).</div>' : '');
    hasil.querySelectorAll('.wp-item').forEach(b => b.onclick = () => { api.set(b.dataset.desa); hasil.innerHTML = ''; el('cari').value = ''; });
  });
  const api = {
    get: info,
    set(desaId) {
      const d = WILAYAH.byDesaId(desaId); if (!d) return;
      el('prov').value = d.provId; fillKab();
      el('kab').value = d.kabId; fillKec();
      el('kec').value = d.kecId; fillDesa();
      el('desa').value = d.desaId; fire();
    },
    clear() { el('prov').value = ''; fillKab(); el('cari').value = ''; hasil.innerHTML = ''; fire(); }
  };
  return api;
}