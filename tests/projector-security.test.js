const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const app = require('../server.js');
const db = require('../sqlite-adapter.js');

function requestRaw(baseUrl, method, urlPath, body = null, headers = {}) {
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
          ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}),
          ...headers
        }
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => { raw += chunk; });
        res.on('end', () => {
          let parsed = raw;
          try { parsed = JSON.parse(raw); } catch (_) {}
          resolve({ status: res.statusCode, headers: res.headers, body: parsed, raw });
        });
      }
    );
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

test('SUITE: Keamanan Akses Layar QR Aula & Endpoint Terproteksi (Bagian 1)', async (t) => {
  if (typeof db.setDatabasePath === 'function') {
    db.setDatabasePath(':memory:');
  }

  let server;
  let baseUrl;
  let adminToken;
  let employeeCookie = '';

  t.before(async () => {
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    // Login kepegawaian/superadmin mode proyektor (sesi 12 jam)
    const loginRes = await requestRaw(baseUrl, 'POST', '/api/auth/admin-login', {
      username: 'superadmin',
      password: process.env.SUPERADMIN_PASSWORD || 'Bpmp2026!',
      mode: 'projector'
    });
    assert.equal(loginRes.status, 200);
    adminToken = loginRes.body.token;
    assert.equal(loginRes.body.ttlSeconds, 12 * 60 * 60);

    // Login ASN biasa
    const empLoginRes = await requestRaw(baseUrl, 'POST', '/api/auth/login', {
      nip: '199508232024011001',
      password: process.env.DEFAULT_EMPLOYEE_PASSWORD || 'bpmp123'
    });
    assert.equal(empLoginRes.status, 200);
    const setCookies = empLoginRes.headers['set-cookie'] || [];
    const empCookieLine = setCookies.find(c => c.startsWith('employee_session='));
    employeeCookie = empCookieLine ? empCookieLine.split(';')[0] : '';
    assert.ok(employeeCookie);
  });

  t.after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  await t.test('1. Tamu tanpa login ditolak dari /proyektor, /proyektor.html, /qr, /azia/proyektor.html dan /api/qr/current', async () => {
    for (const p of ['/proyektor', '/proyektor.html', '/qr', '/azia/proyektor.html']) {
      const htmlRes = await requestRaw(baseUrl, 'GET', p, null, { Accept: 'text/html' });
      assert.equal(htmlRes.status, 302, `${p} harus redirect tanpa login`);
      assert.ok(String(htmlRes.headers.location || '').includes('/admin/login?redirect=%2Fproyektor'));

      const jsonRes = await requestRaw(baseUrl, 'GET', p, null, { Accept: 'application/json' });
      assert.equal(jsonRes.status, 401, `${p} mode JSON harus 401 tanpa login`);
    }

    const qrRes = await requestRaw(baseUrl, 'GET', '/api/qr/current');
    assert.equal(qrRes.status, 401);
    assert.equal(qrRes.body.token, undefined);
    assert.equal(qrRes.body.qrSvg, undefined);
  });

  await t.test('2. Akun ASN (pegawai) ditolak 403 Forbidden saat mencoba membuka Layar QR Aula & /api/qr/current', async () => {
    for (const p of ['/proyektor', '/proyektor.html']) {
      const res = await requestRaw(baseUrl, 'GET', p, null, {
        Cookie: employeeCookie,
        Accept: 'text/html'
      });
      assert.equal(res.status, 403, `${p} harus 403 untuk ASN`);
    }

    const qrRes = await requestRaw(baseUrl, 'GET', '/api/qr/current', null, {
      Cookie: employeeCookie
    });
    assert.equal(qrRes.status, 403);
    assert.equal(qrRes.body.code, 'FORBIDDEN_ROLE');
    assert.equal(qrRes.body.token, undefined);
  });

  await t.test('3. Kepegawaian terautentikasi bisa membuka /proyektor, QR SVG hitam/putih hanya ada saat berlangsung, dan sesi 12 jam dapat diperpanjang', async () => {
    const pageRes = await requestRaw(baseUrl, 'GET', '/proyektor', null, {
      Cookie: `admin_token=${adminToken}`
    });
    assert.equal(pageRes.status, 200);

    // Pastikan event uji aktif berlangsung via override
    const evId = 'EVT-PROJ-SEC-1';
    await requestRaw(baseUrl, 'PUT', '/api/event', {
      id: evId,
      isNew: false,
      title: 'Senin Berseri Uji Proyektor',
      jp: 2,
      schedule: 'Senin, 08 Des 2026',
      location: 'Aula Utama BPMP Sultra',
      jamMulai: new Date(Date.now() + 3600 * 1000).toISOString(),
      jamSelesai: new Date(Date.now() + 7200 * 1000).toISOString()
    });

    // Sebelum event berlangsung -> 423 tanpa QR/token
    const beforeRes = await requestRaw(baseUrl, 'GET', `/api/qr/current?eventId=${evId}`, null, {
      Authorization: `Bearer ${adminToken}`
    });
    assert.equal(beforeRes.status, 423);
    assert.equal(beforeRes.body.token, undefined);
    assert.equal(beforeRes.body.qrSvg, undefined);

    // Buka manual
    const openRes = await requestRaw(baseUrl, 'POST', `/api/events/${evId}/status-override`, { action: 'mulai_sekarang' }, {
      Authorization: `Bearer ${adminToken}`
    });
    assert.equal(openRes.status, 200);

    const activeRes = await requestRaw(baseUrl, 'GET', `/api/qr/current?eventId=${evId}`, null, {
      Authorization: `Bearer ${adminToken}`
    });
    assert.equal(activeRes.status, 200);
    assert.ok(activeRes.body.qrSvg.includes('<svg'));
    assert.ok(activeRes.body.qrSvg.includes('#000000') || activeRes.body.qrSvg.includes('#000'));
    assert.ok(activeRes.body.attendance && typeof activeRes.body.attendance.total === 'number');

    // Perpanjang sesi proyektor 12 jam
    const refreshRes = await requestRaw(baseUrl, 'POST', '/api/auth/refresh-session', { mode: 'projector' }, {
      Authorization: `Bearer ${adminToken}`
    });
    assert.equal(refreshRes.status, 200);
    assert.equal(refreshRes.body.ttlSeconds, 12 * 60 * 60);
    assert.ok(refreshRes.body.token);
  });

  await t.test('4. GET /api/public/summary mengirim statistik dinamis tanpa token QR atau PII', async () => {
    const sumRes = await requestRaw(baseUrl, 'GET', '/api/public/summary');
    assert.equal(sumRes.status, 200);
    assert.equal(sumRes.body.status, 'healthy');
    assert.ok(typeof sumRes.body.registeredEmployees === 'number');
    assert.equal(sumRes.body.defaultJp, 2);
    assert.equal(sumRes.body.token, undefined);
    assert.equal(sumRes.body.employees, undefined);
  });

  await t.test('5. Struktur & Keandalan Tampilan Layar QR Aula (Bagian 2): 60vh SVG, 3 langkah, wakeLock, auto-hide, offline clear', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'proyektor.html'), 'utf8');

    // Palet & fokus QR >= 60vh SVG tanpa logo
    assert.ok(html.includes('#0A2240'));
    assert.ok(html.includes('#F2A900'));
    assert.ok(html.includes('60vh'));
    assert.ok(html.includes('projectorQrSvgContainer'));
    assert.ok(!html.includes('tutwurihandayani.png') || !html.includes('qr-logo'));

    // Tiga langkah besar, counter, countdown, dan 3 keadaan
    assert.ok(html.includes('Buka Portal ASN di HP Anda'));
    assert.ok(html.includes('Tekan Catat Kehadiran'));
    assert.ok(html.includes('Arahkan kamera ke kode ini'));
    assert.ok(html.includes('Kode diperbarui dalam'));
    assert.ok(html.includes('Sudah hadir'));
    assert.ok(html.includes('Presensi dibuka pukul'));
    assert.ok(html.includes('Presensi sudah ditutup'));

    // Keandalan & kontrol kepegawaian
    assert.ok(html.includes('navigator.wakeLock'));
    assert.ok(html.includes('Menyambung kembali...'));
    assert.ok(html.includes('clearQrFromDom'));
    assert.ok(html.includes('is-cursor-hidden'));
    assert.ok(html.includes('is-controls-visible'));
    assert.ok(html.includes('Tutup Presensi'));
    assert.ok(html.includes('Layar Penuh'));
  });

  await t.test('6. Opsional: Kode pemasangan proyektor 6 digit sekali pakai mengikat perangkat & pencabutan memutus akses', async () => {
    const createRes = await requestRaw(baseUrl, 'POST', '/api/projector/pairing-codes', {
      label: 'Proyektor Auditorium Barat'
    }, {
      Authorization: `Bearer ${adminToken}`
    });
    assert.equal(createRes.status, 200);
    const code = createRes.body.pairing.code;
    assert.match(code, /^\d{6}$/);

    // Tukar kode sekali pakai -> dapat cookie projector_device
    const pairRes = await requestRaw(baseUrl, 'POST', '/api/projector/pair', { code });
    assert.equal(pairRes.status, 200);
    assert.equal(pairRes.body.redirectUrl, '/proyektor');
    const setCookies = pairRes.headers['set-cookie'] || [];
    const devCookieLine = setCookies.find(c => c.startsWith('projector_device='));
    assert.ok(devCookieLine);
    const devCookie = devCookieLine.split(';')[0];

    // Kode tidak bisa dipakai kedua kalinya (sekali pakai)
    const reuseRes = await requestRaw(baseUrl, 'POST', '/api/projector/pair', { code });
    assert.equal(reuseRes.status, 401);

    // Perangkat terpasang bisa buka /proyektor dan /api/qr/current (operatorMode: device), namun ditolak di endpoint admin
    const projPageRes = await requestRaw(baseUrl, 'GET', '/proyektor', null, { Cookie: devCookie });
    assert.equal(projPageRes.status, 200);

    const qrRes = await requestRaw(baseUrl, 'GET', '/api/qr/current?eventId=EVT-PROJ-SEC-1', null, { Cookie: devCookie });
    assert.equal(qrRes.status, 200);
    assert.equal(qrRes.body.operatorMode, 'device');

    const admDeniedRes = await requestRaw(baseUrl, 'GET', '/api/admins', null, { Cookie: devCookie });
    assert.equal(admDeniedRes.status, 403);

    // Cabut akses perangkat -> langsung ditolak 401
    const revokeRes = await requestRaw(baseUrl, 'POST', `/api/projector/devices/${pairRes.body.deviceId}/revoke`, {}, {
      Authorization: `Bearer ${adminToken}`
    });
    assert.equal(revokeRes.status, 200);

    const afterRevokeQr = await requestRaw(baseUrl, 'GET', '/api/qr/current?eventId=EVT-PROJ-SEC-1', null, {
      Cookie: devCookie,
      Accept: 'application/json'
    });
    assert.equal(afterRevokeQr.status, 401);
  });

  await t.test('7. Opsional: Pemindai HP pegawai punya bingkai besar, tombol senter, & petunjuk Arahkan ke kode di layar', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    for (const f of ['pegawai.html', 'login.html']) {
      const html = fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8');
      assert.ok(html.includes('Arahkan ke kode di layar'), `${f} harus memuat teks petunjuk pemindai`);
      assert.ok(html.includes('btnScannerTorch') && html.includes('toggleScannerTorch'), `${f} harus punya tombol senter`);
      assert.ok(html.includes('min-height: 340px'), `${f} harus memperbesar bingkai pemindai`);
    }
  });
});
