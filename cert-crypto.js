const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// Root Kepegawaian ECDSA Keypair Storage (Persisted in server directory or ephemeral fallback)
const KEY_DIR = process.env.BPMP_KEYS_DIR ? path.resolve(process.env.BPMP_KEYS_DIR) : path.join(__dirname, '.keys');
const PRIVATE_KEY_PATH = path.join(KEY_DIR, 'bpmp_ecdsa_private.pem');
const PUBLIC_KEY_PATH = path.join(KEY_DIR, 'bpmp_ecdsa_public.pem');
const KEYSTORE_PATH = path.join(KEY_DIR, 'keystore.json');

let bpmpPrivateKey = null;
let bpmpPublicKey = null;
let keystoreState = null;

function computePublicKeyFingerprint(publicKeyPem) {
  if (!publicKeyPem) return '';
  try {
    const der = crypto.createPublicKey(publicKeyPem).export({ type: 'spki', format: 'der' });
    const hex = crypto.createHash('sha256').update(der).digest('hex').toUpperCase();
    return hex.match(/.{1,4}/g).join(':');
  } catch (_) {
    const hex = crypto.createHash('sha256').update(String(publicKeyPem)).digest('hex').toUpperCase();
    return hex.match(/.{1,4}/g).join(':');
  }
}

function generateEcKeyPair() {
  return crypto.generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
  });
}

function writeFileSafe(filePath, content) {
  try {
    if (!fs.existsSync(KEY_DIR)) {
      fs.mkdirSync(KEY_DIR, { recursive: true });
    }
    fs.writeFileSync(filePath, content, 'utf8');
    return true;
  } catch (_) {
    return false;
  }
}

function saveKeystoreManifest() {
  if (!keystoreState) return false;
  const diskManifest = {
    activeVersion: keystoreState.activeVersion,
    updatedAt: keystoreState.updatedAt || new Date().toISOString(),
    keys: {}
  };
  for (const [ver, entry] of Object.entries(keystoreState.keys || {})) {
    diskManifest.keys[ver] = {
      version: entry.version,
      algorithm: entry.algorithm || 'ECDSA prime256v1 (NIST P-256)',
      fingerprintSha256: entry.fingerprintSha256,
      publicKeyPem: entry.publicKeyPem,
      privateKeyFile: entry.privateKeyFile,
      publicKeyFile: entry.publicKeyFile,
      createdAt: entry.createdAt,
      rotatedAt: entry.rotatedAt || null,
      status: entry.status
    };
  }
  return writeFileSafe(KEYSTORE_PATH, JSON.stringify(diskManifest, null, 2));
}

function syncActiveMemoryKeys() {
  if (!keystoreState || !keystoreState.activeVersion) return;
  const activeEntry = keystoreState.keys[keystoreState.activeVersion];
  if (activeEntry) {
    bpmpPrivateKey = activeEntry.privateKeyPem || bpmpPrivateKey;
    bpmpPublicKey = activeEntry.publicKeyPem || bpmpPublicKey;
  }
}

function initEcdsaKeys() {
  if (keystoreState && bpmpPrivateKey && bpmpPublicKey) return;

  try {
    if (!fs.existsSync(KEY_DIR)) {
      fs.mkdirSync(KEY_DIR, { recursive: true });
    }

    // 1. Jika keystore.json sudah ada, muat versi kunci lengkap
    if (fs.existsSync(KEYSTORE_PATH)) {
      const raw = JSON.parse(fs.readFileSync(KEYSTORE_PATH, 'utf8'));
      const keys = {};
      for (const [ver, meta] of Object.entries(raw.keys || {})) {
        const privFile = meta.privateKeyFile ? path.join(KEY_DIR, meta.privateKeyFile) : PRIVATE_KEY_PATH;
        const pubFile = meta.publicKeyFile ? path.join(KEY_DIR, meta.publicKeyFile) : PUBLIC_KEY_PATH;
        let privPem = null;
        let pubPem = meta.publicKeyPem || null;
        try {
          if (fs.existsSync(privFile)) privPem = fs.readFileSync(privFile, 'utf8');
        } catch (_) {}
        try {
          if (!pubPem && fs.existsSync(pubFile)) pubPem = fs.readFileSync(pubFile, 'utf8');
        } catch (_) {}

        keys[ver] = {
          version: ver,
          algorithm: meta.algorithm || 'ECDSA prime256v1 (NIST P-256)',
          fingerprintSha256: meta.fingerprintSha256 || computePublicKeyFingerprint(pubPem),
          publicKeyPem: pubPem,
          privateKeyPem: privPem,
          privateKeyFile: meta.privateKeyFile || null,
          publicKeyFile: meta.publicKeyFile || null,
          createdAt: meta.createdAt || new Date().toISOString(),
          rotatedAt: meta.rotatedAt || null,
          status: meta.status || (ver === raw.activeVersion ? 'active' : 'archived')
        };
      }

      if (raw.activeVersion && keys[raw.activeVersion] && keys[raw.activeVersion].privateKeyPem && keys[raw.activeVersion].publicKeyPem) {
        keystoreState = {
          activeVersion: raw.activeVersion,
          updatedAt: raw.updatedAt || new Date().toISOString(),
          keys
        };
        syncActiveMemoryKeys();
        return;
      }
    }

    // 2. Migrasi / baca pasangan PEM warisan sebagai versi v1
    let v1Priv = null;
    let v1Pub = null;
    if (fs.existsSync(PRIVATE_KEY_PATH) && fs.existsSync(PUBLIC_KEY_PATH)) {
      v1Priv = fs.readFileSync(PRIVATE_KEY_PATH, 'utf8');
      v1Pub = fs.readFileSync(PUBLIC_KEY_PATH, 'utf8');
    } else {
      const pair = generateEcKeyPair();
      v1Priv = pair.privateKey;
      v1Pub = pair.publicKey;
      writeFileSafe(PRIVATE_KEY_PATH, v1Priv);
      writeFileSafe(PUBLIC_KEY_PATH, v1Pub);
    }

    const nowIso = new Date().toISOString();
    writeFileSafe(path.join(KEY_DIR, 'bpmp_ecdsa_v1_private.pem'), v1Priv);
    writeFileSafe(path.join(KEY_DIR, 'bpmp_ecdsa_v1_public.pem'), v1Pub);

    keystoreState = {
      activeVersion: 'v1',
      updatedAt: nowIso,
      keys: {
        v1: {
          version: 'v1',
          algorithm: 'ECDSA prime256v1 (NIST P-256)',
          fingerprintSha256: computePublicKeyFingerprint(v1Pub),
          publicKeyPem: v1Pub,
          privateKeyPem: v1Priv,
          privateKeyFile: 'bpmp_ecdsa_v1_private.pem',
          publicKeyFile: 'bpmp_ecdsa_v1_public.pem',
          createdAt: nowIso,
          rotatedAt: null,
          status: 'active'
        }
      }
    };
    saveKeystoreManifest();
    syncActiveMemoryKeys();
  } catch (err) {
    // Ephemeral fallback (read-only filesystem)
    const pair = generateEcKeyPair();
    const nowIso = new Date().toISOString();
    keystoreState = {
      activeVersion: 'v1',
      updatedAt: nowIso,
      keys: {
        v1: {
          version: 'v1',
          algorithm: 'ECDSA prime256v1 (NIST P-256)',
          fingerprintSha256: computePublicKeyFingerprint(pair.publicKey),
          publicKeyPem: pair.publicKey,
          privateKeyPem: pair.privateKey,
          privateKeyFile: null,
          publicKeyFile: null,
          createdAt: nowIso,
          rotatedAt: null,
          status: 'active'
        }
      }
    };
    bpmpPrivateKey = pair.privateKey;
    bpmpPublicKey = pair.publicKey;
  }
}

// Alfabet 32 karakter bersih tanpa karakter ambigu (tanpa 0, O, 1, I)
const CLEAN_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

// Generate clean 12-char alphanumeric ID (Dicoding style e.g. 6RPNYVJL4Z2M)
function generateCertId(certNumber, nip) {
  const seed = `${String(certNumber).trim().toUpperCase()}|${String(nip).trim()}|BPMP-SULTRA-SALT-2026`;
  const hash = crypto.createHash('sha256').update(seed).digest('hex').toUpperCase();
  let certId = '';
  for (let i = 0; i < 12; i++) {
    const byte = parseInt(hash.substr(i * 2, 2), 16);
    certId += CLEAN_ALPHABET[byte % CLEAN_ALPHABET.length];
  }
  return certId;
}

/**
 * Generate 12-char cryptographically random unique certificate ID
 * Optional prefix (e.g. 'TEST' for dummy certificates)
 */
function generateRandomCertId(prefix = '') {
  const targetLen = 12;
  const cleanPrefix = String(prefix || '').toUpperCase().replace(/[^23456789ABCDEFGHJKLMNPQRSTUVWXYZ]/g, '');
  const neededRandom = Math.max(0, targetLen - cleanPrefix.length);
  const randomBytes = crypto.randomBytes(neededRandom);
  let id = cleanPrefix;
  for (let i = 0; i < neededRandom; i++) {
    id += CLEAN_ALPHABET[randomBytes[i] % CLEAN_ALPHABET.length];
  }
  return id;
}

/**
 * Validasi format ID sertifikat (12 karakter aman atau format uji coba resmi SUPA-)
 */
function isValidCertIdFormat(id) {
  if (!id || typeof id !== 'string') return false;
  const clean = id.trim().toUpperCase();
  if (/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{12}$/.test(clean)) return true;
  if (/^SUPA-[A-Z0-9-]+$/.test(clean)) return true;
  if (/^[A-F0-9]{32}$/.test(clean)) return true;
  return false;
}

/**
 * URL basis resmi untuk QR (selalu menggunakan domain produksi bukan preview)
 */
function getProductionBaseUrl() {
  const envUrl = process.env.APP_BASE_URL || process.env.BASE_URL;
  if (envUrl && !envUrl.includes('vercel.app/preview') && !envUrl.includes('-git-')) {
    return envUrl.replace(/\/+$/, '');
  }
  return 'https://bpmp-senin-berseri.vercel.app';
}

/**
 * Sign certificate data using active ECDSA-SHA256 key version
 */
function signCertificate(certData) {
  initEcdsaKeys();

  const certNumber = String(certData.number || certData.certNumber || '').trim();
  const nip = String(certData.employeeNip || certData.nip || '').trim();
  const name = String(certData.employeeName || certData.name || '').trim();
  const eventTitle = String(certData.eventTitle || '').trim();
  const eventJp = String(certData.eventJp || '2').trim();
  const issuedAt = String(certData.issuedAt || new Date().toISOString()).trim();

  const canonicalPayload = [
    `ISSUER: BALAI PENJAMINAN MUTU PENDIDIKAN PROVINSI SULAWESI TENGGARA`,
    `CERT_NO: ${certNumber}`,
    `RECIPIENT_NIP: ${nip}`,
    `RECIPIENT_NAME: ${name}`,
    `EVENT: ${eventTitle}`,
    `JP: ${eventJp}`,
    `ISSUED_AT: ${issuedAt}`
  ].join('\n');

  const sha256Digest = crypto.createHash('sha256').update(canonicalPayload).digest('hex');

  const activeVersion = keystoreState?.activeVersion || 'v1';
  const activeEntry = keystoreState?.keys?.[activeVersion];
  const signingKey = activeEntry?.privateKeyPem || bpmpPrivateKey;
  const publicPem = activeEntry?.publicKeyPem || bpmpPublicKey;

  const signer = crypto.createSign('SHA256');
  signer.update(canonicalPayload);
  const signatureHex = signer.sign(signingKey, 'hex');

  const certId = generateCertId(certNumber, nip);

  return {
    certId,
    canonicalPayload,
    sha256Digest,
    signatureHex,
    algorithm: 'ECDSA (prime256v1 / NIST P-256) with SHA-256',
    curve: 'prime256v1 (secp256r1)',
    keyVersion: activeVersion,
    keyFingerprint: activeEntry?.fingerprintSha256 || computePublicKeyFingerprint(publicPem),
    signerAuthority: 'Balai Penjaminan Mutu Pendidikan (BPMP) Provinsi Sulawesi Tenggara',
    publicKeyPem: publicPem,
    signedAt: issuedAt,
    status: 'VALID & TERVERIFIKASI'
  };
}

/**
 * Verify ECDSA signature of certificate across preferred key version & all archived public keys
 */
function verifyCertificateSignatureWithDetails(canonicalPayload, signatureHex, preferredVersion = null) {
  initEcdsaKeys();
  if (!canonicalPayload || !signatureHex) {
    return { valid: false, matchedVersion: null, fingerprintSha256: null };
  }

  const entries = Object.values(keystoreState?.keys || {});
  const ordered = [];
  if (preferredVersion && keystoreState?.keys?.[preferredVersion]) {
    ordered.push(keystoreState.keys[preferredVersion]);
  }
  const activeVer = keystoreState?.activeVersion;
  if (activeVer && keystoreState?.keys?.[activeVer] && !ordered.includes(keystoreState.keys[activeVer])) {
    ordered.push(keystoreState.keys[activeVer]);
  }
  for (const entry of entries) {
    if (!ordered.includes(entry)) ordered.push(entry);
  }

  for (const entry of ordered) {
    if (!entry.publicKeyPem) continue;
    try {
      const verifier = crypto.createVerify('SHA256');
      verifier.update(canonicalPayload);
      if (verifier.verify(entry.publicKeyPem, signatureHex, 'hex')) {
        return {
          valid: true,
          matchedVersion: entry.version,
          fingerprintSha256: entry.fingerprintSha256
        };
      }
    } catch (_) {}
  }

  return { valid: false, matchedVersion: null, fingerprintSha256: null };
}

function verifyCertificateSignature(canonicalPayload, signatureHex, preferredVersion = null) {
  return verifyCertificateSignatureWithDetails(canonicalPayload, signatureHex, preferredVersion).valid;
}

/**
 * Ringkasan status pasangan kunci ECDSA P-256 (HANYA metadata publik, tanpa private key)
 */
function getKeystoreStatus() {
  initEcdsaKeys();
  const keysList = Object.values(keystoreState?.keys || {}).sort((a, b) => {
    const na = parseInt(String(a.version).replace(/\D/g, ''), 10) || 0;
    const nb = parseInt(String(b.version).replace(/\D/g, ''), 10) || 0;
    return nb - na;
  });

  const activeVer = keystoreState?.activeVersion || 'v1';
  const activeEntry = keystoreState?.keys?.[activeVer] || null;

  return {
    activeVersion: activeVer,
    algorithm: 'ECDSA prime256v1 (NIST P-256 / secp256r1) + SHA-256',
    totalVersions: keysList.length,
    updatedAt: keystoreState?.updatedAt || new Date().toISOString(),
    activeKey: activeEntry ? {
      version: activeEntry.version,
      fingerprintSha256: activeEntry.fingerprintSha256,
      createdAt: activeEntry.createdAt,
      status: 'active',
      publicKeyPem: activeEntry.publicKeyPem,
      hasPrivateKey: Boolean(activeEntry.privateKeyPem)
    } : null,
    versions: keysList.map(k => ({
      version: k.version,
      fingerprintSha256: k.fingerprintSha256,
      createdAt: k.createdAt,
      rotatedAt: k.rotatedAt || null,
      status: k.version === activeVer ? 'active' : 'archived',
      canSign: k.version === activeVer && Boolean(k.privateKeyPem),
      canVerify: Boolean(k.publicKeyPem),
      publicKeyPem: k.publicKeyPem
    }))
  };
}

/**
 * Rotasi kunci ECDSA: arsipkan kunci lama untuk verifikasi QR historis, terbitkan versi baru sebagai kunci penanda tangan aktif
 */
function rotateEcdsaKey() {
  initEcdsaKeys();
  const prevVersion = keystoreState.activeVersion || 'v1';
  const maxNum = Object.keys(keystoreState.keys || {}).reduce((max, ver) => {
    const n = parseInt(String(ver).replace(/\D/g, ''), 10) || 0;
    return n > max ? n : max;
  }, 1);
  const newVersion = `v${maxNum + 1}`;
  const nowIso = new Date().toISOString();

  // Pastikan kunci lama tetap tersimpan sebagai arsip verifikasi
  const prevEntry = keystoreState.keys[prevVersion];
  if (prevEntry) {
    prevEntry.status = 'archived';
    prevEntry.rotatedAt = nowIso;
    if (!prevEntry.publicKeyFile) {
      prevEntry.publicKeyFile = `bpmp_ecdsa_${prevVersion}_public.pem`;
      writeFileSafe(path.join(KEY_DIR, prevEntry.publicKeyFile), prevEntry.publicKeyPem);
    }
    if (!prevEntry.privateKeyFile && prevEntry.privateKeyPem) {
      prevEntry.privateKeyFile = `bpmp_ecdsa_${prevVersion}_private.pem`;
      writeFileSafe(path.join(KEY_DIR, prevEntry.privateKeyFile), prevEntry.privateKeyPem);
    }
  }

  const pair = generateEcKeyPair();
  const newPrivFile = `bpmp_ecdsa_${newVersion}_private.pem`;
  const newPubFile = `bpmp_ecdsa_${newVersion}_public.pem`;
  writeFileSafe(path.join(KEY_DIR, newPrivFile), pair.privateKey);
  writeFileSafe(path.join(KEY_DIR, newPubFile), pair.publicKey);
  // Sinkronkan file default agar komponen pembaca pem langsung melihat kunci aktif terbaru
  writeFileSafe(PRIVATE_KEY_PATH, pair.privateKey);
  writeFileSafe(PUBLIC_KEY_PATH, pair.publicKey);

  const fingerprintSha256 = computePublicKeyFingerprint(pair.publicKey);
  keystoreState.keys[newVersion] = {
    version: newVersion,
    algorithm: 'ECDSA prime256v1 (NIST P-256)',
    fingerprintSha256,
    publicKeyPem: pair.publicKey,
    privateKeyPem: pair.privateKey,
    privateKeyFile: newPrivFile,
    publicKeyFile: newPubFile,
    createdAt: nowIso,
    rotatedAt: null,
    status: 'active'
  };
  keystoreState.activeVersion = newVersion;
  keystoreState.updatedAt = nowIso;
  saveKeystoreManifest();
  syncActiveMemoryKeys();

  return {
    previousVersion: prevVersion,
    newVersion,
    fingerprintSha256,
    createdAt: nowIso,
    totalVersions: Object.keys(keystoreState.keys).length
  };
}

/**
 * Ekspor cadangan pasangan kunci ECDSA terenkripsi (scrypt + AES-256-GCM)
 */
function exportProtectedKeyBackup(passphrase) {
  initEcdsaKeys();
  const cleanPass = String(passphrase || '');
  if (cleanPass.length < 10) {
    throw new Error('Kata sandi pelindung cadangan minimal harus 10 karakter.');
  }

  const exportedAt = new Date().toISOString();
  const payloadObj = {
    app: 'BPMP Senin Berseri',
    exportedAt,
    activeVersion: keystoreState.activeVersion,
    keys: Object.values(keystoreState.keys).map(k => ({
      version: k.version,
      algorithm: k.algorithm,
      fingerprintSha256: k.fingerprintSha256,
      createdAt: k.createdAt,
      rotatedAt: k.rotatedAt || null,
      status: k.version === keystoreState.activeVersion ? 'active' : 'archived',
      publicKeyPem: k.publicKeyPem,
      privateKeyPem: k.privateKeyPem
    }))
  };

  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const aesKey = crypto.scryptSync(cleanPass, salt, 32, { N: 16384, r: 8, p: 1 });
  const cipher = crypto.createCipheriv('aes-256-gcm', aesKey, iv);
  const plaintext = Buffer.from(JSON.stringify(payloadObj), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    format: 'BPMP-ECDSA-BACKUP-V1',
    exportedAt,
    kdf: 'scrypt',
    kdfParams: { N: 16384, r: 8, p: 1, keyLen: 32 },
    cipher: 'aes-256-gcm',
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
    metadata: {
      activeVersion: keystoreState.activeVersion,
      versions: Object.keys(keystoreState.keys),
      totalVersions: Object.keys(keystoreState.keys).length
    }
  };
}

/**
 * Verifikasi integritas & sandi berkas cadangan terproteksi ECDSA
 */
function verifyProtectedKeyBackup(envelope, passphrase) {
  const cleanPass = String(passphrase || '');
  if (!envelope || envelope.format !== 'BPMP-ECDSA-BACKUP-V1') {
    throw new Error('Format berkas cadangan kriptografi tidak dikenali.');
  }
  if (!cleanPass) {
    throw new Error('Kata sandi pelindung cadangan wajib diisi.');
  }

  try {
    const salt = Buffer.from(envelope.salt, 'base64');
    const iv = Buffer.from(envelope.iv, 'base64');
    const authTag = Buffer.from(envelope.authTag, 'base64');
    const ciphertext = Buffer.from(envelope.ciphertext, 'base64');
    const params = envelope.kdfParams || { N: 16384, r: 8, p: 1, keyLen: 32 };
    const aesKey = crypto.scryptSync(cleanPass, salt, params.keyLen || 32, {
      N: params.N || 16384,
      r: params.r || 8,
      p: params.p || 1
    });

    const decipher = crypto.createDecipheriv('aes-256-gcm', aesKey, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(decrypted);

    if (!parsed.activeVersion || !Array.isArray(parsed.keys) || parsed.keys.length === 0) {
      throw new Error('Isi berkas cadangan tidak lengkap.');
    }

    return {
      valid: true,
      exportedAt: parsed.exportedAt,
      activeVersion: parsed.activeVersion,
      totalVersions: parsed.keys.length,
      versions: parsed.keys.map(k => ({
        version: k.version,
        status: k.status,
        fingerprintSha256: k.fingerprintSha256,
        hasPrivateKey: Boolean(k.privateKeyPem),
        hasPublicKey: Boolean(k.publicKeyPem)
      }))
    };
  } catch (err) {
    throw new Error('Kata sandi salah atau berkas cadangan telah berubah/rusak.');
  }
}

module.exports = {
  signCertificate,
  verifyCertificateSignature,
  verifyCertificateSignatureWithDetails,
  generateCertId,
  generateRandomCertId,
  isValidCertIdFormat,
  getProductionBaseUrl,
  getKeystoreStatus,
  rotateEcdsaKey,
  exportProtectedKeyBackup,
  verifyProtectedKeyBackup,
  computePublicKeyFingerprint,
  CLEAN_ALPHABET,
  getPublicKeyPem: () => { initEcdsaKeys(); return bpmpPublicKey; },
  getActiveKeyVersion: () => { initEcdsaKeys(); return keystoreState?.activeVersion || 'v1'; }
};
