const fs = require('fs');
const os = require('os');
const path = require('path');
const { PDFDocument, rgb, StandardFonts } = require('pdf-lib');
const fontkit = require('@pdf-lib/fontkit');
const QRCode = require('qrcode');

const ROOT_DIR = __dirname;
const DEFAULT_TEMPLATE_ID = 'template-senin-berseri-2026';
const DEFAULT_FILE_PATH = 'uploads/templates/template-senin-berseri-2026.pdf';
const FONT_DIR = path.join(ROOT_DIR, 'assets', 'fonts');

const DEFAULT_LAYOUT_CONFIG = {
  page: { widthPt: 841.8898, heightPt: 595.2756 },
  elements: {
    nomor: {
      xPct: 50, yPct: 31, align: 'center', prefix: 'Nomor: ',
      font: 'interRegular', sizePt: 11, color: '#283747'
    },
    nama_peserta: {
      xPct: 50, yPct: 42, align: 'center',
      font: 'poppinsRegular', sizePt: 30, minSize: 18, maxWidthPct: 76,
      color: '#182C3E'
    },
    deskripsi: {
      xPct: 50, yPct: 57, align: 'center',
      font: 'interRegular', sizePt: 11, lineHeight: 16, maxWidthPct: 72,
      color: '#344454'
    },
    tanggal_terbit: {
      xPct: 73, yPct: 78, align: 'center',
      font: 'interRegular', sizePt: 10.5, color: '#263746'
    },
    jabatan_ttd: {
      xPct: 73, yPct: 81, align: 'center',
      font: 'interRegular', sizePt: 10.5, color: '#263746'
    },
    qr_code: {
      xPct: 6, yPct: 76, sizePt: 78, quietZone: true,
      caption: 'Pindai untuk verifikasi',
      captionFont: 'interRegular', captionSizePt: 5.5
    }
  }
};

const FONT_FILES = {
  interRegular: { file: 'Inter-Regular.ttf', fallback: StandardFonts.Helvetica },
  interBold: { file: 'Inter-Bold.ttf', fallback: StandardFonts.HelveticaBold },
  poppinsRegular: { file: 'Poppins-Regular.ttf', fallback: StandardFonts.Helvetica },
  poppinsSemiBold: { file: 'Poppins-SemiBold.ttf', fallback: StandardFonts.HelveticaBold }
};

const basePdfCache = new Map();
const fontBytesCache = new Map();
const warnedMissingFonts = new Set();

function invalidateTemplateCache() {
  basePdfCache.clear();
  fontBytesCache.clear();
}

function resolveLocalTemplatePath(filePath) {
  if (!filePath || typeof filePath !== 'string') {
    throw new Error('Lokasi file template tidak valid.');
  }

  const cleanPath = filePath.replace(/^[/\\]+/, '');
  const dataDir = process.env.VERCEL ? os.tmpdir() : ROOT_DIR;
  const candidates = [
    path.resolve(dataDir, cleanPath),
    path.resolve(ROOT_DIR, cleanPath)
  ];
  const allowedRoots = [path.resolve(dataDir), path.resolve(ROOT_DIR)];
  const resolved = candidates.find(candidate => {
    const withinRoot = allowedRoots.some(root => candidate === root || candidate.startsWith(root + path.sep));
    return withinRoot && fs.existsSync(candidate);
  });

  if (!resolved) {
    throw new Error(`File template PDF tidak ditemukan: ${filePath}`);
  }
  if (path.extname(resolved).toLowerCase() !== '.pdf') {
    throw new Error('Base template harus berupa file PDF.');
  }
  return resolved;
}

function readCachedFile(filePath, cache) {
  const stat = fs.statSync(filePath);
  const signature = `${stat.size}:${stat.mtimeMs}`;
  const cached = cache.get(filePath);
  if (cached && cached.signature === signature) return cached.bytes;

  const bytes = fs.readFileSync(filePath);
  cache.set(filePath, { signature, bytes });
  return bytes;
}

function getTemplateRecord({ templateId, eventId, templateRecord, templatePath }) {
  if (templateRecord) return templateRecord;
  if (templatePath) {
    return {
      id: null,
      file_path: templatePath,
      layout_config: DEFAULT_LAYOUT_CONFIG
    };
  }

  const db = require('./sqlite-adapter').getDb();
  let selectedId = templateId || null;
  if (!selectedId && eventId) {
    const event = db.prepare('SELECT template_id FROM events WHERE id = ? LIMIT 1').get(String(eventId));
    selectedId = event?.template_id || null;
  }

  if (selectedId) {
    const selected = db.prepare('SELECT * FROM certificate_templates WHERE id = ? LIMIT 1').get(String(selectedId));
    if (selected) return selected;
  }

  const fallback = db.prepare(
    'SELECT * FROM certificate_templates WHERE is_default = 1 ORDER BY created_at ASC LIMIT 1'
  ).get();
  if (fallback) return fallback;

  return {
    id: DEFAULT_TEMPLATE_ID,
    file_path: DEFAULT_FILE_PATH,
    layout_config: DEFAULT_LAYOUT_CONFIG
  };
}

function parseLayoutConfig(rawConfig) {
  if (!rawConfig) return DEFAULT_LAYOUT_CONFIG;
  const config = typeof rawConfig === 'string' ? JSON.parse(rawConfig) : rawConfig;
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error('Konfigurasi layout template harus berupa objek JSON.');
  }
  return {
    ...DEFAULT_LAYOUT_CONFIG,
    ...config,
    elements: {
      ...DEFAULT_LAYOUT_CONFIG.elements,
      ...(config.elements || {})
    }
  };
}

function getFontBytes(alias) {
  const font = FONT_FILES[alias];
  if (!font) throw new Error(`Alias font tidak dikenal: ${alias}`);

  const fontPath = path.join(FONT_DIR, font.file);
  if (!fs.existsSync(fontPath)) {
    if (!warnedMissingFonts.has(alias)) {
      console.warn(`[Certificate Generator] Font ${font.file} tidak ditemukan; menggunakan Helvetica.`);
      warnedMissingFonts.add(alias);
    }
    return null;
  }
  return readCachedFile(fontPath, fontBytesCache);
}

async function embedFont(doc, alias = 'interRegular') {
  const font = FONT_FILES[alias];
  if (!font) throw new Error(`Alias font tidak dikenal: ${alias}`);
  const bytes = getFontBytes(alias);
  if (!bytes) return doc.embedFont(font.fallback);
  return doc.embedFont(bytes, { subset: true });
}

function finiteNumber(value, name) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`${name} harus berupa angka.`);
  return parsed;
}

function percentCoordinate(pageSize, pct, name) {
  const value = finiteNumber(pct, name);
  if (value < 0 || value > 100) throw new Error(`${name} harus berada pada rentang 0–100.`);
  return pageSize * value / 100;
}

function topLeftToPdf(page, xPct, yPct) {
  const { width, height } = page.getSize();
  return {
    x: percentCoordinate(width, xPct, 'xPct'),
    y: height - percentCoordinate(height, yPct, 'yPct')
  };
}

function parseColor(value, fallback = rgb(0.15, 0.18, 0.22)) {
  if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) return fallback;
  const red = parseInt(value.slice(1, 3), 16) / 255;
  const green = parseInt(value.slice(3, 5), 16) / 255;
  const blue = parseInt(value.slice(5, 7), 16) / 255;
  return rgb(red, green, blue);
}

function wrapText(text, font, size, maxWidth) {
  const output = [];
  for (const paragraph of String(text).split(/\r?\n/)) {
    if (!paragraph.trim()) {
      output.push('');
      continue;
    }

    let line = '';
    for (const word of paragraph.trim().split(/\s+/)) {
      const candidate = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        line = candidate;
        continue;
      }

      if (line) output.push(line);
      if (font.widthOfTextAtSize(word, size) <= maxWidth) {
        line = word;
      } else {
        let chunk = '';
        for (const character of word) {
          if (chunk && font.widthOfTextAtSize(chunk + character, size) > maxWidth) {
            output.push(chunk);
            chunk = character;
          } else {
            chunk += character;
          }
        }
        line = chunk;
      }
    }
    if (line) output.push(line);
  }
  return output;
}

function formatIssuedDate(value) {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return String(value || '');
  return `Kendari, ${new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Makassar'
  }).format(date)}`;
}

function normalizeTextValue(key, value, options, data) {
  if (value !== undefined && value !== null) return String(value);
  if (key === 'nomor') {
    const number = String(options.certNumber || data.nomor || '').trim();
    return number.toLowerCase().startsWith('nomor') ? number : `Nomor: ${number}`;
  }
  if (key === 'nama_peserta') return String(options.employeeName || data.nama || 'Nama Peserta');
  if (key === 'deskripsi') {
    return String(data.deskripsi || data.judul || options.eventTitle || 'Kegiatan Pengembangan Kompetensi ASN');
  }
  if (key === 'tanggal_terbit') return String(data.tanggal_terbit || formatIssuedDate(options.issuedAt || data.issuedAt));
  if (key === 'jabatan_ttd') return String(data.jabatan_ttd || options.jabatanTtd || 'Kepala,');
  return '';
}

async function drawTextElement(page, doc, key, config, options, data) {
  let value;
  if (key === 'nomor' && config.prefix) {
    const number = String(options.certNumber || data.nomor || '').trim();
    value = number.toLowerCase().startsWith(String(config.prefix).trim().toLowerCase())
      ? number
      : `${config.prefix}${number}`;
  }
  const text = normalizeTextValue(key, value, options, data);
  if (!text) return;

  const font = await embedFont(doc, config.font || 'interRegular');
  const size = finiteNumber(config.sizePt === undefined ? 11 : config.sizePt, `${key}.sizePt`);
  const minSize = finiteNumber(config.minSize === undefined ? size : config.minSize, `${key}.minSize`);
  const { width, height } = page.getSize();
  const maxWidth = config.maxWidthPct === undefined
    ? width
    : percentCoordinate(width, config.maxWidthPct, `${key}.maxWidthPct`);
  const { x, y } = topLeftToPdf(page, config.xPct === undefined ? 50 : config.xPct, config.yPct === undefined ? 50 : config.yPct);
  const align = config.align || 'center';
  const color = parseColor(config.color);

  if (key === 'deskripsi') {
    const lines = wrapText(text, font, size, maxWidth);
    const lineHeight = finiteNumber(config.lineHeight === undefined ? size * 1.35 : config.lineHeight, 'deskripsi.lineHeight');
    lines.forEach((line, index) => {
      if (!line) return;
      const lineWidth = font.widthOfTextAtSize(line, size);
      const lineX = align === 'left' ? x : align === 'right' ? x - lineWidth : x - lineWidth / 2;
      const lineY = Math.max(0, Math.min(height, y - index * lineHeight));
      page.drawText(line, { x: lineX, y: lineY, size, font, color });
    });
    return;
  }

  let finalSize = size;
  let textWidth = font.widthOfTextAtSize(text, finalSize);
  while (textWidth > maxWidth && finalSize > minSize) {
    finalSize = Math.max(minSize, finalSize - 0.5);
    textWidth = font.widthOfTextAtSize(text, finalSize);
  }
  const textX = align === 'left' ? x : align === 'right' ? x - textWidth : x - textWidth / 2;
  page.drawText(text, { x: textX, y, size: finalSize, font, color });
}

async function drawQrCode(page, doc, config, options, data) {
  if (options.showQr === false) return;
  const certId = options.certId || data.certId || data.id || options.token || '';
  const baseUrl = String(options.baseUrl || 'https://bpmp-senin-berseri.vercel.app').replace(/\/+$/, '');
  const verifyUrl = options.verifyUrl || `${baseUrl}/sertifikat/${encodeURIComponent(certId)}`;
  const pngBytes = await QRCode.toBuffer(verifyUrl, {
    type: 'png',
    width: 600,
    errorCorrectionLevel: 'Q',
    margin: 1
  });
  const qrImage = await doc.embedPng(pngBytes);
  const { width, height } = page.getSize();
  const x = percentCoordinate(width, config.xPct === undefined ? 6 : config.xPct, 'qr_code.xPct');
  const top = percentCoordinate(height, config.yPct === undefined ? 76 : config.yPct, 'qr_code.yPct');
  const size = finiteNumber(config.sizePt === undefined ? 78 : config.sizePt, 'qr_code.sizePt');
  const caption = String(config.caption || 'Pindai untuk verifikasi');
  const captionSize = finiteNumber(config.captionSizePt === undefined ? 5.5 : config.captionSizePt, 'qr_code.captionSizePt');
  const captionFont = await embedFont(doc, config.captionFont || 'interRegular');
  const captionWidth = captionFont.widthOfTextAtSize(caption, captionSize);
  const qrY = height - top - size;
  const padding = config.quietZone === false ? 0 : 4;
  const panelBottom = qrY - captionSize - 7;

  if (config.quietZone !== false) {
    page.drawRectangle({
      x: x - padding,
      y: panelBottom,
      width: size + padding * 2,
      height: size + captionSize + 12,
      color: rgb(1, 1, 1),
      borderColor: rgb(0.88, 0.9, 0.92),
      borderWidth: 0.5
    });
  }
  page.drawImage(qrImage, { x, y: qrY, width: size, height: size });
  page.drawText(caption, {
    x: x + (size - captionWidth) / 2,
    y: qrY - captionSize - 2,
    size: captionSize,
    font: captionFont,
    color: rgb(0.25, 0.3, 0.36)
  });
}

async function generateCertificatePdf(options = {}) {
  const data = options.data || {};
  const template = getTemplateRecord({
    templateId: options.templateId,
    eventId: options.eventId,
    templateRecord: options.templateRecord,
    templatePath: options.templatePath
  });
  const filePath = resolveLocalTemplatePath(template.file_path || template.filePath || DEFAULT_FILE_PATH);
  const templateBytes = readCachedFile(filePath, basePdfCache);
  const doc = await PDFDocument.load(templateBytes);
  if (doc.getPageCount() < 1) throw new Error('Template PDF tidak memiliki halaman.');
  doc.registerFontkit(fontkit);

  const page = doc.getPage(0);
  const layout = parseLayoutConfig(options.layoutConfig || template.layout_config);
  const elements = layout.elements || {};
  const textFields = ['nomor', 'nama_peserta', 'deskripsi', 'tanggal_terbit', 'jabatan_ttd'];
  for (const key of textFields) {
    if (elements[key]) await drawTextElement(page, doc, key, elements[key], options, data);
  }
  if (elements.qr_code) await drawQrCode(page, doc, elements.qr_code, options, data);

  return doc.save({ useObjectStreams: true });
}

module.exports = {
  DEFAULT_LAYOUT_CONFIG,
  DEFAULT_TEMPLATE_ID,
  generateCertificatePdf,
  invalidateTemplateCache
};
