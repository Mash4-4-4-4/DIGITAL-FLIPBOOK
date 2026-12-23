import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'node:path';
import fs from 'node:fs';
import type { Connect } from 'vite';

const PACKS_DIR = path.resolve(__dirname, '../../sticker-packs/packs');
const PACKS_PREFIX = PACKS_DIR.endsWith(path.sep) ? PACKS_DIR : `${PACKS_DIR}${path.sep}`;

const MIME: Record<string, string> = {
  '.json': 'application/json',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

function createPacksMiddleware(): Connect.NextHandleFunction {


  return (req, res, next) => {
    const rawUrl = (req.url ?? '').split('?')[0];
    let decoded = rawUrl;
    try {
      decoded = decodeURIComponent(rawUrl);
    } catch {
      // Keep rawUrl if malformed percent-encoding
    }

    const filePath = path.resolve(PACKS_DIR, decoded.replace(/^\/+/, ''));
    if (
      filePath.startsWith(PACKS_PREFIX) &&
      fs.existsSync(filePath) &&
      fs.statSync(filePath).isFile()
    ) {
      const ext = path.extname(filePath).toLowerCase();
      res.setHeader('Content-Type', MIME[ext] ?? 'application/octet-stream');
      fs.createReadStream(filePath).pipe(res);
      return;
    }
        if (
      filePath.startsWith(PACKS_PREFIX) &&
      fs.existsSync(filePath) &&
      fs.statSync(filePath).isFile()
    ) {
      const ext = path.extname(filePath).toLowerCase();
      res.setHeader('Content-Type', MIME[ext] ?? 'application/octet-stream');
      fs.createReadStream(filePath).pipe(res);
      return;
    }
    console.warn('[packs miss]', decoded, '->', filePath);
    next();

    next();
  };
}

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'serve-sticker-packs',
      configureServer(server) {
        server.middlewares.use('/packs', createPacksMiddleware());
      },
      configurePreviewServer(server) {
        server.middlewares.use('/packs', createPacksMiddleware());
      },
    },
    VitePWA({
      registerType: 'autoUpdate',
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg}'],
        runtimeCaching: [
          {
            urlPattern: /\/packs\/.*\.(?:webp|png|jpe?g|svg)$/i,
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'sticker-packs' },
          },
        ],
      },
      manifest: {
        name: 'Scrapbook',
        short_name: 'Scrapbook',
        theme_color: '#6f6c8a',
        background_color: '#6f6c8a',
        display: 'standalone',
        start_url: '/',
      },
    }),
  ],
});
