/**
 * BPMP Senin Berseri — Shared UI Components (Tabler Bootstrap 5)
 * Satu sumber komponen reusable untuk semua peran: Pegawai, Admin, Superadmin.
 */

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

if (typeof window !== 'undefined') {
  window.escapeHtml = escapeHtml;
  window.bootstrap = window.bootstrap || window.tabler?.bootstrap || window.tabler || {};
  if (!window.bootstrap.Modal && window.tabler?.Modal) {
    window.bootstrap.Modal = window.tabler.Modal;
  }
}

const BPMPComponents = {
  /**
   * Konstanta resmi tunggal kepanjangan LPTI di seluruh aplikasi
   */
  LPTI_FULL_NAME: 'Laporan Pengembangan Tindak Lanjut',

  /**
   * Status Badge Mapping
   * @param {string} status - 'hadir', 'pending', 'disetujui', 'approved', 'revisi', 'revision', 'ditolak', 'rejected', 'none'
   * @param {string} [label] - Optional custom label
   */
  createStatusBadge(status, label) {
    const s = String(status || '').toLowerCase().trim();
    let badgeClass = 'bg-secondary-lt';
    let icon = 'ti-circle';
    let text = label || status || 'Belum Ada';

    if (s === 'hadir' || s === 'attended' || s === 'present') {
      badgeClass = 'bg-success text-white';
      icon = 'ti-circle-check';
      text = label || 'Hadir';
    } else if (s === 'disetujui' || s === 'approved' || s === 'verified') {
      badgeClass = 'bg-success text-white';
      icon = 'ti-check';
      text = label || 'Disetujui';
    } else if (s === 'pending' || s === 'menunggu' || s === 'submitted' || s === 'waiting') {
      badgeClass = 'bg-warning-lt';
      icon = 'ti-clock';
      text = label || 'Menunggu Verifikasi';
    } else if (s === 'revisi' || s === 'revision') {
      badgeClass = 'bg-danger text-white';
      icon = 'ti-alert-triangle';
      text = label || 'Perlu Revisi';
    } else if (s === 'ditolak' || s === 'rejected') {
      badgeClass = 'bg-danger text-white';
      icon = 'ti-x';
      text = label || 'Ditolak';
    } else if (s === 'active' || s === 'aktif' || s === 'berlangsung') {
      badgeClass = 'bg-success text-white';
      icon = 'ti-player-play';
      text = label || 'Sedang Berlangsung';
    } else if (s === 'upcoming' || s === 'belum_dimulai') {
      badgeClass = 'bg-warning-lt';
      icon = 'ti-calendar-time';
      text = label || 'Belum Dimulai';
    } else if (s === 'completed' || s === 'selesai') {
      badgeClass = 'bg-primary-lt';
      icon = 'ti-flag-check';
      text = label || 'Selesai';
    } else if (s === 'none' || !s) {
      badgeClass = 'bg-secondary-lt';
      icon = 'ti-minus';
      text = label || 'Belum Ada';
    }

    return `<span class="badge ${badgeClass} d-inline-flex align-items-center gap-1 fw-bold">
      <i class="ti ${icon}"></i> <span>${text}</span>
    </span>`;
  },

  /**
   * Institutional Alert Box (Standar Instansi)
   * @param {Object} opts - { type: 'info'|'success'|'warning'|'danger'|'primary', title, message, icon, badgeText, dismissable, actionBtn, id }
   */
  createAlert(opts) {
    const type = opts.type || 'info';
    let alertClass = 'alert-info border-info-subtle';
    let defaultIcon = 'ti-info-circle';
    let defaultBadge = 'PEMBERITAHUAN';

    if (type === 'success') {
      alertClass = 'alert-success border-success-subtle';
      defaultIcon = 'ti-circle-check';
      defaultBadge = 'BERHASIL';
    } else if (type === 'warning') {
      alertClass = 'alert-warning border-warning-subtle';
      defaultIcon = 'ti-alert-triangle';
      defaultBadge = 'PERHATIAN';
    } else if (type === 'danger' || type === 'error') {
      alertClass = 'alert-danger border-danger-subtle';
      defaultIcon = 'ti-alert-circle';
      defaultBadge = 'PERINGATAN';
    } else if (type === 'primary') {
      alertClass = 'alert-primary border-primary-subtle';
      defaultIcon = 'ti-shield-check';
      defaultBadge = 'STANDAR INSTANSI';
    }

    const icon = opts.icon || defaultIcon;
    const badgeText = opts.badgeText || defaultBadge;
    const badgeColor = type === 'danger' ? 'danger text-white' : (type === 'warning' ? 'warning' : (type === 'success' ? 'success text-white' : 'primary text-white'));
    const titleHtml = opts.title ? `
      <div class="d-flex align-items-center gap-2 mb-1 flex-wrap">
        <span class="badge bg-${badgeColor} text-uppercase font-monospace" style="font-size: 0.7rem; letter-spacing: 0.5px;">${badgeText}</span>
        <h4 class="alert-title mb-0 fw-bold">${opts.title}</h4>
      </div>
    ` : '';
    const dismissBtn = opts.dismissable ? `<button type="button" class="btn-close" data-bs-dismiss="alert" aria-label="Close"></button>` : '';
    const actionHtml = opts.actionBtn ? `<div class="mt-2 pt-2 border-top border-opacity-10">${opts.actionBtn}</div>` : '';
    const idAttr = opts.id ? `id="${opts.id}"` : '';

    return `
      <div class="alert ${alertClass} ${opts.dismissable ? 'alert-dismissible' : ''} shadow-sm mb-3" ${idAttr} role="alert">
        <div class="d-flex">
          <div class="me-3">
            <span class="avatar avatar-sm rounded bg-${type === 'warning' ? 'warning-lt text-warning' : (type === 'danger' ? 'danger-lt text-danger' : (type === 'success' ? 'success-lt text-success' : 'primary-lt text-primary'))}">
              <i class="ti ${icon} fs-2"></i>
            </span>
          </div>
          <div class="flex-fill">
            ${titleHtml}
            <div class="text-secondary small lh-base">${opts.message}</div>
            ${actionHtml}
          </div>
          ${dismissBtn}
        </div>
      </div>
    `;
  },

  /**
   * Institutional Announcement Banner (Maklumat Pelayanan / Petunjuk Resmi)
   */
  createAnnouncementBanner(opts) {
    const icon = opts.icon || 'ti-speakerphone';
    const itemsHtml = Array.isArray(opts.items) ? `
      <ul class="mb-0 mt-2 ps-3 small text-secondary">
        ${opts.items.map(item => `<li class="mb-1">${item}</li>`).join('')}
      </ul>
    ` : '';
    const badge = opts.dateBadge || 'MAKLUMAT RESMI BPMP SULTRA';

    return `
      <div class="card border-primary-subtle shadow-sm mb-3 bg-light-subtle overflow-hidden">
        <div class="card-status-top bg-primary"></div>
        <div class="card-body p-3">
          <div class="d-flex align-items-start gap-3">
            <div class="col-auto">
              <span class="avatar avatar-md rounded bg-primary text-white shadow-sm">
                <i class="ti ${icon} fs-2"></i>
              </span>
            </div>
            <div class="col">
              <div class="d-flex align-items-center justify-content-between flex-wrap gap-2 mb-1">
                <span class="badge bg-primary-lt text-primary font-monospace" style="font-size: 0.7rem; letter-spacing: 0.5px;">${badge}</span>
                <span class="text-secondary font-monospace" style="font-size: 0.72rem;"><i class="ti ti-shield-check me-1 text-primary"></i>Standar Kepegawaian BPMP Sultra</span>
              </div>
              <h4 class="card-title fw-bold text-primary mb-1">${opts.title}</h4>
              <p class="text-secondary small mb-1">${opts.subtitle || ''}</p>
              ${itemsHtml}
              ${opts.footer ? `<div class="mt-2 pt-2 border-top border-light-subtle small text-secondary">${opts.footer}</div>` : ''}
            </div>
          </div>
        </div>
      </div>
    `;
  },

  /**
   * Stat Card
   * @param {Object} opts - { icon, value, label, subtext, color, id }
   */
  createStatCard(opts) {
    const color = opts.color || 'primary';
    const idAttr = opts.id ? `id="${opts.id}"` : '';
    const subtextHtml = opts.subtext ? `<div class="text-muted small mt-1">${opts.subtext}</div>` : '';
    
    return `
      <div class="card card-sm">
        <div class="card-body">
          <div class="row align-items-center">
            <div class="col-auto">
              <span class="bg-${color} text-white avatar">
                <i class="ti ${opts.icon || 'ti-chart-bar'} fs-2"></i>
              </span>
            </div>
            <div class="col">
              <div class="font-weight-medium" style="font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.5px; color: var(--tblr-secondary);">
                ${opts.label}
              </div>
              <div class="text-dark fw-bold fs-2" ${idAttr}>
                ${opts.value !== undefined ? opts.value : '0'}
              </div>
              ${subtextHtml}
            </div>
          </div>
        </div>
      </div>
    `;
  },

  /**
   * Page Header
   * @param {Object} opts - { title, pretitle, breadcrumbs, actions }
   */
  createPageHeader(opts) {
    const pretitleHtml = opts.pretitle ? `<div class="page-pretitle text-muted fw-bold text-uppercase" style="font-size: 11px; letter-spacing: 0.8px;">${opts.pretitle}</div>` : '';
    const actionsHtml = opts.actions || '';
    
    return `
      <div class="page-header d-print-none mb-3">
        <div class="container-xl">
          <div class="row g-2 align-items-center">
            <div class="col">
              ${pretitleHtml}
              <h2 class="page-title text-dark fw-bold">
                ${opts.title}
              </h2>
            </div>
            <div class="col-auto ms-auto d-print-none">
              <div class="btn-list">
                ${actionsHtml}
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  },

  /**
   * Empty State
   * @param {Object} opts - { icon, title, description, actionBtn }
   */
  createEmptyState(opts) {
    const actionHtml = opts.actionBtn ? `<div class="empty-action mt-3">${opts.actionBtn}</div>` : '';
    return `
      <div class="empty py-4 text-center">
        <div class="empty-icon text-muted mb-2">
          <i class="ti ${opts.icon || 'ti-database-off'}" style="font-size: 3rem; opacity: 0.4;"></i>
        </div>
        <p class="empty-title fw-bold fs-3 mb-1 text-dark">${opts.title || 'Tidak Ada Data'}</p>
        <p class="empty-subtitle text-muted small mx-auto" style="max-width: 420px;">
          ${opts.description || 'Data belum tersedia untuk kriteria yang dipilih.'}
        </p>
        ${actionHtml}
      </div>
    `;
  },

  /**
   * Notifikasi Sukses / Error Persisten (TIDAK hilang sendiri).
   * Berisi apa yang terjadi dan langkah berikutnya, serta tombol Tutup yang jelas.
   * @param {string|Object} messageOrOpts
   * @param {string} [type='info']
   * @param {string} [nextStep]
   */
  showToast(messageOrOpts, type = 'info', nextStep = '') {
    let container = document.getElementById('bpmp-toast-container') || document.getElementById('toastContainer');
    if (!container) {
      container = document.createElement('div');
      container.id = 'bpmp-toast-container';
      document.body.appendChild(container);
    }

    const opts = (typeof messageOrOpts === 'object' && messageOrOpts !== null)
      ? messageOrOpts
      : { message: messageOrOpts, type, nextStep };

    const msgText = String(opts.message || '');
    const kind = (opts.type || type || 'info').toLowerCase();
    const isError = kind === 'error' || kind === 'danger';
    const isSuccess = kind === 'success';
    const isWarning = kind === 'warning';

    let bgClass = 'alert-info';
    let icon = 'ti-info-circle';
    let heading = opts.title || 'Informasi Sistem';
    if (isSuccess) {
      bgClass = 'alert-success';
      icon = 'ti-circle-check';
      heading = opts.title || 'Berhasil';
    } else if (isError) {
      bgClass = 'alert-danger';
      icon = 'ti-alert-circle';
      heading = opts.title || 'Perlu Perhatian';
    } else if (isWarning) {
      bgClass = 'alert-warning';
      icon = 'ti-alert-triangle';
      heading = opts.title || 'Peringatan';
    }

    let stepLine = opts.nextStep || '';
    if (!stepLine && isError && !/silakan|langkah|coba|hubungi/i.test(msgText)) {
      stepLine = 'Langkah berikutnya: Periksa kembali isian Anda atau klik tombol "Butuh bantuan?".';
    }

    // Hapus duplikat pesan identik yang masih terbuka agar tidak menumpuk
    container.querySelectorAll('.bpmp-persistent-alert').forEach(el => {
      if (el.getAttribute('data-msg') === msgText) el.remove();
    });

    const toast = document.createElement('div');
    toast.className = `alert ${bgClass} bpmp-persistent-alert shadow mb-0 fade show`;
    toast.setAttribute('role', isError ? 'alert' : 'status');
    toast.setAttribute('aria-live', isError ? 'assertive' : 'polite');
    toast.setAttribute('data-msg', msgText);

    const stepHtml = stepLine
      ? `<div class="mt-2 pt-2 border-top border-dark border-opacity-10 fw-semibold" style="font-size: 0.92rem;">${escapeHtml(stepLine)}</div>`
      : '';

    toast.innerHTML = `
      <div class="d-flex align-items-start gap-2.5">
        <i class="ti ${icon} fs-2 flex-shrink-0 mt-0.5"></i>
        <div class="flex-fill">
          <div class="fw-bold mb-1">${escapeHtml(heading)}</div>
          <div style="font-size: 0.96rem; line-height: 1.5;">${escapeHtml(msgText)}</div>
          ${stepHtml}
          <div class="mt-2 d-flex justify-content-end">
            <button type="button" class="btn btn-sm btn-outline-dark bpmp-compact-btn fw-bold px-3" style="min-height: 40px !important;" onclick="this.closest('.bpmp-persistent-alert').remove()">
              <i class="ti ti-x me-1"></i> Tutup Pesan
            </button>
          </div>
        </div>
      </div>
    `;

    container.appendChild(toast);
    // Fokus otomatis hanya bila perlu untuk pembaca layar pada pesan error kritis
    if (container.children.length > 3) {
      container.firstElementChild.remove();
    }
  },

  /**
   * Dialog Konfirmasi Ramah Lansia (tombol jelas: "Ya, ..." dan "Kembali")
   */
  showConfirmModal(opts = {}) {
    const modalId = 'bpmpConfirmModal';
    let modalEl = document.getElementById(modalId);
    if (modalEl) modalEl.remove();

    const confirmBtnClass = opts.confirmClass || 'btn-primary';
    const confirmBtnText = opts.confirmText || 'Ya, kirim';
    const cancelBtnText = opts.cancelText || 'Kembali';
    const icon = opts.icon || 'ti-help-circle';
    const iconColor = opts.iconColor || 'primary';

    const modalHtml = `
      <div class="modal modal-blur fade" id="${modalId}" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="bpmpConfirmTitle">
        <div class="modal-dialog modal-dialog-centered" role="document">
          <div class="modal-content">
            <div class="modal-status bg-${iconColor}"></div>
            <div class="modal-body text-center p-4">
              <div class="mb-2">
                <i class="ti ${icon} text-${iconColor}" style="font-size: 3.2rem;"></i>
              </div>
              <h3 id="bpmpConfirmTitle" class="fw-bold mt-1 mb-2 text-dark">${escapeHtml(opts.title || 'Konfirmasi Tindakan')}</h3>
              <div class="text-secondary" style="font-size: 1rem; line-height: 1.6;">
                ${opts.allowHtml ? (opts.message || '') : escapeHtml(opts.message || 'Apakah Anda yakin ingin melanjutkan tindakan ini?')}
              </div>
            </div>
            <div class="modal-footer p-3 bg-light">
              <div class="w-100 d-flex flex-column flex-sm-row gap-2">
                <button type="button" class="btn btn-outline-secondary flex-fill fw-bold" id="btnCancelConfirmAction" data-bs-dismiss="modal">
                  <i class="ti ti-arrow-left me-1"></i> ${escapeHtml(cancelBtnText)}
                </button>
                <button type="button" class="btn ${confirmBtnClass} flex-fill fw-bold" id="btnConfirmAction">
                  <i class="ti ti-check me-1"></i> ${escapeHtml(confirmBtnText)}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    document.body.insertAdjacentHTML('beforeend', modalHtml);
    modalEl = document.getElementById(modalId);
    const bsModal = new window.bootstrap.Modal(modalEl);

    let resolved = false;
    return new Promise((resolve) => {
      document.getElementById('btnConfirmAction').addEventListener('click', () => {
        resolved = true;
        bsModal.hide();
        if (typeof opts.onConfirm === 'function') opts.onConfirm();
        resolve(true);
      });
      modalEl.addEventListener('hidden.bs.modal', () => {
        if (!resolved) {
          if (typeof opts.onCancel === 'function') opts.onCancel();
          resolve(false);
        }
        setTimeout(() => {
          if (modalEl && modalEl.parentNode) modalEl.remove();
        }, 150);
      });
      bsModal.show();
    });
  },

  confirmAction(opts = {}) {
    return this.showConfirmModal(opts);
  },

  /**
   * Ukuran Huruf 3 Tingkat (A- A A+) Tersimpan Per Pengguna
   */
  getUserFontKey() {
    try {
      const empRaw = localStorage.getItem('bpmp_auth_user') || sessionStorage.getItem('bpmp_auth_user');
      if (empRaw) {
        const emp = JSON.parse(empRaw);
        if (emp && (emp.nip || emp.id)) return `bpmp_font_scale_emp_${emp.nip || emp.id}`;
      }
      const savedNip = localStorage.getItem('bpmp_auth_nip');
      if (savedNip) return `bpmp_font_scale_emp_${savedNip}`;
      const admRaw = localStorage.getItem('adminUser') || sessionStorage.getItem('adminUser');
      if (admRaw) {
        const adm = JSON.parse(admRaw);
        if (adm && (adm.username || adm.id)) return `bpmp_font_scale_adm_${adm.username || adm.id}`;
      }
    } catch (_) {}
    return 'bpmp_font_scale_guest';
  },

  getFontScale() {
    try {
      const key = this.getUserFontKey();
      const val = localStorage.getItem(key);
      return ['sm', 'md', 'lg'].includes(val) ? val : 'md';
    } catch (_) {
      return 'md';
    }
  },

  setFontScale(level) {
    const target = ['sm', 'md', 'lg'].includes(level) ? level : 'md';
    document.documentElement.setAttribute('data-bpmp-font', target);
    try {
      localStorage.setItem(this.getUserFontKey(), target);
      localStorage.setItem('bpmp_font_scale_last', target);
    } catch (_) {}

    document.querySelectorAll('[data-bpmp-font-btn]').forEach(btn => {
      const btnLevel = btn.getAttribute('data-bpmp-font-btn');
      const active = btnLevel === target;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    if (document.body && target !== 'lg' && window.innerWidth >= 1200) {
      document.body.classList.remove('bpmp-drawer-open');
      const backdrop = document.getElementById('bpmpSidebarBackdrop');
      if (backdrop) backdrop.classList.remove('is-open');
    }
    try {
      window.dispatchEvent(new CustomEvent('bpmp:fontScaleChanged', { detail: { scale: target } }));
    } catch (_) {}
  },

  initFontScale() {
    const scale = this.getFontScale();
    this.setFontScale(scale);
  },

  renderA11yControlsHtml(opts = {}) {
    const current = this.getFontScale();
    const showHelp = opts.showHelp !== false;
    return `
      <div class="bpmp-a11y-cluster" data-bpmp-a11y-mounted="true">
        <div class="bpmp-font-group" role="group" aria-label="Pengaturan ukuran huruf">
          <button type="button" class="bpmp-font-btn ${current === 'sm' ? 'active' : ''}" data-bpmp-font-btn="sm" aria-pressed="${current === 'sm'}" aria-label="Huruf kecil" title="Huruf kecil (16px)" onclick="BPMPComponents.setFontScale('sm')">A-</button>
          <button type="button" class="bpmp-font-btn ${current === 'md' ? 'active' : ''}" data-bpmp-font-btn="md" aria-pressed="${current === 'md'}" aria-label="Huruf normal" title="Huruf normal (18px)" onclick="BPMPComponents.setFontScale('md')">A</button>
          <button type="button" class="bpmp-font-btn ${current === 'lg' ? 'active' : ''}" data-bpmp-font-btn="lg" aria-pressed="${current === 'lg'}" aria-label="Huruf besar" title="Huruf besar (21px)" onclick="BPMPComponents.setFontScale('lg')">A+</button>
        </div>
        ${showHelp ? `
          <button type="button" class="bpmp-help-trigger-btn" onclick="BPMPComponents.openHelpModal()">
            <i class="ti ti-help-circle fs-3" aria-hidden="true"></i>
            <span>Butuh bantuan?</span>
          </button>
        ` : ''}
      </div>
    `;
  },

  /**
   * Modal "Butuh bantuan?" Global: Panduan Bergambar Singkat + Kontak WhatsApp dari Pengaturan
   */
  cachedHelpSettings: null,
  async fetchPublicSettings(forceRefresh = false) {
    if (this.cachedHelpSettings && !forceRefresh) return this.cachedHelpSettings;
    try {
      const res = await fetch('/api/settings/public');
      const data = await res.json();
      if (data && data.success && data.settings) {
        this.cachedHelpSettings = data.settings;
        return this.cachedHelpSettings;
      }
    } catch (_) {}
    this.cachedHelpSettings = {
      whatsappNumber: '628114000000',
      contactName: 'Bagian Kepegawaian BPMP Sultra',
      serviceHours: 'Senin - Jumat, 08.00 - 16.00 WITA',
      helpNote: 'Hubungi petugas bila mengalami kendala masuk akun, pemindaian QR, atau unggah berkas LPTI.'
    };
    return this.cachedHelpSettings;
  },

  formatReadableWa(num) {
    const clean = String(num || '').replace(/[^\d]/g, '');
    if (!clean) return '-';
    if (clean.startsWith('62')) return '0' + clean.slice(2);
    return clean;
  },

  async openHelpModal() {
    const settings = await this.fetchPublicSettings(true);
    const modalId = 'bpmpHelpModal';
    let modalEl = document.getElementById(modalId);
    if (modalEl) modalEl.remove();

    const waClean = String(settings.whatsappNumber || '628114000000').replace(/[^\d]/g, '');
    const waText = encodeURIComponent('Halo Admin Kepegawaian BPMP Sultra, saya membutuhkan bantuan terkait aplikasi Senin Berseri.');
    const waUrl = `https://wa.me/${waClean}?text=${waText}`;
    const readablePhone = this.formatReadableWa(waClean);

    const modalHtml = `
      <div class="modal modal-blur fade" id="${modalId}" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="bpmpHelpModalTitle">
        <div class="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable" role="document">
          <div class="modal-content">
            <div class="modal-header py-3" style="background-color: #0A2240; color: #FFFFFF; border-bottom: 3px solid #F2A900;">
              <h3 class="modal-title fw-bold mb-0 text-white" id="bpmpHelpModalTitle">
                <i class="ti ti-help-circle me-2" style="color: #F2A900;"></i> Panduan Singkat &amp; Bantuan Petugas
              </h3>
              <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Tutup"></button>
            </div>
            <div class="modal-body p-4">
              <div class="alert alert-warning mb-4">
                <div class="fw-bold mb-1"><i class="ti ti-info-circle me-1"></i> Arti Singkatan di Aplikasi:</div>
                <ul class="mb-0 ps-3">
                  <li><strong>ASN</strong>: Aparatur Sipil Negara (Pegawai BPMP Sultra).</li>
                  <li><strong>NIP</strong>: Nomor Induk Pegawai (18 angka untuk masuk portal).</li>
                  <li><strong>QR</strong>: Kode kotak di Layar Aula yang dipindai kamera HP.</li>
                  <li><strong>LPTI</strong>: ${this.LPTI_FULL_NAME} (berkas PDF ringkasan kegiatan).</li>
                  <li><strong>JP</strong>: Jam Pelajaran (bobot jam pelatihan pada sertifikat).</li>
                  <li><strong>WITA</strong>: Waktu Indonesia Tengah.</li>
                </ul>
              </div>

              <h4 class="fw-bold text-dark mb-3">3 Langkah Mudah Menggunakan Aplikasi</h4>
              <div class="row g-3 mb-4">
                <div class="col-md-4">
                  <div class="card h-100 border">
                    <div class="card-body p-3 text-center">
                      <svg width="72" height="56" viewBox="0 0 72 56" class="mb-2" aria-hidden="true">
                        <rect x="6" y="6" width="60" height="44" rx="8" fill="#EBF4FC" stroke="#0070C0" stroke-width="2.5"/>
                        <circle cx="26" cy="24" r="7" fill="#0070C0"/>
                        <rect x="16" y="34" width="20" height="8" rx="4" fill="#00558F"/>
                        <rect x="40" y="20" width="18" height="6" rx="3" fill="#F2A900"/>
                        <rect x="40" y="30" width="14" height="6" rx="3" fill="#4D9ED9"/>
                      </svg>
                      <div class="fw-bold text-primary mb-1">1. Masuk Akun</div>
                      <div class="text-secondary">Ketik <strong>18 angka NIP</strong> dan kata sandi Anda, lalu tekan tombol biru <strong>Masuk</strong>.</div>
                    </div>
                  </div>
                </div>
                <div class="col-md-4">
                  <div class="card h-100 border">
                    <div class="card-body p-3 text-center">
                      <svg width="72" height="56" viewBox="0 0 72 56" class="mb-2" aria-hidden="true">
                        <rect x="18" y="4" width="36" height="48" rx="6" fill="#EBF4FC" stroke="#0070C0" stroke-width="2.5"/>
                        <rect x="26" y="13" width="20" height="20" rx="3" fill="#FFFFFF" stroke="#1E7B34" stroke-width="2.5"/>
                        <rect x="30" y="17" width="5" height="5" fill="#121212"/>
                        <rect x="37" y="17" width="5" height="5" fill="#121212"/>
                        <rect x="30" y="24" width="12" height="5" fill="#121212"/>
                        <circle cx="36" cy="43" r="4" fill="#F2A900"/>
                      </svg>
                      <div class="fw-bold text-primary mb-1">2. Catat Hadir</div>
                      <div class="text-secondary">Arahkan kamera ke <strong>Kode QR Layar Aula</strong> atau ketik <strong>6 huruf/angka kode</strong> dari layar.</div>
                    </div>
                  </div>
                </div>
                <div class="col-md-4">
                  <div class="card h-100 border">
                    <div class="card-body p-3 text-center">
                      <svg width="72" height="56" viewBox="0 0 72 56" class="mb-2" aria-hidden="true">
                        <rect x="14" y="8" width="44" height="40" rx="6" fill="#EAF6ED" stroke="#1E7B34" stroke-width="2.5"/>
                        <line x1="22" y1="20" x2="50" y2="20" stroke="#1E7B34" stroke-width="3" stroke-linecap="round"/>
                        <line x1="22" y1="29" x2="42" y2="29" stroke="#1E7B34" stroke-width="3" stroke-linecap="round"/>
                        <circle cx="48" cy="36" r="10" fill="#F2A900" stroke="#121212" stroke-width="1.5"/>
                        <path d="M44 36l3 3 5-6" fill="none" stroke="#121212" stroke-width="2.2" stroke-linecap="round"/>
                      </svg>
                      <div class="fw-bold text-primary mb-1">3. Unggah &amp; Unduh</div>
                      <div class="text-secondary">Unggah file PDF <strong>LPTI</strong>. Setelah disetujui petugas, tombol <strong>Unduh Sertifikat</strong> akan aktif.</div>
                    </div>
                  </div>
                </div>
              </div>

              <div class="card border-2" style="border-color: #1E7B34 !important; background-color: #EAF6ED;">
                <div class="card-body p-3">
                  <h4 class="fw-bold mb-1" style="color: #1E7B34;">
                    <i class="ti ti-brand-whatsapp me-1"></i> Bantuan Langsung via WhatsApp
                  </h4>
                  <div class="text-dark fw-semibold mb-1">${escapeHtml(settings.contactName || 'Bagian Kepegawaian BPMP Sultra')}</div>
                  <div class="text-secondary mb-2">
                    Nomor WhatsApp: <strong class="text-dark font-monospace">${escapeHtml(readablePhone)}</strong> &bull;
                    Jam Layanan: <strong>${escapeHtml(settings.serviceHours || 'Senin - Jumat, 08.00 - 16.00 WITA')}</strong>
                  </div>
                  <div class="text-secondary mb-3">${escapeHtml(settings.helpNote || '')}</div>
                  <a href="${waUrl}" target="_blank" rel="noopener noreferrer" class="btn btn-success w-100 fw-bold">
                    <i class="ti ti-brand-whatsapp fs-2 me-1"></i> Chat Petugas di WhatsApp Sekarang
                  </a>
                </div>
              </div>
            </div>
            <div class="modal-footer p-3 bg-light">
              <button type="button" class="btn btn-outline-secondary fw-bold" data-bs-dismiss="modal">
                <i class="ti ti-arrow-left me-1"></i> Kembali ke Halaman
              </button>
            </div>
          </div>
        </div>
      </div>
    `;

    document.body.insertAdjacentHTML('beforeend', modalHtml);
    modalEl = document.getElementById(modalId);
    const modal = new window.bootstrap.Modal(modalEl);
    modal.show();
  },

  /**
   * Tombol "Tampilkan password" dengan label terlihat pada semua kolom kata sandi
   */
  enhancePasswordInputs(root = document) {
    root.querySelectorAll('input[type="password"]').forEach(input => {
      if (input.dataset.bpmpPwEnhanced === 'true') return;
      input.dataset.bpmpPwEnhanced = 'true';

      const group = input.closest('.input-group');
      if (group) {
        // Cek apakah sudah ada tombol toggle di dalam input-group
        const existingIcon = group.querySelector('#eyeIcon, .ti-eye, .ti-eye-off');
        if (existingIcon) {
          const trigger = existingIcon.closest('button, a, .input-group-text');
          if (trigger && !trigger.querySelector('.bpmp-pw-text')) {
            trigger.classList.add('bpmp-pw-toggle-btn');
            trigger.setAttribute('aria-label', 'Tampilkan password');
            if (!trigger.querySelector('span')) {
              const span = document.createElement('span');
              span.className = 'bpmp-pw-text';
              span.textContent = 'Tampilkan';
              trigger.appendChild(span);
            }
            const origOnclick = trigger.getAttribute('onclick');
            if (!origOnclick) {
              trigger.addEventListener('click', (ev) => {
                ev.preventDefault();
                this.togglePasswordInput(input, trigger);
              });
            } else {
              // Sinkronkan label saat onclick bawaan dijalankan
              trigger.addEventListener('click', () => {
                setTimeout(() => {
                  const lbl = trigger.querySelector('.bpmp-pw-text');
                  if (lbl) lbl.textContent = input.type === 'text' ? 'Sembunyikan' : 'Tampilkan';
                }, 0);
              });
            }
          }
          return;
        }
      }

      // Buat wrapper input-group bila input password masih polos (mis. modal ganti sandi)
      const wrapper = document.createElement('div');
      wrapper.className = 'input-group';
      input.parentNode.insertBefore(wrapper, input);
      wrapper.appendChild(input);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn bpmp-pw-toggle-btn';
      btn.setAttribute('aria-label', 'Tampilkan password');
      btn.innerHTML = '<i class="ti ti-eye"></i> <span class="bpmp-pw-text">Tampilkan</span>';
      btn.addEventListener('click', () => this.togglePasswordInput(input, btn));
      wrapper.appendChild(btn);
    });
  },

  togglePasswordInput(input, btn) {
    if (!input || !btn) return;
    const willShow = input.type === 'password';
    input.type = willShow ? 'text' : 'password';
    const icon = btn.querySelector('i');
    const label = btn.querySelector('.bpmp-pw-text');
    if (icon) icon.className = willShow ? 'ti ti-eye-off' : 'ti ti-eye';
    if (label) label.textContent = willShow ? 'Sembunyikan' : 'Tampilkan';
    btn.setAttribute('aria-label', willShow ? 'Sembunyikan password' : 'Tampilkan password');
  },

  /**
   * Pemantau Sesi Login: Peringatan Sebelum Habis + Tampilan Durasi Sesi dalam Menit
   */
  _sessionTimer: null,
  _sessionWarnedForExp: null,
  DEFAULT_SESSION_MINUTES: {
    admin: 43200,     // 30 hari = 43.200 menit
    pegawai: 10080,   // 7 hari = 10.080 menit
    projector: 720,   // 12 jam = 720 menit
    warn: 10          // Peringatan 10 menit sebelum sesi habis
  },
  setSessionExpiry(role, expMs, ttlMinutes = null, warnMinutes = null) {
    const isAdm = role === 'admin' || role === 'superadmin';
    const expKey = isAdm ? 'bpmp_adm_session_exp' : 'bpmp_emp_session_exp';
    const ttlKey = isAdm ? 'bpmp_adm_session_ttl_mins' : 'bpmp_emp_session_ttl_mins';
    try {
      if (expMs) localStorage.setItem(expKey, String(expMs));
      if (Number(ttlMinutes) > 0) localStorage.setItem(ttlKey, String(Number(ttlMinutes)));
      if (Number(warnMinutes) > 0) localStorage.setItem('bpmp_session_warn_mins', String(Number(warnMinutes)));
    } catch (_) {}
    this.updateSessionBadges();
  },

  formatSessionMinutes(mins) {
    const val = Math.max(0, Math.round(Number(mins) || 0));
    const formatted = val.toLocaleString('id-ID');
    if (val >= 1440 && val % 1440 === 0) {
      return `${formatted} menit (${val / 1440} hari)`;
    }
    if (val >= 60 && val % 60 === 0) {
      return `${formatted} menit (${val / 60} jam)`;
    }
    return `${formatted} menit`;
  },

  getSessionStatus(role) {
    const isAdm = role === 'admin' || role === 'superadmin';
    const defaultTtl = isAdm ? this.DEFAULT_SESSION_MINUTES.admin : this.DEFAULT_SESSION_MINUTES.pegawai;
    let expMs = null;
    let ttlMins = defaultTtl;
    let warnMins = this.DEFAULT_SESSION_MINUTES.warn;
    try {
      const expStr = localStorage.getItem(isAdm ? 'bpmp_adm_session_exp' : 'bpmp_emp_session_exp');
      if (expStr && !Number.isNaN(Number(expStr))) expMs = Number(expStr);
      const savedTtl = Number(localStorage.getItem(isAdm ? 'bpmp_adm_session_ttl_mins' : 'bpmp_emp_session_ttl_mins'));
      if (savedTtl > 0) ttlMins = savedTtl;
      const savedWarn = Number(localStorage.getItem('bpmp_session_warn_mins'));
      if (savedWarn > 0) warnMins = savedWarn;
    } catch (_) {}
    const remainingMins = expMs ? Math.max(0, Math.ceil((expMs - Date.now()) / 60000)) : ttlMins;
    return { ttlMins, warnMins, expMs, remainingMins };
  },

  updateSessionBadges() {
    if (typeof document === 'undefined' || !document.querySelectorAll) return;
    const path = (window.location && window.location.pathname ? window.location.pathname : '').toLowerCase();
    const isAdminPath = path.startsWith('/admin') || path.startsWith('/superadmin');
    const info = this.getSessionStatus(isAdminPath ? 'admin' : 'pegawai');
    const text = `Sesi: ${info.ttlMins.toLocaleString('id-ID')} menit (sisa ${info.remainingMins.toLocaleString('id-ID')} menit)`;
    document.querySelectorAll('[data-bpmp-session-badge="true"]').forEach(el => {
      el.textContent = text;
      el.title = `Durasi sesi ${this.formatSessionMinutes(info.ttlMins)}, peringatan ${info.warnMins} menit sebelum berakhir.`;
    });
  },

  startSessionWatcher() {
    if (this._sessionTimer) clearInterval(this._sessionTimer);
    const check = () => {
      this.updateSessionBadges();
      const path = (window.location.pathname || '').toLowerCase();
      if (path.includes('login') || path === '/' || path.startsWith('/proyektor') || path.startsWith('/sertifikat')) {
        return;
      }
      const isAdminPath = path.startsWith('/admin') || path.startsWith('/superadmin');
      const role = isAdminPath ? 'admin' : 'pegawai';
      const hasSession = isAdminPath
        ? Boolean(localStorage.getItem('adminToken') || sessionStorage.getItem('adminToken'))
        : Boolean(localStorage.getItem('bpmp_auth_nip') || localStorage.getItem('bpmp_auth_user'));
      if (!hasSession) return;

      const { expMs, warnMins } = this.getSessionStatus(role);
      if (!expMs) return;

      const remainingMs = expMs - Date.now();
      const WARN_THRESHOLD_MS = warnMins * 60 * 1000;
      if (remainingMs > 0 && remainingMs <= WARN_THRESHOLD_MS && this._sessionWarnedForExp !== expMs) {
        this._sessionWarnedForExp = expMs;
        const minsLeft = Math.max(1, Math.ceil(remainingMs / 60000));
        this.showSessionWarningModal(role, minsLeft);
      } else if (remainingMs <= 0 && this._sessionWarnedForExp !== -1) {
        this._sessionWarnedForExp = -1;
        this.showToast({
          type: 'warning',
          title: 'Sesi Masuk Berakhir',
          message: 'Sesi masuk Anda telah melewati batas waktu keamanan.',
          nextStep: 'Silakan masuk kembali menggunakan NIP/Username dan kata sandi Anda.'
        });
      }
    };
    this._sessionTimer = setInterval(check, 30000);
    setTimeout(check, 500);
  },

  showSessionWarningModal(role, minsLeft) {
    const modalId = 'bpmpSessionWarningModal';
    let modalEl = document.getElementById(modalId);
    if (modalEl) modalEl.remove();

    const { ttlMins } = this.getSessionStatus(role);
    const fullDurationText = this.formatSessionMinutes(ttlMins);

    const modalHtml = `
      <div class="modal modal-blur fade" id="${modalId}" tabindex="-1" role="dialog" aria-modal="true" data-bs-backdrop="static">
        <div class="modal-dialog modal-dialog-centered" role="document">
          <div class="modal-content">
            <div class="modal-status bg-warning"></div>
            <div class="modal-body p-4 text-center">
              <i class="ti ti-clock-exclamation text-warning" style="font-size: 3rem;"></i>
              <h3 class="fw-bold mt-2 mb-2 text-dark">Sesi Masuk Akan Segera Berakhir</h3>
              <p class="text-secondary mb-0">
                Sesi Anda akan berakhir dalam sekitar <strong>${minsLeft} menit</strong>. Klik tombol di bawah untuk memperpanjang sesi selama <strong>${fullDurationText}</strong> tanpa keluar dari halaman ini.
              </p>
            </div>
            <div class="modal-footer p-3 bg-light d-flex flex-column flex-sm-row gap-2">
              <button type="button" class="btn btn-outline-secondary flex-fill fw-bold" data-bs-dismiss="modal">
                <i class="ti ti-arrow-left me-1"></i> Nanti Saja
              </button>
              <button type="button" class="btn btn-primary flex-fill fw-bold" id="btnExtendSessionNow">
                <i class="ti ti-refresh me-1"></i> Ya, Perpanjang Sesi
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
    document.body.insertAdjacentHTML('beforeend', modalHtml);
    modalEl = document.getElementById(modalId);
    const bsModal = new window.bootstrap.Modal(modalEl);

    document.getElementById('btnExtendSessionNow').addEventListener('click', async () => {
      const btn = document.getElementById('btnExtendSessionNow');
      btn.disabled = true;
      btn.textContent = 'Memperpanjang...';
      try {
        const headers = { 'Content-Type': 'application/json' };
        if (role === 'admin') {
          const tok = localStorage.getItem('adminToken') || sessionStorage.getItem('adminToken');
          if (tok) headers['Authorization'] = `Bearer ${tok}`;
        } else {
          const nip = localStorage.getItem('bpmp_auth_nip');
          if (nip) headers['x-employee-nip'] = nip;
        }
        const res = await fetch('/api/auth/refresh-session', {
          method: 'POST',
          headers,
          body: JSON.stringify({ role })
        });
        const data = await res.json();
        if (data.success) {
          if (role === 'admin' && data.token) {
            localStorage.setItem('adminToken', data.token);
            sessionStorage.setItem('adminToken', data.token);
          }
          if (data.sessionExpiresAt) {
            this.setSessionExpiry(role, data.sessionExpiresAt, data.sessionTtlMinutes, data.warnThresholdMinutes);
          }
          this._sessionWarnedForExp = null;
          bsModal.hide();
          this.showToast(`Sesi masuk berhasil diperpanjang (${this.formatSessionMinutes(data.sessionTtlMinutes || ttlMins)}).`, 'success', 'Anda dapat melanjutkan pekerjaan seperti biasa.');
        } else {
          bsModal.hide();
          this.showToast(data.message || 'Gagal memperpanjang sesi.', 'error', 'Silakan masuk kembali ke sistem.');
        }
      } catch (e) {
        bsModal.hide();
        this.showToast('Koneksi terputus saat memperpanjang sesi.', 'error', 'Periksa internet Anda lalu coba kembali.');
      }
    });

    bsModal.show();
  },

  /**
   * Auto-pasang kontrol huruf A- A A+ & Butuh Bantuan di halaman yang belum punya header bersama
   */
  mountFallbackToolbarIfMissing() {
    if (document.body && document.body.classList.contains('bpmp-projector-page')) return;
    if (document.getElementById('bpmp-public-navbar')) return;
    if (document.getElementById('app-sidebar') || document.getElementById('bpmp-sidebar') || document.getElementById('sidebar-container')) return;
    if (document.getElementById('app-topbar') || document.getElementById('slimHeader')) return;
    const path = (window.location && window.location.pathname ? window.location.pathname : '').toLowerCase();
    const isAdminShellPath = (path === '/admin' || path.startsWith('/admin/') || path.startsWith('/superadmin')) && !path.startsWith('/admin/login');
    if (isAdminShellPath) return;
    if (document.querySelector('[data-bpmp-a11y-mounted="true"]')) return;
    const mountTarget = document.getElementById('bpmpAutoA11yMount');
    if (mountTarget) {
      mountTarget.innerHTML = this.renderA11yControlsHtml();
      return;
    }
    const existingBar = document.querySelector('.bpmp-navbar, header.navbar');
    if (existingBar) {
      const container = existingBar.querySelector('.container-xl, .container-fluid') || existingBar;
      const rightSlot = document.createElement('div');
      rightSlot.className = 'ms-auto d-flex align-items-center';
      rightSlot.innerHTML = this.renderA11yControlsHtml();
      container.appendChild(rightSlot);
      return;
    }
    const strip = document.createElement('div');
    strip.className = 'bpmp-floating-a11y-bar d-print-none';
    strip.innerHTML = `
      <div class="container-xl d-flex align-items-center justify-content-between gap-2 flex-wrap">
        <span class="small fw-semibold" style="color: #0A2240;">BPMP Provinsi Sulawesi Tenggara &bull; Tampilan Ramah Baca</span>
        ${this.renderA11yControlsHtml()}
      </div>
    `;
    document.body.insertBefore(strip, document.body.firstChild);
  },

  initGlobalA11y() {
    this.initFontScale();
    this.enhancePasswordInputs(document);
    this.mountFallbackToolbarIfMissing();
    this.startSessionWatcher();
  },

  /**
   * Render Attendance & Verification Chart using ApexCharts
   * Replaces old Chart.js implementation with design token colors
   */
  renderApexAttendanceChart(containerId, stats) {
    const el = document.getElementById(containerId);
    if (!el || typeof ApexCharts === 'undefined') return null;

    el.innerHTML = '';
    const hadir = stats.hadir || 0;
    const belumHadir = stats.belumHadir || (stats.total ? stats.total - hadir : 0);
    const disetujui = stats.disetujui || 0;
    const pendingLpti = stats.pendingLpti || 0;
    const revisiLpti = stats.revisiLpti || 0;
    const reduceMotion = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const options = {
      series: [hadir, belumHadir, disetujui, pendingLpti, revisiLpti],
      labels: ['Hadir', 'Belum Hadir', 'LPTI Disetujui', 'LPTI Pending', 'LPTI Revisi'],
      colors: ['#1E7B34', '#404040', '#0070C0', '#F2A900', '#B3261E'],
      chart: {
        type: 'donut',
        height: 280,
        fontFamily: 'inherit',
        sparkline: { enabled: false },
        animations: { enabled: !reduceMotion }
      },
      plotOptions: {
        pie: {
          donut: {
            size: '65%',
            labels: {
              show: true,
              total: {
                show: true,
                label: 'Total ASN',
                fontSize: '14px',
                fontWeight: 600,
                formatter: () => stats.total || (hadir + belumHadir)
              }
            }
          }
        }
      },
      legend: {
        position: 'bottom',
        fontSize: '14px',
        fontWeight: 500,
        markers: { radius: 12 }
      },
      tooltip: {
        fillSeriesColor: false,
        theme: 'light'
      },
      dataLabels: { enabled: false }
    };

    const chart = new ApexCharts(el, options);
    chart.render();
    return chart;
  }
};

if (typeof window !== 'undefined') {
  window.BPMPComponents = BPMPComponents;
  // Terapkan ukuran huruf secepat mungkin agar tidak berkedip
  try { BPMPComponents.initFontScale(); } catch (_) {}
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => BPMPComponents.initGlobalA11y());
  } else {
    setTimeout(() => BPMPComponents.initGlobalA11y(), 0);
  }
  window.addEventListener('bpmp:userChanged', () => BPMPComponents.initFontScale());
}
