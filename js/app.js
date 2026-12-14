// App shell: sign-in / first-time setup, navigation, routing, background refresh.
import { esc, $, $$, api, auth, state, isAdmin, loadData, onChange, openFlags, toast, icon, initials, thisMonth } from "./core.js";
import { renderHome, renderOrders, renderCustomers, renderCustomer, renderItems, renderSettings } from "./views.js";
import { renderReports } from "./reports.js";
import { openOrderEditor, openOrder } from "./ui.js";

const app = document.getElementById("app");

// ------------------------------------------------------------------ auth screens
function authFrame(formHtml) {
  app.innerHTML = `<div class="auth">
    <div class="auth-art">
      <div class="brand"><div class="logo">T</div> Titan · Northern Accounts</div>
      <div><h1>Sales orders, cement and payments in one place.</h1><p>For our customers in northern Leyte. Enter sales orders, track every bag of cement, and see at a glance who has paid.</p></div>
      <div class="auth-legend"><span style="--c:#257de0">Paid</span><span style="--c:#f2a600">Unpaid</span><span style="--c:#ec4647">Needs a look</span></div>
    </div>
    <div class="auth-form">${formHtml}</div>
  </div>`;
}
function showLogin() {
  authFrame(`<form data-login>
    <div><h2>Sign in</h2><div class="muted">Demo accounts: <b>admin</b> / <b>demo1234</b> (can mark paid) or <b>manager</b> / <b>demo1234</b>. All data is made up.</div></div>
    <label class="field">Username<input class="input" name="username" autocomplete="username" autocapitalize="off" required></label>
    <label class="field">Password<input class="input" type="password" name="password" autocomplete="current-password" required></label>
    <div class="error-text" data-err></div>
    <button class="btn primary" style="height:42px">Sign in</button>
  </form>`);
  const f = $("[data-login]");
  f.username.value = "admin"; f.password.value = "demo1234";
  f.username.focus();
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("button", f); btn.disabled = true;
    try {
      const r = await api("POST", "login", { username: f.username.value, password: f.password.value });
      auth.token = r.token;
      await start();
    } catch (err) { $("[data-err]", f).textContent = err.message; btn.disabled = false; }
  });
}
function showSetup() {
  authFrame(`<form data-setup>
    <div><h2>First-time setup</h2><div class="muted">Create the first admin account. You'll need the setup code from the person who installed the app.</div></div>
    <label class="field">Setup code<input class="input" name="setupCode" autocomplete="off" required></label>
    <label class="field">Your full name<input class="input" name="name" required placeholder="e.g. Titan"></label>
    <label class="field">Username<input class="input" name="username" autocapitalize="off" required placeholder="lowercase, no spaces"></label>
    <label class="field">Password <span class="hint">(8+ characters)</span><input class="input" type="password" name="password" autocomplete="new-password" required></label>
    <div class="error-text" data-err></div>
    <button class="btn primary" style="height:42px">Create admin account</button>
  </form>`);
  const f = $("[data-setup]");
  f.setupCode.focus();
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("button", f); btn.disabled = true;
    try {
      const r = await api("POST", "setup", { setupCode: f.setupCode.value.trim(), name: f.name.value, username: f.username.value, password: f.password.value });
      auth.token = r.token;
      await start();
    } catch (err) { $("[data-err]", f).textContent = err.message; btn.disabled = false; }
  });
}

// ------------------------------------------------------------------ shell
const NAV = [
  ["home", "Home", "#/home"],
  ["orders", "Sales orders", "#/orders"],
  ["customers", "Customers", "#/customers"],
  ["items", "Items", "#/items"],
  ["reports", "Reports & print", "#/reports"],
  ["settings", "Settings", "#/settings"],
];
function shell() {
  app.innerHTML = `<div class="shell">
    <aside class="side">
      <div class="brand"><div class="logo">T</div><div><b>${esc((state.settings && state.settings.title) || "Northern Accounts")}</b><small>${esc((state.settings && state.settings.company) || "Titan")} · Northern Leyte</small></div></div>
      <nav class="nav">${NAV.map(([k, l, h]) => `<a href="${h}" data-nav="${k}" title="${l}">${icon(k)}<span>${l}</span>${k === "orders" ? `<span class="badge hidden" data-flagcount></span>` : ""}</a>`).join("")}</nav>
      <div class="grow"></div>
      <div class="who"><div class="avatar">${esc(initials(state.me.name))}</div><div class="meta"><b>${esc(state.me.name)}</b><small>${esc(state.me.role)}</small></div><button data-logout title="Sign out" aria-label="Sign out">${icon("logout")}</button></div>
    </aside>
    <main class="main">
      <header class="topbar"><div><h1 data-title></h1><div class="sub" data-sub></div></div><span class="spacer"></span>
        <button class="btn primary" data-newso>${icon("plus")}<span class="hide-sm">New sales order</span></button></header>
      <div class="page" data-page></div>
    </main>
    <nav class="mobile-nav">${NAV.filter(([k]) => k !== "items").map(([k, l, h]) => `<a href="${h}" data-nav="${k}">${icon(k)}<span>${l.split(" ")[0]}</span></a>`).join("")}</nav>
  </div>`;
  $("[data-logout]").addEventListener("click", () => { auth.token = null; location.hash = ""; location.reload(); });
  $("[data-newso]").addEventListener("click", () => {
    const m = location.hash.match(/^#\/customer\/([^?]+)/);
    openOrderEditor(null, { customerId: m ? decodeURIComponent(m[1]) : "" });
  });
}

// ------------------------------------------------------------------ router
let current = "";
function parse() {
  const h = location.hash.replace(/^#/, "") || "/home";
  const [path, query] = h.split("?");
  const params = Object.fromEntries(new URLSearchParams(query || ""));
  const parts = path.split("/").filter(Boolean);
  return { parts, params, key: h };
}
const TITLES = { home: ["Home", "Summary of all northern customers"], orders: ["Sales orders", "Everything entered, newest first"], customers: ["Customers", "Every customer and how they're doing"], items: ["Items", "Remembered items and cement brands"], reports: ["Reports & print", "Monthly, weekly and per-customer printouts"], settings: ["Settings", "Account, users and backups"] };

function route() {
  if (!state.me) return;
  const { parts, params, key } = parse();
  const page = $("[data-page]");
  if (!page) return;
  const section = parts[0] === "customer" ? "customers" : parts[0] || "home";
  $$("[data-nav]").forEach((a) => a.classList.toggle("on", a.dataset.nav === section));
  const [title, sub] = TITLES[section] || TITLES.home;
  $("[data-title]").textContent = parts[0] === "customer" ? ((state.customers.get(decodeURIComponent(parts[1] || "")) || {}).name || "Customer") : title;
  $("[data-sub]").textContent = parts[0] === "customer" ? "Customer profile" : sub;
  const scroll = key === current ? window.scrollY : 0;
  current = key;
  try {
    switch (parts[0]) {
      case "orders": renderOrders(page, params); break;
      case "customers": renderCustomers(page, params); break;
      case "customer": renderCustomer(page, decodeURIComponent(parts[1] || ""), params); break;
      case "items": renderItems(page, params); break;
      case "reports": renderReports(page, params); break;
      case "settings": renderSettings(page, params); break;
      case "so": renderOrders(page, {}); openOrder(decodeURIComponent(parts[1] || "")); break;
      default: renderHome(page, params);
    }
  } catch (e) {
    console.error(e);
    page.innerHTML = `<div class="card empty"><b>Something went wrong showing this page.</b>${esc(e.message)}</div>`;
  }
  window.scrollTo(0, scroll);
  const fc = $("[data-flagcount]");
  if (fc) { const n = openFlags().count; fc.textContent = n; fc.classList.toggle("hidden", !n); }
}

// re-render on data change, but never under an open dialog (it would lose typing)
let pending = false;
function rerender() {
  if (document.querySelector("dialog[open]")) { pending = true; return; }
  pending = false;
  route();
}
new MutationObserver(() => { if (pending && !document.querySelector("dialog[open]")) rerender(); }).observe(document.body, { childList: true });

async function refresh() {
  if (!state.me || document.hidden) return;
  try { await loadData(); } catch (e) { /* offline or signed out; ignore */ }
}

async function start() {
  app.innerHTML = `<div class="boot"><div class="spinner"></div></div>`;
  try {
    await loadData();
  } catch (e) {
    auth.token = null;
    return boot();
  }
  shell();
  onChange(rerender);
  window.addEventListener("hashchange", route);
  route();
  setInterval(refresh, 90e3);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - state.loadedAt > 30e3) refresh(); });
  document.addEventListener("keydown", (e) => {
    if (e.key === "n" && !e.metaKey && !e.ctrlKey && !e.altKey && !document.querySelector("dialog[open]") && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); openOrderEditor(null); }
  });
}

async function boot() {
  if (auth.token) return start();
  try {
    const s = await api("GET", "status");
    if (s.setupNeeded) showSetup(); else showLogin();
  } catch (e) {
    app.innerHTML = `<div class="boot"><div class="empty"><b>Can't reach the server.</b>Check the internet connection and reload.</div></div>`;
  }
}
boot();
