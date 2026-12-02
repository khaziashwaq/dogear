import "server-only";
import { cache } from "react";
import { getStore } from "@/lib/auth";
import { lookupBook } from "@/lib/book-lookup";
import { lookupProfile } from "@/lib/profile-lookup";
import { isOlWorkId } from "@/lib/utils";

// One lookup per request for each shareable record, shared by a page, its metadata and the
// existence check below. Visibility is enforced by the store (RLS in Supabase), so a record the
// visitor may not see is simply missing.
export const lookupPost = cache(async (id: string) => (await getStore()).getPost(id));
export const lookupList = cache(async (id: string) => (await getStore()).getList(id));
export const lookupQuote = cache(async (id: string) => (await getStore()).getQuote(id));

const segment = (path: string, re: RegExp) => {
  const m = path.match(re);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
};

/**
 * Whether the record a shareable URL points at exists for this visitor. The app shell checks this
 * before anything streams: once a loading skeleton has been sent the status is fixed at 200, so a
 * missing book, reader, post, list or annotation would otherwise be a "soft 404".
 *
 * Paths it doesn't recognise count as existing (their pages decide). Open Library books are skipped:
 * they can take seconds to fetch, and their page shows a skeleton meanwhile.
 */
export async function recordExists(path: string): Promise<boolean> {
  const book = segment(path, /^\/book\/([^/]+)\/?$/);
  if (book) return isOlWorkId(book) || Boolean(await lookupBook(book));
  const reader = segment(path, /^\/u\/([^/]+)(?:\/|$)/);
  if (reader) {
    const profile = await lookupProfile(reader);
    return Boolean(profile?.username);
  }
  const id = (re: RegExp) => {
    const v = segment(path, re);
    return v && v !== "new" ? v : null;
  };
  const post = id(/^\/post\/([^/]+)\/?$/);
  if (post) return Boolean(await lookupPost(post));
  const list = id(/^\/lists\/([^/]+)\/?$/);
  if (list) return Boolean(await lookupList(list));
  const quote = id(/^\/quotes\/([^/]+)\/?$/);
  if (quote) return Boolean(await lookupQuote(quote));
  return true;
}
