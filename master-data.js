/* ===== Data Master ASI ATN (dipakai offline & online) =====
   Armada, Wilayah berjenjang, dan Penawaran Ongkir (28 tujuan x 4 harga armada).
   Sumber penawaran: No. 001/SP/XI/2026 - PT GARUDAFOOD / TRITEGUH (PEN-2026-001). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ATN_MASTER = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const armadaTypes = [
    { code: 'CDD', name: 'CDD', maxTon: 8 },
    { code: 'CDDL', name: 'CDDL', maxTon: 10 },
    { code: 'FUSO', name: 'FUSO', maxTon: 18 },
    { code: 'TRONTON', name: 'TRONTON', maxTon: 23 }
  ];

  const wilayah = [
    { prov: 'NTB', kota: [
      { name: 'Lombok Timur', kec: [{ name: 'Terara', desa: ['Terara', 'Pabrik Terara'] }, { name: 'Sakra', desa: ['Sakra'] }] },
      { name: 'Lombok Utara', kec: [{ name: 'Tanjung', desa: ['Tanjung'] }, { name: 'Gangga', desa: ['Gangga'] }] },
      { name: 'Lombok Tengah', kec: [{ name: 'Batukliang', desa: ['Aik Dareq'] }, { name: 'Praya', desa: ['Praya'] }] },
      { name: 'Lombok Barat', kec: [{ name: 'Gerung', desa: ['Gerung'] }] },
      { name: 'Mataram', kec: [{ name: 'Mataram', desa: ['Mataram'] }, { name: 'Sandubaya', desa: ['Sandubaya'] }] }
    ]},
    { prov: 'Bali', kota: [
      { name: 'Badung', kec: [{ name: 'Mengwi', desa: ['DEPO MENGWI'] }, { name: 'Kuta', desa: ['Kuta'] }] },
      { name: 'Buleleng', kec: [{ name: 'Singaraja', desa: ['DEPO SINGARAJA'] }] },
      { name: 'Denpasar', kec: [{ name: 'Denpasar', desa: ['Denpasar'] }, { name: 'Denpasar Barat', desa: ['Denpasar Barat'] }] },
      { name: 'Karangasem', kec: [{ name: 'Karangasem', desa: ['Karangasem'] }] },
      { name: 'Klungkung', kec: [{ name: 'Klungkung', desa: ['Klungkung'] }] },
      { name: 'Tabanan', kec: [{ name: 'Tabanan', desa: ['Tabanan'] }] }
    ]},
    { prov: 'Jawa Timur', kota: [
      { name: 'Surabaya', kec: [{ name: 'Surabaya', desa: ['Surabaya'] }] },
      { name: 'Malang', kec: [{ name: 'Malang', desa: ['Malang'] }] }
    ]}
  ];

  /* [Tujuan, CDD 8T, CDDL 10T, FUSO 18T, TRONTON 23T, Rate/Ton] */
  const T = [
    ['DEPO LOMBOK TIMUR', 1480000, 1850000, 3330000, 4255000, 185000],
    ['DEPO LOMBOK UTARA', 1160000, 1450000, 2610000, 3335000, 145000],
    ['PS LOMBOK UTARA - CV. LANCAR JAYA AGU', 1760000, 2200000, 3960000, 5060000, 220000],
    ['DEPO MENGWI', 4000000, 5000000, 9000000, 11500000, 500000],
    ['DEPO SINGARAJA', 4800000, 6000000, 10800000, 13800000, 600000],
    ['PS KARANGASEM - CV. AMERTA NANDINI-93', 4000000, 5000000, 9000000, 11500000, 500000],
    ['PS KLUNGKUNG - CV. GUNUNG RB ABADI-6', 4000000, 5000000, 9000000, 11500000, 500000],
    ['TOKO AGUNG SANDUBAYA GROSIR', 1480000, 1850000, 3330000, 4255000, 185000],
    ['TOKO SENTRAL PANGAN LOMBOK', 1480000, 1850000, 3330000, 4255000, 185000],
    ['TOKO JUNAIDI LOMBOK', 1640000, 2050000, 3690000, 4715000, 205000],
    ['TOKO KARYA ANUGERAH LOMBOK', 1480000, 1850000, 3330000, 4255000, 185000],
    ['TOKO CAHAYA BARU MATARAM', 1480000, 1850000, 3330000, 4255000, 185000],
    ['TOKO ASLI JAYA LOMBOK', 1640000, 2050000, 3690000, 4715000, 205000],
    ['TOKO PUTRA LOMBOK', 1480000, 1850000, 3330000, 4255000, 185000],
    ['TOKO WARTA PAK SANDUBAYA MATARAM', 1480000, 1850000, 3330000, 4255000, 185000],
    ['TOKO EDI MATARAM LOMBOK', 1400000, 1750000, 3150000, 4025000, 175000],
    ['TOKO SEMUA BERSAUDARA GROSIR LBK', 1560000, 1950000, 3510000, 4485000, 195000],
    ['TOKO BUNGA HARUM LOMBOK TIMUR', 1160000, 1450000, 2610000, 3335000, 145000],
    ['TOKO CENTRAL LOMBOK TIMUR', 1160000, 1450000, 2610000, 3335000, 145000],
    ['TOKO CV FALISHA JAYA LOTIM', 1080000, 1350000, 2430000, 3105000, 135000],
    ['TOKO CV ROPAAZ LOTIM', 1160000, 1450000, 2610000, 3335000, 145000],
    ['TOKO CV ALIZA JAYA LOTIM', 1160000, 1450000, 2610000, 3335000, 145000],
    ['TOKO BISMILLAH LOTIM', 1400000, 1750000, 3150000, 4025000, 175000],
    ['TOKO MOGA SUKSES LOTIM', 1400000, 1750000, 3150000, 4025000, 175000],
    ['TOKO IBU FAT LOTIM', 1200000, 1500000, 2700000, 3450000, 150000],
    ['TOKO HIRO GROSIR LOTIM', 1160000, 1450000, 2610000, 3335000, 145000],
    ['TOKO BAROKAH TOKO', 1160000, 1450000, 2610000, 3335000, 145000],
    ['TOKO CV. PAS FAMILY', 1160000, 1450000, 2610000, 3335000, 145000]
  ];
  const penawaranItems = T.map(r => ({ tujuan: r[0], prices: { CDD: r[1], CDDL: r[2], FUSO: r[3], TRONTON: r[4] }, rateTon: r[5] }));

  const penawaran = [{
    id: 'PEN-2026-001', no: '001/SP/XI/2026', name: 'PEN-2026-001',
    customer: 'PT TRITEGUH MANUNGGAL SEJATI / GarudaFood',
    date: '2026-11-01', alamatMuat: 'Pabrik Terara', top: 30,
    note: 'Harga belum termasuk bongkar muat. TOP 30 Hari. Harga bisa berubah jika BBM & tiket penyeberangan naik.',
    items: penawaranItems
  }];

  return { armadaTypes, wilayah, penawaran };
});
