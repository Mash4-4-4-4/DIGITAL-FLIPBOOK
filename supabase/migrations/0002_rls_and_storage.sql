-- 0002_rls_and_storage.sql
-- Row Level Security policies for all scrapbook tables + private storage bucket.
-- Public/unauthenticated access to shared books/pages happens ONLY via server-side
-- token verification in apps/api using the service role key.

-- Enable RLS on every table
alter table public.profiles enable row level security;
alter table public.books enable row level security;
alter table public.pages enable row level security;
alter table public.media_assets enable row level security;
alter table public.items enable row level security;
alter table public.share_links enable row level security;

-- ---------------------------------------------------------------------------
-- profiles: users can read/insert/update/delete only their own profile
-- ---------------------------------------------------------------------------
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select using (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists "profiles_delete_own" on public.profiles;
create policy "profiles_delete_own" on public.profiles
  for delete using (auth.uid() = id);

-- ---------------------------------------------------------------------------
-- books: owner full CRUD
-- ---------------------------------------------------------------------------
drop policy if exists "books_select_own" on public.books;
create policy "books_select_own" on public.books
  for select using (auth.uid() = owner_id);

drop policy if exists "books_insert_own" on public.books;
create policy "books_insert_own" on public.books
  for insert with check (auth.uid() = owner_id);

drop policy if exists "books_update_own" on public.books;
create policy "books_update_own" on public.books
  for update using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists "books_delete_own" on public.books;
create policy "books_delete_own" on public.books
  for delete using (auth.uid() = owner_id);

-- ---------------------------------------------------------------------------
-- pages: owner full CRUD via owning book
-- ---------------------------------------------------------------------------
drop policy if exists "pages_select_own" on public.pages;
create policy "pages_select_own" on public.pages
  for select using (
    exists (select 1 from public.books b where b.id = pages.book_id and b.owner_id = auth.uid())
  );

drop policy if exists "pages_insert_own" on public.pages;
create policy "pages_insert_own" on public.pages
  for insert with check (
    exists (select 1 from public.books b where b.id = pages.book_id and b.owner_id = auth.uid())
  );

drop policy if exists "pages_update_own" on public.pages;
create policy "pages_update_own" on public.pages
  for update using (
    exists (select 1 from public.books b where b.id = pages.book_id and b.owner_id = auth.uid())
  ) with check (
    exists (select 1 from public.books b where b.id = pages.book_id and b.owner_id = auth.uid())
  );

drop policy if exists "pages_delete_own" on public.pages;
create policy "pages_delete_own" on public.pages
  for delete using (
    exists (select 1 from public.books b where b.id = pages.book_id and b.owner_id = auth.uid())
  );

-- ---------------------------------------------------------------------------
-- media_assets: owner full CRUD
-- ---------------------------------------------------------------------------
drop policy if exists "media_assets_select_own" on public.media_assets;
create policy "media_assets_select_own" on public.media_assets
  for select using (auth.uid() = owner_id);

drop policy if exists "media_assets_insert_own" on public.media_assets;
create policy "media_assets_insert_own" on public.media_assets
  for insert with check (auth.uid() = owner_id);

drop policy if exists "media_assets_update_own" on public.media_assets;
create policy "media_assets_update_own" on public.media_assets
  for update using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists "media_assets_delete_own" on public.media_assets;
create policy "media_assets_delete_own" on public.media_assets
  for delete using (auth.uid() = owner_id);

-- ---------------------------------------------------------------------------
-- items: owner full CRUD via owning book (and any referenced media must belong to owner)
-- ---------------------------------------------------------------------------
drop policy if exists "items_select_own" on public.items;
create policy "items_select_own" on public.items
  for select using (
    exists (select 1 from public.books b where b.id = items.book_id and b.owner_id = auth.uid())
  );

drop policy if exists "items_insert_own" on public.items;
create policy "items_insert_own" on public.items
  for insert with check (
    exists (select 1 from public.books b where b.id = items.book_id and b.owner_id = auth.uid())
    and (media_id is null or exists (select 1 from public.media_assets m where m.id = items.media_id and m.owner_id = auth.uid()))
    and (pair_media_id is null or exists (select 1 from public.media_assets m where m.id = items.pair_media_id and m.owner_id = auth.uid()))
  );

drop policy if exists "items_update_own" on public.items;
create policy "items_update_own" on public.items
  for update using (
    exists (select 1 from public.books b where b.id = items.book_id and b.owner_id = auth.uid())
  ) with check (
    exists (select 1 from public.books b where b.id = items.book_id and b.owner_id = auth.uid())
    and (media_id is null or exists (select 1 from public.media_assets m where m.id = items.media_id and m.owner_id = auth.uid()))
    and (pair_media_id is null or exists (select 1 from public.media_assets m where m.id = items.pair_media_id and m.owner_id = auth.uid()))
  );

drop policy if exists "items_delete_own" on public.items;
create policy "items_delete_own" on public.items
  for delete using (
    exists (select 1 from public.books b where b.id = items.book_id and b.owner_id = auth.uid())
  );

-- ---------------------------------------------------------------------------
-- share_links: creator full CRUD (only for books they own)
-- ---------------------------------------------------------------------------
drop policy if exists "share_links_select_own" on public.share_links;
create policy "share_links_select_own" on public.share_links
  for select using (auth.uid() = created_by);

drop policy if exists "share_links_insert_own" on public.share_links;
create policy "share_links_insert_own" on public.share_links
  for insert with check (
    auth.uid() = created_by
    and exists (select 1 from public.books b where b.id = share_links.book_id and b.owner_id = auth.uid())
  );

drop policy if exists "share_links_update_own" on public.share_links;
create policy "share_links_update_own" on public.share_links
  for update using (auth.uid() = created_by)
  with check (
    auth.uid() = created_by
    and exists (select 1 from public.books b where b.id = share_links.book_id and b.owner_id = auth.uid())
  );

drop policy if exists "share_links_delete_own" on public.share_links;
create policy "share_links_delete_own" on public.share_links
  for delete using (auth.uid() = created_by);

-- ---------------------------------------------------------------------------
-- Storage bucket: private `scrapbook-media` bucket (owner folder prefix)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('scrapbook-media', 'scrapbook-media', false)
on conflict (id) do update set public = false;

drop policy if exists "scrapbook_media_select_own" on storage.objects;
create policy "scrapbook_media_select_own" on storage.objects
  for select using (
    bucket_id = 'scrapbook-media'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "scrapbook_media_insert_own" on storage.objects;
create policy "scrapbook_media_insert_own" on storage.objects
  for insert with check (
    bucket_id = 'scrapbook-media'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "scrapbook_media_update_own" on storage.objects;
create policy "scrapbook_media_update_own" on storage.objects
  for update using (
    bucket_id = 'scrapbook-media'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "scrapbook_media_delete_own" on storage.objects;
create policy "scrapbook_media_delete_own" on storage.objects
  for delete using (
    bucket_id = 'scrapbook-media'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
