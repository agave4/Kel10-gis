"""Bangun data spasial Kelompok 10 (UHI & vegetasi, Pekanbaru).

Input : SIG_KEL_10.xlsx (titik survei) - satu-satunya sumber data.
Output: titik_survei, jalur_survei, polygon_kecamatan, polygon_buffer, polygon_area_studi, hasil_analisis (GeoJSON) + data.js
Polygon dibuat dari titik survei sendiri: polygon kecamatan (titik dikelompokkan menurut kecamatan pada tools/wilayah_titik.csv),
buffer titik, dan area studi. Output: titik_survei, jalur_survei, polygon_kecamatan, polygon_buffer, polygon_area_studi, hasil_analisis.
"""
import json, math, re, statistics as st, sys, os
from datetime import datetime
import openpyxl

XLSX, OUT = sys.argv[1], sys.argv[2]
WIL = sys.argv[3] if len(sys.argv) > 3 else os.path.join(os.path.dirname(os.path.abspath(__file__)), 'wilayah_titik.csv')
os.makedirs(OUT, exist_ok=True)

# ------------------------------------------------------------------ parameter analisis
W_T, W_H, W_V = 0.50, 0.25, 0.25          # bobot skor UHI
BUF_TITIK_M, BUF_ZONA_M, RADIUS_TETANGGA_M = 300, 200, 1000
SEJUK_MAX, SEDANG_MAX = 30.0, 33.0         # <30 sejuk ; 30-33 sedang ; >33 tinggi (acuan: >30 C terindikasi UHI)


def r6(x):
    return round(x, 6)


# ------------------------------------------------------------------ 1. titik survei
def num(s):
    return float(s.replace(',', '.'))


def find(p, d):
    return re.search(p, d, re.I)


ws = openpyxl.load_workbook(XLSX).active
raw = list(ws.iter_rows(values_only=True))[1:]
pts = []
for title, created, lat, lon, _n, _e, desc, elev, pic in raw:
    pj = find(r'panjang jalan\s*:?\s*([\d.,]+)\s*(km|m)?', desc)
    vg = find(r'vegetasi\s*:?\s*(\d+)', desc)
    dt = datetime.fromisoformat(created)
    pts.append(dict(
        nama=title.strip(), dt=dt, waktu=created, tanggal=dt.date().isoformat(), jam=dt.strftime('%H:%M'),
        suhu=num(find(r'suhu\s*:?\s*([\d.,]+)', desc).group(1)),
        hum=num(find(r'kelembapan\s*:?\s*([\d.,]+)', desc).group(1)),
        lebar=num(find(r'lebar jalan\s*:?\s*([\d.,]+)', desc).group(1)),
        panjang=round(num(pj.group(1)) * (1000 if (pj.group(2) or '').lower() == 'km' else 1), 1),
        veg=int(vg.group(1)) if vg else None,
        pemb='Perkantoran' if find(r'perkantoran|kantor', desc) else ('Perdagangan' if find(r'perdagangan', desc) else 'Permukiman'),
        elev=round(float(elev), 2), lat=lat, lon=lon, foto=pic))
pts.sort(key=lambda p: (p['dt'], p['nama']))
for i, p in enumerate(pts, 1):
    p['id'] = f'T{i:02d}'

# ------------------------------------------------------------------ 2. geometri bantu (proyeksi lokal, meter)
LAT0 = sum(p['lat'] for p in pts) / len(pts)
MX, MY = 111320 * math.cos(math.radians(LAT0)), 110574


def to_m(p):
    return (p['lon'] * MX, p['lat'] * MY)


def circle(cx, cy, r, n=48):
    """Lingkaran (cx, cy dalam meter) -> daftar titik lon/lat, berlawanan arah jarum jam."""
    return [((cx + r * math.cos(2 * math.pi * i / n)) / MX, (cy + r * math.sin(2 * math.pi * i / n)) / MY) for i in range(n)]


def hull(points):
    """Convex hull (monotone chain), hasil berlawanan arah jarum jam."""
    P = sorted(set(points))
    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lo, up = [], []
    for p in P:
        while len(lo) >= 2 and cross(lo[-2], lo[-1], p) <= 0:
            lo.pop()
        lo.append(p)
    for p in reversed(P):
        while len(up) >= 2 and cross(up[-2], up[-1], p) <= 0:
            up.pop()
        up.append(p)
    return lo[:-1] + up[:-1]


def poly_geom(ring):
    ring = [[r6(x), r6(y)] for x, y in ring]
    return {"type": "Polygon", "coordinates": [ring + [ring[0]]]}


def ring_area_ha(ring):
    a = 0
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        a += (x1 * MX) * (y2 * MY) - (x2 * MX) * (y1 * MY)
    return round(abs(a) / 2 / 10000, 1)


def inring(x, y, ring):
    c = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            c = not c
    return c


# ------------------------------------------------------------------ 3. polygon kecamatan (titik dikelompokkan menurut kecamatan)
import csv
XY = [to_m(p) for p in pts]
wil = {r['nama'].strip(): r['kecamatan'].strip() for r in csv.DictReader(open(WIL, encoding='utf-8'))}
assert set(wil) == {p['nama'] for p in pts}, 'wilayah_titik.csv harus memuat tepat 20 titik survei'
for p in pts:
    p['kecamatan'] = 'Kecamatan ' + wil[p['nama']]
names = sorted({p['kecamatan'] for p in pts}, key=lambda n: -st.mean(XY[i][1] for i, p in enumerate(pts) if p['kecamatan'] == n))  # utara -> selatan
zona_f = []
for k, nm in enumerate(names, 1):
    idx = [i for i, p in enumerate(pts) if p['kecamatan'] == nm]
    ring = hull([c for i in idx for c in circle(XY[i][0], XY[i][1], BUF_ZONA_M)])
    zona_f.append(dict(id=f'K{k}', nama=nm, idx=idx, ring=ring, luas=ring_area_ha(ring), geom=poly_geom(ring)))
for z in zona_f:
    for i in z['idx']:
        pts[i]['zona_id'] = z['id']

# Spatial Query: setiap titik harus berada di dalam polygon kecamatannya sendiri
for z in zona_f:
    assert all(inring(pts[i]['lon'], pts[i]['lat'], z['geom']['coordinates'][0]) for i in z['idx']), z['id']

# area studi = convex hull seluruh titik + buffer
ring_all = hull([c for xy_ in XY for c in circle(xy_[0], xy_[1], BUF_ZONA_M)])
area_geom, area_ha = poly_geom(ring_all), ring_area_ha(ring_all)

# buffer 300 m per titik + Spatial Query jarak (tetangga dalam 1 km)
def hav(a, b):
    R = 6371008.8
    la1, la2 = math.radians(a['lat']), math.radians(b['lat'])
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin(math.radians(b['lon'] - a['lon']) / 2) ** 2
    return 2 * R * math.asin(math.sqrt(h))


for p in pts:
    nb = [q for q in pts if q is not p and hav(p, q) <= RADIUS_TETANGGA_M]
    p['nb_n'] = len(nb)
    p['nb_suhu'] = round(st.mean(q['suhu'] for q in nb), 2) if nb else None
    p['buf_overlap'] = sum(1 for q in pts if q is not p and hav(p, q) <= 2 * BUF_TITIK_M)

# ------------------------------------------------------------------ 4. skor UHI
T = [p['suhu'] for p in pts]; H = [p['hum'] for p in pts]; V = [p['veg'] for p in pts if p['veg'] is not None]
RANGE = dict(suhu=(min(T), max(T)), kelembapan=(min(H), max(H)), vegetasi=(min(V), max(V)))


def skor(t, h, v):
    parts = []
    if t is not None:
        parts.append((W_T, (t - RANGE['suhu'][0]) / (RANGE['suhu'][1] - RANGE['suhu'][0])))
    if h is not None:
        parts.append((W_H, (RANGE['kelembapan'][1] - h) / (RANGE['kelembapan'][1] - RANGE['kelembapan'][0])))
    if v is not None:
        parts.append((W_V, (RANGE['vegetasi'][1] - v) / (RANGE['vegetasi'][1] - RANGE['vegetasi'][0])))
    if not parts:
        return None
    return round(100 * sum(w * s for w, s in parts) / sum(w for w, _ in parts), 1)


def kelas(t):
    if t is None:
        return 'Tidak ada data'
    return 'Zona Sejuk' if t < SEJUK_MAX else ('Zona Panas Sedang' if t <= SEDANG_MAX else 'Zona Panas Tinggi')


for p in pts:
    p['skor'] = skor(p['suhu'], p['hum'], p['veg'])
    p['zp'] = kelas(p['suhu'])
order = sorted(pts, key=lambda p: -p['skor'])
for p in pts:
    p['rank'] = 1 + sum(1 for q in pts if q['skor'] > p['skor'])


# ------------------------------------------------------------------ 5. Spatial Join (rata-rata per kecamatan)
def agg(sub):
    if not sub:
        return dict(jml_titik=0, suhu_avg=None, suhu_min=None, suhu_max=None, kelembapan_avg=None, vegetasi_avg=None,
                    lebar_avg=None, skor_uhi=None, zona_panas='Tidak ada data')
    sv = [p['suhu'] for p in sub]; hv = [p['hum'] for p in sub]; vv = [p['veg'] for p in sub if p['veg'] is not None]
    a = dict(jml_titik=len(sub), suhu_avg=round(st.mean(sv), 2), suhu_min=min(sv), suhu_max=max(sv),
             kelembapan_avg=round(st.mean(hv), 2), vegetasi_avg=round(st.mean(vv), 2) if vv else None,
             lebar_avg=round(st.mean(p['lebar'] for p in sub), 2))
    a['skor_uhi'] = skor(a['suhu_avg'], a['kelembapan_avg'], a['vegetasi_avg'])
    a['zona_panas'] = kelas(a['suhu_avg'])
    return a



for z in zona_f:
    sub = [pts[i] for i in z['idx']]
    z['agg'] = agg(sub)
    z['pemb'] = sorted({p['pemb'] for p in sub})
    z['titik'] = [p['nama'] for p in sub]


def xy(p):
    return [r6(p['lon']), r6(p['lat'])]


def fc(name, feats, **extra):
    d = {"type": "FeatureCollection", "name": name}
    d.update(extra)
    d["features"] = feats
    return d


def write(n, obj):
    with open(f'{OUT}/{n}.json', 'w', encoding='utf-8') as f:
        json.dump(obj, f, ensure_ascii=False, indent=1)


# ------------------------------------------------------------------ a. point
f_pt = [{"type": "Feature", "geometry": {"type": "Point", "coordinates": xy(p)},
         "properties": {"id": p['id'], "nama": p['nama'], "waktu_survei": p['waktu'], "tanggal_survei": p['tanggal'],
                        "jam_survei": p['jam'], "suhu_c": p['suhu'], "kelembapan_persen": p['hum'],
                        "lebar_jalan_m": p['lebar'], "panjang_jalan_m": p['panjang'], "vegetasi": p['veg'],
                        "pembangunan": p['pemb'], "elevasi_m": p['elev'], "kecamatan": p['kecamatan'],
                        "foto": p['foto']}} for p in pts]
write('titik_survei', fc('titik_survei', f_pt))

# ------------------------------------------------------------------ b. polyline: jalur survei per hari
days = {}
for p in pts:
    days.setdefault(p['tanggal'], []).append(p)
f_ln = []
for k, (d, ps) in enumerate(sorted(days.items()), 1):
    f_ln.append({"type": "Feature", "geometry": {"type": "LineString", "coordinates": [xy(p) for p in ps]},
                 "properties": {"id": f'J{k:02d}', "nama": f'Jalur survei hari ke-{k}', "tanggal_survei": d,
                                "jam_mulai": ps[0]['jam'], "jam_selesai": ps[-1]['jam'], "jumlah_titik": len(ps),
                                "urutan_titik": ' > '.join(p['nama'] for p in ps),
                                "panjang_garis_lurus_m": round(sum(hav(ps[i], ps[i + 1]) for i in range(len(ps) - 1)), 1),
                                "suhu_rata2_c": round(st.mean(p['suhu'] for p in ps), 2)}})
write('jalur_survei', fc('jalur_survei', f_ln))

# ------------------------------------------------------------------ c. polygon
f_zona = [{"type": "Feature", "geometry": z['geom'],
           "properties": dict({"id": z['id'], "nama_kecamatan": z['nama'], "luas_ha": z['luas'],
                               "pembangunan": ' & '.join(z['pemb']), "titik_anggota": ', '.join(z['titik'])}, **z['agg'])}
          for z in zona_f]
f_buf = [{"type": "Feature", "geometry": poly_geom(circle(XY[i][0], XY[i][1], BUF_TITIK_M)),
          "properties": {"id": f'B{i + 1:02d}', "titik": p['nama'], "id_titik": p['id'], "radius_m": BUF_TITIK_M,
                         "luas_ha": round(math.pi * BUF_TITIK_M ** 2 / 10000, 1), "suhu_c": p['suhu'],
                         "zona_panas": p['zp'], "kecamatan": p['kecamatan'],
                         "buffer_bersinggungan": p['buf_overlap'], "titik_dalam_1km": p['nb_n'],
                         "suhu_rata2_tetangga_1km": p['nb_suhu']}} for i, p in enumerate(pts)]
f_area = [{"type": "Feature", "geometry": area_geom,
           "properties": dict({"id": "AS1", "nama": "Area studi (convex hull titik survei + buffer 200 m)",
                               "luas_ha": area_ha}, **agg(pts))}]
write('polygon_kecamatan', fc('polygon_kecamatan', f_zona))
write('polygon_buffer', fc('polygon_buffer', f_buf))
write('polygon_area_studi', fc('polygon_area_studi', f_area))

# ------------------------------------------------------------------ d. hasil analisis (titik + ringkasan)
f_an = []
zmean = {z['id']: z['agg']['suhu_avg'] for z in zona_f}
for p in pts:
    others = [(hav(p, q), q['nama']) for q in pts if q is not p]
    dmin, nmin = min(others)
    f_an.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": xy(p)},
                 "properties": {"id": p['id'], "nama": p['nama'], "pembangunan": p['pemb'],
                                "kecamatan": p['kecamatan'], "suhu_c": p['suhu'], "kelembapan_persen": p['hum'],
                                "vegetasi": p['veg'], "skor_uhi": p['skor'], "peringkat_skor": p['rank'],
                                "zona_panas": p['zp'],
                                "selisih_suhu_dari_rata2_kecamatan_c": round(p['suhu'] - zmean[p['zona_id']], 2),
                                "titik_dalam_1km": p['nb_n'], "suhu_rata2_tetangga_1km_c": p['nb_suhu'],
                                "titik_terdekat": nmin, "jarak_titik_terdekat_m": round(dmin)}})
per_day = {d: dict(jumlah=len(ps), suhu_rata2=round(st.mean(p['suhu'] for p in ps), 1),
                   jam=f"{ps[0]['jam']}-{ps[-1]['jam']}") for d, ps in sorted(days.items())}
ringkasan = {
    "metode": ["Pengelompokan titik menurut kecamatan (%d kecamatan) dan pembuatan polygon kecamatan" % len(zona_f),
               "Buffer %d m per titik dan buffer %d m untuk poligon zona" % (BUF_TITIK_M, BUF_ZONA_M),
               "Spatial Query (titik dalam polygon kecamatan; titik tetangga dalam radius %d m)" % RADIUS_TETANGGA_M,
               "Spatial Join (rata-rata atribut per kecamatan)", "Skor UHI dan klasifikasi zona panas"],
    "parameter": {"bobot": {"suhu": W_T, "kelembapan_rendah": W_H, "vegetasi_rendah": W_V},
                  "rentang_normalisasi": {k: list(v) for k, v in RANGE.items()},
                  "klasifikasi_suhu_rata2": {"Zona Sejuk": "< 30 C", "Zona Panas Sedang": "30 - 33 C",
                                             "Zona Panas Tinggi": "> 33 C"},
                  "buffer_titik_m": BUF_TITIK_M, "buffer_zona_m": BUF_ZONA_M, "radius_tetangga_m": RADIUS_TETANGGA_M,
                  "jumlah_kecamatan": len(zona_f)},
    "area_studi": {"luas_ha": area_ha, "jumlah_titik": len(pts)},
    "statistik_titik": {"suhu_min": min(T), "suhu_max": max(T), "suhu_rata2": round(st.mean(T), 2),
                        "kelembapan_min": min(H), "kelembapan_max": max(H), "kelembapan_rata2": round(st.mean(H), 2),
                        "vegetasi_rata2": round(st.mean(V), 2), "skor_uhi_rata2": round(st.mean(p['skor'] for p in pts), 1),
                        "korelasi_vegetasi_suhu": round(st.correlation([p['veg'] for p in pts if p['veg'] is not None],
                                                                       [p['suhu'] for p in pts if p['veg'] is not None]), 2)},
    "per_hari_survei": per_day,
    "per_pembangunan": {k: agg([p for p in pts if p['pemb'] == k]) for k in sorted({p['pemb'] for p in pts})},
    "per_kecamatan": [dict(kecamatan=z['nama'], luas_ha=z['luas'], **z['agg']) for z in zona_f]}
write('hasil_analisis', fc('hasil_analisis', f_an, ringkasan=ringkasan))

# ------------------------------------------------------------------ data.js untuk WebGIS (tanpa server)
js = {k: json.load(open(f'{OUT}/{n}.json', encoding='utf-8')) for k, n in
      [('titik', 'titik_survei'), ('jalur', 'jalur_survei'), ('kec', 'polygon_kecamatan'), ('buffer', 'polygon_buffer'),
       ('area', 'polygon_area_studi'), ('analisis', 'hasil_analisis')]}
an = {f['properties']['id']: f['properties'] for f in js['analisis']['features']}
for f in js['titik']['features']:
    a = an[f['properties']['id']]
    f['properties'].update({"skor_uhi": a['skor_uhi'], "zona_panas": a['zona_panas'],
                            "peringkat_skor": a['peringkat_skor'], "titik_dalam_1km": a['titik_dalam_1km'],
                            "suhu_rata2_tetangga_1km_c": a['suhu_rata2_tetangga_1km_c']})
with open(f'{OUT}/data.js', 'w', encoding='utf-8') as f:
    f.write('// Data hasil survei Kelompok 10 (dibuat otomatis). Dimuat langsung agar aplikasi bisa dibuka tanpa server.\n')
    f.write('window.DATA = ' + json.dumps(js, ensure_ascii=False) + ';\n')

print(json.dumps(ringkasan, ensure_ascii=False, indent=1)[:7000])
