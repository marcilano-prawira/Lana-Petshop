// BLACK BOX TEST – fitur pembayaran QRIS Midtrans, diuji lewat REST API tanpa melihat isi kode.
// Teknik: Equivalence Class Partitioning (ECP), Boundary Value Analysis (BVA), Decision Table, State Transition.
// Butuh database UJI (lihat midtrans-qris.test.mjs). Midtrans diganti server tiruan yang bisa diatur perilakunya.
// Jalankan: node --env-file=.env --test --test-concurrency=1 test/blackbox-qris.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';

const KEY = 'SB-Mid-server-BLACKBOX';
const trx = new Map();
const panggilan = [];
const atur = { charge: 'ok', status: 'ok', jeda: 0 }; // perilaku Midtrans tiruan
const midtrans = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', async () => {
    const kirim = (o, code = 200) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); };
    panggilan.push(`${req.method} ${req.url}`);
    if (atur.jeda) await new Promise((r) => setTimeout(r, atur.jeda));
    if (req.method === 'POST' && req.url === '/v2/charge') {
      if (atur.charge === 'down') return req.socket.destroy();
      if (atur.charge === 'tolak') return kirim({ status_code: '402', status_message: 'Payment channel is not activated' });
      const b = JSON.parse(raw);
      const id = b.transaction_details.order_id;
      trx.set(id, { status: 'pending', gross: b.transaction_details.gross_amount });
      return kirim({
        status_code: '201', transaction_id: crypto.randomUUID(), order_id: id, transaction_status: 'pending',
        gross_amount: `${b.transaction_details.gross_amount}.00`, expiry_time: '2099-12-31 23:59:59',
        qr_string: `QR-${id}`, actions: [{ name: 'generate-qr-code', url: `https://x/v2/qris/${id}/qr-code` }],
      });
    }
    const m = req.url.match(/^\/v2\/([^/]+)\/(status|expire)$/);
    if (m) {
      if (atur.status === 'down') return req.socket.destroy();
      const id = decodeURIComponent(m[1]);
      const t = trx.get(id);
      if (!t || atur.status === '404') return kirim({ status_code: '404', status_message: 'Transaction doesn\'t exist.' });
      if (m[2] === 'expire' && t.status === 'pending') t.status = 'expire';
      return kirim({ status_code: '200', transaction_status: t.status, fraud_status: t.fraud ?? 'accept',
        transaction_id: `TRX-${id}`, order_id: id, gross_amount: `${t.bayar ?? t.gross}.00` });
    }
    kirim({ status_code: '404' }, 404);
  });
});
await new Promise((r) => midtrans.listen(0, r));
process.env.MIDTRANS_SERVER_KEY = KEY;
process.env.MIDTRANS_API_URL = `http://127.0.0.1:${midtrans.address().port}`;
process.env.JWT_SECRET ||= 'rahasia-tes';

const { default: app } = await import('../src/app.js');
const { default: db } = await import('../src/config/database.js');
const server = app.listen(0);
const BASE = `http://127.0.0.1:${server.address().port}/api`;
const api = async (method, path, token, body) => {
  const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, ...(await r.json().catch(() => ({}))) };
};
const login = async (u, p) => {
  const res = await api('POST', '/auth/login', null, { username: u, password: p });
  if (!res.data?.token) throw new Error(`Login gagal untuk "${u}" (status ${res.status}): ${JSON.stringify(res)}`);
  return res.data.token;
};
const q1 = async (sql, p) => (await db.query(sql, p)).rows[0];
const sig = (o, s, g) => crypto.createHash('sha512').update(`${o}${s}${g}${KEY}`).digest('hex');
const webhook = (order_id, extra = {}) => {
  const gross_amount = `${trx.get(order_id)?.gross ?? 1000}.00`;
  const status_code = '200';
  return api('POST', '/midtrans/notifikasi', null, { order_id, status_code, gross_amount, signature_key: sig(order_id, status_code, gross_amount), ...extra });
};

let satrio, sari, admin;
const pesan = async (layanan = 'LYN0001', pet = 'PET0001') =>
  (await api('POST', '/pesanan/grooming', satrio, { id_pet: pet, id_layanan: layanan })).data.id_pesanan;
const qris = (id, tok = satrio) => api('POST', '/pembayaran/qris', tok, { id_pesanan: id });
const normal = () => Object.assign(atur, { charge: 'ok', status: 'ok', jeda: 0 });

test.before(async () => {
  admin = await login('admin', '4dminL@Na');
  satrio = await login('satrio', '2j0234$ooA');
  sari = await login('sari', 'customer123');
});
test.after(async () => { server.close(); midtrans.close(); await db.pool.end(); });
test.afterEach(normal);

/* ================= ECP: input POST /pembayaran/qris ================= */
test('BB-01 [ECP valid] pesanan MENUNGGU milik sendiri -> 201, QR PENDING', async () => {
  const r = await qris(await pesan());
  assert.equal(r.status, 201); assert.equal(r.data.status, 'PENDING');
});
test('BB-02 [ECP invalid] id_pesanan kosong -> 400', async () => {
  assert.equal((await api('POST', '/pembayaran/qris', satrio, {})).status, 400);
});
test('BB-03 [ECP invalid] id_pesanan tidak terdaftar -> 404', async () => {
  assert.equal((await qris('PSN9999')).status, 404);
});
test('BB-04 [ECP invalid] pesanan milik customer lain -> 403', async () => {
  assert.equal((await qris(await pesan(), sari)).status, 403);
});
test('BB-05 [ECP invalid] tanpa token -> 401, role ADMIN -> 403', async () => {
  const id = await pesan();
  assert.equal((await api('POST', '/pembayaran/qris', null, { id_pesanan: id })).status, 401);
  assert.equal((await qris(id, admin)).status, 403);
});
test('BB-06 [ECP invalid] pesanan DIBATALKAN -> 409', async () => {
  const id = await pesan();
  await api('PATCH', `/pesanan/${id}/batal`, satrio);
  assert.equal((await qris(id)).status, 409);
});
test('BB-07 [ECP invalid] pesanan sudah punya pembayaran manual MENUNGGU -> 409', async () => {
  const id = await pesan();
  await api('POST', '/pembayaran', satrio, { id_pesanan: id, metode_pembayaran: 'QRIS', bukti_pembayaran: 'data:image/jpeg;base64,/9j/AA==' });
  assert.equal((await qris(id)).status, 409);
});
test('BB-08 [ECP valid] pembayaran manual DITOLAK -> boleh bayar QRIS, baris pembayaran jadi TERVERIFIKASI', async () => {
  const id = await pesan();
  const m = await api('POST', '/pembayaran', satrio, { id_pesanan: id, metode_pembayaran: 'QRIS', bukti_pembayaran: 'data:image/jpeg;base64,/9j/AA==' });
  await api('PATCH', `/pembayaran/${m.data.id_pembayaran}/verifikasi`, admin, { status_pembayaran: 'DITOLAK' });
  const r = await qris(id);
  assert.equal(r.status, 201);
  trx.get(r.data.order_id).status = 'settlement';
  await webhook(r.data.order_id);
  const pb = await q1('SELECT * FROM pembayaran WHERE id_pesanan=$1', [id]);
  assert.deepEqual([pb.id_pembayaran, pb.status_pembayaran, pb.metode_pembayaran], [m.data.id_pembayaran, 'TERVERIFIKASI', 'QRIS Midtrans']);
});
test('BB-09 [ECP invalid] Midtrans menolak pembuatan QRIS -> 502 dengan pesan jelas, tidak ada data tersimpan', async () => {
  const id = await pesan();
  atur.charge = 'tolak';
  const r = await qris(id);
  assert.equal(r.status, 502); assert.match(r.message, /Payment channel is not activated/);
  assert.equal(await q1('SELECT * FROM transaksi_midtrans WHERE id_pesanan=$1', [id]), undefined);
});
test('BB-10 [ECP invalid] Midtrans tidak dapat dihubungi -> 502', async () => {
  const id = await pesan();
  atur.charge = 'down';
  assert.equal((await qris(id)).status, 502);
});

/* ================= ECP: webhook /midtrans/notifikasi ================= */
test('BB-11 [ECP invalid] webhook tanpa signature / field kosong -> 403', async () => {
  assert.equal((await api('POST', '/midtrans/notifikasi', null, {})).status, 403);
  assert.equal((await api('POST', '/midtrans/notifikasi', null, { order_id: 'X', status_code: '200', gross_amount: '1.00' })).status, 403);
});
test('BB-12 [ECP invalid] webhook signature dibuat dengan key lain -> 403', async () => {
  const r = await api('POST', '/midtrans/notifikasi', null, { order_id: 'X', status_code: '200', gross_amount: '1.00',
    signature_key: crypto.createHash('sha512').update('X2001.00SB-Mid-server-LAIN').digest('hex') });
  assert.equal(r.status, 403);
});
test('BB-13 [ECP valid] webhook sah untuk order_id tak dikenal -> 200, tidak diproses', async () => {
  const r = await api('POST', '/midtrans/notifikasi', null, { order_id: 'PSN0000-1', status_code: '200', gross_amount: '1000.00',
    signature_key: sig('PSN0000-1', '200', '1000.00') });
  assert.equal(r.status, 200); assert.equal(r.data.diproses, false);
});

/* ================= Decision table: status Midtrans -> status lokal ================= */
const DT = [
  ['R1', 'settlement', 'accept', 'LUNAS', 'DIPROSES'],
  ['R2', 'capture', 'accept', 'LUNAS', 'DIPROSES'],
  ['R3', 'capture', 'challenge', 'PENDING', 'MENUNGGU'],
  ['R4', 'pending', 'accept', 'PENDING', 'MENUNGGU'],
  ['R5', 'expire', 'accept', 'KEDALUWARSA', 'MENUNGGU'],
  ['R6', 'deny', 'accept', 'GAGAL', 'MENUNGGU'],
  ['R7', 'cancel', 'accept', 'GAGAL', 'MENUNGGU'],
];
for (const [r, ts, fraud, lokal, pesananSt] of DT) {
  test(`BB-14${r} [Decision table] transaction_status=${ts}, fraud=${fraud} -> QR ${lokal}, pesanan ${pesananSt}`, async () => {
    const id = await pesan();
    const q = await qris(id);
    Object.assign(trx.get(q.data.order_id), { status: ts, fraud });
    await webhook(q.data.order_id);
    assert.equal((await q1('SELECT status FROM transaksi_midtrans WHERE order_id=$1', [q.data.order_id])).status, lokal);
    assert.equal((await q1('SELECT status_pesanan FROM pesanan WHERE id_pesanan=$1', [id])).status_pesanan, pesananSt);
  });
}
test('BB-15 [Decision table] QRIS lunas setelah pesanan dibatalkan -> pesanan tetap DIBATALKAN, progres "Perlu Pengembalian Dana"', async () => {
  const id = await pesan();
  const q = await qris(id);
  atur.status = 'down';                                   // QR gagal dihentikan saat batal
  const b = await api('PATCH', `/pesanan/${id}/batal`, satrio);
  normal();
  if (b.status !== 200) { await db.query("UPDATE pesanan SET status_pesanan='DIBATALKAN' WHERE id_pesanan=$1", [id]); }
  trx.get(q.data.order_id).status = 'settlement';
  await webhook(q.data.order_id);
  assert.equal((await q1('SELECT status_pesanan FROM pesanan WHERE id_pesanan=$1', [id])).status_pesanan, 'DIBATALKAN');
  assert.ok(await q1("SELECT 1 FROM progress_layanan WHERE id_pesanan=$1 AND status_progress='Perlu Pengembalian Dana'", [id]));
});

/* ================= BVA ================= */
test('BB-16 [BVA] nominal dibayar total-1 / total+1 -> BERMASALAH (tidak lunas); tepat total -> LUNAS', async () => {
  for (const [bayar, harap] of [[49999, 'BERMASALAH'], [50001, 'BERMASALAH'], [50000, 'LUNAS']]) {
    const id = await pesan('LYN0003'); // Rp50.000
    const q = await qris(id);
    Object.assign(trx.get(q.data.order_id), { status: 'settlement', bayar });
    const r = await api('GET', `/pembayaran/qris/${id}`, satrio);
    assert.equal(r.data.status, harap, `bayar ${bayar}`);
    const pb = await q1('SELECT status_pembayaran FROM pembayaran WHERE id_pesanan=$1', [id]);
    assert.equal(pb?.status_pembayaran, harap === 'LUNAS' ? 'TERVERIFIKASI' : undefined);
  }
});
test('BB-17 [BVA] QR aktif sisa 31 detik -> dipakai ulang; sisa 29 detik -> QR baru dibuat', async () => {
  const id = await pesan();
  const a = await qris(id);
  await db.query("UPDATE transaksi_midtrans SET kedaluwarsa = NOW() + interval '31 seconds' WHERE order_id=$1", [a.data.order_id]);
  assert.equal((await qris(id)).data.order_id, a.data.order_id);
  await db.query("UPDATE transaksi_midtrans SET kedaluwarsa = NOW() + interval '29 seconds' WHERE order_id=$1", [a.data.order_id]);
  const b = await qris(id);
  assert.notEqual(b.data.order_id, a.data.order_id);
  assert.notEqual((await q1('SELECT status FROM transaksi_midtrans WHERE order_id=$1', [a.data.order_id])).status, 'PENDING', 'QR lama sudah dihentikan di Midtrans, tapi di database masih PENDING');
});
test('BB-18 [BVA] pet hotel 24 jam tepat vs 24 jam + 1 menit -> QR Rp75.000 vs Rp150.000', async () => {
  for (const [out, harap] of [['2027-01-02T10:00:00Z', 75000], ['2027-01-02T10:01:00Z', 150000]]) {
    const p = await api('POST', '/pesanan/hotel', satrio, { id_pet: 'PET0002', jam_checkin: '2027-01-01T10:00:00Z', jam_checkout: out });
    assert.equal((await qris(p.data.id_pesanan)).data.total_harga, harap);
  }
});

/* ================= State transition / skenario lintas fitur ================= */
test('BB-19 [State] webhook lunas dikirim 3x berturut-turut -> tetap 1 pembayaran & 1 progres', async () => {
  const id = await pesan();
  const q = await qris(id);
  trx.get(q.data.order_id).status = 'settlement';
  await Promise.all([webhook(q.data.order_id), webhook(q.data.order_id), webhook(q.data.order_id)]);
  const n = await q1("SELECT count(*)::int n FROM progress_layanan WHERE id_pesanan=$1 AND status_progress='Pembayaran Terverifikasi'", [id]);
  assert.equal(n.n, 1);
});
test('BB-20 [State] dua permintaan QRIS bersamaan untuk satu pesanan -> hanya 1 QR yang aktif', async () => {
  const id = await pesan();
  atur.jeda = 150;
  const [a, b] = await Promise.all([qris(id), qris(id)]);
  normal();
  const aktif = await q1("SELECT count(*)::int n FROM transaksi_midtrans WHERE id_pesanan=$1 AND status='PENDING'", [id]);
  assert.equal(aktif.n, 1, `QR aktif: ${aktif.n} (order ${a.data?.order_id} & ${b.data?.order_id})`);
});
test('BB-21 [State] admin mengubah jadwal pet hotel saat QRIS masih aktif -> harus ditolak atau QR lama dibatalkan', async () => {
  const p = await api('POST', '/pesanan/hotel', satrio, { id_pet: 'PET0002', jam_checkin: '2027-02-01T10:00:00Z', jam_checkout: '2027-02-02T10:00:00Z' });
  const q = await qris(p.data.id_pesanan);                                   // QR Rp75.000
  const h = await q1('SELECT id_hotel FROM pet_hotel WHERE id_pesanan=$1', [p.data.id_pesanan]);
  const e = await api('PUT', `/pet-hotel/${h.id_hotel}`, admin, { jam_checkout: '2027-02-04T10:00:00Z' }); // jadi 3 hari
  const masihAktif = (await q1('SELECT status FROM transaksi_midtrans WHERE order_id=$1', [q.data.order_id])).status === 'PENDING';
  assert.ok(e.status === 409 || !masihAktif, `edit HTTP ${e.status}, QR lama Rp75.000 masih bisa dibayar untuk tagihan Rp225.000`);
});
test('BB-22 [State] admin menghapus pesanan hotel yang QRIS-nya sudah kedaluwarsa (belum dibayar) -> boleh dihapus', async () => {
  const p = await api('POST', '/pesanan/hotel', satrio, { id_pet: 'PET0002', jam_checkin: '2027-03-01T10:00:00Z', jam_checkout: '2027-03-02T10:00:00Z' });
  const q = await qris(p.data.id_pesanan);
  trx.get(q.data.order_id).status = 'expire';
  await api('GET', `/pembayaran/qris/${p.data.id_pesanan}`, satrio);
  const h = await q1('SELECT id_hotel FROM pet_hotel WHERE id_pesanan=$1', [p.data.id_pesanan]);
  const r = await api('DELETE', `/pet-hotel/${h.id_hotel}`, admin);
  assert.equal(r.status, 200, `HTTP ${r.status}: ${r.message}`);
});
test('BB-23 [State] pelanggan membatalkan pesanan saat Midtrans sedang gangguan -> pembatalan tetap berhasil', async () => {
  const id = await pesan();
  await qris(id);
  atur.status = 'down';
  const r = await api('PATCH', `/pesanan/${id}/batal`, satrio);
  assert.equal(r.status, 200, `HTTP ${r.status}: ${r.message}`);
});
test('BB-24 [State] uang masuk dengan nominal berbeda -> harus tercatat untuk ditindaklanjuti admin', async () => {
  const id = await pesan('LYN0003');
  const q = await qris(id);
  Object.assign(trx.get(q.data.order_id), { status: 'settlement', bayar: 45000 });
  await webhook(q.data.order_id);
  const t = await q1('SELECT status FROM transaksi_midtrans WHERE order_id=$1', [q.data.order_id]);
  const jejak = await q1("SELECT 1 AS ada FROM progress_layanan WHERE id_pesanan=$1 AND keterangan ILIKE '%nominal%'", [id]);
  assert.ok(t.status !== 'PENDING' || jejak, 'transaksi tetap PENDING tanpa catatan apa pun, pelanggan terus menunggu');
});
test('BB-25 [State] cek status saat Midtrans gangguan -> 502 dengan pesan jelas (halaman bayar menampilkan error)', async () => {
  const id = await pesan();
  await qris(id);
  atur.status = 'down';
  const r = await api('GET', `/pembayaran/qris/${id}`, satrio);
  assert.equal(r.status, 502); assert.match(r.message, /Midtrans/);
});