import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Avatar, Brand, Modal } from './ui.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import useSisaWaktu from '../lib/useSisaWaktu.js';
import { NAMA_ROLE, formatSisa } from '../lib/format.js';
import { SESSION_WARNING_MS } from '../config.js';
import useNotifikasiAdmin from '../lib/notifikasiAdmin.js';

const NAMA_APLIKASI = 'Lana Petshop';

// Angka di dalam bulatan merah (maks. "99+")
export function NotifBulat({ jumlah, label, className = '' }) {
  if (!jumlah) return null;
  return (
    <span className={`notif-bulat ${className}`} role="status" aria-label={label}>
      {jumlah > 99 ? '99+' : jumlah}
    </span>
  );
}

// Lonceng notifikasi admin di topbar: pembayaran menunggu verifikasi & pesanan yang perlu diproses
function LoncengAdmin({ notif }) {
  const [buka, setBuka] = useState(false);
  const wadah = useRef(null);
  const total = notif?.total ?? 0;

  useEffect(() => {
    if (!buka) return undefined;
    const tutupLuar = (e) => { if (!wadah.current?.contains(e.target)) setBuka(false); };
    const tutupEsc = (e) => { if (e.key === 'Escape') setBuka(false); };
    document.addEventListener('mousedown', tutupLuar);
    document.addEventListener('keydown', tutupEsc);
    return () => {
      document.removeEventListener('mousedown', tutupLuar);
      document.removeEventListener('keydown', tutupEsc);
    };
  }, [buka]);

  const item = [
    { n: notif?.pembayaran_menunggu ?? 0, teks: 'pembayaran menunggu verifikasi', to: '/admin/pembayaran' },
    { n: notif?.pesanan_perlu_diproses ?? 0, teks: 'pesanan sudah dibayar, perlu diproses', to: '/admin/pesanan?tab=diproses' },
  ].filter((i) => i.n > 0);

  return (
    <div className="lonceng" ref={wadah}>
      <button type="button" className="lonceng__tombol" aria-haspopup="true" aria-expanded={buka}
        aria-label={total ? `Notifikasi: ${total} perlu ditindaklanjuti` : 'Notifikasi: tidak ada'}
        onClick={() => setBuka((b) => !b)}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        <NotifBulat jumlah={total} label={`${total} perlu ditindaklanjuti`} className="notif-bulat--sudut" />
      </button>
      {buka && (
        <div className="lonceng__panel" role="menu">
          <strong className="lonceng__judul">Perlu ditindaklanjuti</strong>
          {item.length === 0 ? (
            <p className="lonceng__kosong">Semua beres. Tidak ada pembayaran atau pesanan yang menunggu.</p>
          ) : item.map((i) => (
            <Link key={i.to} to={i.to} role="menuitem" className="lonceng__item" onClick={() => setBuka(false)}>
              <NotifBulat jumlah={i.n} label={`${i.n} ${i.teks}`} />
              <span>{i.teks}</span>
              <span aria-hidden="true">→</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

// Kerangka halaman setelah login: topbar, timer sesi, banner peringatan.
export default function AppShell({ children, lebar = 1200 }) {
  const { user, sesi, keluar, profil, apiAuth } = useAuth();
  const sisa = useSisaWaktu(sesi.expiresAt);
  const hampirHabis = sisa <= SESSION_WARNING_MS;
  const notif = useNotifikasiAdmin(apiAuth, user.role === 'ADMIN');
  const [tanyaKeluar, setTanyaKeluar] = useState(false);

  // Jumlah notifikasi juga tampil di judul tab browser, mis. "(3) Lana Petshop"
  const total = notif?.total ?? 0;
  useEffect(() => {
    document.title = total ? `(${total}) ${NAMA_APLIKASI}` : NAMA_APLIKASI;
    return () => { document.title = NAMA_APLIKASI; };
  }, [total]);

  return (
    <div className="home">
      <header className="topbar">
        <Link to="/home" className="brand-link" aria-label="Ke beranda">
          <Brand />
        </Link>
        <div className="topbar__right">
          {user.role === 'ADMIN' && <LoncengAdmin notif={notif} />}
          <div className={`timer ${hampirHabis ? 'timer--warn' : ''}`} title="Sisa waktu sesi">
            <span className="timer__label">Sisa sesi</span>
            <span className="timer__value" role="timer">{formatSisa(sisa)}</span>
          </div>
          <div className="usercard">
            <Avatar foto={profil?.foto_profil} nama={user.nama || user.username} ukuran={40} />
            <div>
              <strong>{user.nama || user.username}</strong>
              <small>{NAMA_ROLE[user.role] || user.role}</small>
            </div>
          </div>
          <Link to="/profil" className="btn btn--ghost">
            Profil
          </Link>
          <button className="btn btn--ghost" onClick={() => setTanyaKeluar(true)}>
            Keluar
          </button>
        </div>
      </header>

      {hampirHabis && (
        <div className="banner-sesi" role="alert">
          Sesi Anda akan berakhir dalam <strong>{formatSisa(sisa)}</strong>. Selesaikan aktivitas Anda; setelah itu Anda
          akan diarahkan kembali ke halaman login.
        </div>
      )}

      <main className="home__main" style={{ maxWidth: lebar }}>{children}</main>

      {tanyaKeluar && (
        <Modal judul="Keluar dari akun?" onTutup={() => setTanyaKeluar(false)} lebar={440}>
          <p>Anda akan keluar dari akun <strong>{user.nama || user.username}</strong> dan perlu login kembali untuk melanjutkan.</p>
          <div className="modal__aksi">
            <button type="button" className="btn btn--ghost" onClick={() => setTanyaKeluar(false)}>Batal</button>
            <button
              type="button"
              className="btn btn--bahaya-solid"
              onClick={() => keluar({ tipe: 'success', teks: 'Anda telah keluar dari akun.' })}
            >
              Ya, keluar
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
