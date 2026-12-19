// UNIT TEST TAMBAHAN (Vitest) – dibuat SETELAH analisis code coverage (Modul 7, tugas no. 3).
// Laporan coverage awal (hanya unit-modul7.test.js) menunjukkan bagian kode yang belum pernah dijalankan.
// File ini menambah test untuk bagian-bagian tersebut. Angka sebelum & sesudah: docs/MODUL7-UNIT-TEST.md
import { describe, it, expect, vi } from 'vitest';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

vi.mock('../../src/config/database.js', () => ({
  default: { transaction: async (cb) => cb({ query: async () => ({ rows: [] }) }), query: vi.fn() },
}));

import ErrorMiddleware from '../../src/middlewares/ErrorMiddleware.js';
import AuthMiddleware from '../../src/middlewares/AuthMiddleware.js';
import MidtransClient from '../../src/services/MidtransClient.js';
import TokenService from '../../src/services/TokenService.js';
import AuthService from '../../src/services/AuthService.js';
import PesananService from '../../src/services/PesananService.js';
import PembayaranService from '../../src/services/PembayaranService.js';
import PembayaranQrisService from '../../src/services/PembayaranQrisService.js';
import ProgressService from '../../src/services/ProgressService.js';
import PetService from '../../src/services/PetService.js';
import PaketGroomingService from '../../src/services/PaketGroomingService.js';
import PetHotelService from '../../src/services/PetHotelService.js';
import LaporanService from '../../src/services/LaporanService.js';
import PetHotel from '../../src/models/PetHotel.js';
import Pesanan from '../../src/models/Pesanan.js';
import Profil from '../../src/models/Profil.js';
import PembatasPercobaan from '../../src/utils/PembatasPercobaan.js';
import AppError from '../../src/utils/AppError.js';

const ditolak = (janji, kode) => expect(janji).rejects.toMatchObject({ statusCode: kode });
const errorDari = (fn) => { try { fn(); } catch (e) { return e; } throw new Error('fungsi tidak melempar error'); };
const errDb = (code) => Object.assign(new Error(`error database ${code}`), { code });
const CUSTOMER = { id_user: 'USR0003', role: 'CUSTOMER' };
const CUSTOMER_LAIN = { id_user: 'USR0004', role: 'CUSTOMER' };
const ADMIN = { id_user: 'USR0001', role: 'ADMIN' };
const JAM = 3600 * 1000;
const besok = (jam = 0) => new Date(Date.now() + 24 * JAM + jam * JAM).toISOString();
const HASH = bcrypt.hashSync('Rahasia#123', 4);

/* ==================================================================
 * Celah 1 – ErrorMiddleware (coverage awal 0%): mengubah error menjadi respons HTTP
 * ================================================================== */
describe('ErrorMiddleware.handle()', () => {
  const kirim = (err) => {
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    ErrorMiddleware.handle(err, {}, res, () => {});
    return { kode: res.status.mock.calls[0][0], isi: res.json.mock.calls[0][0] };
  };
  it('[Positive] AppError -> status & pesan dari AppError', () => {
    expect(kirim(new AppError('Pet tidak ditemukan', 404))).toEqual({ kode: 404, isi: { success: false, message: 'Pet tidak ditemukan' } });
  });
  it.each([['23505', 409], ['23503', 409], ['23514', 400], ['22P02', 400], ['22007', 400]])(
    '[Negative] error PostgreSQL %s -> HTTP %i, detail teknis tidak bocor', (code, harap) => {
      const { kode, isi } = kirim(Object.assign(new Error('detail teknis'), { code }));
      expect(kode).toBe(harap);
      expect(isi.message).not.toContain('detail teknis');
    });
  it('[Edge] error tak dikenal -> 500 "Terjadi kesalahan pada server", detail hanya di log', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { kode, isi } = kirim(new Error('koneksi putus'));
    expect(kode).toBe(500);
    expect(isi.message).toBe('Terjadi kesalahan pada server');
    expect(log).toHaveBeenCalledOnce();
  });
  it('[Edge] endpoint tidak ada -> 404', () => {
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    ErrorMiddleware.notFound({}, res);
    expect(res.status).toHaveBeenCalledWith(404);
  });
});

/* ==================================================================
 * Celah 2 – AuthMiddleware (coverage awal 0%): pemeriksaan token & hak akses per peran
 * ================================================================== */
describe('AuthMiddleware.identifikasi() & izinkan()', () => {
  const tokenSvc = new TokenService();
  const buat = ({ dicabut = false, user = { id_user: 'USR0003', role: 'CUSTOMER', password_diubah_at: null } } = {}) =>
    new AuthMiddleware({ tokenService: tokenSvc, tokenRepository: { sudahDicabut: async () => dicabut }, userRepository: { findById: async () => user } });
  const jalankan = async (mw, header) => {
    const req = { header: () => header };
    const next = vi.fn();
    await mw.identifikasi(req, {}, next);
    return { req, next };
  };
  const tokenSah = () => tokenSvc.buat({ id_user: 'USR0003', role: 'CUSTOMER' });

  it('[Positive] token sah -> lanjut ke handler, req.user terisi', async () => {
    const { req, next } = await jalankan(buat(), `Bearer ${tokenSah()}`);
    expect(next).toHaveBeenCalledOnce();
    expect(req.user).toEqual({ id_user: 'USR0003', role: 'CUSTOMER' });
  });
  it('[Negative] tanpa header Authorization -> 401', async () => { await ditolak(jalankan(buat(), undefined), 401); });
  it('[Negative] token palsu (kunci lain) -> 401 "Token tidak valid"', async () => {
    const palsu = jwt.sign({ role: 'ADMIN', jti: 'x' }, 'kunci-orang-lain', { subject: 'USR0001' });
    await expect(jalankan(buat(), `Bearer ${palsu}`)).rejects.toThrow(/Token tidak valid/);
  });
  it('[Edge] token kedaluwarsa -> 401 "Sesi telah berakhir"', async () => {
    const lama = jwt.sign({ role: 'CUSTOMER', jti: 'x', exp: Math.floor(Date.now() / 1000) - 60 }, process.env.JWT_SECRET, { subject: 'USR0003' });
    await expect(jalankan(buat(), `Bearer ${lama}`)).rejects.toThrow(/Sesi telah berakhir/);
  });
  it('[Negative] token sudah logout -> 401', async () => { await ditolak(jalankan(buat({ dicabut: true }), `Bearer ${tokenSah()}`), 401); });
  it('[Negative] akun sudah dihapus -> 401', async () => { await ditolak(jalankan(buat({ user: null }), `Bearer ${tokenSah()}`), 401); });
  it('[Edge] password diganti setelah token terbit -> 401', async () => {
    const user = { id_user: 'USR0003', role: 'CUSTOMER', password_diubah_at: new Date(Date.now() + 5000) };
    await expect(jalankan(buat({ user }), `Bearer ${tokenSah()}`)).rejects.toThrow(/Password akun telah diubah/);
  });
  it('[Positive] izinkan("ADMIN") untuk admin -> lanjut', () => {
    const next = vi.fn();
    buat().izinkan('ADMIN')({ user: ADMIN }, {}, next);
    expect(next).toHaveBeenCalledOnce();
  });
  it('[Negative] izinkan("ADMIN") untuk customer -> 403', () => {
    expect(errorDari(() => buat().izinkan('ADMIN')({ user: CUSTOMER }, {}, () => {})).statusCode).toBe(403);
  });
  it('[Negative] JWT_SECRET kosong -> server menolak berjalan', () => {
    vi.stubEnv('JWT_SECRET', '');
    expect(() => new TokenService()).toThrow(/JWT_SECRET/);
    vi.unstubAllEnvs();
  });
});

/* ==================================================================
 * Celah 3 – AuthService: registrasi, ganti password, edit profil, logout (coverage awal 19%)
 * ================================================================== */
describe('AuthService.registrasi()', () => {
  const buat = (create = async () => ({ id_user: 'USR9', username: 'pelanggan_baru', role: 'CUSTOMER' })) => {
    const userCreate = vi.fn(create);
    return { svc: new AuthService({ userRepository: { create: userCreate }, customerRepository: { create: async () => ({}) }, tokenService: new TokenService() }), userCreate };
  };
  const data = (x) => ({ username: 'pelanggan_baru', password: 'Rahasia#123', nama_customer: 'Uji', no_hp_customer: '081234567890', ...x });
  it('[Positive] data valid -> akun dibuat, password disimpan dalam bentuk hash', async () => {
    const { svc, userCreate } = buat();
    expect((await svc.registrasi(data())).id_user).toBe('USR9');
    const disimpan = userCreate.mock.calls[0][0].password;
    expect(disimpan).not.toBe('Rahasia#123');
    expect(await bcrypt.compare('Rahasia#123', disimpan)).toBe(true);
  });
  it('[Negative] username sudah dipakai (23505) -> 409', async () => {
    await ditolak(buat(async () => { throw errDb('23505'); }).svc.registrasi(data()), 409);
  });
  it('[Edge] error database lain -> diteruskan apa adanya', async () => {
    await expect(buat(async () => { throw errDb('08006'); }).svc.registrasi(data())).rejects.toMatchObject({ code: '08006' });
  });
  it.each([
    ['username bersimbol "budi!"', { username: 'budi!' }],
    ['password 5 karakter', { password: '12345' }],
    ['password 73 karakter (batas bcrypt 72)', { password: 'a'.repeat(73) }],
    ['jenis kelamin "X"', { jenis_kelamin: 'X' }],
    ['no HP 7 digit', { no_hp_customer: '0812345' }],
  ])('[Negative] %s -> 400', async (_, x) => { await ditolak(buat().svc.registrasi(data(x)), 400); });
});

describe('AuthService.gantiPassword()', () => {
  const TOKEN = { jti: 'JTI-1', exp: Math.floor(Date.now() / 1000) + 3600 };
  const buat = ({ akun = { id_user: 'USR0003', username: 'budi', password: HASH }, terkunci = false } = {}) => {
    const pembatas = { periksa: () => { if (terkunci) throw new AppError('terkunci', 429); }, catatGagal: vi.fn(), reset: vi.fn() };
    const updatePassword = vi.fn(async () => {});
    const cabut = vi.fn(async () => {});
    const svc = new AuthService({
      pembatas, tokenService: new TokenService(),
      userRepository: { findByIdDenganPassword: async () => akun, updatePassword },
      tokenRepository: { cabut, bersihkanKedaluwarsa: async () => {} },
    });
    return { svc, pembatas, updatePassword, cabut };
  };
  const BODY = { password_lama: 'Rahasia#123', password_baru: 'Baru#4567' };
  it('[Positive] valid -> password baru di-hash, token sekarang dicabut', async () => {
    const { svc, updatePassword, cabut, pembatas } = buat();
    await svc.gantiPassword(CUSTOMER, TOKEN, BODY);
    expect(await bcrypt.compare('Baru#4567', updatePassword.mock.calls[0][1])).toBe(true);
    expect(cabut.mock.calls[0][0].jti).toBe('JTI-1');
    expect(pembatas.reset).toHaveBeenCalled();
  });
  it('[Negative] password lama salah -> 403 dan dihitung percobaan gagal', async () => {
    const { svc, pembatas, updatePassword } = buat();
    await ditolak(svc.gantiPassword(CUSTOMER, TOKEN, { ...BODY, password_lama: 'Salah#123' }), 403);
    expect(pembatas.catatGagal).toHaveBeenCalledOnce();
    expect(updatePassword).not.toHaveBeenCalled();
  });
  it('[Negative] password baru lemah ("abc") -> 400', async () => { await ditolak(buat().svc.gantiPassword(CUSTOMER, TOKEN, { ...BODY, password_baru: 'abc' }), 400); });
  it('[Negative] password lama kosong -> 400', async () => { await ditolak(buat().svc.gantiPassword(CUSTOMER, TOKEN, { ...BODY, password_lama: '' }), 400); });
  it('[Negative] akun tidak ditemukan -> 401', async () => { await ditolak(buat({ akun: null }).svc.gantiPassword(CUSTOMER, TOKEN, BODY), 401); });
  it('[Edge] terlalu sering salah -> terkunci 429', async () => { await ditolak(buat({ terkunci: true }).svc.gantiPassword(CUSTOMER, TOKEN, BODY), 429); });
  it('[Edge] password baru sama dengan yang lama -> 400', async () => {
    await expect(buat().svc.gantiPassword(CUSTOMER, TOKEN, { ...BODY, password_baru: 'Rahasia#123' })).rejects.toThrow(/tidak boleh sama/);
  });
  it('[Positive] verifikasiPasswordLama benar -> { valid: true }', async () => {
    expect(await buat().svc.verifikasiPasswordLama(CUSTOMER, { password_lama: 'Rahasia#123' })).toEqual({ valid: true });
  });
});

describe('AuthService.perbaruiProfil(), profil(), logout()', () => {
  const buat = (updateUsername = vi.fn(async () => {})) => {
    const repo = {
      findByIdDenganPassword: async () => ({ id_user: 'USR0003', username: 'budi', password: HASH }),
      updateUsername, updateFoto: vi.fn(async () => {}), findProfil: async () => ({ username: 'hasil' }),
    };
    const alamatCustomer = vi.fn(async () => {});
    const alamatAdmin = vi.fn(async () => {});
    const svc = new AuthService({ userRepository: repo, customerRepository: { updateAlamat: alamatCustomer }, adminRepository: { updateAlamat: alamatAdmin }, tokenService: new TokenService() });
    return { svc, repo, alamatCustomer, alamatAdmin };
  };
  it('[Positive] ganti username dengan password benar -> tersimpan', async () => {
    const { svc, repo } = buat();
    await svc.perbaruiProfil(CUSTOMER, { username: 'Budi_Baru', password_saat_ini: 'Rahasia#123' });
    expect(repo.updateUsername.mock.calls[0][1]).toBe('budi_baru');
  });
  it('[Positive] alamat customer & admin disimpan ke tabel masing-masing', async () => {
    const { svc, alamatCustomer, alamatAdmin } = buat();
    await svc.perbaruiProfil(CUSTOMER, { alamat: 'Jl. Melati No. 5, Cimahi' });
    await svc.perbaruiProfil(ADMIN, { alamat: 'Jl. Mawar No. 9, Bandung' });
    expect(alamatCustomer).toHaveBeenCalledOnce();
    expect(alamatAdmin).toHaveBeenCalledOnce();
  });
  it('[Negative] tidak ada field yang diubah -> 400', async () => { await ditolak(buat().svc.perbaruiProfil(CUSTOMER, {}), 400); });
  it('[Negative] ganti username tanpa password -> 400', async () => { await ditolak(buat().svc.perbaruiProfil(CUSTOMER, { username: 'budi_baru' }), 400); });
  it('[Negative] peran PEGAWAI mengubah alamat -> 400', async () => {
    await ditolak(buat().svc.perbaruiProfil({ id_user: 'USR0002', role: 'PEGAWAI' }, { alamat: 'Jl. Baru No. 1, Cimahi' }), 400);
  });
  it('[Negative] username sudah dipakai saat disimpan (23505) -> 409', async () => {
    await ditolak(buat(async () => { throw errDb('23505'); }).svc.perbaruiProfil(CUSTOMER, { username: 'sari', password_saat_ini: 'Rahasia#123' }), 409);
  });
  it('[Edge] error database lain -> diteruskan', async () => {
    await expect(buat(async () => { throw errDb('08006'); }).svc.perbaruiProfil(CUSTOMER, { username: 'sari', password_saat_ini: 'Rahasia#123' })).rejects.toMatchObject({ code: '08006' });
  });
  it('[Edge] foto profil null = hapus foto', async () => {
    const { svc, repo } = buat();
    await svc.perbaruiProfil(CUSTOMER, { foto_profil: null });
    expect(repo.updateFoto.mock.calls[0][1]).toBeNull();
  });
  it('[Positive] profil() & logout() -> data profil, token dicabut sampai waktu kedaluwarsanya', async () => {
    const cabut = vi.fn(async () => {});
    const svc = new AuthService({ userRepository: { findProfil: async () => ({ username: 'budi' }) }, tokenRepository: { cabut, bersihkanKedaluwarsa: async () => {} }, tokenService: new TokenService() });
    expect((await svc.profil(CUSTOMER)).username).toBe('budi');
    await svc.logout(CUSTOMER, { jti: 'JTI-1', exp: 1_800_000_000 });
    expect(cabut).toHaveBeenCalledWith({ jti: 'JTI-1', id_user: 'USR0003', expired_at: new Date(1_800_000_000 * 1000) });
  });
});

/* ==================================================================
 * Celah 4 – PesananService: pesan hotel & batal (coverage awal 44%)
 * ================================================================== */
describe('PesananService.pesanHotel() & batal()', () => {
  const buat = ({ pet = { id_pet: 'PET1', id_user: 'USR0003' }, detail = null, qris = true } = {}) => {
    const hotelCreate = vi.fn(async () => {});
    const updateStatus = vi.fn(async () => {});
    const hentikanAktif = vi.fn(async () => {});
    const svc = new PesananService({
      pesananRepository: { create: async (p) => ({ ...p, id_pesanan: 'PSN2' }), findDetailById: async (id) => detail ?? { id_pesanan: id }, updateStatus },
      petRepository: { findById: async () => pet },
      hotelRepository: { create: hotelCreate },
      progressRepository: { create: async () => {} },
      qrisService: qris ? { hentikanAktif } : null,
    });
    return { svc, hotelCreate, updateStatus, hentikanAktif };
  };
  const PSN = (x = {}) => ({ id_pesanan: 'PSN1', id_user: 'USR0003', jenis_pesanan: 'GROOMING', harga_paket: '50000', status_pesanan: 'MENUNGGU', ...x });
  it('[Positive] pesan hotel -> tarif per hari diambil dari server, bukan dari input', async () => {
    const { svc, hotelCreate } = buat();
    await svc.pesanHotel(CUSTOMER, { id_pet: 'PET1', jam_checkin: besok(), jam_checkout: besok(26), tarif_per_hari: 1 });
    expect(hotelCreate.mock.calls[0][0].tarif_per_hari).toBe(75000);
  });
  it('[Negative] pesan hotel tanpa hewan -> 400', async () => { await ditolak(buat().svc.pesanHotel(CUSTOMER, { jam_checkin: besok(), jam_checkout: besok(26) }), 400); });
  it('[Negative] pesan hotel hewan tidak ada -> 404', async () => { await ditolak(buat({ pet: null }).svc.pesanHotel(CUSTOMER, { id_pet: 'X', jam_checkin: besok(), jam_checkout: besok(26) }), 404); });
  it('[Edge] check-out sama dengan check-in -> 400', async () => { const t = besok(); await ditolak(buat().svc.pesanHotel(CUSTOMER, { id_pet: 'PET1', jam_checkin: t, jam_checkout: t }), 400); });
  it('[Positive] batal pesanan MENUNGGU -> QRIS aktif dihentikan, status DIBATALKAN', async () => {
    const { svc, updateStatus, hentikanAktif } = buat({ detail: PSN() });
    await svc.batal(CUSTOMER, 'PSN1');
    expect(hentikanAktif).toHaveBeenCalledWith('PSN1');
    expect(updateStatus.mock.calls[0].slice(0, 2)).toEqual(['PSN1', 'DIBATALKAN']);
  });
  it('[Negative] batal pesanan yang sudah DIPROSES -> 409', async () => { await ditolak(buat({ detail: PSN({ status_pesanan: 'DIPROSES' }) }).svc.batal(CUSTOMER, 'PSN1'), 409); });
  it('[Negative] batal pesanan orang lain -> 403', async () => { await ditolak(buat({ detail: PSN({ id_user: 'USR0004' }) }).svc.batal(CUSTOMER, 'PSN1'), 403); });
  it('[Negative] lihat pesanan yang tidak ada -> 404', async () => {
    const svc = new PesananService({ pesananRepository: { findDetailById: async () => null } });
    await ditolak(svc.lihatById(CUSTOMER, 'PSN0'), 404);
  });
  it('[Edge] batal tanpa layanan QRIS -> tetap DIBATALKAN', async () => {
    const { svc, updateStatus } = buat({ detail: PSN(), qris: false });
    await svc.batal(CUSTOMER, 'PSN1');
    expect(updateStatus).toHaveBeenCalledOnce();
  });
});

/* ==================================================================
 * Celah 5 – PetHotelService (coverage awal 0%)
 * ================================================================== */
describe('PetHotelService', () => {
  const HOTEL = () => ({ id_hotel: 'HTL1', id_pesanan: 'PSN2', id_user: 'USR0003', jam_checkin: new Date(besok()), jam_checkout: new Date(besok(24)), tarif_per_hari: '75000' });
  const buat = ({ hotel = HOTEL(), pembayaran = null, hapusError = null } = {}) => {
    const update = vi.fn(async () => ({}));
    const hapus = vi.fn(async () => { if (hapusError) throw hapusError; });
    const hentikanAktif = vi.fn(async () => {});
    const svc = new PetHotelService({
      hotelRepository: { findDetailById: async () => hotel, update, findAllDetail: vi.fn(async () => []) },
      pesananRepository: { delete: hapus },
      pembayaranRepository: { findByPesanan: async () => pembayaran },
      qrisService: { hentikanAktif },
    });
    return { svc, update, hapus, hentikanAktif };
  };
  it('[Positive] admin ubah jadwal (belum bayar) -> QRIS nominal lama dihentikan, jadwal diperbarui', async () => {
    const { svc, update, hentikanAktif } = buat();
    await svc.edit('HTL1', { jam_checkout: besok(48) });
    expect(hentikanAktif).toHaveBeenCalledWith('PSN2');
    expect(update).toHaveBeenCalledOnce();
  });
  it('[Negative] ubah jadwal pesanan yang sudah dibayar -> 409', async () => { await ditolak(buat({ pembayaran: { id_pembayaran: 'PAY1' } }).svc.edit('HTL1', { jam_checkout: besok(48) }), 409); });
  it('[Negative] ubah data yang tidak ada -> 404', async () => { await ditolak(buat({ hotel: null }).svc.edit('HTL0', {}), 404); });
  it('[Edge] check-out baru sebelum check-in -> 400', async () => { await ditolak(buat().svc.edit('HTL1', { jam_checkout: besok(-30) }), 400); });
  it('[Positive] hapus pesanan hotel -> QRIS dihentikan dulu, lalu pesanan dihapus', async () => {
    const { svc, hapus, hentikanAktif } = buat();
    await svc.hapus('HTL1');
    expect(hentikanAktif.mock.invocationCallOrder[0]).toBeLessThan(hapus.mock.invocationCallOrder[0]);
  });
  it('[Negative] hapus pesanan yang sudah dibayar (FK 23503) -> 409', async () => { await ditolak(buat({ hapusError: errDb('23503') }).svc.hapus('HTL1'), 409); });
  it('[Negative] hapus data yang tidak ada -> 404', async () => { await ditolak(buat({ hotel: null }).svc.hapus('HTL0'), 404); });
  it('[Edge] error database lain saat hapus -> diteruskan', async () => {
    await expect(buat({ hapusError: errDb('57014') }).svc.hapus('HTL1')).rejects.toMatchObject({ code: '57014' });
  });
  it('[Positive] lihatById milik sendiri; [Negative] milik orang lain -> 403; [Edge] admin boleh semua', async () => {
    const { svc } = buat();
    expect((await svc.lihatById(CUSTOMER, 'HTL1')).id_hotel).toBe('HTL1');
    await ditolak(svc.lihatById(CUSTOMER_LAIN, 'HTL1'), 403);
    expect(await svc.lihatById(ADMIN, 'HTL1')).toBeTruthy();
    await ditolak(buat({ hotel: null }).svc.lihatById(ADMIN, 'HTL0'), 404);
  });
});

/* ==================================================================
 * Celah 6 – Fungsi lihat() di semua service (belum pernah dipanggil)
 * ================================================================== */
describe('Fungsi lihat(): customer hanya datanya sendiri, admin semua data', () => {
  it.each([
    ['PesananService', (r) => new PesananService({ pesananRepository: r })],
    ['PembayaranService', (r) => new PembayaranService({ pembayaranRepository: r })],
    ['ProgressService', (r) => new ProgressService({ progressRepository: r })],
    ['PetHotelService', (r) => new PetHotelService({ hotelRepository: r })],
  ])('[Positive] %s.lihat(): customer -> filter id sendiri, admin -> tanpa filter', async (_, buat) => {
    const findAllDetail = vi.fn(async () => []);
    const svc = buat({ findAllDetail });
    await svc.lihat(CUSTOMER);
    await svc.lihat(ADMIN);
    expect(findAllDetail.mock.calls.map((c) => c[0])).toEqual(['USR0003', null]);
  });
  it('[Positive] PetService.lihatMilikSaya(), PaketGroomingService.lihat() & lihatById()', async () => {
    const findByCustomer = vi.fn(async () => [{ id_pet: 'PET1' }]);
    expect(await new PetService({ findByCustomer }).lihatMilikSaya(CUSTOMER)).toHaveLength(1);
    expect(findByCustomer).toHaveBeenCalledWith('USR0003');
    const paket = new PaketGroomingService({ findAll: async () => [1, 2], findById: async (id) => (id === 'LYN1' ? { id_layanan: 'LYN1' } : null) });
    expect(await paket.lihat()).toHaveLength(2);
    await ditolak(paket.lihatById('LYN0'), 404);
  });
  it('[Positive] LaporanService.lihat() & lihatById(); [Negative] laporan tidak ada -> 404', async () => {
    const findAllFilter = vi.fn(async () => []);
    const svc = new LaporanService({ findAllFilter, findById: async (id) => (id === 'LAP1' ? { id_laporan: 'LAP1' } : null), findDetail: async () => [{ id_pesanan: 'PSN1' }] });
    await svc.lihat({ bulan: '12', tahun: '2026' });
    expect(findAllFilter).toHaveBeenCalledWith({ bulan: '12', tahun: '2026' });
    expect((await svc.lihatById('LAP1')).detail).toHaveLength(1);
    await ditolak(svc.lihatById('LAP0'), 404);
  });
  it('[Negative] ProgressService.lihatByPesanan(): customer melihat pesanan orang lain -> 403', async () => {
    const svc = new ProgressService({ pesananRepository: { findDetailById: async () => ({ id_pesanan: 'PSN1', id_user: 'USR0004' }) }, progressRepository: { findByPesanan: async () => [] } });
    await ditolak(svc.lihatByPesanan(CUSTOMER, 'PSN1'), 403);
    expect((await svc.lihatByPesanan(ADMIN, 'PSN1')).progress_terkini).toBeNull();
  });
});

/* ==================================================================
 * Celah 7 – MidtransClient (coverage awal 0%): fetch di-MOCK, tidak ada request ke internet
 * ================================================================== */
describe('MidtransClient', () => {
  const klien = () => new MidtransClient({ serverKey: 'SB-Mid-server-TES', baseUrl: 'http://midtrans.palsu/' });
  const balas = (json, http = 200) => vi.spyOn(globalThis, 'fetch').mockResolvedValue({ status: http, json: async () => json });

  it('[Positive] buatQris sukses -> qr_string, request memakai Basic Auth server key', async () => {
    const f = balas({ status_code: '201', qr_string: '000201...' });
    expect((await klien().buatQris({ orderId: 'QR-1', total: 50000, namaItem: 'Grooming', idItem: 'PSN0001', pelanggan: {} })).qr_string).toBe('000201...');
    const [url, opsi] = f.mock.calls[0];
    expect(url).toBe('http://midtrans.palsu/v2/charge');
    expect(opsi.headers.Authorization).toBe(`Basic ${Buffer.from('SB-Mid-server-TES:').toString('base64')}`);
    expect(JSON.parse(opsi.body).transaction_details.gross_amount).toBe(50000);
  });
  it('[Negative] Midtrans menolak -> 502 dengan pesan dari Midtrans', async () => {
    balas({ status_code: '400', status_message: 'Merchant tidak aktif' });
    await expect(klien().buatQris({ orderId: 'QR-1', total: 1, namaItem: 'x', idItem: 'x' })).rejects.toMatchObject({ statusCode: 502, message: expect.stringMatching(/Merchant tidak aktif/) });
  });
  it('[Negative] jaringan putus -> 502', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'));
    await ditolak(klien().cekStatus('QR-1'), 502);
  });
  it('[Negative] server key kosong -> 503 tanpa memanggil Midtrans', async () => {
    const f = balas({});
    await ditolak(new MidtransClient({ serverKey: '' }).cekStatus('QR-1'), 503);
    expect(f).not.toHaveBeenCalled();
  });
  it('[Positive] cekStatus -> data status; [Edge] 404 -> null; [Edge] tanpa transaction_status -> 502', async () => {
    balas({ status_code: '200', transaction_status: 'settlement' });
    expect((await klien().cekStatus('QR-1')).transaction_status).toBe('settlement');
    balas({ status_code: '404' }, 404);
    expect(await klien().cekStatus('QR-1')).toBeNull();
    balas({ status_code: '500', status_message: 'Internal error' }, 500);
    await ditolak(klien().cekStatus('QR-1'), 502);
  });
  it('[Edge] hentikan -> order_id di-encode di URL', async () => {
    const f = balas({ status_code: '407' });
    await klien().hentikan('QR 1/2');
    expect(f.mock.calls[0][0]).toBe('http://midtrans.palsu/v2/QR%201%2F2/expire');
  });
  it('[Edge] URL default sandbox vs production', () => {
    expect(new MidtransClient({ serverKey: 'x', isProduction: false, baseUrl: '' }).baseUrl).toBe('https://api.sandbox.midtrans.com');
    const prod = new MidtransClient({ serverKey: 'x', isProduction: true, baseUrl: '' });
    expect([prod.baseUrl, prod.mode]).toEqual(['https://api.midtrans.com', 'production']);
  });
  it.each([
    [{ transaction_status: 'settlement' }, 'LUNAS'],
    [{ transaction_status: 'capture', fraud_status: 'accept' }, 'LUNAS'],
    [{ transaction_status: 'capture', fraud_status: 'challenge' }, 'PENDING'],
    [{ transaction_status: 'pending' }, 'PENDING'],
    [{ transaction_status: 'expire' }, 'KEDALUWARSA'],
    [{ transaction_status: 'deny' }, 'GAGAL'],
  ])('statusInternal(%o) -> %s', (trx, harap) => { expect(MidtransClient.statusInternal(trx)).toBe(harap); });
  it('[Positive] signature asli valid; [Negative] signature palsu/pendek ditolak', () => {
    const k = new MidtransClient({ serverKey: 'K' });
    const body = { order_id: 'A', status_code: '200', gross_amount: '1.00' };
    const asli = crypto.createHash('sha512').update('A2001.00K').digest('hex');
    expect(k.signatureValid({ ...body, signature_key: asli })).toBe(true);
    expect(k.signatureValid({ ...body, signature_key: 'abc' })).toBe(false);
    expect(k.signatureValid({ ...body, signature_key: asli.replace(/.$/, asli.endsWith('0') ? '1' : '0') })).toBe(false);
  });
  it('[Edge] waktuWib: teks WIB -> Date, teks tidak valid -> null', () => {
    expect(MidtransClient.waktuWib('2026-12-14 23:30:00').toISOString()).toBe('2026-12-14T16:30:00.000Z');
    expect(MidtransClient.waktuWib('bukan tanggal')).toBeNull();
    expect(MidtransClient.waktuWib(null)).toBeNull();
  });
});

/* ==================================================================
 * Celah 8 – PembayaranQrisService (coverage awal 0%): Midtrans & repository diganti tiruan
 * ================================================================== */
describe('PembayaranQrisService', () => {
  const USER = { id_user: 'USR0003', username: 'budi' };
  const PESANAN = { id_pesanan: 'PSN1', id_user: 'USR0003', status_pesanan: 'MENUNGGU', jenis_pesanan: 'GROOMING', harga_paket: '50000', nama_layanan: 'Basic' };
  const TRX = (x = {}) => ({ order_id: 'PSN1-1', id_pesanan: 'PSN1', id_user: 'USR0003', total_harga: 50000, status: 'PENDING', dibuat: new Date(), kedaluwarsa: new Date(Date.now() + 10 * 60_000), qr_string: 'QR', ...x });
  const ST = (s, gross = '50000.00') => ({ transaction_status: s, gross_amount: gross, transaction_id: 'T', fraud_status: 'accept' });
  const rakit = ({ pesanan = PESANAN, pembayaran = null, trx = null, pending = [], status = null, aktif = true, pendingError = null } = {}) => {
    const midtrans = Object.assign(new MidtransClient({ serverKey: aktif ? 'SB-KEY' : '' }), {
      buatQris: vi.fn(async () => ({ qr_string: 'QR', transaction_status: 'pending', expiry_time: '2099-01-01 00:00:00' })),
      cekStatus: vi.fn(async () => status),
      hentikan: vi.fn(async () => ({ status_code: '407', transaction_status: 'expire' })),
    });
    const repo = {
      findTerbaruByPesanan: async () => trx,
      findPendingByPesanan: async () => { if (pendingError) throw pendingError; return pending; },
      findById: async () => trx, findByIdForUpdate: async () => trx,
      create: vi.fn(async (t) => t),
      updateStatus: vi.fn(async (id, u) => ({ ...trx, ...u, order_id: id })),
    };
    const lunas = vi.fn(async () => {});
    const pesananStatus = vi.fn(async () => {});
    const svc = new PembayaranQrisService({
      midtrans, transaksiRepository: repo,
      pembayaranRepository: { findByPesanan: async () => pembayaran, catatLunasOtomatis: lunas },
      pesananRepository: { findDetailById: async () => pesanan, updateStatus: pesananStatus },
      progressRepository: { create: async () => {} },
    });
    return { svc, midtrans, repo, lunas, pesananStatus };
  };

  it('[Positive] buat QR baru -> nominal dihitung server, gambar QR dalam bentuk PNG', async () => {
    const { svc, midtrans, repo } = rakit();
    const r = await svc.buat(USER, 'PSN1');
    expect(midtrans.buatQris.mock.calls[0][0].total).toBe(50000);
    expect(repo.create).toHaveBeenCalledOnce();
    expect(r.qr_gambar).toMatch(/^data:image\/png;base64,/);
  });
  it('[Negative] pesanan sudah DIPROSES -> 409', async () => { await ditolak(rakit({ pesanan: { ...PESANAN, status_pesanan: 'DIPROSES' } }).svc.buat(USER, 'PSN1'), 409); });
  it('[Negative] sudah ada pembayaran manual MENUNGGU -> 409', async () => { await ditolak(rakit({ pembayaran: { status_pembayaran: 'MENUNGGU' } }).svc.buat(USER, 'PSN1'), 409); });
  it('[Edge] paket Rp0 -> 409, Midtrans tidak dipanggil', async () => {
    const { svc, midtrans } = rakit({ pesanan: { ...PESANAN, harga_paket: '0' } });
    await ditolak(svc.buat(USER, 'PSN1'), 409);
    expect(midtrans.buatQris).not.toHaveBeenCalled();
  });
  it('[Edge] QR aktif masih lama berlaku -> dipakai ulang, tidak membuat QR baru', async () => {
    const { svc, midtrans } = rakit({ trx: TRX(), status: ST('pending') });
    expect((await svc.buat(USER, 'PSN1')).order_id).toBe('PSN1-1');
    expect(midtrans.buatQris).not.toHaveBeenCalled();
  });
  it('[Positive] status berubah jadi LUNAS -> pembayaran dicatat, pesanan DIPROSES', async () => {
    const { svc, lunas, pesananStatus } = rakit({ trx: TRX(), status: ST('settlement') });
    expect((await svc.status(USER, 'PSN1')).status).toBe('LUNAS');
    expect(lunas).toHaveBeenCalledOnce();
    expect(pesananStatus.mock.calls[0][1]).toBe('DIPROSES');
  });
  it('[Negative] dibayar dengan nominal berbeda -> BERMASALAH, tidak dianggap lunas', async () => {
    const { svc, lunas } = rakit({ trx: TRX(), status: ST('settlement', '45000.00') });
    expect((await svc.status(USER, 'PSN1')).status).toBe('BERMASALAH');
    expect(lunas).not.toHaveBeenCalled();
  });
  it('[Edge] belum pernah membuat QR -> status null', async () => { expect(await rakit().svc.status(USER, 'PSN1')).toBeNull(); });
  it('[Positive] hentikanAktif: QR PENDING dihentikan di Midtrans dan ditandai GAGAL', async () => {
    const { svc, midtrans, repo } = rakit({ trx: TRX(), pending: [TRX()], status: ST('pending') });
    await svc.hentikanAktif('PSN1');
    expect(midtrans.hentikan).toHaveBeenCalledWith('PSN1-1');
    expect(repo.updateStatus.mock.calls[0][1].status).toBe('GAGAL');
  });
  it('[Edge] hentikanAktif: Midtrans tidak aktif / tabel belum ada (42P01) -> diabaikan', async () => {
    await expect(rakit({ aktif: false, pending: [TRX()] }).svc.hentikanAktif('PSN1')).resolves.toBeUndefined();
    await expect(rakit({ pendingError: errDb('42P01') }).svc.hentikanAktif('PSN1')).resolves.toBeUndefined();
  });
  it('[Negative] hentikanAktif: QR ternyata sudah LUNAS -> 409', async () => {
    await ditolak(rakit({ trx: TRX(), pending: [TRX()], status: ST('settlement') }).svc.hentikanAktif('PSN1'), 409);
  });
  it('[Negative] webhook dengan signature palsu -> 403; [Edge] order_id tidak dikenal -> diabaikan', async () => {
    const { svc } = rakit();
    await ditolak(svc.notifikasi({ order_id: 'PSN1-1', status_code: '200', gross_amount: '50000.00', signature_key: 'palsu' }), 403);
    const sig = crypto.createHash('sha512').update('X-1200' + '50000.00' + 'SB-KEY').digest('hex');
    expect(await svc.notifikasi({ order_id: 'X-1', status_code: '200', gross_amount: '50000.00', signature_key: sig })).toMatchObject({ diproses: false });
  });
  it('[Positive] webhook asli -> status diambil ulang dari Midtrans, pesanan LUNAS', async () => {
    const { svc } = rakit({ trx: TRX(), status: ST('settlement') });
    const sig = crypto.createHash('sha512').update('PSN1-1200' + '50000.00' + 'SB-KEY').digest('hex');
    expect(await svc.notifikasi({ order_id: 'PSN1-1', status_code: '200', gross_amount: '50000.00', signature_key: sig })).toMatchObject({ diproses: true, status: 'LUNAS' });
  });
  it('[Positive] info() -> mode sandbox & masa berlaku QR', () => {
    expect(rakit().svc.info()).toMatchObject({ aktif: true, mode: 'sandbox', kedaluwarsa_menit: 15 });
  });
});

/* ==================================================================
 * Celah 9 – Validasi model & pembatas percobaan
 * ================================================================== */
describe('Validasi model & PembatasPercobaan', () => {
  it('[Negative] PetHotel: tanggal bukan tanggal / tarif negatif -> 400', () => {
    expect(errorDari(() => new PetHotel({ jam_checkin: 'besok', jam_checkout: 'lusa', tarif_per_hari: 75000 }).validasi()).statusCode).toBe(400);
    expect(errorDari(() => new PetHotel({ jam_checkin: '2026-12-20T09:00', jam_checkout: '2026-12-21T09:00', tarif_per_hari: -1 }).validasi()).statusCode).toBe(400);
  });
  it('[Negative] Pesanan: jenis "SPA" -> 400', () => {
    expect(errorDari(() => new Pesanan({ id_user: 'USR1', id_pet: 'PET1', jenis_pesanan: 'SPA' }).validasi()).statusCode).toBe(400);
  });
  it.each(['_budi', 'bu..di', '12345', 'bud'])('[Negative] Profil.validasiUsername("%s") -> 400', (u) => {
    expect(errorDari(() => Profil.validasiUsername(u)).statusCode).toBe(400);
  });
  it('[Edge] Profil.validasiAlamat: kosong -> null, 9 karakter ditolak, 256 karakter ditolak', () => {
    expect(Profil.validasiAlamat('   ')).toBeNull();
    expect(errorDari(() => Profil.validasiAlamat('Jl. Pendk')).statusCode).toBe(400);
    expect(errorDari(() => Profil.validasiAlamat('a'.repeat(256))).statusCode).toBe(400);
  });
  it('[Positive] Profil.validasiFoto: JPEG, PNG, WEBP asli diterima; [Negative] isi palsu ditolak', () => {
    const url = (jenis, bytes) => `data:image/${jenis};base64,${Buffer.from(bytes).toString('base64')}`;
    const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0];
    const webp = [...Buffer.from('RIFF'), 0, 0, 0, 0, ...Buffer.from('WEBPVP8 ')];
    for (const u of [url('jpeg', [0xff, 0xd8, 0xff, 0xe0, 0]), url('png', png), url('webp', webp)]) expect(Profil.validasiFoto(u)).toBe(u);
    expect(errorDari(() => Profil.validasiFoto(url('png', [1, 2, 3, 4, 5, 6, 7, 8, 9]))).statusCode).toBe(400);
    expect(errorDari(() => Profil.validasiFoto(123)).statusCode).toBe(400);
  });
  it('[Edge] PembatasPercobaan: salah 3x terkunci, setelah masa kunci habis lolos lagi', () => {
    let kini = 0;
    const p = new PembatasPercobaan({ maksGagal: 3, jendelaMs: 60_000, kunciMs: 120_000, sekarang: () => kini });
    for (let i = 0; i < 3; i++) p.catatGagal('USR1');
    expect(errorDari(() => p.periksa('USR1')).statusCode).toBe(429);
    kini = 120_001;
    expect(() => p.periksa('USR1')).not.toThrow();
  });
  it('[Edge] PembatasPercobaan: lebih dari 1000 akun tercatat -> catatan kedaluwarsa dibersihkan', () => {
    let kini = 0;
    const p = new PembatasPercobaan({ maksGagal: 1, jendelaMs: 10, kunciMs: 10, sekarang: () => kini });
    p.catatGagal('lama');
    kini = 1000;
    for (let i = 0; i < 1001; i++) p.catatGagal(`akun-${i}`);
    expect(() => p.periksa('lama')).not.toThrow();
  });
});

/* ==================================================================
 * Celah 10 – Ditemukan pada laporan coverage putaran kedua:
 * edit/hapus paket, laporan duplikat, dan cabang awal bayar() belum teruji
 * ================================================================== */
describe('PaketGroomingService.edit() & hapus()', () => {
  const PAKET = { id_layanan: 'LYN1', id_user: 'USR0001', nama_layanan: 'Basic', detail_layanan: 'Mandi', jenis_paket: 'Basic', harga_paket: '50000' };
  const buat = ({ paket = PAKET, hapusError = null } = {}) => new PaketGroomingService({
    findById: async () => paket,
    update: async (id, p) => p,
    delete: async () => { if (hapusError) throw hapusError; },
  });
  it('[Positive] ubah harga saja -> harga baru, field lain tetap', async () => {
    expect(await buat().edit('LYN1', { harga_paket: '60000' })).toMatchObject({ harga_paket: 60000, nama_layanan: 'Basic' });
  });
  it('[Negative] ubah paket yang tidak ada -> 404', async () => { await ditolak(buat({ paket: null }).edit('LYN0', { harga_paket: 1 }), 404); });
  it('[Edge] ubah harga jadi negatif -> 400', async () => { await ditolak(buat().edit('LYN1', { harga_paket: -1 }), 400); });
  it('[Positive] hapus paket yang belum dipesan -> berhasil', async () => { await expect(buat().hapus('LYN1')).resolves.toBeUndefined(); });
  it('[Negative] hapus paket yang sudah dipesan (FK 23503) -> 409', async () => { await ditolak(buat({ hapusError: errDb('23503') }).hapus('LYN1'), 409); });
  it('[Edge] error database lain saat hapus -> diteruskan', async () => {
    await expect(buat({ hapusError: errDb('08006') }).hapus('LYN1')).rejects.toMatchObject({ code: '08006' });
  });
});

describe('LaporanService.tambah() – gagal simpan', () => {
  const buat = (err) => new LaporanService({ findPesananTerverifikasi: async () => [], create: async () => { throw err; }, tambahDetail: async () => {} });
  it('[Negative] laporan periode itu sudah ada (23505) -> 409', async () => { await ditolak(buat(errDb('23505')).tambah(ADMIN, { bulan: 12, tahun: 2026 }), 409); });
  it('[Edge] error database lain -> diteruskan', async () => {
    await expect(buat(errDb('08006')).tambah(ADMIN, { bulan: 12, tahun: 2026 })).rejects.toMatchObject({ code: '08006' });
  });
});

describe('PembayaranService.bayar() – cabang awal', () => {
  const buat = (pesanan) => new PembayaranService({
    pembayaranRepository: { findByPesanan: async () => null, create: async (p) => p },
    pesananRepository: { findDetailById: async () => pesanan },
    progressRepository: { create: async () => {} },
  });
  const BODY = { id_pesanan: 'PSN1', metode_pembayaran: 'Transfer Bank', bukti_pembayaran: 'data:image/jpeg;base64,/9j/AA' };
  const PSN = (x) => ({ id_pesanan: 'PSN1', id_user: 'USR0003', jenis_pesanan: 'GROOMING', harga_paket: '50000', status_pesanan: 'MENUNGGU', ...x });
  it('[Negative] pesanan tidak ada -> 404', async () => { await ditolak(buat(null).bayar(CUSTOMER, BODY), 404); });
  it('[Negative] pesanan milik orang lain -> 403', async () => { await ditolak(buat(PSN({ id_user: 'USR0004' })).bayar(CUSTOMER, BODY), 403); });
  it('[Negative] pesanan sudah dibatalkan -> 409', async () => { await ditolak(buat(PSN({ status_pesanan: 'DIBATALKAN' })).bayar(CUSTOMER, BODY), 409); });
  it('[Edge] tanpa layanan QRIS -> pembayaran tetap tersimpan', async () => {
    expect((await buat(PSN()).bayar(CUSTOMER, BODY)).total_harga).toBe(50000);
  });
});

/* ==================================================================
 * Putaran ketiga – menutup SEMUA baris & cabang yang masih tersisa (target coverage 100%)
 * ================================================================== */
import Customer from '../../src/models/Customer.js';
import PaketGrooming from '../../src/models/PaketGrooming.js';
import Pembayaran from '../../src/models/Pembayaran.js';
import Pet from '../../src/models/Pet.js';
import ProgressLayanan from '../../src/models/ProgressLayanan.js';
import User from '../../src/models/User.js';

describe('Model: cabang validasi yang belum tersentuh', () => {
  const kode = (fn) => errorDari(fn).statusCode;
  const akun = { username: 'pelanggan', password: 'Rahasia#123' };
  it('[Negative] Customer: nama kosong / bukan teks, nama 101 karakter, no HP kosong -> 400', () => {
    expect(kode(() => new Customer({ ...akun, no_hp_customer: '081234567890' }).validasiRegistrasi())).toBe(400);
    expect(kode(() => new Customer({ ...akun, nama_customer: 'n'.repeat(101), no_hp_customer: '081234567890' }).validasiRegistrasi())).toBe(400);
    expect(kode(() => new Customer({ ...akun, nama_customer: 'Budi' }).validasiRegistrasi())).toBe(400);
  });
  it('[Negative] PaketGrooming: jenis paket kosong / bukan teks -> 400', () => {
    expect(kode(() => new PaketGrooming({ nama_layanan: 'Basic', harga_paket: 1 }).validasi())).toBe(400);
    expect(kode(() => new PaketGrooming({ jenis_paket: 'Basic', harga_paket: 1 }).validasi())).toBe(400);
  });
  it('[Negative] Pembayaran: id_pesanan kosong, metode bukan teks, metode 31 karakter -> 400', () => {
    expect(kode(() => new Pembayaran({ metode_pembayaran: 'Transfer' }).validasi())).toBe(400);
    expect(kode(() => new Pembayaran({ id_pesanan: 'PSN1' }).validasi())).toBe(400);
    expect(kode(() => new Pembayaran({ id_pesanan: 'PSN1', metode_pembayaran: 'm'.repeat(31) }).validasi())).toBe(400);
  });
  it('[Negative] Pesanan grooming tanpa paket -> 400; [Positive] total pesanan hotel dihitung dari durasi', () => {
    expect(kode(() => new Pesanan({ id_pet: 'PET1', jenis_pesanan: 'GROOMING' }).validasi())).toBe(400);
    expect(() => new Pesanan({ id_pet: 'PET1', jenis_pesanan: 'HOTEL' }).validasi()).not.toThrow();
    expect(Pesanan.hitungTotal({ jenis_pesanan: 'HOTEL', jam_checkin: '2026-12-20T09:00', jam_checkout: '2026-12-22T09:00', tarif_per_hari: '75000' })).toBe(150000);
  });
  it.each([
    ['nama kosong', { jenis_pet: 'Kucing' }],
    ['nama 101 karakter', { nama_pet: 'n'.repeat(101), jenis_pet: 'Kucing' }],
    ['jenis kosong', { nama_pet: 'Mochi' }],
    ['jenis 51 karakter', { nama_pet: 'Mochi', jenis_pet: 'j'.repeat(51) }],
    ['ras bukan teks', { nama_pet: 'Mochi', jenis_pet: 'Kucing', ras_pet: 123 }],
    ['ras 101 karakter', { nama_pet: 'Mochi', jenis_pet: 'Kucing', ras_pet: 'r'.repeat(101) }],
    ['alergi bukan teks', { nama_pet: 'Mochi', jenis_pet: 'Kucing', alergi: 5 }],
  ])('[Negative] Pet: %s -> 400', (_, data) => { expect(kode(() => new Pet(data).validasi())).toBe(400); });
  it('[Positive] Pet: ras & alergi berupa teks diterima (ras dari kolom database ras_hewan)', () => {
    expect(() => new Pet({ nama_pet: 'Mochi', jenis_pet: 'Kucing', ras_hewan: 'Persia', alergi: 'Udang' }).validasi()).not.toThrow();
  });
  it('[Edge] PetHotel tanpa tanggal -> 400; ProgressLayanan & User dengan nilai bukan teks -> 400', () => {
    expect(kode(() => new PetHotel({ tarif_per_hari: 75000 }).validasi())).toBe(400);
    expect(kode(() => new ProgressLayanan({ status_progress: undefined }).validasi())).toBe(400);
    expect(kode(() => new User({ username: 12345, password: 'Rahasia#123' }).validasiAkun())).toBe(400);
  });
  it('[Negative] Profil.validasiUsername & validasiAlamat: nilai bukan teks -> 400; [Edge] alamat null -> null', () => {
    expect(kode(() => Profil.validasiUsername(12345))).toBe(400);
    expect(Profil.validasiAlamat(null)).toBeNull();
    expect(kode(() => Profil.validasiAlamat(12345))).toBe(400);
  });
  it.each([
    ['kosong', ''],
    ['mengandung spasi', 'Rahasia #123'],
    ['lebih dari 72 byte', `Aa1#${'x'.repeat(70)}`],
    ['tanpa huruf kecil', 'RAHASIA#123'],
    ['karakter sama berulang 4x', 'Raaaa#123'],
  ])('[Negative] Profil.validasiPasswordBaru: %s -> 400', (_, pw) => { expect(kode(() => Profil.validasiPasswordBaru(pw, 'budi'))).toBe(400); });
  it('[Negative] password baru mengandung username -> 400; [Edge] username null tidak dicek', () => {
    expect(errorDari(() => Profil.validasiPasswordBaru('Budiman#123', 'budiman')).message).toMatch(/username/);
    expect(Profil.validasiPasswordBaru('Rahasia#123', null)).toBe('Rahasia#123');
  });
  it('[Negative] Profil.validasiFoto: bukan data URL, isi kosong, lebih dari 200 KB -> 400', () => {
    expect(kode(() => Profil.validasiFoto('https://contoh.com/foto.jpg'))).toBe(400);
    expect(errorDari(() => Profil.validasiFoto('data:image/png;base64,A')).message).toMatch(/kosong/);
    const besar = Buffer.alloc(210 * 1024, 0xff).toString('base64');
    expect(errorDari(() => Profil.validasiFoto(`data:image/jpeg;base64,${besar}`)).message).toMatch(/terlalu besar/);
  });
});

describe('PembatasPercobaan: konstruktor default & semua cabang periksa()', () => {
  it('[Positive] pengaturan bawaan: 5x salah dalam 15 menit -> terkunci', () => {
    const p = new PembatasPercobaan();
    expect([p.maksGagal, p.jendelaMs, p.kunciMs]).toEqual([5, 15 * 60_000, 15 * 60_000]);
    for (let i = 0; i < 5; i++) p.catatGagal('USR1');
    expect(errorDari(() => p.periksa('USR1')).statusCode).toBe(429);
  });
  it('[Edge] salah sekali lalu jendela waktu lewat -> catatan dihapus; masih dalam jendela -> catatan disimpan', () => {
    let kini = 0;
    const p = new PembatasPercobaan({ maksGagal: 2, jendelaMs: 100, kunciMs: 100, sekarang: () => kini });
    p.catatGagal('A');
    kini = 50;
    p.periksa('A');           // masih dalam jendela: catatan tetap
    p.catatGagal('A');        // salah ke-2 -> terkunci
    expect(errorDari(() => p.periksa('A')).statusCode).toBe(429);
    p.reset('A');
    p.catatGagal('A');
    kini = 500;
    p.periksa('A');           // jendela lewat: catatan dihapus
    p.catatGagal('A');        // dihitung dari nol lagi, belum terkunci
    expect(() => p.periksa('A')).not.toThrow();
  });
  it('[Edge] pembersihan memori membuang catatan lama yang tidak terkunci', () => {
    let kini = 0;
    const p = new PembatasPercobaan({ maksGagal: 5, jendelaMs: 10, kunciMs: 10, sekarang: () => kini });
    p.catatGagal('lama');     // tidak terkunci, jendela berakhir di t=10
    kini = 1000;
    for (let i = 0; i < 1001; i++) p.catatGagal(`akun-${i}`);
    expect(() => p.periksa('lama')).not.toThrow();
  });
});

describe('Service: cabang 404 / nilai kosong yang belum teruji', () => {
  it('[Negative] login akun tidak terdaftar -> 401 tanpa membandingkan password', async () => {
    const svc = new AuthService({ userRepository: { findByUsername: async () => null }, tokenService: new TokenService() });
    await ditolak(svc.login({ username: 'hantu', password: 'Rahasia#123' }), 401);
  });
  it('[Negative] edit profil saat akun sudah tidak ada -> 401', async () => {
    const svc = new AuthService({ userRepository: { findByIdDenganPassword: async () => null }, tokenService: new TokenService() });
    await ditolak(svc.perbaruiProfil(CUSTOMER, { foto_profil: null }), 401);
  });
  it('[Negative] verifikasi tanpa status -> 400; pembayaran tidak ada -> 404', async () => {
    const svc = new PembayaranService({ pembayaranRepository: { findById: async () => null } });
    await ditolak(svc.verifikasi(ADMIN, 'PAY0', {}), 400);
    await ditolak(svc.verifikasi(ADMIN, 'PAY0', { status_pembayaran: 'TERVERIFIKASI' }), 404);
  });
  it('[Edge] tarif hotel tidak diatur di .env -> memakai tarif bawaan Rp75.000', () => {
    vi.stubEnv('HOTEL_TARIF_PER_HARI', '');
    expect(new PesananService({}).tarifHotelPerHari).toBe(75000);
    vi.unstubAllEnvs();
  });
  it('[Edge] ubah hanya jam check-in -> jam check-out lama dipakai; hapus tanpa layanan QRIS', async () => {
    const lama = { id_hotel: 'HTL1', id_pesanan: 'PSN2', jam_checkin: new Date(besok()), jam_checkout: new Date(besok(48)), tarif_per_hari: '75000' };
    const update = vi.fn(async () => {});
    const hapus = vi.fn(async () => {});
    const svc = new PetHotelService({
      hotelRepository: { findDetailById: async () => lama, update },
      pesananRepository: { delete: hapus },
      pembayaranRepository: { findByPesanan: async () => null },
    });
    await svc.edit('HTL1', { jam_checkin: besok(2) });
    expect(update.mock.calls[0][1].jam_checkout.getTime()).toBe(lama.jam_checkout.getTime());
    await svc.hapus('HTL1');
    expect(hapus).toHaveBeenCalledOnce();
  });
  it('[Negative] progres: pesanan tidak ada -> 404 (lihat & update); pesanan SELESAI -> 409', async () => {
    const kosong = new ProgressService({ pesananRepository: { findDetailById: async () => null } });
    await ditolak(kosong.lihatByPesanan(ADMIN, 'PSN0'), 404);
    await ditolak(kosong.update(ADMIN, 'PSN0', { status_progress: 'Mandi' }), 404);
    const selesai = new ProgressService({ pesananRepository: { findDetailById: async () => ({ id_pesanan: 'PSN1', status_pesanan: 'SELESAI' }) } });
    await expect(selesai.update(ADMIN, 'PSN1', { status_progress: 'Mandi' })).rejects.toThrow(/sudah selesai atau dibatalkan/);
  });
});

describe('MidtransClient: cabang yang tersisa', () => {
  const klien = () => new MidtransClient({ serverKey: 'K', baseUrl: 'http://midtrans.palsu' });
  it('[Edge] server key null -> dianggap tidak aktif', () => {
    expect(new MidtransClient({ serverKey: null }).aktif).toBe(false);
  });
  it('[Edge] jawaban Midtrans bukan JSON -> dianggap kosong, pesan memakai kode HTTP', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({ status: 500, json: async () => { throw new SyntaxError('bukan JSON'); } });
    await expect(klien().buatQris({ orderId: 'Q', total: 1, namaItem: 'x', idItem: 'x' })).rejects.toThrow(/kode 500/);
    await expect(klien().cekStatus('Q')).rejects.toThrow(/kode 500/);
  });
  it('[Edge] ditolak tanpa status_message -> pesan memakai status_code Midtrans', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({ status: 200, json: async () => ({ status_code: '406' }) });
    await expect(klien().buatQris({ orderId: 'Q', total: 1, namaItem: 'x', idItem: 'x' })).rejects.toThrow(/kode 406/);
    await expect(klien().cekStatus('Q')).rejects.toThrow(/kode 406/);
  });
  it('[Negative] signature: Midtrans tidak aktif atau data notifikasi tidak lengkap -> tidak valid', () => {
    expect(new MidtransClient({ serverKey: '' }).signatureValid({ order_id: 'A', status_code: '200', gross_amount: '1', signature_key: 'x' })).toBe(false);
    expect(klien().signatureValid({ status_code: '200', gross_amount: '1', signature_key: 'x' })).toBe(false);
  });
});

describe('PembayaranQrisService: semua cabang yang tersisa', () => {
  const USER = { id_user: 'USR0003', username: 'budi' };
  const PSN = (x = {}) => ({ id_pesanan: 'PSN1', id_user: 'USR0003', status_pesanan: 'MENUNGGU', jenis_pesanan: 'GROOMING', harga_paket: '50000', nama_layanan: 'Basic', nama_customer: 'Budi', ...x });
  const TRX = (x = {}) => ({ order_id: 'PSN1-1', id_pesanan: 'PSN1', id_user: 'USR0003', total_harga: 50000, status: 'PENDING', dibuat: new Date(), kedaluwarsa: new Date(Date.now() + 10 * 60_000), qr_string: 'QR', ...x });
  const ST = (s, x = {}) => ({ transaction_status: s, gross_amount: '50000.00', transaction_id: 'T-1', ...x });
  const rakit = ({ pesanan = PSN(), trx = null, pending = [], status = null, hentikan = { status_code: '407', transaction_status: 'expire' }, buatQris = null, pendingError = null, segarPesanan = null } = {}) => {
    const midtrans = Object.assign(new MidtransClient({ serverKey: 'SB-KEY' }), {
      buatQris: vi.fn(async () => buatQris ?? { qr_string: 'QR-BARU', transaction_status: 'pending', expiry_time: '2099-01-01 00:00:00' }),
      cekStatus: typeof status === 'function' ? vi.fn(status) : vi.fn(async () => status),
      hentikan: typeof hentikan === 'function' ? vi.fn(hentikan) : vi.fn(async () => hentikan),
    });
    let baris = trx;
    const repo = {
      findTerbaruByPesanan: async () => baris, findById: async () => baris, findByIdForUpdate: async () => baris,
      findPendingByPesanan: async () => { if (pendingError) throw pendingError; return pending; },
      create: vi.fn(async (t) => t),
      updateStatus: vi.fn(async (id, u) => { baris = { ...baris, ...u }; return baris; }),
    };
    const progres = vi.fn(async () => {});
    const pesananStatus = vi.fn(async () => {});
    const svc = new PembayaranQrisService({
      midtrans, transaksiRepository: repo,
      pembayaranRepository: { findByPesanan: async () => null, catatLunasOtomatis: vi.fn(async () => {}) },
      pesananRepository: { findDetailById: async () => segarPesanan ?? pesanan, updateStatus: pesananStatus },
      progressRepository: { create: progres },
    });
    return { svc, midtrans, repo, progres, pesananStatus };
  };
  const diam = () => vi.spyOn(console, 'error').mockImplementation(() => {});

  it('[Negative] id_pesanan kosong -> 400; pesanan tidak ada -> 404; milik orang lain -> 403', async () => {
    await ditolak(rakit().svc.buat(USER, ''), 400);
    const kosong = new PembayaranQrisService({ midtrans: new MidtransClient({ serverKey: 'K' }), pesananRepository: { findDetailById: async () => null } });
    await ditolak(kosong.status(USER, 'PSN0'), 404);
    await ditolak(rakit({ pesanan: PSN({ id_user: 'USR0004' }) }).svc.buat(USER, 'PSN1'), 403);
  });
  it('[Negative] QR terakhir sudah LUNAS -> 409; sedang BERMASALAH -> 409', async () => {
    await expect(rakit({ trx: TRX({ status: 'LUNAS' }) }).svc.buat(USER, 'PSN1')).rejects.toThrow(/sudah dibayar/);
    await expect(rakit({ trx: TRX({ status: 'BERMASALAH' }) }).svc.buat(USER, 'PSN1')).rejects.toThrow(/diperiksa admin/);
  });
  it('[Edge] QR lama hampir kedaluwarsa -> dihentikan, lalu QR baru dibuat (nama item & pelanggan default)', async () => {
    const { svc, midtrans, repo } = rakit({
      pesanan: PSN({ jenis_pesanan: 'HOTEL', nama_customer: null, harga_paket: null, jam_checkin: '2026-12-20T09:00', jam_checkout: '2026-12-21T09:00', tarif_per_hari: '50000' }),
      trx: TRX({ kedaluwarsa: new Date(Date.now() + 10_000) }), status: ST('pending'),
      buatQris: { qr_string: 'QR-BARU', actions: [{ name: 'generate-qr-code', url: 'https://qr.palsu/1.png' }], expiry_time: 'bukan tanggal' },
    });
    const r = await svc.buat({ id_user: 'USR0003', username: null }, 'PSN1');
    expect(midtrans.hentikan).toHaveBeenCalledWith('PSN1-1');
    const kirim = midtrans.buatQris.mock.calls[0][0];
    expect([kirim.namaItem, kirim.pelanggan.first_name]).toEqual(['Pet Hotel', 'Pelanggan']);
    const baru = repo.create.mock.calls[0][0];
    expect(baru).toMatchObject({ qr_url: 'https://qr.palsu/1.png', status_midtrans: 'pending', transaction_id: null });
    expect(baru.kedaluwarsa.getTime()).toBeGreaterThan(Date.now());
    expect(r.qr_url_simulator).toBe('https://qr.palsu/1.png');
  });
  it('[Edge] grooming tanpa nama layanan -> nama item "Grooming"', async () => {
    const { svc, midtrans } = rakit({ pesanan: PSN({ nama_layanan: null }) });
    await svc.buat(USER, 'PSN1');
    expect(midtrans.buatQris.mock.calls[0][0].namaItem).toBe('Grooming');
  });
  it('[Negative] QR lama ternyata sudah dibayar saat akan diganti -> 409', async () => {
    let n = 0;
    const { svc } = rakit({
      trx: TRX({ total_harga: 40000 }),
      status: async () => (n++ === 0 ? ST('pending', { gross_amount: '40000.00' }) : ST('settlement', { gross_amount: '40000.00' })),
      hentikan: ST('settlement'),
    });
    await expect(svc.buat(USER, 'PSN1')).rejects.toThrow(/sudah dibayar/);
  });
  it('[Edge] status(): QR yang sudah tidak PENDING tidak dicek ulang ke Midtrans', async () => {
    const { svc, midtrans } = rakit({ trx: TRX({ status: 'KEDALUWARSA' }) });
    expect((await svc.status(USER, 'PSN1')).qr_string).toBeNull();
    expect(midtrans.cekStatus).not.toHaveBeenCalled();
  });
  it('[Edge] Midtrans belum mengenal QR: umur > 1 menit -> GAGAL; masih baru -> tetap PENDING', async () => {
    const tua = rakit({ trx: TRX({ dibuat: new Date(Date.now() - 120_000) }), status: null });
    expect((await tua.svc.status(USER, 'PSN1')).status).toBe('GAGAL');
    const muda = rakit({ trx: TRX(), status: null });
    expect((await muda.svc.status(USER, 'PSN1')).status).toBe('PENDING');
  });
  it('[Edge] webhook tanpa body -> 403; webhook untuk QR yang sudah GAGAL & tidak dikenal Midtrans -> tidak diubah', async () => {
    await ditolak(rakit().svc.notifikasi(undefined), 403);
    const { svc } = rakit({ trx: TRX({ status: 'GAGAL' }), status: null });
    const sig = crypto.createHash('sha512').update('PSN1-1200' + '50000.00' + 'SB-KEY').digest('hex');
    expect(await svc.notifikasi({ order_id: 'PSN1-1', status_code: '200', gross_amount: '50000.00', signature_key: sig })).toMatchObject({ status: 'GAGAL' });
  });
  it('[Negative] hentikanAktif: error database selain 42P01 diteruskan', async () => {
    await expect(rakit({ pendingError: errDb('08006') }).svc.hentikanAktif('PSN1')).rejects.toMatchObject({ code: '08006' });
  });
  it('[Edge] hentikanAktif: status tidak bisa dicek (502) -> tetap dihentikan; error lain -> diteruskan', async () => {
    diam();
    const putus = rakit({ trx: TRX(), pending: [TRX()], status: async () => { throw new AppError('putus', 502); } });
    await putus.svc.hentikanAktif('PSN1');
    expect(putus.midtrans.hentikan).toHaveBeenCalledOnce();
    const rusak = rakit({ trx: TRX(), pending: [TRX()], status: async () => { throw new AppError('rusak', 500); } });
    await ditolak(rusak.svc.hentikanAktif('PSN1'), 500);
  });
  it('[Edge] hentikanAktif: QR ternyata sudah kedaluwarsa -> dilewati, tidak dihentikan', async () => {
    const { svc, midtrans } = rakit({ trx: TRX(), pending: [TRX()], status: ST('expire') });
    await svc.hentikanAktif('PSN1');
    expect(midtrans.hentikan).not.toHaveBeenCalled();
  });
  it('[Negative] hentikanAktif: dibayar tepat saat dihentikan -> 409', async () => {
    let n = 0;
    const { svc } = rakit({ trx: TRX(), pending: [TRX()], status: async () => (n++ === 0 ? ST('pending') : ST('settlement')), hentikan: ST('settlement') });
    await ditolak(svc.hentikanAktif('PSN1'), 409);
  });
  it.each([
    ['Midtrans error saat dihentikan', async () => { throw new AppError('putus', 502); }],
    ['jawaban tanpa transaction_status (pakai status_message)', { status_code: '500', status_message: 'Error' }],
    ['jawaban tanpa transaction_status maupun status_message', { status_code: '500' }],
    ['settlement tetapi status ulang belum lunas', ST('settlement')],
  ])('[Edge] penghentian tidak terkonfirmasi (%s) -> QR tetap PENDING', async (_, jawab) => {
    diam();
    const { svc, repo } = rakit({ trx: TRX(), pending: [TRX()], status: ST('pending'), hentikan: jawab });
    await svc.hentikanAktif('PSN1');
    expect(repo.updateStatus).not.toHaveBeenCalled();
  });
  it('[Edge] Midtrans hanya mengirim status_code 407 -> QR ditandai GAGAL dengan status "expire"', async () => {
    const { svc, repo } = rakit({ trx: TRX(), pending: [TRX()], status: ST('pending'), hentikan: { status_code: '407' } });
    await svc.hentikanAktif('PSN1');
    expect(repo.updateStatus.mock.calls[0][1]).toMatchObject({ status: 'GAGAL', status_midtrans: 'expire' });
  });
  it('[Edge] QR dibayar setelah pesanan DIBATALKAN -> progres "Perlu Pengembalian Dana", status pesanan tidak diubah', async () => {
    const { svc, progres, pesananStatus } = rakit({ trx: TRX(), status: ST('settlement'), segarPesanan: PSN({ status_pesanan: 'DIBATALKAN' }) });
    await svc.status(USER, 'PSN1');
    expect(progres.mock.calls[0][0]).toMatchObject({ status_progress: 'Perlu Pengembalian Dana' });
    expect(progres.mock.calls[0][0].keterangan).toContain('T-1');
    expect(pesananStatus).not.toHaveBeenCalled();
  });
  it('[Edge] dibatalkan & tanpa transaction_id -> keterangan memakai order_id', async () => {
    const { svc, progres } = rakit({ trx: TRX(), status: { transaction_status: 'settlement', gross_amount: '50000.00' }, segarPesanan: PSN({ status_pesanan: 'DIBATALKAN' }) });
    await svc.status(USER, 'PSN1');
    expect(progres.mock.calls[0][0].keterangan).toContain('PSN1-1');
  });
  it('[Edge] lunas tanpa transaction_id & pesanan sudah DIPROSES -> keterangan memakai order_id, status tidak diubah lagi', async () => {
    const { svc, progres, pesananStatus } = rakit({ trx: TRX(), status: { transaction_status: 'settlement', gross_amount: '50000.00' }, segarPesanan: PSN({ status_pesanan: 'DIPROSES' }) });
    await svc.status(USER, 'PSN1');
    expect(progres.mock.calls[0][0]).toMatchObject({ status_progress: 'Pembayaran Terverifikasi' });
    expect(progres.mock.calls[0][0].keterangan).toContain('PSN1-1');
    expect(pesananStatus).not.toHaveBeenCalled();
  });
  it('[Edge] nominal berbeda tanpa transaction_id -> catatan "Pembayaran Perlu Dicek" memakai order_id', async () => {
    const { svc, progres } = rakit({ trx: TRX(), status: { transaction_status: 'settlement', gross_amount: '45000.00' } });
    await svc.status(USER, 'PSN1');
    expect(progres.mock.calls[0][0]).toMatchObject({ status_progress: 'Pembayaran Perlu Dicek' });
    expect(progres.mock.calls[0][0].keterangan).toContain('PSN1-1');
  });
});
