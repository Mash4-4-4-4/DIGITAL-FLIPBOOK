import { useEffect, useRef, useState } from 'react';
import type { Item } from '@scrapbook/shared';
import { THEMES, PAPER, INK } from './theme';
import { Book } from '../features/book/Book';
import { useBookState } from '../features/book/useBookState';
import { StickerTray } from '../features/stickers/StickerTray';
import { loadStickerPacks } from '../features/stickers/registry';
import { ShareSheet } from '../features/share/ShareSheet';
import { ReadOnlyViewer } from '../features/share/ReadOnlyViewer';
import { AuthSheet } from '../features/auth/AuthSheet';
import { CoverSheet } from '../features/cover/CoverSheet';
import { ItemSheet } from '../features/items/ItemSheet';
import { NoteLifted } from '../features/notes/NoteLifted';
import { Sheet } from '../ui/Sheet';
import { compressMedia } from '../storage/compression';
import { storeMedia } from '../storage/db';
import { persistBook, persistItem } from '../storage/library';
import { enqueue, flushQueue, isValidUuid, remapQueuedBookId } from '../storage/syncQueue';
import { placement } from '../lib/geometry';
import { useObjectUrl } from '../lib/useObjectUrl';
import styles from './App.module.css';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:3001';

export function App() {
  const { book, items, overlay, selectedId, noteOrigin, hydrated, setOverlay, setBook, replaceBookId, add, update, remove, hydrate } =
    useBookState();
  const [pending, setPending] = useState<{ blob: Blob; type: string }>();
  const [addingNote, setAddingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [syncStatus, setSyncStatus] = useState('Saved on this device');
  const [signedIn, setSignedIn] = useState(false);
  const [userId, setUserId] = useState<string | undefined>();
  const creatingBookRef = useRef(false);
  const lastSyncedBookMetaRef = useRef('');

  const selected = items.find(item => item.id === selectedId);
  const theme = THEMES[book.themeIndex] ?? THEMES[0];
  const preview = useObjectUrl(pending?.blob);
  const shareToken = window.location.pathname.match(/^\/share\/([^/]+)/)?.[1];

  useEffect(() => {
    void hydrate();
    void loadStickerPacks();
    void flushQueue();
    const onStatus = (event: Event) => setSyncStatus((event as CustomEvent<string>).detail);
    const onFile = (event: Event) => void pick((event as CustomEvent<File>).detail);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPending(undefined);
        setAddingNote(false);
      }
    };
    const syncSession = () =>
      void fetch(`${API}/me`, { credentials: 'include' })
        .then(async response => {
          if (!response.ok) return;
          const user = (await response.json()) as { id: string };
          setSignedIn(true);
          setUserId(user.id);
          setBook({ ownerId: user.id });
        })
        .catch(() => setSyncStatus('Saved on this device'));

    window.addEventListener('sync-status', onStatus);
    window.addEventListener('picked-file', onFile);
    window.addEventListener('signed-in', syncSession);
    window.addEventListener('keydown', onKey);
    syncSession();
    return () => {
      window.removeEventListener('sync-status', onStatus);
      window.removeEventListener('picked-file', onFile);
      window.removeEventListener('signed-in', syncSession);
      window.removeEventListener('keydown', onKey);
    };
  }, [hydrate, setBook]);

  useEffect(() => {
    void persistBook(book);
  }, [book]);

  useEffect(() => {
    if (!hydrated || !signedIn) return;

    // Promote a local-only placeholder book (e.g. 'local-book') once via POST /books.
    if (!isValidUuid(book.id)) {
      if (creatingBookRef.current) return;
      creatingBookRef.current = true;
      const oldId = book.id;
      const payload = {
        title: book.title || 'Your Photobook',
        themeIndex: book.themeIndex,
        coverConfig: {
          tagline: book.tagline,
          ...(book.coverColor ? { coverColor: book.coverColor } : {}),
        },
      };
      void fetch(`${API}/books`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
        .then(async response => {
          if (!response.ok) {
            setSyncStatus('Saved on this device');
            return;
          }
          const created = (await response.json()) as { id: string };
          if (!isValidUuid(created.id)) return;
          await remapQueuedBookId(oldId, created.id);
          await replaceBookId(created.id, userId);
          lastSyncedBookMetaRef.current = JSON.stringify(payload);
          setSyncStatus('Synced');
          void flushQueue();
        })
        .catch(() => {
          setSyncStatus('Saved on this device');
        });
      return;
    }

    const patchPayload = {
      title: book.title || 'Your Photobook',
      themeIndex: book.themeIndex,
      coverConfig: {
        tagline: book.tagline,
        ...(book.coverColor ? { coverColor: book.coverColor } : {}),
      },
    };
    const serialized = JSON.stringify(patchPayload);
    if (lastSyncedBookMetaRef.current === serialized) return;
    lastSyncedBookMetaRef.current = serialized;
    void enqueue('PATCH', `/books/${book.id}`, patchPayload);
  }, [book.id, book.title, book.tagline, book.themeIndex, book.coverColor, hydrated, signedIn, userId, replaceBookId]);

  const pick = async (file?: File) => {
    if (!file) return;
    try {
      const blob = await compressMedia(file);
      setPending({ blob, type: blob.type || file.type });
      setAddingNote(false);
      setNoteDraft('');
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'Could not add this file.');
    }
  };

  const addPending = async (note?: string) => {
    if (!pending) return;
    const state = useBookState.getState();
    const page = state.pickPage || Math.max(1, state.flipped * 2 - 1);
    const spot = placement(state.items.filter(item => item.page === page).length);
    const mediaId = crypto.randomUUID();
    const cleanNote = note?.trim();
    const item: Item = {
      id: crypto.randomUUID(),
      bookId: state.book.id,
      page,
      kind: 'media',
      mediaId,
      mediaType: pending.type,
      x: spot.x,
      y: spot.y,
      w: spot.w,
      angle: spot.angle,
      order: Date.now(),
      ...(cleanNote ? { note: cleanNote, noteAt: Date.now() } : {}),
    };
    add(item, pending.blob);
    await persistItem(item, pending.blob);
    setPending(undefined);
    setAddingNote(false);
    setNoteDraft('');
    setOverlay('none');
  };

  const saveItem = async (next: Item, blob?: Blob, blobId?: string) => {
    update(next);
    await persistItem(next);
    if (blob && blobId) await storeMedia(blobId, blob);
  };

  const closeOverlay = () => {
    setOverlay('none');
    setPending(undefined);
    setAddingNote(false);
  };

  if (shareToken) return <ReadOnlyViewer token={shareToken} />;

  return (
    <main
      className={styles.app}
      style={
        {
          '--book-bg': theme.background,
          '--cover': book.coverColor || theme.cover,
          '--title': theme.title,
          '--accent': theme.accent,
          '--paper': PAPER,
          '--ink': INK,
        } as React.CSSProperties
      }
    >
      <Book />
      <StickerTray />
      <div className={styles.status} aria-live="polite">
        {syncStatus}
      </div>

      {pending && (
        <Sheet close={() => setPending(undefined)}>
          {pending.type.startsWith('video/') ? (
            <video src={preview} muted controls playsInline />
          ) : (
            <img src={preview} alt="Preview" />
          )}
          {addingNote ? (
            <>
              <textarea
                autoFocus
                rows={4}
                maxLength={400}
                value={noteDraft}
                placeholder="What happened here?"
                onChange={event => setNoteDraft(event.target.value)}
              />
              <button onClick={() => void addPending(noteDraft)}>Save note</button>
            </>
          ) : (
            <div className={styles.row}>
              <button onClick={() => setAddingNote(true)}>Add a note</button>
              <button onClick={() => void addPending()}>Add as-is</button>
            </div>
          )}
        </Sheet>
      )}

      {overlay === 'note' && selected && (
        <NoteLifted
          item={selected}
          origin={noteOrigin}
          onSave={text => void saveItem({ ...selected, note: text, noteAt: Date.now() })}
          onToggleHidden={() => {
            void saveItem({ ...selected, noteHidden: !selected.noteHidden });
            closeOverlay();
          }}
          onDelete={() => {
            void saveItem({ ...selected, note: '', noteHidden: false });
            closeOverlay();
          }}
          onClose={closeOverlay}
        />
      )}

      {overlay !== 'none' && overlay !== 'note' && (
        <Sheet close={closeOverlay}>
          {overlay === 'cover' && <CoverSheet />}
          {overlay === 'share' && <ShareSheet />}
          {overlay === 'auth' && <AuthSheet />}
          {overlay === 'media' && selected && (
            <ItemSheet
              item={selected}
              onSave={saveItem}
              onDelete={() => {
                remove(selected.id);
                closeOverlay();
              }}
              onOpenNote={() => setOverlay('note', selected.id)}
              onClose={closeOverlay}
            />
          )}
        </Sheet>
      )}
    </main>
  );
}
