/**
 * BPMP Senin Berseri — Shared Layout System (Tabler Vertical Layout — Light Theme)
 * Satu konfigurasi menu terpusat untuk semua peran (Superadmin, Kepegawaian, ASN).
 */

if (typeof window !== 'undefined') {
  window.bootstrap = window.bootstrap || window.tabler?.bootstrap || window.tabler || {};
  if (!window.bootstrap.Modal && window.tabler?.Modal) {
    window.bootstrap.Modal = window.tabler.Modal;
  }
}

// XSS Sanitizer universal
function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
window.escapeHtml = escapeHtml;

const BPMPLayout = {
  // Master menu items definition (Sidebar terpisah ketat: fitur Superadmin hanya untuk Superadmin, fitur Kepegawaian hanya untuk Kepegawaian)
  menuItems: [
    // 0. KONSOL SUPERADMIN (Eksklusif Superadmin)
    {
      id: 'superadmin-summary',
      label: 'Ringkasan Superadmin',
      shortLabel: 'Ringkasan',
      href: '/superadmin#dashboard',
      onclick: "BPMPLayout.navigateSuperadminSection(event, 'dashboard')",
      icon: 'ti-shield-lock',
      group: 'KONSOL SUPERADMIN',
      roles: ['superadmin']
    },
    {
      id: 'superadmin-employees',
      label: 'Kelola Pengguna (ASN)',
      shortLabel: 'Pengguna',
      href: '/superadmin#employees',
      onclick: "BPMPLayout.navigateSuperadminSection(event, 'employees')",
      icon: 'ti-address-book',
      group: 'KONSOL SUPERADMIN',
      roles: ['superadmin']
    },
    {
      id: 'pengguna',
      label: 'Kelola Akun Admin',
      shortLabel: 'Admin',
      href: '/superadmin#admins',
      onclick: 'BPMPLayout.openAdminAccountManager(event)',
      icon: 'ti-users',
      group: 'KONSOL SUPERADMIN',
      roles: ['superadmin']
    },
    {
      id: 'superadmin-events',
      label: 'Agenda Pelatihan',
      shortLabel: 'Kegiatan',
      href: '/superadmin#events',
      onclick: "BPMPLayout.navigateSuperadminSection(event, 'events')",
      icon: 'ti-calendar-event',
      group: 'KONSOL SUPERADMIN',
      roles: ['superadmin']
    },
    {
      id: 'superadmin-certificates',
      label: 'Daftar Sertifikat',
      shortLabel: 'Sertifikat',
      href: '/superadmin#certificates',
      onclick: "BPMPLayout.navigateSuperadminSection(event, 'certificates')",
      icon: 'ti-certificate',
      group: 'KONSOL SUPERADMIN',
      roles: ['superadmin']
    },
    {
      id: 'superadmin-lpti',
      label: 'Verifikasi LPTI',
      shortLabel: 'LPTI',
      href: '/superadmin#lpti',
      onclick: "BPMPLayout.navigateSuperadminSection(event, 'lpti')",
      icon: 'ti-file-check',
      group: 'KONSOL SUPERADMIN',
      roles: ['superadmin'],
      badgeKey: 'lptiPending'
    },

    // 1. KEAMANAN & SISTEM (Eksklusif Superadmin)
    {
      id: 'superadmin-crypto',
      label: 'Keamanan Kriptografi (ECDSA)',
      shortLabel: 'Kripto',
      href: '/superadmin#crypto',
      onclick: "BPMPLayout.navigateSuperadminSection(event, 'crypto')",
      icon: 'ti-key',
      group: 'KEAMANAN & SISTEM',
      roles: ['superadmin']
    },
    {
      id: 'superadmin-maintenance',
      label: 'Basis Data & Backup',
      shortLabel: 'Backup',
      href: '/superadmin#maintenance',
      onclick: "BPMPLayout.navigateSuperadminSection(event, 'maintenance')",
      icon: 'ti-database-cog',
      group: 'KEAMANAN & SISTEM',
      roles: ['superadmin']
    },
    {
      id: 'audit-log',
      label: 'Log Aktivitas',
      shortLabel: 'Log',
      href: '/admin/audit-log',
      icon: 'ti-history',
      group: 'KEAMANAN & SISTEM',
      roles: ['superadmin']
    },

    // 2. MENU UTAMA KEPEGAWAIAN (Khusus Bagian Kepegawaian)
    {
      id: 'ringkasan',
      label: 'Beranda',
      shortLabel: 'Beranda',
      href: '/admin',
      icon: 'ti-home',
      group: 'MENU UTAMA',
      roles: ['kepegawaian', 'admin']
    },
    {
      id: 'kegiatan',
      label: 'Kegiatan',
      shortLabel: 'Kegiatan',
      href: '/admin/kegiatan',
      icon: 'ti-calendar-event',
      group: 'MENU UTAMA',
      roles: ['kepegawaian', 'admin']
    },
    {
      id: 'rekap-presensi',
      label: 'Rekap Presensi',
      shortLabel: 'Rekap',
      href: '/admin/rekap-presensi',
      icon: 'ti-clipboard-check',
      group: 'MENU UTAMA',
      roles: ['kepegawaian', 'admin']
    },
    {
      id: 'verifikasi-lpti',
      label: 'Verifikasi LPTI',
      shortLabel: 'LPTI',
      href: '/admin/verifikasi-lpti',
      icon: 'ti-file-check',
      group: 'MENU UTAMA',
      roles: ['kepegawaian', 'admin'],
      badgeKey: 'lptiPending'
    },
    {
      id: 'desain-sertifikat',
      label: 'Desain Sertifikat',
      shortLabel: 'Desain',
      href: '/admin#template',
      onclick: 'BPMPLayout.openTemplateModal(event)',
      icon: 'ti-palette',
      group: 'MENU UTAMA',
      roles: ['kepegawaian', 'admin']
    },
    {
      id: 'layar-aula',
      label: 'Layar QR Aula',
      shortLabel: 'QR Aula',
      href: '/proyektor',
      icon: 'ti-qrcode',
      group: 'MENU UTAMA',
      roles: ['kepegawaian', 'admin'],
      target: '_blank'
    }
  ],

  // Cache events & pending counts
  cachedEvents: [],
  lptiPendingCount: 0,
  showArchivedEvents: false,
  clockTimer: null,

  /**
   * Dapatkan user yang sedang aktif
   */
  getCurrentUser() {
    try {
      const raw = localStorage.getItem('adminUser') || sessionStorage.getItem('adminUser');
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return null;
  },

  /**
   * Dapatkan peran pengguna (superadmin / kepegawaian)
   */
  getUserRole() {
    const user = this.getCurrentUser();
    if (!user) return 'kepegawaian';
    const role = (user.peran || user.role || '').toLowerCase();
    if (role === 'superadmin' || user.username === 'superadmin') return 'superadmin';
    return 'kepegawaian';
  },

  /**
   * Toggle Sidebar Collapsed Mode (260px <-> 72px icon mode)
   */
  toggleSidebarCollapse() {
    const isCollapsed = document.body.classList.toggle('sidebar-collapsed');
    localStorage.setItem('bpmp_sidebar_collapsed', isCollapsed ? 'true' : 'false');
    const icon = document.getElementById('btnToggleCollapseIcon');
    if (icon) {
      icon.className = isCollapsed ? 'ti ti-layout-sidebar-left-expand fs-3' : 'ti ti-layout-sidebar-left-collapse fs-3';
    }
  },

  /**
   * Toggle Drawer Sidebar pada layar < 1200px atau saat ukuran huruf A+ dipilih
   */
  toggleSidebarDrawer(forceOpen) {
    const isOpen = typeof forceOpen === 'boolean'
      ? forceOpen
      : !document.body.classList.contains('bpmp-drawer-open');
    document.body.classList.toggle('bpmp-drawer-open', isOpen);
    const backdrop = document.getElementById('bpmpSidebarBackdrop');
    if (backdrop) backdrop.classList.toggle('is-open', isOpen);
    const btn = document.getElementById('btnDrawerMenuToggle');
    if (btn) btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  },

  /**
   * Render Pemilih Kegiatan Utama di Header Konten (tidak di sidebar)
   */
  renderMainEventBar() {
    return `
      <section id="bpmpMainEventBar" class="bpmp-event-bar mb-3 d-print-none" aria-label="Pemilih kegiatan aktif">
        <div class="row g-3 align-items-end">
          <div class="col-12 col-xl-8">
            <label for="sidebarGlobalEventSelect" class="form-label mb-1">
              <i class="ti ti-calendar-event me-1" aria-hidden="true"></i>
              Kegiatan Aktif
            </label>
            <select id="sidebarGlobalEventSelect"
                    class="form-select bpmp-event-bar-select"
                    onchange="BPMPLayout.onGlobalEventChange(this.value)">
              <option value="">Memuat kegiatan...</option>
            </select>
            <div id="bpmpSelectedEventFullTitle" class="bpmp-event-full-title mt-2">
              Memuat judul kegiatan...
            </div>
          </div>
          <div class="col-12 col-xl-4 d-flex align-items-center justify-content-xl-end">
            <label class="bpmp-event-archive-toggle form-check mb-0" for="chkShowArchivedEvents">
              <input class="form-check-input"
                     type="checkbox"
                     id="chkShowArchivedEvents"
                     onchange="BPMPLayout.toggleArchivedEvents(this.checked)">
              <span class="form-check-label">Tampilkan kegiatan yang sudah selesai</span>
            </label>
          </div>
        </div>
      </section>
    `;
  },

  /**
   * Render Sidebar Tabler Vertical Layout (Kerangka Terang: Putih #FFFFFF, Border #C0C0C0, 17rem)
   */
  renderSidebar(opts = {}) {
    const user = opts.user || this.getCurrentUser() || {};
    const role = (opts.role || this.getUserRole()).toLowerCase();
    const isSuper = role === 'superadmin';
    const activeMenu = opts.activeMenu || '';

    const allowedItems = this.menuItems.filter(item => item.roles.includes(role));

    const groupLabels = {
      'KONSOL SUPERADMIN': 'Konsol Superadmin',
      'KEAMANAN & SISTEM': 'Keamanan & Sistem',
      'MENU UTAMA': 'Menu Utama'
    };
    const groups = ['KONSOL SUPERADMIN', 'KEAMANAN & SISTEM', 'MENU UTAMA'];
    let menuHtml = '';

    groups.forEach(groupName => {
      const groupItems = allowedItems.filter(item => item.group === groupName);
      if (groupItems.length === 0) return;

      menuHtml += `
        <li class="nav-item-header bpmp-group-title">
          ${groupLabels[groupName] || groupName}
        </li>
      `;

      groupItems.forEach(item => {
        const isActive = item.id === activeMenu;
        const activeClass = isActive ? 'active' : '';
        const ariaCurrent = isActive ? 'aria-current="page"' : '';
        const targetAttr = item.target ? `target="${item.target}" rel="noopener noreferrer"` : '';
        const onclickAttr = item.onclick ? `onclick="${item.onclick}"` : '';
        const displayLabel = isSuper && item.superLabel ? item.superLabel : item.label;

        let badgeHtml = '';
        if (item.badgeKey === 'lptiPending') {
          const hasPending = Number(this.lptiPendingCount) > 0;
          badgeHtml = `<span id="sidebarBadgeLptiPending" class="badge ms-auto rounded-pill ${hasPending ? '' : 'd-none'}" style="background-color: #F2A900; color: #121212; font-weight: 700; font-variant-numeric: tabular-nums;">${hasPending ? this.lptiPendingCount : ''}</span>`;
        }

        menuHtml += `
          <li class="nav-item">
            <a class="bpmp-nav-link ${activeClass}" data-menu-id="${item.id}" ${ariaCurrent} href="${item.href}" ${targetAttr} ${onclickAttr}>
              <span class="nav-link-icon d-inline-block me-2">
                <i class="ti ${item.icon}" aria-hidden="true"></i>
              </span>
              <span class="nav-link-title">${displayLabel}</span>
              ${badgeHtml}
            </a>
          </li>
        `;
      });
    });

    const displayName = user.name || (isSuper ? 'Super Administrator' : 'Staf Kepegawaian');
    const initial = (displayName || 'A').charAt(0).toUpperCase();
    const roleLabel = isSuper ? 'Super Administrator' : 'Bagian Kepegawaian';
    const homeHref = isSuper ? '/superadmin' : '/admin';

    return `
      <aside class="navbar navbar-vertical navbar-expand-xl d-print-none" id="sidebarMenu" aria-label="Navigasi panel kepegawaian">
        <div class="container-fluid px-0 h-100 d-flex flex-column">

          <!-- Bar Tutup Drawer (< 1200px atau A+) -->
          <div class="bpmp-drawer-close-row d-flex justify-content-between align-items-center px-3 py-2 border-bottom">
            <span class="fw-bold" style="color: #0A2240;">Menu Navigasi</span>
            <button class="btn btn-outline-secondary btn-sm" type="button" onclick="BPMPLayout.toggleSidebarDrawer(false)" aria-label="Tutup Menu Navigasi">
              <i class="ti ti-x" aria-hidden="true"></i>
              <span>Tutup</span>
            </button>
          </div>

          <!-- Brand Logo & Instansi (#FFFFFF + #0A2240) -->
          <div class="navbar-brand px-3 py-3 d-flex align-items-center justify-content-between">
            <a href="${homeHref}" class="d-flex align-items-center text-decoration-none">
              <img src="/icons/tutwurihandayani.png" alt="Logo Kemendikdasmen" width="40" height="40" class="me-2 flex-shrink-0" style="object-fit: contain; background-color: #FFFFFF; border-radius: 6px; padding: 2px;">
              <div class="brand-text-hide d-flex flex-column text-start lh-sm">
                <span class="fw-bold" style="font-size: 1.05rem; color: #0A2240;">Kemendikdasmen</span>
                <span class="fw-semibold" style="font-size: 0.9rem; color: #404040;">BPMP Sultra</span>
              </div>
            </a>
          </div>

          <!-- Menu Items -->
          <div class="flex-grow-1 d-flex flex-column" id="sidebar-menu">
            <ul class="navbar-nav pt-2 w-100 flex-grow-1 overflow-y-auto">
              ${menuHtml}
            </ul>

            <!-- Sidebar Footer -->
            <div class="sidebar-footer mt-auto p-3 border-top w-100">
              <div class="d-flex align-items-start gap-2 mb-3">
                <span class="avatar avatar-sm fw-bold flex-shrink-0" style="background-color: #EBF4FC; color: #0A2240; border: 1px solid #C0C0C0;" id="sidebarUserAvatar">${initial}</span>
                <div class="sidebar-user-details flex-grow-1" style="min-width: 0;">
                  <div class="fw-bold" id="sidebarUserName" title="${escapeHtml(displayName)}">${escapeHtml(displayName)}</div>
                  <div id="sidebarUserRoleDisplay">${roleLabel}</div>
                </div>
              </div>
              <div class="sidebar-user-details d-flex flex-column gap-2 pt-2 border-top">
                <div class="small fw-semibold px-2 py-1 rounded text-center" style="background-color: #EBF4FC; color: #0A2240; border: 1px solid #C0C0C0; font-variant-numeric: tabular-nums;" data-bpmp-session-badge="true" id="sidebarSessionMinutesBadge">
                  Sesi: 43.200 menit
                </div>
                ${isSuper ? `
                  <a href="javascript:void(0)" onclick="BPMPLayout.openSettingsModal()" class="btn btn-outline-secondary w-100 d-inline-flex align-items-center justify-content-center gap-2">
                    <i class="ti ti-settings" aria-hidden="true"></i>
                    <span>Pengaturan</span>
                  </a>
                ` : ''}
                <button type="button" onclick="handleLogout()" class="btn bpmp-sidebar-logout-btn w-100 d-inline-flex align-items-center justify-content-center gap-2">
                  <i class="ti ti-logout" aria-hidden="true"></i>
                  <span>Keluar</span>
                </button>
              </div>
            </div>
          </div>

        </div>
      </aside>
    `;
  },

  /**
   * Render Satu Header Terang (Putih #FFFFFF, Garis Emas #F2A900 3px)
   */
  renderSlimHeader(opts = {}) {
    const role = (opts.role || this.getUserRole()).toLowerCase();
    const isSuper = role === 'superadmin';
    const subtitle = opts.breadcrumb || (isSuper ? 'BPMP Sultra • Superadmin' : 'BPMP Sultra • Bagian Kepegawaian');
    const pageTitle = opts.title || 'Dashboard';
    const actionButton = opts.actionButton || '';

    return `
      <header class="navbar navbar-expand-md d-print-none sticky-top bpmp-navbar py-2 px-3" id="slimHeader" style="z-index: 1020;">
        <div class="container-fluid px-0 d-flex align-items-center justify-content-between gap-2 flex-wrap">

          <!-- Sisi Kiri: Tombol Menu (Layar Sempit / A+), Collapse Desktop, Judul Halaman -->
          <div class="d-flex align-items-center gap-2" style="min-width: 0;">
            <button type="button"
                    id="btnDrawerMenuToggle"
                    class="btn bpmp-drawer-toggle-btn d-inline-flex align-items-center gap-2"
                    onclick="BPMPLayout.toggleSidebarDrawer()"
                    aria-controls="sidebarMenu"
                    aria-expanded="false"
                    aria-label="Buka atau tutup menu navigasi">
              <i class="ti ti-menu-2" aria-hidden="true"></i>
              <span>Menu</span>
            </button>

            <button class="btn bpmp-sidebar-collapse-btn btn-icon d-none d-xl-inline-flex"
                    type="button"
                    onclick="BPMPLayout.toggleSidebarCollapse()"
                    title="Kecilkan atau perluas sidebar"
                    aria-label="Kecilkan atau perluas sidebar">
              <i class="ti ti-layout-sidebar-left-collapse fs-3" id="btnToggleCollapseIcon" aria-hidden="true"></i>
            </button>

            <div style="min-width: 0;">
              <div class="fw-semibold" style="font-size: 0.9rem; color: #404040;">
                ${subtitle}
              </div>
              <h1 class="page-title fw-bold mb-0">
                ${pageTitle}
              </h1>
            </div>
          </div>

          <!-- Sisi Kanan: Ukuran Huruf A- A A+, Butuh Bantuan?, Jam WITA tabular-nums, Aksi Halaman -->
          <div class="d-flex align-items-center gap-2 flex-wrap justify-content-end">
            ${window.BPMPComponents ? window.BPMPComponents.renderA11yControlsHtml() : ''}

            <div id="topbarLiveClockBadge" class="badge px-3 py-2 d-none d-xl-inline-flex align-items-center gap-2" data-tabular="true">
              <i class="ti ti-clock" aria-hidden="true"></i>
              <span id="topbarLiveClockText">--:--:-- WITA</span>
            </div>

            ${actionButton}
          </div>

        </div>
      </header>
    `;
  },

  /**
   * Render Navbar Atas Resmi untuk Halaman Non-Admin (Pegawai / Publik)
   */
  renderPublicHeader(opts = {}) {
    if (window.BPMPPublicNavbar && typeof window.BPMPPublicNavbar.buildHtml === 'function') {
      return window.BPMPPublicNavbar.buildHtml(opts);
    }
    return `
      <header class="bpmp-pubnav d-print-none" role="banner">
        <nav class="container-xl bpmp-pubnav-inner" aria-label="Navigasi utama publik">
          <a href="/" class="bpmp-pubnav-brand">
            <img src="/icons/tutwurihandayani.png" alt="Logo Kemendikdasmen" class="bpmp-pubnav-logo">
            <div class="bpmp-pubnav-brand-text">
              <span class="bpmp-pubnav-brand-title">Kemendikdasmen</span>
              <span class="bpmp-pubnav-brand-sub">BPMP Provinsi Sulawesi Tenggara</span>
            </div>
          </a>
        </nav>
      </header>
    `;
  },

  /**
   * Render Standard Footer
   */
  renderFooter() {
    return `
      <footer class="footer footer-transparent d-print-none mt-auto py-3 border-top bg-white" style="border-color: #C0C0C0 !important; color: #404040;">
        <div class="container-xl">
          <div class="row text-center align-items-center flex-row-reverse gy-2">
            <div class="col-lg-auto ms-lg-auto d-flex align-items-center justify-content-center gap-3 flex-wrap">
              <button type="button" class="btn btn-sm btn-outline-primary bpmp-compact-btn fw-bold" onclick="window.BPMPComponents && BPMPComponents.openHelpModal()">
                <i class="ti ti-brand-whatsapp me-1"></i> Butuh bantuan?
              </button>
              <span class="small text-secondary">Kementerian Pendidikan Dasar dan Menengah &bull; BPMP Sulawesi Tenggara</span>
            </div>
            <div class="col-12 col-lg-auto mt-2 mt-lg-0">
              <span class="small text-secondary">
                <strong class="text-dark">Senin Berseri</strong> &copy; 2026 BPMP Sultra &bull; Presensi Aula, LPTI (${(window.BPMPComponents && window.BPMPComponents.LPTI_FULL_NAME) || 'Laporan Pengembangan Tindak Lanjut'}) &amp; E-Sertifikat ASN
              </span>
            </div>
          </div>
        </div>
      </footer>
    `;
  },

  /**
   * Pengaturan Modal (Kontak WhatsApp Bantuan + Pengaturan Cepat + Reset Data Superadmin)
   */
  renderSettingsModal(role = 'superadmin') {
    const isSuper = String(role || this.getUserRole()).toLowerCase() === 'superadmin';
    return `
      <div class="modal modal-blur fade" id="modalSystemSettings" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="modalSystemSettingsTitle">
        <div class="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable" role="document">
          <div class="modal-content">
            <div class="modal-header py-3 border-bottom" style="background-color: #0A2240; color: #FFFFFF; border-bottom: 3px solid #F2A900 !important;">
              <h4 class="modal-title fw-bold text-white mb-0" id="modalSystemSettingsTitle">
                <i class="ti ti-settings me-2" style="color: #FFCE47;"></i> Pengaturan Sistem &amp; Kontak Bantuan
              </h4>
              <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Tutup"></button>
            </div>
            <div class="modal-body p-4">
              <!-- Pengaturan Kontak WhatsApp Bantuan (untuk tombol Butuh bantuan?) -->
              <div class="card border mb-4">
                <div class="card-header bg-light py-2.5">
                  <h4 class="card-title mb-0 fw-bold text-dark">
                    <i class="ti ti-brand-whatsapp text-success me-1"></i> Kontak WhatsApp "Butuh bantuan?"
                  </h4>
                </div>
                <form id="formHelpContactSettings" onsubmit="BPMPLayout.saveHelpSettings(event)">
                  <div class="card-body p-3">
                    <p class="text-secondary mb-3">
                      Nomor dan keterangan di bawah ini ditampilkan saat pegawai atau admin menekan tombol <strong>Butuh bantuan?</strong> di halaman mana saja.
                    </p>
                    <div class="row g-3">
                      <div class="col-md-6">
                        <label for="inputWaHelpNumber" class="form-label required">Nomor WhatsApp Admin</label>
                        <input type="text" id="inputWaHelpNumber" class="form-control" placeholder="Contoh: 08114000000 atau 62811..." required>
                        <div class="form-hint">Masukkan nomor aktif WhatsApp petugas piket bantuan.</div>
                      </div>
                      <div class="col-md-6">
                        <label for="inputWaHelpName" class="form-label required">Nama / Unit Kontak</label>
                        <input type="text" id="inputWaHelpName" class="form-control" placeholder="Bagian Kepegawaian BPMP Sultra" required>
                      </div>
                      <div class="col-md-6">
                        <label for="inputWaHelpHours" class="form-label">Jam Layanan Bantuan</label>
                        <input type="text" id="inputWaHelpHours" class="form-control" placeholder="Senin - Jumat, 08.00 - 16.00 WITA">
                      </div>
                      <div class="col-md-6">
                        <label for="inputWaHelpNote" class="form-label">Pesan Singkat untuk Pengguna</label>
                        <input type="text" id="inputWaHelpNote" class="form-control" placeholder="Hubungi petugas bila mengalami kendala...">
                      </div>
                    </div>
                  </div>
                  <div class="card-footer bg-light py-2.5 d-flex justify-content-end">
                    <button type="submit" id="btnSaveHelpSettings" class="btn btn-primary fw-bold">
                      <i class="ti ti-device-floppy me-1"></i> Simpan Kontak Bantuan
                    </button>
                  </div>
                </form>
              </div>

              ${isSuper ? `
              <div class="mb-4">
                <label class="form-label fw-bold mb-2 text-dark">Tautan Cepat Pengaturan Superadmin</label>
                <div class="list-group list-group-flush border rounded">
                  <a href="/admin/kegiatan" class="list-group-item list-group-item-action d-flex align-items-center justify-content-between py-2.5">
                    <span><i class="ti ti-calendar-event me-2 text-primary"></i> Manajemen Kegiatan Pelatihan</span>
                    <i class="ti ti-chevron-right text-muted"></i>
                  </a>
                  <a href="javascript:void(0)" onclick="BPMPLayout.openTemplateModal()" class="list-group-item list-group-item-action d-flex align-items-center justify-content-between py-2.5">
                    <span><i class="ti ti-palette me-2 text-primary"></i> Katalog &amp; Template E-Sertifikat</span>
                    <i class="ti ti-chevron-right text-muted"></i>
                  </a>
                  <a href="/admin/audit-log" class="list-group-item list-group-item-action d-flex align-items-center justify-content-between py-2.5">
                    <span><i class="ti ti-history me-2 text-primary"></i> Log Aktivitas (Audit Trail)</span>
                    <i class="ti ti-chevron-right text-muted"></i>
                  </a>
                </div>
              </div>

              <!-- Bagian Reset Data Pengujian (Khusus Superadmin) -->
              <div class="card bg-danger-lt border-danger p-3 mt-3">
                <div class="d-flex align-items-center gap-2 mb-2">
                  <i class="ti ti-alert-triangle text-danger fs-2"></i>
                  <h4 class="text-danger fw-bold mb-0">Reset Data Presensi &amp; LPTI Pengujian</h4>
                </div>
                <p class="text-danger mb-2">
                  Tindakan ini akan mengosongkan riwayat presensi aula, berkas LPTI, dan nomor sertifikat pengujian. <strong>Data induk pegawai ASN BPMP tetap aman.</strong>
                </p>
                <div class="mb-3">
                  <label for="inputResetConfirmation" class="form-label fw-bold text-dark mb-1">
                    Ketik kata <span class="badge bg-danger text-white font-monospace">RESET</span> di kotak ini untuk mengaktifkan tombol:
                  </label>
                  <input type="text" id="inputResetConfirmation" class="form-control font-monospace text-uppercase" placeholder="Ketik RESET" oninput="BPMPLayout.checkResetInput(this.value)">
                </div>
                <button type="button" id="btnExecuteResetData" class="btn btn-danger w-100 fw-bold" disabled onclick="BPMPLayout.executeResetData()">
                  <i class="ti ti-trash me-1"></i> Reset Data Pengujian Sekarang
                </button>
              </div>
              ` : ''}
            </div>
            <div class="modal-footer p-3 bg-light">
              <button type="button" class="btn btn-outline-secondary fw-bold" data-bs-dismiss="modal">
                <i class="ti ti-arrow-left me-1"></i> Kembali
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  },

  /**
   * Modal Lookup Pegawai Cepat
   */
  renderLookupModal() {
    return `
      <div class="modal modal-blur fade" id="modalLookupPegawai" tabindex="-1" role="dialog" aria-hidden="true">
        <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable" role="document">
          <div class="modal-content">
            <div class="modal-header py-2.5">
              <h5 class="modal-title fw-bold text-primary">
                <i class="ti ti-user-search me-2"></i> Cari Riwayat Pegawai ASN
              </h5>
              <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Tutup"></button>
            </div>
            <div class="modal-body p-3">
              <div class="input-icon mb-3">
                <span class="input-icon-addon"><i class="ti ti-search"></i></span>
                <input type="text" id="inputSearchLookupPegawai" class="form-control" placeholder="Cari nama atau NIP pegawai..." oninput="BPMPLayout.filterLookupPegawai(this.value)">
              </div>
              <div id="lookupPegawaiList" class="list-group list-group-flush border rounded" style="max-height: 350px; overflow-y: auto;">
                <div class="p-3 text-center text-muted">Memuat daftar pegawai...</div>
              </div>
            </div>
            <div class="modal-footer py-2">
              <button type="button" class="btn btn-secondary btn-sm" data-bs-dismiss="modal">Tutup</button>
            </div>
          </div>
        </div>
      </div>
    `;
  },

  /**
   * Setup Real-Time Clock WITA
   */
  startClock() {
    const update = () => {
      const now = new Date();
      // Format Jam WITA (UTC+8)
      const options = {
        timeZone: 'Asia/Makassar',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
      };
      const timeStr = now.toLocaleTimeString('id-ID', options).replace(/\./g, ':');
      const dateStr = now.toLocaleDateString('id-ID', {
        timeZone: 'Asia/Makassar',
        weekday: 'short',
        day: 'numeric',
        month: 'short'
      });

      const clockEl = document.getElementById('topbarLiveClockText');
      if (clockEl) {
        clockEl.textContent = `${dateStr} • ${timeStr} WITA`;
      }
      const pageClock = document.getElementById('textLastUpdated') || document.getElementById('liveClockBadge');
      if (pageClock && pageClock.id === 'textLastUpdated') {
        pageClock.textContent = `${timeStr} WITA`;
      }
    };

    update();
    if (this.clockTimer) clearInterval(this.clockTimer);
    this.clockTimer = setInterval(update, 1000);
  },

  /**
   * Render Event Options pada dropdown berdasarkan status dan toggle arsip
   */
  renderEventOptions() {
    const select = document.getElementById('sidebarGlobalEventSelect');
    if (!select) return;

    select.innerHTML = '';
    const summaryEl = document.getElementById('bpmpSelectedEventFullTitle');
    if (this.cachedEvents.length === 0) {
      localStorage.removeItem('bpmp_selected_event_id');
      sessionStorage.removeItem('bpmp_selected_event_id');
      select.innerHTML = '<option value="">0 kegiatan tersedia</option>';
      if (summaryEl) summaryEl.textContent = '0 kegiatan terjadwal';
      return;
    }

    let displayList = this.cachedEvents;
    if (!this.showArchivedEvents) {
      displayList = this.cachedEvents.filter(e => e.status === 'aktif' || e.is_active || e.active || (e.status !== 'completed' && e.status !== 'arsip'));
      if (displayList.length === 0) {
        displayList = this.cachedEvents;
      }
    }

    const savedId = localStorage.getItem('bpmp_selected_event_id') || sessionStorage.getItem('bpmp_selected_event_id');
    let targetId = savedId;
    if (!targetId && displayList[0]) {
      targetId = String(displayList[0].id);
      localStorage.setItem('bpmp_selected_event_id', targetId);
      sessionStorage.setItem('bpmp_selected_event_id', targetId);
    }

    let selectedEventObj = null;
    displayList.forEach(ev => {
      const opt = document.createElement('option');
      opt.value = ev.id;
      const isActive = ev.status === 'aktif' || ev.is_active || ev.active;
      opt.textContent = `${isActive ? '[Aktif] ' : '[Selesai] '}${ev.title || ev.nama || 'Pelatihan'}`;
      if (String(ev.id) === String(targetId)) {
        opt.selected = true;
        selectedEventObj = ev;
      }
      select.appendChild(opt);
    });

    if (!selectedEventObj && displayList[0]) {
      selectedEventObj = displayList[0];
    }
    this.updateSelectedEventDisplay(selectedEventObj);
  },

  updateSelectedEventDisplay(evObj) {
    const summaryEl = document.getElementById('bpmpSelectedEventFullTitle');
    if (!summaryEl) return;
    if (!evObj) {
      summaryEl.textContent = 'Pilih kegiatan dari daftar di atas';
      return;
    }
    const title = evObj.title || evObj.nama || 'Kegiatan';
    const isActive = evObj.status === 'aktif' || evObj.is_active || evObj.active;
    const statusText = isActive ? 'Aktif' : 'Selesai';
    summaryEl.textContent = `${title} (${statusText})`;
  },

  /**
   * Toggle Tampilkan Arsip Kegiatan
   */
  toggleArchivedEvents(checked) {
    this.showArchivedEvents = Boolean(checked);
    localStorage.setItem('bpmp_show_archived', this.showArchivedEvents ? 'true' : 'false');
    this.renderEventOptions();
  },

  /**
   * Ambil dan Sinkronkan Event Aktif Global
   */
  async initGlobalEvents() {
    try {
      this.showArchivedEvents = localStorage.getItem('bpmp_show_archived') === 'true';
      const chk = document.getElementById('chkShowArchivedEvents');
      if (chk) chk.checked = this.showArchivedEvents;

      const res = await fetch('/api/event');
      const data = await res.json();
      if (!data.success) return;

      this.cachedEvents = data.events || [];
      this.renderEventOptions();
    } catch (e) {
      console.warn('Gagal memuat event global:', e);
    }
  },

  /**
   * Event Listener saat user ganti Event Aktif
   */
  onGlobalEventChange(eventId) {
    if (!eventId) return;
    localStorage.setItem('bpmp_selected_event_id', eventId);
    sessionStorage.setItem('bpmp_selected_event_id', eventId);

    const selectedObj = this.cachedEvents.find(ev => String(ev.id) === String(eventId));
    this.updateSelectedEventDisplay(selectedObj);

    window.dispatchEvent(new CustomEvent('bpmp:eventChanged', { detail: { eventId } }));

    const localSelect = document.getElementById('filterEventSelect') || document.getElementById('filterKegiatan');
    if (localSelect && localSelect.value !== eventId) {
      localSelect.value = eventId;
      localSelect.dispatchEvent(new Event('change'));
    }
  },

  /**
   * Cek pending LPTI untuk badge sidebar (hanya tampil bila nilainya > 0)
   */
  async updateLptiPendingCount() {
    try {
      const res = await fetch('/api/admin/verifikasi-lpti?status=perlu_dikurasi&limit=1');
      const data = await res.json();
      const pendingVal = typeof data.counts?.pending === 'number'
        ? data.counts.pending
        : (typeof data.total === 'number' ? data.total : null);
      if (data.success && pendingVal !== null) {
        this.lptiPendingCount = pendingVal;
        const badge = document.getElementById('sidebarBadgeLptiPending');
        if (badge) {
          badge.textContent = pendingVal > 0 ? pendingVal : '';
          badge.classList.toggle('d-none', pendingVal <= 0);
        }
        const mobileBadge = document.getElementById('bottomNavBadgeLptiPending');
        if (mobileBadge) {
          mobileBadge.textContent = pendingVal > 0 ? pendingVal : '';
          mobileBadge.classList.toggle('d-none', pendingVal <= 0);
        }
        const superBadge = document.getElementById('sideBadgePendingLpti');
        if (superBadge) {
          superBadge.textContent = pendingVal > 0 ? pendingVal : '';
          superBadge.classList.toggle('d-none', pendingVal <= 0);
        }
      }
    } catch (_) {}
  },

  /**
   * Navigasi Bawah Khusus HP (< 992px): 5 Menu Utama Kepegawaian
   */
  renderMobileBottomNav(opts = {}) {
    const role = (opts.role || this.getUserRole()).toLowerCase();
    const isSuper = role === 'superadmin';
    const activeMenu = opts.activeMenu === 'dashboard'
      ? (isSuper ? 'superadmin-summary' : 'ringkasan')
      : (opts.activeMenu || (isSuper ? 'superadmin-summary' : 'ringkasan'));

    const items = isSuper
      ? this.menuItems.filter(i => ['superadmin-summary', 'superadmin-employees', 'pengguna', 'superadmin-certificates', 'superadmin-crypto'].includes(i.id))
      : this.menuItems.filter(i => i.group === 'MENU UTAMA');

    return `
      <nav id="bpmpMobileBottomNav" class="bpmp-mobile-bottom-nav d-print-none" aria-label="${isSuper ? 'Menu Utama Superadmin' : 'Menu Utama Kepegawaian'}">
        ${items.map(item => {
          const isActive = item.id === activeMenu;
          const targetAttr = item.target ? `target="${item.target}" rel="noopener noreferrer"` : '';
          const onclickAttr = item.onclick ? `onclick="${item.onclick}"` : '';
          const badgeHtml = item.badgeKey === 'lptiPending'
            ? `<span id="bottomNavBadgeLptiPending" class="bpmp-bottom-nav-badge ${this.lptiPendingCount > 0 ? '' : 'd-none'}">${this.lptiPendingCount}</span>`
            : '';
          return `
            <a href="${item.href}" ${targetAttr} ${onclickAttr} class="bpmp-bottom-nav-item ${isActive ? 'active' : ''}" aria-current="${isActive ? 'page' : 'false'}">
              <i class="ti ${item.icon}"></i>
              <span>${item.shortLabel || item.label}</span>
              ${badgeHtml}
            </a>
          `;
        }).join('')}
      </nav>
    `;
  },

  /**
   * Open Settings Modal & muat pengaturan kontak WhatsApp terbaru
   */
  async openSettingsModal() {
    let el = document.getElementById('modalSystemSettings');
    if (!el) {
      document.body.insertAdjacentHTML('beforeend', this.renderSettingsModal(this.getUserRole()));
      el = document.getElementById('modalSystemSettings');
    }
    if (el) {
      const modal = new window.bootstrap.Modal(el);
      modal.show();
      try {
        const res = await fetch('/api/settings/public');
        const data = await res.json();
        if (data.success && data.settings) {
          const s = data.settings;
          const waEl = document.getElementById('inputWaHelpNumber');
          const nameEl = document.getElementById('inputWaHelpName');
          const hrsEl = document.getElementById('inputWaHelpHours');
          const noteEl = document.getElementById('inputWaHelpNote');
          if (waEl) waEl.value = s.whatsappNumber || '';
          if (nameEl) nameEl.value = s.contactName || '';
          if (hrsEl) hrsEl.value = s.serviceHours || '';
          if (noteEl) noteEl.value = s.helpNote || '';
        }
      } catch (_) {}
    }
  },

  async saveHelpSettings(e) {
    if (e) e.preventDefault();
    const btn = document.getElementById('btnSaveHelpSettings');
    const whatsappNumber = document.getElementById('inputWaHelpNumber')?.value.trim() || '';
    const contactName = document.getElementById('inputWaHelpName')?.value.trim() || '';
    const serviceHours = document.getElementById('inputWaHelpHours')?.value.trim() || '';
    const helpNote = document.getElementById('inputWaHelpNote')?.value.trim() || '';

    if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan...'; }
    try {
      const token = localStorage.getItem('adminToken') || sessionStorage.getItem('adminToken');
      const res = await fetch('/api/admin/settings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ whatsappNumber, contactName, serviceHours, helpNote })
      });
      const data = await res.json();
      if (data.success) {
        if (window.BPMPComponents) {
          window.BPMPComponents.cachedHelpSettings = data.settings;
          window.BPMPComponents.showToast(
            'Kontak WhatsApp bantuan berhasil disimpan.',
            'success',
            'Langkah berikutnya: Pengguna yang menekan tombol "Butuh bantuan?" akan langsung melihat nomor terbaru ini.'
          );
        }
      } else if (window.BPMPComponents) {
        window.BPMPComponents.showToast(data.message || 'Gagal menyimpan kontak bantuan.', 'error');
      }
    } catch (err) {
      if (window.BPMPComponents) {
        window.BPMPComponents.showToast('Koneksi gagal saat menyimpan pengaturan: ' + err.message, 'error');
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = '<i class="ti ti-device-floppy me-1"></i> Simpan Kontak Bantuan';
      }
    }
  },

  /**
   * Open Template Modal
   */
  openTemplateModal(event) {
    if (typeof window.openTemplateManagerModal === 'function') {
      if (event) event.preventDefault();
      this.toggleSidebarDrawer(false);
      this.setActiveMenu('desain-sertifikat');
      window.openTemplateManagerModal();
    } else {
      window.location.href = '/admin#template';
    }
  },

  /**
   * Sinkronkan status item aktif di sidebar
   */
  setActiveMenu(menuId) {
    if (!menuId) return;
    document.querySelectorAll('#sidebarMenu .bpmp-nav-link[data-menu-id]').forEach(link => {
      const isMatch = link.getAttribute('data-menu-id') === menuId;
      link.classList.toggle('active', isMatch);
      if (isMatch) {
        link.setAttribute('aria-current', 'page');
      } else {
        link.removeAttribute('aria-current');
      }
    });
  },

  /**
   * Navigasi tab Konsol Superadmin tanpa reload bila sudah berada di /superadmin
   */
  navigateSuperadminSection(event, sectionId) {
    const valid = ['dashboard', 'employees', 'events', 'admins', 'certificates', 'lpti', 'crypto', 'maintenance'];
    const targetSec = valid.includes(sectionId) ? sectionId : 'dashboard';
    const menuMap = {
      dashboard: 'superadmin-summary',
      employees: 'superadmin-employees',
      events: 'superadmin-events',
      admins: 'pengguna',
      certificates: 'superadmin-certificates',
      lpti: 'superadmin-lpti',
      crypto: 'superadmin-crypto',
      maintenance: 'superadmin-maintenance'
    };

    const currentPath = (window.location.pathname || '').toLowerCase();
    if (currentPath.startsWith('/superadmin') && typeof window.switchSection === 'function') {
      if (event) event.preventDefault();
      window.switchSection(targetSec);
      this.setActiveMenu(menuMap[targetSec] || 'superadmin-summary');
      this.toggleSidebarDrawer(false);
      if (window.history && typeof window.history.replaceState === 'function') {
        window.history.replaceState(null, '', `/superadmin#${targetSec}`);
      }
      return false;
    }
    return true;
  },

  /**
   * Open Admin Accounts Modal / Halaman Admin Kepegawaian Superadmin
   */
  openAdminAccountManager(event) {
    const currentPath = (window.location.pathname || '').toLowerCase();
    if (currentPath.startsWith('/superadmin') && typeof window.switchSection === 'function') {
      return this.navigateSuperadminSection(event, 'admins');
    }
    if (typeof window.openAdminAccountManagerModal === 'function') {
      if (event) event.preventDefault();
      this.toggleSidebarDrawer(false);
      window.openAdminAccountManagerModal();
      return false;
    }
    window.location.href = '/superadmin#admins';
    return false;
  },

  /**
   * Open Lookup Pegawai Modal
   */
  cachedLookupEmployees: [],
  async openLookupPegawai() {
    const el = document.getElementById('modalLookupPegawai');
    if (!el) return;
    const modal = new window.bootstrap.Modal(el);
    modal.show();

    const listEl = document.getElementById('lookupPegawaiList');
    if (this.cachedLookupEmployees.length === 0) {
      try {
        listEl.innerHTML = '<div class="p-3 text-center text-muted"><div class="spinner-border spinner-border-sm text-primary me-2"></div>Memuat data ASN...</div>';
        const res = await fetch('/api/employees');
        const data = await res.json();
        this.cachedLookupEmployees = (data.employees || data || []);
      } catch (e) {
        listEl.innerHTML = '<div class="p-3 text-danger text-center">Gagal memuat data pegawai.</div>';
        return;
      }
    }
    this.renderLookupList(this.cachedLookupEmployees);
  },

  renderLookupList(list) {
    const listEl = document.getElementById('lookupPegawaiList');
    if (!listEl) return;
    if (!list || list.length === 0) {
      listEl.innerHTML = '<div class="p-3 text-center text-muted">Pegawai tidak ditemukan.</div>';
      return;
    }
    listEl.innerHTML = list.slice(0, 50).map(emp => `
      <a href="/admin/pegawai/${emp.id || emp.nip}" class="list-group-item list-group-item-action d-flex align-items-center justify-content-between py-2">
        <div>
          <div class="fw-bold text-dark small">${escapeHtml(emp.name)}</div>
          <div class="text-muted" style="font-size: 11px;">NIP. ${escapeHtml(emp.nip)} &bull; ${escapeHtml(emp.unit_kerja || emp.department || 'BPMP Sultra')}</div>
        </div>
        <i class="ti ti-arrow-right text-primary"></i>
      </a>
    `).join('');
  },

  filterLookupPegawai(query) {
    const q = (query || '').toLowerCase().trim();
    if (!q) {
      this.renderLookupList(this.cachedLookupEmployees);
      return;
    }
    const filtered = this.cachedLookupEmployees.filter(e => 
      (e.name || '').toLowerCase().includes(q) || (e.nip || '').includes(q)
    );
    this.renderLookupList(filtered);
  },

  /**
   * Reset Data Validasi & Eksekusi
   */
  checkResetInput(val) {
    const btn = document.getElementById('btnExecuteResetData');
    if (btn) {
      btn.disabled = val.trim().toUpperCase() !== 'RESET';
    }
  },

  async executeResetData() {
    const input = document.getElementById('inputResetConfirmation');
    if (!input || input.value.trim().toUpperCase() !== 'RESET') {
      if (window.BPMPComponents) {
        window.BPMPComponents.showToast('Ketik kata RESET pada kotak konfirmasi terlebih dahulu.', 'warning', 'Langkah berikutnya: Ketik RESET lalu tekan tombol Reset Data Pengujian Sekarang.');
      }
      return;
    }

    const confirmed = window.BPMPComponents
      ? await window.BPMPComponents.confirmAction({
          title: 'Reset Data Pengujian?',
          message: 'Seluruh data presensi dan pemeriksaan LPTI pengujian akan dikosongkan. Data induk pegawai ASN BPMP Sultra tetap aman.',
          confirmText: 'Ya, reset data',
          cancelText: 'Kembali',
          confirmClass: 'btn-danger',
          icon: 'ti-alert-triangle',
          iconColor: 'danger'
        })
      : window.confirm('Seluruh data presensi dan LPTI pengujian akan dikosongkan. Lanjutkan?');

    if (!confirmed) return;

    const btn = document.getElementById('btnExecuteResetData');
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span> Memproses reset...';
    }

    try {
      const token = localStorage.getItem('adminToken') || sessionStorage.getItem('adminToken');
      const res = await fetch('/api/reset-data', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ confirmation: 'RESET' })
      });
      const data = await res.json();
      if (data.success) {
        if (window.BPMPComponents) {
          window.BPMPComponents.showToast(data.message || 'Reset data pengujian berhasil.', 'success', 'Halaman akan dimuat ulang untuk menampilkan data bersih.');
        }
        setTimeout(() => window.location.reload(), 1200);
      } else if (window.BPMPComponents) {
        window.BPMPComponents.showToast(data.message || 'Gagal mereset data.', 'error');
      }
    } catch (e) {
      if (window.BPMPComponents) {
        window.BPMPComponents.showToast('Terjadi kesalahan saat memproses reset data: ' + e.message, 'error');
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = '<i class="ti ti-trash me-1"></i> Reset Data Pengujian Sekarang';
      }
    }
  },

  /**
   * Cek Apakah Halaman Saat Ini Adalah Halaman Dashboard Admin
   * Sidebar Tabler Vertical HANYA boleh tampil di halaman Admin.
   */
  isAdminPage(opts = {}) {
    // 1. Jika opts secara eksplisit menyatakan tanpa sidebar atau bukan admin
    if (opts.hasSidebar === false || opts.isAdminPage === false) return false;

    // 2. Jika role adalah publik atau pegawai/peserta, tidak boleh ada sidebar
    const role = (opts.role || '').toLowerCase();
    if (role === 'publik' || role === 'pegawai' || role === 'peserta' || role === 'asn') {
      return false;
    }

    const path = (window.location.pathname || '').toLowerCase();
    // 3. Halaman login, home/index, dan halaman publik lainnya sama sekali TIDAK BOLEH ada sidebar
    if (path.includes('login') || path === '' || path === '/' || path === '/index.html' || path.startsWith('/proyektor') || path.startsWith('/sertifikat') || path.startsWith('/verify')) {
      return false;
    }

    // 4. Halaman rute admin resmi
    if (path.startsWith('/admin') || path.startsWith('/superadmin')) {
      return true;
    }

    // 5. Jika opts.isAdminPage atau opts.hasSidebar secara eksplisit true
    if (opts.isAdminPage === true || opts.hasSidebar === true) {
      return true;
    }

    return false;
  },

  /**
   * Injeksi CSS Layout Minimal (gaya utama ada di theme-bpmp.css)
   */
  injectLayoutStyles() {
    if (document.getElementById('bpmp-injected-layout-styles')) return;
    const style = document.createElement('style');
    style.id = 'bpmp-injected-layout-styles';
    style.textContent = `
      html, body {
        overflow-x: clip !important;
      }
      body.has-admin-sidebar #app-sidebar,
      body.has-admin-sidebar #sidebar-container,
      body.has-admin-sidebar #bpmp-sidebar {
        display: block;
      }
      body:not(.has-admin-sidebar) #app-sidebar,
      body:not(.has-admin-sidebar) #sidebar-container,
      body:not(.has-admin-sidebar) #bpmp-sidebar,
      body:not(.has-admin-sidebar) #sidebarMenu,
      body:not(.has-admin-sidebar) aside.navbar-vertical {
        display: none !important;
      }
      body:not(.has-admin-sidebar) .page-wrapper {
        margin-left: 0 !important;
        width: 100% !important;
        max-width: 100% !important;
      }
      @media (min-width: 1200px) {
        html:not([data-bpmp-font="lg"]) body.has-admin-sidebar.sidebar-collapsed .sidebar-hide-collapsed,
        html:not([data-bpmp-font="lg"]) body.has-admin-sidebar.sidebar-collapsed .bpmp-group-title,
        html:not([data-bpmp-font="lg"]) body.has-admin-sidebar.sidebar-collapsed .sidebar-user-details,
        html:not([data-bpmp-font="lg"]) body.has-admin-sidebar.sidebar-collapsed .nav-link-title,
        html:not([data-bpmp-font="lg"]) body.has-admin-sidebar.sidebar-collapsed #sidebarBadgeLptiPending {
          display: none !important;
        }
        html:not([data-bpmp-font="lg"]) body.has-admin-sidebar.sidebar-collapsed .navbar-brand {
          justify-content: center !important;
          padding-inline: 0 !important;
        }
        html:not([data-bpmp-font="lg"]) body.has-admin-sidebar.sidebar-collapsed .navbar-brand .brand-text-hide {
          display: none !important;
        }
        html:not([data-bpmp-font="lg"]) body.has-admin-sidebar.sidebar-collapsed .bpmp-nav-link {
          justify-content: center !important;
          padding: 0.65rem 0.5rem !important;
          margin: 0.15rem 0.35rem !important;
        }
        html:not([data-bpmp-font="lg"]) body.has-admin-sidebar.sidebar-collapsed .bpmp-nav-link .nav-link-icon {
          margin-right: 0 !important;
        }
      }
    `;
    document.head.appendChild(style);
  },

  /**
   * Inisialisasi Layout pada Halaman
   */
  init(opts = {}) {
    this.injectLayoutStyles();

    const isAdmin = this.isAdminPage(opts);
    const role = opts.role || (isAdmin ? this.getUserRole() : 'pegawai');

    // Bersihkan strip fallback ganda sebelum merender header tunggal
    document.querySelectorAll('.bpmp-floating-a11y-bar').forEach(el => el.remove());

    if (isAdmin) {
      document.body.classList.add('has-admin-sidebar');

      const currentPath = (window.location.pathname || '').toLowerCase();
      if (opts.activeMenu === 'dashboard') opts.activeMenu = 'ringkasan';
      if (!opts.activeMenu || opts.activeMenu === 'rekap-presensi') {
        if (currentPath.startsWith('/superadmin')) {
          opts.activeMenu = 'superadmin-summary';
        } else if (currentPath === '/admin' || currentPath === '/admin/') {
          opts.activeMenu = 'ringkasan';
        } else if (currentPath.startsWith('/admin/pegawai')) {
          opts.activeMenu = 'riwayat-pegawai';
        } else if (currentPath.startsWith('/admin/verifikasi-lpti')) {
          opts.activeMenu = 'verifikasi-lpti';
        } else if (currentPath.startsWith('/admin/kegiatan')) {
          opts.activeMenu = 'kegiatan';
        } else if (currentPath.startsWith('/admin/audit-log')) {
          opts.activeMenu = 'audit-log';
        } else if (currentPath.startsWith('/admin/rekap-presensi')) {
          opts.activeMenu = 'rekap-presensi';
        }
      }

      if (localStorage.getItem('bpmp_sidebar_collapsed') === 'true') {
        document.body.classList.add('sidebar-collapsed');
      } else {
        document.body.classList.remove('sidebar-collapsed');
      }

      const sidebarEl = document.getElementById('app-sidebar') || document.getElementById('sidebar-container') || document.getElementById('bpmp-sidebar');
      if (sidebarEl) {
        sidebarEl.style.display = 'block';
        sidebarEl.innerHTML = this.renderSidebar({ ...opts, role });
      }

      if (!document.getElementById('bpmpSidebarBackdrop')) {
        const backdrop = document.createElement('div');
        backdrop.id = 'bpmpSidebarBackdrop';
        backdrop.className = 'bpmp-sidebar-backdrop d-print-none';
        backdrop.addEventListener('click', () => this.toggleSidebarDrawer(false));
        document.body.appendChild(backdrop);
      }

      const topbarEl = document.getElementById('app-topbar') || document.getElementById('topbar-container') || document.getElementById('bpmp-header');
      if (topbarEl) {
        topbarEl.innerHTML = this.renderSlimHeader({ ...opts, role });
      }

      const publicNav = document.getElementById('bpmp-public-navbar');
      if (publicNav) {
        publicNav.innerHTML = '';
        publicNav.style.display = 'none';
      }

      // Mount Pemilih Kegiatan Utama di atas konten (.page-body > .container-xl)
      if (opts.showEventSelector !== false && !document.getElementById('bpmpMainEventBar')) {
        const explicitMount = document.getElementById('app-main-event-bar');
        if (explicitMount) {
          explicitMount.innerHTML = this.renderMainEventBar();
        } else {
          const container = document.querySelector('.page-wrapper .page-body > .container-xl') || document.querySelector('.page-body > .container-xl');
          if (container) {
            container.insertAdjacentHTML('afterbegin', this.renderMainEventBar());
          }
        }
      }

      const toggleIcon = document.getElementById('btnToggleCollapseIcon');
      if (toggleIcon) {
        toggleIcon.className = document.body.classList.contains('sidebar-collapsed')
          ? 'ti ti-layout-sidebar-left-expand fs-3'
          : 'ti ti-layout-sidebar-left-collapse fs-3';
      }

      if (!document.getElementById('modalSystemSettings')) {
        document.body.insertAdjacentHTML('beforeend', this.renderSettingsModal(role));
      }
      if (!document.getElementById('modalLookupPegawai')) {
        document.body.insertAdjacentHTML('beforeend', this.renderLookupModal());
      }

      this.startClock();
      this.initGlobalEvents();
      this.updateLptiPendingCount();

      const oldBottomNav = document.getElementById('bpmpMobileBottomNav');
      if (oldBottomNav) oldBottomNav.remove();
      document.body.insertAdjacentHTML('beforeend', this.renderMobileBottomNav({ ...opts, role }));

      document.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape' && document.body.classList.contains('bpmp-drawer-open')) {
          this.toggleSidebarDrawer(false);
        }
      });
    } else {
      document.body.classList.remove('has-admin-sidebar', 'sidebar-collapsed', 'bpmp-drawer-open');

      const sidebarEl = document.getElementById('app-sidebar') || document.getElementById('sidebar-container') || document.getElementById('bpmp-sidebar');
      if (sidebarEl) {
        sidebarEl.innerHTML = '';
        sidebarEl.style.display = 'none';
      }
      const existingSidebar = document.getElementById('sidebarMenu');
      if (existingSidebar) {
        existingSidebar.remove();
      }
      document.querySelectorAll('aside.navbar-vertical').forEach(el => el.remove());

      const publicHeaderEl = document.getElementById('bpmp-header') || document.getElementById('app-header');
      if (publicHeaderEl) {
        publicHeaderEl.innerHTML = this.renderPublicHeader(opts);
        if (window.BPMPPublicNavbar && typeof window.BPMPPublicNavbar.bindEvents === 'function') {
          window.BPMPPublicNavbar.bindEvents(publicHeaderEl);
        }
      }
    }

    const topStrip = document.getElementById('bpmp-top-strip') || document.getElementById('app-topstrip');
    if (topStrip) {
      topStrip.innerHTML = '';
    }

    const legacyNavbar = document.getElementById('bpmp-navbar') || document.getElementById('app-navbar');
    if (legacyNavbar && !isAdmin) {
      legacyNavbar.innerHTML = '';
    }

    const footerEl = document.getElementById('app-footer') || document.getElementById('bpmp-footer');
    if (footerEl) {
      footerEl.innerHTML = this.renderFooter();
    }

    if (window.BPMPComponents && typeof window.BPMPComponents.initGlobalA11y === 'function') {
      window.BPMPComponents.initGlobalA11y();
    }
  }
};

// Global Fallback untuk handleLogout
if (typeof window.handleLogout !== 'function') {
  window.handleLogout = async function() {
    const token = localStorage.getItem('adminToken') || sessionStorage.getItem('adminToken');
    try {
      if (token) {
        await fetch('/api/auth/admin-logout', {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${token}` }
        });
      }
    } catch (_) {}
    localStorage.removeItem('adminToken');
    localStorage.removeItem('adminUser');
    sessionStorage.removeItem('adminToken');
    sessionStorage.removeItem('adminUser');
    localStorage.removeItem('bpmp_auth_nip');
    localStorage.removeItem('bpmp_auth_user');
    sessionStorage.removeItem('bpmp_auth_user');
    document.cookie = 'admin_token=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT';
    window.location.replace('/admin/login');
  };
}

window.BPMPLayout = BPMPLayout;
