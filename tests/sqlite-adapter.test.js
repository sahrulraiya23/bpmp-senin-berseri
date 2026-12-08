const test = require('node:test');
const assert = require('node:assert/strict');
const sqliteAdapter = require('../sqlite-adapter.js');

test('SUITE: Pengujian SQLite Adapter untuk Senin Berseri', async (t) => {
  t.before(async () => {
    sqliteAdapter.setDatabasePath(':memory:');
    await sqliteAdapter.initDb();
  });

  await t.test('1. Membaca profil pegawai bawaan dari SQLite via getEmployeeByIdOrNip', async () => {
    const emp = await sqliteAdapter.getEmployeeByIdOrNip('199508232024011001');
    assert.ok(emp);
    assert.equal(emp.nip, '199508232024011001');
    assert.equal(emp.attended, false);
  });

  await t.test('2. Penyesuaian JP pegawai di SQLite via ensureEmployeeJp', async () => {
    const fresh = await sqliteAdapter.createEmployee({
      id: 'EMP-JP-ZERO',
      nip: '199902022026011009',
      name: 'Pegawai Zero JP'
    });
    assert.equal(fresh.accumulatedJp, 0);
    const updated = await sqliteAdapter.ensureEmployeeJp(fresh.id, 32);
    assert.ok(updated);
    assert.equal(updated.accumulatedJp, 32);
  });

  await t.test('3. Presensi aula mencatat attended: true di SQLite dan terbaca di getAllEmployees', async () => {
    const updated = await sqliteAdapter.markEmployeeAttended('199508232024011001', 'EVT-2026-001', 'Senin Berseri', 4, null, 'LPTI-TEST01');
    assert.ok(updated);
    assert.equal(updated.attended, true);

    const all = await sqliteAdapter.getAllEmployees();
    const emp = all.find(e => e.nip === '199508232024011001');
    assert.ok(emp);
    assert.equal(emp.attended, true);
  });

  await t.test('4. Penyimpanan berkas/dokumen PDF di SQLite (tabel files BLOB)', async () => {
    const pdfBuffer = Buffer.from('%PDF-1.4 dummy sqlite pdf');
    const resultUrl = await sqliteAdapter.uploadToStorage('lpti', 'LPTI-SQLITE-01.pdf', pdfBuffer, 'application/pdf');
    assert.ok(resultUrl.startsWith('/api/files/lpti/'));

    const fetched = await sqliteAdapter.getFile('lpti', 'LPTI-SQLITE-01.pdf');
    assert.ok(fetched);
    assert.equal(fetched.fileName, 'LPTI-SQLITE-01.pdf');
    assert.equal(fetched.contentType, 'application/pdf');
    assert.deepEqual(fetched.fileBuffer, pdfBuffer);
  });

  await t.test('5. Persistensi QR Token, Riwayat Presensi, E-Sertifikat & App Settings di SQLite', async () => {
    const savedQr = await sqliteAdapter.saveQrToken('EVT-2026-001', 'LPTI-SQ9999', new Date(Date.now() + 30000));
    assert.equal(savedQr, true);
    const isValid = await sqliteAdapter.isQrTokenValid('EVT-2026-001', 'LPTI-SQ9999');
    assert.equal(isValid, true);

    const logs = await sqliteAdapter.getAttendanceLogs('EVT-2026-001');
    assert.ok(logs.length > 0);
    assert.equal(logs[0].nip, '199508232024011001');

    const certSaved = await sqliteAdapter.saveCertificate({
      id: 'CERT-SQLITE-1',
      number: '800.1.3/SERT-LPTI/2026/SQL1',
      employeeId: 'BPMP-TEST-01',
      nip: '199508232024011001',
      name: 'Muhammad Saharullah Raiya',
      eventId: 'EVT-2026-001',
      eventTitle: 'Pelatihan ASN',
      issuedAt: new Date().toISOString()
    });
    assert.equal(certSaved, true);
    const certs = await sqliteAdapter.getAllCertificates();
    assert.ok(certs.some(c => c.id === 'CERT-SQLITE-1'));

    const savedSet = await sqliteAdapter.saveAppSettings({ whatsappNumber: '081234567890', contactName: 'Kepegawaian SQLite' }, 'superadmin');
    assert.equal(savedSet.whatsappNumber, '6281234567890');
    const loadedSet = await sqliteAdapter.getAppSettings();
    assert.equal(loadedSet.contactName, 'Kepegawaian SQLite');
  });

  await t.test('6. Siklus penuh kurasi LPTI, admin RBAC & aktivitas_log di SQLite', async () => {
    const emp = await sqliteAdapter.createEmployee({
      id: 'EMP-SQ-LPTI',
      nip: '199901012026011002',
      name: 'Pegawai Uji SQLite',
      password: 'PasswordKuat#2026'
    });
    assert.ok(emp && emp.id === 'EMP-SQ-LPTI');

    const upd = await sqliteAdapter.updateEmployee(emp.id, { wajib_ganti_password: false });
    assert.equal(upd.wajib_ganti_password, false);

    await sqliteAdapter.markEmployeeAttended(emp.id, 'EVT-2026-001', 'Senin Berseri', 4);
    const uploaded = await sqliteAdapter.updateEmployeeLpti(emp.id, {
      fileName: 'lpti-sq.pdf',
      fileOriginalName: 'lpti-sq.pdf',
      filePath: '/api/files/lpti/lpti-sq.pdf',
      fileSize: 2048
    });
    assert.equal(uploaded.lpti.status, 'pending');

    const adminUser = { id: 1, username: 'superadmin', name: 'Superadmin', role: 'superadmin', peran: 'superadmin' };
    const claimRes = await sqliteAdapter.claimLpti(emp.id, adminUser, '127.0.0.1', 15);
    assert.equal(claimRes.success, true);

    const appRes = await sqliteAdapter.approveLpti(emp.id, uploaded.lpti.versi, adminUser, '127.0.0.1', 'Bagus');
    assert.equal(appRes.success, true);

    const cancelRes = await sqliteAdapter.cancelLptiApproval(emp.id, adminUser, '127.0.0.1', 'Koreksi');
    assert.equal(cancelRes.success, true);

    const hist = await sqliteAdapter.getLptiHistory(emp.id);
    assert.ok(hist.length >= 4);
    assert.throws(() => sqliteAdapter.preventLptiRiwayatModification(), /APPEND-ONLY/);

    await sqliteAdapter.recordActivityLog('superadmin', 'Superadmin', 'uji_sqlite', emp.id, 'Tes SQLite');
    const actLogs = await sqliteAdapter.getActivityLogs({ aksi: 'uji_sqlite' });
    assert.ok(actLogs.length >= 1);
  });
});
