# Pembayaran QRIS Otomatis (Midtrans)

Pelanggan bisa membayar pesanan dengan **QRIS dinamis**: server menghitung total, Midtrans membuat kode QR
dengan nominal tetap, pelanggan scan dengan DANA / GoPay / OVO / ShopeePay / m-banking, lalu pembayaran
**langsung terverifikasi otomatis** (tanpa upload bukti dan tanpa verifikasi admin).
Cara lama (upload bukti transfer, diperiksa admin) tetap tersedia sebagai pilihan kedua.

## Alur

```
Pelanggan          Frontend (Bayar.jsx)          Backend                         Midtrans
   |  pilih "QRIS otomatis" |                        |                               |
   |----------------------->| POST /pembayaran/qris  |                               |
   |                        |----------------------->| hitung total pesanan          |
   |                        |                        |------ POST /v2/charge ------->|
   |                        |<----- qr_gambar -------|<-------- qr_string -----------|
   |  scan QR & bayar ------------------------------------------------------------->|
   |                        | GET /pembayaran/qris/:id (tiap 5 detik)                |
   |                        |----------------------->|---- GET /v2/{order}/status -->|
   |                        |                        |<------- settlement -----------|
   |                        |                        | pembayaran TERVERIFIKASI,     |
   |                        |<------ LUNAS ----------| pesanan DIPROSES, progres     |
   |                        |                        |<-- POST /api/midtrans/notifikasi (webhook, jika URL publik)
```

Status lunas terdeteksi lewat **dua jalur**: webhook dari Midtrans (butuh URL publik) dan pengecekan berkala
dari halaman bayar (tetap jalan di localhost). Keduanya aman dijalankan bersamaan, karena pembayaran hanya
dicatat satu kali.

## Cara mengaktifkan (sandbox / uji coba)

1. **Daftar akun Midtrans** di https://dashboard.midtrans.com (gratis), lalu pilih environment **Sandbox**.
2. Buka **Settings → Access Keys**, salin **Server Key** (diawali `SB-Mid-server-`).
3. Di `backend/.env` (contoh lengkap ada di `backend/.env.example`):
   ```
   MIDTRANS_SERVER_KEY=SB-Mid-server-xxxxxxxxxxxx
   MIDTRANS_IS_PRODUCTION=false
   ```
   Server Key **hanya** disimpan di backend. Jangan ditaruh di frontend atau di-commit ke GitHub.
4. Jalankan migrasi database (sekali):
   ```
   psql -U postgres -d lana_petshop -f backend/database/midtrans_migration.sql
   ```
   Supabase: tempel isi file di SQL Editor, lalu Run.
5. Pasang dependensi baru dan jalankan ulang backend:
   ```
   cd backend && npm install && npm run dev
   ```
6. Buka halaman bayar sebuah pesanan → pilih **QRIS otomatis** → **Tampilkan QRIS**.

### Mencoba membayar di sandbox

QRIS sandbox tidak bisa dibayar dengan uang sungguhan. Di halaman bayar (mode sandbox) ada tombol
**Salin URL QR**; buka **Simulator QRIS Midtrans** (https://simulator.sandbox.midtrans.com/v2/qris/index),
tempel URL tersebut, lalu klik bayar. Dalam beberapa detik halaman bayar berubah menjadi "Pembayaran QRIS berhasil".

### Webhook (opsional untuk localhost, wajib untuk production)

Di Dashboard Midtrans → **Settings → Payment → Notification URL**, isi:
```
https://<alamat-backend>/api/midtrans/notifikasi
```
Untuk mencoba webhook dari laptop, buka tunnel (mis. `ngrok http 3000`) dan pakai URL https dari ngrok.
Tanpa webhook pun pembayaran tetap terdeteksi lewat pengecekan berkala selama pelanggan membuka halaman bayar.

## Pindah ke production (uang asli)

1. Lengkapi data usaha dan aktifkan metode QRIS di akun Midtrans production.
2. Ganti `MIDTRANS_SERVER_KEY` dengan Server Key production dan set `MIDTRANS_IS_PRODUCTION=true`.
3. Daftarkan Notification URL production (HTTPS).
4. Biaya: Midtrans memotong biaya per transaksi berhasil (cek tarif QRIS terbaru di dashboard Midtrans).

## Pengaturan lain (`backend/.env`)

| Variabel | Default | Keterangan |
|---|---|---|
| `MIDTRANS_SERVER_KEY` | (kosong) | Kosong = QRIS otomatis nonaktif, pilihan tidak tampil di halaman bayar |
| `MIDTRANS_IS_PRODUCTION` | `false` | `true` = uang asli |
| `MIDTRANS_QRIS_ACQUIRER` | `gopay` | Penerbit QRIS di Midtrans: `gopay` atau `airpay shopee` |
| `MIDTRANS_EXPIRY_MENIT` | `15` | Masa berlaku satu QRIS |

## Endpoint baru

| Method & URL | Akses | Fungsi |
|---|---|---|
| `GET /api/pembayaran/qris/info` | Login (semua role) | `{ aktif, mode, kedaluwarsa_menit }` |
| `POST /api/pembayaran/qris` | Customer | Body `{ id_pesanan }`. Membuat QRIS (atau memakai ulang QRIS yang masih aktif). Respons: `order_id`, `total_harga`, `status`, `kedaluwarsa`, `qr_string`, `qr_gambar` (PNG data URL), `qr_url_simulator` (hanya sandbox) |
| `GET /api/pembayaran/qris/:idPesanan` | Customer pemilik | Status QRIS terbaru (`PENDING`, `LUNAS`, `KEDALUWARSA`, `GAGAL`, `BERMASALAH`), sekaligus menyamakan status dengan Midtrans |
| `POST /api/midtrans/notifikasi` | Publik (Midtrans) | Webhook. Ditolak 403 jika `signature_key` tidak valid |

## Keamanan yang diterapkan

- **Nominal dihitung server** dari data pesanan; nilai `total_harga` dari browser diabaikan.
- **Webhook diverifikasi** dengan `signature_key = SHA512(order_id + status_code + gross_amount + ServerKey)`,
  lalu status **diambil ulang dari Midtrans** sebagai sumber kebenaran.
- **Nominal dibandingkan** dengan tagihan; pembayaran dengan nominal berbeda tidak dianggap lunas, melainkan
  berstatus `BERMASALAH` + progres "Pembayaran Perlu Dicek" agar admin menindaklanjuti (pelanggan tidak bisa membuat QR baru).
- **Satu QR aktif per pesanan**: pembuatan QR dikunci per pesanan (`pg_advisory_xact_lock`), jadi dua klik/tab bersamaan
  tidak menghasilkan dua QR.
- **QR lama dihentikan** saat admin mengubah jadwal atau menghapus pesanan pet hotel, saat QR diganti yang baru,
  pesanan dibatalkan, atau pelanggan beralih ke upload bukti. Status lokal hanya diubah jika Midtrans mengonfirmasi.
- **Tetap jalan saat Midtrans gangguan**: pembatalan pesanan dan upload bukti manual tidak ikut gagal; QR dibiarkan
  PENDING dan pembayaran yang mungkin masuk belakangan tetap tercatat lewat notifikasi.
- **Tidak tercatat dua kali**: baris transaksi dikunci (`SELECT … FOR UPDATE`) saat diproses.
- Pesanan dibatalkan atau pelanggan beralih ke upload bukti → QRIS yang belum dibayar **dihentikan** di Midtrans.
- Jika QRIS ternyata dibayar setelah pesanan dibatalkan, pembayaran tetap tercatat dan progres pesanan
  ditandai "Perlu Pengembalian Dana" agar admin menindaklanjuti.

## Pengujian

```
cd backend
npm test                 # tes bawaan + white box QRIS (tanpa database)
npm run test:midtrans    # tes integrasi + black box QRIS: database uji + server Midtrans tiruan
```
`test:midtrans` memakai database dari `.env` dan menambah data pesanan/pembayaran, jadi gunakan database uji.

| File | Isi |
|---|---|
| `backend/test/midtrans-qris.test.mjs` | 15 tes integrasi alur QRIS |
| `backend/test/blackbox-qris.test.mjs` | 31 tes black box API (ECP, BVA, decision table, state transition) |
| `backend/test/whitebox-qris.test.mjs` | 36 tes white box (basis path 4 fungsi: `statusInternal`, `buat`, `#segarkan`, `hentikanAktif`) |
| `frontend/tests/blackbox-qris-ui.py` | 12 skenario UI di Google Chrome (Playwright) |

Jika database sudah pernah menjalankan `midtrans_migration.sql` versi awal, jalankan ulang file tersebut
(aman diulang) untuk menambah status `BERMASALAH` dan `ON DELETE CASCADE`.
