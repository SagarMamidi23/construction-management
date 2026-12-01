/* End-to-end smoke test: drives the HTTP API exactly like the web app does. */
const assert = require('assert');

const BASE = process.env.BASE || 'http://127.0.0.1:4321/api';
let token = null;
const log = (...a) => console.log('  ', ...a);

async function call(path, { method = 'GET', body, form, raw = false } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path, { method, headers, body: form || (body ? JSON.stringify(body) : undefined) });
  const type = res.headers.get('content-type') || '';
  const payload = type.includes('json') ? await res.json() : await res.text();
  if (!raw && !res.ok) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(payload)}`);
  return { status: res.status, payload };
}

function iso(offsetDays) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

(async () => {
  console.log('\n1. Authentication');
  const bad = await call('/auth/login', { method: 'POST', body: { username: 'admin', password: 'nope' }, raw: true });
  assert.strictEqual(bad.status, 401, 'wrong password must be rejected');
  log('wrong password rejected');

  const login = await call('/auth/login', { method: 'POST', body: { username: 'admin', password: 'admin123' } });
  token = login.payload.token;
  assert.strictEqual(login.payload.user.role, 'admin');
  log('admin signed in');

  const noAuth = await fetch(`${BASE}/workers`);
  assert.strictEqual(noAuth.status, 401, 'unauthenticated requests must be rejected');
  log('unauthenticated request blocked');

  console.log('\n2. Sites');
  const siteA = (await call('/sites', { method: 'POST', body: { name: 'Anna Nagar Residency', location: 'Chennai', budget: 2500000, startDate: iso(-40) } })).payload;
  const siteB = (await call('/sites', { method: 'POST', body: { name: 'OMR Office Block', location: 'Chennai', budget: 1800000, startDate: iso(-20) } })).payload;
  log(`created sites #${siteA.id} and #${siteB.id}`);

  const dupe = await call('/sites', { method: 'POST', body: { name: 'anna nagar residency' }, raw: true });
  assert.strictEqual(dupe.status, 400, 'duplicate site names must be rejected');
  log('duplicate site name rejected');

  console.log('\n3. Workers');
  const mkWorker = async (name, wage, siteId, aadhaar, role) => {
    const form = new FormData();
    form.set('name', name);
    form.set('dailyWage', String(wage));
    form.set('siteId', String(siteId));
    form.set('aadhaarNumber', aadhaar);
    form.set('role', role);
    form.set('phone', '9876500000');
    form.set('joinDate', iso(-35));
    const res = await call('/workers', { method: 'POST', form });
    return res.payload;
  };

  const ravi = await mkWorker('Ravi Kumar', 900, siteA.id, '1111 2222 3333', 'Mason');
  const suresh = await mkWorker('Suresh M', 700, siteA.id, '444455556666', 'Helper');
  const anand = await mkWorker('Anand P', 1200, siteB.id, '7777-8888-9999', 'Bar bender');
  log(`created workers: ${[ravi, suresh, anand].map((w) => `${w.name} @ ${w.dailyWage}/day`).join(', ')}`);
  assert.strictEqual(ravi.aadhaarNumber, '111122223333', 'Aadhaar must be normalised to 12 digits');

  const badAadhaar = await call('/workers', { method: 'POST', form: (() => { const f = new FormData(); f.set('name', 'X'); f.set('dailyWage', '500'); f.set('aadhaarNumber', '12345'); return f; })(), raw: true });
  assert.strictEqual(badAadhaar.status, 400, 'short Aadhaar must be rejected');
  log('invalid Aadhaar rejected');

  const dupAadhaar = await call('/workers', { method: 'POST', form: (() => { const f = new FormData(); f.set('name', 'Y'); f.set('dailyWage', '500'); f.set('aadhaarNumber', '111122223333'); return f; })(), raw: true });
  assert.strictEqual(dupAadhaar.status, 400, 'duplicate Aadhaar must be rejected');
  log('duplicate Aadhaar rejected');

  console.log('\n4. Attendance');
  // Ten working days at site A for Ravi and Suresh.
  for (let i = 10; i >= 1; i -= 1) {
    await call('/attendance/bulk', {
      method: 'POST',
      body: {
        date: iso(-i),
        siteId: siteA.id,
        workDescription: 'Ground floor slab work',
        entries: [
          { workerId: ravi.id, status: i === 4 ? 'absent' : (i === 5 ? 'half' : 'present'), overtimeAmount: i === 2 ? 200 : 0 },
          { workerId: suresh.id, status: 'present' },
        ],
      },
    });
  }
  // Three days at site B for Anand.
  for (let i = 3; i >= 1; i -= 1) {
    await call('/attendance/bulk', {
      method: 'POST',
      body: { date: iso(-i), siteId: siteB.id, workDescription: 'Column reinforcement', entries: [{ workerId: anand.id, status: 'present' }] },
    });
  }
  log('marked 10 days at site A, 3 days at site B');

  const future = await call('/attendance/bulk', { method: 'POST', body: { date: iso(3), siteId: siteA.id, entries: [{ workerId: ravi.id, status: 'present' }] }, raw: true });
  assert.strictEqual(future.status, 400, 'future attendance must be rejected');
  log('future-dated attendance rejected');

  // Re-marking the same day must update, never duplicate.
  const again = await call('/attendance/bulk', { method: 'POST', body: { date: iso(-1), siteId: siteA.id, entries: [{ workerId: ravi.id, status: 'present' }] } });
  assert.strictEqual(again.payload.created, 0);
  assert.strictEqual(again.payload.updated, 1);
  const allAttendance = (await call('/attendance')).payload;
  const ravisDays = allAttendance.filter((a) => a.workerId === ravi.id && a.date === iso(-1));
  assert.strictEqual(ravisDays.length, 1, 'one entry per worker per day');
  log('re-marking a day updates in place (no double pay)');

  console.log('\n5. Wage maths');
  const workers = (await call('/workers')).payload;
  const r = workers.find((w) => w.id === ravi.id);
  // 10 days: 8 present (one with 200 overtime), 1 half, 1 absent
  const expectedEarned = 8 * 900 + 0.5 * 900 + 200;
  assert.strictEqual(r.earned, expectedEarned, `expected ${expectedEarned}, got ${r.earned}`);
  assert.strictEqual(r.daysWorked, 8.5);
  assert.strictEqual(r.presentDays, 8);
  assert.strictEqual(r.halfDays, 1);
  assert.strictEqual(r.absentDays, 1);
  log(`Ravi: ${r.daysWorked} days worked, earned ${r.earned} (8x900 + half day + 200 overtime)`);

  const s = workers.find((w) => w.id === suresh.id);
  assert.strictEqual(s.earned, 10 * 700);
  log(`Suresh: ${s.daysWorked} days, earned ${s.earned}`);

  console.log('\n6. Payments reduce the balance immediately');
  const pay1 = (await call('/payments', { method: 'POST', body: { workerId: ravi.id, amount: 5000, mode: 'cash', note: 'Part payment' } })).payload;
  assert.strictEqual(pay1.balanceBefore, expectedEarned);
  assert.strictEqual(pay1.balanceAfter, expectedEarned - 5000);
  log(`paid 5000 -> balance ${pay1.balanceBefore} became ${pay1.balanceAfter}`);

  const over = await call('/payments', { method: 'POST', body: { workerId: ravi.id, amount: 999999 }, raw: true });
  assert.strictEqual(over.status, 409, 'overpayment must ask for confirmation');
  assert.strictEqual(over.payload.error, 'advance_required');
  log('overpayment asks for confirmation before recording an advance');

  const advance = (await call('/payments', { method: 'POST', body: { workerId: suresh.id, amount: 8000, allowAdvance: true, mode: 'upi' } })).payload;
  assert.strictEqual(advance.balanceAfter, 7000 - 8000);
  log(`advance recorded: Suresh balance is ${advance.balanceAfter}`);

  console.log('\n7. Site expenses and site costing');
  await call('/expenses', { method: 'POST', body: { siteId: siteA.id, category: 'material', description: '50 bags cement', amount: 19500, vendor: 'Sri Traders', date: iso(-3) } });
  await call('/expenses', { method: 'POST', body: { siteId: siteB.id, category: 'transport', description: 'Steel delivery', amount: 4200, date: iso(-2) } });

  const sites = (await call('/sites')).payload;
  const a = sites.find((x) => x.id === siteA.id);
  const b = sites.find((x) => x.id === siteB.id);
  assert.strictEqual(a.wages, expectedEarned + 7000);
  assert.strictEqual(a.otherExpenses, 19500);
  assert.strictEqual(a.totalSpend, expectedEarned + 7000 + 19500);
  assert.strictEqual(b.totalSpend, 3 * 1200 + 4200);
  log(`site A spend ${a.totalSpend} (wages ${a.wages} + other ${a.otherExpenses}); site B spend ${b.totalSpend}`);
  assert.ok(a.budgetUsedPct > 0 && a.budgetUsedPct < 100);
  log(`site A budget used ${a.budgetUsedPct}%`);

  console.log('\n8. Worker detail: days worked with site name and date');
  const detail = (await call(`/workers/${ravi.id}`)).payload;
  assert.strictEqual(detail.attendance.length, 10);
  assert.ok(detail.attendance.every((x) => x.siteName && x.date));
  assert.strictEqual(detail.siteBreakdown[0].siteName, 'Anna Nagar Residency');
  assert.strictEqual(detail.siteBreakdown[0].days, 8.5);
  log(`${detail.attendance.length} attendance rows, each with site name and date`);
  log(`site breakdown: ${detail.siteBreakdown.map((x) => `${x.siteName} = ${x.days} days / ${x.earned}`).join(', ')}`);

  console.log('\n9. Analysis for every period');
  for (const period of ['daily', 'weekly', 'monthly', 'yearly']) {
    const rep = (await call(`/analytics?period=${period}`)).payload;
    assert.ok(rep.series.length >= 1, `${period} series should have rows`);
    assert.ok(rep.current.label);
    log(`${period}: ${rep.series.length} bucket(s), current period cost ${rep.current.totalCost}`);
  }
  const monthly = (await call('/analytics?period=monthly')).payload;
  const monthTotal = monthly.series.reduce((acc, x) => acc + x.totalCost, 0);
  const siteTotal = sites.reduce((acc, x) => acc + x.totalSpend, 0);
  assert.strictEqual(monthTotal, siteTotal, 'monthly totals must equal total site spend');
  log(`monthly totals (${monthTotal}) match total site spend (${siteTotal})`);

  const filtered = (await call(`/analytics?period=daily&siteId=${siteB.id}`)).payload;
  assert.strictEqual(filtered.series.length, 3);
  log('site filter works on the daily report');

  console.log('\n10. Day sheet');
  const sheetData = (await call(`/attendance/sheet?date=${iso(-1)}&siteId=${siteA.id}`)).payload;
  assert.strictEqual(sheetData.workers.length, 2);
  assert.ok(sheetData.workers.every((w) => w.marked));
  const all = (await call(`/attendance/sheet?date=${iso(-1)}&siteId=${siteA.id}&includeAll=true`)).payload;
  assert.strictEqual(all.workers.length, 3);
  log('day sheet returns site workers, and all workers when asked');

  console.log('\n11. Supervisor permissions');
  const supervisorToken = (await call('/auth/login', { method: 'POST', body: { username: 'supervisor', password: 'supervisor123' } })).payload.token;
  const adminToken = token;
  token = supervisorToken;
  const blocked = await call('/payments', { method: 'POST', body: { workerId: ravi.id, amount: 100 }, raw: true });
  assert.strictEqual(blocked.status, 403, 'supervisor must not record payments');
  const allowed = await call('/attendance/bulk', { method: 'POST', body: { date: iso(-1), siteId: siteA.id, entries: [{ workerId: suresh.id, status: 'present', workDescription: 'Plastering' }] }, raw: true });
  assert.strictEqual(allowed.status, 200, 'supervisor must be able to mark attendance');
  log('supervisor can mark attendance but cannot record payments');
  token = adminToken;

  console.log('\n12. Clearing a marked day deletes the entry');
  const before = (await call('/attendance')).payload.length;
  const cleared = await call('/attendance/bulk', { method: 'POST', body: { date: iso(-1), siteId: siteA.id, entries: [{ workerId: suresh.id, status: 'none' }] } });
  assert.strictEqual(cleared.payload.removed, 1);
  const after = (await call('/attendance')).payload.length;
  assert.strictEqual(after, before - 1);
  log('clearing a row removed the attendance entry');
  // restore it
  await call('/attendance/bulk', { method: 'POST', body: { date: iso(-1), siteId: siteA.id, entries: [{ workerId: suresh.id, status: 'present', workDescription: 'Plastering' }] } });

  console.log('\n13. Excel workbook');
  // Workbook writes are queued, so flush the queue before inspecting it.
  const status = (await call('/excel/rebuild', { method: 'POST' })).payload;
  assert.ok(status.exists, 'workbook must exist on disk');
  assert.ok(!status.error, `workbook error: ${status.error}`);
  assert.ok(status.writes > 10, 'workbook should be rewritten on every action');
  log(`workbook written ${status.writes} times, ${(status.size / 1024).toFixed(1)} KB at ${status.file}`);

  console.log('\nAll API checks passed.\n');
  process.exit(0);
})().catch((err) => {
  console.error('\nFAILED:', err.message);
  process.exit(1);
});
