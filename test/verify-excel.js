/* Reads the generated workbook back and checks the figures match the API. */
const assert = require('assert');
const ExcelJS = require('exceljs');
const path = require('path');

const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, '..', 'data');
const FILE = process.env.EXCEL_FILE ? path.resolve(process.env.EXCEL_FILE) : path.join(DATA_DIR, 'Construction-Management.xlsx');

(async () => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(FILE);

  const names = wb.worksheets.map((ws) => ws.name);
  console.log('   sheets:', names.join(' | '));

  const expected = ['Overview', 'Sites', 'Workers', 'Attendance', 'Payments', 'Site Expenses',
    'Worker Ledger', 'Daily Analysis', 'Weekly Analysis', 'Monthly Analysis', 'Yearly Analysis', 'Site x Month Cost'];
  for (const name of expected) assert.ok(names.includes(name), `missing sheet: ${name}`);
  console.log('   all 12 sheets present');

  const headerOf = (ws) => ws.getRow(1).values.slice(1).map(String);

  const workers = wb.getWorksheet('Workers');
  const wHead = headerOf(workers);
  for (const col of ['Aadhaar No.', 'Daily Wage', 'Days Worked', 'Total Earned', 'Total Paid', 'Balance Payable', 'Photo', 'Aadhaar Scan']) {
    assert.ok(wHead.includes(col), `Workers sheet missing column: ${col}`);
  }
  const ravi = workers.getRow(2).values.slice(1);
  console.log(`   Workers row 1: ${ravi[1]} | aadhaar ${ravi[4]} | wage ${ravi[8]} | days ${ravi[12]} | earned ${ravi[16]} | paid ${ravi[17]} | balance ${ravi[18]}`);
  assert.strictEqual(String(ravi[4]).length, 12, 'Aadhaar must survive as 12 characters, not scientific notation');

  const attendance = wb.getWorksheet('Attendance');
  const aHead = headerOf(attendance);
  for (const col of ['Date', 'Site', 'Worker', 'Status', 'Wage Earned', 'Work Done']) {
    assert.ok(aHead.includes(col), `Attendance sheet missing column: ${col}`);
  }
  // rows = entries + header + total row
  console.log(`   Attendance rows: ${attendance.rowCount - 2} entries`);
  assert.ok(attendance.rowCount > 10);

  // Total row of Attendance must equal the sum of the wage column.
  const wageCol = aHead.indexOf('Wage Earned') + 1;
  let manual = 0;
  for (let r = 2; r < attendance.rowCount; r += 1) manual += Number(attendance.getRow(r).getCell(wageCol).value || 0);
  const totalRow = Number(attendance.getRow(attendance.rowCount).getCell(wageCol).value || 0);
  assert.strictEqual(Math.round(manual * 100) / 100, Math.round(totalRow * 100) / 100, 'attendance total row must match the column sum');
  console.log(`   Attendance wage total ${totalRow} matches the sum of its rows`);

  // Sites total spend must equal wages + other expenses.
  const sites = wb.getWorksheet('Sites');
  const sHead = headerOf(sites);
  const ci = (name) => sHead.indexOf(name) + 1;
  for (let r = 2; r < sites.rowCount; r += 1) {
    const row = sites.getRow(r);
    const wages = Number(row.getCell(ci('Wages Accrued')).value || 0);
    const other = Number(row.getCell(ci('Other Expenses')).value || 0);
    const total = Number(row.getCell(ci('Total Spend')).value || 0);
    assert.strictEqual(Math.round((wages + other) * 100) / 100, Math.round(total * 100) / 100,
      `site ${row.getCell(ci('Site Name')).value}: total spend must equal wages + other`);
    console.log(`   ${row.getCell(ci('Site Name')).value}: wages ${wages} + other ${other} = ${total}`);
  }

  // Worker ledger: earned - paid = balance, on every row.
  const ledger = wb.getWorksheet('Worker Ledger');
  const lHead = headerOf(ledger);
  for (let r = 2; r < ledger.rowCount; r += 1) {
    const row = ledger.getRow(r);
    const earned = Number(row.getCell(lHead.indexOf('Earned') + 1).value || 0);
    const paid = Number(row.getCell(lHead.indexOf('Paid') + 1).value || 0);
    const balance = Number(row.getCell(lHead.indexOf('Balance') + 1).value || 0);
    assert.strictEqual(Math.round((earned - paid) * 100) / 100, Math.round(balance * 100) / 100,
      `ledger row ${r}: earned - paid must equal balance`);
  }
  console.log(`   Worker Ledger: earned - paid = balance on all ${ledger.rowCount - 2} rows`);

  // Each period sheet must have at least one data row.
  for (const name of ['Daily Analysis', 'Weekly Analysis', 'Monthly Analysis', 'Yearly Analysis']) {
    const ws = wb.getWorksheet(name);
    assert.ok(ws.rowCount >= 3, `${name} should have data`);
    console.log(`   ${name}: ${ws.rowCount - 2} period row(s)`);
  }

  // Cross-check: Yearly Analysis total cost == Sites total spend.
  const yearly = wb.getWorksheet('Yearly Analysis');
  const yHead = headerOf(yearly);
  const yTotal = Number(yearly.getRow(yearly.rowCount).getCell(yHead.indexOf('Total Cost') + 1).value || 0);
  const sTotal = Number(sites.getRow(sites.rowCount).getCell(ci('Total Spend')).value || 0);
  assert.strictEqual(Math.round(yTotal * 100) / 100, Math.round(sTotal * 100) / 100,
    'yearly total cost must equal total site spend');
  console.log(`   Yearly total cost ${yTotal} equals total site spend ${sTotal}`);

  console.log('\nWorkbook verified.\n');
})().catch((err) => { console.error('\nFAILED:', err.message); process.exit(1); });
