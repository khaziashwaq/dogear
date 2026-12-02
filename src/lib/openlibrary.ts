import "server-only";
import { signBook } from "@/lib/book-sig";
import type { Book, BookInput } from "@/lib/types";
import { subjectsToMoods } from "@/lib/moods";
import { displayTitle, normSubjects } from "@/lib/suggestions/engine";
import { coverFromId, parseIsbn } from "@/lib/utils";

// Open Library API — https://openlibrary.org/developers/api
// All calls are server-side, cached for an hour, and time out quickly so a slow
// or unreachable Open Library never blocks a page: callers get [] / null instead.

const BASE = "https://openlibrary.org";
const HEADERS = { "User-Agent": "dogear/1.0 (social reading app)", Accept: "application/json" };

/** Open Library didn't answer (timeout, network, 5xx), as opposed to answering "no such record". */
export class OpenLibraryUnavailable extends Error {
  constructor() {
    super("Open Library didn't respond.");
    this.name = "OpenLibraryUnavailable";
  }
}

/** null for a missing record or any failure; with `strict`, a failure throws OpenLibraryUnavailable instead. */
async function getJson<T>(path: string, revalidate = 3600, timeoutMs = 4500, strict = false): Promise<T | null> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      headers: HEADERS,
      next: { revalidate },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    if (strict) throw new OpenLibraryUnavailable();
    return null;
  }
  if (!res.ok) {
    if (strict && (res.status >= 500 || res.status === 429)) throw new OpenLibraryUnavailable();
    return null;
  }
  try {
    return (await res.json()) as T;
  } catch {
    if (strict) throw new OpenLibraryUnavailable();
    return null;
  }
}

const GENRE_KEYWORDS: [string, RegExp][] = [
  ["fantasy", /fantasy|magic|dragons|wizards/i],
  ["sci-fi", /science fiction|dystopi|space|robots|time travel/i],
  ["romance", /romance|love stories/i],
  ["horror", /horror|ghost|haunted|supernatural/i],
  ["gothic", /gothic/i],
  ["mystery", /mystery|detective|crime|thriller|suspense/i],
  ["historical fiction", /historical fiction|history/i],
  ["mythology", /mytholog|greek|legends/i],
  ["memoir", /memoir|biography|autobiography/i],
  ["poetry", /poetry|poems/i],
  ["essays", /essays/i],
  ["classics", /classic/i],
  ["dark academia", /universities and colleges|college students|boarding schools/i],
  ["contemporary", /contemporary|domestic fiction/i],
  ["literary fiction", /literary|psychological fiction|fiction, general/i],
];

export function subjectsToGenres(subjects: string[] = []): string[] {
  const joined = subjects.slice(0, 40).join(" | ");
  return GENRE_KEYWORDS.filter(([, re]) => re.test(joined)).map(([g]) => g).slice(0, 4);
}

interface SearchDoc {
  key: string;
  title: string;
  subtitle?: string;
  author_name?: string[];
  first_publish_year?: number;
  cover_i?: number;
  isbn?: string[];
  number_of_pages_median?: number;
  subject?: string[];
  publisher?: string[];
  cover_edition_key?: string;
  /** With `lang=en`, the edition that best matches the query (e.g. an English Penguin Classics printing). */
  editions?: { docs?: { key?: string; title?: string; cover_i?: number; publisher?: string[] }[] };
}

function docToBook(d: SearchDoc): Book {
  const ed = d.editions?.docs?.[0];
  const isbn13 = d.isbn?.find((i) => /^97[89]\d{10}$/.test(i)) ?? null;
  const isbn10 = d.isbn?.find((i) => /^\d{9}[\dX]$/.test(i)) ?? null;
  // Only Open Library's own cover ids: an ISBN cover URL is a guess, and for most obscure editions it 404s.
  return {
    id: null,
    slug: null,
    // A work's own record is often its first edition (Russian for Dostoevsky); show the matching English edition.
    title: ed?.title ?? d.title,
    subtitle: ed?.title ? null : d.subtitle ?? null,
    authors: d.author_name?.slice(0, 4) ?? [],
    description: null,
    coverUrl: ed?.cover_i ? coverFromId(ed.cover_i) : d.cover_i ? coverFromId(d.cover_i) : null,
    isbn13,
    isbn10,
    olWorkId: d.key.replace("/works/", ""),
    olEditionId: ed?.key?.match(/OL\d+M/)?.[0] ?? d.cover_edition_key ?? null,
    publishedYear: d.first_publish_year ?? null,
    publisher: ed?.publisher?.[0] ?? d.publisher?.[0] ?? null,
    pageCount: d.number_of_pages_median && d.number_of_pages_median > 0 && d.number_of_pages_median < 20000 ? d.number_of_pages_median : null,
    language: null,
    genres: subjectsToGenres(d.subject),
    moods: [],
  };
}

// Search asks only for what a result row shows. ISBNs and subjects (hundreds per popular work) made each
// response ~8× larger; they're fetched once, when a book is actually added (see getOpenLibraryWork).
const FIELDS =
  "key,title,subtitle,author_name,first_publish_year,cover_i,number_of_pages_median,cover_edition_key,editions,editions.key,editions.title,editions.cover_i,editions.publisher";

// Open Library search regularly takes 3–10s; the picker shows our own catalogue meanwhile, so wait for it
// rather than give up at 4.5s and report "no books found".
export async function searchOpenLibrary(q: string, limit = 20, timeoutMs = 10_000): Promise<Book[]> {
  return (await trySearchOpenLibrary(q, limit, timeoutMs)) ?? [];
}

/** As searchOpenLibrary, but null when Open Library couldn't be reached (rather than "no books found"). */
export async function trySearchOpenLibrary(q: string, limit = 20, timeoutMs = 10_000): Promise<Book[] | null> {
  if (!q.trim()) return [];
  // Open Library matches an ISBN only as bare digits.
  const query = parseIsbn(q)?.isbn13 ?? q;
  const data = await getJson<{ docs: SearchDoc[] }>(
    `/search.json?q=${encodeURIComponent(query)}&limit=${limit}&lang=en&fields=${FIELDS}`,
    3600,
    timeoutMs,
  );
  if (!data) return null;
  return (data.docs ?? []).filter((d) => d.key?.startsWith("/works/")).map((d) => signBook(docToBook(d)));
}

export async function openLibrarySubject(subject: string, limit = 18): Promise<Book[]> {
  const data = await getJson<{ works: { key: string; title: string; authors: { name: string }[]; cover_id?: number; first_publish_year?: number }[] }>(
    `/subjects/${encodeURIComponent(subject.toLowerCase().replace(/\s+/g, "_"))}.json?limit=${limit}`,
    86_400,
  );
  return (data?.works ?? []).map((w) => signBook<Book>({
    id: null, slug: null, title: w.title, subtitle: null, authors: w.authors.map((a) => a.name), description: null,
    coverUrl: w.cover_id ? coverFromId(w.cover_id) : null, isbn13: null, isbn10: null, olWorkId: w.key.replace("/works/", ""),
    olEditionId: null, publishedYear: w.first_publish_year ?? null, publisher: null, pageCount: null, language: null,
    genres: [subject], moods: [],
  }));
}

interface WorkJson {
  title: string;
  subtitle?: string;
  description?: string | { value: string };
  covers?: number[];
  subjects?: string[];
  authors?: { author: { key: string } }[];
  first_publish_date?: string;
}
/** Full details for a work, used when someone adds or opens a book that isn't in our catalogue yet. */
interface EditionJson {
  title?: string;
  subtitle?: string;
  covers?: number[];
  publishers?: string[];
  number_of_pages?: number;
  isbn_13?: string[];
  isbn_10?: string[];
  works?: { key: string }[];
  languages?: { key: string }[];
}

/**
 * Full details for a work, used when someone adds or opens a book that isn't in our catalogue yet.
 * `olEditionId` is the edition the reader picked in search (say, Penguin Classics): its title, cover,
 * publisher, pages and ISBN win over the work's, which often describe the first, untranslated edition.
 */
export async function getOpenLibraryWork(olWorkId: string, olEditionId?: string | null, timeoutMs = 4500, opts: { strict?: boolean } = {}): Promise<BookInput | null> {
  if (!/^OL\d+W$/.test(olWorkId)) return null;
  const editionId = olEditionId && /^OL\d+M$/.test(olEditionId) ? olEditionId : null;
  // One round trip: the work record (description, subjects, covers) alongside the search index's summary of
  // the same work (author names, page count, ISBNs, publisher), instead of work → editions → each author.
  const [work, indexed, edition] = await Promise.all([
    getJson<WorkJson>(`/works/${olWorkId}.json`, 86_400, timeoutMs, opts.strict),
    getJson<{ docs: (SearchDoc & { language?: string[] })[] }>(
      `/search.json?q=${encodeURIComponent(`key:/works/${olWorkId}`)}&limit=1&fields=key,author_name,cover_i,number_of_pages_median,isbn,publisher,first_publish_year,cover_edition_key,language`,
      86_400,
      timeoutMs,
    ),
    editionId ? getJson<EditionJson>(`/books/${editionId}.json`, 86_400, timeoutMs) : Promise.resolve(null),
  ]);
  if (!work) return null;
  // Ignore an edition that belongs to some other work.
  const ed = edition?.works?.some((w) => w.key === `/works/${olWorkId}`) ? edition : null;
  const doc = indexed?.docs?.[0];
  let authors = doc?.author_name?.slice(0, 3) ?? [];
  if (!authors.length) {
    // The search index can lag behind a newly added work; fall back to the author records.
    const names = await Promise.all(
      (work.authors ?? []).slice(0, 3).map(async (a) => (await getJson<{ name: string }>(`${a.author.key}.json`, 86_400, timeoutMs))?.name),
    );
    authors = names.filter(Boolean) as string[];
  }
  const isbn13 = [...(ed?.isbn_13 ?? []), ...(doc?.isbn ?? [])].find((i) => /^97[89]\d{10}$/.test(i)) ?? null;
  const isbn10 = [...(ed?.isbn_10 ?? []), ...(doc?.isbn ?? [])].find((i) => /^\d{9}[\dX]$/.test(i)) ?? null;
  const description = typeof work.description === "string" ? work.description : work.description?.value ?? null;
  const year = doc?.first_publish_year ?? (Number((work.first_publish_date ?? "").match(/\d{4}/)?.[0]) || null);
  const coverId = ed?.covers?.find((c) => c > 0) ?? work.covers?.find((c) => c > 0) ?? doc?.cover_i;
  const pages = ed?.number_of_pages ?? doc?.number_of_pages_median;
  return {
    title: displayTitle(ed?.title ?? work.title),
    subtitle: ed ? ed.subtitle ?? null : work.subtitle ?? null,
    authors,
    description: description ? cleanDescription(description) : null,
    coverUrl: coverId ? coverFromId(coverId) : null,
    isbn13,
    isbn10,
    olWorkId,
    olEditionId: ed ? editionId : doc?.cover_edition_key?.match(/^OL\d+M$/)?.[0] ?? null,
    publishedYear: year,
    publisher: ed?.publishers?.[0] ?? doc?.publisher?.[0] ?? null,
    pageCount: pages && pages > 0 && pages < 20000 ? pages : null,
    language: ed ? (ed.languages?.[0]?.key === "/languages/eng" ? "English" : null) : doc?.language?.[0] === "eng" ? "English" : null,
    genres: subjectsToGenres(work.subjects),
    moods: subjectsToMoods(work.subjects),
    subjects: normSubjects(work.subjects ?? [], 30),
  };
}

function cleanDescription(text: string) {
  return text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/-{3,}[\s\S]*$/, "")
    .replace(/\r/g, "")
    .trim()
    .slice(0, 3000);
}

/** A book by ISBN: the edition Open Library has for it, as the full work record with that edition. */
export async function getOpenLibraryByIsbn(isbn: string): Promise<BookInput | null> {
  const clean = isbn.replace(/[^0-9X]/gi, "").toUpperCase();
  if (!/^(97[89]\d{10}|\d{9}[\dX])$/.test(clean)) return null;
  const edition = await getJson<{ key?: string; works?: { key: string }[] }>(`/isbn/${clean}.json`, 86_400);
  const work = edition?.works?.[0]?.key?.replace("/works/", "");
  const editionId = edition?.key?.replace("/books/", "") ?? null;
  if (!work) return null;
  const book = await getOpenLibraryWork(work, editionId);
  if (book && clean.length === 13 && !book.isbn13) book.isbn13 = clean;
  return book;
}

// ── suggestions ──────────────────────────────────────────────────────
// Candidate discovery for personalised suggestions. Each returns null when Open Library couldn't be
// reached (so a failure is never mistaken for "nothing found"), and is cached for a day: the same
// subject or author is fetched once for every reader who shares it.

export interface OpenLibraryWorkSummary {
  olWorkId: string;
  olEditionId: string | null;
  title: string;
  authors: string[];
  coverUrl: string | null;
  publishedYear: number | null;
  editionCount: number;
  /** Raw subject headings (clean them with normSubjects). */
  subjects: string[];
}

/** Open Library subject slugs for Dogear's genre names, where they differ. */
const GENRE_SUBJECT: Record<string, string> = {
  "sci-fi": "science_fiction",
  "dark academia": "campus_fiction",
  "contemporary": "domestic_fiction",
  "essays": "essays",
};

export function subjectSlug(subject: string): string {
  const s = subject.toLowerCase().trim();
  return GENRE_SUBJECT[s] ?? s.replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}

/** A work summary as a book a reader can pick (signed: see lib/book-sig.ts). */
export function summaryToBook(w: OpenLibraryWorkSummary): Book {
  return signBook<Book>({
    id: null, slug: null, title: w.title, subtitle: null, authors: w.authors, description: null, coverUrl: w.coverUrl,
    isbn13: null, isbn10: null, olWorkId: w.olWorkId, olEditionId: w.olEditionId, publishedYear: w.publishedYear,
    publisher: null, pageCount: null, language: null, genres: subjectsToGenres(w.subjects), moods: [],
  });
}

/** Companions rather than books: study guides, summaries, workbooks. */
export function isStudyAid(title: string): boolean {
  return /\b(study guides?|summary|summaries|sparknotes|cliffs ?notes|analysis|workbook|teacher'?s guide|reader'?s guide|discussion guide|quicklet|novel units|lit(erature)? guide|book notes|coloring book|trivia|quiz)\b/i.test(title);
}

/** The most widely read works under one subject heading. */
export async function openLibrarySubjectWorks(subject: string, limit = 24): Promise<OpenLibraryWorkSummary[] | null> {
  const slug = subjectSlug(subject);
  if (!slug) return [];
  const data = await getJson<{ works?: { key: string; title: string; authors?: { name: string }[]; cover_id?: number | null; cover_edition_key?: string | null; first_publish_year?: number | null; edition_count?: number; subject?: string[] }[] }>(
    `/subjects/${encodeURIComponent(slug)}.json?limit=${Math.min(limit, 40)}`,
    86_400,
  );
  if (!data) return null;
  return (data.works ?? [])
    .filter((w) => w.key?.startsWith("/works/"))
    .map((w) => ({
      olWorkId: w.key.replace("/works/", ""),
      olEditionId: w.cover_edition_key?.match(/^OL\d+M$/)?.[0] ?? null,
      title: w.title,
      authors: (w.authors ?? []).map((a) => a.name).slice(0, 3),
      coverUrl: w.cover_id ? coverFromId(w.cover_id) : null,
      publishedYear: w.first_publish_year ?? null,
      editionCount: w.edition_count ?? 0,
      subjects: (w.subject ?? []).slice(0, 40),
    }));
}

/**
 * An author's most widely read works, in English editions where Open Library has them. Author names
 * in the index are sometimes in the original script (村上春樹), so the name searched for is kept.
 */
export async function openLibraryAuthorWorks(author: string, limit = 12): Promise<OpenLibraryWorkSummary[] | null> {
  const name = author.trim();
  if (!name) return [];
  const fields = "key,title,author_name,cover_i,first_publish_year,edition_count,subject,cover_edition_key,editions,editions.key,editions.title,editions.cover_i";
  const data = await getJson<{ docs?: (SearchDoc & { edition_count?: number })[] }>(
    `/search.json?author=${encodeURIComponent(name)}&sort=editions&lang=en&limit=${Math.min(limit, 20)}&fields=${fields}`,
    86_400,
  );
  if (!data) return null;
  const want = name.toLowerCase();
  return (data.docs ?? [])
    .filter((d) => d.key?.startsWith("/works/"))
    .map((d) => {
      const ed = d.editions?.docs?.[0];
      const others = (d.author_name ?? []).filter((a) => /[a-z]/i.test(a) && a.toLowerCase() !== want);
      return {
        olWorkId: d.key.replace("/works/", ""),
        olEditionId: ed?.key?.match(/OL\d+M/)?.[0] ?? d.cover_edition_key ?? null,
        title: englishTitle(ed?.title, d.title),
        authors: [name, ...others].slice(0, 3),
        coverUrl: ed?.cover_i ? coverFromId(ed.cover_i) : d.cover_i ? coverFromId(d.cover_i) : null,
        publishedYear: d.first_publish_year ?? null,
        editionCount: d.edition_count ?? 0,
        subjects: (d.subject ?? []).slice(0, 40),
      };
    });
}

const ENGLISH = /\b(the|of|and|a|an|in|to|on|with|for|from|my|his|her)\b/gi;
/**
 * Between an edition's title and the work's, the one that reads as English. Works are often filed under
 * the original language (Преступление и наказание), and "lang=en" can still match a translation
 * (Der Sündenbock - Roman): prefer Latin script, then English small words, then the edition.
 */
export function englishTitle(edition: string | undefined, work: string): string {
  const score = (t: string) => (/[^\u0000-\u024f\s\p{P}\p{N}]/u.test(t) ? -10 : 0) + (t.match(ENGLISH)?.length ?? 0) - (/\b(roman|novela|romanzo)\b/i.test(t) ? 5 : 0);
  if (!edition) return displayTitle(work);
  return displayTitle(score(work) > score(edition) ? work : edition);
}

/** A work's subject headings, cleaned; for catalogue books added before subjects were stored. */
export async function openLibraryWorkSubjects(olWorkId: string): Promise<string[] | null> {
  if (!/^OL\d+W$/.test(olWorkId)) return [];
  const work = await getJson<WorkJson>(`/works/${olWorkId}.json`, 86_400);
  if (!work) return null;
  return normSubjects(work.subjects ?? [], 30);
}
