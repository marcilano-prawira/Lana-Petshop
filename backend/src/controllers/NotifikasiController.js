import BaseController from './BaseController.js';

export default class NotifikasiController extends BaseController {
  constructor(repository) {
    super();
    this.repository = repository;
  }

  // GET /api/notifikasi/admin
  //   pembayaran_menunggu    : bukti transfer yang menunggu diverifikasi admin
  //   pesanan_perlu_diproses : pesanan sudah dibayar (manual/QRIS) tetapi progres layanan belum diperbarui admin
  admin = async (req, res) => {
    const r = await this.repository.ringkasanAdmin();
    this.sukses(res, 'Ringkasan notifikasi admin', { ...r, total: r.pembayaran_menunggu + r.pesanan_perlu_diproses });
  };
}
