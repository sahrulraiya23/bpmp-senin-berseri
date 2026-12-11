const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const tempKeyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bpmp-keys-test-'));
process.env.BPMP_KEYS_DIR = tempKeyDir;

const db = require('../sqlite-adapter');
const certCrypto = require('../cert-crypto');

db.setDatabasePath(':memory:');

function requestJson(baseUrl, method, reqPath, body = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(reqPath, baseUrl);
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request(url, {
      method,
      agent: false,
      headers: {
        ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
        ...headers
      }
    }, (res) => {
      let raw = '';
      res.on('data', chunk => { raw += chunk; });
      res.on('end', () => {
        let parsed = raw;
        try { parsed = JSON.parse(raw); } catch (_) {}
        resolve({ status: res.statusCode, headers: res.headers, body: parsed });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

test('SUITE: Superadmin Daftar Sertifikat Terpusat, Kriptografi ECDSA, Sesi Menit & Sidebar', async (t) => {
  let serverInstance;
  const port = 3019;
  const baseUrl = `http://127.0.0.1:${port}`;
  let superToken = '';
  let staffToken = '';

  t.after(async () => {
    if (serverInstance) {
      await new Promise(resolve => serverInstance.close(resolve));
    }
    try { fs.rmSync(tempKeyDir, { recursive: true, force: true }); } catch (_) {}
  });

  await t.test('1. Setup server test & login Superadmin vs Kepegawaian (verifikasi durasi sesi menit)', async () => {
    await db.initDb();
    delete require.cache[require.resolve('../server')];
    const app = require('../server');
    await new Promise(resolve => {
      serverInstance = app.listen(port, resolve);
    });

    const supRes = await requestJson(baseUrl, 'POST', '/api/auth/admin-login', {
      username: 'superadmin',
      password: process.env.SUPERADMIN_PASSWORD || 'Bpmp2026!'
    });
    assert.equal(supRes.status, 200);
    assert.equal(supRes.body.success, true);
    assert.equal(supRes.body.sessionTtlMinutes, 43200);
    assert.equal(supRes.body.warnThresholdMinutes, 10);
    assert.equal(supRes.body.sessionPolicy.employeeMinutes, 10080);
    assert.equal(supRes.body.sessionPolicy.projectorMinutes, 720);
    superToken = supRes.body.token;

    const admRes = await requestJson(baseUrl, 'POST', '/api/auth/admin-login', {
      username: 'admin',
      password: process.env.ADMIN_PASSWORD || 'Bpmp2026!'
    });
    assert.equal(admRes.status, 200);
    staffToken = admRes.body.token;
  });

  await t.test('2. Daftar sertifikat terpusat lintas kegiatan & pencabutan dengan alasan oleh Superadmin', async () => {
    await db.saveEvent({ id: 'EVT-TEST-A', title: 'Pelatihan A', jp: 2, active: true, status: 'active' });
    await db.saveEvent({ id: 'EVT-TEST-B', title: 'Pelatihan B', jp: 2, active: false, status: 'completed' });

    await db.saveCertificate({
      id: 'CERT2VALDA22',
      number: '0010/C6.26/Sertifikat/KP.04.00/2026',
      name: 'Pegawai Uji A',
      nip: '198901012015011001',
      eventId: 'EVT-TEST-A',
      eventTitle: 'Pelatihan A',
      status: 'aktif',
      keyVersion: 'v1'
    });
    await db.saveCertificate({
      id: 'CERT2VALDB33',
      number: '0011/C6.26/Sertifikat/KP.04.00/2026',
      name: 'Pegawai Uji B',
      nip: '199002022016022002',
      eventId: 'EVT-TEST-B',
      eventTitle: 'Pelatihan B',
      status: 'revoked',
      alasan_cabut: 'Perbaikan gelar akademik',
      dicabut_at: '2026-12-01T08:00:00.000Z',
      keyVersion: 'v1'
    });

    // Kepegawaian ditolak
    const staffDenied = await requestJson(baseUrl, 'GET', '/api/superadmin/certificates', null, {
      Authorization: `Bearer ${staffToken}`
    });
    assert.equal(staffDenied.status, 403);

    // Superadmin melihat semua sertifikat lintas kegiatan
    const listRes = await requestJson(baseUrl, 'GET', '/api/superadmin/certificates', null, {
      Authorization: `Bearer ${superToken}`
    });
    assert.equal(listRes.status, 200);
    assert.ok(listRes.body.counts.total >= 2);
    assert.ok(listRes.body.counts.valid >= 1);
    assert.ok(listRes.body.counts.revoked >= 1);

    const revokedRow = listRes.body.certificates.find(c => c.id === 'CERT2VALDB33');
    assert.equal(revokedRow.revocationReason, 'Perbaikan gelar akademik');

    // Alasan pendek ditolak
    const shortReasonRes = await requestJson(baseUrl, 'POST', '/api/superadmin/certificates/CERT2VALDA22/revoke', {
      reason: 'abc'
    }, { Authorization: `Bearer ${superToken}` });
    assert.equal(shortReasonRes.status, 400);

    // Pencabutan resmi oleh Superadmin
    const revokeRes = await requestJson(baseUrl, 'POST', '/api/superadmin/certificates/CERT2VALDA22/revoke', {
      reason: 'Koreksi NIP pada berkas peserta'
    }, { Authorization: `Bearer ${superToken}` });
    assert.equal(revokeRes.status, 200);
    assert.equal(revokeRes.body.certificate.status, 'revoked');
    assert.equal(revokeRes.body.certificate.revocationReason, 'Koreksi NIP pada berkas peserta');

    // Verifikasi publik mencerminkan status dicabut + alasannya
    const pubVerify = await requestJson(baseUrl, 'GET', '/api/verify-certificate-data/CERT2VALDA22');
    assert.equal(pubVerify.status, 200);
    assert.equal(pubVerify.body.certificate.status, 'revoked');
    assert.equal(pubVerify.body.certificate.revocationReason, 'Koreksi NIP pada berkas peserta');
  });

  await t.test('3. ECDSA P-256 Key Versioning, Rotasi Kunci Tanpa Merusak QR Lama & Cadangan AES-256-GCM', async () => {
    // Tandatangani sertifikat dengan v1
    const sigV1 = certCrypto.signCertificate({
      certNumber: '0099/C6.26/Sertifikat/KP.04.00/2026',
      employeeNip: '198901012015011001',
      employeeName: 'Pegawai Uji A',
      eventTitle: 'Pelatihan A',
      eventJp: 2,
      issuedAt: '2026-12-01T00:00:00.000Z'
    });
    assert.equal(sigV1.keyVersion, 'v1');
    assert.equal(certCrypto.verifyCertificateSignature(sigV1.canonicalPayload, sigV1.signatureHex, 'v1'), true);

    // Cek status endpoint tidak membocorkan private key
    const statusBefore = await requestJson(baseUrl, 'GET', '/api/superadmin/crypto/status', null, {
      Authorization: `Bearer ${superToken}`
    });
    assert.equal(statusBefore.status, 200);
    assert.equal(statusBefore.body.keystore.activeVersion, 'v1');
    assert.equal(JSON.stringify(statusBefore.body).includes('PRIVATE KEY'), false);

    // Rotasi ke v2 oleh Superadmin
    const rotRes = await requestJson(baseUrl, 'POST', '/api/superadmin/crypto/rotate-key', {}, {
      Authorization: `Bearer ${superToken}`
    });
    assert.equal(rotRes.status, 200);
    assert.equal(rotRes.body.rotation.previousVersion, 'v1');
    assert.equal(rotRes.body.rotation.newVersion, 'v2');

    // Tandatangani sertifikat baru dengan v2
    const sigV2 = certCrypto.signCertificate({
      certNumber: '0100/C6.26/Sertifikat/KP.04.00/2026',
      employeeNip: '199002022016022002',
      employeeName: 'Pegawai Uji B',
      eventTitle: 'Pelatihan B',
      eventJp: 2,
      issuedAt: '2026-12-09T00:00:00.000Z'
    });
    assert.equal(sigV2.keyVersion, 'v2');

    // Sertifikat LAMA (v1) & sertifikat BARU (v2) KEDUANYA harus tetap valid!
    const v1Check = certCrypto.verifyCertificateSignatureWithDetails(sigV1.canonicalPayload, sigV1.signatureHex);
    const v2Check = certCrypto.verifyCertificateSignatureWithDetails(sigV2.canonicalPayload, sigV2.signatureHex);
    assert.equal(v1Check.valid, true);
    assert.equal(v1Check.matchedVersion, 'v1');
    assert.equal(v2Check.valid, true);
    assert.equal(v2Check.matchedVersion, 'v2');

    // Cadangan terenkripsi AES-256-GCM
    const backupRes = await requestJson(baseUrl, 'POST', '/api/superadmin/crypto/backup', {
      passphrase: 'SandiCadanganKuatBPMP2026!'
    }, { Authorization: `Bearer ${superToken}` });
    assert.equal(backupRes.status, 200);
    assert.equal(backupRes.body.backup.format, 'BPMP-ECDSA-BACKUP-V1');
    assert.equal(JSON.stringify(backupRes.body.backup).includes('PRIVATE KEY'), false);

    // Verifikasi cadangan dengan sandi benar -> sukses
    const verifyOk = await requestJson(baseUrl, 'POST', '/api/superadmin/crypto/verify-backup', {
      backup: backupRes.body.backup,
      passphrase: 'SandiCadanganKuatBPMP2026!'
    }, { Authorization: `Bearer ${superToken}` });
    assert.equal(verifyOk.status, 200);
    assert.equal(verifyOk.body.verification.valid, true);
    assert.equal(verifyOk.body.verification.totalVersions, 2);

    // Verifikasi cadangan dengan sandi salah -> 400
    const verifyWrong = await requestJson(baseUrl, 'POST', '/api/superadmin/crypto/verify-backup', {
      backup: backupRes.body.backup,
      passphrase: 'SandiSalahBanget!'
    }, { Authorization: `Bearer ${superToken}` });
    assert.equal(verifyWrong.status, 400);
  });

  await t.test('4. Sidebar Superadmin hanya menampilkan fitur Superadmin (tanpa menu /admin Kepegawaian)', () => {
    const layoutSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'layout.js'), 'utf8');
    const sandbox = {
      console,
      window: { location: { pathname: '/superadmin' } },
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      document: { cookie: '', querySelectorAll: () => [] }
    };
    sandbox.window.window = sandbox.window;
    vm.runInNewContext(layoutSrc, sandbox);
    const BPMPLayout = sandbox.window.BPMPLayout;

    const superHtml = BPMPLayout.renderSidebar({
      role: 'superadmin',
      activeMenu: 'superadmin-summary',
      user: { name: 'Super Admin', role: 'superadmin' }
    });
    assert.ok(superHtml.includes('Daftar Sertifikat'));
    assert.ok(superHtml.includes('Keamanan Kriptografi (ECDSA)'));
    assert.ok(superHtml.includes('Kelola Pengguna (ASN)'));
    assert.ok(superHtml.includes('Kelola Akun Admin'));
    assert.ok(superHtml.includes('Sesi: 43.200 menit'));
    assert.equal(superHtml.includes('href="/admin"'), false, 'Sidebar Superadmin tidak boleh punya tautan Beranda/Panel Kepegawaian /admin');
    assert.equal(superHtml.includes('/admin/kegiatan'), false, 'Sidebar Superadmin tidak boleh punya menu Kepegawaian /admin/kegiatan');
    assert.equal(superHtml.includes('/admin/rekap-presensi'), false, 'Sidebar Superadmin tidak boleh punya menu /admin/rekap-presensi');
    assert.equal(superHtml.includes('/proyektor'), false, 'Sidebar Superadmin tidak boleh punya menu /proyektor');

    const staffHtml = BPMPLayout.renderSidebar({
      role: 'kepegawaian',
      activeMenu: 'ringkasan',
      user: { name: 'Staf Kepegawaian', role: 'kepegawaian' }
    });
    assert.ok(staffHtml.includes('/admin/kegiatan'));
    assert.ok(staffHtml.includes('Desain Sertifikat'), 'Sidebar Kepegawaian harus menampilkan menu Desain Sertifikat');
    assert.ok(staffHtml.includes('/admin#template'));
    assert.equal(staffHtml.includes('Kelola Pengguna (ASN)'), false, 'Kepegawaian tidak boleh melihat fitur Superadmin');
    assert.equal(staffHtml.includes('Keamanan Kriptografi'), false);
  });

  await t.test('5. Cleanup kegiatan yang memiliki kehadiran/sertifikat menghapus cascade dan menyisakan kegiatan bersih', async () => {
    const cleanEvtId = 'EVT-CLEAN-KEEP';
    const dirtyEvtId = 'EVT-DIRTY-DEL';
    const rawDb = db.getDb();

    await db.saveEvent({ id: cleanEvtId, title: 'Agenda Bersih Tanpa Data', jp: 2, active: false });
    await db.saveEvent({ id: dirtyEvtId, title: 'Agenda Uji Berisi Data', jp: 2, active: false });

    await db.markEmployeeAttended('199703142024021002', dirtyEvtId, 'Agenda Uji Berisi Data', null);
    await db.saveCertificate({
      id: 'CERT-DIRTY-DEL-1',
      certificateNumber: '0099/C6.26/Sertifikat/KP.04.00/2026',
      employeeId: 'BPMP-TEST-02',
      nip: '199703142024021002',
      name: 'M. Rafli',
      eventId: dirtyEvtId,
      eventTitle: 'Agenda Uji Berisi Data',
      status: 'aktif'
    });
    rawDb.prepare('UPDATE employees SET certificate_number = ? WHERE nip = ?').run(
      '0099/C6.26/Sertifikat/KP.04.00/2026',
      '199703142024021002'
    );

    const previewStaff = await requestJson(baseUrl, 'GET', '/api/superadmin/events/with-data', null, {
      Authorization: `Bearer ${staffToken}`
    });
    assert.equal(previewStaff.status, 403);

    const previewRes = await requestJson(baseUrl, 'GET', '/api/superadmin/events/with-data', null, {
      Authorization: `Bearer ${superToken}`
    });
    assert.equal(previewRes.status, 200);
    const dirtyPreview = previewRes.body.withData.find(e => e.id === dirtyEvtId);
    assert.ok(dirtyPreview, 'Kegiatan dengan kehadiran/sertifikat harus masuk daftar cleanup');
    assert.ok(dirtyPreview.attendanceCount >= 1);
    assert.ok(dirtyPreview.certificateCount >= 1);
    assert.equal(previewRes.body.withData.some(e => e.id === cleanEvtId), false);

    const cleanupRes = await requestJson(baseUrl, 'POST', '/api/superadmin/events/cleanup-with-data', {}, {
      Authorization: `Bearer ${superToken}`
    });
    assert.equal(cleanupRes.status, 200);
    assert.equal(cleanupRes.body.success, true);
    assert.ok(cleanupRes.body.deletedEvents.some(e => e.id === dirtyEvtId));

    const remainingClean = await db.getEventById(cleanEvtId);
    const deletedDirty = await db.getEventById(dirtyEvtId);
    assert.ok(remainingClean, 'Kegiatan bersih tanpa kehadiran/sertifikat harus tetap ada');
    assert.equal(deletedDirty, null, 'Kegiatan yang berisi data harus terhapus');

    const empAfter = await db.getEmployeeByIdOrNip('199703142024021002');
    assert.equal(empAfter.attended, false);
    assert.equal(empAfter.eventId, null);
    assert.equal(empAfter.certificate, null);
    assert.equal(await db.getCertificateByIdOrNumber('CERT-DIRTY-DEL-1'), null);

    // Pastikan /api/events/sync tidak menghidupkan kembali kegiatan yang sudah dihapus dari cache browser lama
    const syncRes = await requestJson(baseUrl, 'POST', '/api/events/sync', {
      events: [{ id: dirtyEvtId, title: 'Agenda Uji Berisi Data', jp: 2 }]
    }, { Authorization: `Bearer ${staffToken}` });
    assert.equal(syncRes.status, 200);
    assert.equal(await db.getEventById(dirtyEvtId), null, 'POST /api/events/sync tidak boleh memunculkan kembali event yang telah dihapus');

    // Pastikan /api/events/save menyimpan desain template sertifikat kegiatan untuk Kepegawaian
    const tplSaveRes = await requestJson(baseUrl, 'POST', '/api/events/save', {
      id: cleanEvtId,
      templateId: 'preset-e'
    }, { Authorization: `Bearer ${staffToken}` });
    assert.equal(tplSaveRes.status, 200);
    assert.equal(tplSaveRes.body.event.templateId, 'preset-e');
    const refreshedClean = await db.getEventById(cleanEvtId);
    assert.equal(refreshedClean.templateId, 'preset-e');

    // Penomoran sertifikat kustom per kegiatan & nomor awal tertentu
    const unauthCertSet = await requestJson(baseUrl, 'POST', '/api/event/cert-settings', {
      eventId: cleanEvtId,
      numberFormat: '{NO}/BPMP-SULTRA/DIKLAT/{TAHUN}',
      startNumber: 35
    });
    assert.equal(unauthCertSet.status, 403);

    const certSetRes = await requestJson(baseUrl, 'POST', '/api/event/cert-settings', {
      eventId: cleanEvtId,
      numberFormat: '{NO}/BPMP-SULTRA/DIKLAT/{TAHUN}',
      startNumber: 35
    }, { Authorization: `Bearer ${staffToken}` });
    assert.equal(certSetRes.status, 200);
    const curYear = new Date().getFullYear();
    assert.equal(certSetRes.body.nextCertificateNumber, `0035/BPMP-SULTRA/DIKLAT/${curYear}`);
    assert.equal(certSetRes.body.event.templateId, 'preset-e', 'Update penomoran tidak boleh menghapus templateId');

    const nextPreviewRes = await requestJson(baseUrl, 'GET', `/api/events/${cleanEvtId}/next-certificate-number`);
    assert.equal(nextPreviewRes.status, 200);
    assert.equal(nextPreviewRes.body.certNumber, `0035/BPMP-SULTRA/DIKLAT/${curYear}`);

    // Simulasikan penerbitan LPTI & bulk approve memakai penomoran kustom 0035 -> 0036
    await db.markEmployeeAttended('199703142024021002', cleanEvtId, 'Agenda Bersih Tanpa Data', null);
    await db.updateEmployeeLpti('199703142024021002', { status: 'pending', fileName: 'lpti-rafli.pdf' });
    const empBeforeApprove = await db.getEmployeeByIdOrNip('199703142024021002');
    const lptiApproveRes = await requestJson(baseUrl, 'POST', '/api/employees/199703142024021002/verify-lpti', {
      action: 'approve',
      versi: empBeforeApprove.lpti.versi,
      catatan: 'Lulus kurasi'
    }, { Authorization: `Bearer ${superToken}` });
    assert.equal(lptiApproveRes.status, 200);
    assert.equal(lptiApproveRes.body.employee.certificate.number, `0035/BPMP-SULTRA/DIKLAT/${curYear}`);

    await db.saveCertificate({
      id: 'CERT-NUM-TEST-35',
      certificateNumber: `0035/BPMP-SULTRA/DIKLAT/${curYear}`,
      employeeId: 'BPMP-TEST-02',
      nip: '199703142024021002',
      name: 'M. Rafli',
      eventId: cleanEvtId,
      eventTitle: 'Agenda Bersih Tanpa Data',
      status: 'aktif'
    });

    const nextAfter35 = await requestJson(baseUrl, 'GET', `/api/events/${cleanEvtId}/next-certificate-number`);
    assert.equal(nextAfter35.status, 200);
    assert.equal(nextAfter35.body.certNumber, `0036/BPMP-SULTRA/DIKLAT/${curYear}`);

    // Rapikan event sisa agar tidak memengaruhi assertion lain
    await db.deleteEventById(cleanEvtId);
  });
});
