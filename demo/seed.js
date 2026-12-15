// Made-up demo data: fictional customers and about 18 months of sales orders, dated
// relative to today so the dashboard always looks current. Same random seed every time.
import { putRaw } from "../server/store.js";
import { hashPassword } from "../server/auth.js";

function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const R = rng(20261214);
const pick = (a) => a[Math.floor(R() * a.length)];
const between = (a, b) => a + Math.floor(R() * (b - a + 1));
const chance = (p) => R() < p;
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (s, n) => { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return iso(d); };

// [name, area, weight]  (fictional businesses)
const CUSTOMERS = [
  ["NORTHSTAR HARDWARE", "Tabango", 10],
  ["GOLDEN ROCK CONSTRUCTION", "San Isidro", 8],
  ["BLUEWATER BUILDERS", "Calubian", 7],
  ["SUNRISE HARDWARE", "Villaba", 7],
  ["IRONWOOD ENTERPRISES", "Leyte", 6],
  ["PALM COAST TRADING", "Kananga", 5],
  ["HILLTOP HARDWARE", "Tabango", 4],
  ["RIVERSIDE BUILDERS", "San Isidro", 4],
  ["COCO GROVE TRADING", "Calubian", 3],
  ["SILVERLINE HARDWARE", "Villaba", 3],
  ["BEDROCK SUPPLY", "Leyte", 2],
  ["SEABREEZE CONSTRUCTION", "Kananga", 2],
];
const CEMENT = { "T-1": 232, TER: 226, TBT1: 268, MPC: 218, MMC: 214 };
const OTHERS = [
  ["RSB 10MM", "pc", 140], ["RSB 12MM", "pc", 205], ["GI TIE WIRE 16", "roll", 1650], ["CWN 3", "box", 1080],
  ["CWN 4", "box", 1080], ["PPGI .35X8", "pc", 410], ["PHENOLIC BOARD 3/4", "pc", 980], ["ACRYTEX PRIMER", "gal", 720],
  ["SQUARE TUBE 1X1 1.5", "pc", 310], ["STEEL MATT 4.0", "pc", 420], ["UMBRELLA NAILS", "box", 1405],
];
const BANKS = ["BDO", "MBTC", "PNB", "LB", "BPI", "RCBC", "SECB"];
const ADMIN = { username: "admin", name: "Demo Admin" };
const MANAGER = { username: "manager", name: "Demo Manager" };

export async function seed() {
  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const hash = await hashPassword("demo1234");
  putRaw("u/admin", { ...ADMIN, role: "admin", hash, active: true, tokenVersion: 0, createdAt: now });
  putRaw("u/manager", { ...MANAGER, role: "manager", hash, active: true, tokenVersion: 0, createdAt: now });
  putRaw("settings", { company: "Titan", title: "Northern Accounts", cementBrands: Object.keys(CEMENT).map((code) => ({ code, name: code, active: true })) });

  const customers = CUSTOMERS.map(([name, area, w]) => ({ id: slug(name), name, area, contact: "", notes: "", createdAt: now, createdBy: "admin", w }));
  for (const { w, ...c } of customers) putRaw("c/" + c.id, c);
  for (const code of Object.keys(CEMENT)) putRaw("i/" + slug(code), { id: slug(code), name: code, category: "cement", unit: "bag", createdAt: now, createdBy: "admin" });
  for (const [name, unit] of OTHERS) putRaw("i/" + slug(name), { id: slug(name), name, category: "other", unit, createdAt: now, createdBy: "admin" });
  const weighted = customers.flatMap((c) => Array(c.w).fill(c));

  const start = new Date(today + "T00:00:00Z");
  start.setUTCMonth(start.getUTCMonth() - 17, 1);
  let n = 0, dr = 7100, so = 5200, check = 845100;
  const orders = [];
  for (let m = new Date(start); iso(m) <= today; m.setUTCMonth(m.getUTCMonth() + 1)) {
    const y = m.getUTCFullYear(), mo = m.getUTCMonth();
    const days = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
    const count = between(14, 26);
    const drift = 1 + (y - start.getUTCFullYear()) * 0.03 + mo * 0.002;
    for (let k = 0; k < count; k++) {
      const date = iso(new Date(Date.UTC(y, mo, between(1, days))));
      if (date > today) continue;
      const c = pick(weighted);
      const lines = [];
      const brands = Object.keys(CEMENT).sort(() => R() - 0.5).slice(0, chance(0.35) ? 2 : 1);
      for (const b of brands) {
        const qty = pick([50, 100, 100, 150, 200, 200, 300, 400, 500]);
        const price = Math.round(CEMENT[b] * drift + between(-4, 4));
        lines.push({ itemId: slug(b), item: b, cat: "cement", qty, unit: "bag", price, amount: qty * price });
      }
      if (chance(0.4)) {
        for (const [name, unit, base] of OTHERS.slice().sort(() => R() - 0.5).slice(0, between(1, 3))) {
          const qty = unit === "pc" ? pick([10, 20, 30, 50, 100]) : between(2, 10);
          const price = Math.round(base * drift);
          lines.push({ itemId: slug(name), item: name, cat: "other", qty, unit, price, amount: qty * price });
        }
      }
      const total = lines.reduce((s, l) => s + l.amount, 0);
      const age = Math.round((Date.parse(today) - Date.parse(date)) / 864e5);
      const fromSheet = age > 60;
      const o = {
        id: "d" + ++n, date, customerId: c.id, customerName: c.name, so: fromSheet ? "" : String(++so), dr: String(++dr),
        lines, total, notes: "", delivery: "", status: "unpaid", payment: null, rev: 1,
        source: fromSheet ? "sheet" : "app", ...(fromSheet ? { sheetRef: `${new Date(date).toLocaleString("en-US", { month: "long", timeZone: "UTC" })} ${y} row ${8 + k}` } : {}),
        createdAt: (fromSheet ? date : addDays(date, 0)) + "T09:00:00.000Z", createdBy: fromSheet ? "import" : "manager", createdByName: fromSheet ? "Sheet import" : MANAGER.name,
      };
      // payment: old orders are mostly paid; recent ones are a mix of paid, details-in and unpaid
      const pPaid = age > 75 ? 0.96 : age > 20 ? 0.7 : 0.25;
      const pReady = age > 75 ? 0.01 : age > 20 ? 0.08 : 0.15;
      const roll = R();
      const recvDate = addDays(date, between(7, 30)) > today ? today : addDays(date, between(7, 30));
      const details = () => {
        if (fromSheet) return { details: `${recvDate.slice(5).replace("-", "/")}-${pick(BANKS)}${++check}-${addDays(recvDate, 15).slice(5).replace("-", "/")}`, markedBy: "sheet import" };
        const cash = chance(0.15);
        return cash
          ? { method: "cash", bank: "", checkNo: "", reference: `OR ${between(2000, 9999)}`, checkDate: "", receivedDate: recvDate, amount: total, note: "", enteredBy: MANAGER.username, enteredByName: MANAGER.name, enteredAt: recvDate + "T10:00:00.000Z" }
          : { method: "check", bank: pick(BANKS), checkNo: String(++check), reference: "", checkDate: addDays(recvDate, 15), receivedDate: recvDate, amount: total, note: "", enteredBy: MANAGER.username, enteredByName: MANAGER.name, enteredAt: recvDate + "T10:00:00.000Z" };
      };
      if (roll < pPaid) {
        o.status = "paid";
        o.payment = details();
        if (!fromSheet) Object.assign(o.payment, { paidBy: ADMIN.username, paidByName: ADMIN.name, paidAt: recvDate + "T15:00:00.000Z" });
      } else if (roll < pPaid + pReady && !fromSheet) {
        o.payment = details();
      } else if (fromSheet && chance(0.15)) {
        o.status = "cancelled";
        o.delivery = "CANCELLED";
      }
      orders.push(o);
    }
  }
  // a few things for the "Needs attention" list
  const recent = orders.filter((o) => o.source === "app" && o.status === "unpaid");
  if (recent.length > 4) {
    const a = recent[recent.length - 3];
    orders.push({ ...structuredClone(a), id: "d" + ++n, so: String(++so), dr: String(++dr) }); // possible double: same customer, amount and day
  }
  const oldPaid = orders.find((o) => o.source === "sheet" && o.status === "paid" && Date.parse(today) - Date.parse(o.date) < 200 * 864e5);
  if (oldPaid) oldPaid.payment = { details: "", markedBy: "sheet import" }; // paid with no proof
  const shared = orders.filter((o) => o.source === "app").slice(-6);
  if (shared.length > 4) { shared[4].dr = shared[3].dr; shared[4].date = shared[3].date; shared[4].customerId = shared[3].customerId; shared[4].customerName = shared[3].customerName; } // two SOs on one delivery

  // a short check waiting for an admin, and an SO with a part payment and the balance to follow
  const open = orders.filter((o) => o.source === "app" && o.status === "unpaid" && !o.payment);
  if (open.length > 3) {
    const sh = open[0], pp = open[1];
    const recv = addDays(sh.date, 5) > today ? today : addDays(sh.date, 5);
    sh.payment = { method: "check", bank: "BDO", checkNo: String(++check), reference: "", checkDate: addDays(recv, 10), receivedDate: recv, amount: Math.round(sh.total * 0.99), note: "less 1% EWT", enteredBy: MANAGER.username, enteredByName: MANAGER.name, enteredAt: recv + "T10:00:00.000Z" };
    const recv2 = addDays(pp.date, 4) > today ? today : addDays(pp.date, 4);
    pp.partials = [{ method: "check", bank: "PNB", checkNo: String(++check), reference: "", checkDate: recv2, receivedDate: recv2, amount: Math.round(pp.total * 0.6 / 1000) * 1000, note: "", enteredBy: MANAGER.username, enteredByName: MANAGER.name, enteredAt: recv2 + "T10:00:00.000Z", recordedBy: ADMIN.username, recordedByName: ADMIN.name, recordedAt: recv2 + "T15:00:00.000Z" }];
  }

  for (const o of orders) putRaw("o/" + o.id, o);
  putRaw(`l/${now.slice(0, 7)}/${now}-demo`, { at: now, by: "system", byName: "Demo", action: "demo", ref: "", summary: `Demo data created: ${customers.length} made-up customers, ${orders.length} sales orders` });
}
