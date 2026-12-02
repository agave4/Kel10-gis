# UHI Jalan Pekanbaru - WebGIS Kelompok 10

WebGIS statis berbasis OpenLayers untuk menampilkan data survei suhu, kelembapan, dan vegetasi pada ruas jalan di Kota Pekanbaru.

## Cara menjalankan
1. Ekstrak zip ini.
2. Klik dua kali `index.html` (Chrome, Edge, atau Firefox). Tidak perlu server.
3. Komputer harus terhubung ke internet karena pustaka OpenLayers dan peta dasar dimuat dari CDN.

Jika muncul pesan "OpenLayers gagal dimuat", periksa koneksi internet lalu tekan F5.

## Fitur
- 5 layer: titik survei (point, ikon rumah / toko / gedung menurut jenis bangunan), jalur survei (polyline), kecamatan (polygon), buffer 300 m per titik (polygon), area studi (polygon).
- Filter: checkbox kelas suhu, checkbox jenis pembangunan, list box kecamatan, list box tanggal survei, slider suhu minimum.
- Visualisasi: warna menurut kelas suhu, warna dan ukuran ikon menurut suhu, cincin merah untuk suhu 37 C atau lebih, poligon berwarna menurut kelas suhu rata-rata.
- Popup atribut saat objek diklik, ringkasan hasil filter, daftar titik yang bisa diklik, legenda, 3 pilihan peta dasar, tombol Reset, Fokus Pekanbaru, dan Fokus titik survei. Peta dibatasi pada wilayah Kota Pekanbaru.

## Struktur
- `index.html`, `css/style.css`, `js/app.js` (peta), `js/logic.js` (logika filter).
- `data/*.json`: data GeoJSON (WGS 84). `data/data.js`: isi yang sama, dimuat langsung oleh halaman.
- `tools/build_data.py`: skrip pembuat data dari xlsx survei (polygon dibuat dari titik survei sendiri).
- `tools/wilayah_titik.csv`: kecamatan tiap titik survei (ubah di sini bila ada yang keliru, lalu jalankan ulang skrip).

## Membuat ulang data
    python tools/build_data.py SIG_KEL_10.xlsx data


## Mengunggah ke Vercel (agar bisa dibuka lewat tautan)
Aplikasi ini situs statis, jadi tidak perlu build.

Cara 1 (lewat GitHub):
1. Buat repositori GitHub, lalu unggah isi folder ini (index.html berada di akar repositori).
2. Di vercel.com pilih *Add New > Project*, impor repositori tersebut.
3. Framework Preset: *Other*. Biarkan Build Command dan Output Directory kosong, lalu *Deploy*.

Cara 2 (lewat terminal):
    npm i -g vercel
    cd webgis_uhi_kel10
    vercel --prod

Setelah selesai Vercel memberi tautan seperti https://nama-proyek.vercel.app.
