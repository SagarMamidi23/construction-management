/**
 * Optional demo data: three months of sites, workers, attendance, payments and
 * expenses, so the dashboard and the analysis screens have something to show.
 *
 *   npm run seed          fills an empty database
 *   npm run seed -- force overwrites whatever is there
 *
 * Stop the server before running this.
 */
const dbm = require('./db');
const dates = require('./dates');
const analytics = require('./analytics');
const excel = require('./excel');

const db = dbm.load();
const force = process.argv.includes('force');

if ((db.sites.length || db.workers.length) && !force) {
  console.log('There is already data in this database. Run "npm run seed -- force" to replace it.');
  process.exit(0);
}

db.sites = []; db.workers = []; db.attendance = []; db.payments = []; db.expenses = [];
db.counters = { users: db.counters.users || 2 };

const now = new Date();
const iso = (offset) => {
  const d = new Date(now);
  d.setDate(d.getDate() + offset);
  return dates.toISO(d);
};

const SITES = [
  { name: 'Anna Nagar Residency - Block A', location: 'Anna Nagar, Chennai', budget: 4200000, start: -95 },
  { name: 'OMR Office Block', location: 'Perungudi, Chennai', budget: 2800000, start: -60 },
  { name: 'Velachery Row Houses', location: 'Velachery, Chennai', budget: 1600000, start: -22 },
];

for (const s of SITES) {
  db.sites.push({
    id: dbm.nextId('sites'),
    name: s.name,
    location: s.location,
    startDate: iso(s.start),
    budget: s.budget,
    status: 'active',
    notes: '',
    createdAt: new Date().toISOString(),
    createdBy: 'admin',
  });
}

const WORKERS = [
  ['Ravi Kumar', 'Mason', 950, 0], ['Suresh Moorthy', 'Mason', 900, 0],
  ['Anand Pillai', 'Bar bender', 1100, 0], ['Karthikeyan R', 'Carpenter', 1000, 1],
  ['Murugan S', 'Helper', 650, 0], ['Lakshmi Devi', 'Helper', 650, 1],
  ['Prakash N', 'Electrician', 1200, 1], ['Vijay Anand', 'Plumber', 1150, 2],
  ['Selvam K', 'Helper', 700, 2], ['Gopal Raj', 'Operator', 1300, 2],
  ['Meena Kumari', 'Painter', 800, 1], ['Arjun Das', 'Welder', 1050, 0],
];

WORKERS.forEach(([name, role, wage, siteIndex], i) => {
  db.workers.push({
    id: dbm.nextId('workers'),
    name,
    phone: `98${String(40000000 + i * 137911).slice(0, 8)}`,
    role,
    aadhaarNumber: String(200030004000 + i * 11111),
    aadhaarName: name,
    dob: `19${85 + (i % 12)}-0${1 + (i % 9)}-1${i % 9}`,
    address: 'Chennai, Tamil Nadu',
    dailyWage: wage,
    siteId: db.sites[siteIndex].id,
    joinDate: iso(-90 + i * 3),
    status: 'active',
    photo: null,
    aadhaarPhoto: null,
    notes: '',
    createdAt: new Date().toISOString(),
    createdBy: 'admin',
  });
});

const WORK = [
  'Footing excavation', 'PCC and footing concrete', 'Column reinforcement',
  'Column shuttering and pour', 'Slab shuttering', 'Slab steel binding',
  'Slab concrete pour', 'Brickwork - ground floor', 'Internal plastering',
  'External plastering', 'Electrical conduiting', 'Plumbing rough-in',
  'Flooring and tiling', 'Putty and primer', 'Painting - first coat',
];

// 90 days of attendance; Sundays off, a few random absences and some overtime.
let seedRandom = 7;
const rand = () => {
  seedRandom = (seedRandom * 9301 + 49297) % 233280;
  return seedRandom / 233280;
};

for (let offset = -90; offset <= -1; offset += 1) {
  const date = iso(offset);
  if (dates.parseISO(date).getDay() === 0) continue; // Sunday

  for (const worker of db.workers) {
    const site = db.sites.find((s) => s.id === worker.siteId);
    if (date < site.startDate || date < worker.joinDate) continue;

    const roll = rand();
    const status = roll > 0.93 ? 'absent' : (roll > 0.88 ? 'half' : 'present');
    const overtimeAmount = status === 'present' && rand() > 0.9 ? 150 : 0;

    db.attendance.push({
      id: dbm.nextId('attendance'),
      date,
      siteId: site.id,
      workerId: worker.id,
      status,
      dailyWageSnapshot: worker.dailyWage,
      overtimeAmount,
      wageAmount: analytics.computeWage(worker.dailyWage, status, overtimeAmount),
      workDescription: WORK[Math.abs(offset) % WORK.length],
      markedBy: 'supervisor',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  }
}

// Weekly settlements: pay roughly 85% of what each worker had earned by then.
for (let offset = -84; offset <= -3; offset += 7) {
  const payDate = iso(offset);
  for (const worker of db.workers) {
    const earned = db.attendance
      .filter((a) => a.workerId === worker.id && a.date <= payDate)
      .reduce((sum, a) => sum + a.wageAmount, 0);
    const paid = db.payments
      .filter((p) => p.workerId === worker.id)
      .reduce((sum, p) => sum + p.amount, 0);
    const due = Math.round((earned - paid) * 0.85);
    if (due < 500) continue;
    db.payments.push({
      id: dbm.nextId('payments'),
      workerId: worker.id,
      siteId: worker.siteId,
      amount: due,
      date: payDate,
      mode: rand() > 0.6 ? 'upi' : 'cash',
      note: 'Weekly settlement',
      recordedBy: 'admin',
      createdAt: new Date().toISOString(),
    });
  }
}

const EXPENSES = [
  ['material', 'OPC cement - 200 bags', 78000, 'Sri Traders'],
  ['material', 'TMT steel - 4.2 tonnes', 294000, 'Metro Steels'],
  ['material', 'M-sand - 3 units', 21000, 'Kumar Sand Supply'],
  ['transport', 'Steel and cement delivery', 12500, 'VRL Logistics'],
  ['equipment', 'Concrete mixer rental - 10 days', 18000, 'Shakti Rentals'],
  ['material', 'Vitrified tiles - 1200 sq ft', 96000, 'Tile Mart'],
  ['fuel', 'Diesel for generator and mixer', 9400, 'Local pump'],
  ['subcontractor', 'Waterproofing - terrace', 54000, 'AquaSeal Works'],
  ['permit', 'Local body approval charges', 15000, 'Corporation'],
  ['material', 'Paint and primer', 42000, 'Asian Paints dealer'],
  ['equipment', 'Scaffolding hire', 26000, 'Shakti Rentals'],
  ['transport', 'Debris removal', 7200, 'Local tipper'],
];

EXPENSES.forEach((e, i) => {
  const [category, description, amount, vendor] = e;
  db.expenses.push({
    id: dbm.nextId('expenses'),
    siteId: db.sites[i % db.sites.length].id,
    date: iso(-85 + i * 7),
    category,
    description,
    vendor,
    amount,
    recordedBy: 'admin',
    createdAt: new Date().toISOString(),
  });
});

dbm.save();

excel.writeNow().then(() => {
  const workers = analytics.workersWithLedger(db);
  const siteRows = analytics.siteSummary(db);
  console.log('\nDemo data created.\n');
  console.log(`  Sites            ${db.sites.length}`);
  console.log(`  Workers          ${db.workers.length}`);
  console.log(`  Attendance rows  ${db.attendance.length}`);
  console.log(`  Payments         ${db.payments.length}`);
  console.log(`  Site expenses    ${db.expenses.length}`);
  console.log(`  Wages accrued    ${workers.reduce((s, w) => s + w.earned, 0).toFixed(2)}`);
  console.log(`  Paid to workers  ${workers.reduce((s, w) => s + w.paid, 0).toFixed(2)}`);
  console.log(`  Still payable    ${workers.reduce((s, w) => s + Math.max(0, w.balance), 0).toFixed(2)}`);
  console.log(`  Total site spend ${siteRows.reduce((s, x) => s + x.totalSpend, 0).toFixed(2)}`);
  console.log(`\n  Excel sheet      ${excel.EXCEL_FILE}\n`);
  console.log('Start the app with:  npm start\n');
}).catch((err) => {
  console.error('Could not write the Excel sheet:', err.message);
  process.exit(1);
});
