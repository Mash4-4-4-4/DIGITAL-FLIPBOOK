-- 0001_init_scrapbook.sql
-- Normalized, strictly constrained schema for the digital flipbook/scrapbook app.
-- Tables: profiles, books, pages, media_assets, items, share_links.

-- Enable pgcrypto for gen_random_uuid() (available by default in Supabase).
create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Shared trigger function to maintain updated_at timestamps automatically
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 1. profiles (1:1 with auth.users)
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 80),
  avatar_url text check (avatar_url is null or char_length(avatar_url) <= 2048),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Auto-create a profile row whenever a new auth.users record is inserted.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), split_part(coalesce(new.email, ''), '@', 1))
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- 2. books (strictly cover styling in cover_config; no items JSON blob)
-- ---------------------------------------------------------------------------
create table if not exists public.books (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  title text not null default 'Your Photobook' check (char_length(title) between 1 and 120),
  theme_index integer not null default 0 check (theme_index >= 0),
  cover_config jsonb not null default '{}'::jsonb check (jsonb_typeof(cover_config) = 'object'),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_books_owner_id on public.books(owner_id);

drop trigger if exists trg_books_updated_at on public.books;
create trigger trg_books_updated_at
  before update on public.books
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. pages
-- ---------------------------------------------------------------------------
create table if not exists public.pages (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.books(id) on delete cascade,
  page_number integer not null check (page_number >= 1),
  background_style text not null default 'paper' check (char_length(background_style) between 1 and 120),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint uq_pages_book_page_number unique (book_id, page_number),
  -- Composite uniqueness supports cross-table composite FK integrity for items.
  constraint uq_pages_id_book unique (id, book_id)
);

create index if not exists idx_pages_book_id on public.pages(book_id);

drop trigger if exists trg_pages_updated_at on public.pages;
create trigger trg_pages_updated_at
  before update on public.pages
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 4. media_assets
-- ---------------------------------------------------------------------------
create table if not exists public.media_assets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  storage_path text not null unique check (char_length(storage_path) between 1 and 512),
  mime_type text not null check (char_length(mime_type) between 3 and 127),
  size_bytes bigint not null check (size_bytes > 0),
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_media_assets_owner_id on public.media_assets(owner_id);

-- ---------------------------------------------------------------------------
-- 5. items (one row per sticker / image / video / audio / note on a page)
-- ---------------------------------------------------------------------------
create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.books(id) on delete cascade,
  page_id uuid not null references public.pages(id) on delete cascade,
  kind text not null check (kind in ('sticker', 'image', 'video', 'audio', 'note')),
  sticker_id text check (sticker_id is null or char_length(sticker_id) <= 160),
  media_id uuid references public.media_assets(id) on delete set null,
  pair_media_id uuid references public.media_assets(id) on delete set null,
  pair_type text check (pair_type is null or char_length(pair_type) <= 127),
  x numeric not null check (x >= 0 and x <= 100),
  y numeric not null check (y >= 0 and y <= 100),
  w numeric not null check (w > 0 and w <= 100),
  angle numeric not null default 0,
  z_order bigint not null default 0,
  label text check (label is null or char_length(label) <= 40),
  note text check (note is null or char_length(note) <= 400),
  note_hidden boolean not null default false,
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  -- Ensure item.page_id always belongs to item.book_id.
  constraint fk_items_page_belongs_to_book foreign key (page_id, book_id)
    references public.pages(id, book_id) on delete cascade
);

create index if not exists idx_items_page_z_order on public.items(page_id, z_order);
create index if not exists idx_items_book_id on public.items(book_id);
create index if not exists idx_items_media_id on public.items(media_id) where media_id is not null;
create index if not exists idx_items_pair_media_id on public.items(pair_media_id) where pair_media_id is not null;

drop trigger if exists trg_items_updated_at on public.items;
create trigger trg_items_updated_at
  before update on public.items
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 6. share_links (server-verified public tokens; no anonymous RLS access)
-- ---------------------------------------------------------------------------
create table if not exists public.share_links (
  id uuid primary key default gen_random_uuid(),
  token text not null unique check (char_length(token) >= 24),
  book_id uuid not null references public.books(id) on delete cascade,
  page_id uuid references public.pages(id) on delete cascade,
  scope text not null check (scope in ('book', 'page')),
  is_active boolean not null default true,
  expires_at timestamptz,
  created_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default timezone('utc', now()),
  constraint chk_share_links_scope_page check (
    (scope = 'book' and page_id is null) or
    (scope = 'page' and page_id is not null)
  ),
  -- Ensure page-scoped share links always reference a page in the same book.
  constraint fk_share_links_page_belongs_to_book foreign key (page_id, book_id)
    references public.pages(id, book_id) on delete cascade
);

create index if not exists idx_share_links_token_active on public.share_links(token) where is_active = true;
create index if not exists idx_share_links_book_id on public.share_links(book_id);
create index if not exists idx_share_links_created_by on public.share_links(created_by);
