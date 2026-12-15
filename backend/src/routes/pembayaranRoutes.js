import { Router } from 'express';
import { auth, pembayaranController as c, qrisController as q } from '../container.js';

const router = Router();
router.use(auth.identifikasi);

router.post('/', auth.izinkan('CUSTOMER'), c.bayar);                    // Customer (upload bukti manual)
router.get('/qris/info', q.info);                                       // Semua role: QRIS otomatis aktif?
router.post('/qris', auth.izinkan('CUSTOMER'), q.buat);                 // Customer: buat QRIS Midtrans
router.get('/qris/:idPesanan', auth.izinkan('CUSTOMER'), q.status);     // Customer: cek status QRIS
router.get('/', c.lihat);                                               // Admin: semua, Customer: miliknya
router.patch('/:id/verifikasi', auth.izinkan('ADMIN'), c.verifikasi);   // Admin

export default router;
