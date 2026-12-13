const test = require('node:test');
const assert = require('node:assert/strict');
const { PDFDocument } = require('pdf-lib');
const {
  DEFAULT_LAYOUT_CONFIG,
  generateCertificatePdf,
  buildCertificateFilename,
  buildContentDispositionHeader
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
