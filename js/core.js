// Core: API client, shared state, formatting, date helpers, derived stats.

// ------------------------------------------------------------------ html
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export function html(strings, ...vals) {
  let out = "";
  strings.forEach((s, i) => {
    out += s;
    if (i < vals.length) {
      const v = vals[i];
      if (v == null || v === false) return;
      if (Array.isArray(v)) out += v.join("");
      else if (v && v.__raw) out += v.__raw;
      else out += esc(v);
    }
  });
  return { __raw: out, toString() { return out; } };
}
export const raw = (s) => ({ __raw: String(s), toString() { return String(s); } });
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ------------------------------------------------------------------ format
const peso = new Intl.NumberFormat("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const peso0 = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 0 });
const numf = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 2 });
export const php = (n) => "₱" + peso.format(n || 0);
export const php0 = (n) => "₱" + peso0.format(Math.round(n || 0));
export const phpShort = (n) => {
  const a = Math.abs(n || 0);
  if (a >= 1e6) return "₱" + (n / 1e6).toFixed(a >= 1e7 ? 1 : 2).replace(/\.0+$/, "") + "M";
  if (a >= 1e3) return "₱" + Math.round(n / 1e3) + "K";
  return "₱" + Math.round(n || 0);
};
export const fmtNum = (n) => numf.format(n || 0);
export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const MON = MONTHS.map((m) => m.slice(0, 3));

// dates are plain "YYYY-MM-DD" strings in local business time
export const pad = (n) => String(n).padStart(2, "0");
export const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => toISO(new Date());
export const parseISO = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = parseISO(s); d.setDate(d.getDate() + n); return toISO(d); };
export const monthKey = (s) => s.slice(0, 7);
export const thisMonth = () => today().slice(0, 7);
export const addMonths = (ym, n) => { const [y, m] = ym.split("-").map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
export const monthLabel = (ym, short) => { const [y, m] = ym.split("-").map(Number); return `${(short ? MON : MONTHS)[m - 1]} ${y}`; };
export const monthStart = (ym) => ym + "-01";
export const monthEnd = (ym) => { const [y, m] = ym.split("-").map(Number); return `${ym}-${pad(new Date(y, m, 0).getDate())}`; };
export const weekStart = (s) => { const d = parseISO(s); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return toISO(d); }; // Monday
export const fmtDate = (s, opts) => { if (!s) return ""; const d = parseISO(s); return d.toLocaleDateString("en-PH", opts || { month: "short", day: "numeric", year: "numeric" }); };
export const fmtDateShort = (s) => fmtDate(s, { month: "short", day: "numeric" });
export const fmtDay = (s) => fmtDate(s, { weekday: "short", month: "short", day: "numeric" });
export const daysBetween = (a, b) => Math.round((parseISO(b) - parseISO(a)) / 864e5);
export const fmtDateTime = (iso) => iso ? new Date(iso).toLocaleString("en-PH", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "";
export const rangeLabel = (from, to) => {
  if (!from && !to) return "All time";
  if (from.slice(0, 7) === to.slice(0, 7) && from.endsWith("-01") && to === monthEnd(from.slice(0, 7))) return monthLabel(from.slice(0, 7));
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  return `${fmtDate(from, sameYear ? { month: "short", day: "numeric" } : undefined)} – ${fmtDate(to)}`;
};

export function pct(cur, prev) {
  if (!prev) return cur ? null : 0;
  return (cur - prev) / Math.abs(prev);
}
export function deltaHtml(cur, prev, label) {
  const p = pct(cur, prev);
  if (p === null) return html`<span><span class="delta up">new</span> ${label}</span>`;
  const cls = Math.abs(p) < 0.005 ? "flat" : p > 0 ? "up" : "down";
  const arrow = cls === "flat" ? "→" : p > 0 ? "▲" : "▼";
  return html`<span><span class="delta ${cls}">${arrow} ${Math.abs(p * 100).toFixed(Math.abs(p) < 0.1 ? 1 : 0)}%</span> ${label}</span>`;
}

// ------------------------------------------------------------------ api
const TOKEN_KEY = "northern.token";
export const auth = {
  get token() { return localStorage.getItem(TOKEN_KEY); },
  set token(t) { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); },
};
export class ApiError extends Error {
  constructor(status, body) { super(body.error || "Request failed"); this.status = status; this.body = body; }
}
export async function api(method, path, body) {
  const res = await fetch("/api/" + path, {
    method,
    headers: { "content-type": "application/json", ...(auth.token ? { authorization: "Bearer " + auth.token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = {};
  try { data = await res.json(); } catch { data = { error: "The server did not respond properly. Check your connection." }; }
  if (!res.ok) {
    if (res.status === 401 && auth.token && path !== "login") { auth.token = null; location.hash = "#/"; location.reload(); }
    throw new ApiError(res.status, data);
  }
  return data;
}

// ------------------------------------------------------------------ state
export const state = {
  me: null, settings: null, users: [],
  orders: [], customers: new Map(), items: new Map(),
  loadedAt: 0,
  listeners: new Set(),
};
export const isAdmin = () => state.me && state.me.role === "admin";
export function onChange(fn) { state.listeners.add(fn); return () => state.listeners.delete(fn); }
export function changed() { derived.clear(); for (const fn of state.listeners) fn(); }

export async function loadData() {
  const d = await api("GET", "data");
  state.me = d.me;
  state.settings = d.settings;
  state.users = d.users || [];
  state.sheetSync = d.sheetSync || null;
  state.dataWindow = d.dataWindow || 0; // managers get unpaid SOs plus this many recent days
  state.orders = d.orders;
  state.customers = new Map(d.customers.map((c) => [c.id, c]));
  state.items = new Map(d.items.map((i) => [i.id, i]));
  state.loadedAt = Date.now();
  changed();
}
export function upsertOrders(list) {
  const byId = new Map(state.orders.map((o) => [o.id, o]));
  for (const o of list) byId.set(o.id, o);
  state.orders = [...byId.values()];
  changed();
}
// "5 min ago", "2 h ago", "3 days ago"
export function timeAgo(iso) {
  if (!iso) return "";
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 90) return "just now";
  if (s < 3600) return Math.round(s / 60) + " min ago";
  if (s < 86400 * 1.5) return Math.round(s / 3600) + " h ago";
  return Math.round(s / 86400) + " days ago";
}
export function removeOrder(id) { state.orders = state.orders.filter((o) => o.id !== id); changed(); }
export function upsertCustomer(c) { state.customers.set(c.id, c); changed(); }
export function upsertItem(i) { state.items.set(i.id, i); changed(); }

// ------------------------------------------------------------------ derived
const derived = new Map();
const memo = (key, fn) => { if (!derived.has(key)) derived.set(key, fn()); return derived.get(key); };

export const custName = (o) => (state.customers.get(o.customerId) || {}).name || o.customerName || "—";
export const itemName = (l) => (l.itemId && (state.items.get(l.itemId) || {}).name) || l.item;
export const live = (o) => o.status !== "cancelled";

export function brands() {
  return (state.settings && state.settings.cementBrands) || [];
}
export function brandColor(code) {
  const i = brands().findIndex((b) => b.code === code);
  return `var(--s${(i < 0 ? 7 : i % 8) + 1})`;
}
export const brandName = (code) => { const b = brands().find((x) => x.code === code); return b ? b.name : code; };
export function isCementLine(l) {
  if (l.cat === "cement") return true;
  const it = l.itemId && state.items.get(l.itemId);
  return !!(it && it.category === "cement");
}
export function bagsOf(o) {
  const out = {};
  for (const l of o.lines) if (isCementLine(l)) { const k = itemName(l); out[k] = (out[k] || 0) + l.qty; }
  return out;
}
export const totalBags = (o) => Object.values(bagsOf(o)).reduce((a, b) => a + b, 0);

export function inRange(o, from, to) { return (!from || o.date >= from) && (!to || o.date <= to); }
export function ordersIn(from, to, filter) { return state.orders.filter((o) => inRange(o, from, to) && (!filter || filter(o))); }

export function summarize(list) {
  const s = { count: 0, sales: 0, paid: 0, unpaid: 0, cancelled: 0, bags: {}, bagTotal: 0, paidCount: 0, unpaidCount: 0 };
  for (const o of list) {
    if (!live(o)) { s.cancelled++; continue; }
    s.count++;
    s.sales += o.total;
    if (o.status === "paid") { s.paid += o.total; s.paidCount++; } else { s.unpaid += balanceOf(o); s.unpaidCount++; }
    const b = bagsOf(o);
    for (const k in b) { s.bags[k] = (s.bags[k] || 0) + b[k]; s.bagTotal += b[k]; }
  }
  return s;
}

export function brandsUsed(list) {
  const set = new Set();
  for (const o of list) for (const k in bagsOf(o)) set.add(k);
  const order = brands().map((b) => b.code);
  const active = brands().filter((b) => b.active !== false).map((b) => b.code);
  return [...new Set([...active, ...set])].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
}

export function hasProof(o) {
  const p = o.payment || {};
  return !!(p.checkNo || p.reference || (p.details && p.details.replace(/[\s\-/]/g, "").length > 1));
}
// Details good enough to mark paid (same rule as the server): check no., receipt / reference,
// or sheet text with a check / reference number (4+ digits) or CASH. "ON HOLD" doesn't count.
export function payDetailsOk(o) {
  const p = o.payment || {};
  return !!(p.checkNo || p.reference || (p.details && /\d{4,}|\bCASH\b/i.test(String(p.details))));
}
// unpaid, details are in: waiting for an admin to mark it paid
export const readyToPay = (o) => o.status === "unpaid" && payDetailsOk(o);
// ---- short payments (same rule as the server)
export const SHORT_REASONS = { ewt: "Withholding tax deducted", discount: "Discount given", returns: "Returned items deducted", other: "Other" };
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
export const partialSum = (o) => r2((o.partials || []).reduce((s, p) => s + (Number(p.amount) || 0), 0));
// what is still owed on an SO (total less part payments already recorded)
export const balanceOf = (o) => r2(o.total - partialSum(o));
// amount still owed on an unpaid SO; 0 once paid or cancelled
export const dueOf = (o) => (o.status === "unpaid" ? balanceOf(o) : 0);
// How short the payment details are: { short, received, total, count } or null when covered / unknown.
export function shortOf(o) {
  const p = o.payment || {};
  const ids = p.batch && Array.isArray(p.batch.ids) && p.batch.ids.length > 1 ? p.batch.ids : null;
  if (ids) {
    if (p.batch.checkAmount == null) return null;
    const key = ids.join(",");
    const members = ids.map((id) => state.orders.find((x) => x.id === id)).filter((x) => x && x.status !== "cancelled" && x.payment && x.payment.batch && (x.payment.batch.ids || []).join(",") === key);
    const total = r2(members.reduce((s, x) => s + x.total, 0));
    const received = r2(p.batch.checkAmount + members.reduce((s, x) => s + partialSum(x), 0));
    return total - received > 1 ? { short: r2(total - received), received, total, count: members.length } : null;
  }
  if (p.amount == null) return null;
  const received = r2(p.amount + partialSum(o));
  return o.total - received > 1 ? { short: r2(o.total - received), received, total: o.total, count: 1 } : null;
}
// paid with no proof and not yet approved by an admin
export const needsProof = (o) => o.status === "paid" && !hasProof(o) && !o.proofApproved;
export function proofText(o) {
  const p = o.payment || {};
  if (p.method === "check" && p.checkNo) return `${p.bank ? p.bank + " " : ""}#${p.checkNo}${p.checkDate ? " · dated " + fmtDate(p.checkDate, { month: "numeric", day: "numeric", year: "2-digit" }) : ""}`;
  if (p.method === "cash" && p.reference) return `Cash · ${p.reference}`;
  if (p.method === "online" && p.reference) return `${p.bank ? p.bank + " " : ""}online · ${p.reference}`;
  if (p.details) return p.details;
  return "";
}

// customer/item memory for the SO form
export function lastPrice(itemId, customerId) {
  let best = null, bestAny = null;
  for (const o of state.orders) {
    if (!live(o)) continue;
    for (const l of o.lines) {
      if (l.itemId !== itemId || !l.price) continue;
      const key = o.date + (o.createdAt || "");
      if (o.customerId === customerId && (!best || key > best.key)) best = { key, price: l.price, unit: l.unit, date: o.date };
      if (!bestAny || key > bestAny.key) bestAny = { key, price: l.price, unit: l.unit, date: o.date };
    }
  }
  return best ? { ...best, forCustomer: true } : bestAny;
}
export function itemUsage() {
  return memo("itemUsage", () => {
    const m = new Map();
    for (const o of state.orders) for (const l of o.lines) {
      if (!l.itemId) continue;
      const u = m.get(l.itemId) || { uses: 0, qtyYear: 0, last: "", lastPrice: 0, unit: l.unit };
      u.uses++;
      if (o.date.slice(0, 4) === today().slice(0, 4) && live(o)) u.qtyYear += l.qty;
      if (o.date >= u.last) { u.last = o.date; u.lastPrice = l.price; u.unit = l.unit || u.unit; }
      m.set(l.itemId, u);
    }
    return m;
  });
}
export function customerUsage() {
  return memo("custUsage", () => {
    const m = new Map();
    for (const o of state.orders) {
      const u = m.get(o.customerId) || { count: 0, last: "" };
      u.count++;
      if (o.date > u.last) u.last = o.date;
      m.set(o.customerId, u);
    }
    return m;
  });
}

// ------------------------------------------------------------------ double entries
// Rules (agreed with Titan, Dec 2026):
//  - One DR can cover several sales orders delivered together. A shared DR is NOT a flag.
//  - The same SO number on two sales orders IS a flag ("so").
//  - Same customer + same amount on the same date, or on the same DR, is a possible double ("same").
export const numTokens = (v) => String(v || "").toUpperCase().split(/[/,&\s]+/).map((t) => t.replace(/^0+/, "")).filter((t) => /^\d{3,}$/.test(t));
export const drTokens = numTokens;
const shares = (a, b) => { const s = new Set(numTokens(a)); return numTokens(b).filter((t) => s.has(t)); };

export function findDuplicatesFor(order, list = state.orders) {
  const out = [];
  for (const o of list) {
    if (o.id === order.id || !live(o)) continue;
    const so = shares(order.so, o.so);
    if (so.length) { out.push({ order: o, kind: "so", so: so.join("/") }); continue; }
    if (o.customerId === order.customerId && Math.abs(o.total - order.total) < 0.01 && (o.date === order.date || shares(order.dr, o.dr).length)) out.push({ order: o, kind: "same" });
  }
  return out;
}

// other live sales orders on the same delivery receipt (information only)
export function sameDrOrders(order) {
  if (!numTokens(order.dr).length) return [];
  return state.orders.filter((o) => o.id !== order.id && live(o) && shares(order.dr, o.dr).length);
}

// groups of possible double entries; a group is open until an admin clears every order in it
export function duplicateGroups() {
  return memo("dups", () => {
    const groups = [];
    const bySo = new Map();
    const byDr = new Map();
    const bySame = new Map();
    const add = (m, k, o) => { if (!m.has(k)) m.set(k, []); m.get(k).push(o); };
    for (const o of state.orders) {
      if (!live(o)) continue;
      for (const t of new Set(numTokens(o.so))) add(bySo, t, o);
      for (const t of new Set(numTokens(o.dr))) add(byDr, t, o);
      add(bySame, `${o.customerId}|${o.date}|${o.total.toFixed(2)}`, o);
    }
    // same customer + amount on one DR, any date
    for (const list of byDr.values()) {
      if (list.length < 2) continue;
      const sub = new Map();
      for (const o of list) add(sub, `${o.customerId}|${o.total.toFixed(2)}`, o);
      for (const [k, l] of sub) if (l.length > 1) bySame.set("dr|" + k + "|" + l.map((o) => o.id).sort().join(","), l);
    }
    const seen = new Set();
    for (const [so, list] of bySo) {
      if (list.length < 2) continue;
      const key = list.map((o) => o.id).sort().join(",");
      if (seen.has(key)) continue; seen.add(key);
      groups.push({ kind: "so", so, orders: list, open: list.some((o) => !o.dupReviewed) });
    }
    for (const list of bySame.values()) {
      if (list.length < 2) continue;
      const key = list.map((o) => o.id).sort().join(",");
      if (seen.has(key)) continue; seen.add(key);
      groups.push({ kind: "same", orders: list, open: list.some((o) => !o.dupReviewed) });
    }
    groups.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "so" ? -1 : 1) || (b.orders[0].date < a.orders[0].date ? -1 : 1));
    return groups;
  });
}
export function dupFlagFor(o) {
  const g = duplicateGroups().filter((x) => x.open && x.orders.some((y) => y.id === o.id));
  if (!g.length) return null;
  return { kind: g.some((x) => x.kind === "so") ? "so" : "same", groups: g };
}
// approval record when an admin approved this order's double-entry flag
export function approvedDupFor(o) {
  const closed = duplicateGroups().some((g) => !g.open && g.orders.some((y) => y.id === o.id));
  return closed && o.dupReviewed ? o.dupReviewed : null;
}
export function openFlags() {
  return memo("flags", () => {
    const dups = duplicateGroups().filter((g) => g.open);
    const noProof = state.orders.filter(needsProof);
    const ready = state.orders.filter(readyToPay);
    const short = ready.filter((o) => shortOf(o));
    return { dups, noProof, ready, short, count: dups.length + noProof.length };
  });
}

// ------------------------------------------------------------------ ui bits
export function toast(msg, kind = "") {
  const el = document.createElement("div");
  el.className = "toast " + kind;
  el.textContent = msg;
  document.getElementById("toasts").appendChild(el);
  setTimeout(() => el.remove(), kind === "err" ? 6000 : 3200);
}
export function initials(name) {
  return String(name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
}
export const ICON = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/></svg>',
  orders: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6l1 2h3a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h3z"/><path d="M8 11h8M8 15h5"/></svg>',
  customers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/></svg>',
  items: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/></svg>',
  reports: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="1.5"/><path d="M7 14h10v7H7z"/></svg>',
  settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  left: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><path d="m15 18-6-6 6-6"/></svg>',
  right: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><path d="m9 18 6-6-6-6"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" width="18" height="18"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  print: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="1.5"/><path d="M7 14h10v7H7z"/></svg>',
  logout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="18" height="18"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  bag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4h12l2 5v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V9z"/><path d="M4 9h16M9 13h6"/></svg>',
  peso: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21V3h5a4.5 4.5 0 0 1 0 9H8"/><path d="M5 7h14M5 10h14"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" width="14" height="14"><path d="M20 6 9 17l-5-5"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
  flag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" width="14" height="14"><path d="M4 22V4M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 10l5 5 5-5M5 21h14"/></svg>',
};
export const icon = (n) => raw(ICON[n] || "");
