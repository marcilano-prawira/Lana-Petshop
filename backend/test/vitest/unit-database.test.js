// UNIT TEST – src/config/database.js
// Library "pg" (driver PostgreSQL) diganti MOCK, jadi tidak ada koneksi ke database sungguhan.
// Yang diuji: pemilihan konfigurasi (Supabase vs lokal), query, transaksi (COMMIT / ROLLBACK), dan cek koneksi.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const pool = { query: vi.fn(), connect: vi.fn() };
const Pool = vi.fn(function Pool() { return pool; });
vi.mock('pg', () => ({ default: { Pool } }));

// database.js membuat koneksi saat di-import, jadi modul di-import ulang untuk setiap pengaturan .env
const muatDatabase = async () => {
  vi.resetModules();
  return (await import('../../src/config/database.js')).default;
};

beforeEach(() => {
  Pool.mockClear();
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

describe('Database – konfigurasi koneksi', () => {
  it('[Positive] DATABASE_URL terisi -> mode Supabase dengan SSL', async () => {
    vi.stubEnv('DATABASE_URL', 'postgresql://user:rahasia@db.supabase.co:5432/postgres');
    await muatDatabase();
    expect(Pool).toHaveBeenCalledWith({ connectionString: 'postgresql://user:rahasia@db.supabase.co:5432/postgres', ssl: { rejectUnauthorized: false } });
    expect(console.log).toHaveBeenCalledWith('Mode database: Supabase');
    vi.unstubAllEnvs();
  });
  it('[Positive] DB_HOST, DB_PORT, dll. terisi -> mode lokal memakai nilai dari .env', async () => {
    vi.stubEnv('DATABASE_URL', '');
    vi.stubEnv('DB_HOST', 'server-db');
    vi.stubEnv('DB_PORT', '6543');
    vi.stubEnv('DB_USER', 'lana');
    vi.stubEnv('DB_PASSWORD', 'rahasia');
    vi.stubEnv('DB_NAME', 'lana_uji');
    await muatDatabase();
    expect(Pool).toHaveBeenCalledWith({ host: 'server-db', port: 6543, user: 'lana', password: 'rahasia', database: 'lana_uji' });
    expect(console.log).toHaveBeenCalledWith('Mode database: lokal');
    vi.unstubAllEnvs();
  });
  it('[Edge] .env kosong -> nilai bawaan localhost:5432, user postgres, database lana_petshop', async () => {
    for (const k of ['DATABASE_URL', 'DB_HOST', 'DB_PORT', 'DB_USER', 'DB_NAME']) vi.stubEnv(k, '');
    await muatDatabase();
    expect(Pool.mock.calls[0][0]).toMatchObject({ host: 'localhost', port: 5432, user: 'postgres', database: 'lana_petshop' });
    vi.unstubAllEnvs();
  });
});

describe('Database – query, transaksi, cek koneksi', () => {
  it('[Positive] query() diteruskan ke pool dengan parameter yang sama', async () => {
    const db = await muatDatabase();
    pool.query.mockResolvedValueOnce({ rows: [{ x: 1 }] });
    expect(await db.query('SELECT $1', [1])).toEqual({ rows: [{ x: 1 }] });
    expect(pool.query).toHaveBeenCalledWith('SELECT $1', [1]);
  });
  it('[Positive] transaksi berhasil -> BEGIN, callback, COMMIT, koneksi dikembalikan', async () => {
    const db = await muatDatabase();
    const client = { query: vi.fn(async () => ({})), release: vi.fn() };
    pool.connect.mockResolvedValueOnce(client);
    expect(await db.transaction(async () => 'hasil')).toBe('hasil');
    expect(client.query.mock.calls.map((c) => c[0])).toEqual(['BEGIN', 'COMMIT']);
    expect(client.release).toHaveBeenCalledOnce();
  });
  it('[Negative] callback gagal -> ROLLBACK, error diteruskan, koneksi tetap dikembalikan', async () => {
    const db = await muatDatabase();
    const client = { query: vi.fn(async () => ({})), release: vi.fn() };
    pool.connect.mockResolvedValueOnce(client);
    await expect(db.transaction(async () => { throw new Error('gagal simpan'); })).rejects.toThrow('gagal simpan');
    expect(client.query.mock.calls.map((c) => c[0])).toEqual(['BEGIN', 'ROLLBACK']);
    expect(client.release).toHaveBeenCalledOnce();
  });
  it('[Positive] testConnection() -> waktu dari server database', async () => {
    const db = await muatDatabase();
    const sekarang = new Date('2026-12-19T10:00:00Z');
    pool.query.mockResolvedValueOnce({ rows: [{ now: sekarang }] });
    expect(await db.testConnection()).toBe(sekarang);
  });
});
