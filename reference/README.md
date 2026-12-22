# Digital ScrapBook Flipthrough

A 3D photobook in plain HTML, CSS and JavaScript. No build step, no install.

## Run
Open `index.html` in a browser. Or serve the folder:

    python -m http.server 8000

then visit http://localhost:8000

## Structure
    index.html      page markup
    css/styles.css  layout, book, page-flip styles
    js/app.js       flipping, uploads, notes, zoom, themes, storage

## Storage
Photos and videos are saved in IndexedDB; title and theme in localStorage.
Both stay in this browser only.

## Not built yet
Share buttons are UI only. Real links need a backend to host the media.
Fonts load from Google Fonts, with a serif fallback when offline.

## Stickers
    assets/{cds,cameras,flowers,scraps}/           transparent PNGs
    src/components/{cds,cameras,flowers,scraps}/   one folder per set (manifest, camera screen logic)
    src/components/shared/                         tray, sticker behaviour, registry
Images are upscaled from small screenshots, so use higher-resolution sources for sharper results.
Also: alphabets, christmas, jk, coffee and songs sets; bouquets are in flowers/bouquets.js.
