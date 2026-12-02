"use client";

import { Check, Search, X } from "lucide-react";
import { useEffect, useState, useTransition } from "react";
import { setShelfStatusAction } from "@/app/actions/books";
import { BookCover } from "@/components/book/book-cover";
import { Button } from "@/components/ui/button";
import { PageFlip, SearchingRows } from "@/components/ui/searching";
import { useToast } from "@/components/ui/toast";
import { bookRef } from "@/lib/book-ref";
import { cachedBooks, isAbort, searchBooks } from "@/lib/book-search-client";
import type { Book, SavedBook } from "@/lib/types";
import { authorLine, cn } from "@/lib/utils";
import { callAction } from "@/lib/call-action";

const keyOf = (b: Book) => b.id ?? b.olWorkId ?? `${b.title}|${b.authors[0]}`;

/**
 * An onboarding step that fills a shelf: search (our catalogue first, then Open Library), tap a
 * book to shelve it — saved straight away, so leaving halfway loses nothing — tap again to undo.
 */
export function OnboardingBooks({
  status,
  step,
  title,
  blurb,
  target,
  starter,
  onBack,
  onNext,
}: {
  status: "read" | "want_to_read";
  step: string;
  title: string;
  blurb: string;
  /** How many we encourage (never required). */
  target: number;
  /** What to show before the reader types: a favourite author's books, or a favourite genre's best-known. */
  starter: { kind: "author" | "subject"; value: string } | null;
  onBack: () => void;
  onNext: () => void;
}) {
  const [q, setQ] = useState("");
  const [fetched, setResults] = useState<Book[]>([]);
  const [pending, setSearching] = useState(false);
  const [added, setAdded] = useState<Map<string, SavedBook>>(new Map());
  const [busy, setBusy] = useState<string | null>(null);
  const [, start] = useTransition();
  const toast = useToast();
  const typed = q.trim().length >= 2 ? q.trim() : "";
  const query = typed || starter?.value || "";
  const scope = typed ? "all" : starter?.kind ?? "all";
  const known = query.length >= 2 ? cachedBooks(query, scope)?.slice(0, 12) : undefined;
  const results = known ?? fetched;
  const searching = pending && !known;

  useEffect(() => {
    if (query.length < 2) return;
    if (cachedBooks(query, scope)) return; // rendered straight from the cache below
    // Aborted on the next keystroke, so a slow answer for an older query never lands.
    const ctrl = new AbortController();
    let full = false;
    const t = setTimeout(async () => {
      setSearching(true);
      if (scope === "all") {
        searchBooks(query, "catalogue", ctrl.signal)
          .then((books) => !full && books.length && setResults(books))
          .catch(() => {});
      }
      try {
        const books = await searchBooks(query, scope, ctrl.signal);
        full = true;
        setResults(books.slice(0, 12));
      } catch (e) {
        if (isAbort(e)) return;
      }
      setSearching(false);
    }, 150);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [query, scope]);

  const toggle = (b: Book) => {
    const k = keyOf(b);
    const on = added.get(k);
    setBusy(k);
    start(async () => {
      // "Books you've read" were read at some point, not today: they don't count toward this year.
      const res = await callAction(setShelfStatusAction, on ? { id: on.id } : bookRef(b), on ? null : status, { undated: status === "read" });
      setBusy(null);
      if (!res.ok) return toast(res.error, "error");
      setAdded((m) => {
        const n = new Map(m);
        if (on) n.delete(k);
        else n.set(k, res.data.book);
        return n;
      });
    });
  };

  const count = added.size;
  return (
    <div className="space-y-5">
      <div>
        <p className="meta text-burgundy">{step}</p>
        <h1 className="mt-1 text-4xl">{title}</h1>
        <p className="mt-1 text-sm text-ink-soft">{blurb}</p>
      </div>

      <label className="relative block">
        <span className="sr-only">Search books</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
        <input className="field pl-9 pr-10" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Title, author or ISBN" autoComplete="off" />
        {searching && results.length > 0 && <PageFlip size="sm" className="absolute right-3 top-1/2 -translate-y-1/2" />}
      </label>
      {!typed && starter && (
        <p className="meta -mt-2 normal-case tracking-normal">{starter.kind === "author" ? `Starting with ${starter.value}` : `Popular in ${starter.value}`}</p>
      )}

      <ul className="grid max-h-[46dvh] grid-cols-3 gap-x-3 gap-y-4 overflow-y-auto pr-1 sm:grid-cols-4" aria-live="polite">
        {results.map((b) => {
          const k = keyOf(b);
          const saving = busy === k;
          // Optimistic: the tick shows the moment it's tapped, and pulses until it's saved.
          const on = saving ? !added.has(k) : added.has(k);
          return (
            <li key={k}>
              <button
                type="button"
                onClick={() => toggle(b)}
                disabled={saving}
                aria-pressed={on}
                aria-label={`${on ? "Remove" : "Add"} ${b.title} by ${authorLine(b.authors)}`}
                className="group relative block w-full text-left"
              >
                <span className={cn("relative block transition-transform group-hover:-translate-y-1", on && "-translate-y-1")}>
                  <BookCover title={b.title} authors={b.authors} coverUrl={b.coverUrl} size="fill" />
                  <span
                    className={cn(
                      "absolute right-1.5 top-1.5 grid size-7 place-items-center rounded-full border shadow-sm transition-colors",
                      on ? "border-burgundy bg-burgundy text-paper" : "border-line-strong bg-card/90 text-ink-soft group-hover:text-ink",
                      saving && "animate-pulse",
                    )}
                  >
                    {on ? <Check className="size-3.5" /> : <span className="text-base leading-none">+</span>}
                  </span>
                </span>
                <span className="mt-1.5 line-clamp-2 block font-serif text-sm leading-tight">{b.title}</span>
                <span className="meta block truncate normal-case tracking-normal">{b.authors[0]}</span>
              </button>
            </li>
          );
        })}
        <SearchingRows active={searching && results.length === 0} className="col-span-full" />
        {!searching && results.length === 0 && (
          <li className="col-span-full py-6 text-center text-sm text-ink-soft">Search for a book you know.</li>
        )}
      </ul>

      {count > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3" aria-label="Added so far">
          {[...added.entries()].map(([k, b]) => (
            <span key={k} className="inline-flex items-center gap-1 border border-line-strong bg-card py-0.5 pl-2 pr-1 text-xs">
              {b.title}
              <button type="button" onClick={() => toggle(b)} aria-label={`Remove ${b.title}`} className="p-0.5 text-ink-faint hover:text-burgundy">
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" onClick={onBack}>← Back</Button>
        <div className="flex items-center gap-3">
          <span className="hand text-xl text-ink-soft" aria-live="polite">
            {count >= target ? "lovely ✓" : `${count} of ${target}`}
          </span>
          <Button size="lg" onClick={onNext}>{count ? "Next →" : "Skip for now →"}</Button>
        </div>
      </div>
    </div>
  );
}
