/* Logika murni (tanpa OpenLayers/DOM) untuk filter dan ringkasan data. Diuji terpisah di Node. */
(function (root) {
  'use strict';

  var ZONA = ['Zona Sejuk', 'Zona Panas Sedang', 'Zona Panas Tinggi'];
  var COLOR = {
    'Zona Sejuk': '#3b82c4',
    'Zona Panas Sedang': '#f0a830',
    'Zona Panas Tinggi': '#d6453d',
    'Tidak ada data': '#cfcfcf'
  };
  var PEMB = ['Permukiman', 'Perdagangan', 'Perkantoran'];
  var IKON = { 'Permukiman': 'rumah', 'Perdagangan': 'toko', 'Perkantoran': 'kantor' };
  var IKON_NAMA = { rumah: 'Rumah (permukiman)', toko: 'Toko (perdagangan)', kantor: 'Gedung (perkantoran)' };
  var SUHU_MIN = 28, SUHU_MAX = 40;

  function defaultFilter() {
    return { zona: new Set(ZONA), pemb: new Set(PEMB), kec: 'ALL', tanggal: 'ALL', suhuMin: SUHU_MIN };
  }

  function kecKey(p) { return p.kecamatan; }

  /* true bila titik (objek properti) lolos semua filter */
  function passPoint(p, f) {
    if (!f.zona.has(p.zona_panas)) return false;
    if (!f.pemb.has(p.pembangunan)) return false;
    if (f.kec !== 'ALL' && kecKey(p) !== f.kec) return false;
    if (f.tanggal !== 'ALL' && p.tanggal_survei !== f.tanggal) return false;
    if (p.suhu_c < f.suhuMin) return false;
    return true;
  }

  function mean(arr) {
    var v = arr.filter(function (x) { return x !== null && x !== undefined; });
    if (!v.length) return null;
    return v.reduce(function (a, b) { return a + b; }, 0) / v.length;
  }

  /* ringkasan dari daftar properti titik */
  function summarize(list) {
    return {
      n: list.length,
      suhu: mean(list.map(function (p) { return p.suhu_c; })),
      hum: mean(list.map(function (p) { return p.kelembapan_persen; })),
      veg: mean(list.map(function (p) { return p.vegetasi; })),
      skor: mean(list.map(function (p) { return p.skor_uhi; }))
    };
  }

  function countBy(list, fn) {
    var o = {};
    list.forEach(function (p) { var k = fn(p); o[k] = (o[k] || 0) + 1; });
    return o;
  }

  /* radius titik 6..14 px menurut suhu */
  function radiusFor(suhu) {
    var t = (suhu - SUHU_MIN) / (SUHU_MAX - SUHU_MIN);
    return 6 + Math.max(0, Math.min(1, t)) * 8;
  }


  /* ikon bangunan (SVG): lingkaran berwarna menurut kelas suhu + simbol putih rumah / toko / gedung kantor */
  function iconSvg(jenis, color, px, selected) {
    var ikon = IKON[jenis] || 'rumah';
    var g;
    if (ikon === 'rumah') {
      g = '<path d="M20 9.5 31.5 19.5H28.5V30.5H11.5V19.5H8.5Z" fill="#fff"/><rect x="17.5" y="22.5" width="5" height="8" fill="' + color + '"/>';
    } else if (ikon === 'toko') {
      g = '<path d="M11 10.5H29L31.5 18.5H8.5Z" fill="#fff"/><rect x="10.5" y="19.5" width="19" height="11" fill="#fff"/>' +
          '<rect x="17" y="22.5" width="6" height="8" fill="' + color + '"/>';
    } else {
      g = '<rect x="11.5" y="8.5" width="17" height="22" fill="#fff"/>' +
          '<rect x="14.5" y="12" width="3.5" height="3.5" fill="' + color + '"/><rect x="22" y="12" width="3.5" height="3.5" fill="' + color + '"/>' +
          '<rect x="14.5" y="18" width="3.5" height="3.5" fill="' + color + '"/><rect x="22" y="18" width="3.5" height="3.5" fill="' + color + '"/>' +
          '<rect x="17.5" y="24.5" width="5" height="6" fill="' + color + '"/>';
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + px + '" height="' + px + '" viewBox="0 0 40 40">' +
      '<circle cx="20" cy="20" r="18" fill="' + color + '" stroke="' + (selected ? '#111827' : '#ffffff') + '" stroke-width="' + (selected ? 3.5 : 2.5) + '"/>' + g + '</svg>';
  }

  function iconUri(jenis, color, px, selected) {
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(iconSvg(jenis, color, px, selected));
  }

  /* ukuran ikon 26..40 px menurut suhu */
  function iconSize(suhu) {
    var t = (suhu - SUHU_MIN) / (SUHU_MAX - SUHU_MIN);
    return Math.round(26 + Math.max(0, Math.min(1, t)) * 14);
  }

  function fmt(v, d) {
    if (v === null || v === undefined || isNaN(v)) return '-';
    return Number(v).toFixed(d === undefined ? 1 : d).replace('.', ',');
  }

  function rgba(hex, a) {
    var n = parseInt(hex.slice(1), 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function shortName(n) { return String(n).replace(/^Jalan /, ''); }

  function tanggalID(iso) {
    var b = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    var p = iso.split('-');
    return parseInt(p[2], 10) + ' ' + b[parseInt(p[1], 10) - 1] + ' ' + p[0];
  }

  /* isi popup (HTML) */
  function popupPoint(p) {
    var h = '<h3>' + esc(p.nama) + '</h3><table>';
    function row(k, v) { h += '<tr><th>' + k + '</th><td>' + v + '</td></tr>'; }
    row('Kecamatan', esc(p.kecamatan));
    row('Waktu survei', tanggalID(p.tanggal_survei) + ', ' + esc(p.jam_survei) + ' WIB');
    row('Suhu', fmt(p.suhu_c, 0) + ' &deg;C');
    row('Kelembapan', fmt(p.kelembapan_persen, 0) + ' %');
    row('Vegetasi', p.vegetasi === null ? 'tidak dicatat' : p.vegetasi + ' (skor survei)');
    row('Lebar / panjang jalan', fmt(p.lebar_jalan_m, 2) + ' m / ' + fmt(p.panjang_jalan_m, 0) + ' m');
    row('Jenis bangunan', '<span class="ico">' + iconSvg(p.pembangunan, COLOR[p.zona_panas], 18, false) + '</span> ' + esc(p.pembangunan));
    row('Elevasi', fmt(p.elevasi_m, 1) + ' m');
    row('Skor UHI', fmt(p.skor_uhi, 1) + ' (peringkat ' + p.peringkat_skor + ' dari 20)');
    row('Kelas suhu', '<b style="color:' + COLOR[p.zona_panas] + '">' + esc(p.zona_panas) + '</b>');
    row('Titik lain &le; 1 km', p.titik_dalam_1km + (p.titik_dalam_1km ? ' (suhu rata-rata ' + fmt(p.suhu_rata2_tetangga_1km_c, 1) + ' &deg;C)' : ''));
    if (p.foto) row('Foto', '<a href="' + esc(p.foto) + '" target="_blank" rel="noopener">buka folder foto</a>');
    return h + '</table>';
  }

  function popupPoly(p, tipe) {
    var judul = tipe === 'kec' ? p.nama_kecamatan : p.nama;
    var h = '<h3>' + esc(judul) + '</h3><table>';
    function row(k, v) { h += '<tr><th>' + k + '</th><td>' + v + '</td></tr>'; }
    row('Luas', fmt(p.luas_ha, 1) + ' ha');
    row('Titik survei', p.jml_titik);
    if (tipe === 'kec') row('Titik anggota', esc(p.titik_anggota));
    if (p.jml_titik) {
      row('Suhu rata-rata', fmt(p.suhu_avg, 2) + ' &deg;C (' + fmt(p.suhu_min, 0) + '&ndash;' + fmt(p.suhu_max, 0) + ')');
      row('Kelembapan rata-rata', fmt(p.kelembapan_avg, 1) + ' %');
      row('Vegetasi rata-rata', fmt(p.vegetasi_avg, 2));
      row('Skor UHI', fmt(p.skor_uhi, 1));
    }
    if (tipe === 'kec') row('Jenis bangunan', esc(p.pembangunan));
    row('Klasifikasi', '<b style="color:' + COLOR[p.zona_panas] + '">' + esc(p.zona_panas) + '</b>');
    return h + '</table>';
  }

  function popupBuffer(p) {
    var h = '<h3>Buffer ' + p.radius_m + ' m: ' + esc(p.titik) + '</h3><table>';
    function row(k, v) { h += '<tr><th>' + k + '</th><td>' + v + '</td></tr>'; }
    row('Luas buffer', fmt(p.luas_ha, 1) + ' ha');
    row('Suhu titik', fmt(p.suhu_c, 0) + ' &deg;C');
    row('Kelas suhu', '<b style="color:' + COLOR[p.zona_panas] + '">' + esc(p.zona_panas) + '</b>');
    row('Kecamatan', esc(p.kecamatan));
    row('Buffer bersinggungan', p.buffer_bersinggungan);
    row('Titik lain &le; 1 km', p.titik_dalam_1km + (p.titik_dalam_1km ? ' (suhu rata-rata ' + fmt(p.suhu_rata2_tetangga_1km, 1) + ' &deg;C)' : ''));
    return h + '</table>';
  }

  function popupLine(p) {
    var h = '<h3>' + esc(p.nama) + '</h3><table>';
    function row(k, v) { h += '<tr><th>' + k + '</th><td>' + v + '</td></tr>'; }
    row('Tanggal', tanggalID(p.tanggal_survei));
    row('Jam', esc(p.jam_mulai) + ' &ndash; ' + esc(p.jam_selesai) + ' WIB');
    row('Jumlah titik', p.jumlah_titik);
    row('Urutan titik', esc(p.urutan_titik));
    row('Panjang garis lurus', fmt(p.panjang_garis_lurus_m / 1000, 2) + ' km');
    row('Suhu rata-rata', fmt(p.suhu_rata2_c, 2) + ' &deg;C');
    return h + '</table>';
  }

  var api = {
    ZONA: ZONA, COLOR: COLOR, PEMB: PEMB, IKON: IKON, IKON_NAMA: IKON_NAMA, iconSvg: iconSvg, iconUri: iconUri, iconSize: iconSize, SUHU_MIN: SUHU_MIN, SUHU_MAX: SUHU_MAX,
    defaultFilter: defaultFilter, kecKey: kecKey, passPoint: passPoint, summarize: summarize,
    countBy: countBy, radiusFor: radiusFor, fmt: fmt, rgba: rgba, esc: esc, shortName: shortName,
    tanggalID: tanggalID, popupPoint: popupPoint, popupPoly: popupPoly, popupBuffer: popupBuffer, popupLine: popupLine
  };
  root.Logic = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
