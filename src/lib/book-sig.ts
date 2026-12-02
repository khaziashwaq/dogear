import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Book, BookInput } from "@/lib/types";

// Open Library results reach the browser before they're in our catalogue, and come back when a reader
// shelves one. The server signs each result it fetched itself, so that when it returns it can be saved
// straight away (fast) without trusting what the browser sent: an unsigned or altered copy is looked up
// on Open Library again instead, and never written to the shared catalogue as-is.

// On globalThis: route handlers and pages are separate bundles, each with its own copy of this module.
const g = globalThis as unknown as { __dogearBookSigKey?: Buffer };
function secret() {
  if (!g.__dogearBookSigKey) {
    const base = (process.env.BOOK_REF_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
    // Demo mode (one local process, no keys): a per-process key; signatures just lapse on restart.
    g.__dogearBookSigKey = base ? createHmac("sha256", base).update("dogear book reference v1").digest() : randomBytes(32);
  }
  return g.__dogearBookSigKey;
}

type Signable = Omit<BookInput, "subjects" | "sig">;

const s = (v: string | null | undefined) => (typeof v === "string" ? v.trim() : "");
/** Field by field, normalised the way the action's schema normalises them (trimmed, empty = null). */
function canonical(b: Signable) {
  return JSON.stringify([
    s(b.olWorkId), s(b.olEditionId), s(b.title), s(b.subtitle), (b.authors ?? []).map(s), s(b.description), s(b.coverUrl),
    s(b.isbn13), s(b.isbn10), b.publishedYear ?? null, s(b.publisher), b.pageCount ?? null, s(b.language), b.genres ?? [], b.moods ?? [],
  ]);
}

const mac = (b: Signable) => createHmac("sha256", secret()).update(canonical(b)).digest("base64url");

export function verifyBookSig(b: Signable, sig: string | null | undefined): boolean {
  if (!sig || !b.olWorkId) return false;
  const given = Buffer.from(sig);
  const expected = Buffer.from(mac(b));
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Sign an Open Library book (one not in our catalogue yet) on its way to the browser. */
export function signBook<T extends Book>(b: T): T {
  if (b.id || !b.olWorkId) return b;
  const { sig: _old, subjects: _subjects, ...rest } = b;
  void _old;
  void _subjects;
  return { ...b, sig: mac(rest) };
}
