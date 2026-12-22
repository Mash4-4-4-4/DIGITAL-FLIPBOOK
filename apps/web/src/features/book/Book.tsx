import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { markGestureEnded, useBookState, wasRecentlySwiped } from './useBookState';
import { ItemView } from '../items/ItemView';
import { leafCount, pageWidth } from '../../lib/geometry';
import { useObjectUrl } from '../../lib/useObjectUrl';
import {
  BOOK_SLIDE_DURATION,
  BOOK_SLIDE_EASING,
  CLOSE_COVER_DURATION,
  CLOSE_EASING,
  CLOSE_INNER_DURATION,
  CLOSE_STACK_DURATION,
  CLOSE_STACK_EASING,
  CLOSE_STAGGER_BUDGET,
  CLOSE_STAGGER_MAX,
  COVER_CLOSE_EASING,
  FLIP_BUSY_MS,
  FLIP_DURATION,
  FLIP_EASING,
  SNAP_BACK_DURATION,
  SNAP_BACK_EASING,
  WHEEL_RESET_MS,
} from './motion';
import styles from './Book.module.css';

interface ClosingState {
  timers: number[];
  anims: { leaf: HTMLElement; anim: Animation }[];
  stackAnim?: Animation;
}

function Face({
  page,
  isBack,
  cover = false,
  backCover = false,
  onOpen,
  onClose,
}: {
  page: number;
  isBack: boolean;
  cover?: boolean;
  backCover?: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  const book = useBookState(s => s.book);
  const allItems = useBookState(s => s.items);
  const blobs = useBookState(s => s.blobs);
  const single = useBookState(s => s.single);
  const setPickPage = useBookState(s => s.setPickPage);

  const items = useMemo(
    () =>
      allItems
        .filter(item => item.page === page)
        .sort((a, b) => (a.order || 0) - (b.order || 0)),
    [allItems, page],
  );

  // Cover photo falls back to the first image memory in the book when no explicit cover photo is set.
  const fallbackPhotoBlob = useMemo(() => {
    if (!cover) return undefined;
    if (book.coverPhotoId && blobs[book.coverPhotoId]) return blobs[book.coverPhotoId];
    const firstImage = allItems.find(
      item => item.kind === 'media' && item.mediaType?.startsWith('image/') && item.mediaId && blobs[item.mediaId],
    );
    return firstImage?.mediaId ? blobs[firstImage.mediaId] : undefined;
  }, [cover, book.coverPhotoId, allItems, blobs]);

  const coverPhotoUrl = useObjectUrl(fallbackPhotoBlob);
  const coverWallUrl = useObjectUrl(cover && book.coverWallId ? blobs[book.coverWallId] : undefined);

  const triggerPick = () => {
    setPickPage(page);
    document.getElementById('media-picker')?.click();
  };

  const handleFaceClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (wasRecentlySwiped()) return;
    if (cover) {
      onOpen();
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const rx = (event.clientX - rect.left) / (rect.width || 1);
    // Outer 14% on the left of a left page (or either page in single mode) closes; outer 14% on the right turns forward.
    if (rx < 0.14 && (isBack || single)) {
      onClose();
      return;
    }
    if (!isBack && rx > 0.86) {
      onOpen();
      return;
    }
    if (!backCover && !items.length) triggerPick();
  };

  return (
    <div
      className={`${styles.face} ${cover ? styles.cover : ''} ${backCover ? styles.inside : ''}`}
      data-page={cover || backCover ? undefined : page}
      style={
        cover && coverWallUrl
          ? { backgroundImage: `url(${coverWallUrl})`, textShadow: '0 1px 6px #000a' }
          : undefined
      }
      onClick={handleFaceClick}
    >
      {cover ? (
        <>
          <h1>{book.title || 'Your Photobook'}</h1>
          <div className={styles.coverPicture}>
            {coverPhotoUrl ? <img src={coverPhotoUrl} alt="Cover" draggable={false} /> : 'your photo here'}
          </div>
          <p>{book.tagline || 'Tap to open'}</p>
        </>
      ) : backCover ? (
        <p>This book belongs to the memories inside.</p>
      ) : (
        <>
          {items.map(item => (
            <ItemView key={item.id} item={item} />
          ))}
          {!items.length && (
            <button
              className={styles.add}
              onClick={event => {
                event.stopPropagation();
                triggerPick();
              }}
            >
              + Add a photo or video
            </button>
          )}
          {!!items.length && (
            <button
              className={styles.more}
              onClick={event => {
                event.stopPropagation();
                triggerPick();
              }}
            >
              + one more
            </button>
          )}
          <span className={styles.number}>{page}</span>
        </>
      )}
    </div>
  );
}

/**
 * Interactive 3D flipbook stage implementing opening, leaf turning, drag-to-flip, two-finger touchpad wheel
 * paging, single-page mobile panning, reverse close cascade, and mid-close reversal.
 * Inputs: Zustand book state (`items`, `flipped`, `side`, `single`). Outputs: flip/overlay state transitions.
 * Timing constants come from `./motion.ts`.
 */
export function Book() {
  const { items, flipped, side, single, setFlip, setOverlay } = useBookState();
  const [viewport, setViewport] = useState({ w: window.innerWidth, h: window.innerHeight });
  const root = useRef<HTMLDivElement>(null);
  const bookRef = useRef<HTMLDivElement>(null);
  const leftStackRef = useRef<HTMLDivElement>(null);
  const closing = useRef<ClosingState | null>(null);
  const busyTimers = useRef<Map<number, number>>(new Map());

  const totalLeaves = useMemo(
    () => leafCount(Math.max(0, ...items.map(item => item.page))),
    [items],
  );
  const leaves = useMemo(() => Array.from({ length: totalLeaves }, (_, i) => i), [totalLeaves]);
  const width = pageWidth(viewport.w, viewport.h);
  const shift = single ? (side ? -width / 2 : width / 2) : flipped ? 0 : -width / 2;

  const pauseAllMedia = () => {
    document.querySelectorAll<HTMLMediaElement>('video,audio').forEach(media => media.pause());
  };

  /** Raises a turning leaf above both stacks (z 100) for FLIP_BUSY_MS (870 ms). */
  const raiseLeaf = useCallback((leafIndex: number) => {
    const nodes = root.current?.querySelectorAll<HTMLElement>(`.${styles.leaf}`);
    const leaf = nodes?.[leafIndex];
    if (!leaf) return;
    leaf.dataset.busy = '1';
    leaf.style.zIndex = '100';
    window.clearTimeout(busyTimers.current.get(leafIndex));
    const timer = window.setTimeout(() => {
      delete leaf.dataset.busy;
      const state = useBookState.getState();
      const count = leafCount(Math.max(0, ...state.items.map(item => item.page)));
      leaf.style.zIndex = String(leafIndex < state.flipped ? leafIndex + 1 : count - leafIndex);
    }, FLIP_BUSY_MS);
    busyTimers.current.set(leafIndex, timer);
  }, []);

  /**
   * Cancels an active close cascade and reverses every moving leaf from its current angle.
   * Inputs: active `closing.current` animations and timers. Outputs: restores open spread.
   * Timing: 800 ms cleanup after calling `Animation.reverse()`.
   */
  const reopen = useCallback(() => {
    const current = closing.current;
    if (!current) return;
    closing.current = null;
    current.timers.forEach(clearTimeout);
    current.stackAnim?.cancel();
    if (leftStackRef.current) {
      leftStackRef.current.style.zIndex = '';
      leftStackRef.current.style.transform = '';
    }
    if (bookRef.current) {
      bookRef.current.style.transitionDuration = '';
      bookRef.current.style.transform = '';
    }
    current.anims.forEach(({ leaf, anim }) => {
      leaf.style.transform = 'translateZ(0px) rotateY(-180deg)';
      anim.effect?.updateTiming({ fill: 'both' });
      try {
        anim.reverse();
      } catch {
        anim.cancel();
      }
    });
    window.setTimeout(() => {
      if (closing.current) return;
      current.anims.forEach(({ leaf, anim }) => {
        anim.cancel();
        delete leaf.dataset.busy;
        leaf.style.transition = '';
        leaf.style.transform = '';
      });
      const state = useBookState.getState();
      const count = leafCount(Math.max(0, ...state.items.map(item => item.page)));
      root.current?.querySelectorAll<HTMLElement>(`.${styles.leaf}`).forEach((node, idx) => {
        node.style.zIndex = String(idx < state.flipped ? idx + 1 : count - idx);
        node.style.transform = `rotateY(${idx < state.flipped ? -180 : 0}deg)`;
      });
    }, 800);
  }, []);

  /**
   * Runs the reverse close cascade: inner leaves riffle back first (stagger min(70, 420 / innerCount) ms,
   * 360 ms each), then the cream left stack rotates 0 -> 180 deg (320 ms), then the cover closes (780 ms)
   * while the book recentres.
   */
  const closeBook = useCallback(() => {
    const state = useBookState.getState();
    if (!state.flipped || closing.current) return;
    pauseAllMedia();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      state.setFlip(0, 1);
      return;
    }
    const leafNodes = [...(root.current?.querySelectorAll<HTMLElement>(`.${styles.leaf}`) ?? [])];
    const leftStack = leftStackRef.current;
    const bookEl = bookRef.current;
    const inner = Math.max(0, state.flipped - 1);
    const step = Math.min(CLOSE_STAGGER_MAX, CLOSE_STAGGER_BUDGET / Math.max(1, inner));
    const pagesDone = inner ? (inner - 1) * step + CLOSE_INNER_DURATION : 0;
    const coverAt = pagesDone + CLOSE_STACK_DURATION;
    const current: ClosingState = { timers: [], anims: [] };
    closing.current = current;

    if (leftStack) {
      current.timers.push(
        window.setTimeout(() => {
          leftStack.style.zIndex = '99';
          leftStack.style.transformOrigin = 'right';
          current.stackAnim = leftStack.animate(
            [{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(180deg)' }],
            { duration: CLOSE_STACK_DURATION, fill: 'forwards', easing: CLOSE_STACK_EASING },
          );
        }, pagesDone),
      );
    }

    if (state.single && bookEl) bookEl.style.transform = 'translateX(0px)';

    for (let i = state.flipped - 1; i >= 0; i--) {
      const leaf = leafNodes[i];
      if (!leaf) continue;
      const isCover = i === 0;
      const wait = isCover ? coverAt : (state.flipped - 1 - i) * step;
      window.clearTimeout(busyTimers.current.get(i));
      leaf.getAnimations().forEach(anim => anim.cancel());
      leaf.dataset.busy = '1';
      current.timers.push(
        window.setTimeout(() => {
          const match = leaf.style.transform.match(/rotateY\((.+?)deg\)/);
          const from = match ? parseFloat(match[1]) : -180;
          const lift = isCover ? 36 : 14 + (i % 3) * 6;
          leaf.style.transition = 'none';
          leaf.style.zIndex = String(100 - i);
          leaf.style.transform = 'translateZ(0px) rotateY(0deg)';
          const anim = leaf.animate(
            [
              { transform: `translateZ(0px) rotateY(${from}deg)` },
              { transform: `translateZ(${lift}px) rotateY(${from / 2}deg)` },
              { transform: 'translateZ(0px) rotateY(0deg)' },
            ],
            {
              duration: isCover ? CLOSE_COVER_DURATION : CLOSE_INNER_DURATION,
              fill: 'backwards',
              easing: isCover ? COVER_CLOSE_EASING : CLOSE_EASING,
            },
          );
          current.anims.push({ leaf, anim });
          if (isCover && bookEl) {
            const w = pageWidth(window.innerWidth, window.innerHeight);
            bookEl.style.transitionDuration = `${CLOSE_COVER_DURATION}ms`;
            bookEl.style.transform = `translateX(${-w / 2}px)`;
          }
        }, wait),
      );
    }

    current.timers.push(
      window.setTimeout(() => {
        if (closing.current !== current) return;
        closing.current = null;
        current.stackAnim?.cancel();
        current.anims.forEach(({ leaf, anim }) => {
          anim.cancel();
          delete leaf.dataset.busy;
          leaf.style.transition = '';
          leaf.style.transform = '';
        });
        if (leftStack) {
          leftStack.style.zIndex = '';
          leftStack.style.transform = '';
        }
        if (bookEl) {
          bookEl.style.transitionDuration = '';
          bookEl.style.transform = '';
        }
        useBookState.getState().setFlip(0, 1);
      }, coverAt + CLOSE_COVER_DURATION + 20),
    );
  }, []);

  /** Advances or retreats one spread (or half-spread in single-page mode) and raises the turning leaf. */
  const go = useCallback(
    (direction: -1 | 1) => {
      if (closing.current) {
        if (direction > 0) reopen();
        return;
      }
      if (useBookState.getState().overlay !== 'none') return;
      pauseAllMedia();
      if (single && flipped > 0 && direction === 1 && !side) {
        setFlip(flipped, 1);
        return;
      }
      if (single && flipped > 0 && direction === -1 && side) {
        setFlip(flipped, 0);
        return;
      }
      if (direction > 0 && flipped < totalLeaves - 1) {
        raiseLeaf(flipped);
        setFlip(flipped + 1, flipped === 0 ? 1 : 0);
      } else if (direction < 0 && flipped === 1) {
        closeBook();
      } else if (direction < 0 && flipped > 1) {
        raiseLeaf(flipped - 1);
        setFlip(flipped - 1, 1);
      }
    },
    [closeBook, flipped, raiseLeaf, reopen, setFlip, side, single, totalLeaves],
  );

  // Keyboard navigation, resize sync, and two-finger touchpad horizontal wheel paging (180 ms pause reset).
  useEffect(() => {
    const onResize = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
      useBookState.setState({ single: window.innerWidth < 720 });
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOverlay('none');
        return;
      }
      if (useBookState.getState().overlay !== 'none') return;
      if (event.key === 'ArrowRight') go(1);
      if (event.key === 'ArrowLeft') go(-1);
    };
    let delta = 0;
    let locked = false;
    let resetTimer: number | undefined;
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
      event.preventDefault();
      window.clearTimeout(resetTimer);
      resetTimer = window.setTimeout(() => {
        delta = 0;
        locked = false;
      }, WHEEL_RESET_MS);
      if (locked) return;
      delta += event.deltaX;
      if (Math.abs(delta) > 40) {
        locked = true;
        go(delta > 0 ? 1 : -1);
      }
    };
    const stageEl = root.current;
    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKey);
    stageEl?.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKey);
      stageEl?.removeEventListener('wheel', onWheel);
      window.clearTimeout(resetTimer);
    };
  }, [go, setOverlay]);

  /**
   * Drag-to-flip handler on the stage: leaf follows horizontal drag across 1.2 * pageWidth,
   * commits if travel > 50 px or flick velocity > 0.4 px/ms over > 20 px, else springs back (220 ms).
   */
  const handleStagePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (closing.current || !event.isPrimary || event.button !== 0) return;
    if (
      event.target instanceof HTMLElement &&
      (event.target.closest('[data-item]') || event.target.closest('.chrome'))
    ) {
      return;
    }
    const startX = event.clientX;
    const startY = event.clientY;
    const startTime = performance.now();
    const baseShift = shift;
    let dx = 0;
    let direction: -1 | 1 = 1;
    let leafIndex = -1;
    let leaf: HTMLElement | undefined;
    let pan = false;
    let dragged = false;

    const move = (ev: PointerEvent) => {
      dx = ev.clientX - startX;
      if (!dragged) {
        if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(ev.clientY - startY)) return;
        dragged = true;
        direction = dx < 0 ? 1 : -1;
        pan = single && flipped > 0 && Boolean(direction > 0 ? !side : side);
        if (pan) {
          if (bookRef.current) bookRef.current.style.transition = 'none';
        } else {
          leafIndex = direction > 0 ? flipped : flipped - 1;
          if (leafIndex >= 0 && leafIndex < totalLeaves - 1) {
            const nodes = root.current?.querySelectorAll<HTMLElement>(`.${styles.leaf}`);
            leaf = nodes?.[leafIndex];
            if (leaf) {
              window.clearTimeout(busyTimers.current.get(leafIndex));
              leaf.dataset.busy = '1';
              leaf.style.transition = 'none';
              leaf.style.zIndex = '100';
            }
          }
        }
      }
      const progress = Math.max(0, Math.min(1, (-dx * direction) / (width * 1.2)));
      if (pan && bookRef.current) {
        bookRef.current.style.transform = `translateX(${baseShift - direction * progress * width}px)`;
      } else if (leaf) {
        leaf.style.transform = `rotateY(${direction > 0 ? -180 * progress : -180 + 180 * progress}deg)`;
      }
    };

    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (!dragged) return;
      if (bookRef.current) bookRef.current.style.transition = '';
      if (leaf) leaf.style.transition = '';
      const travel = -dx * direction;
      const flick = travel > 20 && travel / (performance.now() - startTime) > 0.4;
      if (ev.type === 'pointerup' && (travel > 50 || flick)) {
        if (leafIndex >= 0) raiseLeaf(leafIndex);
        go(direction);
      } else {
        if (leaf) {
          const rest = direction > 0 ? 'rotateY(0deg)' : 'rotateY(-180deg)';
          const from = leaf.style.transform || rest;
          const targetLeaf = leaf;
          targetLeaf.animate([{ transform: from }, { transform: rest }], {
            duration: SNAP_BACK_DURATION,
            easing: SNAP_BACK_EASING,
          }).onfinish = () => {
            targetLeaf.style.transform = rest;
            delete targetLeaf.dataset.busy;
            targetLeaf.style.zIndex = String(
              leafIndex < useBookState.getState().flipped ? leafIndex + 1 : totalLeaves - leafIndex,
            );
          };
        }
        if (bookRef.current) bookRef.current.style.transform = '';
      }
      markGestureEnded();
    };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  return (
    <div
      className={styles.stage}
      ref={root}
      onPointerDown={handleStagePointerDown}
      style={
        {
          '--page-w': `${width}px`,
          '--page-h': `${width / 0.7}px`,
          '--shift': `${shift}px`,
          '--flip-duration': `${FLIP_DURATION}ms`,
          '--flip-ease': FLIP_EASING,
          '--slide-duration': `${BOOK_SLIDE_DURATION}ms`,
          '--slide-ease': BOOK_SLIDE_EASING,
        } as React.CSSProperties
      }
    >
      <div
        className={styles.book}
        ref={bookRef}
        onClickCapture={event => {
          if (closing.current) {
            event.stopPropagation();
            reopen();
          }
        }}
      >
        <div
          ref={leftStackRef}
          className={`${styles.stack} ${styles.leftStack}`}
          style={{ display: flipped ? 'block' : 'none' }}
        />
        <div className={`${styles.stack} ${styles.rightStack}`} />
        {leaves.map(i => (
          <div
            key={i}
            className={styles.leaf}
            style={{
              zIndex: i < flipped ? i + 1 : totalLeaves - i,
              transform: `rotateY(${i < flipped ? -180 : 0}deg)`,
            }}
          >
            <Face
              page={i === 0 ? 0 : 2 * i - 1}
              isBack={false}
              cover={i === 0}
              onOpen={() => go(1)}
              onClose={closeBook}
            />
            {i === 0 ? (
              <Face page={0} isBack backCover onOpen={() => go(1)} onClose={closeBook} />
            ) : (
              <Face page={2 * i} isBack onOpen={() => go(1)} onClose={closeBook} />
            )}
          </div>
        ))}
      </div>
      <div className={`chrome ${styles.top}`}>
        <button data-sticker-toggle onClick={() => useBookState.setState(s => ({ tray: !s.tray }))}>
          Stickers
        </button>
        <button onClick={() => setOverlay('share')}>Share</button>
        <button onClick={() => setOverlay('auth')}>Account</button>
        <button aria-label="Themes and cover" onClick={() => setOverlay('cover')}>
          ⚙
        </button>
      </div>
      <div className={`chrome ${styles.bottom}`}>
        <button disabled={!flipped} onClick={() => go(-1)}>
          ‹
        </button>
        <button style={{ visibility: flipped ? 'visible' : 'hidden' }} onClick={closeBook}>
          Close book
        </button>
        <button onClick={() => go(1)}>›</button>
      </div>
      <input
        id="media-picker"
        hidden
        type="file"
        accept="image/*,video/*"
        onChange={event => {
          const file = event.target.files?.[0];
          if (file) window.dispatchEvent(new CustomEvent('picked-file', { detail: file }));
          event.currentTarget.value = '';
        }}
      />
    </div>
  );
}
