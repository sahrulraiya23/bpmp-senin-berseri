const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const path = require('path');
const db = require('../sqlite-adapter');
const { invalidateTemplateCache } = require('../certificate-generator');

test('admin template APIs upload, edit, preview, and assign a template', async (t) => {
  db.setDatabasePath(':memory:');
  const app = require('../server');
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));

  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const loginResponse = await fetch(`${baseUrl}/api/auth/admin-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: 'superadmin',
      password: process.env.SUPERADMIN_PASSWORD || 'Bpmp2026!'
    })
  });
  const login = await loginResponse.json();
  assert.equal(loginResponse.status, 200);
  const authorization = `Bearer ${login.token}`;

  const templateBytes = fs.readFileSync(path.join(__dirname, '..', 'uploads', 'templates', 'template-senin-berseri-2026.pdf'));
  const form = new FormData();
  form.set('nama', 'Template Uji API');
  form.set('layout_config', JSON.stringify({
    elements: {
      ...require('../certificate-generator').DEFAULT_LAYOUT_CONFIG.elements,
      nama_peserta: { ...require('../certificate-generator').DEFAULT_LAYOUT_CONFIG.elements.nama_peserta, xPct: 51 }
    }
  }));
  form.set('is_default', 'false');
  form.set('templateFile', new Blob([templateBytes], { type: 'application/pdf' }), 'template-test.pdf');

  const createResponse = await fetch(`${baseUrl}/api/templates`, {
    method: 'POST',
    headers: { Authorization: authorization },
    body: form
  });
  const created = await createResponse.json();
  assert.equal(createResponse.status, 201);
  assert.equal(created.template.nama, 'Template Uji API');
  const templateId = created.template.id;

  try {
    const previewResponse = await fetch(`${baseUrl}/api/templates/${templateId}/preview`, {
      headers: { Authorization: authorization }
    });
    assert.equal(previewResponse.status, 200);
    assert.match(previewResponse.headers.get('content-type'), /application\/pdf/);
    assert.ok((await previewResponse.arrayBuffer()).byteLength > 200000);

    const event = await db.saveEvent({ id: 'EVT-TEMPLATE-API-TEST', title: 'Uji Template Event' });
    const assignResponse = await fetch(`${baseUrl}/api/events/${event.id}/template`, {
      method: 'PUT',
      headers: { Authorization: authorization, 'Content-Type': 'application/json' },
      body: JSON.stringify({ template_id: templateId })
    });
    const assigned = await assignResponse.json();
    assert.equal(assignResponse.status, 200);
    assert.equal(assigned.event.selectedTemplateId, templateId);

    const updateResponse = await fetch(`${baseUrl}/api/templates/${templateId}`, {
      method: 'PUT',
      headers: { Authorization: authorization, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nama: 'Template Uji API Diubah',
        layout_config: created.template.layout_config,
        is_default: false
      })
    });
    const updated = await updateResponse.json();
    assert.equal(updateResponse.status, 200);
    assert.equal(updated.template.nama, 'Template Uji API Diubah');
  } finally {
    const template = db.getDb().prepare('SELECT file_path FROM certificate_templates WHERE id = ?').get(templateId);
    db.getDb().prepare('DELETE FROM events WHERE id = ?').run('EVT-TEMPLATE-API-TEST');
    db.getDb().prepare('DELETE FROM certificate_templates WHERE id = ?').run(templateId);
    const uploadedFile = template && path.join(__dirname, '..', template.file_path);
    if (uploadedFile && fs.existsSync(uploadedFile)) fs.unlinkSync(uploadedFile);
    invalidateTemplateCache();
  }
});
