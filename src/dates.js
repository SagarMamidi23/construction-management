/**
 * Date helpers. Every date in the system is stored as a plain local-date
 * string "YYYY-MM-DD" so there are no timezone surprises in attendance.
 */

function pad(n) { return String(n).padStart(2, '0'); }

function toISO(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function parseISO(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  return new Date(y, m - 1, d);
}

function todayISO() { return toISO(new Date()); }

function isValidISO(iso) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(iso)) && !Number.isNaN(parseISO(iso).getTime());
}

function addDays(iso, n) {
  const d = parseISO(iso);
  d.setDate(d.getDate() + n);
  return toISO(d);
}

/** Monday as the first day of the week. */
function startOfWeek(iso) {
  const d = parseISO(iso);
  const shift = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - shift);
  return toISO(d);
}

function endOfWeek(iso) { return addDays(startOfWeek(iso), 6); }

function startOfMonth(iso) { return `${iso.slice(0, 7)}-01`; }

function endOfMonth(iso) {
  const d = parseISO(iso);
  return toISO(new Date(d.getFullYear(), d.getMonth() + 1, 0));
}

function startOfYear(iso) { return `${iso.slice(0, 4)}-01-01`; }
function endOfYear(iso) { return `${iso.slice(0, 4)}-12-31`; }

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];

function prettyDate(iso) {
  const d = parseISO(iso);
  return `${pad(d.getDate())} ${MONTHS[d.getMonth()].slice(0, 3)} ${d.getFullYear()}`;
}

/** Bucket key + human label for a date, per period. */
function bucket(iso, period) {
  switch (period) {
    case 'daily':
      return { key: iso, label: prettyDate(iso), from: iso, to: iso };
    case 'weekly': {
      const from = startOfWeek(iso);
      const to = endOfWeek(iso);
      return { key: from, label: `${prettyDate(from)} - ${prettyDate(to)}`, from, to };
    }
    case 'monthly': {
      const from = startOfMonth(iso);
      const to = endOfMonth(iso);
      return { key: iso.slice(0, 7), label: `${MONTHS[parseISO(iso).getMonth()]} ${iso.slice(0, 4)}`, from, to };
    }
    case 'yearly': {
      const from = startOfYear(iso);
      const to = endOfYear(iso);
      return { key: iso.slice(0, 4), label: iso.slice(0, 4), from, to };
    }
    default:
      throw new Error(`Unknown period: ${period}`);
  }
}

/** Inclusive range covering the period that contains `iso`. */
function periodRange(iso, period) {
  const b = bucket(iso, period);
  return { from: b.from, to: b.to, label: b.label, key: b.key };
}

module.exports = {
  toISO, parseISO, todayISO, isValidISO, addDays,
  startOfWeek, endOfWeek, startOfMonth, endOfMonth, startOfYear, endOfYear,
  prettyDate, bucket, periodRange, MONTHS,
};
