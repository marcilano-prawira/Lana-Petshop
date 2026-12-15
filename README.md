# Lana-Petshop
Sistem Informasi Lana Petshop

## Pembayaran QRIS otomatis (Midtrans)

Pelanggan dapat membayar dengan QRIS dinamis yang terverifikasi otomatis lewat Midtrans, selain cara lama
(upload bukti transfer). Panduan setup, alur, endpoint, dan pengujian: [docs/PEMBAYARAN-MIDTRANS.md](docs/PEMBAYARAN-MIDTRANS.md).

Ringkas: isi `MIDTRANS_SERVER_KEY` di `backend/.env` (lihat `backend/.env.example`), jalankan
`backend/database/midtrans_migration.sql`, lalu `npm install` di folder backend.
