// Tes endpoint GET /api/notifikasi/admin (hitungan untuk notif bulat merah admin). Butuh database UJI.
// Jalankan: node --env-file=.env --test test/notifikasi-admin.test.mjs
import test from "node:test";
import assert from "node:assert/strict";

process.env.JWT_SECRET ||= "rahasia-tes";
delete process.env.MIDTRANS_SERVER_KEY; // tidak butuh Midtrans
const { default: app } = await import("../src/app.js");
const { default: db } = await import("../src/config/database.js");
const server = app.listen(0);
const BASE = `http://127.0.0.1:${server.address().port}/api`;
const api = async (method, path, token, body) => {
  const r = await fetch(BASE + path, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, ...(await r.json().catch(() => ({}))) };
};
const login = async (u, p) => {
  const res = await api("POST", "/auth/login", null, { username: u, password: p });
  if (!res.data?.token) {
    throw new Error(`Login gagal untuk "${u}" (status ${res.status}): ${JSON.stringify(res)}`);
  }
  return res.data.token;
};
let admin, satrio;
const hitung = async () => (await api("GET", "/notifikasi/admin", admin)).data;
test.before(async () => {
  admin = await login("admin", "4dminL@Na");
  satrio = await login("satrio", "2j0234$ooA");
});
test.after(async () => {
  server.close();
  await db.pool.end();
});

test("NT-01 hanya admin: tanpa token 401, customer 403", async () => {
  assert.equal((await api("GET", "/notifikasi/admin")).status, 401);
  assert.equal((await api("GET", "/notifikasi/admin", satrio)).status, 403);
});

test("NT-02 alur lengkap: bayar -> +1 menunggu; verifikasi -> pindah ke perlu diproses; update progres -> 0", async () => {
  const awal = await hitung();
  assert.equal(
    awal.total,
    awal.pembayaran_menunggu + awal.pesanan_perlu_diproses,
  );

  const p = (
    await api("POST", "/pesanan/grooming", satrio, {
      id_pet: "PET0012",
      id_layanan: "PSN0012",
    })
  ).data.id_pesanan;
  assert.deepEqual(
    await hitung(),
    awal,
    "pesanan belum dibayar tidak dihitung",
  );

  const b = await api("POST", "/pembayaran", satrio, {
    id_pesanan: p,
    metode_pembayaran: "QRIS",
    bukti_pembayaran: "data:image/jpeg;base64,/9j/AA==",
  });
  const s1 = await hitung();
  assert.equal(s1.pembayaran_menunggu, awal.pembayaran_menunggu + 1);

  await api("PATCH", `/pembayaran/${b.data.id_pembayaran}/verifikasi`, admin, {
    status_pembayaran: "TERVERIFIKASI",
  });
  const s2 = await hitung();
  assert.equal(s2.pembayaran_menunggu, awal.pembayaran_menunggu);
  assert.equal(s2.pesanan_perlu_diproses, awal.pesanan_perlu_diproses + 1);

  await api("POST", `/progress/pesanan/${p}`, admin, {
    status_progress: "Proses Grooming",
  });
  assert.deepEqual(await hitung(), awal);
});

test("NT-03 pembayaran ditolak -> tidak dihitung sebagai menunggu maupun perlu diproses", async () => {
  const awal = await hitung();
  const p = (
    await api("POST", "/pesanan/grooming", satrio, {
      id_pet: "PET0012",
      id_layanan: "PSN0011",
    })
  ).data.id_pesanan;
  const b = await api("POST", "/pembayaran", satrio, {
    id_pesanan: p,
    metode_pembayaran: "QRIS",
    bukti_pembayaran: "data:image/jpeg;base64,/9j/AA==",
  });
  await api("PATCH", `/pembayaran/${b.data.id_pembayaran}/verifikasi`, admin, {
    status_pembayaran: "DITOLAK",
  });
  assert.deepEqual(await hitung(), awal);
});