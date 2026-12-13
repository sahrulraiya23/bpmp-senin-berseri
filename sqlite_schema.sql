-- ================================================================
-- SKEMA DATABASE SQLITE: SENIN BERSERI BPMP SULTRA
-- ================================================================
-- Database tunggal berbasis berkas lokal (data/senin_berseri.db)
-- Menggunakan WAL mode agar cepat, aman, dan tanpa server eksternal.
-- ================================================================

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- Data-driven certificate templates.
CREATE TABLE IF NOT EXISTS certificate_templates (
  id TEXT NOT NULL PRIMARY KEY,
  nama TEXT NOT NULL,
  file_path TEXT NOT NULL,
  layout_config TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_certificate_templates_single_default
  ON certificate_templates (is_default)
  WHERE is_default = 1;

-- 1. TABEL EVENTS (Kegiatan Pelatihan ASN & Jadwal QR)
CREATE TABLE IF NOT EXISTS events (
  id TEXT NOT NULL PRIMARY KEY,
  title TEXT NOT NULL,
  jp INTEGER NOT NULL DEFAULT 32,
  category TEXT DEFAULT 'Teknis & Manajerial Kepegawaian',
  schedule TEXT DEFAULT NULL,
  location TEXT DEFAULT 'Auditorium BPMP Sultra',
  organizer TEXT DEFAULT 'Balai Penjaminan Mutu Pendidikan Provinsi Sulawesi Tenggara',
  active INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  jam_mulai TEXT DEFAULT NULL,
  jam_selesai TEXT DEFAULT NULL,
  status_manual TEXT DEFAULT NULL,
  completed_at TEXT DEFAULT NULL,
  current_qr_token TEXT DEFAULT NULL,
  previous_qr_token TEXT DEFAULT NULL,
  qr_valid_until TEXT DEFAULT NULL,
  template_id TEXT REFERENCES certificate_templates(id) ON DELETE SET NULL,
  certificate_template TEXT DEFAULT NULL,
  cert_settings TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_events_active ON events (active);
CREATE INDEX IF NOT EXISTS idx_events_status ON events (status);

-- 2. TABEL EMPLOYEES (Data Pegawai ASN, Auth, Presensi & Kurasi LPTI)
CREATE TABLE IF NOT EXISTS employees (
  id TEXT NOT NULL PRIMARY KEY,
  nip TEXT NOT NULL UNIQUE,
  username TEXT DEFAULT NULL,
  name TEXT NOT NULL,
  password TEXT DEFAULT 'Bpmp2026!',
  password_hash TEXT DEFAULT NULL,
  wajib_ganti_password INTEGER NOT NULL DEFAULT 1,
  panggol TEXT DEFAULT '',
  jabatan TEXT DEFAULT '',
  instansi TEXT DEFAULT 'BPMP Provinsi Sulawesi Tenggara',
  pendidikan TEXT DEFAULT '',
  event_id TEXT DEFAULT NULL,
  event_title TEXT DEFAULT NULL,
  attended INTEGER NOT NULL DEFAULT 0,
  attended_at TEXT DEFAULT NULL,
  accumulated_jp INTEGER NOT NULL DEFAULT 0,
  lpti_status TEXT NOT NULL DEFAULT 'none',
  lpti_file_name TEXT DEFAULT NULL,
  lpti_file_original_name TEXT DEFAULT NULL,
  lpti_file_path TEXT DEFAULT NULL,
  lpti_file_size INTEGER DEFAULT NULL,
  lpti_file_data TEXT DEFAULT NULL,
  lpti_uploaded_at TEXT DEFAULT NULL,
  lpti_revision_note TEXT DEFAULT NULL,
  lpti_versi INTEGER NOT NULL DEFAULT 1,
  lpti_catatan TEXT DEFAULT NULL,
  diklaim_oleh TEXT DEFAULT NULL,
  diklaim_pada TEXT DEFAULT NULL,
  diklaim_sampai TEXT DEFAULT NULL,
  diputuskan_oleh TEXT DEFAULT NULL,
  diputuskan_nama TEXT DEFAULT NULL,
  diputuskan_pada TEXT DEFAULT NULL,
  certificate_number TEXT DEFAULT NULL,
  certificate_issued_at TEXT DEFAULT NULL,
  certificate_verifier TEXT DEFAULT 'Junaiddin Pagala, ST, M.T.',
  certificate_verifier_title TEXT DEFAULT 'Kepala Balai Penjaminan Mutu Pendidikan Sultra',
  attendance_photo_url TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_employees_nip ON employees (nip);
CREATE INDEX IF NOT EXISTS idx_employees_username ON employees (username);
CREATE INDEX IF NOT EXISTS idx_employees_attended ON employees (attended);
CREATE INDEX IF NOT EXISTS idx_employees_lpti_status ON employees (lpti_status);
CREATE INDEX IF NOT EXISTS idx_employees_event_id ON employees (event_id);

-- 3. TABEL ADMINS (Superadmin & Petugas Kepegawaian)
CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password TEXT DEFAULT NULL,
  password_hash TEXT DEFAULT NULL,
  wajib_ganti_password INTEGER NOT NULL DEFAULT 1,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'kepegawaian',
  peran TEXT NOT NULL DEFAULT 'kepegawaian',
  aktif INTEGER NOT NULL DEFAULT 1,
  terakhir_login TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_admins_username ON admins (username);

-- 4. TABEL FILES (Penyimpanan Berkas LPTI, Template & Foto di SQLite BLOB)
CREATE TABLE IF NOT EXISTS files (
  id TEXT NOT NULL PRIMARY KEY,
  bucket TEXT NOT NULL,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  file_data BLOB NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_files_bucket_name ON files (bucket, file_name);

-- 5. TABEL ATTENDANCES (Riwayat Presensi Pegawai Per Event)
CREATE TABLE IF NOT EXISTS attendances (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id TEXT NOT NULL,
  nip TEXT NOT NULL,
  name TEXT NOT NULL,
  event_id TEXT DEFAULT NULL,
  event_title TEXT DEFAULT NULL,
  qr_token TEXT DEFAULT NULL,
  attendance_photo_url TEXT DEFAULT NULL,
  attended_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_attendances_nip ON attendances (nip);
CREATE INDEX IF NOT EXISTS idx_attendances_event ON attendances (event_id);
CREATE INDEX IF NOT EXISTS idx_attendances_attended_at ON attendances (attended_at);

-- 6. TABEL QR_TOKENS (Token QR Presensi Aktif & Riwayatnya)
CREATE TABLE IF NOT EXISTS qr_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL,
  token TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  valid_until TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_qr_event_token ON qr_tokens (event_id, token);
CREATE INDEX IF NOT EXISTS idx_qr_valid_until ON qr_tokens (valid_until);

-- 7. TABEL CERTIFICATES (E-Sertifikat & Tanda Tangan Kriptografi)
CREATE TABLE IF NOT EXISTS certificates (
  id TEXT NOT NULL PRIMARY KEY,
  certificate_number TEXT NOT NULL UNIQUE,
  employee_id TEXT NOT NULL,
  nip TEXT NOT NULL,
  name TEXT NOT NULL,
  event_id TEXT DEFAULT NULL,
  event_title TEXT DEFAULT NULL,
  template_id TEXT DEFAULT NULL,
  issued_at TEXT NOT NULL,
  verifier TEXT DEFAULT 'Junaiddin Pagala, ST, M.T.',
  verifier_title TEXT DEFAULT 'Kepala Balai Penjaminan Mutu Pendidikan Sultra',
  pdf_url TEXT DEFAULT NULL,
  crypto_hash TEXT DEFAULT NULL,
  crypto_signature TEXT DEFAULT NULL,
  is_dummy INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'aktif',
  alasan_cabut TEXT DEFAULT NULL,
  dicabut_at TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_cert_nip ON certificates (nip);
CREATE INDEX IF NOT EXISTS idx_cert_event ON certificates (event_id);
CREATE INDEX IF NOT EXISTS idx_cert_number ON certificates (certificate_number);

-- 8. TABEL LPTI_RIWAYAT (Jejak Kurasi LPTI Append-Only)
CREATE TABLE IF NOT EXISTS lpti_riwayat (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pegawai_id TEXT NOT NULL,
  lpti_id TEXT DEFAULT NULL,
  aksi TEXT NOT NULL,
  oleh TEXT DEFAULT NULL,
  nama_snapshot TEXT DEFAULT NULL,
  status_sebelum TEXT DEFAULT NULL,
  status_sesudah TEXT DEFAULT NULL,
  catatan TEXT DEFAULT NULL,
  waktu TEXT NOT NULL DEFAULT (datetime('now')),
  ip TEXT DEFAULT NULL
);
CREATE INDEX IF NOT EXISTS idx_lpti_riwayat_pegawai ON lpti_riwayat (pegawai_id);
CREATE INDEX IF NOT EXISTS idx_lpti_riwayat_waktu ON lpti_riwayat (waktu);

-- 9. TABEL AKTIVITAS_LOG (Audit Log Aktivitas Admin & Sistem)
CREATE TABLE IF NOT EXISTS aktivitas_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  aktor_id TEXT NOT NULL,
  aktor_nama TEXT NOT NULL,
  aksi TEXT NOT NULL,
  target TEXT DEFAULT NULL,
  keterangan TEXT DEFAULT NULL,
  ip TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_aktivitas_aktor ON aktivitas_log (aktor_id);
CREATE INDEX IF NOT EXISTS idx_aktivitas_aksi ON aktivitas_log (aksi);
CREATE INDEX IF NOT EXISTS idx_aktivitas_created_at ON aktivitas_log (created_at);

-- 10. TABEL APP_SETTINGS (Kontak WhatsApp Bantuan & Pengaturan Aplikasi)
CREATE TABLE IF NOT EXISTS app_settings (
  setting_key TEXT NOT NULL PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_by TEXT DEFAULT 'system',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 11. TABEL TEMPLATE_SERTIFIKAT
CREATE TABLE IF NOT EXISTS template_sertifikat (
  id TEXT NOT NULL PRIMARY KEY,
  nama TEXT NOT NULL,
  file_latar TEXT DEFAULT NULL,
  config_json TEXT DEFAULT NULL,
  versi INTEGER NOT NULL DEFAULT 1,
  aktif INTEGER NOT NULL DEFAULT 1,
  dibuat_oleh TEXT DEFAULT 'Admin Kepegawaian',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 12. TABEL SERTIFIKAT (Multi-Versi Sertifikat & QR Verifikasi Publik)
CREATE TABLE IF NOT EXISTS sertifikat (
  id TEXT NOT NULL PRIMARY KEY,
  event_id TEXT DEFAULT NULL,
  pegawai_id TEXT NOT NULL,
  nomor TEXT NOT NULL UNIQUE,
  token TEXT NOT NULL UNIQUE,
  template_id TEXT DEFAULT 'preset-a',
  template_versi INTEGER NOT NULL DEFAULT 1,
  versi INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'valid',
  revoked_at TEXT DEFAULT NULL,
  revocation_reason TEXT DEFAULT NULL,
  issued_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sertifikat_pegawai ON sertifikat (pegawai_id);
CREATE INDEX IF NOT EXISTS idx_sertifikat_token ON sertifikat (token);
