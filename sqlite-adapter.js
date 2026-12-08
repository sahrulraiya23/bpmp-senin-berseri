/**
 * SQLite Database & File Storage Adapter
 * 100% SQLite Lokal (better-sqlite3) untuk BPMP Senin Berseri
 * Tanpa server database eksternal dan tanpa layanan cloud.
 */

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const Database = require('better-sqlite3');
const { hashPasswordSync, verifyPassword, generateTempPassword, isBcryptHash } = require('./utils/password');

if (typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile();
  } catch (_) {}
}

let _db = null;
let _explicitPath = null;
let _initialized = false;
let _memoryStore = {
  kegiatan: [],
  template_sertifikat: [],
  peserta_kegiatan: [],
  sesi_kegiatan: [],
  presensi: [],
  lpti: [],
  lpti_berkas: [],
  lpti_riwayat: [],
  sertifikat: [],
  audit_log: []
};

const BUILTIN_TEST_USERS = [
  {
    id: 'BPMP-TEST-01',
    username: 'sahrul',
    nip: '199508232024011001',
    name: 'Muhammad Saharullah Raiya',
    password_raw: 'bpmp123',
    wajib_ganti_password: 1,
    panggol: 'Penata Muda, III/a',
    jabatan: 'Pranata Komputer / Pengembang Sistem',
    instansi: 'BPMP Provinsi Sulawesi Tenggara',
    pendidikan: 'S1',
    accumulated_jp: 4
  },
  {
    id: 'BPMP-TEST-02',
    username: 'rafli',
    nip: '199703142024021002',
    name: 'M. Rafli',
    password_raw: 'bpmp123',
    wajib_ganti_password: 1,
    panggol: 'Penata Muda, III/a',
    jabatan: 'Pengelola Kepegawaian & Mutu ASN',
    instansi: 'BPMP Provinsi Sulawesi Tenggara',
    pendidikan: 'S1',
    accumulated_jp: 4
  },
  {
    id: 'BPMP-TEST-03',
    username: 'user',
    nip: '199811052024031003',
    name: 'User Pegawai ASN (Testing)',
    password_raw: 'bpmp123',
    wajib_ganti_password: 1,
    panggol: 'Pengatur, II/c',
    jabatan: 'Staf Pelaksana BPMP Sultra',
    instansi: 'BPMP Provinsi Sulawesi Tenggara',
    pendidikan: 'D3',
    accumulated_jp: 4
  }
];

function isTestContext() {
  return Boolean(process.env.NODE_TEST_CONTEXT);
}

function getDbPath() {
  if (_explicitPath) return _explicitPath;
  if (process.env.SQLITE_PATH && process.env.SQLITE_PATH.trim()) {
    const raw = process.env.SQLITE_PATH.trim();
    if (raw === ':memory:') return ':memory:';
    return path.isAbsolute(raw) ? raw : path.resolve(__dirname, raw);
  }
  if (isTestContext()) {
    return ':memory:';
  }
  return path.join(__dirname, 'data', 'senin_berseri.db');
}

function getMemoryStore() {
  return _memoryStore;
}

function getDb() {
  if (_db) return _db;

  const dbPath = getDbPath();
  if (dbPath !== ':memory:') {
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  _db = new Database(dbPath);
  _db.pragma('journal_mode = WAL');
  _db.pragma('foreign_keys = ON');
  ensureSchemaAndSeed(_db);
  return _db;
}

function setDb(customDb) {
  if (_db && _db !== customDb) {
    try { _db.close(); } catch (_) {}
  }
  _db = customDb;
  _initialized = Boolean(customDb);
  if (_db) {
    ensureSchemaAndSeed(_db);
  }
}

function setDatabasePath(customPath) {
  _explicitPath = customPath;
  if (_db) {
    try { _db.close(); } catch (_) {}
  }
  _db = null;
  _initialized = false;
  return getDb();
}

function isDatabaseAvailable() {
  try {
    return Boolean(getDb());
  } catch (_) {
    return false;
  }
}

function ensureSchemaAndSeed(db) {
  if (_initialized) return;
  const schemaPath = path.join(__dirname, 'sqlite_schema.sql');
  if (fs.existsSync(schemaPath)) {
    const sql = fs.readFileSync(schemaPath, 'utf8');
    db.exec(sql);
  }

  // Upgrade kolom aman jika memakai DB lama
  const alterCols = [
    ['events', 'jam_mulai', 'TEXT DEFAULT NULL'],
    ['events', 'jam_selesai', 'TEXT DEFAULT NULL'],
    ['events', 'status_manual', 'TEXT DEFAULT NULL'],
    ['events', 'current_qr_token', 'TEXT DEFAULT NULL'],
    ['events', 'previous_qr_token', 'TEXT DEFAULT NULL'],
    ['events', 'qr_valid_until', 'TEXT DEFAULT NULL'],
    ['employees', 'username', 'TEXT DEFAULT NULL'],
    ['employees', 'password_hash', 'TEXT DEFAULT NULL'],
    ['employees', 'wajib_ganti_password', 'INTEGER NOT NULL DEFAULT 1'],
    ['employees', 'lpti_versi', 'INTEGER NOT NULL DEFAULT 1'],
    ['employees', 'lpti_catatan', 'TEXT DEFAULT NULL'],
    ['employees', 'diklaim_oleh', 'TEXT DEFAULT NULL'],
    ['employees', 'diklaim_pada', 'TEXT DEFAULT NULL'],
    ['employees', 'diklaim_sampai', 'TEXT DEFAULT NULL'],
    ['employees', 'diputuskan_oleh', 'TEXT DEFAULT NULL'],
    ['employees', 'diputuskan_nama', 'TEXT DEFAULT NULL'],
    ['employees', 'diputuskan_pada', 'TEXT DEFAULT NULL'],
    ['admins', 'password_hash', 'TEXT DEFAULT NULL'],
    ['admins', 'wajib_ganti_password', 'INTEGER NOT NULL DEFAULT 1'],
    ['admins', 'peran', "TEXT NOT NULL DEFAULT 'kepegawaian'"],
    ['admins', 'aktif', 'INTEGER NOT NULL DEFAULT 1'],
    ['admins', 'terakhir_login', 'TEXT DEFAULT NULL'],
    ['admins', 'updated_at', "TEXT NOT NULL DEFAULT (datetime('now'))"],
    ['certificates', 'is_dummy', 'INTEGER NOT NULL DEFAULT 0'],
    ['certificates', 'status', "TEXT NOT NULL DEFAULT 'aktif'"],
    ['certificates', 'alasan_cabut', 'TEXT DEFAULT NULL'],
    ['certificates', 'dicabut_at', 'TEXT DEFAULT NULL'],
    ['certificates', 'updated_at', "TEXT NOT NULL DEFAULT (datetime('now'))"]
  ];

  for (const [tbl, col, def] of alterCols) {
    try {
      const existingCols = db.prepare(`PRAGMA table_info(${tbl})`).all().map(c => c.name);
      if (!existingCols.includes(col)) {
        db.exec(`ALTER TABLE ${tbl} ADD COLUMN ${col} ${def}`);
      }
    } catch (_) {}
  }

  // Tabel perangkat proyektor aula & kode pemasangan 6-digit sekali pakai
  db.exec(`
    CREATE TABLE IF NOT EXISTS projector_pairings (
      id TEXT PRIMARY KEY,
      code_hash TEXT NOT NULL,
      label TEXT NOT NULL DEFAULT 'Proyektor Aula Utama',
      created_by TEXT DEFAULT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT DEFAULT NULL,
      device_id TEXT DEFAULT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_projector_pairings_hash ON projector_pairings(code_hash);
    CREATE TABLE IF NOT EXISTS projector_devices (
      id TEXT PRIMARY KEY,
      device_token_hash TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL DEFAULT 'Proyektor Aula Utama',
      user_agent TEXT DEFAULT '',
      paired_by TEXT DEFAULT NULL,
      paired_at TEXT NOT NULL,
      last_seen_at TEXT DEFAULT NULL,
      revoked INTEGER NOT NULL DEFAULT 0,
      revoked_at TEXT DEFAULT NULL,
      revoked_by TEXT DEFAULT NULL
    );
  `);

  _initialized = true;
  seedDefaultsIfEmpty(db);
}

function seedDefaultsIfEmpty(db) {
  // 1. Seed Admins bawaan bila kosong atau belum ada superadmin
  const adminCount = db.prepare('SELECT COUNT(*) AS cnt FROM admins').get().cnt;
  if (adminCount === 0) {
    const superPwd = process.env.SUPERADMIN_PASSWORD || 'Bpmp2026!';
    const admPwd = process.env.ADMIN_PASSWORD || 'Bpmp2026!';
    const insertAdm = db.prepare(`
      INSERT OR IGNORE INTO admins (username, password_hash, wajib_ganti_password, name, role, peran, aktif)
      VALUES (?, ?, 1, ?, ?, ?, 1)
    `);
    insertAdm.run('superadmin', hashPasswordSync(superPwd), 'Super Administrator BPMP Sultra', 'superadmin', 'superadmin');
    insertAdm.run('admin', hashPasswordSync(admPwd), 'Bagian Kepegawaian BPMP Sultra', 'kepegawaian', 'kepegawaian');
  }

  // 2. Pastikan Event default ada bila tabel events kosong
  const eventCount = db.prepare('SELECT COUNT(*) AS cnt FROM events').get().cnt;
  if (eventCount === 0) {
    const defaultCertSettings = JSON.stringify({
      prefix: '800.1.3/SERT-LPTI/2026',
      nomorYRatio: 0.72,
      namaYRatio: 0.50,
      namaFontSize: 26,
      nomorFontSize: 11,
      showUnderline: true,
      showQr: true
    });
    db.prepare(`
      INSERT OR IGNORE INTO events (id, title, jp, category, schedule, location, organizer, active, status, cert_settings)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, 'active', ?)
    `).run(
      'EVT-2026-001',
      'Pelatihan Transformasi Digital & Manajemen Kepegawaian ASN BPMP Sultra',
      32,
      'Teknis & Manajerial Kepegawaian',
      'Senin, 08.00 - 16.00 WITA',
      'Aula Utama BPMP Provinsi Sulawesi Tenggara',
      'Balai Penjaminan Mutu Pendidikan Provinsi Sulawesi Tenggara',
      defaultCertSettings
    );
  }

  // 3. Seed akun uji coba pegawai & data db.json jika tabel employees kosong
  const empCount = db.prepare('SELECT COUNT(*) AS cnt FROM employees').get().cnt;
  if (empCount === 0) {
    const hashCache = new Map();
    const getCachedHash = (raw) => {
      const clean = String(raw || 'Bpmp2026!').trim();
      if (isBcryptHash(clean)) return clean;
      if (!hashCache.has(clean)) hashCache.set(clean, hashPasswordSync(clean));
      return hashCache.get(clean);
    };

    const insertEmp = db.prepare(`
      INSERT OR IGNORE INTO employees (
        id, nip, username, name, password_hash, wajib_ganti_password,
        panggol, jabatan, instansi, pendidikan, accumulated_jp, lpti_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'none')
    `);
    for (const u of BUILTIN_TEST_USERS) {
      insertEmp.run(
        u.id, u.nip, u.username, u.name, getCachedHash(u.password_raw), u.wajib_ganti_password,
        u.panggol, u.jabatan, u.instansi, u.pendidikan, u.accumulated_jp
      );
    }
    const jsonPath = path.join(__dirname, 'db.json');
    if (fs.existsSync(jsonPath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
        if (Array.isArray(raw.employees)) {
          for (const e of raw.employees) {
            const pwdHash = e.password_hash || getCachedHash(e.password || 'Bpmp2026!');
            insertEmp.run(
              e.id || `BPMP-${Date.now()}`,
              String(e.nip || '').trim(),
              e.username || null,
              e.name || 'Pegawai BPMP',
              pwdHash,
              e.wajib_ganti_password !== undefined ? (e.wajib_ganti_password ? 1 : 0) : 1,
              e.panggol || '',
              e.jabatan || '',
              e.instansi || 'BPMP Provinsi Sulawesi Tenggara',
              e.pendidikan || '',
              Number(e.accumulatedJp) || 0
            );
          }
        }
      } catch (_) {}
    }
  } else {
    // Backfill sekali jalan untuk baris pegawai lama yang password_hash-nya masih NULL
    const missingPwds = db.prepare(
      'SELECT DISTINCT password FROM employees WHERE password_hash IS NULL AND password IS NOT NULL'
    ).all();
    if (missingPwds.length > 0) {
      const updStmt = db.prepare('UPDATE employees SET password_hash = ?, password = NULL WHERE password = ? AND password_hash IS NULL');
      const tx = db.transaction(() => {
        for (const row of missingPwds) {
          const hashed = isBcryptHash(row.password) ? row.password : hashPasswordSync(row.password);
          updStmt.run(hashed, row.password);
        }
      });
      tx();
    }
  }
}

async function initDb() {
  const db = getDb();
  const empCount = db.prepare('SELECT COUNT(*) AS cnt FROM employees').get().cnt;
  const admCount = db.prepare('SELECT COUNT(*) AS cnt FROM admins').get().cnt;
  console.log(`✅ [SQLite Database] Terhubung di ${getDbPath()} (${empCount} pegawai, ${admCount} admin terdaftar)`);
  return true;
}

// ==============================================================
// FORMATTER HELPERS
// ==============================================================
function formatEmployeeRow(row) {
  if (!row) return null;
  const isAttended = Boolean(row.attended);
  let timeStr = null;
  if (row.attended_at) {
    try {
      const d = new Date(row.attended_at);
      timeStr = !isNaN(d.getTime())
        ? 'Pukul ' + d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ' WITA'
        : String(row.attended_at);
    } catch (_) {
      timeStr = String(row.attended_at);
    }
  }

  const attendanceObj = {
    status: isAttended ? 'present' : 'absent',
    time: timeStr || (isAttended ? 'Pukul 08:30:00 WITA' : null)
  };
  if (row.event_id) {
    attendanceObj[row.event_id] = {
      status: isAttended ? 'present' : 'absent',
      time: timeStr || (isAttended ? 'Pukul 08:30:00 WITA' : null)
    };
  }

  return {
    id: row.id,
    nip: String(row.nip || '').trim(),
    username: row.username || null,
    name: row.name,
    password_hash: row.password_hash || row.password || null,
    wajib_ganti_password: Boolean(row.wajib_ganti_password !== undefined ? row.wajib_ganti_password : true),
    mustChangePassword: Boolean(row.wajib_ganti_password !== undefined ? row.wajib_ganti_password : true),
    panggol: row.panggol || '',
    jabatan: row.jabatan || '',
    instansi: row.instansi || 'BPMP Provinsi Sulawesi Tenggara',
    pendidikan: row.pendidikan || '',
    eventId: row.event_id || null,
    eventTitle: row.event_title || null,
    attended: isAttended,
    attendedAt: row.attended_at || null,
    attendance: attendanceObj,
    attendancePhotoUrl: row.attendance_photo_url || null,
    accumulatedJp: Number(row.accumulated_jp) || 0,
    lpti: {
      status: row.lpti_status || 'none',
      fileName: row.lpti_file_name || null,
      fileOriginalName: row.lpti_file_original_name || null,
      filePath: row.lpti_file_path || null,
      fileSize: row.lpti_file_size || null,
      uploadedAt: row.lpti_uploaded_at || null,
      revisionNote: row.lpti_revision_note || '',
      versi: parseInt(row.lpti_versi, 10) || 1,
      diklaimOleh: row.diklaim_oleh || null,
      diklaimPada: row.diklaim_pada || null,
      diklaimSampai: row.diklaim_sampai || null,
      diputuskanOleh: row.diputuskan_oleh || null,
      diputuskanNama: row.diputuskan_nama || null,
      diputuskanPada: row.diputuskan_pada || null,
      catatan: row.lpti_catatan || row.lpti_revision_note || null
    },
    certificate: row.certificate_number ? {
      number: row.certificate_number,
      issuedAt: row.certificate_issued_at || null,
      verifier: row.certificate_verifier || 'Junaiddin Pagala, ST, M.T.',
      verifierTitle: row.certificate_verifier_title || 'Kepala Balai Penjaminan Mutu Pendidikan Sultra'
    } : null
  };
}

function formatEventRow(row) {
  if (!row) return null;
  const defaultCertSettings = {
    prefix: '800.1.3/SERT-LPTI/2026',
    nomorYRatio: 0.72,
    namaYRatio: 0.50,
    namaFontSize: 26,
    nomorFontSize: 11,
    showUnderline: true,
    showQr: true
  };

  let certSettings = defaultCertSettings;
  if (row.cert_settings) {
    try {
      const parsed = typeof row.cert_settings === 'string' ? JSON.parse(row.cert_settings) : row.cert_settings;
      certSettings = { ...defaultCertSettings, ...parsed };
    } catch (_) {}
  }

  let certTemplate = null;
  if (row.certificate_template) {
    try {
      certTemplate = typeof row.certificate_template === 'string' ? JSON.parse(row.certificate_template) : row.certificate_template;
    } catch (_) {
      certTemplate = row.certificate_template;
    }
  }

  const schedWin = certSettings.scheduleWindow || {};
  return {
    id: row.id,
    title: row.title,
    jp: Number(row.jp) || 2,
    category: row.category || 'Teknis & Manajerial Kepegawaian',
    schedule: row.schedule || '',
    location: row.location || 'Auditorium BPMP Sultra',
    organizer: row.organizer || 'Balai Penjaminan Mutu Pendidikan Provinsi Sulawesi Tenggara',
    active: Boolean(row.active),
    status: row.status || (row.active ? 'active' : 'completed'),
    jamMulai: row.jam_mulai || schedWin.jamMulai || null,
    jamSelesai: row.jam_selesai || schedWin.jamSelesai || null,
    statusManual: (row.status_manual !== undefined && row.status_manual !== null)
      ? row.status_manual
      : (schedWin.statusManual || null),
    completedAt: row.completed_at || null,
    certificateTemplate: certTemplate,
    certSettings,
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null
  };
}

function formatAdminRow(adm) {
  if (!adm) return null;
  const peran = adm.peran || adm.role || (adm.username === 'superadmin' ? 'superadmin' : 'kepegawaian');
  return {
    id: adm.id,
    username: adm.username,
    name: adm.name || adm.username,
    peran,
    role: peran,
    aktif: adm.aktif !== 0 && adm.aktif !== false,
    terakhir_login: adm.terakhir_login || null,
    wajib_ganti_password: Boolean(adm.wajib_ganti_password !== undefined ? adm.wajib_ganti_password : true),
    created_at: adm.created_at || null,
    updated_at: adm.updated_at || null
  };
}

// ==============================================================
// EMPLOYEES CRUD
// ==============================================================
async function getAllEmployees() {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM employees ORDER BY id ASC').all();
  return rows.map(formatEmployeeRow);
}

async function getEmployeeByIdOrNip(idOrNip) {
  if (!idOrNip) return null;
  const clean = String(idOrNip).trim();
  const db = getDb();
  const row = db.prepare(
    'SELECT * FROM employees WHERE LOWER(id) = LOWER(?) OR nip = ? OR LOWER(username) = LOWER(?) LIMIT 1'
  ).get(clean, clean, clean);
  return formatEmployeeRow(row);
}

async function createEmployee(empData) {
  const db = getDb();
  const id = empData.id || `BPMP-${Date.now()}`;
  const nip = String(empData.nip || '').trim();
  const username = empData.username ? String(empData.username).trim() : null;
  const name = empData.name;
  const rawPwd = empData.password || 'Bpmp2026!';
  const passwordHash = empData.password_hash || (isBcryptHash(rawPwd) ? rawPwd : hashPasswordSync(rawPwd));
  const wajibGanti = empData.wajib_ganti_password !== undefined ? (empData.wajib_ganti_password ? 1 : 0) : 1;

  db.prepare(`
    INSERT INTO employees (
      id, nip, username, name, password, password_hash, wajib_ganti_password,
      panggol, jabatan, instansi, pendidikan, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    nip,
    username,
    name,
    null,
    passwordHash,
    wajibGanti,
    empData.panggol || '',
    empData.jabatan || '',
    empData.instansi || 'BPMP Provinsi Sulawesi Tenggara',
    empData.pendidikan || '',
    new Date().toISOString(),
    new Date().toISOString()
  );

  return getEmployeeByIdOrNip(id);
}

async function updateEmployee(id, empData) {
  const clean = String(id).trim();
  const existing = await getEmployeeByIdOrNip(clean);
  if (!existing) return null;

  const hasWajib = empData.wajib_ganti_password !== undefined || empData.mustChangePassword !== undefined;
  const wajibVal = empData.wajib_ganti_password !== undefined
    ? (empData.wajib_ganti_password ? 1 : 0)
    : (empData.mustChangePassword !== undefined ? (empData.mustChangePassword ? 1 : 0) : null);

  let hashedPwd = empData.password_hash || null;
  if (!hashedPwd && empData.password) {
    hashedPwd = isBcryptHash(empData.password) ? empData.password : hashPasswordSync(empData.password);
  }

  const lpti = empData.lpti && typeof empData.lpti === 'object' ? empData.lpti : null;
  const cert = empData.certificate && typeof empData.certificate === 'object' ? empData.certificate : null;

  const db = getDb();
  db.prepare(`
    UPDATE employees SET
      name = COALESCE(?, name),
      nip = COALESCE(?, nip),
      username = COALESCE(?, username),
      panggol = COALESCE(?, panggol),
      jabatan = COALESCE(?, jabatan),
      instansi = COALESCE(?, instansi),
      pendidikan = COALESCE(?, pendidikan),
      password_hash = COALESCE(?, password_hash),
      wajib_ganti_password = COALESCE(?, wajib_ganti_password),
      lpti_status = COALESCE(?, lpti_status),
      lpti_versi = COALESCE(?, lpti_versi),
      lpti_file_name = COALESCE(?, lpti_file_name),
      lpti_file_original_name = COALESCE(?, lpti_file_original_name),
      lpti_file_path = COALESCE(?, lpti_file_path),
      lpti_file_size = COALESCE(?, lpti_file_size),
      lpti_uploaded_at = COALESCE(?, lpti_uploaded_at),
      lpti_revision_note = COALESCE(?, lpti_revision_note),
      lpti_catatan = COALESCE(?, lpti_catatan),
      diklaim_oleh = COALESCE(?, diklaim_oleh),
      diklaim_pada = COALESCE(?, diklaim_pada),
      diklaim_sampai = COALESCE(?, diklaim_sampai),
      certificate_number = COALESCE(?, certificate_number),
      certificate_issued_at = COALESCE(?, certificate_issued_at),
      updated_at = ?
    WHERE id = ?
  `).run(
    empData.name || null,
    empData.nip ? String(empData.nip).trim() : null,
    empData.username || null,
    empData.panggol !== undefined ? String(empData.panggol) : null,
    empData.jabatan !== undefined ? String(empData.jabatan) : null,
    empData.instansi !== undefined ? String(empData.instansi) : null,
    empData.pendidikan !== undefined ? String(empData.pendidikan) : null,
    hashedPwd,
    hasWajib ? wajibVal : null,
    lpti && lpti.status !== undefined ? String(lpti.status) : null,
    lpti && lpti.versi !== undefined ? parseInt(lpti.versi, 10) : null,
    lpti && lpti.fileName !== undefined ? (lpti.fileName || null) : null,
    lpti && lpti.fileOriginalName !== undefined ? (lpti.fileOriginalName || null) : null,
    lpti && lpti.filePath !== undefined ? (lpti.filePath || null) : null,
    lpti && lpti.fileSize !== undefined ? (lpti.fileSize || null) : null,
    lpti && lpti.uploadedAt !== undefined ? (lpti.uploadedAt || null) : null,
    lpti && lpti.revisionNote !== undefined ? (lpti.revisionNote || '') : null,
    lpti && lpti.catatan !== undefined ? (lpti.catatan || null) : null,
    lpti && lpti.diklaimOleh !== undefined ? (lpti.diklaimOleh || null) : null,
    lpti && lpti.diklaimPada !== undefined ? (lpti.diklaimPada || null) : null,
    lpti && lpti.diklaimSampai !== undefined ? (lpti.diklaimSampai || null) : null,
    cert && cert.number !== undefined ? (cert.number || null) : null,
    cert && cert.issuedAt !== undefined ? (cert.issuedAt || null) : null,
    new Date().toISOString(),
    existing.id
  );

  return getEmployeeByIdOrNip(existing.id);
}

async function deleteEmployee(id) {
  const clean = String(id).trim();
  const db = getDb();
  const info = db.prepare('DELETE FROM employees WHERE id = ? OR nip = ?').run(clean, clean);
  return info.changes > 0;
}

async function resetEmployeePassword(id, newPass = null) {
  const clean = String(id).trim();
  const tempPass = newPass || generateTempPassword();
  const hashed = hashPasswordSync(tempPass);
  const db = getDb();
  db.prepare(
    'UPDATE employees SET password_hash = ?, password = NULL, wajib_ganti_password = 1, updated_at = ? WHERE id = ? OR nip = ?'
  ).run(hashed, new Date().toISOString(), clean, clean);
  const emp = await getEmployeeByIdOrNip(clean);
  return emp ? { ...emp, tempPassword: tempPass } : null;
}

async function ensureEmployeeJp(id, eventJp = 2) {
  const clean = String(id).trim();
  const emp = await getEmployeeByIdOrNip(clean);
  if (!emp) return null;
  const jpVal = parseInt(eventJp, 10) || 2;
  if (!emp.accumulatedJp || emp.accumulatedJp === 0) {
    const db = getDb();
    db.prepare('UPDATE employees SET accumulated_jp = ?, updated_at = ? WHERE id = ?').run(
      jpVal,
      new Date().toISOString(),
      emp.id
    );
    return getEmployeeByIdOrNip(emp.id);
  }
  return emp;
}

// ==============================================================
// PRESENSI KEGIATAN
// ==============================================================
async function markEmployeeAttended(id, eventId, eventTitle, eventJp = 2, attendancePhotoUrl = null, qrToken = null) {
  const nowIso = new Date().toISOString();
  const clean = String(id).trim();
  const jpToAdd = parseInt(eventJp, 10) || 2;
  const existing = await getEmployeeByIdOrNip(clean);
  if (!existing) return null;

  const safeEventId = typeof eventId === 'boolean'
    ? (eventId ? (existing.eventId || 'EVT-2026-001') : null)
    : (eventId !== undefined && eventId !== null ? String(eventId) : null);
  const safeEventTitle = eventTitle !== undefined && eventTitle !== null ? String(eventTitle) : null;
  const safePhoto = attendancePhotoUrl !== undefined && attendancePhotoUrl !== null ? String(attendancePhotoUrl) : null;
  const safeQr = qrToken !== undefined && qrToken !== null ? String(qrToken) : null;

  const currentJp = Number(existing.accumulatedJp) || 0;
  const newJp = currentJp > 0 ? currentJp + jpToAdd : jpToAdd;
  const db = getDb();

  db.prepare(`
    UPDATE employees SET
      attended = 1,
      attended_at = ?,
      event_id = ?,
      event_title = ?,
      accumulated_jp = ?,
      attendance_photo_url = COALESCE(?, attendance_photo_url),
      updated_at = ?
    WHERE id = ?
  `).run(nowIso, safeEventId, safeEventTitle, newJp, safePhoto, nowIso, existing.id);

  db.prepare(`
    INSERT INTO attendances (employee_id, nip, name, event_id, event_title, qr_token, attendance_photo_url, attended_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(existing.id, existing.nip, existing.name, safeEventId, safeEventTitle, safeQr, safePhoto, nowIso);

  return getEmployeeByIdOrNip(existing.id);
}

// ==============================================================
// LPTI, KURASI MULTI-STAF & RIWAYAT (APPEND-ONLY)
// ==============================================================
function preventLptiRiwayatModification() {
  throw new Error('TABEL APPEND-ONLY: lpti_riwayat tidak dapat diubah (UPDATE) atau dihapus (DELETE)!');
}

async function recordLptiHistory(historyData) {
  const nowIso = historyData.waktu || new Date().toISOString();
  const db = getDb();
  const info = db.prepare(`
    INSERT INTO lpti_riwayat (pegawai_id, lpti_id, aksi, oleh, nama_snapshot, status_sebelum, status_sesudah, catatan, waktu, ip)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    historyData.pegawai_id,
    historyData.lpti_id || null,
    historyData.aksi,
    historyData.oleh || null,
    historyData.nama_snapshot || null,
    historyData.status_sebelum || null,
    historyData.status_sesudah || null,
    historyData.catatan || null,
    nowIso,
    historyData.ip || null
  );
  return {
    id: info.lastInsertRowid,
    ...historyData,
    waktu: nowIso
  };
}

async function getLptiHistory(pegawaiId) {
  const db = getDb();
  return db.prepare(
    'SELECT * FROM lpti_riwayat WHERE pegawai_id = ? ORDER BY waktu DESC, id DESC'
  ).all(String(pegawaiId));
}

async function updateEmployeeLpti(id, lptiData) {
  const nowIso = new Date().toISOString();
  const clean = String(id).trim();
  const existing = await getEmployeeByIdOrNip(clean);
  if (!existing) return null;

  const prevStatus = existing.lpti?.status || 'none';
  const newVersi = (parseInt(existing.lpti?.versi, 10) || 1) + 1;
  const aksi = prevStatus === 'revision' ? 'diunggah_ulang' : 'diunggah';
  const uploadedAt = lptiData.uploadedAt || nowIso;

  const db = getDb();
  db.prepare(`
    UPDATE employees SET
      lpti_status = 'pending',
      lpti_versi = ?,
      diklaim_oleh = NULL,
      diklaim_pada = NULL,
      diklaim_sampai = NULL,
      lpti_file_name = ?,
      lpti_file_original_name = ?,
      lpti_file_path = ?,
      lpti_file_size = ?,
      lpti_uploaded_at = ?,
      lpti_revision_note = '',
      updated_at = ?
    WHERE id = ?
  `).run(
    newVersi,
    lptiData.fileName || null,
    lptiData.fileOriginalName || null,
    lptiData.filePath || null,
    lptiData.fileSize || null,
    uploadedAt,
    nowIso,
    existing.id
  );

  await recordLptiHistory({
    pegawai_id: existing.id,
    aksi,
    oleh: existing.nip,
    nama_snapshot: existing.name,
    status_sebelum: prevStatus,
    status_sesudah: 'pending',
    catatan: `Pegawai mengunggah berkas LPTI: ${lptiData.fileOriginalName || lptiData.fileName}`,
    waktu: uploadedAt,
    ip: lptiData.clientIp || null
  });

  return getEmployeeByIdOrNip(existing.id);
}

async function verifyEmployeeLpti(employeeId, actionOrCertData = null, revisionNote = null, eventJp = 32) {
  const clean = String(employeeId).trim();
  const existing = await getEmployeeByIdOrNip(clean);
  if (!existing) return null;

  const nowIso = new Date().toISOString();
  let action = 'approve';
  let certNumber = null;
  let verifier = 'Junaiddin Pagala, ST, M.T.';
  let verifierTitle = 'Kepala Balai Penjaminan Mutu Pendidikan Sultra';
  let jpToAdd = parseInt(eventJp, 10) || 2;

  if (typeof actionOrCertData === 'object' && actionOrCertData !== null) {
    action = actionOrCertData.action || (revisionNote ? 'revise' : 'approve');
    certNumber = actionOrCertData.number || actionOrCertData.certNumber || null;
    if (actionOrCertData.verifier) verifier = actionOrCertData.verifier;
    if (actionOrCertData.verifierTitle) verifierTitle = actionOrCertData.verifierTitle;
    if (actionOrCertData.eventJp) jpToAdd = parseInt(actionOrCertData.eventJp, 10) || jpToAdd;
  } else if (typeof actionOrCertData === 'string') {
    action = actionOrCertData === 'approve' ? 'approve' : 'revise';
  }

  const db = getDb();
  if (action === 'approve' && revisionNote === null) {
    if (!certNumber) {
      const yr = new Date().getFullYear();
      certNumber = `800.1.3/SERT-LPTI/${yr}/${existing.nip || Date.now()}`;
    }
    const nextJp = (Number(existing.accumulatedJp) || 0) + jpToAdd;
    db.prepare(`
      UPDATE employees SET
        lpti_status = 'approved',
        lpti_revision_note = '',
        diklaim_oleh = NULL,
        diklaim_pada = NULL,
        diklaim_sampai = NULL,
        certificate_number = ?,
        certificate_issued_at = ?,
        certificate_verifier = ?,
        certificate_verifier_title = ?,
        accumulated_jp = ?,
        updated_at = ?
      WHERE id = ?
    `).run(certNumber, nowIso, verifier, verifierTitle, nextJp, nowIso, existing.id);
    return getEmployeeByIdOrNip(existing.id);
  }

  const note = (typeof revisionNote === 'string'
    ? revisionNote
    : (typeof actionOrCertData === 'string' && actionOrCertData !== 'revise' ? actionOrCertData : '')
  ) || 'Perlu perbaikan laporan LPTI.';

  db.prepare(`
    UPDATE employees SET
      lpti_status = 'revision',
      lpti_revision_note = ?,
      diklaim_oleh = NULL,
      diklaim_pada = NULL,
      diklaim_sampai = NULL,
      certificate_number = NULL,
      certificate_issued_at = NULL,
      certificate_verifier = NULL,
      certificate_verifier_title = NULL,
      updated_at = ?
    WHERE id = ?
  `).run(note, nowIso, existing.id);

  return getEmployeeByIdOrNip(existing.id);
}

async function claimLpti(pegawaiId, user, clientIp = null, durationMinutes = 15) {
  const userId = String(user.username || user.nip || user.id || 'admin');
  const userNama = user.name || user.username || 'Staf Kepegawaian';
  const userPeran = user.peran || user.role || 'kepegawaian';
  const emp = await getEmployeeByIdOrNip(pegawaiId);
  if (!emp) return { success: false, code: 'NOT_FOUND', message: 'Data pegawai tidak ditemukan.' };

  const now = new Date();
  const until = new Date(now.getTime() + durationMinutes * 60 * 1000);
  const status = emp.lpti?.status || 'none';
  if (!['pending', 'perlu_dikurasi'].includes(status)) {
    return { success: false, code: 'INVALID_STATUS', message: `Berkas LPTI belum siap dikurasi (status: ${status}).` };
  }
  if (emp.lpti?.diklaimOleh && emp.lpti?.diklaimSampai && new Date(emp.lpti.diklaimSampai) > now && emp.lpti.diklaimOleh !== userId) {
    if (userPeran !== 'superadmin') {
      return {
        success: false,
        code: 'ALREADY_CLAIMED',
        message: 'Sedang diperiksa oleh staf lain.',
        claimed_by: emp.lpti.diklaimOleh,
        claimed_until: emp.lpti.diklaimSampai
      };
    }
  }

  const db = getDb();
  db.prepare(`
    UPDATE employees SET diklaim_oleh = ?, diklaim_pada = ?, diklaim_sampai = ?, updated_at = ? WHERE id = ?
  `).run(userId, now.toISOString(), until.toISOString(), now.toISOString(), emp.id);

  await recordLptiHistory({
    pegawai_id: emp.id,
    aksi: 'diklaim',
    oleh: userId,
    nama_snapshot: userNama,
    status_sebelum: status,
    status_sesudah: status,
    catatan: `Mengklaim antrean kurasi LPTI (${durationMinutes} menit)`,
    waktu: now.toISOString(),
    ip: clientIp
  });

  return {
    success: true,
    pegawai_id: emp.id,
    diklaim_oleh: userId,
    diklaim_sampai: until.toISOString(),
    versi: emp.lpti?.versi || 1
  };
}

async function releaseLptiClaim(pegawaiId, user, clientIp = null) {
  const userId = String(user.username || user.nip || user.id || 'admin');
  const userNama = user.name || user.username || 'Staf Kepegawaian';
  const userPeran = user.peran || user.role || 'kepegawaian';
  const emp = await getEmployeeByIdOrNip(pegawaiId);
  if (!emp) return { success: false, code: 'NOT_FOUND', message: 'Data pegawai tidak ditemukan.' };

  if (emp.lpti?.diklaimOleh && emp.lpti.diklaimOleh !== userId && userPeran !== 'superadmin') {
    return { success: false, code: 'FORBIDDEN', message: 'Hanya pengklaim atau superadmin yang dapat melepas klaim.' };
  }

  const prevClaim = emp.lpti?.diklaimOleh;
  const db = getDb();
  db.prepare(`
    UPDATE employees SET diklaim_oleh = NULL, diklaim_pada = NULL, diklaim_sampai = NULL, updated_at = ? WHERE id = ?
  `).run(new Date().toISOString(), emp.id);

  if (prevClaim) {
    await recordLptiHistory({
      pegawai_id: emp.id,
      aksi: 'dilepas',
      oleh: userId,
      nama_snapshot: userNama,
      status_sebelum: emp.lpti?.status || 'pending',
      status_sesudah: emp.lpti?.status || 'pending',
      catatan: 'Melepas klaim antrean kurasi LPTI',
      waktu: new Date().toISOString(),
      ip: clientIp
    });
  }
  return { success: true, message: 'Klaim LPTI berhasil dilepas.' };
}

async function approveLpti(pegawaiId, versi, user, clientIp = null, catatan = '', jp = 4, certNumber = null, verifier = 'Junaiddin Pagala, S.T., M.T.', verifierTitle = 'Kepala Balai Penjaminan Mutu Pendidikan Sultra') {
  const userId = String(user.username || user.nip || user.id || 'admin');
  const userNama = user.name || user.username || 'Staf Kepegawaian';
  const emp = await getEmployeeByIdOrNip(pegawaiId);
  if (!emp) return { success: false, code: 'NOT_FOUND', message: 'Data pegawai tidak ditemukan.' };

  const currentVersi = parseInt(emp.lpti?.versi, 10) || 1;
  const currentStatus = emp.lpti?.status || 'none';
  if (currentVersi !== parseInt(versi, 10) || !['pending', 'perlu_dikurasi'].includes(currentStatus)) {
    return {
      success: false,
      code: 'CONFLICT',
      message: 'Gagal menyetujui: Status LPTI telah diubah oleh staf lain atau versi tidak cocok.',
      current_status: currentStatus,
      current_versi: currentVersi,
      decided_by: emp.lpti?.diputuskanNama || 'Staf Lain',
      decided_at: emp.lpti?.diputuskanPada || new Date().toISOString()
    };
  }

  const nowIso = new Date().toISOString();
  const nextVersi = currentVersi + 1;
  const finalCatatan = catatan || 'LPTI disetujui, e-sertifikat diterbitkan';
  const nextJp = (Number(emp.accumulatedJp) || 0) + (parseInt(jp, 10) || 4);
  const finalCertNumber = certNumber || emp.certificate?.number || `800.1.3/SERT-LPTI/${new Date().getFullYear()}/${emp.nip || Date.now()}`;

  const db = getDb();
  const info = db.prepare(`
    UPDATE employees SET
      lpti_status = 'approved',
      lpti_versi = ?,
      lpti_revision_note = '',
      lpti_catatan = ?,
      diputuskan_oleh = ?,
      diputuskan_nama = ?,
      diputuskan_pada = ?,
      diklaim_oleh = NULL,
      diklaim_pada = NULL,
      diklaim_sampai = NULL,
      accumulated_jp = ?,
      certificate_number = ?,
      certificate_issued_at = ?,
      certificate_verifier = ?,
      certificate_verifier_title = ?,
      updated_at = ?
    WHERE id = ? AND COALESCE(lpti_versi, 1) = ? AND lpti_status IN ('pending', 'perlu_dikurasi')
  `).run(nextVersi, finalCatatan, userId, userNama, nowIso, nextJp, finalCertNumber, nowIso, verifier, verifierTitle, nowIso, emp.id, currentVersi);

  if (info.changes === 0) {
    return { success: false, code: 'CONFLICT', message: 'Gagal menyetujui: Status LPTI telah diubah oleh staf lain atau versi tidak cocok.' };
  }

  await recordLptiHistory({
    pegawai_id: emp.id,
    aksi: 'disetujui',
    oleh: userId,
    nama_snapshot: userNama,
    status_sebelum: currentStatus,
    status_sesudah: 'approved',
    catatan: finalCatatan,
    waktu: nowIso,
    ip: clientIp
  });

  return {
    success: true,
    message: 'LPTI berhasil disetujui.',
    pegawai_id: emp.id,
    status: 'approved',
    versi: nextVersi
  };
}

async function reviseLpti(pegawaiId, versi, user, clientIp = null, alasan = '') {
  if (!alasan || !String(alasan).trim()) {
    return { success: false, code: 'VALIDATION_ERROR', message: 'Alasan / catatan revisi wajib diisi!' };
  }
  const userId = String(user.username || user.nip || user.id || 'admin');
  const userNama = user.name || user.username || 'Staf Kepegawaian';
  const cleanAlasan = String(alasan).trim();
  const emp = await getEmployeeByIdOrNip(pegawaiId);
  if (!emp) return { success: false, code: 'NOT_FOUND', message: 'Data pegawai tidak ditemukan.' };

  const currentVersi = parseInt(emp.lpti?.versi, 10) || 1;
  const currentStatus = emp.lpti?.status || 'none';
  if (currentVersi !== parseInt(versi, 10) || !['pending', 'perlu_dikurasi'].includes(currentStatus)) {
    return {
      success: false,
      code: 'CONFLICT',
      message: 'Gagal merevisi: Status LPTI telah diubah oleh staf lain atau versi tidak cocok.',
      current_status: currentStatus,
      current_versi: currentVersi,
      decided_by: emp.lpti?.diputuskanNama || 'Staf Lain',
      decided_at: emp.lpti?.diputuskanPada || new Date().toISOString()
    };
  }

  const nowIso = new Date().toISOString();
  const nextVersi = currentVersi + 1;
  const db = getDb();
  const info = db.prepare(`
    UPDATE employees SET
      lpti_status = 'revision',
      lpti_versi = ?,
      lpti_revision_note = ?,
      lpti_catatan = ?,
      diputuskan_oleh = ?,
      diputuskan_nama = ?,
      diputuskan_pada = ?,
      diklaim_oleh = NULL,
      diklaim_pada = NULL,
      diklaim_sampai = NULL,
      updated_at = ?
    WHERE id = ? AND COALESCE(lpti_versi, 1) = ? AND lpti_status IN ('pending', 'perlu_dikurasi')
  `).run(nextVersi, cleanAlasan, cleanAlasan, userId, userNama, nowIso, nowIso, emp.id, currentVersi);

  if (info.changes === 0) {
    return { success: false, code: 'CONFLICT', message: 'Gagal merevisi: Status LPTI telah diubah oleh staf lain atau versi tidak cocok.' };
  }

  await recordLptiHistory({
    pegawai_id: emp.id,
    aksi: 'direvisi',
    oleh: userId,
    nama_snapshot: userNama,
    status_sebelum: currentStatus,
    status_sesudah: 'revision',
    catatan: cleanAlasan,
    waktu: nowIso,
    ip: clientIp
  });

  return {
    success: true,
    message: 'LPTI telah dikembalikan untuk revisi.',
    pegawai_id: emp.id,
    status: 'revision',
    versi: nextVersi
  };
}

async function cancelLptiApproval(pegawaiId, user, clientIp = null, alasan = '', jp = 4) {
  const userPeran = user.peran || user.role || 'kepegawaian';
  if (userPeran !== 'superadmin') {
    return { success: false, code: 'FORBIDDEN', message: 'Hanya Superadmin yang memiliki wewenang membatalkan persetujuan LPTI.' };
  }
  if (!alasan || !String(alasan).trim()) {
    return { success: false, code: 'VALIDATION_ERROR', message: 'Alasan pembatalan persetujuan wajib diisi!' };
  }
  const userId = String(user.username || user.nip || user.id || 'superadmin');
  const userNama = user.name || user.username || 'Super Administrator';
  const cleanAlasan = String(alasan).trim();
  const emp = await getEmployeeByIdOrNip(pegawaiId);
  if (!emp) return { success: false, code: 'NOT_FOUND', message: 'Data pegawai tidak ditemukan.' };
  if (emp.lpti?.status !== 'approved') {
    return { success: false, code: 'INVALID_STATUS', message: 'Hanya berkas berstatus Disetujui yang dapat dibatalkan.' };
  }

  const nowIso = new Date().toISOString();
  const nextVersi = (parseInt(emp.lpti?.versi, 10) || 1) + 1;
  const nextJp = Math.max(0, (Number(emp.accumulatedJp) || 0) - (parseInt(jp, 10) || 4));
  const db = getDb();
  db.prepare(`
    UPDATE employees SET
      lpti_status = 'pending',
      lpti_versi = ?,
      lpti_revision_note = ?,
      lpti_catatan = ?,
      diputuskan_oleh = ?,
      diputuskan_nama = ?,
      diputuskan_pada = ?,
      diklaim_oleh = NULL,
      diklaim_pada = NULL,
      diklaim_sampai = NULL,
      accumulated_jp = ?,
      updated_at = ?
    WHERE id = ?
  `).run(nextVersi, cleanAlasan, `Persetujuan dibatalkan: ${cleanAlasan}`, userId, userNama, nowIso, nextJp, nowIso, emp.id);

  await recordLptiHistory({
    pegawai_id: emp.id,
    aksi: 'persetujuan_dibatalkan',
    oleh: userId,
    nama_snapshot: userNama,
    status_sebelum: 'approved',
    status_sesudah: 'pending',
    catatan: cleanAlasan,
    waktu: nowIso,
    ip: clientIp
  });

  return {
    success: true,
    message: 'Persetujuan LPTI berhasil dibatalkan oleh Superadmin. Status kembali ke Perlu Dikurasi.',
    pegawai_id: emp.id,
    status: 'pending',
    versi: nextVersi
  };
}

async function getNextUnclaimedLpti(admin, clientIp = null) {
  const employees = await getAllEmployees();
  const now = Date.now();
  const candidate = employees.find(e => {
    if (!e.attended) return false;
    const lpti = e.lpti;
    if (!lpti || lpti.status !== 'pending') return false;
    if (lpti.diklaimOleh && lpti.diklaimSampai) {
      if (new Date(lpti.diklaimSampai).getTime() > now) return false;
    }
    return true;
  });

  if (!candidate) {
    return {
      success: false,
      code: 'NO_PENDING_LPTI',
      message: 'Tidak ada antrean berkas LPTI yang belum diperiksa atau semua sedang dikurasi oleh staf lain.'
    };
  }
  const claimRes = await claimLpti(candidate.id, admin, clientIp, 15);
  return {
    success: true,
    message: `Berhasil mengambil antrean LPTI berikutnya: ${candidate.name}`,
    employee: candidate,
    claim: claimRes
  };
}

async function bulkApproveLpti(employeeIds, admin, clientIp = null, catatan = '') {
  if (!Array.isArray(employeeIds) || employeeIds.length === 0) {
    return { success: false, message: 'Daftar ID pegawai tidak boleh kosong.' };
  }
  const activeEvt = await getActiveEvent();
  const jp = activeEvt?.jp || 4;
  const approvedList = [];
  const skippedList = [];
  const now = Date.now();

  for (const empId of employeeIds) {
    const emp = await getEmployeeByIdOrNip(empId);
    if (!emp) {
      skippedList.push({ id: empId, reason: 'Pegawai tidak ditemukan' });
      continue;
    }
    if (!emp.attended) {
      skippedList.push({ id: empId, name: emp.name, reason: 'Belum terverifikasi hadir di aula' });
      continue;
    }
    const lpti = emp.lpti;
    if (!lpti || lpti.status !== 'pending') {
      skippedList.push({ id: empId, name: emp.name, reason: 'Status LPTI bukan pending / perlu dikurasi' });
      continue;
    }
    if (lpti.diklaimOleh && lpti.diklaimSampai) {
      const until = new Date(lpti.diklaimSampai).getTime();
      if (until > now && lpti.diklaimOleh !== (admin.username || admin.nip) && admin.role !== 'superadmin' && admin.peran !== 'superadmin') {
        skippedList.push({ id: empId, name: emp.name, reason: `Sedang diklaim oleh ${lpti.diklaimOleh}` });
        continue;
      }
    }
    const year = new Date().getFullYear();
    const nextSeq = await getNextCertificateSequence(year);
    const certNumber = `${String(nextSeq).padStart(4, '0')}/C6.26/Sertifikat/KP.04.00/${year}`;
    const res = await approveLpti(emp.id, lpti.versi || 1, admin, clientIp, catatan || 'LPTI disetujui via kurasi bulk approval.', jp, certNumber);
    if (res.success) approvedList.push({ id: emp.id, name: emp.name, certNumber });
    else skippedList.push({ id: emp.id, name: emp.name, reason: res.message || 'Gagal disetujui' });
  }

  await recordActivityLog({
    aktor_id: String(admin.username || admin.nip || admin.id || 'admin'),
    aktor_nama: String(admin.name || admin.username || 'Admin Kepegawaian'),
    aksi: 'bulk_approve_lpti',
    target: `${approvedList.length} pegawai`,
    keterangan: `Persetujuan massal LPTI: ${approvedList.length} disetujui, ${skippedList.length} dilewati.`,
    ip: clientIp
  });

  return {
    success: true,
    message: `Berhasil menyetujui ${approvedList.length} berkas LPTI (${skippedList.length} dilewati).`,
    approvedCount: approvedList.length,
    skippedCount: skippedList.length,
    approved: approvedList,
    skipped: skippedList,
    approvedList,
    skippedList
  };
}

// ==============================================================
// AKTIVITAS LOG
// ==============================================================
async function recordActivityLog(aktorIdOrObj, aktorNama, aksi, target = null, keterangan = '', ip = null) {
  let record;
  if (aktorIdOrObj && typeof aktorIdOrObj === 'object') {
    record = {
      aktor_id: String(aktorIdOrObj.aktor_id || aktorIdOrObj.aktorId || 'system'),
      aktor_nama: String(aktorIdOrObj.aktor_nama || aktorIdOrObj.aktorNama || 'Sistem'),
      aksi: String(aktorIdOrObj.aksi || 'aktivitas'),
      target: aktorIdOrObj.target ? String(aktorIdOrObj.target) : null,
      keterangan: aktorIdOrObj.keterangan || '',
      ip: aktorIdOrObj.ip || null,
      created_at: aktorIdOrObj.created_at || new Date().toISOString()
    };
  } else {
    record = {
      aktor_id: String(aktorIdOrObj || 'system'),
      aktor_nama: String(aktorNama || 'Sistem'),
      aksi: String(aksi || 'aktivitas'),
      target: target ? String(target) : null,
      keterangan: keterangan || '',
      ip: ip || null,
      created_at: new Date().toISOString()
    };
  }

  const db = getDb();
  const info = db.prepare(`
    INSERT INTO aktivitas_log (aktor_id, aktor_nama, aksi, target, keterangan, ip, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(record.aktor_id, record.aktor_nama, record.aksi, record.target, record.keterangan, record.ip, record.created_at);

  return { id: info.lastInsertRowid, ...record };
}

async function getActivityLogs(filters = {}) {
  const limitCount = Math.min(1000, Math.max(1, parseInt(filters.limit, 10) || 100));
  const db = getDb();
  const clauses = [];
  const params = [];
  if (filters.aksi) {
    clauses.push('aksi = ?');
    params.push(filters.aksi);
  }
  if (filters.aktor_id) {
    clauses.push('aktor_id = ?');
    params.push(filters.aktor_id);
  }
  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  return db.prepare(
    `SELECT * FROM aktivitas_log ${whereSql} ORDER BY created_at DESC, id DESC LIMIT ?`
  ).all(...params, limitCount);
}

// ==============================================================
// EVENTS CRUD
// ==============================================================
async function getAllEvents() {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM events ORDER BY created_at DESC').all();
  return rows.map(formatEventRow);
}

async function getActiveEvent() {
  const db = getDb();
  let row = db.prepare('SELECT * FROM events WHERE active = 1 ORDER BY updated_at DESC LIMIT 1').get();
  if (!row) {
    row = db.prepare('SELECT * FROM events ORDER BY created_at DESC LIMIT 1').get();
  }
  return formatEventRow(row);
}

async function getEventById(id) {
  if (!id) return null;
  const db = getDb();
  const row = db.prepare('SELECT * FROM events WHERE id = ? LIMIT 1').get(String(id));
  return formatEventRow(row);
}

async function saveEvent(eventData) {
  const id = eventData.id && eventData.id !== 'new' ? String(eventData.id) : `EVT-${Date.now()}`;
  const title = eventData.title;
  const jp = parseInt(eventData.jp, 10) || 2;
  const category = eventData.category || 'Teknis & Manajerial Kepegawaian';
  const schedule = eventData.schedule || '';
  const location = eventData.location || 'Auditorium BPMP Sultra';
  const organizer = eventData.organizer || 'Balai Penjaminan Mutu Pendidikan Provinsi Sulawesi Tenggara';
  const existingEv = await getEventById(id);

  const mergedCert = {
    ...(existingEv?.certSettings || {}),
    ...(eventData.certSettings || {}),
    scheduleWindow: {
      jamMulai: eventData.jamMulai !== undefined ? (eventData.jamMulai || null) : (existingEv?.jamMulai || null),
      jamSelesai: eventData.jamSelesai !== undefined ? (eventData.jamSelesai || null) : (existingEv?.jamSelesai || null),
      statusManual: eventData.statusManual !== undefined ? (eventData.statusManual || null) : (existingEv?.statusManual || null)
    }
  };

  const nowIso = new Date().toISOString();
  const db = getDb();
  db.prepare(`
    INSERT INTO events (
      id, title, jp, category, schedule, location, organizer,
      active, status, jam_mulai, jam_selesai, status_manual, cert_settings, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 'active', ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      title = excluded.title,
      jp = excluded.jp,
      category = excluded.category,
      schedule = excluded.schedule,
      location = excluded.location,
      organizer = excluded.organizer,
      jam_mulai = excluded.jam_mulai,
      jam_selesai = excluded.jam_selesai,
      status_manual = excluded.status_manual,
      cert_settings = excluded.cert_settings,
      updated_at = excluded.updated_at
  `).run(
    id,
    title,
    jp,
    category,
    schedule,
    location,
    organizer,
    mergedCert.scheduleWindow.jamMulai,
    mergedCert.scheduleWindow.jamSelesai,
    mergedCert.scheduleWindow.statusManual,
    JSON.stringify(mergedCert),
    existingEv?.createdAt || nowIso,
    nowIso
  );

  return getEventById(id);
}

async function setEventManualOverride(id, statusManual) {
  const ev = await getEventById(id);
  if (!ev) return null;
  const normalized = ['berlangsung', 'selesai'].includes(statusManual) ? statusManual : null;
  const nextActive = normalized === 'selesai' ? 0 : 1;
  const nextStatus = normalized === 'selesai' ? 'completed' : 'active';
  const mergedCert = {
    ...(ev.certSettings || {}),
    scheduleWindow: {
      ...(ev.certSettings?.scheduleWindow || {}),
      jamMulai: ev.jamMulai || null,
      jamSelesai: ev.jamSelesai || null,
      statusManual: normalized
    }
  };
  const db = getDb();
  if (nextActive) {
    db.prepare('UPDATE events SET active = 0').run();
  }
  db.prepare(`
    UPDATE events SET active = ?, status = ?, status_manual = ?, cert_settings = ?, updated_at = ? WHERE id = ?
  `).run(nextActive, nextStatus, normalized, JSON.stringify(mergedCert), new Date().toISOString(), String(id));
  return getEventById(id);
}

async function activateEventById(id) {
  const db = getDb();
  const nowIso = new Date().toISOString();
  db.prepare('UPDATE events SET active = 0').run();
  db.prepare("UPDATE events SET active = 1, status = 'active', updated_at = ? WHERE id = ?").run(nowIso, String(id));
  return getEventById(id);
}

async function completeEventById(id) {
  const db = getDb();
  const nowIso = new Date().toISOString();
  db.prepare("UPDATE events SET active = 0, status = 'completed', completed_at = ?, updated_at = ? WHERE id = ?").run(
    nowIso,
    nowIso,
    String(id)
  );
  return getEventById(id);
}

async function syncEvents(eventsList) {
  if (!Array.isArray(eventsList)) return [];
  for (const ev of eventsList) {
    await saveEvent(ev);
  }
  return getAllEvents();
}

async function deleteEventById(id) {
  const db = getDb();
  const info = db.prepare('DELETE FROM events WHERE id = ?').run(String(id));
  return info.changes > 0;
}

async function toggleActiveEventStatus(id) {
  const ev = await getEventById(id);
  if (!ev) return null;
  return ev.active ? completeEventById(id) : activateEventById(id);
}

async function updateEventTemplate(id, templateData) {
  const db = getDb();
  db.prepare('UPDATE events SET certificate_template = ?, updated_at = ? WHERE id = ?').run(
    JSON.stringify(templateData),
    new Date().toISOString(),
    String(id)
  );
  return getEventById(id);
}

async function updateEventCertSettings(id, certSettings) {
  const db = getDb();
  db.prepare('UPDATE events SET cert_settings = ?, updated_at = ? WHERE id = ?').run(
    JSON.stringify(certSettings),
    new Date().toISOString(),
    String(id)
  );
  return getEventById(id);
}

// ==============================================================
// ADMIN AUTH & CRUD
// ==============================================================
async function verifyAdminCredentials(username, password) {
  if (!username || !password) return null;
  const cleanU = String(username).trim();
  const cleanP = String(password).trim();
  const targetUser = cleanU.toLowerCase() === 'kepegawaian' ? 'admin' : cleanU;

  const db = getDb();
  const row = db.prepare(
    'SELECT * FROM admins WHERE LOWER(username) = LOWER(?) OR LOWER(username) = LOWER(?) LIMIT 1'
  ).get(cleanU, targetUser);
  if (!row) return null;

  if (row.aktif === 0 || row.aktif === false) {
    return {
      id: row.id,
      username: row.username,
      name: row.name,
      aktif: false,
      error: 'INACTIVE'
    };
  }

  const isValid = await verifyPassword(cleanP, row.password_hash || row.password);
  if (!isValid) return null;

  const nowIso = new Date().toISOString();
  db.prepare('UPDATE admins SET terakhir_login = ?, updated_at = ? WHERE id = ?').run(nowIso, nowIso, row.id);
  const formatted = formatAdminRow({ ...row, terakhir_login: nowIso });
  return formatted;
}

async function getAllAdmins(filterStatus = 'all') {
  const db = getDb();
  const rows = db.prepare(
    'SELECT id, username, name, role, peran, aktif, terakhir_login, wajib_ganti_password, created_at, updated_at FROM admins ORDER BY id ASC'
  ).all();
  let list = rows.map(formatAdminRow);
  if (filterStatus === 'active') list = list.filter(a => a.aktif);
  else if (filterStatus === 'inactive') list = list.filter(a => !a.aktif);
  return list;
}

async function countActiveSuperadmins() {
  const admins = await getAllAdmins('active');
  return admins.filter(a => (a.peran === 'superadmin' || a.role === 'superadmin') && a.aktif !== false).length;
}

async function createAdmin(adminData) {
  const username = String(adminData.username || '').trim().toLowerCase();
  if (!username) throw new Error('NIP / Username admin wajib diisi!');
  const db = getDb();
  const existing = db.prepare('SELECT id FROM admins WHERE LOWER(username) = LOWER(?)').get(username);
  if (existing) throw new Error(`Admin dengan username "${username}" sudah ada.`);

  const rawPass = String(adminData.password || adminData.tempPassword || generateTempPassword()).trim();
  const hashedPassword = isBcryptHash(rawPass) ? rawPass : hashPasswordSync(rawPass);
  const name = String(adminData.name || username).trim();
  const peran = (adminData.peran === 'superadmin' || adminData.role === 'superadmin')
    ? 'superadmin'
    : (adminData.peran || adminData.role || 'kepegawaian');
  const wajibGanti = adminData.wajib_ganti_password !== undefined ? (adminData.wajib_ganti_password ? 1 : 0) : 1;
  const aktif = adminData.aktif !== undefined ? (adminData.aktif ? 1 : 0) : 1;
  const nowIso = new Date().toISOString();

  const info = db.prepare(`
    INSERT INTO admins (username, password_hash, wajib_ganti_password, name, role, peran, aktif, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(username, hashedPassword, wajibGanti, name, peran, peran, aktif, nowIso, nowIso);

  const created = db.prepare('SELECT * FROM admins WHERE id = ?').get(info.lastInsertRowid);
  return { ...formatAdminRow(created), tempPassword: rawPass, initialPassword: rawPass };
}

async function updateAdmin(idOrUsername, adminData) {
  const cleanId = String(idOrUsername).trim();
  const allAdmins = await getAllAdmins('all');
  const target = allAdmins.find(a => String(a.id) === cleanId || a.username.toLowerCase() === cleanId.toLowerCase());
  if (!target) throw new Error('Admin tidak ditemukan.');

  const nextPeran = adminData.peran || adminData.role || null;
  const isCurrentSuper = target.peran === 'superadmin' || target.role === 'superadmin';
  const willBeInactive = adminData.aktif === false;
  const willChangeRole = nextPeran && nextPeran !== 'superadmin';
  if (isCurrentSuper && target.aktif && (willBeInactive || willChangeRole)) {
    const activeSuperCount = await countActiveSuperadmins();
    if (activeSuperCount <= 1) {
      throw new Error('Tidak dapat menonaktifkan atau menurunkan peran Super Administrator aktif terakhir!');
    }
  }

  const rawP = adminData.password || adminData.password_hash;
  const hashedP = rawP ? (isBcryptHash(rawP) ? rawP : hashPasswordSync(rawP)) : null;
  const nowIso = new Date().toISOString();
  const db = getDb();

  db.prepare(`
    UPDATE admins SET
      name = COALESCE(?, name),
      role = COALESCE(?, role),
      peran = COALESCE(?, peran),
      password_hash = COALESCE(?, password_hash),
      aktif = COALESCE(?, aktif),
      wajib_ganti_password = COALESCE(?, wajib_ganti_password),
      terakhir_login = COALESCE(?, terakhir_login),
      updated_at = ?
    WHERE id = ?
  `).run(
    adminData.name ? adminData.name.trim() : null,
    nextPeran,
    nextPeran,
    hashedP,
    adminData.aktif !== undefined ? (adminData.aktif ? 1 : 0) : null,
    adminData.wajib_ganti_password !== undefined ? (adminData.wajib_ganti_password ? 1 : 0) : null,
    adminData.terakhir_login || null,
    nowIso,
    target.id
  );

  const row = db.prepare('SELECT * FROM admins WHERE id = ?').get(target.id);
  return formatAdminRow(row);
}

async function toggleAdminActive(idOrUsername, targetState = null) {
  const all = await getAllAdmins('all');
  const clean = String(idOrUsername).trim();
  const found = all.find(a => String(a.id) === clean || a.username.toLowerCase() === clean.toLowerCase());
  if (!found) throw new Error('Admin tidak ditemukan.');
  const nextState = targetState !== null ? Boolean(targetState) : !found.aktif;
  return updateAdmin(clean, { aktif: nextState });
}

async function resetAdminPassword(idOrUsername, tempPassword = null) {
  const newPwd = tempPassword || generateTempPassword();
  const updated = await updateAdmin(idOrUsername, {
    password_hash: hashPasswordSync(newPwd),
    wajib_ganti_password: true
  });
  return { ...updated, tempPassword: newPwd };
}

async function deleteAdmin(idOrUsername) {
  const cleanId = String(idOrUsername).trim();
  if (cleanId === 'superadmin' || cleanId === '1') {
    throw new Error('Akun Super Administrator utama tidak boleh dihapus!');
  }
  const db = getDb();
  const info = db.prepare('DELETE FROM admins WHERE CAST(id AS TEXT) = ? OR username = ?').run(cleanId, cleanId);
  return info.changes > 0;
}

// ==============================================================
// STORAGE & FILES (100% DI SQLITE BLOB)
// ==============================================================
async function uploadToStorage(bucketName, fileName, fileBuffer, contentType = 'application/octet-stream') {
  const db = getDb();
  const id = `${bucketName}/${fileName}`;
  const nowIso = new Date().toISOString();

  db.prepare(`
    INSERT INTO files (id, bucket, file_name, content_type, file_data, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      content_type = excluded.content_type,
      file_data = excluded.file_data
  `).run(id, bucketName, fileName, contentType, fileBuffer, nowIso);

  return `/api/files/${encodeURIComponent(bucketName)}/${encodeURIComponent(fileName)}`;
}

async function getFile(bucket, fileName) {
  const db = getDb();
  const row = db.prepare(
    'SELECT file_name, content_type, file_data FROM files WHERE bucket = ? AND file_name = ? LIMIT 1'
  ).get(bucket, fileName);
  if (!row) return null;
  return {
    fileName: row.file_name,
    contentType: row.content_type,
    fileBuffer: Buffer.isBuffer(row.file_data) ? row.file_data : Buffer.from(row.file_data)
  };
}

// ==============================================================
// PENGATURAN SISTEM & BANTUAN WHATSAPP
// ==============================================================
const DEFAULT_HELP_SETTINGS = {
  whatsappNumber: '628114000000',
  contactName: 'Bagian Kepegawaian BPMP Sultra',
  serviceHours: 'Senin - Jumat, 08.00 - 16.00 WITA',
  helpNote: 'Hubungi petugas melalui WhatsApp bila mengalami kendala masuk akun, pemindaian QR, atau unggah berkas LPTI.'
};

function normalizeWhatsappNumber(raw) {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return '62' + digits.slice(1);
  if (digits.startsWith('8')) return '62' + digits;
  return digits;
}

async function getSystemSettings() {
  const activeEvt = await getActiveEvent();
  const prefix = activeEvt?.certSettings?.prefix || '800.1.3/SERT-LPTI/2026';
  const db = getDb();
  const cnt = db.prepare('SELECT COUNT(*) AS total FROM employees WHERE certificate_number IS NOT NULL').get().total;
  return { certPrefix: prefix, certCounter: (cnt || 0) + 1 };
}

async function getAppSettings() {
  const db = getDb();
  const row = db.prepare('SELECT value_json FROM app_settings WHERE setting_key = ? LIMIT 1').get('help_contact');
  if (row && row.value_json) {
    try {
      return { ...DEFAULT_HELP_SETTINGS, ...JSON.parse(row.value_json) };
    } catch (_) {}
  }
  return { ...DEFAULT_HELP_SETTINGS };
}

async function saveAppSettings(patch = {}, updatedBy = 'admin') {
  const current = await getAppSettings();
  const next = {
    ...current,
    contactName: String(patch.contactName !== undefined ? patch.contactName : current.contactName).trim() || DEFAULT_HELP_SETTINGS.contactName,
    serviceHours: String(patch.serviceHours !== undefined ? patch.serviceHours : current.serviceHours).trim() || DEFAULT_HELP_SETTINGS.serviceHours,
    helpNote: String(patch.helpNote !== undefined ? patch.helpNote : current.helpNote).trim() || DEFAULT_HELP_SETTINGS.helpNote
  };
  if (patch.whatsappNumber !== undefined) {
    const normalized = normalizeWhatsappNumber(patch.whatsappNumber);
    if (normalized) next.whatsappNumber = normalized;
  }

  const db = getDb();
  db.prepare(`
    INSERT INTO app_settings (setting_key, value_json, updated_by, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(setting_key) DO UPDATE SET
      value_json = excluded.value_json,
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at
  `).run('help_contact', JSON.stringify(next), String(updatedBy || 'admin'), new Date().toISOString());

  return { ...next, persistedTable: true };
}

// ==============================================================
// QR TOKEN, SERTIFIKAT & LOG PRESENSI
// ==============================================================
async function saveQrToken(eventId, token, validUntil) {
  const db = getDb();
  const validIso = (validUntil ? new Date(validUntil) : new Date(Date.now() + 30000)).toISOString();
  const nowIso = new Date().toISOString();
  const targetEventId = String(eventId || 'EVT-DEFAULT');
  if (eventId) {
    db.prepare(`
      UPDATE events SET
        previous_qr_token = CASE WHEN current_qr_token IS NOT NULL AND current_qr_token != ? THEN current_qr_token ELSE previous_qr_token END,
        current_qr_token = ?,
        qr_valid_until = ?
      WHERE id = ?
    `).run(token, token, validIso, targetEventId);
  }
  const existingRow = db.prepare(`
    SELECT id FROM qr_tokens
    WHERE event_id = ? AND token = ? AND valid_until = ?
    LIMIT 1
  `).get(targetEventId, token, validIso);
  if (!existingRow) {
    db.prepare('INSERT INTO qr_tokens (event_id, token, created_at, valid_until) VALUES (?, ?, ?, ?)').run(
      targetEventId,
      token,
      nowIso,
      validIso
    );
  }
  const cutoffIso = new Date(Date.now() - 2 * 60 * 1000).toISOString();
  db.prepare('DELETE FROM qr_tokens WHERE valid_until < ?').run(cutoffIso);
  return true;
}

async function isQrTokenValid(eventId, token) {
  const db = getDb();
  const QR_GRACE_MS = 10 * 1000;
  const graceIso = new Date(Date.now() - QR_GRACE_MS).toISOString();
  const targetEventId = String(eventId || 'EVT-DEFAULT');
  const tok = db.prepare(`
    SELECT id FROM qr_tokens
    WHERE (event_id = ? OR event_id = 'EVT-DEFAULT') AND token = ? AND valid_until >= ?
    LIMIT 1
  `).get(targetEventId, token, graceIso);
  if (tok) return true;
  if (eventId) {
    const row = db.prepare(`
      SELECT id FROM events
      WHERE id = ? AND current_qr_token = ?
        AND qr_valid_until IS NOT NULL AND qr_valid_until >= ?
      LIMIT 1
    `).get(targetEventId, token, graceIso);
    if (row) return true;
  }
  return false;
}

// ==============================================================
// PROJECTOR PAIRING (KODE 6 DIGIT SEKALI PAKAI + CABUT AKSES)
// ==============================================================
function hashProjectorSecret(val) {
  return crypto.createHash('sha256').update(String(val || '')).digest('hex');
}

async function createProjectorPairingCode({ label = 'Proyektor Aula Utama', createdBy = 'kepegawaian', ttlMinutes = 15 } = {}) {
  const db = getDb();
  const code = String(crypto.randomInt(100000, 1000000));
  const id = 'PAIR-' + crypto.randomBytes(6).toString('hex').toUpperCase();
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + Math.max(1, Number(ttlMinutes) || 15) * 60 * 1000).toISOString();
  const cleanLabel = String(label || 'Proyektor Aula Utama').trim().slice(0, 80) || 'Proyektor Aula Utama';

  db.prepare(`
    INSERT INTO projector_pairings (id, code_hash, label, created_by, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, hashProjectorSecret(code), cleanLabel, String(createdBy || 'kepegawaian'), nowIso, expiresAt);

  // Bersihkan kode kadaluwarsa lama > 1 hari
  const oldIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  db.prepare('DELETE FROM projector_pairings WHERE expires_at < ?').run(oldIso);

  return { id, code, label: cleanLabel, createdAt: nowIso, expiresAt };
}

async function redeemProjectorPairingCode(rawCode, userAgent = '') {
  const db = getDb();
  const cleanCode = String(rawCode || '').replace(/\D/g, '');
  if (cleanCode.length !== 6) return null;

  const codeHash = hashProjectorSecret(cleanCode);
  const nowIso = new Date().toISOString();

  const tx = db.transaction(() => {
    const pairing = db.prepare(`
      SELECT * FROM projector_pairings
      WHERE code_hash = ? AND used_at IS NULL AND expires_at >= ?
      ORDER BY created_at DESC
      LIMIT 1
    `).get(codeHash, nowIso);
    if (!pairing) return null;

    const deviceId = 'PROJ-' + crypto.randomBytes(6).toString('hex').toUpperCase();
    const deviceToken = 'pjd.' + crypto.randomBytes(24).toString('base64url');
    const deviceTokenHash = hashProjectorSecret(deviceToken);

    const upd = db.prepare(`
      UPDATE projector_pairings
      SET used_at = ?, device_id = ?
      WHERE id = ? AND used_at IS NULL
    `).run(nowIso, deviceId, pairing.id);
    if (upd.changes !== 1) return null;

    db.prepare(`
      INSERT INTO projector_devices (id, device_token_hash, label, user_agent, paired_by, paired_at, last_seen_at, revoked)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0)
    `).run(
      deviceId,
      deviceTokenHash,
      pairing.label,
      String(userAgent || '').slice(0, 180),
      pairing.created_by || 'kepegawaian',
      nowIso,
      nowIso
    );

    return {
      deviceId,
      label: pairing.label,
      deviceToken,
      pairedAt: nowIso
    };
  });

  return tx();
}

async function verifyProjectorDeviceToken(rawToken) {
  if (!rawToken || typeof rawToken !== 'string') return null;
  const clean = rawToken.trim();
  if (!clean.startsWith('pjd.')) return null;

  const db = getDb();
  const tokenHash = hashProjectorSecret(clean);
  const row = db.prepare(`
    SELECT id, label, paired_by, paired_at, last_seen_at, revoked
    FROM projector_devices
    WHERE device_token_hash = ? AND revoked = 0
    LIMIT 1
  `).get(tokenHash);
  if (!row) return null;

  const nowIso = new Date().toISOString();
  db.prepare('UPDATE projector_devices SET last_seen_at = ? WHERE id = ?').run(nowIso, row.id);
  return {
    deviceId: row.id,
    label: row.label,
    pairedBy: row.paired_by,
    pairedAt: row.paired_at,
    lastSeenAt: nowIso
  };
}

async function listProjectorDevices() {
  const db = getDb();
  const nowIso = new Date().toISOString();
  const devices = db.prepare(`
    SELECT id, label, user_agent, paired_by, paired_at, last_seen_at, revoked, revoked_at, revoked_by
    FROM projector_devices
    ORDER BY revoked ASC, paired_at DESC
    LIMIT 50
  `).all().map(d => ({
    ...d,
    revoked: Boolean(d.revoked)
  }));
  const pendingRow = db.prepare(`
    SELECT COUNT(*) AS cnt FROM projector_pairings
    WHERE used_at IS NULL AND expires_at >= ?
  `).get(nowIso);
  return {
    devices,
    pendingPairingCodes: Number(pendingRow?.cnt || 0)
  };
}

async function revokeProjectorDevice(deviceId, revokedBy = 'kepegawaian') {
  const db = getDb();
  const nowIso = new Date().toISOString();
  const res = db.prepare(`
    UPDATE projector_devices
    SET revoked = 1, revoked_at = ?, revoked_by = ?
    WHERE id = ?
  `).run(nowIso, String(revokedBy || 'kepegawaian'), String(deviceId || ''));
  return res.changes > 0;
}

function formatCertificateRow(row) {
  if (!row) return null;
  return {
    ...row,
    is_dummy: Boolean(row.is_dummy),
    isDummy: Boolean(row.is_dummy),
    revoked_at: row.dicabut_at || null,
    revocation_reason: row.alasan_cabut || null
  };
}

async function saveCertificate(certData) {
  const db = getDb();
  const nowIso = certData.issuedAt ? new Date(certData.issuedAt).toISOString() : new Date().toISOString();
  const id = certData.id || certData.certId;
  const number = certData.number || certData.certificateNumber;
  const isDummy = Boolean(certData.isDummy || certData.is_dummy) ? 1 : 0;
  const dicabutAt = certData.dicabut_at || certData.revoked_at || certData.revokedAt || null;
  const alasanCabut = certData.alasan_cabut || certData.revocation_reason || certData.revocationReason || null;
  db.prepare(`
    INSERT INTO certificates (
      id, certificate_number, employee_id, nip, name, event_id, event_title,
      issued_at, verifier, verifier_title, pdf_url, crypto_hash, crypto_signature,
      is_dummy, status, alasan_cabut, dicabut_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      certificate_number = excluded.certificate_number,
      event_title = excluded.event_title,
      issued_at = excluded.issued_at,
      verifier = excluded.verifier,
      verifier_title = excluded.verifier_title,
      pdf_url = COALESCE(excluded.pdf_url, pdf_url),
      crypto_hash = excluded.crypto_hash,
      crypto_signature = excluded.crypto_signature,
      is_dummy = excluded.is_dummy,
      status = excluded.status,
      alasan_cabut = COALESCE(excluded.alasan_cabut, alasan_cabut),
      dicabut_at = COALESCE(excluded.dicabut_at, dicabut_at),
      updated_at = excluded.updated_at
  `).run(
    id,
    number,
    certData.employeeId || id,
    certData.nip || '',
    certData.name || '',
    certData.eventId || null,
    certData.eventTitle || '',
    nowIso,
    certData.verifier || 'Junaiddin Pagala, ST, M.T.',
    certData.verifierTitle || 'Kepala Balai Penjaminan Mutu Pendidikan Sultra',
    certData.pdfUrl || null,
    certData.cryptoHash || null,
    certData.cryptoSignature || null,
    isDummy,
    certData.status || 'aktif',
    alasanCabut,
    dicabutAt,
    nowIso,
    nowIso
  );
  return true;
}

async function getCertificateByIdOrNumber(query) {
  if (!query) return null;
  const clean = String(query).trim();
  const db = getDb();
  const row = db.prepare('SELECT * FROM certificates WHERE id = ? OR certificate_number = ? LIMIT 1').get(clean, clean);
  return formatCertificateRow(row);
}

async function getAllCertificates(includeDummy = false) {
  const db = getDb();
  const rows = includeDummy
    ? db.prepare('SELECT * FROM certificates ORDER BY issued_at DESC').all()
    : db.prepare('SELECT * FROM certificates WHERE is_dummy = 0 OR is_dummy IS NULL ORDER BY issued_at DESC').all();
  return rows.map(formatCertificateRow);
}

async function deleteDummyCertificates() {
  const db = getDb();
  const info = db.prepare("DELETE FROM certificates WHERE is_dummy = 1 OR id LIKE 'TEST%'").run();
  return { success: true, deleted: info.changes || 0 };
}

async function saveCertificateTemplate(templateData) {
  const db = getDb();
  const id = templateData.id || `tpl-${Date.now()}`;
  const nowIso = new Date().toISOString();
  const configObj = templateData.config_json || templateData.config || {};
  db.prepare(`
    INSERT INTO template_sertifikat (id, nama, file_latar, config_json, versi, aktif, dibuat_oleh, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      nama = excluded.nama,
      file_latar = excluded.file_latar,
      config_json = excluded.config_json,
      versi = excluded.versi,
      aktif = excluded.aktif,
      updated_at = excluded.updated_at
  `).run(
    id,
    templateData.nama || 'Template Sertifikat Kustom',
    templateData.file_latar || templateData.filePath || '',
    typeof configObj === 'string' ? configObj : JSON.stringify(configObj),
    parseInt(templateData.versi, 10) || 1,
    templateData.aktif !== false ? 1 : 0,
    templateData.dibuat_oleh || 'Admin Kepegawaian',
    nowIso,
    nowIso
  );
  return getCertificateTemplateById(id);
}

async function getAllCertificateTemplates() {
  const db = getDb();
  return db.prepare('SELECT * FROM template_sertifikat ORDER BY created_at DESC').all();
}

async function getCertificateTemplateById(id) {
  if (!id) return null;
  const db = getDb();
  return db.prepare('SELECT * FROM template_sertifikat WHERE id = ? LIMIT 1').get(id) || null;
}

async function saveIssuedCertificate(certData) {
  const db = getDb();
  const nowIso = certData.issued_at || new Date().toISOString();
  const id = certData.id || `cert-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
  const record = {
    id,
    event_id: certData.event_id || certData.eventId || null,
    pegawai_id: certData.pegawai_id || certData.pegawaiId || certData.employeeId,
    nomor: certData.nomor || certData.number,
    token: certData.token,
    template_id: certData.template_id || certData.templateId || 'preset-a',
    template_versi: parseInt(certData.template_versi || 1, 10),
    versi: parseInt(certData.versi || 1, 10),
    status: certData.status || 'valid',
    issued_at: nowIso,
    created_at: nowIso
  };
  db.prepare(`
    INSERT INTO sertifikat (id, event_id, pegawai_id, nomor, token, template_id, template_versi, versi, status, issued_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET status = excluded.status, versi = excluded.versi
  `).run(
    record.id, record.event_id, record.pegawai_id, record.nomor, record.token,
    record.template_id, record.template_versi, record.versi, record.status, record.issued_at, record.created_at
  );
  return record;
}

async function getCertificateByToken(token) {
  if (!token) return null;
  const db = getDb();
  return db.prepare('SELECT * FROM sertifikat WHERE token = ? LIMIT 1').get(String(token).trim()) || null;
}

async function getCertificatesByEmployeeId(pegawaiId) {
  if (!pegawaiId) return [];
  const db = getDb();
  return db.prepare('SELECT * FROM sertifikat WHERE pegawai_id = ? ORDER BY issued_at DESC').all(String(pegawaiId));
}

async function revokeCertificate(idOrToken, reason = 'Koreksi Data / Terbit Ulang') {
  const db = getDb();
  db.prepare(`
    UPDATE sertifikat SET status = 'revoked', revoked_at = ?, revocation_reason = ? WHERE id = ? OR token = ?
  `).run(new Date().toISOString(), reason, idOrToken, idOrToken);
  return true;
}

async function getNextCertificateSequence() {
  const db = getDb();
  let maxSeq = 0;
  for (const row of db.prepare('SELECT nomor FROM sertifikat').all()) {
    if (row.nomor) {
      const p1 = parseInt(String(row.nomor).split('/')[0], 10);
      if (!isNaN(p1) && p1 > maxSeq) maxSeq = p1;
    }
  }
  for (const row of db.prepare('SELECT certificate_number FROM certificates').all()) {
    if (row.certificate_number) {
      const p1 = parseInt(String(row.certificate_number).split('/')[0], 10);
      if (!isNaN(p1) && p1 > maxSeq) maxSeq = p1;
    }
  }
  return maxSeq + 1;
}

async function getAttendanceLogs(eventId = null) {
  const db = getDb();
  if (eventId) {
    return db.prepare('SELECT * FROM attendances WHERE event_id = ? ORDER BY attended_at DESC').all(String(eventId));
  }
  return db.prepare('SELECT * FROM attendances ORDER BY attended_at DESC LIMIT 500').all();
}

async function resetTestingData() {
  const db = getDb();
  db.prepare(`
    UPDATE employees SET
      attended = 0,
      attended_at = NULL,
      accumulated_jp = 0,
      lpti_status = 'none',
      lpti_file_name = NULL,
      lpti_file_path = NULL,
      lpti_revision_note = NULL,
      diklaim_oleh = NULL,
      diklaim_pada = NULL,
      diklaim_sampai = NULL,
      certificate_number = NULL,
      certificate_issued_at = NULL,
      attendance_photo_url = NULL,
      updated_at = ?
  `).run(new Date().toISOString());
  return true;
}

module.exports = {
  isConfigured: () => true,
  isDatabaseAvailable,
  isSqliteAvailable: isDatabaseAvailable,
  getDbPath,
  getDb,
  setDb,
  setDatabasePath,
  getMemoryStore,
  initDb,
  getAllEmployees,
  getEmployeeByIdOrNip,
  createEmployee,
  updateEmployee,
  deleteEmployee,
  resetEmployeePassword,
  ensureEmployeeJp,
  markEmployeeAttended,
  updateEmployeeLpti,
  verifyEmployeeLpti,
  saveEmployeeLpti: updateEmployeeLpti,
  updateLptiStatus: verifyEmployeeLpti,
  getNextUnclaimedLpti,
  bulkApproveLpti,
  claimLpti,
  releaseLptiClaim,
  approveLpti,
  reviseLpti,
  cancelLptiApproval,
  getLptiHistory,
  recordLptiHistory,
  preventLptiRiwayatModification,
  recordActivityLog,
  getActivityLogs,
  getAllEvents,
  getActiveEvent,
  getEventById,
  saveEvent,
  setEventManualOverride,
  activateEventById,
  completeEventById,
  syncEvents,
  deleteEventById,
  toggleActiveEventStatus,
  updateEventTemplate,
  updateEventCertSettings,
  verifyAdminCredentials,
  getAllAdmins,
  countActiveSuperadmins,
  createAdmin,
  updateAdmin,
  toggleAdminActive,
  resetAdminPassword,
  deleteAdmin,
  getSystemSettings,
  getAppSettings,
  saveAppSettings,
  uploadToStorage,
  getFile,
  resetTestingData,
  saveQrToken,
  isQrTokenValid,
  createProjectorPairingCode,
  redeemProjectorPairingCode,
  verifyProjectorDeviceToken,
  listProjectorDevices,
  revokeProjectorDevice,
  saveCertificate,
  getCertificateByIdOrNumber,
  getAllCertificates,
  deleteDummyCertificates,
  saveCertificateTemplate,
  getAllCertificateTemplates,
  getCertificateTemplateById,
  saveIssuedCertificate,
  getCertificateByToken,
  getCertificatesByEmployeeId,
  revokeCertificate,
  getNextCertificateSequence,
  getAttendanceLogs
};
