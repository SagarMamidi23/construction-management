/* Headless UI pass: loads the real front end in jsdom against the live server,
   signs in, walks every screen and opens every form, failing on any JS error. */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { JSDOM } = require('jsdom');

const BASE = process.env.BASE || 'http://127.0.0.1:4321';
const ROOT = path.join(__dirname, '..');

const errors = [];

function makeDom() {
  const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
  const dom = new JSDOM(html, { url: `${BASE}/`, pretendToBeVisual: true, runScripts: 'dangerously' });
  const { window } = dom;

  // jsdom has no fetch; route the page's requests to the live server.
  window.fetch = (input, init) => {
    const url = String(input).startsWith('http') ? String(input) : BASE + String(input);
    return fetch(url, init);
  };
  window.FormData = global.FormData;
  window.Blob = global.Blob;
  window.File = global.File;
  window.print = () => {};
  window.open = () => null;
  window.onerror = (message) => { errors.push(String(message)); };
  window.addEventListener('error', (e) => errors.push(String(e.message)));
  window.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason && e.reason.message)));

  const code = fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8');
  window.eval(code);
  return window;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Wait until the predicate is true, or fail. */
async function until(window, predicate, label, timeout = 6000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try { if (predicate(window)) return; } catch { /* keep waiting */ }
    await wait(50);
  }
  throw new Error(`timed out waiting for: ${label}`);
}

(async () => {
  const window = makeDom();
  const doc = window.document;
  const text = () => doc.body.textContent.replace(/\s+/g, ' ');
  const $ = (sel) => doc.querySelector(sel);

  console.log('\n1. Login screen');
  await until(window, () => $('#login-form'), 'login form');
  assert.ok(text().includes('Construction Management'), 'title should render');
  console.log('   login form rendered');

  console.log('\n2. Wrong password shows an error');
  $('#u').value = 'admin';
  $('#p').value = 'nope';
  $('#login-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await until(window, () => $('.alert.err'), 'login error');
  console.log(`   alert says: "${$('.alert.err').textContent.trim()}"`);
  assert.ok(text().includes('Incorrect username or password'));
  console.log('   error message shown');

  console.log('\n3. Sign in');
  $('#u').value = 'admin';
  $('#p').value = 'admin123';
  $('#login-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await until(window, () => $('#view') && !text().includes('Loading…'), 'dashboard');
  await wait(400);
  assert.ok($('.sidebar'), 'sidebar should render');
  assert.ok(text().includes('Workers present today'), 'dashboard KPIs should render');
  assert.ok(text().includes('Spend by site'), 'site spend panel should render');
  assert.ok(text().includes('Anna Nagar Residency'), 'site names should appear');
  console.log('   dashboard rendered with live figures');
  console.log(`   excel chip: ${$('.excel-chip') ? $('.excel-chip').textContent.trim() : 'missing'}`);
  assert.ok($('.excel-chip'), 'excel status chip should render');

  const go = async (view, expected) => {
    const btn = doc.querySelector(`[data-nav="${view}"]`);
    assert.ok(btn, `nav button for ${view}`);
    btn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    await until(window, () => doc.body.textContent.includes(expected), `${view} view ("${expected}")`);
    await wait(250);
    console.log(`   ${view}: ok`);
  };

  console.log('\n4. Every screen loads');
  await go('daily', 'Save attendance');
  assert.ok(text().includes('Ravi Kumar'), 'day sheet should list workers');
  assert.ok(text().includes('Total wage bill'), 'day sheet should total the wage bill');
  await go('workers', 'Daily wage');
  assert.ok(text().includes('XXXX XXXX'), 'Aadhaar should be masked in the list');
  await go('sites', 'Total spend, all sites');
  await go('payments', 'Payment register');
  await go('expenses', 'Material and other costs');
  await go('analytics', 'cost trend');
  await go('excel', 'Live Excel workbook');
  assert.ok(text().includes('Site x Month Cost'), 'sheet list should render');
  await go('settings', 'Change password');
  assert.ok(text().includes('total wages earned'), 'calculation help should render');
  assert.ok(text().includes('Aadhaar data'), 'the Aadhaar handling note should render');

  console.log('\n5. Attendance marking works in the UI');
  await go('daily', 'Save attendance');
  const before = text();
  const pick = doc.querySelector('[data-pick="absent"]');
  pick.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await wait(200);
  assert.notStrictEqual(text(), before, 'clicking a status should repaint the sheet');
  const allPresent = doc.querySelector('[data-all="present"]');
  allPresent.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await wait(200);
  assert.ok(doc.querySelectorAll('[data-on="present"]').length >= 2, '"All present" should mark every row');
  console.log('   status buttons and "All present" work');

  console.log('\n6. Analysis period switch');
  await go('analytics', 'cost trend');
  for (const period of ['weekly', 'monthly', 'yearly', 'daily']) {
    doc.querySelector(`[data-period="${period}"]`).dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    await until(window, () => doc.body.textContent.includes(`${period[0].toUpperCase() + period.slice(1)} breakdown`), `${period} breakdown`);
    console.log(`   ${period} report rendered`);
  }

  console.log('\n7. Forms open');
  await go('workers', 'Daily wage');
  doc.querySelector('#w-add').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await until(window, () => doc.querySelector('#worker-form'), 'worker form');
  assert.ok(text().includes('Aadhaar number'), 'worker form should ask for Aadhaar');
  assert.ok(text().includes('Aadhaar card photo'), 'worker form should accept the Aadhaar photo');
  assert.ok(text().includes('Daily wage'), 'worker form should ask for the daily wage');
  console.log('   worker form: name, Aadhaar, photos, daily wage, default site');
  doc.querySelector('[data-close]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await wait(120);

  doc.querySelector('[data-open]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await until(window, () => doc.body.textContent.includes('Attendance history'), 'worker detail');
  assert.ok(text().includes('Days worked by site'), 'detail should break days down by site');
  assert.ok(text().includes('Balance payable'), 'detail should show the balance');
  console.log('   worker detail: days worked by site, attendance history, payments');

  // Reveal the full Aadhaar number.
  const holder = doc.querySelector('[data-aadhaar-full]');
  assert.ok(/XXXX XXXX/.test(holder.textContent), 'Aadhaar should start masked');
  doc.querySelector('[data-reveal]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await wait(120);
  const revealed = doc.querySelector('[data-aadhaar-full]').textContent.trim();
  assert.ok(/^\d{4} \d{4} \d{4}$/.test(revealed), `reveal should show 12 digits, got "${revealed}"`);
  console.log(`   Aadhaar masked by default, revealed on demand (${revealed})`);
  doc.querySelector('[data-close]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await wait(120);

  console.log('\n8. Payment form and balance maths');
  doc.querySelector('[data-pay]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await until(window, () => doc.querySelector('#pay-form'), 'payment form');
  assert.ok(text().includes('Current balance payable'), 'should show the live balance');
  const amount = doc.querySelector('#pay-amount');
  doc.querySelector('[data-fill="full"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await wait(120);
  assert.ok(Number(amount.value) > 0, '"Pay full balance" should fill the amount');
  console.log(`   "Pay full balance" filled ${amount.value}`);
  doc.querySelector('[data-fill="half"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await wait(120);
  console.log(`   "Pay half" filled ${amount.value}`);
  doc.querySelector('[data-close]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await wait(120);

  console.log('\n9. Site and expense forms');
  await go('sites', 'Total spend, all sites');
  doc.querySelector('#s-add').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await until(window, () => doc.querySelector('#site-form'), 'site form');
  console.log('   site form opens');
  doc.querySelector('[data-close]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await wait(120);
  await go('expenses', 'Material and other costs');
  doc.querySelector('#e-add').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await until(window, () => doc.querySelector('#exp-form'), 'expense form');
  console.log('   expense form opens');
  doc.querySelector('[data-close]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));

  console.log('\n10. Sign out');
  doc.querySelector('#logout').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await until(window, () => doc.querySelector('#login-form'), 'login form after sign out');
  assert.strictEqual(window.localStorage.getItem('cms_token'), null, 'token should be cleared');
  console.log('   signed out and token cleared');

  if (errors.length) {
    console.error('\nJavaScript errors during the run:');
    errors.forEach((e) => console.error('  -', e));
    process.exit(1);
  }

  console.log('\nUI pass complete, no JavaScript errors.\n');
  process.exit(0);
})().catch((err) => {
  console.error('\nFAILED:', err.message);
  if (errors.length) errors.forEach((e) => console.error('  js error:', e));
  process.exit(1);
});
