# Scrapbook Web

Local-first virtual flipping scrapbook client built with React 18, TypeScript (strict), Vite, Zustand, IndexedDB (`idb`), CSS Modules, and Workbox PWA caching (`vite-plugin-pwa`).

## Run locally

```bash
npm install
npm run dev --workspace @scrapbook/web
```

## Environment variables

Copy `.env.example` to `.env`:

- `VITE_API_URL`: Base URL of the Express API (default `http://localhost:3001`).

## Build and deploy (Vercel Hobby)

```bash
npm run build --workspace @scrapbook/web
```

1. Import the repository in Vercel and set **Root Directory** to `apps/web` (or build command `npm run build --workspace @scrapbook/web`, output `apps/web/dist`).
2. Add `VITE_API_URL` pointing to your Render API URL.
3. Deploy. Configure an SPA rewrite (`/*` → `/index.html`) so `/share/:token` resolves cleanly.
