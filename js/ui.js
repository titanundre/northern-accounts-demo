// Dialogs, combobox, sales-order editor, payment dialog, order drawer.
import {
  html, raw, esc, $, $$, api, ApiError, state, isAdmin, toast, upsertOrders, removeOrder, upsertCustomer, upsertItem,
  php, fmtNum, fmtDate, fmtDay, fmtDateTime, today, daysBetween, custName, itemName, isCementLine, bagsOf, brandColor,
  lastPrice, itemUsage, customerUsage, findDuplicatesFor, sameDrOrders, numTokens, dupFlagFor, approvedDupFor, hasProof, payDetailsOk, needsProof, proofText, icon, live, duplicateGroups,
  SHORT_REASONS, partialSum, balanceOf, shortOf,
} from "./core.js";

// Number boxes show thousands commas while you type (169,600.00); values are read back without them.
const unc = (s) => String(s == null ? "" : s).replace(/,/g, "");
function withCommas(raw) {
  const m = /^(-?)(\d*)(\.?\d*)$/.exec(raw);
  return m ? m[1] + m[2].replace(/\B(?=(\d{3})+(?!\d))/g, ",") + m[3] : raw;
}
function commaInput(inp) {
  const fmt = () => {
    const pos = inp.selectionStart == null ? inp.value.length : inp.selectionStart;
    const before = unc(inp.value.slice(0, pos)).length;
    const next = withCommas(unc(inp.value));
    if (next === inp.value) return;
    inp.value = next;
    let i = 0, seen = 0;
    while (i < next.length && seen < before) { if (next[i] !== ",") seen++; i++; }
    if (document.activeElement === inp) { try { inp.setSelectionRange(i, i); } catch {} }
  };
  inp.addEventListener("input", fmt);
  fmt();
}

// ------------------------------------------------------------------ modal
export function openModal({ title, body, footer, wide, drawer, dismissable = true, onMount, onClose }) {
  const dlg = document.createElement("dialog");
  if (drawer) dlg.className = "drawer";
  dlg.innerHTML = `<div class="modal ${wide ? "wide" : ""}">
    <div class="modal-h"><h2>${title}</h2><button class="btn ghost icon" data-close aria-label="Close">${icon("x")}</button></div>
    <div class="modal-b">${body}</div>
    ${footer ? `<div class="modal-f">${footer}</div>` : ""}
  </div>`;
  document.body.appendChild(dlg);
  let closed = false;
  const close = (v) => { if (closed) return; closed = true; dlg.close(); dlg.remove(); onClose && onClose(v); };
  dlg.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
  dlg.addEventListener("click", (e) => {
    if (e.target.closest("[data-close]")) close();
    else if (dismissable && e.target === dlg) close();
  });
  dlg.showModal();
  onMount && onMount(dlg, close);
  return { dlg, close };
}

export function confirmDialog({ title, message, ok = "OK", cancel = "Cancel", kind = "primary" }) {
  return new Promise((resolve) => {
    let val = false;
    openModal({
      title: esc(title), body: String(message),
      footer: `<span class="spacer"></span><button class="btn" data-close>${esc(cancel)}</button><button class="btn ${kind}" data-ok>${esc(ok)}</button>`,
      onMount: (dlg, close) => { const b = dlg.querySelector("[data-ok]"); b.focus(); b.addEventListener("click", () => { val = true; close(); }); },
      onClose: () => resolve(val),
    });
  });
}

// ------------------------------------------------------------------ combobox
function markText(label, q) {
  if (!q) return esc(label);
  const i = label.toUpperCase().indexOf(q.toUpperCase());
  if (i < 0) return esc(label);
  return esc(label.slice(0, i)) + "<mark>" + esc(label.slice(i, i + q.length)) + "</mark>" + esc(label.slice(i + q.length));
}
export function attachCombo(input, { source, onPick, allowNew, openOnFocus = true }) {
  const wrap = input.parentElement;
  wrap.classList.add("combo");
  input.setAttribute("autocomplete", "off");
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-expanded", "false");
  let list = null, opts = [], act = 0;
  const close = () => { if (list) { list.remove(); list = null; input.setAttribute("aria-expanded", "false"); } };
  const place = () => {
    if (!list) return;
    const r = input.getBoundingClientRect();
    const below = window.innerHeight - r.bottom;
    list.style.position = "fixed";
    list.style.left = Math.max(8, Math.min(r.left, window.innerWidth - 300)) + "px";
    list.style.minWidth = r.width + "px";
    if (below < 220 && r.top > below) { list.style.top = ""; list.style.bottom = (window.innerHeight - r.top + 4) + "px"; list.style.maxHeight = Math.min(280, r.top - 16) + "px"; }
    else { list.style.bottom = ""; list.style.top = (r.bottom + 4) + "px"; list.style.maxHeight = Math.min(280, below - 16) + "px"; }
  };
  window.addEventListener("scroll", () => list && place(), true);
  window.addEventListener("resize", () => list && place());
  const pick = (o) => { close(); onPick(o); };
  const render = () => {
    const q = input.value.trim();
    opts = source(q).slice(0, 40);
    const extra = allowNew && q && allowNew(q);
    if (extra) opts.push({ ...extra, isNew: true });
    if (!opts.length) return close();
    if (!list) { list = document.createElement("div"); list.className = "combo-list"; list.setAttribute("role", "listbox"); (input.closest("dialog") || document.body).appendChild(list); input.setAttribute("aria-expanded", "true"); }
    place();
    act = Math.min(act, opts.length - 1);
    let lastGroup = null;
    list.innerHTML = opts.map((o, i) => {
      let head = "";
      if (o.group && o.group !== lastGroup) { head = `<div class="combo-head">${esc(o.group)}</div>`; lastGroup = o.group; }
      return `${head}<div class="combo-opt ${i === act ? "act" : ""} ${o.isNew ? "new" : ""}" data-i="${i}" role="option"><span class="l">${o.isNew ? esc(o.label) : markText(o.label, q)}</span>${o.sub ? `<span class="s">${esc(o.sub)}</span>` : ""}</div>`;
    }).join("");
    list.querySelectorAll(".combo-opt").forEach((el) => el.addEventListener("mousedown", (e) => { e.preventDefault(); pick(opts[+el.dataset.i]); }));
    const a = list.querySelector(".act"); a && a.scrollIntoView({ block: "nearest" });
  };
  input.addEventListener("input", () => { act = 0; render(); });
  if (openOnFocus) input.addEventListener("focus", () => { act = 0; render(); });
  input.addEventListener("blur", () => setTimeout(close, 120));
  input.addEventListener("keydown", (e) => {
    if (!list && (e.key === "ArrowDown")) { render(); e.preventDefault(); return; }
    if (!list) return;
    if (e.key === "ArrowDown") { act = (act + 1) % opts.length; render(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { act = (act - 1 + opts.length) % opts.length; render(); e.preventDefault(); }
    else if (e.key === "Enter") { if (opts[act]) { e.preventDefault(); pick(opts[act]); } }
    else if (e.key === "Tab") { if (input.value.trim() && opts[act]) pick(opts[act]); else close(); }
    else if (e.key === "Escape") { close(); e.stopPropagation(); e.preventDefault(); }
  });
  return { close, refresh: render };
}

function scoreMatch(name, aliases, q) {
  if (!q) return 3;
  const Q = q.toUpperCase().replace(/\s+/g, " ");
  const N = name.toUpperCase();
  if (N.startsWith(Q)) return 0;
  if (N.split(/[\s/(-]+/).some((w) => w.startsWith(Q))) return 1;
  const compact = (s) => s.replace(/[\s.]/g, "");
  if (compact(N).includes(compact(Q))) return 2;
  if ((aliases || []).some((a) => compact(a.toUpperCase()).includes(compact(Q)))) return 2.5;
  const toks = Q.split(" ");
  if (toks.length > 1 && toks.every((t) => N.includes(t))) return 2.6;
  return -1;
}

export function customerSource(q) {
  const usage = customerUsage();
  return [...state.customers.values()]
    .map((c) => ({ c, s: scoreMatch(c.name, c.aliases, q), u: usage.get(c.id) || { count: 0, last: "" } }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => a.s - b.s || (b.u.last > a.u.last ? 1 : -1) || b.u.count - a.u.count)
    .map((x) => ({ value: x.c.id, label: x.c.name, sub: x.u.last ? `last ${fmtDate(x.u.last, { month: "short", day: "numeric" })}` : x.c.area || "" }));
}

export function itemSource(q, customerId) {
  const usage = itemUsage();
  const items = [...state.items.values()].filter((i) => !i.hidden);
  return items
    .map((i) => ({ i, s: scoreMatch(i.name, i.aliases, q), u: usage.get(i.id) || { uses: 0 } }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => a.s - b.s || (q ? 0 : (a.i.category === "cement" ? -1 : 0) - (b.i.category === "cement" ? -1 : 0)) || b.u.uses - a.u.uses)
    .map((x) => {
      const lp = lastPrice(x.i.id, customerId);
      return { value: x.i.id, label: x.i.name, item: x.i, group: q ? null : x.i.category === "cement" ? "Cement" : "Other items", sub: (x.i.category === "cement" ? "Cement · " : "") + (lp ? `₱${fmtNum(lp.price)}${lp.forCustomer ? "" : " (any)"}` : "new") };
    });
}

// ------------------------------------------------------------------ SO editor
const DELIVERY = ["", "Delivered", "On delivery", "Pick up", "On hold", "Not delivered"];

export function openOrderEditor(existing, preset = {}) {
  const o = existing ? structuredClone(existing) : { date: today(), customerId: preset.customerId || "", customerName: preset.customerId ? (state.customers.get(preset.customerId) || {}).name : "", so: "", dr: "", delivery: "", notes: "", lines: [] };
  if (!o.lines.length) o.lines.push(blankLine());
  if (o.customerId && !o.customerName) o.customerName = custName(o);
  let allowDuplicate = false;

  const body = `
    <div class="form-grid top5">
      <label class="field">Date<input class="input" type="date" name="date" value="${esc(o.date)}" required></label>
      <label class="field span2">Customer<div><input class="input" name="customer" placeholder="Type to search customers…" value="${esc(o.customerName || "")}"></div></label>
      <label class="field">SO No. <span class="hint">one per entry</span><input class="input" name="so" placeholder="e.g. 10234" value="${esc(o.so || "")}" inputmode="text"></label>
      <label class="field">DR No. <span class="hint">can be shared</span><input class="input" name="dr" placeholder="e.g. 9183" value="${esc(o.dr || "")}" inputmode="text"></label>
    </div>
    <div class="lines-edit">
      <table>
        <thead><tr><th style="width:42%">Item</th><th style="width:12%">Qty</th><th class="col-unit" style="width:10%">Unit</th><th style="width:15%">Price</th><th style="width:16%;text-align:right">Amount</th><th style="width:5%"></th></tr></thead>
        <tbody data-lines></tbody>
      </table>
    </div>
    <div class="toolbar">
      <button class="btn sm" type="button" data-add>${icon("plus")} Add item</button>
      <button class="btn sm ghost" type="button" data-adj>+ Less / adjustment</button>
      <span class="muted small">Tip: type the first letters of an item, use ↑ ↓ and Enter. Enter on the last price adds a new line.</span>
    </div>
    <div data-dup></div>
    <div class="form-grid">
      <label class="field">Delivery<select class="input" name="delivery">${DELIVERY.map((d) => `<option ${d === (o.delivery || "") ? "selected" : ""} value="${esc(d)}">${d || "—"}</option>`).join("")}</select></label>
      <label class="field span3">Notes <span class="hint">(returns, special instructions)</span><input class="input" name="notes" value="${esc(o.notes || "")}" placeholder="e.g. 2 bags TER returned"></label>
    </div>
    <div class="total-box"><div data-bags class="brand-mini"></div><div class="t"><span>Total</span><b data-total>₱0.00</b></div></div>
    <div class="error-text" data-err></div>`;
  const footer = `${existing && existing.status === "paid" ? `<span class="pill paid">${icon("check")} PAID</span><span class="muted small">Editing a paid SO (admin)</span>` : ""}<span class="spacer"></span>
    <button class="btn" data-close type="button">Cancel</button>
    ${existing ? "" : `<button class="btn" type="button" data-save-new>Save &amp; new</button>`}
    <button class="btn primary" type="button" data-save>${existing ? "Save changes" : "Save sales order"}</button>`;

  const { dlg, close } = openModal({ title: existing ? `Edit sales order${o.dr ? " · DR " + esc(o.dr) : ""}` : "New sales order", body, footer, wide: true, dismissable: false });
  const tbody = $("[data-lines]", dlg);
  const custInput = $("[name=customer]", dlg);

  attachCombo(custInput, {
    source: customerSource,
    allowNew: (q) => ({ value: "", label: `+ Add new customer "${q.toUpperCase()}"`, name: q.toUpperCase() }),
    onPick: (opt) => {
      o._custPickedAt = Date.now();
      o.customerId = opt.value || "";
      o.customerName = opt.isNew ? opt.name : opt.label;
      custInput.value = o.customerName;
      for (const l of o.lines) if (l.itemId && !l.priceTouched) applyPrice(l);
      renderLines();
      $("[name=so]", dlg).focus();
      checkDup();
    },
  });
  custInput.addEventListener("change", () => {
    if (Date.now() - (o._custPickedAt || 0) < 500) return;
    const v = custInput.value.trim().toUpperCase();
    const match = [...state.customers.values()].find((c) => c.name === v);
    o.customerId = match ? match.id : "";
    o.customerName = v;
    checkDup();
  });

  function blankLine(cat) { return { itemId: "", item: "", cat: cat || "other", qty: "", unit: "", price: "", amount: "" }; }
  function applyPrice(l) {
    const lp = lastPrice(l.itemId, o.customerId);
    if (lp) { l.price = lp.price; l.unit = l.unit || lp.unit || ""; l.hint = lp.forCustomer ? `last to this customer ${fmtDate(lp.date, { month: "short", day: "numeric", year: "2-digit" })}` : `last price (other customer) ${fmtDate(lp.date, { month: "short", day: "numeric", year: "2-digit" })}`; }
    if (l.qty !== "" && l.price !== "") l.amount = round2(Number(l.qty) * Number(l.price));
  }
  const round2 = (n) => Math.round(n * 100) / 100;

  function renderLines() {
    tbody.innerHTML = o.lines.map((l, i) => l.cat === "adj" ? `
      <tr class="adj" data-i="${i}">
        <td colspan="3"><input class="input item" data-f="item" value="${esc(l.item || "")}" placeholder="e.g. Less: 2 bags returned"></td>
        <td class="muted small">enter − for less</td>
        <td><input class="input num" data-f="amount" inputmode="decimal" value="${esc(l.amount)}" placeholder="-0.00"></td>
        <td><button class="btn ghost icon sm" data-del title="Remove">${icon("x")}</button></td>
      </tr>` : `
      <tr data-i="${i}">
        <td><div><input class="input item" data-f="item" value="${esc(l.itemId ? itemName(l) : l.item || "")}" placeholder="Item (type R for RSB, T for TER…)"></div>${l.hint ? `<div class="muted small" style="margin-top:2px">${esc(l.hint)}</div>` : ""}</td>
        <td><input class="input num" data-f="qty" inputmode="decimal" value="${esc(l.qty)}" placeholder="0"></td>
        <td class="col-unit"><input class="input" data-f="unit" value="${esc(l.unit || "")}" placeholder="${isCementLine(l) ? "bag" : "pc"}"></td>
        <td><input class="input num" data-f="price" inputmode="decimal" value="${esc(l.price)}" placeholder="0.00"></td>
        <td class="amt" data-amt>${l.amount !== "" && l.amount != null ? php(l.amount) : "—"}</td>
        <td><button class="btn ghost icon sm" data-del title="Remove line" tabindex="-1">${icon("x")}</button></td>
      </tr>`).join("");
    $$("tr", tbody).forEach((tr) => {
      const i = +tr.dataset.i, l = o.lines[i];
      const itemInput = $("[data-f=item]", tr);
      if (l.cat !== "adj") {
        attachCombo(itemInput, {
          source: (q) => itemSource(q, o.customerId),
          allowNew: (q) => ({ value: "", label: `+ New item "${q.toUpperCase()}"`, name: q.toUpperCase() }),
          onPick: (opt) => {
            l._pickedAt = Date.now();
            if (opt.isNew) { l.itemId = ""; l.item = opt.name; l.cat = "other"; l.hint = "new item — will be remembered"; }
            else { l.itemId = opt.value; l.item = opt.label; l.cat = opt.item.category === "cement" ? "cement" : "other"; l.unit = opt.item.unit || (l.cat === "cement" ? "bag" : ""); l.priceTouched = false; applyPrice(l); }
            renderLines();
            const q = $(`tr[data-i="${i}"] [data-f=qty]`, tbody); q && q.focus();
          },
        });
        itemInput.addEventListener("change", () => {
          if (!itemInput.isConnected || Date.now() - (l._pickedAt || 0) < 500) return;
          const v = itemInput.value.trim().toUpperCase();
          const match = [...state.items.values()].find((x) => x.name === v);
          if (match) { l.itemId = match.id; l.item = match.name; l.cat = match.category === "cement" ? "cement" : "other"; }
          else if (v !== (l.itemId ? itemName(l) : l.item)) { l.itemId = ""; l.item = v; }
        });
      } else {
        itemInput.addEventListener("input", () => { l.item = itemInput.value; });
      }
      $$("[data-f=qty],[data-f=price],[data-f=unit],[data-f=amount]", tr).forEach((inp) => {
        if (inp.dataset.f !== "unit") commaInput(inp);
        inp.addEventListener("input", () => {
          const f = inp.dataset.f;
          l[f] = f === "unit" ? inp.value : unc(inp.value);
          if (f === "price") l.priceTouched = true;
          if (l.cat !== "adj" && (f === "qty" || f === "price")) {
            l.amount = l.qty !== "" && l.price !== "" ? round2(Number(l.qty) * Number(l.price)) : "";
            const cell = $("[data-amt]", tr); cell.textContent = l.amount !== "" && isFinite(l.amount) ? php(l.amount) : "—";
          }
          updateTotals();
        });
        inp.addEventListener("keydown", (e) => {
          if (e.key === "Enter" && (inp.dataset.f === "price" || inp.dataset.f === "amount")) {
            e.preventDefault();
            if (i === o.lines.length - 1) addLine(); else { const nx = $(`tr[data-i="${i + 1}"] [data-f=item]`, tbody); nx && nx.focus(); }
          }
        });
      });
      $("[data-del]", tr).addEventListener("click", () => { o.lines.splice(i, 1); if (!o.lines.length) o.lines.push(blankLine()); renderLines(); });
    });
    updateTotals();
  }
  function addLine(cat) {
    o.lines.push(blankLine(cat));
    renderLines();
    const last = $(`tr[data-i="${o.lines.length - 1}"] [data-f=item]`, tbody);
    last && last.focus();
  }
  function currentTotal() {
    return round2(o.lines.reduce((s, l) => s + (Number(l.amount) || 0), 0));
  }
  function updateTotals() {
    $("[data-total]", dlg).textContent = php(currentTotal());
    const bags = {};
    for (const l of o.lines) if (l.cat === "cement" && Number(l.qty)) { const k = l.itemId ? itemName(l) : l.item; bags[k] = (bags[k] || 0) + Number(l.qty); }
    $("[data-bags]", dlg).innerHTML = Object.entries(bags).map(([k, v]) => `<span><i class="dot" style="background:${brandColor(k)}"></i>${esc(k)} <b>${fmtNum(v)}</b> bags</span>`).join("");
    checkDup();
  }
  function checkDup() {
    const box = $("[data-dup]", dlg);
    const soVal = $("[name=so]", dlg).value;
    const cand = { id: o.id, so: soVal, dr: $("[name=dr]", dlg).value, customerId: o.customerId, date: $("[name=date]", dlg).value, total: currentTotal() };
    const d = findDuplicatesFor(cand);
    const multi = numTokens(soVal).length > 1;
    const together = sameDrOrders(cand).filter((x) => !d.some((y) => y.order.id === x.id));
    box.innerHTML = (d.length ? `<div class="warn-box"><b>${icon("flag")} Possible double entry</b>${d.slice(0, 4).map((x) => `<div>${x.kind === "so" ? `SO <b>${esc(x.so)}</b> is already entered for` : "Same customer and amount as"} ${esc(custName(x.order))}'s SO on ${esc(fmtDate(x.order.date))} (${esc(php(x.order.total))}${x.order.status === "paid" ? ", paid" : ""}).</div>`).join("")}<div class="small">You can still save it if it's correct. It will be flagged for an admin to review.</div></div>` : "")
      + (multi ? `<div class="unpaid-card" style="font-weight:500">More than one SO number here. That's OK for now, but entering each SO on its own makes it easier to track.</div>` : "")
      + (together.length ? `<div class="note-box small">Delivered together on this DR with: ${together.slice(0, 4).map((x) => `${esc(custName(x))}${x.so ? " SO " + esc(x.so) : ""} (${esc(fmtDate(x.date))}, ${esc(php(x.total))})`).join(" · ")}. That's fine.</div>` : "");
    return d;
  }
  $("[name=dr]", dlg).addEventListener("input", checkDup);
  $("[name=so]", dlg).addEventListener("input", checkDup);
  $("[name=date]", dlg).addEventListener("change", checkDup);
  $("[data-add]", dlg).addEventListener("click", () => addLine());
  $("[data-adj]", dlg).addEventListener("click", () => addLine("adj"));

  async function save(andNew) {
    const err = $("[data-err]", dlg);
    err.textContent = "";
    const payload = {
      rev: o.rev, date: $("[name=date]", dlg).value, customerId: o.customerId, customerName: custInput.value.trim() || o.customerName,
      so: $("[name=so]", dlg).value, dr: $("[name=dr]", dlg).value, delivery: $("[name=delivery]", dlg).value, notes: $("[name=notes]", dlg).value,
      lines: o.lines.filter((l) => l.cat === "adj" ? Number(l.amount) : (l.itemId || String(l.item).trim())).map((l) => ({ itemId: l.itemId, item: l.item, cat: l.cat, qty: l.cat === "adj" ? 1 : l.qty, unit: l.unit, price: l.price, amount: l.amount })),
      allowDuplicate,
    };
    if (!payload.customerName) { err.textContent = "Pick a customer."; custInput.focus(); return; }
    if (!payload.lines.length) { err.textContent = "Add at least one item."; return; }
    const bad = o.lines.find((l) => l.cat !== "adj" && (l.itemId || String(l.item).trim()) && !(Number(l.qty) > 0));
    if (bad) { err.textContent = `Enter the quantity for ${bad.itemId ? itemName(bad) : bad.item}.`; return; }
    const btns = $$("[data-save],[data-save-new]", dlg);
    btns.forEach((b) => (b.disabled = true));
    try {
      const r = existing ? await api("PUT", "orders/" + existing.id, payload) : await api("POST", "orders", payload);
      // newly created customers/items come back on next refresh; add them locally now
      if (!state.customers.has(r.order.customerId)) upsertCustomer({ id: r.order.customerId, name: r.order.customerName, area: "", contact: "", notes: "" });
      for (const l of r.order.lines) if (l.itemId && !state.items.has(l.itemId)) upsertItem({ id: l.itemId, name: l.item, category: l.cat === "cement" ? "cement" : "other", unit: l.unit });
      upsertOrders([r.order]);
      toast(existing ? "Sales order updated" : `Saved: ${r.order.customerName} · ${php(r.order.total)}`);
      close(r.order);
      if (andNew) openOrderEditor(null, { customerId: "" });
    } catch (e) {
      btns.forEach((b) => (b.disabled = false));
      if (e instanceof ApiError && e.status === 409 && e.body.duplicates) {
        const ok = await confirmDialog({
          title: "Possible double entry",
          message: `<div class="warn-box">${e.body.duplicates.map((d) => `<div>${d.kind === "so" ? `SO <b>${esc(d.match)}</b> is already on` : "Same customer and amount as"} ${esc(d.customerName)}'s SO dated ${esc(fmtDate(d.date))} (${esc(php(d.total))}).</div>`).join("")}</div><p>Save this sales order anyway? It will be <b>flagged</b> so an admin can check it.</p>`,
          ok: "Save anyway", kind: "danger solid",
        });
        if (ok) { allowDuplicate = true; save(andNew); }
        return;
      }
      err.textContent = e.message;
    }
  }
  $("[data-save]", dlg).addEventListener("click", () => save(false));
  const sn = $("[data-save-new]", dlg); sn && sn.addEventListener("click", () => save(true));
  dlg.addEventListener("keydown", (e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); save(false); } });

  renderLines();
  setTimeout(() => (o.customerId ? $("[name=so]", dlg) : custInput).focus(), 30);
}

// ------------------------------------------------------------------ pay dialog
const BANKS = ["BDO", "MBTC", "PNB", "EW", "LB", "CB", "BPI", "RCBC", "PBCOM", "SECB", "UCPB", "AUB", "GCASH"];
// Payment details: anyone enters them. Marking paid is a separate admin step (markPaid).
export function openPayDialog(orders) {
  const total = orders.reduce((s, o) => s + balanceOf(o), 0);
  const paidBefore = orders.reduce((s, o) => s + partialSum(o), 0);
  const prev = orders.length === 1 && orders[0].payment ? orders[0].payment : {};
  const editing = !!(prev.checkNo || prev.reference);
  let method = prev.method || "check";
  const body = `
    <div class="info-box"><b>${orders.length} sales order${orders.length > 1 ? "s" : ""} · ${esc(php(total))}${paidBefore ? ` balance (${esc(php(paidBefore))} already received)` : ""}</b>
      <div class="small" style="margin-top:4px;display:grid;gap:2px">${orders.slice(0, 8).map((o) => `<div>${esc(fmtDate(o.date))} · ${esc(custName(o))}${o.so ? " · SO " + esc(o.so) : ""}${o.dr ? " · DR " + esc(o.dr) : ""} · ${esc(php(o.total))}</div>`).join("")}${orders.length > 8 ? `<div>…and ${orders.length - 8} more</div>` : ""}</div>
    </div>
    ${prev.details ? `<div class="small muted">From the sheet: <b>${esc(prev.details)}</b></div>` : ""}
    <div class="seg" role="tablist" data-method>${["check", "cash", "online"].map((m) => `<button type="button" data-m="${m}" class="${m === method ? "on" : ""}">${m === "check" ? "Check" : m === "cash" ? "Cash" : "Online / deposit"}</button>`).join("")}</div>
    <div class="form-grid" data-fields></div>
    <div class="muted small">Enter the check number, or the receipt / OR number for cash, or the transfer reference. ${isAdmin() ? "After saving, mark it paid." : "An admin marks it paid once the details are in."}</div>
    <div class="error-text" data-err></div>`;
  const { dlg, close } = openModal({
    title: editing ? "Edit payment details" : "Add payment details", body, dismissable: false,
    footer: `<span class="spacer"></span><button class="btn" data-close>Cancel</button><button class="btn primary" data-ok>${icon("check")} Save details</button>`,
  });
  const fields = $("[data-fields]", dlg);
  const val = (n) => { const el = $(`[name=${n}]`, dlg); return el ? (n === "amount" ? unc(el.value) : el.value) : ""; };
  function renderFields() {
    const keep = { bank: val("bank") || prev.bank || "", checkNo: val("checkNo") || prev.checkNo || "", checkDate: val("checkDate") || prev.checkDate || "", reference: val("reference") || prev.reference || "", amount: val("amount") || (prev.amount != null ? prev.amount : total.toFixed(2)), receivedDate: val("receivedDate") || prev.receivedDate || today(), note: val("note") || prev.note || "" };
    fields.innerHTML = (method === "check" ? `
      <label class="field">Bank<input class="input" name="bank" list="banks" value="${esc(keep.bank)}" placeholder="BDO"></label>
      <label class="field">Check no. *<input class="input" name="checkNo" value="${esc(keep.checkNo)}" placeholder="845420"></label>
      <label class="field">Check date<input class="input" type="date" name="checkDate" value="${esc(keep.checkDate)}"></label>
      <label class="field">Date received<input class="input" type="date" name="receivedDate" value="${esc(keep.receivedDate)}"></label>`
      : method === "cash" ? `
      <label class="field span3">Receipt / OR no. or received by *<input class="input" name="reference" value="${esc(keep.reference)}" placeholder="OR 5521, received by Joy"></label>
      <label class="field">Date received<input class="input" type="date" name="receivedDate" value="${esc(keep.receivedDate)}"></label>`
      : `
      <label class="field">Bank / wallet<input class="input" name="bank" list="banks" value="${esc(keep.bank)}" placeholder="BDO"></label>
      <label class="field span2">Reference no. *<input class="input" name="reference" value="${esc(keep.reference)}" placeholder="Transfer / deposit reference"></label>
      <label class="field">Date received<input class="input" type="date" name="receivedDate" value="${esc(keep.receivedDate)}"></label>`) + `
      <label class="field">${orders.length > 1 ? "Check / payment total" : "Amount"}<input class="input num" name="amount" inputmode="decimal" value="${esc(keep.amount)}"></label>
      <label class="field span3">Note <span class="hint">(less, returns, partial)</span><input class="input" name="note" value="${esc(keep.note)}" placeholder="e.g. less 2 bags returned"></label>
      <datalist id="banks">${BANKS.map((b) => `<option value="${b}">`).join("")}</datalist>`;
    const amt = $("[name=amount]", dlg); if (amt) commaInput(amt);
    const first = $(method === "check" ? "[name=checkNo]" : "[name=reference]", dlg);
    setTimeout(() => first && first.focus(), 20);
  }
  $$("[data-method] button", dlg).forEach((b) => b.addEventListener("click", () => {
    method = b.dataset.m;
    $$("[data-method] button", dlg).forEach((x) => x.classList.toggle("on", x === b));
    renderFields();
  }));
  renderFields();
  $("[data-ok]", dlg).addEventListener("click", async () => {
    const err = $("[data-err]", dlg);
    err.textContent = "";
    const payment = { method, bank: val("bank"), checkNo: val("checkNo"), checkDate: val("checkDate"), reference: val("reference"), receivedDate: val("receivedDate"), amount: val("amount"), note: val("note") };
    if (method === "check" && !payment.checkNo.trim()) { err.textContent = "Enter the check number."; return; }
    if (method !== "check" && !payment.reference.trim()) { err.textContent = method === "cash" ? "Enter the receipt / OR number or who received the cash." : "Enter the reference number."; return; }
    const btn = $("[data-ok]", dlg); btn.disabled = true;
    try {
      const r = await api("POST", "orders/details", { ids: orders.map((o) => o.id), payment });
      upsertOrders(r.orders);
      toast(`Payment details saved · ${proofText(r.orders[0])}${isAdmin() && r.orders.some((x) => x.status === "unpaid") ? "" : r.orders.some((x) => x.status === "unpaid") ? " · waiting for an admin" : ""}`);
      close(true);
      if (isAdmin() && r.orders.every((x) => x.status === "unpaid")) markPaid(r.orders);
    } catch (e) { btn.disabled = false; err.textContent = e.message; }
  });
  return dlg;
}

// Admin only, and only for SOs that already have payment details.
export async function markPaid(orders) {
  if (!isAdmin()) { toast("Only an admin can mark a sales order paid.", "err"); return false; }
  const missing = orders.filter((o) => !payDetailsOk(o));
  if (missing.length) {
    toast(`${missing.length === 1 ? `${custName(missing[0])}${missing[0].so ? " SO " + missing[0].so : ""} has` : `${missing.length} of these have`} no payment details yet. Add them first.`, "err");
    return false;
  }
  // short payments: block, unless an admin gives a reason or keeps the balance open
  const seen = new Set(), shorts = [];
  for (const o of orders) {
    const sh = shortOf(o); if (!sh) continue;
    const key = o.payment.batch && o.payment.batch.ids ? o.payment.batch.ids.join(",") : o.id;
    if (seen.has(key)) continue; seen.add(key);
    shorts.push({ o, ...sh });
  }
  if (shorts.length) return shortPayDialog(orders, shorts);
  const total = orders.reduce((s, o) => s + o.total, 0);
  const ok = await confirmDialog({
    title: `Mark ${orders.length > 1 ? orders.length + " sales orders" : "as"} paid?`,
    message: `<div style="display:grid;gap:4px">${orders.slice(0, 8).map((o) => `<div>${esc(custName(o))}${o.so ? " · SO " + esc(o.so) : ""}${o.dr ? " · DR " + esc(o.dr) : ""} · <b>${esc(php(o.total))}</b><div class="small" style="color:var(--paid);font-weight:600">${esc(proofText(o))}</div></div>`).join("")}${orders.length > 8 ? `<div class="small">…and ${orders.length - 8} more</div>` : ""}<div style="margin-top:6px"><b>Total ${esc(php(total))}</b></div></div>`,
    ok: "Mark paid",
  });
  if (!ok) return false;
  try {
    const r = await api("POST", "orders/pay", { ids: orders.map((o) => o.id) });
    upsertOrders(r.orders);
    toast(`${r.orders.length} SO${r.orders.length > 1 ? "s" : ""} marked paid`, "paid");
    return true;
  } catch (e) { toast(e.message, "err"); return false; }
}

// The payment doesn't cover the SO: show the gap, then keep the balance open or mark paid with a reason.
function shortPayDialog(orders, shorts) {
  return new Promise((resolve) => {
    let result = false;
    const rows = shorts.map((g) => `<div class="short-row">
      <div><b>${g.count > 1 ? `${g.count} SOs on one payment` : esc(custName(g.o)) + (g.o.so ? " · SO " + esc(g.o.so) : "") + (g.o.dr ? " · DR " + esc(g.o.dr) : "")}</b><div class="small">${esc(proofText(g.o))}</div></div>
      <div class="short-nums"><span>Received <b>${esc(php(g.received))}</b></span><span>SO total <b>${esc(php(g.total))}</b></span><span class="short-gap">Short <b>${esc(php(g.short))}</b></span></div></div>`).join("");
    const { dlg, close } = openModal({
      title: "Payment is short", dismissable: false,
      body: `<div style="display:grid;gap:8px">${rows}</div>
        <div class="muted small">Check the amount against the actual check or receipt first. If it's right, keep the SO unpaid with the balance to follow, or mark it paid anyway with a reason.</div>
        <div class="form-grid">
          <label class="field span2">Reason to mark paid anyway<select class="input" name="reason"><option value="">Pick a reason…</option>${Object.entries(SHORT_REASONS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("")}</select></label>
          <label class="field span2">Note <span class="hint">(required for Other)</span><input class="input" name="note" placeholder="e.g. 1% EWT, 2307 to follow"></label>
        </div>
        <div class="error-text" data-err></div>`,
      footer: `<button class="btn" data-close>Cancel</button><span class="spacer"></span><button class="btn" data-partial>${icon("clock")} Keep unpaid · balance to follow</button><button class="btn paid" data-anyway>${icon("check")} Mark paid anyway</button>`,
      onClose: () => resolve(result),
    });
    const err = $("[data-err]", dlg);
    $("[data-partial]", dlg).addEventListener("click", async (e) => {
      e.currentTarget.disabled = true;
      try {
        const r = await api("POST", "orders/partial", { ids: shorts.map((g) => g.o.id) });
        upsertOrders(r.orders);
        const paidNow = r.orders.filter((x) => x.status === "paid").length;
        toast(`Part payment recorded${paidNow ? ` · ${paidNow} SO${paidNow > 1 ? "s" : ""} fully covered and marked paid` : ""} · balance stays unpaid`);
        result = true; close(true);
      } catch (x) { e.currentTarget.disabled = false; err.textContent = x.message; }
    });
    $("[data-anyway]", dlg).addEventListener("click", async (e) => {
      const reason = $("[name=reason]", dlg).value, note = $("[name=note]", dlg).value.trim();
      if (!reason) { err.textContent = "Pick a reason to mark it paid while short."; return; }
      if (reason === "other" && !note) { err.textContent = "Add a note saying why."; return; }
      e.currentTarget.disabled = true;
      try {
        const r = await api("POST", "orders/pay", { ids: orders.map((o) => o.id), short: { reason, note } });
        upsertOrders(r.orders);
        toast(`${r.orders.length} SO${r.orders.length > 1 ? "s" : ""} marked paid · short ${php(shorts.reduce((s, g) => s + g.short, 0))} (${SHORT_REASONS[reason]})`, "paid");
        result = true; close(true);
      } catch (x) { e.currentTarget.disabled = false; err.textContent = x.message; }
    });
  });
}

// ------------------------------------------------------------------ order drawer
export function openOrder(id) {
  const o = state.orders.find((x) => x.id === id);
  if (!o) { toast("That sales order was not found", "err"); return; }
  const flag = dupFlagFor(o);
  const together = sameDrOrders(o).slice(0, 8);
  const age = Math.max(0, daysBetween(o.date, today()));
  const bags = bagsOf(o);
  const p = o.payment || {};
  const canEdit = isAdmin() || o.status === "unpaid";
  const statusPill = o.status === "paid" ? `<span class="pill paid">${icon("check")} PAID</span>` : o.status === "cancelled" ? `<span class="pill cancelled">CANCELLED</span>` : `<span class="pill unpaid">UNPAID · ${age} day${age === 1 ? "" : "s"}</span>`;
  const payBlock = o.status === "paid" ? `
    <div class="paid-card">
      <h4>${icon("check")} Paid ${p.method === "cash" ? "in cash" : p.method === "online" ? "online" : p.method === "check" ? "by check" : ""}</h4>
      ${hasProof(o) ? `<div class="row">
        ${p.method === "check" ? `<div><span>Bank</span><b>${esc(p.bank || "—")}</b></div><div><span>Check no.</span><b>${esc(p.checkNo)}</b></div><div><span>Check date</span><b>${esc(p.checkDate ? fmtDate(p.checkDate) : "—")}</b></div>` : ""}
        ${p.method === "cash" || p.method === "online" ? `${p.bank ? `<div><span>Bank</span><b>${esc(p.bank)}</b></div>` : ""}<div><span>${p.method === "cash" ? "Receipt / received by" : "Reference"}</span><b>${esc(p.reference)}</b></div>` : ""}
        ${p.details && !p.method ? `<div><span>Check details (from sheet)</span><b>${esc(p.details)}</b></div>` : ""}
        ${p.amount != null ? `<div><span>Amount</span><b>${esc(php(p.amount))}</b></div>` : ""}
        ${p.receivedDate ? `<div><span>Received</span><b>${esc(fmtDate(p.receivedDate))}</b></div>` : ""}
      </div>` : o.proofApproved ? `<div class="ok-box">${icon("check")} <div><b>Approved without proof</b> by ${esc(o.proofApproved.name)} · ${esc(fmtDateTime(o.proofApproved.at))}${o.proofApproved.note ? `<div class="small">Note: ${esc(o.proofApproved.note)}</div>` : ""}</div>${isAdmin() ? `<button class="btn sm ghost" data-unapprove="proof">Undo</button>` : ""}</div>`
        : `<div class="row"><div><b>No check number or receipt recorded.</b> ${isAdmin() ? `Add the proof, or approve it as is.<div style="margin-top:8px"><button class="btn sm" data-approve="proof">${icon("check")} Approve without proof</button></div>` : "An admin needs to add the proof or approve it."}</div></div>`}
      ${p.batch ? `<div class="small">One payment for ${p.batch.count} sales orders${p.batch.checkAmount ? ` · check total ${esc(php(p.batch.checkAmount))}` : ""}</div>` : ""}
      ${p.short ? `<div class="short-note">${icon("flag")} <div><b>Paid short ${esc(php(p.short.amount))}</b>${p.short.count > 1 ? ` across ${p.short.count} SOs` : ""} · ${esc(p.short.reasonText)}${p.short.note ? ` · ${esc(p.short.note)}` : ""}<div class="small">Approved by ${esc(p.short.name)} · ${esc(fmtDateTime(p.short.at))}</div></div></div>`
        : p.amount != null && Math.abs(p.amount + partialSum(o) - o.total) >= 0.01 && !p.batch && !p.split ? `<div class="small">Difference vs SO total: ${esc(php(p.amount + partialSum(o) - o.total))}</div>` : ""}
      ${p.split ? `<div class="small">Part of a ${esc(php(p.split.checkAmount || 0))} payment spread over ${p.split.count} SOs</div>` : ""}
      ${p.note ? `<div class="small">Note: ${esc(p.note)}</div>` : ""}
      <div class="small" style="opacity:.85">${p.enteredByName ? `Details by ${esc(p.enteredByName)}${p.enteredAt ? " · " + esc(fmtDateTime(p.enteredAt)) : ""}<br>` : ""}Marked paid by ${esc(p.paidByName || p.markedByName || p.markedBy || "—")}${p.paidAt || p.markedAt ? " · " + esc(fmtDateTime(p.paidAt || p.markedAt)) : ""}</div>
    </div>` : o.status === "unpaid" && payDetailsOk(o) ? `
    <div class="ready-card">
      <h4>${icon("clock")} Payment details in · ${isAdmin() ? "ready for you to mark paid" : "waiting for an admin to mark it paid"}</h4>
      <div class="row">
        ${p.method === "check" ? `<div><span>Bank</span><b>${esc(p.bank || "—")}</b></div><div><span>Check no.</span><b>${esc(p.checkNo)}</b></div><div><span>Check date</span><b>${esc(p.checkDate ? fmtDate(p.checkDate) : "—")}</b></div>` : ""}
        ${p.method === "cash" || p.method === "online" ? `${p.bank ? `<div><span>Bank</span><b>${esc(p.bank)}</b></div>` : ""}<div><span>${p.method === "cash" ? "Receipt / received by" : "Reference"}</span><b>${esc(p.reference)}</b></div>` : ""}
        ${p.details && !p.method ? `<div><span>Check details (from sheet)</span><b>${esc(p.details)}</b></div>` : ""}
        ${p.amount != null ? `<div><span>Amount</span><b>${esc(php(p.amount))}</b></div>` : ""}
      </div>
      ${p.batch ? `<div class="small">One payment for ${p.batch.count} sales orders${p.batch.checkAmount ? ` · check total ${esc(php(p.batch.checkAmount))}` : ""}</div>` : ""}
      ${shortOf(o) ? `<div class="short-note">${icon("flag")} <div><b>Short ${esc(php(shortOf(o).short))}</b>: ${esc(php(shortOf(o).received))} received for ${esc(php(shortOf(o).total))}${shortOf(o).count > 1 ? ` (${shortOf(o).count} SOs)` : ""}.<div class="small">${isAdmin() ? "Marking it paid asks for a reason, or keeps the balance open." : "An admin decides: balance to follow, or paid with a reason."}</div></div></div>` : ""}
      ${p.note ? `<div class="small">Note: ${esc(p.note)}</div>` : ""}
      ${p.enteredByName ? `<div class="small" style="opacity:.85">Entered by ${esc(p.enteredByName)}${p.enteredAt ? " · " + esc(fmtDateTime(p.enteredAt)) : ""}</div>` : ""}
    </div>` : o.status === "unpaid" && partialSum(o) ? `<div class="unpaid-card">Part paid · <b>${esc(php(partialSum(o)))}</b> received · <b>balance ${esc(php(balanceOf(o)))}</b> · ${age} day${age === 1 ? "" : "s"} since delivery</div>` : o.status === "unpaid" ? `<div class="unpaid-card">Not yet paid · ${age} day${age === 1 ? "" : "s"} since delivery · no payment details yet${p.details ? ` · sheet note: ${esc(p.details)}` : ""}</div>` : `<div class="unpaid-card" style="background:var(--cancel-bg);color:var(--cancel)">Cancelled${o.cancelReason ? " · " + esc(o.cancelReason) : ""}</div>`;

  const dupBlock = flag ? `<div class="warn-box"><b>${icon("flag")} Possible double entry</b>${flag.groups.map((g) => g.orders.filter((x) => x.id !== o.id).map((x) => `<div>${g.kind === "so" ? `Same SO <b>${esc(g.so)}</b> as` : "Same customer and amount (same day or same DR) as"} <a href="#" data-open="${esc(x.id)}">${esc(custName(x))} · ${esc(fmtDate(x.date))} · ${esc(php(x.total))}${x.status === "paid" ? " (paid)" : ""}</a></div>`).join("")).join("")}
    ${o.duplicateSavedBy ? `<div class="small">Saved anyway by ${esc(o.duplicateSavedBy.name)} on ${esc(fmtDateTime(o.duplicateSavedBy.at))}.</div>` : ""}
    ${isAdmin() ? `<div><button class="btn sm" data-approve="double">${icon("check")} Approve</button> <span class="small">if both are correct, or cancel / delete the wrong one</span></div>` : `<div class="small">Only an admin can approve this.</div>`}</div>` : "";
  const dupOk = !flag && approvedDupFor(o);
  const dupOkBlock = dupOk ? `<div class="ok-box">${icon("check")} <div><b>Approved</b>, not a double entry · by ${esc(dupOk.name)} · ${esc(fmtDateTime(dupOk.at))}${dupOk.note ? `<div class="small">Note: ${esc(dupOk.note)}</div>` : ""}</div>${isAdmin() ? `<button class="btn sm ghost" data-unapprove="double">Undo</button>` : ""}</div>` : "";

  const body = `
    <div class="so-head">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">${statusPill}${needsProof(o) ? `<span class="pill flag">${icon("flag")} NO PROOF</span>` : ""}${flag ? `<span class="pill flag">${icon("flag")} ${flag.kind === "so" ? "SAME SO" : "POSSIBLE DOUBLE"}</span>` : ""}${dupOk || o.proofApproved ? `<span class="pill approved">${icon("check")} APPROVED</span>` : ""}</div>
      <a class="cust" href="#/customer/${esc(o.customerId)}" data-close style="text-decoration:none">${esc(custName(o))}</a>
      <div class="so-meta"><span>${esc(fmtDay(o.date))}</span>${o.so ? `<span>SO ${esc(o.so)}</span>` : ""}${o.dr ? `<span>DR ${esc(o.dr)}</span>` : ""}${o.delivery ? `<span>${esc(o.delivery)}</span>` : ""}${o.source === "sheet" ? `<span>From sheet: ${esc(o.sheetRef || "")}</span>` : ""}</div>
    </div>
    ${dupBlock}${dupOkBlock}
    ${together.length ? `<div class="note-box small"><b>Delivered together</b> on DR ${esc(o.dr)} with: ${together.map((x) => `<a href="#" data-open="${esc(x.id)}">${esc(custName(x))}${x.so ? " SO " + esc(x.so) : ""} · ${esc(fmtDate(x.date))} · ${esc(php(x.total))}</a>`).join(" · ")}</div>` : ""}
    ${payBlock}
    ${(o.partials || []).length ? `<div class="partials"><h4>Part payments received</h4>${o.partials.map((x) => `<div class="partial-row"><span>${esc(x.receivedDate ? fmtDate(x.receivedDate) : "")} · ${esc(x.method === "check" ? `${x.bank ? x.bank + " " : ""}#${x.checkNo}` : x.reference || x.details || "")}${x.split ? ` · part of a ${esc(php(x.split.checkAmount || 0))} payment for ${x.split.count} SOs` : ""}</span><b>${esc(php(x.amount))}</b></div>`).join("")}<div class="partial-row total"><span>Balance${o.status === "paid" ? " (closed)" : ""}</span><b>${esc(php(balanceOf(o)))}</b></div></div>` : ""}
    <div class="table-wrap"><table class="t">
      <thead><tr><th>Item</th><th class="num">Qty</th><th class="num">Price</th><th class="num">Amount</th></tr></thead>
      <tbody>${o.lines.map((l) => `<tr><td>${isCementLine(l) ? `<i class="dot" style="background:${brandColor(itemName(l))}"></i>` : ""}${esc(itemName(l))}${l.cat === "adj" ? "" : ""}</td><td class="num">${l.cat === "adj" ? "" : esc(fmtNum(l.qty) + (l.unit ? " " + l.unit : ""))}</td><td class="num">${l.cat === "adj" ? "" : esc(php(l.price))}</td><td class="num">${esc(php(l.amount))}</td></tr>`).join("")}</tbody>
      <tfoot><tr><td>Total${Object.keys(bags).length ? ` <span class="muted small" style="font-weight:500">· ${Object.entries(bags).map(([k, v]) => `${esc(k)} ${fmtNum(v)}`).join(", ")} bags</span>` : ""}</td><td></td><td></td><td class="num">${esc(php(o.total))}</td></tr></tfoot>
    </table></div>
    ${o.notes ? `<dl class="kv"><dt>Notes</dt><dd>${esc(o.notes)}</dd></dl>` : ""}
    <div class="audit">
      <div>Entered by ${esc(o.createdByName || o.createdBy || "—")}${o.createdAt && o.source !== "sheet" ? " · " + esc(fmtDateTime(o.createdAt)) : ""}</div>
      ${o.updatedAt ? `<div>Last changed by ${esc(o.updatedByName || o.updatedBy)} · ${esc(fmtDateTime(o.updatedAt))}</div>` : ""}
    </div>`;
  const admin = isAdmin();
  const footer = `
    ${admin && o.status !== "cancelled" ? `<button class="btn danger sm" data-cancel>Cancel SO</button>` : ""}
    ${admin && o.status === "cancelled" ? `<button class="btn sm" data-restore>Restore</button><button class="btn danger sm" data-delete>Delete</button>` : ""}
    <span class="spacer"></span>
    <button class="btn sm" data-print>${icon("print")} Print</button>
    ${canEdit && o.status !== "cancelled" ? `<button class="btn sm" data-edit>${icon("edit")} Edit</button>` : ""}
    ${admin && o.status === "paid" ? `<button class="btn sm" data-unpay>Mark unpaid</button><button class="btn sm" data-proof>${hasProof(o) ? "Edit details" : "Add details"}</button>` : ""}
    ${o.status === "unpaid" ? `<button class="btn sm ${payDetailsOk(o) ? "" : "primary"}" data-proof>${payDetailsOk(o) ? "Edit payment details" : "Add payment details"}</button>` : ""}
    ${admin && o.status === "unpaid" ? `<button class="btn paid" data-pay ${payDetailsOk(o) ? "" : `disabled title="Add the payment details first"`}>${icon("check")} Mark paid</button>` : ""}`;
  const { dlg, close } = openModal({ title: "Sales order", body, footer, drawer: true });
  const on = (sel, fn) => { const el = $(sel, dlg); el && el.addEventListener("click", fn); };
  on("[data-edit]", () => { close(); openOrderEditor(o); });
  on("[data-pay]", async () => { if (await markPaid([o])) close(); });
  on("[data-proof]", () => { close(); openPayDialog([o]); });
  on("[data-print]", async () => { const { printOrder } = await import("./reports.js"); printOrder(o); });
  $$("[data-open]", dlg).forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); close(); openOrder(a.dataset.open); }));
  $$("[data-approve]", dlg).forEach((b) => b.addEventListener("click", async () => {
    if (b.disabled) return;
    b.disabled = true;
    const kind = b.dataset.approve;
    const ids = kind === "double" ? [...new Set(flag.groups.flatMap((g) => g.orders.map((x) => x.id)))] : [o.id];
    const note = await promptDialog(kind === "double" ? `Approve ${ids.length} sales orders as correct?` : "Approve as paid without proof?", "Note (optional)", kind === "double" ? "e.g. two separate deliveries, checked with manager" : "e.g. paid in 2025, check not recorded");
    if (note === null) { b.disabled = false; return; }
    try { const r = await api("POST", "orders/approve", { ids, kind, note }); upsertOrders(r.orders); toast("Approved"); close(); } catch (e) { b.disabled = false; toast(e.message, "err"); }
  }));
  $$("[data-unapprove]", dlg).forEach((b) => b.addEventListener("click", async () => {
    const kind = b.dataset.unapprove;
    const g = duplicateGroups().filter((x) => x.orders.some((y) => y.id === o.id));
    const ids = kind === "double" ? [...new Set(g.flatMap((x) => x.orders.map((y) => y.id)))] : [o.id];
    if (!(await confirmDialog({ title: "Take back the approval?", message: "<p>The flag will show again until an admin approves it or fixes the entry.</p>", ok: "Take back" }))) return;
    try { const r = await api("POST", "orders/unapprove", { ids, kind }); upsertOrders(r.orders); toast("Approval taken back"); close(); } catch (e) { toast(e.message, "err"); }
  }));
  on("[data-unpay]", async () => {
    if (!(await confirmDialog({ title: "Mark as unpaid?", message: `<p>The payment details (${esc(proofText(o) || "none")}) stay on the SO so they can be fixed. An admin can mark it paid again.</p>`, ok: "Mark unpaid" }))) return;
    try { const r = await api("POST", "orders/unpay", { ids: [o.id] }); upsertOrders(r.orders); toast("Marked unpaid"); close(); } catch (e) { toast(e.message, "err"); }
  });
  on("[data-cancel]", async () => {
    const reason = await promptDialog("Cancel this sales order?", "Reason (optional)", "e.g. customer cancelled, wrong entry");
    if (reason === null) return;
    try { const r = await api("POST", "orders/cancel", { ids: [o.id], reason }); upsertOrders(r.orders); toast("Sales order cancelled"); close(); } catch (e) { toast(e.message, "err"); }
  });
  on("[data-restore]", async () => {
    try { const r = await api("POST", "orders/restore", { ids: [o.id] }); upsertOrders(r.orders); toast("Restored"); close(); } catch (e) { toast(e.message, "err"); }
  });
  on("[data-delete]", async () => {
    if (!(await confirmDialog({ title: "Delete this sales order?", message: "<p>It will disappear from all lists and reports. A copy is kept in the server's trash.</p>", ok: "Delete", kind: "danger solid" }))) return;
    try { await api("DELETE", "orders/" + o.id); removeOrder(o.id); toast("Deleted"); close(); } catch (e) { toast(e.message, "err"); }
  });
}

export function promptDialog(title, label, placeholder = "", value = "") {
  return new Promise((resolve) => {
    let val = null;
    openModal({
      title: esc(title),
      body: `<label class="field">${esc(label)}<input class="input" data-v value="${esc(value)}" placeholder="${esc(placeholder)}"></label>`,
      footer: `<span class="spacer"></span><button class="btn" data-close>Back</button><button class="btn primary" data-ok>OK</button>`,
      onMount: (dlg, close) => {
        const inp = $("[data-v]", dlg); inp.focus();
        const done = () => { val = inp.value; close(); };
        $("[data-ok]", dlg).addEventListener("click", done);
        inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); done(); } });
      },
      onClose: () => resolve(val),
    });
  });
}
