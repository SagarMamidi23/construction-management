# Construction Management System

A complete site-and-labour management system that runs on your own computer. It keeps
workers, attendance, wages, payments and site costs in one place, and maintains a real
Excel workbook on disk that is rewritten every time you do anything in the web app.

Nothing leaves your machine. There is no cloud account, no external database and no
internet connection needed once it is installed.

---

## Getting started

You need [Node.js](https://nodejs.org) version 18 or newer (`node -v` to check).

```bash
cd construction-management
npm install
npm start
```

Then open **http://localhost:3000** in your browser.

Sign in with:

| Username | Password | Can do |
|---|---|---|
| `admin` | `admin123` | Everything |
| `supervisor` | `supervisor123` | Mark attendance and fill in daily work details only |

**Change both passwords from Settings the first time you sign in.**

Want to see it with data in it before entering your own?

```bash
npm run seed      # three months of demo sites, workers, attendance and payments
npm run seed -- force   # replace whatever is already there
```

To check everything still works after any change:

```bash
npm test
```

---

## What it does

### Sites
Add every project you are running, with location, start date and an optional budget.
Everything else in the system hangs off a site, so every rupee lands on a project.
The Sites screen shows, per site: workers engaged, man-days, wages accrued, other
expenses, total spend, and how much of the budget is used.

### Workers
Each worker profile holds name, phone, role, **Aadhaar number, name as on Aadhaar, date
of birth, address, a worker photo and a photo of the Aadhaar card**, plus the
**daily wage** and a default site. Aadhaar numbers are shown masked (`XXXX XXXX 1234`) in
lists and revealed only when you click *Show* on the worker's profile.

A worker cannot be deleted once they have attendance or payments; mark them inactive instead,
so your history stays intact.

### Attendance entry (daily work)
Pick a date and a site, and you get a sheet of that site's workers. For each one, tap
**P** (present), **½** (half day) or **A** (absent), add any extra or overtime amount, and
type what they did. There is also a single "work done at the site today" box that applies
to everyone unless you override it on a row. *All present* marks the whole crew in one tap.

Both the admin and the supervisor can fill this in every day.

One worker can only have one entry per day, so nobody is ever paid twice for the same day.
Re-marking a day updates the existing entry; clearing a row deletes it.

### Wages and what is payable

```
wage for a day = daily wage × day value + extra/overtime
day value      = 1 (present) | 0.5 (half day) | 0 (absent)

total earned   = sum of every day's wage
total paid     = sum of payments recorded
balance        = total earned − total paid
```

The daily wage is **stored with each day's entry**, so raising someone's wage later never
rewrites what they earned in the past.

### Payments
When you hand money to a worker, record it: choose the worker, the amount, the date and the
mode (cash, UPI, bank, cheque). The balance drops immediately, everywhere in the app and in
the Excel sheet. *Pay full balance* and *Pay half* fill the amount for you.

If you pay more than the balance, the app stops and asks you to confirm — the extra is then
recorded as an advance, and the worker's balance goes negative until they work it off.

Deleting a payment adds the amount back to the balance.

### Days worked, with site and date
Open any worker to see every day they worked: the **date**, the **site name**, present /
half / absent, the wage earned that day and the work they did. Above it is a summary of
days and earnings **per site**, and the whole payment history.

### Site costing

```
site spend = wages accrued at that site + expenses booked to that site
```

Record material, equipment, transport, subcontractor, fuel and permit costs under
**Site Expenses**, and they roll into the site's total.

### Analysis
The Analysis screen gives **daily, weekly, monthly and yearly** figures: sites active,
workers engaged, present / half / absent counts, man-days, wages, overtime, other expenses,
total cost and cash paid out. Filter by site and by date range, and print any view.
Weeks run Monday to Sunday.

---

## The Excel sheet

The workbook lives at:

```
data/Construction-Management.xlsx
```

It is **rewritten from scratch after every action** — adding a worker, marking attendance,
recording a payment, deleting anything. Open it any time and it matches the app exactly.

| Sheet | What it holds |
|---|---|
| Overview | Head count, money position, and this day / week / month / year |
| Sites | Every site with man-days, wages, other expenses and total spend |
| Workers | Full register including Aadhaar details, wage, days worked and balance |
| Attendance | The day book — one row per worker per day, with site, work done and wage |
| Payments | Every payment made to a worker |
| Site Expenses | Material, transport and other costs booked to a site |
| Worker Ledger | Earned vs paid per worker, and what is still payable |
| Daily Analysis | One row per day |
| Weekly Analysis | One row per week (Monday to Sunday) |
| Monthly Analysis | One row per month |
| Yearly Analysis | One row per year |
| Site × Month Cost | Cross-tab of spend per site per month |

**Keep the workbook closed while you work in the app.** If Excel has the file open, Windows
locks it and the app cannot write. You will see a warning on the Excel Sheet screen, and the
pending changes are written the moment you close the file. Nothing is lost either way — the
workbook is generated from the data, not the other way round.

The *Download sheet* button at the top right saves a copy wherever you like.

---

## Where your data lives

Everything sits in the `data` folder next to the app:

```
data/
  database.json                  all records (the source of truth)
  Construction-Management.xlsx   the live workbook
  uploads/                       worker and Aadhaar photographs
```

**Back up that whole folder.** Copying it is a complete backup; restoring it is a complete
restore.

To keep the data somewhere else — an external drive or a synced folder — set `DATA_DIR`:

```bash
DATA_DIR=/path/to/your/folder npm start          # macOS / Linux
set DATA_DIR=D:\construction-data && npm start   # Windows
```

### A note on Aadhaar data

Aadhaar numbers and card photographs are personal data. In this system they stay on your
computer: they are never uploaded anywhere, photos are served only to a signed-in user, and
numbers are masked everywhere except the worker's own profile. Keep the `data` folder on an
encrypted disk, restrict who can use the computer, and only collect what you actually need.

---

## Running it on your network

By default the app listens on `127.0.0.1`, so only this computer can reach it. To let a
supervisor open it from a phone or laptop on the same Wi-Fi:

```bash
HOST=0.0.0.0 PORT=3000 npm start
```

Then they browse to `http://<this-computer's-IP>:3000`. Do this only on a network you trust —
there is no HTTPS, and anyone on that network who knows a password can sign in. Change the
default passwords first.

---

## Project layout

```
src/server.js     HTTP API and web server
src/db.js         JSON store with atomic writes
src/analytics.js  wages, balances, site costing, period roll-ups
src/excel.js      workbook builder and sync queue
src/dates.js      date handling (weeks, months, years)
src/seed.js       optional demo data
public/           the web app (plain HTML, CSS and JavaScript — no build step)
test/             API, upload, workbook and browser-less UI checks
data/             your records (created on first run)
```

## Troubleshooting

**"Port 3000 is already in use"** — run on another port: `PORT=4000 npm start`.

**The Excel chip at the top right is red** — the workbook is open in Excel. Close it; the
next action writes the pending changes. You can also press *Rebuild now* on the Excel Sheet
screen.

**Forgot the admin password** — stop the app, delete the `users` array from
`data/database.json`, and start it again. The default `admin` / `admin123` and
`supervisor` / `supervisor123` accounts are recreated. Your sites, workers and attendance
are untouched.

**A worker or site will not delete** — that is deliberate: anything with history attached
can only be made inactive or marked completed, so your past records and totals stay correct.
