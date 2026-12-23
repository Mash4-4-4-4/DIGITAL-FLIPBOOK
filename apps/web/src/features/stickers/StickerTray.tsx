import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { StickerRef } from '@scrapbook/shared';
import { useBookState } from '../book/useBookState';
import { placement } from '../../lib/geometry';
import { persistItem } from '../../storage/library';
import { groupPacksByCategory, stickerStartWidth, useStickerPacks } from './registry';
import styles from './StickerTray.module.css';


const stickerUrl = (src?: string) => {
  if (!src) return '';
  const clean = src.replace(/^\/+/, '');
  return clean.startsWith('packs/') ? `/${clean}` : `/packs/${clean}`;
};


export function StickerTray() {
  const shown = useBookState(s => s.tray);
  const packs = useStickerPacks();
  const groups = groupPacksByCategory(packs);

  const [activeCategory, setActiveCategory] = useState('cds');
  const [activePackId, setActivePackId] = useState('cds');
  const [offlineNote, setOfflineNote] = useState('');
  const trayRef = useRef<HTMLElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const currentGroup = groups.find(g => g.id === activeCategory) ?? groups[0];
  const hasSubFolders = Boolean(
    currentGroup && (currentGroup.packs.length > 1 || currentGroup.packs[0]?.subCategory),
  );
  const pack = currentGroup?.packs.find(p => p.id === activePackId) ?? currentGroup?.packs[0];

  useEffect(() => {
    if (!shown) return;
    const onOutside = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (trayRef.current?.contains(target) || target.closest('[data-sticker-toggle]')) return;
      useBookState.setState({ tray: false });
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') useBookState.setState({ tray: false });
    };
    window.addEventListener('pointerdown', onOutside, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onOutside, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [shown]);

  useEffect(() => {
    if (gridRef.current) gridRef.current.scrollLeft = 0;
  }, [pack?.id]);

  if (!shown) return null;

  const pageInView = () => {
    const state = useBookState.getState();
    if (!state.flipped) {
      state.setFlip(1, 1);
      return 1;
    }
    if (state.single && state.flipped === 1 && !state.side) {
      state.setFlip(1, 1);
      return 1;
    }
    return state.single && !state.side
      ? Math.max(1, state.flipped * 2 - 2)
      : Math.max(1, state.flipped * 2 - 1);
  };

  const addSticker = async (sticker: StickerRef, page: number, x?: number, y?: number) => {
    const state = useBookState.getState();
    const count = state.items.filter(item => item.page === page).length;
    const place = placement(count);
    const now = Date.now();
    const item = {
      id: crypto.randomUUID(),
      bookId: state.book.id,
      page,
      kind: 'sticker' as const,
      stickerId: sticker.id,
      x: x ?? place.x,
      y: y ?? place.y,
      w: stickerStartWidth(sticker, pack?.id ?? activePackId),
      angle: 0,
      order: now,
    };
    state.add(item);
    await persistItem(item);
  };

  const handleThumbDown = (sticker: StickerRef) => (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || !event.isPrimary) return;
    const startX = event.clientX;
    const startY = event.clientY;
    let ghost: HTMLImageElement | undefined;

    const move = (ev: PointerEvent) => {
      if (!ghost) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 8) return;
        ghost = document.createElement('img');
        ghost.src = stickerUrl(sticker.src);
        ghost.className = styles.ghost;
        document.body.append(ghost);
      }
      ghost.style.left = `${ev.clientX}px`;
      ghost.style.top = `${ev.clientY}px`;
    };

    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      const dragged = Boolean(ghost);
      ghost?.remove();
      if (ev.type !== 'pointerup') return;
      if (!dragged) {
        void addSticker(sticker, pageInView());
        return;
      }
      const face = document
        .elementsFromPoint(ev.clientX, ev.clientY)
        .map(node => (node as HTMLElement).closest('[data-page]'))
        .find(Boolean) as HTMLElement | undefined;
      if (face?.dataset.page) {
        const rect = face.getBoundingClientRect();
        const px = Math.min(96, Math.max(4, ((ev.clientX - rect.left) / rect.width) * 100));
        const py = Math.min(96, Math.max(4, ((ev.clientY - rect.top) / rect.height) * 100));
        void addSticker(sticker, Number(face.dataset.page), px, py);
      }
    };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const download = async () => {
    if (!pack) return;
    try {
      const cache = await caches.open('sticker-packs');
      await cache.addAll([
        `/packs/${pack.id}/manifest.json`,
        ...pack.items.map(sticker => stickerUrl(sticker.src)),
      ]);
      setOfflineNote(`${pack.label} saved for offline use.`);
    } catch {
      setOfflineNote('Could not save this pack offline.');
    }
  };

  return (
    <aside ref={trayRef} className={styles.tray} onClick={event => event.stopPropagation()}>
      <div className={styles.tabs}>
        {groups.map(group => (
          <button
            className={group.id === currentGroup?.id ? styles.active : ''}
            key={group.id}
            onClick={() => {
              setActiveCategory(group.id);
              setActivePackId(group.packs[0]?.id ?? group.id);
              setOfflineNote('');
            }}
          >
            {group.label}
          </button>
        ))}
      </div>

      {hasSubFolders && currentGroup && (
        <div className={styles.tabs} style={{ paddingTop: 0 }}>
          {currentGroup.packs.map(sub => (
            <button
              className={sub.id === pack?.id ? styles.active : ''}
              key={sub.id}
              onClick={() => {
                setActivePackId(sub.id);
                setOfflineNote('');
              }}
            >
              {sub.label}
            </button>
          ))}
        </div>
      )}

      <div ref={gridRef} className={styles.grid}>
        {pack?.items.map(sticker => (
          <button
            key={sticker.id}
            aria-label={`Add ${sticker.label}`}
            onPointerDown={handleThumbDown(sticker)}
            onKeyDown={event => {
              if (event.key === 'Enter') void addSticker(sticker, pageInView());
            }}
          >
            <img src={stickerUrl(sticker.src)} alt={sticker.label} draggable={false} />
          </button>
        ))}
      </div>

      <div className={styles.footer}>
        <button className={styles.offline} onClick={() => void download()}>
          Download pack for offline use
        </button>
        {offlineNote && <span className={styles.note}>{offlineNote}</span>}
      </div>
    </aside>
  );
}