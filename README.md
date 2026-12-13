<div align="center">
  <img src="public/icons/tutwurihandayani.png" alt="Logo Tut Wuri Handayani — Kemendikdasmen BPMP Sultra" width="112" height="112" />

  <h1>SENIN BERSERI — BPMP SULTRA</h1>
  <p><strong>Sistem Presensi Mandiri, Kurasi LPTI &amp; Penerbitan E-Sertifikat Digital ASN</strong></p>

  <p>
    <img src="https://img.shields.io/badge/Instansi-BPMP%20Prov.%20Sulawesi%20Tenggara-0A2240?style=for-the-badge" alt="BPMP Sultra" />
    <img src="https://img.shields.io/badge/Kementerian-Kemendikdasmen-00558F?style=for-the-badge" alt="Kemendikdasmen" />
    <img src="https://img.shields.io/badge/Node.js-20%2B%20%7C%20Express-1E7B34?style=for-the-badge&logo=node.js&logoColor=white" alt="Node.js" />
    <img src="https://img.shields.io/badge/Database-SQLite%20WAL%20Lokal-0070C0?style=for-the-badge&logo=sqlite&logoColor=white" alt="SQLite" />
    <img src="https://img.shields.io/badge/PDF_Engine-pdf--lib%20%2B%20fontkit-F2A900?style=for-the-badge&logoColor=121212" alt="PDF Engine" />
    <img src="https://img.shields.io/badge/Crypto-ECDSA%20P--256%20%2B%20bcrypt-0A2240?style=for-the-badge" alt="ECDSA P-256" />
    <img src="https://img.shields.io/badge/Hosting-cPanel%20%2F%20CloudLinux-11458A?style=for-the-badge" alt="cPanel Ready" />
  </p>

  <p>
    Aplikasi web terpadu &amp; PWA resmi untuk pengembangan kompetensi Aparatur Sipil Negara (ASN)<br />
    <strong>Balai Penjaminan Mutu Pendidikan (BPMP) Provinsi Sulawesi Tenggara</strong><br />
    Kementerian Pendidikan Dasar dan Menengah Republik Indonesia
  </p>

  <p>
    <a href="https://seninberseri.bpmpsultra.com"><strong>seninberseri.bpmpsultra.com</strong></a> &bull;
    <a href="#-panduan-instalasi-lokal">Instalasi Lokal</a> &bull;
    <a href="#-data-driven-pdf-template-engine">Engine Sertifikat PDF</a> &bull;
    <a href="#-deployment-cpanel--cloudlinux">Panduan cPanel</a> &bull;
    <a href="MODUL-UJI-MANUAL.md">Modul Uji Manual</a>
  </p>
</div>

---

## Daftar Isi

1. [Ringkasan & Alur Sistem](#-ringkasan--alur-sistem)
2. [Fitur Utama Berdasarkan Peran](#-fitur-utama-berdasarkan-peran)
3. [Data-Driven PDF Template Engine](#-data-driven-pdf-template-engine)
4. [Arsitektur & Standar Keamanan](#-arsitektur--standar-keamanan)
5. [Peta Rute & Kebijakan Sesi](#-peta-rute--kebijakan-sesi)
6. [Struktur Direktori Proyek](#-struktur-direktori-proyek)
7. [Akun Pengujian Lokal](#-akun-pengujian-lokal)
8. [Panduan Instalasi Lokal & Pengujian](#-panduan-instalasi-lokal--pengujian)
9. [Deployment cPanel / CloudLinux](#-deployment-cpanel--cloudlinux)

---

## Ringkasan & Alur Sistem

**Senin Berseri** mendigitalkan seluruh siklus kegiatan pengembangan kompetensi ASN BPMP Provinsi Sulawesi Tenggara secara *paperless*, aman, dan 100% berjalan mandiri di atas **SQLite lokal (WAL mode)** tanpa ketergantungan layanan database cloud eksternal.

```mermaid
flowchart TD
    A["1. Login ASN (/login)<br/>NIP / Username + bcryptjs (cost 12)"] --> B{"Validasi Jendela Waktu Server"}
    B -- "Belum Dibuka / Selesai" --> C["Presensi Ditolak Otomatis"]
    B -- "Sedang Berlangsung" --> D["2. Presensi Aula<br/>Pindai Dynamic QR 30 Detik / Kode Manual"]
    D --> E["3. Unggah Berkas LPTI<br/>PDF Laporan Pengembangan Tindak Lanjut"]
    E --> F["4. Kurasi Bagian Kepegawaian<br/>Claim Lock 15 Menit + Optimistic Locking"]
    F -- "Perlu Revisi" --> E
    F -- "Disetujui" --> G["5. E-Sertifikat PDF Vektor (On-the-Fly)<br/>Data-Driven Template + QR ECDSA P-256"]
    G --> H["6. Verifikasi Publik (/cek-sertifikat)<br/>Validasi Kriptografis Tanpa Login & Tanpa Ekspos NIP"]
```

---

## Fitur Utama Berdasarkan Peran

### 1. Portal Mandiri Pegawai ASN (`/login`, `/pegawai`, `/peserta/riwayat`)
| Fitur | Deskripsi |
| :--- | :--- |
| **Autentikasi Aman** | Login memakai NIP 18 digit atau username dengan hash `bcryptjs` (cost 12), *rate limiter* anti *brute-force*, dan wajib ganti kata sandi saat login pertama. |
| **Stepper 3 Langkah** | Alur bertahap yang jelas: **Presensi Aula** (pindai QR kamera HP / ketik kode manual 6 karakter) → **Unggah PDF LPTI** → **Unduh E-Sertifikat**. |
| **Riwayat & Akumulasi JP** | Rekap kegiatan yang diikuti, status kelayakan LPTI/sertifikat, akumulasi JP tahun berjalan, serta ekspor jadwal mendatang ke kalender (`.ics`). |
| **PWA Siap Pasang di HP** | Mendukung pemasangan ke layar utama Android/iOS (*Progressive Web App*) dengan logo resmi **Tut Wuri Handayani** dan Service Worker *network-first*. |

### 2. Panel Bagian Kepegawaian (`/admin`, `/admin/kegiatan`, `/admin/rekap-presensi`, `/admin/verifikasi-lpti`, `/proyektor`)
| Fitur | Deskripsi |
| :--- | :--- |
| **Kerangka Terang & Aksesibilitas** | Tema terang putih resmi Kemendikdasmen dengan tipografi *self-hosted* **Atkinson Hyperlegible Next**, pengatur ukuran huruf `A- / A / A+` (16/18/21 px), kontras WCAG AA, dan navigasi responsif 360px–1920px. |
| **Layar QR Proyektor Aula** | Token presensi rotasi otomatis tiap **30 detik**, terproteksi oleh sesi admin atau perangkat proyektor yang dipasangkan lewat **kode pairing 6-digit sekali pakai**. |
| **Kurasi LPTI Multi-Staf** | Antrean otomatis (*next-unclaimed*), *claim lock* 15 menit agar dua verifikator tidak memeriksa berkas yang sama bersamaan, *optimistic locking* berversi, serta *bulk approval* dengan proteksi wajib hadir aula. |
| **Manajemen Kegiatan & Template** | Tambah/ubah kegiatan, kelola sesi, pilih template sertifikat per kegiatan, unggah base PDF baru (tanpa editor JSON teknis agar ramah admin non-teknis), **Preview PDF**, dan atur **penomoran sertifikat dinamis** (`{NO}`, `{TAHUN}`, `{BULAN}`, `{BULAN_ROMAWI}` + nomor urut awal). |
| **Rekap & Ekspor Resmi** | Filter per kegiatan/status, ekspor CSV/Excel rapi, serta cetak rekapitulasi berkop resmi BPMP Sultra. |

### 3. Konsol Superadmin (`/superadmin`, `/admin/audit-log`)
| Fitur | Deskripsi |
| :--- | :--- |
| **Sidebar Eksklusif Superadmin** | Pemisahan penuh antara fitur tata kelola Superadmin dan operasional Bagian Kepegawaian. |
| **Kelola Pengguna & Akun Admin** | CRUD master data pegawai ASN, reset kata sandi sekali pakai, tambah/nonaktifkan staf kepegawaian, dengan proteksi mutlak mencegah penonaktifan Superadmin aktif terakhir. |
| **Daftar Sertifikat Terpusat** | Penelusuran seluruh sertifikat terbit & dicabut lintas kegiatan lengkap dengan template yang digunakan, versi kunci ECDSA, alasan pencabutan wajib, dan aksi cabut sertifikat. |
| **Keamanan Kriptografi ECDSA** | Panel status *keystore* ECDSA P-256, dukungan **Key Versioning** & rotasi kunci tanpa merusak validitas QR sertifikat lama, serta ekspor & verifikasi cadangan kunci terenkripsi **AES-256-GCM**. |
| **Pemeliharaan & Audit Log** | Pembersihan *cascade* kegiatan uji coba yang memiliki kehadiran/sertifikat, ekspor backup JSON, dan rekam jejak audit (`aktivitas_log` & `lpti_riwayat` *append-only*). |

---

## Data-Driven PDF Template Engine

Generator sertifikat ([certificate-generator.js](certificate-generator.js)) dirancang khusus untuk lingkungan shared hosting **cPanel / CloudLinux**:

- **100% Pure JavaScript:** Hanya menggunakan `pdf-lib`, `@pdf-lib/fontkit`, dan `qrcode` — tanpa Puppeteer, Playwright, Sharp, atau `node-canvas`.
- **Render On-the-Fly (Hemat Inode):** PDF sertifikat peserta dirender langsung di memori (`Uint8Array`/`Buffer`) saat diunduh tanpa menulis file PDF peserta ke disk.
- **In-Memory Caching + Auto-Invalidation:** Buffer file base PDF template dan font statis `.ttf` (`assets/fonts/Inter-*.ttf`, `Poppins-*.ttf`) di-cache di memori Node.js dan otomatis dibersihkan (`invalidateTemplateCache()`) setiap kali template ditambah atau diperbarui.
- **Tipografi HD & Penyesuaian Otomatis:**
  - Font statis tertanam utuh tanpa subsetting rusak (`doc.embedFont(bytes)`) dengan cache per dokumen.
  - **Auto-Shrink** untuk nama peserta bergelar panjang agar tidak melampaui margin.
  - **Centered Word-Wrap** untuk deskripsi kegiatan multi-baris dengan lokasi terkunci ke **"BPMP Provinsi Sulawesi Tenggara"** dan format tanggal Indonesia otomatis (1 hari, multi-hari sebulan, maupun lintas bulan).
- **QR Code Verifikasi ECDSA P-256:** Resolusi tinggi (`600px`, *error correction* `Q`) dengan *quiet zone* putih dan keterangan mikro `"Pindai untuk verifikasi"`.
- **Metadata & Nama File Rapi:** Metadata bawaan Canva ditimpa otomatis menjadi `Nama Kegiatan - Nama Pegawai` (`author: BPMP Provinsi Sulawesi Tenggara`), dan header `Content-Disposition` mendukung RFC 5987 (`filename` + `filename*=UTF-8''...`).

### Struktur `layout_config` Default (`template-senin-berseri-2026`)
Base PDF standar (`uploads/templates/template-senin-berseri-2026.pdf`, A4 Landscape `841.89 × 595.28 pt`) memuat elemen statis resmi instansi; engine merender 6 elemen dinamis berbasis persentase `(0–100%)` dari kiri-atas:

| Elemen | Posisi Default (`xPct`, `yPct`) | Font & Ukuran | Keterangan |
| :--- | :---: | :--- | :--- |
| `nomor` | `50%`, `31%` | `interRegular`, `11 pt` | Prefix `"Nomor: "` rata tengah |
| `nama_peserta` | `50%`, `45%` | `poppinsRegular`, `30 pt` (min `18 pt`) | *Auto-shrink*, lebar maks `76%` |
| `deskripsi` | `50%`, `58%` | `interRegular`, `11 pt` (`lineHeight: 15`) | *Centered word-wrap*, lebar maks `78%` |
| `tanggal_terbit` | `50%`, `68.5%` | `interRegular`, `10.5 pt` | Format `"Kendari, DD Bulan YYYY"` |
| `jabatan_ttd` | `50%`, `71.2%` | `interRegular`, `10.5 pt` | Default `"Kepala,"` di atas tanda tangan |
| `qr_code` | `6%`, `75%` | `sizePt: 76`, caption `interRegular 7 pt` | QR HD + *quiet zone* + `"Pindai untuk verifikasi"` |

---

## Arsitektur & Standar Keamanan

| Lapisan | Teknologi / Implementasi |
| :--- | :--- |
| **Backend** | Node.js 20+, Express 4, Multer (validasi MIME/ekstensi & batas ukuran file) |
| **Database** | SQLite lokal via `better-sqlite3` (`data/senin_berseri.db`, mode `WAL`, `foreign_keys = ON`) |
| **Antarmuka (UI)** | Tabler Core + Bootstrap 5, font *self-hosted* Atkinson Hyperlegible Next, tema terang BPMP |
| **Kata Sandi** | `bcryptjs` (cost 12), kebijakan kompleksitas sandi, wajib ganti sandi pertama, *rate limiting* |
| **Kriptografi Sertifikat** | ECDSA NIST P-256 (`prime256v1`) + SHA-256, *key versioning* (`.keys/keystore.json`), cadangan AES-256-GCM |
| **Generator PDF** | `pdf-lib` + `@pdf-lib/fontkit` + `qrcode` (vektor HD, *on-the-fly*, *in-memory cache*) |
| **Verifikasi Publik** | Anti-enumerasi (404 seragam), *rate limiting*, sanitasi total tanpa mengekspos NIP peserta |

---

## Peta Rute & Kebijakan Sesi

### Rute Halaman Utama
| Halaman | Rute | Akses |
| :--- | :--- | :--- |
| Beranda Resmi | `/` | Publik |
| Cek / Verifikasi Sertifikat | `/cek-sertifikat`, `/sertifikat/:id` | Publik |
| Login & Portal Mandiri ASN | `/login`, `/pegawai`, `/peserta/riwayat` | Pegawai ASN |
| Login Administrator | `/admin/login` | Kepegawaian & Superadmin |
| Dashboard Kepegawaian | `/admin` | Bagian Kepegawaian |
| Manajemen Kegiatan & Template Sertifikat | `/admin/kegiatan` | Bagian Kepegawaian |
| Rekap Presensi | `/admin/rekap-presensi` | Bagian Kepegawaian |
| Verifikasi LPTI | `/admin/verifikasi-lpti` | Bagian Kepegawaian |
| Layar Proyektor QR Aula | `/proyektor` | Kepegawaian / Perangkat Ter-pairing |
| Konsol Superadmin | `/superadmin` | Superadmin |
| Log Aktivitas Sistem | `/admin/audit-log` | Superadmin |

### Durasi Sesi Eksplisit
- **Admin Kepegawaian & Superadmin:** `43.200 menit` (30 hari)
- **Pegawai ASN:** `10.080 menit` (7 hari)
- **Perangkat Proyektor Aula:** `720 menit` (12 jam)
- **Peringatan Batas Sesi:** `10 menit` sebelum sesi berakhir

---

## Struktur Direktori Proyek

```text
senin_berseri/
├── server.js                     # Entry point Express & seluruh REST API
├── sqlite-adapter.js             # Adapter SQLite lokal (WAL), auto-migrasi & transaksi
├── sqlite_schema.sql             # Skema tabel SQLite utama
├── certificate-generator.js      # Data-Driven PDF Template Engine (pdf-lib + fontkit)
├── cert-crypto.js                # Penandatanganan ECDSA P-256, key rotation & backup AES-256-GCM
├── assets/fonts/                 # Font statis Inter & Poppins (.ttf) untuk render PDF
├── migrations/                   # Skrip migrasi SQL bertahap (001 s.d. 005)
├── routes/                       # Router modular (admin/kegiatan, verifikasiLpti, rekapPresensi, peserta)
├── services/                     # Service multi-event & legacy preset helper
├── utils/password.js             # Validasi & hashing bcryptjs + generator sandi sementara
├── uploads/templates/            # Base PDF template (template-senin-berseri-2026.pdf)
├── public/                       # Halaman HTML, CSS tema terang, layout.js, PWA & ikon Tut Wuri
├── data/                         # File database SQLite (senin_berseri.db — di-ignore Git)
├── .keys/                        # Pasangan kunci ECDSA P-256 & keystore.json (di-ignore Git)
├── scripts/                      # Utilitas konsistensi & migrasi password
└── tests/                        # 18 suite pengujian otomatis (node:test, 128+ kasus uji)
```

---

## Akun Pengujian Lokal

Data bawaan berikut otomatis tersedia pada inisialisasi database pengujian/awal:

| Identitas (NIP / Username) | Kata Sandi Bawaan | Nama | Peran |
| :--- | :--- | :--- | :--- |
| `superadmin` | `Bpmp2026!` | Super Administrator BPMP Sultra | Superadmin (`/superadmin`) |
| `admin` | `Bpmp2026!` | Bagian Kepegawaian BPMP Sultra | Bagian Kepegawaian (`/admin`) |
| `199508232024011001` (`sahrul`) | `bpmp123` | Muhammad Saharullah Raiya | Pegawai ASN (`/login`) |
| `199703142024021002` (`rafli`) | `bpmp123` | M. Rafli | Pegawai ASN (`/login`) |
| `199811052024031003` (`user`) | `bpmp123` | User Pegawai ASN (Testing) | Pegawai ASN (`/login`) |

> [!IMPORTANT]
> Saat pertama kali login dengan kata sandi bawaan, pengguna akan diminta mengganti kata sandi demi keamanan. Pastikan mengganti `ADMIN_PASSWORD`, `SUPERADMIN_PASSWORD`, dan `SESSION_SECRET` pada `.env` produksi.

---

## Panduan Instalasi Lokal & Pengujian

### 1. Instalasi Dependensi
```bash
git clone https://github.com/sahrulraiya23/bpmp-senin-berseri.git
cd bpmp-senin-berseri
npm install
```

### 2. Konfigurasi `.env`
Buat file `.env` di root proyek:
```env
PORT=3000
SQLITE_PATH=data/senin_berseri.db
ADMIN_PASSWORD=Bpmp2026!
SUPERADMIN_PASSWORD=Bpmp2026!
SESSION_SECRET=ganti-dengan-string-acak-minimal-32-karakter
PRODUCTION_URL=https://seninberseri.bpmpsultra.com
TARGET_ANNUAL_JP=20
```

### 3. Migrasi Database (Opsional — Otomatis Saat Startup)
`sqlite-adapter.js` otomatis membuat tabel, kolom, dan seed `template-senin-berseri-2026` saat server dijalankan. Jika ingin menjalankan file migrasi `005_certificate_templates.sql` secara manual pada database baru:
```bash
node -e "const Database=require('better-sqlite3');const fs=require('fs');const db=new Database(process.env.SQLITE_PATH||'data/senin_berseri.db');db.exec(fs.readFileSync('migrations/005_certificate_templates.sql','utf8'));db.close()"
```

### 4. Menjalankan Server & Pengujian Otomatis
```bash
# Menjalankan server lokal (http://localhost:3000)
npm start

# Menjalankan seluruh test suite secara stabil
node --test --test-concurrency=4

# Uji khusus engine & route template sertifikat
node --test tests/certificate-template-engine.test.js tests/certificate-template-routes.test.js

# Uji logika semua peran (Superadmin, Kepegawaian, ASN)
npm run test:roles
```

---

## Deployment cPanel / CloudLinux

1. **Setup Node.js App** di cPanel (disarankan **Node.js 20+**), arahkan *Application startup file* ke `server.js`.
2. **Upload File Proyek** (jangan menimpa folder `.keys/` dan `data/senin_berseri.db` milik produksi saat melakukan pembaruan rutin).
3. Pastikan file aset wajib ikut terunggah:
   - `uploads/templates/template-senin-berseri-2026.pdf`
   - `assets/fonts/Inter-Regular.ttf`, `Inter-Bold.ttf`, `Poppins-Regular.ttf`, `Poppins-SemiBold.ttf`
   - `public/icons/tutwurihandayani.png` & `public/fonts/atkinson-hyperlegible-next-latin.woff2`
4. Klik **Run NPM Install** (saat ada dependensi baru seperti `@pdf-lib/fontkit`), lalu klik **Restart** pada aplikasi Node.js di cPanel.
5. Lakukan **Hard Refresh (`Ctrl+F5`)** di browser untuk memastikan Service Worker dan aset terbaru langsung termuat.

---

<div align="center">
  <strong>Balai Penjaminan Mutu Pendidikan (BPMP) Provinsi Sulawesi Tenggara</strong><br />
  Kementerian Pendidikan Dasar dan Menengah Republik Indonesia &copy; 2026
</div>
