import { useEffect, useRef } from 'react';
import { Notice } from './ui.jsx';
import { formatTanggalJam } from '../lib/format.js';

const waktu = (r) => {
  const t = new Date(r.updated_at).getTime();
  return Number.isFinite(t) ? t : 0;
};
const kunci = (r, i) => String(r.id_progress ?? `${r.status_progress}-${i}`);
const sama = (teks, kata) => String(teks ?? '').trim().toLowerCase() === kata;

// Server mengirim riwayat dari yang TERBARU. Alur layanan harus terbaca dari awal (atas) sampai terbaru (bawah),
// jadi urutannya dibalik di sini. Diurutkan berdasarkan waktu (lalu id) agar tidak bergantung pada urutan dari server.
export function urutkanKronologis(riwayat) {
  return [...riwayat].sort(
    (a, b) => waktu(a) - waktu(b) || String(a.id_progress ?? '').localeCompare(String(b.id_progress ?? ''), 'en', { numeric: true })
  );
}

// Alur sudah berakhir (Selesai / Dibatalkan) atau masih berjalan.
export function keadaanAlur(urut) {
  const akhir = urut[urut.length - 1];
  if (!akhir) return { selesai: false, batal: false, berjalan: true };
  const batal = akhir.status_pesanan === 'DIBATALKAN' || sama(akhir.status_progress, 'dibatalkan');
  const selesai = !batal && (akhir.status_pesanan === 'SELESAI' || sama(akhir.status_progress, 'selesai'));
  return { selesai, batal, berjalan: !selesai && !batal };
}

/**
 * Riwayat progres layanan sebagai ALUR dari atas ke bawah:
 *   langkah paling awal (mis. Menunggu Pembayaran)  ->  ...  ->  langkah terkini  ->  "Selesai" (belum tercapai)
 * Saat admin menambah progres, garis mengalir turun ke langkah baru dan titik aktif ikut berpindah ke bawah.
 * state: { status: 'loading' | 'ok' | 'error', riwayat: [], pesan? }
 */
export default function Linimasa({ state }) {
  const dilihat = useRef(null); // id langkah yang sudah pernah tampil (null = belum pernah memuat)
  const akhirRef = useRef(null);

  const urut = state?.status === 'ok' ? urutkanKronologis(state.riwayat) : [];
  const ids = urut.map(kunci);
  // Langkah baru = yang belum ada pada tampilan sebelumnya. Saat pertama kali dimuat tidak ada yang dianimasikan.
  const baru = new Set(dilihat.current ? ids.filter((k) => !dilihat.current.has(k)) : []);

  useEffect(() => {
    if (state?.status !== 'ok') return;
    const adaBaru = dilihat.current !== null && ids.some((k) => !dilihat.current.has(k));
    dilihat.current = new Set(ids);
    if (adaBaru) akhirRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  });

  if (!state || state.status === 'loading') return <p className="linimasa__info" aria-busy="true">Memuat progres…</p>;
  if (state.status === 'error') return <Notice tipe="error">Gagal memuat progres: {state.pesan}</Notice>;
  if (urut.length === 0) return <p className="linimasa__info">Belum ada catatan progres.</p>;

  const { selesai, batal, berjalan } = keadaanAlur(urut);

  return (
    <ol className="linimasa" aria-label="Alur progres layanan">
      {urut.map((r, i) => {
        const terakhir = i === urut.length - 1;
        const kelas = [
          'linimasa__langkah',
          terakhir ? 'linimasa__terkini' : 'linimasa__lewat',
          terakhir && selesai ? 'linimasa__tuntas' : '',
          terakhir && batal ? 'linimasa__batal' : '',
          !terakhir || berjalan ? 'linimasa__ada-lanjut' : '',
          baru.has(ids[i]) ? 'linimasa__baru' : '',
        ].filter(Boolean).join(' ');
        const d = new Date(r.updated_at);
        const ikon = terakhir ? (batal ? '✕' : selesai ? '✓' : '') : '✓';
        return (
          <li key={ids[i]} ref={terakhir ? akhirRef : undefined} className={kelas} aria-current={terakhir ? 'step' : undefined}>
            <span className="linimasa__titik" aria-hidden="true">{ikon}</span>
            <div className="linimasa__isi">
              <strong>{r.status_progress}</strong>
              {r.keterangan && <span>{r.keterangan}</span>}
              <time dateTime={Number.isNaN(d.getTime()) ? undefined : d.toISOString()}>{formatTanggalJam(r.updated_at)}</time>
            </div>
          </li>
        );
      })}
      {berjalan && (
        <li className="linimasa__langkah linimasa__nanti">
          <span className="linimasa__titik" aria-hidden="true" />
          <div className="linimasa__isi">
            <strong>Selesai</strong>
            <span>Menunggu layanan selesai diproses.</span>
            <span className="sr-only">(langkah berikutnya, belum tercapai)</span>
          </div>
        </li>
      )}
    </ol>
  );
}
