# Northern Accounts — demo

A sales-order and payment tracker for a hardware and cement business. It replaces a shared
Google Sheet: the manager enters sales orders, admins confirm payments, and everyone sees who
has paid, how many bags of each cement type went out, and how each customer compares with
last month and last year.

**This is a demo with made-up data.** It runs entirely in your browser: there is no server,
and anything you change is saved only in your own browser (use **Reset** at the bottom of
the screen to start over).

## Try it

Sign in with either demo account:

| Username  | Password   | Can do |
|-----------|------------|--------|
| `admin`   | `demo1234` | everything, including marking sales orders paid |
| `manager` | `demo1234` | enter and edit sales orders and payment details; can't mark paid or see sales totals |

## What's in it

- **Home**: this month's sales, cement bags per type, collections, a 12-month chart against
  the year before, a customer ranking, and a "needs attention" list.
- **Sales orders**: one table, no sideways scrolling, a column for each cement type with
  totals per type. Paid rows are blue.
- **Payments**: anyone can add the payment details (check number, cash receipt or transfer
  reference). Only an admin can mark an order paid, and only once those details are in.
- **Short payments**: if the check or receipt doesn't cover the SO, it can't simply be marked paid. An
  admin either keeps it unpaid with the balance to follow (the payment is recorded as a part payment),
  or marks it paid anyway with a reason such as withholding tax or a discount.
- **Manager view**: the manager sees what needs doing (SOs to enter, payment details missing, flags)
  and each customer's unpaid balance, but not sales totals, trends or rankings. Sign in as `manager`
  to compare.
- **Double-entry flags**: the same SO number twice, or the same customer and amount on the
  same day or delivery receipt. Several SOs on one delivery receipt is fine. An admin can
  approve a flag.
- **Customers**: profiles with this month, year to date, the same period last year, and
  cement bags.
- **Printouts**: monthly, weekly, custom range, customer statement and unpaid list. All
  print portrait on short bond, long bond or A4, shrunk to fit one page where possible.
- **Google Sheet sync** (in the real app): while the team still uses the sheet, a small
  script in the sheet copies each month tab into the app.

## Publish it on GitHub Pages

1. Create a new repository and upload everything in this folder (keep the folder layout).
2. In the repository, go to **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, branch `main`, folder
   `/ (root)`, and click **Save**.
4. After a minute the site is live at `https://<your-username>.github.io/<repository-name>/`.

To run it on your own computer instead, serve the folder with any static server, for example
`python3 -m http.server 8000`, and open http://localhost:8000. (Opening `index.html`
directly from disk won't work, because browsers block JavaScript modules on `file://`.)

## How it's built

- Plain HTML, CSS and JavaScript modules: no framework and no build step.
- `js/`: the app (pages, dialogs, charts, printouts), the same code as the real app.
- `server/api.js`: the real app's API, the same code that runs as a Netlify Function in
  production. In this demo it runs in the page instead, with `server/store.js` keeping the
  records in localStorage (the real app uses Netlify Blobs) and `server/auth.js` standing in
  for the real password hashing and signed sessions.
- `demo/boot.js`: answers the app's `/api/…` requests in the browser; `demo/seed.js`: the
  made-up customers and about 18 months of sales orders.
