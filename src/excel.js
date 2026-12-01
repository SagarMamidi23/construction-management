/**
 * Excel sync engine.
 *
 * The workbook at data/Construction-Management.xlsx is a *projection* of the
 * JSON store: after every action taken on the web app the whole workbook is
 * rebuilt, so the sheet on disk always matches the app exactly.
 *
 * Writes are serialised through a promise chain, and if the file is locked
 * (someone has it open in Excel on Windows) the failure is recorded and the
 * next sync retries, rather than losing the change.
 */
const fs = require('fs');
const ExcelJS = require('exceljs');
const { EXCEL_FILE, load } = require('./db');
const drive = require('./drive');
const analytics = require('./analytics');
const dates = require('./dates');

const MONEY = '#,##0.00';
const STATUS_LABEL = { present: 'Present', half: 'Half Day', absent: 'Absent' };

const state = {
  queue: Promise.resolve(),
  lastSyncedAt: null,
  lastError: null,
  pending: false,
  writes: 0,
};

/* ------------------------------- utilities ------------------------------- */

function addSheet(wb, name, columns, rows, { freeze = true, totals = null } = {}) {
  const ws = wb.addWorksheet(name, {
    views: freeze ? [{ state: 'frozen', ySplit: 1 }] : [],
  });
  ws.columns = columns.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width || Math.max(12, c.header.length + 4),
    style: c.money ? { numFmt: MONEY } : c.style || {},
  }));

  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3A5F' } };
  header.alignment = { vertical: 'middle', horizontal: 'left' };
  header.height = 22;

  rows.forEach((row) => ws.addRow(row));

  if (rows.length) {
    ws.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: columns.length },
    };
  }

  if (totals) {
    const row = ws.addRow(totals);
    row.font = { bold: true };
    row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF6' } };
    row.border = { top: { style: 'thin', color: { argb: 'FF1F3A5F' } } };
  }

  // Zebra striping for readability.
  for (let i = 2; i <= rows.length + 1; i += 2) {
    ws.getRow(i).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF6F8FB' } };
  }

  return ws;
}

function sum(rows, field) {
  return analytics.round2(rows.reduce((acc, r) => acc + Number(r[field] || 0), 0));
}

/* -------------------------------- sheets --------------------------------- */

function buildOverview(wb, db, workers, siteRows) {
  const ws = wb.addWorksheet('Overview');
  ws.columns = [{ width: 34 }, { width: 22 }, { width: 22 }, { width: 22 }];

  const title = ws.addRow(['Construction Management - Overview']);
  title.font = { bold: true, size: 16, color: { argb: 'FF1F3A5F' } };
  ws.addRow([`Generated ${new Date().toLocaleString('en-IN')}`]).font = {
    italic: true, color: { argb: 'FF667085' },
  };
  ws.addRow([]);

  const today = dates.todayISO();
  const dash = analytics.dashboard(db, today);

  const section = (label) => {
    const row = ws.addRow([label]);
    row.font = { bold: true, size: 12, color: { argb: 'FFFFFFFF' } };
    row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3A5F' } };
    ws.mergeCells(`A${row.number}:D${row.number}`);
  };

  const kv = (label, value, money = false) => {
    const row = ws.addRow([label, value]);
    row.getCell(1).font = { bold: true };
    if (money) row.getCell(2).numFmt = MONEY;
  };

  section('Head count');
  kv('Active workers', dash.counts.activeWorkers);
  kv('Total workers on record', dash.counts.totalWorkers);
  kv('Active sites', dash.counts.activeSites);
  kv('Total sites', dash.counts.totalSites);
  ws.addRow([]);

  section('Money');
  kv('Total wages accrued (all time)', dash.money.totalEarned, true);
  kv('Total paid to workers', dash.money.totalPaid, true);
  kv('Outstanding payable to workers', dash.money.outstanding, true);
  kv('Advances with workers', dash.money.advances, true);
  kv('Other site expenses (all time)', sum(siteRows, 'otherExpenses'), true);
  kv('Total spend across all sites', sum(siteRows, 'totalSpend'), true);
  ws.addRow([]);

  section('Activity');
  const periodRow = (label, bucketData) => {
    const row = ws.addRow([label, bucketData.manDays, bucketData.wages, bucketData.totalCost]);
    row.getCell(1).font = { bold: true };
    row.getCell(3).numFmt = MONEY;
    row.getCell(4).numFmt = MONEY;
  };
  const head = ws.addRow(['Period', 'Man-days', 'Wages', 'Total cost']);
  head.font = { bold: true };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF6' } };
  periodRow(`Today (${dates.prettyDate(today)})`, dash.day);
  periodRow(`This week (${dash.week.label})`, dash.week);
  periodRow(`This month (${dash.month.label})`, dash.month);
  periodRow(`This year (${dash.year.label})`, dash.year);

  return ws;
}

function buildWorkbook(db) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Construction Management System';
  wb.created = new Date();

  const workers = analytics.workersWithLedger(db);
  const siteRows = analytics.siteSummary(db);
  const siteName = (id) => db.sites.find((s) => s.id === id)?.name || '-';
  const workerName = (id) => db.workers.find((w) => w.id === id)?.name || '-';

  buildOverview(wb, db, workers, siteRows);

  /* --- Sites --- */
  addSheet(wb, 'Sites', [
    { header: 'Site ID', key: 'siteId', width: 10 },
    { header: 'Site Name', key: 'name', width: 28 },
    { header: 'Location', key: 'location', width: 24 },
    { header: 'Status', key: 'status', width: 12 },
    { header: 'Start Date', key: 'startDate', width: 14 },
    { header: 'Budget', key: 'budget', money: true, width: 16 },
    { header: 'Workers Engaged', key: 'workersEngaged', width: 16 },
    { header: 'Man-days', key: 'manDays', width: 12 },
    { header: 'Wages Accrued', key: 'wages', money: true, width: 16 },
    { header: 'Other Expenses', key: 'otherExpenses', money: true, width: 16 },
    { header: 'Total Spend', key: 'totalSpend', money: true, width: 16 },
    { header: 'Budget Used %', key: 'budgetUsedPct', width: 14 },
  ], siteRows, {
    totals: {
      name: 'TOTAL',
      manDays: sum(siteRows, 'manDays'),
      wages: sum(siteRows, 'wages'),
      otherExpenses: sum(siteRows, 'otherExpenses'),
      totalSpend: sum(siteRows, 'totalSpend'),
      budget: sum(siteRows, 'budget'),
    },
  });

  /* --- Workers --- */
  const workerRows = workers.map((w) => ({
    workerId: w.id,
    name: w.name,
    phone: w.phone || '',
    role: w.role || '',
    aadhaar: w.aadhaarNumber || '',
    aadhaarName: w.aadhaarName || '',
    dob: w.dob || '',
    address: w.address || '',
    dailyWage: Number(w.dailyWage || 0),
    siteName: w.siteName,
    joinDate: w.joinDate || '',
    status: w.status || 'active',
    daysWorked: w.daysWorked,
    presentDays: w.presentDays,
    halfDays: w.halfDays,
    absentDays: w.absentDays,
    earned: w.earned,
    paid: w.paid,
    balance: w.balance,
    lastWorkDate: w.lastWorkDate || '',
    lastPaymentDate: w.lastPaymentDate || '',
    photo: w.photo ? 'yes' : 'no',
    aadhaarPhoto: w.aadhaarPhoto ? 'yes' : 'no',
  }));

  const wsWorkers = addSheet(wb, 'Workers', [
    { header: 'Worker ID', key: 'workerId', width: 10 },
    { header: 'Name', key: 'name', width: 24 },
    { header: 'Phone', key: 'phone', width: 14 },
    { header: 'Role / Skill', key: 'role', width: 16 },
    { header: 'Aadhaar No.', key: 'aadhaar', width: 20, style: { numFmt: '@' } },
    { header: 'Name on Aadhaar', key: 'aadhaarName', width: 24 },
    { header: 'Date of Birth', key: 'dob', width: 14 },
    { header: 'Address', key: 'address', width: 34 },
    { header: 'Daily Wage', key: 'dailyWage', money: true, width: 14 },
    { header: 'Default Site', key: 'siteName', width: 22 },
    { header: 'Joined On', key: 'joinDate', width: 14 },
    { header: 'Status', key: 'status', width: 12 },
    { header: 'Days Worked', key: 'daysWorked', width: 13 },
    { header: 'Present', key: 'presentDays', width: 10 },
    { header: 'Half Days', key: 'halfDays', width: 11 },
    { header: 'Absent', key: 'absentDays', width: 10 },
    { header: 'Total Earned', key: 'earned', money: true, width: 16 },
    { header: 'Total Paid', key: 'paid', money: true, width: 16 },
    { header: 'Balance Payable', key: 'balance', money: true, width: 17 },
    { header: 'Last Worked', key: 'lastWorkDate', width: 14 },
    { header: 'Last Paid', key: 'lastPaymentDate', width: 14 },
    { header: 'Photo', key: 'photo', width: 9 },
    { header: 'Aadhaar Scan', key: 'aadhaarPhoto', width: 13 },
  ], workerRows, {
    totals: {
      name: 'TOTAL',
      daysWorked: sum(workerRows, 'daysWorked'),
      earned: sum(workerRows, 'earned'),
      paid: sum(workerRows, 'paid'),
      balance: sum(workerRows, 'balance'),
    },
  });
  wsWorkers.getColumn('aadhaar').numFmt = '@';

  /* --- Attendance (the day book) --- */
  const attendanceRows = [...db.attendance]
    .sort((a, b) => (a.date === b.date ? a.id - b.id : (a.date < b.date ? -1 : 1)))
    .map((a) => ({
      entryId: a.id,
      date: a.date,
      day: new Date(dates.parseISO(a.date)).toLocaleDateString('en-IN', { weekday: 'short' }),
      siteName: siteName(a.siteId),
      workerId: a.workerId,
      workerName: workerName(a.workerId),
      status: STATUS_LABEL[a.status] || a.status,
      dayValue: analytics.DAY_VALUE[a.status] ?? 0,
      dailyWage: Number(a.dailyWageSnapshot || 0),
      overtimeAmount: Number(a.overtimeAmount || 0),
      wageAmount: Number(a.wageAmount || 0),
      workDescription: a.workDescription || '',
      markedBy: a.markedBy || '',
      markedAt: a.updatedAt || a.createdAt || '',
    }));

  addSheet(wb, 'Attendance', [
    { header: 'Entry ID', key: 'entryId', width: 10 },
    { header: 'Date', key: 'date', width: 13 },
    { header: 'Day', key: 'day', width: 8 },
    { header: 'Site', key: 'siteName', width: 22 },
    { header: 'Worker ID', key: 'workerId', width: 10 },
    { header: 'Worker', key: 'workerName', width: 24 },
    { header: 'Status', key: 'status', width: 12 },
    { header: 'Day Value', key: 'dayValue', width: 11 },
    { header: 'Daily Wage', key: 'dailyWage', money: true, width: 14 },
    { header: 'Overtime / Extra', key: 'overtimeAmount', money: true, width: 16 },
    { header: 'Wage Earned', key: 'wageAmount', money: true, width: 15 },
    { header: 'Work Done', key: 'workDescription', width: 44 },
    { header: 'Marked By', key: 'markedBy', width: 16 },
    { header: 'Marked At', key: 'markedAt', width: 22 },
  ], attendanceRows, {
    totals: {
      workerName: 'TOTAL',
      dayValue: sum(attendanceRows, 'dayValue'),
      overtimeAmount: sum(attendanceRows, 'overtimeAmount'),
      wageAmount: sum(attendanceRows, 'wageAmount'),
    },
  });

  /* --- Payments --- */
  const paymentRows = [...db.payments]
    .sort((a, b) => (a.date === b.date ? a.id - b.id : (a.date < b.date ? -1 : 1)))
    .map((p) => ({
      paymentId: p.id,
      date: p.date,
      workerId: p.workerId,
      workerName: workerName(p.workerId),
      siteName: p.siteId ? siteName(p.siteId) : '-',
      amount: Number(p.amount || 0),
      mode: p.mode || 'cash',
      note: p.note || '',
      recordedBy: p.recordedBy || '',
      recordedAt: p.createdAt || '',
    }));

  addSheet(wb, 'Payments', [
    { header: 'Payment ID', key: 'paymentId', width: 12 },
    { header: 'Date', key: 'date', width: 13 },
    { header: 'Worker ID', key: 'workerId', width: 10 },
    { header: 'Worker', key: 'workerName', width: 24 },
    { header: 'Site', key: 'siteName', width: 22 },
    { header: 'Amount Paid', key: 'amount', money: true, width: 16 },
    { header: 'Mode', key: 'mode', width: 12 },
    { header: 'Note', key: 'note', width: 34 },
    { header: 'Recorded By', key: 'recordedBy', width: 16 },
    { header: 'Recorded At', key: 'recordedAt', width: 22 },
  ], paymentRows, {
    totals: { workerName: 'TOTAL', amount: sum(paymentRows, 'amount') },
  });

  /* --- Other site expenses --- */
  const expenseRows = [...db.expenses]
    .sort((a, b) => (a.date === b.date ? a.id - b.id : (a.date < b.date ? -1 : 1)))
    .map((e) => ({
      expenseId: e.id,
      date: e.date,
      siteName: siteName(e.siteId),
      category: e.category || 'other',
      description: e.description || '',
      vendor: e.vendor || '',
      amount: Number(e.amount || 0),
      recordedBy: e.recordedBy || '',
    }));

  addSheet(wb, 'Site Expenses', [
    { header: 'Expense ID', key: 'expenseId', width: 12 },
    { header: 'Date', key: 'date', width: 13 },
    { header: 'Site', key: 'siteName', width: 22 },
    { header: 'Category', key: 'category', width: 16 },
    { header: 'Description', key: 'description', width: 38 },
    { header: 'Vendor', key: 'vendor', width: 20 },
    { header: 'Amount', key: 'amount', money: true, width: 16 },
    { header: 'Recorded By', key: 'recordedBy', width: 16 },
  ], expenseRows, {
    totals: { description: 'TOTAL', amount: sum(expenseRows, 'amount') },
  });

  /* --- Worker ledger (earned vs paid, per worker) --- */
  const ledgerRows = workers.map((w) => ({
    workerId: w.id,
    name: w.name,
    siteName: w.siteName,
    dailyWage: Number(w.dailyWage || 0),
    daysWorked: w.daysWorked,
    earned: w.earned,
    paid: w.paid,
    balance: w.balance,
    state: w.balance > 0 ? 'Payable' : (w.balance < 0 ? 'Advance given' : 'Settled'),
  }));

  addSheet(wb, 'Worker Ledger', [
    { header: 'Worker ID', key: 'workerId', width: 10 },
    { header: 'Worker', key: 'name', width: 24 },
    { header: 'Default Site', key: 'siteName', width: 22 },
    { header: 'Daily Wage', key: 'dailyWage', money: true, width: 14 },
    { header: 'Days Worked', key: 'daysWorked', width: 13 },
    { header: 'Earned', key: 'earned', money: true, width: 16 },
    { header: 'Paid', key: 'paid', money: true, width: 16 },
    { header: 'Balance', key: 'balance', money: true, width: 16 },
    { header: 'Position', key: 'state', width: 16 },
  ], ledgerRows, {
    totals: {
      name: 'TOTAL',
      daysWorked: sum(ledgerRows, 'daysWorked'),
      earned: sum(ledgerRows, 'earned'),
      paid: sum(ledgerRows, 'paid'),
      balance: sum(ledgerRows, 'balance'),
    },
  });

  /* --- Period summaries --- */
  const periodColumns = [
    { header: 'Period', key: 'label', width: 26 },
    { header: 'From', key: 'from', width: 13 },
    { header: 'To', key: 'to', width: 13 },
    { header: 'Sites Active', key: 'sites', width: 13 },
    { header: 'Workers Engaged', key: 'workersEngaged', width: 16 },
    { header: 'Present', key: 'presentCount', width: 10 },
    { header: 'Half Day', key: 'halfCount', width: 11 },
    { header: 'Absent', key: 'absentCount', width: 10 },
    { header: 'Man-days', key: 'manDays', width: 12 },
    { header: 'Wages', key: 'wages', money: true, width: 16 },
    { header: 'Overtime', key: 'overtime', money: true, width: 14 },
    { header: 'Other Expenses', key: 'otherExpenses', money: true, width: 16 },
    { header: 'Total Cost', key: 'totalCost', money: true, width: 16 },
    { header: 'Paid Out', key: 'paidOut', money: true, width: 16 },
  ];

  for (const [period, sheet] of [
    ['daily', 'Daily Analysis'],
    ['weekly', 'Weekly Analysis'],
    ['monthly', 'Monthly Analysis'],
    ['yearly', 'Yearly Analysis'],
  ]) {
    const rows = analytics.series(db, period);
    addSheet(wb, sheet, periodColumns, rows, {
      totals: {
        label: 'TOTAL',
        presentCount: sum(rows, 'presentCount'),
        halfCount: sum(rows, 'halfCount'),
        absentCount: sum(rows, 'absentCount'),
        manDays: sum(rows, 'manDays'),
        wages: sum(rows, 'wages'),
        overtime: sum(rows, 'overtime'),
        otherExpenses: sum(rows, 'otherExpenses'),
        totalCost: sum(rows, 'totalCost'),
        paidOut: sum(rows, 'paidOut'),
      },
    });
  }

  /* --- Site x Month cost matrix --- */
  const months = [...new Set([
    ...db.attendance.map((a) => a.date.slice(0, 7)),
    ...db.expenses.map((e) => e.date.slice(0, 7)),
  ])].sort();

  if (months.length) {
    const matrixColumns = [
      { header: 'Site', key: 'site', width: 26 },
      ...months.map((m) => ({ header: m, key: m, money: true, width: 14 })),
      { header: 'Total', key: 'total', money: true, width: 16 },
    ];
    const matrixRows = db.sites.map((s) => {
      const row = { site: s.name, total: 0 };
      for (const m of months) row[m] = 0;
      for (const a of db.attendance) {
        if (a.siteId !== s.id) continue;
        const m = a.date.slice(0, 7);
        row[m] = analytics.round2(row[m] + Number(a.wageAmount || 0));
      }
      for (const e of db.expenses) {
        if (e.siteId !== s.id) continue;
        const m = e.date.slice(0, 7);
        row[m] = analytics.round2(row[m] + Number(e.amount || 0));
      }
      row.total = analytics.round2(months.reduce((acc, m) => acc + row[m], 0));
      return row;
    });
    const totals = { site: 'TOTAL', total: sum(matrixRows, 'total') };
    for (const m of months) totals[m] = sum(matrixRows, m);
    addSheet(wb, 'Site x Month Cost', matrixColumns, matrixRows, { totals });
  }

  return wb;
}

/* --------------------------------- sync ---------------------------------- */

async function writeNow() {
  const db = load();
  const wb = buildWorkbook(db);
  const tmp = `${EXCEL_FILE}.tmp`;
  await wb.xlsx.writeFile(tmp);
  fs.renameSync(tmp, EXCEL_FILE);
  drive.schedulePush(EXCEL_FILE);
  state.writes += 1;
  state.lastSyncedAt = new Date().toISOString();
  state.lastError = null;
  state.pending = false;
}

/**
 * Queue a rebuild. Never throws: a locked file is reported through
 * `status()` and retried on the next action.
 */
function sync() {
  state.queue = state.queue.then(async () => {
    try {
      await writeNow();
    } catch (err) {
      state.pending = true;
      state.lastError = err.code === 'EBUSY' || err.code === 'EPERM'
        ? 'The Excel file is open in another program. Close it - the next action will write the pending changes.'
        : err.message;
    }
  });
  return state.queue;
}

function status() {
  return {
    file: EXCEL_FILE,
    exists: fs.existsSync(EXCEL_FILE),
    size: fs.existsSync(EXCEL_FILE) ? fs.statSync(EXCEL_FILE).size : 0,
    lastSyncedAt: state.lastSyncedAt,
    pending: state.pending,
    error: state.lastError,
    writes: state.writes,
  };
}

module.exports = { sync, status, buildWorkbook, writeNow, EXCEL_FILE };
