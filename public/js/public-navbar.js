/**
 * BPMP Senin Berseri — Partial Navbar Dua Tingkat (Publik & Portal ASN)
 * Tingkat 1 (#0A2240, min 72px): [Logo + Nama Instansi] .... [A- A A+] [Butuh bantuan?] [Nama + Peran] [Keluar] (atau [Admin])
 * Tingkat 2 (#11458A, min 52px): [Beranda] [Portal ASN] [Cek Sertifikat] (+ Layar QR Aula & Dashboard Kepegawaian khusus admin)
 * Breakpoint collapse: xl (< 1200px)
 */
(function (window, document) {
  'use strict';

  function esc(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeReadStorage(key) {
    try {
      return window.localStorage.getItem(key) || window.sessionStorage.getItem(key);
    } catch (_) {
      return null;
    }
  }

  function safeParseJson(raw) {
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch (_) {
      return null;
    }
  }

  function getActiveRouteFlags(pathname) {
    const raw = String(pathname || window.location.pathname || '/').toLowerCase();
    const p = raw.length > 1 && raw.endsWith('/') ? raw.slice(0, -1) : raw;
    const isHome = p === '' || p === '/' || p === '/index.html';
    const isPortal = p.startsWith('/portal') || p.startsWith('/login') || p.startsWith('/pegawai') || p.startsWith('/peserta');
    const isSertifikat = p.startsWith('/sertifikat') || p.startsWith('/verify') || p.startsWith('/cek-sertifikat');
    const isProjector = p.startsWith('/proyektor') || p.startsWith('/qr');
    const isDashboard = (p === '/admin' || p.startsWith('/admin/') || p.startsWith('/superadmin')) && !p.startsWith('/admin/login');
    return { isHome, isPortal, isSertifikat, isProjector, isDashboard };
  }

  function getCurrentSessionUser() {
    // 1. Cek sesi Admin / Superadmin / Kepegawaian
    const adminToken = safeReadStorage('adminToken');
    const adminUser = safeParseJson(safeReadStorage('adminUser'));
    if (adminToken && adminUser && (adminUser.name || adminUser.username)) {
      const role = String(adminUser.peran || adminUser.role || '').toLowerCase();
      const isSuper = role === 'superadmin' || String(adminUser.username || '').toLowerCase() === 'superadmin';
      return {
        kind: 'admin',
        role: isSuper ? 'superadmin' : 'kepegawaian',
        roleLabel: isSuper ? 'Superadmin' : 'Bagian Kepegawaian',
        name: adminUser.name || adminUser.username,
        href: isSuper ? '/superadmin' : '/admin'
      };
    }

    // 2. Cek sesi Pegawai (ASN)
    const empUser = safeParseJson(safeReadStorage('bpmp_auth_user'));
    const empNip = safeReadStorage('bpmp_auth_nip');
    if (empUser && (empUser.name || empUser.nip || empNip)) {
      return {
        kind: 'pegawai',
        role: 'pegawai',
        roleLabel: 'Pegawai ASN',
        name: empUser.name || empUser.nip || empNip,
        href: '/pegawai'
      };
    }
    return null;
  }

  function getCurrentFontLevel() {
    if (window.BPMPComponents && typeof window.BPMPComponents.getFontScale === 'function') {
      const val = window.BPMPComponents.getFontScale();
      return ['sm', 'md', 'lg'].includes(val) ? val : 'md';
    }
    try {
      const saved = window.localStorage.getItem('bpmp_font_scale_last');
      if (['sm', 'md', 'lg'].includes(saved)) return saved;
    } catch (_) {}
    return 'md';
  }

  function applyFontLevel(level) {
    const target = ['sm', 'md', 'lg'].includes(level) ? level : 'md';
    if (window.BPMPComponents && typeof window.BPMPComponents.setFontScale === 'function') {
      window.BPMPComponents.setFontScale(target);
      return;
    }
    document.documentElement.setAttribute('data-bpmp-font', target);
    try {
      window.localStorage.setItem('bpmp_font_scale_last', target);
    } catch (_) {}
    document.querySelectorAll('[data-bpmp-font-btn]').forEach(btn => {
      const active = btn.getAttribute('data-bpmp-font-btn') === target;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function triggerHelpModal() {
    if (window.BPMPComponents && typeof window.BPMPComponents.openHelpModal === 'function') {
      window.BPMPComponents.openHelpModal();
      return;
    }
    window.location.href = '/login';
  }

  async function handleAccountLogout(kind) {
    if (kind === 'admin') {
      try {
        window.localStorage.removeItem('adminToken');
        window.localStorage.removeItem('adminUser');
        window.sessionStorage.removeItem('adminToken');
        window.sessionStorage.removeItem('adminUser');
      } catch (_) {}
      try {
        await fetch('/api/auth/admin-logout', { method: 'POST' });
      } catch (_) {}
      window.dispatchEvent(new CustomEvent('bpmp:userChanged'));
      window.location.href = '/admin/login';
      return;
    }

    if (typeof window.handleLogout === 'function') {
      window.handleLogout();
      renderPublicNavbar();
      return;
    }

    try {
      window.localStorage.removeItem('bpmp_auth_nip');
      window.localStorage.removeItem('bpmp_auth_user');
      window.sessionStorage.removeItem('bpmp_auth_user');
    } catch (_) {}
    window.dispatchEvent(new CustomEvent('bpmp:userChanged'));
    window.location.href = '/login';
  }

  function renderNavItem(href, iconClass, label, isActive) {
    return `
              <li>
                <a href="${esc(href)}"
                   class="bpmp-pubnav-link ${isActive ? 'active' : ''}"
                   ${isActive ? 'aria-current="page"' : ''}>
                  <i class="ti ${esc(iconClass)}" aria-hidden="true"></i>
                  <span>${esc(label)}</span>
                </a>
              </li>`;
  }

  function buildPublicNavbarHtml(opts = {}) {
    const routes = getActiveRouteFlags(opts.pathname);
    const fontLevel = getCurrentFontLevel();
    const user = getCurrentSessionUser();
    const portalHref = user && user.kind === 'pegawai' ? '/pegawai' : '/login';
    const isAdminUser = Boolean(user && user.kind === 'admin');
    const dashboardHref = isAdminUser ? user.href : '/admin';

    const menuItemsHtml = [
      renderNavItem('/', 'ti-home', 'Beranda', routes.isHome),
      renderNavItem(portalHref, 'ti-id-badge', 'Portal ASN', routes.isPortal),
      renderNavItem('/sertifikat', 'ti-certificate', 'Cek Sertifikat', routes.isSertifikat),
      isAdminUser ? renderNavItem('/proyektor', 'ti-qrcode', 'Layar QR Aula', routes.isProjector) : '',
      isAdminUser ? renderNavItem(dashboardHref, 'ti-dashboard', 'Dashboard Kepegawaian', routes.isDashboard) : ''
    ].join('');

    const accountHtml = user
      ? `
        <a href="${esc(user.href)}" class="bpmp-pubnav-user-link" title="${esc(user.name)} (${esc(user.roleLabel)})">
          <i class="ti ti-user-check" aria-hidden="true"></i>
          <span class="bpmp-pubnav-user-meta">
            <span class="bpmp-pubnav-user-name">${esc(user.name)}</span>
            <span class="bpmp-pubnav-user-role">${esc(user.roleLabel)}</span>
          </span>
        </a>
        <button type="button" class="bpmp-pubnav-logout-btn" data-bpmp-pubnav-logout="${esc(user.kind)}" aria-label="Keluar dari akun ${esc(user.name)}">
          <i class="ti ti-logout" aria-hidden="true"></i>
          <span>Keluar</span>
        </button>
      `
      : `
        <a href="/admin/login" class="bpmp-pubnav-admin-link">
          <i class="ti ti-lock" aria-hidden="true"></i>
          <span>Admin</span>
        </a>
      `;

    return `
      <header class="bpmp-pubnav d-print-none" role="banner">
        <nav class="bpmp-pubnav-nav" aria-label="Navigasi utama">
          <div class="bpmp-pubnav-top-wrap">
            <a href="/" class="bpmp-pubnav-brand">
              <img src="/icons/tutwurihandayani.png" alt="Logo Kemendikdasmen" class="bpmp-pubnav-logo">
              <div class="bpmp-pubnav-brand-text">
                <span class="bpmp-pubnav-brand-title">Kemendikdasmen</span>
                <span class="bpmp-pubnav-brand-sub">BPMP Provinsi Sulawesi Tenggara</span>
              </div>
            </a>

            <button type="button"
                    class="bpmp-pubnav-toggler"
                    id="bpmpPubNavToggler"
                    aria-expanded="false"
                    aria-controls="bpmpPubNavMenu"
                    aria-label="Buka atau tutup menu navigasi">
              <i class="ti ti-menu-2" aria-hidden="true"></i>
              <span>Menu</span>
            </button>
          </div>

          <div class="bpmp-pubnav-collapse" id="bpmpPubNavMenu">
            <div class="bpmp-pubnav-tier2">
              <div class="container-xl">
                <ul class="bpmp-pubnav-links">
                  ${menuItemsHtml}
                </ul>
              </div>
            </div>

            <div class="bpmp-pubnav-tools" data-bpmp-a11y-mounted="true">
              <div class="bpmp-pubnav-font-group" role="group" aria-label="Pengaturan ukuran huruf">
                <button type="button"
                        class="bpmp-font-btn ${fontLevel === 'sm' ? 'active' : ''}"
                        data-bpmp-font-btn="sm"
                        aria-pressed="${fontLevel === 'sm' ? 'true' : 'false'}"
                        aria-label="Huruf kecil"
                        title="Huruf kecil (16px)">A-</button>
                <button type="button"
                        class="bpmp-font-btn ${fontLevel === 'md' ? 'active' : ''}"
                        data-bpmp-font-btn="md"
                        aria-pressed="${fontLevel === 'md' ? 'true' : 'false'}"
                        aria-label="Huruf normal"
                        title="Huruf normal (18px)">A</button>
                <button type="button"
                        class="bpmp-font-btn ${fontLevel === 'lg' ? 'active' : ''}"
                        data-bpmp-font-btn="lg"
                        aria-pressed="${fontLevel === 'lg' ? 'true' : 'false'}"
                        aria-label="Huruf besar"
                        title="Huruf besar (21px)">A+</button>
              </div>

              <button type="button" class="bpmp-pubnav-help-btn" data-bpmp-pubnav-help="true">
                <i class="ti ti-help-circle" aria-hidden="true"></i>
                <span>Butuh bantuan?</span>
              </button>

              <div class="bpmp-pubnav-account">
                ${accountHtml}
              </div>
            </div>
          </div>
        </nav>
      </header>
    `;
  }

  function bindPublicNavbarEvents(root) {
    if (!root) return;

    const toggler = root.querySelector('#bpmpPubNavToggler');
    const menu = root.querySelector('#bpmpPubNavMenu');
    if (toggler && menu) {
      toggler.addEventListener('click', () => {
        const nextOpen = !menu.classList.contains('is-open');
        menu.classList.toggle('is-open', nextOpen);
        toggler.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
        const icon = toggler.querySelector('i');
        if (icon) {
          icon.className = nextOpen ? 'ti ti-x' : 'ti ti-menu-2';
        }
      });
    }

    root.querySelectorAll('[data-bpmp-font-btn]').forEach(btn => {
      btn.addEventListener('click', () => {
        applyFontLevel(btn.getAttribute('data-bpmp-font-btn'));
      });
    });

    const helpBtn = root.querySelector('[data-bpmp-pubnav-help]');
    if (helpBtn) {
      helpBtn.addEventListener('click', triggerHelpModal);
    }

    const logoutBtn = root.querySelector('[data-bpmp-pubnav-logout]');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', () => {
        handleAccountLogout(logoutBtn.getAttribute('data-bpmp-pubnav-logout'));
      });
    }
  }

  function renderPublicNavbar(targetId = 'bpmp-public-navbar') {
    const mount = document.getElementById(targetId);
    if (!mount) return;
    document.querySelectorAll('.bpmp-floating-a11y-bar').forEach(el => el.remove());
    mount.innerHTML = buildPublicNavbarHtml();
    bindPublicNavbarEvents(mount);
    applyFontLevel(getCurrentFontLevel());
  }

  window.BPMPPublicNavbar = {
    buildHtml: buildPublicNavbarHtml,
    bindEvents: bindPublicNavbarEvents,
    render: renderPublicNavbar,
    getActiveRouteFlags,
    getCurrentSessionUser
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => renderPublicNavbar());
  } else {
    renderPublicNavbar();
  }

  window.addEventListener('bpmp:userChanged', () => renderPublicNavbar());
  window.addEventListener('storage', (ev) => {
    if (!ev.key || /adminToken|adminUser|bpmp_auth|bpmp_font_scale/.test(ev.key)) {
      renderPublicNavbar();
    }
  });
})(window, document);
