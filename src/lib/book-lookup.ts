import "server-only";
import { cache } from "react";
import { getStore } from "@/lib/auth";
import { signBook } from "@/lib/book-sig";
import { OpenLibraryUnavailable, getOpenLibraryWork } from "@/lib/openlibrary";
import type { Book } from "@/lib/types";
import { isOlWorkId } from "@/lib/utils";

/**
 * Resolve a /book/[key] param: our slug, or an Open Library work id (OL…W). For a work not in our
 * catalogue yet, `edition` (from a search result) picks which printing's title and cover to show.
 */
export const lookupBook = cache(async (key: string, edition?: string | null): Promise<Book | null> => {
  const store = await getStore();
  if (isOlWorkId(key)) {
    const saved = await store.getBookByOlWorkId(key);
    if (saved) return saved;
    const remote = await getOpenLibraryWork(key, edition);
    return remote ? signBook<Book>({ ...remote, id: null, slug: null }) : null;
  }
  return store.getBookBySlug(key.toLowerCase());
});

/**
 * For the book page: as lookupBook, but patient with Open Library (the page streams a skeleton meanwhile),
 * and "unavailable" when it didn't answer, so a slow Open Library isn't reported as "Book not found".
 */
export const lookupBookPage = cache(async (key: string, edition?: string | null): Promise<Book | null | "unavailable"> => {
  if (!isOlWorkId(key)) return lookupBook(key, edition);
  const store = await getStore();
  const saved = await store.getBookByOlWorkId(key);
  if (saved) return saved;
  try {
    const remote = await getOpenLibraryWork(key, edition, 12_000, { strict: true });
    return remote ? signBook<Book>({ ...remote, id: null, slug: null }) : null;
  } catch (e) {
    if (e instanceof OpenLibraryUnavailable) return "unavailable";
    throw e;
  }
});
