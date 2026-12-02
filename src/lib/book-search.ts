import "server-only";
import type { DataStore } from "@/lib/data/store";
import { isStudyAid, openLibraryAuthorWorks, openLibrarySubjectWorks, searchOpenLibrary, summaryToBook } from "@/lib/openlibrary";
import type { Book } from "@/lib/types";
import { bookMatchKey } from "@/lib/utils";

/** Our catalogue alone: answers in milliseconds. */
export function searchCatalogue(store: DataStore, query: string) {
  return store.searchBooks(query, 8) as Promise<Book[]>;
}

/** Our catalogue first, then Open Library, de-duplicated. */
export async function searchEverywhere(store: DataStore, query: string): Promise<Book[]> {
  const [local, remote] = await Promise.all([searchCatalogue(store, query), searchOpenLibrary(query, 12)]);
  const seen = new Set(local.flatMap((b) => [b.olWorkId, b.isbn13, bookMatchKey(b)].filter(Boolean)));
  return [
    ...local,
    ...remote.filter((b) => !seen.has(b.olWorkId) && !(b.isbn13 && seen.has(b.isbn13)) && !seen.has(bookMatchKey(b))),
  ].slice(0, 16);
}

function merge(local: Book[], remote: Book[], max: number): Book[] {
  const seen = new Set(local.flatMap((b) => [b.olWorkId, b.isbn13, bookMatchKey(b)].filter(Boolean)));
  const out = [...local];
  for (const b of remote) {
    const key = bookMatchKey(b);
    if (seen.has(b.olWorkId) || seen.has(key)) continue;
    seen.add(key);
    out.push(b);
  }
  return out.filter((b) => !isStudyAid(b.title)).slice(0, max);
}

/** An author's own best-known books (not every title that mentions them): for onboarding's starting shelf. */
export async function searchByAuthor(store: DataStore, name: string): Promise<Book[]> {
  const [local, remote] = await Promise.all([store.searchBooks(name, 8), openLibraryAuthorWorks(name, 20)]);
  const surname = name.trim().toLowerCase().split(/\s+/).pop() ?? "";
  const byThem = (local as Book[]).filter((b) => b.authors.some((a) => a.toLowerCase().includes(surname)));
  return merge(byThem, (remote ?? []).map(summaryToBook), 16);
}

/** The most widely read books in a genre (Open Library's subject lists), not a keyword match on its name. */
export async function searchBySubject(store: DataStore, genre: string): Promise<Book[]> {
  const [local, remote] = await Promise.all([store.booksByGenre(genre, 8), openLibrarySubjectWorks(genre, 24)]);
  return merge(local, (remote ?? []).map(summaryToBook), 16);
}
