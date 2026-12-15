// Ikon garis (SVG) yang mengikuti warna teks di sekitarnya (currentColor),
// pengganti emoji agar warnanya selaras dengan tema. Bentuk ikon diadaptasi dari Lucide (lisensi ISC).
const PATH = {
  gunting: (
    <>
      <circle cx="6" cy="6" r="3" /><path d="M8.12 8.12 12 12" /><path d="M20 4 8.12 15.88" />
      <circle cx="6" cy="18" r="3" /><path d="M14.8 14.8 20 20" />
    </>
  ),
  rumah: (
    <>
      <path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8" />
      <path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    </>
  ),
  hotel: (
    <>
      <rect x="4" y="2" width="16" height="20" rx="2" /><path d="M10 22v-4a2 2 0 0 1 4 0v4" />
      <path d="M8 6h.01" /><path d="M12 6h.01" /><path d="M16 6h.01" />
      <path d="M8 10h.01" /><path d="M12 10h.01" /><path d="M16 10h.01" />
      <path d="M8 14h.01" /><path d="M12 14h.01" /><path d="M16 14h.01" />
    </>
  ),
  daftar: (
    <>
      <rect x="8" y="2" width="8" height="4" rx="1" />
      <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
      <path d="M12 11h4" /><path d="M12 16h4" /><path d="M8 11h.01" /><path d="M8 16h.01" />
    </>
  ),
  jejak: (
    <>
      <circle cx="11" cy="4" r="2" /><circle cx="18" cy="8" r="2" /><circle cx="20" cy="16" r="2" />
      <path d="M9 10a5 5 0 0 1 5 5v3.5a3.5 3.5 0 0 1-6.84 1.045Q6.52 17.48 4.46 16.84A3.5 3.5 0 0 1 5.5 10Z" />
    </>
  ),
  struk: (
    <>
      <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z" />
      <path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8" /><path d="M12 17.5v-11" />
    </>
  ),
  timer: (
    <>
      <path d="M10 2h4" /><path d="m12 14 3-3" /><circle cx="12" cy="14" r="8" />
    </>
  ),
  grafik: (
    <>
      <path d="M3 3v16a2 2 0 0 0 2 2h16" /><path d="M18 17V9" /><path d="M13 17V5" /><path d="M8 17v-3" />
    </>
  ),
  perbesar: (
    <>
      <circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /><path d="M11 8v6" /><path d="M8 11h6" />
    </>
  ),
  kamera: (
    <>
      <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" />
      <circle cx="12" cy="13" r="3" />
    </>
  ),
  jamPasir: (
    <>
      <path d="M5 22h14" /><path d="M5 2h14" />
      <path d="M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22" />
      <path d="M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2" />
    </>
  ),
  peringatan: (
    <>
      <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
      <path d="M12 9v4" /><path d="M12 17h.01" />
    </>
  ),
};

export default function Ikon({ nama, ukuran = 24, tebal = 2, className = '', judul }) {
  const isi = PATH[nama];
  if (!isi) return null;
  return (
    <svg
      className={`ikon ${className}`}
      width={ukuran}
      height={ukuran}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={tebal}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={judul ? 'img' : undefined}
      aria-label={judul}
      aria-hidden={judul ? undefined : 'true'}
      focusable="false"
    >
      {isi}
    </svg>
  );
}
