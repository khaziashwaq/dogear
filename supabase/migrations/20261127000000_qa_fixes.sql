-- ===========================================================================
-- QA fixes (November 2026 audit)
-- ===========================================================================
-- 1. Public pages for signed-out visitors (book pages, Discover, Marginalia)
-- 2. Replies outlive the comment they answer
-- 3. Reading compatibility starts at 0, not 25, with no books in common
-- 4. Catalogue search by author (and any word of title, subtitle or authors)
-- Nothing is dropped or rewritten except the comments.parent_id foreign key and one function.

-- ---------------------------------------------------------------------------
-- 1. Signed-out visitors
-- ---------------------------------------------------------------------------
-- public_posts() and discover_posts() leave out readers the caller has muted. They run as the caller,
-- and the hardening migration took every privilege on mutes away from anon, so for a signed-out visitor
-- each call failed with "permission denied for table mutes" and the page showed the error screen.
-- Granting SELECT is safe: mutes has row level security and no policy for anon, so anon reads no rows.
-- (A SECURITY DEFINER helper would also work, but would stop Postgres inlining these feed functions.)
grant select on public.mutes to anon;

-- ---------------------------------------------------------------------------
-- 2. Replies outlive the comment they answer
-- ---------------------------------------------------------------------------
-- Deleting a comment (or the account that wrote it) used to delete everyone's replies to it. The replies
-- now stay, as top-level comments on the same post.
alter table public.comments drop constraint if exists comments_parent_id_fkey;
alter table public.comments
  add constraint comments_parent_id_fkey foreign key (parent_id) references public.comments (id) on delete set null;

-- Detaching a reply isn't an edit: only a change to the text marks a comment edited.
drop trigger if exists comments_touch on public.comments;
create trigger comments_touch before update of body on public.comments
  for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------------------
-- 3. Reading compatibility
-- ---------------------------------------------------------------------------
-- Rating agreement only counts when there are books in common: two readers with nothing shared scored
-- 25% ("25% compatible · No books in common yet"). Same formula as compatibilityScore in lib/data/shared.ts.
create or replace function public.reading_compatibility(p_other uuid)
returns table (score int, shared_books int, shared_genres text[])
language sql stable set search_path = '' as $$
  with mine as (
    select book_id, rating from public.user_books
    where user_id = (select auth.uid()) and status in ('read', 'reading', 'dnf')
  ),
  theirs as (
    select book_id, rating from public.user_books
    where user_id = p_other and status in ('read', 'reading', 'dnf')
  ),
  shared as (
    select m.book_id, m.rating as a, t.rating as b from mine m join theirs t using (book_id)
  ),
  g as (
    select array(
      select unnest(a.favourite_genres) intersect select unnest(b.favourite_genres)
    ) as genres
    from public.profiles a, public.profiles b
    where a.id = (select auth.uid()) and b.id = p_other
  )
  select
    least(100, greatest(0, round(
      coalesce(
        (select 60 * (1 - avg(abs(a - b)) / 4.5) from shared where a is not null and b is not null),
        case when exists (select 1 from shared) then 25 else 0 end
      )
      + least(25, (select count(*) from shared) * 5)
      + least(15, cardinality(coalesce((select genres from g), '{}')) * 5)
    )))::int,
    (select count(*) from shared)::int,
    coalesce((select genres from g), '{}');
$$;

-- ---------------------------------------------------------------------------
-- 4. Catalogue search
-- ---------------------------------------------------------------------------
-- Authors were matched as an exact, case-sensitive array element ("Nietzsche" didn't find "Friedrich
-- Nietzsche"). One lower-cased text of title, subtitle and authors, trigram-indexed, lets the app match
-- every word of a search anywhere in it.
create or replace function private.book_search_text(p_title text, p_subtitle text, p_authors text[])
returns text language sql immutable parallel safe set search_path = '' as $$
  select lower(concat_ws(' ', p_title, p_subtitle, array_to_string(p_authors, ' ')))
$$;
grant execute on function private.book_search_text(text, text, text[]) to anon, authenticated, service_role;

alter table public.books
  add column if not exists search_text text
  generated always as (private.book_search_text(title, subtitle, authors)) stored;
create index if not exists books_search_text_trgm on public.books using gin (search_text extensions.gin_trgm_ops);
