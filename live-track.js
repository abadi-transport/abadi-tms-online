/* ===== Live Tracking ala ojek online (v62) — dipakai app.js & track.html =====
   OSRM map-matching (jejak mengikuti jalan), routing (sisa jarak/ETA), geocode tujuan,
   ikon truk berputar sesuai heading + abu-abu saat basi. Semua dengan fallback anggun. */
(function () {
  const OSRM = 'https://router.project-osrm.org';
  const NOM = 'https://nominatim.openstreetmap.org';
  const cache = { match: {}, route: {}, geo: {} };
  const dist = (a, b) => { const R = 6371000, dLa = (b.lat - a.lat) * Math.PI / 180, dLo = (b.lng - a.lng) * Math.PI / 180; const x = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
  const sig = (pts) => pts.map(p => p.lat.toFixed(4) + ',' + p.lng.toFixed(4)).join('|');
  async function getJSON(url) { const r = await fetch(url, { headers: { 'Accept': 'application/json' } }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }
  /* Jejak GPS dilewati -> snapped ke jalan (OSRM match). points: [{lat,lng}]. cb(latlngs[[lat,lng]]). */
  function matchTrail(points, cb) {
    if (!points || points.length < 2) { cb(points ? points.map(p => [p.lat, p.lng]) : []); return; }
    let pts = points; if (pts.length > 90) { const step = Math.ceil(pts.length / 90); pts = pts.filter((_, i) => i % step === 0 || i === points.length - 1); }
    const key = sig(pts); if (cache.match[key]) { cb(cache.match[key]); return; }
    const coords = pts.map(p => p.lng.toFixed(5) + ',' + p.lat.toFixed(5)).join(';');
    const radiuses = pts.map(() => 25).join(';');
    getJSON(OSRM + '/match/v1/driving/' + coords + '?overview=full&geometries=geojson&radiuses=' + radiuses + '&gaps=ignore&tidy=true')
      .then(d => { const m = (d.matchings || [])[0]; const ll = m && m.geometry ? m.geometry.coordinates.map(c => [c[1], c[0]]) : pts.map(p => [p.lat, p.lng]); cache.match[key] = ll; cb(ll); })
      .catch(() => cb(pts.map(p => [p.lat, p.lng])));
  }
  /* Rute sisa perjalanan from->to (OSRM route). cb({latlngs,distance(m),duration(s)}). */
  function route(from, to, cb) {
    if (!from || !to) { cb(null); return; }
    const key = from.lat.toFixed(3) + ',' + from.lng.toFixed(3) + '>' + to.lat.toFixed(3) + ',' + to.lng.toFixed(3);
    if (cache.route[key]) { cb(cache.route[key]); return; }
    const coords = from.lng.toFixed(5) + ',' + from.lat.toFixed(5) + ';' + to.lng.toFixed(5) + ',' + to.lat.toFixed(5);
    getJSON(OSRM + '/route/v1/driving/' + coords + '?overview=full&geometries=geojson')
      .then(d => { const r = (d.routes || [])[0]; if (!r) return cb(null); const out = { latlngs: r.geometry.coordinates.map(c => [c[1], c[0]]), distance: r.distance, duration: r.duration }; cache.route[key] = out; cb(out); })
      .catch(() => cb(null));
  }
  /* Geocode nama tujuan (Nominatim) -> {lat,lng}. cb(null bila gagal). */
  function geocode(name, cb) {
    if (!name) { cb(null); return; }
    const k = name.toLowerCase(); if (cache.geo[k] !== undefined) { cb(cache.geo[k]); return; }
    getJSON(NOM + '/search?format=json&limit=1&q=' + encodeURIComponent(name + ', Indonesia'))
      .then(d => { const r = (d || [])[0]; const out = r ? { lat: +r.lat, lng: +r.lon } : null; cache.geo[k] = out; cb(out); })
      .catch(() => { cache.geo[k] = null; cb(null); });
  }
  /* Ikon truk: berputar sesuai heading (derajat), abu-abu bila basi. */
  function truckHtml(heading, stale) {
    const rot = (typeof heading === 'number' && isFinite(heading)) ? heading : 0;
    const color = stale ? '#9CA3AF' : '#F37226';
    return '<div class="lt-truck" style="transform:rotate(' + rot + 'deg);color:' + color + '">🚚</div>';
  }
  const fmtAge = (ts) => { const s = Math.max(0, Math.round((Date.now() - new Date(ts).getTime()) / 1000)); if (s < 60) return s + ' detik lalu'; const m = Math.floor(s / 60); return m + ' menit ' + (s % 60) + ' detik lalu'; };
  const fmtClock = (ts) => new Date(ts).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  const fmtDist = (m) => m >= 1000 ? (m / 1000).toFixed(1) + ' km' : Math.round(m) + ' m';
  const fmtETA = (s) => { const m = Math.round(s / 60); if (m < 60) return m + ' menit'; return Math.floor(m / 60) + ' jam ' + (m % 60) + ' menit'; };
  window.LT = { dist, matchTrail, route, geocode, truckHtml, fmtAge, fmtClock, fmtDist, fmtETA };
})();