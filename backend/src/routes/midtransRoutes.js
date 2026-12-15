import { Router } from 'express';
import { qrisController as q } from '../container.js';

// Endpoint publik untuk Midtrans (tanpa token login).
// Daftarkan URL ini di Dashboard Midtrans > Settings > Payment > Notification URL:
//   https://<domain-backend>/api/midtrans/notifikasi
const router = Router();
router.post('/notifikasi', q.notifikasi);

export default router;
