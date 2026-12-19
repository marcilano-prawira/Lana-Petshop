import { defineConfig } from 'vitest/config';

// Konfigurasi Vitest untuk unit test Modul 7 (backend Lana Petshop)
export default defineConfig({
  test: {
    environment: 'node',
    // Hanya file di test/vitest. File *.test.mjs lain memakai node:test dan dijalankan terpisah.
    include: ['test/vitest/**/*.test.js'],
    // Nilai .env tiruan, supaya test tidak butuh file .env asli
    env: { JWT_SECRET: 'rahasia-unit-test', HOTEL_TARIF_PER_HARI: '75000' },
    // Setiap mock/spy dikembalikan seperti semula setelah tiap test
    restoreMocks: true,
    coverage: {
      provider: 'v8',
      include: ['src/models/**', 'src/services/**', 'src/middlewares/**', 'src/utils/**'],
      reporter: ['text', 'html'],
      reportsDirectory: 'coverage',
    },
  },
});
