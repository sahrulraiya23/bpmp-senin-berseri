const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const app = require('../server.js');
const db = require('../sqlite-adapter.js');

function requestRaw(baseUrl, method, urlPath, body = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlPath, baseUrl);
    const isBufferOrString = Buffer.isBuffer(body) || typeof body === 'string';
    const payload = body === null || body === undefined
      ? null
      : (isBufferOrString ? body : JSON.stringify(body));

    const reqHeaders = { ...headers };
    if (payload !== null && !reqHeaders['Content-Type']) {
      reqHeaders['Content-Type'] = 'application/json';
    }
    if (payload !== null && !reqHeaders['Content-Length']) {
      reqHeaders['Content-Length'] = Buffer.byteLength(payload);
    }

    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname + url.search,
        method,
        headers: reqHeaders
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const rawBuf = Buffer.concat(chunks);
          const raw = rawBuf.toString('utf8');
          let parsed = raw;
          try {
            parsed = JSON.parse(raw);
          } catch (_) {}
          resolve({ status: res.statusCode, headers: res.headers, body: parsed, raw });
        });
      }
    );
    req.on('error', reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

function buildMultipartPdf(fieldName, filename, contentBuffer) {
  const boundary = '----BpmpRoleTestBoundary' + Date.now();
  const headerPart = Buffer.from(
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="${fieldName}"; filename="${filename}"\r\n` +
    `Content-Type: application/pdf\r\n\r\n`,
    'utf8'
  );
  const footerPart = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    body: Buffer.concat([headerPart, contentBuffer, footerPart])
  };
}

test('SUITE: Uji Logika Terpadu Semua Peran (Superadmin, Admin Kepegawaian, & Pegawai ASN)', async (t) => {
  if (typeof db.setDatabasePath === 'function') {
    db.setDatabasePath(':memory:');
  }

  let server;
  let baseUrl;
  let superadminToken = '';
  let kepegawaianToken = '';
  let nonVerifierAdminToken = '';
  let employeeCookie = '';
  let tempEmployeeId = '';
  const createdNip = '199105122025011009';
  const createdStaffUsername = 'staf_nonverif_uji';
  const tempEventId = 'EVT-ROLE-LOGIC-TEST';
  const uploadedDiskFiles = [];

  t.before(async () => {
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    // 1. Login Superadmin bawaan
    const saRes = await requestRaw(baseUrl, 'POST', '/api/auth/admin-login', {
      username: 'superadmin',
      password: process.env.SUPERADMIN_PASSWORD || 'Bpmp2026!'
    });
    assert.equal(saRes.status, 200);
    superadminToken = saRes.body.token;
    assert.equal(saRes.body.admin.role, 'superadmin');

    // 2. Login Admin Kepegawaian bawaan
    const admRes = await requestRaw(baseUrl, 'POST', '/api/auth/admin-login', {
      username: 'admin',
      password: process.env.ADMIN_PASSWORD || 'Bpmp2026!'
    });
    assert.equal(admRes.status, 200);
    kepegawaianToken = admRes.body.token;
    assert.equal(admRes.body.admin.role, 'kepegawaian');
  });

  t.after(async () => {
    for (const f of uploadedDiskFiles) {
      try {
        const full = path.join(__dirname, '..', f.replace(/^\//, ''));
        if (fs.existsSync(full)) fs.unlinkSync(full);
      } catch (_) {}
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  // =========================================================================
  // BAGIAN A: LOGIKA & WEWENANG PENUH SUPERADMIN
  // =========================================================================
  await t.test('A1. Superadmin dapat mengakses ringkasan sistem, daftar admin, audit log, & ekspor backup', async () => {
    const sumRes = await requestRaw(baseUrl, 'GET', '/api/superadmin/summary', null, {
      Authorization: `Bearer ${superadminToken}`
    });
    assert.equal(sumRes.status, 200);
    assert.equal(sumRes.body.success, true);
    assert.ok(typeof sumRes.body.data.totalEmployees === 'number');

    const adminsRes = await requestRaw(baseUrl, 'GET', '/api/admins', null, {
      Authorization: `Bearer ${superadminToken}`
    });
    assert.equal(adminsRes.status, 200);
    assert.ok(adminsRes.body.activeSuperadminCount >= 1);

    const logRes = await requestRaw(baseUrl, 'GET', '/api/admin/audit-log', null, {
      Authorization: `Bearer ${superadminToken}`
    });
    assert.equal(logRes.status, 200);

    const exportRes = await requestRaw(baseUrl, 'GET', '/api/superadmin/export-data', null, {
      Authorization: `Bearer ${superadminToken}`
    });
    assert.equal(exportRes.status, 200);
    assert.ok(exportRes.body.totalEmployees >= 1);
  });

  await t.test('A2. Superadmin mengelola akun staf kepegawaian & mencegah penonaktifan Superadmin terakhir', async () => {
    const createAdmRes = await requestRaw(baseUrl, 'POST', '/api/admins', {
      username: createdStaffUsername,
      name: 'Staf Biasa Non-Verifikator',
      peran: 'kepegawaian'
    }, { Authorization: `Bearer ${superadminToken}` });
    assert.equal(createAdmRes.status, 201);
    const staffPassword = createAdmRes.body.tempPassword;
    assert.ok(staffPassword && staffPassword.length >= 10);

    // Login dengan akun staf baru
    const loginStaffRes = await requestRaw(baseUrl, 'POST', '/api/auth/admin-login', {
      username: createdStaffUsername,
      password: staffPassword
    });
    assert.equal(loginStaffRes.status, 200);
    nonVerifierAdminToken = loginStaffRes.body.token;

    // Tidak boleh menonaktifkan satu-satunya superadmin aktif
    const allAdm = await db.getAllAdmins('all');
    const saRow = allAdm.find(a => a.username === 'superadmin');
    assert.ok(saRow);
    const toggleLastSa = await requestRaw(baseUrl, 'POST', `/api/admins/${saRow.id}/toggle-active`, {}, {
      Authorization: `Bearer ${superadminToken}`
    });
    assert.equal(toggleLastSa.status, 400);
  });

  // =========================================================================
  // BAGIAN B: LOGIKA & BATAS WEWENANG ADMIN KEPEGAWAIAN
  // =========================================================================
  await t.test('B1. Admin Kepegawaian DITOLAK (403) pada endpoint eksklusif Superadmin', async () => {
    const headers = { Authorization: `Bearer ${kepegawaianToken}` };

    const deniedCalls = [
      ['GET', '/api/superadmin/summary'],
      ['GET', '/api/admins'],
      ['POST', '/api/admins', { username: 'ilegal', name: 'Ilegal' }],
      ['GET', '/api/admin/audit-log'],
      ['GET', '/api/superadmin/export-data'],
      ['POST', '/api/employees/BPMP-TEST-01/reset-password', {}],
      ['DELETE', '/api/employees/BPMP-TEST-01'],
      ['DELETE', '/api/events/EVT-2026-001'],
      ['POST', '/api/admin/lpti/BPMP-TEST-01/cancel-approval', { reason: 'Pembatalan tidak berwenang' }]
    ];

    for (const [method, endpoint, body] of deniedCalls) {
      const res = await requestRaw(baseUrl, method, endpoint, body || null, headers);
      assert.equal(res.status, 403, `${method} ${endpoint} harus ditolak 403 untuk role kepegawaian (dapat ${res.status})`);
    }
  });

  await t.test('B2. Admin Kepegawaian dapat membuat pegawai, mengatur jadwal kegiatan, & mengoperasikan Layar QR Aula', async () => {
    // 1. Tambah pegawai baru
    const createEmpRes = await requestRaw(baseUrl, 'POST', '/api/employees', {
      nip: createdNip,
      name: 'Pegawai Uji Peran',
      panggol: 'Penata, III/c',
      jabatan: 'Analis Kebijakan',
      instansi: 'BPMP Provinsi Sulawesi Tenggara'
    }, { Authorization: `Bearer ${kepegawaianToken}` });
    assert.equal(createEmpRes.status, 201);
    tempEmployeeId = createEmpRes.body.employee.id;

    // 2. Superadmin reset password pegawai untuk mendapatkan tempPassword pegawai baru
    const resetPwdRes = await requestRaw(baseUrl, 'POST', `/api/employees/${tempEmployeeId}/reset-password`, {}, {
      Authorization: `Bearer ${superadminToken}`
    });
    assert.equal(resetPwdRes.status, 200);
    const empTempPwd = resetPwdRes.body.tempPassword;
    assert.ok(empTempPwd);

    // Login Pegawai baru + wajib ganti password ke sandi kuat
    const empLogin = await requestRaw(baseUrl, 'POST', '/api/auth/login', {
      nip: createdNip,
      password: empTempPwd
    });
    assert.equal(empLogin.status, 200);
    assert.equal(empLogin.body.employee.wajib_ganti_password, true);

    // Tolak sandi baru jika sama dengan NIP atau terlalu pendek
    const weakPwd = await requestRaw(baseUrl, 'POST', '/api/auth/change-password', {
      nip: createdNip,
      oldPassword: empTempPwd,
      newPassword: createdNip
    });
    assert.equal(weakPwd.status, 400);

    // Ganti sandi ke sandi kuat -> berhasil
    const strongPwd = 'BpmpSultra#2026';
    const okPwd = await requestRaw(baseUrl, 'POST', '/api/auth/change-password', {
      nip: createdNip,
      oldPassword: empTempPwd,
      newPassword: strongPwd
    });
    assert.equal(okPwd.status, 200);

    // Login ulang dengan sandi baru -> simpan cookie sesi ASN
    const empReLogin = await requestRaw(baseUrl, 'POST', '/api/auth/login', {
      nip: createdNip,
      password: strongPwd
    });
    assert.equal(empReLogin.status, 200);
    assert.equal(empReLogin.body.employee.wajib_ganti_password, false);
    const setCookies = empReLogin.headers['set-cookie'] || [];
    const empCookieLine = setCookies.find(c => c.startsWith('employee_session='));
    employeeCookie = empCookieLine ? empCookieLine.split(';')[0] : '';
    assert.ok(employeeCookie);

    // 3. Admin Kepegawaian membuat event masa depan (status belum_dimulai)
    const saveEvRes = await requestRaw(baseUrl, 'PUT', '/api/event', {
      id: tempEventId,
      isNew: true,
      title: 'Rapat Koordinasi Uji Logika Peran',
      jp: 2,
      schedule: 'Senin, 08 Des 2026',
      location: 'Aula BPMP Sultra',
      jamMulai: new Date(Date.now() + 3600 * 1000).toISOString(),
      jamSelesai: new Date(Date.now() + 7200 * 1000).toISOString()
    }, { Authorization: `Bearer ${kepegawaianToken}` });
    assert.equal(saveEvRes.status, 200);

    // Sebelum event mulai: /api/qr/current mengembalikan 423 tanpa token
    const qrLocked = await requestRaw(baseUrl, 'GET', `/api/qr/current?eventId=${tempEventId}`, null, {
      Authorization: `Bearer ${kepegawaianToken}`
    });
    assert.equal(qrLocked.status, 423);
    assert.equal(qrLocked.body.token, undefined);
  });

  // =========================================================================
  // BAGIAN C: LOGIKA & BATAS WEWENANG PEGAWAI ASN (+ END-TO-END LPTI -> SERTIFIKAT)
  // =========================================================================
  await t.test('C1. Pegawai ASN DITOLAK mengakses rute Kepegawaian, Superadmin, & Layar QR Aula', async () => {
    const asnHeaders = { Cookie: employeeCookie };

    const deniedForAsn = [
      ['GET', '/proyektor'],
      ['GET', '/api/qr/current'],
      ['GET', '/api/superadmin/summary'],
      ['GET', '/api/admins'],
      ['POST', `/api/events/${tempEventId}/status-override`, { action: 'mulai_sekarang' }],
      ['POST', '/api/projector/pairing-codes', { label: 'Ilegal' }]
    ];

    for (const [method, endpoint, body] of deniedForAsn) {
      const res = await requestRaw(baseUrl, method, endpoint, body || null, asnHeaders);
      assert.ok([401, 403].includes(res.status), `${method} ${endpoint} harus ditolak untuk ASN (dapat ${res.status})`);
    }
  });

  await t.test('C2. Alur lengkap: Presensi QR oleh Pegawai -> Unggah LPTI -> Kurasi Admin -> Sertifikat Publik & Pembatalan Superadmin', async () => {
    // 1. Pegawai tidak bisa unggah LPTI sebelum presensi
    const preUpload = buildMultipartPdf('lptiFile', 'lpti-awal.pdf', Buffer.from('%PDF-1.4 awal'));
    const blockedUpload = await requestRaw(baseUrl, 'POST', `/api/employees/${tempEmployeeId}/upload-lpti`, preUpload.body, {
      Cookie: employeeCookie,
      'Content-Type': preUpload.contentType
    });
    assert.equal(blockedUpload.status, 400);

    // 2. Pegawai tidak bisa presensi sebelum event berlangsung (423)
    const earlyPresensi = await requestRaw(baseUrl, 'POST', '/api/attendance/verify', {
      employeeId: createdNip,
      token: 'LPTI-AAAAAA',
      eventId: tempEventId
    }, { Cookie: employeeCookie });
    assert.equal(earlyPresensi.status, 423);

    // 3. Kepegawaian membuka presensi manual -> dapatkan token QR aktif
    const startEv = await requestRaw(baseUrl, 'POST', `/api/events/${tempEventId}/status-override`, {
      action: 'mulai_sekarang'
    }, { Authorization: `Bearer ${kepegawaianToken}` });
    assert.equal(startEv.status, 200);

    const qrActive = await requestRaw(baseUrl, 'GET', `/api/qr/current?eventId=${tempEventId}`, null, {
      Authorization: `Bearer ${kepegawaianToken}`
    });
    assert.equal(qrActive.status, 200);
    const shortCode6 = qrActive.body.token.replace(/^LPTI-/, '');

    // 4. Token salah ditolak (400), kode ketik manual 6 karakter valid diterima (200)
    const badPresensi = await requestRaw(baseUrl, 'POST', '/api/attendance/verify', {
      employeeId: createdNip,
      token: 'LPTI-ZZZZZZ',
      eventId: tempEventId
    }, { Cookie: employeeCookie });
    assert.equal(badPresensi.status, 400);

    const okPresensi = await requestRaw(baseUrl, 'POST', '/api/attendance/verify', {
      employeeId: createdNip,
      token: shortCode6,
      eventId: tempEventId
    }, { Cookie: employeeCookie });
    assert.equal(okPresensi.status, 200);

    // Scan ulang idempoten -> alreadyAttended: true
    const dupPresensi = await requestRaw(baseUrl, 'POST', '/api/attendance/verify', {
      employeeId: createdNip,
      token: qrActive.body.token,
      eventId: tempEventId
    }, { Cookie: employeeCookie });
    assert.equal(dupPresensi.status, 200);
    assert.equal(dupPresensi.body.alreadyAttended, true);

    // 5. Pegawai mengunggah berkas PDF LPTI -> status pending
    const pdfPayload = buildMultipartPdf('lptiFile', 'laporan-lpti.pdf', Buffer.from('%PDF-1.4 valid content'));
    const upRes = await requestRaw(baseUrl, 'POST', `/api/employees/${tempEmployeeId}/upload-lpti`, pdfPayload.body, {
      Cookie: employeeCookie,
      'Content-Type': pdfPayload.contentType
    });
    assert.equal(upRes.status, 200);
    assert.equal(upRes.body.employee.lpti.status, 'pending');
    if (upRes.body.filePath && upRes.body.filePath.startsWith('/uploads/lpti/')) {
      uploadedDiskFiles.push(upRes.body.filePath);
    }

    // Portal riwayat peserta mengembalikan profil terisolasi miliknya sendiri
    const portalHist = await requestRaw(baseUrl, 'GET', '/api/peserta/riwayat', null, {
      Cookie: employeeCookie
    });
    assert.equal(portalHist.status, 200);
    assert.equal(portalHist.body.pegawai.nip, createdNip);

    // 6. Staf non-verifikator ditolak 403 saat mencoba approve LPTI
    const deniedVerify = await requestRaw(baseUrl, 'POST', `/api/employees/${tempEmployeeId}/verify-lpti`, {
      action: 'approve',
      versi: 1
    }, { Authorization: `Bearer ${nonVerifierAdminToken}` });
    assert.equal(deniedVerify.status, 403);
    assert.equal(deniedVerify.body.code, 'FORBIDDEN_VERIFIER');

    // 7. Admin Kepegawaian resmi meminta revisi tanpa catatan -> 400, lalu revisi dengan alasan -> 200
    const revEmpty = await requestRaw(baseUrl, 'POST', `/api/employees/${tempEmployeeId}/verify-lpti`, {
      action: 'revise',
      versi: upRes.body.employee.lpti.versi
    }, { Authorization: `Bearer ${kepegawaianToken}` });
    assert.equal(revEmpty.status, 400);

    const revOk = await requestRaw(baseUrl, 'POST', `/api/employees/${tempEmployeeId}/verify-lpti`, {
      action: 'revise',
      revisionNote: 'Tambahkan ringkasan tindak lanjut kegiatan.',
      versi: upRes.body.employee.lpti.versi
    }, { Authorization: `Bearer ${kepegawaianToken}` });
    assert.equal(revOk.status, 200);
    assert.equal(revOk.body.employee.lpti.status, 'revision');

    // 8. Pegawai unggah ulang PDF revisi -> versi naik, lalu Admin Kepegawaian menyetujui (approve)
    const pdfRev2 = buildMultipartPdf('lptiFile', 'laporan-revisi.pdf', Buffer.from('%PDF-1.4 revised lpti'));
    const upRes2 = await requestRaw(baseUrl, 'POST', `/api/employees/${tempEmployeeId}/upload-lpti`, pdfRev2.body, {
      Cookie: employeeCookie,
      'Content-Type': pdfRev2.contentType
    });
    assert.equal(upRes2.status, 200);
    if (upRes2.body.filePath && upRes2.body.filePath.startsWith('/uploads/lpti/')) {
      uploadedDiskFiles.push(upRes2.body.filePath);
    }

    // Optimistic locking: approve memakai versi lama (1) harus ditolak 409 CONFLICT
    const conflictApprove = await requestRaw(baseUrl, 'POST', `/api/employees/${tempEmployeeId}/verify-lpti`, {
      action: 'approve',
      versi: 1
    }, { Authorization: `Bearer ${kepegawaianToken}` });
    assert.equal(conflictApprove.status, 409);

    const okApprove = await requestRaw(baseUrl, 'POST', `/api/employees/${tempEmployeeId}/verify-lpti`, {
      action: 'approve',
      catatan: 'Sudah lengkap dan sesuai.',
      versi: upRes2.body.employee.lpti.versi
    }, { Authorization: `Bearer ${kepegawaianToken}` });
    assert.equal(okApprove.status, 200);
    assert.ok(okApprove.body.employee.certificate && okApprove.body.employee.certificate.number);

    // 9. Ambil metadata e-sertifikat pegawai lalu cek keaslian publik tanpa kebocoran NIP
    const certMetaRes = await requestRaw(baseUrl, 'GET', `/api/employees/${tempEmployeeId}/certificate`, null, {
      Cookie: employeeCookie
    });
    assert.equal(certMetaRes.status, 200);
    const certId = certMetaRes.body.certificate && certMetaRes.body.certificate.certId;
    assert.ok(certId);

    const pubCert = await requestRaw(baseUrl, 'GET', `/api/verify-certificate-data/${certId}`);
    assert.equal(pubCert.status, 200);
    assert.equal(pubCert.body.found, true);
    assert.equal(pubCert.body.certificate.status, 'valid');
    assert.equal(pubCert.body.certificate.nip, undefined, 'Verifikasi sertifikat publik tidak boleh membocorkan NIP');

    // 10. Superadmin dapat membatalkan persetujuan LPTI (cancel-approval), Kepegawaian tidak bisa
    const cancelOk = await requestRaw(baseUrl, 'POST', `/api/admin/lpti/${tempEmployeeId}/cancel-approval`, {
      reason: 'Perlu verifikasi ulang tanda tangan kepala.'
    }, { Authorization: `Bearer ${superadminToken}` });
    assert.equal(cancelOk.status, 200);
    assert.equal(cancelOk.body.employee.lpti.status, 'pending');
  });

  // =========================================================================
  // BAGIAN D: KONSISTENSI DATA LINTAS PERAN
  // =========================================================================
  await t.test('D1. Angka pegawai terdaftar konsisten antara Beranda, Portal, dan Dashboard Superadmin', async () => {
    const [pubRes, admEmpRes, saSumRes] = await Promise.all([
      requestRaw(baseUrl, 'GET', '/api/public/summary'),
      requestRaw(baseUrl, 'GET', '/api/employees'),
      requestRaw(baseUrl, 'GET', '/api/superadmin/summary', null, { Authorization: `Bearer ${superadminToken}` })
    ]);

    assert.equal(pubRes.status, 200);
    assert.equal(admEmpRes.status, 200);
    assert.equal(saSumRes.status, 200);

    const pubCount = pubRes.body.registeredEmployees;
    const empCount = admEmpRes.body.employees.length;
    const saCount = saSumRes.body.data.totalEmployees;

    assert.equal(pubCount, empCount, 'Beranda harus sama dengan /api/employees');
    assert.equal(pubCount, saCount, 'Beranda harus sama dengan /api/superadmin/summary');

    // Bersihkan data pegawai & event uji melalui hak Superadmin
    const delEmp = await requestRaw(baseUrl, 'DELETE', `/api/employees/${tempEmployeeId}`, null, {
      Authorization: `Bearer ${superadminToken}`
    });
    assert.equal(delEmp.status, 200);

    const delEv = await requestRaw(baseUrl, 'DELETE', `/api/events/${tempEventId}`, null, {
      Authorization: `Bearer ${superadminToken}`
    });
    assert.equal(delEv.status, 200);
  });
});
