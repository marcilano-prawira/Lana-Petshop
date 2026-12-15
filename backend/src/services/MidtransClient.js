import crypto from 'node:crypto';
import AppError from '../utils/AppError.js';

// Pembungkus kecil Core API Midtrans (tanpa library tambahan).
// Dokumentasi: https://docs.midtrans.com/reference/qris
export default class MidtransClient {
  constructor({
    serverKey = process.env.MIDTRANS_SERVER_KEY,
    isProduction = process.env.MIDTRANS_IS_PRODUCTION === 'true',
    baseUrl = process.env.MIDTRANS_API_URL,          // opsional, hanya untuk pengujian
    acquirer = process.env.MIDTRANS_QRIS_ACQUIRER || 'gopay',
    expiryMenit = Number(process.env.MIDTRANS_EXPIRY_MENIT) || 15,
  } = {}) {
    this.serverKey = serverKey ?? '';
    this.isProduction = isProduction;
    this.baseUrl = (baseUrl || (isProduction ? 'https://api.midtrans.com' : 'https://api.sandbox.midtrans.com')).replace(/\/$/, '');
    this.acquirer = acquirer;
    this.expiryMenit = expiryMenit;
  }

  get aktif() {
    return Boolean(this.serverKey);
  }

  get mode() {
    return this.isProduction ? 'production' : 'sandbox';
  }

  async #panggil(method, path, body) {
    if (!this.aktif) throw new AppError('Pembayaran QRIS otomatis belum dikonfigurasi (MIDTRANS_SERVER_KEY kosong)', 503);
    let res;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Basic ${Buffer.from(`${this.serverKey}:`).toString('base64')}`,
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new AppError('Tidak dapat terhubung ke Midtrans. Coba lagi beberapa saat.', 502);
    }
    const json = await res.json().catch(() => ({}));
    return { http: res.status, ...json };
  }

  // Membuat QRIS dinamis dengan nominal tetap
  async buatQris({ orderId, total, namaItem, idItem, pelanggan }) {
    const r = await this.#panggil('POST', '/v2/charge', {
      payment_type: 'qris',
      transaction_details: { order_id: orderId, gross_amount: total },
      item_details: [{ id: idItem, price: total, quantity: 1, name: String(namaItem).slice(0, 50) }],
      customer_details: pelanggan,
      qris: { acquirer: this.acquirer },
      custom_expiry: { expiry_duration: this.expiryMenit, unit: 'minute' },
    });
    if (r.status_code !== '201' || !r.qr_string) {
      throw new AppError(`Midtrans menolak pembuatan QRIS: ${r.status_message || `kode ${r.status_code ?? r.http}`}`, 502);
    }
    return r;
  }

  // Status terbaru sebuah transaksi (sumber kebenaran)
  async cekStatus(orderId) {
    const r = await this.#panggil('GET', `/v2/${encodeURIComponent(orderId)}/status`);
    if (r.status_code === '404') return null;
    if (!r.transaction_status) {
      throw new AppError(`Gagal mengecek status di Midtrans: ${r.status_message || `kode ${r.status_code ?? r.http}`}`, 502);
    }
    return r;
  }

  // Menghentikan QRIS yang belum dibayar. Pemanggil wajib mengecek transaction_status / status_code
  // ("407" = berhasil dihentikan) sebelum menganggapnya berhenti.
  async hentikan(orderId) {
    return this.#panggil('POST', `/v2/${encodeURIComponent(orderId)}/expire`);
  }

  // signature_key = SHA512(order_id + status_code + gross_amount + server_key)
  signatureValid({ order_id, status_code, gross_amount, signature_key }) {
    if (!this.aktif || !order_id || !status_code || !gross_amount || typeof signature_key !== 'string') return false;
    const hitung = crypto.createHash('sha512')
      .update(`${order_id}${status_code}${gross_amount}${this.serverKey}`)
      .digest('hex');
    const a = Buffer.from(hitung);
    const b = Buffer.from(signature_key);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  // Menerjemahkan status Midtrans ke status internal
  static statusInternal(trx) {
    const s = trx?.transaction_status;
    if (s === 'settlement') return 'LUNAS';
    if (s === 'capture') return trx.fraud_status === 'accept' ? 'LUNAS' : 'PENDING';
    if (s === 'pending') return 'PENDING';
    if (s === 'expire') return 'KEDALUWARSA';
    return 'GAGAL'; // cancel, deny, failure, refund, dll.
  }

  // "2026-12-14 23:30:00" (WIB) -> Date
  static waktuWib(teks) {
    if (!teks) return null;
    const d = new Date(`${String(teks).replace(' ', 'T')}+07:00`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
}
