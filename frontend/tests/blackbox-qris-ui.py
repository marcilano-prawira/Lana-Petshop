# BLACK BOX TEST (UI) – halaman Bayar dengan QRIS Midtrans, lewat Google Chrome sungguhan.
# Butuh: backend+QRIS (:3000, Midtrans tiruan :4010) di balik Vite :5173, dan backend TANPA key (:3001) di balik Vite :5174.
import json, os, sys, time, urllib.request
from playwright.sync_api import sync_playwright

SS = sys.argv[1] if len(sys.argv) > 1 else "."
F1, F2, MT = "http://localhost:5173", "http://localhost:5174", "http://localhost:4010"
hasil = []

def api(m, p, tok=None, body=None, base="http://localhost:3000/api"):
    r = urllib.request.Request(base + p, method=m, data=json.dumps(body).encode() if body else None,
        headers={"content-type": "application/json", **({"authorization": "Bearer " + tok} if tok else {})})
    return json.loads(urllib.request.urlopen(r).read())
def mt(path): return json.loads(urllib.request.urlopen(MT + path).read())
def catat(id_, teknik, nama, harap, fn):
    try:
        aktual = fn() or "sesuai harapan"; st = "Sesuai"
    except Exception as e:
        aktual = str(e).splitlines()[0][:220]; st = "Tidak sesuai"
    hasil.append(dict(id=id_, teknik=teknik, nama=nama, harapan=harap, aktual=aktual, status=st))
    print(st.upper(), id_, nama, "|", aktual)

tok = api("POST", "/auth/login", body={"username": "budi", "password": "customer123"})["data"]["token"]
adm = api("POST", "/auth/login", body={"username": "admin", "password": "admin123"})["data"]["token"]
pesan = lambda lay="LYN0001": api("POST", "/pesanan/grooming", tok, {"id_pet": "PET0001", "id_layanan": lay})["data"]["id_pesanan"]

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get("CHROME_PATH", "/usr/bin/google-chrome"), args=["--no-sandbox"])
    def masuk(base=F1, user="budi", pw="customer123", w=1280, h=900):
        pg = b.new_page(viewport={"width": w, "height": h})
        pg.goto(base + "/login"); pg.fill("#username", user); pg.fill("#password", pw); pg.click("button[type=submit]")
        pg.wait_for_url(lambda u: "/login" not in u); return pg
    pg = masuk(); st = {}

    def ui01():
        st["id"] = pesan()
        pg.goto(f"{F1}/bayar/{st['id']}"); pg.wait_for_load_state("networkidle")
        assert pg.locator("input[name=cara][value=qris]").is_checked(), "pilihan QRIS tidak terpilih"
        pg.screenshot(path=f"{SS}/bb_ui01.png", full_page=True)
    catat("UI-01", "ECP", "QRIS aktif: pilihan cara bayar tampil, QRIS terpilih otomatis", "Pilihan QRIS otomatis & Upload bukti tampil; QRIS terpilih", ui01)

    def ui02():
        pg.get_by_role("button", name="Tampilkan QRIS").click(); pg.wait_for_selector(".qris__kode img")
        t = pg.inner_text(".qris__info").replace("\xa0", " ")
        assert "Rp 100.000" in t or "Rp100.000" in t, t[:80]
        assert "Berlaku 14:" in t or "Berlaku 15:" in t, "hitung mundur tidak tampil"
        pg.screenshot(path=f"{SS}/bb_ui02.png", full_page=True)
        return "QR, nominal Rp 100.000, dan hitung mundur ±15 menit tampil"
    catat("UI-02", "ECP", "Klik Tampilkan QRIS", "Gambar QR, nominal sesuai pesanan, dan hitung mundur tampil", ui02)

    def ui03():
        n = len(mt("/_daftar")); pg.reload(); pg.wait_for_selector(".qris__kode img")
        assert len(mt("/_daftar")) == n, "QR baru dibuat saat halaman dimuat ulang"
        return "QR yang sama tampil lagi, tidak membuat QR baru"
    catat("UI-03", "State", "Muat ulang halaman saat QR aktif", "QR yang sama tampil kembali", ui03)

    def ui04():
        order = mt("/_daftar")[-1]
        t0 = time.time(); mt(f"/_set/{order}/settlement")
        pg.wait_for_selector("text=Pembayaran QRIS berhasil", timeout=12000); d = round(time.time() - t0, 1)
        assert pg.get_by_text("Terverifikasi").first.is_visible()
        pg.screenshot(path=f"{SS}/bb_ui04.png", full_page=True)
        req = []; pg.on("request", lambda r: req.append(r.url) if "/pembayaran/qris/" in r.url else None)
        pg.wait_for_timeout(11000)
        assert not req, f"halaman masih mengecek status {len(req)}x setelah lunas"
        return f"notifikasi berhasil tampil {d} detik setelah dibayar; pengecekan berhenti"
    catat("UI-04", "State", "Pelanggan membayar QRIS", "Notifikasi berhasil ≤ 10 detik tanpa refresh, status Terverifikasi, polling berhenti", ui04)

    def ui05():
        idp = pesan(); pg.goto(f"{F1}/bayar/{idp}"); pg.get_by_role("button", name="Tampilkan QRIS").click(); pg.wait_for_selector(".qris__kode img")
        mt(f"/_set/{mt('/_daftar')[-1]}/expire")
        pg.wait_for_selector("text=sudah kedaluwarsa", timeout=12000)
        assert pg.get_by_role("button", name="Buat QRIS baru").is_visible()
        pg.screenshot(path=f"{SS}/bb_ui05.png", full_page=True)
        pg.get_by_role("button", name="Buat QRIS baru").click(); pg.wait_for_selector(".qris__kode img")
        return "pesan kedaluwarsa tampil, tombol Buat QRIS baru menghasilkan QR baru"
    catat("UI-05", "State", "QR kedaluwarsa saat halaman terbuka", "Pesan kedaluwarsa + tombol Buat QRIS baru", ui05)

    def ui06():
        idp = pesan(); mt("/_atur?charge=tolak")
        try:
            pg.goto(f"{F1}/bayar/{idp}"); pg.get_by_role("button", name="Tampilkan QRIS").click()
            pg.wait_for_selector(".qris .notice--error", timeout=8000)
            t = pg.inner_text(".qris .notice--error")
        finally:
            mt("/_atur?charge=ok")
        pg.screenshot(path=f"{SS}/bb_ui06.png", full_page=True)
        assert "Midtrans" in t, t
        return f"pesan error: “{t.strip()[:90]}”"
    catat("UI-06", "ECP", "Midtrans menolak pembuatan QRIS", "Pesan error jelas, halaman tidak rusak", ui06)

    def ui07():
        pg.get_by_text("Upload bukti transfer").click(); pg.wait_for_timeout(300)
        assert pg.locator("#bukti").count() == 1 and pg.locator(".qris").count() == 0
        return "form upload bukti tampil, bagian QRIS hilang"
    catat("UI-07", "ECP", "Beralih ke Upload bukti transfer", "Form upload bukti tampil, QRIS disembunyikan", ui07)

    def ui08():
        idp = pesan()
        m = api("POST", "/pembayaran", tok, {"id_pesanan": idp, "metode_pembayaran": "QRIS", "bukti_pembayaran": "data:image/jpeg;base64,/9j/AA=="})
        api("PATCH", f"/pembayaran/{m['data']['id_pembayaran']}/verifikasi", adm, {"status_pembayaran": "DITOLAK"})
        pg.goto(f"{F1}/bayar/{idp}"); pg.wait_for_load_state("networkidle")
        pg.screenshot(path=f"{SS}/bb_ui08.png", full_page=True)
        n = pg.locator(".notice--error", has_text="ditolak").count()
        assert n > 0, "peringatan 'Pembayaran sebelumnya ditolak admin' tidak tampil di mode QRIS (hanya judul kecil 'Bukti sebelumnya (ditolak)' di bagian bawah)"
    catat("UI-08", "State", "Pembayaran manual sebelumnya DITOLAK, mode QRIS terpilih", "Pelanggan diberi tahu pembayaran sebelumnya ditolak", ui08)

    def ui09():
        p2 = masuk(F2); idp = pesan(); p2.goto(f"{F2}/bayar/{idp}"); p2.wait_for_load_state("networkidle")
        p2.screenshot(path=f"{SS}/bb_ui09.png", full_page=True)
        assert p2.locator("input[name=cara]").count() == 0 and p2.locator("#bukti").count() == 1
        return "pilihan QRIS tidak tampil, langsung form upload bukti"
    catat("UI-09", "ECP", "Backend tanpa MIDTRANS_SERVER_KEY", "Pilihan QRIS tidak tampil, form upload bukti langsung tampil", ui09)

    def ui10():
        a = masuk(user="admin", pw="admin123"); a.goto(F1 + "/admin/pembayaran"); a.wait_for_load_state("networkidle")
        a.get_by_role("tab", name="Semua").click(); a.wait_for_timeout(500)
        baris = a.locator("tr", has_text=st["id"])
        assert baris.get_by_text("Otomatis").is_visible()
        baris.get_by_role("button", name="Lihat").click(); a.wait_for_timeout(500)
        a.screenshot(path=f"{SS}/bb_ui10.png")
        assert a.get_by_role("button", name="Terima pembayaran").count() == 0
        return "label Otomatis tampil, tidak ada tombol verifikasi"
    catat("UI-10", "ECP", "Admin melihat pembayaran QRIS", "Label Otomatis, tanpa tombol Terima/Tolak", ui10)

    def ui11():
        # styles.css mengunci body min-width 1024px ("aplikasi untuk desktop"), jadi batas bawah yang didukung = 1024 px
        m = masuk(w=1024, h=700); idp = pesan(); m.goto(f"{F1}/bayar/{idp}")
        m.get_by_role("button", name="Tampilkan QRIS").click(); m.wait_for_selector(".qris__kode img")
        lebar = m.evaluate("[document.documentElement.scrollWidth, window.innerWidth]")
        kotak = m.locator(".qris__kode img").bounding_box()
        m.screenshot(path=f"{SS}/bb_ui11.png", full_page=True)
        assert lebar[0] <= lebar[1], f"halaman bisa digeser ke samping ({lebar[0]} > {lebar[1]} px)"
        assert kotak["width"] >= 200, f"QR terlalu kecil ({kotak['width']:.0f} px)"
        return f"tidak ada scroll samping, QR {kotak['width']:.0f} px"
    catat("UI-11", "BVA", "Lebar layar minimum yang didukung aplikasi (1024 px)", "QR utuh ≥ 200 px, tidak ada scroll ke samping", ui11)

    def ui12():
        idp = pesan("LYN0003"); pg.goto(f"{F1}/bayar/{idp}")
        pg.get_by_role("button", name="Tampilkan QRIS").click(); pg.wait_for_selector(".qris__kode img")
        mt(f"/_bayar/{mt('/_daftar')[-1]}/45000")
        pg.wait_for_selector("text=Pembayaran sedang diperiksa admin", timeout=12000)
        assert pg.get_by_role("button", name="Buat QRIS baru").count() == 0, "tombol buat QR baru masih tampil"
        pg.screenshot(path=f"{SS}/bb_ui12.png", full_page=True)
        return "pesan 'sedang diperiksa admin' tampil, tidak ada tombol bayar ulang"
    catat("UI-12", "State", "Pelanggan membayar dengan nominal berbeda", "Pesan diperiksa admin, tidak bisa membuat QR baru", ui12)
    b.close()

json.dump(hasil, open(f"{SS}/hasil_ui.json", "w"), ensure_ascii=False, indent=1)
