# Modul 7 – Unit Test, Mock/Stub, dan Code Coverage dengan Vitest (Lana Petshop)

Studi kasus: backend Lana Petshop (Node.js + Express, ES Module).
Framework test: **Vitest 5**. Mock/stub: `vi.fn()`, `vi.spyOn()`, dan `vi.mock()`.
Code coverage: **@vitest/coverage-v8**, laporan HTML (setara `--coverage-html` di PHPUnit).

## 1. Pemetaan tugas ke file

| Tugas 7.7 | Dikerjakan di |
|---|---|
| 1. Unit test ≥ 5 fungsi penting, masing-masing positive, negative, edge case | `backend/test/vitest/unit-modul7.test.js` (9 fungsi, 37 test) |
| 2. Mock/stub untuk ketergantungan antar-unit (database / service lain) | `vi.mock()` untuk modul database; `vi.fn()` untuk repository dan layanan QRIS; `vi.spyOn(globalThis, 'fetch')` untuk API Midtrans |
| 3. Coverage report, analisis bagian yang belum tercakup, tambah test | `npm run test:coverage` → `backend/coverage/index.html`; test tambahan di `backend/test/vitest/unit-tambahan-coverage.test.js` (174 test), `unit-repository-controller.test.js` (80 test), dan `unit-database.test.js` (7 test) |
| 4. Commit test + konfigurasi sebagai automated regression | `backend/vitest.config.js`, `backend/package.json`, `.github/workflows/backend-test.yml` |

## 2. Langkah pengerjaan

1. **Cek versi Node.js.** Vitest 5 butuh Node.js 22.12 atau lebih baru.
   ```
   node -v
   ```
2. **Instal Vitest dan plugin coverage** sebagai dependensi pengembangan, dari folder `backend`:
   ```
   cd backend
   npm install -D vitest @vitest/coverage-v8
   ```
   Kalau `package.json` dari repository sudah berisi keduanya, cukup `npm install`.
3. **Buat konfigurasi `backend/vitest.config.js`:**
   - `include` → hanya file di `test/vitest/` yang dijalankan Vitest. File `*.test.mjs` lain memakai node:test.
   - `env` → nilai `JWT_SECRET` tiruan, sehingga test tidak butuh file `.env`.
   - `restoreMocks: true` → semua mock dikembalikan seperti semula setelah setiap test.
   - `coverage` → provider `v8`, folder yang diukur (seluruh `src`), reporter `text` dan `html`.
4. **Tulis unit test** di `backend/test/vitest/unit-modul7.test.js`. Ada 9 fungsi penting, masing-masing diuji dengan `[Positive]`, `[Negative]`, dan `[Edge]`.
5. **Ganti ketergantungan dengan mock/stub:**
   - Modul koneksi database diganti dengan `vi.mock('../../src/config/database.js', ...)`.
   - Repository diganti objek stub.
   - Pemanggilan penting diperiksa dengan `vi.fn()` + `toHaveBeenCalledWith()` / `toHaveBeenCalledTimes()`.
6. **Jalankan test:**
   ```
   npm run test:vitest
   npx vitest run --reporter=verbose
   ```
   Perintah kedua menampilkan nama setiap test.
7. **Buat laporan coverage awal** dan buka di browser, lalu catat bagian yang belum tercakup (bagian 4 di bawah):
   ```
   npm run test:coverage:sebelum
   start coverage-sebelum\index.html
   ```
8. **Tambahkan test** untuk bagian yang belum tercakup di `test/vitest/unit-tambahan-coverage.test.js`.
9. **Buat laporan coverage akhir** dan bandingkan dengan laporan awal:
   ```
   npm run test:coverage
   start coverage\index.html
   ```
10. **Commit dan push** seluruh test beserta konfigurasinya. GitHub Actions akan menjalankan ulang semua test otomatis di setiap push.

## 3. Fungsi yang diuji (tugas 1 & 2)

| No | Fungsi | Positive | Negative | Edge case | Mock / stub |
|---|---|---|---|---|---|
| 1 | `PetHotel.hitungTotal()` | 48 jam → Rp150.000 | check-out sebelum check-in → 400 | 24 jam = 1 hari, 24 jam 1 menit = 2 hari, 1 jam = minimal 1 hari | – (fungsi murni) |
| 2 | `AuthService.login()` | token JWT berisi id & role | password salah → 401; input kosong → 400 | `" BUDI "` dinormalisasi jadi `budi` | **mock** `findByUsername` (cek argumen & jumlah panggilan) |
| 3 | `PetService.tambah()` | tersimpan atas nama yang login | nama duplikat → 409; berat 0 → 400 | usia 0/100 & berat 1/1000 diterima, usia 101 ditolak | **stub** `existsByNama`, **mock** `create` |
| 4 | `PesananService.pesanGrooming()` | pesanan + 1 progres "Menunggu Pembayaran" | hewan orang lain → 403; paket tidak ada → 404 | `id_user` palsu di body diabaikan | `vi.mock` database, **stub** pet & paket, **mock** `create` & progres |
| 5 | `PembayaranService.bayar()` | total dihitung server, QRIS aktif dihentikan 1x | sudah ada pembayaran → 409; metode kosong → 400 | pembayaran DITOLAK → diajukan ulang | **mock** repository & layanan QRIS |
| 6 | `PembayaranService.verifikasi()` | TERVERIFIKASI → pesanan DIPROSES | status "LUNAS" → 400; sudah diverifikasi → 409 | "ditolak" huruf kecil, status pesanan tetap | **mock** `updateStatus` & progres |
| 7 | `ProgressService.update()` | progres tersimpan | belum dibayar → 409; status kosong → 400 | 30 karakter diterima / 31 ditolak; `"  SELESAI "` → SELESAI | **mock** `updateStatus` |
| 8 | `LaporanService.tambah()` | 2 transaksi → total Rp200.000 | bulan 13 → 400; tahun 1999 → 400 | periode tanpa transaksi → 0 | **stub** data transaksi, **mock** `tambahDetail` |
| 9 | `PaketGroomingService.tambah()` | tersimpan dengan id admin | harga negatif → 400; nama kosong → 400 | nama 100 karakter diterima / 101 ditolak | **mock** `create` |

**Perbedaan mock dan stub di Vitest:**

| | Stub | Mock |
|---|---|---|
| Cara membuat | objek biasa: `{ findById: async () => pet }` | `vi.fn()` / `vi.fn().mockResolvedValue(...)` |
| Tujuan | menyediakan data simulasi | mencatat pemanggilan |
| Diperiksa dengan | hasil fungsi (`expect(hasil)...`) | `toHaveBeenCalledTimes()`, `toHaveBeenCalledWith()`, `not.toHaveBeenCalled()` |

`vi.mock()` mengganti **seluruh modul**. Di sini dipakai untuk modul `config/database.js`, sehingga tidak ada koneksi ke PostgreSQL/Supabase sama sekali.

## 4. Code coverage (tugas 3)

Folder yang diukur: **seluruh folder `src`**, yaitu models, services, middlewares, utils, repositories, controllers, routes, config, `app.js`, dan `container.js`.
Repository, controller, routes, dan config database ikut diukur: database diganti mock, jadi tidak perlu PostgreSQL atau Supabase.

### Sebelum dan sesudah test tambahan

| | Lines | Statements | Branches | Functions |
|---|---|---|---|---|
| **Sebelum** (`npm run test:coverage:sebelum`, 37 test) | 20,44% (202/988) | 19,26% | 21,19% | 20,31% |
| **Sesudah** (`npm run test:coverage`, 298 test) | **100%** (988/988) | **100%** (1116/1116) | **100%** (722/722) | **100%** (251/251) |

### Analisis bagian yang belum tercakup pada laporan awal

| Bagian kode | Coverage awal (lines) | Penyebab | Test yang ditambahkan |
|---|---|---|---|
| `ErrorMiddleware.js` | 0% | Pengubahan error database (23505, 23503, 23514, 22P02, 22007) menjadi respons HTTP belum diuji | 8 test |
| `AuthMiddleware.js` | 0% | Pemeriksaan token (tanpa token, palsu, kedaluwarsa, sudah logout, password diganti) dan hak akses per peran belum diuji | 10 test |
| `AuthService.js` | 19% | Registrasi, ganti password, edit profil, logout belum diuji | 25 test |
| `PesananService.js` | 44% | Pesan pet hotel dan pembatalan pesanan belum diuji | 9 test |
| `PetHotelService.js` | 0% | Ubah jadwal, hapus, dan hak akses data hotel belum diuji | 9 test |
| `MidtransClient.js` | 0% | Pemanggilan API Midtrans belum diuji; `fetch` di-mock dengan `vi.spyOn` | 15 test |
| `PembayaranQrisService.js` | 0% | Alur QRIS (buat QR, cek status, hentikan, webhook) belum diuji | 14 test |
| `Profil.js`, `User.js`, `Customer.js`, `PembatasPercobaan.js` | 4–53% | Validasi username, alamat, foto, akun, dan penguncian percobaan password belum diuji | 10 test |
| Fungsi `lihat()` & `lihatById()` di 7 service | 0% per fungsi | Fungsi daftar belum pernah dipanggil | 7 test |
| `PaketGroomingService.edit/hapus`, `LaporanService` (duplikat), `PembayaranService.bayar` (cabang awal) | 39–83% | Ditemukan pada laporan coverage putaran kedua | 12 test |
| Sisa cabang di semua file: validasi model (nilai bukan teks, batas panjang), konstruktor default `PembatasPercobaan`, jawaban Midtrans tidak lengkap/bukan JSON, QR lama dibayar saat diganti, QR dibayar setelah pesanan dibatalkan, dan sejenisnya | 96% lines / 84% branch | Ditemukan pada laporan coverage putaran ketiga | 55 test |
| 14 repository (`UserRepository`, `PembayaranRepository`, dll.) | 26–64% | Query SQL belum pernah dipanggil test. Modul database diganti `vi.mock`, lalu dicek SQL, parameter, dan hasilnya (ditemukan / null, ada baris berubah / tidak, kolom `password_diubah_at` belum ada) | 37 test |
| 11 controller | 69–91% | Handler HTTP belum dipanggil. Service diganti mock, lalu dicek status HTTP (200/201) dan isi respons | 43 test |
| `config/database.js` | 50% | Pilihan koneksi Supabase vs lokal, transaksi COMMIT/ROLLBACK belum diuji. Library `pg` diganti `vi.mock` | 7 test |
| `app.js` & routes | 95% | Halaman utama API, endpoint dengan token, endpoint publik Midtrans, dan 404 dipanggil lewat HTTP dengan database tiruan | (termasuk di baris controller) |

### Sisa yang belum tercakup
Tidak ada. Seluruh baris, statement, cabang (branch), dan fungsi di **semua file `src`** sudah dijalankan oleh test (100%), tanpa database sungguhan.
Laporan coverage dibuat dalam tiga putaran: analisis, tambah test, lalu ukur ulang sampai tidak ada bagian yang terlewat.

### Contoh fungsi regression test
Rumus durasi pet hotel pernah sengaja diubah dari `Math.ceil` (bulatkan ke atas) menjadi `Math.floor` (bulatkan ke bawah) untuk percobaan.
Hasilnya, `npm run test:vitest` langsung gagal di test `[Edge] tepat 24 jam = 1 hari, lebih 1 menit = dibulatkan 2 hari`.
Inilah yang dimaksud automated regression: perubahan yang merusak perhitungan biaya langsung ketahuan sebelum sampai ke pengguna.

## 5. Perintah

Dari folder `backend` (cukup Node.js 22.12+, tanpa database dan tanpa `.env`):

| Perintah | Isi |
|---|---|
| `npm test` | Semua unit test: Vitest (298) + test node:test yang sudah ada (`auth-password`, `whitebox-qris`: 45) |
| `npm run test:vitest` | Hanya Vitest |
| `npm run test:vitest:watch` | Vitest mode watch: test jalan ulang setiap file disimpan |
| `npm run test:coverage` | Vitest + laporan HTML di `backend/coverage/index.html` |
| `npm run test:coverage:sebelum` | Laporan awal (hanya `unit-modul7.test.js`) di `backend/coverage-sebelum/` |

## 6. Automated regression (tugas 4)

`.github/workflows/backend-test.yml` membuat GitHub menjalankan `npm test` dan `npm run test:coverage` **otomatis setiap push atau pull request**.
- Hasilnya ada di tab **Actions** repository: centang hijau berarti semua lulus, silang merah berarti ada yang gagal.
- Laporan coverage HTML bisa diunduh dari bagian **Artifacts** di halaman hasil run.

Folder `coverage/` dan `coverage-sebelum/` tidak di-commit (sudah ada di `.gitignore`) karena bisa dibuat ulang kapan saja.
