/**
 * Durable JSON data store.
 * Single source of truth for the whole app. Every mutation is written to disk
 * atomically (tmp file + rename) so a crash can never leave a half-written file.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const drive = require('./drive');

const ROOT = path.join(__dirname, '..');

// DATA_DIR can point the whole store somewhere else - a backed-up folder, a
// shared drive, or a throwaway directory while running the tests.
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(ROOT, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const DB_FILE = path.join(DATA_DIR, 'database.json');
const EXCEL_FILE = process.env.EXCEL_FILE
  ? path.resolve(process.env.EXCEL_FILE)
  : path.join(DATA_DIR, 'Construction-Management.xlsx');

const SHAPE = {
  sites: [],
  workers: [],
  attendance: [],
  payments: [],
  expenses: [],
  users: [],
  counters: {},
};

let cache = null;

function ensureDirs() {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

function load() {
  if (cache) return cache;
  ensureDirs();
  if (fs.existsSync(DB_FILE)) {
    cache = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    for (const key of Object.keys(SHAPE)) {
      if (cache[key] === undefined) cache[key] = Array.isArray(SHAPE[key]) ? [] : {};
    }
    // Password recovery: empty the users array in database.json and the default
    // accounts come back, without touching any other record.
    if (!cache.users.length) {
      seedUsers(cache);
      save();
    }
  } else {
    cache = JSON.parse(JSON.stringify(SHAPE));
    seedUsers(cache);
    save();
  }
  return cache;
}

function save() {
  ensureDirs();
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(cache, null, 2));
  fs.renameSync(tmp, DB_FILE);
  drive.schedulePush(DB_FILE);
}

function nextId(collection) {
  const db = load();
  db.counters[collection] = (db.counters[collection] || 0) + 1;
  return db.counters[collection];
}

/* ------------------------------- passwords ------------------------------- */

function hashPassword(plain, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(plain, stored) {
  try {
    const [salt, expected] = String(stored).split(':');
    const candidate = crypto.scryptSync(plain, salt, 64).toString('hex');
    return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(candidate, 'hex'));
  } catch {
    return false;
  }
}

function seedUsers(db) {
  db.users = [
    {
      id: 1,
      username: 'admin',
      name: 'Administrator',
      role: 'admin',
      password: hashPassword('admin123'),
      createdAt: new Date().toISOString(),
    },
    {
      id: 2,
      username: 'supervisor',
      name: 'Site Supervisor',
      role: 'supervisor',
      password: hashPassword('supervisor123'),
      createdAt: new Date().toISOString(),
    },
  ];
  db.counters.users = 2;
}

module.exports = {
  ROOT,
  DATA_DIR,
  UPLOAD_DIR,
  DB_FILE,
  EXCEL_FILE,
  load,
  save,
  nextId,
  hashPassword,
  verifyPassword,
};
