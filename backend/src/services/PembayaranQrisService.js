import QRCode from 'qrcode';
import db from '../config/database.js';
import AppError from '../utils/AppError.js';
import Pembayaran from '../models/Pembayaran.js';
import Pesanan from '../models/Pesanan.js';
import MidtransClient from './MidtransClient.js';

export const METODE_QRIS_MIDTRANS = 'QRIS Midtrans';

// Alur pembayaran QRIS otomatis:
// 1. Customer meminta QRIS -> server menghitung total pesanan dan meminta QRIS dinamis ke Midtrans.
// 2. Customer scan QRIS dengan DANA / GoPay / OVO / m-banking.
// 3. Midtrans mengirim notifikasi (webhook) ATAU halaman bayar mengecek status secara berkala.
// 4. Jika lunas: pembayaran tercatat TERVERIFIKASI otomatis, pesanan DIPROSES, progres bertambah.
export default class PembayaranQrisService {
  constructor({ midtrans, transaksiRepository, pembayaranRepository, pesananRepository, progressRepository }) {
    this.midtrans = midtrans;
    this.transaksiRepository = transaksiRepository;
    this.pembayaranRepository = pembayaranRepository;
    this.pesananRepository = pesananRepository;
    this.progressRepository = progressRepository;
  }

  info() {
    return { aktif: this.midtrans.aktif, mode: this.midtrans.mode, kedaluwarsa_menit: this.midtrans.expiryMenit };
  }

  async #pesananMilik(user, idPesanan) {
    if (!idPesanan) throw new AppError('id_pesanan wajib diisi');
    const pesanan = await this.pesananRepository.findDetailById(idPesanan);
    if (!pesanan) throw new AppError('Pesanan tidak ditemukan', 404);
    if (pesanan.id_user !== user.id_user) throw new AppError('Pesanan bukan milik Anda', 403);
    return pesanan;
  }

  async #tampilan(trx) {
    if (!trx) return null;
    const aktif = trx.status === 'PENDING';
    return {
      order_id: trx.order_id,
      id_pesanan: trx.id_pesanan,
      total_harga: trx.total_harga,
      status: trx.status,
      kedaluwarsa: trx.kedaluwarsa,
      qr_string: aktif ? trx.qr_string : null,
      qr_gambar: aktif && trx.qr_string ? await QRCode.toDataURL(trx.qr_string, { margin: 1, width: 320 }) : null,
      // hanya dikirim di sandbox: ditempel ke Simulator QRIS Midtrans untuk mencoba bayar
      qr_url_simulator: aktif && !this.midtrans.isProduction ? trx.qr_url : null,
      mode: this.midtrans.mode,
    };
  }

  // Customer: buat QRIS (atau pakai ulang QRIS yang masih aktif).
  // Dikunci per pesanan (advisory lock) agar dua permintaan bersamaan tidak menghasilkan dua QR aktif.
  async buat(user, idPesanan) {
    const pesanan = await this.#pesananMilik(user, idPesanan);
    return db.transaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`qris:${pesanan.id_pesanan}`]);

      if (pesanan.status_pesanan !== Pesanan.STATUS.MENUNGGU) {
        throw new AppError('Pesanan ini tidak menunggu pembayaran (sudah diproses, selesai, atau dibatalkan)', 409);
      }
      const sebelumnya = await this.pembayaranRepository.findByPesanan(pesanan.id_pesanan);
      if (sebelumnya && sebelumnya.status_pembayaran !== Pembayaran.STATUS.DITOLAK) {
        throw new AppError('Pesanan ini sudah memiliki pembayaran', 409);
      }

      const total = Pesanan.hitungTotal(pesanan); // dihitung server, bukan dari input customer
      if (!(total > 0)) throw new AppError('Total pesanan tidak valid untuk dibayar', 409);

      // Pakai ulang QRIS yang masih aktif dengan nominal sama, supaya tidak ada dua QR untuk satu pesanan
      const terbaru = await this.#segarkan(await this.transaksiRepository.findTerbaruByPesanan(pesanan.id_pesanan));
      if (terbaru?.status === 'PENDING' && terbaru.total_harga === total
          && (!terbaru.kedaluwarsa || new Date(terbaru.kedaluwarsa) > new Date(Date.now() + 30_000))) {
        return this.#tampilan(terbaru);
      }
      if (terbaru?.status === 'LUNAS') throw new AppError('Pesanan ini sudah dibayar', 409);
      if (terbaru?.status === 'BERMASALAH') {
        throw new AppError('Pembayaran QRIS sebelumnya sedang diperiksa admin karena nominalnya tidak sesuai. Hubungi admin, atau unggah bukti transfer.', 409);
      }
      if (terbaru?.status === 'PENDING' && (await this.#hentikan(terbaru)) === 'LUNAS') {
        throw new AppError('Pesanan ini sudah dibayar', 409);
      }

      const orderId = `${pesanan.id_pesanan}-${Date.now()}`;
      const r = await this.midtrans.buatQris({
        orderId,
        total,
        idItem: pesanan.id_pesanan,
        namaItem: pesanan.jenis_pesanan === 'GROOMING' ? `Grooming ${pesanan.nama_layanan ?? ''}`.trim() : 'Pet Hotel',
        pelanggan: { first_name: pesanan.nama_customer ?? user.username ?? 'Pelanggan' },
      });

      const trx = await this.transaksiRepository.create({
        order_id: orderId,
        id_pesanan: pesanan.id_pesanan,
        id_user: pesanan.id_user,
        total_harga: total,
        transaction_id: r.transaction_id ?? null,
        qr_string: r.qr_string,
        qr_url: (r.actions ?? []).find((a) => a.name === 'generate-qr-code')?.url ?? null,
        status: 'PENDING',
        status_midtrans: r.transaction_status ?? 'pending',
        kedaluwarsa: MidtransClient.waktuWib(r.expiry_time) ?? new Date(Date.now() + this.midtrans.expiryMenit * 60_000),
      }, client);
      return this.#tampilan(trx);
    });
  }

  // Customer: status QRIS terbaru sebuah pesanan (dipanggil berkala oleh halaman bayar)
  async status(user, idPesanan) {
    const pesanan = await this.#pesananMilik(user, idPesanan);
    const trx = await this.#segarkan(await this.transaksiRepository.findTerbaruByPesanan(pesanan.id_pesanan));
    return this.#tampilan(trx);
  }

  // Webhook Midtrans (tanpa login). Keaslian dicek lewat signature_key,
  // lalu status diambil ulang dari Midtrans sebagai sumber kebenaran.
  async notifikasi(body) {
    if (!this.midtrans.signatureValid(body ?? {})) throw new AppError('Signature notifikasi tidak valid', 403);
    const trx = await this.transaksiRepository.findById(body.order_id);
    if (!trx) return { diproses: false, alasan: 'order_id tidak dikenal' };
    const hasil = await this.#segarkan(trx, true);
    return { diproses: true, order_id: hasil.order_id, status: hasil.status };
  }

  // Menghentikan QRIS yang belum dibayar. Dipakai saat pesanan dibatalkan, customer beralih ke
  // upload bukti manual, atau admin mengubah/menghapus pesanan pet hotel.
  // Jika Midtrans sedang gangguan, proses utama tetap boleh lanjut: QRIS dibiarkan PENDING dan
  // pembayaran yang mungkin masuk belakangan tetap tercatat lewat notifikasi Midtrans.
  async hentikanAktif(idPesanan) {
    if (!this.midtrans.aktif) return;
    let aktif;
    try {
      aktif = await this.transaksiRepository.findPendingByPesanan(idPesanan);
    } catch (err) {
      if (err.code === '42P01') return; // tabel transaksi_midtrans belum dibuat (migrasi belum dijalankan)
      throw err;
    }
    for (const trx of aktif) {
      let terkini;
      try {
        terkini = await this.#segarkan(trx); // bisa jadi pelanggan baru saja membayar
      } catch (err) {
        if (err.statusCode !== 502) throw err;
        console.error(`Status QRIS ${trx.order_id} tidak dapat dicek, lanjut menghentikan:`, err.message);
        terkini = trx;
      }
      if (terkini?.status === 'LUNAS') throw new AppError('Pesanan ini sudah dibayar lewat QRIS', 409);
      if (terkini?.status !== 'PENDING') continue;
      if ((await this.#hentikan(trx)) === 'LUNAS') throw new AppError('Pesanan ini sudah dibayar lewat QRIS', 409);
    }
  }

  // Menghentikan satu QRIS di Midtrans. Status lokal hanya diubah jika Midtrans MENGONFIRMASI.
  // Hasil: 'DIHENTIKAN' | 'LUNAS' (ternyata sudah dibayar) | 'TIDAK_TERKONFIRMASI'
  async #hentikan(trx) {
    let r;
    try {
      r = await this.midtrans.hentikan(trx.order_id);
    } catch (err) {
      console.error(`Gagal menghentikan QRIS ${trx.order_id} di Midtrans:`, err.message);
      return 'TIDAK_TERKONFIRMASI';
    }
    if (['expire', 'cancel'].includes(r?.transaction_status) || r?.status_code === '407') {
      await this.#ubah(trx, { baru: 'GAGAL', statusMidtrans: r?.transaction_status ?? 'expire' });
      return 'DIHENTIKAN';
    }
    if (r?.transaction_status && MidtransClient.statusInternal(r) === 'LUNAS') {
      const hasil = await this.#segarkan(trx, true);
      if (hasil?.status === 'LUNAS') return 'LUNAS';
    }
    console.error(`Midtrans tidak mengonfirmasi penghentian QRIS ${trx.order_id}:`, r?.status_message ?? r?.status_code);
    return 'TIDAK_TERKONFIRMASI';
  }

  // Menyamakan status lokal dengan Midtrans.
  async #segarkan(trx, paksa = false) {
    if (!trx || (trx.status !== 'PENDING' && !paksa)) return trx;
    const r = await this.midtrans.cekStatus(trx.order_id);
    if (!r) {
      // Midtrans tidak mengenal transaksi ini. Setelah 1 menit dianggap GAGAL agar QR tidak dipakai ulang.
      const umur = Date.now() - new Date(trx.dibuat).getTime();
      if (trx.status === 'PENDING' && umur > 60_000) return this.#ubah(trx, { baru: 'GAGAL', statusMidtrans: 'not_found' });
      return trx;
    }

    let baru = MidtransClient.statusInternal(r);
    // Uang masuk tapi nominal berbeda: jangan dianggap lunas, tapi juga jangan didiamkan
    if (baru === 'LUNAS' && Math.round(Number(r.gross_amount)) !== trx.total_harga) baru = 'BERMASALAH';
    return this.#ubah(trx, { baru, r });
  }

  // Mengubah status satu transaksi secara aman (baris dikunci, efek samping hanya sekali)
  async #ubah(trx, { baru, r = null, statusMidtrans = null }) {
    return db.transaction(async (client) => {
      const terkunci = await this.transaksiRepository.findByIdForUpdate(trx.order_id, client);
      if (!terkunci || terkunci.status === baru || ['LUNAS', 'BERMASALAH'].includes(terkunci.status)) return terkunci;

      const hasil = await this.transaksiRepository.updateStatus(trx.order_id, {
        status: baru, status_midtrans: r?.transaction_status ?? statusMidtrans, transaction_id: r?.transaction_id,
      }, client);
      if (baru === 'LUNAS') await this.#catatLunas(hasil, r, client);
      if (baru === 'BERMASALAH') await this.#catatBermasalah(hasil, r, client);
      return hasil;
    });
  }

  async #catatLunas(trx, r, client) {
    const pesanan = await this.pesananRepository.findDetailById(trx.id_pesanan, client);
    const batal = pesanan?.status_pesanan === Pesanan.STATUS.DIBATALKAN;

    await this.pembayaranRepository.catatLunasOtomatis({
      id_pesanan: trx.id_pesanan, id_user: trx.id_user, total_harga: trx.total_harga, metode: METODE_QRIS_MIDTRANS,
    }, client);
    if (!batal && pesanan?.status_pesanan === Pesanan.STATUS.MENUNGGU) {
      await this.pesananRepository.updateStatus(trx.id_pesanan, Pesanan.STATUS.DIPROSES, client);
    }
    await this.progressRepository.create({
      id_pesanan: trx.id_pesanan,
      id_user: trx.id_user,
      status_progress: batal ? 'Perlu Pengembalian Dana' : 'Pembayaran Terverifikasi',
      keterangan: batal
        ? `QRIS dibayar setelah pesanan dibatalkan (Midtrans ${r?.transaction_id ?? trx.order_id}). Hubungi admin untuk pengembalian dana.`
        : `Dibayar lewat QRIS Midtrans (ID transaksi ${r?.transaction_id ?? trx.order_id})`,
      updated_by: null,
    }, client);
  }

  // Nominal yang dibayar tidak sama dengan tagihan: dicatat agar admin menindaklanjuti
  async #catatBermasalah(trx, r, client) {
    const rp = (n) => `Rp${Math.round(Number(n)).toLocaleString('id-ID')}`;
    await this.progressRepository.create({
      id_pesanan: trx.id_pesanan,
      id_user: trx.id_user,
      status_progress: 'Pembayaran Perlu Dicek',
      keterangan: `Nominal QRIS yang dibayar (${rp(r?.gross_amount)}) berbeda dengan tagihan (${rp(trx.total_harga)}). `
        + `Midtrans ${r?.transaction_id ?? trx.order_id}. Admin akan memeriksa; hubungi admin bila perlu.`,
      updated_by: null,
    }, client);
  }
}
