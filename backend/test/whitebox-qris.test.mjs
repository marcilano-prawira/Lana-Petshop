// WHITE BOX TEST – basis path testing untuk fungsi utama pembayaran QRIS.
// Repository & Midtrans diganti tiruan, jadi setiap jalur (path) bisa dipaksa dan dicek satu per satu.
// Tidak butuh database. Jalankan: node --test test/whitebox-qris.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.JWT_SECRET ||= 'rahasia-tes';
const { default: db } = await import('../src/config/database.js');
const klien = { query: async () => ({ rows: [] }) };
db.transaction = async (cb) => cb(klien);
const { default: MidtransClient } = await import('../src/services/MidtransClient.js');
const { default: Svc } = await import('../src/services/PembayaranQrisService.js');

const err = console.error; console.error = () => {}; // log error yang memang diharapkan disembunyikan
test.after(() => { console.error = err; });

const USER = { id_user: 'USR0003', username: 'budi' };
const PESANAN = { id_pesanan: 'PSN1', id_user: 'USR0003', status_pesanan: 'MENUNGGU', jenis_pesanan: 'GROOMING', harga_paket: '50000', nama_layanan: 'Basic' };

function rakit({ pesanan = PESANAN, pembayaran = null, trx = null, pending = [], status = null, aktif = true, findPendingError = null,
  expire = { status_code: '407', transaction_status: 'expire' } } = {}) {
  const jejak = [];
  const midtrans = Object.assign(new MidtransClient({ serverKey: aktif ? 'SB-KEY' : '' }), {
    buatQris: async (a) => { jejak.push(['charge', a.total]); return { qr_string: 'QR', transaction_status: 'pending', expiry_time: '2099-01-01 00:00:00' }; },
    cekStatus: async (id) => { jejak.push(['status', id]); if (status instanceof Error) throw status; return status; },
    hentikan: async (id) => { jejak.push(['expire', id]); if (expire instanceof Error) throw expire; return expire; },
  });
  const transaksiRepository = {
    findTerbaruByPesanan: async () => trx,
    findPendingByPesanan: async () => { if (findPendingError) throw findPendingError; return pending; },
    findById: async () => trx,
    findByIdForUpdate: async () => trx,
    create: async (t) => { jejak.push(['create', t.total_harga]); return t; },
    updateStatus: async (id, u) => { jejak.push(['update', id, u.status]); return { ...trx, ...u, order_id: id }; },
  };
  const svc = new Svc({
    midtrans, transaksiRepository,
    pembayaranRepository: { findByPesanan: async () => pembayaran, catatLunasOtomatis: async () => jejak.push(['lunas']) },
    pesananRepository: { findDetailById: async () => pesanan, updateStatus: async (id, s) => jejak.push(['pesanan', s]) },
    progressRepository: { create: async (p) => jejak.push(['progres', p.status_progress]) },
  });
  return { svc, jejak };
}
const kode = (n) => (e) => e.statusCode === n;
const TRX = (x = {}) => ({ order_id: 'PSN1-1', id_pesanan: 'PSN1', id_user: 'USR0003', total_harga: 50000, status: 'PENDING', dibuat: new Date(),
  kedaluwarsa: new Date(Date.now() + 10 * 60_000), qr_string: 'QR', ...x });
const ST = (transaction_status, gross = '50000.00', x = {}) => ({ transaction_status, gross_amount: gross, transaction_id: 'T', fraud_status: 'accept', ...x });

/* ===== Fungsi 1: MidtransClient.statusInternal  — V(G) = 6 ===== */
test('WB-1.1 path settlement -> LUNAS', () => assert.equal(MidtransClient.statusInternal({ transaction_status: 'settlement' }), 'LUNAS'));
test('WB-1.2 path capture + accept -> LUNAS', () => assert.equal(MidtransClient.statusInternal({ transaction_status: 'capture', fraud_status: 'accept' }), 'LUNAS'));
test('WB-1.3 path capture + challenge -> PENDING', () => assert.equal(MidtransClient.statusInternal({ transaction_status: 'capture', fraud_status: 'challenge' }), 'PENDING'));
test('WB-1.4 path pending -> PENDING', () => assert.equal(MidtransClient.statusInternal({ transaction_status: 'pending' }), 'PENDING'));
test('WB-1.5 path expire -> KEDALUWARSA', () => assert.equal(MidtransClient.statusInternal({ transaction_status: 'expire' }), 'KEDALUWARSA'));
test('WB-1.6 path lainnya (deny) -> GAGAL', () => assert.equal(MidtransClient.statusInternal({ transaction_status: 'deny' }), 'GAGAL'));

/* ===== Fungsi 2: PembayaranQrisService.buat — V(G) = 7 ===== */
test('WB-2.1 path pesanan bukan MENUNGGU -> 409', async () => {
  await assert.rejects(rakit({ pesanan: { ...PESANAN, status_pesanan: 'DIPROSES' } }).svc.buat(USER, 'PSN1'), kode(409));
});
test('WB-2.2 path sudah ada pembayaran (bukan DITOLAK) -> 409', async () => {
  await assert.rejects(rakit({ pembayaran: { status_pembayaran: 'MENUNGGU' } }).svc.buat(USER, 'PSN1'), kode(409));
});
test('WB-2.3 path total <= 0 (paket Rp0) -> 409, Midtrans tidak dipanggil', async () => {
  const { svc, jejak } = rakit({ pesanan: { ...PESANAN, harga_paket: '0' } });
  await assert.rejects(svc.buat(USER, 'PSN1'), kode(409));
  assert.equal(jejak.length, 0);
});
test('WB-2.4 path QR aktif masih lama berlaku -> dipakai ulang, tanpa charge', async () => {
  const { svc, jejak } = rakit({ trx: TRX(), status: ST('pending') });
  const r = await svc.buat(USER, 'PSN1');
  assert.equal(r.order_id, 'PSN1-1');
  assert.ok(!jejak.some(([a]) => a === 'charge'));
});
test('WB-2.5 path QR terbaru LUNAS -> 409 (jalur defensif)', async () => {
  const { svc } = rakit({ trx: TRX({ status: 'LUNAS' }) });
  await assert.rejects(svc.buat(USER, 'PSN1'), kode(409));
});
test('WB-2.6 path QR aktif hampir habis -> QR lama dihentikan, QR baru dibuat', async () => {
  const { svc, jejak } = rakit({ trx: TRX({ kedaluwarsa: new Date(Date.now() + 10_000) }), status: ST('pending') });
  await svc.buat(USER, 'PSN1');
  assert.deepEqual(jejak.filter(([a]) => a !== 'status').map(([a, , c]) => (a === 'update' ? `update:${c}` : a)),
    ['expire', 'update:GAGAL', 'charge', 'create']); // QR lama ikut ditandai GAGAL (perbaikan BB-17)
});
test('WB-2.7 path belum ada QR -> QR baru dengan nominal hasil hitung server', async () => {
  const { svc, jejak } = rakit();
  const r = await svc.buat(USER, 'PSN1');
  assert.deepEqual(jejak, [['charge', 50000], ['create', 50000]]);
  assert.match(r.qr_gambar, /^data:image\/png;base64,/);
});

/* ===== Fungsi 3: PembayaranQrisService.#segarkan (lewat status()) — V(G) = 6 ===== */
test('WB-3.1 path trx tidak ada -> null, Midtrans tidak dipanggil', async () => {
  const { svc, jejak } = rakit();
  assert.equal(await svc.status(USER, 'PSN1'), null);
  assert.equal(jejak.length, 0);
});
test('WB-3.2 path trx sudah final (KEDALUWARSA) -> tidak cek ke Midtrans', async () => {
  const { svc, jejak } = rakit({ trx: TRX({ status: 'KEDALUWARSA' }) });
  assert.equal((await svc.status(USER, 'PSN1')).status, 'KEDALUWARSA');
  assert.equal(jejak.length, 0);
});
test('WB-3.3 path Midtrans tidak mengenal order (404), QR baru dibuat < 1 menit -> status lokal tetap', async () => {
  const { svc, jejak } = rakit({ trx: TRX(), status: null });
  assert.equal((await svc.status(USER, 'PSN1')).status, 'PENDING');
  assert.ok(!jejak.some(([a]) => a === 'update'));
});
test('WB-3.3b path Midtrans tidak mengenal order (404), QR > 1 menit -> GAGAL agar tidak dipakai ulang', async () => {
  const { svc } = rakit({ trx: TRX({ dibuat: new Date(Date.now() - 120_000) }), status: null });
  assert.equal((await svc.status(USER, 'PSN1')).status, 'GAGAL');
});
test('WB-3.4 path LUNAS tapi nominal beda -> BERMASALAH + progres untuk admin, tidak dianggap lunas', async () => {
  const { svc, jejak } = rakit({ trx: TRX(), status: ST('settlement', '45000.00') });
  assert.equal((await svc.status(USER, 'PSN1')).status, 'BERMASALAH');
  assert.deepEqual(jejak.filter(([a]) => a !== 'status').map((x) => x.slice(0, 3).join(':')),
    ['update:PSN1-1:BERMASALAH', 'progres:Pembayaran Perlu Dicek']);
});
test('WB-3.5 path status sama dengan yang tersimpan -> tidak update', async () => {
  const { svc, jejak } = rakit({ trx: TRX(), status: ST('pending') });
  await svc.status(USER, 'PSN1');
  assert.ok(!jejak.some(([a]) => a === 'update'));
});
test('WB-3.6 path berubah jadi LUNAS -> update + pembayaran + pesanan DIPROSES + progres', async () => {
  const { svc, jejak } = rakit({ trx: TRX(), status: ST('settlement') });
  await svc.status(USER, 'PSN1');
  assert.deepEqual(jejak.filter(([a]) => a !== 'status').map((x) => x.slice(0, 2).join(':')),
    ['update:PSN1-1', 'lunas', 'pesanan:DIPROSES', 'progres:Pembayaran Terverifikasi']);
});
test('WB-3.7 path berubah jadi KEDALUWARSA -> update saja, tanpa pembayaran', async () => {
  const { svc, jejak } = rakit({ trx: TRX(), status: ST('expire') });
  await svc.status(USER, 'PSN1');
  assert.deepEqual(jejak.filter(([a]) => a !== 'status').map(([a, , c]) => `${a}:${c}`), ['update:KEDALUWARSA']);
});

/* ===== Fungsi 4: PembayaranQrisService.hentikanAktif — V(G) = 7 ===== */
test('WB-4.1 path Midtrans tidak aktif -> langsung selesai', async () => {
  const { svc, jejak } = rakit({ aktif: false, pending: [TRX()] });
  await svc.hentikanAktif('PSN1');
  assert.equal(jejak.length, 0);
});
test('WB-4.2 path tabel transaksi_midtrans belum ada (42P01) -> diabaikan, bayar manual tetap jalan', async () => {
  await rakit({ findPendingError: Object.assign(new Error('relation does not exist'), { code: '42P01' }) }).svc.hentikanAktif('PSN1');
});
test('WB-4.3 path error database lain -> diteruskan', async () => {
  await assert.rejects(rakit({ findPendingError: new Error('koneksi putus') }).svc.hentikanAktif('PSN1'), /koneksi putus/);
});
test('WB-4.4 path tidak ada QR aktif -> tidak memanggil Midtrans', async () => {
  const { svc, jejak } = rakit({ pending: [] });
  await svc.hentikanAktif('PSN1');
  assert.equal(jejak.length, 0);
});
test('WB-4.5 path QR ternyata sudah LUNAS -> 409', async () => {
  await assert.rejects(rakit({ trx: TRX(), pending: [TRX()], status: ST('settlement') }).svc.hentikanAktif('PSN1'), kode(409));
});
test('WB-4.6 path QR sudah kedaluwarsa di Midtrans -> dilewati, tidak dihentikan lagi', async () => {
  const { svc, jejak } = rakit({ trx: TRX(), pending: [TRX()], status: ST('expire') });
  await svc.hentikanAktif('PSN1');
  assert.ok(!jejak.some(([a]) => a === 'expire'));
});
test('WB-4.7 path QR masih PENDING -> dihentikan di Midtrans + status lokal GAGAL', async () => {
  const { svc, jejak } = rakit({ trx: TRX(), pending: [TRX()], status: ST('pending') });
  await svc.hentikanAktif('PSN1');
  assert.deepEqual(jejak.filter(([a]) => a !== 'status').map(([a, , c]) => `${a}${c ? `:${c}` : ''}`), ['expire', 'update:GAGAL']);
});
test('WB-4.8 path Midtrans gangguan (cek status & hentikan gagal) -> proses lanjut, QR dibiarkan PENDING', async () => {
  const down = Object.assign(new Error('Tidak dapat terhubung ke Midtrans'), { statusCode: 502 });
  const { svc, jejak } = rakit({ trx: TRX(), pending: [TRX()], status: down, expire: down });
  await svc.hentikanAktif('PSN1');
  assert.ok(!jejak.some(([a]) => a === 'update'));
});
test('WB-4.9 path Midtrans menolak penghentian (412) -> status lokal TIDAK diubah', async () => {
  const { svc, jejak } = rakit({ trx: TRX(), pending: [TRX()], status: ST('pending'),
    expire: { status_code: '412', status_message: 'Merchant cannot modify the status of the transaction' } });
  await svc.hentikanAktif('PSN1');
  assert.ok(!jejak.some(([a]) => a === 'update'));
});
test('WB-4.10 path saat dihentikan ternyata sudah settlement -> dicatat LUNAS lalu 409', async () => {
  const { svc, jejak } = rakit({ trx: TRX(), pending: [TRX()], status: ST('pending'), expire: ST('settlement') });
  svc.midtrans.cekStatus = async () => { jejak.push(['status']); return jejak.some(([a]) => a === 'expire') ? ST('settlement') : ST('pending'); };
  await assert.rejects(svc.hentikanAktif('PSN1'), kode(409));
  assert.ok(jejak.some(([a]) => a === 'lunas'));
});
test('WB-2.8 path QR terbaru BERMASALAH -> 409, tidak membuat QR baru', async () => {
  const { svc, jejak } = rakit({ trx: TRX({ status: 'BERMASALAH' }) });
  await assert.rejects(svc.buat(USER, 'PSN1'), kode(409));
  assert.ok(!jejak.some(([a]) => a === 'charge'));
});
test('WB-2.9 path QR lama ternyata sudah dibayar saat akan diganti -> 409', async () => {
  const { svc } = rakit({ trx: TRX({ kedaluwarsa: new Date(Date.now() + 10_000) }), status: ST('pending'), expire: ST('settlement') });
  let n = 0;
  svc.midtrans.cekStatus = async () => (n++ === 0 ? ST('pending') : ST('settlement'));
  await assert.rejects(svc.buat(USER, 'PSN1'), kode(409));
});

/* ===== Cabang kecil MidtransClient ===== */
test('WB-5.1 cekStatus: respons error tanpa transaction_status -> 502', async () => {
  const k = new MidtransClient({ serverKey: 'K', baseUrl: 'http://127.0.0.1:1' });
  await assert.rejects(k.cekStatus('X'), kode(502)); // port 1 = koneksi ditolak
});
test('WB-5.2 signatureValid: panjang signature berbeda -> false tanpa error', () => {
  const k = new MidtransClient({ serverKey: 'K' });
  assert.equal(k.signatureValid({ order_id: 'A', status_code: '200', gross_amount: '1.00', signature_key: 'abc' }), false);
});
test('WB-5.3 waktuWib: teks tidak valid -> null', () => {
  assert.equal(MidtransClient.waktuWib('bukan tanggal'), null);
  assert.equal(MidtransClient.waktuWib(null), null);
});
