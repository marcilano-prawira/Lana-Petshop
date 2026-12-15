import BaseRepository from './BaseRepository.js';

export default class TransaksiMidtransRepository extends BaseRepository {
  constructor() {
    super('transaksi_midtrans', 'order_id');
  }

  async create(t, client) {
    const { rows } = await this.exec(client).query(
      `INSERT INTO transaksi_midtrans
         (order_id, id_pesanan, id_user, total_harga, transaction_id, qr_string, qr_url, status, status_midtrans, kedaluwarsa)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
      [t.order_id, t.id_pesanan, t.id_user, t.total_harga, t.transaction_id, t.qr_string, t.qr_url ?? null,
       t.status, t.status_midtrans, t.kedaluwarsa]
    );
    return rows[0];
  }

  // QRIS terbaru milik sebuah pesanan
  async findTerbaruByPesanan(idPesanan, client) {
    const { rows } = await this.exec(client).query(
      'SELECT * FROM transaksi_midtrans WHERE id_pesanan = $1 ORDER BY dibuat DESC LIMIT 1', [idPesanan]
    );
    return rows[0] ?? null;
  }

  async findPendingByPesanan(idPesanan, client) {
    const { rows } = await this.exec(client).query(
      "SELECT * FROM transaksi_midtrans WHERE id_pesanan = $1 AND status = 'PENDING'", [idPesanan]
    );
    return rows;
  }

  // Mengunci baris agar notifikasi ganda dari Midtrans tidak diproses dua kali
  async findByIdForUpdate(orderId, client) {
    const { rows } = await client.query(
      'SELECT * FROM transaksi_midtrans WHERE order_id = $1 FOR UPDATE', [orderId]
    );
    return rows[0] ?? null;
  }

  async updateStatus(orderId, { status, status_midtrans, transaction_id }, client) {
    const { rows } = await this.exec(client).query(
      `UPDATE transaksi_midtrans
       SET status = $1, status_midtrans = $2, transaction_id = COALESCE($3, transaction_id), diperbarui = NOW()
       WHERE order_id = $4 RETURNING *`,
      [status, status_midtrans, transaction_id ?? null, orderId]
    );
    return rows[0] ?? null;
  }
}
