// Demo sign-in helpers. Same names as the real server/auth.mjs, but browser-only and
// simple: the demo has made-up accounts and its data never leaves this browser.
// The real app uses scrypt password hashes and HMAC-signed session tokens.
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

export async function hashPassword(p) {
  return "sha256$" + hex(await crypto.subtle.digest("SHA-256", enc.encode("northern-demo:" + p)));
}
export async function verifyPassword(p, stored) { return !!stored && stored === (await hashPassword(p)); }
export function signToken(user) {
  return "demo." + btoa(JSON.stringify({ u: user.username, v: user.tokenVersion || 0, exp: Date.now() + 30 * 864e5 }));
}
export function readToken(t) {
  if (!t || !t.startsWith("demo.")) return null;
  try { const p = JSON.parse(atob(t.slice(5))); return p.exp > Date.now() ? p : null; } catch { return null; }
}
export const safeEqual = (a, b) => !!a && String(a) === String(b);
export const throttled = () => false;
export const noteFail = () => {};
export const clearFails = () => {};
export const setupCodeOk = () => false;
export const syncKeyOk = () => false;
export const haveSecret = () => true;
export const useStoredSecret = () => {};
export const newSecret = () => "demo";
