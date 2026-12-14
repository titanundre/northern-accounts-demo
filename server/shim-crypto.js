// The one piece of node:crypto the API uses, for the browser.
export function randomBytes(n) {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return { toString: () => [...a].map((b) => b.toString(16).padStart(2, "0")).join("") };
}
