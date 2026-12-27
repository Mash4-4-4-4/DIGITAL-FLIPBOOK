# Scrapbook API (Supabase + Express + TypeScript)

Normalized, free-tier backend powering the digital flipbook/scrapbook app with Supabase Postgres, Auth, Storage, Zod validation, RLS, and server-verified share links.

## Architecture

- **Database (`supabase/migrations/`)**:
  - `0001_init_scrapbook.sql` — 6 normalized tables (`profiles`, `books`, `pages`, `media_assets`, `items`, `share_links`) with strict `CHECK`/`NOT NULL`/unique constraints, composite FKs preventing cross-book references, `updated_at` triggers, auto-profile creation trigger on `auth.users`, and targeted indexes.
  - `0002_rls_and_storage.sql` — Row Level Security (RLS) on every table plus the private `scrapbook-media` Storage bucket policies.
- **API (`apps/api/src/`)**:
  - `config/env.ts` — Zod-validated environment configuration.
  - `lib/supabase.ts` — user-scoped RLS client, anon auth client, and server-only service-role client.
  - `lib/errors.ts` — consistent `{ error: { code, message, details? } }` responses.
  - `lib/mappers.ts` — database row ↔ API DTO mappers preserving the existing frontend contract.
  - `middleware/` — JWT verification (`Authorization: Bearer` or `httpOnly` cookie), Zod validation, and rate limiting (`/auth/*`, `/public/*`, `/media`).
  - `routes/` — `auth`, `books`, `pages`, `items`, `media`, `shares`.

## Setup

1. **Install dependencies** from the monorepo root:
   ```bash
   npm install
   ```

2. **Create a Supabase project** (free tier) and run the SQL migrations:
   - **Option A — Supabase CLI**:
     ```bash
     npx supabase link --project-ref YOUR_PROJECT_REF
     npx supabase db push
     ```
   - **Option B — Supabase Dashboard SQL Editor**:
     Run `supabase/migrations/0001_init_scrapbook.sql`, then `supabase/migrations/0002_rls_and_storage.sql`.

3. **Configure environment variables**:
   ```bash
   cp apps/api/.env.example apps/api/.env
   ```
   Fill in `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` from **Project Settings → API**.

4. **Run locally**:
   ```bash
   npm run dev --workspace @scrapbook/api
   ```
   API listens on `http://localhost:3001` (configurable via `PORT`).

## Endpoints

| Group | Method & Path | Notes |
| --- | --- | --- |
| Health | `GET /health` | Service status |
| Auth | `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /me` | Rate-limited; cookie + Bearer JWT support |
| Books | `GET /books`, `POST /books`, `GET /books/:bookId`, `PATCH /books/:bookId`, `DELETE /books/:bookId` | Owner-scoped via RLS |
| Pages | `GET /books/:bookId/pages`, `POST /books/:bookId/pages`, `PATCH /books/:bookId/pages/:pageId`, `DELETE /books/:bookId/pages/:pageId` | Unique `(book_id, page_number)` |
| Items | `GET /books/:bookId/items[?pageNumber=]`, `POST /books/:bookId/pages/:pageNumber/items`, `POST /books/:bookId/pages/:pageNumber/items/batch`, `PATCH /items/:itemId`, `DELETE /items/:itemId` | `PATCH` enforces optimistic `version` check (`409` on conflict) |
| Media | `POST /media`, `GET /media/:mediaId[?redirect=true]`, `DELETE /media/:mediaId` | Private `scrapbook-media` bucket, MIME & size checks, signed URLs |
| Shares | `POST /shares`, `GET /shares`, `DELETE /shares/:token` | Authenticated share link management |
| Public | `GET /public/:token`, `GET /public/:token/media/:mediaId[?format=json]` | Rate-limited; service role strictly scoped by active token; media redirects 302 to signed URL by default |

## Build & Verify

```bash
npm run typecheck --workspace @scrapbook/shared
npm run typecheck --workspace @scrapbook/api
npm run build --workspace @scrapbook/api
npm test
```

## Notes for Free Tier Deployment

- Keep `SUPABASE_SERVICE_ROLE_KEY` exclusively on the server (Render/Railway/Fly environment secrets).
- Set `NODE_ENV=production`, `CORS_ORIGIN`, and `PUBLIC_WEB_URL` to your deployed frontend origin.
- If using Supabase email confirmation, newly registered users receive `requiresEmailConfirmation: true` until they verify their email.
