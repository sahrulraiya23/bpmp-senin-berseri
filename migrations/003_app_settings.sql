-- ================================================================
-- MIGRASI FASE 2: PENGATURAN KONTAK BANTUAN WHATSAPP (GLOBAL)
-- Menunggu persetujuan sebelum dieksekusi ke database produksi.
-- ================================================================

-- 1. Versi PostgreSQL / Supabase
CREATE TABLE IF NOT EXISTS public.app_settings (
  key TEXT PRIMARY KEY,
  value_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by TEXT,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

INSERT INTO public.app_settings (key, value_json, updated_by)
VALUES (
  'help_contact',
  '{"whatsappNumber":"628114000000","contactName":"Bagian Kepegawaian BPMP Sultra","serviceHours":"Senin - Jumat, 08.00 - 16.00 WITA","helpNote":"Hubungi petugas bila mengalami kendala masuk akun, pemindaian QR, atau unggah LPTI."}'::jsonb,
  'system'
)
ON CONFLICT (key) DO NOTHING;

-- 2. Versi MySQL (jika memakai DB_DRIVER=mysql)
-- CREATE TABLE IF NOT EXISTS `app_settings` (
--   `setting_key` VARCHAR(100) PRIMARY KEY,
--   `value_json` LONGTEXT NOT NULL,
--   `updated_by` VARCHAR(128) DEFAULT NULL,
--   `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
-- );
