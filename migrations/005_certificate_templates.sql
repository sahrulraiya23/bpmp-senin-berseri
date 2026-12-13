-- SQLite migration for multi-template certificates and per-event selection.
-- Execute once against the application's SQLite database.

CREATE TABLE IF NOT EXISTS certificate_templates (
  id TEXT PRIMARY KEY,
  nama TEXT NOT NULL,
  file_path TEXT NOT NULL,
  layout_config TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_certificate_templates_single_default
  ON certificate_templates (is_default)
  WHERE is_default = 1;

ALTER TABLE events
  ADD COLUMN template_id TEXT REFERENCES certificate_templates(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_events_template_id ON events (template_id);

INSERT OR IGNORE INTO certificate_templates (
  id, nama, file_path, layout_config, is_default, created_at, updated_at
) VALUES (
  'template-senin-berseri-2026',
  'Template Resmi BPMP Sultra 2026',
  'uploads/templates/template-senin-berseri-2026.pdf',
  '{"page":{"widthPt":841.8898,"heightPt":595.2756},"elements":{"nomor":{"xPct":50,"yPct":31,"align":"center","prefix":"Nomor: ","font":"interRegular","sizePt":11,"color":"#283747"},"nama_peserta":{"xPct":50,"yPct":42,"align":"center","font":"poppinsRegular","sizePt":30,"minSize":18,"maxWidthPct":76,"color":"#182C3E"},"deskripsi":{"xPct":50,"yPct":56.5,"align":"center","font":"interRegular","sizePt":11,"lineHeight":15.5,"maxWidthPct":72,"color":"#344454"},"tanggal_terbit":{"xPct":50,"yPct":68.5,"align":"center","font":"interRegular","sizePt":10.5,"color":"#263746"},"jabatan_ttd":{"xPct":50,"yPct":71.2,"align":"center","font":"interRegular","sizePt":10.5,"color":"#263746"},"qr_code":{"xPct":6,"yPct":75,"sizePt":76,"quietZone":true,"caption":"Pindai untuk verifikasi","captionFont":"interRegular","captionSizePt":7}}}',
  1,
  datetime('now'),
  datetime('now')
);
