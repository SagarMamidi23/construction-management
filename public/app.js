/* Construction Management System - front end (no build step, plain ES2020) */

/* ================================ state ================================= */

const state = {
  token: localStorage.getItem('cms_token') || null,
  user: null,
  view: 'dashboard',
  sites: [],
  workers: [],
  excel: null,
};

const el = (id) => document.getElementById(id);
const app = () => el('app');

/* ================================ helpers =============================== */

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

const nf = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf0 = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

function money(n) { return `₹${nf.format(Number(n) || 0)}`; }
function moneyShort(n) {
  const v = Number(n) || 0;
  if (Math.abs(v) >= 10000000) return `₹${(v / 10000000).toFixed(2)} Cr`;
  if (Math.abs(v) >= 100000) return `₹${(v / 100000).toFixed(2)} L`;
  return `₹${nf0.format(v)}`;
}
function num(n) { return nf0.format(Number(n) || 0); }
function days(n) {
  const v = Number(n) || 0;
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function prettyDate(iso) {
  if (!iso) return '-';
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function dayName(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { weekday: 'short' });
}

function maskAadhaar(value) {
  const v = String(value || '');
  if (v.length !== 12) return v || '-';
  return `XXXX XXXX ${v.slice(8)}`;
}

function initials(name) {
  return String(name || '?')
    .split(/\s+/).filter(Boolean).slice(0, 2)
    .map((part) => part[0].toUpperCase()).join('');
}

function avatar(worker, size = 34) {
  if (worker.photo) {
    return `<img class="avatar" style="width:${size}px;height:${size}px;flex-basis:${size}px"
      src="/api/files/${encodeURIComponent(worker.photo)}?token=${state.token}" alt="">`;
  }
  return `<div class="avatar-fallback" style="width:${size}px;height:${size}px;flex-basis:${size}px">${esc(initials(worker.name))}</div>`;
}

const ICON = {
  dashboard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/></svg>',
  users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="9" cy="8" r="3.4"/><path d="M2.5 20c0-3.3 2.9-5.6 6.5-5.6s6.5 2.3 6.5 5.6"/><path d="M17 11.2a3 3 0 100-6M18.4 19.6c0-2.3-1-4-2.6-5"/></svg>',
  site: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 21h18M5 21V8l7-4 7 4v13M10 21v-6h4v6"/></svg>',
  cash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6 12h.01M18 12h.01"/></svg>',
  cart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 4h2l2.4 11.2a2 2 0 002 1.6h8.2a2 2 0 002-1.6L21 8H6"/><circle cx="10" cy="20" r="1.3"/><circle cx="18" cy="20" r="1.3"/></svg>',
  chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 20h18M7 20v-7M12 20V5M17 20v-10"/></svg>',
  excel: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 3H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V9z"/><path d="M14 3v6h6M9 13l6 5M15 13l-6 5"/></svg>',
  cog: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M12 5v14M5 12h14"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v12M7 11l5 5 5-5M4 21h16"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 11a8 8 0 10-2.5 5.8M20 4v7h-7"/></svg>',
  empty: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M8 14h8"/></svg>',
  logo: '<svg class="logo" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#16304f"/><path d="M7 22h18M9 22V12l7-4 7 4v10" stroke="#e8a33d" stroke-width="2.2" fill="none" stroke-linejoin="round"/></svg>',
};

/* ================================= api ================================== */

async function api(path, { method = 'GET', body = null, form = null } = {}) {
  const headers = {};
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  if (body) headers['Content-Type'] = 'application/json';

  const res = await fetch(`/api${path}`, {
    method,
    headers,
    body: form || (body ? JSON.stringify(body) : undefined),
  });

  // A 401 on the login route is a wrong password, not an expired session.
  if (res.status === 401 && path !== '/auth/login') {
    logout(true);
    throw new Error('Your session expired. Please sign in again.');
  }

  const type = res.headers.get('content-type') || '';
  const payload = type.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) {
    const err = new Error((payload && payload.message) || (payload && payload.error) || 'Request failed');
    err.payload = payload;
    err.status = res.status;
    throw err;
  }
  return payload;
}

/* =============================== feedback =============================== */

function toast(message, kind = '') {
  const node = document.createElement('div');
  node.className = `toast ${kind}`;
  node.textContent = message;
  el('toasts').appendChild(node);
  setTimeout(() => {
    node.style.transition = 'opacity .25s';
    node.style.opacity = '0';
    setTimeout(() => node.remove(), 260);
  }, 3400);
}

function openModal(title, bodyHtml, footHtml = '', { wide = false } = {}) {
  el('modal-root').innerHTML = `
    <div class="modal-back" data-close-backdrop>
      <div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">
        <div class="modal-head">
          <h3>${esc(title)}</h3>
          <button type="button" data-close aria-label="Close">&times;</button>
        </div>
        <div class="modal-body" id="modal-body">${bodyHtml}</div>
        ${footHtml ? `<div class="modal-foot">${footHtml}</div>` : ''}
      </div>
    </div>`;
  const root = el('modal-root');
  root.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', closeModal));
  root.querySelector('[data-close-backdrop]').addEventListener('click', (e) => {
    if (e.target.hasAttribute('data-close-backdrop')) closeModal();
  });
  document.addEventListener('keydown', escClose);
  return root.querySelector('#modal-body');
}

function escClose(e) { if (e.key === 'Escape') closeModal(); }

function closeModal() {
  el('modal-root').innerHTML = '';
  document.removeEventListener('keydown', escClose);
}

function modalError(message) {
  const body = el('modal-body');
  if (!body) return toast(message, 'err');
  const existing = body.querySelector('.alert.err');
  if (existing) existing.remove();
  body.insertAdjacentHTML('afterbegin', `<div class="alert err">${esc(message)}</div>`);
  body.scrollTop = 0;
}

function confirmAction(title, message, confirmLabel = 'Confirm') {
  return new Promise((resolve) => {
    openModal(title, `<p style="margin:0">${esc(message)}</p>`, `
      <button class="btn" data-cancel>Cancel</button>
      <button class="btn danger" data-go>${esc(confirmLabel)}</button>`);
    el('modal-root').querySelector('[data-cancel]').addEventListener('click', () => { closeModal(); resolve(false); });
    el('modal-root').querySelector('[data-go]').addEventListener('click', () => { closeModal(); resolve(true); });
  });
}

function emptyState(text, hint = '') {
  return `<div class="empty">${ICON.empty}<p>${esc(text)}</p>${hint ? `<span>${esc(hint)}</span>` : ''}</div>`;
}

function statusBadge(status) {
  const labels = { present: 'Present', half: 'Half Day', absent: 'Absent' };
  return `<span class="badge ${status}">${labels[status] || esc(status)}</span>`;
}

const isAdmin = () => state.user && state.user.role === 'admin';

function adminOnly() { toast('Only an administrator can do this.', 'err'); }

/* ================================ auth ================================== */

function renderLogin(message = '') {
  app().innerHTML = `
    <div class="login-wrap">
      <form class="login-card" id="login-form">
        <div class="login-mark">
          ${ICON.logo}
          <div>
            <h1>Construction Management</h1>
            <p>Workers, attendance, wages and sites</p>
          </div>
        </div>
        ${message ? `<div class="alert err">${esc(message)}</div>` : ''}
        <div class="field">
          <label for="u">Username</label>
          <input class="input" id="u" name="username" autocomplete="username" autofocus required>
        </div>
        <div class="field">
          <label for="p">Password</label>
          <input class="input" id="p" name="password" type="password" autocomplete="current-password" required>
        </div>
        <button class="btn primary block" type="submit" id="login-btn">Sign in</button>
        <div class="login-hint">
          First run? Sign in as <strong>admin / admin123</strong> and change the password from Settings.
        </div>
      </form>
    </div>`;

  el('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = el('login-btn');
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Signing in…';
    try {
      const data = await api('/auth/login', {
        method: 'POST',
        body: { username: el('u').value, password: el('p').value },
      });
      state.token = data.token;
      state.user = data.user;
      localStorage.setItem('cms_token', data.token);
      await boot();
    } catch (err) {
      renderLogin(err.message);
    }
  });
}

function logout(silent = false) {
  if (!silent && state.token) api('/auth/logout', { method: 'POST' }).catch(() => {});
  state.token = null;
  state.user = null;
  localStorage.removeItem('cms_token');
  closeModal();
  renderLogin(silent ? 'Your session expired. Please sign in again.' : '');
}

/* ================================ shell ================================= */

const NAV = [
  { group: 'Daily work' },
  { key: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
  { key: 'daily', label: 'Attendance Entry', icon: 'calendar' },
  { group: 'Records' },
  { key: 'workers', label: 'Workers', icon: 'users' },
  { key: 'sites', label: 'Sites', icon: 'site' },
  { key: 'payments', label: 'Payments', icon: 'cash' },
  { key: 'expenses', label: 'Site Expenses', icon: 'cart' },
  { group: 'Reports' },
  { key: 'analytics', label: 'Analysis', icon: 'chart' },
  { key: 'excel', label: 'Excel Sheet', icon: 'excel' },
  { key: 'settings', label: 'Settings', icon: 'cog' },
];

const TITLES = {
  dashboard: ['Dashboard', 'Today at a glance, across every site'],
  daily: ['Attendance Entry', 'Mark who worked, where, and what they did'],
  workers: ['Workers', 'Profiles, Aadhaar records, wages and balances'],
  sites: ['Sites', 'Every project and what it has cost so far'],
  payments: ['Payments', 'Money paid to workers against their wages'],
  expenses: ['Site Expenses', 'Material, transport and other site costs'],
  analytics: ['Analysis', 'Daily, weekly, monthly and yearly figures'],
  excel: ['Excel Sheet', 'The live workbook kept on this computer'],
  settings: ['Settings', 'Your account and how the system works'],
};

function renderShell() {
  const [title, sub] = TITLES[state.view] || TITLES.dashboard;
  app().innerHTML = `
    <div class="shell">
      <aside class="sidebar">
        <div class="brand">
          ${ICON.logo}
          <div><strong>Construction</strong><span>Management System</span></div>
        </div>
        <nav class="nav" id="nav">
          ${NAV.map((item) => (item.group
            ? `<div class="nav-label">${esc(item.group)}</div>`
            : `<button data-nav="${item.key}" class="${state.view === item.key ? 'active' : ''}">
                 ${ICON[item.icon]}<span>${esc(item.label)}</span>
               </button>`)).join('')}
        </nav>
        <div class="side-foot">
          <div class="who">${esc(state.user.name)}</div>
          <div class="role">${esc(state.user.role)}</div>
          <button id="logout">Sign out</button>
        </div>
      </aside>
      <div class="main">
        <header class="topbar">
          <div>
            <h2>${esc(title)}</h2>
            <div class="sub">${esc(sub)}</div>
          </div>
          <div class="topbar-actions" id="top-actions"></div>
        </header>
        <div class="content" id="view"><div class="loading">Loading…</div></div>
      </div>
    </div>`;

  el('nav').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-nav]');
    if (btn) navigate(btn.dataset.nav);
  });
  el('logout').addEventListener('click', () => logout());
  renderExcelChip();
}

function renderExcelChip() {
  const box = el('top-actions');
  if (!box) return;
  const s = state.excel;
  const warn = s && (s.pending || s.error);
  const when = s && s.lastSyncedAt
    ? new Date(s.lastSyncedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
    : '-';
  box.innerHTML = `
    <span class="excel-chip ${warn ? 'warn' : ''}" title="${esc(s ? (s.error || s.file) : '')}">
      <span class="dot"></span>
      ${warn ? 'Excel sheet needs attention' : `Excel synced ${esc(when)}`}
    </span>
    <button class="btn sm" id="excel-dl">${ICON.download} Download sheet</button>`;
  el('excel-dl').addEventListener('click', downloadExcel);
}

async function refreshExcelStatus() {
  try {
    state.excel = await api('/excel/status');
    renderExcelChip();
  } catch { /* non-critical */ }
}

function downloadExcel() {
  const link = document.createElement('a');
  link.href = `/api/excel/download?token=${state.token}`;
  link.download = 'Construction-Management.xlsx';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(refreshExcelStatus, 900);
}

/** Reload the reference data every view depends on. */
async function loadRefs() {
  const [sites, workers] = await Promise.all([api('/sites'), api('/workers')]);
  state.sites = sites;
  state.workers = workers;
}

function siteOptions(selected, { includeBlank = 'All sites', activeOnly = false } = {}) {
  const list = activeOnly ? state.sites.filter((s) => s.status === 'active') : state.sites;
  return `${includeBlank ? `<option value="">${esc(includeBlank)}</option>` : ''}${list
    .map((s) => `<option value="${s.id}" ${String(selected) === String(s.id) ? 'selected' : ''}>
      ${esc(s.name)}${s.status === 'completed' ? ' (completed)' : ''}</option>`).join('')}`;
}

/* =============================== routing ================================ */

const VIEWS = {};

async function navigate(view) {
  if (!VIEWS[view]) view = 'dashboard';
  state.view = view;
  renderShell();
  try {
    await VIEWS[view]();
  } catch (err) {
    el('view').innerHTML = `<div class="alert err">${esc(err.message)}</div>`;
  }
  refreshExcelStatus();
}

async function boot() {
  try {
    const me = await api('/auth/me');
    state.user = me.user;
  } catch {
    return renderLogin();
  }
  await loadRefs();
  await navigate(state.view);
}

/* ============================== dashboard =============================== */

function sparkChart(rows, field = 'totalCost', { labelEvery = 1 } = {}) {
  if (!rows.length) return emptyState('Nothing recorded in this range');
  const max = Math.max(...rows.map((r) => Number(r[field]) || 0), 1);
  const bars = rows.map((r, i) => {
    const v = Number(r[field]) || 0;
    const pct = Math.max((v / max) * 100, v > 0 ? 2 : 0.8);
    const tick = r.key.length === 10 ? r.key.slice(8) : r.key;
    const show = rows.length <= 16 || i % labelEvery === 0 || i === rows.length - 1;
    return `<div class="chart-col" title="${esc(r.label)}: ${money(v)}">
        <div class="chart-bar${v ? '' : ' zero'}" style="height:${pct}%"></div>
        <div class="chart-tick">${show ? esc(tick) : ''}</div>
      </div>`;
  }).join('');
  return `<div class="chart-wrap"><div class="chart-bars">${bars}</div></div>
    <div class="inline-note" style="text-align:right;margin-top:6px">Highest bar ${money(max)}</div>`;
}

VIEWS.dashboard = async function dashboard() {
  const d = await api('/dashboard');
  const period = (label, p) => `
    <div class="kpi">
      <div class="label">${esc(label)}</div>
      <div class="value">${moneyShort(p.totalCost)}</div>
      <div class="meta">${days(p.manDays)} man-days &middot; ${num(p.workersEngaged)} workers</div>
    </div>`;

  el('view').innerHTML = `
    <div class="kpis">
      <div class="kpi accent">
        <div class="label">Workers present today</div>
        <div class="value">${num(d.day.presentCount + d.day.halfCount)}<span style="font-size:14px;color:var(--muted)"> / ${num(d.counts.activeWorkers)}</span></div>
        <div class="meta">${num(d.day.absentCount)} absent &middot; ${num(d.day.sites)} site(s) running</div>
      </div>
      <div class="kpi">
        <div class="label">Today's wage bill</div>
        <div class="value">${moneyShort(d.day.wages)}</div>
        <div class="meta">${prettyDate(d.today)} (${dayName(d.today)})</div>
      </div>
      <div class="kpi bad">
        <div class="label">Outstanding to workers</div>
        <div class="value">${moneyShort(d.money.outstanding)}</div>
        <div class="meta">${d.money.advances > 0 ? `${moneyShort(d.money.advances)} given as advance` : 'No advances pending'}</div>
      </div>
      <div class="kpi good">
        <div class="label">Paid to workers (all time)</div>
        <div class="value">${moneyShort(d.money.totalPaid)}</div>
        <div class="meta">of ${moneyShort(d.money.totalEarned)} earned</div>
      </div>
    </div>

    <div class="kpis">
      ${period('This week', d.week)}
      ${period('This month', d.month)}
      ${period('This year', d.year)}
      <div class="kpi info">
        <div class="label">Active sites</div>
        <div class="value">${num(d.counts.activeSites)}</div>
        <div class="meta">${num(d.counts.totalSites)} on record</div>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <div><h3>Last 14 days</h3><div class="hint">Total cost booked each day (wages + site expenses)</div></div>
      </div>
      <div class="card-body">${sparkChart(d.trend)}</div>
    </div>

    <div class="card">
      <div class="card-head">
        <div><h3>Spend by site</h3><div class="hint">Wages accrued plus other expenses, all time</div></div>
        <button class="btn sm" data-nav-to="sites">Manage sites</button>
      </div>
      <div class="card-body">
        ${d.sites.length ? d.sites.slice(0, 10).map((s) => {
          const max = Math.max(...d.sites.map((x) => x.totalSpend), 1);
          return `<div class="bar-row">
            <div class="bar-name" title="${esc(s.name)}">${esc(s.name)}</div>
            <div class="bar-track"><div class="bar-fill" style="width:${Math.max((s.totalSpend / max) * 100, 0.5)}%"></div></div>
            <div class="bar-val">${money(s.totalSpend)}</div>
          </div>`;
        }).join('') : emptyState('No sites yet', 'Add your first site to start tracking costs')}
      </div>
    </div>

    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(330px,1fr));gap:20px">
      <div class="card" style="margin:0">
        <div class="card-head">
          <div><h3>Highest balances</h3><div class="hint">Workers waiting to be paid</div></div>
        </div>
        <div class="card-body tight">
          ${d.topDues.length ? `<div class="table-scroll"><table>
            <thead><tr><th>Worker</th><th>Site</th><th class="num">Balance</th><th></th></tr></thead>
            <tbody>${d.topDues.map((w) => `<tr>
              <td><strong>${esc(w.name)}</strong></td>
              <td class="cell-sub">${esc(w.siteName)}</td>
              <td class="num">${money(w.balance)}</td>
              <td class="num">${isAdmin() ? `<button class="btn sm amber" data-pay="${w.id}">Pay</button>` : ''}</td>
            </tr>`).join('')}</tbody></table></div>`
            : emptyState('Everyone is settled', 'No pending wage balances')}
        </div>
      </div>

      <div class="card" style="margin:0">
        <div class="card-head">
          <div><h3>Recent payments</h3><div class="hint">Latest money paid out</div></div>
          <button class="btn sm" data-nav-to="payments">All payments</button>
        </div>
        <div class="card-body tight">
          ${d.recentPayments.length ? `<div class="table-scroll"><table>
            <thead><tr><th>Date</th><th>Worker</th><th>Mode</th><th class="num">Amount</th></tr></thead>
            <tbody>${d.recentPayments.map((p) => `<tr>
              <td>${esc(prettyDate(p.date))}</td>
              <td><strong>${esc(p.workerName)}</strong></td>
              <td><span class="badge neutral">${esc(p.mode)}</span></td>
              <td class="num">${money(p.amount)}</td>
            </tr>`).join('')}</tbody></table></div>`
            : emptyState('No payments recorded yet')}
        </div>
      </div>
    </div>`;

  el('view').addEventListener('click', (e) => {
    const nav = e.target.closest('[data-nav-to]');
    if (nav) return navigate(nav.dataset.navTo);
    const pay = e.target.closest('[data-pay]');
    if (pay) return openPaymentModal(Number(pay.dataset.pay));
  });
};

/* =========================== attendance entry =========================== */

const sheet = { date: todayISO(), siteId: '', includeAll: false, rows: [], dirty: false };

VIEWS.daily = async function daily() {
  if (!state.sites.length) {
    el('view').innerHTML = `<div class="card"><div class="card-body">
      ${emptyState('Add a site first', 'Attendance is always recorded against a site')}
      <div style="text-align:center"><button class="btn primary" data-go-sites>Go to Sites</button></div>
    </div></div>`;
    el('view').querySelector('[data-go-sites]').addEventListener('click', () => navigate('sites'));
    return;
  }
  if (!sheet.siteId) {
    const active = state.sites.find((s) => s.status === 'active') || state.sites[0];
    sheet.siteId = String(active.id);
  }
  await renderSheet();
};

async function renderSheet() {
  el('view').innerHTML = '<div class="loading">Loading the day sheet…</div>';
  const data = await api(`/attendance/sheet?date=${sheet.date}&siteId=${sheet.siteId}&includeAll=${sheet.includeAll}`);
  sheet.rows = data.workers.map((w) => ({
    ...w,
    pick: w.marked ? w.status : null,
    overtime: w.overtimeAmount || 0,
    note: w.workDescription || '',
  }));
  sheet.dirty = false;
  paintSheet();
}

function sheetTotals() {
  let present = 0; let half = 0; let absent = 0; let wages = 0;
  for (const r of sheet.rows) {
    if (r.pick === 'present') { present += 1; wages += Number(r.dailyWage) + Number(r.overtime || 0); }
    else if (r.pick === 'half') { half += 1; wages += Number(r.dailyWage) / 2 + Number(r.overtime || 0); }
    else if (r.pick === 'absent') { absent += 1; }
  }
  return { present, half, absent, wages, marked: present + half + absent };
}

function paintSheet() {
  const t = sheetTotals();
  const site = state.sites.find((s) => String(s.id) === String(sheet.siteId));
  const future = sheet.date > todayISO();

  el('view').innerHTML = `
    <div class="card">
      <div class="filters">
        <div class="field">
          <label>Date</label>
          <input class="input" type="date" id="s-date" value="${sheet.date}" max="${todayISO()}">
        </div>
        <div class="field">
          <label>Site</label>
          <select class="input" id="s-site">${siteOptions(sheet.siteId, { includeBlank: '' })}</select>
        </div>
        <div class="field">
          <label>Worker list</label>
          <select class="input" id="s-scope">
            <option value="site" ${!sheet.includeAll ? 'selected' : ''}>Workers assigned to this site</option>
            <option value="all" ${sheet.includeAll ? 'selected' : ''}>All active workers</option>
          </select>
        </div>
        <button class="btn" id="s-reload">${ICON.refresh} Reload</button>
      </div>

      <div class="card-head">
        <div>
          <h3>${esc(site ? site.name : 'Site')} &middot; ${esc(prettyDate(sheet.date))} (${dayName(sheet.date)})</h3>
          <div class="hint">${t.marked} of ${sheet.rows.length} marked &middot;
            ${t.present} present, ${t.half} half day, ${t.absent} absent &middot;
            wage bill <strong>${money(t.wages)}</strong></div>
        </div>
        <div class="row" style="gap:8px">
          <button class="btn sm" data-all="present">All present</button>
          <button class="btn sm" data-all="absent">All absent</button>
          <button class="btn sm" data-all="clear">Clear</button>
        </div>
      </div>

      ${future ? '<div class="alert warn" style="margin:14px 18px">Attendance cannot be saved for a future date.</div>' : ''}

      <div class="card-body" style="padding:14px 18px 0">
        <div class="field" style="margin-bottom:0">
          <label>Work done at the site today (applies to everyone unless you type a different note on a row)</label>
          <input class="input" id="s-note" placeholder="e.g. Second floor slab shuttering and steel binding">
        </div>
      </div>

      <div class="card-body tight" style="margin-top:14px">
        ${sheet.rows.length ? `<div class="table-scroll"><table>
          <thead><tr>
            <th>Worker</th><th>Role</th><th class="num">Daily wage</th>
            <th>Attendance</th><th class="num">Extra / overtime</th>
            <th>Work done (this worker)</th><th class="num">Wage today</th>
          </tr></thead>
          <tbody>
            ${sheet.rows.map((r, i) => {
              const wage = r.pick === 'present' ? Number(r.dailyWage) + Number(r.overtime || 0)
                : r.pick === 'half' ? Number(r.dailyWage) / 2 + Number(r.overtime || 0) : 0;
              const elsewhere = r.marked && String(r.markedSiteId) !== String(sheet.siteId);
              return `<tr>
                <td>
                  <div class="person">${avatar(r)}
                    <div><strong>${esc(r.name)}</strong>
                      ${elsewhere ? `<div class="cell-sub" style="color:var(--amber-dark)">already marked at
                        ${esc(state.sites.find((s) => s.id === r.markedSiteId)?.name || 'another site')}</div>`
                        : `<div class="cell-sub">#${r.workerId}</div>`}
                    </div>
                  </div>
                </td>
                <td class="cell-sub">${esc(r.role || '-')}</td>
                <td class="num">${money(r.dailyWage)}</td>
                <td>
                  <div class="status-pick" data-row="${i}">
                    <button type="button" data-pick="present" ${r.pick === 'present' ? 'data-on="present"' : ''}>P</button>
                    <button type="button" data-pick="half" ${r.pick === 'half' ? 'data-on="half"' : ''}>&frac12;</button>
                    <button type="button" data-pick="absent" ${r.pick === 'absent' ? 'data-on="absent"' : ''}>A</button>
                  </div>
                </td>
                <td class="num"><input class="input" style="width:98px;text-align:right" type="number" min="0" step="10"
                  data-ot="${i}" value="${r.overtime || ''}" placeholder="0"
                  ${r.pick === 'absent' || !r.pick ? 'disabled' : ''}></td>
                <td><input class="input" data-note="${i}" value="${esc(r.note)}" placeholder="same as site note"></td>
                <td class="num"><strong>${wage ? money(wage) : '-'}</strong></td>
              </tr>`;
            }).join('')}
          </tbody>
          <tfoot><tr>
            <td colspan="6">Total wage bill for ${esc(prettyDate(sheet.date))}</td>
            <td class="num">${money(t.wages)}</td>
          </tr></tfoot>
        </table></div>`
        : emptyState('No workers in this list', sheet.includeAll ? 'Add workers first' : 'Switch to "All active workers", or set this site as their default')}
      </div>

      ${sheet.rows.length ? `<div class="modal-foot" style="border-top:1px solid var(--line-soft)">
        <span class="inline-note" style="margin-right:auto">
          Saving rewrites the Excel sheet immediately. Rows left unmarked are not saved;
          clearing a saved row deletes that day's entry.
        </span>
        <button class="btn primary" id="s-save" ${future ? 'disabled' : ''}>Save attendance</button>
      </div>` : ''}
    </div>`;

  bindSheet();
}

function bindSheet() {
  const view = el('view');

  el('s-date').addEventListener('change', async (e) => {
    sheet.date = e.target.value || todayISO();
    await renderSheet();
  });
  el('s-site').addEventListener('change', async (e) => {
    sheet.siteId = e.target.value;
    await renderSheet();
  });
  el('s-scope').addEventListener('change', async (e) => {
    sheet.includeAll = e.target.value === 'all';
    await renderSheet();
  });
  el('s-reload').addEventListener('click', renderSheet);

  view.querySelectorAll('[data-all]').forEach((btn) => btn.addEventListener('click', () => {
    const mode = btn.dataset.all;
    sheet.rows.forEach((r) => { r.pick = mode === 'clear' ? null : mode; });
    paintSheet();
  }));

  view.addEventListener('click', (e) => {
    const pick = e.target.closest('[data-pick]');
    if (!pick) return;
    const index = Number(pick.parentElement.dataset.row);
    const value = pick.dataset.pick;
    sheet.rows[index].pick = sheet.rows[index].pick === value ? null : value;
    paintSheet();
  });

  view.querySelectorAll('[data-ot]').forEach((input) => input.addEventListener('input', (e) => {
    sheet.rows[Number(e.target.dataset.ot)].overtime = Number(e.target.value || 0);
  }));
  view.querySelectorAll('[data-ot]').forEach((input) => input.addEventListener('change', paintSheet));
  view.querySelectorAll('[data-note]').forEach((input) => input.addEventListener('input', (e) => {
    sheet.rows[Number(e.target.dataset.note)].note = e.target.value;
  }));

  const save = el('s-save');
  if (save) save.addEventListener('click', saveSheet);
}

async function saveSheet() {
  const btn = el('s-save');
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span> Saving…';
  try {
    const siteNote = el('s-note').value.trim();
    const entries = sheet.rows
      .filter((r) => r.pick || r.marked)
      .map((r) => ({
        workerId: r.workerId,
        status: r.pick || 'none',
        overtimeAmount: r.pick && r.pick !== 'absent' ? Number(r.overtime || 0) : 0,
        workDescription: (r.note || siteNote || '').trim(),
      }));

    if (!entries.length) {
      toast('Nothing to save - mark at least one worker.', 'err');
      return;
    }

    const res = await api('/attendance/bulk', {
      method: 'POST',
      body: { date: sheet.date, siteId: Number(sheet.siteId), workDescription: siteNote, entries },
    });
    toast(`Saved: ${res.created} new, ${res.updated} updated${res.removed ? `, ${res.removed} removed` : ''}. Excel sheet updated.`, 'ok');
    await loadRefs();
    await renderSheet();
  } catch (err) {
    toast(err.message, 'err');
  } finally {
    if (el('s-save')) { el('s-save').disabled = false; el('s-save').textContent = 'Save attendance'; }
    refreshExcelStatus();
  }
}

/* =============================== workers ================================ */

const workerFilter = { q: '', siteId: '', status: 'active' };

VIEWS.workers = async function workers() {
  await loadRefs();
  paintWorkers();
};

function filteredWorkers() {
  const q = workerFilter.q.toLowerCase();
  return state.workers.filter((w) => {
    if (workerFilter.status && (w.status || 'active') !== workerFilter.status) return false;
    if (workerFilter.siteId && String(w.siteId) !== String(workerFilter.siteId)) return false;
    if (!q) return true;
    return w.name.toLowerCase().includes(q)
      || (w.phone || '').includes(q)
      || (w.aadhaarNumber || '').includes(q)
      || (w.role || '').toLowerCase().includes(q);
  });
}

function paintWorkers() {
  const rows = filteredWorkers();
  const totals = rows.reduce((acc, w) => ({
    days: acc.days + w.daysWorked,
    earned: acc.earned + w.earned,
    paid: acc.paid + w.paid,
    balance: acc.balance + w.balance,
  }), { days: 0, earned: 0, paid: 0, balance: 0 });

  el('view').innerHTML = `
    <div class="card">
      <div class="filters">
        <div class="field" style="flex:1;min-width:220px">
          <label>Search</label>
          <input class="input" id="w-q" value="${esc(workerFilter.q)}" placeholder="Name, phone, Aadhaar or role">
        </div>
        <div class="field">
          <label>Site</label>
          <select class="input" id="w-site">${siteOptions(workerFilter.siteId)}</select>
        </div>
        <div class="field">
          <label>Status</label>
          <select class="input" id="w-status">
            <option value="active" ${workerFilter.status === 'active' ? 'selected' : ''}>Active</option>
            <option value="inactive" ${workerFilter.status === 'inactive' ? 'selected' : ''}>Inactive</option>
            <option value="" ${workerFilter.status === '' ? 'selected' : ''}>All</option>
          </select>
        </div>
        ${isAdmin() ? `<button class="btn amber" id="w-add">${ICON.plus} Add worker</button>` : ''}
      </div>

      <div class="card-body tight">
        ${rows.length ? `<div class="table-scroll"><table>
          <thead><tr>
            <th>Worker</th><th>Aadhaar</th><th>Default site</th>
            <th class="num">Daily wage</th><th class="num">Days worked</th>
            <th class="num">Earned</th><th class="num">Paid</th><th class="num">Balance</th><th></th>
          </tr></thead>
          <tbody>${rows.map((w) => `<tr>
            <td>
              <div class="person">${avatar(w)}
                <div>
                  <strong>${esc(w.name)}</strong>
                  <div class="cell-sub">${esc(w.role || 'Worker')}${w.phone ? ` &middot; ${esc(w.phone)}` : ''}
                    ${(w.status || 'active') === 'inactive' ? ' &middot; <span class="badge inactive">inactive</span>' : ''}</div>
                </div>
              </div>
            </td>
            <td class="mono">${esc(maskAadhaar(w.aadhaarNumber))}</td>
            <td>${esc(w.siteName)}</td>
            <td class="num">${money(w.dailyWage)}</td>
            <td class="num">${days(w.daysWorked)}</td>
            <td class="num">${money(w.earned)}</td>
            <td class="num">${money(w.paid)}</td>
            <td class="num"><strong style="color:${w.balance > 0 ? 'var(--red)' : w.balance < 0 ? 'var(--amber-dark)' : 'var(--green)'}">
              ${money(w.balance)}</strong></td>
            <td class="num">
              <button class="btn sm" data-open="${w.id}">View</button>
              ${isAdmin() ? `<button class="btn sm amber" data-pay="${w.id}">Pay</button>` : ''}
            </td>
          </tr>`).join('')}</tbody>
          <tfoot><tr>
            <td colspan="4">${rows.length} worker(s)</td>
            <td class="num">${days(totals.days)}</td>
            <td class="num">${money(totals.earned)}</td>
            <td class="num">${money(totals.paid)}</td>
            <td class="num">${money(totals.balance)}</td>
            <td></td>
          </tr></tfoot>
        </table></div>` : emptyState('No workers match these filters', 'Clear the search or add a new worker')}
      </div>
    </div>`;

  const q = el('w-q');
  q.addEventListener('input', (e) => {
    workerFilter.q = e.target.value;
    const pos = e.target.selectionStart;
    paintWorkers();
    const next = el('w-q');
    next.focus();
    next.setSelectionRange(pos, pos);
  });
  el('w-site').addEventListener('change', (e) => { workerFilter.siteId = e.target.value; paintWorkers(); });
  el('w-status').addEventListener('change', (e) => { workerFilter.status = e.target.value; paintWorkers(); });
  if (el('w-add')) el('w-add').addEventListener('click', () => openWorkerForm());

  el('view').addEventListener('click', (e) => {
    const open = e.target.closest('[data-open]');
    if (open) return openWorkerDetail(Number(open.dataset.open));
    const pay = e.target.closest('[data-pay]');
    if (pay) return openPaymentModal(Number(pay.dataset.pay));
  });
}

function openWorkerForm(worker = null) {
  if (!isAdmin()) return adminOnly();
  const w = worker || {};
  openModal(worker ? `Edit ${w.name}` : 'Add a worker', `
    <form id="worker-form">
      <div class="section-title">Identity</div>
      <div class="grid-2">
        <div class="field">
          <label>Full name <span class="req">*</span></label>
          <input class="input" name="name" value="${esc(w.name || '')}" required maxlength="120">
        </div>
        <div class="field">
          <label>Phone number</label>
          <input class="input" name="phone" value="${esc(w.phone || '')}" maxlength="20" placeholder="10 digit mobile">
        </div>
        <div class="field">
          <label>Aadhaar number <span class="req">*</span></label>
          <input class="input" name="aadhaarNumber" value="${esc(w.aadhaarNumber || '')}"
            inputmode="numeric" placeholder="12 digits" required>
          <div class="help">Stored only on this computer. Must be 12 digits.</div>
        </div>
        <div class="field">
          <label>Name as on Aadhaar</label>
          <input class="input" name="aadhaarName" value="${esc(w.aadhaarName || '')}" maxlength="120">
        </div>
        <div class="field">
          <label>Date of birth</label>
          <input class="input" type="date" name="dob" value="${esc(w.dob || '')}">
        </div>
        <div class="field">
          <label>Role / skill</label>
          <input class="input" name="role" value="${esc(w.role || '')}" maxlength="60"
            placeholder="Mason, Carpenter, Helper…" list="role-list">
          <datalist id="role-list">
            ${['Mason', 'Carpenter', 'Bar bender', 'Helper', 'Electrician', 'Plumber', 'Painter', 'Welder', 'Operator', 'Supervisor']
              .map((r) => `<option>${r}</option>`).join('')}
          </datalist>
        </div>
      </div>
      <div class="field">
        <label>Address</label>
        <textarea class="input" name="address" maxlength="400">${esc(w.address || '')}</textarea>
      </div>

      <div class="section-title">Work and wage</div>
      <div class="grid-3">
        <div class="field">
          <label>Daily wage (₹) <span class="req">*</span></label>
          <input class="input" type="number" name="dailyWage" min="1" step="1"
            value="${w.dailyWage || ''}" required>
          <div class="help">Used to calculate the amount payable</div>
        </div>
        <div class="field">
          <label>Default site</label>
          <select class="input" name="siteId">${siteOptions(w.siteId, { includeBlank: 'Not assigned', activeOnly: false })}</select>
        </div>
        <div class="field">
          <label>Joining date</label>
          <input class="input" type="date" name="joinDate" value="${esc(w.joinDate || todayISO())}">
        </div>
        <div class="field">
          <label>Status</label>
          <select class="input" name="status">
            <option value="active" ${(w.status || 'active') === 'active' ? 'selected' : ''}>Active</option>
            <option value="inactive" ${w.status === 'inactive' ? 'selected' : ''}>Inactive</option>
          </select>
        </div>
      </div>

      <div class="section-title">Photographs</div>
      <div class="grid-2">
        <div class="field">
          <label>Worker photo</label>
          <input class="input" type="file" name="photo" accept="image/jpeg,image/png,image/webp">
          ${w.photo ? '<div class="help">A photo is already on file; choosing a new one replaces it.</div>' : '<div class="help">JPG, PNG or WEBP, up to 6 MB.</div>'}
        </div>
        <div class="field">
          <label>Aadhaar card photo</label>
          <input class="input" type="file" name="aadhaarPhoto" accept="image/jpeg,image/png,image/webp">
          ${w.aadhaarPhoto ? '<div class="help">A scan is already on file; choosing a new one replaces it.</div>' : '<div class="help">Scan or clear photo of the card.</div>'}
        </div>
      </div>
      <div class="field">
        <label>Notes</label>
        <textarea class="input" name="notes" maxlength="1000">${esc(w.notes || '')}</textarea>
      </div>
    </form>`, `
    <button class="btn" data-close>Cancel</button>
    <button class="btn primary" id="worker-save">${worker ? 'Save changes' : 'Add worker'}</button>`,
    { wide: true });

  el('modal-root').querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', closeModal));
  el('worker-save').addEventListener('click', async () => {
    const btn = el('worker-save');
    const form = el('worker-form');
    if (!form.reportValidity()) return;
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Saving…';
    try {
      const data = new FormData(form);
      // Drop empty file inputs so an edit does not clear existing photos.
      for (const field of ['photo', 'aadhaarPhoto']) {
        const file = data.get(field);
        if (!file || !file.size) data.delete(field);
      }
      await api(worker ? `/workers/${worker.id}` : '/workers', {
        method: worker ? 'PUT' : 'POST',
        form: data,
      });
      closeModal();
      toast(worker ? 'Worker updated. Excel sheet refreshed.' : 'Worker added. Excel sheet refreshed.', 'ok');
      await loadRefs();
      if (state.view === 'workers') paintWorkers(); else await navigate(state.view);
    } catch (err) {
      modalError(err.message);
      btn.disabled = false;
      btn.textContent = worker ? 'Save changes' : 'Add worker';
    }
  });
}

async function openWorkerDetail(id) {
  const body = openModal('Worker', '<div class="loading">Loading…</div>', '', { wide: true });
  let data;
  try {
    data = await api(`/workers/${id}`);
  } catch (err) {
    return modalError(err.message);
  }
  const { worker: w, attendance, payments, siteBreakdown } = data;

  const photo = (file, caption) => (file
    ? `<figure><img src="/api/files/${encodeURIComponent(file)}?token=${state.token}" alt="${esc(caption)}"
         data-zoom="/api/files/${encodeURIComponent(file)}?token=${state.token}"><figcaption>${esc(caption)}</figcaption></figure>`
    : `<figure><div class="avatar-fallback" style="width:150px;height:112px;border-radius:8px;font-size:12px;background:#eef1f6;color:#8e9aab">Not uploaded</div><figcaption>${esc(caption)}</figcaption></figure>`);

  el('modal-root').querySelector('.modal-head h3').textContent = w.name;
  body.innerHTML = `
    <div class="kpis" style="margin-bottom:18px">
      <div class="kpi"><div class="label">Days worked</div><div class="value">${days(w.daysWorked)}</div>
        <div class="meta">${w.presentDays} full, ${w.halfDays} half, ${w.absentDays} absent</div></div>
      <div class="kpi"><div class="label">Total earned</div><div class="value">${moneyShort(w.earned)}</div>
        <div class="meta">at ${money(w.dailyWage)} / day</div></div>
      <div class="kpi good"><div class="label">Total paid</div><div class="value">${moneyShort(w.paid)}</div>
        <div class="meta">last paid ${esc(w.lastPaymentDate ? prettyDate(w.lastPaymentDate) : 'never')}</div></div>
      <div class="kpi ${w.balance > 0 ? 'bad' : 'good'}"><div class="label">Balance payable</div>
        <div class="value">${moneyShort(w.balance)}</div>
        <div class="meta">${w.balance < 0 ? 'advance with worker' : w.balance === 0 ? 'fully settled' : 'still to be paid'}</div></div>
    </div>

    ${isAdmin() ? `<div class="row" style="margin-bottom:18px">
      <button class="btn amber" data-pay-now>${ICON.cash} Record a payment</button>
      <button class="btn" data-edit>Edit profile</button>
    </div>` : ''}

    <div class="section-title">Profile</div>
    <dl class="detail-grid">
      <div><dt>Worker ID</dt><dd>#${w.id}</dd></div>
      <div><dt>Role</dt><dd>${esc(w.role || '-')}</dd></div>
      <div><dt>Phone</dt><dd>${esc(w.phone || '-')}</dd></div>
      <div><dt>Aadhaar number</dt><dd class="mono" data-aadhaar-full="${esc(w.aadhaarNumber)}">
        ${esc(maskAadhaar(w.aadhaarNumber))}
        <button class="btn sm" style="margin-left:6px" data-reveal>Show</button></dd></div>
      <div><dt>Name on Aadhaar</dt><dd>${esc(w.aadhaarName || '-')}</dd></div>
      <div><dt>Date of birth</dt><dd>${esc(w.dob ? prettyDate(w.dob) : '-')}</dd></div>
      <div><dt>Default site</dt><dd>${esc(w.siteName)}</dd></div>
      <div><dt>Joined on</dt><dd>${esc(w.joinDate ? prettyDate(w.joinDate) : '-')}</dd></div>
      <div><dt>Status</dt><dd><span class="badge ${w.status || 'active'}">${esc(w.status || 'active')}</span></dd></div>
      <div style="grid-column:1/-1"><dt>Address</dt><dd>${esc(w.address || '-')}</dd></div>
      ${w.notes ? `<div style="grid-column:1/-1"><dt>Notes</dt><dd>${esc(w.notes)}</dd></div>` : ''}
    </dl>

    <div class="section-title">Photographs</div>
    <div class="photo-box">${photo(w.photo, 'Worker photo')}${photo(w.aadhaarPhoto, 'Aadhaar card')}</div>

    <div class="section-title">Days worked by site</div>
    ${siteBreakdown.length ? `<div class="table-scroll"><table>
      <thead><tr><th>Site</th><th class="num">Days</th><th class="num">Present</th><th class="num">Half</th><th class="num">Absent</th><th class="num">Earned</th></tr></thead>
      <tbody>${siteBreakdown.map((s) => `<tr>
        <td><strong>${esc(s.siteName)}</strong></td>
        <td class="num">${days(s.days)}</td><td class="num">${s.present}</td>
        <td class="num">${s.half}</td><td class="num">${s.absent}</td>
        <td class="num">${money(s.earned)}</td></tr>`).join('')}</tbody></table></div>`
      : '<p class="inline-note">No attendance recorded yet.</p>'}

    <div class="section-title">Attendance history</div>
    ${attendance.length ? `<div class="table-scroll" style="max-height:290px;overflow-y:auto"><table>
      <thead><tr><th>Date</th><th>Site</th><th>Status</th><th class="num">Wage</th><th>Work done</th><th>Marked by</th>${isAdmin() ? '<th></th>' : ''}</tr></thead>
      <tbody>${attendance.map((a) => `<tr>
        <td>${esc(prettyDate(a.date))}<div class="cell-sub">${dayName(a.date)}</div></td>
        <td>${esc(a.siteName)}</td>
        <td>${statusBadge(a.status)}</td>
        <td class="num">${money(a.wageAmount)}${a.overtimeAmount ? `<div class="cell-sub">incl. ${money(a.overtimeAmount)} extra</div>` : ''}</td>
        <td class="cell-sub">${esc(a.workDescription || '-')}</td>
        <td class="cell-sub">${esc(a.markedBy || '-')}</td>
        ${isAdmin() ? `<td class="num"><button class="btn sm danger" data-del-att="${a.id}">Delete</button></td>` : ''}
      </tr>`).join('')}</tbody></table></div>`
      : '<p class="inline-note">No attendance recorded yet.</p>'}

    <div class="section-title">Payment history</div>
    ${payments.length ? `<div class="table-scroll"><table>
      <thead><tr><th>Date</th><th>Mode</th><th class="num">Amount</th><th>Note</th><th>Recorded by</th>${isAdmin() ? '<th></th>' : ''}</tr></thead>
      <tbody>${payments.map((p) => `<tr>
        <td>${esc(prettyDate(p.date))}</td>
        <td><span class="badge neutral">${esc(p.mode)}</span></td>
        <td class="num">${money(p.amount)}</td>
        <td class="cell-sub">${esc(p.note || '-')}</td>
        <td class="cell-sub">${esc(p.recordedBy || '-')}</td>
        ${isAdmin() ? `<td class="num"><button class="btn sm danger" data-del-pay="${p.id}">Delete</button></td>` : ''}
      </tr>`).join('')}</tbody></table></div>`
      : '<p class="inline-note">No payments recorded yet.</p>'}`;

  body.addEventListener('click', async (e) => {
    const reveal = e.target.closest('[data-reveal]');
    if (reveal) {
      const holder = reveal.closest('[data-aadhaar-full]');
      const full = holder.dataset.aadhaarFull;
      holder.innerHTML = `${esc(full.replace(/(\d{4})(?=\d)/g, '$1 '))}`;
      return;
    }
    const zoom = e.target.closest('[data-zoom]');
    if (zoom) { window.open(zoom.dataset.zoom, '_blank'); return; }
    if (e.target.closest('[data-pay-now]')) { closeModal(); openPaymentModal(w.id); return; }
    if (e.target.closest('[data-edit]')) {
      const full = state.workers.find((x) => x.id === w.id) || w;
      closeModal(); openWorkerForm(full); return;
    }
    const delAtt = e.target.closest('[data-del-att]');
    if (delAtt) {
      const ok = await confirmAction('Delete attendance entry',
        'The wage for that day will be removed from this worker and from the site cost. Continue?', 'Delete');
      if (!ok) return;
      try {
        await api(`/attendance/${delAtt.dataset.delAtt}`, { method: 'DELETE' });
        toast('Attendance entry deleted.', 'ok');
        await loadRefs();
        openWorkerDetail(w.id);
      } catch (err) { toast(err.message, 'err'); }
      return;
    }
    const delPay = e.target.closest('[data-del-pay]');
    if (delPay) {
      const ok = await confirmAction('Delete payment',
        'The amount will be added back to this worker\'s balance. Continue?', 'Delete');
      if (!ok) return;
      try {
        await api(`/payments/${delPay.dataset.delPay}`, { method: 'DELETE' });
        toast('Payment deleted.', 'ok');
        await loadRefs();
        openWorkerDetail(w.id);
      } catch (err) { toast(err.message, 'err'); }
    }
  });
}

/* =============================== payments =============================== */

function openPaymentModal(workerId = null) {
  if (!isAdmin()) return adminOnly();
  const options = state.workers
    .slice()
    .sort((a, b) => b.balance - a.balance)
    .map((w) => `<option value="${w.id}" data-balance="${w.balance}" ${String(w.id) === String(workerId) ? 'selected' : ''}>
      ${esc(w.name)} - balance ${money(w.balance)}</option>`).join('');

  openModal('Record a payment', `
    <form id="pay-form">
      <div class="alert info">
        Recording a payment reduces the worker's balance straight away:
        <strong>balance = wages earned &minus; payments made</strong>.
      </div>
      <div class="field">
        <label>Worker <span class="req">*</span></label>
        <select class="input" name="workerId" id="pay-worker" required>
          <option value="">Choose a worker</option>${options}
        </select>
      </div>
      <div id="pay-balance"></div>
      <div class="grid-2">
        <div class="field">
          <label>Amount paid (₹) <span class="req">*</span></label>
          <input class="input" type="number" name="amount" id="pay-amount" min="1" step="1" required>
        </div>
        <div class="field">
          <label>Payment date</label>
          <input class="input" type="date" name="date" value="${todayISO()}" max="${todayISO()}">
        </div>
        <div class="field">
          <label>Mode</label>
          <select class="input" name="mode">
            <option value="cash">Cash</option><option value="upi">UPI</option>
            <option value="bank">Bank transfer</option><option value="cheque">Cheque</option>
          </select>
        </div>
        <div class="field">
          <label>Against site (optional)</label>
          <select class="input" name="siteId">${siteOptions('', { includeBlank: 'Not linked to a site' })}</select>
        </div>
      </div>
      <div class="field">
        <label>Note</label>
        <input class="input" name="note" maxlength="300" placeholder="e.g. Weekly settlement for 24-30 Nov">
      </div>
      <div class="row" style="margin-top:4px">
        <button type="button" class="btn sm" data-fill="full">Pay full balance</button>
        <button type="button" class="btn sm" data-fill="half">Pay half</button>
      </div>
    </form>`, `
    <button class="btn" data-close>Cancel</button>
    <button class="btn amber" id="pay-save">Record payment</button>`);

  el('modal-root').querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', closeModal));

  const showBalance = () => {
    const option = el('pay-worker').selectedOptions[0];
    const balance = option ? Number(option.dataset.balance || 0) : 0;
    el('pay-balance').innerHTML = option && option.value
      ? `<div class="alert ${balance > 0 ? 'warn' : 'info'}">Current balance payable: <strong>${money(balance)}</strong>${
          balance < 0 ? ' (worker already holds an advance)' : ''}</div>`
      : '';
  };
  el('pay-worker').addEventListener('change', showBalance);
  showBalance();

  el('modal-body').querySelectorAll('[data-fill]').forEach((btn) => btn.addEventListener('click', () => {
    const option = el('pay-worker').selectedOptions[0];
    if (!option || !option.value) return toast('Choose a worker first.', 'err');
    const balance = Math.max(0, Number(option.dataset.balance || 0));
    el('pay-amount').value = btn.dataset.fill === 'full'
      ? Math.round(balance * 100) / 100
      : Math.round((balance / 2) * 100) / 100;
  }));

  el('pay-save').addEventListener('click', () => submitPayment(false));
}

async function submitPayment(allowAdvance) {
  const btn = el('pay-save');
  const form = el('pay-form');
  if (!form.reportValidity()) return;
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span> Saving…';

  const data = Object.fromEntries(new FormData(form).entries());
  data.workerId = Number(data.workerId);
  data.amount = Number(data.amount);
  data.siteId = data.siteId ? Number(data.siteId) : null;
  data.allowAdvance = allowAdvance;

  try {
    const res = await api('/payments', { method: 'POST', body: data });
    closeModal();
    toast(`Paid ${money(res.payment.amount)}. Balance is now ${money(res.balanceAfter)}. Excel sheet updated.`, 'ok');
    await loadRefs();
    await navigate(state.view);
  } catch (err) {
    if (err.payload && err.payload.error === 'advance_required') {
      const ok = await confirmAction('Pay more than the balance?', err.payload.message, 'Yes, record advance');
      if (ok) {
        openPaymentModalWithValues(data);
        return submitPayment(true);
      }
      return;
    }
    modalError(err.message);
    if (el('pay-save')) { el('pay-save').disabled = false; el('pay-save').textContent = 'Record payment'; }
  }
}

/** Re-open the payment form pre-filled (used when confirming an advance). */
function openPaymentModalWithValues(values) {
  openPaymentModal(values.workerId);
  const form = el('pay-form');
  for (const [key, value] of Object.entries(values)) {
    const field = form.elements[key];
    if (field && value !== null && value !== undefined) field.value = value;
  }
}

VIEWS.payments = async function paymentsView() {
  await loadRefs();
  const rows = await api('/payments');
  const total = rows.reduce((acc, p) => acc + Number(p.amount), 0);
  const outstanding = state.workers.reduce((acc, w) => acc + Math.max(0, w.balance), 0);

  el('view').innerHTML = `
    <div class="kpis">
      <div class="kpi good"><div class="label">Total paid out</div><div class="value">${moneyShort(total)}</div>
        <div class="meta">${rows.length} payment(s)</div></div>
      <div class="kpi bad"><div class="label">Still payable</div><div class="value">${moneyShort(outstanding)}</div>
        <div class="meta">across ${state.workers.filter((w) => w.balance > 0).length} worker(s)</div></div>
      <div class="kpi"><div class="label">Wages accrued</div>
        <div class="value">${moneyShort(state.workers.reduce((a, w) => a + w.earned, 0))}</div>
        <div class="meta">all workers, all time</div></div>
    </div>

    <div class="card">
      <div class="card-head">
        <div><h3>Payment register</h3><div class="hint">Every payment reduces the worker's balance as soon as it is saved</div></div>
        ${isAdmin() ? `<button class="btn amber" id="p-add">${ICON.plus} Record payment</button>` : ''}
      </div>
      <div class="card-body tight">
        ${rows.length ? `<div class="table-scroll"><table>
          <thead><tr><th>Date</th><th>Worker</th><th>Mode</th><th>Site</th><th>Note</th><th>By</th><th class="num">Amount</th>${isAdmin() ? '<th></th>' : ''}</tr></thead>
          <tbody>${rows.map((p) => `<tr>
            <td>${esc(prettyDate(p.date))}</td>
            <td><strong>${esc(p.workerName)}</strong></td>
            <td><span class="badge neutral">${esc(p.mode)}</span></td>
            <td class="cell-sub">${esc(p.siteName)}</td>
            <td class="cell-sub">${esc(p.note || '-')}</td>
            <td class="cell-sub">${esc(p.recordedBy || '-')}</td>
            <td class="num">${money(p.amount)}</td>
            ${isAdmin() ? `<td class="num"><button class="btn sm danger" data-del="${p.id}">Delete</button></td>` : ''}
          </tr>`).join('')}</tbody>
          <tfoot><tr><td colspan="6">Total</td><td class="num">${money(total)}</td>${isAdmin() ? '<td></td>' : ''}</tr></tfoot>
        </table></div>` : emptyState('No payments recorded yet', 'Record a payment when you hand money to a worker')}
      </div>
    </div>`;

  if (el('p-add')) el('p-add').addEventListener('click', () => openPaymentModal());
  el('view').addEventListener('click', async (e) => {
    const del = e.target.closest('[data-del]');
    if (!del) return;
    const ok = await confirmAction('Delete payment',
      'The amount will be added back to the worker\'s balance. Continue?', 'Delete');
    if (!ok) return;
    try {
      await api(`/payments/${del.dataset.del}`, { method: 'DELETE' });
      toast('Payment deleted.', 'ok');
      await navigate('payments');
    } catch (err) { toast(err.message, 'err'); }
  });
};

/* ================================= sites ================================ */

VIEWS.sites = async function sitesView() {
  await loadRefs();
  const rows = state.sites;
  const totals = rows.reduce((acc, s) => ({
    manDays: acc.manDays + (s.manDays || 0),
    wages: acc.wages + (s.wages || 0),
    other: acc.other + (s.otherExpenses || 0),
    spend: acc.spend + (s.totalSpend || 0),
    budget: acc.budget + (s.budget || 0),
  }), { manDays: 0, wages: 0, other: 0, spend: 0, budget: 0 });

  el('view').innerHTML = `
    <div class="kpis">
      <div class="kpi accent"><div class="label">Total spend, all sites</div>
        <div class="value">${moneyShort(totals.spend)}</div>
        <div class="meta">${moneyShort(totals.wages)} wages + ${moneyShort(totals.other)} other</div></div>
      <div class="kpi"><div class="label">Man-days deployed</div><div class="value">${days(totals.manDays)}</div>
        <div class="meta">across ${rows.length} site(s)</div></div>
      <div class="kpi info"><div class="label">Budget allotted</div><div class="value">${moneyShort(totals.budget)}</div>
        <div class="meta">${totals.budget ? `${Math.round((totals.spend / totals.budget) * 100)}% used` : 'no budgets set'}</div></div>
    </div>

    <div class="card">
      <div class="card-head">
        <div><h3>Sites</h3><div class="hint">Attendance and expenses are mapped to a site, so every rupee lands on a project</div></div>
        ${isAdmin() ? `<button class="btn amber" id="s-add">${ICON.plus} Add site</button>` : ''}
      </div>
      <div class="card-body tight">
        ${rows.length ? `<div class="table-scroll"><table>
          <thead><tr>
            <th>Site</th><th>Status</th><th>Started</th><th class="num">Workers</th><th class="num">Man-days</th>
            <th class="num">Wages</th><th class="num">Other expenses</th><th class="num">Total spend</th>
            <th class="num">Budget</th><th></th>
          </tr></thead>
          <tbody>${rows.map((s) => `<tr>
            <td><strong>${esc(s.name)}</strong>${s.location ? `<div class="cell-sub">${esc(s.location)}</div>` : ''}</td>
            <td><span class="badge ${s.status === 'completed' ? 'completed' : 'active'}">${esc(s.status)}</span></td>
            <td>${esc(s.startDate ? prettyDate(s.startDate) : '-')}</td>
            <td class="num">${num(s.workersEngaged || 0)}</td>
            <td class="num">${days(s.manDays || 0)}</td>
            <td class="num">${money(s.wages || 0)}</td>
            <td class="num">${money(s.otherExpenses || 0)}</td>
            <td class="num"><strong>${money(s.totalSpend || 0)}</strong></td>
            <td class="num">${s.budget ? `${money(s.budget)}<div class="cell-sub" style="color:${(s.budgetUsedPct || 0) > 100 ? 'var(--red)' : 'var(--muted)'}">${days(s.budgetUsedPct || 0)}% used</div>` : '-'}</td>
            <td class="num">${isAdmin() ? `<button class="btn sm" data-edit="${s.id}">Edit</button>
              <button class="btn sm danger" data-del="${s.id}">Delete</button>` : ''}</td>
          </tr>`).join('')}</tbody>
          <tfoot><tr>
            <td colspan="4">${rows.length} site(s)</td>
            <td class="num">${days(totals.manDays)}</td>
            <td class="num">${money(totals.wages)}</td>
            <td class="num">${money(totals.other)}</td>
            <td class="num">${money(totals.spend)}</td>
            <td class="num">${money(totals.budget)}</td><td></td>
          </tr></tfoot>
        </table></div>` : emptyState('No sites yet', 'Add a site to start recording attendance against it')}
      </div>
    </div>`;

  if (el('s-add')) el('s-add').addEventListener('click', () => openSiteForm());
  el('view').addEventListener('click', async (e) => {
    const edit = e.target.closest('[data-edit]');
    if (edit) return openSiteForm(state.sites.find((s) => s.id === Number(edit.dataset.edit)));
    const del = e.target.closest('[data-del]');
    if (!del) return;
    const ok = await confirmAction('Delete site',
      'A site can only be deleted while nothing is booked against it. Continue?', 'Delete');
    if (!ok) return;
    try {
      await api(`/sites/${del.dataset.del}`, { method: 'DELETE' });
      toast('Site deleted.', 'ok');
      await navigate('sites');
    } catch (err) { toast(err.message, 'err'); }
  });
};

function openSiteForm(site = null) {
  if (!isAdmin()) return adminOnly();
  const s = site || {};
  openModal(site ? `Edit ${s.name}` : 'Add a site', `
    <form id="site-form">
      <div class="field">
        <label>Site name <span class="req">*</span></label>
        <input class="input" name="name" value="${esc(s.name || '')}" required maxlength="120"
          placeholder="e.g. Anna Nagar Residency - Block B">
      </div>
      <div class="grid-2">
        <div class="field">
          <label>Location</label>
          <input class="input" name="location" value="${esc(s.location || '')}" maxlength="200">
        </div>
        <div class="field">
          <label>Start date</label>
          <input class="input" type="date" name="startDate" value="${esc(s.startDate || todayISO())}">
        </div>
        <div class="field">
          <label>Budget (₹)</label>
          <input class="input" type="number" name="budget" min="0" step="1000" value="${s.budget || ''}">
          <div class="help">Optional. Used to show how much of the budget is consumed.</div>
        </div>
        <div class="field">
          <label>Status</label>
          <select class="input" name="status">
            <option value="active" ${(s.status || 'active') === 'active' ? 'selected' : ''}>Active</option>
            <option value="completed" ${s.status === 'completed' ? 'selected' : ''}>Completed</option>
          </select>
        </div>
      </div>
      <div class="field">
        <label>Notes</label>
        <textarea class="input" name="notes" maxlength="1000">${esc(s.notes || '')}</textarea>
      </div>
    </form>`, `
    <button class="btn" data-close>Cancel</button>
    <button class="btn primary" id="site-save">${site ? 'Save changes' : 'Add site'}</button>`);

  el('modal-root').querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', closeModal));
  el('site-save').addEventListener('click', async () => {
    const form = el('site-form');
    if (!form.reportValidity()) return;
    const btn = el('site-save');
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Saving…';
    try {
      const body = Object.fromEntries(new FormData(form).entries());
      await api(site ? `/sites/${site.id}` : '/sites', { method: site ? 'PUT' : 'POST', body });
      closeModal();
      toast(site ? 'Site updated.' : 'Site added.', 'ok');
      await navigate('sites');
    } catch (err) {
      modalError(err.message);
      btn.disabled = false;
      btn.textContent = site ? 'Save changes' : 'Add site';
    }
  });
}

/* ============================= site expenses ============================ */

const EXPENSE_CATEGORIES = ['material', 'equipment', 'transport', 'subcontractor', 'fuel', 'permit', 'other'];

VIEWS.expenses = async function expensesView() {
  await loadRefs();
  const rows = await api('/expenses');
  const total = rows.reduce((acc, e) => acc + Number(e.amount), 0);
  const byCategory = {};
  for (const e of rows) byCategory[e.category] = (byCategory[e.category] || 0) + Number(e.amount);

  el('view').innerHTML = `
    <div class="kpis">
      <div class="kpi accent"><div class="label">Other site expenses</div><div class="value">${moneyShort(total)}</div>
        <div class="meta">${rows.length} entr${rows.length === 1 ? 'y' : 'ies'}</div></div>
      ${Object.entries(byCategory).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([cat, amount]) => `
        <div class="kpi"><div class="label">${esc(cat)}</div><div class="value">${moneyShort(amount)}</div>
          <div class="meta">${Math.round((amount / (total || 1)) * 100)}% of expenses</div></div>`).join('')}
    </div>

    <div class="card">
      <div class="card-head">
        <div><h3>Material and other costs</h3>
          <div class="hint">These add to the site's total spend alongside wages</div></div>
        ${isAdmin() ? `<button class="btn amber" id="e-add">${ICON.plus} Add expense</button>` : ''}
      </div>
      <div class="card-body tight">
        ${rows.length ? `<div class="table-scroll"><table>
          <thead><tr><th>Date</th><th>Site</th><th>Category</th><th>Description</th><th>Vendor</th><th class="num">Amount</th>${isAdmin() ? '<th></th>' : ''}</tr></thead>
          <tbody>${rows.map((e) => `<tr>
            <td>${esc(prettyDate(e.date))}</td>
            <td><strong>${esc(e.siteName)}</strong></td>
            <td><span class="badge neutral">${esc(e.category)}</span></td>
            <td>${esc(e.description)}</td>
            <td class="cell-sub">${esc(e.vendor || '-')}</td>
            <td class="num">${money(e.amount)}</td>
            ${isAdmin() ? `<td class="num"><button class="btn sm danger" data-del="${e.id}">Delete</button></td>` : ''}
          </tr>`).join('')}</tbody>
          <tfoot><tr><td colspan="5">Total</td><td class="num">${money(total)}</td>${isAdmin() ? '<td></td>' : ''}</tr></tfoot>
        </table></div>` : emptyState('No expenses recorded', 'Add cement, steel, transport and other site costs here')}
      </div>
    </div>`;

  if (el('e-add')) el('e-add').addEventListener('click', openExpenseForm);
  el('view').addEventListener('click', async (e) => {
    const del = e.target.closest('[data-del]');
    if (!del) return;
    const ok = await confirmAction('Delete expense', 'This will reduce the site total spend. Continue?', 'Delete');
    if (!ok) return;
    try {
      await api(`/expenses/${del.dataset.del}`, { method: 'DELETE' });
      toast('Expense deleted.', 'ok');
      await navigate('expenses');
    } catch (err) { toast(err.message, 'err'); }
  });
};

function openExpenseForm() {
  if (!isAdmin()) return adminOnly();
  if (!state.sites.length) return toast('Add a site first.', 'err');
  openModal('Add a site expense', `
    <form id="exp-form">
      <div class="grid-2">
        <div class="field">
          <label>Site <span class="req">*</span></label>
          <select class="input" name="siteId" required>${siteOptions('', { includeBlank: 'Choose a site' })}</select>
        </div>
        <div class="field">
          <label>Date</label>
          <input class="input" type="date" name="date" value="${todayISO()}">
        </div>
        <div class="field">
          <label>Category</label>
          <select class="input" name="category">
            ${EXPENSE_CATEGORIES.map((c) => `<option value="${c}">${c[0].toUpperCase() + c.slice(1)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>Amount (₹) <span class="req">*</span></label>
          <input class="input" type="number" name="amount" min="1" step="1" required>
        </div>
      </div>
      <div class="field">
        <label>Description <span class="req">*</span></label>
        <input class="input" name="description" required maxlength="300" placeholder="e.g. 50 bags OPC cement">
      </div>
      <div class="field">
        <label>Vendor</label>
        <input class="input" name="vendor" maxlength="120">
      </div>
    </form>`, `
    <button class="btn" data-close>Cancel</button>
    <button class="btn primary" id="exp-save">Add expense</button>`);

  el('modal-root').querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', closeModal));
  el('exp-save').addEventListener('click', async () => {
    const form = el('exp-form');
    if (!form.reportValidity()) return;
    const btn = el('exp-save');
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Saving…';
    try {
      const body = Object.fromEntries(new FormData(form).entries());
      body.siteId = Number(body.siteId);
      body.amount = Number(body.amount);
      await api('/expenses', { method: 'POST', body });
      closeModal();
      toast('Expense added. Excel sheet updated.', 'ok');
      await navigate('expenses');
    } catch (err) {
      modalError(err.message);
      btn.disabled = false;
      btn.textContent = 'Add expense';
    }
  });
}

/* =============================== analysis =============================== */

const report = { period: 'daily', siteId: '', from: '', to: '', showAll: false };

VIEWS.analytics = async function analyticsView() {
  await loadRefs();
  await paintAnalytics();
};

async function paintAnalytics() {
  const query = new URLSearchParams({ period: report.period });
  if (report.siteId) query.set('siteId', report.siteId);
  if (report.from) query.set('from', report.from);
  if (report.to) query.set('to', report.to);

  el('view').innerHTML = '<div class="loading">Preparing the report…</div>';
  const data = await api(`/analytics?${query}`);
  const unbounded = report.period === 'daily' && !report.from && !report.to;
  const CAP = 45;
  const full = [...data.series].reverse();
  const rows = unbounded && !report.showAll ? full.slice(0, CAP) : full;
  const hidden = full.length - rows.length;
  const current = data.current;
  const totals = rows.reduce((acc, r) => ({
    present: acc.present + r.presentCount,
    half: acc.half + r.halfCount,
    absent: acc.absent + r.absentCount,
    manDays: acc.manDays + r.manDays,
    wages: acc.wages + r.wages,
    other: acc.other + r.otherExpenses,
    cost: acc.cost + r.totalCost,
    paid: acc.paid + r.paidOut,
  }), { present: 0, half: 0, absent: 0, manDays: 0, wages: 0, other: 0, cost: 0, paid: 0 });

  const label = { daily: 'Today', weekly: 'This week', monthly: 'This month', yearly: 'This year' }[report.period];

  el('view').innerHTML = `
    <div class="card">
      <div class="filters">
        <div class="field">
          <label>Period</label>
          <div class="segmented" id="r-period">
            ${['daily', 'weekly', 'monthly', 'yearly'].map((p) => `
              <button data-period="${p}" class="${report.period === p ? 'active' : ''}">${p[0].toUpperCase() + p.slice(1)}</button>`).join('')}
          </div>
        </div>
        <div class="field">
          <label>Site</label>
          <select class="input" id="r-site">${siteOptions(report.siteId)}</select>
        </div>
        <div class="field">
          <label>From</label>
          <input class="input" type="date" id="r-from" value="${report.from}">
        </div>
        <div class="field">
          <label>To</label>
          <input class="input" type="date" id="r-to" value="${report.to}">
        </div>
        <button class="btn" id="r-clear">Clear dates</button>
        <button class="btn" id="r-print">Print</button>
      </div>
    </div>

    <div class="kpis">
      <div class="kpi accent"><div class="label">${esc(label)} &middot; total cost</div>
        <div class="value">${moneyShort(current.totalCost)}</div>
        <div class="meta">${esc(current.label)}</div></div>
      <div class="kpi"><div class="label">${esc(label)} &middot; wages</div>
        <div class="value">${moneyShort(current.wages)}</div>
        <div class="meta">${days(current.manDays)} man-days</div></div>
      <div class="kpi"><div class="label">${esc(label)} &middot; workers</div>
        <div class="value">${num(current.workersEngaged)}</div>
        <div class="meta">${current.presentCount} present, ${current.halfCount} half, ${current.absentCount} absent</div></div>
      <div class="kpi good"><div class="label">${esc(label)} &middot; paid out</div>
        <div class="value">${moneyShort(current.paidOut)}</div>
        <div class="meta">cash handed to workers</div></div>
    </div>

    <div class="card">
      <div class="card-head">
        <div><h3>${report.period[0].toUpperCase() + report.period.slice(1)} cost trend</h3>
          <div class="hint">Wages plus other site expenses in each ${report.period.replace('ly', '')} period</div></div>
      </div>
      <div class="card-body">${sparkChart(data.series.slice(-40), 'totalCost',
        { labelEvery: data.series.length > 24 ? 4 : 2 })}</div>
    </div>

    <div class="card">
      <div class="card-head">
        <div><h3>${report.period[0].toUpperCase() + report.period.slice(1)} breakdown</h3>
          <div class="hint">Newest first${report.siteId ? ' &middot; filtered to one site' : ''}${
            hidden ? ` &middot; showing the latest ${rows.length} of ${full.length} days` : ''}</div></div>
        ${hidden ? '<button class="btn sm" id="r-all">Show all days</button>' : ''}
      </div>
      <div class="card-body tight">
        ${rows.length ? `<div class="table-scroll"><table>
          <thead><tr>
            <th>Period</th><th class="num">Sites</th><th class="num">Workers</th>
            <th class="num">Present</th><th class="num">Half</th><th class="num">Absent</th>
            <th class="num">Man-days</th><th class="num">Wages</th><th class="num">Overtime</th>
            <th class="num">Other expenses</th><th class="num">Total cost</th><th class="num">Paid out</th>
          </tr></thead>
          <tbody>${rows.map((r) => `<tr>
            <td><strong>${esc(r.label)}</strong>${report.period === 'daily' ? `<div class="cell-sub">${dayName(r.key)}</div>` : ''}</td>
            <td class="num">${num(r.sites)}</td>
            <td class="num">${num(r.workersEngaged)}</td>
            <td class="num">${num(r.presentCount)}</td>
            <td class="num">${num(r.halfCount)}</td>
            <td class="num">${num(r.absentCount)}</td>
            <td class="num">${days(r.manDays)}</td>
            <td class="num">${money(r.wages)}</td>
            <td class="num">${money(r.overtime)}</td>
            <td class="num">${money(r.otherExpenses)}</td>
            <td class="num"><strong>${money(r.totalCost)}</strong></td>
            <td class="num">${money(r.paidOut)}</td>
          </tr>`).join('')}</tbody>
          <tfoot><tr>
            <td>Total (${rows.length} period${rows.length === 1 ? '' : 's'})</td>
            <td class="num"></td><td class="num"></td>
            <td class="num">${num(totals.present)}</td><td class="num">${num(totals.half)}</td>
            <td class="num">${num(totals.absent)}</td><td class="num">${days(totals.manDays)}</td>
            <td class="num">${money(totals.wages)}</td><td class="num"></td>
            <td class="num">${money(totals.other)}</td><td class="num">${money(totals.cost)}</td>
            <td class="num">${money(totals.paid)}</td>
          </tr></tfoot>
        </table></div>` : emptyState('No records in this range', 'Try a wider date range or a different site')}
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <div><h3>Spend by site</h3><div class="hint">Within the chosen date range</div></div>
      </div>
      <div class="card-body tight">
        ${data.sites.length ? `<div class="table-scroll"><table>
          <thead><tr><th>Site</th><th>Status</th><th class="num">Workers</th><th class="num">Man-days</th>
            <th class="num">Wages</th><th class="num">Other</th><th class="num">Total spend</th><th class="num">Share</th></tr></thead>
          <tbody>${(() => {
            const grand = data.sites.reduce((a, s) => a + s.totalSpend, 0) || 1;
            return data.sites.map((s) => `<tr>
              <td><strong>${esc(s.name)}</strong>${s.location ? `<div class="cell-sub">${esc(s.location)}</div>` : ''}</td>
              <td><span class="badge ${s.status === 'completed' ? 'completed' : 'active'}">${esc(s.status)}</span></td>
              <td class="num">${num(s.workersEngaged)}</td>
              <td class="num">${days(s.manDays)}</td>
              <td class="num">${money(s.wages)}</td>
              <td class="num">${money(s.otherExpenses)}</td>
              <td class="num"><strong>${money(s.totalSpend)}</strong></td>
              <td class="num">${Math.round((s.totalSpend / grand) * 100)}%</td>
            </tr>`).join('');
          })()}</tbody>
        </table></div>` : emptyState('No site activity in this range')}
      </div>
    </div>`;

  el('r-period').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-period]');
    if (!btn) return;
    report.period = btn.dataset.period;
    report.showAll = false;
    paintAnalytics();
  });
  el('r-site').addEventListener('change', (e) => { report.siteId = e.target.value; paintAnalytics(); });
  el('r-from').addEventListener('change', (e) => { report.from = e.target.value; paintAnalytics(); });
  el('r-to').addEventListener('change', (e) => { report.to = e.target.value; paintAnalytics(); });
  el('r-clear').addEventListener('click', () => { report.from = ''; report.to = ''; report.showAll = false; paintAnalytics(); });
  if (el('r-all')) el('r-all').addEventListener('click', () => { report.showAll = true; paintAnalytics(); });
  el('r-print').addEventListener('click', () => window.print());
}

/* ============================== excel sheet ============================= */

VIEWS.excel = async function excelView() {
  const s = await api('/excel/status');
  state.excel = s;
  renderExcelChip();

  el('view').innerHTML = `
    <div class="card">
      <div class="card-head">
        <div><h3>Live Excel workbook</h3>
          <div class="hint">Rewritten on this computer every time you add, edit or delete anything in the app</div></div>
        <div class="row" style="gap:8px">
          <button class="btn" id="x-rebuild">${ICON.refresh} Rebuild now</button>
          <button class="btn amber" id="x-download">${ICON.download} Download</button>
        </div>
      </div>
      <div class="card-body">
        ${s.error ? `<div class="alert err">${esc(s.error)}</div>` : ''}
        ${s.pending ? '<div class="alert warn">There are changes waiting to be written to the workbook.</div>' : ''}
        <dl class="detail-grid">
          <div><dt>File location</dt><dd class="mono" style="font-size:12px">${esc(s.file)}</dd></div>
          <div><dt>Size</dt><dd>${s.exists ? `${(s.size / 1024).toFixed(1)} KB` : 'not written yet'}</dd></div>
          <div><dt>Last written</dt><dd>${s.lastSyncedAt ? esc(new Date(s.lastSyncedAt).toLocaleString('en-IN')) : '-'}</dd></div>
          <div><dt>Writes this session</dt><dd>${num(s.writes)}</dd></div>
        </dl>

        <div class="section-title">Sheets inside the workbook</div>
        <div class="table-scroll"><table>
          <thead><tr><th>Sheet</th><th>What it holds</th></tr></thead>
          <tbody>
            ${[
              ['Overview', 'Head count, money position and this day / week / month / year at a glance'],
              ['Sites', 'Every site with man-days, wages, other expenses and total spend'],
              ['Workers', 'Full worker register including Aadhaar details, daily wage, days worked and balance'],
              ['Attendance', 'The day book - one row per worker per day, with site, work done and wage earned'],
              ['Payments', 'Every payment made to a worker'],
              ['Site Expenses', 'Material, transport and other costs booked to a site'],
              ['Worker Ledger', 'Earned versus paid for each worker, and what is still payable'],
              ['Daily Analysis', 'One row per day'],
              ['Weekly Analysis', 'One row per week (Monday to Sunday)'],
              ['Monthly Analysis', 'One row per month'],
              ['Yearly Analysis', 'One row per year'],
              ['Site x Month Cost', 'Cross-tab of spend per site per month'],
            ].map(([name, what]) => `<tr><td><strong>${esc(name)}</strong></td><td class="cell-sub">${esc(what)}</td></tr>`).join('')}
          </tbody>
        </table></div>

        <div class="alert info" style="margin-top:18px">
          Keep the workbook closed while you work in the app. If Excel has the file open, Windows locks it:
          the app will tell you here and write the pending changes the moment the file is free.
        </div>
      </div>
    </div>`;

  el('x-download').addEventListener('click', downloadExcel);
  el('x-rebuild').addEventListener('click', async () => {
    const btn = el('x-rebuild');
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Writing…';
    try {
      const next = await api('/excel/rebuild', { method: 'POST' });
      toast(next.pending ? 'Could not write the file - see the message above.' : 'Workbook rewritten.',
        next.pending ? 'err' : 'ok');
      await navigate('excel');
    } catch (err) { toast(err.message, 'err'); }
  });
};

/* =============================== settings =============================== */

VIEWS.settings = async function settingsView() {
  el('view').innerHTML = `
    <div class="card">
      <div class="card-head"><div><h3>Your account</h3><div class="hint">Signed in as ${esc(state.user.username)}</div></div></div>
      <div class="card-body">
        <dl class="detail-grid" style="margin-bottom:20px">
          <div><dt>Name</dt><dd>${esc(state.user.name)}</dd></div>
          <div><dt>Username</dt><dd>${esc(state.user.username)}</dd></div>
          <div><dt>Role</dt><dd><span class="badge ${isAdmin() ? 'active' : 'neutral'}">${esc(state.user.role)}</span></dd></div>
        </dl>
        <form id="pw-form" style="max-width:420px">
          <div class="section-title">Change password</div>
          <div class="field">
            <label>Current password</label>
            <input class="input" type="password" name="currentPassword" required autocomplete="current-password">
          </div>
          <div class="field">
            <label>New password</label>
            <input class="input" type="password" name="newPassword" required minlength="6" autocomplete="new-password">
            <div class="help">At least 6 characters.</div>
          </div>
          <button class="btn primary" id="pw-save" type="submit">Update password</button>
        </form>
      </div>
    </div>

    <div class="card">
      <div class="card-head"><div><h3>How the numbers work</h3></div></div>
      <div class="card-body">
        <dl class="detail-grid">
          <div><dt>Wage for a day</dt><dd>daily wage &times; day value + extra/overtime</dd></div>
          <div><dt>Day value</dt><dd>Present = 1, Half day = 0.5, Absent = 0</dd></div>
          <div><dt>Balance payable</dt><dd>total wages earned &minus; total payments made</dd></div>
          <div><dt>Site spend</dt><dd>wages accrued at that site + expenses booked to it</dd></div>
          <div><dt>Week</dt><dd>Monday to Sunday</dd></div>
          <div><dt>Wage changes</dt><dd>The wage is stored with each day's entry, so raising a worker's wage never rewrites past days</dd></div>
        </dl>
        <div class="alert info" style="margin-top:16px">
          <strong>Roles.</strong> An administrator can do everything. A supervisor can mark attendance and fill in
          the daily work details, but cannot add workers or sites, record payments, or delete records.
        </div>
        <div class="alert warn">
          <strong>Aadhaar data.</strong> Aadhaar numbers and card photos stay on this computer, in the data folder next to
          the app. They are never sent anywhere. Keep that folder backed up and restricted to people who need it.
        </div>
      </div>
    </div>`;

  el('pw-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = el('pw-save');
    btn.disabled = true;
    try {
      const body = Object.fromEntries(new FormData(el('pw-form')).entries());
      await api('/auth/password', { method: 'POST', body });
      toast('Password updated.', 'ok');
      el('pw-form').reset();
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      btn.disabled = false;
    }
  });
};

/* ================================= start ================================ */

if (state.token) boot(); else renderLogin();
