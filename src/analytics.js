/**
 * Business logic: wage accrual, worker balances, site costing and
 * daily / weekly / monthly / yearly roll-ups.
 *
 * Money model
 * -----------
 *  earned  = sum of wage accrued on every attendance row (wage is snapshotted
 *            at the moment attendance is marked, so later wage changes never
 *            silently rewrite history)
 *  paid    = sum of payments recorded against the worker
 *  balance = earned - paid   (positive = still payable to the worker,
 *                             negative = worker has taken an advance)
 */
const dates = require('./dates');

/** How much of a day each attendance status is worth. */
const DAY_VALUE = { present: 1, half: 0.5, absent: 0 };
const STATUSES = Object.keys(DAY_VALUE);

function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }

/** Wage accrued for one attendance row. */
function computeWage(dailyWage, status, overtimeAmount = 0) {
  const value = DAY_VALUE[status] ?? 0;
  return round2(Number(dailyWage || 0) * value + Number(overtimeAmount || 0));
}

function indexBy(rows, key) {
  const map = new Map();
  for (const row of rows) map.set(row[key], row);
  return map;
}

function inRange(iso, from, to) {
  if (from && iso < from) return false;
  if (to && iso > to) return false;
  return true;
}

/* ----------------------------- worker ledger ----------------------------- */

function workerLedger(db) {
  const ledger = new Map();
  for (const w of db.workers) {
    ledger.set(w.id, {
      workerId: w.id,
      earned: 0,
      paid: 0,
      balance: 0,
      daysWorked: 0,
      presentDays: 0,
      halfDays: 0,
      absentDays: 0,
      overtimeTotal: 0,
      firstWorkDate: null,
      lastWorkDate: null,
      lastPaymentDate: null,
    });
  }
  const fallback = () => ({
    earned: 0, paid: 0, balance: 0, daysWorked: 0, presentDays: 0,
    halfDays: 0, absentDays: 0, overtimeTotal: 0,
    firstWorkDate: null, lastWorkDate: null, lastPaymentDate: null,
  });

  for (const a of db.attendance) {
    const entry = ledger.get(a.workerId);
    if (!entry) continue;
    entry.earned = round2(entry.earned + Number(a.wageAmount || 0));
    entry.overtimeTotal = round2(entry.overtimeTotal + Number(a.overtimeAmount || 0));
    if (a.status === 'present') entry.presentDays += 1;
    if (a.status === 'half') entry.halfDays += 1;
    if (a.status === 'absent') entry.absentDays += 1;
    entry.daysWorked = round2(entry.presentDays + entry.halfDays * 0.5);
    if (a.status !== 'absent') {
      if (!entry.firstWorkDate || a.date < entry.firstWorkDate) entry.firstWorkDate = a.date;
      if (!entry.lastWorkDate || a.date > entry.lastWorkDate) entry.lastWorkDate = a.date;
    }
  }

  for (const p of db.payments) {
    const entry = ledger.get(p.workerId);
    if (!entry) continue;
    entry.paid = round2(entry.paid + Number(p.amount || 0));
    if (!entry.lastPaymentDate || p.date > entry.lastPaymentDate) entry.lastPaymentDate = p.date;
  }

  for (const entry of ledger.values()) entry.balance = round2(entry.earned - entry.paid);
  return { ledger, fallback };
}

/** Workers enriched with their ledger, ready for the UI and the workbook. */
function workersWithLedger(db) {
  const { ledger, fallback } = workerLedger(db);
  const siteMap = indexBy(db.sites, 'id');
  return db.workers.map((w) => {
    const l = ledger.get(w.id) || fallback();
    return {
      ...w,
      siteName: siteMap.get(w.siteId)?.name || '-',
      ...l,
    };
  });
}

/* ------------------------------ period rollup ---------------------------- */

function emptyBucket(meta) {
  return {
    ...meta,
    presentCount: 0,
    halfCount: 0,
    absentCount: 0,
    manDays: 0,
    workersEngaged: 0,
    wages: 0,
    overtime: 0,
    otherExpenses: 0,
    totalCost: 0,
    paidOut: 0,
    sites: 0,
  };
}

/**
 * Roll attendance + expenses + payments into buckets for a period.
 * Buckets are returned oldest-first.
 */
function series(db, period, { from = null, to = null, siteId = null } = {}) {
  const buckets = new Map();
  const workerSets = new Map();
  const siteSets = new Map();

  const touch = (iso) => {
    const meta = dates.bucket(iso, period);
    if (!buckets.has(meta.key)) {
      buckets.set(meta.key, emptyBucket(meta));
      workerSets.set(meta.key, new Set());
      siteSets.set(meta.key, new Set());
    }
    return buckets.get(meta.key);
  };

  for (const a of db.attendance) {
    if (!inRange(a.date, from, to)) continue;
    if (siteId && a.siteId !== siteId) continue;
    const b = touch(a.date);
    const key = dates.bucket(a.date, period).key;
    if (a.status === 'present') b.presentCount += 1;
    if (a.status === 'half') b.halfCount += 1;
    if (a.status === 'absent') b.absentCount += 1;
    b.manDays = round2(b.presentCount + b.halfCount * 0.5);
    b.wages = round2(b.wages + Number(a.wageAmount || 0));
    b.overtime = round2(b.overtime + Number(a.overtimeAmount || 0));
    if (a.status !== 'absent') workerSets.get(key).add(a.workerId);
    siteSets.get(key).add(a.siteId);
  }

  for (const e of db.expenses) {
    if (!inRange(e.date, from, to)) continue;
    if (siteId && e.siteId !== siteId) continue;
    const b = touch(e.date);
    b.otherExpenses = round2(b.otherExpenses + Number(e.amount || 0));
  }

  // Payments are cash leaving the business; they are not attached to a site.
  if (!siteId) {
    for (const p of db.payments) {
      if (!inRange(p.date, from, to)) continue;
      const b = touch(p.date);
      b.paidOut = round2(b.paidOut + Number(p.amount || 0));
    }
  }

  for (const [key, b] of buckets) {
    b.workersEngaged = workerSets.get(key).size;
    b.sites = siteSets.get(key).size;
    b.totalCost = round2(b.wages + b.otherExpenses);
  }

  return [...buckets.values()].sort((a, b) => (a.key < b.key ? -1 : 1));
}

/** Totals for the single period containing `date`. */
function periodSummary(db, period, date, siteId = null) {
  const range = dates.periodRange(date, period);
  const rows = series(db, period, { from: range.from, to: range.to, siteId });
  const total = rows[0] || emptyBucket(range);
  return { ...total, ...range, period };
}

/* ------------------------------ site costing ----------------------------- */

function siteSummary(db, { from = null, to = null } = {}) {
  const out = db.sites.map((s) => ({
    siteId: s.id,
    name: s.name,
    location: s.location || '',
    status: s.status || 'active',
    budget: Number(s.budget || 0),
    startDate: s.startDate || '',
    manDays: 0,
    presentCount: 0,
    halfCount: 0,
    absentCount: 0,
    wages: 0,
    overtime: 0,
    otherExpenses: 0,
    totalSpend: 0,
    workersEngaged: 0,
    firstEntry: null,
    lastEntry: null,
    budgetUsedPct: 0,
  }));
  const byId = indexBy(out, 'siteId');
  const workerSets = new Map(out.map((s) => [s.siteId, new Set()]));

  for (const a of db.attendance) {
    if (!inRange(a.date, from, to)) continue;
    const s = byId.get(a.siteId);
    if (!s) continue;
    if (a.status === 'present') s.presentCount += 1;
    if (a.status === 'half') s.halfCount += 1;
    if (a.status === 'absent') s.absentCount += 1;
    s.manDays = round2(s.presentCount + s.halfCount * 0.5);
    s.wages = round2(s.wages + Number(a.wageAmount || 0));
    s.overtime = round2(s.overtime + Number(a.overtimeAmount || 0));
    if (a.status !== 'absent') workerSets.get(a.siteId).add(a.workerId);
    if (!s.firstEntry || a.date < s.firstEntry) s.firstEntry = a.date;
    if (!s.lastEntry || a.date > s.lastEntry) s.lastEntry = a.date;
  }

  for (const e of db.expenses) {
    if (!inRange(e.date, from, to)) continue;
    const s = byId.get(e.siteId);
    if (!s) continue;
    s.otherExpenses = round2(s.otherExpenses + Number(e.amount || 0));
    if (!s.firstEntry || e.date < s.firstEntry) s.firstEntry = e.date;
    if (!s.lastEntry || e.date > s.lastEntry) s.lastEntry = e.date;
  }

  for (const s of out) {
    s.workersEngaged = workerSets.get(s.siteId).size;
    s.totalSpend = round2(s.wages + s.otherExpenses);
    s.budgetUsedPct = s.budget > 0 ? round2((s.totalSpend / s.budget) * 100) : 0;
  }

  return out.sort((a, b) => b.totalSpend - a.totalSpend);
}

/* -------------------------------- dashboard ------------------------------ */

function dashboard(db, today = dates.todayISO()) {
  const workers = workersWithLedger(db);
  const active = workers.filter((w) => w.status !== 'inactive');
  const outstanding = round2(workers.reduce((sum, w) => sum + Math.max(0, w.balance), 0));
  const advances = round2(workers.reduce((sum, w) => sum + Math.min(0, w.balance), 0));

  return {
    today,
    counts: {
      activeWorkers: active.length,
      totalWorkers: workers.length,
      activeSites: db.sites.filter((s) => (s.status || 'active') === 'active').length,
      totalSites: db.sites.length,
    },
    day: periodSummary(db, 'daily', today),
    week: periodSummary(db, 'weekly', today),
    month: periodSummary(db, 'monthly', today),
    year: periodSummary(db, 'yearly', today),
    money: {
      totalEarned: round2(workers.reduce((s, w) => s + w.earned, 0)),
      totalPaid: round2(workers.reduce((s, w) => s + w.paid, 0)),
      outstanding,
      advances: round2(Math.abs(advances)),
    },
    sites: siteSummary(db),
    topDues: workers
      .filter((w) => w.balance > 0)
      .sort((a, b) => b.balance - a.balance)
      .slice(0, 8)
      .map((w) => ({ id: w.id, name: w.name, balance: w.balance, siteName: w.siteName })),
    recentPayments: [...db.payments]
      .sort((a, b) => (a.date === b.date ? b.id - a.id : (a.date < b.date ? 1 : -1)))
      .slice(0, 8)
      .map((p) => ({
        ...p,
        workerName: db.workers.find((w) => w.id === p.workerId)?.name || '-',
      })),
    trend: series(db, 'daily', { from: dates.addDays(today, -13), to: today }),
  };
}

module.exports = {
  DAY_VALUE, STATUSES, round2, computeWage,
  workerLedger, workersWithLedger,
  series, periodSummary, siteSummary, dashboard,
};
