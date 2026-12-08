const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadPublicNavbarContext({ pathname = '/', localStorageData = {}, sessionStorageData = {} } = {}) {
  const lsStore = new Map(Object.entries(localStorageData));
  const ssStore = new Map(Object.entries(sessionStorageData));

  const htmlEl = {
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k] || null; }
  };

  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    CustomEvent: function CustomEvent(name) { this.type = name; },
    window: null,
    document: {
      readyState: 'loading',
      documentElement: htmlEl,
      addEventListener() {},
      getElementById() { return null; },
      querySelectorAll() { return []; }
    },
    localStorage: {
      getItem: (k) => (lsStore.has(k) ? lsStore.get(k) : null),
      setItem: (k, v) => lsStore.set(k, String(v)),
      removeItem: (k) => lsStore.delete(k)
    },
    sessionStorage: {
      getItem: (k) => (ssStore.has(k) ? ssStore.get(k) : null),
      setItem: (k, v) => ssStore.set(k, String(v)),
      removeItem: (k) => ssStore.delete(k)
    },
    fetch: async () => ({ ok: true, json: async () => ({ success: true }) })
  };

  sandbox.window = sandbox;
  sandbox.window.location = { pathname, href: `http://127.0.0.1:3000${pathname}` };
  sandbox.window.addEventListener = () => {};
  sandbox.window.dispatchEvent = () => {};
  sandbox.window.localStorage = sandbox.localStorage;
  sandbox.window.sessionStorage = sandbox.sessionStorage;

  const componentsSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'components.js'), 'utf8');
  const navbarSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'public-navbar.js'), 'utf8');
  vm.runInNewContext(componentsSrc, sandbox);
  vm.runInNewContext(navbarSrc, sandbox);
  return sandbox;
}

test('SUITE: Navbar Publik & Portal ASN (Aksesibilitas, Rute Aktif, & Sesi)', async (t) => {
  await t.test('1. Semua halaman publik & portal memakai partial & CSS navbar bersama', () => {
    for (const file of ['index.html', 'login.html', 'pegawai.html', 'sertifikat.html']) {
      const html = fs.readFileSync(path.join(__dirname, '..', 'public', file), 'utf8');
      assert.ok(html.includes('/css/navbar-public.css'), `${file} harus memuat navbar-public.css`);
      assert.ok(html.includes('id="bpmp-public-navbar"'), `${file} harus memiliki mount #bpmp-public-navbar`);
      assert.ok(html.includes('/js/public-navbar.js'), `${file} harus memuat public-navbar.js`);
      assert.ok(!html.includes('btn-warning'), `${file} tidak boleh memakai tombol kuning lama di header`);
    }
  });

  await t.test('2. Palet CSS navbar ketat hanya memakai warna yang diizinkan', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'navbar-public.css'), 'utf8');
    const hexes = [...new Set([...css.matchAll(/#[0-9A-Fa-f]{6}\b/g)].map(m => m[0].toUpperCase()))];
    const allowed = new Set(['#0A2240', '#11458A', '#00558F', '#0070C0', '#F2A900', '#EBF4FC', '#121212', '#404040', '#C0C0C0', '#F5F5F5', '#FFFFFF', '#1E7B34', '#B3261E']);
    const unexpected = hexes.filter(h => !allowed.has(h));
    assert.deepEqual(unexpected, [], `Warna di luar palet ditemukan: ${unexpected.join(', ')}`);
    assert.ok(css.includes('prefers-reduced-motion: reduce'), 'Harus menghormati prefers-reduced-motion');
    assert.ok(css.includes('outline: 3px solid'), 'Harus mendefinisikan fokus keyboard 3px');
  });

  await t.test('3. Penentuan halaman aktif otomatis per rute & aria-current="page" (termasuk Beranda)', () => {
    const homeCtx = loadPublicNavbarContext({ pathname: '/' });
    const homeHtml = homeCtx.BPMPPublicNavbar.buildHtml({ pathname: '/' });
    assert.match(homeHtml, /class="bpmp-pubnav-link active"\s+aria-current="page">(?:(?!<\/a>)[\s\S])*Beranda/);
    assert.doesNotMatch(homeHtml, /class="bpmp-pubnav-link active"\s+aria-current="page">(?:(?!<\/a>)[\s\S])*Portal ASN/);

    for (const portalPath of ['/login', '/pegawai', '/portal/presensi']) {
      const ctx = loadPublicNavbarContext({ pathname: portalPath });
      const html = ctx.BPMPPublicNavbar.buildHtml({ pathname: portalPath });
      assert.match(html, /class="bpmp-pubnav-link active"\s+aria-current="page">(?:(?!<\/a>)[\s\S])*Portal ASN/);
      assert.doesNotMatch(html, /class="bpmp-pubnav-link active"\s+aria-current="page">(?:(?!<\/a>)[\s\S])*Beranda/);
    }

    for (const certPath of ['/sertifikat', '/sertifikat/ABC123456789', '/verify/ABC']) {
      const ctx = loadPublicNavbarContext({ pathname: certPath });
      const html = ctx.BPMPPublicNavbar.buildHtml({ pathname: certPath });
      assert.match(html, /class="bpmp-pubnav-link active"\s+aria-current="page">(?:(?!<\/a>)[\s\S])*Cek Sertifikat/);
      assert.doesNotMatch(html, /class="bpmp-pubnav-link active"\s+aria-current="page">(?:(?!<\/a>)[\s\S])*Portal ASN/);
    }
  });

  await t.test('4. Default ukuran huruf adalah "A" (md = 18px), nilai tidak valid jatuh ke "A", dan A-/A/A+ berlabel jelas', () => {
    const ctx = loadPublicNavbarContext({
      pathname: '/login',
      localStorageData: { bpmp_font_scale_guest: 'INVALID_SCALE' }
    });
    assert.equal(ctx.BPMPComponents.getFontScale(), 'md', 'Nilai localStorage tidak valid harus jatuh ke A (md)');
    assert.equal(ctx.document.documentElement.getAttribute('data-bpmp-font'), 'md');
    const html = ctx.BPMPPublicNavbar.buildHtml({ pathname: '/login' });
    assert.match(html, /class="bpmp-font-btn active"[^>]*data-bpmp-font-btn="md"[^>]*aria-pressed="true"[^>]*aria-label="Huruf normal"/);
    assert.match(html, /data-bpmp-font-btn="sm"[^>]*aria-pressed="false"[^>]*aria-label="Huruf kecil"/);
    assert.match(html, /data-bpmp-font-btn="lg"[^>]*aria-pressed="false"[^>]*aria-label="Huruf besar"/);

    ctx.BPMPComponents.setFontScale('lg');
    assert.equal(ctx.document.documentElement.getAttribute('data-bpmp-font'), 'lg');
    assert.equal(ctx.localStorage.getItem('bpmp_font_scale_last'), 'lg');
  });

  await t.test('5. Tombol Admin berganti nama pengguna + Keluar setelah login & mobile punya tombol Menu berteks', () => {
    const guestCtx = loadPublicNavbarContext({ pathname: '/' });
    const guestHtml = guestCtx.BPMPPublicNavbar.buildHtml({ pathname: '/' });
    assert.ok(guestHtml.includes('href="/admin/login"') && guestHtml.includes('<span>Admin</span>'));
    assert.ok(guestHtml.includes('<span>Menu</span>') && guestHtml.includes('aria-expanded="false"'));

    const empCtx = loadPublicNavbarContext({
      pathname: '/pegawai',
      localStorageData: {
        bpmp_auth_user: JSON.stringify({ nip: '199508232024011001', name: 'Muhammad Saharullah Raiya' })
      }
    });
    const empHtml = empCtx.BPMPPublicNavbar.buildHtml({ pathname: '/pegawai' });
    assert.ok(empHtml.includes('Muhammad Saharullah Raiya'));
    assert.ok(empHtml.includes('data-bpmp-pubnav-logout="pegawai"'));
    assert.ok(!empHtml.includes('href="/admin/login"'));

    const admCtx = loadPublicNavbarContext({
      pathname: '/',
      localStorageData: {
        adminToken: 'tok-123',
        adminUser: JSON.stringify({ username: 'admin', name: 'Staf Kepegawaian', role: 'kepegawaian' })
      }
    });
    const admHtml = admCtx.BPMPPublicNavbar.buildHtml({ pathname: '/' });
    assert.ok(admHtml.includes('Staf Kepegawaian'));
    assert.ok(admHtml.includes('href="/admin"'));
    assert.ok(admHtml.includes('data-bpmp-pubnav-logout="admin"'));
  });

  await t.test('6. Tidak memunculkan strip fallback ganda (.bpmp-floating-a11y-bar) saat #bpmp-public-navbar tersedia', () => {
    let insertedStrip = false;
    let removedStrip = false;
    const ctx = loadPublicNavbarContext({ pathname: '/' });
    ctx.document.body = {
      classList: { contains: () => false },
      firstChild: null,
      insertBefore() { insertedStrip = true; }
    };
    ctx.document.querySelector = () => null;
    ctx.document.getElementById = (id) => (id === 'bpmp-public-navbar' ? {
      innerHTML: '',
      querySelector: () => null,
      querySelectorAll: () => []
    } : null);
    ctx.document.querySelectorAll = (sel) => (sel === '.bpmp-floating-a11y-bar'
      ? [{ remove() { removedStrip = true; } }]
      : []);

    ctx.BPMPComponents.mountFallbackToolbarIfMissing();
    assert.equal(insertedStrip, false, 'Strip fallback tidak boleh dipasang jika #bpmp-public-navbar ada');

    ctx.BPMPPublicNavbar.render();
    assert.equal(removedStrip, true, 'renderPublicNavbar membersihkan sisa strip fallback bila ada');
  });

  await t.test('7. Navbar dua tingkat: Beranda hadir, menu sesuai peran, peran tampil di bawah nama (max 220px), breakpoint xl 1200px', () => {
    const guestCtx = loadPublicNavbarContext({ pathname: '/' });
    const guestHtml = guestCtx.BPMPPublicNavbar.buildHtml({ pathname: '/' });
    assert.ok(!guestHtml.includes('bpmp-pubnav-dot'), 'Titik pemisah di sebelah logo harus dihapus');
    assert.ok(guestHtml.includes('Beranda'), 'Menu Beranda wajib ada');
    assert.ok(!guestHtml.includes('Layar QR Aula'), 'Tamu tidak boleh melihat Layar QR Aula');
    assert.ok(!guestHtml.includes('Dashboard Kepegawaian'), 'Tamu tidak boleh melihat Dashboard Kepegawaian');

    const empCtx = loadPublicNavbarContext({
      pathname: '/pegawai',
      localStorageData: {
        bpmp_auth_user: JSON.stringify({ nip: '199508232024011001', name: 'ASN Biasa' })
      }
    });
    const empHtml = empCtx.BPMPPublicNavbar.buildHtml({ pathname: '/pegawai' });
    assert.ok(!empHtml.includes('Layar QR Aula'), 'ASN biasa tidak boleh melihat Layar QR Aula');
    assert.ok(!empHtml.includes('Dashboard Kepegawaian'), 'ASN biasa tidak boleh melihat Dashboard Kepegawaian');
    assert.ok(empHtml.includes('Pegawai ASN'), 'Peran kecil Pegawai ASN harus tampil');

    const admCtx = loadPublicNavbarContext({
      pathname: '/admin',
      localStorageData: {
        adminToken: 'tok-123',
        adminUser: JSON.stringify({ username: 'admin', name: 'Bagian Kepegawaian BPMP Provinsi Sulawesi Tenggara', role: 'kepegawaian' })
      }
    });
    const admHtml = admCtx.BPMPPublicNavbar.buildHtml({ pathname: '/admin' });
    assert.ok(admHtml.includes('Layar QR Aula') && admHtml.includes('href="/proyektor"'));
    assert.ok(admHtml.includes('Dashboard Kepegawaian'));
    assert.ok(admHtml.includes('bpmp-pubnav-user-role') && admHtml.includes('Bagian Kepegawaian'));

    const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'navbar-public.css'), 'utf8');
    assert.ok(css.includes('min-width: 1200px'), 'Breakpoint collapse harus xl (1200px)');
    assert.ok(css.includes('max-width: 220px') && css.includes('text-overflow: ellipsis'), 'Nama akun max 220px + ellipsis satu baris');
    assert.ok(css.includes('min-width: 0'), 'Elemen flex wajib memakai min-width: 0');
    assert.ok(css.includes('#FFFFFF') && css.includes('#0A2240') && css.includes('#F2A900'), 'Navbar terang putih + navy #0A2240 + garis emas #F2A900 harus terdefinisi');
  });

  await t.test('8. Beranda peka peran, satu tombol utama + tautan sekunder, Kegiatan Aktif dinamis, tanpa 4 JP / 104 ASN statis', () => {
    const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
    assert.ok(!indexHtml.includes('4 JP'), 'Beranda tidak boleh berisi angka statis 4 JP');
    assert.ok(!indexHtml.includes('Bobot Kegiatan Aktif'), 'Bobot JP statis di beranda harus dihapus');
    assert.ok(!indexHtml.includes('104 Pegawai ASN'), 'Beranda tidak boleh berisi angka statis 104 Pegawai ASN');
    assert.ok(!indexHtml.includes('Layar Aula Proyektor'), 'Beranda tidak boleh memakai tautan Layar Aula Proyektor publik');
    assert.ok(!indexHtml.includes('/proyektor'), 'Beranda tidak boleh memiliki tautan ke /proyektor');
    assert.ok(indexHtml.includes('/api/public/summary'), 'Beranda harus memeriksa ringkasan dinamis server');
    assert.ok(indexHtml.includes('Kegiatan Aktif:'), 'Beranda harus menampilkan Kegiatan Aktif dinamis');
    assert.ok(indexHtml.includes('Buka Dashboard Kepegawaian'));
    assert.ok(indexHtml.includes('Buka Portal Mandiri Pegawai (ASN)'));
  });
});
