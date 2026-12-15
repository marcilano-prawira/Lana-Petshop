import BaseController from './BaseController.js';

export default class PembayaranQrisController extends BaseController {
  constructor(service) {
    super();
    this.service = service;
  }

  info = async (req, res) => {
    this.sukses(res, 'Info pembayaran QRIS', this.service.info());
  };

  buat = async (req, res) => {
    const data = await this.service.buat(req.user, this.body(req).id_pesanan);
    this.sukses(res, 'QRIS siap dibayar', data, 201);
  };

  status = async (req, res) => {
    const data = await this.service.status(req.user, req.params.idPesanan);
    this.sukses(res, data ? 'Status QRIS' : 'Belum ada QRIS untuk pesanan ini', data);
  };

  // Midtrans hanya butuh HTTP 200 agar notifikasi tidak dikirim ulang
  notifikasi = async (req, res) => {
    const data = await this.service.notifikasi(req.body);
    this.sukses(res, 'Notifikasi diterima', data);
  };
}
