# Scrapbook API

Node.js, Express, TypeScript, Mongoose, and GridFS API for account auth, book sync, and share links.

## Run locally

```bash
npm install
cp apps/api/.env.example apps/api/.env
npm run dev --workspace @scrapbook/api
```

## Environment variables

- `PORT`: Listening port (default `3001`).
- `NODE_ENV`: `development` or `production` (controls `secure` cookie flag).
- `WEB_ORIGIN`: Allowed CORS origin for the web app (e.g. your Vercel domain).
- `MONGODB_URI`: MongoDB Atlas M0 connection string.
- `JWT_SECRET`: Strong random secret used to sign `httpOnly` session cookies.

## Deploy (MongoDB Atlas M0 + Render Free)

1. Create a free MongoDB Atlas M0 cluster, add a database user, allow access from Render, and copy the connection string into `MONGODB_URI`.
2. Create a Render Web Service pointing at the repo:
   - Build command: `npm install && npm run build --workspace @scrapbook/api`
   - Start command: `npm run start --workspace @scrapbook/api`
3. Set `NODE_ENV=production`, `WEB_ORIGIN`, `MONGODB_URI`, and `JWT_SECRET` in Render.
