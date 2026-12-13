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
const { generateCertId } = require('./cert-crypto');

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
    ['events', 'template_id', 'TEXT REFERENCES certificate_templates(id) ON DELETE SET NULL'],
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
    ['certificates', 'key_version', "TEXT DEFAULT 'v1'"],
    ['certificates', 'template_id', 'TEXT DEFAULT NULL'],
    ['certificates', 'updated_at', "TEXT NOT NULL DEFAULT (datetime('now'))"],
    ['sertifikat', 'key_version', "TEXT DEFAULT 'v1'"]
  ];

  for (const [tbl, col, def] of alterCols) {
    try {
      const existingCols = db.prepare(`PRAGMA table_info(${tbl})`).all().map(c => c.name);
      if (!existingCols.includes(col)) {
        db.exec(`ALTER TABLE ${tbl} ADD COLUMN ${col} ${def}`);
      }
    } catch (_) {}
  }

  db.exec('CREATE INDEX IF NOT EXISTS idx_events_template_id ON events (template_id)');
  const defaultTemplateLayout = JSON.stringify(require('./certificate-generator').DEFAULT_LAYOUT_CONFIG);
  db.prepare(`
    INSERT OR IGNORE INTO certificate_templates (
      id, nama, file_path, layout_config, is_default, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 1, datetime('now'), datetime('now'))
  `).run(
    'template-senin-berseri-2026',
    'Template Resmi BPMP Sultra 2026',
    'uploads/templates/template-senin-berseri-2026.pdf',
    defaultTemplateLayout
  );
  // Kalibrasi otomatis layout bawaan template-senin-berseri-2026 bila masih memakai koordinat versi awal
  try {
    const existingDefaultTpl = db.prepare(
      'SELECT layout_config FROM certificate_templates WHERE id = ? LIMIT 1'
    ).get('template-senin-berseri-2026');
    const rawCfg = existingDefaultTpl?.layout_config;
    if (!rawCfg || (typeof rawCfg === 'string' && (
      !rawCfg.trim() ||
      rawCfg.includes('"xPct":73,"yPct":78') ||
      rawCfg.includes('"yPct":42') ||
      rawCfg.includes('"yPct":56.5') ||
      rawCfg.includes('"yPct":58.5')
    ))) {
      db.prepare("UPDATE certificate_templates SET layout_config = ?, updated_at = datetime('now') WHERE id = ?").run(
        defaultTemplateLayout,
        'template-senin-berseri-2026'
      );
    }
  } catch (_) {}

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

  // 2. Pastikan Event default hanya di-seed di mode testing agar produksi tetap bisa 0 kegiatan
  const eventCount = db.prepare('SELECT COUNT(*) AS cnt FROM events').get().cnt;
  if (eventCount === 0 && isTestContext()) {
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
    numberFormat: '{NO}/C6.26/Sertifikat/KP.04.00/{TAHUN}',
    startNumber: 1,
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
    templateId: row.template_id || certSettings.templateId || 'preset-a',
    selectedTemplateId: row.template_id || null,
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
  const finalCertNumber = certNumber || emp.certificate?.number || (await generateNextCertificateNumberForEvent(emp.eventId)).certNumber;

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
    const gen = await generateNextCertificateNumberForEvent(emp.eventId || null);
    const certNumber = gen.certNumber;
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
    ...(eventData.templateId ? { templateId: String(eventData.templateId).trim() } : {}),
    scheduleWindow: {
      jamMulai: eventData.jamMulai !== undefined ? (eventData.jamMulai || null) : (existingEv?.jamMulai || null),
      jamSelesai: eventData.jamSelesai !== undefined ? (eventData.jamSelesai || null) : (existingEv?.jamSelesai || null),
      statusManual: eventData.statusManual !== undefined ? (eventData.statusManual || null) : (existingEv?.statusManual || null)
    }
  };
  const selectedTemplateId = eventData.template_id !== undefined
    ? (eventData.template_id ? String(eventData.template_id).trim() : null)
    : (existingEv?.selectedTemplateId || null);

  const nowIso = new Date().toISOString();
  const db = getDb();
  db.prepare(`
    INSERT INTO events (
      id, title, jp, category, schedule, location, organizer,
      active, status, jam_mulai, jam_selesai, status_manual, template_id, cert_settings, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 'active', ?, ?, ?, ?, ?, ?, ?)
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
      template_id = excluded.template_id,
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
    selectedTemplateId,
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

function getEventUsageCountsSync(db, ev) {
  if (!ev) return { attendanceCount: 0, certificateCount: 0 };
  const evId = String(ev.id);
  const evTitle = ev.title ? String(ev.title).trim() : null;

  const attRowCount = db.prepare(`
    SELECT COUNT(*) AS cnt FROM attendances
    WHERE event_id = ? OR (event_id IS NULL AND ? IS NOT NULL AND event_title = ?)
  `).get(evId, evTitle, evTitle).cnt || 0;

  const empAttCount = db.prepare(`
    SELECT COUNT(*) AS cnt FROM employees
    WHERE attended = 1 AND (event_id = ? OR (? IS NOT NULL AND event_title = ?))
  `).get(evId, evTitle, evTitle).cnt || 0;

  const certRowCount = db.prepare(`
    SELECT COUNT(*) AS cnt FROM certificates
    WHERE event_id = ? OR (event_id IS NULL AND ? IS NOT NULL AND event_title = ?)
  `).get(evId, evTitle, evTitle).cnt || 0;

  const sertRowCount = db.prepare(`
    SELECT COUNT(*) AS cnt FROM sertifikat
    WHERE event_id = ? OR pegawai_id IN (
      SELECT id FROM employees WHERE event_id = ? OR (? IS NOT NULL AND event_title = ?)
    )
  `).get(evId, evId, evTitle, evTitle).cnt || 0;

  const empCertCount = db.prepare(`
    SELECT COUNT(*) AS cnt FROM employees
    WHERE certificate_number IS NOT NULL AND TRIM(certificate_number) != ''
      AND (event_id = ? OR (? IS NOT NULL AND event_title = ?))
  `).get(evId, evTitle, evTitle).cnt || 0;

  return {
    attendanceCount: Math.max(attRowCount, empAttCount),
    certificateCount: Math.max(certRowCount, sertRowCount, empCertCount)
  };
}

function deleteEventCascadeSync(db, id) {
  const cleanId = String(id || '').trim();
  if (!cleanId) {
    return { deleted: false, attendancesDeleted: 0, certificatesDeleted: 0, sertifikatDeleted: 0, employeesReset: 0 };
  }

  const ev = db.prepare('SELECT id, title, jp, active FROM events WHERE id = ? LIMIT 1').get(cleanId);
  if (!ev) {
    return { deleted: false, attendancesDeleted: 0, certificatesDeleted: 0, sertifikatDeleted: 0, employeesReset: 0 };
  }

  const evTitle = ev.title ? String(ev.title).trim() : null;
  const evJp = Number(ev.jp) || 0;
  const nowIso = new Date().toISOString();

  const linkedEmps = db.prepare(`
    SELECT id, nip, certificate_number FROM employees
    WHERE event_id = ? OR (? IS NOT NULL AND event_title = ?)
  `).all(cleanId, evTitle, evTitle);

  let certificatesDeleted = 0;
  let sertifikatDeleted = 0;

  // Hapus sertifikat yang terhubung langsung ke event_id atau event_title
  certificatesDeleted += db.prepare(`
    DELETE FROM certificates
    WHERE event_id = ? OR (event_id IS NULL AND ? IS NOT NULL AND event_title = ?)
  `).run(cleanId, evTitle, evTitle).changes || 0;

  sertifikatDeleted += db.prepare('DELETE FROM sertifikat WHERE event_id = ?').run(cleanId).changes || 0;

  // Hapus sertifikat dari pegawai yang mengikuti event ini (termasuk jika event_id pada sertifikat berbeda/null)
  for (const emp of linkedEmps) {
    if (emp.certificate_number && emp.nip) {
      certificatesDeleted += db.prepare(
        'DELETE FROM certificates WHERE certificate_number = ? AND nip = ?'
      ).run(String(emp.certificate_number).trim(), String(emp.nip).trim()).changes || 0;
    }
    sertifikatDeleted += db.prepare(
      'DELETE FROM sertifikat WHERE pegawai_id = ? OR pegawai_id = ?'
    ).run(String(emp.id), String(emp.nip || '')).changes || 0;
  }

  const attendancesDeleted = db.prepare(`
    DELETE FROM attendances
    WHERE event_id = ? OR (event_id IS NULL AND ? IS NOT NULL AND event_title = ?)
  `).run(cleanId, evTitle, evTitle).changes || 0;

  db.prepare('DELETE FROM qr_tokens WHERE event_id = ?').run(cleanId);

  const employeesReset = db.prepare(`
    UPDATE employees SET
      event_id = NULL,
      event_title = NULL,
      attended = 0,
      attended_at = NULL,
      accumulated_jp = CASE WHEN attended = 1 THEN MAX(0, COALESCE(accumulated_jp, 0) - ?) ELSE COALESCE(accumulated_jp, 0) END,
      lpti_status = 'none',
      lpti_file_name = NULL,
      lpti_file_original_name = NULL,
      lpti_file_path = NULL,
      lpti_file_size = NULL,
      lpti_file_data = NULL,
      lpti_uploaded_at = NULL,
      lpti_revision_note = NULL,
      lpti_catatan = NULL,
      diklaim_oleh = NULL,
      diklaim_pada = NULL,
      diklaim_sampai = NULL,
      diputuskan_oleh = NULL,
      diputuskan_nama = NULL,
      diputuskan_pada = NULL,
      certificate_number = NULL,
      certificate_issued_at = NULL,
      attendance_photo_url = NULL,
      updated_at = ?
    WHERE event_id = ? OR (? IS NOT NULL AND event_title = ?)
  `).run(evJp, nowIso, cleanId, evTitle, evTitle).changes || 0;

  const evInfo = db.prepare('DELETE FROM events WHERE id = ?').run(cleanId);

  return {
    deleted: (evInfo.changes || 0) > 0,
    id: ev.id,
    title: ev.title,
    attendancesDeleted,
    certificatesDeleted,
    sertifikatDeleted,
    employeesReset
  };
}

async function deleteEventById(id) {
  const db = getDb();
  const tx = db.transaction((targetId) => deleteEventCascadeSync(db, targetId));
  const res = tx(id);
  return Boolean(res.deleted);
}

async function getEventsWithUsageCounts() {
  const db = getDb();
  const events = db.prepare('SELECT id, title, jp, category, schedule, location, organizer, active, status FROM events ORDER BY created_at DESC').all();
  return events.map(ev => {
    const usage = getEventUsageCountsSync(db, ev);
    return {
      ...formatEventRow(ev),
      attendanceCount: usage.attendanceCount,
      certificateCount: usage.certificateCount,
      hasData: usage.attendanceCount > 0 || usage.certificateCount > 0
    };
  });
}

async function deleteEventsWithAttendanceOrCertificates() {
  const db = getDb();
  const tx = db.transaction(() => {
    const events = db.prepare('SELECT id, title, jp, active, status FROM events ORDER BY created_at DESC').all();
    const deletedEvents = [];
    let attendancesDeleted = 0;
    let certificatesDeleted = 0;
    let sertifikatDeleted = 0;
    let employeesReset = 0;

    for (const ev of events) {
      const usage = getEventUsageCountsSync(db, ev);
      if (usage.attendanceCount > 0 || usage.certificateCount > 0) {
        const res = deleteEventCascadeSync(db, ev.id);
        if (res.deleted) {
          deletedEvents.push({
            id: ev.id,
            title: ev.title,
            attendanceCount: usage.attendanceCount,
            certificateCount: usage.certificateCount
          });
          attendancesDeleted += res.attendancesDeleted;
          certificatesDeleted += res.certificatesDeleted;
          sertifikatDeleted += res.sertifikatDeleted;
          employeesReset += res.employeesReset;
        }
      }
    }

    // Pastikan jika masih ada kegiatan tersisa tetapi tidak ada yang aktif, kegiatan non-selesai terbaru tetap aktif
    const activeLeft = db.prepare('SELECT COUNT(*) AS cnt FROM events WHERE active = 1').get().cnt || 0;
    if (activeLeft === 0) {
      const candidate = db.prepare(
        "SELECT id FROM events WHERE status != 'completed' ORDER BY created_at DESC LIMIT 1"
      ).get() || db.prepare('SELECT id FROM events ORDER BY created_at DESC LIMIT 1').get();
      if (candidate) {
        db.prepare("UPDATE events SET active = 1, status = 'active', updated_at = ? WHERE id = ?").run(
          new Date().toISOString(),
          candidate.id
        );
      }
    }

    return {
      deletedCount: deletedEvents.length,
      deletedEvents,
      attendancesDeleted,
      certificatesDeleted,
      sertifikatDeleted,
      employeesReset
    };
  });
  return tx();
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
  const existingEv = await getEventById(id);
  const merged = {
    ...(existingEv?.certSettings || {}),
    ...(certSettings || {})
  };
  const db = getDb();
  db.prepare('UPDATE events SET cert_settings = ?, updated_at = ? WHERE id = ?').run(
    JSON.stringify(merged),
    new Date().toISOString(),
    String(id)
  );
  return getEventById(id);
}

async function updateEventTemplateId(id, templateId) {
  const ev = await getEventById(id);
  if (!ev) return null;
  const cleanTpl = templateId ? String(templateId).trim() : null;
  const nextCertSettings = {
    ...(ev.certSettings || {}),
    templateId: cleanTpl || 'preset-a'
  };
  const db = getDb();
  const matchingTemplate = cleanTpl
    ? db.prepare('SELECT id FROM certificate_templates WHERE id = ? LIMIT 1').get(cleanTpl)
    : null;
  const legacyPreset = cleanTpl && cleanTpl.startsWith('preset-') && !matchingTemplate;
  if (cleanTpl && !matchingTemplate && !legacyPreset) {
    throw new Error('Template sertifikat tidak ditemukan.');
  }
  db.prepare('UPDATE events SET template_id = ?, cert_settings = ?, updated_at = ? WHERE id = ?').run(
    matchingTemplate ? cleanTpl : null,
    JSON.stringify(nextCertSettings),
    new Date().toISOString(),
    String(ev.id)
  );
  return getEventById(ev.id);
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
    template_id: row.template_id || null,
    templateId: row.template_id || null,
    key_version: row.key_version || 'v1',
    keyVersion: row.key_version || 'v1',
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
  const keyVersion = certData.keyVersion || certData.key_version || 'v1';
  const templateId = certData.templateId || certData.template_id || null;
  db.prepare(`
    INSERT INTO certificates (
      id, certificate_number, employee_id, nip, name, event_id, event_title, template_id,
      issued_at, verifier, verifier_title, pdf_url, crypto_hash, crypto_signature,
      is_dummy, status, alasan_cabut, dicabut_at, key_version, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      certificate_number = excluded.certificate_number,
      event_title = excluded.event_title,
      template_id = COALESCE(excluded.template_id, template_id),
      issued_at = excluded.issued_at,
      verifier = excluded.verifier,
      verifier_title = excluded.verifier_title,
      pdf_url = COALESCE(excluded.pdf_url, pdf_url),
      crypto_hash = COALESCE(excluded.crypto_hash, crypto_hash),
      crypto_signature = COALESCE(excluded.crypto_signature, crypto_signature),
      is_dummy = excluded.is_dummy,
      status = excluded.status,
      alasan_cabut = COALESCE(excluded.alasan_cabut, alasan_cabut),
      dicabut_at = COALESCE(excluded.dicabut_at, dicabut_at),
      key_version = COALESCE(excluded.key_version, key_version),
      updated_at = excluded.updated_at
  `).run(
    id,
    number,
    certData.employeeId || id,
    certData.nip || '',
    certData.name || '',
    certData.eventId || null,
    certData.eventTitle || '',
    templateId,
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
    keyVersion,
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
  const nowIso = new Date().toISOString();
  const clean = String(idOrToken || '').trim();
  db.prepare(`
    UPDATE sertifikat SET status = 'revoked', revoked_at = ?, revocation_reason = ? WHERE id = ? OR token = ? OR nomor = ?
  `).run(nowIso, reason, clean, clean, clean);
  db.prepare(`
    UPDATE certificates SET status = 'revoked', dicabut_at = ?, alasan_cabut = ?, updated_at = ? WHERE id = ? OR certificate_number = ?
  `).run(nowIso, reason, nowIso, clean, clean);
  return true;
}

function normalizeCertStatus(rawStatus) {
  const s = String(rawStatus || '').toLowerCase().trim();
  if (s === 'revoked' || s === 'dicabut') return 'revoked';
  return 'valid';
}

async function getUnifiedCertificates(filters = {}) {
  const db = getDb();
  const includeDummy = Boolean(filters.includeDummy);
  const statusFilter = String(filters.status || 'all').toLowerCase();
  const eventFilter = String(filters.eventId || 'all').trim();
  const search = String(filters.search || '').toLowerCase().trim();

  const eventsList = db.prepare('SELECT id, title, jp, schedule, template_id FROM events').all();
  const eventMap = new Map(eventsList.map(ev => [String(ev.id), ev]));
  let templateMap = new Map();
  let defaultTemplate = null;
  try {
    const tplRows = db.prepare('SELECT id, nama, is_default FROM certificate_templates').all();
    templateMap = new Map(tplRows.map(t => [String(t.id), t.nama]));
    defaultTemplate = tplRows.find(t => t.is_default) || tplRows[0] || null;
  } catch (_) {}

  const unifiedMap = new Map();
  const seenNumbers = new Set();

  // 1. Dari tabel certificates (termasuk yang aktif & yang dicabut)
  const certRows = db.prepare('SELECT * FROM certificates ORDER BY issued_at DESC').all();
  for (const row of certRows) {
    const isDummy = Boolean(row.is_dummy || String(row.id || '').startsWith('TEST'));
    if (!includeDummy && isDummy) continue;

    const ev = row.event_id ? eventMap.get(String(row.event_id)) : null;
    const resolvedTplId = row.template_id || ev?.template_id || defaultTemplate?.id || null;
    const item = {
      id: row.id,
      certificateNumber: row.certificate_number,
      employeeId: row.employee_id,
      nip: row.nip || '',
      name: row.name || '-',
      eventId: row.event_id || null,
      eventTitle: row.event_title || ev?.title || 'Kegiatan Pelatihan BPMP Sultra',
      eventJp: Number(ev?.jp) || 2,
      templateId: resolvedTplId,
      templateName: (resolvedTplId && templateMap.get(String(resolvedTplId))) || defaultTemplate?.nama || resolvedTplId || '-',
      issuedAt: row.issued_at,
      verifier: row.verifier || 'Junaiddin Pagala, ST, M.T.',
      verifierTitle: row.verifier_title || 'Kepala Balai Penjaminan Mutu Pendidikan Sultra',
      status: normalizeCertStatus(row.status),
      revocationReason: row.alasan_cabut || null,
      revokedAt: row.dicabut_at || null,
      keyVersion: row.key_version || 'v1',
      cryptoHash: row.crypto_hash || null,
      hasCryptoSignature: Boolean(row.crypto_signature),
      isDummy,
      source: 'certificates'
    };
    unifiedMap.set(String(item.id), item);
    if (item.certificateNumber) seenNumbers.add(String(item.certificateNumber).trim());
  }

  // 2. Dari tabel sertifikat (jika belum tercakup di certificates)
  try {
    const sertRows = db.prepare(`
      SELECT s.*, e.nip AS emp_nip, e.name AS emp_name, e.event_id AS emp_event_id, e.event_title AS emp_event_title
      FROM sertifikat s
      LEFT JOIN employees e ON e.id = s.pegawai_id OR e.nip = s.pegawai_id
      ORDER BY s.issued_at DESC
    `).all();
    for (const s of sertRows) {
      const certNo = String(s.nomor || '').trim();
      const certId = s.token || s.id || (certNo && s.emp_nip ? generateCertId(certNo, s.emp_nip) : null);
      if (!certId) continue;
      if (unifiedMap.has(String(certId)) || (certNo && seenNumbers.has(certNo))) continue;

      const ev = s.emp_event_id ? eventMap.get(String(s.emp_event_id)) : null;
      unifiedMap.set(String(certId), {
        id: certId,
        certificateNumber: certNo || certId,
        employeeId: s.pegawai_id,
        nip: s.emp_nip || '',
        name: s.emp_name || '-',
        eventId: s.emp_event_id || null,
        eventTitle: s.emp_event_title || ev?.title || 'Kegiatan Pelatihan BPMP Sultra',
        eventJp: Number(ev?.jp) || 2,
        issuedAt: s.issued_at,
        verifier: 'Junaiddin Pagala, ST, M.T.',
        verifierTitle: 'Kepala Balai Penjaminan Mutu Pendidikan Sultra',
        status: normalizeCertStatus(s.status),
        revocationReason: s.revocation_reason || null,
        revokedAt: s.revoked_at || null,
        keyVersion: s.key_version || 'v1',
        cryptoHash: s.crypto_hash || null,
        hasCryptoSignature: Boolean(s.crypto_signature),
        isDummy: false,
        source: 'sertifikat'
      });
      if (certNo) seenNumbers.add(certNo);
    }
  } catch (_) {}

  // 3. Dari tabel employees yang sudah memiliki certificate_number tapi belum diindeks di certificates
  const empCertRows = db.prepare(`
    SELECT id, nip, name, event_id, event_title, certificate_number, certificate_issued_at,
           certificate_verifier, certificate_verifier_title
    FROM employees
    WHERE certificate_number IS NOT NULL AND TRIM(certificate_number) != ''
  `).all();
  for (const emp of empCertRows) {
    const certNo = String(emp.certificate_number).trim();
    if (seenNumbers.has(certNo)) continue;
    const certId = generateCertId(certNo, emp.nip);
    if (unifiedMap.has(String(certId))) continue;

    const ev = emp.event_id ? eventMap.get(String(emp.event_id)) : null;
    unifiedMap.set(String(certId), {
      id: certId,
      certificateNumber: certNo,
      employeeId: emp.id,
      nip: emp.nip || '',
      name: emp.name || '-',
      eventId: emp.event_id || null,
      eventTitle: emp.event_title || ev?.title || 'Kegiatan Pelatihan BPMP Sultra',
      eventJp: Number(ev?.jp) || 2,
      issuedAt: emp.certificate_issued_at || new Date().toISOString(),
      verifier: emp.certificate_verifier || 'Junaiddin Pagala, ST, M.T.',
      verifierTitle: emp.certificate_verifier_title || 'Kepala Balai Penjaminan Mutu Pendidikan Sultra',
      status: 'valid',
      revocationReason: null,
      revokedAt: null,
      keyVersion: 'v1',
      cryptoHash: null,
      hasCryptoSignature: false,
      isDummy: false,
      source: 'employees'
    });
    seenNumbers.add(certNo);
  }

  const allItems = Array.from(unifiedMap.values()).sort((a, b) => {
    const ta = new Date(a.issuedAt || 0).getTime() || 0;
    const tb = new Date(b.issuedAt || 0).getTime() || 0;
    return tb - ta;
  });

  const counts = {
    total: allItems.length,
    valid: allItems.filter(c => c.status === 'valid').length,
    revoked: allItems.filter(c => c.status === 'revoked').length
  };
  const byKeyVersion = {};
  for (const item of allItems) {
    const kv = item.keyVersion || 'v1';
    byKeyVersion[kv] = (byKeyVersion[kv] || 0) + 1;
  }

  const filtered = allItems.filter(item => {
    if (statusFilter === 'valid' || statusFilter === 'aktif') {
      if (item.status !== 'valid') return false;
    } else if (statusFilter === 'revoked' || statusFilter === 'dicabut') {
      if (item.status !== 'revoked') return false;
    }
    if (eventFilter && eventFilter !== 'all') {
      if (String(item.eventId || '') !== eventFilter) return false;
    }
    if (search) {
      const hay = `${item.id} ${item.certificateNumber} ${item.name} ${item.nip} ${item.eventTitle} ${item.revocationReason || ''}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  return {
    certificates: filtered,
    counts,
    byKeyVersion
  };
}

async function revokeUnifiedCertificate({ id, reason, actor = 'superadmin' }) {
  const cleanId = String(id || '').trim();
  const cleanReason = String(reason || '').trim();
  if (!cleanId) throw new Error('ID atau nomor sertifikat wajib diisi.');
  if (!cleanReason) throw new Error('Alasan pencabutan wajib diisi.');

  const db = getDb();
  const nowIso = new Date().toISOString();

  // Cari di seluruh sumber sertifikat
  const { certificates } = await getUnifiedCertificates({ includeDummy: true });
  const target = certificates.find(c =>
    String(c.id).toUpperCase() === cleanId.toUpperCase() ||
    String(c.certificateNumber).toUpperCase() === cleanId.toUpperCase()
  );
  if (!target) return null;

  const existingRow = db.prepare('SELECT id FROM certificates WHERE id = ? LIMIT 1').get(target.id);
  if (existingRow) {
    db.prepare(`
      UPDATE certificates
      SET status = 'revoked', alasan_cabut = ?, dicabut_at = ?, updated_at = ?
      WHERE id = ?
    `).run(cleanReason, nowIso, nowIso, target.id);
  } else {
    await saveCertificate({
      id: target.id,
      number: target.certificateNumber,
      employeeId: target.employeeId,
      nip: target.nip,
      name: target.name,
      eventId: target.eventId,
      eventTitle: target.eventTitle,
      issuedAt: target.issuedAt,
      verifier: target.verifier,
      verifierTitle: target.verifierTitle,
      cryptoHash: target.cryptoHash,
      isDummy: target.isDummy,
      status: 'revoked',
      alasan_cabut: cleanReason,
      dicabut_at: nowIso,
      keyVersion: target.keyVersion || 'v1'
    });
  }

  db.prepare(`
    UPDATE sertifikat
    SET status = 'revoked', revoked_at = ?, revocation_reason = ?
    WHERE id = ? OR token = ? OR nomor = ?
  `).run(nowIso, cleanReason, target.id, target.id, target.certificateNumber);

  return {
    ...target,
    status: 'revoked',
    revocationReason: cleanReason,
    revokedAt: nowIso,
    revokedBy: actor
  };
}

const DEFAULT_CERT_NUMBER_FORMAT = '{NO}/C6.26/Sertifikat/KP.04.00/{TAHUN}';
const ROMAN_MONTHS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

function normalizeCertificateNumberFormat(rawFormat) {
  const clean = String(rawFormat || '').trim();
  if (!clean) return DEFAULT_CERT_NUMBER_FORMAT;
  if (/\{NO\}/i.test(clean)) {
    return clean.replace(/\{NO\}/gi, '{NO}')
      .replace(/\{TAHUN\}/gi, '{TAHUN}')
      .replace(/\{BULAN_ROMAWI\}/gi, '{BULAN_ROMAWI}')
      .replace(/\{BULAN\}/gi, '{BULAN}');
  }
  return clean.startsWith('/') ? `{NO}${clean}` : `{NO}/${clean}`;
}

function formatCertificateNumber(seq, certSettings = {}, date = new Date()) {
  const safeSeq = Math.max(1, parseInt(seq, 10) || 1);
  const padNo = String(safeSeq).padStart(4, '0');
  const d = date instanceof Date && !isNaN(date.getTime()) ? date : new Date();
  const year = String(d.getFullYear());
  const monthIdx = d.getMonth();
  const month = String(monthIdx + 1).padStart(2, '0');
  const monthRoman = ROMAN_MONTHS[monthIdx] || 'I';
  const tpl = normalizeCertificateNumberFormat(certSettings?.numberFormat);
  return tpl
    .replace(/\{NO\}/g, padNo)
    .replace(/\{TAHUN\}/g, year)
    .replace(/\{BULAN_ROMAWI\}/g, monthRoman)
    .replace(/\{BULAN\}/g, month);
}

function buildNumberFormatRegex(numberFormat, date = new Date()) {
  const d = date instanceof Date && !isNaN(date.getTime()) ? date : new Date();
  const year = String(d.getFullYear());
  const tpl = normalizeCertificateNumberFormat(numberFormat);
  const escaped = tpl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = escaped
    .replace('\\{NO\\}', '(\\d+)')
    .replace(/\\\{TAHUN\\\}/g, year)
    .replace(/\\\{BULAN_ROMAWI\\\}/g, '[IVX]+')
    .replace(/\\\{BULAN\\\}/g, '\\d{2}');
  return new RegExp(`^${pattern}$`, 'i');
}

function isCertificateNumberTakenSync(db, certNumber) {
  const clean = String(certNumber || '').trim();
  if (!clean) return false;
  if (db.prepare('SELECT 1 FROM certificates WHERE certificate_number = ? LIMIT 1').get(clean)) return true;
  if (db.prepare('SELECT 1 FROM sertifikat WHERE nomor = ? LIMIT 1').get(clean)) return true;
  if (db.prepare('SELECT 1 FROM employees WHERE certificate_number = ? LIMIT 1').get(clean)) return true;
  return false;
}

async function generateNextCertificateNumberForEvent(eventOrId = null, date = new Date()) {
  const ev = (eventOrId && typeof eventOrId === 'object')
    ? eventOrId
    : (eventOrId ? await getEventById(eventOrId) : await getActiveEvent());

  const certSettings = ev?.certSettings || {};
  const numberFormat = normalizeCertificateNumberFormat(certSettings.numberFormat);
  const startNumber = Math.max(1, parseInt(certSettings.startNumber, 10) || 1);
  const matcher = buildNumberFormatRegex(numberFormat, date);
  const targetEventId = ev?.id ? String(ev.id) : null;

  const db = getDb();
  let maxSeq = 0;

  const considerRow = (rawNo, rowEventId) => {
    if (!rawNo) return;
    const str = String(rawNo).trim();
    const m = matcher.exec(str);
    if (m && m[1]) {
      const n = parseInt(m[1], 10);
      if (!isNaN(n) && n > maxSeq) maxSeq = n;
    } else if (targetEventId && rowEventId && String(rowEventId) === targetEventId) {
      const p1 = parseInt(str.split('/')[0], 10);
      if (!isNaN(p1) && p1 > maxSeq) maxSeq = p1;
    }
  };

  for (const row of db.prepare('SELECT nomor, event_id FROM sertifikat').all()) {
    considerRow(row.nomor, row.event_id);
  }
  for (const row of db.prepare('SELECT certificate_number, event_id FROM certificates').all()) {
    considerRow(row.certificate_number, row.event_id);
  }
  for (const row of db.prepare("SELECT certificate_number, event_id FROM employees WHERE certificate_number IS NOT NULL AND TRIM(certificate_number) != ''").all()) {
    considerRow(row.certificate_number, row.event_id);
  }

  let seq = Math.max(startNumber, maxSeq + 1);
  let certNumber = formatCertificateNumber(seq, { numberFormat }, date);
  while (isCertificateNumberTakenSync(db, certNumber)) {
    seq += 1;
    certNumber = formatCertificateNumber(seq, { numberFormat }, date);
  }

  return {
    certNumber,
    seq,
    numberFormat,
    startNumber
  };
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
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM attendances').run();
    db.prepare('DELETE FROM certificates').run();
    db.prepare('DELETE FROM sertifikat').run();
    db.prepare('DELETE FROM qr_tokens').run();
    db.prepare(`
      UPDATE employees SET
        event_id = NULL,
        event_title = NULL,
        attended = 0,
        attended_at = NULL,
        accumulated_jp = 0,
        lpti_status = 'none',
        lpti_file_name = NULL,
        lpti_file_original_name = NULL,
        lpti_file_path = NULL,
        lpti_file_size = NULL,
        lpti_file_data = NULL,
        lpti_uploaded_at = NULL,
        lpti_revision_note = NULL,
        lpti_catatan = NULL,
        diklaim_oleh = NULL,
        diklaim_pada = NULL,
        diklaim_sampai = NULL,
        diputuskan_oleh = NULL,
        diputuskan_nama = NULL,
        diputuskan_pada = NULL,
        certificate_number = NULL,
        certificate_issued_at = NULL,
        attendance_photo_url = NULL,
        updated_at = ?
    `).run(new Date().toISOString());
  });
  tx();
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
  getEventsWithUsageCounts,
  deleteEventsWithAttendanceOrCertificates,
  toggleActiveEventStatus,
  updateEventTemplate,
  updateEventCertSettings,
  updateEventTemplateId,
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
  getUnifiedCertificates,
  revokeUnifiedCertificate,
  deleteDummyCertificates,
  saveCertificateTemplate,
  getAllCertificateTemplates,
  getCertificateTemplateById,
  saveIssuedCertificate,
  getCertificateByToken,
  getCertificatesByEmployeeId,
  revokeCertificate,
  normalizeCertificateNumberFormat,
  formatCertificateNumber,
  generateNextCertificateNumberForEvent,
  getNextCertificateSequence,
  getAttendanceLogs
};
