-- Pembayaran QRIS otomatis lewat Midtrans.
-- Jalankan sekali (aman diulang):
--   psql -U postgres -d lana_petshop -f database/midtrans_migration.sql
-- (di Supabase: tempel di SQL Editor lalu Run)
--
-- Setiap QRIS yang dibuat dicatat di tabel ini. Tabel `pembayaran` baru diisi
-- SETELAH Midtrans menyatakan QRIS sudah dibayar (status langsung TERVERIFIKASI),
-- sehingga admin tidak pernah melihat QRIS yang belum dibayar di daftar verifikasi.

CREATE TABLE IF NOT EXISTS transaksi_midtrans (
    order_id        VARCHAR(50) PRIMARY KEY,              -- dikirim ke Midtrans, unik per QRIS
    id_pesanan      VARCHAR(20) NOT NULL REFERENCES pesanan (id_pesanan) ON DELETE CASCADE,
    id_user         VARCHAR(20) NOT NULL REFERENCES customer (id_user),
    total_harga     INTEGER     NOT NULL CHECK (total_harga > 0),
    transaction_id  VARCHAR(64),                          -- ID transaksi dari Midtrans
    qr_string       TEXT,                                 -- isi QRIS yang ditampilkan ke pelanggan
    qr_url          TEXT,                                 -- URL gambar QR dari Midtrans (untuk simulator sandbox)
    status          VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                    CHECK (status IN ('PENDING', 'LUNAS', 'KEDALUWARSA', 'GAGAL', 'BERMASALAH')),
    status_midtrans VARCHAR(30),                          -- transaction_status asli dari Midtrans
    kedaluwarsa     TIMESTAMPTZ,
    dibuat          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    diperbarui      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_transaksi_midtrans_pesanan ON transaksi_midtrans (id_pesanan, dibuat DESC);

-- Untuk database yang sudah menjalankan versi awal migrasi ini
ALTER TABLE transaksi_midtrans ADD COLUMN IF NOT EXISTS qr_url TEXT;

-- v1.1 (perbaikan hasil testing):
--  * status BERMASALAH = uang masuk tetapi nominalnya berbeda dengan tagihan (perlu dicek admin)
--  * QRIS ikut terhapus saat admin menghapus pesanan yang belum dibayar
--    (pesanan yang sudah dibayar tetap tidak bisa dihapus karena tabel pembayaran)
ALTER TABLE transaksi_midtrans DROP CONSTRAINT IF EXISTS transaksi_midtrans_status_check;
ALTER TABLE transaksi_midtrans ADD CONSTRAINT transaksi_midtrans_status_check
    CHECK (status IN ('PENDING', 'LUNAS', 'KEDALUWARSA', 'GAGAL', 'BERMASALAH'));
ALTER TABLE transaksi_midtrans DROP CONSTRAINT IF EXISTS transaksi_midtrans_id_pesanan_fkey;
ALTER TABLE transaksi_midtrans ADD CONSTRAINT transaksi_midtrans_id_pesanan_fkey
    FOREIGN KEY (id_pesanan) REFERENCES pesanan (id_pesanan) ON DELETE CASCADE;
