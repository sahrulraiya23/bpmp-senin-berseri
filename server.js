const os = require('os');
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const QRCode = require('qrcode');
const {
  DEFAULT_LAYOUT_CONFIG,
  generateCertificatePdf,
  getTemplateRecord,
  invalidateTemplateCache,
  buildContentDispositionHeader
} = require('./certificate-generator');
const { PDFDocument } = require('pdf-lib');
const certificateService = require('./services/certificate');
const { 
  signCertificate, 
  generateCertId, 
  generateRandomCertId, 
  isValidCertIdFormat, 
  getProductionBaseUrl, 
  verifyCertificateSignature,
  verifyCertificateSignatureWithDetails,
  getKeystoreStatus,
  rotateEcdsaKey,
  exportProtectedKeyBackup,
  verifyProtectedKeyBackup,
  getActiveKeyVersion
} = require('./cert-crypto');
const {
  hashPassword,
  hashPasswordSync,
  verifyPassword,
  validatePassword,
  generateTempPassword,
  isBcryptHash
} = require('./utils/password');

const GENERIC_LOGIN_ERROR_MESSAGE = 'NIP/Username atau Password tidak valid.';

// Auto-load .env environment file (Node.js 20+)
if (typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile();
  } catch (e) {}
}

const db = require('./sqlite-adapter');
const sqliteDb = db;

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Paths & Environment
const IS_VERCEL = Boolean(process.env.VERCEL);
const BASE_DIR = __dirname;
const PUBLIC_DIR = fs.existsSync(path.join(BASE_DIR, 'public'))
  ? path.join(BASE_DIR, 'public')
  : path.join(BASE_DIR, 'templates');
const DATA_DIR = IS_VERCEL ? os.tmpdir() : BASE_DIR;
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads', 'lpti');
const TEMPLATE_DIR = path.join(DATA_DIR, 'uploads', 'templates');

// Ensure upload directories exist
[UPLOAD_DIR, TEMPLATE_DIR].forEach(dir => {
  try {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  } catch (e) {
    console.warn('Gagal membuat folder:', dir, e.message);
  }
});

// Static File Serving - Frontend Berada di PUBLIC_DIR dengan Cache-Control terukur
const staticCacheOptions = {
  etag: true,
  setHeaders(res, filePath) {
    const base = path.basename(filePath).toLowerCase();
    if (base === 'service-worker.js' || base === 'pwa-install.js' || base === 'manifest.json') {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    } else if (/\.(png|jpg|jpeg|webp|svg|woff2?|ttf|eot|ico)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'public, max-age=86400');
    } else if (/\.(css|js)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'public, max-age=3600');
    } else {
      res.setHeader('Cache-Control', 'no-cache');
    }
  }
};
app.use('/vendor', express.static(path.join(PUBLIC_DIR, 'vendor'), { maxAge: '7d', immutable: true }));
app.use('/lib', express.static(path.join(PUBLIC_DIR, 'lib'), { maxAge: '7d', immutable: true }));
// Guard HTML proyektor SEBELUM express.static agar /proyektor.html dan /azia/proyektor.html tidak bisa diakses tanpa peran Kepegawaian
app.get(['/proyektor', '/proyektor.html', '/qr', '/qr/', '/azia/proyektor.html'], (req, res, next) => requireProjectorPageMiddleware(req, res, next), (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'proyektor.html'));
});
app.use(express.static(PUBLIC_DIR, staticCacheOptions));
app.use('/azia', express.static(PUBLIC_DIR, staticCacheOptions));
app.use('/uploads/lpti', express.static(UPLOAD_DIR, { maxAge: '1h' }));
app.use('/uploads/templates', express.static(TEMPLATE_DIR, { maxAge: '1d' }));
if (IS_VERCEL) {
  app.use('/uploads/lpti', express.static(path.join(BASE_DIR, 'uploads', 'lpti')));
  app.use('/uploads/templates', express.static(path.join(BASE_DIR, 'uploads', 'templates')));
}

// Melayani file yang disimpan langsung di database SQLite (tabel files)
app.get('/api/files/:bucket/:filename', async (req, res) => {
  try {
    if (typeof db.getFile === 'function') {
      const file = await db.getFile(req.params.bucket, req.params.filename);
      if (file && file.fileBuffer) {
        res.setHeader('Content-Type', file.contentType || 'application/octet-stream');
        res.setHeader('Cache-Control', 'public, max-age=86400');
        return res.send(file.fileBuffer);
      }
    }
    return res.status(404).send('Berkas tidak ditemukan.');
  } catch (e) {
    return res.status(500).send('Gagal membaca berkas: ' + e.message);
  }
});

// Admin session store (Stateless HMAC-signed token + fallback memory map)
const JWT_SECRET = process.env.SESSION_SECRET || 'bpmp-senin-berseri-secret-key-2026';
const QR_SECRET = process.env.QR_SECRET || crypto.createHmac('sha256', JWT_SECRET).update('bpmp-aula-qr-key-v2').digest('hex');
const ADMIN_SESSION_MINUTES = Math.max(5, parseInt(process.env.ADMIN_SESSION_MINUTES, 10) || (30 * 24 * 60)); // 43.200 menit (30 hari)
const PROJECTOR_SESSION_MINUTES = Math.max(5, parseInt(process.env.PROJECTOR_SESSION_MINUTES, 10) || (12 * 60)); // 720 menit (12 jam)
const EMPLOYEE_SESSION_MINUTES = Math.max(5, parseInt(process.env.EMPLOYEE_SESSION_MINUTES, 10) || (7 * 24 * 60)); // 10.080 menit (7 hari)
const SESSION_WARN_MINUTES = Math.max(1, parseInt(process.env.SESSION_WARN_MINUTES, 10) || 10); // 10 menit sebelum berakhir
const ADMIN_SESSION_TTL_SEC = ADMIN_SESSION_MINUTES * 60;
const PROJECTOR_SESSION_TTL_SEC = PROJECTOR_SESSION_MINUTES * 60;
const EMPLOYEE_SESSION_TTL_SEC = EMPLOYEE_SESSION_MINUTES * 60;
const adminSessions = new Map();

function getSessionPolicy() {
  return {
    adminMinutes: ADMIN_SESSION_MINUTES,
    employeeMinutes: EMPLOYEE_SESSION_MINUTES,
    projectorMinutes: PROJECTOR_SESSION_MINUTES,
    warnMinutes: SESSION_WARN_MINUTES
  };
}

function createAdminToken(admin, customTtlSec = ADMIN_SESSION_TTL_SEC) {
  const peran = admin.peran || admin.role || (admin.username === 'superadmin' ? 'superadmin' : 'kepegawaian');
  const isSuper = peran === 'superadmin' || admin.username === 'superadmin';
  const ttlSec = Number(customTtlSec) > 0 ? Number(customTtlSec) : ADMIN_SESSION_TTL_SEC;
  const nowSec = Math.floor(Date.now() / 1000);
  const exp = nowSec + ttlSec;
  const payload = {
    id: admin.id,
    u: admin.username,
    r: isSuper ? 'superadmin' : 'kepegawaian',
    peran: isSuper ? 'superadmin' : 'kepegawaian',
    n: admin.name || (isSuper ? 'Super Administrator BPMP Sultra' : 'Petugas Kepegawaian'),
    wajib_ganti_password: Boolean(admin.wajib_ganti_password),
    iat: nowSec,
    exp
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto.createHmac('sha256', JWT_SECRET).update(body).digest('base64url');
  const token = `adm.${body}.${signature}`;
  adminSessions.set(token, { admin, createdAt: Date.now(), exp: exp * 1000 });
  return token;
}

function getTokenExpiryMs(token) {
  if (!token || typeof token !== 'string') return null;
  const clean = token.trim();
  if (clean.startsWith('adm.') || clean.startsWith('emp.')) {
    const parts = clean.split('.');
    if (parts.length === 3) {
      try {
        const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
        if (payload.exp) return Number(payload.exp) * 1000;
      } catch (_) {}
    }
  }
  return null;
}

function verifyAdminToken(token) {
  if (!token || typeof token !== 'string') return null;
  const clean = token.trim();
  
  // Format token stateless: adm.<base64url>.<signature>
  if (clean.startsWith('adm.')) {
    const parts = clean.split('.');
    if (parts.length === 3) {
      const [, body, sig] = parts;
      const expectedSig = crypto.createHmac('sha256', JWT_SECRET).update(body).digest('base64url');
      if (sig === expectedSig) {
        try {
          const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
          if (!payload.exp || payload.exp > Math.floor(Date.now() / 1000)) {
            const isSuper = payload.r === 'superadmin' || payload.peran === 'superadmin' || payload.u === 'superadmin';
            return {
              id: payload.id,
              username: payload.u || (isSuper ? 'superadmin' : 'admin'),
              role: isSuper ? 'superadmin' : 'kepegawaian',
              peran: isSuper ? 'superadmin' : 'kepegawaian',
              name: payload.n || (isSuper ? 'Super Administrator BPMP Sultra' : 'Petugas Kepegawaian'),
              wajib_ganti_password: Boolean(payload.wajib_ganti_password),
              exp: payload.exp ? Number(payload.exp) * 1000 : null
            };
          }
        } catch (e) {}
      }
    }
  }

  // Fallback ke memori map jika ada token sesi lama
  if (adminSessions.has(clean)) {
    const session = adminSessions.get(clean);
    if (Date.now() - session.createdAt < ADMIN_SESSION_TTL_SEC * 1000) {
      return {
        ...session.admin,
        exp: session.createdAt + ADMIN_SESSION_TTL_SEC * 1000
      };
    }
  }

  return null;
}

function getAdminFromToken(authHeader, cookieHeader) {
  let token = null;
  if (authHeader) {
    token = authHeader.replace(/^Bearer\s+/i, '').trim();
  }
  if (!token && cookieHeader) {
    const match = cookieHeader.match(/admin_token=([^;]+)/);
    if (match) token = decodeURIComponent(match[1].trim());
  }
  return verifyAdminToken(token);
}

function createEmployeeSessionToken(employee) {
  if (!employee || !employee.nip) return '';
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = {
    nip: String(employee.nip).trim(),
    id: String(employee.id || employee.nip).trim(),
    iat: nowSec,
    exp: nowSec + EMPLOYEE_SESSION_TTL_SEC
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(body).digest('base64url');
  return `emp.${body}.${sig}`;
}

function verifyEmployeeSessionToken(rawToken) {
  if (!rawToken || typeof rawToken !== 'string') return null;
  const clean = rawToken.trim();
  if (clean.startsWith('emp.')) {
    const parts = clean.split('.');
    if (parts.length === 3) {
      const [, body, sig] = parts;
      const expectedSig = crypto.createHmac('sha256', JWT_SECRET).update(body).digest('base64url');
      if (sig === expectedSig) {
        try {
          const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
          if (!payload.exp || payload.exp > Math.floor(Date.now() / 1000)) {
            return {
              nip: payload.nip,
              id: payload.id,
              exp: payload.exp ? Number(payload.exp) * 1000 : Date.now() + EMPLOYEE_SESSION_TTL_SEC * 1000
            };
          }
          return null;
        } catch (_) {
          return null;
        }
      }
    }
    return null;
  }
  // Kompatibilitas mundur format lama nip:hash
  if (clean.includes(':')) {
    const nip = clean.split(':')[0];
    if (nip) return { nip, id: nip, exp: Date.now() + EMPLOYEE_SESSION_TTL_SEC * 1000 };
  }
  return null;
}

function getEmployeeSessionDetails(req) {
  const cookieHeader = req.headers.cookie || '';
  const matchCookie = cookieHeader.match(/employee_session=([^;]+)/);
  if (matchCookie) {
    const raw = decodeURIComponent(matchCookie[1].trim());
    const verified = verifyEmployeeSessionToken(raw);
    if (verified && verified.nip) return verified;
  }
  const headerToken = req.headers['x-employee-session'];
  if (headerToken) {
    const verified = verifyEmployeeSessionToken(String(headerToken));
    if (verified && verified.nip) return verified;
  }
  if (req.headers['x-employee-nip']) {
    const nip = String(req.headers['x-employee-nip']).trim();
    return { nip, id: nip, exp: null };
  }
  if (req.query.sessionNip) {
    const nip = String(req.query.sessionNip).trim();
    return { nip, id: nip, exp: null };
  }
  return null;
}

function getEmployeeFromRequest(req) {
  const details = getEmployeeSessionDetails(req);
  return details ? details.nip : null;
}

function isAuthorizedProjectorRole(admin) {
  if (!admin) return false;
  const role = String(admin.peran || admin.role || '').toLowerCase();
  return role === 'kepegawaian' || role === 'superadmin' || role === 'admin';
}

async function getProjectorDeviceFromRequest(req) {
  let rawToken = null;
  if (req.headers['x-projector-device']) {
    rawToken = String(req.headers['x-projector-device']).trim();
  } else if (req.headers.cookie) {
    const match = req.headers.cookie.match(/projector_device=([^;]+)/);
    if (match) rawToken = decodeURIComponent(match[1].trim());
  }
  if (!rawToken || typeof db.verifyProjectorDeviceToken !== 'function') return null;
  try {
    return await db.verifyProjectorDeviceToken(rawToken);
  } catch (_) {
    return null;
  }
}

async function requireProjectorApiMiddleware(req, res, next) {
  const admin = getAdminFromToken(req.headers.authorization, req.headers.cookie);
  if (isAuthorizedProjectorRole(admin)) {
    req.admin = admin;
    return next();
  }
  const device = await getProjectorDeviceFromRequest(req);
  if (device) {
    req.projectorDevice = device;
    return next();
  }
  const empSession = getEmployeeSessionDetails(req);
  if (empSession && empSession.nip) {
    return res.status(403).json({
      success: false,
      code: 'FORBIDDEN_ROLE',
      message: 'Akses ditolak: Layar QR Aula hanya dapat diakses oleh Bagian Kepegawaian atau Superadmin.'
    });
  }
  return res.status(401).json({
    success: false,
    code: 'UNAUTHORIZED',
    message: 'Autentikasi Bagian Kepegawaian atau perangkat proyektor terpasang diperlukan untuk mengakses QR Aula.'
  });
}

async function requireProjectorPageMiddleware(req, res, next) {
  const admin = getAdminFromToken(req.headers.authorization, req.headers.cookie);
  if (isAuthorizedProjectorRole(admin)) {
    req.admin = admin;
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    return next();
  }
  const device = await getProjectorDeviceFromRequest(req);
  if (device) {
    req.projectorDevice = device;
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    return next();
  }
  const wantsJson = Boolean(
    req.xhr ||
    (req.headers.accept && req.headers.accept.includes('application/json') && !req.headers.accept.includes('text/html'))
  );
  const empSession = getEmployeeSessionDetails(req);
  if (empSession && empSession.nip) {
    if (wantsJson) {
      return res.status(403).json({
        success: false,
        code: 'FORBIDDEN_ROLE',
        message: 'Akses ditolak: Akun ASN tidak memiliki wewenang membuka Layar QR Aula.'
      });
    }
    return res.status(403).send(`<!DOCTYPE html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Akses Ditolak — Layar QR Aula</title>
<link rel="stylesheet" href="/vendor/tabler/css/tabler.min.css"></head>
<body style="background:#0A2240;color:#FFFFFF;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;">
<div class="card p-4 p-md-5 text-center shadow-lg" style="max-width:520px;background:#FFFFFF;color:#0A2240;border-top:4px solid #F2A900;">
<h1 class="h2 fw-bold mb-2">Akses Ditolak (403)</h1>
<p class="text-secondary mb-4">Halaman <strong>Layar QR Aula</strong> hanya diperuntukkan bagi Bagian Kepegawaian dan Superadmin.</p>
<div class="d-flex flex-wrap justify-content-center gap-2">
<a href="/pegawai" class="btn btn-primary fw-bold">Kembali ke Portal ASN</a>
<a href="/admin/login?redirect=/proyektor" class="btn btn-outline-primary">Masuk sebagai Kepegawaian</a>
</div></div></body></html>`);
  }
  if (wantsJson) {
    return res.status(401).json({
      success: false,
      code: 'UNAUTHORIZED',
      message: 'Silakan masuk sebagai Bagian Kepegawaian untuk membuka Layar QR Aula.'
    });
  }
  return res.redirect('/admin/login?redirect=' + encodeURIComponent('/proyektor'));
}

// Multer Storage for LPTI PDFs
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    cb(null, UPLOAD_DIR);
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E6);
    const cleanOriginalName = file.originalname.replace(/[^a-zA-Z0-9_.-]/g, '_');
    cb(null, `LPTI-${uniqueSuffix}-${cleanOriginalName}`);
  }
});

const upload = multer({
  storage: storage,
  limits: { fileSize: 15 * 1024 * 1024 }, // 15MB
  fileFilter: function (req, file, cb) {
    if (file.mimetype === 'application/pdf' || path.extname(file.originalname).toLowerCase() === '.pdf') {
      cb(null, true);
    } else {
      cb(new Error('Hanya file berformat PDF (.pdf) yang diperbolehkan!'));
    }
  }
});

// Multer Storage for Certificate Templates (PDF & Images)
const templateStorage = multer.diskStorage({
  destination: function (req, file, cb) {
    if (!fs.existsSync(TEMPLATE_DIR)) fs.mkdirSync(TEMPLATE_DIR, { recursive: true });
    cb(null, TEMPLATE_DIR);
  },
  filename: function (req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase();
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E6);
    cb(null, `TEMPLATE-${uniqueSuffix}${ext}`);
  }
});

const uploadTemplate = multer({
  storage: templateStorage,
  limits: { fileSize: 20 * 1024 * 1024 }, // 20MB
  fileFilter: function (req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase();
    const mime = (file.mimetype || '').toLowerCase();
    const allowedExts = ['.pdf', '.jpg', '.jpeg', '.png'];
    const allowedMimes = ['application/pdf', 'image/jpeg', 'image/png', 'image/jpg'];
    if (allowedExts.includes(ext) || allowedMimes.includes(mime)) {
      cb(null, true);
    } else {
      cb(new Error('Format file tidak didukung! Harap unggah Foto (.JPG, .PNG) atau Dokumen PDF (.PDF).'));
    }
  }
});

const dataDrivenTemplateUpload = multer({
  storage: multer.diskStorage({
    destination(req, file, cb) {
      if (!fs.existsSync(TEMPLATE_DIR)) fs.mkdirSync(TEMPLATE_DIR, { recursive: true });
      cb(null, TEMPLATE_DIR);
    },
    filename(req, file, cb) {
      cb(null, `tpl-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.pdf`);
    }
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter(req, file, cb) {
    const isPdfExtension = path.extname(file.originalname).toLowerCase() === '.pdf';
    const isPdfMime = ['application/pdf', 'application/x-pdf'].includes(String(file.mimetype || '').toLowerCase());
    if (isPdfExtension && isPdfMime) return cb(null, true);
    return cb(new Error('File template harus berformat PDF (.pdf) dengan MIME application/pdf.'));
  }
});

// ========================================================
// STATELESS DYNAMIC QR CODE ENGINE (30s Window + 10s Transition Grace)
// ========================================================
const TOKEN_WINDOW_SECONDS = 30;
const QR_PREVIOUS_GRACE_SECONDS = 10;

function getTokenForTimeWindow(windowIndex, eventId = 'EVT-001') {
  const hmac = crypto.createHmac('sha256', QR_SECRET);
  hmac.update(`${String(eventId || 'EVT-DEFAULT')}:${String(windowIndex)}`);
  const hash = hmac.digest('hex').toUpperCase();
  return 'LPTI-' + hash.substring(0, 6);
}

function getCurrentQrState(eventId = 'EVT-001') {
  const now = Date.now();
  const windowMs = TOKEN_WINDOW_SECONDS * 1000;
  const currentWindow = Math.floor(now / windowMs);
  const elapsedSeconds = Math.floor((now % windowMs) / 1000);
  const remainingSeconds = Math.max(1, TOKEN_WINDOW_SECONDS - elapsedSeconds);
  const validUntil = (currentWindow + 1) * windowMs;

  const token = getTokenForTimeWindow(currentWindow, eventId);
  const previousToken = getTokenForTimeWindow(currentWindow - 1, eventId);

  return {
    token,
    previousToken,
    elapsedSeconds,
    withinPreviousGrace: elapsedSeconds <= QR_PREVIOUS_GRACE_SECONDS,
    remainingSeconds,
    validUntil,
    duration: TOKEN_WINDOW_SECONDS
  };
}

async function getProjectorAttendanceSummary(eventId) {
  const allEmployees = (await db.getAllEmployees()) || [];
  const total = allEmployees.length;
  const present = allEmployees.filter(e =>
    Boolean(e.attended) && (!eventId || !e.eventId || String(e.eventId) === String(eventId))
  ).length;
  return { present, total };
}

// Endpoint Current Dynamic QR Code (Wajib Kepegawaian/Superadmin + 423 di luar jam berlangsung)
app.get('/api/qr/current', requireProjectorApiMiddleware, async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    let targetEvent = null;
    const requestedId = req.query.eventId || req.query.id;
    if (requestedId) {
      targetEvent = await db.getEventById(requestedId);
    }
    if (!targetEvent) {
      targetEvent = await db.getActiveEvent();
    }

    const nowMs = Date.now();
    const derivedStatus = getEventDerivedStatus(targetEvent, nowMs);
    const attendance = await getProjectorAttendanceSummary(targetEvent ? targetEvent.id : null);

    if (!targetEvent || !targetEvent.title || derivedStatus.code !== 'berlangsung' || !derivedStatus.isPresensiAllowed) {
      return res.status(423).json({
        success: false,
        active: false,
        code: derivedStatus.code === 'selesai' ? 'EVENT_ENDED' : 'EVENT_NOT_STARTED',
        status: derivedStatus.code,
        derivedStatus,
        serverTimeMs: nowMs,
        opensAtText: derivedStatus.opensAtText,
        closesAtText: derivedStatus.closesAtText,
        startsInSeconds: derivedStatus.startsInSeconds,
        jamMulai: derivedStatus.jamMulai,
        jamSelesai: derivedStatus.jamSelesai,
        message: derivedStatus.reason || 'QR presensi belum dibuka karena kegiatan belum berlangsung.',
        eventId: targetEvent ? targetEvent.id : null,
        eventTitle: targetEvent ? targetEvent.title : '',
        eventCategory: targetEvent ? (targetEvent.category || '') : '',
        eventSchedule: targetEvent ? (targetEvent.schedule || '') : '',
        eventLocation: targetEvent ? (targetEvent.location || '') : '',
        eventJp: targetEvent ? Number(targetEvent.jp || 2) : 2,
        attendance,
        operatorMode: req.admin ? 'admin' : 'device',
        deviceLabel: req.projectorDevice ? req.projectorDevice.label : null
      });
    }

    const qrState = getCurrentQrState(targetEvent.id);

    // Simpan token QR aktif ke database (tabel qr_tokens & events)
    if (typeof db.saveQrToken === 'function') {
      try {
        await db.saveQrToken(targetEvent.id, qrState.token, qrState.validUntil);
      } catch (errSaveQr) {
        console.warn('Gagal menyimpan token QR ke DB:', errSaveQr.message);
      }
    }

    const protocol = req.headers['x-forwarded-proto'] || req.protocol || 'http';
    const host = req.headers['x-forwarded-host'] || req.get('host') || `localhost:${PORT}`;
    const scanUrl = `${protocol}://${host}/pegawai?token=${qrState.token}&event=${targetEvent.id}&action=presensi`;

    const qrOptions = {
      errorCorrectionLevel: 'M',
      margin: 4,
      color: {
        dark: '#000000',
        light: '#FFFFFF'
      }
    };
    const [qrSvg, qrDataUrl] = await Promise.all([
      QRCode.toString(scanUrl, { ...qrOptions, type: 'svg' }),
      QRCode.toDataURL(scanUrl, { ...qrOptions, width: 480 })
    ]);

    res.json({
      success: true,
      active: true,
      status: 'berlangsung',
      derivedStatus,
      serverTimeMs: nowMs,
      token: qrState.token,
      duration: qrState.duration,
      remainingSeconds: qrState.remainingSeconds,
      validUntil: qrState.validUntil,
      eventId: targetEvent.id,
      eventTitle: targetEvent.title,
      eventCategory: targetEvent.category || '',
      eventSchedule: targetEvent.schedule || '',
      eventLocation: targetEvent.location || '',
      eventJp: Number(targetEvent.jp || 2),
      attendance,
      operatorMode: req.admin ? 'admin' : 'device',
      deviceLabel: req.projectorDevice ? req.projectorDevice.label : null,
      scanUrl: scanUrl,
      qrSvg: qrSvg,
      qrImage: qrDataUrl
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Gagal menghasilkan QR Code: ' + error.message });
  }
});

// ========================================================
// PAIRING PERANGKAT PROYEKTOR (6-DIGIT SEKALI PAKAI + CABUT)
// ========================================================
app.post('/api/projector/pairing-codes', requireAdminMiddleware, async (req, res) => {
  try {
    const label = String(req.body?.label || 'Proyektor Aula Utama').trim();
    const createdBy = req.admin?.username || req.admin?.name || 'kepegawaian';
    const created = await db.createProjectorPairingCode({ label, createdBy, ttlMinutes: 15 });
    if (typeof db.recordActivityLog === 'function') {
      const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
      await db.recordActivityLog({
        aktor_id: createdBy,
        aktor_nama: req.admin?.name || createdBy,
        aksi: 'buat_kode_proyektor',
        target: created.id,
        keterangan: `Membuat kode pemasangan 6-digit sekali pakai untuk "${created.label}"`,
        ip: clientIp
      });
    }
    res.json({ success: true, pairing: created });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Gagal membuat kode pemasangan: ' + err.message });
  }
});

app.get('/api/projector/devices', requireAdminMiddleware, async (req, res) => {
  try {
    const result = await db.listProjectorDevices();
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Gagal memuat daftar perangkat proyektor: ' + err.message });
  }
});

app.post('/api/projector/devices/:id/revoke', requireAdminMiddleware, async (req, res) => {
  try {
    const actor = req.admin?.username || req.admin?.name || 'kepegawaian';
    const ok = await db.revokeProjectorDevice(req.params.id, actor);
    if (!ok) {
      return res.status(404).json({ success: false, message: 'Perangkat proyektor tidak ditemukan.' });
    }
    if (typeof db.recordActivityLog === 'function') {
      const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
      await db.recordActivityLog({
        aktor_id: actor,
        aktor_nama: req.admin?.name || actor,
        aksi: 'cabut_perangkat_proyektor',
        target: req.params.id,
        keterangan: `Mencabut akses perangkat proyektor ${req.params.id}`,
        ip: clientIp
      });
    }
    res.json({ success: true, message: 'Akses perangkat proyektor berhasil dicabut.' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Gagal mencabut perangkat: ' + err.message });
  }
});

app.post('/api/projector/pair', async (req, res) => {
  try {
    const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
    const rateKey = `pair_${ip}`;
    const rateCheck = checkLoginRateLimit(rateKey);
    if (!rateCheck.allowed) {
      return res.status(429).json({ success: false, message: rateCheck.message });
    }

    const code = String(req.body?.code || '').replace(/\D/g, '');
    if (code.length !== 6) {
      return res.status(400).json({ success: false, message: 'Masukkan tepat 6 digit kode pemasangan dari Bagian Kepegawaian.' });
    }

    const redeemed = await db.redeemProjectorPairingCode(code, req.headers['user-agent'] || '');
    if (!redeemed) {
      recordLoginFailure(rateKey);
      return res.status(401).json({
        success: false,
        message: 'Kode pemasangan tidak valid, sudah terpakai, atau telah kedaluwarsa.'
      });
    }

    clearLoginAttempts(rateKey);
    res.setHeader(
      'Set-Cookie',
      `projector_device=${encodeURIComponent(redeemed.deviceToken)}; Path=/; Max-Age=${PROJECTOR_SESSION_TTL_SEC}; HttpOnly; SameSite=Lax`
    );
    return res.json({
      success: true,
      message: `Perangkat "${redeemed.label}" berhasil dipasang ke Layar QR Aula.`,
      deviceId: redeemed.deviceId,
      label: redeemed.label,
      redirectUrl: '/proyektor',
      ttlSeconds: PROJECTOR_SESSION_TTL_SEC
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Gagal memverifikasi kode pemasangan: ' + err.message });
  }
});

// ========================================================
// AUTHENTICATION APIs
// ========================================================

// 1. Admin Login (Soft UI Console)
app.post('/api/auth/admin-login', async (req, res) => {
  const { username, password } = req.body || {};
  const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';

  if (!username || !password) {
    return res.status(400).json({ success: false, message: 'Username dan Password admin wajib diisi!' });
  }

  const cleanU = String(username).trim();
  const cleanP = String(password).trim();
  const ipKey = `ip_${ip}`;
  const accountKey = `admin_${cleanU.toLowerCase()}`;

  // Rate Limiting per IP dan per akun
  const ipCheck = checkLoginRateLimit(ipKey);
  if (!ipCheck.allowed) {
    return res.status(429).json({ success: false, message: ipCheck.message });
  }
  const accCheck = checkLoginRateLimit(accountKey);
  if (!accCheck.allowed) {
    return res.status(429).json({ success: false, message: accCheck.message });
  }

  const admin = await db.verifyAdminCredentials(cleanU, cleanP);
  if (admin && (admin.error === 'INACTIVE' || admin.aktif === false)) {
    return res.status(403).json({
      success: false,
      inactive: true,
      message: 'Akun administrator Anda telah dinonaktifkan. Silakan hubungi Super Administrator.'
    });
  }

  if (!admin || !admin.id || admin.error) {
    recordLoginFailure(ipKey);
    recordLoginFailure(accountKey);
    return res.status(401).json({
      success: false,
      message: GENERIC_LOGIN_ERROR_MESSAGE
    });
  }

  // Login berhasil -> hapus tracker kegagalan
  clearLoginAttempts(ipKey);
  clearLoginAttempts(accountKey);

  const isProjectorMode = String(req.body?.mode || '').toLowerCase() === 'projector' || Boolean(req.body?.projector);
  const ttlSec = isProjectorMode ? PROJECTOR_SESSION_TTL_SEC : ADMIN_SESSION_TTL_SEC;
  const ttlMinutes = Math.round(ttlSec / 60);
  const token = createAdminToken(admin, ttlSec);
  const sessionExpiresAt = getTokenExpiryMs(token) || (Date.now() + ttlSec * 1000);

  // Set HTTP Cookie untuk keamanan ganda dan persistensi
  res.setHeader('Set-Cookie', `admin_token=${token}; Path=/; Max-Age=${ttlSec}; SameSite=Lax`);

  const isSuper = admin.role === 'superadmin' || admin.username === 'superadmin';

  res.json({
    success: true,
    message: `Selamat datang, ${admin.name}!`,
    token: token,
    sessionExpiresAt,
    ttlSeconds: ttlSec,
    sessionTtlMinutes: ttlMinutes,
    warnThresholdMinutes: SESSION_WARN_MINUTES,
    sessionPolicy: getSessionPolicy(),
    admin: {
      id: admin.id,
      username: admin.username,
      name: admin.name,
      role: admin.role,
      peran: admin.peran,
      wajib_ganti_password: Boolean(admin.wajib_ganti_password)
    },
    wajib_ganti_password: Boolean(admin.wajib_ganti_password),
    redirectUrl: isSuper ? '/superadmin' : '/admin'
  });
});

// 2. Admin Check Session
app.get('/api/auth/admin-check', (req, res) => {
  const admin = getAdminFromToken(req.headers.authorization, req.headers.cookie);
  if (!admin) {
    return res.status(401).json({ success: false, authenticated: false, message: 'Sesi admin tidak valid atau telah berakhir.' });
  }
  const isProduction = process.env.NODE_ENV === 'production' || process.env.APP_ENV === 'production' || Boolean(process.env.VERCEL);
  res.json({
    success: true,
    authenticated: true,
    admin,
    isProduction,
    sessionExpiresAt: admin.exp || (Date.now() + ADMIN_SESSION_TTL_SEC * 1000),
    sessionTtlMinutes: ADMIN_SESSION_MINUTES,
    warnThresholdMinutes: SESSION_WARN_MINUTES,
    sessionPolicy: getSessionPolicy()
  });
});

// 3. Admin Logout (Support both POST, GET, and direct browser redirect)
const handleAdminLogout = (req, res) => {
  let token = null;
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.replace(/^Bearer\s+/i, '').trim();
  } else if (req.cookies && req.cookies.admin_token) {
    token = req.cookies.admin_token;
  }
  if (token) {
    adminSessions.delete(token);
  }
  res.setHeader('Set-Cookie', 'admin_token=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  if (req.method === 'GET' && !req.xhr && !req.headers.accept?.includes('application/json')) {
    return res.redirect('/admin/login');
  }
  res.json({ success: true, message: 'Anda telah berhasil keluar dari dashboard admin.' });
};
app.post('/api/auth/admin-logout', handleAdminLogout);
app.get('/api/auth/admin-logout', handleAdminLogout);
app.get('/admin/logout', handleAdminLogout);

// ==============================================================
// 0. RATE LIMITING SECURITY HELPERS (15 Menit Window / 5x Gagal)
// ==============================================================
const loginAttemptTracker = new Map();
const RATE_LIMIT_MAX_ATTEMPTS = 5;
const RATE_LIMIT_LOCK_MS = 15 * 60 * 1000; // 15 menit
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 menit

function checkLoginRateLimit(identifier) {
  const now = Date.now();
  const record = loginAttemptTracker.get(identifier);
  if (!record) return { allowed: true };

  if (record.lockedUntil && record.lockedUntil > now) {
    const remainingSeconds = Math.ceil((record.lockedUntil - now) / 1000);
    const remainingMinutes = Math.ceil(remainingSeconds / 60);
    return {
      allowed: false,
      message: `Terlalu banyak percobaan login yang gagal. Akun dikunci sementara selama ${remainingMinutes} menit demi keamanan. Silakan coba kembali nanti.`
    };
  }

  // Reset setelah jendela lewat
  if (record.firstAttempt && (now - record.firstAttempt > RATE_LIMIT_WINDOW_MS)) {
    loginAttemptTracker.delete(identifier);
    return { allowed: true };
  }

  return { allowed: true };
}

function recordLoginFailure(identifier) {
  const now = Date.now();
  const record = loginAttemptTracker.get(identifier) || { count: 0, firstAttempt: now, lockedUntil: null };
  if (record.lockedUntil && record.lockedUntil > now) return;

  if (now - record.firstAttempt > RATE_LIMIT_WINDOW_MS) {
    record.count = 1;
    record.firstAttempt = now;
    record.lockedUntil = null;
  } else {
    record.count += 1;
  }

  if (record.count >= RATE_LIMIT_MAX_ATTEMPTS) {
    record.lockedUntil = now + RATE_LIMIT_LOCK_MS;
  }
  loginAttemptTracker.set(identifier, record);
}

function clearLoginAttempts(identifier) {
  loginAttemptTracker.delete(identifier);
}

// ==============================================================
// 0. EVENT STATUS DERIVATION & TIME WINDOW HELPERS
// ==============================================================
function formatWitaTimeShort(isoOrMs) {
  if (!isoOrMs) return null;
  const d = new Date(isoOrMs);
  if (isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Makassar',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(d);
  const hh = parts.find(p => p.type === 'hour')?.value || '08';
  const mm = parts.find(p => p.type === 'minute')?.value || '00';
  return `${hh}.${mm} WITA`;
}

function getEventDerivedStatus(event, nowMs = Date.now()) {
  const serverWitaTime = formatWitaTimeShort(nowMs);
  if (!event) {
    return {
      code: 'belum_dimulai',
      status: 'Belum Dimulai',
      label: 'Belum Ada Kegiatan',
      isPresensiAllowed: false,
      isManualOverride: false,
      statusManual: null,
      jamMulai: null,
      jamSelesai: null,
      opensAtText: null,
      closesAtText: null,
      startsInSeconds: null,
      endsInSeconds: null,
      serverTimeMs: nowMs,
      serverWitaTime,
      reason: 'Belum ada kegiatan pelatihan yang aktif.'
    };
  }

  const jamMulai = event.jamMulai || event.jam_mulai || null;
  const jamSelesai = event.jamSelesai || event.jam_selesai || null;
  const statusManual = event.statusManual || event.status_manual || null;
  const startMs = jamMulai ? Date.parse(jamMulai) : NaN;
  const endMs = jamSelesai ? Date.parse(jamSelesai) : NaN;
  const opensAtText = !isNaN(startMs) ? formatWitaTimeShort(startMs) : null;
  const closesAtText = !isNaN(endMs) ? formatWitaTimeShort(endMs) : null;

  // 1. Penimpaan Manual oleh Kepegawaian ("Mulai Sekarang" / "Tutup Presensi")
  if (statusManual === 'selesai' || event.status === 'completed') {
    return {
      code: 'selesai',
      status: 'Selesai',
      label: statusManual === 'selesai' ? 'Selesai (Ditutup Manual)' : 'Selesai',
      isPresensiAllowed: false,
      isManualOverride: statusManual === 'selesai',
      statusManual,
      jamMulai,
      jamSelesai,
      opensAtText,
      closesAtText,
      startsInSeconds: null,
      endsInSeconds: 0,
      serverTimeMs: nowMs,
      serverWitaTime,
      reason: 'Presensi sudah ditutup untuk kegiatan ini.'
    };
  }

  if (statusManual === 'berlangsung') {
    return {
      code: 'berlangsung',
      status: 'Berlangsung',
      label: 'Sedang Berlangsung (Dibuka Manual)',
      isPresensiAllowed: true,
      isManualOverride: true,
      statusManual,
      jamMulai,
      jamSelesai,
      opensAtText,
      closesAtText,
      startsInSeconds: 0,
      endsInSeconds: !isNaN(endMs) && endMs > nowMs ? Math.ceil((endMs - nowMs) / 1000) : null,
      serverTimeMs: nowMs,
      serverWitaTime,
      reason: 'Sesi presensi sedang berlangsung (dibuka manual oleh Kepegawaian).'
    };
  }

  // 2. Perhitungan Otomatis Berdasarkan Jam Server (zona Asia/Makassar)
  if (!isNaN(startMs) && nowMs < startMs) {
    const startsInSeconds = Math.max(1, Math.ceil((startMs - nowMs) / 1000));
    return {
      code: 'belum_dimulai',
      status: 'Belum Dimulai',
      label: 'Belum Dimulai',
      isPresensiAllowed: false,
      isManualOverride: false,
      statusManual: null,
      jamMulai,
      jamSelesai,
      opensAtText,
      closesAtText,
      startsInSeconds,
      endsInSeconds: !isNaN(endMs) ? Math.max(0, Math.ceil((endMs - nowMs) / 1000)) : null,
      serverTimeMs: nowMs,
      serverWitaTime,
      reason: opensAtText
        ? `Presensi dibuka pukul ${opensAtText}.`
        : 'Kegiatan belum dimulai. Presensi akan aktif otomatis saat kegiatan dimulai.'
    };
  }

  if (!isNaN(endMs) && nowMs > endMs) {
    return {
      code: 'selesai',
      status: 'Selesai',
      label: 'Selesai',
      isPresensiAllowed: false,
      isManualOverride: false,
      statusManual: null,
      jamMulai,
      jamSelesai,
      opensAtText,
      closesAtText,
      startsInSeconds: null,
      endsInSeconds: 0,
      serverTimeMs: nowMs,
      serverWitaTime,
      reason: closesAtText
        ? `Presensi sudah ditutup (jadwal berakhir pukul ${closesAtText}).`
        : 'Presensi sudah ditutup karena waktu kegiatan telah berakhir.'
    };
  }

  // 3. Fallback untuk jadwal tahun depan pada acara lama tanpa jamMulai
  const nowDate = new Date(nowMs);
  const scheduleStr = String(event.schedule || '');
  const matchYear = scheduleStr.match(/\b(20\d\d)\b/);
  if (isNaN(startMs) && matchYear) {
    const year = parseInt(matchYear[1], 10);
    if (year > nowDate.getFullYear()) {
      return {
        code: 'belum_dimulai',
        status: 'Belum Dimulai',
        label: 'Belum Dimulai',
        isPresensiAllowed: false,
        isManualOverride: false,
        statusManual: null,
        jamMulai,
        jamSelesai,
        opensAtText: null,
        closesAtText: null,
        startsInSeconds: null,
        endsInSeconds: null,
        serverTimeMs: nowMs,
        serverWitaTime,
        reason: `Kegiatan pelatihan dijadwalkan pada ${event.schedule}. Presensi belum dibuka.`
      };
    }
  }

  // 4. Jika kegiatan tidak aktif (dijeda)
  if (!event.active) {
    return {
      code: 'belum_dimulai',
      status: 'Belum Dimulai',
      label: 'Belum Dimulai (Menunggu Aktivasi)',
      isPresensiAllowed: false,
      isManualOverride: false,
      statusManual: null,
      jamMulai,
      jamSelesai,
      opensAtText,
      closesAtText,
      startsInSeconds: null,
      endsInSeconds: null,
      serverTimeMs: nowMs,
      serverWitaTime,
      reason: 'Sesi presensi belum dibuka oleh Bagian Kepegawaian.'
    };
  }

  // 5. Sedang berlangsung (di dalam jendela jam mulai s.d. jam selesai)
  return {
    code: 'berlangsung',
    status: 'Berlangsung',
    label: 'Sedang Berlangsung',
    isPresensiAllowed: true,
    isManualOverride: false,
    statusManual: null,
    jamMulai,
    jamSelesai,
    opensAtText,
    closesAtText,
    startsInSeconds: 0,
    endsInSeconds: !isNaN(endMs) ? Math.max(0, Math.ceil((endMs - nowMs) / 1000)) : null,
    serverTimeMs: nowMs,
    serverWitaTime,
    reason: 'Presensi sedang dibuka.'
  };
}

// 4. Employee Login (Mandiri Pegawai dengan NIP & Password)
app.post('/api/auth/login', async (req, res) => {
  try {
    const { nip, password, isTestUser } = req.body || {};
    const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
    const isProduction = process.env.NODE_ENV === 'production' || process.env.APP_ENV === 'production' || Boolean(process.env.VERCEL);

    if (!nip || !password) {
      return res.status(400).json({ success: false, message: 'NIP dan Password wajib diisi!' });
    }

    const cleanNip = String(nip).trim();
    const cleanPassword = String(password).trim();
    const ipKey = `ip_${ip}`;
    const accountKey = `emp_${cleanNip.toLowerCase()}`;

    // 1. Tolak login 1-klik / akun testing di lingkungan produksi
    if (isProduction && (isTestUser || ['sahrul', 'rafli', 'user'].includes(cleanNip.toLowerCase()))) {
      return res.status(403).json({
        success: false,
        message: 'Akses uji coba cepat (1-klik) dinonaktifkan di lingkungan produksi.'
      });
    }

    // 2. Periksa Rate Limit per IP dan per Akun (15 menit window / 5x gagal)
    const ipCheck = checkLoginRateLimit(ipKey);
    if (!ipCheck.allowed) {
      return res.status(429).json({ success: false, message: ipCheck.message });
    }
    const accCheck = checkLoginRateLimit(accountKey);
    if (!accCheck.allowed) {
      return res.status(429).json({ success: false, message: accCheck.message });
    }

    const employee = await db.getEmployeeByIdOrNip(cleanNip);
    if (!employee) {
      recordLoginFailure(ipKey);
      recordLoginFailure(accountKey);
      return res.status(401).json({
        success: false,
        message: GENERIC_LOGIN_ERROR_MESSAGE
      });
    }

    const storedHash = employee.password_hash || employee.password;
    const isPasswordCorrect = await verifyPassword(cleanPassword, storedHash);

    if (!isPasswordCorrect) {
      recordLoginFailure(ipKey);
      recordLoginFailure(accountKey);
      return res.status(401).json({
        success: false,
        message: GENERIC_LOGIN_ERROR_MESSAGE
      });
    }

    // Login berhasil -> Bersihkan tracker kegagalan
    clearLoginAttempts(ipKey);
    clearLoginAttempts(accountKey);

    // Deteksi apakah pegawai harus ganti kata sandi
    const mustChangePassword = Boolean(employee.wajib_ganti_password || employee.mustChangePassword);

    // Auto-hash password jika belum bcrypt di latar belakang
    if (storedHash && !isBcryptHash(storedHash)) {
      try {
        const newHash = await hashPassword(cleanPassword);
        await db.updateEmployee(employee.id, { password_hash: newHash });
      } catch (eHash) {}
    }

    const activeEvent = await db.getActiveEvent();
    const { password: _, password_hash: __, ...safeEmployee } = employee;
    const employeeSessionToken = createEmployeeSessionToken(employee);
    const sessionExpiresAt = getTokenExpiryMs(employeeSessionToken) || (Date.now() + EMPLOYEE_SESSION_TTL_SEC * 1000);
    res.cookie('employee_session', employeeSessionToken, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: EMPLOYEE_SESSION_TTL_SEC * 1000
    });

    return res.json({
      success: true,
      message: `Login berhasil! Selamat datang, ${employee.name}.`,
      mustChangePassword,
      wajib_ganti_password: mustChangePassword,
      isProduction,
      sessionToken: employeeSessionToken,
      sessionExpiresAt,
      sessionTtlMinutes: EMPLOYEE_SESSION_MINUTES,
      warnThresholdMinutes: SESSION_WARN_MINUTES,
      employee: {
        ...safeEmployee,
        wajib_ganti_password: mustChangePassword,
        mustChangePassword
      },
      redirectUrl: '/pegawai',
      event: activeEvent
    });
  } catch (err) {
    console.error('Error in /api/auth/login:', err);
    return res.status(500).json({ success: false, message: 'Terjadi kesalahan sistem. Silakan coba kembali.' });
  }
});

// 4b. Cek Sesi Pegawai & Perpanjang Sesi (Admin / Pegawai)
app.get('/api/auth/employee-check', async (req, res) => {
  try {
    const session = getEmployeeSessionDetails(req);
    if (!session || !session.nip) {
      return res.status(401).json({ success: false, authenticated: false, message: 'Sesi masuk pegawai belum aktif atau telah habis.' });
    }
    const employee = await db.getEmployeeByIdOrNip(session.nip);
    if (!employee) {
      return res.status(401).json({ success: false, authenticated: false, message: 'Data pegawai tidak ditemukan.' });
    }
    const { password: _, password_hash: __, ...safeEmployee } = employee;
    return res.json({
      success: true,
      authenticated: true,
      sessionExpiresAt: session.exp || (Date.now() + EMPLOYEE_SESSION_TTL_SEC * 1000),
      sessionTtlMinutes: EMPLOYEE_SESSION_MINUTES,
      warnThresholdMinutes: SESSION_WARN_MINUTES,
      employee: safeEmployee
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Gagal memeriksa sesi pegawai.' });
  }
});

app.post('/api/auth/refresh-session', async (req, res) => {
  try {
    const roleHint = req.body?.role || '';
    // 1. Cek sesi admin jika bukan eksplisit pegawai
    if (roleHint !== 'pegawai') {
      const admin = getAdminFromToken(req.headers.authorization, req.headers.cookie);
      if (admin) {
        const isProjectorMode = String(req.body?.mode || '').toLowerCase() === 'projector' || Boolean(req.body?.projector);
        const ttlSec = isProjectorMode ? PROJECTOR_SESSION_TTL_SEC : ADMIN_SESSION_TTL_SEC;
        const ttlMinutes = Math.round(ttlSec / 60);
        const newToken = createAdminToken(admin, ttlSec);
        const sessionExpiresAt = getTokenExpiryMs(newToken) || (Date.now() + ttlSec * 1000);
        res.setHeader('Set-Cookie', `admin_token=${newToken}; Path=/; Max-Age=${ttlSec}; SameSite=Lax`);
        return res.json({ success: true, role: 'admin', token: newToken, sessionExpiresAt, ttlSeconds: ttlSec, sessionTtlMinutes: ttlMinutes, warnThresholdMinutes: SESSION_WARN_MINUTES, message: `Sesi admin berhasil diperpanjang selama ${ttlMinutes} menit.` });
      }
    }
    // 2. Cek sesi pegawai
    const empSession = getEmployeeSessionDetails(req);
    if (empSession && empSession.nip) {
      const employee = await db.getEmployeeByIdOrNip(empSession.nip);
      if (employee) {
        const newToken = createEmployeeSessionToken(employee);
        const sessionExpiresAt = getTokenExpiryMs(newToken) || (Date.now() + EMPLOYEE_SESSION_TTL_SEC * 1000);
        res.cookie('employee_session', newToken, {
          httpOnly: true,
          sameSite: 'lax',
          path: '/',
          maxAge: EMPLOYEE_SESSION_TTL_SEC * 1000
        });
        return res.json({ success: true, role: 'pegawai', sessionToken: newToken, sessionExpiresAt, ttlSeconds: EMPLOYEE_SESSION_TTL_SEC, sessionTtlMinutes: EMPLOYEE_SESSION_MINUTES, warnThresholdMinutes: SESSION_WARN_MINUTES, message: `Sesi pegawai berhasil diperpanjang selama ${EMPLOYEE_SESSION_MINUTES} menit.` });
      }
    }
    return res.status(401).json({ success: false, message: 'Sesi Anda sudah habis. Silakan masuk kembali.' });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Gagal memperpanjang sesi: ' + err.message });
  }
});

// 4c. Pengaturan Bantuan WhatsApp Publik & Admin
app.get('/api/settings/public', async (req, res) => {
  try {
    const settings = typeof db.getAppSettings === 'function'
      ? await db.getAppSettings()
      : { whatsappNumber: '628114000000', contactName: 'Bagian Kepegawaian BPMP Sultra', serviceHours: 'Senin - Jumat, 08.00 - 16.00 WITA', helpNote: '' };
    return res.json({ success: true, settings });
  } catch (err) {
    return res.json({
      success: true,
      settings: {
        whatsappNumber: '628114000000',
        contactName: 'Bagian Kepegawaian BPMP Sultra',
        serviceHours: 'Senin - Jumat, 08.00 - 16.00 WITA',
        helpNote: 'Hubungi petugas bila mengalami kendala masuk akun atau presensi.'
      }
    });
  }
});

app.post('/api/admin/settings', async (req, res) => {
  try {
    const admin = getAdminFromToken(req.headers.authorization, req.headers.cookie);
    if (!admin) {
      return res.status(401).json({ success: false, message: 'Sesi admin telah berakhir. Silakan masuk kembali.' });
    }
    const { whatsappNumber, contactName, serviceHours, helpNote } = req.body || {};
    if (whatsappNumber !== undefined && String(whatsappNumber).replace(/[^\d]/g, '').length < 9) {
      return res.status(400).json({ success: false, message: 'Nomor WhatsApp tidak valid. Masukkan minimal 9 digit angka.' });
    }
    const saved = typeof db.saveAppSettings === 'function'
      ? await db.saveAppSettings({ whatsappNumber, contactName, serviceHours, helpNote }, admin.username || admin.name)
      : { whatsappNumber, contactName, serviceHours, helpNote };

    const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
    if (typeof db.recordActivityLog === 'function') {
      await db.recordActivityLog({
        aktor_id: admin.username || String(admin.id || 'admin'),
        aktor_nama: admin.name || admin.username || 'Admin',
        aksi: 'ubah_pengaturan_bantuan',
        target: 'app_settings',
        keterangan: `Memperbarui kontak WhatsApp bantuan (${saved.whatsappNumber} - ${saved.contactName}).`,
        ip: clientIp
      });
    }

    return res.json({
      success: true,
      message: 'Pengaturan kontak WhatsApp bantuan berhasil disimpan.',
      settings: saved
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Gagal menyimpan pengaturan: ' + err.message });
  }
});

// 5. Ganti Kata Sandi Pegawai (Wajib saat login pertama atau mandiri)
app.post('/api/auth/change-password', async (req, res) => {
  try {
    const { nip, oldPassword, newPassword } = req.body || {};
    if (!nip || !oldPassword || !newPassword) {
      return res.status(400).json({ success: false, message: 'NIP, kata sandi lama, dan kata sandi baru wajib diisi!' });
    }

    const cleanNip = String(nip).trim();
    const cleanOld = String(oldPassword).trim();
    const cleanNew = String(newPassword).trim();

    const employee = await db.getEmployeeByIdOrNip(cleanNip);
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Pegawai tidak ditemukan.' });
    }

    // Validasi kekuatan password: minimal 8 karakter, tolak sama dengan NIP atau tanggal lahir
    const validation = validatePassword(cleanNew, { nip: employee.nip, username: employee.username });
    if (!validation.valid) {
      return res.status(400).json({ success: false, message: validation.message });
    }

    const storedHash = employee.password_hash || employee.password;
    const isOldValid = await verifyPassword(cleanOld, storedHash);

    if (!isOldValid) {
      return res.status(401).json({ success: false, message: 'Kata sandi lama yang Anda masukkan tidak sesuai.' });
    }

    const hashedNew = await hashPassword(cleanNew);
    await db.updateEmployee(employee.id, {
      password_hash: hashedNew,
      wajib_ganti_password: false,
      mustChangePassword: false
    });

    const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
    await db.recordActivityLog({
      aktor_id: employee.nip,
      aktor_nama: employee.name,
      aksi: 'ganti_password_pegawai',
      target: employee.nip,
      keterangan: `Pegawai ${employee.name} (${employee.nip}) berhasil memperbarui kata sandi mandiri.`,
      ip: clientIp
    });

    return res.json({
      success: true,
      message: 'Kata sandi berhasil diperbarui dengan aman!'
    });
  } catch (err) {
    console.error('Error in /api/auth/change-password:', err);
    return res.status(500).json({ success: false, message: 'Gagal memperbarui kata sandi: ' + err.message });
  }
});

// ========================================================
// PRESENSI SCAN TOKEN AULA
// ========================================================
app.post(['/api/presensi/verify-token', '/api/attendance/verify'], async (req, res) => {
  try {
    const employeeId = req.body.employeeId || req.body.nip || req.body.id;
    const token = req.body.token || req.body.presenceToken || req.body.qrToken;
    const eventId = req.body.eventId;

    if (!employeeId || !token) {
      return res.status(400).json({ success: false, message: 'Identitas Pegawai dan Kode Token QR wajib diisi!' });
    }

    let activeEvent = null;
    const requestedId = eventId || req.query.eventId || req.query.id;
    if (requestedId) {
      activeEvent = await db.getEventById(requestedId);
    }
    if (!activeEvent || !activeEvent.title) {
      activeEvent = await db.getActiveEvent();
    }

    if (!activeEvent || !activeEvent.title) {
      return res.status(400).json({
        success: false,
        message: 'Presensi ditolak: Belum ada event kegiatan pelatihan yang aktif di aula!'
      });
    }

    // Validasi status turunan event & jendela waktu presensi (Server-Side, tidak percaya jam perangkat)
    const nowMs = Date.now();
    const derivedStatus = getEventDerivedStatus(activeEvent, nowMs);
    if (derivedStatus.code !== 'berlangsung' || !derivedStatus.isPresensiAllowed) {
      return res.status(423).json({
        success: false,
        code: derivedStatus.code === 'selesai' ? 'PRESENSI_CLOSED' : 'PRESENSI_NOT_OPEN',
        derivedStatus,
        serverTimeMs: nowMs,
        message: `Presensi ditolak: ${derivedStatus.reason}`
      });
    }

    const qrState = getCurrentQrState(activeEvent.id);
    let cleanToken = String(token).trim().toUpperCase();
    // Normalisasi token jika user hanya mengetik 6 karakter heksadesimal tanpa prefix LPTI-
    if (!cleanToken.startsWith('LPTI-') && cleanToken.length === 6) {
      cleanToken = 'LPTI-' + cleanToken;
    }
    let isValid = cleanToken === qrState.token || (qrState.withinPreviousGrace && cleanToken === qrState.previousToken);
    if (!isValid && typeof db.isQrTokenValid === 'function') {
      try {
        isValid = await db.isQrTokenValid(activeEvent.id, cleanToken);
      } catch (errCheckQr) {}
    }

    if (!isValid) {
      return res.status(400).json({
        success: false,
        message: `Token QR (${cleanToken}) tidak cocok atau telah kedaluwarsa (>30 detik) untuk kegiatan "${activeEvent.title}". Silakan scan langsung dari layar proyektor aula!`
      });
    }

    const employee = await db.getEmployeeByIdOrNip(employeeId);
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Data pegawai tidak ditemukan dalam sistem.' });
    }

    // Cek apakah pegawai SUDAH HADIR KHUSUS pada kegiatan aktif ini
    const isAlreadyAttendedThisEvent = Boolean(employee.attended && employee.eventId === activeEvent.id);
    if (isAlreadyAttendedThisEvent) {
      let finalEmp = employee;
      if (!employee.accumulatedJp || employee.accumulatedJp === 0) {
        if (typeof db.ensureEmployeeJp === 'function') {
          finalEmp = await db.ensureEmployeeJp(employee.id, activeEvent.jp || 2);
        }
      }
      return res.json({
        success: true,
        alreadyAttended: true,
        message: `Pegawai ${employee.name} sudah tercatat HADIR sebelumnya pada kegiatan "${activeEvent.title}".`,
        employee: finalEmp || employee,
        event: activeEvent
      });
    }

    const updatedEmployee = await db.markEmployeeAttended(
      employee.id,
      activeEvent.id,
      activeEvent.title,
      activeEvent.jp || 2,
      null,
      cleanToken
    );

    const successMsg = `Presensi aula berhasil dicatat! Selamat mengikuti kegiatan "${activeEvent.title}".`;

    return res.json({
      success: true,
      message: successMsg,
      employee: updatedEmployee || employee,
      event: activeEvent
    });
  } catch (errPresensi) {
    console.error('Error in presensi verification:', errPresensi);
    return res.status(500).json({ success: false, message: 'Terjadi kesalahan sistem: ' + errPresensi.message });
  }
});

// ========================================================
// EVENT MANAGEMENT APIs (SQLITE BACKED)
// ========================================================
app.get('/api/event', async (req, res) => {
  let targetEvent = null;
  const requestedId = req.query.eventId || req.query.id;
  if (requestedId) {
    targetEvent = await db.getEventById(requestedId);
  }
  if (!targetEvent) {
    targetEvent = await db.getActiveEvent();
  }
  const nowMs = Date.now();
  const allEvents = (await db.getAllEvents() || []).map(ev => ({
    ...ev,
    derivedStatus: getEventDerivedStatus(ev, nowMs)
  }));
  const derivedStatus = getEventDerivedStatus(targetEvent, nowMs);
  const enrichedTarget = targetEvent ? { ...targetEvent, derivedStatus } : null;
  res.json({ success: true, event: enrichedTarget, derivedStatus, serverTimeMs: nowMs, events: allEvents });
});

app.get('/api/events', async (req, res) => {
  const nowMs = Date.now();
  const allEvents = (await db.getAllEvents() || []).map(ev => ({
    ...ev,
    derivedStatus: getEventDerivedStatus(ev, nowMs)
  }));
  const activeEvent = await db.getActiveEvent();
  const derivedStatus = getEventDerivedStatus(activeEvent, nowMs);
  res.json({
    success: true,
    events: allEvents,
    currentEvent: activeEvent ? { ...activeEvent, derivedStatus } : null,
    derivedStatus,
    serverTimeMs: nowMs
  });
});

// Override status manual Kepegawaian ("Mulai Sekarang" / "Tutup Presensi") — tercatat di Audit Log
app.post('/api/events/:id/status-override', async (req, res) => {
  try {
    const admin = getAdminFromToken(req.headers.authorization, req.headers.cookie);
    if (!admin) {
      return res.status(401).json({ success: false, message: 'Autentikasi admin diperlukan untuk mengubah status presensi.' });
    }
    const action = String(req.body?.action || '').trim().toLowerCase();
    const actionMap = {
      'mulai_sekarang': 'berlangsung',
      'tutup_presensi': 'selesai',
      'reset_jadwal': null
    };
    if (!(action in actionMap)) {
      return res.status(400).json({ success: false, message: 'Aksi tidak dikenal. Gunakan mulai_sekarang, tutup_presensi, atau reset_jadwal.' });
    }

    const beforeEvent = await db.getEventById(req.params.id);
    if (!beforeEvent) {
      return res.status(404).json({ success: false, message: 'Kegiatan tidak ditemukan.' });
    }
    const beforeDerived = getEventDerivedStatus(beforeEvent);
    const nextManual = actionMap[action];

    const updated = typeof db.setEventManualOverride === 'function'
      ? await db.setEventManualOverride(req.params.id, nextManual)
      : (nextManual === 'selesai' ? await db.completeEventById(req.params.id) : await db.activateEventById(req.params.id));

    const nowMs = Date.now();
    const afterDerived = getEventDerivedStatus(updated, nowMs);
    const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
    const aksiName = action === 'mulai_sekarang'
      ? 'mulai_presensi_manual'
      : (action === 'tutup_presensi' ? 'tutup_presensi_manual' : 'reset_jadwal_presensi');

    if (typeof db.recordActivityLog === 'function') {
      await db.recordActivityLog({
        aktor_id: admin.username || String(admin.id || 'admin'),
        aktor_nama: admin.name || admin.username || 'Admin Kepegawaian',
        aksi: aksiName,
        target: req.params.id,
        keterangan: `Override status presensi "${beforeEvent.title}": ${beforeDerived.code} -> ${afterDerived.code} (${action}).`,
        ip: clientIp
      });
    }

    if (typeof multiEventService !== 'undefined' && typeof multiEventService.recordAuditLog === 'function') {
      try {
        await multiEventService.recordAuditLog(
          admin.username || admin.name || 'admin',
          aksiName,
          'events',
          req.params.id,
          { status: beforeDerived.code, statusManual: beforeEvent.statusManual || null },
          { status: afterDerived.code, statusManual: nextManual }
        );
      } catch (_) {}
    }

    const allEvents = await db.getAllEvents();
    res.json({
      success: true,
      message: action === 'mulai_sekarang'
        ? `Presensi untuk "${updated.title}" resmi DIBUKA sekarang!`
        : (action === 'tutup_presensi'
          ? `Presensi untuk "${updated.title}" telah DITUTUP.`
          : `Status presensi "${updated.title}" dikembalikan ke jadwal otomatis.`),
      event: { ...updated, derivedStatus: afterDerived },
      derivedStatus: afterDerived,
      serverTimeMs: nowMs,
      events: allEvents
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Gagal mengubah status presensi: ' + err.message });
  }
});

const handleSaveEvent = async (req, res) => {
  const { title, jp } = req.body;
  if (!title || !title.trim()) {
    return res.status(400).json({ success: false, message: 'Judul kegiatan pelatihan wajib diisi!' });
  }

  const parsedJp = parseInt(jp, 10);
  if (isNaN(parsedJp) || parsedJp < 1 || parsedJp > 120) {
    return res.status(400).json({ success: false, message: 'Alokasi Jam Pelajaran (JP) harus berupa angka 1 - 120 JP!' });
  }

  try {
    const isNew = Boolean(req.body.isNew || req.body.isNewEvent || !req.body.id || req.body.id === 'new');
    const saved = await db.saveEvent(req.body, isNew);
    // Pastikan event baru/tersimpan ini langsung menjadi sesi resmi yang aktif di aula & QR
    await db.activateEventById(saved.id);
    const allEvents = await db.getAllEvents();
    res.json({
      success: true,
      message: `Event "${saved.title}" (${saved.id}) berhasil disimpan & diaktifkan di layar aula!`,
      event: saved,
      events: allEvents
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Gagal menyimpan event: ' + err.message });
  }
};

app.put('/api/event', handleSaveEvent);
app.post('/api/event', handleSaveEvent);

// Terapkan template sertifikat atau pembaruan ringan event (Admin Kepegawaian / Superadmin)
app.post('/api/events/save', async (req, res) => {
  try {
    const admin = getAdminFromToken(req.headers.authorization, req.headers.cookie);
    const role = String(admin?.peran || admin?.role || '').toLowerCase();
    if (!admin || !['superadmin', 'admin', 'kepegawaian'].includes(role)) {
      return res.status(403).json({ success: false, message: 'Autentikasi Admin Kepegawaian diperlukan.' });
    }
    const { id, templateId } = req.body || {};
    if (!id) {
      return res.status(400).json({ success: false, message: 'ID kegiatan wajib disertakan.' });
    }
    const existing = await db.getEventById(id);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Kegiatan tidak ditemukan.' });
    }
    const updated = templateId
      ? await db.updateEventTemplateId(id, templateId)
      : await db.saveEvent({ ...existing, ...req.body, id });
    const allEvents = await db.getAllEvents();
    const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
    if (typeof db.recordActivityLog === 'function' && templateId) {
      await db.recordActivityLog({
        aktor_id: admin.username || 'admin',
        aktor_nama: admin.name || 'Bagian Kepegawaian',
        aksi: 'atur_template_sertifikat',
        target: String(id),
        keterangan: `Menerapkan desain sertifikat "${templateId}" pada kegiatan "${existing.title}".`,
        ip: clientIp
      });
    }
    res.json({
      success: true,
      message: 'Desain template sertifikat kegiatan berhasil disimpan.',
      event: updated,
      events: allEvents
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Gagal menyimpan pengaturan kegiatan: ' + err.message });
  }
});

app.post('/api/events/:id/activate', async (req, res) => {
  const activated = await db.activateEventById(req.params.id);
  if (!activated) {
    return res.status(404).json({ success: false, message: 'Event tidak ditemukan dalam daftar.' });
  }
  const allEvents = await db.getAllEvents();
  res.json({
    success: true,
    message: `Event "${activated.title}" (${activated.id}) kini aktif sebagai sesi resmi di aula!`,
    event: activated,
    events: allEvents
  });
});

// Endpoint Selesaikan Event Pelatihan
app.post('/api/events/:id/complete', async (req, res) => {
  try {
    const completed = await db.completeEventById(req.params.id);
    if (!completed) {
      return res.status(404).json({ success: false, message: 'Event tidak ditemukan dalam daftar.' });
    }
    const allEvents = await db.getAllEvents();
    res.json({
      success: true,
      message: `Event "${completed.title}" (${completed.id}) resmi diselesaikan! Presensi ditutup & data diarsipkan.`,
      event: completed,
      events: allEvents
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Gagal menyelesaikan event: ' + err.message });
  }
});

// Endpoint Sinkronisasi Event: jadikan DB server sebagai sumber kebenaran tunggal (cegah cache browser memunculkan lagi kegiatan yang telah dihapus)
app.post('/api/events/sync', async (req, res) => {
  try {
    const admin = getAdminFromToken(req.headers.authorization, req.headers.cookie);
    if (!admin) {
      return res.status(401).json({ success: false, message: 'Autentikasi admin diperlukan.' });
    }
    const allEvents = await db.getAllEvents();
    const activeEvent = await db.getActiveEvent();
    res.json({
      success: true,
      message: 'Daftar kegiatan disinkronkan dari pangkalan data server.',
      events: allEvents,
      event: activeEvent
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Gagal sinkronisasi event: ' + err.message });
  }
});

app.post('/api/event/toggle-status', async (req, res) => {
  const toggled = await db.toggleActiveEventStatus();
  const isActive = Boolean(toggled && toggled.active);
  res.json({
    success: true,
    active: isActive,
    message: isActive ? 'Sesi presensi event resmi DIBUKA & QR Code diterbitkan!' : 'Sesi presensi event DITUTUP sementara.'
  });
});

// ========================================================
// CERTIFICATE TEMPLATE & SETTINGS APIs (PER-EVENT)
// ========================================================
app.post('/api/event/upload-template', (req, res) => {
  uploadTemplate.single('templateFile')(req, res, async function (err) {
    try {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({ success: false, message: 'Ukuran file template melebihi batas 20MB!' });
        }
        return res.status(400).json({ success: false, message: 'Kesalahan unggah: ' + err.message });
      } else if (err) {
        return res.status(400).json({ success: false, message: err.message });
      }

      if (!req.file) {
        return res.status(400).json({ success: false, message: 'Silakan pilih berkas Foto (.PNG, .JPG) atau Dokumen PDF (.PDF) terlebih dahulu!' });
      }

      const targetEventId = req.body?.eventId || req.query?.eventId;
      const ext = path.extname(req.file.originalname).toLowerCase();
      const fileType = ext === '.pdf' ? 'pdf' : 'image';

      let templateFilePath = `/uploads/templates/${req.file.filename}`;
      if (typeof db.uploadToStorage === 'function' && req.file.path && fs.existsSync(req.file.path)) {
        try {
          const fileBuffer = fs.readFileSync(req.file.path);
          const storageUrl = await db.uploadToStorage('templates', req.file.filename, fileBuffer, req.file.mimetype);
          if (storageUrl) templateFilePath = storageUrl;
        } catch (storageErr) {
          console.warn('Gagal menyimpan template ke database SQLite:', storageErr.message);
        }
      }

      const newTemplate = {
        hasCustomTemplate: true,
        fileType: fileType,
        fileName: req.file.filename,
        fileOriginalName: req.file.originalname,
        filePath: templateFilePath,
        fileSize: req.file.size,
        uploadedAt: new Date().toISOString()
      };

      const updatedEvent = await db.updateEventTemplate(targetEventId, newTemplate);

      return res.json({
        success: true,
        message: `Template sertifikat (${fileType === 'pdf' ? 'Dokumen PDF' : 'Foto/Gambar'}) berhasil diunggah & diterapkan!`,
        template: newTemplate,
        event: updatedEvent
      });
    } catch (unhandledErr) {
      console.error('Unhandled upload-template error:', unhandledErr);
      if (req.file?.path && fs.existsSync(req.file.path)) {
        try { fs.unlinkSync(req.file.path); } catch (_) {}
      }
      return res.status(500).json({
        success: false,
        message: 'Terjadi kesalahan sistem saat memproses template sertifikat: ' + unhandledErr.message
      });
    }
  });
});

function resolveTemplatePath(filePath) {
  if (!filePath) return null;
  if (filePath.startsWith('http://') || filePath.startsWith('https://')) {
    return filePath; // URL eksternal
  }
  const cleanPath = String(filePath).replace(/^\//, '');
  const basename = path.basename(filePath);
  const candidates = [
    path.join(DATA_DIR, cleanPath),
    path.join(BASE_DIR, cleanPath),
    path.join(PUBLIC_DIR, cleanPath),
    path.join(PUBLIC_DIR, 'templates', basename),
    path.join(TEMPLATE_DIR, basename),
    path.join(DATA_DIR, 'uploads', 'templates', basename),
    path.join(BASE_DIR, 'uploads', 'templates', basename)
  ];
  for (const cand of candidates) {
    try {
      if (fs.existsSync(cand)) return cand;
    } catch (e) {}
  }
  return null;
}

// ==============================================================
// FITUR BARU: TEMPLATE SERTIFIKAT TERKUNCI & ZONA PANDUAN
// ==============================================================

// 1. Ambil Semua Template Sertifikat (Preset Bawaan A, B, C, D + Template Kustom)
app.get('/api/admin/certificate-templates', async (req, res) => {
  try {
    const customTemplates = await db.getAllCertificateTemplates();
    const presets = Object.keys(certificateService.PRESET_TEMPLATES).map(key => {
      const p = certificateService.PRESET_TEMPLATES[key];
      return {
        id: `preset-${key.toLowerCase()}`,
        presetKey: key,
        nama: p.nama,
        theme: p.theme,
        qrPosition: p.defaultQrPosition,
        isPreset: true,
        patternIsi: p.patternIsi,
        pejabat: p.defaultPejabat
      };
    });
    res.json({
      success: true,
      presets: presets,
      customTemplates: customTemplates,
      all: [...presets, ...customTemplates]
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Gagal memuat daftar template: ' + err.message });
  }
});

// 2. Upload Template Sertifikat Baru oleh Admin Kepegawaian (Terkunci & Berversi)
app.post('/api/admin/certificate-templates/upload', (req, res) => {
  const admin = getAdminFromToken(req.headers.authorization, req.headers.cookie);
  const role = String(admin?.peran || admin?.role || '').toLowerCase();
  if (!admin || !['superadmin', 'admin', 'kepegawaian'].includes(role)) {
    return res.status(403).json({ success: false, message: 'Hanya Admin Kepegawaian atau Superadmin yang diizinkan mengunggah template sertifikat.' });
  }

  uploadTemplate.single('templateFile')(req, res, async (err) => {
    if (err) return res.status(400).json({ success: false, message: err.message });
    if (!req.file) return res.status(400).json({ success: false, message: 'Berkas template (PNG atau PDF) wajib diunggah!' });

    try {
      const ext = path.extname(req.file.originalname).toLowerCase();
      if (!['.png', '.pdf', '.jpg', '.jpeg'].includes(ext)) {
        return res.status(400).json({ success: false, message: 'Format berkas harus PNG atau PDF A4 Landscape!' });
      }

      let filePath = `/uploads/templates/${req.file.filename}`;
      if (typeof db.uploadToStorage === 'function') {
        try {
          const fileBuffer = fs.readFileSync(req.file.path);
          const storageUrl = await db.uploadToStorage('templates', req.file.filename, fileBuffer, req.file.mimetype);
          if (storageUrl) filePath = storageUrl;
        } catch (e) {}
      }

      const nama = (req.body.nama || req.file.originalname.replace(/\.[^/.]+$/, '')).trim();
      const basePreset = (req.body.basePreset || 'A').toUpperCase();
      const qrPosition = req.body.qrPosition === 'kiri' ? 'kiri' : 'kanan';
      const existingId = req.body.templateId;

      let versi = 1;
      let templateId = existingId || `tpl-${Date.now()}`;
      if (existingId) {
        const oldTpl = await db.getCertificateTemplateById(existingId);
        if (oldTpl) {
          versi = (parseInt(oldTpl.versi, 10) || 1) + 1;
        }
      }

      const configJson = {
        basePreset,
        qrPosition,
        patternIsi: req.body.patternIsi || undefined,
        pejabat: {
          nama: req.body.pejabatNama || 'Junaiddin Pagala, S.T., M.T.',
          nip: req.body.pejabatNip || '197606122002121004',
          jabatan: req.body.pejabatJabatan || 'Kepala Balai Penjaminan Mutu Pendidikan Sultra'
        }
      };

      const record = await db.saveCertificateTemplate({
        id: templateId,
        nama,
        file_latar: filePath,
        config_json: configJson,
        versi,
        aktif: true,
        dibuat_oleh: admin.name || admin.username || 'Admin Kepegawaian'
      });

      res.json({
        success: true,
        message: `Template "${nama}" versi ${versi} berhasil disimpan dengan tata letak zona terkunci.`,
        template: record
      });
    } catch (e) {
      res.status(500).json({ success: false, message: 'Gagal memproses template: ' + e.message });
    }
  });
});

// 3. Unduh Panduan Zona (Overlay Grid PDF) untuk Desainer Grafis
app.get('/api/admin/certificate-templates/overlay', async (req, res) => {
  try {
    const preset = (req.query.preset || 'A').toUpperCase();
    const qrPos = req.query.qrPosition === 'kiri' ? 'kiri' : 'kanan';
    const overlayBytes = await certificateService.generateZoneOverlayPdf(preset, qrPos);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="Panduan_Zona_Template_Sertifikat.pdf"');
    res.setHeader('Content-Length', overlayBytes.length);
    res.send(Buffer.from(overlayBytes));
  } catch (err) {
    res.status(500).send('Gagal membuat file panduan zona overlay: ' + err.message);
  }
});

// 4. Pratinjau Template Sertifikat dengan Sampel Data ASN
app.get('/api/admin/certificate-templates/preview-sample.pdf', async (req, res) => {
  try {
    let presetKey = (req.query.preset || 'A').toUpperCase();
    const qrPosition = req.query.qrPosition === 'kiri' ? 'kiri' : 'kanan';
    const templateId = req.query.templateId;

    let customTpl = null;
    if (templateId) {
      if (templateId.startsWith('tpl-')) {
        customTpl = await db.getCertificateTemplateById(templateId);
        if (customTpl) {
          presetKey = (customTpl.base_preset || customTpl.config_json?.basePreset || 'A').toUpperCase();
        }
      } else if (templateId.startsWith('preset-')) {
        presetKey = templateId.replace('preset-', '').toUpperCase();
      }
    }

    const protocol = req.headers['x-forwarded-proto'] || req.protocol || 'http';
    const host = req.headers['x-forwarded-host'] || req.get('host') || `localhost:${PORT}`;
    const baseUrl = `${protocol}://${host}`;

    const templateObj = {
      id: templateId || `preset-${presetKey.toLowerCase()}`,
      presetKey,
      qrPosition: customTpl?.qr_position || customTpl?.config_json?.qrPosition || (presetKey === 'E' || presetKey === 'B' || presetKey === 'D' ? 'kiri' : qrPosition),
      file_latar: customTpl ? resolveTemplatePath(customTpl.file_latar) : null,
      patternIsi: customTpl?.config_json?.patternIsi
    };

    const previewEventId = req.query.eventId;
    const previewEvent = (previewEventId ? await db.getEventById(previewEventId) : await db.getActiveEvent()) || null;
    const customFmt = req.query.numberFormat ? db.normalizeCertificateNumberFormat(req.query.numberFormat) : null;
    const customStart = req.query.startNumber ? Math.max(1, parseInt(req.query.startNumber, 10) || 1) : null;
    let previewNomor = '0001/C6.26/Sertifikat/KP.04.00/2026';
    if (customFmt || customStart) {
      previewNomor = db.formatCertificateNumber(
        customStart || previewEvent?.certSettings?.startNumber || 1,
        { numberFormat: customFmt || previewEvent?.certSettings?.numberFormat }
      );
    } else if (previewEvent) {
      const gen = await db.generateNextCertificateNumberForEvent(previewEvent);
      previewNomor = gen.certNumber;
    }

    const sampleData = {
      nomor: previewNomor,
      nama: 'Sri Wahyudi, S.Sos., M.AP.',
      nip: '198503152010011012',
      jabatan: 'Subbagian Tata Usaha & Kepegawaian',
      instansi: 'Balai Penjaminan Mutu Pendidikan Provinsi Sulawesi Tenggara',
      judul: previewEvent?.title || 'Pelatihan Transformasi Digital & Manajemen Kepegawaian ASN BPMP Sultra',
      tanggal: previewEvent?.schedule || '18 - 20 November 2026',
      jp: Number(previewEvent?.jp) || 2,
      lokasi: previewEvent?.location || 'BPMP Provinsi Sulawesi Tenggara',
      issuedAt: new Date().toISOString()
    };

    const result = await certificateService.generateCertificatePdf({
      template: templateObj,
      data: sampleData,
      token: 'sample-preview-token',
      baseUrl: baseUrl
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="Pratinjau_Template_Sertifikat.pdf"');
    res.setHeader('Cache-Control', 'no-store, no-cache');
    res.send(result.pdfBuffer);
  } catch (err) {
    res.status(500).send('Gagal membuat pratinjau sertifikat: ' + err.message);
  }
});

// 5. Penerbitan Sertifikat (Single & Bulk) - Penomoran Unik & Validasi Server Ketat
app.post('/api/admin/issue-certificates', async (req, res) => {
  const admin = getAdminFromToken(req.headers.authorization, req.headers.cookie);
  if (!admin) {
    return res.status(401).json({ success: false, message: 'Autentikasi admin diperlukan.' });
  }

  const { eventId, employeeIds, templateId } = req.body;
  if (!eventId || !Array.isArray(employeeIds) || employeeIds.length === 0) {
    return res.status(400).json({ success: false, message: 'Event ID dan daftar ID Pegawai wajib dipilih.' });
  }

  const event = await db.getEventById(eventId);
  if (!event) return res.status(404).json({ success: false, message: 'Data kegiatan tidak ditemukan.' });

  const issuedList = [];
  const skippedList = [];

  for (const empId of employeeIds) {
    const employee = await db.getEmployeeByIdOrNip(empId);
    if (!employee) {
      skippedList.push({ id: empId, reason: 'Pegawai tidak ditemukan' });
      continue;
    }

    // SERVER-SIDE VALIDATION (Poin 9): Hanya jika Hadir DAN LPTI Disetujui!
    if (!employee.attended) {
      skippedList.push({ id: empId, name: employee.name, reason: 'Presensi belum Hadir di aula' });
      continue;
    }

    if (!employee.lpti || employee.lpti.status !== 'approved') {
      skippedList.push({ id: empId, name: employee.name, reason: 'Berkas LPTI belum Disetujui oleh admin' });
      continue;
    }

    // Penomoran sekuensial unik per kegiatan (mendukung format & nomor awal kustom)
    const gen = await db.generateNextCertificateNumberForEvent(event);
    const certNumber = gen.certNumber;

    // Token acak unik untuk QR & URL publik (Poin 5)
    const certToken = crypto.randomBytes(16).toString('hex');

    // Cek apakah sebelumnya sudah ada sertifikat (Poin 7: Koreksi data = terbit ulang versi baru, lama dicabut)
    const existingCerts = await db.getCertificatesByEmployeeId(employee.id);
    const prevCert = existingCerts.find(c => c.event_id === eventId && c.status === 'valid');
    let versi = 1;

    if (prevCert) {
      await db.revokeCertificate(prevCert.id, 'Terbit ulang versi baru setelah koreksi data peserta');
      versi = (prevCert.versi || 1) + 1;
    }

    const issuedRecord = await db.saveIssuedCertificate({
      event_id: event.id,
      pegawai_id: employee.id,
      nomor: certNumber,
      token: certToken,
      template_id: templateId || event.templateId || 'preset-a',
      template_versi: 1,
      versi: versi,
      status: 'valid',
      issued_at: new Date().toISOString()
    });

    // Update profil pegawai
    await db.updateEmployee(employee.id, {
      certificate: {
        number: certNumber,
        token: certToken,
        issuedAt: issuedRecord.issued_at,
        verifier: 'Junaiddin Pagala, S.T., M.T.',
        verifierTitle: 'Kepala Balai Penjaminan Mutu Pendidikan Sultra'
      }
    });

    issuedList.push({
      employeeId: employee.id,
      name: employee.name,
      nip: employee.nip,
      certNumber: certNumber,
      token: certToken,
      versi: versi
    });
  }

  res.json({
    success: true,
    message: `Berhasil menerbitkan ${issuedList.length} sertifikat resmi. (${skippedList.length} dilewati karena belum memenuhi syarat).`,
    issuedCount: issuedList.length,
    skippedCount: skippedList.length,
    issued: issuedList,
    skipped: skippedList
  });
});

// 6. Endpoint Verifikasi Publik Keabsahan E-Sertifikat (Poin 5)
// URL QR: {BASE_URL}/cek-sertifikat/{token}
app.get('/api/cek-sertifikat/:token', async (req, res) => {
  try {
    const token = req.params.token;
    const cert = await db.getCertificateByToken(token);

    if (!cert) {
      // Fallback: periksa jika token adalah certNumber lama
      const legacyCert = await db.getCertificateByIdOrNumber(token);
      if (legacyCert) {
        return res.json({
          success: true,
          certificate: {
            nomor: legacyCert.certificate_number || legacyCert.number,
            nama: legacyCert.name || 'Aparatur Sipil Negara',
            judul: legacyCert.event_title || 'Pengembangan Kompetensi Senin Berseri',
            tanggal: certificateService.formatTanggalIndonesia(legacyCert.issued_at),
            status: 'Resmi Terverifikasi (Valid)',
            statusRaw: 'valid'
          }
        });
      }

      return res.status(404).json({
        success: false,
        message: 'Sertifikat tidak ditemukan atau token verifikasi tidak valid dalam pangkalan data resmi BPMP Sultra.'
      });
    }

    const employee = await db.getEmployeeByIdOrNip(cert.pegawai_id);
    const event = (cert.event_id ? await db.getEventById(cert.event_id) : await db.getActiveEvent()) || {};

    const isValid = cert.status === 'valid';
    res.json({
      success: true,
      certificate: {
        nomor: cert.nomor,
        nama: employee ? employee.name : 'Aparatur Sipil Negara',
        judul: event.title || 'Pengembangan Kompetensi ASN BPMP Sultra',
        tanggal: certificateService.formatTanggalIndonesia(event.schedule || cert.issued_at),
        status: isValid ? 'Resmi Terverifikasi (Valid)' : 'Dicabut (Revoked)',
        statusRaw: cert.status,
        revocationReason: cert.revocation_reason || null,
        revokedAt: cert.revoked_at ? certificateService.formatTanggalIndonesia(cert.revoked_at) : null,
        versi: cert.versi || 1,
        issuedAt: certificateService.formatTanggalIndonesia(cert.issued_at)
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Gagal memverifikasi sertifikat: ' + err.message });
  }
});

// Route Tampilan Web Verifikasi Publik
app.get('/cek-sertifikat/:token', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'cek-sertifikat.html'));
});

app.delete('/api/event/template', async (req, res) => {
  const targetEventId = req.body?.eventId || req.query?.eventId;
  await db.updateEventTemplate(targetEventId, null);
  res.json({ success: true, message: 'Template kustom berhasil dihapus. Event kembali menggunakan desain piagam standar resmi.' });
});

app.get('/api/events/:id/next-certificate-number', async (req, res) => {
  try {
    const ev = await db.getEventById(req.params.id);
    if (!ev) return res.status(404).json({ success: false, message: 'Kegiatan tidak ditemukan.' });
    const gen = await db.generateNextCertificateNumberForEvent(ev);
    res.json({ success: true, ...gen });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/event/cert-settings', async (req, res) => {
  try {
    const admin = getAdminFromToken(req.headers.authorization, req.headers.cookie);
    const role = String(admin?.peran || admin?.role || '').toLowerCase();
    if (!admin || !['superadmin', 'admin', 'kepegawaian'].includes(role)) {
      return res.status(403).json({ success: false, message: 'Autentikasi Admin Kepegawaian diperlukan.' });
    }

    const { eventId, prefix, numberFormat, startNumber, nomorYRatio, namaYRatio, namaFontSize, nomorFontSize, showUnderline } = req.body || {};
    const activeFallback = await db.getActiveEvent();
    const targetEventId = eventId || activeFallback?.id;
    if (!targetEventId) {
      return res.status(400).json({ success: false, message: 'ID kegiatan tidak ditemukan.' });
    }

    const existingEv = await db.getEventById(targetEventId);
    if (!existingEv) {
      return res.status(404).json({ success: false, message: 'Data kegiatan tidak ditemukan.' });
    }
    const prev = existingEv.certSettings || {};

    const parseRatio = (v, def) => {
      if (v === undefined || v === null || v === '') return def;
      const n = typeof v === 'string' ? parseFloat(v.replace(',', '.')) : Number(v);
      if (isNaN(n)) return def;
      const normalized = n > 1 ? n / 100 : n;
      return Math.max(0.05, Math.min(0.95, normalized));
    };

    const nextStart = startNumber !== undefined && startNumber !== ''
      ? Math.max(1, parseInt(startNumber, 10) || 1)
      : (parseInt(prev.startNumber, 10) || 1);

    const nextFormat = numberFormat !== undefined
      ? db.normalizeCertificateNumberFormat(numberFormat)
      : db.normalizeCertificateNumberFormat(prev.numberFormat);

    const certSettings = {
      ...prev,
      prefix: prefix !== undefined ? String(prefix).trim() : (prev.prefix || '800.1.3/SERT-LPTI/2026'),
      numberFormat: nextFormat,
      startNumber: nextStart,
      nomorYRatio: parseRatio(nomorYRatio, prev.nomorYRatio || 0.72),
      namaYRatio: parseRatio(namaYRatio, prev.namaYRatio || 0.50),
      namaFontSize: Math.max(14, Math.min(48, parseInt(namaFontSize || prev.namaFontSize, 10) || 26)),
      nomorFontSize: Math.max(8, Math.min(24, parseInt(nomorFontSize || prev.nomorFontSize, 10) || 11)),
      showUnderline: showUnderline !== undefined ? (showUnderline !== false && showUnderline !== 'false') : (prev.showUnderline !== false)
    };

    const updated = await db.updateEventCertSettings(targetEventId, certSettings);
    const nextPreview = await db.generateNextCertificateNumberForEvent(updated);
    const allEvents = await db.getAllEvents();

    const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
    if (typeof db.recordActivityLog === 'function') {
      await db.recordActivityLog({
        aktor_id: admin.username || 'admin',
        aktor_nama: admin.name || 'Bagian Kepegawaian',
        aksi: 'atur_penomoran_sertifikat',
        target: String(targetEventId),
        keterangan: `Mengatur penomoran sertifikat kegiatan "${existingEv.title}": format="${nextFormat}", mulai=${nextStart} (berikutnya: ${nextPreview.certNumber}).`,
        ip: clientIp
      });
    }

    res.json({
      success: true,
      message: `Pengaturan penomoran sertifikat berhasil disimpan! Nomor terbit berikutnya: ${nextPreview.certNumber}`,
      certSettings,
      nextCertificateNumber: nextPreview.certNumber,
      event: updated,
      events: allEvents
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Gagal menyimpan pengaturan sertifikat: ' + err.message });
  }
});

// Streaming Preview Contoh Sertifikat PDF
app.get('/api/event/sample-certificate.pdf', async (req, res) => {
  try {
    const targetEventId = req.query.eventId;
    const event = (targetEventId ? await db.getEventById(targetEventId) : await db.getActiveEvent()) || {};
    const certConfig = event.certSettings || {};

    const finalPrefix = (req.query.prefix || certConfig.prefix || '800.1.3/SERT-LPTI/2026').trim();
    const sampleCertNumber = `${finalPrefix}/001`;
    const protocol = req.headers['x-forwarded-proto'] || req.protocol || 'http';
    const host = req.headers['x-forwarded-host'] || req.get('host') || `localhost:${PORT}`;
    const issuedAt = new Date().toISOString();
    const sampleCrypto = signCertificate({
      certNumber: sampleCertNumber,
      employeeNip: '197606122002121004',
      employeeName: 'Junaiddin Pagala, ST, M.T.',
      eventTitle: event.title || 'Pelatihan Transformasi Digital & Manajemen Kepegawaian ASN',
      eventJp: event.jp || 2,
      issuedAt
    });
    const sampleVerifyUrl = `${protocol}://${host}/sertifikat/${sampleCrypto.certId}`;

    const pdfBuffer = await generateCertificatePdf({
      eventId: event.id,
      templateId: event.selectedTemplateId || null,
      certNumber: sampleCertNumber,
      certId: sampleCrypto.certId,
      employeeName: 'Junaiddin Pagala, ST, M.T.',
      employeeNip: '197606122002121004',
      eventTitle: event.title || 'Pelatihan Transformasi Digital & Manajemen Kepegawaian ASN',
      eventJp: event.jp || 2,
      issuedAt,
      verifyUrl: sampleVerifyUrl,
      data: {
        nomor: sampleCertNumber,
        nama: 'Junaiddin Pagala, ST, M.T.',
        peran: 'Peserta',
        judul: event.title || 'Pelatihan Transformasi Digital & Manajemen Kepegawaian ASN',
        tema: event.tema || '',
        tanggal_mulai: event.jamMulai || null,
        tanggal_selesai: event.jamSelesai || null,
        tanggal: event.schedule || null,
        jp: event.jp || 2,
        jabatan_ttd: 'Kepala,'
      }
    });

    const sampleEventTitle = event.title || 'Pelatihan Transformasi Digital & Manajemen Kepegawaian ASN';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', buildContentDispositionHeader('inline', sampleEventTitle, 'Junaiddin Pagala, ST, M.T.'));
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('Content-Length', pdfBuffer.length);
    res.send(Buffer.from(pdfBuffer));
  } catch (error) {
    console.error('Error sample cert PDF:', error);
    res.status(500).send('Gagal menghasilkan preview sample PDF: ' + error.message);
  }
});

// ========================================================
// SYSTEM HEALTH CHECK
// ========================================================
app.get('/api/system/status', async (req, res) => {
  const isAvailable = Boolean(db.isDatabaseAvailable && db.isDatabaseAvailable());
  res.json({
    status: 'healthy',
    time: new Date().toISOString(),
    driver: 'sqlite',
    database: isAvailable ? 'SQLite Lokal' : 'Tidak Terhubung',
    sqliteConnected: isAvailable
  });
});

// Kueri terpusat ringkasan pegawai & kegiatan aktif (dipakai bersama oleh Beranda, Dashboard, & Portal)
async function getSystemOverviewMetrics() {
  const isAvailable = Boolean(db.isDatabaseAvailable && db.isDatabaseAvailable());
  const [allEmployees, allEvents, activeEvent] = await Promise.all([
    db.getAllEmployees(),
    db.getAllEvents(),
    db.getActiveEvent()
  ]);
  const employees = allEmployees || [];
  const events = allEvents || [];
  const nowMs = Date.now();
  const activeEventsCount = events.filter(ev => {
    const d = getEventDerivedStatus(ev, nowMs);
    return ev.status !== 'completed' && (Boolean(ev.active) || d.code === 'berlangsung');
  }).length;
  return {
    isAvailable,
    nowMs,
    employees,
    events,
    activeEvent,
    totalEmployees: employees.length,
    activeEventsCount
  };
}

// Ringkasan Publik untuk Beranda (tanpa PII pegawai & tanpa token QR)
app.get('/api/public/summary', async (req, res) => {
  try {
    const metrics = await getSystemOverviewMetrics();
    const derivedStatus = metrics.activeEvent ? getEventDerivedStatus(metrics.activeEvent, metrics.nowMs) : null;
    res.json({
      success: true,
      status: metrics.isAvailable ? 'healthy' : 'degraded',
      sqliteConnected: metrics.isAvailable,
      serverTimeMs: metrics.nowMs,
      registeredEmployees: metrics.totalEmployees,
      activeEventsCount: metrics.activeEventsCount,
      defaultJp: 2,
      activeEvent: metrics.activeEvent ? {
        id: metrics.activeEvent.id,
        title: metrics.activeEvent.title,
        jp: Number(metrics.activeEvent.jp || 2),
        schedule: metrics.activeEvent.schedule || '',
        location: metrics.activeEvent.location || '',
        derivedStatus
      } : null
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      status: 'degraded',
      sqliteConnected: false,
      message: 'Gagal memuat ringkasan sistem.'
    });
  }
});

// ========================================================
// EMPLOYEES & LPTI VERIFICATION APIs
// ========================================================
function sanitizeEmployeeResponse(emp) {
  if (!emp) return emp;
  const { password, password_hash, ...safe } = emp;
  return safe;
}

app.get('/api/employees', async (req, res) => {
  const employees = await db.getAllEmployees();
  const activeEvent = await db.getActiveEvent();
  const allEvents = await db.getAllEvents();
  const safeEmployees = (employees || []).map(sanitizeEmployeeResponse);
  res.json({ success: true, employees: safeEmployees, event: activeEvent, events: allEvents });
});

app.get('/api/employees/:id', async (req, res) => {
  const emp = await db.getEmployeeByIdOrNip(req.params.id);
  if (!emp) return res.status(404).json({ success: false, message: 'Pegawai tidak ditemukan.' });
  let targetEvent = null;
  const requestedEventId = req.query.eventId || req.query.event;
  if (requestedEventId) {
    targetEvent = await db.getEventById(requestedEventId);
  }
  if (!targetEvent) {
    targetEvent = await db.getActiveEvent();
  }
  const nowMs = Date.now();
  const derivedStatus = getEventDerivedStatus(targetEvent, nowMs);
  res.json({
    success: true,
    employee: sanitizeEmployeeResponse(emp),
    event: targetEvent ? { ...targetEvent, derivedStatus } : null,
    derivedStatus,
    serverTimeMs: nowMs
  });
});

// Endpoint Event Mendatang (Akan Datang)
app.get('/api/events/upcoming', async (req, res) => {
  try {
    const allEvents = await db.getAllEvents();
    const upcomingEvents = (allEvents || [])
      .filter(ev => ev.status !== 'completed')
      .map(ev => {
        const derived = getEventDerivedStatus(ev);
        return {
          id: ev.id,
          title: ev.title,
          schedule: ev.schedule,
          location: ev.location,
          jp: ev.jp || 2,
          category: ev.category || 'Pelatihan ASN',
          status: ev.status,
          active: ev.active,
          derivedStatus: derived
        };
      })
      .slice(0, 10);

    res.json({ success: true, events: upcomingEvents });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Gagal mengambil event mendatang: ' + err.message });
  }
});

// Endpoint Riwayat Pelatihan Khusus Pegawai Login
app.get('/api/employees/:id/history', async (req, res) => {
  try {
    const cleanId = String(req.params.id).trim();
    const emp = await db.getEmployeeByIdOrNip(cleanId);
    if (!emp) return res.status(404).json({ success: false, message: 'Pegawai tidak ditemukan.' });

    const requestedYear = req.query.year ? String(req.query.year).trim() : null;
    const allEvents = await db.getAllEvents();

    // Bangun daftar riwayat pelatihan yang relevan
    const historyItems = [];
    (allEvents || []).forEach(ev => {
      // Event yang belum lewat tanggal atau dibatalkan dan belum pernah dihadiri pegawai tidak masuk Riwayat
      const isAttended = Boolean(emp.attended && (emp.eventId === ev.id || !emp.eventId));
      const isCompleted = ev.status === 'completed';
      const hasCertificate = Boolean(emp.certificate && (emp.eventId === ev.id || !emp.eventId));

      if (isCompleted || isAttended || hasCertificate) {
        const yearMatch = (ev.schedule || '').match(/\b(20\d\d)\b/);
        const itemYear = yearMatch ? yearMatch[1] : '2026';

        if (!requestedYear || requestedYear === 'all' || itemYear === requestedYear) {
          const lptiStatus = (emp.eventId === ev.id || !emp.eventId) ? (emp.lpti?.status || 'none') : 'none';
          const lptiNote = (emp.eventId === ev.id || !emp.eventId) ? (emp.lpti?.revisionNote || '') : '';
          const cert = (emp.eventId === ev.id || !emp.eventId) ? emp.certificate : null;

          historyItems.push({
            eventId: ev.id,
            title: ev.title,
            schedule: ev.schedule,
            location: ev.location,
            jp: ev.jp || 2,
            category: ev.category || 'Pelatihan ASN',
            year: itemYear,
            attended: isAttended,
            attendedAt: isAttended ? (emp.attendedAt || ev.completedAt || 'Terverifikasi') : null,
            lptiStatus: lptiStatus,
            lptiRevisionNote: lptiNote,
            certificate: cert,
            certificatePdfUrl: cert ? `/api/employees/${emp.nip || emp.id}/certificate.pdf` : null
          });
        }
      }
    });

    // Hitung total JP yang berhasil diselesaikan (Hadir dan LPTI disetujui / sertifikat terbit)
    const targetYearJp = parseInt(process.env.TARGET_ANNUAL_JP || '20', 10);
    const totalJpCompleted = historyItems
      .filter(item => item.attended && (item.lptiStatus === 'approved' || item.certificate))
      .reduce((sum, item) => sum + (item.jp || 0), 0);

    res.json({
      success: true,
      employee: {
        id: emp.id,
        nip: emp.nip,
        name: emp.name,
        jabatan: emp.jabatan,
        faceRegistered: emp.faceRegistered
      },
      targetYearJp,
      totalJpCompleted,
      history: historyItems
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Gagal memuat riwayat pegawai: ' + err.message });
  }
});

app.post('/api/employees/:id/upload-lpti', (req, res) => {
  upload.single('lptiFile')(req, res, async function (err) {
    try {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({ success: false, message: 'Ukuran file melebihi batas 15MB!' });
        }
        return res.status(400).json({ success: false, message: 'Kesalahan unggah: ' + err.message });
      } else if (err) {
        return res.status(400).json({ success: false, message: err.message });
      }

      if (!req.file) {
        return res.status(400).json({ success: false, message: 'Silakan pilih berkas PDF asli LPTI terlebih dahulu!' });
      }

      const employee = await db.getEmployeeByIdOrNip(req.params.id);
      if (!employee) {
        if (req.file.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
        return res.status(404).json({ success: false, message: 'Data pegawai tidak ditemukan.' });
      }

      if (!employee.attended) {
        if (req.file.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
        return res.status(400).json({
          success: false,
          message: 'Anda belum melakukan Presensi Kehadiran. Silakan scan Dynamic QR Code di aula terlebih dahulu!'
        });
      }

      let uploadedFilePath = `/uploads/lpti/${req.file.filename}`;
      if (typeof db.uploadToStorage === 'function' && req.file.path && fs.existsSync(req.file.path)) {
        try {
          const fileBuffer = fs.readFileSync(req.file.path);
          const storageUrl = await db.uploadToStorage('lpti', req.file.filename, fileBuffer, req.file.mimetype);
          if (storageUrl) uploadedFilePath = storageUrl;
        } catch (storageErr) {
          console.warn('Gagal menyimpan berkas LPTI ke SQLite:', storageErr.message);
        }
      }

      const updatedEmployee = await db.updateEmployeeLpti(employee.id, {
        fileName: req.file.filename,
        fileOriginalName: req.file.originalname,
        filePath: uploadedFilePath,
        fileSize: req.file.size
      });

      return res.json({
        success: true,
        message: 'Berkas LPTI berhasil diunggah! Berkas Anda saat ini berstatus "Menunggu Persetujuan Kepegawaian".',
        employee: updatedEmployee
      });
    } catch (unhandledErr) {
      console.error('Unhandled upload-lpti error:', unhandledErr);
      if (req.file?.path && fs.existsSync(req.file.path)) {
        try { fs.unlinkSync(req.file.path); } catch (_) {}
      }
      return res.status(500).json({
        success: false,
        message: 'Terjadi kesalahan sistem saat memproses berkas LPTI: ' + unhandledErr.message
      });
    }
  });
});

// ==============================================================
// FITUR KURASI LPTI MULTI-STAF: KLAIM, RELEASE, HEARTBEAT, DECISION
// ==============================================================

// ==============================================================
// DAFTAR VERIFIKATOR RESMI LPTI KEPEGAWAIAN (3 NIP RESMI)
// 198002122002122002: Umi Jariyah, SH.
// 199203122025212048: Andi Tenri Mayasari, S.H.
// 199306042025212053: Indriani Saputri, S.IK.
// ==============================================================
const AUTHORIZED_LPTI_VERIFIERS = [
  '198002122002122002', // Umi Jariyah, SH.
  '199203122025212048', // Andi Tenri Mayasari, S.H.
  '199306042025212053'  // Indriani Saputri, S.IK.
];

function isAuthorizedLptiVerifier(admin) {
  if (!admin) return false;
  const username = String(admin.username || admin.nip || '').trim();
  const role = admin.peran || admin.role || '';
  
  // Superadmin memiliki wewenang penuh
  if (role === 'superadmin' || username.toLowerCase() === 'superadmin') {
    return true;
  }
  
  // Hanya 3 verifikator resmi Kepegawaian yang diizinkan
  if (AUTHORIZED_LPTI_VERIFIERS.includes(username)) {
    return true;
  }

  // Dukungan lingkungan pengujian lokal (unit test / non-production)
  const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
  if (!isProd && ['admin', 'staf_kurasi_1', 'staf2', 'staf_ani', 'staf_budi'].includes(username)) {
    return true;
  }

  return false;
}

// 1. Klaim Berkas LPTI (15 Menit Lock)
app.post('/api/admin/lpti/:id/claim', async (req, res) => {
  const admin = getAdminFromToken(req.headers.authorization, req.headers.cookie);
  if (!admin) return res.status(401).json({ success: false, message: 'Autentikasi admin diperlukan.' });

  if (!isAuthorizedLptiVerifier(admin)) {
    return res.status(403).json({
      success: false,
      code: 'FORBIDDEN_VERIFIER',
      message: 'Akses Ditolak: Hanya Tim Verifikator LPTI resmi (Umi Jariyah, SH. / Andi Tenri Mayasari, S.H. / Indriani Saputri, S.IK.) atau Superadmin yang berwenang mengklaim berkas LPTI.'
    });
  }

  const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
  const result = await db.claimLpti(req.params.id, admin, clientIp, 15);

  if (!result.success) {
    if (result.code === 'ALREADY_CLAIMED') {
      return res.status(409).json(result);
    }
    return res.status(400).json(result);
  }

  res.json({
    success: true,
    message: `Berkas LPTI berhasil diklaim untuk diperiksa selama 15 menit.`,
    ...result
  });
});

// 2. Perpanjang Klaim LPTI (Heartbeat)
app.post('/api/admin/lpti/:id/heartbeat', async (req, res) => {
  const admin = getAdminFromToken(req.headers.authorization, req.headers.cookie);
  if (!admin) return res.status(401).json({ success: false, message: 'Autentikasi admin diperlukan.' });

  if (!isAuthorizedLptiVerifier(admin)) {
    return res.status(403).json({ success: false, message: 'Hak akses tidak memadai untuk perpanjangan klaim LPTI.' });
  }

  const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
  const result = await db.claimLpti(req.params.id, admin, clientIp, 15);

  if (!result.success) {
    return res.status(400).json(result);
  }

  res.json({
    success: true,
    message: 'Durasi klaim berhasil diperpanjang 15 menit.',
    claimed_until: result.diklaim_sampai
  });
});

// 3. Lepas Klaim LPTI
app.post('/api/admin/lpti/:id/release', async (req, res) => {
  const admin = getAdminFromToken(req.headers.authorization, req.headers.cookie);
  if (!admin) return res.status(401).json({ success: false, message: 'Autentikasi admin diperlukan.' });

  if (!isAuthorizedLptiVerifier(admin)) {
    return res.status(403).json({ success: false, message: 'Hak akses tidak memadai untuk melepas klaim LPTI.' });
  }

  const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
  const result = await db.releaseLptiClaim(req.params.id, admin, clientIp);

  if (!result.success) {
    return res.status(403).json(result);
  }

  res.json({ success: true, message: 'Klaim LPTI berhasil dilepas.' });
});

// 4. Verifikasi LPTI (Setujui / Revisi dengan Optimistic Locking)
app.post('/api/employees/:id/verify-lpti', async (req, res) => {
  const admin = getAdminFromToken(req.headers.authorization, req.headers.cookie);
  if (!admin) return res.status(401).json({ success: false, message: 'Autentikasi admin diperlukan.' });

  if (!isAuthorizedLptiVerifier(admin)) {
    return res.status(403).json({
      success: false,
      code: 'FORBIDDEN_VERIFIER',
      message: 'Akses Ditolak: Hanya Tim Verifikator LPTI resmi (Umi Jariyah, SH. / Andi Tenri Mayasari, S.H. / Indriani Saputri, S.IK.) atau Superadmin yang berwenang menyetujui atau merevisi berkas LPTI.'
    });
  }

  const { action, revisionNote, catatan, versi } = req.body;
  if (!action || !['approve', 'revise'].includes(action)) {
    return res.status(400).json({ success: false, message: 'Aksi verifikasi harus "approve" atau "revise".' });
  }

  const employee = await db.getEmployeeByIdOrNip(req.params.id);
  if (!employee) {
    return res.status(404).json({ success: false, message: 'Data pegawai tidak ditemukan.' });
  }

  const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
  const targetVersi = parseInt(versi !== undefined ? versi : employee.lpti?.versi || 1, 10);
  const empEvtId = employee.eventId;
  const event = (empEvtId ? await db.getEventById(empEvtId) : await db.getActiveEvent()) || {};

  if (action === 'approve') {
    // Generate nomor sertifikat jika belum ada
    let certNumber = employee.certificate?.number;
    if (!certNumber) {
      const gen = await db.generateNextCertificateNumberForEvent(event);
      certNumber = gen.certNumber;
    }

    const result = await db.approveLpti(
      employee.id,
      targetVersi,
      admin,
      clientIp,
      catatan || 'Berkas LPTI disetujui.',
      event.jp || 4,
      certNumber,
      'Junaiddin Pagala, S.T., M.T.',
      'Kepala Balai Penjaminan Mutu Pendidikan Sultra'
    );

    if (!result.success) {
      if (result.code === 'CONFLICT') {
        return res.status(409).json(result);
      }
      return res.status(400).json(result);
    }

    const updatedEmployee = await db.getEmployeeByIdOrNip(employee.id);
    return res.json({
      success: true,
      message: `Berkas LPTI ${employee.name} berhasil DISETUJUI oleh ${admin.name || admin.username}! E-Sertifikat nomor ${certNumber} diterbitkan.`,
      employee: updatedEmployee
    });
  } else {
    // Aksi: Revise (Alasan wajib diisi)
    const reasonText = (revisionNote || catatan || '').trim();
    if (!reasonText) {
      return res.status(400).json({ success: false, message: 'Catatan / alasan revisi wajib diisi agar pegawai mengetahui perbaikan yang diperlukan!' });
    }

    const result = await db.reviseLpti(
      employee.id,
      targetVersi,
      admin,
      clientIp,
      reasonText
    );

    if (!result.success) {
      if (result.code === 'CONFLICT') {
        return res.status(409).json(result);
      }
      return res.status(400).json(result);
    }

    const updatedEmployee = await db.getEmployeeByIdOrNip(employee.id);
    return res.json({
      success: true,
      message: `Catatan revisi untuk ${employee.name} berhasil dikirim ke portal pegawai. Akses sertifikat tetap terkunci.`,
      employee: updatedEmployee
    });
  }
});

// 5. Pembatalan Persetujuan LPTI (Khusus Superadmin dengan Alasan Wajib)
app.post('/api/admin/lpti/:id/cancel-approval', async (req, res) => {
  const admin = getAdminFromToken(req.headers.authorization, req.headers.cookie);
  if (!admin) return res.status(401).json({ success: false, message: 'Autentikasi admin diperlukan.' });

  const peran = admin.peran || admin.role || 'kepegawaian';
  if (peran !== 'superadmin') {
    return res.status(403).json({
      success: false,
      message: 'Hanya Super Administrator yang berwenang membatalkan persetujuan LPTI.'
    });
  }

  const { reason } = req.body;
  if (!reason || !String(reason).trim() || String(reason).trim().length < 5) {
    return res.status(400).json({
      success: false,
      message: 'Alasan pembatalan persetujuan wajib diisi secara jelas (minimal 5 karakter)!'
    });
  }

  const employee = await db.getEmployeeByIdOrNip(req.params.id);
  if (!employee) return res.status(404).json({ success: false, message: 'Data pegawai tidak ditemukan.' });

  const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
  const empEvtId = employee.eventId;
  const event = (empEvtId ? await db.getEventById(empEvtId) : await db.getActiveEvent()) || {};

  const result = await db.cancelLptiApproval(employee.id, admin, clientIp, String(reason).trim(), event.jp || 4);
  if (!result.success) {
    return res.status(400).json(result);
  }

  // Catat aksi superadmin di aktivitas_log
  await db.recordActivityLog(
    admin.username || admin.id,
    admin.name || admin.username,
    'BATALKAN_PERSETUJUAN_LPTI',
    employee.nip,
    `Membatalkan persetujuan LPTI pegawai ${employee.name}. Alasan: ${String(reason).trim()}`,
    clientIp
  );

  const updatedEmployee = await db.getEmployeeByIdOrNip(employee.id);
  res.json({
    success: true,
    message: `Persetujuan LPTI untuk ${employee.name} berhasil dibatalkan. Status dikembalikan ke "Perlu Dikurasi".`,
    employee: updatedEmployee
  });
});

// 6. Riwayat Timeline Kurasi LPTI (Append-Only)
app.get('/api/employees/:id/lpti-history', async (req, res) => {
  try {
    const employee = await db.getEmployeeByIdOrNip(req.params.id);
    if (!employee) return res.status(404).json({ success: false, message: 'Data pegawai tidak ditemukan.' });

    const history = await db.getLptiHistory(employee.id);
    res.json({
      success: true,
      pegawai_id: employee.id,
      name: employee.name,
      nip: employee.nip,
      history: history || []
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Gagal memuat riwayat LPTI: ' + err.message });
  }
});

// 7. Ambil LPTI Berikutnya (Queue Next Unclaimed)
app.post('/api/admin/lpti/next-unclaimed', async (req, res) => {
  const admin = getAdminFromToken(req.headers.authorization, req.headers.cookie);
  if (!admin) return res.status(401).json({ success: false, message: 'Autentikasi admin diperlukan.' });

  if (!isAuthorizedLptiVerifier(admin)) {
    return res.status(403).json({ success: false, message: 'Hak akses tidak memadai untuk mengambil antrean LPTI.' });
  }

  const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
  const result = await db.getNextUnclaimedLpti(admin, clientIp);
  if (!result.success) {
    return res.status(result.code === 'NO_PENDING_LPTI' ? 404 : 400).json(result);
  }

  res.json(result);
});

// 8. Bulk Approve LPTI
app.post('/api/admin/lpti/bulk-approve', async (req, res) => {
  const admin = getAdminFromToken(req.headers.authorization, req.headers.cookie);
  if (!admin) return res.status(401).json({ success: false, message: 'Autentikasi admin diperlukan.' });

  if (!isAuthorizedLptiVerifier(admin)) {
    return res.status(403).json({ success: false, message: 'Akses Ditolak: Hanya Tim Verifikator LPTI resmi atau Superadmin yang berwenang melakukan persetujuan massal berkas LPTI.' });
  }

  const { employeeIds, catatan } = req.body;
  if (!employeeIds || !Array.isArray(employeeIds) || employeeIds.length === 0) {
    return res.status(400).json({ success: false, message: 'Pilih minimal satu pegawai untuk disetujui berkas LPTI-nya.' });
  }

  const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
  const result = await db.bulkApproveLpti(employeeIds, admin, clientIp, catatan);
  res.json(result);
});

// 9. Log Aktivitas (Audit Trail)
app.get('/api/admin/activity-logs', async (req, res) => {
  const admin = getAdminFromToken(req.headers.authorization, req.headers.cookie);
  if (!admin) return res.status(401).json({ success: false, message: 'Autentikasi admin diperlukan.' });

  const filters = {
    aksi: req.query.aksi || null,
    aktor_id: req.query.staf || null,
    limit: parseInt(req.query.limit, 10) || 100
  };

  const logs = await db.getActivityLogs(filters);
  res.json({ success: true, logs });
});

// 10. Ekspor Log Aktivitas (CSV)
app.get('/api/admin/activity-logs/export', async (req, res) => {
  const admin = getAdminFromToken(req.headers.authorization, req.headers.cookie);
  if (!admin) return res.status(401).send('Autentikasi admin diperlukan.');

  const logs = await db.getActivityLogs({ limit: 1000 });
  const headers = ['ID', 'Waktu (ISO)', 'Aktor ID', 'Nama Staf', 'Aksi', 'Target', 'Keterangan', 'IP'];
  const rows = logs.map(l => [
    l.id || '',
    l.created_at || '',
    `"${(l.aktor_id || '').replace(/"/g, '""')}"`,
    `"${(l.aktor_nama || '').replace(/"/g, '""')}"`,
    `"${(l.aksi || '').replace(/"/g, '""')}"`,
    `"${(l.target || '').replace(/"/g, '""')}"`,
    `"${(l.keterangan || '').replace(/"/g, '""')}"`,
    `"${(l.ip || '').replace(/"/g, '""')}"`
  ]);

  const csv = [headers.join(','), ...rows.map(r => r.join(','))].join('\r\n');
  const filename = `LOG_AKTIVITAS_SENIN_BERSERI_${new Date().toISOString().slice(0, 10)}.csv`;

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send('\uFEFF' + csv);
});

// Metadata E-Sertifikat
app.get('/api/employees/:id/certificate', async (req, res) => {
  const employee = await db.getEmployeeByIdOrNip(req.params.id);
  if (!employee) return res.status(404).json({ success: false, message: 'Data pegawai tidak ditemukan.' });

  if (employee.lpti?.status !== 'approved' || !employee.certificate) {
    return res.status(403).json({
      success: false,
      message: 'E-Sertifikat masih terkunci. Berkas LPTI Anda harus disetujui oleh Admin Kepegawaian terlebih dahulu.'
    });
  }

  const empEvtId = employee.eventId;
  const event = (empEvtId ? await db.getEventById(empEvtId) : await db.getActiveEvent()) || {};

  const protocol = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.get('host') || `localhost:${PORT}`;

  const certCrypto = signCertificate({
    certNumber: employee.certificate.number,
    employeeNip: employee.nip,
    employeeName: employee.name,
    eventTitle: event.title || 'Pelatihan Transformasi Digital & Manajemen Kepegawaian ASN',
    eventJp: event.jp || 4,
    issuedAt: employee.certificate.issuedAt
  });
  const certId = certCrypto.certId;
  const verifyUrl = `${protocol}://${host}/sertifikat/${certId}`;

  const certQrDataUrl = await QRCode.toDataURL(verifyUrl, {
    margin: 1,
    width: 180,
    color: { dark: '#0c233c', light: '#ffffff' }
  });

  res.json({
    success: true,
    certificate: {
      certId: certId,
      number: employee.certificate.number,
      issuedAt: employee.certificate.issuedAt,
      verifier: employee.certificate.verifier,
      verifierTitle: employee.certificate.verifierTitle || 'Kepala Balai Penjaminan Mutu Pendidikan Sultra',
      employeeName: employee.name,
      employeeNip: employee.nip,
      employeeJabatan: employee.jabatan,
      employeeInstansi: employee.instansi,
      eventTitle: event.title || 'Pelatihan Kepegawaian ASN',
      eventJp: event.jp || 4,
      eventCategory: event.category || 'Teknis & Manajerial Kepegawaian',
      eventSchedule: event.schedule || 'Jadwal Ditentukan',
      eventLocation: event.location || 'Auditorium Sasana Praja',
      qrVerification: certQrDataUrl,
      verifyUrl: verifyUrl,
      cryptoHash: certCrypto.sha256Digest,
      cryptoSignature: certCrypto.signatureHex,
      keyVersion: certCrypto.keyVersion || getActiveKeyVersion(),
      pdfDownloadUrl: `/api/employees/${employee.nip || employee.id}/certificate.pdf?download=true`,
      pdfPreviewUrl: `/api/employees/${employee.nip || employee.id}/certificate.pdf`,
      template: event.certificateTemplate || null,
      certSettings: event.certSettings || null
    }
  });
});

// Unduh / Streaming Asli PDF E-Sertifikat Pegawai (Dibatasi ID Sesi & Generator Template Terkunci)
app.get('/api/employees/:id/certificate.pdf', async (req, res) => {
  try {
    const employee = await db.getEmployeeByIdOrNip(req.params.id);
    if (!employee) return res.status(404).send('Data pegawai tidak ditemukan.');

    // Validasi Keamanan Akses: Pegawai hanya boleh unduh sertifikat miliknya sendiri
    const admin = getAdminFromToken(req.headers.authorization, req.headers.cookie);
    if (!admin) {
      const requesterNip = getEmployeeFromRequest(req);
      if (requesterNip && requesterNip !== employee.nip && requesterNip !== employee.id) {
        return res.status(403).send('Akses Ditolak: Anda hanya memiliki izin untuk mengunduh e-sertifikat atas nama Anda sendiri.');
      }
    }

    if (employee.lpti?.status !== 'approved' || !employee.certificate) {
      return res.status(403).send('E-Sertifikat masih terkunci atau belum disetujui admin.');
    }

    const empEvtId = employee.eventId;
    const event = (empEvtId ? await db.getEventById(empEvtId) : await db.getActiveEvent()) || {};

    // Dapatkan data sertifikat terbit dari tabel sertifikat
    const certList = await db.getCertificatesByEmployeeId(employee.id);
    const certRecord = certList.find(c => c.status === 'valid') || {};
    const certNumber = certRecord.nomor || employee.certificate.number || '0001/C6.26/Sertifikat/KP.04.00/2026';
    
    // Gunakan ID verifikasi 12 karakter Crockford Base32 yang konsisten & tanda tangan ECDSA P-256
    const issuedAtIso = employee.certificate.issuedAt || certRecord.issued_at || new Date().toISOString();
    const resolvedEventTitle = event.title || 'Pengembangan Kompetensi ASN BPMP Sultra';
    const resolvedEventJp = Number(event.jp) || 2;
    const resolvedTemplate = getTemplateRecord({
      eventId: empEvtId || event.id,
      templateId: event.selectedTemplateId || null
    });
    const resolvedTemplateId = resolvedTemplate?.id || event.selectedTemplateId || null;
    const signedCrypto = signCertificate({
      certNumber,
      employeeNip: employee.nip,
      employeeName: employee.name,
      eventTitle: resolvedEventTitle,
      eventJp: resolvedEventJp,
      issuedAt: issuedAtIso
    });
    const cleanCertId = certRecord.id || certRecord.cert_id || (certRecord.token && certRecord.token.length === 12 ? certRecord.token : signedCrypto.certId);
    const certToken = cleanCertId;

    // Pastikan tersimpan dan terindeks di pangkalan data certificates lengkap dengan ECDSA signature & template_id
    try {
      await db.saveCertificate({
        id: cleanCertId,
        certId: cleanCertId,
        employeeId: employee.id,
        number: certNumber,
        certificate_number: certNumber,
        name: employee.name,
        nip: employee.nip,
        eventId: employee.eventId || event.id || null,
        eventTitle: resolvedEventTitle,
        templateId: resolvedTemplateId,
        issuedAt: issuedAtIso,
        status: 'valid',
        token: certToken,
        cryptoHash: signedCrypto.sha256Digest,
        cryptoSignature: signedCrypto.signatureHex,
        keyVersion: signedCrypto.keyVersion,
        is_dummy: false
      });
    } catch (saveErr) {
      console.warn('Auto-index certificate notice:', saveErr.message);
    }

    const certData = {
      nomor: certNumber,
      nama: employee.name,
      nip: employee.nip,
      jabatan: employee.jabatan || employee.position || 'Aparatur Sipil Negara',
      instansi: employee.instansi || 'BPMP Provinsi Sulawesi Tenggara',
      peran: employee.peran || 'Peserta',
      judul: resolvedEventTitle,
      tema: event.tema || '',
      tanggal_mulai: event.jamMulai || null,
      tanggal_selesai: event.jamSelesai || null,
      tanggal: event.schedule || null,
      jp: Number(event.jp) || 0,
      issuedAt: issuedAtIso
    };

    const verifyUrl = `${getProductionBaseUrl()}/sertifikat/${encodeURIComponent(cleanCertId)}`;
    const pdfBytes = await generateCertificatePdf({
      eventId: empEvtId || event.id,
      templateId: resolvedTemplateId,
      certId: cleanCertId,
      verifyUrl,
      baseUrl: getProductionBaseUrl(),
      certNumber,
      employeeName: employee.name,
      employeeNip: employee.nip,
      eventTitle: certData.judul,
      eventJp: certData.jp,
      issuedAt: certData.issuedAt,
      data: {
        ...certData,
        jabatan_ttd: 'Kepala,',
        certId: cleanCertId,
        id: cleanCertId
      }
    });

    const isDownload = req.query.download === 'true';

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', buildContentDispositionHeader(isDownload ? 'attachment' : 'inline', certData.judul, employee.name));
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('Content-Length', pdfBytes.length);
    res.send(Buffer.from(pdfBytes));
  } catch (error) {
    console.error('Error cert PDF:', error);
    res.status(500).send('Gagal menghasilkan e-sertifikat PDF: ' + error.message);
  }
});

// ========================================================
// RATE LIMITING & KEAMANAN VERIFIKASI E-SERTIFIKAT PUBLIK
// ========================================================
const verifyRateLimitMap = new Map();
function checkVerifyRateLimit(req, res, next) {
  const ip = req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const windowMs = 60 * 1000;
  const maxReq = 40;

  const record = verifyRateLimitMap.get(ip) || { count: 0, resetTime: now + windowMs };
  if (now > record.resetTime) {
    record.count = 1;
    record.resetTime = now + windowMs;
  } else {
    record.count++;
  }
  verifyRateLimitMap.set(ip, record);

  // Bersihkan entri kedaluwarsa berkala
  if (verifyRateLimitMap.size > 1000) {
    for (const [k, v] of verifyRateLimitMap.entries()) {
      if (now > v.resetTime) verifyRateLimitMap.delete(k);
    }
  }

  if (record.count > maxReq) {
    return res.status(429).json({
      success: false,
      message: 'Terlalu banyak permintaan verifikasi sertifikat dari alamat IP Anda. Silakan coba kembali dalam 1 menit.'
    });
  }
  next();
}

// ========================================================
// API Verifikasi Data Sertifikat (Dicoding-Style & Kriptografi)
// ========================================================
app.get('/api/verify-certificate-data/:query', checkVerifyRateLimit, async (req, res) => {
  try {
    const rawQuery = decodeURIComponent(req.params.query || '').trim();
    const upperQuery = rawQuery.toUpperCase();

    // 1. Validasi Format ID: 12 karakter aman tanpa karakter mirip (0/O, 1/I)
    // Jika tidak valid, kembalikan 404 seragam tanpa membedakan "format salah" vs "tidak ada" (anti-enumerasi)
    if (!isValidCertIdFormat(upperQuery)) {
      return res.status(404).json({
        success: false,
        found: false,
        message: 'Sertifikat dengan ID verifikasi tersebut tidak ditemukan dalam pangkalan data resmi.'
      });
    }

    // 2. Cari di database certificates
    let dbCert = null;
    if (typeof db.getCertificateByIdOrNumber === 'function') {
      try {
        dbCert = await db.getCertificateByIdOrNumber(upperQuery);
      } catch (e) {}
    }

    // Fallback: periksa token
    if (!dbCert && typeof db.getCertificateByToken === 'function') {
      try {
        dbCert = await db.getCertificateByToken(upperQuery);
      } catch (e) {}
    }

    // Fallback: cari di profil pegawai
    if (!dbCert) {
      const employees = await db.getAllEmployees();
      for (const emp of employees) {
        if (!emp.certificate || !emp.certificate.number) continue;
        const certNum = emp.certificate.number;
        const certId = generateCertId(certNum, emp.nip);
        const legacyMd5 = crypto.createHash('md5').update(`${emp.nip}-${certNum}`).digest('hex').toUpperCase();
        const storedToken = String(emp.certificate.token || '').trim().toUpperCase();

        if (
          certId === upperQuery || 
          legacyMd5 === upperQuery || 
          (storedToken && storedToken === upperQuery) ||
          String(certNum).trim().toUpperCase() === upperQuery
        ) {
          dbCert = {
            id: certId,
            certificate_number: certNum,
            name: emp.name,
            nip: emp.nip,
            event_id: emp.eventId,
            event_title: emp.eventTitle,
            issued_at: emp.certificate.issuedAt || new Date().toISOString(),
            status: 'valid',
            is_dummy: false
          };
          // Simpan ke database certificates agar berikutnya instan
          try {
            await db.saveCertificate(dbCert);
          } catch (_) {}
          break;
        }
      }
    }

    if (!dbCert) {
      return res.status(404).json({
        success: false,
        found: false,
        message: 'Sertifikat dengan ID verifikasi tersebut tidak ditemukan dalam pangkalan data resmi.'
      });
    }

    // Ambil metadata event jika tersedia
    let eventTitle = dbCert.event_title || 'Pengembangan Kompetensi ASN: Senin Berseri';
    let eventDates = 'Tahun 2026';
    let eventJp = 2;

    if (dbCert.event_id) {
      try {
        const ev = await db.getEventById(dbCert.event_id);
        if (ev) {
          eventTitle = ev.title || eventTitle;
          eventDates = ev.schedule || ev.date || eventDates;
          eventJp = ev.jp || eventJp;
        }
      } catch (_) {}
    }

    const isDummy = Boolean(dbCert.is_dummy || String(dbCert.id).startsWith('TEST'));
    const isRevoked = dbCert.status === 'revoked';

    // Respons Publik Ter-sanitasi: TIDAK MENGIRIM NIP ATAU DATA INTERNAL KE KLIEN
    const publicCertificate = {
      certId: dbCert.id,
      number: dbCert.certificate_number,
      recipientName: dbCert.name || 'Aparatur Sipil Negara',
      eventTitle: eventTitle,
      eventDates: eventDates,
      eventJp: eventJp,
      issuedAt: dbCert.issued_at,
      verifier: dbCert.verifier || 'Junaiddin Pagala, S.T., M.T.',
      verifierTitle: dbCert.verifier_title || 'Kepala Balai Penjaminan Mutu Pendidikan Sultra',
      status: isRevoked ? 'revoked' : 'valid',
      isDummy: isDummy,
      keyVersion: dbCert.key_version || 'v1',
      cryptoHash: dbCert.crypto_hash,
      cryptoSignature: dbCert.crypto_signature
    };

    if (isRevoked) {
      publicCertificate.revokedAt = dbCert.revoked_at || dbCert.updated_at || dbCert.issued_at;
      publicCertificate.revocationReason = dbCert.revocation_reason || 'Pencabutan dokumen resmi: Terdapat pembaharuan data kompetensi atau penerbitan sertifikat versi revisi.';
      publicCertificate.previewUrl = null;
      publicCertificate.pdfUrl = null;
    } else {
      publicCertificate.previewUrl = dbCert.pdf_url || `/api/certificates/${dbCert.id}/preview.pdf`;
      publicCertificate.pdfUrl = dbCert.pdf_url || `/api/certificates/${dbCert.id}/preview.pdf`;
    }

    res.json({
      success: true,
      found: true,
      certificate: publicCertificate
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Gagal memverifikasi sertifikat: ' + err.message });
  }
});

// Endpoint Pratinjau PDF Sertifikat Publik / Verifikasi
app.get('/api/certificates/:id/preview.pdf', async (req, res) => {
  try {
    const certId = decodeURIComponent(req.params.id || '').trim().toUpperCase();
    let cert = await db.getCertificateByIdOrNumber(certId);
    if (!cert && typeof db.getCertificateByToken === 'function') {
      cert = await db.getCertificateByToken(certId);
    }

    if (!cert || cert.status === 'revoked') {
      return res.status(404).send('Berkas sertifikat tidak ditemukan atau telah dicabut.');
    }

    if (cert.pdf_url && (cert.pdf_url.startsWith('http://') || cert.pdf_url.startsWith('https://'))) {
      return res.redirect(cert.pdf_url);
    }

    let previewEventTitle = cert.event_title || 'Pengembangan Kompetensi ASN Senin Berseri';
    let previewEventObj = null;
    if (cert.event_id) {
      try {
        previewEventObj = await db.getEventById(cert.event_id);
        if (previewEventObj?.title) previewEventTitle = previewEventObj.title;
      } catch (_) {}
    }

    const pdfBytes = await generateCertificatePdf({
      eventId: cert.event_id,
      templateId: cert.template_id || null,
      certId: cert.id,
      baseUrl: getProductionBaseUrl(),
      certNumber: cert.certificate_number || cert.number,
      employeeName: cert.name,
      employeeNip: cert.nip || '',
      eventTitle: previewEventTitle,
      eventJp: Number(previewEventObj?.jp) || 0,
      issuedAt: cert.issued_at,
      data: {
        nomor: cert.certificate_number || cert.number,
        nama: cert.name,
        peran: 'Peserta',
        judul: previewEventTitle,
        tema: previewEventObj?.tema || '',
        tanggal_mulai: previewEventObj?.jamMulai || null,
        tanggal_selesai: previewEventObj?.jamSelesai || null,
        tanggal: previewEventObj?.schedule || null,
        jp: Number(previewEventObj?.jp) || 0,
        jabatan_ttd: 'Kepala,',
        certId: cert.id
      }
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', buildContentDispositionHeader('inline', previewEventTitle, cert.name));
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.send(Buffer.from(pdfBytes));
  } catch (err) {
    res.status(500).send('Gagal memuat pratinjau sertifikat: ' + err.message);
  }
});

// Halaman Uji Coba Sertifikat Dummy Admin
app.get('/admin/uji-sertifikat', (req, res) => {
  const isProduction = process.env.NODE_ENV === 'production' || process.env.APP_ENV === 'production' || Boolean(process.env.VERCEL);
  const admin = getAdminFromToken(req.headers.authorization, req.headers.cookie);
  const isSuperadmin = admin && (admin.role === 'superadmin' || admin.peran === 'superadmin');

  if (isProduction && !isSuperadmin) {
    return res.status(403).send('Akses Ditolak: Halaman uji coba sertifikat hanya dapat diakses di lingkungan pengujian atau oleh Superadmin.');
  }

  res.sendFile(path.join(PUBLIC_DIR, 'admin-uji-sertifikat.html'));
});

// API Daftar Sertifikat Dummy untuk Halaman Uji Coba
app.get('/api/admin/dummy-certificates', async (req, res) => {
  const isProduction = process.env.NODE_ENV === 'production' || process.env.APP_ENV === 'production' || Boolean(process.env.VERCEL);
  const admin = getAdminFromToken(req.headers.authorization, req.headers.cookie);
  const isSuperadmin = admin && (admin.role === 'superadmin' || admin.peran === 'superadmin');

  if (isProduction && !isSuperadmin) {
    return res.status(403).json({ success: false, message: 'Akses ditolak.' });
  }

  const all = await db.getAllCertificates(true);
  const dummyList = all.filter(c => c.is_dummy || String(c.id).startsWith('TEST'));
  res.json({ success: true, certificates: dummyList, baseUrl: getProductionBaseUrl() });
});

// Verifikasi Publik Keabsahan Sertifikat (Redirect ke Halaman Publik Dicoding-Style)
app.get('/api/verify-cert/:certNumber', (req, res) => {
  res.redirect('/sertifikat/' + encodeURIComponent(req.params.certNumber));
});

// Reset Testing Data API (Khusus Super Administrator)
app.post('/api/reset-data', async (req, res) => {
  const admin = getAdminFromToken(req.headers.authorization, req.headers.cookie);
  const isSuper = admin && ((admin.peran || admin.role) === 'superadmin' || admin.username === 'superadmin');
  if (!isSuper) {
    return res.status(403).json({
      success: false,
      message: 'Akses ditolak: Operasi reset data pengujian hanya diizinkan untuk Super Administrator.'
    });
  }

  const { confirmation } = req.body || {};
  if (confirmation && confirmation.trim().toUpperCase() !== 'RESET') {
    return res.status(400).json({
      success: false,
      message: 'Konfirmasi tidak valid. Harap ketik RESET untuk mengonfirmasi reset data.'
    });
  }

  await db.resetTestingData();

  // Tulis rekam jejak ke audit_log & aktivitas_log
  try {
    const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
    if (typeof db.recordActivityLog === 'function') {
      await db.recordActivityLog({
        aktor_id: admin.username || 'superadmin',
        aktor_nama: admin.name || 'Superadmin',
        aksi: 'reset_data_testing',
        target: 'all',
        keterangan: 'Membersihkan seluruh data kehadiran, sertifikat, LPTI, dan status uji coba.',
        ip: clientIp
      });
    }
    const multiEventService = req.app.get('multiEventService');
    if (multiEventService && multiEventService.db) {
      multiEventService.db.prepare(`
        INSERT INTO audit_log (user_id, aksi, entitas, entitas_id, sebelum_json, sesudah_json, created_at)
        VALUES (?, 'RESET_DATA', 'system', 'all', NULL, ?, datetime('now'))
      `).run(
        String(admin.id || admin.username || 'superadmin'),
        JSON.stringify({ reset_by: admin.username, timestamp: new Date().toISOString() })
      );
    }
  } catch (auditErr) {
    console.error('Gagal mencatat audit log reset data:', auditErr);
  }

  res.json({ success: true, message: 'Seluruh data pengujian berhasil dibersihkan! 104 data pegawai asli tetap tersimpan rapi.' });
});

// ========================================================
// SUPERADMIN & CRUD MANAGEMENT APIs (SB ADMIN 2)
// ========================================================
function requireSuperAdminMiddleware(req, res, next) {
  const admin = getAdminFromToken(req.headers.authorization, req.headers.cookie);
  const isSuper = admin && ((admin.peran || admin.role) === 'superadmin' || admin.username === 'superadmin');
  if (!isSuper) {
    return res.status(403).json({
      success: false,
      message: 'Akses ditolak: Operasi ini hanya diizinkan untuk Super Administrator.'
    });
  }
  req.admin = admin;
  next();
}

function requireAdminMiddleware(req, res, next) {
  const admin = getAdminFromToken(req.headers.authorization, req.headers.cookie);
  if (!admin) {
    return res.status(401).json({
      success: false,
      message: 'Sesi admin kedaluwarsa. Silakan login kembali.'
    });
  }
  req.admin = admin;
  next();
}

function requirePdfTemplateUpload(req, res, next) {
  dataDrivenTemplateUpload.single('templateFile')(req, res, (err) => {
    if (!err) return next();
    const message = err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
      ? 'Ukuran file template maksimal 5 MB.'
      : err.message;
    return res.status(400).json({ success: false, message });
  });
}

function parseTemplateLayoutConfig(input) {
  let config = input;
  if (typeof config === 'string') {
    if (config.length > 100000) throw new Error('layout_config maksimal 100 KB.');
    try {
      config = JSON.parse(config);
    } catch (error) {
      throw new Error(`layout_config bukan JSON yang valid: ${error.message}`);
    }
  }
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error('layout_config harus berupa objek JSON.');
  }
  if (config.elements !== undefined && (!config.elements || typeof config.elements !== 'object' || Array.isArray(config.elements))) {
    throw new Error('layout_config.elements harus berupa objek.');
  }
  for (const [field, element] of Object.entries(config.elements || {})) {
    if (!element || typeof element !== 'object' || Array.isArray(element)) {
      throw new Error(`Elemen ${field} harus berupa objek.`);
    }
    for (const key of ['xPct', 'yPct', 'maxWidthPct']) {
      if (element[key] !== undefined && (!Number.isFinite(Number(element[key])) || Number(element[key]) < 0 || Number(element[key]) > 100)) {
        throw new Error(`${field}.${key} harus berada pada rentang 0–100.`);
      }
    }
    for (const key of ['sizePt', 'minSize', 'lineHeight', 'captionSizePt']) {
      if (element[key] !== undefined && (!Number.isFinite(Number(element[key])) || Number(element[key]) <= 0 || Number(element[key]) > 500)) {
        throw new Error(`${field}.${key} harus berupa angka positif maksimal 500.`);
      }
    }
  }
  return config;
}

function validateUploadedTemplatePdf(filePath) {
  const bytes = fs.readFileSync(filePath);
  if (bytes.length < 5 || bytes.subarray(0, 5).toString('ascii') !== '%PDF-') {
    throw new Error('Isi file bukan PDF yang valid.');
  }
  return PDFDocument.load(bytes).then((document) => {
    if (document.getPageCount() !== 1) {
      throw new Error('Base template harus memiliki tepat satu halaman.');
    }
  });
}

function removeUploadedTemplateFile(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return;
  try {
    fs.unlinkSync(filePath);
  } catch (error) {
    console.error('Gagal menghapus file upload template yang tidak tersimpan:', error);
  }
}

function formatTemplateRecord(row) {
  return {
    ...row,
    is_default: Boolean(row.is_default),
    layout_config: typeof row.layout_config === 'string' ? JSON.parse(row.layout_config) : row.layout_config
  };
}

app.get('/api/templates', requireAdminMiddleware, (req, res) => {
  try {
    const rows = db.getDb().prepare('SELECT * FROM certificate_templates ORDER BY is_default DESC, created_at ASC').all();
    return res.json({ success: true, templates: rows.map(formatTemplateRecord) });
  } catch (error) {
    console.error('Gagal memuat template sertifikat:', error);
    return res.status(500).json({ success: false, message: 'Gagal memuat daftar template.' });
  }
});

app.post('/api/templates', requireAdminMiddleware, requirePdfTemplateUpload, async (req, res) => {
  let filePath = req.file?.path;
  try {
    if (!req.file) return res.status(400).json({ success: false, message: 'Pilih file base template PDF.' });
    await validateUploadedTemplatePdf(filePath);
    const nama = String(req.body.nama || '').trim();
    if (!nama) {
      removeUploadedTemplateFile(filePath);
      return res.status(400).json({ success: false, message: 'Nama template wajib diisi.' });
    }
    const rawLayout = req.body.layout_config;
    const layout = (!rawLayout || (typeof rawLayout === 'string' && !rawLayout.trim()))
      ? DEFAULT_LAYOUT_CONFIG
      : parseTemplateLayoutConfig(rawLayout);
    const isDefault = ['true', '1', 'yes'].includes(String(req.body.is_default || '').toLowerCase());
    const id = `tpl-${crypto.randomBytes(12).toString('hex')}`;
    const now = new Date().toISOString();
    const relativePath = path.posix.join('uploads', 'templates', path.basename(filePath));
    const database = db.getDb();
    const insertTemplate = database.transaction(() => {
      if (isDefault) database.prepare('UPDATE certificate_templates SET is_default = 0, updated_at = ?').run(now);
      database.prepare(`
        INSERT INTO certificate_templates (id, nama, file_path, layout_config, is_default, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(id, nama, relativePath, JSON.stringify(layout), isDefault ? 1 : 0, now, now);
    });
    insertTemplate();
    invalidateTemplateCache();
    const row = database.prepare('SELECT * FROM certificate_templates WHERE id = ?').get(id);
    return res.status(201).json({ success: true, template: formatTemplateRecord(row) });
  } catch (error) {
    removeUploadedTemplateFile(filePath);
    if (error.message && /layout_config|Elemen|Base template|PDF|Nama template|file base|xPct|yPct|maxWidthPct|sizePt|minSize|lineHeight|captionSizePt|JSON/i.test(error.message)) {
      return res.status(400).json({ success: false, message: error.message });
    }
    console.error('Gagal menambahkan template sertifikat:', error);
    return res.status(500).json({ success: false, message: 'Gagal menyimpan template sertifikat.' });
  }
});

app.put('/api/templates/:id', requireAdminMiddleware, requirePdfTemplateUpload, async (req, res) => {
  let uploadedPath = req.file?.path;
  try {
    const database = db.getDb();
    const existing = database.prepare('SELECT * FROM certificate_templates WHERE id = ? LIMIT 1').get(req.params.id);
    if (!existing) {
      removeUploadedTemplateFile(uploadedPath);
      return res.status(404).json({ success: false, message: 'Template tidak ditemukan.' });
    }
    if (req.file) await validateUploadedTemplatePdf(uploadedPath);
    const nama = req.body.nama === undefined ? existing.nama : String(req.body.nama).trim();
    if (!nama) {
      removeUploadedTemplateFile(uploadedPath);
      return res.status(400).json({ success: false, message: 'Nama template wajib diisi.' });
    }
    const rawLayout = req.body.layout_config;
    const layout = (rawLayout === undefined || (typeof rawLayout === 'string' && !rawLayout.trim()))
      ? JSON.parse(existing.layout_config)
      : parseTemplateLayoutConfig(rawLayout);
    const isDefault = req.body.is_default === undefined
      ? Boolean(existing.is_default)
      : ['true', '1', 'yes'].includes(String(req.body.is_default).toLowerCase());
    const now = new Date().toISOString();
    const relativePath = req.file
      ? path.posix.join('uploads', 'templates', path.basename(uploadedPath))
      : existing.file_path;
    const updateTemplate = database.transaction(() => {
      if (isDefault) database.prepare('UPDATE certificate_templates SET is_default = 0, updated_at = ?').run(now);
      else if (existing.is_default) {
        const otherDefault = database.prepare(
          'SELECT id FROM certificate_templates WHERE is_default = 1 AND id != ? LIMIT 1'
        ).get(existing.id);
        if (!otherDefault) throw new Error('Harus ada minimal satu template default.');
      }
      database.prepare(`
        UPDATE certificate_templates
        SET nama = ?, file_path = ?, layout_config = ?, is_default = ?, updated_at = ?
        WHERE id = ?
      `).run(nama, relativePath, JSON.stringify(layout), isDefault ? 1 : 0, now, existing.id);
    });
    updateTemplate();
    invalidateTemplateCache();
    const row = database.prepare('SELECT * FROM certificate_templates WHERE id = ?').get(existing.id);
    return res.json({ success: true, template: formatTemplateRecord(row) });
  } catch (error) {
    removeUploadedTemplateFile(uploadedPath);
    if (error.message && /layout_config|Elemen|Base template|PDF|Nama template|default|xPct|yPct|maxWidthPct|sizePt|minSize|lineHeight|captionSizePt|JSON/i.test(error.message)) {
      return res.status(400).json({ success: false, message: error.message });
    }
    console.error('Gagal memperbarui template sertifikat:', error);
    return res.status(500).json({ success: false, message: 'Gagal memperbarui template sertifikat.' });
  }
});

app.get('/api/templates/:id/preview', requireAdminMiddleware, async (req, res) => {
  try {
    const row = db.getDb().prepare('SELECT * FROM certificate_templates WHERE id = ? LIMIT 1').get(req.params.id);
    if (!row) return res.status(404).json({ success: false, message: 'Template tidak ditemukan.' });
    const baseUrl = getProductionBaseUrl();
    const certId = 'PREVIEW2026';
    const previewEventTitle = 'Peningkatan Kompetensi FGD';
    const previewEmployeeName = 'Sri Wahyudi, S.Sos., M.AP., Ph.D., M.Kom., C.P.S.S.';
    const pdfBytes = await generateCertificatePdf({
      templateRecord: row,
      certId,
      verifyUrl: `${baseUrl}/sertifikat/${certId}`,
      baseUrl,
      certNumber: '0001/C6.26/Sertifikat/KP.04.00/2026',
      employeeName: previewEmployeeName,
      eventTitle: previewEventTitle,
      issuedAt: '2026-09-20T09:00:00+08:00',
      data: {
        nomor: '0001/C6.26/Sertifikat/KP.04.00/2026',
        nama: previewEmployeeName,
        judul: previewEventTitle,
        deskripsi: 'Peserta dalam Peningkatan Kompetensi FGD dengan tema "Kearsipan dan Tata Naskah Persuratan Dinas di Lingkup BPMP Sultra Tahun 2026" yang diselenggarakan di BPMP Provinsi Sulawesi Tenggara\npada tanggal 19 s.d. 20 September 2026 selama 8 JP',
        tanggal_terbit: 'Kendari, 20 September 2026',
        jabatan_ttd: 'Kepala,'
      }
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', buildContentDispositionHeader('inline', previewEventTitle, previewEmployeeName));
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.send(Buffer.from(pdfBytes));
  } catch (error) {
    console.error('Gagal membuat preview template:', error);
    return res.status(500).json({ success: false, message: `Gagal membuat preview: ${error.message}` });
  }
});

app.put('/api/events/:id/template', requireAdminMiddleware, async (req, res) => {
  try {
    const templateId = req.body?.template_id ? String(req.body.template_id).trim() : null;
    if (templateId && !db.getDb().prepare('SELECT id FROM certificate_templates WHERE id = ?').get(templateId)) {
      return res.status(400).json({ success: false, message: 'Template yang dipilih tidak ditemukan.' });
    }
    const event = await db.updateEventTemplateId(req.params.id, templateId);
    if (!event) return res.status(404).json({ success: false, message: 'Event tidak ditemukan.' });
    return res.json({ success: true, event });
  } catch (error) {
    console.error('Gagal mengatur template event:', error);
    return res.status(500).json({ success: false, message: 'Gagal mengatur template untuk event.' });
  }
});

// 0. Endpoint Diagnostik Khusus Admin (Mode Penyimpanan, Env Status)
app.get(['/api/admin/diagnostik', '/api/diagnostik'], requireAdminMiddleware, async (req, res) => {
  try {
    const isDbActive = typeof db.isDatabaseAvailable === 'function' ? db.isDatabaseAvailable() : false;
    const nodeEnv = process.env.NODE_ENV || 'development';

    const envStatus = {
      SQLITE_PATH: typeof db.getDbPath === 'function' ? db.getDbPath() : 'data/senin_berseri.db',
      SESSION_SECRET: Boolean(process.env.SESSION_SECRET),
      ADMIN_PASSWORD: Boolean(process.env.ADMIN_PASSWORD),
      SUPERADMIN_PASSWORD: Boolean(process.env.SUPERADMIN_PASSWORD)
    };

    const storageBucketStatus = isDbActive ? 'sqlite_database_blob' : 'local_disk';
    const storageBucketError = null;

    let targetEmployeeStatus = null;
    const nipQuery = req.query.nip || req.query.id;
    if (nipQuery) {
      const emp = await db.getEmployeeByIdOrNip(String(nipQuery).trim());
      if (emp) {
        targetEmployeeStatus = {
          found: true,
          id: emp.id,
          nip: emp.nip,
          name: emp.name,
          attended: Boolean(emp.attended),
          attendedAt: emp.attendedAt || null
        };
      } else {
        targetEmployeeStatus = { found: false, nip: nipQuery };
      }
    }

    return res.json({
      success: true,
      timestamp: new Date().toISOString(),
      environment: {
        nodeEnv,
        driver: 'sqlite',
        storageMode: isDbActive ? 'sqlite' : 'unavailable'
      },
      envStatus,
      storageBucket: {
        bucket: 'lpti',
        status: storageBucketStatus,
        error: storageBucketError
      },
      employeeStatus: targetEmployeeStatus
    });
  } catch (err) {
    console.error('Error in /api/admin/diagnostik:', err);
    return res.status(500).json({ success: false, message: 'Gagal menjalankan diagnostik: ' + err.message });
  }
});

// 1. Ringkasan Statistik untuk SB Admin 2 Dashboard
app.get('/api/superadmin/summary', requireSuperAdminMiddleware, async (req, res) => {
  try {
    const [metrics, admins] = await Promise.all([
      getSystemOverviewMetrics(),
      db.getAllAdmins()
    ]);
    const employees = metrics.employees;
    const events = metrics.events;
    const activeEvent = metrics.activeEvent;

    const totalEmployees = metrics.totalEmployees;
    const totalPresent = employees.filter(e => e.attended).length;
    const totalPendingLpti = employees.filter(e => e.lpti && e.lpti.status === 'pending').length;
    const totalApprovedLpti = employees.filter(e => e.lpti && e.lpti.status === 'approved').length;
    const totalCertificates = employees.filter(e => e.certificate && e.certificate.number).length;

    res.json({
      success: true,
      data: {
        totalEmployees,
        totalPresent,
        totalPendingLpti,
        totalApprovedLpti,
        totalCertificates,
        totalEvents: events.length,
        activeEventsCount: metrics.activeEventsCount,
        activeEvent,
        totalAdmins: admins.length,
        isCloudConnected: metrics.isAvailable,
        sessionPolicy: getSessionPolicy(),
        activeKeyVersion: getActiveKeyVersion()
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Gagal memuat ringkasan superadmin: ' + err.message });
  }
});

// 1b. Daftar Sertifikat Terpusat Lintas Kegiatan (Terbit & Dicabut) khusus Superadmin
app.get('/api/superadmin/certificates', requireSuperAdminMiddleware, async (req, res) => {
  try {
    const { status = 'all', eventId = 'all', q = '', includeDummy = 'false' } = req.query || {};
    const result = await db.getUnifiedCertificates({
      status,
      eventId,
      search: q,
      includeDummy: includeDummy === 'true' || includeDummy === '1'
    });
    const events = await db.getAllEvents();
    res.json({
      success: true,
      certificates: result.certificates,
      counts: result.counts,
      byKeyVersion: result.byKeyVersion,
      events
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Gagal memuat daftar sertifikat terpusat: ' + err.message });
  }
});

app.post('/api/superadmin/certificates/:id/revoke', requireSuperAdminMiddleware, async (req, res) => {
  try {
    const cleanReason = String(req.body?.reason || '').trim();
    if (cleanReason.length < 5) {
      return res.status(400).json({ success: false, message: 'Alasan pencabutan wajib diisi minimal 5 karakter.' });
    }
    const actor = req.admin?.username || 'superadmin';
    const revoked = await db.revokeUnifiedCertificate({
      id: req.params.id,
      reason: cleanReason,
      actor
    });
    if (!revoked) {
      return res.status(404).json({ success: false, message: 'Sertifikat tidak ditemukan dalam pangkalan data.' });
    }

    const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
    if (typeof db.recordActivityLog === 'function') {
      await db.recordActivityLog({
        aktor_id: actor,
        aktor_nama: req.admin?.name || 'Superadmin',
        aksi: 'cabut_sertifikat',
        target: `${revoked.certificateNumber} (${revoked.id})`,
        keterangan: `Mencabut sertifikat a.n. ${revoked.name}. Alasan: ${cleanReason}`,
        ip: clientIp
      });
    }
    if (multiEventService && typeof multiEventService.recordAuditLog === 'function') {
      await multiEventService.recordAuditLog({
        userId: actor,
        aksi: 'CABUT_SERTIFIKAT',
        entitas: 'certificates',
        entitasId: revoked.id,
        sebelum: { nomor: revoked.certificateNumber, status: 'valid' },
        sesudah: { nomor: revoked.certificateNumber, status: 'revoked', alasan_cabut: cleanReason, dicabut_at: revoked.revokedAt },
        ipAddress: clientIp
      });
    }

    res.json({
      success: true,
      message: `Sertifikat ${revoked.certificateNumber} berhasil dicabut.`,
      certificate: revoked
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Gagal mencabut sertifikat: ' + err.message });
  }
});

// 1c. Keamanan Kriptografi ECDSA P-256 (Status Kunci, Key Versioning & Rotasi, Cadangan Terproteksi)
app.get('/api/superadmin/crypto/status', requireSuperAdminMiddleware, async (req, res) => {
  try {
    const keystore = getKeystoreStatus();
    const certSummary = typeof db.getUnifiedCertificates === 'function'
      ? await db.getUnifiedCertificates({ includeDummy: false })
      : { byKeyVersion: {}, counts: { total: 0, valid: 0, revoked: 0 } };
    res.json({
      success: true,
      keystore,
      certCountsByVersion: certSummary.byKeyVersion || {},
      certificateCounts: certSummary.counts || { total: 0, valid: 0, revoked: 0 }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Gagal memuat status kunci ECDSA: ' + err.message });
  }
});

app.post('/api/superadmin/crypto/rotate-key', requireSuperAdminMiddleware, async (req, res) => {
  try {
    const rotation = rotateEcdsaKey();
    const keystore = getKeystoreStatus();
    const actor = req.admin?.username || 'superadmin';
    const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';

    if (typeof db.recordActivityLog === 'function') {
      await db.recordActivityLog({
        aktor_id: actor,
        aktor_nama: req.admin?.name || 'Superadmin',
        aksi: 'rotasi_kunci_ecdsa',
        target: `${rotation.previousVersion} -> ${rotation.newVersion}`,
        keterangan: `Rotasi pasangan kunci ECDSA P-256 ke versi ${rotation.newVersion}. Kunci ${rotation.previousVersion} diarsipkan untuk verifikasi QR historis.`,
        ip: clientIp
      });
    }
    if (multiEventService && typeof multiEventService.recordAuditLog === 'function') {
      await multiEventService.recordAuditLog({
        userId: actor,
        aksi: 'ROTASI_KUNCI_ECDSA',
        entitas: 'keystore',
        entitasId: rotation.newVersion,
        sebelum: { activeVersion: rotation.previousVersion },
        sesudah: { activeVersion: rotation.newVersion, fingerprintSha256: rotation.fingerprintSha256 },
        ipAddress: clientIp
      });
    }

    res.json({
      success: true,
      message: `Rotasi kunci berhasil! Kunci aktif sekarang ${rotation.newVersion}; sertifikat lama (${rotation.previousVersion}) tetap terverifikasi.`,
      rotation,
      keystore
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Gagal merotasi kunci ECDSA: ' + err.message });
  }
});

app.post('/api/superadmin/crypto/backup', requireSuperAdminMiddleware, async (req, res) => {
  try {
    const passphrase = String(req.body?.passphrase || '');
    if (passphrase.length < 10) {
      return res.status(400).json({ success: false, message: 'Kata sandi pelindung cadangan minimal harus 10 karakter.' });
    }
    const backup = exportProtectedKeyBackup(passphrase);
    const actor = req.admin?.username || 'superadmin';
    const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';

    if (typeof db.recordActivityLog === 'function') {
      await db.recordActivityLog({
        aktor_id: actor,
        aktor_nama: req.admin?.name || 'Superadmin',
        aksi: 'cadangan_kunci_ecdsa',
        target: `active=${backup.metadata.activeVersion} (${backup.metadata.totalVersions} versi)`,
        keterangan: `Mengunduh cadangan terenkripsi AES-256-GCM pasangan kunci ECDSA P-256.`,
        ip: clientIp
      });
    }

    res.json({
      success: true,
      filename: `BPMP_ECDSA_KEYSTORE_BACKUP_${new Date().toISOString().slice(0, 10)}.enc.json`,
      backup
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.post('/api/superadmin/crypto/verify-backup', requireSuperAdminMiddleware, async (req, res) => {
  try {
    const { backup, passphrase } = req.body || {};
    const verification = verifyProtectedKeyBackup(backup, passphrase);
    res.json({
      success: true,
      message: `Cadangan terverifikasi utuh! Berisi ${verification.totalVersions} versi kunci (aktif: ${verification.activeVersion}).`,
      verification
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// 2. CRUD Pegawai (Kelola Pegawai)
app.post('/api/employees', requireAdminMiddleware, async (req, res) => {
  try {
    const created = await db.createEmployee(req.body);
    res.status(201).json({ success: true, message: `Pegawai ${created.name} berhasil ditambahkan!`, employee: created });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.put('/api/employees/:id', requireAdminMiddleware, async (req, res) => {
  try {
    const updated = await db.updateEmployee(req.params.id, req.body);
    res.json({ success: true, message: `Data pegawai ${updated.name} berhasil diperbarui!`, employee: updated });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.delete('/api/employees/:id', requireSuperAdminMiddleware, async (req, res) => {
  try {
    const success = await db.deleteEmployee(req.params.id);
    if (!success) return res.status(404).json({ success: false, message: 'Pegawai tidak ditemukan.' });
    res.json({ success: true, message: 'Data pegawai berhasil dihapus dari sistem.' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/employees/:id/reset-password', requireSuperAdminMiddleware, async (req, res) => {
  try {
    const tempPassword = generateTempPassword();
    const updated = await db.resetEmployeePassword(req.params.id, tempPassword);
    const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';

    await db.recordActivityLog({
      aktor_id: req.admin.username,
      aktor_nama: req.admin.name,
      aksi: 'reset_password_pegawai',
      target: updated.nip,
      keterangan: `Mereset password akun pegawai: ${updated.name} (${updated.nip}) dengan password sementara acak`,
      ip: clientIp
    });

    if (multiEventService && multiEventService.recordAuditLog) {
      await multiEventService.recordAuditLog({
        userId: req.admin.username,
        aksi: 'RESET_PASSWORD_PEGAWAI',
        entitas: 'pegawai',
        entitasId: updated.id || updated.nip,
        sebelum: null,
        sesudah: { id: updated.id, nip: updated.nip, name: updated.name, wajib_ganti_password: true }
      });
    }

    res.json({
      success: true,
      message: `Password pegawai ${updated.name} berhasil di-reset. Berikan password sementara ini kepada pegawai yang bersangkutan.`,
      tempPassword,
      employee: {
        id: updated.id,
        nip: updated.nip,
        name: updated.name,
        jabatan: updated.jabatan,
        wajib_ganti_password: true
      }
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// 3. CRUD Administrator & Petugas Kepegawaian (Kelola Admin)
app.get('/api/admins', requireSuperAdminMiddleware, async (req, res) => {
  try {
    const statusFilter = req.query.status || 'all';
    const admins = await db.getAllAdmins(statusFilter);
    const activeSuperCount = await db.countActiveSuperadmins();
    res.json({
      success: true,
      admins,
      activeSuperadminCount: activeSuperCount,
      warning: activeSuperCount <= 1 ? 'Peringatan: Hanya ada 1 akun Super Administrator aktif. Sistem memerlukan minimal satu Super Administrator!' : null
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/admins', requireSuperAdminMiddleware, async (req, res) => {
  try {
    const { username, name, peran, role, password } = req.body;
    if (!username || !String(username).trim()) {
      return res.status(400).json({ success: false, message: 'NIP / Username admin wajib diisi!' });
    }
    const cleanUser = String(username).trim();
    const cleanName = String(name || cleanUser).trim();
    const chosenPeran = peran || role || 'kepegawaian';

    const created = await db.createAdmin({
      username: cleanUser,
      name: cleanName,
      peran: chosenPeran,
      role: chosenPeran,
      password: password,
      wajib_ganti_password: true
    });

    const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
    await db.recordActivityLog({
      aktor_id: req.admin.username,
      aktor_nama: req.admin.name,
      aksi: 'tambah_admin',
      target: created.username,
      keterangan: `Membuat akun admin baru (${created.peran}): ${created.name} (${created.username})`,
      ip: clientIp
    });

    res.status(201).json({
      success: true,
      message: `Akun administrator "${created.username}" berhasil dibuat!`,
      admin: created,
      tempPassword: created.initialPassword
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.put('/api/admins/:id', requireSuperAdminMiddleware, async (req, res) => {
  try {
    const updated = await db.updateAdmin(req.params.id, req.body);
    const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
    await db.recordActivityLog({
      aktor_id: req.admin.username,
      aktor_nama: req.admin.name,
      aksi: 'ubah_admin',
      target: updated.username,
      keterangan: `Memperbarui data akun admin: ${updated.name} (${updated.username}), peran: ${updated.peran}`,
      ip: clientIp
    });

    res.json({ success: true, message: `Akun admin "${updated.username}" berhasil diperbarui!`, admin: updated });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.post('/api/admins/:id/toggle-active', requireSuperAdminMiddleware, async (req, res) => {
  try {
    const targetState = req.body.aktif !== undefined ? Boolean(req.body.aktif) : null;
    const updated = await db.toggleAdminActive(req.params.id, targetState);
    const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
    const aksiText = updated.aktif ? 'mengaktifkan' : 'menonaktifkan';

    await db.recordActivityLog({
      aktor_id: req.admin.username,
      aktor_nama: req.admin.name,
      aksi: updated.aktif ? 'aktifkan_admin' : 'nonaktifkan_admin',
      target: updated.username,
      keterangan: `Superadmin ${aksiText} akun admin: ${updated.name} (${updated.username})`,
      ip: clientIp
    });

    res.json({
      success: true,
      message: `Akun admin "${updated.username}" berhasil ${updated.aktif ? 'diaktifkan' : 'dinonaktifkan'}!`,
      admin: updated
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.post('/api/admins/:id/reset-password', requireSuperAdminMiddleware, async (req, res) => {
  try {
    const tempPassword = generateTempPassword();
    const result = await db.resetAdminPassword(req.params.id, tempPassword);
    const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';

    await db.recordActivityLog({
      aktor_id: req.admin.username,
      aktor_nama: req.admin.name,
      aksi: 'reset_password_admin',
      target: result.username,
      keterangan: `Mereset password akun admin: ${result.name} (${result.username}) dengan password sekali pakai`,
      ip: clientIp
    });

    if (multiEventService && multiEventService.recordAuditLog) {
      await multiEventService.recordAuditLog({
        userId: req.admin.username,
        aksi: 'RESET_PASSWORD_ADMIN',
        entitas: 'admins',
        entitasId: result.id || result.username,
        sebelum: null,
        sesudah: { id: result.id, username: result.username, name: result.name, wajib_ganti_password: true }
      });
    }

    res.json({
      success: true,
      message: `Password akun "${result.username}" berhasil direset! Catat password sementara ini karena hanya ditampilkan sekali.`,
      tempPassword,
      admin: {
        id: result.id,
        username: result.username,
        name: result.name,
        role: result.role,
        peran: result.peran,
        wajib_ganti_password: true
      }
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.post('/api/auth/admin-change-password', async (req, res) => {
  const admin = getAdminFromToken(req.headers.authorization, req.headers.cookie);
  if (!admin) {
    return res.status(401).json({ success: false, message: 'Autentikasi admin diperlukan.' });
  }

  const { oldPassword, newPassword } = req.body || {};
  const cleanNew = String(newPassword || '').trim();
  const cleanOld = String(oldPassword || '').trim();

  // Validasi: minimal 8 karakter, tolak password yang sama dengan username atau konteks NIP / tanggal lahir
  const validation = validatePassword(cleanNew, { username: admin.username, nip: admin.username });
  if (!validation.valid) {
    return res.status(400).json({ success: false, message: validation.message });
  }

  if (cleanOld) {
    const verified = await db.verifyAdminCredentials(admin.username, cleanOld);
    if (!verified || verified.error) {
      return res.status(400).json({ success: false, message: 'Password lama tidak cocok!' });
    }
  }

  try {
    const hashed = await hashPassword(cleanNew);
    const updated = await db.updateAdmin(admin.username, {
      password_hash: hashed,
      wajib_ganti_password: false
    });

    const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
    await db.recordActivityLog({
      aktor_id: admin.username,
      aktor_nama: admin.name,
      aksi: 'ganti_password_mandiri',
      target: admin.username,
      keterangan: `Admin ${admin.name} (${admin.username}) berhasil memperbarui password mandiri.`,
      ip: clientIp
    });

    if (multiEventService && multiEventService.recordAuditLog) {
      await multiEventService.recordAuditLog({
        userId: admin.username,
        aksi: 'GANTI_PASSWORD_ADMIN',
        entitas: 'admins',
        entitasId: admin.username,
        sebelum: null,
        sesudah: { username: admin.username, wajib_ganti_password: false }
      });
    }

    const newToken = createAdminToken({ ...updated, wajib_ganti_password: false });
    res.setHeader('Set-Cookie', `admin_token=${newToken}; Path=/; Max-Age=${30 * 24 * 60 * 60}; SameSite=Lax`);

    res.json({
      success: true,
      message: 'Password berhasil diperbarui! Silakan simpan password baru Anda.',
      token: newToken
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.delete('/api/admins/:id', requireSuperAdminMiddleware, async (req, res) => {
  try {
    await db.deleteAdmin(req.params.id);
    res.json({ success: true, message: 'Akun admin berhasil dihapus.' });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// 4. Hapus Event Pelatihan (Cascade: presensi, sertifikat, token QR, & status pegawai terkait)
app.delete('/api/events/:id', requireSuperAdminMiddleware, async (req, res) => {
  try {
    const targetEv = await db.getEventById(req.params.id);
    const deleted = await db.deleteEventById(req.params.id);
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Agenda kegiatan tidak ditemukan.' });
    }
    const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
    if (typeof db.recordActivityLog === 'function') {
      await db.recordActivityLog({
        aktor_id: req.admin?.username || 'superadmin',
        aktor_nama: req.admin?.name || 'Superadmin',
        aksi: 'hapus_kegiatan',
        target: String(req.params.id),
        keterangan: `Menghapus kegiatan "${targetEv?.title || req.params.id}" beserta riwayat kehadiran & sertifikat terkait.`,
        ip: clientIp
      });
    }
    res.json({ success: true, message: 'Event beserta data kehadiran & sertifikat terkait berhasil dihapus.' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 4B. Daftar & Hapus Massal Kegiatan yang Sudah Memiliki Kehadiran atau Sertifikat (Khusus Superadmin)
app.get('/api/superadmin/events/with-data', requireSuperAdminMiddleware, async (req, res) => {
  try {
    const events = await db.getEventsWithUsageCounts();
    const withData = events.filter(e => e.hasData);
    res.json({
      success: true,
      events,
      withDataCount: withData.length,
      withData
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/superadmin/events/cleanup-with-data', requireSuperAdminMiddleware, async (req, res) => {
  try {
    const result = await db.deleteEventsWithAttendanceOrCertificates();
    const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
    if (typeof db.recordActivityLog === 'function') {
      await db.recordActivityLog({
        aktor_id: req.admin?.username || 'superadmin',
        aktor_nama: req.admin?.name || 'Superadmin',
        aksi: 'hapus_kegiatan_berisi_data',
        target: `${result.deletedCount} kegiatan`,
        keterangan: `Menghapus ${result.deletedCount} kegiatan yang memiliki kehadiran/sertifikat (${result.attendancesDeleted} presensi, ${result.certificatesDeleted} sertifikat, ${result.employeesReset} status pegawai direset).`,
        ip: clientIp
      });
    }
    res.json({
      success: true,
      message: result.deletedCount > 0
        ? `${result.deletedCount} kegiatan beserta data kehadiran & sertifikatnya berhasil dihapus.`
        : 'Tidak ada kegiatan yang memiliki data kehadiran maupun sertifikat.',
      ...result
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 5. Export Backup Data
app.get('/api/superadmin/export-data', requireSuperAdminMiddleware, async (req, res) => {
  try {
    const employees = await db.getAllEmployees();
    const events = await db.getAllEvents();
    const admins = await db.getAllAdmins();
    const backupData = {
      exportedAt: new Date().toISOString(),
      system: 'BPMP Sulawesi Tenggara - Senin Berseri',
      totalEmployees: employees.length,
      totalEvents: events.length,
      employees,
      events,
      admins
    };
    const filename = `BACKUP_SENIN_BERSERI_${new Date().toISOString().slice(0, 10)}.json`;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(JSON.stringify(backupData, null, 2));
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ========================================================
// PAGE ROUTES (Landing Page di "/", Portal Pegawai di "/login")
// ========================================================
app.get('/', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.get('/login', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'pegawai.html'));
});

app.get('/pegawai', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'pegawai.html'));
});

// ==============================================================
// INISIALISASI SERVICE MULTI-EVENT & AUDIT
// ==============================================================
const MultiEventService = require('./services/multiEventService');
const multiEventService = new MultiEventService(db);

// ==============================================================
// MODUL ADMIN: REKAP PRESENSI & VERIFIKASI LPTI (TERPISAH & TABLER)
// ==============================================================
const createRekapPresensiRouter = require('./routes/admin/rekapPresensi');
const createVerifikasiLptiRouter = require('./routes/admin/verifikasiLpti');
app.use(createRekapPresensiRouter(db, { getAdminFromToken, multiEventService, PUBLIC_DIR }));
app.use(createVerifikasiLptiRouter(db, { getAdminFromToken, isAuthorizedLptiVerifier, multiEventService, PUBLIC_DIR }));

// ==============================================================
// MODUL MULTI-EVENT: KEGIATAN, AUDIT LOG, DETAIL PEGAWAI & PESERTA PORTAL
// ==============================================================
const { createKegiatanRouter } = require('./routes/admin/kegiatan');
const { createAuditLogRouter } = require('./routes/admin/auditLog');
const { createPegawaiDetailRouter } = require('./routes/admin/pegawaiDetail');
const { createPesertaRouter } = require('./routes/peserta/pesertaRoutes');

app.use(createKegiatanRouter(multiEventService, { getAdminFromToken, PUBLIC_DIR }));
app.use(createAuditLogRouter(multiEventService, { getAdminFromToken, PUBLIC_DIR }));
app.use(createPegawaiDetailRouter(multiEventService, { getAdminFromToken, PUBLIC_DIR }));
app.use(createPesertaRouter(multiEventService, db, { getEmployeeFromRequest, PUBLIC_DIR, UPLOAD_DIR }));

app.get('/admin/login', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'admin-login.html'));
});

app.get('/superadmin', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'superadmin.html'));
});

app.get('/admin', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'admin.html'));
});

app.get('/proyektor', requireProjectorPageMiddleware, (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'proyektor.html'));
});

app.get('/qr', requireProjectorPageMiddleware, (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'proyektor.html'));
});

// Halaman Publik Verifikasi E-Sertifikat Kriptografis (Dicoding Style)
app.get('/sertifikat', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'sertifikat.html'));
});

app.get('/sertifikat/:id', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'sertifikat.html'));
});

app.get('/verify/:id', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'sertifikat.html'));
});

// 404 Handler
app.use((req, res) => {
  res.status(404).sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

// Export Express app untuk Vercel Serverless Function (@vercel/node)
app.getEventDerivedStatus = getEventDerivedStatus;
module.exports = app;

// Jalankan standalone server jika file dieksekusi langsung
if (require.main === module) {
  db.initDb().then(() => {
    app.listen(PORT, () => {
      console.log(`====================================================`);
      console.log(`🚀 BPMP Sultra - Senin Berseri running on port ${PORT}`);
      console.log(`💾 Storage: SQLite Database Lokal (${db.getDbPath()})`);
      console.log(`🔐 Admin Login: http://localhost:${PORT}/admin/login`);
      console.log(`📊 Dashboard Admin: http://localhost:${PORT}/admin`);
      console.log(`📽️ Layar Proyektor: http://localhost:${PORT}/proyektor`);
      console.log(`👤 Portal Pegawai: http://localhost:${PORT}/pegawai`);
      console.log(`====================================================`);
    });
  }).catch(err => {
    console.error('Fatal: Gagal menginisialisasi database:', err);
  });
}
