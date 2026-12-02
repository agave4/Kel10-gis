/* WebGIS UHI Jalan Pekanbaru - Kelompok 10. Membutuhkan OpenLayers (global `ol`), data.js (window.DATA) dan logic.js. */
(function () {
  'use strict';
  var L = window.Logic, D = window.DATA;

  function $(id) { return document.getElementById(id); }

  function showError(msg) {
    var e = $('error');
    e.textContent = msg;
    e.style.display = 'block';
  }
  window.addEventListener('error', function (ev) { showError('Terjadi kesalahan: ' + ev.message); });

  if (typeof ol === 'undefined') {
    showError('OpenLayers gagal dimuat. Pastikan komputer terhubung ke internet lalu muat ulang halaman (F5).');
    return;
  }
  if (!D || !D.titik) {
    showError('Data (data/data.js) tidak ditemukan.');
    return;
  }

  /* ---------------------------------------------------------------- data -> fitur */
  var geojson = new ol.format.GeoJSON();
  function read(fc) {
    return geojson.readFeatures(fc, { dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' });
  }
  var srcTitik = new ol.source.Vector({ features: read(D.titik) });
  var srcJalur = new ol.source.Vector({ features: read(D.jalur) });
  var srcZona = new ol.source.Vector({ features: read(D.kec) });
  var srcBuf = new ol.source.Vector({ features: read(D.buffer) });
  var srcArea = new ol.source.Vector({ features: read(D.area) });
  var ptById = {};
  D.titik.features.forEach(function (f) { ptById[f.properties.id] = f.properties; });

  var filter = L.defaultFilter();
  var selectedId = null;
  var map; // diisi di bawah

  /* ---------------------------------------------------------------- gaya */
  var Style = ol.style.Style, Fill = ol.style.Fill, Stroke = ol.style.Stroke, Circle = ol.style.Circle, Text = ol.style.Text;
  var DAY_COLOR = ['#6d28d9', '#0e7490', '#b45309', '#be185d'];

  function zoomNow() { var z = map && map.getView().getZoom(); return z === undefined ? 12 : z; }

  var iconCache = {};
  function iconStyle(p, sel) {
    var px = L.iconSize(p.suhu_c), col = L.COLOR[p.zona_panas];
    var key = p.pembangunan + '|' + col + '|' + px + '|' + (sel ? 1 : 0);
    if (!iconCache[key]) {
      iconCache[key] = new ol.style.Icon({ src: L.iconUri(p.pembangunan, col, px, sel), width: px, height: px });
    }
    return { img: iconCache[key], px: px };
  }

  function styleTitik(f) {
    var p = f.getProperties();
    if (!L.passPoint(p, filter)) return null;
    var ic = iconStyle(p, selectedId === p.id);
    var out = [];
    if (p.suhu_c >= 37) {
      out.push(new Style({ image: new Circle({ radius: ic.px / 2 + 5, stroke: new Stroke({ color: '#d6453d', width: 2, lineDash: [4, 3] }) }) }));
    }
    out.push(new Style({
      image: ic.img,
      text: zoomNow() >= 14 ? new Text({
        text: L.shortName(p.nama), offsetY: -(ic.px / 2 + 10), font: '600 11px Segoe UI, Arial, sans-serif',
        fill: new Fill({ color: '#111827' }), stroke: new Stroke({ color: '#ffffff', width: 3 })
      }) : undefined
    }));
    return out;
  }

  function styleZona(f) {
    var p = f.getProperties();
    var dim = filter.kec !== 'ALL' && filter.kec !== p.nama_kecamatan;
    var chosen = filter.kec === p.nama_kecamatan;
    return new Style({
      fill: new Fill({ color: L.rgba(L.COLOR[p.zona_panas], dim ? 0.10 : 0.38) }),
      stroke: new Stroke({ color: chosen ? '#111827' : '#6b7280', width: chosen ? 3 : 1.5 }),
      text: zoomNow() >= 11 ? new Text({
        text: p.nama_kecamatan, font: '700 12px Segoe UI, Arial, sans-serif',
        fill: new Fill({ color: '#374151' }), stroke: new Stroke({ color: '#ffffff', width: 3 })
      }) : undefined
    });
  }

  function styleBuf(f) {
    var p = f.getProperties();
    var pt = ptById[p.id_titik];
    if (pt && !L.passPoint(pt, filter)) return null;
    return new Style({
      stroke: new Stroke({ color: L.COLOR[p.zona_panas], width: 1.5 }),
      fill: new Fill({ color: L.rgba(L.COLOR[p.zona_panas], 0.14) })
    });
  }

  function styleArea() {
    return new Style({
      stroke: new Stroke({ color: '#1f2937', width: 2, lineDash: [10, 6] }),
      fill: new Fill({ color: 'rgba(31,41,55,0.02)' })
    });
  }

  function styleJalur(f) {
    var i = parseInt(String(f.get('id')).replace('J', ''), 10) - 1;
    var tgl = filter.tanggal;
    if (tgl !== 'ALL' && f.get('tanggal_survei') !== tgl) return null;
    return new Style({ stroke: new Stroke({ color: DAY_COLOR[i % DAY_COLOR.length], width: 2.5, lineDash: [8, 6] }) });
  }

  /* ---------------------------------------------------------------- peta dasar & layer */
  // Tampilan dibatasi pada wilayah Kota Pekanbaru (bounding box): peta tidak bisa digeser/diperkecil ke luar kota
  var PKU = ol.proj.transformExtent([101.24, 0.36, 101.60, 0.74], 'EPSG:4326', 'EPSG:3857');
  var base = {
    osm: new ol.layer.Tile({ extent: PKU, source: new ol.source.OSM() }),
    carto: new ol.layer.Tile({
      extent: PKU,
      visible: false,
      source: new ol.source.XYZ({
        url: 'https://{a-d}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png',
        attributions: '&copy; OpenStreetMap contributors &copy; CARTO', maxZoom: 19
      })
    }),
    esri: new ol.layer.Tile({
      extent: PKU,
      visible: false,
      source: new ol.source.XYZ({
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        attributions: 'Tiles &copy; Esri', maxZoom: 19
      })
    })
  };
  var lyr = {
    area: new ol.layer.Vector({ source: srcArea, style: styleArea, visible: false, zIndex: 0 }),
    buf: new ol.layer.Vector({ source: srcBuf, style: styleBuf, visible: false, zIndex: 1 }),
    zona: new ol.layer.Vector({ source: srcZona, style: styleZona, zIndex: 2 }),
    jalur: new ol.layer.Vector({ source: srcJalur, style: styleJalur, zIndex: 3 }),
    titik: new ol.layer.Vector({ source: srcTitik, style: styleTitik, zIndex: 4 })
  };

  map = new ol.Map({
    target: 'map',
    layers: [base.osm, base.carto, base.esri, lyr.area, lyr.buf, lyr.zona, lyr.jalur, lyr.titik],
    view: new ol.View({ center: ol.proj.fromLonLat([101.44, 0.55]), zoom: 12, minZoom: 10, maxZoom: 19, extent: PKU })
  });
  map.addControl(new ol.control.ScaleLine());

  var popupEl = $('popup'), popupBody = $('popup-body');
  var overlay = new ol.Overlay({ element: popupEl, autoPan: { animation: { duration: 200 } }, positioning: 'bottom-center', offset: [0, -12] });
  map.addOverlay(overlay);
  $('popup-close').addEventListener('click', function (e) { e.preventDefault(); closePopup(); });

  function closePopup() { overlay.setPosition(undefined); selectedId = null; lyr.titik.changed(); }

  function fitAll() {
    map.getView().fit(srcTitik.getExtent(), { padding: [60, 60, 60, 60], maxZoom: 15, duration: 400 });
  }
  function fitPekanbaru() { map.getView().fit(PKU, { duration: 400 }); }

  /* ---------------------------------------------------------------- klik -> popup */
  var PRIORITY = [lyr.titik, lyr.jalur, lyr.zona, lyr.buf, lyr.area];
  map.on('click', function (ev) {
    var hits = [];
    map.forEachFeatureAtPixel(ev.pixel, function (feat, layer) { hits.push({ f: feat, l: layer }); }, { hitTolerance: 5 });
    if (!hits.length) { closePopup(); return; }
    hits.sort(function (a, b) { return PRIORITY.indexOf(a.l) - PRIORITY.indexOf(b.l); });
    showPopup(hits[0].f, hits[0].l, ev.coordinate);
  });
  map.on('pointermove', function (ev) {
    if (ev.dragging) return;
    map.getTargetElement().style.cursor = map.hasFeatureAtPixel(ev.pixel, { hitTolerance: 5 }) ? 'pointer' : '';
  });
  map.getView().on('change:resolution', function () { lyr.titik.changed(); lyr.zona.changed(); });

  function showPopup(feat, layer, coord) {
    var p = feat.getProperties();
    var html;
    if (layer === lyr.titik) { html = L.popupPoint(p); selectedId = p.id; }
    else if (layer === lyr.jalur) { html = L.popupLine(p); selectedId = null; }
    else if (layer === lyr.zona) { html = L.popupPoly(p, 'kec'); selectedId = null; }
    else if (layer === lyr.buf) { html = L.popupBuffer(p); selectedId = null; }
    else { html = L.popupPoly(p, 'area'); selectedId = null; }
    popupBody.innerHTML = html;
    overlay.setPosition(layer === lyr.titik ? feat.getGeometry().getCoordinates() : coord);
    lyr.titik.changed();
  }

  /* ---------------------------------------------------------------- panel kontrol */
  var titikProps = D.titik.features.map(function (f) { return f.properties; });
  var perZona = L.countBy(titikProps, function (p) { return p.zona_panas; });
  var perPemb = L.countBy(titikProps, function (p) { return p.pembangunan; });

  function buildChecks(container, items, counts, color, onChange) {
    var el = $(container);
    items.forEach(function (name) {
      var lab = document.createElement('label');
      lab.className = 'check';
      var cb = document.createElement('input');
      cb.type = 'checkbox'; cb.checked = true; cb.value = name;
      cb.addEventListener('change', onChange);
      lab.appendChild(cb);
      if (color) { var sw = document.createElement('span'); sw.className = 'swatch'; sw.style.background = color[name]; lab.appendChild(sw); }
      lab.appendChild(document.createTextNode(' ' + name + ' (' + (counts[name] || 0) + ')'));
      el.appendChild(lab);
    });
  }

  function readChecks(container) {
    var s = new Set();
    $(container).querySelectorAll('input:checked').forEach(function (c) { s.add(c.value); });
    return s;
  }

  // layer
  ['titik', 'jalur', 'zona', 'buf', 'area'].forEach(function (k) {
    $('lyr-' + k).addEventListener('change', function (e) { lyr[k].setVisible(e.target.checked); });
  });

  buildChecks('f-zona', L.ZONA, perZona, L.COLOR, onFilter);
  buildChecks('f-pemb', L.PEMB.filter(function (n) { return perPemb[n]; }), perPemb, null, onFilter);

  // list box kecamatan
  var selZs = $('f-kec');
  function addOpt(sel, value, text) { var o = document.createElement('option'); o.value = value; o.textContent = text; sel.appendChild(o); }
  addOpt(selZs, 'ALL', 'Semua kecamatan (' + titikProps.length + ' titik)');
  var zsNames = [];
  titikProps.forEach(function (p) { if (zsNames.indexOf(p.kecamatan) < 0) zsNames.push(p.kecamatan); });
  zsNames.sort();
  var perZs = L.countBy(titikProps, L.kecKey);
  zsNames.forEach(function (n) { addOpt(selZs, n, n + ' (' + perZs[n] + ')'); });
  selZs.value = 'ALL'; // list box (size > 1) tidak punya pilihan awal, jadi pilih "Semua" secara eksplisit
  selZs.addEventListener('change', function () { onFilter(); zoomToSelection(); });

  // list box tanggal
  var selTgl = $('f-tgl');
  addOpt(selTgl, 'ALL', 'Semua tanggal');
  var tgls = [];
  titikProps.forEach(function (p) { if (tgls.indexOf(p.tanggal_survei) < 0) tgls.push(p.tanggal_survei); });
  tgls.sort();
  var perTgl = L.countBy(titikProps, function (p) { return p.tanggal_survei; });
  tgls.forEach(function (t) { addOpt(selTgl, t, L.tanggalID(t) + ' (' + perTgl[t] + ' titik)'); });
  selTgl.addEventListener('change', onFilter);

  // slider suhu
  var rng = $('f-suhu');
  rng.min = L.SUHU_MIN; rng.max = L.SUHU_MAX; rng.value = L.SUHU_MIN; rng.step = 1;
  rng.addEventListener('input', onFilter);

  // peta dasar
  $('f-base').addEventListener('change', function (e) {
    Object.keys(base).forEach(function (k) { base[k].setVisible(k === e.target.value); });
  });

  $('btn-reset').addEventListener('click', function () {
    $('f-zona').querySelectorAll('input').forEach(function (c) { c.checked = true; });
    $('f-pemb').querySelectorAll('input').forEach(function (c) { c.checked = true; });
    selZs.value = 'ALL'; selTgl.value = 'ALL'; rng.value = L.SUHU_MIN;
    onFilter(); closePopup(); fitAll();
  });
  $('btn-fokus').addEventListener('click', fitPekanbaru);
  $('btn-titik').addEventListener('click', fitAll);

  function onFilter() {
    filter = {
      zona: readChecks('f-zona'), pemb: readChecks('f-pemb'),
      kec: selZs.value || 'ALL', tanggal: selTgl.value || 'ALL', suhuMin: parseFloat(rng.value) || L.SUHU_MIN
    };
    $('suhu-val').textContent = rng.value + ' °C';
    lyr.titik.changed(); lyr.zona.changed(); lyr.buf.changed(); lyr.jalur.changed();
    refreshSummary();
  }

  function visibleProps() { return titikProps.filter(function (p) { return L.passPoint(p, filter); }); }

  function refreshSummary() {
    var vis = visibleProps();
    var s = L.summarize(vis);
    $('sum-n').textContent = vis.length + ' dari ' + titikProps.length;
    $('sum-suhu').textContent = L.fmt(s.suhu, 1) + ' °C';
    $('sum-hum').textContent = L.fmt(s.hum, 1) + ' %';
    $('sum-veg').textContent = L.fmt(s.veg, 2);
    $('sum-skor').textContent = L.fmt(s.skor, 1);
    var tb = $('tbl').querySelector('tbody');
    tb.innerHTML = '';
    vis.slice().sort(function (a, b) { return b.skor_uhi - a.skor_uhi; }).forEach(function (p) {
      var tr = document.createElement('tr');
      tr.innerHTML = '<td><span class="swatch" style="background:' + L.COLOR[p.zona_panas] + '"></span> ' + L.esc(L.shortName(p.nama)) +
        '</td><td class="num">' + L.fmt(p.suhu_c, 0) + '</td><td class="num">' + L.fmt(p.skor_uhi, 1) + '</td>';
      tr.addEventListener('click', function () { focusPoint(p.id); });
      tb.appendChild(tr);
    });
    if (!vis.length) tb.innerHTML = '<tr><td colspan="3" class="empty">Tidak ada titik yang sesuai filter.</td></tr>';
  }

  function focusPoint(id) {
    var f = srcTitik.getFeatures().filter(function (x) { return x.get('id') === id; })[0];
    if (!f) return;
    map.getView().animate({ center: f.getGeometry().getCoordinates(), zoom: Math.max(zoomNow(), 15), duration: 400 });
    showPopup(f, lyr.titik);
  }

  function zoomToSelection() {
    var v = selZs.value;
    if (v === 'ALL') { fitAll(); return; }
    var ext = ol.extent.createEmpty();
    srcZona.getFeatures().forEach(function (f) { if (f.get('nama_kecamatan') === v) ol.extent.extend(ext, f.getGeometry().getExtent()); });
    if (!ol.extent.isEmpty(ext)) map.getView().fit(ext, { padding: [60, 60, 60, 60], maxZoom: 15, duration: 400 });
  }

  /* ---------------------------------------------------------------- legenda & awal */
  var lg = $('legend-zona');
  L.ZONA.forEach(function (z) {
    var d = document.createElement('div');
    d.className = 'lg-row';
    d.innerHTML = '<span class="swatch" style="background:' + L.COLOR[z] + '"></span> ' + L.esc(z);
    lg.appendChild(d);
  });

  var lgi = $('legend-ikon');
  L.PEMB.filter(function (n) { return perPemb[n]; }).forEach(function (n) {
    var d = document.createElement('div');
    d.className = 'lg-row';
    d.innerHTML = L.iconSvg(n, '#9ca3af', 22, false) + ' ' + L.esc(L.IKON_NAMA[L.IKON[n]]);
    lgi.appendChild(d);
  });

  onFilter();
  setTimeout(function () { map.updateSize(); fitAll(); }, 50);
  window.__app = { filter: function () { return filter; }, map: map, layers: lyr };
})();
