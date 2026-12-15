import db from '../config/database.js';

// Hitungan pekerjaan admin yang tertunda, untuk lencana (notif bulat merah) di aplikasi.
export default class NotifikasiRepository {
  async ringkasanAdmin() {
    const { rows } = await db.query(`
      WITH progres_terakhir AS (
        SELECT DISTINCT ON (pl.id_pesanan) pl.id_pesanan, pl.status_progress
        FROM progress_layanan pl
        JOIN pesanan ps ON ps.id_pesanan = pl.id_pesanan
        WHERE ps.status_pesanan = 'DIPROSES'
        ORDER BY pl.id_pesanan, pl.updated_at DESC, length(pl.id_progress) DESC, pl.id_progress DESC
      )
      SELECT
        (SELECT count(*)::int FROM pembayaran WHERE status_pembayaran = 'MENUNGGU') AS pembayaran_menunggu,
        (SELECT count(*)::int FROM progres_terakhir WHERE status_progress = 'Pembayaran Terverifikasi') AS pesanan_perlu_diproses
    `);
    return rows[0];
  }
}
