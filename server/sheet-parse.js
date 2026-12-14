// Reads one month tab of the NORTHERN SUMMARY Google Sheet into sales orders.
// Same rules as tools/import_sheet.py (the first import), so a sync lines up with it.
//
// Input, one tab:  { tab: "JUNE 2026", values: [[cell, ...], ...], formulas: [[row, col, "=SUM(..)"]], fills: [[row, col, "#00ffff"]] }
//   cells: null when empty, numbers, strings, or {d: "yyyy-mm-dd"} for dates.
// Each tab has repeating page blocks: a header row (NO., DATE, CUSTOMER NAME, DR, DESCR., QTY.,
// <cement brand columns>, AMOUNT, TOTAL AMOUNT, CHECK DETAILS, STATUS, CANCELLATION) then rows,
// with a page-total row before the next header. A sales order starts on a row that names a
// customer and closes on the row that carries TOTAL AMOUNT.

const MONTHS = Object.fromEntries("JANUARY FEBRUARY MARCH APRIL MAY JUNE JULY AUGUST SEPTEMBER OCTOBER NOVEMBER DECEMBER".split(" ").map((m, i) => [m, i + 1]));

export const CUSTOMER_ALIASES = {
  // short name used in the sheet → full customer name, e.g. "ABC": "ABC HARDWARE"
};
const CEMENT_CODES = new Set(["T-1", "HS", "TER", "MAS", "MPC", "TBT1", "MMC", "MTC"]);
const NOTE_WORDS = new Set(["OK"]); // words in DESCR. that are delivery notes, not items
const UNIT_SUFFIX = { R: "roll", ROLL: "roll", ROLLS: "roll", B: "box", BOX: "box", BOXES: "box", G: "gal", GAL: "gal", GALLON: "gal", PCS: "pc", PC: "pc", BAGS: "bag", BAG: "bag" };
const PAID_BLUE = "#00ffff";

const isDateCell = (v) => v !== null && typeof v === "object" && typeof v.d === "string";
const str = (v) => (v === null || v === undefined ? "" : isDateCell(v) ? v.d : String(v));
const truthy = (v) => v !== null && v !== undefined && v !== "" && v !== 0 && v !== false;
export const clean = (s) => str(s).toUpperCase().split(/\s+/).filter(Boolean).join(" ");
export const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const title = (s) => s.toLowerCase().replace(/[a-z]+/g, (w) => w[0].toUpperCase() + w.slice(1));
const uniq = (a) => [...new Set(a)];

// Python's round(x, 2): works on the number's exact binary value, ties to even.
export function round2(x) {
  if (!Number.isFinite(x)) return x;
  const neg = x < 0;
  const [ip, fp] = Math.abs(x).toFixed(60).split(".");
  const head = fp.slice(0, 2), rest = fp.slice(2);
  let cents = BigInt(ip) * 100n + BigInt(head);
  const r0 = rest[0], tail = rest.slice(1);
  if (r0 > "5" || (r0 === "5" && /[1-9]/.test(tail))) cents += 1n;
  else if (r0 === "5" && cents % 2n === 1n) cents += 1n;
  const v = Number(cents) / 100;
  return neg ? -v : v;
}

function num(v) {
  if (typeof v === "number") return v;
  if (typeof v === "string") {
    const s = v.replace(/,/g, "").trim();
    if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) return Number(s);
  }
  return null;
}

function normItem(name) {
  let n = clean(name).replace(/#/g, "").replace(/ {2}/g, " ");
  let m = /^(?:RSB\s*)?(\d{2})\s*(?:MM)?$/.exec(n);
  if (m && [8, 9, 10, 12, 16, 20, 25, 28, 32].includes(Number(m[1]))) return `RSB ${m[1]}MM`;
  m = /^RSB\s*(\d{2})\s*(MM)?(.*)$/.exec(n);
  if (m) { const rest = m[3].trim(); return `RSB ${m[1]}MM` + (rest ? ` ${rest}` : ""); }
  m = /^CWN\s*([\d /.]+?)\s*(BOX)?$/.exec(n);
  if (m) {
    let size = m[1].replace(/ /g, " ").trim();
    size = { "11/2": "1 1/2", "1.5": "1 1/2", "21/2": "2 1/2", "2.5": "2 1/2" }[size.replace(/ /g, "")] || size;
    return `CWN ${size}`;
  }
  if (/^(?:GI )?TIE WIRE\s*16$/.test(n)) return "GI TIE WIRE 16";
  n = n.replace(/^UMB(RELLA)? N(AILS)?( BOX)?$/, "UMBRELLA NAILS");
  n = n.replace(/^PPGI (\d\d)X/, "PPGI .$1X");
  n = n.replace(/^SKIM ?COAT \(BAG\)$/, "SKIM COAT");
  return n;
}

function parseQty(v) {
  if (v === null || v === undefined) return [null, null];
  if (typeof v === "number") return [v, null];
  const s = clean(v);
  if (!s) return [null, null];
  const m = /^([\d.]+)\s*([A-Z]*)$/.exec(s);
  if (!m || !/^(\d+\.?\d*|\.\d+)$/.test(m[1])) return [null, null];
  return [Number(m[1]), m[2] ? UNIT_SUFFIX[m[2]] || null : null];
}

export function tabMonth(name) {
  const parts = String(name).split(/\s+/).filter(Boolean);
  if (parts.length !== 2 || !MONTHS[parts[0].toUpperCase()] || !/^\d{4}$/.test(parts[1])) return null;
  return [Number(parts[1]), MONTHS[parts[0].toUpperCase()]];
}

const pad = (n) => String(n).padStart(2, "0");
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

function spread(lines, amount) {
  const tq = lines.reduce((s, l) => s + l.qty, 0) || 1;
  let acc = 0;
  lines.forEach((l, k) => {
    if (k === lines.length - 1) l.amount = round2(amount - acc);
    else { l.amount = round2((amount * l.qty) / tq); acc += l.amount; }
  });
}

// itemUnits: Map(itemId -> unit) already known (from the app's item list), so a line
// without a unit gets the item's usual one, like the first full import did.
export function parseTab({ tab, values, formulas = [], fills = [] }, { itemUnits = new Map() } = {}) {
  const ym = tabMonth(tab);
  const out = { tab, orders: [], customers: [], items: [], report: [] };
  if (!ym || !Array.isArray(values)) return out;
  const [year, month] = ym;
  const report = out.report;
  const items = new Map(), customers = new Map();
  const formulaAt = new Map(formulas.map(([r, c, f]) => [r + "," + c, f]));
  const fillAt = new Map(fills.map(([r, c, f]) => [r + "," + c, String(f).toLowerCase()]));
  const rows = values.map((r) => (Array.isArray(r) ? r : []));

  const headerRows = [];
  rows.forEach((r, i) => { if (r[0] !== null && r[0] !== undefined && clean(r[0]) === "NO.") headerRows.push(i); });
  if (!headerRows.length) return out;
  const headerSet = new Set(headerRows);
  const nonempty = [];
  rows.forEach((r, i) => { if (r.some((v) => v !== null && v !== undefined && v !== "" && str(v).trim())) nonempty.push(i); });
  const lastIdx = nonempty.length ? nonempty[nonempty.length - 1] : -1;

  let hasStatusCol = false;
  let cols = {};
  let cementCols = [];
  let cur = null;
  let lastDate = null;
  let sheetTotal = 0;
  const sheetOrders = [];
  const close = () => { if (cur) sheetOrders.push(cur); cur = null; };

  for (let i = headerRows[0]; i < rows.length; i++) {
    const r = rows[i];
    if (headerSet.has(i)) {
      if (r.filter((v) => v !== null && v !== undefined).length < 8 && Object.keys(cols).length) continue; // partial header row
      cols = {}; cementCols = [];
      r.forEach((v, j) => {
        if (v === null || v === undefined) return;
        const h = clean(v);
        cols[h] = j;
        if (CEMENT_CODES.has(h)) cementCols.push([h, j]);
      });
      if ("STATUS" in cols || "PAYMENT STATUS" in cols) hasStatusCol = true;
      continue;
    }
    const g = (k) => {
      const j = cols[k];
      if (j === undefined || j >= r.length) return null;
      const v = r[j];
      if (v === undefined || v === null) return null;
      if (typeof v === "string" && !v.trim()) return null;
      return v;
    };
    const date = g("DATE"), cust = g("CUSTOMER NAME"), dr = g("DR"), desc = g("DESCR."), qty = g("QTY.");
    const amt = num(g("AMOUNT")), total = g("TOTAL AMOUNT");
    const check = g("CHECK DETAILS");
    const status = g("STATUS") || g("PAYMENT STATUS");
    const cancel = g("CANCELLATION");
    const cement = [];
    for (const [code, j] of cementCols) {
      const v = j < r.length ? num(r[j]) : null;
      if (v) cement.push([code, v]);
    }
    const emptyLeft = ![date, cust, dr, desc, qty].some(truthy);
    const jn = cols["TOTAL AMOUNT"];
    const nf = jn !== undefined ? formulaAt.get(i + "," + jn) : undefined;
    if (emptyLeft && typeof nf === "string" && /^=\s*SUM\(/i.test(nf)) {
      if (i === lastIdx) sheetTotal = num(total) || 0;
      continue;
    }
    const nxt = nonempty.find((k) => k > i);
    if (emptyLeft && (headerSet.has(nxt) || i === lastIdx || nxt === undefined) && (cement.length || amt || num(total))) {
      if (i === lastIdx || nxt === undefined) sheetTotal = num(total) || 0;
      continue;
    }
    if (emptyLeft && !cement.length && amt === null && num(total) === null) {
      // status-only / check-only filler row: belongs to the current order
      if (cur) {
        if (check) cur.checks.push(clean(check));
        if (status) cur.status.push(clean(status));
        if (cancel) cur.cancel.push(str(cancel).trim());
      }
      continue;
    }
    if (isDateCell(date)) lastDate = date.d;

    if (truthy(cust) || (truthy(dr) && cur && cur.closed) || !cur) {
      let cname = truthy(cust) ? clean(cust) : cur ? cur.customer : null;
      if (truthy(cust)) cname = CUSTOMER_ALIASES[cname] || cname;
      if (!cname) { report.push(`${tab} row ${i + 1}: line with no customer, skipped`); continue; }
      close();
      let d = lastDate || `${year}-${pad(month)}-01`;
      const [dy, dm, dd] = d.split("-").map(Number);
      if (dy !== year || dm !== month) {
        report.push(`${tab} row ${i + 1}: date ${d} outside sheet month, kept day only`);
        d = `${year}-${pad(month)}-${pad(dd <= daysIn(year, month) ? dd : 1)}`;
      }
      cur = { blue: false, row: i + 1, date: d, customer: cname, dr: [], lines: [], notes: [], checks: [], status: [], cancel: [], closed: false, total: null, reopened: false };
    } else if (cur.closed) {
      const txt = [check, total, cancel].filter(truthy).map(str).join(" ").toLowerCase();
      if (txt.includes("no stock") || txt.includes("cancel") || txt.includes("return")) {
        report.push(`${tab} row ${i + 1}: line after total marked '${txt}', skipped`);
        continue;
      }
      cur.closed = false;
      cur.reopened = true;
    }

    const jc = cols["CUSTOMER NAME"];
    if (jc !== undefined && fillAt.get(i + "," + jc) === PAID_BLUE) cur.blue = true;
    if (dr !== null) {
      const drs = typeof dr === "number" && Number.isInteger(dr) ? String(dr) : clean(dr);
      if (!cur.dr.includes(drs) && !drs.startsWith("X")) cur.dr.push(drs);
    }

    const rowLines = cement.map(([code, q]) => ({ item: code, cat: "cement", qty: q, unit: "bag", amount: null }));
    if (desc !== null) {
      const [q, unit] = parseQty(qty);
      let dname = clean(desc);
      if (NOTE_WORDS.has(dname) || (q === null && amt === null && cement.length)) cur.notes.push(title(dname));
      else if (q === null && amt === null) cur.notes.push(dname);
      else {
        if (dname === "DC") dname = "DELIVERY CHARGE";
        rowLines.push({ item: normItem(dname), cat: "other", qty: q !== null ? q : 1, unit: unit || (q !== null ? "" : "lot"), amount: null });
      }
    } else if (qty !== null && !cement.length) {
      const [q, unit] = parseQty(qty);
      if (q) rowLines.push({ item: "UNSPECIFIED ITEM", cat: "other", qty: q, unit: unit || "", amount: null });
    }
    if (amt !== null) {
      if (!rowLines.length) rowLines.push({ item: "UNSPECIFIED ITEM", cat: "other", qty: 1, unit: "lot", amount: null });
      spread(rowLines, amt);
    }
    cur.lines.push(...rowLines);
    if (check) cur.checks.push(clean(check));
    if (status) cur.status.push(clean(status));
    if (cancel) cur.cancel.push(str(cancel).trim());
    const tn = num(total);
    if (tn !== null) {
      cur.total = cur.total !== null && cur.reopened ? cur.total + tn : tn;
      cur.closed = true;
    } else if (typeof total === "string" && total.trim()) cur.notes.push(total.trim());
  }
  close();

  // finalize
  const seen = new Set();
  let sum = 0;
  for (const o of sheetOrders) {
    const sig = [CUSTOMER_ALIASES[o.customer] || o.customer, o.dr.join("/"), o.date, o.total].join("|");
    if (o.dr.length && o.total !== null && seen.has(sig)) { report.push(`  duplicate of an earlier entry, skipped: ${tab} row ${o.row} ${o.customer} DR ${o.dr.join("/")}`); continue; }
    seen.add(sig);
    let known = o.lines.filter((l) => l.amount !== null).reduce((s, l) => s + l.amount, 0);
    const missing = o.lines.filter((l) => l.amount === null);
    const total = o.total === null ? known : o.total;
    if (missing.length) { spread(missing, total - known); known = total; }
    const diff = round2(total - known);
    if (Math.abs(diff) >= 0.01) o.lines.push({ item: "ADJUSTMENT (FROM SHEET)", cat: "adj", qty: 1, unit: "", amount: diff });
    const checkTxt = uniq(o.checks).join(" / ");
    const cancTxt = uniq(o.cancel).join(" / ");
    const stat = o.status.filter(Boolean);
    if (!o.lines.length && !o.total) { report.push(`  empty entry skipped: ${tab} row ${o.row} ${o.customer}`); continue; }
    const low = (checkTxt + " " + cancTxt).toLowerCase();
    const realCheck = checkTxt.replace(/cancel\w*/gi, "").replace(/^[ /-]+|[ /-]+$/g, "");
    let status;
    if (hasStatusCol) status = stat.some((s) => s.startsWith("PAID")) ? "paid" : low.includes("cancel") ? "cancelled" : "unpaid";
    else status = o.blue || realCheck ? "paid" : low.includes("cancel") ? "cancelled" : "unpaid"; // June 2025: no STATUS column, paid rows were painted blue
    for (const l of o.lines) {
      l.price = l.qty ? round2(l.amount / l.qty) : l.amount;
      if (l.cat === "cement" || l.cat === "other") {
        const key = slug(l.item);
        let it = items.get(key);
        if (!it) { it = { id: key, name: l.item, category: l.cat, unit: itemUnits.get(key) || l.unit || (l.cat === "cement" ? "bag" : "") }; items.set(key, it); }
        if (l.unit && !it.unit) it.unit = l.unit;
        l.itemId = it.id;
        if (!l.unit) l.unit = it.unit;
      }
    }
    const cid = slug(o.customer);
    if (!customers.has(cid)) customers.set(cid, { id: cid, name: o.customer });
    if (o.total === null) report.push(`  no TOTAL cell: ${tab} row ${o.row} ${o.customer} ${total.toFixed(2)}`);
    const rec = {
      id: `s${year}${pad(month)}-${o.row}`, date: o.date, customerId: cid, customerName: o.customer,
      dr: o.dr.join("/"),
      lines: o.lines.map((l) => { const x = {}; for (const k of ["itemId", "item", "cat", "qty", "unit", "price", "amount"]) if (k in l) x[k] = l[k]; return x; }),
      total: round2(total), notes: uniq(o.notes).join("; "), delivery: cancTxt, status,
      payment: status === "paid" ? { details: checkTxt, markedBy: "sheet import" } : checkTxt ? { details: checkTxt } : null,
      source: "sheet", sheetRef: `${tab} row ${o.row}`,
    };
    out.orders.push(rec);
    if (status !== "cancelled") sum += rec.total;
  }
  out.customers = [...customers.values()];
  out.items = [...items.values()];
  report.push(`${tab}: ${out.orders.length} orders, total(excl. cancelled) ${sum.toFixed(2)}, sheet final total ${sheetTotal.toFixed(2)}`);
  return out;
}
