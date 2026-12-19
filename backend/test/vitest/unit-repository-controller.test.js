// UNIT TEST – lapisan repository, controller, routes, dan app
// - Repository: modul database diganti MOCK (vi.mock), lalu dicek SQL & parameter yang dikirim serta hasil yang dikembalikan.
// - Controller: service diganti MOCK, lalu dicek status HTTP & isi respons.
// - Routes & app: aplikasi Express dijalankan di port acak dengan database tiruan, lalu dipanggil lewat HTTP.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const db = vi.hoisted(() => ({ query: vi.fn(), transaction: vi.fn(async (cb) => cb({ query: vi.fn(async () => ({ rows: [], rowCount: 0 })) })) }));
vi.mock('../../src/config/database.js', () => ({ default: db }));

import BaseRepository from '../../src/repositories/BaseRepository.js';
import AdminRepository from '../../src/repositories/AdminRepository.js';
import CustomerRepository from '../../src/repositories/CustomerRepository.js';
import LaporanRepository from '../../src/repositories/LaporanRepository.js';
import NotifikasiRepository from '../../src/repositories/NotifikasiRepository.js';
import PaketGroomingRepository from '../../src/repositories/PaketGroomingRepository.js';
import PembayaranRepository from '../../src/repositories/PembayaranRepository.js';
import PesananRepository from '../../src/repositories/PesananRepository.js';
import PetHotelRepository from '../../src/repositories/PetHotelRepository.js';
import PetRepository from '../../src/repositories/PetRepository.js';
import ProgressRepository from '../../src/repositories/ProgressRepository.js';
import TokenRepository from '../../src/repositories/TokenRepository.js';
import TransaksiMidtransRepository from '../../src/repositories/TransaksiMidtransRepository.js';
import UserRepository from '../../src/repositories/UserRepository.js';

import BaseController from '../../src/controllers/BaseController.js';
import AuthController from '../../src/controllers/AuthController.js';
import LaporanController from '../../src/controllers/LaporanController.js';
import NotifikasiController from '../../src/controllers/NotifikasiController.js';
import PaketGroomingController from '../../src/controllers/PaketGroomingController.js';
import PembayaranController from '../../src/controllers/PembayaranController.js';
import PembayaranQrisController from '../../src/controllers/PembayaranQrisController.js';
import PesananController from '../../src/controllers/PesananController.js';
import PetController from '../../src/controllers/PetController.js';
import PetHotelController from '../../src/controllers/PetHotelController.js';
import ProgressController from '../../src/controllers/ProgressController.js';

import app from '../../src/app.js';
import TokenService from '../../src/services/TokenService.js';

const hasil = (rows = [], rowCount = rows.length) => ({ rows, rowCount });
const klien = () => ({ query: vi.fn(async () => hasil([{ dari: 'client' }])) });
beforeEach(() => { db.query.mockReset(); db.query.mockResolvedValue(hasil([{ dari: 'db' }])); });

/* ==================================================================
 * Repository
 * ================================================================== */
describe('BaseRepository', () => {
  const repo = new BaseRepository('pet', 'id_pet');
  it('[Positive] tanpa client -> memakai koneksi database; dengan client -> memakai client transaksi', async () => {
    expect(await repo.findAll()).toEqual([{ dari: 'db' }]);
    expect(db.query.mock.calls[0][0]).toBe('SELECT * FROM pet ORDER BY id_pet');
    const c = klien();
    expect(await repo.findAll(c)).toEqual([{ dari: 'client' }]);
  });
  it('[Positive] findById ditemukan; [Edge] tidak ditemukan -> null', async () => {
    expect(await repo.findById('PET1')).toEqual({ dari: 'db' });
    expect(db.query).toHaveBeenLastCalledWith('SELECT * FROM pet WHERE id_pet = $1', ['PET1']);
    db.query.mockResolvedValueOnce(hasil([]));
    expect(await repo.findById('PET0')).toBeNull();
  });
  it('[Positive] delete berhasil -> true; [Edge] tidak ada baris terhapus -> false', async () => {
    db.query.mockResolvedValueOnce(hasil([], 1));
    expect(await repo.delete('PET1')).toBe(true);
    db.query.mockResolvedValueOnce(hasil([], 0));
    expect(await repo.delete('PET0')).toBe(false);
  });
});

describe('Repository: update alamat & pembuatan data', () => {
  it.each([
    ['AdminRepository', new AdminRepository(), 'UPDATE admin SET alamat_admin'],
    ['CustomerRepository', new CustomerRepository(), 'UPDATE customer SET alamat_customer'],
  ])('%s.updateAlamat -> true jika ada baris diubah, false jika tidak', async (_, repo, sql) => {
    db.query.mockResolvedValueOnce(hasil([], 1));
    expect(await repo.updateAlamat('USR1', 'Jl. Baru')).toBe(true);
    expect(db.query.mock.calls[0][0]).toContain(sql);
    expect(db.query.mock.calls[0][1]).toEqual(['USR1', 'Jl. Baru']);
    db.query.mockResolvedValueOnce(hasil([], 0));
    expect(await repo.updateAlamat('USR0', 'Jl. Baru')).toBe(false);
  });
  it('CustomerRepository.create -> INSERT dengan 4 parameter', async () => {
    await new CustomerRepository().create({ id_user: 'USR1', nama_customer: 'Budi', alamat_customer: null, no_hp_customer: '0812' });
    expect(db.query.mock.calls[0][1]).toEqual(['USR1', 'Budi', null, '0812']);
  });
  it('PaketGroomingRepository.create & update; [Edge] update paket yang tidak ada -> null', async () => {
    const repo = new PaketGroomingRepository();
    const p = { id_user: 'USR1', nama_layanan: 'Basic', detail_layanan: 'Mandi', jenis_paket: 'Basic', harga_paket: 50000 };
    await repo.create(p);
    expect(db.query.mock.calls[0][1]).toEqual(['USR1', 'Basic', 'Mandi', 'Basic', 50000]);
    expect(await repo.update('LYN1', p)).toEqual({ dari: 'db' });
    expect(db.query.mock.calls[1][1]).toEqual(['Basic', 'Mandi', 'Basic', 50000, 'LYN1']);
    db.query.mockResolvedValueOnce(hasil([]));
    expect(await repo.update('LYN0', p)).toBeNull();
  });
});

describe('LaporanRepository', () => {
  const repo = new LaporanRepository();
  it('findPesananTerverifikasi & create -> parameter sesuai', async () => {
    await repo.findPesananTerverifikasi(12, 2026);
    expect(db.query.mock.calls[0][1]).toEqual([12, 2026]);
    await repo.create({ id_user: 'USR1', bulan: 12, tahun: 2026, total_pesanan: 2, total_pendapatan: 200000 });
    expect(db.query.mock.calls[1][1]).toEqual(['USR1', 12, 2026, 2, 200000]);
  });
  it('[Positive] tambahDetail menyimpan daftar pesanan; [Edge] daftar kosong -> tidak ada query', async () => {
    await repo.tambahDetail('LAP1', ['PSN1', 'PSN2']);
    expect(db.query.mock.calls[0][1]).toEqual(['LAP1', ['PSN1', 'PSN2']]);
    db.query.mockClear();
    await repo.tambahDetail('LAP1', []);
    expect(db.query).not.toHaveBeenCalled();
  });
  it.each([
    [{ bulan: '12', tahun: '2026' }, 'WHERE bulan = $1 AND tahun = $2', ['12', '2026']],
    [{ bulan: '12' }, 'WHERE bulan = $1', ['12']],
    [{ tahun: '2026' }, 'WHERE tahun = $1', ['2026']],
    [{}, 'laporan_lanapetshop  ORDER BY', []],
  ])('findAllFilter(%o) -> filter SQL yang sesuai', async (filter, sql, params) => {
    await repo.findAllFilter(filter);
    expect(db.query.mock.calls[0][0]).toContain(sql);
    expect(db.query.mock.calls[0][1]).toEqual(params);
  });
  it('findDetail -> daftar pesanan dalam laporan', async () => {
    expect(await repo.findDetail('LAP1')).toEqual([{ dari: 'db' }]);
    expect(db.query.mock.calls[0][1]).toEqual(['LAP1']);
  });
});

describe('NotifikasiRepository', () => {
  it('ringkasanAdmin -> jumlah pembayaran menunggu & pesanan perlu diproses', async () => {
    db.query.mockResolvedValueOnce(hasil([{ pembayaran_menunggu: 2, pesanan_perlu_diproses: 1 }]));
    expect(await new NotifikasiRepository().ringkasanAdmin()).toEqual({ pembayaran_menunggu: 2, pesanan_perlu_diproses: 1 });
  });
});

describe('PembayaranRepository', () => {
  const repo = new PembayaranRepository();
  const p = { id_pesanan: 'PSN1', id_user: 'USR1', total_harga: 50000, metode_pembayaran: 'Transfer', bukti_pembayaran: 'data:...' };
  it('create, ajukanUlang, catatLunasOtomatis -> parameter sesuai', async () => {
    await repo.create(p);
    expect(db.query.mock.calls[0][1]).toEqual(['PSN1', 'USR1', 50000, 'Transfer', 'data:...']);
    await repo.ajukanUlang('PAY1', p);
    expect(db.query.mock.calls[1][1]).toEqual(['Transfer', 'data:...', 50000, 'PAY1']);
    await repo.catatLunasOtomatis({ id_pesanan: 'PSN1', id_user: 'USR1', total_harga: 50000, metode: 'QRIS Midtrans' });
    expect(db.query.mock.calls[2][0]).toContain("ON CONFLICT (id_pesanan) DO UPDATE");
  });
  it('findAllDetail: customer -> difilter id_user; admin -> semua', async () => {
    await repo.findAllDetail('USR1');
    expect(db.query.mock.calls[0][1]).toEqual(['USR1']);
    await repo.findAllDetail();
    expect(db.query.mock.calls[1][1]).toBeUndefined();
  });
  it('findByPesanan & verifikasi; [Edge] tidak ditemukan -> null', async () => {
    expect(await repo.findByPesanan('PSN1')).toEqual({ dari: 'db' });
    expect(await repo.verifikasi('PAY1', { status: 'TERVERIFIKASI', idAdmin: 'USR0001' })).toEqual({ dari: 'db' });
    expect(db.query.mock.calls[1][1]).toEqual(['TERVERIFIKASI', 'USR0001', 'PAY1']);
    db.query.mockResolvedValue(hasil([]));
    expect(await repo.findByPesanan('PSN0')).toBeNull();
    expect(await repo.verifikasi('PAY0', { status: 'DITOLAK', idAdmin: 'USR0001' })).toBeNull();
  });
});

describe('PesananRepository, PetHotelRepository, ProgressRepository', () => {
  it('PesananRepository: create, findAllDetail (customer/admin), findDetailById, updateStatus', async () => {
    const repo = new PesananRepository();
    await repo.create({ id_user: 'USR1', id_pet: 'PET1', id_layanan: 'LYN1', jenis_pesanan: 'GROOMING' });
    expect(db.query.mock.calls[0][1]).toEqual(['USR1', 'PET1', 'LYN1', 'GROOMING']);
    await repo.findAllDetail('USR1');
    await repo.findAllDetail();
    expect([db.query.mock.calls[1][1], db.query.mock.calls[2][1]]).toEqual([['USR1'], undefined]);
    expect(await repo.findDetailById('PSN1')).toEqual({ dari: 'db' });
    expect(await repo.updateStatus('PSN1', 'DIPROSES')).toEqual({ dari: 'db' });
    expect(db.query.mock.calls[4][1]).toEqual(['DIPROSES', 'PSN1']);
    db.query.mockResolvedValue(hasil([]));
    expect(await repo.findDetailById('PSN0')).toBeNull();
    expect(await repo.updateStatus('PSN0', 'DIPROSES')).toBeNull();
  });
  it('PetHotelRepository: create, findAllDetail (customer/admin), findDetailById, update', async () => {
    const repo = new PetHotelRepository();
    await repo.create({ id_pesanan: 'PSN2', jam_checkin: 'a', jam_checkout: 'b', tarif_per_hari: 75000 });
    expect(db.query.mock.calls[0][1]).toEqual(['PSN2', 'a', 'b', 75000]);
    await repo.findAllDetail('USR1');
    await repo.findAllDetail();
    expect([db.query.mock.calls[1][1], db.query.mock.calls[2][1]]).toEqual([['USR1'], undefined]);
    expect(await repo.findDetailById('HTL1')).toEqual({ dari: 'db' });
    expect(await repo.update('HTL1', { jam_checkin: 'a', jam_checkout: 'c' })).toEqual({ dari: 'db' });
    db.query.mockResolvedValue(hasil([]));
    expect(await repo.findDetailById('HTL0')).toBeNull();
    expect(await repo.update('HTL0', { jam_checkin: 'a', jam_checkout: 'c' })).toBeNull();
  });
  it('ProgressRepository: create, findByPesanan, findAllDetail (customer/admin)', async () => {
    const repo = new ProgressRepository();
    await repo.create({ id_pesanan: 'PSN1', id_user: 'USR1', status_progress: 'Mandi', keterangan: null, updated_by: 'USR0001' });
    expect(db.query.mock.calls[0][1]).toEqual(['PSN1', 'USR1', 'Mandi', null, 'USR0001']);
    expect(await repo.findByPesanan('PSN1')).toEqual([{ dari: 'db' }]);
    await repo.findAllDetail('USR1');
    await repo.findAllDetail();
    expect([db.query.mock.calls[2][1], db.query.mock.calls[3][1]]).toEqual([['USR1'], undefined]);
  });
});

describe('PetRepository & TokenRepository', () => {
  it('PetRepository: findByCustomer, existsByNama (ada/tidak), create', async () => {
    const repo = new PetRepository();
    expect(await repo.findByCustomer('USR1')).toEqual([{ dari: 'db' }]);
    db.query.mockResolvedValueOnce(hasil([{}], 1));
    expect(await repo.existsByNama('USR1', 'Mochi')).toBe(true);
    db.query.mockResolvedValueOnce(hasil([], 0));
    expect(await repo.existsByNama('USR1', 'Baru')).toBe(false);
    await repo.create({ id_user: 'USR1', nama_pet: 'Mochi', jenis_pet: 'Kucing', ras_hewan: null, usia: 2, berat: 4, alergi: null });
    expect(db.query.mock.calls[3][1]).toEqual(['USR1', 'Mochi', 'Kucing', null, 2, 4, null]);
  });
  it('TokenRepository: cabut, sudahDicabut (ya/tidak), bersihkanKedaluwarsa', async () => {
    const repo = new TokenRepository();
    await repo.cabut({ jti: 'J1', id_user: 'USR1', expired_at: 'x' });
    expect(db.query.mock.calls[0][1]).toEqual(['J1', 'USR1', 'x']);
    db.query.mockResolvedValueOnce(hasil([{}], 1));
    expect(await repo.sudahDicabut('J1')).toBe(true);
    db.query.mockResolvedValueOnce(hasil([], 0));
    expect(await repo.sudahDicabut('J2')).toBe(false);
    await repo.bersihkanKedaluwarsa();
    expect(db.query.mock.calls[3][0]).toContain('expired_at < NOW()');
  });
});

describe('TransaksiMidtransRepository', () => {
  const repo = new TransaksiMidtransRepository();
  const t = { order_id: 'Q1', id_pesanan: 'PSN1', id_user: 'USR1', total_harga: 50000, transaction_id: 'T1', qr_string: 'QR', status: 'PENDING', status_midtrans: 'pending', kedaluwarsa: 'k' };
  it('[Positive] create dengan qr_url; [Edge] tanpa qr_url -> null', async () => {
    await repo.create({ ...t, qr_url: 'https://qr' });
    expect(db.query.mock.calls[0][1][6]).toBe('https://qr');
    await repo.create(t);
    expect(db.query.mock.calls[1][1][6]).toBeNull();
  });
  it('findTerbaruByPesanan & findPendingByPesanan; [Edge] belum ada QR -> null', async () => {
    expect(await repo.findTerbaruByPesanan('PSN1')).toEqual({ dari: 'db' });
    expect(await repo.findPendingByPesanan('PSN1')).toEqual([{ dari: 'db' }]);
    db.query.mockResolvedValueOnce(hasil([]));
    expect(await repo.findTerbaruByPesanan('PSN0')).toBeNull();
  });
  it('findByIdForUpdate memakai client transaksi (FOR UPDATE); [Edge] tidak ada -> null', async () => {
    const c = klien();
    expect(await repo.findByIdForUpdate('Q1', c)).toEqual({ dari: 'client' });
    expect(c.query.mock.calls[0][0]).toContain('FOR UPDATE');
    c.query.mockResolvedValueOnce(hasil([]));
    expect(await repo.findByIdForUpdate('Q0', c)).toBeNull();
  });
  it('updateStatus dengan & tanpa transaction_id; [Edge] tidak ada -> null', async () => {
    await repo.updateStatus('Q1', { status: 'LUNAS', status_midtrans: 'settlement', transaction_id: 'T1' });
    expect(db.query.mock.calls[0][1]).toEqual(['LUNAS', 'settlement', 'T1', 'Q1']);
    db.query.mockResolvedValueOnce(hasil([]));
    expect(await repo.updateStatus('Q1', { status: 'GAGAL', status_midtrans: 'expire' })).toBeNull();
    expect(db.query.mock.calls[1][1]).toEqual(['GAGAL', 'expire', null, 'Q1']);
  });
});

describe('UserRepository', () => {
  const repo = new UserRepository();
  it('findByUsername, findByIdDenganPassword, findProfil; [Edge] tidak ditemukan -> null', async () => {
    expect(await repo.findByUsername('budi')).toEqual({ dari: 'db' });
    expect(await repo.findByIdDenganPassword('USR1')).toEqual({ dari: 'db' });
    expect(await repo.findProfil('USR1')).toEqual({ dari: 'db' });
    db.query.mockResolvedValue(hasil([]));
    expect(await repo.findByUsername('x')).toBeNull();
    expect(await repo.findByIdDenganPassword('x')).toBeNull();
    expect(await repo.findProfil('x')).toBeNull();
  });
  it('findById normal; [Edge] tidak ditemukan -> null', async () => {
    expect(await repo.findById('USR1')).toEqual({ dari: 'db' });
    db.query.mockResolvedValueOnce(hasil([]));
    expect(await repo.findById('USR0')).toBeNull();
  });
  it('[Edge] kolom password_diubah_at belum ada (42703) -> query cadangan, peringatan hanya sekali', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const kolomHilang = Object.assign(new Error('column does not exist'), { code: '42703' });
    db.query.mockRejectedValueOnce(kolomHilang).mockResolvedValueOnce(hasil([{ id_user: 'USR1' }]));
    expect(await repo.findById('USR1')).toEqual({ id_user: 'USR1' });
    db.query.mockRejectedValueOnce(kolomHilang).mockResolvedValueOnce(hasil([]));
    expect(await repo.findById('USR0')).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
  });
  it('[Negative] error database lain di findById -> diteruskan', async () => {
    db.query.mockRejectedValueOnce(Object.assign(new Error('putus'), { code: '08006' }));
    await expect(repo.findById('USR1')).rejects.toMatchObject({ code: '08006' });
  });
  it('updateUsername, updatePassword, updateFoto, create -> parameter sesuai', async () => {
    await repo.updateUsername('USR1', 'baru');
    await repo.updatePassword('USR1', 'hash', 'waktu');
    await repo.updateFoto('USR1', null);
    await repo.create({ username: 'budi', password: 'hash', role: 'CUSTOMER', jenis_kelamin: 'L' });
    expect(db.query.mock.calls.map((c) => c[1])).toEqual([['USR1', 'baru'], ['USR1', 'hash', 'waktu'], ['USR1', null], ['budi', 'hash', 'CUSTOMER', 'L']]);
  });
});

/* ==================================================================
 * Controller – service diganti MOCK, respons dicek
 * ================================================================== */
const resPalsu = () => { const res = { status: vi.fn(() => res), json: vi.fn() }; return res; };
const REQ = { user: { id_user: 'USR1', role: 'CUSTOMER' }, token: { jti: 'J1' }, body: { a: 1 }, params: { id: 'X1', idPesanan: 'PSN1' }, query: { bulan: '12' } };

describe('BaseController', () => {
  it('[Positive] sukses() default -> 200 dan data null', () => {
    const res = resPalsu();
    new BaseController().sukses(res, 'OK');
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ success: true, message: 'OK', data: null });
  });
  it('[Edge] body() tanpa req.body -> objek kosong', () => {
    expect(new BaseController().body({})).toEqual({});
  });
});

describe('Controller: setiap handler memanggil service yang benar dan mengirim respons', () => {
  const kasus = [
    [AuthController, 'registrasi', 'registrasi', 201],
    [AuthController, 'login', 'login', 200],
    [AuthController, 'logout', 'logout', 200],
    [AuthController, 'perbaruiProfil', 'perbaruiProfil', 200],
    [AuthController, 'verifikasiPasswordLama', 'verifikasiPasswordLama', 200],
    [AuthController, 'gantiPassword', 'gantiPassword', 200],
    [AuthController, 'saya', 'profil', 200],
    [LaporanController, 'tambah', 'tambah', 201],
    [LaporanController, 'lihat', 'lihat', 200],
    [LaporanController, 'lihatById', 'lihatById', 200],
    [PaketGroomingController, 'lihat', 'lihat', 200],
    [PaketGroomingController, 'lihatById', 'lihatById', 200],
    [PaketGroomingController, 'tambah', 'tambah', 201],
    [PaketGroomingController, 'edit', 'edit', 200],
    [PaketGroomingController, 'hapus', 'hapus', 200],
    [PembayaranController, 'bayar', 'bayar', 201],
    [PembayaranController, 'lihat', 'lihat', 200],
    [PembayaranController, 'verifikasi', 'verifikasi', 200],
    [PembayaranQrisController, 'info', 'info', 200],
    [PembayaranQrisController, 'buat', 'buat', 201],
    [PembayaranQrisController, 'status', 'status', 200],
    [PembayaranQrisController, 'notifikasi', 'notifikasi', 200],
    [PesananController, 'pesanGrooming', 'pesanGrooming', 201],
    [PesananController, 'pesanHotel', 'pesanHotel', 201],
    [PesananController, 'lihat', 'lihat', 200],
    [PesananController, 'lihatById', 'lihatById', 200],
    [PesananController, 'batal', 'batal', 200],
    [PetController, 'lihat', 'lihatMilikSaya', 200],
    [PetController, 'tambah', 'tambah', 201],
    [PetHotelController, 'lihat', 'lihat', 200],
    [PetHotelController, 'lihatById', 'lihatById', 200],
    [PetHotelController, 'edit', 'edit', 200],
    [PetHotelController, 'hapus', 'hapus', 200],
    [ProgressController, 'lihat', 'lihat', 200],
    [ProgressController, 'lihatByPesanan', 'lihatByPesanan', 200],
    [ProgressController, 'update', 'update', 201],
  ];
  it.each(kasus)('%o.%s -> service.%s, HTTP %i', async (Kelas, handler, metode, status) => {
    const service = { [metode]: vi.fn(async () => ({ user: { nama: 'Budi' } })) };
    const res = resPalsu();
    await new Kelas(service)[handler](REQ, res);
    expect(service[metode]).toHaveBeenCalledOnce();
    expect(res.status).toHaveBeenCalledWith(status);
    expect(res.json.mock.calls[0][0].success).toBe(true);
  });
  it('[Positive] login -> pesan "Selamat datang <nama>"', async () => {
    const res = resPalsu();
    await new AuthController({ login: async () => ({ user: { nama: 'Budi' } }) }).login(REQ, res);
    expect(res.json.mock.calls[0][0].message).toBe('Selamat datang Budi');
  });
  it('[Edge] status QRIS: belum ada QR -> pesan "Belum ada QRIS untuk pesanan ini"', async () => {
    const res = resPalsu();
    await new PembayaranQrisController({ status: async () => null }).status(REQ, res);
    expect(res.json.mock.calls[0][0]).toMatchObject({ message: 'Belum ada QRIS untuk pesanan ini', data: null });
  });
  it('[Positive] notifikasi admin -> total = pembayaran menunggu + pesanan perlu diproses', async () => {
    const res = resPalsu();
    await new NotifikasiController({ ringkasanAdmin: async () => ({ pembayaran_menunggu: 2, pesanan_perlu_diproses: 3 }) }).admin(REQ, res);
    expect(res.json.mock.calls[0][0].data).toEqual({ pembayaran_menunggu: 2, pesanan_perlu_diproses: 3, total: 5 });
  });
  it('[Positive] daftar hewan untuk form pemesanan diambil dari repository', async () => {
    const res = resPalsu();
    const findByCustomer = vi.fn(async () => [{ id_pet: 'PET1' }]);
    await new PesananController({}, { findByCustomer }).lihatPetSaya(REQ, res);
    expect(findByCustomer).toHaveBeenCalledWith('USR1');
    expect(res.json.mock.calls[0][0].data).toEqual([{ id_pet: 'PET1' }]);
  });
});

/* ==================================================================
 * Routes & app – dipanggil lewat HTTP dengan database tiruan
 * ================================================================== */
describe('App & routes (HTTP)', () => {
  const panggil = async (method, path, body, token) => {
    const server = app.listen(0);
    try {
      const r = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
        method,
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: r.status, isi: await r.json() };
    } finally { server.close(); }
  };
  it('[Positive] GET / -> API berjalan', async () => {
    const r = await panggil('GET', '/');
    expect(r.status).toBe(200);
    expect(r.isi.success).toBe(true);
  });
  it('[Positive] GET /api/paket-grooming dengan token -> daftar paket dari database', async () => {
    const token = new TokenService().buat({ id_user: 'USR1', role: 'CUSTOMER' });
    db.query
      .mockResolvedValueOnce(hasil([], 0))                                                    // token belum dicabut
      .mockResolvedValueOnce(hasil([{ id_user: 'USR1', role: 'CUSTOMER', password_diubah_at: null }])) // akun ada
      .mockResolvedValueOnce(hasil([{ id_layanan: 'LYN1' }]));                                // daftar paket
    const r = await panggil('GET', '/api/paket-grooming', undefined, token);
    expect(r.status).toBe(200);
    expect(r.isi.data).toEqual([{ id_layanan: 'LYN1' }]);
  });
  it('[Negative] endpoint yang butuh login tanpa token -> 401', async () => {
    expect((await panggil('GET', '/api/pesanan')).status).toBe(401);
  });
  it('[Negative] login dengan body kosong -> 400 lewat ErrorMiddleware', async () => {
    expect((await panggil('POST', '/api/auth/login', {})).status).toBe(400);
  });
  it('[Negative] notifikasi Midtrans dengan signature palsu (endpoint publik) -> 403', async () => {
    expect((await panggil('POST', '/api/midtrans/notifikasi', { order_id: 'Q1', signature_key: 'palsu' })).status).toBe(403);
  });
  it('[Edge] endpoint tidak ada -> 404', async () => {
    expect((await panggil('GET', '/api/tidak-ada')).status).toBe(404);
  });
});
