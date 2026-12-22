import { useState } from 'react';
import type { Item } from '@scrapbook/shared';
import { useBookState } from '../book/useBookState';
import { useObjectUrl } from '../../lib/useObjectUrl';
import { compressMedia } from '../../storage/compression';
import { db } from '../../storage/db';
import { findSticker, stickerSrcFallback } from '../stickers/registry';
import { DangerButton } from '../../ui/DangerButton';
import styles from './ItemSheet.module.css';

/**
 * Expanded view for a photo, video, or sticker memory.
 * For stickers: displays spinning CD when attached media plays, caption input (max 40 chars),
 * Attach/Swap/Remove media (image/video/audio), note quote, Add a note, and two-tap Delete.
 * For photos/videos: displays media (videos with controls), note quote, Replace, Add a note, and Delete.
 */
export function ItemSheet({
  item,
  onSave,
  onDelete,
  onOpenNote,
  onClose,
}: {
  item: Item;
  onSave: (next: Item, blob?: Blob, blobId?: string) => Promise<void>;
  onDelete: () => void;
  onOpenNote: () => void;
  onClose: () => void;
}) {
  const mediaBlob = useBookState(s => (item.mediaId ? s.blobs[item.mediaId] : undefined));
  const pairBlob = useBookState(s => (item.pairMediaId ? s.blobs[item.pairMediaId] : undefined));
  const mediaUrl = useObjectUrl(mediaBlob);
  const pairUrl = useObjectUrl(pairBlob);
  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState(item.note ?? '');
  const [spinning, setSpinning] = useState(false);
  const [error, setError] = useState('');

  const isSticker = item.kind === 'sticker';
  const isCd = isSticker && Boolean(item.stickerId?.startsWith('cd-'));
  const stickerMeta = isSticker ? findSticker(item.stickerId) : undefined;
  const stickerSrc = stickerMeta ? `/${stickerMeta.src}` : stickerSrcFallback(item.stickerId);

  const attachPair = async (file?: File) => {
    if (!file) return;
    setError('');
    try {
      const processed = file.type.startsWith('audio/') ? file : await compressMedia(file);
      const pairMediaId = crypto.randomUUID();
      if (item.pairMediaId) void db().then(d => d.delete('media', item.pairMediaId!));
      useBookState.getState().setBlob(pairMediaId, processed);
      if (item.pairMediaId) useBookState.getState().setBlob(item.pairMediaId, undefined);
      await onSave({ ...item, pairMediaId, pairType: processed.type || file.type }, processed, pairMediaId);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not attach this file.');
    }
  };

  const removePair = async () => {
    const oldId = item.pairMediaId;
    if (oldId) {
      void db().then(d => d.delete('media', oldId));
      useBookState.getState().setBlob(oldId, undefined);
    }
    setSpinning(false);
    await onSave({ ...item, pairMediaId: undefined, pairType: undefined });
  };

  const replaceMedia = async (file?: File) => {
    if (!file) return;
    setError('');
    try {
      const processed = await compressMedia(file);
      const mediaId = crypto.randomUUID();
      const oldId = item.mediaId;
      useBookState.getState().setBlob(mediaId, processed);
      if (oldId) {
        void db().then(d => d.delete('media', oldId));
        useBookState.getState().setBlob(oldId, undefined);
      }
      await onSave({ ...item, mediaId, mediaType: processed.type || file.type }, processed, mediaId);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not replace this file.');
    }
  };

  return (
    <div className={styles.wrap}>
      {isSticker ? (
        <>
          <img
            className={`${styles.full} ${isCd ? styles.disc : ''} ${spinning ? styles.spin : ''}`}
            src={stickerSrc}
            alt={item.label || 'Sticker'}
          />
          <input
            type="text"
            maxLength={40}
            placeholder={isCd ? 'Track label' : 'Caption'}
            value={item.label ?? ''}
            onChange={event => void onSave({ ...item, label: event.target.value })}
          />
          {pairUrl && item.pairType?.startsWith('image/') && (
            <img className={styles.full} src={pairUrl} alt="Attached memory" />
          )}
          {pairUrl && item.pairType?.startsWith('video/') && (
            <video
              className={styles.full}
              src={pairUrl}
              controls
              playsInline
              onPlay={() => setSpinning(true)}
              onPause={() => setSpinning(false)}
              onEnded={() => setSpinning(false)}
            />
          )}
          {pairUrl && item.pairType?.startsWith('audio/') && (
            <audio
              className={styles.audio}
              src={pairUrl}
              controls
              onPlay={() => setSpinning(true)}
              onPause={() => setSpinning(false)}
              onEnded={() => setSpinning(false)}
            />
          )}
        </>
      ) : item.mediaType?.startsWith('video/') ? (
        <video className={styles.full} src={mediaUrl} controls playsInline autoPlay />
      ) : (
        mediaUrl && <img className={styles.full} src={mediaUrl} alt="Selected memory" />
      )}

      {item.note && (
        <button className={styles.quote} onClick={onOpenNote}>
          <span>{item.note}</span>
          <small>
            {new Date(item.noteAt ?? Date.now()).toLocaleString('en-IN', {
              dateStyle: 'medium',
              timeStyle: 'short',
            })}
          </small>
        </button>
      )}

      {error && <p className={styles.error}>{error}</p>}

      {editingNote ? (
        <>
          <textarea
            autoFocus
            rows={4}
            maxLength={400}
            value={noteDraft}
            placeholder="What happened here?"
            onChange={event => setNoteDraft(event.target.value)}
          />
          <div className={styles.row}>
            <button
              onClick={() => {
                const text = noteDraft.trim();
                void onSave({ ...item, note: text, noteAt: Date.now() });
                setEditingNote(false);
                if (!text) onClose();
              }}
            >
              Save note
            </button>
          </div>
        </>
      ) : (
        <div className={styles.row}>
          {isSticker ? (
            <>
              <label className={styles.fileBtn}>
                {item.pairMediaId ? 'Swap media' : 'Attach media'}
                <input
                  hidden
                  type="file"
                  accept="image/*,video/*,audio/*"
                  onChange={event => {
                    void attachPair(event.target.files?.[0]);
                    event.currentTarget.value = '';
                  }}
                />
              </label>
              {item.pairMediaId && (
                <DangerButton resetKey={`${item.id}-pair`} action={() => void removePair()}>
                  Remove media
                </DangerButton>
              )}
            </>
          ) : (
            <label className={styles.fileBtn}>
              Replace
              <input
                hidden
                type="file"
                accept={item.mediaType?.startsWith('video/') ? 'video/*' : 'image/*'}
                onChange={event => {
                  void replaceMedia(event.target.files?.[0]);
                  event.currentTarget.value = '';
                }}
              />
            </label>
          )}
          {!item.note && (
            <button
              onClick={() => {
                setNoteDraft('');
                setEditingNote(true);
              }}
            >
              Add a note
            </button>
          )}
          <DangerButton resetKey={item.id} action={onDelete}>
            Delete
          </DangerButton>
        </div>
      )}
    </div>
  );
}

