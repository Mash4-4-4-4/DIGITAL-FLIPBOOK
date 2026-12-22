import { useEffect, useRef, useState } from 'react';
import type { Item } from '@scrapbook/shared';
import { NOTE_LIFT_DURATION, NOTE_LIFT_EASING } from '../book/motion';
import styles from './NoteLifted.module.css';

/**
 * Displays a lifted yellow note card animated from the originating sticky/tag rectangle
 * (translate + scale over 420 ms `cubic-bezier(.3,1.3,.4,1)`), with Edit, Hide/Show, and two-tap Delete.
 */
export function NoteLifted({
  item,
  origin,
  onSave,
  onToggleHidden,
  onDelete,
  onClose,
}: {
  item: Item;
  origin?: DOMRect;
  onSave: (note: string) => void;
  onToggleHidden: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.note ?? '');
  const [sureDelete, setSureDelete] = useState(false);

  useEffect(() => {
    setDraft(item.note ?? '');
    setSureDelete(false);
  }, [item.id, item.note]);

  useEffect(() => {
    const card = cardRef.current;
    if (!card || !origin || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const target = card.getBoundingClientRect();
    const dx = origin.left + origin.width / 2 - (target.left + target.width / 2);
    const dy = origin.top + origin.height / 2 - (target.top + target.height / 2);
    const scale = Math.max(0.2, origin.width / Math.max(1, target.width));
    card.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) scale(${scale})`, opacity: 0.4 },
        { transform: 'none', opacity: 1 },
      ],
      { duration: NOTE_LIFT_DURATION, easing: NOTE_LIFT_EASING },
    );
  }, [origin]);

  return (
    <div
      className={styles.backdrop}
      onPointerDown={event => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div ref={cardRef} className={styles.card}>
        {editing ? (
          <>
            <textarea
              autoFocus
              rows={4}
              maxLength={400}
              value={draft}
              placeholder="What happened here?"
              onChange={event => setDraft(event.target.value)}
            />
            <div className={styles.row}>
              <button
                onClick={() => {
                  onSave(draft.trim());
                  setEditing(false);
                }}
              >
                Save note
              </button>
            </div>
          </>
        ) : (
          <>
            <div className={styles.text}>{item.note}</div>
            <small className={styles.stamp}>
              {new Date(item.noteAt ?? Date.now()).toLocaleString('en-IN', {
                dateStyle: 'medium',
                timeStyle: 'short',
              })}
            </small>
            <div className={styles.row}>
              <button onClick={() => setEditing(true)}>Edit text</button>
              <button onClick={onToggleHidden}>
                {item.noteHidden ? 'Show on page' : 'Hide into little note'}
              </button>
              <button
                className={styles.danger}
                onClick={() => (sureDelete ? onDelete() : setSureDelete(true))}
              >
                {sureDelete ? 'Tap again to delete' : 'Delete note'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

