// Small SVG bar charts (grouped or stacked) with a per-column hover tooltip.
import { esc } from "./core.js";

let tipEl;
let chartSeq = 0;
function tip() {
  if (!tipEl) { tipEl = document.createElement("div"); tipEl.className = "tip hidden"; document.body.appendChild(tipEl); }
  return tipEl;
}
function niceMax(v) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}
// a bar with only its data-end (top) rounded
function barPath(x, y, w, h, r) {
  if (h <= 0) return "";
  r = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/**
 * opts: { categories: string[], series: [{name, color, values:number[]}], stacked?: bool,
 *         format(v), axisFormat(v), title?(i), onClick?(i), height? }
 */
export function barChart(el, opts) {
  const W = 680, H = opts.height || 230, padL = 52, padR = 8, padT = 10, padB = 26;
  const n = opts.categories.length;
  const iw = W - padL - padR, ih = H - padT - padB;
  const colW = iw / Math.max(n, 1);
  const totals = opts.categories.map((_, i) => opts.stacked ? opts.series.reduce((s, se) => s + (se.values[i] || 0), 0) : Math.max(...opts.series.map((se) => se.values[i] || 0)));
  const max = niceMax(Math.max(...totals, 0));
  const y = (v) => padT + ih - (v / max) * ih;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opts.label || "chart")}">`;
  // glass look: each series fills with a light-to-deep gradient of its own color
  const gid = "cg" + (++chartSeq);
  svg += "<defs>" + opts.series.map((se, j) => `<linearGradient id="${gid}-${j}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:${se.color};stop-opacity:1"/><stop offset="1" style="stop-color:${se.color};stop-opacity:.62"/></linearGradient>`).join("") + "</defs>";
  const fillOf = (se) => `url(#${gid}-${opts.series.indexOf(se)})`;
  for (const t of ticks) svg += `<line class="grid-line" x1="${padL}" x2="${W - padR}" y1="${y(t)}" y2="${y(t)}"/><text class="axis-label" x="${padL - 8}" y="${y(t) + 4}" text-anchor="end">${esc((opts.axisFormat || opts.format)(t))}</text>`;
  const groupW = Math.min(colW * 0.72, opts.stacked ? 34 : 44);
  opts.categories.forEach((c, i) => {
    const cx = padL + colW * i + colW / 2;
    if (opts.stacked) {
      let acc = 0;
      const segs = opts.series.map((se) => ({ se, v: se.values[i] || 0 })).filter((s) => s.v > 0);
      segs.forEach((s, k) => {
        const y0 = y(acc), y1 = y(acc + s.v);
        const gap = k < segs.length - 1 ? 0 : 0;
        const h = Math.max(0, y0 - y1 - (k > 0 ? 2 : 0));
        const top = k === segs.length - 1;
        svg += top ? `<path d="${barPath(cx - groupW / 2, y1, groupW, h, 4)}" fill="${fillOf(s.se)}"/>` : `<rect x="${cx - groupW / 2}" y="${y1 + gap}" width="${groupW}" height="${h}" fill="${fillOf(s.se)}"/>`;
        acc += s.v;
      });
    } else {
      const k = opts.series.length;
      const bw = (groupW - 2 * (k - 1)) / k;
      opts.series.forEach((se, j) => {
        const v = se.values[i] || 0;
        const x = cx - groupW / 2 + j * (bw + 2);
        svg += `<path d="${barPath(x, y(v), bw, y(0) - y(v), 4)}" fill="${fillOf(se)}"/>`;
      });
    }
    svg += `<text class="axis-label" x="${cx}" y="${H - 8}" text-anchor="middle">${esc(c)}</text>`;
    svg += `<rect class="hit" data-i="${i}" x="${padL + colW * i}" y="${padT}" width="${colW}" height="${ih}"/>`;
  });
  svg += `<line x1="${padL}" x2="${W - padR}" y1="${y(0)}" y2="${y(0)}" stroke="#cbd5e1"/></svg>`;
  el.classList.add("chart");
  el.innerHTML = svg;
  const t = tip();
  el.querySelectorAll(".hit").forEach((r) => {
    const i = +r.dataset.i;
    r.addEventListener("mousemove", (e) => {
      const rows = opts.series.map((se) => ({ se, v: se.values[i] || 0 })).filter((s) => !opts.stacked || s.v > 0);
      t.innerHTML = `<b>${esc(opts.title ? opts.title(i) : opts.categories[i])}</b>` + rows.map((s) => `<div class="r"><span><i class="dot" style="background:${s.se.color}"></i>${esc(s.se.name)}</span><span>${esc(opts.format(s.v))}</span></div>`).join("") + (opts.stacked && rows.length > 1 ? `<div class="r" style="border-top:1px solid #334155;margin-top:4px;padding-top:4px"><span>Total</span><span>${esc(opts.format(totals[i]))}</span></div>` : "");
      t.classList.remove("hidden");
      const x = Math.min(e.clientX + 14, window.innerWidth - t.offsetWidth - 10);
      t.style.left = x + "px";
      t.style.top = Math.max(8, e.clientY - t.offsetHeight - 10) + "px";
    });
    r.addEventListener("mouseleave", () => t.classList.add("hidden"));
    if (opts.onClick) r.addEventListener("click", () => { t.classList.add("hidden"); opts.onClick(i); });
  });
}

export function legend(series) {
  return `<div class="legend">${series.map((s) => `<span><i class="dot" style="background:${s.color}"></i>${esc(s.name)}</span>`).join("")}</div>`;
}
