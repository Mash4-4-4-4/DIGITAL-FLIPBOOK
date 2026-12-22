import { useEffect, useState } from 'react';
import type { Book, Item } from '@scrapbook/shared';
import { THEMES, PAPER, INK } from '../../app/theme';
import { findSticker, loadStickerPacks, stickerSrcFallback } from '../stickers/registry';
import styles from './ReadOnlyViewer.module.css';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:3001';

/** Fetches a public share payload and presents its content read-only with themed pages, captions, and attached media. */
export function ReadOnlyViewer({ token }: { token: string }) {
  const [data, setData] = useState<{ book: Book; items: Item[] }>();
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  const [packsReady, setPacksReady] = useState(false);

  useEffect(() => {
    void loadStickerPacks().then(() => setPacksReady(true));
    void fetch(`${API}/public/${token}`)
      .then(async response => {
        if (!response.ok) throw new Error('This share link is unavailable.');
        return (await response.json()) as { book: Book; items: Item[] };
      })
      .then(payload => {
        setData(payload);
        const firstPage = Math.min(...payload.items.map(item => item.page), 1);
        setPage(Math.max(1, Number.isFinite(firstPage) ? firstPage : 1));
      })
      .catch(reason => setError(reason instanceof Error ? reason.message : 'Could not load this book.'));
  }, [token]);

  if (error) return <main className={styles.viewer}>{error}</main>;
  if (!data) return <main className={styles.viewer}>Opening shared book…</main>;

  const theme = THEMES[data.book.themeIndex] ?? THEMES[0];
  const pages = [...new Set(data.items.map(item => item.page))].sort((a, b) => a - b);
  const maxPage = pages.length ? pages[pages.length - 1] : 1;
  const minPage = pages.length ? pages[0] : 1;
  const pageItems = data.items
    .filter(item => item.page === page)
    .sort((a, b) => (a.order || 0) - (b.order || 0));

  return (
    <main
      className={styles.viewer}
      style={
        {
          '--book-bg': theme.background,
          '--paper': PAPER,
          '--ink': INK,
        } as React.CSSProperties
      }
    >
      <header>{data.book.title}</header>
      <section className={styles.page}>
        <h1>{page === 1 ? data.book.title : `Page ${page}`}</h1>
        {pageItems.map(item => {
          const meta = packsReady && item.kind === 'sticker' ? findSticker(item.stickerId) : undefined;
          const stickerSrc = meta ? `/${meta.src}` : stickerSrcFallback(item.stickerId);
          const screen = meta?.screen;
          const pairUrl = item.pairMediaId ? `${API}/public/${token}/media/${item.pairMediaId}` : '';
          const mediaUrl = item.mediaId ? `${API}/public/${token}/media/${item.mediaId}` : '';
          return (
            <div
              className={styles.item}
              key={item.id}
              style={{
                left: `${item.x}%`,
                top: `${item.y}%`,
                width: `${item.w}%`,
                rotate: `${item.angle}deg`,
                zIndex: item.order,
              }}
            >
              {item.kind === 'sticker' ? (
                <>
                  <img src={stickerSrc} alt={item.label || 'Sticker'} />
                  {screen && pairUrl && !item.pairType?.startsWith('audio/') && (
                    <div
                      style={{
                        position: 'absolute',
                        left: `${screen[0]}%`,
                        top: `${screen[1]}%`,
                        width: `${screen[2]}%`,
                        height: `${screen[3]}%`,
                        overflow: 'hidden',
                      }}
                    >
                      {item.pairType?.startsWith('video/') ? (
                        <video controls src={pairUrl} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      ) : (
                        <img src={pairUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      )}
                    </div>
                  )}
                  {!screen && pairUrl && item.pairType?.startsWith('audio/') && <audio controls src={pairUrl} />}
                  {item.label && <span>{item.label}</span>}
                </>
              ) : item.mediaType?.startsWith('video/') ? (
                <video controls src={mediaUrl} />
              ) : (
                <img src={mediaUrl} alt="Shared memory" />
              )}
              {item.note && !item.noteHidden && <blockquote>{item.note}</blockquote>}
            </div>
          );
        })}
      </section>
      <footer>
        <button disabled={page <= minPage} onClick={() => setPage(value => Math.max(minPage, value - 1))}>
          ‹
        </button>
        <span>{page}</span>
        <button disabled={page >= maxPage} onClick={() => setPage(value => Math.min(maxPage, value + 1))}>
          ›
        </button>
      </footer>
    </main>
  );
}
