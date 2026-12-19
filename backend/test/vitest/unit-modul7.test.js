// UNIT TEST MODUL 7 (Vitest) – Lana Petshop
// Setiap fungsi/method penting diuji minimal dengan 3 jenis test:
//   [Positive]  input valid, hasil sesuai harapan
//   [Negative]  input/keadaan tidak valid, fungsi harus menolak
//   [Edge]      nilai batas atau kondisi tidak biasa
//
// Ketergantungan antar-unit diganti tiruan:
//   - vi.mock()  : modul koneksi database diganti, jadi tidak ada koneksi ke PostgreSQL/Supabase
//   - STUB       : objek repository tiruan yang hanya mengembalikan data simulasi
//   - MOCK       : vi.fn(), untuk memeriksa apakah method dipanggil, berapa kali, dan dengan argumen apa
//
// Jalankan:  npm run test:vitest          Coverage HTML:  npm run test:vitest:coverage
import { describe, it, expect, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

// MOCK MODUL: transaksi database langsung menjalankan callback tanpa koneksi PostgreSQL
vi.mock('../../src/config/database.js', () => ({
  default: { transaction: async (cb) => cb({ query: async () => ({ rows: [] }) }), query: vi.fn() },
}));

import PetHotel from '../../src/models/PetHotel.js';
import AuthService from '../../src/services/AuthService.js';
import TokenService from '../../src/services/TokenService.js';
import PetService from '../../src/services/PetService.js';
import PesananService from '../../src/services/PesananService.js';
import PembayaranService from '../../src/services/PembayaranService.js';
import ProgressService from '../../src/services/ProgressService.js';
import LaporanService from '../../src/services/LaporanService.js';
import PaketGroomingService from '../../src/services/PaketGroomingService.js';

// alat bantu: memastikan promise ditolak dengan status HTTP tertentu
const ditolak = (janji, kode) => expect(janji).rejects.toMatchObject({ statusCode: kode });
const errorDari = (fn) => { try { fn(); } catch (e) { return e; } throw new Error('fungsi tidak melempar error'); };

const CUSTOMER = { id_user: 'USR0003', role: 'CUSTOMER' };
const ADMIN = { id_user: 'USR0001', role: 'ADMIN' };
const JAM = 60 * 60 * 1000;
const T0 = new Date('2026-12-20T09:00:00');
const plusJam = (j) => new Date(T0.getTime() + j * JAM);

/* ------------------------------------------------------------------
 * 1. PetHotel.hitungTotal()  – biaya pet hotel = durasi (hari, dibulatkan ke atas) x tarif
 * ------------------------------------------------------------------ */
describe('1. PetHotel.hitungTotal()', () => {
  it('[Positive] menginap 48 jam x Rp75.000 -> Rp150.000', () => {
    const h = new PetHotel({ jam_checkin: T0, jam_checkout: plusJam(48), tarif_per_hari: 75000 });
    expect(() => h.validasi()).not.toThrow();
    expect(h.hitungTotal()).toBe(150000);
  });
  it('[Negative] check-out sebelum check-in -> validasi menolak (400)', () => {
    const h = new PetHotel({ jam_checkin: plusJam(5), jam_checkout: T0, tarif_per_hari: 75000 });
    expect(errorDari(() => h.validasi()).statusCode).toBe(400);
  });
  it('[Edge] tepat 24 jam = 1 hari, lebih 1 menit = dibulatkan 2 hari', () => {
    expect(new PetHotel({ jam_checkin: T0, jam_checkout: plusJam(24), tarif_per_hari: 75000 }).hitungTotal()).toBe(75000);
    expect(new PetHotel({ jam_checkin: T0, jam_checkout: plusJam(24 + 1 / 60), tarif_per_hari: 75000 }).hitungTotal()).toBe(150000);
  });
  it('[Edge] menginap hanya 1 jam tetap dihitung minimal 1 hari', () => {
    expect(new PetHotel({ jam_checkin: T0, jam_checkout: plusJam(1), tarif_per_hari: 75000 }).hitungTotal()).toBe(75000);
  });
});

/* ------------------------------------------------------------------
 * 2. AuthService.login()  – repository user diganti MOCK
 * ------------------------------------------------------------------ */
describe('2. AuthService.login()', () => {
  const hash = bcrypt.hashSync('Rahasia#123', 4);
  const akun = { id_user: 'USR0003', username: 'budi', password: hash, role: 'CUSTOMER', nama: 'Budi' };
  const buat = (hasil) => {
    const findByUsername = vi.fn().mockResolvedValue(hasil);
    const svc = new AuthService({ userRepository: { findByUsername }, tokenService: new TokenService() });
    return { svc, findByUsername };
  };

  it('[Positive] username & password benar -> token JWT berisi id dan role', async () => {
    const r = await buat(akun).svc.login({ username: 'budi', password: 'Rahasia#123' });
    const isi = jwt.verify(r.token, process.env.JWT_SECRET);
    expect(isi).toMatchObject({ sub: 'USR0003', role: 'CUSTOMER' });
    expect(r.user.password).toBeUndefined(); // hash password tidak boleh ikut dikirim
  });
  it('[Negative] password salah -> 401', async () => {
    await ditolak(buat(akun).svc.login({ username: 'budi', password: 'Salah#123' }), 401);
  });
  it('[Negative] username & password kosong -> 400, repository tidak dipanggil (mock)', async () => {
    const { svc, findByUsername } = buat(akun);
    await ditolak(svc.login({ username: '', password: '' }), 400);
    expect(findByUsername).not.toHaveBeenCalled();
  });
  it('[Edge] username huruf besar + spasi " BUDI " -> dinormalisasi jadi "budi" (mock memeriksa argumen)', async () => {
    const { svc, findByUsername } = buat(akun);
    await svc.login({ username: '  BUDI ', password: 'Rahasia#123' });
    expect(findByUsername).toHaveBeenCalledTimes(1);
    expect(findByUsername).toHaveBeenCalledWith('budi');
  });
});

/* ------------------------------------------------------------------
 * 3. PetService.tambah()  – STUB untuk cek duplikat, MOCK untuk create
 * ------------------------------------------------------------------ */
describe('3. PetService.tambah()', () => {
  const buat = (duplikat = false) => {
    const create = vi.fn(async (p) => ({ ...p, id_pet: 'PET0099' }));
    return { svc: new PetService({ existsByNama: async () => duplikat, create }), create };
  };
  it('[Positive] data hewan lengkap -> tersimpan atas nama customer yang login', async () => {
    const { svc, create } = buat();
    const hasil = await svc.tambah(CUSTOMER, { nama_pet: 'Mochi', jenis_pet: 'Kucing', usia: 2, berat: 4 });
    expect(hasil.id_pet).toBe('PET0099');
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ id_user: 'USR0003', nama_pet: 'Mochi' }));
  });
  it('[Negative] nama hewan sudah dipakai -> 409, create tidak dipanggil (mock)', async () => {
    const { svc, create } = buat(true);
    await ditolak(svc.tambah(CUSTOMER, { nama_pet: 'Mochi', jenis_pet: 'Kucing' }), 409);
    expect(create).not.toHaveBeenCalled();
  });
  it('[Negative] berat 0 kg -> 400', async () => {
    await ditolak(buat().svc.tambah(CUSTOMER, { nama_pet: 'Mochi', jenis_pet: 'Kucing', berat: 0 }), 400);
  });
  it('[Edge] batas usia 0 dan 100 tahun, berat 1 dan 1000 kg diterima; usia 101 ditolak', async () => {
    const { svc } = buat();
    await expect(svc.tambah(CUSTOMER, { nama_pet: 'A', jenis_pet: 'Kucing', usia: 0, berat: 1 })).resolves.toBeDefined();
    await expect(svc.tambah(CUSTOMER, { nama_pet: 'B', jenis_pet: 'Kuda', usia: 100, berat: 1000 })).resolves.toBeDefined();
    await ditolak(svc.tambah(CUSTOMER, { nama_pet: 'C', jenis_pet: 'Kucing', usia: 101 }), 400);
  });
});

/* ------------------------------------------------------------------
 * 4. PesananService.pesanGrooming()  – pet & paket dari STUB, penyimpanan dicek dengan MOCK
 * ------------------------------------------------------------------ */
describe('4. PesananService.pesanGrooming()', () => {
  const buat = ({ pet = { id_pet: 'PET0001', id_user: 'USR0003' }, paket = { id_layanan: 'LYN0001' } } = {}) => {
    const create = vi.fn(async (p) => ({ ...p, id_pesanan: 'PSN0099' }));
    const progres = vi.fn(async () => ({}));
    const svc = new PesananService({
      pesananRepository: { create, findDetailById: async (id) => ({ id_pesanan: id, status_pesanan: 'MENUNGGU' }) },
      petRepository: { findById: async () => pet },
      paketRepository: { findById: async () => paket },
      progressRepository: { create: progres },
    });
    return { svc, create, progres };
  };
  it('[Positive] pesanan grooming dibuat + 1 progres "Menunggu Pembayaran"', async () => {
    const { svc, create, progres } = buat();
    const hasil = await svc.pesanGrooming(CUSTOMER, { id_pet: 'PET0001', id_layanan: 'LYN0001' });
    expect(hasil.id_pesanan).toBe('PSN0099');
    expect(create.mock.calls[0][0].jenis_pesanan).toBe('GROOMING');
    expect(progres).toHaveBeenCalledTimes(1);
    expect(progres.mock.calls[0][0].status_progress).toBe('Menunggu Pembayaran');
  });
  it('[Negative] memakai hewan milik customer lain -> 403, tidak ada yang disimpan', async () => {
    const { svc, create } = buat({ pet: { id_pet: 'PET0009', id_user: 'USR0004' } });
    await ditolak(svc.pesanGrooming(CUSTOMER, { id_pet: 'PET0009', id_layanan: 'LYN0001' }), 403);
    expect(create).not.toHaveBeenCalled();
  });
  it('[Negative] paket tidak ditemukan -> 404', async () => {
    await ditolak(buat({ paket: null }).svc.pesanGrooming(CUSTOMER, { id_pet: 'PET0001', id_layanan: 'LYN9999' }), 404);
  });
  it('[Edge] id_user palsu di body diabaikan, pesanan tetap atas nama yang login', async () => {
    const { svc, create } = buat();
    await svc.pesanGrooming(CUSTOMER, { id_pet: 'PET0001', id_layanan: 'LYN0001', id_user: 'USR0004' });
    expect(create.mock.calls[0][0].id_user).toBe('USR0003');
  });
});

/* ------------------------------------------------------------------
 * 5. PembayaranService.bayar()  – repository & layanan QRIS diganti MOCK
 * ------------------------------------------------------------------ */
describe('5. PembayaranService.bayar()', () => {
  const PESANAN = { id_pesanan: 'PSN0001', id_user: 'USR0003', jenis_pesanan: 'GROOMING', harga_paket: '50000', status_pesanan: 'MENUNGGU' };
  const BUKTI = 'data:image/jpeg;base64,/9j/AA';
  const buat = (sebelumnya = null) => {
    const create = vi.fn(async (p) => ({ ...p, id_pembayaran: 'PAY0099' }));
    const ajukanUlang = vi.fn(async (id, p) => ({ ...p, id_pembayaran: id }));
    const hentikanAktif = vi.fn(async () => {});
    const svc = new PembayaranService({
      pembayaranRepository: { findByPesanan: async () => sebelumnya, create, ajukanUlang },
      pesananRepository: { findDetailById: async () => PESANAN },
      progressRepository: { create: async () => ({}) },
      qrisService: { hentikanAktif },
    });
    return { svc, create, ajukanUlang, hentikanAktif };
  };
  it('[Positive] bayar pertama -> tersimpan, total dihitung server, QRIS aktif dihentikan 1x', async () => {
    const { svc, create, hentikanAktif } = buat();
    await svc.bayar(CUSTOMER, { id_pesanan: 'PSN0001', metode_pembayaran: 'Transfer Bank', bukti_pembayaran: BUKTI, total_harga: 1 });
    expect(create.mock.calls[0][0].total_harga).toBe(50000); // dari harga paket, bukan dari input
    expect(hentikanAktif).toHaveBeenCalledOnce();
    expect(hentikanAktif).toHaveBeenCalledWith('PSN0001');
  });
  it('[Negative] pesanan sudah punya pembayaran MENUNGGU -> 409', async () => {
    const { svc, create } = buat({ id_pembayaran: 'PAY0001', status_pembayaran: 'MENUNGGU' });
    await ditolak(svc.bayar(CUSTOMER, { id_pesanan: 'PSN0001', metode_pembayaran: 'Transfer Bank', bukti_pembayaran: BUKTI }), 409);
    expect(create).not.toHaveBeenCalled();
  });
  it('[Negative] metode pembayaran kosong -> 400', async () => {
    await ditolak(buat().svc.bayar(CUSTOMER, { id_pesanan: 'PSN0001', metode_pembayaran: '' }), 400);
  });
  it('[Edge] pembayaran lama DITOLAK -> baris lama diajukan ulang, bukan baris baru', async () => {
    const { svc, create, ajukanUlang } = buat({ id_pembayaran: 'PAY0001', status_pembayaran: 'DITOLAK' });
    await svc.bayar(CUSTOMER, { id_pesanan: 'PSN0001', metode_pembayaran: 'Transfer Bank', bukti_pembayaran: BUKTI });
    expect(ajukanUlang).toHaveBeenCalledOnce();
    expect(ajukanUlang.mock.calls[0][0]).toBe('PAY0001');
    expect(create).not.toHaveBeenCalled();
  });
});

/* ------------------------------------------------------------------
 * 6. PembayaranService.verifikasi()  – verifikasi admin
 * ------------------------------------------------------------------ */
describe('6. PembayaranService.verifikasi()', () => {
  const buat = (bayar = { id_pembayaran: 'PAY0001', id_pesanan: 'PSN0001', id_user: 'USR0003', status_pembayaran: 'MENUNGGU' }) => {
    const updateStatus = vi.fn(async () => {});
    const progres = vi.fn(async () => {});
    const svc = new PembayaranService({
      pembayaranRepository: { findById: async () => bayar, verifikasi: async (id, x) => ({ id_pembayaran: id, status_pembayaran: x.status }) },
      pesananRepository: { updateStatus },
      progressRepository: { create: progres },
    });
    return { svc, updateStatus, progres };
  };
  it('[Positive] TERVERIFIKASI -> pesanan menjadi DIPROSES', async () => {
    const { svc, updateStatus } = buat();
    const r = await svc.verifikasi(ADMIN, 'PAY0001', { status_pembayaran: 'TERVERIFIKASI' });
    expect(r.status_pembayaran).toBe('TERVERIFIKASI');
    expect(updateStatus.mock.calls[0].slice(0, 2)).toEqual(['PSN0001', 'DIPROSES']);
  });
  it('[Negative] status "LUNAS" (tidak dikenal) -> 400', async () => {
    await ditolak(buat().svc.verifikasi(ADMIN, 'PAY0001', { status_pembayaran: 'LUNAS' }), 400);
  });
  it('[Negative] pembayaran sudah diverifikasi sebelumnya -> 409', async () => {
    const { svc } = buat({ id_pembayaran: 'PAY0001', status_pembayaran: 'TERVERIFIKASI' });
    await ditolak(svc.verifikasi(ADMIN, 'PAY0001', { status_pembayaran: 'DITOLAK' }), 409);
  });
  it('[Edge] "ditolak" huruf kecil diterima; status pesanan TIDAK diubah', async () => {
    const { svc, updateStatus, progres } = buat();
    await svc.verifikasi(ADMIN, 'PAY0001', { status_pembayaran: 'ditolak' });
    expect(updateStatus).not.toHaveBeenCalled();
    expect(progres.mock.calls[0][0].status_progress).toBe('Pembayaran Ditolak');
  });
});

/* ------------------------------------------------------------------
 * 7. ProgressService.update()  – update progres oleh admin
 * ------------------------------------------------------------------ */
describe('7. ProgressService.update()', () => {
  const buat = (statusPesanan = 'DIPROSES') => {
    const updateStatus = vi.fn(async () => {});
    const svc = new ProgressService({
      pesananRepository: { findDetailById: async () => ({ id_pesanan: 'PSN0001', id_user: 'USR0003', status_pesanan: statusPesanan }), updateStatus },
      progressRepository: { create: async (p) => ({ ...p, id_progress: 'PRG0099' }) },
    });
    return { svc, updateStatus };
  };
  it('[Positive] progres "Sedang Grooming" tersimpan, status pesanan tetap', async () => {
    const { svc, updateStatus } = buat();
    const r = await svc.update(ADMIN, 'PSN0001', { status_progress: 'Sedang Grooming' });
    expect(r.status_progress).toBe('Sedang Grooming');
    expect(updateStatus).not.toHaveBeenCalled();
  });
  it('[Negative] pesanan belum dibayar (MENUNGGU) -> 409', async () => {
    await ditolak(buat('MENUNGGU').svc.update(ADMIN, 'PSN0001', { status_progress: 'Mandi' }), 409);
  });
  it('[Negative] status progres kosong -> 400', async () => {
    await ditolak(buat().svc.update(ADMIN, 'PSN0001', { status_progress: '   ' }), 400);
  });
  it('[Edge] status tepat 30 karakter diterima, 31 karakter ditolak', async () => {
    const { svc } = buat();
    await expect(svc.update(ADMIN, 'PSN0001', { status_progress: 'x'.repeat(30) })).resolves.toBeDefined();
    await ditolak(svc.update(ADMIN, 'PSN0001', { status_progress: 'x'.repeat(31) }), 400);
  });
  it('[Edge] "  SELESAI " (huruf besar + spasi) -> pesanan ditandai SELESAI', async () => {
    const { svc, updateStatus } = buat();
    await svc.update(ADMIN, 'PSN0001', { status_progress: '  SELESAI ' });
    expect(updateStatus.mock.calls[0].slice(0, 2)).toEqual(['PSN0001', 'SELESAI']);
  });
});

/* ------------------------------------------------------------------
 * 8. LaporanService.tambah()  – laporan penjualan bulanan
 * ------------------------------------------------------------------ */
describe('8. LaporanService.tambah()', () => {
  const buat = (pesanan = []) => {
    const tambahDetail = vi.fn(async () => {});
    const svc = new LaporanService({
      findPesananTerverifikasi: async () => pesanan,
      create: async (l) => ({ ...l, id_laporan: 'LAP0099' }),
      tambahDetail,
    });
    return { svc, tambahDetail };
  };
  it('[Positive] 2 transaksi (Rp50.000 + Rp150.000) -> total Rp200.000, 2 detail', async () => {
    const { svc, tambahDetail } = buat([{ id_pesanan: 'PSN0001', total_harga: '50000' }, { id_pesanan: 'PSN0002', total_harga: 150000 }]);
    const r = await svc.tambah(ADMIN, { bulan: 12, tahun: 2026 });
    expect(r).toMatchObject({ total_pendapatan: 200000, total_pesanan: 2 });
    expect(tambahDetail.mock.calls[0][1]).toEqual(['PSN0001', 'PSN0002']);
  });
  it('[Negative] bulan 13 -> 400', async () => {
    await ditolak(buat().svc.tambah(ADMIN, { bulan: 13, tahun: 2026 }), 400);
  });
  it('[Negative] tahun 1999 -> 400', async () => {
    await ditolak(buat().svc.tambah(ADMIN, { bulan: 1, tahun: 1999 }), 400);
  });
  it('[Edge] periode tanpa transaksi -> total 0', async () => {
    const r = await buat([]).svc.tambah(ADMIN, { bulan: '1', tahun: '2000' });
    expect(r).toMatchObject({ total_pendapatan: 0, total_pesanan: 0 });
  });
});

/* ------------------------------------------------------------------
 * 9. PaketGroomingService.tambah()  – kelola paket oleh admin
 * ------------------------------------------------------------------ */
describe('9. PaketGroomingService.tambah()', () => {
  const buat = () => {
    const create = vi.fn(async (p) => ({ ...p, id_layanan: 'LYN0099' }));
    return { svc: new PaketGroomingService({ create }), create };
  };
  it('[Positive] paket lengkap -> tersimpan dengan id admin', async () => {
    const { svc, create } = buat();
    await svc.tambah(ADMIN, { nama_layanan: 'Premium', jenis_paket: 'Premium', harga_paket: '120000' });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ id_user: 'USR0001', harga_paket: 120000 }));
  });
  it('[Negative] harga negatif -> 400', async () => {
    await ditolak(buat().svc.tambah(ADMIN, { nama_layanan: 'X', jenis_paket: 'Basic', harga_paket: -1 }), 400);
  });
  it('[Negative] nama paket kosong -> 400', async () => {
    await ditolak(buat().svc.tambah(ADMIN, { nama_layanan: '  ', jenis_paket: 'Basic', harga_paket: 1000 }), 400);
  });
  it('[Edge] nama tepat 100 karakter diterima, 101 karakter ditolak', async () => {
    const { svc } = buat();
    await expect(svc.tambah(ADMIN, { nama_layanan: 'n'.repeat(100), jenis_paket: 'Basic', harga_paket: 1000 })).resolves.toBeDefined();
    await ditolak(svc.tambah(ADMIN, { nama_layanan: 'n'.repeat(101), jenis_paket: 'Basic', harga_paket: 1000 }), 400);
  });
});
