// Fixes from the November 2026 QA audit: public pages for signed-out visitors, replies that outlive the
// comment they answer, compatibility with nothing in common, and catalogue search by author.
import assert from "node:assert/strict";
import { before, describe, test } from "node:test";
import { asAnon, asRole, asUser, createDb, createUser, pgError, type Db } from "./harness.ts";

type Row = Record<string, unknown>;
let db: Db;
let ada: string, ben: string, cy: string;
let book: string;

async function addBook(title: string, authors: string[], subtitle: string | null = null) {
  const r = await asRole(db, { as: "service" }, (tx) =>
    tx.query("insert into public.books (slug, title, subtitle, authors) values ($1, $2, $3, $4) returning id", [
      `${title.toLowerCase().replace(/\W+/g, "-")}-${Math.random().toString(36).slice(2, 7)}`, title, subtitle, authors,
    ]),
  );
  return (r.rows[0] as { id: string }).id;
}

before(async () => {
  db = await createDb();
  ada = await createUser(db, "ada");
  ben = await createUser(db, "ben");
  cy = await createUser(db, "cyd");
  book = await addBook("Piranesi", ["Susanna Clarke"]);
});

describe("signed-out visitors", () => {
  test("can read the public feeds (book pages, Discover, Marginalia) without a permission error", async () => {
    await asUser(db, ada, (tx) => tx.query("insert into public.posts (user_id, kind, book_id, body, visibility) values ($1, 'update', $2, 'public hello', 'public')", [ada, book]));
    await asUser(db, ada, (tx) => tx.query("insert into public.posts (user_id, kind, book_id, body, visibility) values ($1, 'update', $2, 'just followers', 'followers')", [ada, book]));
    for (const fn of ["public_posts", "discover_posts"]) {
      const rows = (await asAnon(db, (tx) => tx.query(`select body from public.${fn}() where book_id = $1`, [book]))).rows as Row[];
      assert.deepEqual(rows.map((r) => r.body), ["public hello"], fn);
    }
    // The same filters the app adds (PostgREST), including the embedded author.
    const page = await asAnon(db, (tx) => tx.query("select p.id from public.public_posts() p join public.profiles a on a.id = p.user_id where p.book_id = $1 order by p.created_at desc limit 12", [book]));
    assert.equal(page.rows.length, 1);
  });
  test("still see nobody's mutes", async () => {
    await asUser(db, ben, (tx) => tx.query("insert into public.mutes (muter_id, muted_id) values ($1, $2)", [ben, ada]));
    assert.equal((await asAnon(db, (tx) => tx.query("select * from public.mutes"))).rows.length, 0);
    assert.equal(await pgError(asAnon(db, (tx) => tx.query("insert into public.mutes (muter_id, muted_id) values ($1, $2)", [ben, cy]))), "42501");
    // And a muting reader's own feeds still leave the muted reader out.
    const disc = (await asUser(db, ben, (tx) => tx.query("select 1 from public.discover_posts() where user_id = $1", [ada]))).rows.length;
    assert.equal(disc, 0);
  });
});

describe("comments", () => {
  test("deleting a comment keeps the other readers' replies, unedited", async () => {
    const post = (await asUser(db, ada, (tx) => tx.query("insert into public.posts (user_id, kind, book_id, body) values ($1, 'update', $2, 'thread') returning id", [ada, book]))).rows[0] as { id: string };
    const parent = (await asUser(db, cy, (tx) => tx.query("insert into public.comments (post_id, user_id, body) values ($1, $2, 'first!') returning id", [post.id, cy]))).rows[0] as { id: string };
    const reply = (await asUser(db, ben, (tx) => tx.query("insert into public.comments (post_id, user_id, parent_id, body) values ($1, $2, $3, 'a reply') returning id", [post.id, ben, parent.id]))).rows[0] as { id: string };
    await asUser(db, cy, (tx) => tx.query("delete from public.comments where id = $1", [parent.id]));
    const kept = (await db.query("select parent_id, updated_at = created_at as unedited from public.comments where id = $1", [reply.id])).rows[0] as Row | undefined;
    assert.ok(kept, "the reply survives");
    assert.equal(kept.parent_id, null);
    assert.equal(kept.unedited, true);
  });
  test("deleting an account keeps other readers' replies to its comments", async () => {
    const dee = await createUser(db, "dee");
    const post = (await asUser(db, ada, (tx) => tx.query("insert into public.posts (user_id, kind, book_id, body) values ($1, 'update', $2, 'another') returning id", [ada, book]))).rows[0] as { id: string };
    const parent = (await asUser(db, dee, (tx) => tx.query("insert into public.comments (post_id, user_id, body) values ($1, $2, 'from dee') returning id", [post.id, dee]))).rows[0] as { id: string };
    const reply = (await asUser(db, ada, (tx) => tx.query("insert into public.comments (post_id, user_id, parent_id, body) values ($1, $2, $3, 'reply to dee') returning id", [post.id, ada, parent.id]))).rows[0] as { id: string };
    await db.query("delete from auth.users where id = $1", [dee]);
    assert.equal((await db.query("select 1 from public.comments where id = $1", [parent.id])).rows.length, 0);
    assert.equal((await db.query("select 1 from public.comments where id = $1", [reply.id])).rows.length, 1);
  });
  test("editing a comment still marks it edited", async () => {
    const post = (await asUser(db, ada, (tx) => tx.query("insert into public.posts (user_id, kind, book_id, body) values ($1, 'update', $2, 'edits') returning id", [ada, book]))).rows[0] as { id: string };
    const c = (await asUser(db, ben, (tx) => tx.query("insert into public.comments (post_id, user_id, body, created_at, updated_at) values ($1, $2, 'typo', now() - interval '1 hour', now() - interval '1 hour') returning id", [post.id, ben]))).rows[0] as { id: string };
    await asUser(db, ben, (tx) => tx.query("update public.comments set body = 'fixed' where id = $1", [c.id]));
    const r = (await db.query("select updated_at > created_at as edited from public.comments where id = $1", [c.id])).rows[0] as Row;
    assert.equal(r.edited, true);
  });
});

describe("reading compatibility", () => {
  test("nothing in common scores 0; shared genres alone count a little; shared books count", async () => {
    const eve = await createUser(db, "eve");
    const fay = await createUser(db, "fay");
    const score = async () => ((await asUser(db, eve, (tx) => tx.query("select * from public.reading_compatibility($1)", [fay]))).rows[0] as Row);
    assert.equal((await score()).score, 0);
    await db.query("update public.profiles set favourite_genres = '{fantasy}' where id in ($1, $2)", [eve, fay]);
    assert.equal((await score()).score, 5);
    const shared = await addBook("Circe", ["Madeline Miller"]);
    for (const [who, rating] of [[eve, 5], [fay, 5]] as const) {
      await asUser(db, who, (tx) => tx.query("insert into public.user_books (user_id, book_id, status, rating) values ($1, $2, 'read', $3)", [who, shared, rating]));
    }
    const s = await score();
    assert.equal(s.shared_books, 1);
    assert.equal(s.score, 70); // 60 (same rating) + 5 (one shared book) + 5 (one shared genre)
  });
});

describe("catalogue search", () => {
  test("matches any word of the title, subtitle or authors, case-insensitively", async () => {
    await addBook("Thus Spoke Zarathustra", ["Friedrich Nietzsche"], "A Book for All and None");
    await addBook("Babel", ["R. F. Kuang"], "Or the Necessity of Violence");
    const find = async (...words: string[]) => {
      const where = words.map((_, i) => `search_text ilike $${i + 1}`).join(" and ");
      const r = await asAnon(db, (tx) => tx.query(`select title from public.books where ${where} order by title`, words.map((w) => `%${w}%`)));
      return (r.rows as Row[]).map((x) => x.title);
    };
    assert.deepEqual(await find("nietzsche"), ["Thus Spoke Zarathustra"]);
    assert.deepEqual(await find("kuang"), ["Babel"]);
    assert.deepEqual(await find("babel", "kuang"), ["Babel"]);
    assert.deepEqual(await find("r.", "kuang"), ["Babel"]);
    assert.deepEqual(await find("necessity"), ["Babel"]);
    assert.deepEqual(await find("piranesi", "kuang"), []);
  });
  test("stays in step when a book's details are corrected", async () => {
    const id = await addBook("Untitled draft", ["Anon"]);
    await asRole(db, { as: "service" }, (tx) => tx.query("update public.books set title = 'The Dispossessed', authors = '{Ursula K. Le Guin}' where id = $1", [id]));
    const r = (await db.query("select search_text from public.books where id = $1", [id])).rows[0] as Row;
    assert.equal(r.search_text, "the dispossessed ursula k. le guin");
  });
  test("readers still can't write the catalogue, search column included", async () => {
    assert.equal(await pgError(asUser(db, ada, (tx) => tx.query("update public.books set title = 'x' where id = $1", [book]))), "42501");
  });
});
