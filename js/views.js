// Pages: home dashboard, sales orders, customers, customer profile, items, settings.
import {
  html, raw, esc, $, $$, api, state, isAdmin, toast, php, php0, phpShort, fmtNum, fmtDate, fmtDateShort, fmtDateTime, today, thisMonth,
  addMonths, monthLabel, monthStart, monthEnd, weekStart, addDays, daysBetween, rangeLabel, deltaHtml, pct, MON, custName, itemName, bagsOf, totalBags,
  brandColor, brandName, brands, brandsUsed, summarize, ordersIn, live, timeAgo, hasProof, payDetailsOk, needsProof, readyToPay, proofText, openFlags, shortOf, partialSum, balanceOf, dueOf, SHORT_REASONS, dupFlagFor, approvedDupFor, itemUsage, customerUsage,
  isCementLine, icon, upsertCustomer, upsertItem, upsertOrders, loadData, initials, auth,
} from "./core.js";
import { barChart, legend } from "./charts.js";
import { openOrder, openOrderEditor, openPayDialog, markPaid, openModal, confirmDialog, attachCombo, customerSource } from "./ui.js";

export const go = (hash) => { if (location.hash !== hash) location.hash = hash; };
const qs = (o) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v != null && v !== "" && v !== false) p.set(k, v); const s = p.toString(); return s ? "?" + s : ""; };

// ================================================================== shared: order table
export function orderTable(list, { selectable = false, showCustomer = true, empty = "No sales orders here yet." } = {}) {
  if (!list.length) return `<div class="empty"><b>Nothing to show</b>${esc(empty)}</div>`;
  const cols = brandsUsed(list).filter((b) => list.some((o) => bagsOf(o)[b]));
  const rows = list.map((o) => {
    const bags = bagsOf(o);
    const others = o.lines.filter((l) => !isCementLine(l));
    const flag = dupFlagFor(o);
    const noproof = needsProof(o);
    const dupOk = !flag && approvedDupFor(o);
    const age = Math.max(0, daysBetween(o.date, today()));
    const cls = [o.status, "click", flag || noproof ? "flagged" : ""].join(" ");
    const pay = o.status === "paid"
      ? `<span class="pill paid">${icon("check")} PAID</span>${o.payment && o.payment.short ? `<div class="pay-proof short">${icon("flag")} short ${esc(php0(o.payment.short.amount))} · ${esc(o.payment.short.reasonText)}</div>` : ""}${noproof ? `<div class="pay-proof none">${icon("flag")} no check / receipt recorded</div>` : hasProof(o) ? `<div class="pay-proof">${esc(proofText(o))}</div>` : `<div class="pay-proof approved">${icon("check")} approved without proof</div>`}`
      : o.status === "cancelled" ? `<span class="pill cancelled">CANCELLED</span>`
      : readyToPay(o) ? `<span class="pill ready">${icon("clock")} DETAILS IN</span><div class="pay-proof ready">${esc(proofText(o))}</div>${shortOf(o) ? `<div class="pay-proof short">${icon("flag")} short ${esc(php0(shortOf(o).short))}</div>` : ""}<div class="age">${age} day${age === 1 ? "" : "s"} · admin to mark paid</div>`
      : `<span class="pill unpaid">UNPAID</span>${partialSum(o) ? `<div class="pay-proof">${esc(php0(partialSum(o)))} received · balance ${esc(php0(balanceOf(o)))}</div>` : ""}<div class="age">${age} day${age === 1 ? "" : "s"}</div>`;
    return `<tr class="${cls}" data-id="${esc(o.id)}">
      ${selectable ? `<td class="check">${o.status === "unpaid" ? `<input type="checkbox" data-sel="${esc(o.id)}" aria-label="Select">` : ""}</td>` : ""}
      <td style="white-space:nowrap">${esc(fmtDateShort(o.date))}<div class="muted small">${esc(o.date.slice(0, 4))}</div>${o.so || o.dr ? `<div class="dr-inline small">${o.so ? "SO " + esc(o.so) + " " : ""}${o.dr ? "DR " + esc(o.dr) : ""}</div>` : ""}</td>
      ${showCustomer ? `<td class="cust">${esc(custName(o))}${flag ? ` <span class="pill flag" title="Possible double entry">${icon("flag")} ${flag.kind === "so" ? "SAME SO" : "DOUBLE?"}</span>` : dupOk ? ` <span class="pill approved" title="Approved by ${esc(dupOk.name || "")}">${icon("check")} APPROVED</span>` : ""}</td>` : ""}
      <td class="dr" style="white-space:nowrap">${o.so ? `<b>SO ${esc(o.so)}</b>` : ""}${o.dr ? `<div class="${o.so ? "muted small" : ""}">${o.so ? "DR " : ""}${esc(o.dr)}</div>` : ""}${!showCustomer && flag ? ` <span class="pill flag">${icon("flag")}</span>` : ""}</td>
      <td class="items"><div class="lines">${others.slice(0, 3).map((l) => `<span>${esc(itemName(l))} <span class="q">× ${esc(fmtNum(l.qty))}${l.unit && l.cat !== "adj" ? " " + esc(l.unit) : ""}</span></span>`).join("")}${others.length > 3 ? `<span class="q">+${others.length - 3} more</span>` : ""}${o.notes ? `<span class="q">${esc(o.notes)}</span>` : ""}</div></td>
      ${cols.map((b, i) => `<td class="num bag${i === 0 ? " g0" : ""}${i === cols.length - 1 ? " g1" : ""}">${bags[b] ? esc(fmtNum(bags[b])) : ""}</td>`).join("")}
      <td class="num amt" style="font-weight:700">${esc(php(o.total))}</td>
      <td>${pay}</td>
    </tr>`;
  }).join("");
  const s = summarize(list);
  return `<div class="table-wrap"><table class="t so-table">
    <thead><tr>${selectable ? `<th class="check"><input type="checkbox" data-selall aria-label="Select all unpaid"></th>` : ""}<th>Date</th>${showCustomer ? '<th class="cust">Customer</th>' : ""}<th class="dr">SO / DR</th><th class="items">Items</th>${cols.map((b, i) => `<th class="num bag${i === 0 ? " g0" : ""}${i === cols.length - 1 ? " g1" : ""}" title="${esc(brandName(b))} (bags)"><i class="dot" style="background:${brandColor(b)}"></i>${esc(b)}</th>`).join("")}<th class="num">Amount</th><th>Payment</th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr>${selectable ? "<td></td>" : ""}<td colspan="${showCustomer ? 2 : 1}">${s.count} sales order${s.count === 1 ? "" : "s"}${s.cancelled ? ` · ${s.cancelled} cancelled` : ""}</td><td class="dr"></td><td class="muted">Bags per type →</td>${cols.map((b, i) => `<td class="num bag${i === 0 ? " g0" : ""}${i === cols.length - 1 ? " g1" : ""}">${esc(fmtNum(s.bags[b] || 0))}</td>`).join("")}<td class="num">${esc(php(s.sales))}</td><td></td></tr></tfoot>
  </table></div>`;
}
export function bindOrderTable(root, { onSelect } = {}) {
  root.querySelectorAll("tr[data-id]").forEach((tr) => tr.addEventListener("click", (e) => {
    if (e.target.closest("input,button,a")) return;
    openOrder(tr.dataset.id);
  }));
  if (onSelect) {
    const boxes = () => $$("[data-sel]", root);
    const fire = () => onSelect(boxes().filter((b) => b.checked).map((b) => b.dataset.sel));
    boxes().forEach((b) => b.addEventListener("change", fire));
    const all = $("[data-selall]", root);
    all && all.addEventListener("change", () => { boxes().forEach((b) => (b.checked = all.checked)); fire(); });
  }
}

function periodNav(label, prevHash, nextHash, extra = "") {
  return `<div class="period"><a class="btn ghost icon sm" href="${prevHash}" aria-label="Previous">${icon("left")}</a><span class="label">${esc(label)}</span><a class="btn ghost icon sm" href="${nextHash}" aria-label="Next">${icon("right")}</a>${extra}</div>`;
}

// Cement totals, one box per type, in the brand order from Settings.
function cementStrip(bags) {
  const order = brands().map((b) => b.code);
  const list = Object.keys(bags).filter((b) => bags[b]).sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
  if (!list.length) return "";
  return `<div class="so-bags"><span class="lbl">Cement bags</span>${list.map((b) => `<span class="bag-pill"><i class="dot" style="background:${brandColor(b)}"></i>${esc(b)} <b>${esc(fmtNum(bags[b]))}</b></span>`).join("")}</div>`;
}

// ================================================================== HOME
// Managers see what needs doing, not how the business is doing: no sales totals, collections,
// trends or rankings. Single SOs and each customer's unpaid balance stay visible for collecting.
function renderManagerHome(root) {
  const flags = openFlags();
  const unpaid = state.orders.filter((o) => o.status === "unpaid");
  const noDetails = unpaid.filter((o) => !payDetailsOk(o));
  const over30 = unpaid.filter((o) => Math.max(0, daysBetween(o.date, today())) > 30);
  const mine = state.orders.filter((o) => o.createdBy === state.me.username || o.updatedBy === state.me.username)
    .sort((a, b) => ((b.updatedAt || b.createdAt || "") > (a.updatedAt || a.createdAt || "") ? 1 : -1)).slice(0, 8);
  const greet = (() => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; })();
  const tile = (go, ic, cls, n, label, sub) => `<div class="card kpi clickable" data-go="${go}"><div class="label"><span class="ico ${cls}">${ic}</span>${label}</div><div class="value">${n}</div><div class="deltas"><span>${sub}</span></div></div>`;
  root.innerHTML = `
    <section class="hero">
      <div class="hero-text">
        <div class="eyebrow">Northern customers · ${esc(fmtDate(today()))}</div>
        <h2>${esc(greet)}, ${esc((state.me.name || "").split(" ")[0])}</h2>
        <p>${noDetails.length ? `${noDetails.length} unpaid SO${noDetails.length === 1 ? "" : "s"} still need payment details` : "Every unpaid SO has its payment details"}${flags.ready.length ? ` · ${flags.ready.length} waiting for an admin` : ""}</p>
        ${state.sheetSync && state.sheetSync.lastAt ? `<div class="sync-chip">${icon("clock")} Mirroring the Google Sheet · last sync ${esc(timeAgo(state.sheetSync.lastAt))}</div>` : ""}
      </div>
    </section>
    <div class="grid g4">
      ${tile("#/orders?period=all&status=unpaid", icon("clock"), "unpaid", noDetails.length, "Need payment details", "unpaid, no check or receipt yet")}
      ${tile("#/orders?period=all&status=ready", icon("check"), "paid", flags.ready.length, "Waiting for an admin", `details in${flags.short.length ? ` · <b style="color:var(--flag)">${flags.short.length} short</b>` : ""}`)}
      ${tile("#/orders?period=all&status=unpaid", icon("flag"), "unpaid", over30.length, "Unpaid over 30 days", "follow up with the customer")}
      ${tile("#/orders?period=all&status=flagged", icon("flag"), "", flags.dups.length + flags.noProof.length, "Flags to check", "possible double entries, missing proof")}
    </div>
    <div class="grid g2">
      <div class="card"><div class="card-h"><h3>Your recent sales orders</h3><span class="spacer"></span><a class="btn sm ghost" href="#/orders">See all</a></div><div class="list" data-mine></div></div>
      <div class="card"><div class="card-h"><h3>Oldest unpaid</h3><span class="muted small">by customer</span></div><div class="list" data-old></div></div>
    </div>`;
  $$("[data-go]", root).forEach((el) => el.addEventListener("click", () => go(el.dataset.go)));
  const row = (o, right) => `<div class="list-row ${o.status}" data-id="${esc(o.id)}"><div class="grow"><b>${esc(custName(o))}</b><div class="small muted">${esc(fmtDate(o.date))}${o.so ? " · SO " + esc(o.so) : ""}${o.dr ? " · DR " + esc(o.dr) : ""}</div></div><div class="num">${right}</div></div>`;
  $("[data-mine]", root).innerHTML = mine.map((o) => row(o, o.status === "paid" ? `<span class="pill paid">PAID</span>` : readyToPay(o) ? `<span class="pill ready">DETAILS IN</span>` : o.status === "cancelled" ? `<span class="pill cancelled">CANCELLED</span>` : `<span class="pill unpaid">UNPAID</span>`)).join("") || `<div class="empty">Nothing entered yet.</div>`;
  const byCust = new Map();
  for (const o of unpaid) { const c = byCust.get(o.customerId); if (!c || o.date < c.date) byCust.set(o.customerId, o); }
  $("[data-old]", root).innerHTML = [...byCust.values()].sort((a, b) => (a.date < b.date ? -1 : 1)).slice(0, 8).map((o) => row(o, `${Math.max(0, daysBetween(o.date, today()))} days`)).join("") || `<div class="empty">Nothing unpaid.</div>`;
  $$("[data-id]", root).forEach((el) => el.addEventListener("click", () => openOrder(el.dataset.id)));
}

export function renderHome(root, params) {
  if (!isAdmin()) return renderManagerHome(root);
  const m = /^\d{4}-\d{2}$/.test(params.m || "") ? params.m : thisMonth();
  const isCur = m === thisMonth();
  const dayCap = isCur ? Number(today().slice(8, 10)) : 31;
  const capEnd = (ym) => { const e = monthEnd(ym); const d = Math.min(Number(e.slice(8)), dayCap); return `${ym}-${String(d).padStart(2, "0")}`; };
  const from = monthStart(m), to = isCur ? today() : monthEnd(m);
  const pm = addMonths(m, -1), ly = addMonths(m, -12);
  const cur = summarize(ordersIn(from, to));
  const prev = summarize(ordersIn(monthStart(pm), capEnd(pm)));
  const last = summarize(ordersIn(monthStart(ly), capEnd(ly)));
  const allUnpaid = state.orders.filter((o) => o.status === "unpaid");
  const unpaidSum = allUnpaid.reduce((s, o) => s + dueOf(o), 0);
  const oldest = allUnpaid.reduce((d, o) => (o.date < d ? o.date : d), today());
  const flags = openFlags();
  const over30 = allUnpaid.filter((o) => Math.max(0, daysBetween(o.date, today())) > 30);
  const cmpLabel = isCur ? "same days" : "";
  const brandList = brandsUsed(ordersIn(monthStart(addMonths(m, -11)), monthEnd(m))).filter((b) => cur.bags[b] || prev.bags[b] || true);
  const paidPct = cur.sales ? cur.paid / cur.sales : 0;
  const greet = (() => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; })();

  root.innerHTML = `
    <section class="hero">
      <div class="hero-text">
        <div class="eyebrow">Northern customers · ${esc(monthLabel(m))}${isCur ? " (so far)" : ""}</div>
        <h2>${esc(greet)}, ${esc((state.me.name || "").split(" ")[0])}</h2>
        <p>${cur.count} sales order${cur.count === 1 ? "" : "s"} · ${esc(php0(cur.sales))} sold · ${esc(fmtNum(cur.bagTotal))} bags of cement · ${(paidPct * 100).toFixed(0)}% collected</p>
        ${state.sheetSync && state.sheetSync.lastAt ? `<div class="sync-chip" title="Sales orders are copied from the NORTHERN SUMMARY Google Sheet while it is still in use">${icon("clock")} Mirroring the Google Sheet · last sync ${esc(timeAgo(state.sheetSync.lastAt))}</div>` : ""}
      </div>
      ${periodNav(monthLabel(m), "#/home" + qs({ m: addMonths(m, -1) }), "#/home" + qs({ m: addMonths(m, 1) }))}
    </section>
    <div class="grid g4">
      <div class="card kpi clickable" data-go="#/orders${qs({ m })}">
        <div class="label"><span class="ico">${icon("peso")}</span>Sales</div>
        <div class="value">${esc(php0(cur.sales))}</div>
        <div class="deltas">${deltaHtml(cur.sales, prev.sales, `vs ${MON[+pm.slice(5) - 1]}${cmpLabel ? " (" + cmpLabel + ")" : ""}`)}${deltaHtml(cur.sales, last.sales, `vs ${monthLabel(ly, true)}`)}</div>
      </div>
      <div class="card kpi clickable" data-go="#/orders${qs({ m })}">
        <div class="label"><span class="ico">${icon("bag")}</span>Cement bags by type</div>
        ${brandList.some((b) => cur.bags[b]) ? `<div class="type-grid">${brandList.filter((b) => cur.bags[b]).map((b) => `<div><span><i class="dot" style="background:${brandColor(b)}"></i>${esc(b)}</span><b>${esc(fmtNum(cur.bags[b]))}</b></div>`).join("")}</div>` : '<div class="muted">No cement yet</div>'}
        <div class="deltas">${deltaHtml(cur.bagTotal, prev.bagTotal, `vs ${MON[+pm.slice(5) - 1]}`)}${deltaHtml(cur.bagTotal, last.bagTotal, `vs ${monthLabel(ly, true)}`)}</div>
      </div>
      <div class="card kpi paid-tile clickable" data-go="#/orders${qs({ m, status: "paid" })}">
        <div class="label"><span class="ico paid">${icon("check")}</span><span class="pill paid">PAID</span> this month's SOs</div>
        <div class="value">${esc(php0(cur.paid))}</div>
        <div class="bar-track"><i style="width:${(paidPct * 100).toFixed(1)}%"></i></div>
        <div class="deltas"><span>${(paidPct * 100).toFixed(0)}% of sales · ${cur.paidCount} of ${cur.count} SOs</span></div>
      </div>
      <div class="card kpi clickable" data-go="#/orders${qs({ period: "all", status: "unpaid" })}">
        <div class="label"><span class="ico unpaid">${icon("clock")}</span><span class="pill unpaid">UNPAID</span> all time</div>
        <div class="value">${esc(php0(unpaidSum))}</div>
        <div class="deltas"><span>${allUnpaid.length} SO${allUnpaid.length === 1 ? "" : "s"}${allUnpaid.length ? ` · oldest ${daysBetween(oldest, today())} days` : ""}</span></div>
      </div>
    </div>
    <div class="grid g2">
      <div class="card"><div class="card-h"><h3>Monthly sales</h3><span class="muted small">last 12 months vs the year before</span><span class="spacer"></span><div data-legend-sales></div></div><div class="card-b"><div data-chart-sales></div></div></div>
      <div class="card"><div class="card-h"><h3>Cement bags by type</h3><span class="muted small">last 12 months</span><span class="spacer"></span><div data-legend-bags></div></div><div class="card-b"><div data-chart-bags></div></div></div>
    </div>
    <div class="grid g32">
      <div class="card" data-ranking></div>
      <div class="grid" style="align-content:start">
        <div class="card"><div class="card-h"><h3>Needs attention</h3></div><div class="card-b attn">
          ${flags.dups.length ? `<div class="attn-item" data-go="#/orders?period=all&status=flagged"><div class="ic flag">${icon("flag")}</div><div class="grow"><b>${flags.dups.length} possible double entr${flags.dups.length === 1 ? "y" : "ies"}</b><span class="muted small">Same DR number or same customer, date and amount</span></div>${icon("right")}</div>` : ""}
          ${flags.ready.length ? `<div class="attn-item" data-go="#/orders?period=all&status=ready"><div class="ic ready">${icon("clock")}</div><div class="grow"><b>${flags.ready.length} ready to mark paid</b><span class="muted small">Payment details are in · ${esc(php0(flags.ready.reduce((s, o) => s + o.total, 0)))}${flags.short.length ? ` · <b style="color:var(--flag)">${flags.short.length} short</b>` : ""}${isAdmin() ? "" : " · an admin marks them paid"}</span></div>${icon("right")}</div>` : ""}
          ${flags.noProof.length ? `<div class="attn-item" data-go="#/orders?period=all&status=noproof"><div class="ic flag">₱</div><div class="grow"><b>${flags.noProof.length} paid without proof</b><span class="muted small">Marked paid but no check number or receipt</span></div>${icon("right")}</div>` : ""}
          ${over30.length ? `<div class="attn-item" data-go="#/orders?period=all&status=unpaid"><div class="ic unpaid">${over30.length}</div><div class="grow"><b>Unpaid over 30 days</b><span class="muted small">${esc(php0(over30.reduce((s, o) => s + dueOf(o), 0)))} outstanding</span></div>${icon("right")}</div>` : ""}
          ${!flags.dups.length && !flags.noProof.length && !over30.length && !flags.ready.length ? `<div class="muted">All clear. No flags right now.</div>` : ""}
        </div></div>
        <div class="card"><div class="card-h"><h3>Recently paid</h3><span class="spacer"></span><a class="btn sm ghost" href="#/orders${qs({ period: "all", status: "paid" })}">See all</a></div><div class="list" data-recent></div></div>
      </div>
    </div>`;
  $$("[data-go]", root).forEach((el) => el.addEventListener("click", () => go(el.dataset.go)));

  // charts
  const months = Array.from({ length: 12 }, (_, i) => addMonths(m, i - 11));
  const salesOf = (ym) => summarize(ordersIn(monthStart(ym), monthEnd(ym))).sales;
  const sThis = { name: "This period", color: "var(--s1)", values: months.map(salesOf) };
  const sPrev = { name: "Year before", color: "var(--prev)", values: months.map((ym) => salesOf(addMonths(ym, -12))) };
  barChart($("[data-chart-sales]", root), {
    categories: months.map((ym) => MON[+ym.slice(5) - 1]), series: [sThis, sPrev], format: php0, axisFormat: phpShort,
    title: (i) => `${monthLabel(months[i])} vs ${monthLabel(addMonths(months[i], -12), true)}`, label: "Monthly sales",
    onClick: (i) => go("#/orders" + qs({ m: months[i] })),
  });
  $("[data-legend-sales]", root).innerHTML = legend([sThis, sPrev]);
  const bagMonths = months.map((ym) => summarize(ordersIn(monthStart(ym), monthEnd(ym))).bags);
  const usedBrands = brandsUsed(ordersIn(monthStart(months[0]), monthEnd(m))).filter((b) => bagMonths.some((x) => x[b]));
  const bagSeries = usedBrands.map((b) => ({ name: b, color: brandColor(b), values: bagMonths.map((x) => x[b] || 0) }));
  barChart($("[data-chart-bags]", root), {
    categories: months.map((ym) => MON[+ym.slice(5) - 1]), series: bagSeries, stacked: true, format: (v) => fmtNum(v) + " bags", axisFormat: (v) => fmtNum(Math.round(v)),
    title: (i) => monthLabel(months[i]), label: "Cement bags by type", onClick: (i) => go("#/orders" + qs({ m: months[i] })),
  });
  $("[data-legend-bags]", root).innerHTML = legend(bagSeries);

  // ranking
  renderRanking($("[data-ranking]", root), m, params);

  // recently paid
  const recent = state.orders.filter((o) => o.status === "paid").sort((a, b) => ((b.payment && b.payment.markedAt) || b.date + "T00") > ((a.payment && a.payment.markedAt) || a.date + "T00") ? 1 : -1).slice(0, 7);
  $("[data-recent]", root).innerHTML = recent.map((o) => `<div class="list-row paid" data-id="${esc(o.id)}"><div class="grow"><b>${esc(custName(o))}</b><div class="small muted">${esc(fmtDate(o.date))}${o.so ? " · SO " + esc(o.so) : ""}${o.dr ? " · DR " + esc(o.dr) : ""}</div><div class="pay-proof">${hasProof(o) ? esc(proofText(o)) : `<span class="pay-proof none">no proof recorded</span>`}</div></div><div class="num" style="font-weight:700">${esc(php(o.total))}</div></div>`).join("") || `<div class="empty">No payments yet.</div>`;
  $$("[data-recent] [data-id]", root).forEach((el) => el.addEventListener("click", () => openOrder(el.dataset.id)));
}

const rankPrefs = { period: "month", metric: "sales" };
function renderRanking(el, m, params) {
  const p = rankPrefs;
  const y = m.slice(0, 4);
  let from, to, pFrom, pTo, label, prevLabel;
  if (p.period === "month") { from = monthStart(m); to = monthEnd(m); pFrom = monthStart(addMonths(m, -1)); pTo = monthEnd(addMonths(m, -1)); label = monthLabel(m); prevLabel = monthLabel(addMonths(m, -1), true); }
  else if (p.period === "ytd") { from = `${y}-01-01`; to = monthEnd(m); pFrom = `${+y - 1}-01-01`; pTo = monthEnd(addMonths(m, -12)); label = `Jan–${MON[+m.slice(5) - 1]} ${y}`; prevLabel = `same period ${+y - 1}`; }
  else { from = monthStart(addMonths(m, -11)); to = monthEnd(m); pFrom = monthStart(addMonths(m, -23)); pTo = monthEnd(addMonths(m, -12)); label = "Last 12 months"; prevLabel = "12 months before"; }
  const agg = (a, b) => {
    const map = new Map();
    for (const o of ordersIn(a, b, live)) {
      const r = map.get(o.customerId) || { id: o.customerId, sales: 0, bags: 0, count: 0 };
      r.sales += o.total; r.bags += totalBags(o); r.count++;
      map.set(o.customerId, r);
    }
    return map;
  };
  const curMap = agg(from, to), prevMap = agg(pFrom, pTo);
  const key = p.metric;
  const rows = [...curMap.values()].filter((r) => r[key] > 0).sort((a, b) => b[key] - a[key]);
  const prevRank = [...prevMap.values()].filter((r) => r[key] > 0).sort((a, b) => b[key] - a[key]).map((r) => r.id);
  const max = rows.length ? rows[0][key] : 1;
  const showAll = el.dataset.all === "1";
  el.innerHTML = `<div class="card-h"><h3>Customer ranking</h3><span class="muted small">${esc(label)}</span><span class="spacer"></span>
      <div class="seg" data-rp>${[["month", "Month"], ["ytd", "Year to date"], ["12m", "12 months"]].map(([k, l]) => `<button class="${p.period === k ? "on" : ""}" data-k="${k}">${l}</button>`).join("")}</div>
      <div class="seg" data-rm>${[["sales", "₱ Sales"], ["bags", "Cement bags"]].map(([k, l]) => `<button class="${p.metric === k ? "on" : ""}" data-k="${k}">${l}</button>`).join("")}</div></div>
    <div class="rank">${rows.length ? rows.slice(0, showAll ? 999 : 10).map((r, i) => {
      const pr = prevMap.get(r.id);
      const was = prevRank.indexOf(r.id);
      const move = was < 0 ? `<span class="delta up">new</span>` : was > i ? `<span class="delta up">▲${was - i}</span>` : was < i ? `<span class="delta down">▼${i - was}</span>` : `<span class="delta flat">–</span>`;
      const d = pct(r[key], pr ? pr[key] : 0);
      return `<div class="rank-row" data-c="${esc(r.id)}"><div class="n">${i + 1}</div><div class="who"><b>${esc((state.customers.get(r.id) || {}).name || r.id)}</b><div class="bar-track"><i style="width:${((r[key] / max) * 100).toFixed(1)}%"></i></div></div>
        <div class="val">${key === "sales" ? esc(php0(r.sales)) : esc(fmtNum(r.bags)) + " bags"}<small>${r.count} SO${r.count === 1 ? "" : "s"}${key === "sales" && r.bags ? " · " + fmtNum(r.bags) + " bags" : ""}</small></div>
        <div class="d" title="Rank and change vs ${esc(prevLabel)}">${move}<div class="muted small">${d === null ? "" : (d >= 0 ? "+" : "") + (d * 100).toFixed(0) + "%"}</div></div></div>`;
    }).join("") : `<div class="empty">No sales in this period.</div>`}</div>
    ${rows.length > 10 ? `<div class="card-b" style="padding-top:8px;padding-bottom:12px"><button class="btn sm ghost" data-more>${showAll ? "Show top 10" : `Show all ${rows.length} customers`}</button></div>` : ""}`;
  $$("[data-rp] button", el).forEach((b) => b.addEventListener("click", () => { p.period = b.dataset.k; renderRanking(el, m, params); }));
  $$("[data-rm] button", el).forEach((b) => b.addEventListener("click", () => { p.metric = b.dataset.k; renderRanking(el, m, params); }));
  $$("[data-c]", el).forEach((r) => r.addEventListener("click", () => go("#/customer/" + r.dataset.c)));
  const more = $("[data-more]", el); more && more.addEventListener("click", () => { el.dataset.all = showAll ? "0" : "1"; renderRanking(el, m, params); });
}

// ================================================================== SALES ORDERS
export function resolvePeriod(params) {
  const period = params.period || "month";
  if (period === "all") return { period, from: "", to: "", label: "All time" };
  if (period === "week") {
    const w = /^\d{4}-\d{2}-\d{2}$/.test(params.w || "") ? weekStart(params.w) : weekStart(today());
    return { period, w, from: w, to: addDays(w, 6), label: `Week of ${rangeLabel(w, addDays(w, 6))}`, prev: addDays(w, -7), next: addDays(w, 7) };
  }
  if (period === "range" && params.from && params.to) return { period, from: params.from, to: params.to, label: rangeLabel(params.from, params.to) };
  const m = /^\d{4}-\d{2}$/.test(params.m || "") ? params.m : thisMonth();
  return { period: "month", m, from: monthStart(m), to: monthEnd(m), label: monthLabel(m), prev: addMonths(m, -1), next: addMonths(m, 1) };
}

export function renderOrders(root, params) {
  const P = resolvePeriod(params);
  const status = params.status || "all";
  const cust = params.cust || "";
  const q = (params.q || "").trim().toUpperCase();
  const flags = openFlags();
  const flaggedIds = new Set([...flags.dups.flatMap((g) => g.orders.map((o) => o.id)), ...flags.noProof.map((o) => o.id)]);
  const base = ordersIn(P.from, P.to, (o) => (!cust || o.customerId === cust) && (!q || matchesQuery(o, q)));
  const counts = { all: base.length, unpaid: 0, ready: 0, paid: 0, cancelled: 0, flagged: 0, noproof: 0 };
  for (const o of base) { counts[o.status]++; if (flaggedIds.has(o.id)) counts.flagged++; if (needsProof(o)) counts.noproof++; if (readyToPay(o)) counts.ready++; }
  const list = base.filter((o) => status === "all" || (status === "flagged" ? flaggedIds.has(o.id) : status === "noproof" ? needsProof(o) : status === "ready" ? readyToPay(o) : o.status === status))
    .sort((a, b) => (b.date === a.date ? ((b.createdAt || "") > (a.createdAt || "") ? 1 : -1) : b.date > a.date ? 1 : -1));
  const s = summarize(list);
  const link = (over) => "#/orders" + qs({ period: P.period === "month" ? "" : P.period, m: P.m, w: P.w, from: P.period === "range" ? P.from : "", to: P.period === "range" ? P.to : "", status, cust, q: params.q, ...over });
  const LIMIT = 400;

  root.innerHTML = `
    <div class="toolbar">
      <div class="seg" data-period>${[["month", "Month"], ["week", "Week"], ["all", "All time"], ["range", "Custom"]].map(([k, l]) => `<button class="${P.period === k ? "on" : ""}" data-k="${k}">${l}</button>`).join("")}</div>
      ${P.period === "month" ? periodNav(P.label, link({ m: P.prev }), link({ m: P.next })) : P.period === "week" ? periodNav(P.label, link({ w: P.prev }), link({ w: P.next })) : P.period === "range" ? `<div class="period"><input type="date" data-from value="${esc(P.from)}"><span class="muted">to</span><input type="date" data-to value="${esc(P.to)}"></div>` : ""}
      <span class="spacer"></span>
      <div style="position:relative"><input class="input" data-cust placeholder="All customers" value="${esc(cust ? (state.customers.get(cust) || {}).name || "" : "")}" style="width:220px"></div>
      ${cust ? `<a class="btn sm ghost" href="${link({ cust: "" })}">Clear</a>` : ""}
      <input class="input" data-q placeholder="Search SO, DR, item, check no…" value="${esc(params.q || "")}" style="width:220px">
    </div>
    <div class="toolbar">
      <div class="chips">${[["all", "All"], ["unpaid", "Unpaid"], ["ready", "Ready to mark paid"], ["paid", "Paid"], ["cancelled", "Cancelled"], ["flagged", "Flagged"]].filter(([k]) => k !== "ready" || counts.ready).map(([k, l]) => `<a class="chip ${status === k || (k === "flagged" && status === "noproof") ? "on" : ""}" href="${link({ status: k === "all" ? "" : k })}">${k === "flagged" ? icon("flag") : ""}${l} <span class="count">${counts[k]}</span></a>`).join("")}</div>
      <span class="spacer"></span>
      ${isAdmin() ? `<a class="btn sm" href="#/reports${qs({ type: P.period === "week" ? "weekly" : "monthly", m: P.m, w: P.w })}">${icon("print")} Print</a>` : ""}
    </div>
    <div class="card">
      ${isAdmin() ? `<div class="so-sum">
        <div class="so-total">
          <span class="lbl">Total sales</span>
          <b>${esc(php0(s.sales))}</b>
          <span class="sub">${s.count} sales order${s.count === 1 ? "" : "s"}${s.bagTotal ? ` · ${esc(fmtNum(s.bagTotal))} bags of cement` : ""}</span>
        </div>
        <div class="so-split">
          <div class="so-bar" aria-hidden="true"><i class="p" style="width:${s.sales ? (s.paid / s.sales) * 100 : 0}%"></i><i class="u" style="width:${s.sales ? (s.unpaid / s.sales) * 100 : 0}%"></i></div>
          <div class="so-legend">
            <a class="paid" href="${link({ status: "paid" })}"><span><i class="dot"></i>Paid</span><b>${esc(php0(s.paid))}</b><small>${s.paidCount} SO${s.paidCount === 1 ? "" : "s"}${s.sales ? ` · ${Math.round((s.paid / s.sales) * 100)}%` : ""}</small></a>
            <a class="unpaid" href="${link({ status: "unpaid" })}"><span><i class="dot"></i>Unpaid</span><b>${esc(php0(s.unpaid))}</b><small>${s.unpaidCount} SO${s.unpaidCount === 1 ? "" : "s"}</small></a>
          </div>
        </div>
      </div>
      ${cementStrip(s.bags)}` : `<div class="card-b muted small">${s.count} sales order${s.count === 1 ? "" : "s"} here${state.dataWindow ? ` · showing everything unpaid plus the last ${state.dataWindow} days` : ""}</div>`}
      <div data-table>${orderTable(list.slice(0, LIMIT), { selectable: true, empty: status === "all" ? "Add the first sales order with the New sales order button." : "Try another filter." })}</div>
      ${list.length > LIMIT ? `<div class="card-b muted small">Showing the newest ${LIMIT} of ${list.length}. Narrow the period to see the rest.</div>` : ""}
    </div>
    <div class="bulkbar hidden" data-bulk></div>`;

  $$("[data-period] button", root).forEach((b) => b.addEventListener("click", () => {
    const k = b.dataset.k;
    if (k === "range") go(link({ period: "range", from: P.from || monthStart(thisMonth()), to: P.to || today(), m: "", w: "" }));
    else go(link({ period: k === "month" ? "" : k, m: "", w: "", from: "", to: "" }));
  }));
  const fromI = $("[data-from]", root), toI = $("[data-to]", root);
  if (fromI) [fromI, toI].forEach((i) => i.addEventListener("change", () => fromI.value && toI.value && go(link({ from: fromI.value, to: toI.value }))));
  const qi = $("[data-q]", root);
  let t;
  qi.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => { history.replaceState(null, "", link({ q: qi.value })); renderOrders(root, { ...params, q: qi.value }); const n = $("[data-q]", root); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); });
  attachCombo($("[data-cust]", root), { source: customerSource, onPick: (o) => go(link({ cust: o.value })) });

  const bulk = $("[data-bulk]", root);
  bindOrderTable(root, {
    onSelect: (ids) => {
      if (!ids.length) { bulk.classList.add("hidden"); return; }
      const sel = state.orders.filter((o) => ids.includes(o.id));
      const sum = sel.reduce((a, o) => a + o.total, 0);
      const custs = new Set(sel.map((o) => o.customerId));
      bulk.classList.remove("hidden");
      const without = sel.filter((o) => !payDetailsOk(o)).length;
      bulk.innerHTML = `<b>${ids.length} selected · ${esc(php(sum))}</b>${custs.size > 1 ? `<span class="small" style="color:#fbbf24">${custs.size} different customers</span>` : ""}<button class="btn sm" data-clear>Clear</button><button class="btn sm" data-detsel>Add payment details</button>${isAdmin() ? `<button class="btn paid" data-paysel ${without ? `disabled title="${without} selected SO${without === 1 ? " has" : "s have"} no payment details yet"` : ""}>${icon("check")} Mark paid</button>${without ? `<span class="small" style="color:#fbbf24">${without} without details</span>` : ""}` : ""}`;
      $("[data-clear]", bulk).addEventListener("click", () => { $$("[data-sel],[data-selall]", root).forEach((b) => (b.checked = false)); bulk.classList.add("hidden"); });
      $("[data-detsel]", bulk).addEventListener("click", () => openPayDialog(sel));
      const ps = $("[data-paysel]", bulk);
      if (ps) ps.addEventListener("click", () => markPaid(sel));
    },
  });
}
function matchesQuery(o, q) {
  if (custName(o).toUpperCase().includes(q)) return true;
  if ((o.dr || "").toUpperCase().includes(q) || (o.so || "").toUpperCase().includes(q)) return true;
  if ((o.notes || "").toUpperCase().includes(q)) return true;
  const p = o.payment || {};
  if ([p.checkNo, p.reference, p.details, p.bank].some((x) => x && String(x).toUpperCase().includes(q))) return true;
  return o.lines.some((l) => itemName(l).toUpperCase().includes(q));
}

// ================================================================== CUSTOMERS
export function renderCustomers(root, params) {
  const q = (params.q || "").toUpperCase();
  const admin = isAdmin();
  const sort = params.sort || (admin ? "ytd" : "name");
  const y = today().slice(0, 4), ytdEnd = today(), lyEnd = `${+y - 1}${today().slice(4)}`;
  const m = thisMonth();
  const rows = [...state.customers.values()].map((c) => {
    const os = state.orders.filter((o) => o.customerId === c.id);
    const L = os.filter(live);
    const sumIn = (a, b) => L.filter((o) => o.date >= a && o.date <= b).reduce((s, o) => s + o.total, 0);
    const bagsIn = (a, b) => L.filter((o) => o.date >= a && o.date <= b).reduce((s, o) => s + totalBags(o), 0);
    return {
      c, count: os.length, last: os.reduce((d, o) => (o.date > d ? o.date : d), ""),
      month: sumIn(monthStart(m), monthEnd(m)), ytd: sumIn(`${y}-01-01`, ytdEnd), ly: sumIn(`${+y - 1}-01-01`, lyEnd),
      bags: bagsIn(`${y}-01-01`, ytdEnd), lyBags: bagsIn(`${+y - 1}-01-01`, lyEnd),
      unpaid: os.reduce((s, o) => s + dueOf(o), 0),
    };
  }).filter((r) => !q || r.c.name.includes(q) || (r.c.area || "").toUpperCase().includes(q));
  const sorters = { ytd: (a, b) => b.ytd - a.ytd, name: (a, b) => (a.c.name > b.c.name ? 1 : -1), last: (a, b) => (b.last > a.last ? 1 : -1), unpaid: (a, b) => b.unpaid - a.unpaid, bags: (a, b) => b.bags - a.bags, month: (a, b) => b.month - a.month };
  rows.sort(sorters[sort] || sorters.ytd);
  const th = (k, l, cls = "") => `<th class="${cls}"><a href="#/customers${qs({ q: params.q, sort: k })}" style="text-decoration:none;${sort === k ? "color:var(--ink)" : ""}">${l}${sort === k ? " ↓" : ""}</a></th>`;
  root.innerHTML = `
    <div class="toolbar"><input class="input" data-q placeholder="Search customers…" value="${esc(params.q || "")}" style="max-width:320px"><span class="spacer"></span><button class="btn" data-new>${icon("plus")} Add customer</button></div>
    <div class="card"><div class="table-wrap"><table class="t cust-table">
      ${!admin ? `<thead><tr>${th("name", "Customer")}<th>Area</th>${th("last", "Last order")}${th("unpaid", "Unpaid balance", "num")}</tr></thead>
      <tbody>${rows.map((r) => `<tr class="click" data-c="${esc(r.c.id)}"><td class="cust">${esc(r.c.name)}</td><td class="muted">${esc(r.c.area || "")}</td><td>${r.last ? esc(fmtDate(r.last)) : "—"}</td><td class="num">${r.unpaid ? `<span class="pill unpaid">${esc(php0(r.unpaid))}</span>` : "—"}</td></tr>`).join("")}</tbody>` : `
      <thead><tr>${th("name", "Customer")}<th>Area</th>${th("last", "Last order")}${th("month", "This month", "num")}${th("ytd", `${y} to date`, "num")}<th class="num">${+y - 1} same period</th><th class="num">Change</th>${th("bags", "Cement bags " + y, "num")}${th("unpaid", "Unpaid", "num")}</tr></thead>
      <tbody>${rows.map((r) => { const d = pct(r.ytd, r.ly); return `<tr class="click" data-c="${esc(r.c.id)}"><td class="cust">${esc(r.c.name)}</td><td class="muted">${esc(r.c.area || "")}</td><td>${r.last ? esc(fmtDate(r.last)) : "—"}</td><td class="num">${r.month ? esc(php0(r.month)) : "—"}</td><td class="num" style="font-weight:700">${esc(php0(r.ytd))}</td><td class="num muted">${esc(php0(r.ly))}</td><td class="num">${d === null ? `<span class="delta up">new</span>` : `<span class="delta ${d > 0.005 ? "up" : d < -0.005 ? "down" : "flat"}">${d > 0 ? "▲" : d < 0 ? "▼" : ""} ${Math.abs(d * 100).toFixed(0)}%</span>`}</td><td class="num">${esc(fmtNum(r.bags))}</td><td class="num">${r.unpaid ? `<span class="pill unpaid">${esc(php0(r.unpaid))}</span>` : "—"}</td></tr>`; }).join("")}</tbody>`}
    </table></div></div>`;
  $$("[data-c]", root).forEach((tr) => tr.addEventListener("click", () => go("#/customer/" + tr.dataset.c)));
  const qi = $("[data-q]", root);
  let t; qi.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => { history.replaceState(null, "", "#/customers" + qs({ q: qi.value, sort: params.sort })); renderCustomers(root, { ...params, q: qi.value }); const n = $("[data-q]", root); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 200); });
  $("[data-new]", root).addEventListener("click", () => editCustomer(null));
}

export function editCustomer(c) {
  const { dlg, close } = openModal({
    title: c ? "Edit customer" : "Add customer",
    body: `<label class="field">Name<input class="input" name="name" value="${esc(c ? c.name : "")}" required></label>
      <div class="form-grid"><label class="field span2">Area / town<input class="input" name="area" value="${esc(c ? c.area : "")}" placeholder="e.g. Jaro, Leyte"></label><label class="field span2">Contact<input class="input" name="contact" value="${esc(c ? c.contact : "")}" placeholder="Name / phone"></label></div>
      <label class="field">Notes<textarea class="input" name="notes">${esc(c ? c.notes : "")}</textarea></label>
      ${c && c.aliases && c.aliases.length ? `<div class="muted small">Also known as: ${esc(c.aliases.join(", "))}</div>` : ""}
      ${c && isAdmin() ? `<details><summary class="small" style="cursor:pointer">Merge into another customer (admin)</summary><div class="toolbar" style="margin-top:8px"><div style="flex:1"><input class="input" data-into placeholder="Pick the customer to keep…"></div><button class="btn danger" data-merge disabled>Merge</button></div><div class="muted small">All of ${esc(c.name)}'s sales orders move to the customer you pick, and this name is kept as an alias.</div></details>` : ""}
      <div class="error-text" data-err></div>`,
    footer: `<span class="spacer"></span><button class="btn" data-close>Cancel</button><button class="btn primary" data-ok>Save</button>`,
  });
  let into = null;
  const intoI = $("[data-into]", dlg);
  if (intoI) attachCombo(intoI, { source: (q) => customerSource(q).filter((o) => o.value !== c.id), onPick: (o) => { into = o; intoI.value = o.label; $("[data-merge]", dlg).disabled = false; } });
  const mb = $("[data-merge]", dlg);
  mb && mb.addEventListener("click", async () => {
    if (!into) return;
    if (!(await confirmDialog({ title: "Merge customers?", message: `<p>Move every sales order of <b>${esc(c.name)}</b> to <b>${esc(into.label)}</b> and remove ${esc(c.name)} from the list?</p>`, ok: "Merge", kind: "danger solid" }))) return;
    try {
      const r = await api("POST", "customers/merge", { from: c.id, into: into.value });
      state.customers.delete(r.removed); upsertCustomer(r.customer); upsertOrders(r.orders);
      toast(`Merged into ${r.customer.name}`); close(); go("#/customer/" + r.customer.id);
    } catch (e) { $("[data-err]", dlg).textContent = e.message; }
  });
  $("[data-ok]", dlg).addEventListener("click", async () => {
    const body = { name: $("[name=name]", dlg).value, area: $("[name=area]", dlg).value, contact: $("[name=contact]", dlg).value, notes: $("[name=notes]", dlg).value };
    if (!body.name.trim()) { $("[data-err]", dlg).textContent = "Enter a name."; return; }
    try {
      const r = c ? await api("PUT", "customers/" + c.id, body) : await api("POST", "customers", body);
      upsertCustomer(r.customer); toast("Customer saved"); close();
      if (!c) go("#/customer/" + r.customer.id);
    } catch (e) { $("[data-err]", dlg).textContent = e.message; }
  });
  setTimeout(() => $("[name=name]", dlg).focus(), 20);
}

export function renderCustomer(root, id, params) {
  const c = state.customers.get(id);
  if (!c) { root.innerHTML = `<div class="empty"><b>Customer not found</b><a href="#/customers">Back to customers</a></div>`; return; }
  const os = state.orders.filter((o) => o.customerId === id);
  const y = (params.y && /^\d{4}$/.test(params.y)) ? params.y : today().slice(0, 4);
  const m = thisMonth();
  const capToday = (s) => (s > today() ? today() : s);
  const tdy = today();
  const S = (a, b) => summarize(os.filter((o) => o.date >= a && o.date <= b));
  const cm = S(monthStart(m), tdy), pm = S(monthStart(addMonths(m, -1)), `${addMonths(m, -1)}-${tdy.slice(8)}` > monthEnd(addMonths(m, -1)) ? monthEnd(addMonths(m, -1)) : `${addMonths(m, -1)}-${tdy.slice(8)}`);
  const cy = tdy.slice(0, 4);
  const ytd = S(`${cy}-01-01`, tdy), lytd = S(`${+cy - 1}-01-01`, `${+cy - 1}${tdy.slice(4)}`);
  const unpaid = os.filter((o) => o.status === "unpaid");
  const unpaidSum = unpaid.reduce((s, o) => s + dueOf(o), 0);
  const all = summarize(os);
  const first = os.reduce((d, o) => (!d || o.date < d ? o.date : d), "");

  root.innerHTML = `
    <div class="card card-b profile-h">
      <div class="avatar">${esc(initials(c.name))}</div>
      <div style="flex:1;min-width:200px"><h2>${esc(c.name)}</h2><div class="muted">${[c.area, c.contact].filter(Boolean).map(esc).join(" · ") || "No area or contact yet"}${first ? ` · customer since ${esc(fmtDate(first, { month: "short", year: "numeric" }))}` : ""}</div>${c.notes ? `<div class="small" style="margin-top:4px">${esc(c.notes)}</div>` : ""}</div>
      <button class="btn" data-edit>${icon("edit")} Edit</button>
      <a class="btn" href="#/reports${qs({ type: "statement", cust: id })}">${icon("print")} Statement</a>
      <button class="btn primary" data-newso>${icon("plus")} New SO</button>
    </div>
    ${!isAdmin() ? `<div class="grid g2">
      <div class="card kpi clickable" data-unpaid><div class="label"><span class="pill unpaid">UNPAID</span> balance</div><div class="value">${esc(php0(unpaidSum))}</div><div class="deltas"><span>${unpaid.length} SO${unpaid.length === 1 ? "" : "s"}${unpaid.length ? ` · oldest ${Math.max(0, daysBetween(unpaid.reduce((d, o) => (o.date < d ? o.date : d), tdy), tdy))} days` : ""}</span></div></div>
      <div class="card kpi"><div class="label">Last order</div><div class="value" style="font-size:22px">${os.length ? esc(fmtDate(os.reduce((d, o) => (o.date > d ? o.date : d), ""))) : "—"}</div><div class="deltas"><span>${c.area ? esc(c.area) : ""}</span></div></div>
    </div>` : `<div class="grid g4">
      <div class="card kpi"><div class="label">This month</div><div class="value">${esc(php0(cm.sales))}</div><div class="deltas">${deltaHtml(cm.sales, pm.sales, "vs last month (same days)")}</div></div>
      <div class="card kpi"><div class="label">${cy} to date</div><div class="value">${esc(php0(ytd.sales))}</div><div class="deltas">${deltaHtml(ytd.sales, lytd.sales, `vs ${+cy - 1} same period (${php0(lytd.sales)})`)}</div></div>
      <div class="card kpi"><div class="label">Cement bags ${cy} to date</div><div class="value">${esc(fmtNum(ytd.bagTotal))} <small>bags</small></div><div class="deltas">${deltaHtml(ytd.bagTotal, lytd.bagTotal, `vs ${+cy - 1} (${fmtNum(lytd.bagTotal)})`)}</div></div>
      <div class="card kpi clickable" data-unpaid><div class="label"><span class="pill unpaid">UNPAID</span></div><div class="value">${esc(php0(unpaidSum))}</div><div class="deltas"><span>${unpaid.length} SO${unpaid.length === 1 ? "" : "s"} · ${all.count} SOs all time · ${esc(php0(all.sales))}</span></div></div>
    </div>
    <div class="grid g2">
      <div class="card"><div class="card-h"><h3>Monthly purchases</h3><span class="muted small">last 12 months vs the year before</span><span class="spacer"></span><div data-leg></div></div><div class="card-b"><div data-chart></div></div></div>
      <div class="card"><div class="card-h"><h3>Cement by type</h3><span class="muted small">bags</span></div><div class="table-wrap" data-brands></div></div>
    </div>
    <div class="card"><div class="card-h"><h3>Top items (non-cement)</h3><span class="muted small">${esc(cy)} to date vs last year</span></div><div class="table-wrap" data-items></div></div>`}
    <div class="card"><div class="card-h"><h3>Sales orders</h3><span class="spacer"></span><div class="seg" data-years>${[...new Set(os.map((o) => o.date.slice(0, 4)).concat([cy]))].sort().reverse().map((yy) => `<button class="${yy === y ? "on" : ""}" data-y="${yy}">${yy}</button>`).join("")}</div></div><div data-orders></div></div>`;

  $("[data-edit]", root).addEventListener("click", () => editCustomer(c));
  $("[data-newso]", root).addEventListener("click", () => openOrderEditor(null, { customerId: id }));
  $("[data-unpaid]", root).addEventListener("click", () => go("#/orders" + qs({ period: "all", status: "unpaid", cust: id })));

  if (isAdmin()) {
  const months = Array.from({ length: 12 }, (_, i) => addMonths(m, i - 11));
  const salesOf = (ym) => S(monthStart(ym), monthEnd(ym)).sales;
  const s1 = { name: "This period", color: "var(--s1)", values: months.map(salesOf) };
  const s2 = { name: "Year before", color: "var(--prev)", values: months.map((ym) => salesOf(addMonths(ym, -12))) };
  barChart($("[data-chart]", root), { categories: months.map((ym) => MON[+ym.slice(5) - 1]), series: [s1, s2], format: php0, axisFormat: phpShort, title: (i) => `${monthLabel(months[i])} vs ${monthLabel(addMonths(months[i], -12), true)}`, height: 210, label: "Monthly purchases" });
  $("[data-leg]", root).innerHTML = legend([s1, s2]);

  const lmS = S(monthStart(addMonths(m, -1)), monthEnd(addMonths(m, -1)));
  const cmFull = S(monthStart(m), monthEnd(m));
  const bl = brandsUsed(os).filter((b) => all.bags[b]);
  $("[data-brands]", root).innerHTML = bl.length ? `<table class="t"><thead><tr><th>Type</th><th class="num">This month</th><th class="num">Last month</th><th class="num">${cy} YTD</th><th class="num">${+cy - 1} YTD</th><th class="num">Change</th></tr></thead><tbody>${bl.map((b) => { const d = pct(ytd.bags[b] || 0, lytd.bags[b] || 0); return `<tr><td style="white-space:nowrap"><i class="dot" style="background:${brandColor(b)}"></i><b>${esc(b)}</b>${brandName(b) !== b ? ` <span class="muted small">${esc(brandName(b))}</span>` : ""}</td><td class="num">${esc(fmtNum(cmFull.bags[b] || 0))}</td><td class="num">${esc(fmtNum(lmS.bags[b] || 0))}</td><td class="num" style="font-weight:700">${esc(fmtNum(ytd.bags[b] || 0))}</td><td class="num muted">${esc(fmtNum(lytd.bags[b] || 0))}</td><td class="num">${d === null ? '<span class="delta up">new</span>' : `<span class="delta ${d > 0.005 ? "up" : d < -0.005 ? "down" : "flat"}">${d > 0 ? "▲" : d < 0 ? "▼" : ""} ${Math.abs(d * 100).toFixed(0)}%</span>`}</td></tr>`; }).join("")}</tbody><tfoot><tr><td>Total</td><td class="num">${esc(fmtNum(cmFull.bagTotal))}</td><td class="num">${esc(fmtNum(lmS.bagTotal))}</td><td class="num">${esc(fmtNum(ytd.bagTotal))}</td><td class="num">${esc(fmtNum(lytd.bagTotal))}</td><td></td></tr></tfoot></table>` : `<div class="empty">No cement orders.</div>`;

  const itemAgg = (a, b) => { const mp = new Map(); for (const o of os) if (live(o) && o.date >= a && o.date <= b) for (const l of o.lines) if (!isCementLine(l) && l.cat !== "adj") { const k = l.itemId || l.item; const r = mp.get(k) || { name: itemName(l), qty: 0, amount: 0, unit: l.unit, last: "", price: 0 }; r.qty += l.qty; r.amount += l.amount; if (o.date >= r.last) { r.last = o.date; r.price = l.price; } mp.set(k, r); } return mp; };
  const ti = itemAgg(`${cy}-01-01`, tdy), li = itemAgg(`${+cy - 1}-01-01`, `${+cy - 1}${tdy.slice(4)}`);
  const top = [...ti.entries()].sort((a, b) => b[1].amount - a[1].amount).slice(0, 12);
  $("[data-items]", root).innerHTML = top.length ? `<table class="t"><thead><tr><th>Item</th><th class="num">Qty ${cy}</th><th class="num">Qty ${+cy - 1} same period</th><th class="num">Amount ${cy}</th><th class="num">Last price</th><th>Last bought</th></tr></thead><tbody>${top.map(([k, r]) => `<tr><td><b>${esc(r.name)}</b></td><td class="num">${esc(fmtNum(r.qty))}${r.unit ? " " + esc(r.unit) : ""}</td><td class="num muted">${esc(fmtNum((li.get(k) || {}).qty || 0))}</td><td class="num">${esc(php0(r.amount))}</td><td class="num">${esc(php(r.price))}</td><td>${esc(fmtDate(r.last))}</td></tr>`).join("")}</tbody></table>` : `<div class="empty">No other items bought this year.</div>`;

  }
  const drawOrders = (yy) => {
    const list = os.filter((o) => o.date.startsWith(yy)).sort((a, b) => (b.date > a.date ? 1 : -1));
    const el = $("[data-orders]", root);
    el.innerHTML = orderTable(list, { showCustomer: false, empty: `No sales orders in ${yy}.` });
    bindOrderTable(el);
  };
  $$("[data-years] button", root).forEach((b) => b.addEventListener("click", () => { $$("[data-years] button", root).forEach((x) => x.classList.toggle("on", x === b)); drawOrders(b.dataset.y); }));
  drawOrders(y);
}

// ================================================================== ITEMS
export function renderItems(root, params) {
  const cat = params.cat || "all";
  const q = (params.q || "").toUpperCase();
  const usage = itemUsage();
  const list = [...state.items.values()].filter((i) => (cat === "all" || i.category === cat) && (!q || i.name.includes(q) || (i.aliases || []).some((a) => a.includes(q))))
    .map((i) => ({ i, u: usage.get(i.id) || { uses: 0, qtyYear: 0, last: "", lastPrice: 0 } }))
    .sort((a, b) => b.u.uses - a.u.uses || (a.i.name > b.i.name ? 1 : -1));
  const counts = { all: state.items.size, cement: [...state.items.values()].filter((i) => i.category === "cement").length };
  counts.other = counts.all - counts.cement;
  root.innerHTML = `
    <div class="toolbar">
      <div class="chips">${[["all", "All items"], ["cement", "Cement"], ["other", "Other items"]].map(([k, l]) => `<a class="chip ${cat === k ? "on" : ""}" href="#/items${qs({ cat: k === "all" ? "" : k, q: params.q })}">${l} <span class="count">${counts[k]}</span></a>`).join("")}</div>
      <span class="spacer"></span>
      <input class="input" data-q placeholder="Search items…" value="${esc(params.q || "")}" style="width:240px">
    </div>
    <div class="muted small">Items are remembered automatically the first time they're used on a sales order. Merge spelling variants (like "RSB10" and "RSB 10MM") so their history adds up.</div>
    <div class="card"><div class="table-wrap"><table class="t">
      <thead><tr>${isAdmin() ? '<th class="check"></th>' : ""}<th>Item</th><th>Type</th><th>Unit</th><th class="num">Times used</th>${isAdmin() ? '<th class="num">Qty this year</th>' : ""}<th class="num">Last price</th><th>Last sold</th></tr></thead>
      <tbody>${list.slice(0, 600).map(({ i, u }) => `<tr class="click" data-i="${esc(i.id)}">${isAdmin() ? `<td class="check"><input type="checkbox" data-sel="${esc(i.id)}"></td>` : ""}<td><b>${i.category === "cement" ? `<i class="dot" style="background:${brandColor(i.name)}"></i>` : ""}${esc(i.name)}</b>${i.hidden ? ' <span class="pill soft">hidden</span>' : ""}${i.aliases && i.aliases.length ? `<div class="muted small">aka ${esc(i.aliases.slice(0, 4).join(", "))}${i.aliases.length > 4 ? "…" : ""}</div>` : ""}</td><td>${i.category === "cement" ? '<span class="pill soft">Cement</span>' : '<span class="muted">Other</span>'}</td><td>${esc(i.unit || "")}</td><td class="num">${u.uses}</td>${isAdmin() ? `<td class="num">${u.qtyYear ? esc(fmtNum(u.qtyYear)) : "—"}</td>` : ""}<td class="num">${u.lastPrice ? esc(php(u.lastPrice)) : "—"}</td><td>${u.last ? esc(fmtDate(u.last)) : "—"}</td></tr>`).join("")}</tbody>
    </table></div></div>
    <div class="bulkbar hidden" data-bulk></div>`;
  const qi = $("[data-q]", root);
  let t; qi.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => { history.replaceState(null, "", "#/items" + qs({ cat: params.cat, q: qi.value })); renderItems(root, { ...params, q: qi.value }); const n = $("[data-q]", root); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 200); });
  $$("tr[data-i]", root).forEach((tr) => tr.addEventListener("click", (e) => { if (e.target.closest("input")) return; editItem(state.items.get(tr.dataset.i)); }));
  const bulk = $("[data-bulk]", root);
  $$("[data-sel]", root).forEach((b) => b.addEventListener("change", () => {
    const ids = $$("[data-sel]", root).filter((x) => x.checked).map((x) => x.dataset.sel);
    if (ids.length < 2) { bulk.classList.add("hidden"); return; }
    bulk.classList.remove("hidden");
    bulk.innerHTML = `<b>${ids.length} items selected</b><button class="btn paid" data-merge>Merge into one…</button>`;
    $("[data-merge]", bulk).addEventListener("click", () => mergeItems(ids));
  }));
}
function mergeItems(ids) {
  const items = ids.map((id) => state.items.get(id));
  const usage = itemUsage();
  const best = items.slice().sort((a, b) => ((usage.get(b.id) || {}).uses || 0) - ((usage.get(a.id) || {}).uses || 0))[0];
  const { dlg, close } = openModal({
    title: "Merge items",
    body: `<p>Keep one name. Every sales order line using the others will switch to it, and the old spellings are kept as aliases so typing them still finds the item.</p>
      <div class="list">${items.map((i) => `<label class="list-row" style="cursor:pointer"><input type="radio" name="keep" value="${esc(i.id)}" ${i.id === best.id ? "checked" : ""}><div class="grow"><b>${esc(i.name)}</b><div class="muted small">${(usage.get(i.id) || {}).uses || 0} uses · ${i.category}</div></div></label>`).join("")}</div><div class="error-text" data-err></div>`,
    footer: `<span class="spacer"></span><button class="btn" data-close>Cancel</button><button class="btn primary" data-ok>Merge</button>`,
  });
  $("[data-ok]", dlg).addEventListener("click", async () => {
    const into = $("[name=keep]:checked", dlg).value;
    try {
      const r = await api("POST", "items/merge", { from: ids.filter((x) => x !== into), into });
      r.removed.forEach((x) => state.items.delete(x)); upsertItem(r.item); upsertOrders(r.orders);
      toast(`Merged into ${r.item.name}`); close();
    } catch (e) { $("[data-err]", dlg).textContent = e.message; }
  });
}
function editItem(i) {
  const { dlg, close } = openModal({
    title: "Edit item",
    body: `<label class="field">Name<input class="input" name="name" value="${esc(i.name)}"></label>
      <div class="form-grid"><label class="field span2">Type<select class="input" name="category"><option value="other" ${i.category !== "cement" ? "selected" : ""}>Other item</option><option value="cement" ${i.category === "cement" ? "selected" : ""}>Cement (counted in bags)</option></select></label><label class="field span2">Unit<input class="input" name="unit" value="${esc(i.unit || "")}" placeholder="bag, pc, roll, box…"></label></div>
      <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="hidden" ${i.hidden ? "checked" : ""}> Hide from suggestions (old spelling, not sold anymore)</label>
      <div class="error-text" data-err></div>`,
    footer: `<span class="spacer"></span><button class="btn" data-close>Cancel</button><button class="btn primary" data-ok>Save</button>`,
  });
  $("[data-ok]", dlg).addEventListener("click", async () => {
    try {
      const r = await api("PUT", "items/" + i.id, { name: $("[name=name]", dlg).value, category: $("[name=category]", dlg).value, unit: $("[name=unit]", dlg).value, hidden: $("[name=hidden]", dlg).checked });
      upsertItem(r.item); toast("Item saved"); close();
    } catch (e) { $("[data-err]", dlg).textContent = e.message; }
  });
}

// ================================================================== SETTINGS
export function renderSettings(root) {
  const admin = isAdmin();
  root.innerHTML = `
    <div class="grid g2" style="align-items:start">
      <div class="grid">
        <div class="card"><div class="card-h"><h3>My account</h3></div><div class="card-b" style="display:grid;gap:12px">
          <div><b>${esc(state.me.name)}</b> <span class="muted">· ${esc(state.me.username)} · ${esc(state.me.role)}</span></div>
          <div class="form-grid"><label class="field span2">Current password<input class="input" type="password" name="cur" autocomplete="current-password"></label><label class="field span2">New password <span class="hint">(8+ characters)</span><input class="input" type="password" name="new" autocomplete="new-password"></label></div>
          <div class="toolbar"><button class="btn" data-pw>Change password</button><span class="error-text" data-pwerr></span></div>
        </div></div>
        ${admin ? `<div class="card"><div class="card-h"><h3>Cement brands</h3><span class="muted small">column order on lists and printouts</span></div><div class="card-b" data-brands></div></div>` : ""}
        ${state.sheetSync ? `<div class="card"><div class="card-h"><h3>Google Sheet sync</h3><span class="muted small">NORTHERN SUMMARY → this app</span></div><div class="card-b" style="display:grid;gap:10px">
          <div class="small">While the team still works in the sheet, each month tab is copied here: new rows are added, changed rows updated, deleted rows removed. SO numbers, approvals, payment details and an admin's "paid" entered here are kept. Last sync <b>${esc(timeAgo(state.sheetSync.lastAt))}</b> (${esc(fmtDateTime(state.sheetSync.lastAt))}).</div>
          <div class="table-wrap"><table class="t"><thead><tr><th>Tab</th><th class="num">Rows</th><th>Last change</th><th>Synced</th></tr></thead><tbody>${Object.entries(state.sheetSync.tabs || {}).sort((a, b) => (a[1].at < b[1].at ? 1 : -1)).map(([t, x]) => `<tr><td>${esc(t)}</td><td class="num">${x.rows}</td><td class="small">${x.added || x.updated || x.removed ? `${x.added} new · ${x.updated} changed · ${x.removed} removed` : "no changes"}${x.keptRemoval ? ` <span class="pill flag">${x.keptRemoval} missing rows kept</span>` : ""}</td><td class="small muted">${esc(timeAgo(x.at))}</td></tr>`).join("")}</tbody></table></div>
        </div></div>` : ""}
        ${admin ? `<div class="card"><div class="card-h"><h3>Backup</h3></div><div class="card-b toolbar"><button class="btn" data-json>${icon("download")} Full backup (JSON)</button><button class="btn" data-csv>${icon("download")} Sales orders (CSV for Excel)</button></div></div>` : ""}
      </div>
      ${admin ? `<div class="grid">
        <div class="card"><div class="card-h"><h3>Users</h3><span class="spacer"></span><button class="btn sm" data-adduser>${icon("plus")} Add user</button></div><div data-users></div>
          <div class="card-b muted small"><b>Admin</b>: everything, including marking paid, cancelling, deleting, merging and managing users. <b>Manager</b>: add and edit unpaid sales orders, customers and items, enter payment details (check no., receipt, reference), view and print everything. Can't mark paid: an admin marks an SO paid once its payment details are in.</div></div>
        <div class="card"><div class="card-h"><h3>Activity</h3><span class="spacer"></span><input class="input" type="month" data-logm value="${thisMonth()}" style="width:170px;height:32px"></div><div class="list" data-log style="max-height:520px;overflow:auto"></div></div>
      </div>` : ""}
    </div>`;
  $("[data-pw]", root).addEventListener("click", async () => {
    const err = $("[data-pwerr]", root); err.textContent = "";
    try { const r = await api("POST", "me/password", { current: $("[name=cur]", root).value, password: $("[name=new]", root).value }); auth.token = r.token; toast("Password changed"); $("[name=cur]", root).value = ""; $("[name=new]", root).value = ""; }
    catch (e) { err.textContent = e.message; }
  });
  if (!admin) return;
  drawUsers($("[data-users]", root));
  drawBrands($("[data-brands]", root));
  const lm = $("[data-logm]", root);
  const drawLog = async () => {
    const el = $("[data-log]", root); el.innerHTML = `<div class="empty">Loading…</div>`;
    try {
      const r = await api("GET", "log?month=" + lm.value);
      el.innerHTML = r.entries.map((e) => `<div class="list-row" style="cursor:default"><div class="avatar" style="width:28px;height:28px;font-size:11px">${esc(initials(e.byName))}</div><div class="grow"><div>${esc(e.summary)}</div><div class="muted small">${esc(e.byName)} · ${esc(fmtDateTime(e.at))}</div></div></div>`).join("") || `<div class="empty">No activity this month.</div>`;
    } catch (e) { el.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  };
  lm.addEventListener("change", drawLog); drawLog();
  $("[data-adduser]", root).addEventListener("click", () => editUser(null, () => drawUsers($("[data-users]", root))));
  $("[data-json]", root).addEventListener("click", () => download(`northern-backup-${today()}.json`, JSON.stringify({ exportedAt: new Date().toISOString(), settings: state.settings, customers: [...state.customers.values()], items: [...state.items.values()], orders: state.orders }, null, 1), "application/json"));
  $("[data-csv]", root).addEventListener("click", () => {
    const bl = brands().map((b) => b.code);
    const rows = [["Date", "Customer", "SO", "DR", "Items", ...bl, "Amount", "Status", "Payment method", "Bank", "Check / reference", "Check date", "Received", "Notes"]];
    for (const o of state.orders.slice().sort((a, b) => (a.date > b.date ? 1 : -1))) {
      const b = bagsOf(o); const p = o.payment || {};
      rows.push([o.date, custName(o), o.so || "", o.dr, o.lines.filter((l) => !isCementLine(l)).map((l) => `${itemName(l)} x${l.qty}`).join("; "), ...bl.map((k) => b[k] || ""), o.total, o.status, p.method || "", p.bank || "", p.checkNo || p.reference || p.details || "", p.checkDate || "", p.receivedDate || "", o.notes || ""]);
    }
    download(`northern-sales-orders-${today()}.csv`, rows.map((r) => r.map((v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(",")).join("\n"), "text/csv");
  });
}
function download(name, text, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + text], { type }));
  a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function drawUsers(el) {
  el.innerHTML = `<table class="t"><thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Last sign-in</th><th></th></tr></thead><tbody>${state.users.map((u) => `<tr><td><b>${esc(u.name)}</b>${u.active ? "" : ' <span class="pill cancelled">disabled</span>'}</td><td>${esc(u.username)}</td><td><span class="pill ${u.role === "admin" ? "paid" : "soft"}">${esc(u.role)}</span></td><td class="muted">${u.lastLoginAt ? esc(fmtDateTime(u.lastLoginAt)) : "never"}</td><td><button class="btn sm" data-u="${esc(u.username)}">Edit</button></td></tr>`).join("")}</tbody></table>`;
  $$("[data-u]", el).forEach((b) => b.addEventListener("click", () => editUser(state.users.find((u) => u.username === b.dataset.u), () => drawUsers(el))));
}
function editUser(u, done) {
  const self = u && u.username === state.me.username;
  const { dlg, close } = openModal({
    title: u ? `Edit ${esc(u.name)}` : "Add user",
    body: `<div class="form-grid">
        <label class="field span2">Full name<input class="input" name="name" value="${esc(u ? u.name : "")}" placeholder="e.g. Rodolf"></label>
        <label class="field span2">Username<input class="input" name="username" value="${esc(u ? u.username : "")}" ${u ? "readonly" : ""} placeholder="lowercase, no spaces" autocapitalize="off"></label>
        <label class="field span2">Role<select class="input" name="role" ${self ? "disabled" : ""}><option value="manager" ${!u || u.role === "manager" ? "selected" : ""}>Manager</option><option value="admin" ${u && u.role === "admin" ? "selected" : ""}>Admin</option></select></label>
        <label class="field span2">${u ? "New password (leave blank to keep)" : "Password (8+ characters)"}<input class="input" type="password" name="password" autocomplete="new-password"></label>
      </div>
      ${u && !self ? `<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="active" ${u.active ? "checked" : ""}> Account active (unticking signs them out)</label>` : ""}
      <div class="muted small">Give them the username and password in person. Changing a password signs that person out everywhere.</div>
      <div class="error-text" data-err></div>`,
    footer: `<span class="spacer"></span><button class="btn" data-close>Cancel</button><button class="btn primary" data-ok>Save</button>`,
  });
  $("[data-ok]", dlg).addEventListener("click", async () => {
    const v = (n) => { const e = $(`[name=${n}]`, dlg); return e ? (e.type === "checkbox" ? e.checked : e.value) : undefined; };
    try {
      const body = { name: v("name"), role: self ? undefined : v("role"), password: v("password") || undefined, active: u && !self ? v("active") : undefined };
      const r = u ? await api("PUT", "users/" + u.username, body) : await api("POST", "users", { ...body, username: v("username") });
      const i = state.users.findIndex((x) => x.username === r.user.username);
      if (i >= 0) state.users[i] = r.user; else state.users.push(r.user);
      toast("User saved"); close(); done();
    } catch (e) { $("[data-err]", dlg).textContent = e.message; }
  });
}
function drawBrands(el) {
  const list = brands().map((b) => ({ ...b }));
  const draw = () => {
    el.innerHTML = `<div class="list">${list.map((b, i) => `<div class="list-row" style="cursor:default;align-items:center;padding:8px 0"><i class="dot" style="background:var(--s${(i % 8) + 1});width:12px;height:12px"></i><b style="width:60px">${esc(b.code)}</b><input class="input" data-n="${i}" value="${esc(b.name)}" placeholder="Full name" style="height:32px;flex:1"><label class="small" style="display:flex;gap:6px;align-items:center;white-space:nowrap"><input type="checkbox" data-a="${i}" ${b.active !== false ? "checked" : ""}> show column</label><button class="btn ghost icon sm" data-up="${i}" ${i === 0 ? "disabled" : ""}>↑</button><button class="btn ghost icon sm" data-dn="${i}" ${i === list.length - 1 ? "disabled" : ""}>↓</button></div>`).join("")}</div>
      <div class="toolbar" style="margin-top:10px"><input class="input" data-newcode placeholder="New brand code, e.g. APO" style="width:200px;height:34px"><button class="btn sm" data-addb>Add brand</button><span class="spacer"></span><button class="btn primary sm" data-saveb>Save brands</button></div>
      <div class="muted small" style="margin-top:6px">Hidden brands still appear on lists when an order has them. Each brand keeps its color.</div>`;
    $$("[data-n]", el).forEach((x) => x.addEventListener("input", () => (list[+x.dataset.n].name = x.value)));
    $$("[data-a]", el).forEach((x) => x.addEventListener("change", () => (list[+x.dataset.a].active = x.checked)));
    $$("[data-up]", el).forEach((x) => x.addEventListener("click", () => { const i = +x.dataset.up; [list[i - 1], list[i]] = [list[i], list[i - 1]]; draw(); }));
    $$("[data-dn]", el).forEach((x) => x.addEventListener("click", () => { const i = +x.dataset.dn; [list[i + 1], list[i]] = [list[i], list[i + 1]]; draw(); }));
    $("[data-addb]", el).addEventListener("click", () => { const c = $("[data-newcode]", el).value.trim().toUpperCase(); if (c && !list.some((b) => b.code === c)) { list.push({ code: c, name: c, active: true }); draw(); } });
    $("[data-saveb]", el).addEventListener("click", async () => {
      try {
        const r = await api("PUT", "settings", { ...state.settings, cementBrands: list });
        state.settings = r.settings;
        for (const b of list) if (![...state.items.values()].some((i) => i.name === b.code)) {
          const it = await api("POST", "items", { name: b.code, category: "cement", unit: "bag" }); upsertItem(it.item);
        }
        toast("Brands saved"); loadData();
      } catch (e) { toast(e.message, "err"); }
    });
  };
  draw();
}
