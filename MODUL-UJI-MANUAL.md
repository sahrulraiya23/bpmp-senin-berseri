# Modul Uji Manual Lengkap (Semua Fitur) — "Senin Berseri" BPMP Sultra
**Aplikasi:** Sistem Presensi Digital, Kurasi LPTI, & E-Sertifikat ASN  
**Instansi:** BPMP Provinsi Sulawesi Tenggara (Kemendikdasmen)  
**Cakupan:** Seluruh fitur Publik, Pegawai (ASN), Admin Kepegawaian, Layar QR Aula, Multi-Event, Sertifikat, dan Superadmin

---

## 1. Persiapan & Akun Uji Bawaan

1. Jalankan server lokal (`http://localhost:3000`):
   ```bash
   npm start
   ```
2. Siapkan:
   - Browser normal untuk **Admin Kepegawaian / Superadmin** dan jendela **Incognito** untuk **Pegawai ASN / Publik** (atau 2 browser berbeda).
   - 1 berkas PDF contoh (`contoh-lpti.pdf`), 1 berkas gambar non-PDF (`bukan-pdf.jpg`), dan 1 berkas template sertifikat (`.png`/`.jpg`/`.pdf`) untuk uji unggah template.

### Kredensial Bawaan Database SQLite Lokal

| Peran | URL Login | Username / NIP | Kata Sandi Default | Hak Akses |
| :--- | :--- | :--- | :--- | :--- |
| **Superadmin** | `/admin/login` | `superadmin` | `Bpmp2026!` *(atau `.env` `SUPERADMIN_PASSWORD`)* | Semua fitur, akun admin, audit log, hapus data, pembatalan LPTI, backup |
| **Admin Kepegawaian** | `/admin/login` | `admin` | `Bpmp2026!` *(atau `.env` `ADMIN_PASSWORD`)* | Operasional kegiatan, QR Aula, rekap, kurasi/verifikasi LPTI, sertifikat |
| **Pegawai ASN 1** | `/login` | `199508232024011001` | `bpmp123` | Portal Mandiri ASN (Muhammad Saharullah Raiya) |
| **Pegawai ASN 2** | `/login` | `199703142024021002` | `bpmp123` | Portal Mandiri ASN (M. Rafli) |
| **Pegawai ASN 3** | `/login` | `199811052024031003` | `bpmp123` | Portal Mandiri ASN (User Testing) |

> **Catatan:** Pegawai hasil impor data awal memakai kata sandi bawaan `Bpmp2026!`. Salah memasukkan sandi 5 kali beruntun memicu penguncian login sementara (rate limiter).

---

## 2. Modul Fitur Publik, Beranda, Navbar, Aksesibilitas & Verifikasi Sertifikat

### F-PUB-01 — Beranda Peka Peran & Statistik Dinamis (`/`)
- [ ] **Pengunjung (belum login):** Buka `/` → hanya ada **1 tombol utama** `Buka Portal Mandiri Pegawai (ASN)` dan tautan sekunder teks `Cek Keaslian Sertifikat`.
- [ ] **Tanpa tautan Layar Aula:** Pastikan tidak ada tombol atau kartu `Layar Aula Proyektor` / `/proyektor` di Beranda baik bagi tamu, ASN, maupun admin.
- [ ] **Admin/Superadmin di Beranda:** Setelah login di `/admin/login`, buka `/` → tombol utama berubah menjadi `Buka Dashboard Kepegawaian`, dengan tautan sekunder tenang `Portal ASN` dan `Cek Keaslian Sertifikat`.
- [ ] **Statistik Nyata:** Baris status menampilkan `N Pegawai ASN Terdaftar` (angkanya sama persis dengan Dashboard Admin & Superadmin), `Kegiatan Aktif: N`, dan lencana `Sistem Online` hanya muncul bila server/SQLite sehat (hilang bila server dimatikan).
- [ ] **Pencarian Cepat Sertifikat di Beranda:** Masukkan ID kredensial 12 karakter (mis. dari uji F-PUB-03) pada kotak pencarian cepat → langsung mengarah ke `/sertifikat/:id`.

### F-PUB-02 — Navbar Dua Tingkat, Ukuran Huruf & Aksesibilitas Global
- [ ] **Struktur Tingkat 1 (`#0A2240`, min tinggi `72px`):** Logo + `Kemendikdasmen` (18px tebal) + `BPMP Provinsi Sulawesi Tenggara` (13px `#CFE3F7`) tanpa titik `•` di sebelah logo; klik blok logo menuju `/`.
- [ ] **Struktur Tingkat 2 (`#11458A`, min tinggi `52px`):** Menu `Beranda`, `Portal ASN`, `Cek Sertifikat`. Saat login kepegawaian/superadmin bertambah `Layar QR Aula` dan `Dashboard Kepegawaian`.
- [ ] **Halaman Aktif Otomatis:** Garis emas `3px` + teks tebal berpindah otomatis sesuai rute (`/`, `/login` atau `/pegawai`, `/sertifikat`, `/admin`).
- [ ] **Ukuran Huruf `A- A A+`:** Awal mula terpilih **`A`** (18px, latar putih teks `#0A2240`). Klik `A-` (16px) dan `A+` (21px) → seluruh navbar & halaman membesar, tersimpan saat refresh, dan bila nilai di `localStorage` rusak/tidak valid kembali ke `A`.
- [ ] **Modal Butuh Bantuan?:** Klik tombol outline `Butuh bantuan?` → muncul modal panduan & informasi kontak WhatsApp sesuai pengaturan di Admin.
- [ ] **Akun & Tombol Keluar:** Saat login, kanan atas menampilkan nama (1 baris elipsis max `220px`) + peran 13px di bawahnya + tombol outline **Keluar** yang selalu terlihat; saat klik **Keluar**, berganti kembali menjadi tautan **Admin**.
- [ ] **Responsif Semua Lebar (`1920`, `1440`, `1280`, `1024`, `768`, `360px`):** Tidak ada scroll horizontal pada `A-`/`A`/`A+`. Di `< 1200px`, menu ringkas ke tombol **Menu** (di `< 576px` subjudul instansi disembunyikan); urutan collapse: Menu → `A- A A+` → `Butuh bantuan?` → Akun → `Keluar`.
- [ ] **Navigasi Keyboard & Kontras:** Tekan `Tab`/`Shift+Tab` → outline fokus emas `3px` terlihat jelas di semua tombol dan tautan.

### F-PUB-03 — Verifikasi Publik E-Sertifikat (`/sertifikat`, `/sertifikat/:id`, `/verify/:id`, `/cek-sertifikat/:token`)
- [ ] **Sertifikat Valid:** Cari ID kredensial 12 karakter valid → menampilkan status **Valid**, nama penerima, judul kegiatan, tanggal/JP, tanda tangan digital ECDSA, tombol lihat/unduh PDF, dan **tidak menampilkan NIP**.
- [ ] **Sertifikat Tidak Ditemukan:** Cari kode acak tidak valid → menampilkan pesan tidak ditemukan yang seragam (anti-enumerasi).
- [ ] **Sertifikat Dicabut (*Revoked*):** Uji cek ID sertifikat yang sudah dicabut oleh Superadmin → menampilkan status **Dicabut**, tanggal pencabutan, dan alasan pencabutan resmi, tanpa tautan unduh PDF aktif.

### F-PUB-04 — PWA (Progressive Web App)
- [ ] Buka aplikasi di Chrome desktop/Android → periksa `manifest.json` terbaca, ikon aplikasi valid, dan halaman tetap menampilkan fallback UI rapi tanpa error konsol fatal.

---

## 3. Modul Fitur Pegawai (ASN)

### F-ASN-01 — Autentikasi, Keamanan Akun & Sesi (`/login`, `/pegawai`)
- [ ] **Login NIP 18 Digit:** Coba login dengan NIP/sandi salah → gagal dengan pesan generik (tidak membocorkan apakah NIP ada).
- [ ] **Rate Limiter:** Gagal login 5 kali berturut-turut → sistem menolak percobaan ke-6 sementara (`429`).
- [ ] **Lupa Kata Sandi:** Klik tautan *Lupa kata sandi?* → menampilkan panduan resmi menghubungi admin kepegawaian.
- [ ] **Wajib Ganti Kata Sandi Login Pertama:** Login memakai password bawaan (`bpmp123` / password sementara reset) → muncul modal wajib ganti sandi; tolak jika panjang < 8 atau sama dengan NIP; berhasil dengan kata sandi kuat (mis. `SultraAman#2026`).
- [ ] **Pemantau Sesi:** Saat sesi aktif, fungsi perpanjangan sesi (`/api/auth/refresh-session`) dapat memperpanjang waktu sesi tanpa keluar paksa.
- [ ] **Batasan Hak Akses ASN:** Dalam keadaan login sebagai ASN, akses ke `/proyektor`, `/proyektor.html`, `/api/qr/current`, `/admin`, dan `/superadmin` harus ditolak (`401`/`403`).

### F-ASN-02 — Langkah 1: Presensi Dynamic QR & Pemindai Kamera (`/pegawai`)
- [ ] **Di Luar Jadwal (`Belum Dimulai` / `Selesai`):** Coba kirim presensi saat acara belum dibuka atau sudah ditutup → ditolak server (`423`) dengan keterangan jam WITA / alasan penutupan.
- [ ] **Modal Pemindai Kamera HP:** Klik **Catat Kehadiran** → bingkai kamera besar tampil dengan petunjuk **`Arahkan ke kode di layar`**, tombol **Nyalakan Senter** (untuk kamera HP yang mendukung flash), tombol **Ganti Kamera** (depan/belakang), serta opsi fallback **Foto QR dengan Kamera HP** dan **Ketik Kode dari Layar Aula**.
- [ ] **Tolak QR Lama:** Foto QR saat berlangsung, tunggu >40 detik (melewati rotasi 30 detik + toleransi 10 detik), pindai/kirim kode lama → ditolak server (`400`).
- [ ] **Kode Ketik Manual:** Masukkan 6 karakter kode di bawah QR pada layar proyektor (dengan atau tanpa `LPTI-`) → presensi sukses dicatat (`attended: true`).
- [ ] **Idempoten:** Kirim/pindai ulang token aktif untuk acara yang sama → tercatat sudah hadir sebelumnya (tidak menggandakan data kehadiran).

### F-ASN-03 — Langkah 2 & 3: Unggah PDF LPTI, Revisi, & Unduh E-Sertifikat
- [ ] **Syarat Wajib Hadir:** Uji akun ASN yang belum presensi → tombol/endpoint unggah LPTI menolak pengunggahan (`Anda belum melakukan Presensi Kehadiran`).
- [ ] **Validasi Berkas PDF:** Coba unggah `bukan-pdf.jpg` → ditolak; unggah `contoh-lpti.pdf` → sukses, status menjadi **Menunggu Kurasi (`pending`)**.
- [ ] **Alur Revisi:** Setelah Admin Kepegawaian memberi status revisi beserta catatan, catatan revisi tampil di portal pegawai; unggah ulang PDF perbaikan → status kembali ke antrean kurasi (`pending`) dengan versi bertambah.
- [ ] **Unduh E-Sertifikat:** Sebelum disetujui, Langkah 3 menampilkan status terkunci; setelah LPTI berstatus disetujui (`approved`), tombol **Unduh E-Sertifikat PDF** aktif dan berkas PDF resmi terunduh lengkap dengan QR verifikasi.

### F-ASN-04 — Jadwal Mendatang, Kalender `.ics`, & Portal Riwayat Multi-Event
- [ ] **Tab Akan Datang (`/pegawai`):** Menampilkan daftar kegiatan pelatihan mendatang; klik tombol **Tambah ke Kalender (.ics)** → berkas `.ics` terunduh dan dapat dibuka aplikasi kalender.
- [ ] **Tab Riwayat Saya & Halaman `/peserta/riwayat`:** Menampilkan seluruh riwayat kegiatan khusus pegawai yang login, filter berdasarkan tahun, akumulasi JP (`X dari 20 JP tahun ini`), dan tombol **Unduh Rekap JP (PDF)**.
- [ ] **Detail Kegiatan Peserta (`/peserta/kegiatan/:id`):** Klik detail 1 kegiatan → melihat daftar kehadiran per sesi, riwayat timeline LPTI versi demi versi, status kelayakan sertifikat, serta unggah/unduh LPTI khusus kegiatan tersebut.

---

## 4. Modul Fitur Admin Kepegawaian & Layar QR Aula

### F-KEP-01 — Login Admin, Batas Wewenang RBAC, & Pengaturan Dasar (`/admin/login`, `/admin`)
- [ ] **Login Kepegawaian:** Login di `/admin/login` sebagai `admin` → otomatis masuk ke `/admin`.
- [ ] **Ganti Kata Sandi Mandiri Admin:** Uji fitur ganti kata sandi admin sendiri → dapat masuk dengan sandi baru.
- [ ] **Pemblokiran Hak Eksklusif Superadmin:** Dalam sesi `admin` (`kepegawaian`), pastikan akses ke `/superadmin`, `/admin/audit-log`, `/api/admins`, `DELETE /api/employees/:id`, `DELETE /api/events/:id`, reset password pegawai, pembatalan persetujuan LPTI (`cancel-approval`), dan ekspor backup penuh ditolak **`403 Forbidden`**.
- [ ] **Diagnostik Sistem (`/api/admin/diagnostik`):** Admin terotentikasi dapat membaca status SQLite lokal dan folder penyimpanan.
- [ ] **Pengaturan Bantuan WhatsApp:** Ubah nomor WhatsApp, nama kontak, dan jam layanan di modal Pengaturan Bantuan → verifikasi perubahan langsung tampil pada modal **Butuh bantuan?** di semua halaman.

### F-KEP-02 — Manajemen Event, Jadwal WITA, & Data Pegawai (`/admin`, `/admin/kegiatan`, `/admin/pegawai/:id`)
- [ ] **KPI Interaktif & Pencarian:** Klik kartu KPI (Total ASN, Hadir, LPTI Menunggu, Sertifikat Terbit) → tabel memfilter data dengan tepat; uji kotak pencarian nama/NIP.
- [ ] **Tambah & Edit Event:** Buat kegiatan baru (judul, JP, kategori, jadwal, lokasi, jam mulai & jam selesai WITA) dan aktifkan → banner kegiatan hari ini di `/admin` dan beranda langsung diperbarui.
- [ ] **Override Status Presensi:** Uji tombol **Mulai Sekarang**, **Tutup Presensi**, dan **Jeda Presensi** → status acara berubah instan tanpa menunggu jam.
- [ ] **Multi-Kegiatan & Sesi (`/admin/kegiatan`):** Tambah kegiatan multi-event, atur aturan wajib LPTI / minimal sesi hadir, tambah dan hapus sesi kegiatan.
- [ ] **Kelola Pegawai:** Tambah 1 pegawai baru dan ubah jabatan/pangkat pegawai; buka `/admin/pegawai/:id` untuk melihat rekam jejak riwayat lengkap pegawai tersebut.

### F-KEP-03 — Layar QR Aula Proyektor (`/proyektor`, `/qr`)
- [ ] **Keamanan Akses:** Buka `/proyektor`, `/proyektor.html`, `/qr`, dan `/api/qr/current` dari tab Incognito (tanpa login) → dialihkan ke `/admin/login?redirect=%2Fproyektor`, API menolak `401`.
- [ ] **Keadaan 1 — Belum Dimulai:** Atur jam mulai 10 menit ke depan → `/proyektor` menampilkan hitung mundur besar & `Presensi dibuka pukul HH.MM WITA`; pastikan di DOM & tab Network **tidak ada token maupun gambar QR** (`423`).
- [ ] **Keadaan 2 — Berlangsung:** Klik *Mulai Sekarang* → tanpa muat ulang, `/proyektor` menampilkan:
  - Latar `#0A2240`, kartu putih tengah dengan QR **SVG tajam** hitam di atas putih ukuran minimal `60vh` (tanpa logo di tengah).
  - Judul kegiatan, jadwal, jam, lokasi, dan waktu server WITA di bagian atas.
  - Kode ketik manual besar monospace dikelompokkan (`LPTI - XXX XXX`) di bawah QR.
  - 3 langkah besar di samping: `1. Buka Portal ASN di HP Anda`, `2. Tekan Catat Kehadiran`, `3. Arahkan kamera ke kode ini`.
  - Bar hitung mundur emas `#F2A900` *"Kode diperbarui dalam N detik"* & penghitung `"Sudah hadir X dari Y"`.
- [ ] **Keadaan 3 — Ditutup:** Gerakkan mouse di `/proyektor`, klik **Tutup Presensi** → berubah otomatis ke `"Presensi sudah ditutup"`.
- [ ] **Keandalan Proyektor:**
  - Diamkan mouse >4 detik → tombol kontrol & kursor menghilang; gerakkan mouse → muncul kembali.
  - Uji tombol **Layar Penuh**, status **Wake Lock aktif**, dan simulasi putus koneksi >35 detik → QR lama terhapus dan tampil `"Menyambung kembali..."`; saat online kembali QR baru otomatis muncul.
  - Periksa keterbacaan di **1920x1080 (16:9)**, **1280x800 (16:10)**, dan **1024x768 (4:3)**.

### F-KEP-04 — Kode Pemasangan Proyektor 6 Digit Sekali Pakai (`/admin` → Tab QR Aula)
- [ ] **Buat Kode 6 Digit:** Di tab QR Aula `/admin`, isi label lokasi (mis. `Proyektor Auditorium`) dan klik **Buat Kode 6 Digit** → tampil 6 angka berlaku 15 menit.
- [ ] **Pasang Perangkat:** Di jendela Incognito buka `/admin/login?redirect=%2Fproyektor`, masukkan kode 6 digit di panel *Pemasangan Perangkat Proyektor Aula* → langsung membuka `/proyektor` hanya dengan tombol *Layar Penuh* (tanpa tombol *Tutup Presensi* / *Dashboard*).
- [ ] **Sekali Pakai & Terisolasi:** Coba pakai ulang kode yang sama → ditolak; coba akses `/api/admins` dari sesi perangkat proyektor → ditolak.
- [ ] **Cabut Akses:** Klik **Cabut** pada daftar perangkat terpasang di `/admin` → layar proyektor di perangkat tersebut otomatis terputus (`401`).

### F-KEP-05 — Kurasi LPTI, Rekap Presensi, Ekspor, & Kustomisasi Sertifikat
- [ ] **Klaim & Antrean (`/admin/verifikasi-lpti` & `/admin`):** Uji tombol **Ambil Berkas Berikutnya** (klaim otomatis 15 menit), perpanjang klaim, dan lepas klaim.
- [ ] **Revisi & Setujui:** Uji tombol **Revisi** tanpa catatan (ditolak), kirim revisi dengan alasan, lalu **Setujui** PDF perbaikan → nomor sertifikat terbit otomatis.
- [ ] **Optimistic Locking:** Buka 2 tab verifikator untuk pegawai yang sama, setujui dari tab 1, lalu coba setujui dari tab 2 → tab 2 menerima peringatan konflik (`409`).
- [ ] **Bulk Actions:** Centang 2+ pegawai dengan LPTI `pending` → uji **Setujui LPTI Terpilih** dan **Terbitkan Sertifikat Terpilih**.
- [ ] **Riwayat Timeline LPTI:** Buka detail timeline LPTI pegawai → seluruh histori unggah, klaim, revisi, dan persetujuan tercatat berurutan (`append-only`).
- [ ] **Rekap & Ekspor (`/admin/rekap-presensi` & `/admin`):** Uji filter tab status, tombol **Ekspor Excel (CSV)**, dan tombol **Ekspor / Cetak PDF** berkop instansi.
- [ ] **Kustomisasi Template Sertifikat:** Buka modal Template Sertifikat → unggah template custom (`.png`/`.jpg`/`.pdf`), geser koordinat X/Y Nama, Nomor, dan posisi QR, lalu klik **Preview Sample PDF** → verifikasi tata letak sesuai sebelum menyimpan atau menghapus kembali ke desain default.

---

## 5. Modul Fitur Superadmin

### F-SA-01 — Konsol Superadmin & Manajemen Akun Admin (`/superadmin`)
- [ ] **Login & Statistik:** Login sebagai `superadmin` → masuk ke `/superadmin`; periksa KPI Total Pegawai ASN (harus identik dengan `/` dan `/admin`) serta grafik Donut ApexCharts distribusi kehadiran & LPTI.
- [ ] **Tambah Akun Staf Kepegawaian:** Buat akun staf baru (mis. username `staf_uji`) → sistem menghasilkan sandi sekali pakai; uji login staf baru tersebut.
- [ ] **Edit, Reset Sandi, & Nonaktifkan Akun:** Ubah nama/peran staf, reset sandi staf, nonaktifkan staf (pastikan staf nonaktif ditolak login `403`), lalu aktifkan lagi atau hapus akun staf uji tersebut.
- [ ] **Proteksi Superadmin Terakhir:** Coba nonaktifkan atau hapus satu-satunya akun `superadmin` aktif → sistem menolak mutlak.

### F-SA-02 — Hak Eksklusif Superadmin, Audit Log, Backup, & Reset Pengujian
- [ ] **Reset Sandi Pegawai:** Reset kata sandi salah satu pegawai dari `/superadmin` → dapatkan sandi acak sementara dan uji login pegawai memakai sandi sementara tersebut.
- [ ] **Pembatalan Persetujuan LPTI:** Pilih pegawai dengan LPTI sudah `approved`, klik batalkan persetujuan → wajib ditolak jika alasan kosong/<5 karakter; setelah diisi alasan jelas, status LPTI kembali ke antrean kurasi.
- [ ] **Pencabutan Sertifikat Resmi:** Cabut sertifikat tertentu beserta alasannya → cek ulang di `/sertifikat/:id` bahwa statusnya berubah menjadi **Dicabut**.
- [ ] **Hapus Pegawai & Hapus Event:** Uji penghapusan data pegawai uji dan kegiatan uji dari `/superadmin`.
- [ ] **Audit Log (`/admin/audit-log`):** Buka Audit Log dan filter berdasarkan aktor/aksi/tanggal → pastikan semua aktivitas penting (ubah status presensi, tambah/reset admin, reset sandi pegawai, pembatalan LPTI, pembuatan/pencabutan perangkat proyektor) tercatat tanpa plaintext password; uji tombol **Ekspor Log CSV**.
- [ ] **Ekspor Backup Data:** Klik **Backup / Ekspor Data JSON** → berkas `BACKUP_SENIN_BERSERI_*.json` terunduh utuh.
- [ ] **Uji Sertifikat Dummy (`/admin/uji-sertifikat`):** Buka halaman uji sertifikat dummy untuk melihat variasi data dummy valid/revoked (hanya untuk pengujian).
- [ ] **Reset Data Pengujian:** Cek fitur reset data (hanya jika benar-benar menguji lingkungan dev/testing) → sistem mewajibkan konfirmasi pengetikan `"RESET DATA"` sebelum eksekusi.

---

## 6. Lembar Berita Acara Uji Manual

| Kode Modul | Kelompok Fitur | Status (`Lulus` / `Gagal`) | Catatan Temuan |
| :--- | :--- | :---: | :--- |
| `F-PUB-01` s.d. `04` | Publik, Beranda, Navbar 2 Tingkat, Verifikasi Sertifikat & PWA | | |
| `F-ASN-01` s.d. `04` | Autentikasi, Presensi QR/Manual, Unggah LPTI, Riwayat & Sertifikat ASN | | |
| `F-KEP-01` s.d. `05` | RBAC Kepegawaian, Event, Layar QR Aula, Pairing 6-Digit, Kurasi & Ekspor | | |
| `F-SA-01` s.d. `02` | Manajemen Akun Admin, Hak Eksklusif Superadmin, Audit Log & Backup | | |

- **Tanggal Pengujian:** ____ / ____ / 2026  
- **Nama Penguji & Jabatan:** __________________________________________  
- **Kesimpulan Akhir:** `[ ] Layak Rilis / Operasional` &nbsp;&nbsp; `[ ] Perlu Perbaikan`
