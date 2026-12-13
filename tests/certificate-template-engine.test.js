const test = require('node:test');
const assert = require('node:assert/strict');
const { PDFDocument } = require('pdf-lib');
const {
  DEFAULT_LAYOUT_CONFIG,
  generateCertificatePdf
} = require('../certificate-generator');

const templateRecord = {
  file_path: 'uploads/templates/template-senin-berseri-2026.pdf',
  layout_config: DEFAULT_LAYOUT_CONFIG
};

test('renders a one-page template PDF with embedded text and verification QR', async () => {
  const pdfBytes = await generateCertificatePdf({
    templateRecord,
    certNumber: '800.1.3/SERT/2026/00000001',
    employeeName: 'Sri Wahyudi, S.Sos., M.AP., Ph.D., M.Kom.',
    certId: 'PREVIEW2026',
    verifyUrl: 'https://example.test/sertifikat/PREVIEW2026',
    issuedAt: '2026-10-26T09:00:00+08:00',
    data: {
      deskripsi: 'Pelatihan pengembangan kompetensi ASN dengan materi panjang.\nTransformasi digital dan peningkatan mutu layanan pendidikan.\nDiskusi, praktik, evaluasi, dan refleksi kegiatan.',
      tanggal_terbit: 'Kendari, 26 Oktober 2026',
      jabatan_ttd: 'Kepala,'
    }
  });
  const rendered = await PDFDocument.load(pdfBytes);

  assert.equal(rendered.getPageCount(), 1);
  assert.deepEqual(rendered.getPage(0).getSize(), { width: 841.8898, height: 595.2756 });
  assert.ok(pdfBytes.length > 200000);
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
