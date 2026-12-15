// Demo storage: the same small surface as the real Netlify Blobs store, kept in this
// browser's localStorage. Every record is its own key ("o/<id>", "c/<id>", "u/<name>"…).
const KEY = "northern-demo-db-v2";
let db = {};
try { db = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { db = {}; }
const etags = {};
let timer;
function save() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { console.warn("Demo data could not be saved", e); }
  }, 30);
}
const copy = (v) => (v === undefined ? v : structuredClone(v));
const tag = (k) => String(etags[k] || 0);

export function isEmpty() { return Object.keys(db).length === 0; }
export function resetAll() { db = {}; for (const k in etags) delete etags[k]; localStorage.removeItem(KEY); }
export function flush() { clearTimeout(timer); localStorage.setItem(KEY, JSON.stringify(db)); }

export async function loadAll(prefix) {
  return Object.keys(db).filter((k) => k.startsWith(prefix)).map((k) => copy(db[k]));
}
export async function getOne(key) {
  return key in db ? { data: copy(db[key]), etag: tag(key) } : null;
}
export async function put(key, data, opts = {}) {
  if (opts.onlyIfNew && key in db) return { modified: false };
  if (opts.onlyIfMatch && (!(key in db) || tag(key) !== opts.onlyIfMatch)) return { modified: false };
  db[key] = copy(data);
  etags[key] = (etags[key] || 0) + 1;
  save();
  return { modified: true, etag: tag(key) };
}
export async function del(key) {
  delete db[key];
  delete etags[key];
  save();
}
// bulk write used only by the demo seed
export function putRaw(key, data) { db[key] = data; }
