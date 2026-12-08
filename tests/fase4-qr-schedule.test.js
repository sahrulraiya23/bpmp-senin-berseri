const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const app = require('../server.js');
const db = require('../sqlite-adapter.js');

function requestJson(baseUrl, method, urlPath, body = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlPath, baseUrl);
    const data = body ? JSON.stringify(body) : null;
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname + url.search,
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}),
          ...headers
        }
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => { raw += chunk; });
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, body: JSON.parse(raw) });
          } catch (e) {
            resolve({ status: res.statusCode, body: raw });
          }
        });
      }
    );
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

test('SUITE: FASE 4 - Status Turunan Event & Aktivasi QR Berbasis Jam Server', async (t) => {
  // Gunakan mode SQLite :memory: terisolasi agar tidak menyentuh data produksi
  if (typeof db.setDatabasePath === 'function') {
    db.setDatabasePath(':memory:');
  }

  let server;
  let baseUrl;
  let adminToken;
  const eventId = 'EVT-FASE4-TEST';

  t.before(async () => {
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    // Buat event uji dan dapatkan token admin
    const loginRes = await requestJson(baseUrl, 'POST', '/api/auth/admin-login', {
      username: 'superadmin',
      password: process.env.SUPERADMIN_PASSWORD || 'Bpmp2026!'
    });
    assert.equal(loginRes.status, 200);
    adminToken = loginRes.body.token;
    assert.ok(adminToken);
  });

  t.after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  await t.test('1. getEventDerivedStatus menghitung belum_dimulai, berlangsung, selesai dari jam server (Asia/Makassar)', () => {
    const now = Date.parse('2026-12-07T08:30:00+08:00');
    const futureEvt = {
      id: 'E1',
      active: true,
      status: 'active',
      jamMulai: '2026-12-07T09:00:00+08:00',
      jamSelesai: '2026-12-07T11:00:00+08:00'
    };
    const d1 = app.getEventDerivedStatus(futureEvt, now);
    assert.equal(d1.code, 'belum_dimulai');
    assert.equal(d1.isPresensiAllowed, false);
    assert.equal(d1.opensAtText, '09.00 WITA');

    const ongoingEvt = {
      id: 'E2',
      active: true,
      status: 'active',
      jamMulai: '2026-12-07T08:00:00+08:00',
      jamSelesai: '2026-12-07T10:00:00+08:00'
    };
    const d2 = app.getEventDerivedStatus(ongoingEvt, now);
    assert.equal(d2.code, 'berlangsung');
    assert.equal(d2.isPresensiAllowed, true);

    const pastEvt = {
      id: 'E3',
      active: true,
      status: 'active',
      jamMulai: '2026-12-07T06:00:00+08:00',
      jamSelesai: '2026-12-07T08:00:00+08:00'
    };
    const d3 = app.getEventDerivedStatus(pastEvt, now);
    assert.equal(d3.code, 'selesai');
    assert.equal(d3.isPresensiAllowed, false);
  });

  await t.test('2. GET /api/qr/current menolak 423 sebelum event dimulai & tidak mengembalikan QR/token', async () => {
    const startFuture = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const endFuture = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const saveRes = await requestJson(baseUrl, 'PUT', '/api/event', {
      id: eventId,
      isNew: false,
      title: 'Uji Jadwal Masa Depan',
      jp: 2,
      schedule: 'Hari Ini',
      location: 'Aula BPMP',
      jamMulai: startFuture,
      jamSelesai: endFuture
    });
    assert.equal(saveRes.status, 200);

    const qrRes = await requestJson(baseUrl, 'GET', `/api/qr/current?eventId=${eventId}`, null, {
      Authorization: `Bearer ${adminToken}`
    });
    assert.equal(qrRes.status, 423);
    assert.equal(qrRes.body.active, false);
    assert.equal(qrRes.body.status, 'belum_dimulai');
    assert.equal(qrRes.body.token, undefined);
    assert.equal(qrRes.body.qrImage, undefined);

    // Presensi ke endpoint verify juga harus ditolak 423
    const attRes = await requestJson(baseUrl, 'POST', '/api/attendance/verify', {
      employeeId: '199508232024011001',
      token: 'LPTI-123456',
      eventId
    });
    assert.equal(attRes.status, 423);
  });

  await t.test('3. Override manual Mulai Sekarang membuka QR & tercatat di log; QR lama kedaluwarsa ditolak; Tutup Presensi menutup (423)', async () => {
    // Mulai Sekarang
    const startRes = await requestJson(
      baseUrl,
      'POST',
      `/api/events/${eventId}/status-override`,
      { action: 'mulai_sekarang' },
      { Authorization: `Bearer ${adminToken}` }
    );
    assert.equal(startRes.status, 200);
    assert.equal(startRes.body.derivedStatus.code, 'berlangsung');

    // QR sekarang aktif
    const qrActiveRes = await requestJson(baseUrl, 'GET', `/api/qr/current?eventId=${eventId}`, null, {
      Authorization: `Bearer ${adminToken}`
    });
    assert.equal(qrActiveRes.status, 200);
    assert.equal(qrActiveRes.body.active, true);
    assert.ok(qrActiveRes.body.token);
    assert.ok(qrActiveRes.body.qrImage);

    // Token palsu / QR lama yang difoto ditolak
    const staleRes = await requestJson(baseUrl, 'POST', '/api/attendance/verify', {
      employeeId: '199508232024011001',
      token: 'LPTI-OLD999',
      eventId
    });
    assert.equal(staleRes.status, 400);

    // Tutup Presensi
    const closeRes = await requestJson(
      baseUrl,
      'POST',
      `/api/events/${eventId}/status-override`,
      { action: 'tutup_presensi' },
      { Authorization: `Bearer ${adminToken}` }
    );
    assert.equal(closeRes.status, 200);
    assert.equal(closeRes.body.derivedStatus.code, 'selesai');

    // QR & presensi kembali ditolak 423 meskipun pakai token yang baru terbit tadi
    const qrAfterClose = await requestJson(baseUrl, 'GET', `/api/qr/current?eventId=${eventId}`, null, {
      Authorization: `Bearer ${adminToken}`
    });
    assert.equal(qrAfterClose.status, 423);
    const attAfterClose = await requestJson(baseUrl, 'POST', '/api/attendance/verify', {
      employeeId: '199508232024011001',
      token: qrActiveRes.body.token,
      eventId
    });
    assert.equal(attAfterClose.status, 423);

    // Verifikasi catatan log tercatat
    const logs = await db.getActivityLogs({ limit: 20 });
    const hasMulai = logs.some(l => l.aksi === 'mulai_presensi_manual' && l.target === eventId);
    const hasTutup = logs.some(l => l.aksi === 'tutup_presensi_manual' && l.target === eventId);
    assert.equal(hasMulai, true);
    assert.equal(hasTutup, true);
  });
});
