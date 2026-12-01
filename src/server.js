/**
 * Construction Management System - local API + web server.
 *
 * Runs entirely on your own machine. Nothing is sent anywhere: the data lives
 * in data/database.json, worker photos in data/uploads/, and the live Excel
 * workbook in data/Construction-Management.xlsx.
 */
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');

const dbm = require('./db');
const dates = require('./dates');
const analytics = require('./analytics');
const excel = require('./excel');
const drive = require('./drive');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const app = express();

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));

/* ------------------------------ file uploads ----------------------------- */

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, dbm.UPLOAD_DIR),
  filename: (req, file, cb) => {
    const safe = path.extname(file.originalname || '').toLowerCase().replace(/[^.a-z0-9]/g, '') || '.jpg';
    cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${safe}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 6 * 1024 * 1024, files: 2 },
  fileFilter: (req, file, cb) => {
    if (/^image\/(jpeg|png|webp|jpg)$/.test(file.mimetype)) return cb(null, true);
    cb(new Error('Only JPG, PNG or WEBP images are allowed'));
  },
});

const workerUpload = upload.fields([
  { name: 'photo', maxCount: 1 },
  { name: 'aadhaarPhoto', maxCount: 1 },
]);

/* --------------------------------- auth ---------------------------------- */

const sessions = new Map(); // token -> { userId, username, name, role, expiresAt }
const SESSION_MS = 12 * 60 * 60 * 1000;

function issueToken(user) {
  const token = crypto.randomBytes(24).toString('hex');
  sessions.set(token, {
    userId: user.id,
    username: user.username,
    name: user.name,
    role: user.role,
    expiresAt: Date.now() + SESSION_MS,
  });
  return token;
}

function readToken(req) {
  const header = req.get('authorization') || '';
  if (header.startsWith('Bearer ')) return header.slice(7);
  return req.query.token || null;
}

function requireAuth(req, res, next) {
  const token = readToken(req);
  const session = token && sessions.get(token);
  if (!session || session.expiresAt < Date.now()) {
    if (token) sessions.delete(token);
    return res.status(401).json({ error: 'Please sign in again.' });
  }
  session.expiresAt = Date.now() + SESSION_MS;
  req.user = session;
  next();
}

function requireAdmin(req, res, next) {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Only an administrator can do this.' });
  }
  next();
}

/* ------------------------------- validation ------------------------------ */

class Invalid extends Error {}

function str(value, field, { required = true, max = 400 } = {}) {
  const v = value === undefined || value === null ? '' : String(value).trim();
  if (!v && required) throw new Invalid(`${field} is required.`);
  if (v.length > max) throw new Invalid(`${field} is too long (max ${max} characters).`);
  return v;
}

function money(value, field, { required = true, min = 0 } = {}) {
  if ((value === undefined || value === null || value === '') && !required) return 0;
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Invalid(`${field} must be a number.`);
  if (n < min) throw new Invalid(`${field} cannot be less than ${min}.`);
  return analytics.round2(n);
}

function isoDate(value, field, { required = true } = {}) {
  if (!value && !required) return null;
  const v = String(value || '').trim();
  if (!dates.isValidISO(v)) throw new Invalid(`${field} must be a valid date (YYYY-MM-DD).`);
  return v;
}

function normalizeAadhaar(value, { required = true } = {}) {
  const raw = String(value || '').replace(/[\s-]/g, '');
  if (!raw) {
    if (required) throw new Invalid('Aadhaar number is required.');
    return '';
  }
  if (!/^\d{12}$/.test(raw)) throw new Invalid('Aadhaar number must be exactly 12 digits.');
  return raw;
}

function intId(value, field, { required = true } = {}) {
  if ((value === undefined || value === null || value === '') && !required) return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new Invalid(`${field} is invalid.`);
  return n;
}

function discardUploads(req) {
  const groups = req.files ? Object.values(req.files).flat() : [];
  for (const file of groups) {
    try { fs.unlinkSync(file.path); } catch { /* already gone */ }
  }
}

/** Persist + rebuild the workbook. Every mutating route ends with this. */
function commit() {
  dbm.save();
  excel.sync();
}

/* ------------------------------ auth routes ------------------------------ */

app.post('/api/auth/login', (req, res) => {
  const db = dbm.load();
  const username = String(req.body.username || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const user = db.users.find((u) => u.username === username);
  if (!user || !dbm.verifyPassword(password, user.password)) {
    return res.status(401).json({ error: 'Incorrect username or password.' });
  }
  const token = issueToken(user);
  res.json({ token, user: { id: user.id, username: user.username, name: user.name, role: user.role } });
});

app.post('/api/auth/logout', requireAuth, (req, res) => {
  sessions.delete(readToken(req));
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: { id: req.user.userId, username: req.user.username, name: req.user.name, role: req.user.role } });
});

app.post('/api/auth/password', requireAuth, (req, res) => {
  const db = dbm.load();
  const user = db.users.find((u) => u.id === req.user.userId);
  if (!dbm.verifyPassword(String(req.body.currentPassword || ''), user.password)) {
    return res.status(400).json({ error: 'Your current password is not correct.' });
  }
  const next = String(req.body.newPassword || '');
  if (next.length < 6) return res.status(400).json({ error: 'New password must be at least 6 characters.' });
  user.password = dbm.hashPassword(next);
  dbm.save();
  res.json({ ok: true });
});

/* -------------------------------- sites ---------------------------------- */

app.get('/api/sites', requireAuth, (req, res) => {
  const db = dbm.load();
  const summary = analytics.siteSummary(db, {
    from: req.query.from || null,
    to: req.query.to || null,
  });
  const byId = new Map(summary.map((s) => [s.siteId, s]));
  res.json(db.sites.map((s) => ({ ...s, ...(byId.get(s.id) || {}) })));
});

app.post('/api/sites', requireAuth, requireAdmin, (req, res, next) => {
  try {
    const db = dbm.load();
    const name = str(req.body.name, 'Site name', { max: 120 });
    if (db.sites.some((s) => s.name.toLowerCase() === name.toLowerCase())) {
      throw new Invalid('A site with this name already exists.');
    }
    const site = {
      id: dbm.nextId('sites'),
      name,
      location: str(req.body.location, 'Location', { required: false, max: 200 }),
      startDate: isoDate(req.body.startDate, 'Start date', { required: false }) || dates.todayISO(),
      budget: money(req.body.budget, 'Budget', { required: false }),
      status: req.body.status === 'completed' ? 'completed' : 'active',
      notes: str(req.body.notes, 'Notes', { required: false, max: 1000 }),
      createdAt: new Date().toISOString(),
      createdBy: req.user.username,
    };
    db.sites.push(site);
    commit();
    res.status(201).json(site);
  } catch (err) { next(err); }
});

app.put('/api/sites/:id', requireAuth, requireAdmin, (req, res, next) => {
  try {
    const db = dbm.load();
    const site = db.sites.find((s) => s.id === Number(req.params.id));
    if (!site) return res.status(404).json({ error: 'Site not found.' });
    if (req.body.name !== undefined) {
      const name = str(req.body.name, 'Site name', { max: 120 });
      if (db.sites.some((s) => s.id !== site.id && s.name.toLowerCase() === name.toLowerCase())) {
        throw new Invalid('Another site already uses this name.');
      }
      site.name = name;
    }
    if (req.body.location !== undefined) site.location = str(req.body.location, 'Location', { required: false, max: 200 });
    if (req.body.startDate !== undefined) site.startDate = isoDate(req.body.startDate, 'Start date', { required: false }) || site.startDate;
    if (req.body.budget !== undefined) site.budget = money(req.body.budget, 'Budget', { required: false });
    if (req.body.status !== undefined) site.status = req.body.status === 'completed' ? 'completed' : 'active';
    if (req.body.notes !== undefined) site.notes = str(req.body.notes, 'Notes', { required: false, max: 1000 });
    site.updatedAt = new Date().toISOString();
    commit();
    res.json(site);
  } catch (err) { next(err); }
});

app.delete('/api/sites/:id', requireAuth, requireAdmin, (req, res) => {
  const db = dbm.load();
  const id = Number(req.params.id);
  const index = db.sites.findIndex((s) => s.id === id);
  if (index === -1) return res.status(404).json({ error: 'Site not found.' });
  const used = db.attendance.some((a) => a.siteId === id)
    || db.expenses.some((e) => e.siteId === id)
    || db.workers.some((w) => w.siteId === id);
  if (used) {
    return res.status(400).json({
      error: 'This site has attendance, expenses or workers attached. Mark it completed instead of deleting it.',
    });
  }
  db.sites.splice(index, 1);
  commit();
  res.json({ ok: true });
});

/* -------------------------------- workers -------------------------------- */

app.get('/api/workers', requireAuth, (req, res) => {
  const db = dbm.load();
  let rows = analytics.workersWithLedger(db);
  if (req.query.siteId) rows = rows.filter((w) => w.siteId === Number(req.query.siteId));
  if (req.query.status) rows = rows.filter((w) => (w.status || 'active') === req.query.status);
  if (req.query.q) {
    const q = String(req.query.q).toLowerCase();
    rows = rows.filter((w) => w.name.toLowerCase().includes(q)
      || (w.phone || '').includes(q)
      || (w.aadhaarNumber || '').includes(q));
  }
  res.json(rows.sort((a, b) => a.name.localeCompare(b.name)));
});

app.get('/api/workers/:id', requireAuth, (req, res) => {
  const db = dbm.load();
  const id = Number(req.params.id);
  const worker = analytics.workersWithLedger(db).find((w) => w.id === id);
  if (!worker) return res.status(404).json({ error: 'Worker not found.' });

  const siteName = (sid) => db.sites.find((s) => s.id === sid)?.name || '-';
  const attendance = db.attendance
    .filter((a) => a.workerId === id)
    .map((a) => ({ ...a, siteName: siteName(a.siteId) }))
    .sort((a, b) => (a.date < b.date ? 1 : -1));
  const payments = db.payments
    .filter((p) => p.workerId === id)
    .map((p) => ({ ...p, siteName: p.siteId ? siteName(p.siteId) : '-' }))
    .sort((a, b) => (a.date < b.date ? 1 : -1));

  const bySite = new Map();
  for (const a of attendance) {
    if (!bySite.has(a.siteId)) {
      bySite.set(a.siteId, { siteId: a.siteId, siteName: a.siteName, days: 0, earned: 0, present: 0, half: 0, absent: 0 });
    }
    const row = bySite.get(a.siteId);
    if (a.status === 'present') row.present += 1;
    if (a.status === 'half') row.half += 1;
    if (a.status === 'absent') row.absent += 1;
    row.days = analytics.round2(row.present + row.half * 0.5);
    row.earned = analytics.round2(row.earned + Number(a.wageAmount || 0));
  }

  res.json({ worker, attendance, payments, siteBreakdown: [...bySite.values()] });
});

app.post('/api/workers', requireAuth, requireAdmin, workerUpload, (req, res, next) => {
  try {
    const db = dbm.load();
    const aadhaarNumber = normalizeAadhaar(req.body.aadhaarNumber);
    if (db.workers.some((w) => w.aadhaarNumber === aadhaarNumber)) {
      throw new Invalid('A worker with this Aadhaar number is already registered.');
    }
    const siteId = intId(req.body.siteId, 'Site', { required: false });
    if (siteId && !db.sites.some((s) => s.id === siteId)) throw new Invalid('Chosen site does not exist.');

    const worker = {
      id: dbm.nextId('workers'),
      name: str(req.body.name, 'Worker name', { max: 120 }),
      phone: str(req.body.phone, 'Phone', { required: false, max: 20 }),
      role: str(req.body.role, 'Role', { required: false, max: 60 }),
      aadhaarNumber,
      aadhaarName: str(req.body.aadhaarName, 'Name on Aadhaar', { required: false, max: 120 }),
      dob: isoDate(req.body.dob, 'Date of birth', { required: false }),
      address: str(req.body.address, 'Address', { required: false, max: 400 }),
      dailyWage: money(req.body.dailyWage, 'Daily wage', { min: 1 }),
      siteId,
      joinDate: isoDate(req.body.joinDate, 'Joining date', { required: false }) || dates.todayISO(),
      status: req.body.status === 'inactive' ? 'inactive' : 'active',
      photo: req.files?.photo?.[0]?.filename || null,
      aadhaarPhoto: req.files?.aadhaarPhoto?.[0]?.filename || null,
      notes: str(req.body.notes, 'Notes', { required: false, max: 1000 }),
      createdAt: new Date().toISOString(),
      createdBy: req.user.username,
    };
    db.workers.push(worker);
    commit();
    for (const file of req.files ? Object.values(req.files).flat() : []) {
      drive.pushUpload(file.path, file.filename);
    }
    res.status(201).json(worker);
  } catch (err) { discardUploads(req); next(err); }
});

app.put('/api/workers/:id', requireAuth, requireAdmin, workerUpload, (req, res, next) => {
  try {
    const db = dbm.load();
    const worker = db.workers.find((w) => w.id === Number(req.params.id));
    if (!worker) { discardUploads(req); return res.status(404).json({ error: 'Worker not found.' }); }

    if (req.body.name !== undefined) worker.name = str(req.body.name, 'Worker name', { max: 120 });
    if (req.body.phone !== undefined) worker.phone = str(req.body.phone, 'Phone', { required: false, max: 20 });
    if (req.body.role !== undefined) worker.role = str(req.body.role, 'Role', { required: false, max: 60 });
    if (req.body.aadhaarNumber !== undefined) {
      const aadhaarNumber = normalizeAadhaar(req.body.aadhaarNumber);
      if (db.workers.some((w) => w.id !== worker.id && w.aadhaarNumber === aadhaarNumber)) {
        throw new Invalid('Another worker already has this Aadhaar number.');
      }
      worker.aadhaarNumber = aadhaarNumber;
    }
    if (req.body.aadhaarName !== undefined) worker.aadhaarName = str(req.body.aadhaarName, 'Name on Aadhaar', { required: false, max: 120 });
    if (req.body.dob !== undefined) worker.dob = isoDate(req.body.dob, 'Date of birth', { required: false });
    if (req.body.address !== undefined) worker.address = str(req.body.address, 'Address', { required: false, max: 400 });
    if (req.body.dailyWage !== undefined) worker.dailyWage = money(req.body.dailyWage, 'Daily wage', { min: 1 });
    if (req.body.siteId !== undefined) {
      const siteId = intId(req.body.siteId, 'Site', { required: false });
      if (siteId && !db.sites.some((s) => s.id === siteId)) throw new Invalid('Chosen site does not exist.');
      worker.siteId = siteId;
    }
    if (req.body.joinDate !== undefined) worker.joinDate = isoDate(req.body.joinDate, 'Joining date', { required: false }) || worker.joinDate;
    if (req.body.status !== undefined) worker.status = req.body.status === 'inactive' ? 'inactive' : 'active';
    if (req.body.notes !== undefined) worker.notes = str(req.body.notes, 'Notes', { required: false, max: 1000 });

    for (const field of ['photo', 'aadhaarPhoto']) {
      const file = req.files?.[field]?.[0];
      if (!file) continue;
      const previous = worker[field];
      worker[field] = file.filename;
      if (previous) {
        try { fs.unlinkSync(path.join(dbm.UPLOAD_DIR, previous)); } catch { /* ignore */ }
        drive.removeUpload(previous);
      }
    }

    worker.updatedAt = new Date().toISOString();
    commit();
    for (const file of req.files ? Object.values(req.files).flat() : []) {
      drive.pushUpload(file.path, file.filename);
    }
    res.json(worker);
  } catch (err) { discardUploads(req); next(err); }
});

app.delete('/api/workers/:id', requireAuth, requireAdmin, (req, res) => {
  const db = dbm.load();
  const id = Number(req.params.id);
  const index = db.workers.findIndex((w) => w.id === id);
  if (index === -1) return res.status(404).json({ error: 'Worker not found.' });
  const hasHistory = db.attendance.some((a) => a.workerId === id) || db.payments.some((p) => p.workerId === id);
  if (hasHistory) {
    return res.status(400).json({
      error: 'This worker has attendance or payment history. Set them inactive instead of deleting.',
    });
  }
  const [removed] = db.workers.splice(index, 1);
  for (const field of ['photo', 'aadhaarPhoto']) {
    if (removed[field]) {
      try { fs.unlinkSync(path.join(dbm.UPLOAD_DIR, removed[field])); } catch { /* ignore */ }
      drive.removeUpload(removed[field]);
    }
  }
  commit();
  res.json({ ok: true });
});

/* ------------------------------- attendance ------------------------------ */

app.get('/api/attendance', requireAuth, (req, res) => {
  const db = dbm.load();
  const siteName = (sid) => db.sites.find((s) => s.id === sid)?.name || '-';
  const workerName = (wid) => db.workers.find((w) => w.id === wid)?.name || '-';
  let rows = db.attendance;
  if (req.query.date) rows = rows.filter((a) => a.date === req.query.date);
  if (req.query.from) rows = rows.filter((a) => a.date >= req.query.from);
  if (req.query.to) rows = rows.filter((a) => a.date <= req.query.to);
  if (req.query.siteId) rows = rows.filter((a) => a.siteId === Number(req.query.siteId));
  if (req.query.workerId) rows = rows.filter((a) => a.workerId === Number(req.query.workerId));
  res.json(rows
    .map((a) => ({ ...a, siteName: siteName(a.siteId), workerName: workerName(a.workerId) }))
    .sort((a, b) => (a.date === b.date ? a.workerName.localeCompare(b.workerName) : (a.date < b.date ? 1 : -1))));
});

/** The day sheet: which workers are on a site on a date, and what they did. */
app.get('/api/attendance/sheet', requireAuth, (req, res, next) => {
  try {
    const db = dbm.load();
    const date = isoDate(req.query.date || dates.todayISO(), 'Date');
    const siteId = intId(req.query.siteId, 'Site', { required: false });
    const includeAll = req.query.includeAll === 'true' || req.query.includeAll === '1';

    const existing = new Map(db.attendance.filter((a) => a.date === date).map((a) => [a.workerId, a]));
    const workers = db.workers
      .filter((w) => (w.status || 'active') === 'active')
      .filter((w) => includeAll || !siteId || w.siteId === siteId || existing.get(w.id)?.siteId === siteId)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((w) => {
        const row = existing.get(w.id);
        return {
          workerId: w.id,
          name: w.name,
          role: w.role || '',
          phone: w.phone || '',
          photo: w.photo,
          dailyWage: w.dailyWage,
          defaultSiteId: w.siteId,
          marked: Boolean(row),
          entryId: row?.id || null,
          status: row?.status || null,
          markedSiteId: row?.siteId || null,
          overtimeAmount: row?.overtimeAmount || 0,
          workDescription: row?.workDescription || '',
          wageAmount: row?.wageAmount || 0,
          markedBy: row?.markedBy || '',
        };
      });

    res.json({ date, siteId, workers });
  } catch (err) { next(err); }
});

/**
 * Mark attendance for a whole site in one go. Upserts on (worker, date), so a
 * worker can never be paid twice for the same day.
 */
app.post('/api/attendance/bulk', requireAuth, (req, res, next) => {
  try {
    const db = dbm.load();
    const date = isoDate(req.body.date, 'Date');
    if (date > dates.todayISO()) throw new Invalid('You cannot mark attendance for a future date.');
    const siteId = intId(req.body.siteId, 'Site');
    const site = db.sites.find((s) => s.id === siteId);
    if (!site) throw new Invalid('Chosen site does not exist.');

    const entries = Array.isArray(req.body.entries) ? req.body.entries : [];
    if (!entries.length) throw new Invalid('No attendance rows were submitted.');
    const sharedNote = str(req.body.workDescription, 'Work description', { required: false, max: 600 });

    const now = new Date().toISOString();
    const result = { created: 0, updated: 0, removed: 0, skipped: 0 };

    for (const entry of entries) {
      const workerId = intId(entry.workerId, 'Worker');
      const worker = db.workers.find((w) => w.id === workerId);
      if (!worker) { result.skipped += 1; continue; }

      const status = entry.status;
      const index = db.attendance.findIndex((a) => a.workerId === workerId && a.date === date);

      if (!status || status === 'none') {
        if (index !== -1) { db.attendance.splice(index, 1); result.removed += 1; }
        else result.skipped += 1;
        continue;
      }
      if (!analytics.STATUSES.includes(status)) throw new Invalid(`Unknown attendance status "${status}".`);

      const overtimeAmount = money(entry.overtimeAmount, 'Overtime amount', { required: false });
      const workDescription = str(entry.workDescription ?? sharedNote, 'Work description', { required: false, max: 600 });
      const wageAmount = analytics.computeWage(worker.dailyWage, status, overtimeAmount);

      if (index === -1) {
        db.attendance.push({
          id: dbm.nextId('attendance'),
          date,
          siteId,
          workerId,
          status,
          dailyWageSnapshot: worker.dailyWage,
          overtimeAmount,
          wageAmount,
          workDescription,
          markedBy: req.user.username,
          createdAt: now,
          updatedAt: now,
        });
        result.created += 1;
      } else {
        const row = db.attendance[index];
        row.siteId = siteId;
        row.status = status;
        row.dailyWageSnapshot = worker.dailyWage;
        row.overtimeAmount = overtimeAmount;
        row.wageAmount = wageAmount;
        row.workDescription = workDescription;
        row.markedBy = req.user.username;
        row.updatedAt = now;
        result.updated += 1;
      }
    }

    commit();
    res.json({ ok: true, date, siteId, ...result });
  } catch (err) { next(err); }
});

app.delete('/api/attendance/:id', requireAuth, requireAdmin, (req, res) => {
  const db = dbm.load();
  const index = db.attendance.findIndex((a) => a.id === Number(req.params.id));
  if (index === -1) return res.status(404).json({ error: 'Attendance entry not found.' });
  db.attendance.splice(index, 1);
  commit();
  res.json({ ok: true });
});

/* -------------------------------- payments ------------------------------- */

app.get('/api/payments', requireAuth, (req, res) => {
  const db = dbm.load();
  const workerName = (wid) => db.workers.find((w) => w.id === wid)?.name || '-';
  const siteName = (sid) => db.sites.find((s) => s.id === sid)?.name || '-';
  let rows = db.payments;
  if (req.query.workerId) rows = rows.filter((p) => p.workerId === Number(req.query.workerId));
  if (req.query.from) rows = rows.filter((p) => p.date >= req.query.from);
  if (req.query.to) rows = rows.filter((p) => p.date <= req.query.to);
  res.json(rows
    .map((p) => ({ ...p, workerName: workerName(p.workerId), siteName: p.siteId ? siteName(p.siteId) : '-' }))
    .sort((a, b) => (a.date === b.date ? b.id - a.id : (a.date < b.date ? 1 : -1))));
});

/**
 * Record a payment to a worker. This reduces the worker's payable balance
 * straight away (balance = wages accrued - payments recorded).
 */
app.post('/api/payments', requireAuth, requireAdmin, (req, res, next) => {
  try {
    const db = dbm.load();
    const workerId = intId(req.body.workerId, 'Worker');
    const worker = db.workers.find((w) => w.id === workerId);
    if (!worker) throw new Invalid('Worker not found.');

    const amount = money(req.body.amount, 'Amount', { min: 0.01 });
    if (amount <= 0) throw new Invalid('Payment amount must be more than zero.');

    const { ledger } = analytics.workerLedger(db);
    const balance = ledger.get(workerId)?.balance ?? 0;
    const allowAdvance = req.body.allowAdvance === true || req.body.allowAdvance === 'true';
    if (amount > balance && !allowAdvance) {
      return res.status(409).json({
        error: 'advance_required',
        message: `This worker's payable balance is ${balance.toFixed(2)}. Paying ${amount.toFixed(2)} records an advance of ${(amount - balance).toFixed(2)}.`,
        balance,
        amount,
        advance: analytics.round2(amount - balance),
      });
    }

    const siteId = intId(req.body.siteId, 'Site', { required: false });
    if (siteId && !db.sites.some((s) => s.id === siteId)) throw new Invalid('Chosen site does not exist.');

    const payment = {
      id: dbm.nextId('payments'),
      workerId,
      siteId,
      amount,
      date: isoDate(req.body.date, 'Payment date', { required: false }) || dates.todayISO(),
      mode: ['cash', 'upi', 'bank', 'cheque'].includes(req.body.mode) ? req.body.mode : 'cash',
      note: str(req.body.note, 'Note', { required: false, max: 300 }),
      recordedBy: req.user.username,
      createdAt: new Date().toISOString(),
    };
    db.payments.push(payment);
    commit();

    const after = analytics.workerLedger(db).ledger.get(workerId);
    res.status(201).json({ payment, balanceBefore: balance, balanceAfter: after.balance, ledger: after });
  } catch (err) { next(err); }
});

app.delete('/api/payments/:id', requireAuth, requireAdmin, (req, res) => {
  const db = dbm.load();
  const index = db.payments.findIndex((p) => p.id === Number(req.params.id));
  if (index === -1) return res.status(404).json({ error: 'Payment not found.' });
  db.payments.splice(index, 1);
  commit();
  res.json({ ok: true });
});

/* ----------------------------- site expenses ----------------------------- */

const EXPENSE_CATEGORIES = ['material', 'equipment', 'transport', 'subcontractor', 'fuel', 'permit', 'other'];

app.get('/api/expenses', requireAuth, (req, res) => {
  const db = dbm.load();
  const siteName = (sid) => db.sites.find((s) => s.id === sid)?.name || '-';
  let rows = db.expenses;
  if (req.query.siteId) rows = rows.filter((e) => e.siteId === Number(req.query.siteId));
  if (req.query.from) rows = rows.filter((e) => e.date >= req.query.from);
  if (req.query.to) rows = rows.filter((e) => e.date <= req.query.to);
  res.json(rows
    .map((e) => ({ ...e, siteName: siteName(e.siteId) }))
    .sort((a, b) => (a.date === b.date ? b.id - a.id : (a.date < b.date ? 1 : -1))));
});

app.post('/api/expenses', requireAuth, requireAdmin, (req, res, next) => {
  try {
    const db = dbm.load();
    const siteId = intId(req.body.siteId, 'Site');
    if (!db.sites.some((s) => s.id === siteId)) throw new Invalid('Chosen site does not exist.');
    const expense = {
      id: dbm.nextId('expenses'),
      siteId,
      date: isoDate(req.body.date, 'Date', { required: false }) || dates.todayISO(),
      category: EXPENSE_CATEGORIES.includes(req.body.category) ? req.body.category : 'other',
      description: str(req.body.description, 'Description', { max: 300 }),
      vendor: str(req.body.vendor, 'Vendor', { required: false, max: 120 }),
      amount: money(req.body.amount, 'Amount', { min: 0.01 }),
      recordedBy: req.user.username,
      createdAt: new Date().toISOString(),
    };
    db.expenses.push(expense);
    commit();
    res.status(201).json(expense);
  } catch (err) { next(err); }
});

app.delete('/api/expenses/:id', requireAuth, requireAdmin, (req, res) => {
  const db = dbm.load();
  const index = db.expenses.findIndex((e) => e.id === Number(req.params.id));
  if (index === -1) return res.status(404).json({ error: 'Expense not found.' });
  db.expenses.splice(index, 1);
  commit();
  res.json({ ok: true });
});

/* -------------------------------- analytics ------------------------------ */

app.get('/api/dashboard', requireAuth, (req, res) => {
  res.json(analytics.dashboard(dbm.load()));
});

app.get('/api/analytics', requireAuth, (req, res, next) => {
  try {
    const db = dbm.load();
    const period = ['daily', 'weekly', 'monthly', 'yearly'].includes(req.query.period)
      ? req.query.period : 'daily';
    const siteId = intId(req.query.siteId, 'Site', { required: false });
    const anchor = isoDate(req.query.date || dates.todayISO(), 'Date');
    const from = isoDate(req.query.from, 'From date', { required: false });
    const to = isoDate(req.query.to, 'To date', { required: false });

    res.json({
      period,
      current: analytics.periodSummary(db, period, anchor, siteId),
      series: analytics.series(db, period, { from, to, siteId }),
      sites: analytics.siteSummary(db, { from, to }),
    });
  } catch (err) { next(err); }
});

/* ---------------------------------- excel -------------------------------- */

app.get('/api/excel/status', requireAuth, (req, res) => res.json(excel.status()));

app.post('/api/excel/rebuild', requireAuth, async (req, res) => {
  await excel.sync();
  res.json(excel.status());
});

app.get('/api/excel/download', requireAuth, async (req, res) => {
  await excel.sync();
  if (!fs.existsSync(excel.EXCEL_FILE)) {
    return res.status(500).json({ error: 'The workbook could not be written. Close it in Excel and try again.' });
  }
  res.download(excel.EXCEL_FILE, 'Construction-Management.xlsx');
});

/* ------------------------- protected photo serving ----------------------- */

app.get('/api/files/:filename', requireAuth, (req, res) => {
  const name = path.basename(String(req.params.filename));
  const file = path.join(dbm.UPLOAD_DIR, name);
  if (!file.startsWith(dbm.UPLOAD_DIR) || !fs.existsSync(file)) {
    return res.status(404).json({ error: 'File not found.' });
  }
  res.sendFile(file);
});

/* ---------------------------- static front-end --------------------------- */

app.use(express.static(path.join(dbm.ROOT, 'public')));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(dbm.ROOT, 'public', 'index.html'));
});

/* ------------------------------ error handler ---------------------------- */

app.use((err, req, res, _next) => {
  if (err instanceof Invalid) return res.status(400).json({ error: err.message });
  if (err instanceof multer.MulterError) {
    const message = err.code === 'LIMIT_FILE_SIZE'
      ? 'Image is too large (maximum 6 MB).'
      : `Upload problem: ${err.message}`;
    return res.status(400).json({ error: message });
  }
  if (/images are allowed/.test(err.message || '')) return res.status(400).json({ error: err.message });
  console.error('[error]', err);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

/* --------------------------------- start --------------------------------- */

if (require.main === module) {
  (async () => {
    if (drive.enabled()) {
      console.log('[drive] restoring data/ from Google Drive...');
      try {
        await drive.bootstrap({ dbFile: dbm.DB_FILE, excelFile: excel.EXCEL_FILE, uploadDir: dbm.UPLOAD_DIR });
      } catch (err) {
        console.error('[drive] restore failed - refusing to start with a possibly-blank local state:', err.message);
        console.error('[drive] starting anyway would risk overwriting the real backup in Drive with an empty one.');
        process.exit(1);
      }
    }
    dbm.load();
    await excel.sync();
    app.listen(PORT, HOST, () => {
      console.log('');
      console.log('  Construction Management System');
      console.log('  ------------------------------');
      console.log(`  Web app      : http://${HOST}:${PORT}`);
      console.log(`  Data file    : ${dbm.DB_FILE}`);
      console.log(`  Excel sheet  : ${excel.EXCEL_FILE}`);
      console.log(`  Photos       : ${dbm.UPLOAD_DIR}`);
      console.log(`  Google Drive : ${drive.enabled() ? 'syncing' : 'not configured (local disk only)'}`);
      console.log('');
      console.log('  Sign in with  admin / admin123   (change this from Settings)');
      console.log('');
    });
  })();

  const shutdown = async () => {
    try { await drive.flushPending(); } catch { /* best effort */ }
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

module.exports = app;
