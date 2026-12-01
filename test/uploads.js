/* Checks photo upload, protected serving, and replacement cleanup. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const BASE = process.env.BASE || 'http://127.0.0.1:4321/api';
const UPLOAD_DIR = path.join(
  process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, '..', 'data'),
  'uploads');
let token;

async function call(path_, { method = 'GET', body, form, raw = false } = {}) {
  const headers = { Authorization: `Bearer ${token}` };
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path_, { method, headers, body: form || (body ? JSON.stringify(body) : undefined) });
  const type = res.headers.get('content-type') || '';
  const payload = type.includes('json') ? await res.json() : await res.arrayBuffer();
  if (!raw && !res.ok) throw new Error(`${method} ${path_} -> ${res.status} ${JSON.stringify(payload)}`);
  return { status: res.status, payload, type };
}

/* A 1x1 PNG and a 1x1 GIF, built inline so the test needs no fixtures. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

(async () => {
  token = (await call('/auth/login', { method: 'POST', body: { username: 'admin', password: 'admin123' } })).payload.token;

  console.log('\n1. Create a worker with both photos');
  const form = new FormData();
  form.set('name', 'Photo Test Worker');
  form.set('dailyWage', '850');
  form.set('aadhaarNumber', '2020 3030 4040');
  form.set('photo', new Blob([PNG], { type: 'image/png' }), 'worker.png');
  form.set('aadhaarPhoto', new Blob([PNG], { type: 'image/png' }), 'aadhaar.png');
  const worker = (await call('/workers', { method: 'POST', form })).payload;
  assert.ok(worker.photo && worker.aadhaarPhoto, 'both photos should be stored');
  assert.ok(fs.existsSync(path.join(UPLOAD_DIR, worker.photo)), 'photo should exist on disk');
  console.log(`   stored ${worker.photo} and ${worker.aadhaarPhoto} in data/uploads`);

  console.log('\n2. Photos are served only with a token');
  const open = await fetch(`${BASE}/files/${worker.photo}`);
  assert.strictEqual(open.status, 401, 'photos must not be public');
  const authed = await call(`/files/${worker.photo}`);
  assert.ok(authed.payload.byteLength === PNG.length, 'photo should download intact');
  console.log(`   unauthenticated request blocked; authenticated download returned ${authed.payload.byteLength} bytes`);

  console.log('\n3. Replacing a photo removes the old file');
  const oldName = worker.photo;
  const replace = new FormData();
  replace.set('photo', new Blob([PNG], { type: 'image/png' }), 'new.png');
  const updated = (await call(`/workers/${worker.id}`, { method: 'PUT', form: replace })).payload;
  assert.notStrictEqual(updated.photo, oldName, 'a new filename should be stored');
  assert.ok(!fs.existsSync(path.join(UPLOAD_DIR, oldName)), 'the previous photo should be deleted');
  assert.strictEqual(updated.aadhaarPhoto, worker.aadhaarPhoto, 'the untouched photo must be kept');
  console.log(`   ${oldName} replaced by ${updated.photo}; Aadhaar scan untouched`);

  console.log('\n4. Non-image uploads are rejected');
  const badForm = new FormData();
  badForm.set('photo', new Blob([GIF], { type: 'image/gif' }), 'x.gif');
  const bad = await call(`/workers/${worker.id}`, { method: 'PUT', form: badForm, raw: true });
  assert.strictEqual(bad.status, 400, 'unsupported image types must be rejected');
  console.log('   GIF rejected with a clear message:', bad.payload.error);

  console.log('\n5. A worker with no history can be deleted, photos and all');
  const files = [updated.photo, updated.aadhaarPhoto];
  await call(`/workers/${worker.id}`, { method: 'DELETE' });
  for (const f of files) assert.ok(!fs.existsSync(path.join(UPLOAD_DIR, f)), `${f} should be deleted with the worker`);
  console.log('   worker and both photos removed');

  console.log('\n6. A worker with history cannot be deleted');
  const existing = (await call('/workers')).payload.find((w) => w.daysWorked > 0);
  const blocked = await call(`/workers/${existing.id}`, { method: 'DELETE', raw: true });
  assert.strictEqual(blocked.status, 400);
  console.log('   blocked, as expected:', blocked.payload.error);

  console.log('\nUpload checks passed.\n');
})().catch((err) => { console.error('\nFAILED:', err.message); process.exit(1); });
