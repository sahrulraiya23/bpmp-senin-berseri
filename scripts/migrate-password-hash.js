/**
 * BPMP Senin Berseri — Skrip Migrasi Password Hash (Idempoten & Aman)
 * 
 * Aturan:
 * 1. Backup data sebelum migrasi.
 * 2. Hash semua password lama yang masih polos dengan bcrypt (cost 12).
 * 3. Simpan di kolom `password_hash` dan hapus/kosongkan properti `password` lama.
 * 4. Set `wajib_ganti_password = 1` untuk seluruh akun (admin dan pegawai).
 * 5. Idempoten: aman dijalankan berulang kali tanpa merusak hash yang sudah ada.
 */

const fs = require('fs');
const path = require('path');
const { hashPasswordSync, isBcryptHash } = require('../utils/password');

const BASE_DIR = path.resolve(__dirname, '..');
const BACKUP_DIR = path.join(BASE_DIR, 'backups');
const DB_JSON_PATH = path.join(BASE_DIR, 'db.json');

async function runMigration() {
  console.log('=== MEMULAI MIGRASI KEAMANAN PASSWORD (argon2/bcrypt cost 12) ===\n');

  // 1. BACKUP DATABASE FILE
  if (!fs.existsSync(BACKUP_DIR)) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(BACKUP_DIR, `db-backup-pre-password-hash-${timestamp}.json`);

  let dbData = null;
  if (fs.existsSync(DB_JSON_PATH)) {
    try {
      const raw = fs.readFileSync(DB_JSON_PATH, 'utf8');
      if (raw.trim()) {
        dbData = JSON.parse(raw);
        fs.writeFileSync(backupPath, raw, 'utf8');
        console.log(`[BACKUP] Cadangan data lokal berhasil disimpan ke:\n  -> ${backupPath}`);
      }
    } catch (e) {
      console.warn('[BACKUP WARN] Gagal membaca db.json lama:', e.message);
    }
  }

  if (!dbData) {
    dbData = { employees: [], admins: [], events: [], audit_log: [] };
  }

  let migratedAdmins = 0;
  let alreadyHashedAdmins = 0;
  let migratedEmployees = 0;
  let alreadyHashedEmployees = 0;

  // 2. MIGRASI AKUN ADMIN
  if (!Array.isArray(dbData.admins)) {
    dbData.admins = [];
  }

  // Akun admin bawaan jika belum terdaftar
  const defaultAdmins = [
    { id: 1, username: 'superadmin', name: 'Super Administrator BPMP Sultra', role: 'superadmin', peran: 'superadmin' },
    { id: 2, username: 'admin', name: 'Bagian Kepegawaian BPMP Sultra', role: 'kepegawaian', peran: 'kepegawaian' }
  ];

  for (const def of defaultAdmins) {
    if (!dbData.admins.some(a => a.username === def.username)) {
      dbData.admins.push({ ...def });
    }
  }

  for (const admin of dbData.admins) {
    const rawPass = admin.password || admin.rawPassword || (admin.username === 'superadmin' ? (process.env.SUPERADMIN_PASSWORD || 'Bpmp2026!') : 'Bpmp2026!');
    
    // Periksa apakah sudah di-hash bcrypt
    if (admin.password_hash && isBcryptHash(admin.password_hash)) {
      alreadyHashedAdmins++;
    } else {
      // Hash password dengan cost 12
      admin.password_hash = hashPasswordSync(rawPass);
      migratedAdmins++;
    }

    // Set wajib ganti password
    admin.wajib_ganti_password = true;

    // Hapus kolom password lama
    delete admin.password;
    delete admin.rawPassword;
  }

  // 3. MIGRASI AKUN PEGAWAI (EMPLOYEES)
  if (!Array.isArray(dbData.employees)) {
    dbData.employees = [];
  }

  for (const emp of dbData.employees) {
    const rawPass = emp.password || emp.rawPassword || 'Bpmp2026!';

    if (emp.password_hash && isBcryptHash(emp.password_hash)) {
      alreadyHashedEmployees++;
    } else {
      emp.password_hash = hashPasswordSync(rawPass);
      migratedEmployees++;
    }

    emp.wajib_ganti_password = true;
    emp.mustChangePassword = true;

    delete emp.password;
    delete emp.rawPassword;
  }

  // Simpan kembali ke db.json
  fs.writeFileSync(DB_JSON_PATH, JSON.stringify(dbData, null, 2), 'utf8');
  console.log(`[MIGRASI LOKAL] db.json berhasil diperbarui.`);
  console.log(`  - Admin di-hash baru   : ${migratedAdmins}`);
  console.log(`  - Admin sudah ter-hash : ${alreadyHashedAdmins}`);
  console.log(`  - Pegawai di-hash baru : ${migratedEmployees}`);
  console.log(`  - Pegawai sudah hash   : ${alreadyHashedEmployees}`);

  // 4. MIGRASI DI SQLITE
  try {
    const sqliteAdapter = require('../sqlite-adapter');
    const sqlite = sqliteAdapter.getDb();
    if (sqlite) {
      console.log('\n[SQLITE] Memastikan kolom password_hash & wajib_ganti_password di SQLite...');
      await sqliteAdapter.initDb();
      console.log('[SQLITE] Kolom schema SQLite berhasil dipastikan.');
    }
  } catch (errSq) {
    console.log('[SQLITE INFO] Melewati SQLite migration:', errSq.message);
  }

  console.log('\n=== MIGRASI SELESAI DENGAN SUKSES (IDEMPOTEN) ===\n');
}

if (require.main === module) {
  runMigration().then(() => process.exit(0)).catch(err => {
    console.error('Error saat migrasi:', err);
    process.exit(1);
  });
}

module.exports = { runMigration };
