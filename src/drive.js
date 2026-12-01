/**
 * Optional Google Drive backing store.
 *
 * Render's free plan has no persistent disk: local files survive while the
 * instance is up, but are wiped on every restart/redeploy. When the OAuth
 * env vars below and DRIVE_FOLDER_ID are set, this module downloads the
 * last-known data/ files from a Drive folder on startup, and pushes them
 * back up after every change - so the Drive folder is the durable copy and
 * local disk is just a working cache.
 *
 * Authentication is OAuth as the real Google account that owns the target
 * Drive folder (not a service account): a bare service account has zero
 * Drive storage quota of its own and cannot create files in someone's
 * personal "My Drive", even when the folder is shared with it. Signing in
 * as the real account means every file it creates is owned by that account
 * and counts against its normal quota, same as creating it by hand.
 *
 * With any of the env vars unset, every function here is a no-op and the
 * app behaves exactly as it does with plain local storage.
 */
const fs = require('fs');
const path = require('path');
const { google } = require('googleapis');

const FOLDER_ID = process.env.DRIVE_FOLDER_ID || null;
const CLIENT_ID = process.env.GOOGLE_OAUTH_CLIENT_ID || null;
const CLIENT_SECRET = process.env.GOOGLE_OAUTH_CLIENT_SECRET || null;
const REFRESH_TOKEN = process.env.GOOGLE_OAUTH_REFRESH_TOKEN || null;
const PUSH_DELAY_MS = 2000;

let driveClient = null;
let uploadsFolderIdPromise = null;
const pendingTimers = new Map(); // localPath -> Timeout

function enabled() {
  return Boolean(FOLDER_ID && CLIENT_ID && CLIENT_SECRET && REFRESH_TOKEN);
}

function client() {
  if (!driveClient) {
    const auth = new google.auth.OAuth2(CLIENT_ID, CLIENT_SECRET);
    auth.setCredentials({ refresh_token: REFRESH_TOKEN });
    driveClient = google.drive({ version: 'v3', auth });
  }
  return driveClient;
}

async function findChild(name, parentId) {
  const safeName = name.replace(/'/g, "\\'");
  const res = await client().files.list({
    q: `'${parentId}' in parents and name = '${safeName}' and trashed = false`,
    fields: 'files(id, name)',
    spaces: 'drive',
  });
  return res.data.files?.[0] || null;
}

async function ensureUploadsFolder() {
  if (!uploadsFolderIdPromise) {
    uploadsFolderIdPromise = (async () => {
      const existing = await findChild('uploads', FOLDER_ID);
      if (existing) return existing.id;
      const res = await client().files.create({
        requestBody: { name: 'uploads', mimeType: 'application/vnd.google-apps.folder', parents: [FOLDER_ID] },
        fields: 'id',
      });
      return res.data.id;
    })();
  }
  return uploadsFolderIdPromise;
}

async function pushFile(localPath, name, parentId = FOLDER_ID) {
  if (!enabled() || !fs.existsSync(localPath)) return;
  const existing = await findChild(name, parentId);
  const media = { body: fs.createReadStream(localPath) };
  if (existing) {
    await client().files.update({ fileId: existing.id, media });
  } else {
    await client().files.create({ requestBody: { name, parents: [parentId] }, media, fields: 'id' });
  }
}

async function pullFile(name, localPath, parentId = FOLDER_ID) {
  const existing = await findChild(name, parentId);
  if (!existing) return false;
  const res = await client().files.get({ fileId: existing.id, alt: 'media' }, { responseType: 'stream' });
  await new Promise((resolve, reject) => {
    const dest = fs.createWriteStream(localPath);
    res.data.pipe(dest);
    res.data.on('error', reject);
    dest.on('finish', resolve);
    dest.on('error', reject);
  });
  return true;
}

/** Debounced upload of a root-level file (database.json, the Excel workbook). */
function schedulePush(localPath) {
  if (!enabled() || pendingTimers.has(localPath)) return;
  const timer = setTimeout(async () => {
    pendingTimers.delete(localPath);
    try {
      await pushFile(localPath, path.basename(localPath));
    } catch (err) {
      console.error(`[drive] failed to push ${path.basename(localPath)}:`, err.message);
    }
  }, PUSH_DELAY_MS);
  pendingTimers.set(localPath, timer);
}

/** Push any debounced writes immediately - call before the process exits. */
async function flushPending() {
  const paths = [...pendingTimers.keys()];
  for (const localPath of paths) {
    clearTimeout(pendingTimers.get(localPath));
    pendingTimers.delete(localPath);
    try {
      await pushFile(localPath, path.basename(localPath));
    } catch (err) {
      console.error(`[drive] flush failed for ${path.basename(localPath)}:`, err.message);
    }
  }
}

async function pushUpload(localPath, filename) {
  if (!enabled()) return;
  try {
    const folderId = await ensureUploadsFolder();
    await pushFile(localPath, filename, folderId);
  } catch (err) {
    console.error(`[drive] failed to push photo ${filename}:`, err.message);
  }
}

async function removeUpload(filename) {
  if (!enabled()) return;
  try {
    const folderId = await ensureUploadsFolder();
    const existing = await findChild(filename, folderId);
    if (existing) await client().files.delete({ fileId: existing.id });
  } catch (err) {
    console.error(`[drive] failed to remove photo ${filename}:`, err.message);
  }
}

/**
 * Restore last-known data/ files from Drive before the server starts.
 *
 * A missing file in Drive is not an error - pullFile just returns false, and
 * db.js/excel.js create fresh defaults as they always do locally. But a
 * genuine failure (network, auth, a renamed folder) must NOT be swallowed:
 * if it were, the app would start with a blank local state, and the very
 * next save would push that blank state to Drive - silently overwriting the
 * real backup. So any real error here is left to throw, and the caller
 * must refuse to start the server rather than catch it.
 */
async function bootstrap({ dbFile, excelFile, uploadDir }) {
  if (!enabled()) return;
  fs.mkdirSync(uploadDir, { recursive: true });
  await pullFile(path.basename(dbFile), dbFile);
  await pullFile(path.basename(excelFile), excelFile);
  const folderId = await ensureUploadsFolder();
  const res = await client().files.list({
    q: `'${folderId}' in parents and trashed = false`,
    fields: 'files(id, name)',
    pageSize: 1000,
  });
  for (const file of res.data.files || []) {
    await pullFile(file.name, path.join(uploadDir, file.name), folderId);
  }
}

module.exports = { enabled, bootstrap, schedulePush, flushPending, pushUpload, removeUpload };
