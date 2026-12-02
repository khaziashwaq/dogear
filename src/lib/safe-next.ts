/**
 * Where to send a reader after sign-in: a path on this site, or `fallback`.
 *
 * Only a single-slash path is accepted. Browsers read "\" as "/" and drop tabs and newlines inside
 * URLs, so "//evil.example", "/\evil.example" and "/\t/evil.example" would all leave the site; any
 * backslash or control character is refused outright. As a last check the path must resolve to
 * the same origin.
 */
export function safeNext(next: unknown, fallback = "/home"): string {
  if (typeof next !== "string" || next.length > 2048) return fallback;
  if (!next.startsWith("/") || next.startsWith("//")) return fallback;
  if (/[\\\u0000-\u001f\u007f]/.test(next)) return fallback;
  try {
    const base = "https://dogear.invalid";
    const url = new URL(next, base);
    if (url.origin !== base) return fallback;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}
