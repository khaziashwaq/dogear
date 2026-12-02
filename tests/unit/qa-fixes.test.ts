// Pure helpers added for the November 2026 QA fixes.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { safeNext } from "../../src/lib/safe-next.ts";
import { bookMatchKey, formatDate, isReservedUsername, parseIsbn, searchWords, timeAgo, todayInputValue } from "../../src/lib/utils.ts";
import { buildProfile, discoverySeeds, looksUntranslated, rankCandidates, scoreCandidate, type Candidate, type LibraryEntry } from "../../src/lib/suggestions/engine.ts";

describe("safeNext: only paths on this site", () => {
  test("keeps ordinary paths, with their query and hash", () => {
    assert.equal(safeNext("/settings"), "/settings");
    assert.equal(safeNext("/book/piranesi?tab=reviews#top"), "/book/piranesi?tab=reviews#top");
    assert.equal(safeNext("/u/margo%20e"), "/u/margo%20e");
  });
  test("refuses anything a browser could read as another site", () => {
    for (const bad of [
      "https://example.com/", "//example.com", "/\\example.com", "\\\\example.com", "/\t/example.com", "/\n/example.com",
      "javascript:alert(1)", "example.com", "", " /home", "/%5Cexample.com".replace("%5C", "\\"), null, undefined, 42,
    ]) {
      assert.equal(safeNext(bad), "/home", String(bad));
    }
  });
  test("uses the fallback it's given", () => {
    assert.equal(safeNext("//evil.example", "/onboarding"), "/onboarding");
  });
});

describe("ISBNs typed any common way", () => {
  test("hyphens, spaces and an ISBN prefix are fine", () => {
    assert.deepEqual(parseIsbn("978-1-63557-563-7"), { isbn13: "9781635575637", isbn10: null });
    assert.deepEqual(parseIsbn("ISBN: 978 1 63557 563 7"), { isbn13: "9781635575637", isbn10: null });
  });
  test("an ISBN-10 also gives its ISBN-13", () => {
    assert.deepEqual(parseIsbn("0-7475-3269-9"), { isbn13: "9780747532699", isbn10: "0747532699" });
    assert.deepEqual(parseIsbn("080442957X"), { isbn13: "9780804429573", isbn10: "080442957X" });
  });
  test("titles and years aren't ISBNs", () => {
    assert.equal(parseIsbn("1984"), null);
    assert.equal(parseIsbn("Babel"), null);
    assert.equal(parseIsbn("978-1-63557"), null);
  });
});

describe("catalogue matching and search words", () => {
  test("the same book under another record or printing matches", () => {
    assert.equal(bookMatchKey({ title: "Song of Achilles", authors: ["Madeline Miller"] }), bookMatchKey({ title: "The Song of Achilles", authors: ["MADELINE MILLER"] }));
    assert.equal(bookMatchKey({ title: "Babel", authors: ["R. F. Kuang"] }), bookMatchKey({ title: "Babel", authors: ["Rebecca F. Kuang"] }));
  });
  test("different books don't", () => {
    assert.notEqual(bookMatchKey({ title: "The Lord of the Rings: The Two Towers", authors: ["J. R. R. Tolkien"] }), bookMatchKey({ title: "The Lord of the Rings: The Return of the King", authors: ["J. R. R. Tolkien"] }));
    assert.notEqual(bookMatchKey({ title: "Circe", authors: ["Madeline Miller"] }), bookMatchKey({ title: "Circe", authors: ["Someone Else"] }));
  });
  test("search words are lower-cased and stripped of filter syntax", () => {
    assert.deepEqual(searchWords("  Babel  R. F. KUANG "), ["babel", "r.", "f.", "kuang"]);
    assert.deepEqual(searchWords('a,b (c) "d" e%f'), ["ab", "c", "d", "ef"]);
  });
});

describe("usernames", () => {
  test("names that would read as the site itself are reserved", () => {
    for (const u of ["admin", "dogear", "dogear_team", "support", "moderator2", "settings", "null"]) assert.ok(isReservedUsername(u), u);
    for (const u of ["margo", "adminira", "theo_annotates", "dogearfan"]) assert.ok(!isReservedUsername(u), u);
  });
});

describe("suggestions", () => {
  let n = 0;
  const entry = (over: Partial<LibraryEntry> = {}): LibraryEntry => ({
    bookId: `book-${++n}`, title: `Book ${n}`, authors: ["Someone"], genres: [], moods: [], subjects: [], status: "read", rating: null,
    favourite: false, olWorkId: null, isbn13: null, ...over,
  });
  const cand = (over: Partial<Candidate> = {}): Candidate => ({
    bookId: null, slug: null, olWorkId: `OL${++n}W`, olEditionId: null, isbn13: null, title: `Candidate ${n}`, authors: ["New Writer"],
    coverUrl: "https://covers.openlibrary.org/b/id/1-L.jpg", publishedYear: 2000, genres: [], moods: [], subjects: [], popularity: 0,
    origins: [{ kind: "subject", subject: "fantasy" }], ...over,
  });

  test("a much-reprinted book matching only a broad genre ranks below one with a real connection", () => {
    const p = buildProfile([entry({ genres: ["fantasy"], subjects: ["Magic", "Dragons", "Coming of age"], rating: 5 })]);
    const classic = scoreCandidate(p, cand({ title: "Five Children and It", genres: ["fantasy"], popularity: 1, publishedYear: 1902 }));
    const close = scoreCandidate(p, cand({ genres: ["fantasy"], subjects: ["Magic", "Dragons"] }));
    assert.ok(close.score > classic.score, `${close.score} > ${classic.score}`);
  });
  test("original-language records are marked down", () => {
    assert.ok(looksUntranslated("Le petit prince"));
    assert.ok(!looksUntranslated("The Little Prince"));
    assert.ok(!looksUntranslated("La La Land and the Art of the Musical"));
    const p = buildProfile([entry({ genres: ["fantasy"], subjects: ["Magic"] })]);
    const fr = scoreCandidate(p, cand({ title: "Le petit prince", genres: ["fantasy"], subjects: ["Magic"] }));
    const en = scoreCandidate(p, cand({ title: "The Little Prince", genres: ["fantasy"], subjects: ["Magic"] }));
    assert.ok(en.score > fr.score);
  });
  test("a favourite author named in the profile is looked up even when shelves fill every author slot", () => {
    const shelves = ["Ann A", "Ben B", "Cy C", "Di D"].map((a) => entry({ authors: [a], rating: 5 }));
    const seeds = discoverySeeds(buildProfile(shelves, { authors: ["R. F. Kuang"] }), { subjects: 4, authors: 3 });
    assert.equal(seeds.authors.length, 3);
    assert.ok(seeds.authors.includes("R. F. Kuang"));
  });
  test("a catalogue book by a favourite author is suggested, with the reason", () => {
    const p = buildProfile([entry({ genres: ["literary fiction"] })], { authors: ["R. F. Kuang"] });
    const [top] = rankCandidates(p, [cand({ bookId: "yellowface", title: "Yellowface", authors: ["R. F. Kuang"], origins: [{ kind: "author", author: "R. F. Kuang" }] })]);
    assert.equal(top?.candidate.title, "Yellowface");
    assert.equal(top.reasons[0].kind, "author");
  });
});

describe("timeAgo and formatDate: the same answer wherever they run", () => {
  const now = Date.parse("2026-11-29T12:00:00Z");
  test("relative labels depend only on the clock passed in", () => {
    assert.equal(timeAgo("2026-11-29T11:59:30Z", now), "just now");
    assert.equal(timeAgo("2026-11-29T11:55:00Z", now), "5m");
    assert.equal(timeAgo("2026-11-29T06:00:00Z", now), "6h");
    assert.equal(timeAgo("2026-11-29T12:05:00Z", now), "just now"); // a reader's clock running behind
  });
  test("dates use the time zone asked for, so server and hydration can agree", () => {
    const lateEvening = "2026-10-03T23:30:00Z";
    assert.equal(formatDate(lateEvening, "UTC"), "3 Oct 2026");
    assert.equal(formatDate(lateEvening, "Asia/Kolkata"), "4 Oct 2026");
    assert.equal(timeAgo(lateEvening, now, "UTC"), "3 Oct");
    assert.equal(timeAgo(lateEvening, now, "Pacific/Kiritimati"), "4 Oct");
  });
  test("todayInputValue is the local calendar date, zero-padded", () => {
    assert.equal(todayInputValue(new Date(2026, 0, 5, 0, 30)), "2026-01-05");
    assert.equal(todayInputValue(new Date(2026, 11, 31, 23, 59)), "2026-12-31");
  });
});
