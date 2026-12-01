/* Boots the server against a throwaway data folder and runs every check. */
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = 4399;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'cms-test-'));
const ROOT = path.join(__dirname, '..');
const env = { ...process.env, PORT: String(PORT), DATA_DIR, BASE: `http://127.0.0.1:${PORT}/api` };

const server = spawn('node', [path.join(ROOT, 'src', 'server.js')], { env, stdio: 'ignore' });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  for (let i = 0; i < 40; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/`);
      if (res.ok) break;
    } catch { /* not up yet */ }
    await wait(250);
  }

  let failed = false;
  for (const file of ['smoke.js', 'uploads.js', 'verify-excel.js', 'ui.js']) {
    console.log(`\n${'='.repeat(60)}\n  ${file}\n${'='.repeat(60)}`);
    const run = spawnSync('node', [path.join(__dirname, file)], {
      env: { ...env, BASE: file === 'ui.js' ? `http://127.0.0.1:${PORT}` : env.BASE },
      stdio: 'inherit',
    });
    if (run.status !== 0) failed = true;
  }

  server.kill();
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
  console.log(failed ? '\nSome checks failed.\n' : '\nAll checks passed.\n');
  process.exit(failed ? 1 : 0);
})();
