// Tes integrasi pembayaran QRIS Midtrans.
// Memakai PostgreSQL sungguhan (database UJI, bukan produksi) dan server Midtrans TIRUAN di memori,
// jadi tidak ada uang/akun Midtrans yang terpakai.
//
// Persiapan database uji (sekali):
//   psql -U postgres -f database/seed_data_base.sql            (abaikan error INSERT admin di akhir)
//   psql -U postgres -d lana_petshop -f database/auth_migration.sql
//   psql -U postgres -d lana_petshop -f database/seed_data.sql
//   psql -U postgres -d lana_petshop -f database/profil_migration.sql
//   psql -U postgres -d lana_petshop -f database/midtrans_migration.sql
// Jalankan:  node --env-file=.env --test test/midtrans-qris.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';

// ---------- server Midtrans tiruan ----------
const KEY = 'SB-Mid-server-TES-LOKAL';
const trx = new Map();           // order_id -> { status, gross }
const panggilan = [];
const midtrans = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    const kirim = (o) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); };
    const auth = req.headers.authorization === `Basic ${Buffer.from(`${KEY}:`).toString('base64')}`;
    panggilan.push(`${req.method} ${req.url}`);
    if (!auth) return kirim({ status_code: '401', status_message: 'Unknown Merchant server_key/id' });
    if (req.method === 'POST' && req.url === '/v2/charge') {
      const b = JSON.parse(raw);
      trx.set(b.transaction_details.order_id, { status: 'pending', gross: b.transaction_details.gross_amount, body: b });
      return kirim({
        status_code: '201', status_message: 'QRIS transaction is created',
        transaction_id: crypto.randomUUID(), order_id: b.transaction_details.order_id,
        gross_amount: `${b.transaction_details.gross_amount}.00`, payment_type: 'qris',
        transaction_status: 'pending', expiry_time: '2099-12-31 23:59:59',
        qr_string: `00020101021226QRIS-TIRUAN-${b.transaction_details.order_id}`,
        actions: [{ name: 'generate-qr-code', method: 'GET', url: `https://api.sandbox.midtrans.com/v2/qris/${b.transaction_details.order_id}/qr-code` }],
      });
    }
    const m = req.url.match(/^\/v2\/([^/]+)\/(status|expire)$/);
    if (m) {
      const id = decodeURIComponent(m[1]);
      const t = trx.get(id);
      if (!t) return kirim({ status_code: '404', status_message: 'Transaction doesn\'t exist.' });
      if (m[2] === 'expire' && t.status === 'pending') t.status = 'expire';
      return kirim({
        status_code: t.status === 'settlement' ? '200' : '201', transaction_status: t.status,
        transaction_id: `TRX-${id}`, order_id: id, gross_amount: `${t.bayar ?? t.gross}.00`, fraud_status: 'accept',
      });
    }
    res.statusCode = 404; kirim({ status_code: '404' });
  });
});
await new Promise((r) => midtrans.listen(0, r));

process.env.MIDTRANS_SERVER_KEY = KEY;
process.env.MIDTRANS_API_URL = `http://127.0.0.1:${midtrans.address().port}`;
process.env.JWT_SECRET ||= 'rahasia-tes';

const { default: app } = await import('../src/app.js');
const { default: db } = await import('../src/config/database.js');
const { default: MidtransClient } = await import('../src/services/MidtransClient.js');
const server = app.listen(0);
const BASE = `http://127.0.0.1:${server.address().port}/api`;

const api = async (method, path, token, body) => {
  const r = await fetch(BASE + path, {
    method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, ...(await r.json()) };
};
const login = async (u, p) => {
  const res = await api('POST', '/auth/login', null, { username: u, password: p });
  if (!res.data?.token) throw new Error(`Login gagal untuk "${u}" (status ${res.status}): ${JSON.stringify(res)}`);
  return res.data.token;
};
const satu = async (sql, p) => (await db.query(sql, p)).rows[0];
const signature = (order_id, status_code, gross_amount) =>
  crypto.createHash('sha512').update(`${order_id}${status_code}${gross_amount}${KEY}`).digest('hex');
const notif = (order_id, status_code = '200') => {
  const gross_amount = `${trx.get(order_id).gross}.00`;
  return api('POST', '/midtrans/notifikasi', null, {
    order_id, status_code, gross_amount, transaction_status: 'settlement',
    signature_key: signature(order_id, status_code, gross_amount),
  });
};

let admin, satrio, sari;
const pesanGrooming = async (layanan = 'LYN0001') =>
  (await api('POST', '/pesanan/grooming', satrio, { id_pet: 'PET0001', id_layanan: layanan })).data.id_pesanan;

test.before(async () => {
  admin = await login('admin', '4dminL@Na');
  satrio = await login('satrio', '2j0234$ooA');
  sari = await login('sari', 'customer123');
});
test.after(async () => { server.close(); midtrans.close(); await db.pool.end(); });

test('QR-01 info: QRIS otomatis aktif dalam mode sandbox', async () => {
  const r = await api('GET', '/pembayaran/qris/info', satrio);
  assert.equal(r.status, 200);
  assert.deepEqual([r.data.aktif, r.data.mode], [true, 'sandbox']);
});

const s = {};
test('QR-02 buat QRIS: nominal dihitung server dan gambar QR dikirim', async () => {
  s.p1 = await pesanGrooming('LYN0001');
  const r = await api('POST', '/pembayaran/qris', satrio, { id_pesanan: s.p1, total_harga: 1 });
  assert.equal(r.status, 201);
  assert.equal(r.data.total_harga, 100000);
  assert.equal(r.data.status, 'PENDING');
  assert.match(r.data.qr_gambar, /^data:image\/png;base64,/);
  assert.equal(trx.get(r.data.order_id).gross, 100000);
  assert.equal(trx.get(r.data.order_id).body.qris.acquirer, 'gopay');
  assert.match(r.data.qr_url_simulator, /\/qr-code$/); // URL untuk Simulator QRIS (hanya sandbox)
  s.order1 = r.data.order_id;
});

test('QR-03 minta QRIS lagi saat masih aktif -> QR yang sama dipakai ulang', async () => {
  const r = await api('POST', '/pembayaran/qris', satrio, { id_pesanan: s.p1 });
  assert.equal(r.data.order_id, s.order1);
});

test('QR-04 customer lain tidak bisa melihat / membuat QRIS pesanan satrio -> 403', async () => {
  assert.equal((await api('GET', `/pembayaran/qris/${s.p1}`, sari)).status, 403);
  assert.equal((await api('POST', '/pembayaran/qris', sari, { id_pesanan: s.p1 })).status, 403);
});

test('QR-05 notifikasi dengan signature palsu ditolak 403 dan tidak mengubah apa pun', async () => {
  trx.get(s.order1).status = 'settlement';
  const r = await api('POST', '/midtrans/notifikasi', null, {
    order_id: s.order1, status_code: '200', gross_amount: '100000.00', signature_key: 'palsu',
  });
  assert.equal(r.status, 403);
  assert.equal((await satu('SELECT status FROM transaksi_midtrans WHERE order_id=$1', [s.order1])).status, 'PENDING');
  assert.equal(await satu('SELECT * FROM pembayaran WHERE id_pesanan=$1', [s.p1]), undefined);
});

test('QR-06 notifikasi sah (settlement) -> pembayaran TERVERIFIKASI otomatis, pesanan DIPROSES', async () => {
  const r = await notif(s.order1);
  assert.equal(r.status, 200);
  assert.equal(r.data.status, 'LUNAS');
  const pb = await satu('SELECT * FROM pembayaran WHERE id_pesanan=$1', [s.p1]);
  assert.deepEqual([pb.status_pembayaran, pb.metode_pembayaran, pb.total_harga, pb.bukti_pembayaran],
    ['TERVERIFIKASI', 'QRIS Midtrans', 100000, null]);
  assert.equal((await satu('SELECT status_pesanan FROM pesanan WHERE id_pesanan=$1', [s.p1])).status_pesanan, 'DIPROSES');
  const pr = await satu("SELECT count(*)::int n FROM progress_layanan WHERE id_pesanan=$1 AND status_progress='Pembayaran Terverifikasi'", [s.p1]);
  assert.equal(pr.n, 1);
});

test('QR-07 notifikasi yang sama dikirim ulang -> tidak tercatat dua kali', async () => {
  await notif(s.order1);
  await notif(s.order1);
  const pr = await satu("SELECT count(*)::int n FROM progress_layanan WHERE id_pesanan=$1 AND status_progress='Pembayaran Terverifikasi'", [s.p1]);
  assert.equal(pr.n, 1);
});

test('QR-08 pesanan yang sudah lunas tidak bisa dibuatkan QRIS lagi -> 409', async () => {
  assert.equal((await api('POST', '/pembayaran/qris', satrio, { id_pesanan: s.p1 })).status, 409);
});

test('QR-09 tanpa webhook (localhost): cek status berkala tetap mendeteksi pembayaran', async () => {
  const p = await pesanGrooming('LYN0003');
  const q = await api('POST', '/pembayaran/qris', satrio, { id_pesanan: p });
  trx.get(q.data.order_id).status = 'settlement';
  const r = await api('GET', `/pembayaran/qris/${p}`, satrio);
  assert.equal(r.data.status, 'LUNAS');
  assert.equal(r.data.qr_gambar, null);
  assert.equal((await satu('SELECT status_pesanan FROM pesanan WHERE id_pesanan=$1', [p])).status_pesanan, 'DIPROSES');
});

test('QR-10 QRIS kedaluwarsa -> status KEDALUWARSA, lalu bisa dibuatkan QRIS baru', async () => {
  const p = await pesanGrooming('LYN0002');
  const q1 = await api('POST', '/pembayaran/qris', satrio, { id_pesanan: p });
  trx.get(q1.data.order_id).status = 'expire';
  assert.equal((await api('GET', `/pembayaran/qris/${p}`, satrio)).data.status, 'KEDALUWARSA');
  const q2 = await api('POST', '/pembayaran/qris', satrio, { id_pesanan: p });
  assert.equal(q2.status, 201);
  assert.notEqual(q2.data.order_id, q1.data.order_id);
  s.pBatal = p; s.orderBatal = q2.data.order_id;
});

test('QR-11 pesanan dibatalkan -> QRIS aktif ikut dihentikan di Midtrans', async () => {
  const r = await api('PATCH', `/pesanan/${s.pBatal}/batal`, satrio);
  assert.equal(r.status, 200);
  assert.ok(panggilan.includes(`POST /v2/${encodeURIComponent(s.orderBatal)}/expire`));
  assert.equal((await satu('SELECT status FROM transaksi_midtrans WHERE order_id=$1', [s.orderBatal])).status, 'GAGAL');
});

test('QR-12 nominal yang dibayar berbeda dengan tagihan -> BERMASALAH, tidak dianggap lunas', async () => {
  const p = await pesanGrooming('LYN0004');
  const q = await api('POST', '/pembayaran/qris', satrio, { id_pesanan: p });
  Object.assign(trx.get(q.data.order_id), { status: 'settlement', bayar: 1000 });
  const r = await api('GET', `/pembayaran/qris/${p}`, satrio);
  assert.equal(r.data.status, 'BERMASALAH');
  assert.equal(await satu('SELECT * FROM pembayaran WHERE id_pesanan=$1', [p]), undefined);
  assert.equal((await api('POST', '/pembayaran/qris', satrio, { id_pesanan: p })).status, 409); // tidak bisa bayar dobel
});

test('QR-13 customer beralih ke upload bukti manual -> QRIS aktif dihentikan, pembayaran manual tetap jalan', async () => {
  const p = await pesanGrooming('LYN0004');
  const q = await api('POST', '/pembayaran/qris', satrio, { id_pesanan: p });
  const r = await api('POST', '/pembayaran', satrio, {
    id_pesanan: p, metode_pembayaran: 'Transfer Bank', bukti_pembayaran: 'data:image/jpeg;base64,/9j/AA==',
  });
  assert.equal(r.status, 201);
  assert.equal(r.data.status_pembayaran, 'MENUNGGU');
  assert.equal((await satu('SELECT status FROM transaksi_midtrans WHERE order_id=$1', [q.data.order_id])).status, 'GAGAL');
});

test('QR-14 tanpa MIDTRANS_SERVER_KEY: QRIS nonaktif dan menolak dengan 503', async () => {
  const k = new MidtransClient({ serverKey: '' });
  assert.equal(k.aktif, false);
  await assert.rejects(k.buatQris({ orderId: 'X', total: 1000 }), (e) => e.statusCode === 503);
  assert.equal(k.signatureValid({ order_id: 'X', status_code: '200', gross_amount: '1.00', signature_key: 'a' }), false);
});

test('QR-15 status Midtrans diterjemahkan dengan benar', () => {
  const st = MidtransClient.statusInternal;
  assert.equal(st({ transaction_status: 'settlement' }), 'LUNAS');
  assert.equal(st({ transaction_status: 'capture', fraud_status: 'challenge' }), 'PENDING');
  assert.equal(st({ transaction_status: 'pending' }), 'PENDING');
  assert.equal(st({ transaction_status: 'expire' }), 'KEDALUWARSA');
  assert.equal(st({ transaction_status: 'deny' }), 'GAGAL');
  assert.equal(MidtransClient.waktuWib('2026-12-14 23:30:00').toISOString(), '2026-12-14T16:30:00.000Z');
});