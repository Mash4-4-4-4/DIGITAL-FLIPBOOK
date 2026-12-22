import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'node:path';
import fs from 'node:fs';

const PACKS_DIR = path.resolve(__dirname, '../../sticker-packs/packs');

const MIME: Record<string, string> = {
  '.json': 'application/json',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'serve-sticker-packs',
      configureServer(server) {
        server.middlewares.use('/packs', (req, res, next) => {
          const cleanUrl = (req.url ?? '').split('?')[0];
          const filePath = path.join(PACKS_DIR, cleanUrl);
          if (
            filePath.startsWith(PACKS_DIR) &&
            fs.existsSync(filePath) &&
            fs.statSync(filePath).isFile()
          ) {
            const ext = path.extname(filePath).toLowerCase();
            res.setHeader('Content-Type', MIME[ext] ?? 'application/octet-stream');
            fs.createReadStream(filePath).pipe(res);
            return;
          }
          next();
        });
      },
    },
    VitePWA({
      registerType: 'autoUpdate',
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg}'],
        runtimeCaching: [
          {
            urlPattern: /\/packs\//,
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
