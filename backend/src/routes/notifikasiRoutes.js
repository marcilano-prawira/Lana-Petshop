import { Router } from 'express';
import { auth, notifikasiController as c } from '../container.js';

const router = Router();
router.get('/admin', auth.identifikasi, auth.izinkan('ADMIN'), c.admin);

export default router;
