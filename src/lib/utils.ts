import clsx, { type ClassValue } from "clsx";

export function cn(...inputs: ClassValue[]) {
  return clsx(inputs);
}

export function slugify(input: string, max = 80): string {
  return input
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/g, "") || "book";
}

export function isOlWorkId(value: string): boolean {
  return /^OL\d+W$/.test(value);
}

export function coverFromIsbn(isbn: string, size: "S" | "M" | "L" = "L") {
  return `https://covers.openlibrary.org/b/isbn/${isbn}-${size}.jpg?default=false`;
}

export function coverFromId(id: number | string, size: "S" | "M" | "L" = "L") {
  return `https://covers.openlibrary.org/b/id/${id}-${size}.jpg?default=false`;
}

/** Normalise a rating to the nearest half star between 0.5 and 5, or null. */
export function normaliseRating(value: unknown): number | null {
  const n = typeof value === "string" ? Number(value) : (value as number);
  if (n == null || Number.isNaN(n) || n <= 0) return null;
  return Math.min(5, Math.max(0.5, Math.round(n * 2) / 2));
}

export function authorLine(authors: string[]): string {
  if (authors.length === 0) return "Unknown author";
  if (authors.length <= 2) return authors.join(" & ");
  return `${authors[0]} et al.`;
}

/** "just now", "5m", "6h", "3d", "2w", then a date. In client components use <TimeAgo>, which renders it without hydration mismatches. */
export function timeAgo(iso: string, now = Date.now(), timeZone?: string): string {
  const diff = Math.max(0, now - new Date(iso).getTime());
  const m = Math.floor(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d`;
  const w = Math.floor(d / 7);
  if (d < 30) return `${w}w`;
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: d > 330 ? "numeric" : undefined, timeZone });
}

/** "3 Oct 2026". In client components use <LocalDate>, which renders it without hydration mismatches. */
export function formatDate(iso: string | null, timeZone?: string): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone });
}

/** Today in the reader's own time zone, as a date input wants it (YYYY-MM-DD). toISOString() would give the UTC date. */
export function todayInputValue(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function plural(n: number, one: string, many = `${one}s`) {
  return `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "·";
  return (parts[0][0] + (parts[1]?.[0] ?? "")).toUpperCase();
}

/** Deterministic small hash for picking palettes, rotations, etc. */
export function hash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** A tasteful, deterministic tilt in degrees for scrapbook-y elements. */
export function tilt(seed: string, max = 2): number {
  return ((hash(seed) % 1000) / 1000) * max * 2 - max;
}

export function excerpt(text: string, max = 220): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return clean.slice(0, max).replace(/\s+\S*$/, "") + "…";
}

export const USERNAME_RE = /^[a-z0-9_.]{3,24}$/;

/** A title for matching: accents, case, punctuation and a leading "The/A/An" don't count. */
export function matchTitle(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/^(the|a|an) /, "");
}

/**
 * Two records are the same book when the titles match (see matchTitle) and so does the first author's
 * surname: "Song of Achilles" by Madeline Miller is "The Song of Achilles" by Madeline Miller.
 */
export function bookMatchKey(book: { title: string; authors: string[] }): string {
  const surname = matchTitle(book.authors[0] ?? "").split(" ").pop() ?? "";
  return `${matchTitle(book.title)}|${surname}`;
}

/**
 * An ISBN typed or pasted any common way ("978-1-63557-563-7", "0 7475 3269 9"), as ISBN-13 (and the
 * ISBN-10 it came from), or null when the text isn't one.
 */
export function parseIsbn(text: string): { isbn13: string; isbn10: string | null } | null {
  const raw = text.trim().replace(/^isbn(?:-1[03])?:?\s*/i, "");
  if (!/^[\d\s-]+[\dXx]$/.test(raw)) return null;
  const clean = raw.replace(/[\s-]/g, "").toUpperCase();
  if (/^97[89]\d{10}$/.test(clean)) return { isbn13: clean, isbn10: null };
  if (!/^\d{9}[\dX]$/.test(clean)) return null;
  const body = `978${clean.slice(0, 9)}`;
  const sum = [...body].reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0);
  return { isbn13: `${body}${(10 - (sum % 10)) % 10}`, isbn10: clean };
}

/** The words of a search, for matching each one anywhere in a title or author list. */
export function searchWords(q: string, max = 6): string[] {
  return q.toLowerCase().split(/\s+/).map((w) => w.replace(/[%_,()*\\"]/g, "")).filter(Boolean).slice(0, max);
}

/** Usernames nobody can claim: they'd read as the site speaking, or collide with a page name. */
const RESERVED_USERNAMES = new Set([
  "about", "admin", "administrator", "anonymous", "api", "app", "auth", "dogear", "dogear.app", "help", "home", "login", "logout",
  "me", "mod", "moderator", "moderators", "null", "official", "privacy", "root", "security", "settings", "signup", "staff",
  "support", "system", "team", "terms", "undefined", "www",
]);
export function isReservedUsername(username: string): boolean {
  const u = username.toLowerCase();
  return RESERVED_USERNAMES.has(u) || /^dogear[._]/.test(u) || /^(admin|support|moderator)[._]?\d*$/.test(u);
}
