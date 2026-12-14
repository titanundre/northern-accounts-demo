// Demo start-up: runs the real API (server/api.js) inside the page instead of on a server.
// Every fetch("/api/…") the app makes is answered here, from data kept in localStorage.
import { handle } from "../server/api.js";
import { isEmpty, resetAll, flush } from "../server/store.js";
import { seed } from "./seed.js";

if (isEmpty()) { await seed(); flush(); }

const realFetch = window.fetch.bind(window);
window.fetch = (input, init) => {
  const url = typeof input === "string" ? input : input.url;
  if (url.startsWith("/api/")) return handle(new Request("https://demo.local" + url, init));
  return realFetch(input, init);
};

window.resetDemo = () => {
  if (!confirm("Reset the demo? Your changes are wiped and fresh made-up data is loaded.")) return;
  resetAll();
  localStorage.removeItem("northern.token");
  location.hash = "";
  location.reload();
};
const ribbon = document.createElement("div");
ribbon.className = "demo-ribbon";
ribbon.innerHTML = `<b>Demo</b> · made-up data, saved only in this browser · <a href="#" onclick="resetDemo();return false">Reset</a>`;
document.body.appendChild(ribbon);

await import("../js/app.js");
