const test = require('node:test');
const assert = require('node:assert/strict');
const { PDFDocument } = require('pdf-lib');
const {
  DEFAULT_LAYOUT_CONFIG,
  generateCertificatePdf,
  buildCertificateFilename,
  buildContentDispositionHeader,
  formatEventDateRange,
  buildOfficialCertificateDescription
} = require('../certificate-generator');

const templateRecord = {
  file_path: 'uploads/templates/template-senin-berseri-2026.pdf',
  layout_config: DEFAULT_LAYOUT_CONFIG
};

test('renders a one-page template PDF with embedded text and verification QR', async () => {
  const pdfBytes = await generateCertificatePdf({
    templateRecord,
    certNumber: '0001/C6.26/Sertifikat/KP.04.00/2026',
    employeeName: 'Sri Wahyudi, S.Sos., M.AP., Ph.D., M.Kom.',
    eventTitle: 'Pelatihan Transformasi Digital ASN BPMP Sultra',
    certId: 'PREVIEW2026',
    verifyUrl: 'https://example.test/sertifikat/PREVIEW2026',
    issuedAt: '2026-10-26T09:00:00+08:00',
    data: {
      judul: 'Pelatihan Transformasi Digital ASN BPMP Sultra',
      deskripsi: 'Pelatihan pengembangan kompetensi ASN dengan materi panjang.\nTransformasi digital dan peningkatan mutu layanan pendidikan.\nDiskusi, praktik, evaluasi, dan refleksi kegiatan.',
      tanggal_terbit: 'Kendari, 26 Oktober 2026',
      jabatan_ttd: 'Kepala,'
    }
  });
  const rendered = await PDFDocument.load(pdfBytes);

  assert.equal(rendered.getPageCount(), 1);
  assert.deepEqual(rendered.getPage(0).getSize(), { width: 841.8898, height: 595.2756 });
  assert.equal(rendered.getTitle(), 'Pelatihan Transformasi Digital ASN BPMP Sultra - Sri Wahyudi, S.Sos., M.AP., Ph.D., M.Kom.');
  assert.equal(rendered.getAuthor(), 'BPMP Provinsi Sulawesi Tenggara');
  assert.equal(rendered.getCreator(), 'Aplikasi Senin Berseri BPMP Sultra');
  assert.ok(pdfBytes.length > 200000);

  // Verifikasi sanitasi nama file & header Content-Disposition RFC 5987
  assert.equal(
    buildCertificateFilename('Bimtek: AI/Digital *2026*', 'Dr. H. Ahmad, S.Pd., M.Si.'),
    'Bimtek AI Digital 2026 - Dr. H. Ahmad, S.Pd., M.Si..pdf'.replace('..pdf', '.pdf')
  );
  const cd = buildContentDispositionHeader('attachment', 'Pelatihan Digital ASN', 'Sri Wahyudi, S.Sos., M.AP.');
  assert.match(cd, /^attachment; filename="Pelatihan Digital ASN - Sri Wahyudi, S\.Sos\., M\.AP\.pdf"; filename\*=UTF-8''/);
});

test('rejects percentage coordinates outside the layout range', async () => {
  const layoutConfig = {
    ...DEFAULT_LAYOUT_CONFIG,
    elements: {
      ...DEFAULT_LAYOUT_CONFIG.elements,
      nama_peserta: { ...DEFAULT_LAYOUT_CONFIG.elements.nama_peserta, xPct: 101 }
    }
  };

  await assert.rejects(
    generateCertificatePdf({ templateRecord, layoutConfig, employeeName: 'Nama Uji' }),
    /xPct.*0–100/
  );
});

test('formats official certificate description with locked BPMP Sultra location and Indonesian date ranges', () => {
  // 1 hari
  assert.equal(
    formatEventDateRange('2026-09-19T08:00:00+08:00', '2026-09-19T16:00:00+08:00'),
    '19 September 2026'
  );
  // Multi-hari dalam bulan yang sama
  assert.equal(
    formatEventDateRange('2026-09-19T08:00:00+08:00', '2026-09-20T16:00:00+08:00'),
    '19 s.d. 20 September 2026'
  );
  // Multi-hari lintas bulan
  assert.equal(
    formatEventDateRange('2026-09-29T08:00:00+08:00', '2026-10-02T16:00:00+08:00'),
    '29 September s.d. 2 Oktober 2026'
  );

  // Dengan tema & mengabaikan nama ruangan (Aula Garuda)
  const descWithTema = buildOfficialCertificateDescription({}, {
    peran: 'Peserta',
    judul: 'Peningkatan Kompetensi FGD',
    tema: 'Kearsipan dan Tata Naskah Persuratan Dinas di Lingkup BPMP Sultra Tahun 2026',
    lokasi: 'Aula Garuda',
    tanggal_mulai: '2026-09-19T08:00:00+08:00',
    tanggal_selesai: '2026-09-20T16:00:00+08:00',
    jp: 8
  });
  assert.equal(
    descWithTema,
    'Peserta dalam Peningkatan Kompetensi FGD dengan tema "Kearsipan dan Tata Naskah Persuratan Dinas di Lingkup BPMP Sultra Tahun 2026" yang diselenggarakan di BPMP Provinsi Sulawesi Tenggara\npada tanggal 19 s.d. 20 September 2026 selama 8 JP'
  );
  assert.equal(descWithTema.includes('Aula Garuda'), false);

  // Tanpa tema dan JP = 0 (tidak menampilkan "selama ... JP")
  const descNoJp = buildOfficialCertificateDescription({}, {
    judul: 'Sosialisasi Kebijakan Pendidikan',
    lokasi: 'Aula Utama',
    tanggal_mulai: '2026-09-19T08:00:00+08:00',
    jp: 0
  });
  assert.equal(
    descNoJp,
    'Peserta dalam Sosialisasi Kebijakan Pendidikan yang diselenggarakan di BPMP Provinsi Sulawesi Tenggara\npada tanggal 19 September 2026'
  );
  assert.equal(descNoJp.includes('JP'), false);
  assert.equal(descNoJp.includes('Aula Utama'), false);
});
