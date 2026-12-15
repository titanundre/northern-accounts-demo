// Printable reports: monthly, weekly, custom range, customer statement, unpaid list, single SO.
import {
  esc, $, $$, state, php, php0, fmtNum, fmtDate, fmtDateShort, today, thisMonth, addMonths, monthLabel, monthStart, monthEnd, weekStart, addDays,
  daysBetween, rangeLabel, custName, itemName, isCementLine, bagsOf, brandsUsed, summarize, ordersIn, live, hasProof, proofText, icon, brandName, dueOf, partialSum,
} from "./core.js";
import { attachCombo, customerSource } from "./ui.js";

const qs = (o) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v) p.set(k, v); const s = p.toString(); return s ? "?" + s : ""; };

const soDr = (o) => `${o.so ? "SO " + o.so : ""}${o.so && o.dr ? " · " : ""}${o.dr ? (o.so ? "DR " : "") + o.dr : ""}`;

// ---- paper and fit-to-one-page
// Everything prints portrait. The report is scaled down just enough to fit one sheet,
// but never below MIN_ZOOM so it stays readable; past that it flows onto more pages.
export const PAPERS = {
  short: { label: "Short bond (8.5 × 11 in)", w: 8.5, h: 11 },
  long: { label: "Long bond (8.5 × 13 in)", w: 8.5, h: 13 },
  a4: { label: "A4", w: 8.27, h: 11.69 },
};
const MARGIN_IN = 0.3;
const MIN_ZOOM = 0.78; // ~5pt print; smaller is hard to read on paper
export const paperKey = () => { const k = localStorage.getItem("northern.paper"); return PAPERS[k] ? k : "short"; };
function pageBox(key) {
  const p = PAPERS[key];
  return { W: Math.floor((p.w - 2 * MARGIN_IN) * 96), H: Math.floor((p.h - 2 * MARGIN_IN) * 96 * 0.97), p };
}
export function fitToPage(html, key = paperKey()) {
  const { W, H } = pageBox(key);
  const probe = document.createElement("div");
  probe.style.cssText = "position:absolute;left:-20000px;top:0;visibility:hidden;";
  probe.innerHTML = `<div class="doc"></div>`;
  const d = probe.firstChild;
  d.innerHTML = html;
  document.body.appendChild(probe);
  const heightAt = (z) => { d.style.width = W / z + "px"; return d.scrollHeight * z; };
  let z = 1;
  if (heightAt(1) > H) {
    if (heightAt(MIN_ZOOM) > H) z = MIN_ZOOM;
    else {
      let lo = MIN_ZOOM, hi = 1;
      for (let i = 0; i < 8; i++) { const mid = (lo + hi) / 2; if (heightAt(mid) <= H) lo = mid; else hi = mid; }
      z = lo;
    }
  }
  const pages = Math.max(1, Math.ceil((heightAt(z) - 2) / H));
  probe.remove();
  return { z: Math.round(z * 1000) / 1000, W, H, pages };
}
function pageStyle(key) {
  const p = PAPERS[key];
  let el = document.getElementById("page-size");
  if (!el) { el = document.createElement("style"); el.id = "page-size"; document.head.appendChild(el); }
  el.textContent = `@media print { @page { size: ${p.w}in ${p.h}in; margin: ${MARGIN_IN}in; } }`;
}

export function doPrint(inner) {
  const key = paperKey();
  const fit = fitToPage(inner, key);
  pageStyle(key);
  const root = document.getElementById("print-root");
  root.innerHTML = `<div class="doc" style="width:${fit.W / fit.z}px;zoom:${fit.z}">${inner}</div>`;
  const clear = () => { root.innerHTML = ""; window.removeEventListener("afterprint", clear); };
  window.addEventListener("afterprint", clear);
  setTimeout(() => window.print(), 50);
}

function header(title, sub) {
  const s = state.settings || {};
  return `<div class="doc-h"><div><h1>${esc((s.company || "Titan").toUpperCase())} · ${esc((s.title || "Northern Accounts").toUpperCase())}</h1><h2>${esc(title)}</h2>${sub ? `<div>${esc(sub)}</div>` : ""}</div>
    <div class="r">Printed ${esc(fmtDate(today()))} by ${esc(state.me.name)}<br>Blue rows = paid · Gray = cancelled</div></div>`;
}
function boxes(s, extra = "") {
  return `<div class="boxes">
    <div><span>Sales orders</span><b>${s.count}</b></div>
    <div><span>Total sales</span><b>${esc(php(s.sales))}</b></div>
    <div><span>Paid</span><b>${esc(php(s.paid))}</b></div>
    <div><span>Unpaid</span><b>${esc(php(s.unpaid))}</b></div>${extra}</div>${brandRow(s)}`;
}

// Sheet-style table, one row per SO: items listed inside the row, cement bags in brand columns.
function sheetTable(list, { showCustomer = true } = {}) {
  const cols = brandsUsed(list).filter((b) => list.some((o) => bagsOf(o)[b]));
  const sameYear = list.every((o) => o.date.slice(0, 4) === (list[0] || { date: "" }).date.slice(0, 4));
  let n = 0;
  const body = list.map((o) => {
    const bags = bagsOf(o);
    const others = o.lines.filter((l) => !isCementLine(l));
    const cementAmt = o.lines.filter(isCementLine).reduce((s, l) => s + l.amount, 0);
    const items = [
      ...(cementAmt && others.length ? [`Cement <span class="amt">${esc(fmtNum(cementAmt))}</span>`] : []),
      ...others.map((l) => l.cat === "adj" ? `${esc(itemName(l))} <span class="amt">${esc(fmtNum(l.amount))}</span>` : `${esc(itemName(l))} ×${esc(fmtNum(l.qty))} <span class="amt">${esc(fmtNum(l.amount))}</span>`),
    ].map((x) => `<span class="it">${x}</span>`).join(" ");
    const pay = o.status === "paid"
      ? `PAID${hasProof(o) ? " · " + esc(proofText(o)) : o.proofApproved ? " · approved, no proof" : " · no proof"}`
      : o.status === "cancelled" ? "CANCELLED" : `UNPAID · ${Math.max(0, daysBetween(o.date, today()))}d`;
    const no = live(o) ? ++n : "";
    const d = fmtDate(o.date, sameYear ? { month: "numeric", day: "numeric" } : { month: "numeric", day: "numeric", year: "2-digit" });
    return `<tr class="${o.status}"><td class="num">${no}</td><td class="nw">${esc(d)}</td>${showCustomer ? `<td class="cust"><b>${esc(custName(o))}</b>${o.notes ? `<div class="note">${esc(o.notes)}</div>` : ""}</td>` : ""}<td class="nw">${o.so ? `SO ${esc(o.so)}<br>` : ""}${esc(o.dr || "")}</td><td class="items">${items}</td>${cols.map((b) => `<td class="num">${bags[b] ? esc(fmtNum(bags[b])) : ""}</td>`).join("")}<td class="num"><b>${esc(fmtNum(o.total))}</b></td><td class="pay">${pay}</td></tr>`;
  }).join("");
  const s = summarize(list);
  return `<table class="sheet"><thead><tr><th>#</th><th>Date</th>${showCustomer ? "<th>Customer</th>" : ""}<th>SO / DR</th><th>Items (qty, amount)</th>${cols.map((b) => `<th class="brand">${esc(b)}</th>`).join("")}<th>Total</th><th>Payment</th></tr></thead>
    <tbody>${body}</tbody>
    <tfoot><tr><td colspan="${showCustomer ? 5 : 4}">TOTAL · ${s.count} SO${s.count === 1 ? "" : "s"}${s.cancelled ? ` (${s.cancelled} cancelled not counted)` : ""}</td>${cols.map((b) => `<td class="num">${esc(fmtNum(s.bags[b] || 0))}</td>`).join("")}<td class="num">${esc(fmtNum(s.sales))}</td><td></td></tr></tfoot></table>`;
}

// one row per customer: SOs, bags per cement type, sales, paid, unpaid (always short enough for one page)
function customerTotalsTable(list) {
  const cols = brandsUsed(list).filter((b) => list.some((o) => live(o) && bagsOf(o)[b]));
  const map = new Map();
  for (const o of list) {
    if (!live(o)) continue;
    const r = map.get(o.customerId) || { name: custName(o), count: 0, bags: {}, sales: 0, paid: 0, unpaid: 0 };
    r.count++; r.sales += o.total;
    for (const [b, v] of Object.entries(bagsOf(o))) r.bags[b] = (r.bags[b] || 0) + v;
    if (o.status === "paid") r.paid += o.total; else r.unpaid += dueOf(o);
    map.set(o.customerId, r);
  }
  const rows = [...map.values()].sort((a, b) => b.sales - a.sales);
  const s = summarize(list);
  return `<table class="sheet"><thead><tr><th>#</th><th>Customer</th><th>SOs</th>${cols.map((b) => `<th class="brand">${esc(b)}</th>`).join("")}<th>Total sales</th><th>Paid</th><th>Unpaid</th></tr></thead><tbody>${rows.map((r, i) => `<tr class="${r.unpaid ? "" : "paid"}"><td class="num">${i + 1}</td><td><b>${esc(r.name)}</b></td><td class="num">${r.count}</td>${cols.map((b) => `<td class="num">${r.bags[b] ? esc(fmtNum(r.bags[b])) : ""}</td>`).join("")}<td class="num"><b>${esc(fmtNum(r.sales))}</b></td><td class="num">${r.paid ? esc(fmtNum(r.paid)) : ""}</td><td class="num">${r.unpaid ? esc(fmtNum(r.unpaid)) : ""}</td></tr>`).join("")}</tbody>
    <tfoot><tr><td colspan="2">TOTAL · ${rows.length} customer${rows.length === 1 ? "" : "s"}</td><td class="num">${s.count}</td>${cols.map((b) => `<td class="num">${esc(fmtNum(s.bags[b] || 0))}</td>`).join("")}<td class="num">${esc(fmtNum(s.sales))}</td><td class="num">${esc(fmtNum(s.paid))}</td><td class="num">${esc(fmtNum(s.unpaid))}</td></tr></tfoot></table>`;
}

function rankingTable(list) {
  const map = new Map();
  for (const o of list) {
    if (!live(o)) continue;
    const r = map.get(o.customerId) || { name: custName(o), count: 0, bags: 0, sales: 0, paid: 0, unpaid: 0 };
    r.count++; r.sales += o.total; r.bags += Object.values(bagsOf(o)).reduce((a, b) => a + b, 0);
    if (o.status === "paid") r.paid += o.total; else r.unpaid += dueOf(o);
    map.set(o.customerId, r);
  }
  const rows = [...map.values()].sort((a, b) => b.sales - a.sales);
  // two side-by-side halves so a long ranking takes half the height
  const half = rows.length > 8 ? Math.ceil(rows.length / 2) : rows.length;
  const part = (list, start) => `<table><thead><tr><th>#</th><th>Customer</th><th>SOs</th><th>Bags</th><th>Sales</th><th>Unpaid</th></tr></thead><tbody>${list.map((r, i) => `<tr><td class="num">${start + i + 1}</td><td>${esc(r.name)}</td><td class="num">${r.count}</td><td class="num">${esc(fmtNum(r.bags))}</td><td class="num"><b>${esc(fmtNum(r.sales))}</b></td><td class="num">${r.unpaid ? esc(fmtNum(r.unpaid)) : ""}</td></tr>`).join("")}</tbody></table>`;
  return rows.length > half ? `<div class="two">${part(rows.slice(0, half), 0)}${part(rows.slice(half), half)}</div>` : part(rows, 0);
}
function brandRow(s) {
  const order = brandsUsed([]);
  const bl = Object.keys(s.bags).filter((b) => s.bags[b]).sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
  if (!bl.length) return "";
  return `<table class="brandrow"><tr><th>Cement bags per type</th>${bl.map((b) => `<td><span>${esc(b)}</span><b>${esc(fmtNum(s.bags[b]))}</b></td>`).join("")}</tr></table>`;
}
const signatures = () => `<div class="sign"><div>Prepared by</div><div>Checked by</div><div>Approved by</div></div>`;

export function buildReport(params) {
  const admin = state.me && state.me.role === "admin";
  const type = params.type || "monthly";
  const sortAsc = (a, b) => (a.date === b.date ? ((a.createdAt || "") > (b.createdAt || "") ? 1 : -1) : a.date > b.date ? 1 : -1);
  if (type === "monthly" || type === "weekly" || type === "range") {
    let from, to, title;
    if (type === "monthly") { const m = /^\d{4}-\d{2}$/.test(params.m || "") ? params.m : thisMonth(); from = monthStart(m); to = monthEnd(m); title = `Month of ${monthLabel(m)}`; }
    else if (type === "weekly") { const w = weekStart(params.w || today()); from = w; to = addDays(w, 6); title = `Week of ${rangeLabel(from, to)}`; }
    else { from = params.from || monthStart(thisMonth()); to = params.to || today(); title = rangeLabel(from, to); }
    const list = ordersIn(from, to).filter((o) => params.cancelled === "1" || live(o) || true).sort(sortAsc);
    const s = summarize(list);
    if (params.view === "customers")
      return header(`Northern customers — Totals per customer`, title) + boxes(s) + customerTotalsTable(list) + signatures();
    return header(`Northern customers — Sales summary`, title) + boxes(s) + sheetTable(list) +
      `<h3>Customer ranking</h3>${rankingTable(list)}` + signatures();
  }
  if (type === "statement") {
    const c = state.customers.get(params.cust);
    if (!c) return `<p style="padding:40px;text-align:center;color:#666">Pick a customer to print their statement.</p>`;
    const from = params.from || `${today().slice(0, 4)}-01-01`, to = params.to || today();
    const list = ordersIn(from, to, (o) => o.customerId === c.id).sort(sortAsc);
    const s = summarize(list);
    const allUnpaid = state.orders.filter((o) => o.customerId === c.id && o.status === "unpaid").sort(sortAsc);
    const bal = allUnpaid.reduce((a, o) => a + dueOf(o), 0);
    return header(`Statement of account — ${c.name}`, admin ? `${rangeLabel(from, to)}${c.area ? " · " + c.area : ""}` : `As of ${fmtDate(today())}${c.area ? " · " + c.area : ""}`) +
      (admin ? boxes(s, `<div><span>Balance (all unpaid)</span><b>${esc(php(bal))}</b></div>`) + sheetTable(list, { showCustomer: false }) : `<div class="boxes"><div><span>Unpaid SOs</span><b>${allUnpaid.length}</b></div><div><span>Balance</span><b>${esc(php(bal))}</b></div></div>`) +
      `<h3>Unpaid sales orders (as of ${esc(fmtDate(today()))})</h3>` + (allUnpaid.length ? `<table><thead><tr><th>Date</th><th>SO / DR</th><th>Days</th><th>Amount</th></tr></thead><tbody>${allUnpaid.map((o) => `<tr><td>${esc(fmtDate(o.date))}</td><td>${esc(soDr(o))}</td><td class="num">${Math.max(0, daysBetween(o.date, today()))}</td><td class="num">${esc(php(dueOf(o)).slice(1))}${partialSum(o) ? ` <span class="muted">(of ${esc(php(o.total).slice(1))})</span>` : ""}</td></tr>`).join("")}</tbody><tfoot><tr><td colspan="3">Balance</td><td class="num">${esc(php(bal).slice(1))}</td></tr></tfoot></table>` : `<p>No unpaid sales orders. Thank you!</p>`) +
      `<div class="sign"><div>Prepared by</div><div>Checked by</div><div>Received by (customer)</div></div>`;
  }
  if (type === "unpaid") {
    const list = state.orders.filter((o) => o.status === "unpaid" && (!params.cust || o.customerId === params.cust)).sort(sortAsc);
    const groups = new Map();
    for (const o of list) { if (!groups.has(o.customerId)) groups.set(o.customerId, []); groups.get(o.customerId).push(o); }
    const total = list.reduce((a, o) => a + dueOf(o), 0);
    const rows = [...groups.entries()].sort((a, b) => b[1].reduce((s, o) => s + dueOf(o), 0) - a[1].reduce((s, o) => s + dueOf(o), 0)).map(([cid, os]) => {
      const sub = os.reduce((a, o) => a + dueOf(o), 0);
      return `<tr class="sep"><td colspan="4"><b>${esc(custName(os[0]))}</b> · ${os.length} SO${os.length === 1 ? "" : "s"}</td><td class="num"><b>${esc(php(sub).slice(1))}</b></td></tr>` +
        os.map((o) => `<tr><td>${esc(fmtDate(o.date))}</td><td>${esc(soDr(o))}</td><td>${esc(o.lines.map((l) => `${itemName(l)} ${l.cat === "adj" ? "" : fmtNum(l.qty)}`).join(", ").slice(0, 90))}</td><td class="num">${Math.max(0, daysBetween(o.date, today()))} days</td><td class="num">${esc(php(dueOf(o)).slice(1))}${partialSum(o) ? ` <span class="muted">(of ${esc(php(o.total).slice(1))})</span>` : ""}</td></tr>`).join("");
    }).join("");
    return header("Unpaid sales orders", `As of ${fmtDate(today())}`) +
      (!admin && !params.cust ? "" : `<div class="boxes"><div><span>Unpaid SOs</span><b>${list.length}</b></div><div><span>Customers</span><b>${groups.size}</b></div><div><span>Total unpaid</span><b>${esc(php(total))}</b></div><div><span>Over 30 days</span><b>${esc(php(list.filter((o) => Math.max(0, daysBetween(o.date, today())) > 30).reduce((a, o) => a + dueOf(o), 0)))}</b></div></div>`) +
      `<table><thead><tr><th>Date</th><th>SO / DR</th><th>Items</th><th>Age</th><th>Amount</th></tr></thead><tbody>${rows || `<tr><td colspan="5">Nothing unpaid.</td></tr>`}</tbody>${!admin && !params.cust ? "" : `<tfoot><tr><td colspan="4">Total unpaid</td><td class="num">${esc(php(total).slice(1))}</td></tr></tfoot>`}</table>` + signatures();
  }
  return "";
}

// Managers print customer statements and the unpaid list only: no company totals.
const MANAGER_REPORTS = ["statement", "unpaid"];
export function renderReports(root, params) {
  const admin = state.me && state.me.role === "admin";
  const type = !admin && !MANAGER_REPORTS.includes(params.type) ? "unpaid" : params.type || "monthly";
  const link = (over) => "#/reports" + qs({ ...params, ...over });
  const m = params.m || thisMonth();
  const w = weekStart(params.w || today());
  const controls = {
    monthly: `<div class="period"><a class="btn ghost icon sm" href="${link({ m: addMonths(m, -1) })}">${icon("left")}</a><span class="label">${esc(monthLabel(m))}</span><a class="btn ghost icon sm" href="${link({ m: addMonths(m, 1) })}">${icon("right")}</a></div>`,
    weekly: `<div class="period"><a class="btn ghost icon sm" href="${link({ w: addDays(w, -7) })}">${icon("left")}</a><span class="label">${esc(rangeLabel(w, addDays(w, 6)))}</span><a class="btn ghost icon sm" href="${link({ w: addDays(w, 7) })}">${icon("right")}</a></div>`,
    range: `<div class="period"><input type="date" data-from value="${esc(params.from || monthStart(thisMonth()))}"><span class="muted">to</span><input type="date" data-to value="${esc(params.to || today())}"></div>`,
    statement: `<div style="position:relative"><input class="input" data-cust placeholder="Pick a customer…" value="${esc(params.cust ? (state.customers.get(params.cust) || {}).name || "" : "")}" style="width:240px"></div>${admin ? `<div class="period"><input type="date" data-from value="${esc(params.from || today().slice(0, 4) + "-01-01")}"><span class="muted">to</span><input type="date" data-to value="${esc(params.to || today())}"></div>` : ""}`,
    unpaid: `<div style="position:relative"><input class="input" data-cust placeholder="All customers" value="${esc(params.cust ? (state.customers.get(params.cust) || {}).name || "" : "")}" style="width:240px"></div>${params.cust ? `<a class="btn sm ghost" href="${link({ cust: "" })}">All customers</a>` : ""}`,
  };
  root.innerHTML = `
    <div class="toolbar">
      <div class="seg">${[["monthly", "Monthly"], ["weekly", "Weekly"], ["range", "Custom dates"], ["statement", "Customer statement"], ["unpaid", "Unpaid list"]].filter(([k]) => admin || MANAGER_REPORTS.includes(k)).map(([k, l]) => `<a class="btn sm ghost ${type === k ? "on" : ""}" style="${type === k ? "background:#fff;box-shadow:var(--shadow)" : ""}" href="#/reports${qs({ type: k, cust: params.cust })}">${l}</a>`).join("")}</div>
      ${controls[type] || ""}
      ${["monthly", "weekly", "range"].includes(type) ? `<div class="seg">${[["", "Every SO"], ["customers", "Per customer totals"]].map(([k, l]) => `<a class="btn sm ghost" style="${(params.view || "") === k ? "background:#fff;box-shadow:var(--shadow)" : ""}" href="${link({ view: k })}">${l}</a>`).join("")}</div>` : ""}
      <span class="spacer"></span>
      <select class="input" data-paper style="width:auto">${Object.entries(PAPERS).map(([k, p]) => `<option value="${k}" ${k === paperKey() ? "selected" : ""}>${esc(p.label)}</option>`).join("")}</select>
      <button class="btn primary" data-print>${icon("print")} Print</button>
    </div>
    <div class="muted small" data-fitnote></div>
    <div class="report-wrap"><div class="report-paper" data-paperbox><div class="doc" data-doc></div></div></div>`;
  const doc = buildReport({ ...params, type });
  const showFit = () => {
    const key = paperKey(), p = PAPERS[key], fit = fitToPage(doc, key);
    const box = $("[data-paperbox]", root), d = $("[data-doc]", root);
    box.style.width = Math.round(p.w * 96) + "px";
    box.style.minHeight = Math.round(p.h * 96) + "px";
    box.style.padding = Math.round(MARGIN_IN * 96) + "px";
    d.style.width = fit.W / fit.z + "px";
    d.style.zoom = fit.z;
    $("[data-fitnote]", root).innerHTML = `Portrait, ${esc(p.label)}. ${fit.pages === 1 ? `<b>Fits on 1 page</b>${fit.z < 1 ? ` (shrunk to ${Math.round(fit.z * 100)}%)` : ""}` : `<b>About ${fit.pages} pages</b> at the smallest readable size.${["monthly", "weekly", "range"].includes(type) && params.view !== "customers" ? ` For one page, try long bond or <a href="${link({ view: "customers" })}">Per customer totals</a>.` : ""}`} Paid rows print blue; if the blue doesn't show, turn on "Background graphics" in the print dialog.`;
  };
  $("[data-doc]", root).innerHTML = doc;
  showFit();
  $("[data-paper]", root).addEventListener("change", (e) => { localStorage.setItem("northern.paper", e.target.value); showFit(); });
  $("[data-print]", root).addEventListener("click", () => doPrint(doc));
  const fromI = $("[data-from]", root), toI = $("[data-to]", root);
  if (fromI) [fromI, toI].forEach((i) => i.addEventListener("change", () => { location.hash = link({ from: fromI.value, to: toI.value }); }));
  const ci = $("[data-cust]", root);
  if (ci) attachCombo(ci, { source: customerSource, onPick: (o) => { location.hash = link({ cust: o.value }); } });
}

export function printOrder(o) {
  const bags = bagsOf(o);
  const p = o.payment || {};
  doPrint(header("Sales order", `${custName(o)} · ${fmtDate(o.date)}${o.so ? " · SO " + o.so : ""}${o.dr ? " · DR " + o.dr : ""}`) +
    `<table><thead><tr><th>Item</th><th>Qty</th><th>Unit price</th><th>Amount</th></tr></thead><tbody>${o.lines.map((l) => `<tr class="${o.status}"><td>${esc(itemName(l))}</td><td class="num">${l.cat === "adj" ? "" : esc(fmtNum(l.qty) + (l.unit ? " " + l.unit : ""))}</td><td class="num">${l.cat === "adj" ? "" : esc(php(l.price))}</td><td class="num">${esc(php(l.amount))}</td></tr>`).join("")}</tbody>
    <tfoot><tr><td colspan="3">TOTAL${Object.keys(bags).length ? " · " + Object.entries(bags).map(([k, v]) => `${esc(k)} ${fmtNum(v)} bags`).join(", ") : ""}</td><td class="num">${esc(php(o.total))}</td></tr></tfoot></table>
    <h3>Payment</h3><p>${o.status === "paid" ? `<b>PAID</b> · ${esc(proofText(o) || "no proof recorded")}${p.amount != null ? " · " + esc(php(p.amount)) : ""}${p.receivedDate ? " · received " + esc(fmtDate(p.receivedDate)) : ""}` : o.status === "cancelled" ? "<b>CANCELLED</b>" : `<b>UNPAID</b> · ${Math.max(0, daysBetween(o.date, today()))} days`}</p>
    ${o.notes ? `<p>Notes: ${esc(o.notes)}</p>` : ""}` + `<div class="sign"><div>Prepared by</div><div>Checked by</div><div>Received by</div></div>`);
}
