-- ================================================================
-- MIGRASI FASE 4: JADWAL EVENT & OVERRIDE MANUAL PRESENSI QR
-- Menunggu eksekusi oleh admin database (adapter memiliki fallback aman).
-- ================================================================

-- 1. Versi PostgreSQL / Supabase
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS jam_mulai TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS jam_selesai TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS status_manual TEXT DEFAULT NULL;

-- 2. Versi MySQL (jika memakai DB_DRIVER=mysql)
-- ALTER TABLE `events`
--   ADD COLUMN `jam_mulai` DATETIME DEFAULT NULL,
--   ADD COLUMN `jam_selesai` DATETIME DEFAULT NULL,
--   ADD COLUMN `status_manual` VARCHAR(32) DEFAULT NULL;
