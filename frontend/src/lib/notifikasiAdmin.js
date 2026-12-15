import { useEffect, useSyncExternalStore } from 'react';

// Hitungan pekerjaan admin yang tertunda (dipakai lencana merah di topbar & beranda).
// Satu sumber data untuk semua komponen: diambil sekali, diperbarui tiap 20 detik,
// saat tab kembali aktif, dan setiap kali admin selesai memverifikasi / memperbarui progres.
const JEDA_MS = 20_000;

let data = null;          // { pembayaran_menunggu, pesanan_perlu_diproses, total }
let apiRef = null;
let pemakai = 0;
let timer = null;
let sedangAmbil = false;
const pendengar = new Set();

function umumkan() {
  pendengar.forEach((f) => f());
}

async function ambil() {
  if (!apiRef || sedangAmbil) return;
  sedangAmbil = true;
  try {
    const r = await apiRef('/notifikasi/admin');
    data = r.data ?? null;
    umumkan();
  } catch {
    // diam saja: lencana hanya pelengkap, halaman tetap bisa dipakai
  } finally {
    sedangAmbil = false;
  }
}

function saatTerlihat() {
  if (document.visibilityState === 'visible') ambil();
}

// Panggil setelah admin memverifikasi pembayaran / memperbarui progres agar lencana langsung berubah
export function segarkanNotifikasiAdmin() {
  ambil();
}

export default function useNotifikasiAdmin(apiAuth, aktif) {
  const nilai = useSyncExternalStore(
    (f) => { pendengar.add(f); return () => pendengar.delete(f); },
    () => data,
  );

  useEffect(() => {
    if (!aktif) return undefined;
    apiRef = apiAuth;
    pemakai += 1;
    if (pemakai === 1) {
      ambil();
      timer = setInterval(saatTerlihat, JEDA_MS);
      document.addEventListener('visibilitychange', saatTerlihat);
    }
    return () => {
      pemakai -= 1;
      if (pemakai === 0) {
        clearInterval(timer);
        document.removeEventListener('visibilitychange', saatTerlihat);
        timer = null;
        apiRef = null;
        data = null; // jangan bawa hitungan ke sesi/akun berikutnya
      }
    };
  }, [apiAuth, aktif]);

  return aktif ? nilai : null;
}
