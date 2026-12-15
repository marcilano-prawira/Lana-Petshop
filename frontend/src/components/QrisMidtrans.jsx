import { useCallback, useEffect, useRef, useState } from 'react';
import { Notice } from './ui.jsx';
import useSisaWaktu from '../lib/useSisaWaktu.js';
import { rupiah } from '../lib/format.js';

const JEDA_CEK_MS = 5000;
const SIMULATOR_SANDBOX = 'https://simulator.sandbox.midtrans.com/v2/qris/index';

function HitungMundur({ sampai }) {
  const sisa = useSisaWaktu(sampai);
  const menit = Math.floor(sisa / 60000);
  const detik = Math.floor((sisa % 60000) / 1000);
  return (
    <span className={`qris__waktu ${sisa < 60000 ? 'qris__waktu--mepet' : ''}`} aria-live="off">
      {sisa > 0 ? `Berlaku ${menit}:${String(detik).padStart(2, '0')} lagi` : 'Waktu habis, memeriksa status…'}
    </span>
  );
}

// Pembayaran QRIS otomatis lewat Midtrans.
// Server menghitung total & membuat QRIS; halaman ini menampilkan QR lalu mengecek status tiap 5 detik.
export default function QrisMidtrans({ idPesanan, total, mode, apiAuth, onLunas }) {
  const [qris, setQris] = useState(null);
  const [memuat, setMemuat] = useState(true);
  const [membuat, setMembuat] = useState(false);
  const [error, setError] = useState('');
  const [tersalin, setTersalin] = useState(false);
  const selesai = useRef(false);

  const terapkan = useCallback((data) => {
    setQris(data);
    if (data?.status === 'LUNAS' && !selesai.current) {
      selesai.current = true;
      onLunas?.();
    }
  }, [onLunas]);

  const cek = useCallback(async () => {
    try {
      const r = await apiAuth(`/pembayaran/qris/${idPesanan}`);
      terapkan(r.data);
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, [apiAuth, idPesanan, terapkan]);

  // QRIS yang masih aktif ditampilkan lagi saat halaman dibuka ulang
  useEffect(() => {
    cek().finally(() => setMemuat(false));
  }, [cek]);

  // Cek status berkala selama QRIS menunggu dibayar (berhenti saat tab tidak terlihat)
  const menunggu = qris?.status === 'PENDING';
  useEffect(() => {
    if (!menunggu) return undefined;
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') cek();
    }, JEDA_CEK_MS);
    return () => clearInterval(t);
  }, [menunggu, cek]);

  const buat = async () => {
    if (membuat) return;
    setMembuat(true);
    setError('');
    try {
      const r = await apiAuth('/pembayaran/qris', { method: 'POST', body: { id_pesanan: idPesanan } });
      terapkan(r.data);
    } catch (err) {
      setError(err.message);
      if (err.status === 409) cek();
    } finally {
      setMembuat(false);
    }
  };

  const salin = async (teks) => {
    try {
      await navigator.clipboard.writeText(teks);
      setTersalin(true);
      setTimeout(() => setTersalin(false), 2000);
    } catch {
      setError('Gagal menyalin. Salin URL secara manual.');
    }
  };

  if (memuat) return <div className="langkah pesanan--skeleton" style={{ minHeight: 220 }} aria-busy="true" />;

  const kedaluwarsa = qris?.kedaluwarsa ? new Date(qris.kedaluwarsa).getTime() : null;

  return (
    <section className="langkah qris">
      <h2>Bayar dengan QRIS</h2>
      {error && <Notice tipe="error">{error}</Notice>}

      {menunggu ? (
        <div className="qris__isi">
          <div className="qris__kode">
            <img src={qris.qr_gambar} alt={`QRIS pembayaran pesanan #${idPesanan} sebesar ${rupiah(qris.total_harga)}`} />
          </div>
          <div className="qris__info">
            <small>Total yang dibayar</small>
            <strong className="qris__nominal">{rupiah(qris.total_harga)}</strong>
            {kedaluwarsa && <HitungMundur sampai={kedaluwarsa} />}
            <ol className="qris__langkah">
              <li>Buka DANA, GoPay, OVO, ShopeePay, atau m-banking.</li>
              <li>Pilih menu Scan/Bayar, lalu arahkan kamera ke kode QR.</li>
              <li>Pastikan nominal sesuai, lalu konfirmasi pembayaran.</li>
            </ol>
            <p className="qris__status" aria-live="polite">
              <span className="qris__titik" aria-hidden="true" /> Menunggu pembayaran… halaman ini akan berubah otomatis.
            </p>
            <button type="button" className="btn btn--ghost btn--kecil" onClick={cek}>Saya sudah bayar, cek sekarang</button>
          </div>
        </div>
      ) : qris?.status === 'BERMASALAH' ? (
        <Notice tipe="warning" judul="Pembayaran sedang diperiksa admin">
          QRIS sudah dibayar, tetapi nominalnya tidak sama dengan tagihan {rupiah(qris.total_harga)}. Admin akan memeriksa dan
          menghubungi Anda. Jangan membayar ulang sebelum ada kabar dari admin.
        </Notice>
      ) : (
        <div className="qris__mulai">
          {qris?.status === 'KEDALUWARSA' && <Notice tipe="warning">QRIS sebelumnya sudah kedaluwarsa. Buat QRIS baru untuk membayar.</Notice>}
          {qris?.status === 'GAGAL' && <Notice tipe="warning">QRIS sebelumnya dibatalkan. Buat QRIS baru untuk membayar.</Notice>}
          <p>
            Kode QRIS dibuat dengan nominal <strong>{rupiah(total)}</strong> dan bisa dibayar dari aplikasi e-wallet atau
            m-banking apa pun. Pembayaran langsung terverifikasi otomatis, tanpa perlu mengunggah bukti.
          </p>
          <button type="button" className="btn btn--primary" onClick={buat} disabled={membuat}>
            {membuat ? 'Membuat QRIS…' : qris ? 'Buat QRIS baru' : 'Tampilkan QRIS'}
          </button>
        </div>
      )}

      {mode === 'sandbox' && (
        <Notice tipe="info" judul="Mode uji coba (sandbox)">
          QRIS ini tidak bisa dibayar dengan uang sungguhan. Untuk mencoba, buka{' '}
          <a href={SIMULATOR_SANDBOX} target="_blank" rel="noreferrer">Simulator QRIS Midtrans</a>
          {menunggu && qris.qr_url_simulator ? (
            <>
              , lalu tempel URL gambar QR berikut:{' '}
              <button type="button" className="link-btn" onClick={() => salin(qris.qr_url_simulator)}>
                {tersalin ? 'URL tersalin ✓' : 'Salin URL QR'}
              </button>
            </>
          ) : '.'}
        </Notice>
      )}
    </section>
  );
}
