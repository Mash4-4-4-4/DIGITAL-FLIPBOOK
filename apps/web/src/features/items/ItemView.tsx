import { useRef, useState } from 'react';
import type { Item } from '@scrapbook/shared';
import { useBookState, wasRecentlySwiped } from '../book/useBookState';
import { useItemGesture } from './useItemGesture';
import { useObjectUrl } from '../../lib/useObjectUrl';
import { persistItem } from '../../storage/library';
import { findSticker, stickerSrcFallback } from '../stickers/registry';
import styles from './ItemView.module.css';

/**
 * Renders one photo, video, or sticker item on a page with freeform gestures, video playback,
 * attached sticker media (thumbnail, audio/video play button, or camera/polaroid screen),
 * CD spin state, caption, and sticky/hidden note badge.
 */
export function ItemView({ item }: { item: Item }) {
  const update = useBookState(s => s.update);
  const mediaBlob = useBookState(s => (item.mediaId ? s.blobs[item.mediaId] : undefined));
  const pairBlob = useBookState(s => (item.pairMediaId ? s.blobs[item.pairMediaId] : undefined));
  const mediaUrl = useObjectUrl(mediaBlob);
  const pairUrl = useObjectUrl(pairBlob);
  const [playing, setPlaying] = useState(false);
  const inlineMediaRef = useRef<HTMLVideoElement | HTMLAudioElement | null>(null);

  const commit = (next: Item) => {
    update(next);
    void persistItem(next);
  };
  const gesture = useItemGesture(item, update, commit);

  const isSticker = item.kind === 'sticker';
  const isCd = isSticker && Boolean(item.stickerId?.startsWith('cd-'));
  const stickerMeta = isSticker ? findSticker(item.stickerId) : undefined;
  const screen = stickerMeta?.screen;
  const stickerSrc = stickerMeta ? `/${stickerMeta.src}` : stickerSrcFallback(item.stickerId);
  const hasScreenMedia = Boolean(isSticker && screen && pairUrl && !item.pairType?.startsWith('audio/'));

  const togglePlay = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (wasRecentlySwiped()) return;
    const node = inlineMediaRef.current;
    if (!node) return;
    if (node.paused) void node.play();
    else node.pause();
  };

  const openNote = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (wasRecentlySwiped()) return;
    useBookState.getState().setOverlay('note', item.id, event.currentTarget.getBoundingClientRect());
  };

  const classes = [
    styles.item,
    isSticker ? styles.sticker : '',
    isCd ? styles.cd : '',
    hasScreenMedia ? styles.hasScreen : '',
    playing ? styles.playing : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      data-item
      className={classes}
      style={{
        left: `${item.x}%`,
        top: `${item.y}%`,
        width: `${item.w}%`,
        rotate: `${item.angle}deg`,
        zIndex: item.order,
      }}
      onPointerDown={gesture}
      onClick={event => {
        event.stopPropagation();
        if (!wasRecentlySwiped()) useBookState.getState().setOverlay('media', item.id);
      }}
    >
      {isSticker ? (
        <>
          <img className={styles.stickerImg} src={stickerSrc} alt={item.label || 'Sticker'} draggable={false} />
          {hasScreenMedia && screen && (
            <div
              className={styles.screen}
              style={{
                left: `${screen[0]}%`,
                top: `${screen[1]}%`,
                width: `${screen[2]}%`,
                height: `${screen[3]}%`,
              }}
            >
              {item.pairType?.startsWith('video/') ? (
                <video
                  ref={node => {
                    inlineMediaRef.current = node;
                  }}
                  src={pairUrl}
                  playsInline
                  loop
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                  onEnded={() => setPlaying(false)}
                />
              ) : (
                <img src={pairUrl} alt="" draggable={false} />
              )}
            </div>
          )}
          {hasScreenMedia && item.pairType?.startsWith('video/') && (
            <button className={styles.play} aria-label="Play or pause" onClick={togglePlay}>
              ▶
            </button>
          )}
          {!hasScreenMedia && pairUrl && item.pairType?.startsWith('image/') && (
            <img className={styles.pair} src={pairUrl} alt="" draggable={false} />
          )}
          {!hasScreenMedia && pairUrl && (item.pairType?.startsWith('audio/') || item.pairType?.startsWith('video/')) && (
            <>
              {item.pairType.startsWith('video/') ? (
                <video
                  ref={node => {
                    inlineMediaRef.current = node;
                  }}
                  src={pairUrl}
                  hidden
                  playsInline
                  loop
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                  onEnded={() => setPlaying(false)}
                />
              ) : (
                <audio
                  ref={node => {
                    inlineMediaRef.current = node;
                  }}
                  src={pairUrl}
                  hidden
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                  onEnded={() => setPlaying(false)}
                />
              )}
              <button className={styles.play} aria-label="Play or pause" onClick={togglePlay}>
                ▶
              </button>
            </>
          )}
          {item.label && <span className={styles.track}>{item.label}</span>}
        </>
      ) : item.mediaType?.startsWith('video/') ? (
        <>
          <video
            ref={node => {
              inlineMediaRef.current = node;
            }}
            src={mediaUrl}
            playsInline
            loop
            preload="metadata"
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
          />
          <button className={styles.play} aria-label="Play or pause" onClick={togglePlay}>
            ▶
          </button>
        </>
      ) : (
        <img src={mediaUrl} alt="Scrapbook memory" draggable={false} />
      )}

      {item.note && (
        <button className={item.noteHidden ? styles.tag : styles.sticky} onClick={openNote}>
          {item.noteHidden ? 'little note' : <span>{item.note}</span>}
        </button>
      )}
      {(['tl', 'tr', 'bl', 'br'] as const).map(corner => (
        <span key={corner} data-corner={corner} className={`${styles.handle} ${styles[corner]}`} />
      ))}
    </div>
  );
}
