// Same API code as the real app (server/api.mjs there). In the demo it runs in the browser.
// Northern Accounts API. One handler, routed by method + path under /api.
import { randomBytes } from "./shim-crypto.js";
import { loadAll, getOne, put, del } from "./store.js";
import { hashPassword, verifyPassword, signToken, readToken, safeEqual, throttled, noteFail, clearFails, setupCodeOk, syncKeyOk, haveSecret, useStoredSecret, newSecret } from "./auth.js";
import { parseTab, tabMonth } from "./sheet-parse.js";

async function ensureSecret() {
  if (haveSecret()) return;
  let r = await getOne("sys/session-secret");
  if (!r) { await put("sys/session-secret", { s: newSecret(), createdAt: new Date().toISOString() }, { onlyIfNew: true }).catch(() => {}); r = await getOne("sys/session-secret"); }
  if (r && r.data) useStoredSecret(r.data.s);
}

const DEFAULT_BRANDS = ["T-1", "TER", "TBT1", "MTC", "MPC", "MMC", "HS", "MAS"];
const DELIVERY = ["", "Delivered", "On delivery", "Pick up", "On hold", "Not delivered"];

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, msg) => { throw new HttpError(status, msg); };
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});

export const slug = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
const cleanName = (s) => String(s || "").replace(/\s+/g, " ").trim();
const money = (n) => Math.round((Number(n) || 0) * 100) / 100;
const newId = (p) => p + Date.now().toString(36) + randomBytes(3).toString("hex");
const isDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + "T00:00:00Z"));
const nowIso = () => new Date().toISOString();

// ---------------------------------------------------------------- users / auth
const userCache = new Map();
async function getUser(username) {
  const c = userCache.get(username);
  if (c && Date.now() - c.at < 20e3) return c.user;
  const r = await getOne("u/" + username);
  const user = r ? r.data : null;
  userCache.set(username, { at: Date.now(), user });
  return user;
}
const publicUser = (u) => ({ username: u.username, name: u.name, role: u.role, active: u.active !== false, createdAt: u.createdAt, lastLoginAt: u.lastLoginAt || null });

async function authenticate(req) {
  const h = req.headers.get("authorization") || "";
  const tok = readToken(h.startsWith("Bearer ") ? h.slice(7) : "");
  if (!tok) fail(401, "Please sign in again.");
  const user = await getUser(tok.u);
  if (!user || user.active === false || (user.tokenVersion || 0) !== tok.v) fail(401, "Please sign in again.");
  return user;
}
const requireAdmin = (me) => { if (me.role !== "admin") fail(403, "Only an admin can do this."); };

function validPassword(p) {
  if (typeof p !== "string" || p.length < 8) fail(400, "Password must be at least 8 characters.");
  return p;
}
function validUsername(u) {
  const s = String(u || "").trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,30}$/.test(s)) fail(400, "Username: 3–30 letters, numbers, dot, dash or underscore.");
  return s;
}

// ---------------------------------------------------------------- activity log
async function log(me, action, ref, summary) {
  const at = nowIso();
  const key = `l/${at.slice(0, 7)}/${at}-${randomBytes(2).toString("hex")}`;
  await put(key, { at, by: me ? me.username : "system", byName: me ? me.name : "System", action, ref, summary }).catch(() => {});
}

// ---------------------------------------------------------------- records
async function settings() {
  const r = await getOne("settings");
  const s = r ? r.data : {};
  return {
    company: s.company || "Titan",
    title: s.title || "Northern Accounts",
    cementBrands: Array.isArray(s.cementBrands) && s.cementBrands.length ? s.cementBrands : DEFAULT_BRANDS.map((code) => ({ code, name: code, active: true })),
  };
}

async function ensureCustomer(me, { customerId, customerName }) {
  if (customerId) {
    const r = await getOne("c/" + customerId);
    if (r) return r.data;
  }
  const name = cleanName(customerName).toUpperCase();
  if (!name) fail(400, "Customer is required.");
  const id = slug(name);
  if (!id) fail(400, "Customer name is not valid.");
  const existing = await getOne("c/" + id);
  if (existing) return existing.data;
  const rec = { id, name, area: "", contact: "", notes: "", createdAt: nowIso(), createdBy: me.username };
  await put("c/" + id, rec, { onlyIfNew: true });
  return (await getOne("c/" + id)).data;
}

async function ensureItem(me, line) {
  if (line.itemId) {
    const r = await getOne("i/" + line.itemId);
    if (r) return r.data;
  }
  const name = cleanName(line.item).toUpperCase();
  if (!name) fail(400, "Every line needs an item.");
  const id = slug(name);
  const existing = await getOne("i/" + id);
  if (existing) return existing.data;
  const rec = { id, name, category: line.cat === "cement" ? "cement" : "other", unit: cleanName(line.unit).toLowerCase(), createdAt: nowIso(), createdBy: me.username };
  await put("i/" + id, rec, { onlyIfNew: true });
  return (await getOne("i/" + id)).data;
}

async function normalizeOrder(me, body) {
  if (!isDate(body.date)) fail(400, "Pick a valid date.");
  const customer = await ensureCustomer(me, body);
  const raw = Array.isArray(body.lines) ? body.lines : [];
  const lines = [];
  for (const l of raw) {
    const isAdj = l.cat === "adj";
    if (!isAdj && !cleanName(l.item) && !l.itemId) continue;
    const qty = Number(l.qty);
    const price = Number(l.price);
    if (!isAdj && (!isFinite(qty) || qty <= 0)) fail(400, `Enter a quantity for ${cleanName(l.item) || "each item"}.`);
    let amount = l.amount === "" || l.amount == null ? NaN : Number(l.amount);
    if (!isFinite(amount)) amount = isAdj ? 0 : qty * (isFinite(price) ? price : 0);
    if (isAdj) {
      lines.push({ cat: "adj", item: cleanName(l.item) || "ADJUSTMENT", qty: 1, unit: "", price: money(amount), amount: money(amount) });
      continue;
    }
    const item = await ensureItem(me, l);
    lines.push({
      itemId: item.id, item: item.name, cat: item.category === "cement" ? "cement" : "other",
      qty: Math.round(qty * 1000) / 1000, unit: cleanName(l.unit).toLowerCase() || item.unit || (item.category === "cement" ? "bag" : ""),
      price: money(isFinite(price) ? price : amount / qty), amount: money(amount),
    });
  }
  if (!lines.length) fail(400, "Add at least one item.");
  return {
    date: body.date,
    customerId: customer.id,
    customerName: customer.name,
    so: cleanName(body.so).toUpperCase().slice(0, 60),
    dr: cleanName(body.dr).toUpperCase().slice(0, 60),
    lines,
    total: money(lines.reduce((s, l) => s + l.amount, 0)),
    notes: String(body.notes || "").trim().slice(0, 1000),
    delivery: DELIVERY.includes(body.delivery) ? body.delivery : String(body.delivery || "").slice(0, 80),
  };
}

// ---------------------------------------------------------------- duplicates
export const drTokens = (dr) => String(dr || "").toUpperCase().split(/[\/,&\s]+/).map((t) => t.replace(/^0+/, "")).filter((t) => /^\d{3,}$/.test(t));

// A shared DR is fine (one delivery can carry several SOs). Flags: same SO number,
// or same customer + same amount on the same date or the same DR.
const shares = (x, y) => { const s = new Set(drTokens(x)); return drTokens(y).filter((t) => s.has(t)); };
export function findDuplicates(order, all) {
  const out = [];
  for (const o of all) {
    if (o.id === order.id || o.status === "cancelled") continue;
    const so = shares(order.so, o.so);
    const base = { id: o.id, so: o.so || "", dr: o.dr || "", date: o.date, customerName: o.customerName, total: o.total };
    if (so.length) out.push({ ...base, kind: "so", match: so.join("/") });
    else if (o.customerId === order.customerId && Math.abs(o.total - order.total) < 0.01 && (o.date === order.date || shares(order.dr, o.dr).length))
      out.push({ ...base, kind: "same" });
  }
  return out;
}

async function guardDuplicates(order, body) {
  const dups = findDuplicates(order, await loadAll("o/"));
  if (dups.length && !body.allowDuplicate) {
    const e = new HttpError(409, dups[0].kind === "so" ? `SO ${dups[0].match} is already on another sales order.` : "A sales order for the same customer and amount already exists on that date or DR.");
    e.extra = { duplicates: dups };
    throw e;
  }
  return dups;
}

// Read-check-write for one order with optimistic concurrency.
async function updateOrder(id, mutate, expectRev) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const cur = await getOne("o/" + id);
    if (!cur) fail(404, "That sales order no longer exists.");
    if (expectRev != null && cur.data.rev !== expectRev) fail(409, "Someone else changed this sales order. Reload it and try again.");
    const next = await mutate(structuredClone(cur.data));
    next.rev = (cur.data.rev || 1) + 1;
    const r = await put("o/" + id, next, { onlyIfMatch: cur.etag });
    if (r.modified) return next;
    if (expectRev != null) fail(409, "Someone else changed this sales order. Reload it and try again.");
  }
  fail(409, "Could not save, please try again.");
}

// Payment details good enough to mark paid: a check number, a receipt / reference, or sheet
// check-details text that carries a check / reference number (4+ digits) or says CASH.
// Notes like "ON HOLD" or "RET 4PCS" in the sheet's check column don't count.
export function hasPaymentDetails(o) {
  const p = o.payment || {};
  return !!(p.checkNo || p.reference || (p.details && /\d{4,}|\bCASH\b/i.test(String(p.details))));
}
const soLabel = (o) => `${o.customerName}${o.so ? " SO " + o.so : ""}${o.dr ? " DR " + o.dr : ""}`;

// ---- short payments
// A payment that doesn't cover the SO can't be marked paid unless an admin gives a reason.
// "Balance to follow" keeps the SO unpaid: the payment moves to o.partials and the balance stays open.
export const SHORT_REASONS = { ewt: "Withholding tax deducted", discount: "Discount given", returns: "Returned items deducted", other: "Other" };
const SHORT_TOLERANCE = 1; // pesos, for rounding
const MANAGER_DAYS = 120; // how far back a manager's SO list goes (unpaid SOs always included)
export const partialSum = (o) => money((o.partials || []).reduce((s, p) => s + (Number(p.amount) || 0), 0));
export const balanceOf = (o) => money(o.total - partialSum(o));
const batchKey = (o) => (o.payment && o.payment.batch && Array.isArray(o.payment.batch.ids) && o.payment.batch.ids.length > 1 ? o.payment.batch.ids.join(",") : "");
async function batchMembers(o) {
  const key = batchKey(o);
  const recs = await Promise.all(o.payment.batch.ids.map((id) => getOne("o/" + id)));
  return recs.filter(Boolean).map((r) => r.data).filter((x) => x.status !== "cancelled" && batchKey(x) === key);
}
// Groups (one SO, or several SOs on one check) whose payment comes up short.
async function shortfalls(orders) {
  const seen = new Set(), out = [];
  for (const o of orders) {
    const p = o.payment || {};
    const key = batchKey(o);
    if (key) {
      if (seen.has(key)) continue;
      seen.add(key);
      if (p.batch.checkAmount == null) continue;
      const members = await batchMembers(o);
      const total = money(members.reduce((s, x) => s + x.total, 0));
      const received = money(p.batch.checkAmount + members.reduce((s, x) => s + partialSum(x), 0));
      if (total - received > SHORT_TOLERANCE) out.push({ ids: members.map((x) => x.id), label: `${members.length} SOs on one payment (${[...new Set(members.map((x) => x.customerName))].join(", ")})`, total, received, short: money(total - received) });
    } else {
      if (p.amount == null) continue; // sheet rows carry no amount
      const received = money(p.amount + partialSum(o));
      if (o.total - received > SHORT_TOLERANCE) out.push({ ids: [o.id], label: soLabel(o), total: o.total, received, short: money(o.total - received) });
    }
  }
  return out;
}
const peso = (n) => "₱" + Number(n).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function paymentFrom(body, me, total) {
  const p = body.payment || {};
  const method = ["check", "cash", "online"].includes(p.method) ? p.method : "check";
  const out = {
    method,
    bank: cleanName(p.bank).toUpperCase().slice(0, 40),
    checkNo: method === "check" ? cleanName(p.checkNo).toUpperCase().slice(0, 80) : "",
    reference: method === "check" ? "" : cleanName(p.reference).slice(0, 120),
    checkDate: isDate(p.checkDate) ? p.checkDate : "",
    receivedDate: isDate(p.receivedDate) ? p.receivedDate : new Date().toISOString().slice(0, 10),
    amount: p.amount === "" || p.amount == null ? null : money(p.amount),
    note: String(p.note || "").trim().slice(0, 300),
    enteredBy: me.username, enteredByName: me.name, enteredAt: nowIso(),
  };
  // Details are the proof: a check number, or a receipt / reference for cash and online.
  if (method === "check" && !out.checkNo) fail(400, "Enter the check number.");
  if (method === "cash" && !out.reference) fail(400, "Enter the receipt / OR number or who received the cash.");
  if (method === "online" && !out.reference) fail(400, "Enter the transfer reference number.");
  if (out.amount == null) out.amount = total;
  return out;
}

// ---------------------------------------------------------------- routes
async function route(req, url) {
  const p = url.pathname.replace(/^\/api\/?/, "").replace(/\/+$/, "");
  const parts = p.split("/").filter(Boolean);
  const m = req.method;
  const body = m === "GET" || m === "HEAD" ? {} : await req.json().catch(() => ({}));

  // ---- public
  if (m === "GET" && p === "status") {
    const users = await loadAll("u/");
    return { setupNeeded: users.length === 0 };
  }
  if (m === "POST" && p === "setup") {
    if (!setupCodeOk(body.setupCode)) { await new Promise((r) => setTimeout(r, 800)); fail(403, "Setup code is not correct."); }
    const users = await loadAll("u/");
    if (users.length) fail(409, "Setup is already done. Sign in instead.");
    const username = validUsername(body.username);
    const user = { username, name: cleanName(body.name) || username, role: "admin", hash: await hashPassword(validPassword(body.password)), active: true, tokenVersion: 0, createdAt: nowIso() };
    await put("u/" + username, user, { onlyIfNew: true });
    userCache.delete(username);
    await log(user, "setup", username, `First admin account created: ${user.name}`);
    return { token: signToken(user), user: publicUser(user) };
  }
  if (m === "POST" && p === "login") {
    const username = String(body.username || "").trim().toLowerCase();
    if (throttled(username)) fail(429, "Too many tries. Wait 5 minutes and try again.");
    const r = await getOne("u/" + username);
    const user = r && r.data;
    if (!user || user.active === false || !(await verifyPassword(String(body.password || ""), user.hash))) {
      noteFail(username);
      fail(401, "Wrong username or password.");
    }
    clearFails(username);
    user.lastLoginAt = nowIso();
    await put("u/" + username, user).catch(() => {});
    userCache.delete(username);
    return { token: signToken(user), user: publicUser(user) };
  }
  if (m === "POST" && p === "sheet-sync") {
    if (!syncKeyOk(req.headers.get("x-sync-key"))) { await new Promise((r) => setTimeout(r, 800)); fail(403, "Sync key is not correct."); }
    return syncTab(body);
  }
  if (m === "POST" && p === "import") {
    if (!setupCodeOk(req.headers.get("x-setup-code"))) fail(403, "Setup code is not correct.");
    return importBundle(body);
  }

  // ---- signed in
  const me = await authenticate(req);

  if (m === "GET" && p === "data") {
    const [orders, customers, items, s, sync] = await Promise.all([loadAll("o/"), loadAll("c/"), loadAll("i/"), settings(), getOne("sys/sheet-sync")]);
    const out = { me: publicUser(me), settings: s, orders, customers, items, sheetSync: sync ? sync.data : null, serverTime: nowIso() };
    if (me.role === "admin") out.users = (await loadAll("u/")).map(publicUser);
    else {
      // Managers get what they work with: everything unpaid plus recent SOs, not the full sales history.
      const cutoff = new Date(Date.now() - MANAGER_DAYS * 864e5).toISOString().slice(0, 10);
      out.orders = orders.filter((o) => o.status === "unpaid" || o.date >= cutoff);
      out.dataWindow = MANAGER_DAYS;
    }
    return out;
  }

  if (m === "POST" && p === "me/password") {
    if (!(await verifyPassword(String(body.current || ""), me.hash))) fail(400, "Current password is not correct.");
    const u = { ...me, hash: await hashPassword(validPassword(body.password)), tokenVersion: (me.tokenVersion || 0) + 1 };
    await put("u/" + me.username, u);
    userCache.delete(me.username);
    await log(me, "password", me.username, "Changed own password");
    return { token: signToken(u) };
  }

  // ---- orders
  if (parts[0] === "orders") {
    if (m === "POST" && parts.length === 1) {
      const data = await normalizeOrder(me, body);
      const id = newId("o");
      const dups = await guardDuplicates({ id, ...data }, body);
      const rec = { id, ...data, status: "unpaid", payment: null, source: "app", rev: 1, createdAt: nowIso(), createdBy: me.username, createdByName: me.name };
      if (dups.length) rec.duplicateSavedBy = { by: me.username, name: me.name, at: nowIso() };
      await put("o/" + id, rec, { onlyIfNew: true });
      await log(me, "order.create", id, `New SO ${rec.so ? rec.so + " " : ""}${rec.dr ? "DR " + rec.dr + " " : ""}for ${rec.customerName}: ₱${rec.total.toLocaleString("en-PH")}`);
      return { order: rec };
    }
    if (m === "PUT" && parts.length === 2) {
      const id = parts[1];
      const data = await normalizeOrder(me, body);
      const dups = await guardDuplicates({ id, ...data }, body);
      const rec = await updateOrder(id, (o) => {
        if (dups.length) o.duplicateSavedBy = { by: me.username, name: me.name, at: nowIso() };
        if (o.status === "paid" && me.role !== "admin") fail(403, "This sales order is already paid. Ask an admin to change it.");
        if (o.status === "cancelled" && me.role !== "admin") fail(403, "This sales order is cancelled. Ask an admin to restore it.");
        if (o.status === "paid" && o.payment && o.payment.amount === o.total) o.payment.amount = data.total;
        return { ...o, ...data, updatedAt: nowIso(), updatedBy: me.username, updatedByName: me.name };
      }, body.rev);
      await log(me, "order.update", id, `Edited SO ${rec.so ? rec.so + " " : ""}${rec.dr ? "DR " + rec.dr + " " : ""}for ${rec.customerName}: ₱${rec.total.toLocaleString("en-PH")}`);
      return { order: rec };
    }
    if (m === "DELETE" && parts.length === 2) {
      requireAdmin(me);
      const cur = await getOne("o/" + parts[1]);
      if (!cur) fail(404, "Not found.");
      await put("trash/o/" + parts[1], { ...cur.data, deletedAt: nowIso(), deletedBy: me.username });
      await del("o/" + parts[1]);
      await log(me, "order.delete", parts[1], `Deleted SO ${cur.data.dr ? "DR " + cur.data.dr + " " : ""}for ${cur.data.customerName} (₱${cur.data.total.toLocaleString("en-PH")})`);
      return { ok: true };
    }
    // Admin approval of a flag. kind "double": approved as not a double entry. kind "proof": approved as paid without proof.
    if (m === "POST" && (parts[1] === "approve" || parts[1] === "unapprove")) {
      requireAdmin(me);
      const kind = body.kind === "proof" ? "proof" : "double";
      const field = kind === "proof" ? "proofApproved" : "dupReviewed";
      const ids = Array.isArray(body.ids) ? body.ids.slice(0, 50) : [];
      if (!ids.length) fail(400, "Pick at least one sales order.");
      const note = String(body.note || "").trim().slice(0, 300);
      const results = [];
      for (const id of ids) results.push(await updateOrder(id, (o) => {
        if (parts[1] === "approve") o[field] = { by: me.username, name: me.name, at: nowIso(), ...(note ? { note } : {}) };
        else delete o[field];
        return o;
      }));
      const what = kind === "proof" ? "paid without proof" : "not a double entry";
      await log(me, `order.${parts[1]}-${kind}`, ids.join(","), `${parts[1] === "approve" ? "Approved" : "Took back approval:"} ${results.map((o) => `${o.customerName}${o.so ? " SO " + o.so : ""}${o.dr ? " DR " + o.dr : ""}`).join(" & ")} as ${what}${note ? " (" + note + ")" : ""}`);
      return { orders: results };
    }
    if (m === "POST" && parts[1] === "not-duplicate") {
      requireAdmin(me);
      const ids = Array.isArray(body.ids) ? body.ids.slice(0, 50) : [];
      const results = [];
      for (const id of ids) results.push(await updateOrder(id, (o) => ({ ...o, dupReviewed: { by: me.username, name: me.name, at: nowIso() } })));
      await log(me, "order.not-duplicate", ids.join(","), `Marked ${results.map((o) => `${o.customerName} DR ${o.dr || "-"}`).join(" & ")} as not duplicates`);
      return { orders: results };
    }
    // Payment details (check no., receipt, reference): anyone can enter them on an unpaid SO.
    // Only an admin can change them once the SO is paid.
    if (m === "POST" && parts[1] === "details") {
      const ids = Array.isArray(body.ids) ? body.ids.slice(0, 200) : [];
      if (!ids.length) fail(400, "Pick at least one sales order.");
      paymentFrom(body, me, 0); // check the details before touching anything
      const results = [];
      for (const id of ids) {
        results.push(await updateOrder(id, (o) => {
          if (o.status === "cancelled") fail(400, `${soLabel(o)} is cancelled.`);
          if (o.status === "paid" && me.role !== "admin") fail(403, `${soLabel(o)} is already paid. Only an admin can change its payment details.`);
          if (o.payment && (o.payment.checkNo || o.payment.reference || o.payment.details)) o.previousPayment = o.payment;
          const keep = o.payment && o.payment.paidAt ? { paidBy: o.payment.paidBy, paidByName: o.payment.paidByName, paidAt: o.payment.paidAt } : {};
          o.payment = { ...paymentFrom(body, me, balanceOf(o)), ...keep };
          if (ids.length > 1) {
            // one check covering several SOs: each SO records its own total,
            // the check's full amount is kept on the batch.
            const entered = o.payment.amount;
            o.payment.amount = balanceOf(o);
            o.payment.batch = { ids, count: ids.length, checkAmount: body.payment && body.payment.amount !== "" && body.payment.amount != null ? entered : null };
          }
          o.updatedAt = nowIso(); o.updatedBy = me.username; o.updatedByName = me.name;
          return o;
        }));
      }
      const pd = results[0].payment;
      await log(me, "order.details", ids.join(","), `Payment details for ${results.length} SO${results.length > 1 ? "s" : ""} (${[...new Set(results.map((o) => o.customerName))].join(", ")}): ${pd.method === "check" ? `${pd.bank} ${pd.checkNo}` : `${pd.method} ${pd.reference}`}`);
      return { orders: results };
    }
    // Balance to follow: record the payment as part payment and keep the SO unpaid.
    // One check for several SOs is spread oldest first: SOs it fully covers are marked paid.
    if (m === "POST" && parts[1] === "partial") {
      requireAdmin(me);
      const ids = Array.isArray(body.ids) ? body.ids.slice(0, 200) : [];
      if (!ids.length) fail(400, "Pick at least one sales order.");
      const seen = new Set(), results = [], notes = [];
      for (const id of ids) {
        const cur = await getOne("o/" + id);
        if (!cur) fail(404, "That sales order no longer exists.");
        const o = cur.data;
        if (o.status !== "unpaid") fail(400, `${soLabel(o)} is not unpaid.`);
        if (!hasPaymentDetails(o) || !o.payment || o.payment.amount == null) fail(400, `${soLabel(o)} has no payment amount to record.`);
        const key = batchKey(o);
        if (key) {
          if (seen.has(key)) continue;
          seen.add(key);
          const members = (await batchMembers(o)).filter((x) => x.status === "unpaid").sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
          const p = o.payment;
          let left = money(p.batch.checkAmount == null ? members.reduce((s, x) => s + balanceOf(x), 0) : p.batch.checkAmount);
          const split = { checkAmount: p.batch.checkAmount, count: p.batch.count };
          for (const x of members) {
            const bal = balanceOf(x), alloc = money(Math.min(bal, Math.max(0, left)));
            left = money(left - alloc);
            results.push(await updateOrder(x.id, (y) => {
              const base = { ...y.payment, amount: alloc, split }; delete base.batch;
              y.previousPayment = y.payment;
              if (alloc > 0 && bal - alloc <= SHORT_TOLERANCE) {
                y.payment = { ...base, paidBy: me.username, paidByName: me.name, paidAt: nowIso() };
                y.status = "paid";
              } else {
                if (alloc > 0) y.partials = [...(y.partials || []), { ...base, recordedBy: me.username, recordedByName: me.name, recordedAt: nowIso() }];
                y.payment = null;
              }
              y.updatedAt = nowIso(); y.updatedBy = me.username; y.updatedByName = me.name;
              return y;
            }));
          }
          notes.push(`${peso(p.batch.checkAmount || 0)} check spread over ${members.length} SOs`);
        } else {
          if (o.payment.amount + partialSum(o) >= o.total - SHORT_TOLERANCE) fail(400, `${soLabel(o)} is fully covered. Mark it paid instead.`);
          results.push(await updateOrder(id, (y) => {
            y.partials = [...(y.partials || []), { ...y.payment, recordedBy: me.username, recordedByName: me.name, recordedAt: nowIso() }];
            y.previousPayment = y.payment;
            y.payment = null;
            y.updatedAt = nowIso(); y.updatedBy = me.username; y.updatedByName = me.name;
            return y;
          }));
          notes.push(`${peso(o.payment.amount)} on ${soLabel(o)}, balance ${peso(balanceOf(results[results.length - 1]))}`);
        }
      }
      await log(me, "order.partial", results.map((o) => o.id).join(","), `Part payment recorded, balance to follow: ${notes.join("; ")}`);
      return { orders: results };
    }
    if (m === "POST" && ["pay", "unpay", "cancel", "restore"].includes(parts[1])) {
      requireAdmin(me);
      const ids = Array.isArray(body.ids) ? body.ids.slice(0, 200) : [];
      if (!ids.length) fail(400, "Pick at least one sales order.");
      const action = parts[1];
      const payList = [];
      let shorts = [], shortInfo = null;
      if (action === "pay") {
        // Paid only when the payment details are already on the SO. Check all first, change none if one is missing.
        for (const id of ids) {
          const cur = await getOne("o/" + id);
          if (!cur) fail(404, "That sales order no longer exists.");
          if (cur.data.status === "cancelled") fail(400, `${soLabel(cur.data)} is cancelled.`);
          if (!hasPaymentDetails(cur.data)) fail(400, `${soLabel(cur.data)} has no payment details yet. Add the check number, receipt or reference first.`);
          payList.push(cur.data);
        }
        shorts = await shortfalls(payList);
        if (shorts.length) {
          const reason = body.short && body.short.reason;
          const note = String((body.short && body.short.note) || "").trim().slice(0, 300);
          if (!SHORT_REASONS[reason] || (reason === "other" && !note)) {
            const e = new HttpError(409, `${shorts[0].label} is short ${peso(shorts[0].short)}: ${peso(shorts[0].received)} received for ${peso(shorts[0].total)}. Give a reason to mark it paid anyway, or keep it unpaid with the balance to follow.`);
            e.extra = { shortfalls: shorts };
            throw e;
          }
          shortInfo = { reason, reasonText: SHORT_REASONS[reason], note, by: me.username, name: me.name, at: nowIso() };
        }
      }
      const results = [];
      for (const id of ids) {
        const rec = await updateOrder(id, (o) => {
          if (action === "pay") {
            if (o.status === "cancelled") fail(400, `${soLabel(o)} is cancelled.`);
            if (!hasPaymentDetails(o)) fail(400, `${soLabel(o)} has no payment details yet.`);
            o.payment = { ...o.payment, paidBy: me.username, paidByName: me.name, paidAt: nowIso() };
            delete o.payment.short;
            const g = shorts.find((x) => x.ids.includes(o.id));
            if (g && shortInfo) o.payment.short = { ...shortInfo, amount: g.short, received: g.received, total: g.total, count: g.ids.length };
            o.status = "paid";
          } else if (action === "unpay") {
            // keep the details so they can be fixed and the SO marked paid again
            o.status = "unpaid";
            if (o.payment) { o.previousPayment = { ...o.payment }; delete o.payment.paidBy; delete o.payment.paidByName; delete o.payment.paidAt; delete o.payment.short; }
          } else if (action === "cancel") {
            o.statusBeforeCancel = o.status;
            o.cancelledBy = me.username; o.cancelledAt = nowIso();
            o.status = "cancelled";
            o.cancelReason = String(body.reason || "").slice(0, 300);
          } else if (action === "restore") {
            o.status = o.statusBeforeCancel === "paid" && hasPaymentDetails(o) ? "paid" : o.statusBeforeCancel === "paid" && o.proofApproved ? "paid" : "unpaid";
            delete o.statusBeforeCancel; delete o.cancelledBy; delete o.cancelledAt;
            o.cancelReason = "";
          }
          o.updatedAt = nowIso(); o.updatedBy = me.username; o.updatedByName = me.name;
          return o;
        });
        results.push(rec);
      }
      const total = results.reduce((s, o) => s + o.total, 0);
      const label = { pay: "Marked paid", unpay: "Marked unpaid", cancel: "Cancelled", restore: "Restored" }[action];
      const pay = action === "pay" ? results[0].payment : null;
      await log(me, "order." + action, ids.join(","), `${label} ${results.length} SO${results.length > 1 ? "s" : ""} (${[...new Set(results.map((o) => o.customerName))].join(", ")}) ₱${total.toLocaleString("en-PH")}${pay ? ` · ${pay.method === "check" ? `${pay.bank} ${pay.checkNo}` : pay.method ? `${pay.method} ${pay.reference}` : pay.details || ""}` : ""}${shortInfo ? ` · paid short ${shorts.map((g) => peso(g.short)).join(" + ")} (${shortInfo.reasonText}${shortInfo.note ? ": " + shortInfo.note : ""})` : ""}`);
      return { orders: results };
    }
  }

  // ---- customers
  if (parts[0] === "customers") {
    if (m === "POST" && parts.length === 1) {
      const c = await ensureCustomer(me, { customerName: body.name });
      const rec = { ...c, area: cleanName(body.area), contact: cleanName(body.contact), notes: String(body.notes || "").slice(0, 1000) };
      await put("c/" + c.id, rec);
      await log(me, "customer.create", c.id, `Added customer ${rec.name}`);
      return { customer: rec };
    }
    if (m === "PUT" && parts.length === 2) {
      const cur = await getOne("c/" + parts[1]);
      if (!cur) fail(404, "Customer not found.");
      const name = cleanName(body.name).toUpperCase() || cur.data.name;
      const rec = { ...cur.data, name, area: cleanName(body.area), contact: cleanName(body.contact), notes: String(body.notes || "").slice(0, 1000), updatedAt: nowIso(), updatedBy: me.username };
      await put("c/" + rec.id, rec, { onlyIfMatch: cur.etag });
      await log(me, "customer.update", rec.id, `Edited customer ${rec.name}`);
      return { customer: rec };
    }
    if (m === "POST" && parts[1] === "merge") {
      requireAdmin(me);
      const from = await getOne("c/" + body.from), into = await getOne("c/" + body.into);
      if (!from || !into || body.from === body.into) fail(400, "Pick two different customers.");
      const orders = (await loadAll("o/")).filter((o) => o.customerId === body.from);
      const changed = [];
      for (const o of orders) changed.push(await updateOrder(o.id, (x) => ({ ...x, customerId: into.data.id, customerName: into.data.name })));
      const aliases = [...new Set([...(into.data.aliases || []), from.data.name, ...(from.data.aliases || [])])];
      const merged = { ...into.data, aliases };
      await put("c/" + into.data.id, merged);
      await del("c/" + from.data.id);
      await log(me, "customer.merge", `${from.data.id}>${into.data.id}`, `Merged customer ${from.data.name} into ${into.data.name} (${changed.length} SOs moved)`);
      return { customer: merged, orders: changed, removed: from.data.id };
    }
    if (m === "DELETE" && parts.length === 2) {
      requireAdmin(me);
      const used = (await loadAll("o/")).some((o) => o.customerId === parts[1]);
      if (used) fail(400, "This customer has sales orders. Merge it into another customer instead.");
      await del("c/" + parts[1]);
      await log(me, "customer.delete", parts[1], `Deleted customer ${parts[1]}`);
      return { ok: true };
    }
  }

  // ---- items
  if (parts[0] === "items") {
    if (m === "POST" && parts.length === 1) {
      const it = await ensureItem(me, { item: body.name, cat: body.category, unit: body.unit });
      return { item: it };
    }
    if (m === "PUT" && parts.length === 2) {
      const cur = await getOne("i/" + parts[1]);
      if (!cur) fail(404, "Item not found.");
      const rec = { ...cur.data, name: cleanName(body.name).toUpperCase() || cur.data.name, category: body.category === "cement" ? "cement" : "other", unit: cleanName(body.unit).toLowerCase(), hidden: !!body.hidden, updatedAt: nowIso(), updatedBy: me.username };
      await put("i/" + rec.id, rec, { onlyIfMatch: cur.etag });
      await log(me, "item.update", rec.id, `Edited item ${rec.name}`);
      return { item: rec };
    }
    if (m === "POST" && parts[1] === "merge") {
      requireAdmin(me);
      const fromIds = (Array.isArray(body.from) ? body.from : [body.from]).filter((x) => x && x !== body.into);
      const into = await getOne("i/" + body.into);
      if (!into || !fromIds.length) fail(400, "Pick the items to merge.");
      const set = new Set(fromIds);
      const orders = (await loadAll("o/")).filter((o) => o.lines.some((l) => set.has(l.itemId)));
      const changed = [];
      for (const o of orders) {
        changed.push(await updateOrder(o.id, (x) => {
          x.lines = x.lines.map((l) => (set.has(l.itemId) ? { ...l, itemId: into.data.id, item: into.data.name, cat: into.data.category === "cement" ? "cement" : "other" } : l));
          return x;
        }));
      }
      const names = [];
      for (const id of fromIds) {
        const r = await getOne("i/" + id);
        if (r) { names.push(r.data.name, ...(r.data.aliases || [])); await del("i/" + id); }
      }
      const merged = { ...into.data, aliases: [...new Set([...(into.data.aliases || []), ...names])] };
      await put("i/" + merged.id, merged);
      await log(me, "item.merge", fromIds.join(",") + ">" + merged.id, `Merged ${names.length} item name(s) into ${merged.name} (${changed.length} SOs updated)`);
      return { item: merged, orders: changed, removed: fromIds };
    }
  }

  // ---- settings
  if (m === "PUT" && p === "settings") {
    requireAdmin(me);
    const cur = await settings();
    const brands = Array.isArray(body.cementBrands) ? body.cementBrands.map((b) => ({ code: cleanName(b.code).toUpperCase(), name: cleanName(b.name) || cleanName(b.code).toUpperCase(), active: b.active !== false })).filter((b) => b.code) : cur.cementBrands;
    const next = { company: cleanName(body.company) || cur.company, title: cleanName(body.title) || cur.title, cementBrands: brands };
    await put("settings", next);
    await log(me, "settings", "settings", "Updated settings");
    return { settings: next };
  }

  // ---- users (admin)
  if (parts[0] === "users") {
    requireAdmin(me);
    if (m === "GET") return { users: (await loadAll("u/")).map(publicUser) };
    if (m === "POST" && parts.length === 1) {
      const username = validUsername(body.username);
      const role = body.role === "admin" ? "admin" : "manager";
      const user = { username, name: cleanName(body.name) || username, role, hash: await hashPassword(validPassword(body.password)), active: true, tokenVersion: 0, createdAt: nowIso(), createdBy: me.username };
      const r = await put("u/" + username, user, { onlyIfNew: true });
      if (!r.modified) fail(409, "That username is taken.");
      await log(me, "user.create", username, `Added ${role} ${user.name} (${username})`);
      return { user: publicUser(user) };
    }
    if (m === "PUT" && parts.length === 2) {
      const cur = await getOne("u/" + parts[1]);
      if (!cur) fail(404, "User not found.");
      const u = { ...cur.data };
      if (body.name != null) u.name = cleanName(body.name) || u.name;
      if (body.role) u.role = body.role === "admin" ? "admin" : "manager";
      if (body.active != null) u.active = !!body.active;
      if (body.password) { u.hash = await hashPassword(validPassword(body.password)); u.tokenVersion = (u.tokenVersion || 0) + 1; }
      if (u.username === me.username && (u.role !== "admin" || u.active === false)) fail(400, "You can't remove your own admin access.");
      if (body.active === false) u.tokenVersion = (u.tokenVersion || 0) + 1;
      await put("u/" + u.username, u);
      userCache.delete(u.username);
      await log(me, "user.update", u.username, `Updated user ${u.name}${body.password ? " (password reset)" : ""}${body.active === false ? " (disabled)" : ""}`);
      return { user: publicUser(u) };
    }
  }

  // ---- activity log (admin)
  if (m === "GET" && p === "log") {
    requireAdmin(me);
    const month = /^\d{4}-\d{2}$/.test(url.searchParams.get("month") || "") ? url.searchParams.get("month") : nowIso().slice(0, 7);
    const entries = await loadAll(`l/${month}/`);
    entries.sort((a, b) => (a.at < b.at ? 1 : -1));
    return { month, entries: entries.slice(0, 500) };
  }

  fail(404, "Not found.");
}

// ---------------------------------------------------------------- Google Sheet sync
// While the team still works in the NORTHERN SUMMARY sheet, the app mirrors it: a script in
// the sheet posts one month tab at a time. The tab's rows become its sales orders: new rows
// are added, changed rows updated, deleted rows removed (a copy goes to trash).
// Kept from the app: SO numbers, approvals, payment details typed in the app, and an admin's
// "paid" or "cancelled" when the sheet doesn't say so yet.
const SHEET_FIELDS = ["date", "customerId", "customerName", "dr", "lines", "total", "notes", "delivery", "sheetRef"];
const SYNC_USER = { username: "sheet-sync", name: "Google Sheet sync" };
const rowOf = (o) => Number(String(o.sheetRef || "").split(" row ")[1]) || 0;

function mergeFromSheet(cur, s) {
  const next = { ...cur };
  for (const k of SHEET_FIELDS) next[k] = s[k];
  const appDetails = cur.payment && cur.payment.method; // typed in the app (check no., receipt, reference)
  if (s.status === "paid") {
    next.status = "paid";
    next.payment = appDetails ? cur.payment : s.payment;
  } else if (cur.status === "paid" && cur.payment && cur.payment.paidAt) {
    // an admin marked it paid in the app; the sheet hasn't caught up
  } else if (cur.status === "cancelled" && cur.cancelledBy) {
    // cancelled in the app
  } else {
    next.status = s.status;
    next.payment = appDetails ? cur.payment : s.payment;
  }
  return next;
}
const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function syncTab(body) {
  const tab = String(body.tab || "").trim();
  if (!tabMonth(tab) || !Array.isArray(body.values)) fail(400, "Send one month tab: { tab: \"JUNE 2026\", values: [...] }.");
  const [allOrders, allItems, allCustomers] = await Promise.all([loadAll("o/"), loadAll("i/"), loadAll("c/")]);
  const parsed = parseTab({ tab, values: body.values, formulas: body.formulas || [], fills: body.fills || [] }, { itemUnits: new Map(allItems.map((i) => [i.id, i.unit])) });
  const out = { tab, rows: parsed.orders.length, added: 0, updated: 0, unchanged: 0, removed: 0, keptRemoval: 0, customers: 0, items: 0 };

  const prefix = tab + " row ";
  const existing = allOrders.filter((o) => o.source === "sheet" && String(o.sheetRef || "").startsWith(prefix)).sort((a, b) => rowOf(a) - rowOf(b));

  // pair each sheet row with the order it already is in the app (row numbers move when rows are inserted)
  const keys = [
    (o) => [o.date, o.customerId, o.dr, o.total].join("|"),
    (o) => [o.date, o.customerId, o.dr].join("|"),
    (o) => (o.dr ? [o.customerId, o.dr].join("|") : null),
    (o) => [o.date, o.customerId, o.total].join("|"),
    (o) => o.sheetRef,
  ];
  const pairOf = new Map(); // parsed index -> existing order
  const used = new Set();
  for (const key of keys) {
    const pool = new Map();
    for (const e of existing) {
      if (used.has(e.id)) continue;
      const k = key(e);
      if (k == null) continue;
      if (!pool.has(k)) pool.set(k, []);
      pool.get(k).push(e);
    }
    parsed.orders.forEach((s, i) => {
      if (pairOf.has(i)) return;
      const k = key(s);
      const list = k == null ? null : pool.get(k);
      const e = list && list.find((x) => !used.has(x.id));
      if (e) { pairOf.set(i, e); used.add(e.id); }
    });
  }

  for (const c of parsed.customers) {
    if (allCustomers.some((x) => x.id === c.id)) continue;
    const r = await put("c/" + c.id, { id: c.id, name: c.name, area: "", contact: "", notes: "", createdAt: nowIso(), createdBy: SYNC_USER.username }, { onlyIfNew: true });
    if (r && r.modified) out.customers++;
  }
  for (const it of parsed.items) {
    if (allItems.some((x) => x.id === it.id)) continue;
    const r = await put("i/" + it.id, { id: it.id, name: it.name, category: it.category, unit: it.unit || "", createdAt: nowIso(), createdBy: SYNC_USER.username }, { onlyIfNew: true });
    if (r && r.modified) out.items++;
  }

  const ids = new Set(allOrders.map((o) => o.id));
  const changes = [];
  for (const [i, s] of parsed.orders.entries()) {
    const e = pairOf.get(i);
    if (e) {
      const next = mergeFromSheet(e, s);
      if (SHEET_FIELDS.every((k) => sameJson(next[k], e[k])) && next.status === e.status && sameJson(next.payment, e.payment)) { out.unchanged++; continue; }
      await updateOrder(e.id, (cur) => ({ ...mergeFromSheet(cur, s), syncedAt: nowIso(), updatedAt: nowIso(), updatedBy: SYNC_USER.username, updatedByName: SYNC_USER.name }));
      out.updated++;
      changes.push(`${s.customerName}${s.dr ? " DR " + s.dr : ""} (row ${rowOf(s)})`);
    } else {
      let id = s.id;
      while (ids.has(id)) id = s.id + "-" + randomBytes(2).toString("hex");
      ids.add(id);
      const rec = { ...s, id, rev: 1, createdAt: nowIso(), createdBy: SYNC_USER.username, createdByName: SYNC_USER.name, syncedAt: nowIso() };
      await put("o/" + id, rec, { onlyIfNew: true });
      out.added++;
    }
  }

  // rows gone from the sheet. If a lot vanished at once (a broken or half-loaded tab), keep them and say so.
  const gone = existing.filter((e) => !used.has(e.id));
  if (gone.length && (parsed.orders.length === 0 || gone.length > Math.max(5, existing.length * 0.3))) {
    out.keptRemoval = gone.length;
  } else {
    for (const e of gone) {
      await put("trash/o/" + e.id, { ...e, deletedAt: nowIso(), deletedBy: SYNC_USER.username });
      await del("o/" + e.id);
      out.removed++;
    }
  }

  const st = (await getOne("sys/sheet-sync"))?.data || { tabs: {} };
  st.lastAt = nowIso();
  st.tabs[tab] = { at: st.lastAt, rows: out.rows, added: out.added, updated: out.updated, removed: out.removed, keptRemoval: out.keptRemoval };
  await put("sys/sheet-sync", st);
  if (out.added || out.updated || out.removed || out.keptRemoval) {
    await log(SYNC_USER, "sheet.sync", tab, `Synced ${tab} from the Google Sheet: ${out.added} new, ${out.updated} changed, ${out.removed} removed${out.keptRemoval ? `, ${out.keptRemoval} missing rows kept (too many at once, check the tab)` : ""}${changes.length ? " · changed: " + changes.slice(0, 6).join(", ") + (changes.length > 6 ? "…" : "") : ""}`);
  }
  out.notes = parsed.report.slice(-12);
  return out;
}

// ---------------------------------------------------------------- import
async function importBundle(b) {
  const out = { customers: 0, items: 0, ordersNew: 0, ordersUpdated: 0, ordersKept: 0 };
  if (Array.isArray(b.cementBrands) && b.cementBrands.length) {
    const r = await getOne("settings");
    if (!r) {
      const order = ["T-1", "TER", "TBT1", "MTC", "MPC", "MMC", "HS", "MAS"];
      const codes = [...new Set([...order.filter((c) => b.cementBrands.includes(c)), ...b.cementBrands])];
      await put("settings", { company: "Titan", title: "Northern Accounts", cementBrands: codes.map((code) => ({ code, name: code, active: !["HS", "MAS"].includes(code) })) }, { onlyIfNew: true });
    }
  }
  const sys = { username: "import", name: "Sheet import" };
  const tasks = [];
  for (const c of b.customers || []) {
    tasks.push(async () => {
      const r = await put("c/" + c.id, { id: c.id, name: c.name, area: c.area || "", contact: c.contact || "", notes: c.notes || "", createdAt: nowIso(), createdBy: "import" }, { onlyIfNew: true });
      if (r.modified) out.customers++;
    });
  }
  for (const it of b.items || []) {
    tasks.push(async () => {
      const r = await put("i/" + it.id, { id: it.id, name: it.name, category: it.category, unit: it.unit || "", createdAt: nowIso(), createdBy: "import" }, { onlyIfNew: true });
      if (r.modified) out.items++;
    });
  }
  for (const o of b.orders || []) {
    tasks.push(async () => {
      const rec = { ...o, rev: 1, source: "sheet", createdAt: nowIso(), createdBy: "import", createdByName: sys.name };
      const r = await put("o/" + o.id, rec, { onlyIfNew: true });
      if (r.modified) { out.ordersNew++; return; }
      const cur = await getOne("o/" + o.id);
      if (cur && cur.data.source === "sheet" && cur.data.rev === 1) {
        const w = await put("o/" + o.id, { ...rec, createdAt: cur.data.createdAt }, { onlyIfMatch: cur.etag });
        if (w.modified) out.ordersUpdated++;
      } else out.ordersKept++;
    });
  }
  let i = 0;
  await Promise.all(Array.from({ length: 32 }, async () => { while (i < tasks.length) await tasks[i++](); }));
  return out;
}

export async function handle(req) {
  const url = new URL(req.url);
  try {
    await ensureSecret();
    const data = await route(req, url);
    return json(data);
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message, ...(e.extra || {}) }, e.status);
    console.error(e);
    return json({ error: "Something went wrong on the server. Please try again." }, 500);
  }
}
