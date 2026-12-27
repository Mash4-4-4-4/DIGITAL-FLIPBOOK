import { create } from 'zustand';
import type { Book, Item } from '@scrapbook/shared';
import { THEMES } from '../../app/theme';
import { loadLibrary } from '../../storage/library';
import { deleteItem as deleteStoredItem, db } from '../../storage/db';

interface BookState {
  book: Book;
  items: Item[];
  blobs: Record<string, Blob>;
  flipped: number;
  side: 0 | 1;
  single: boolean;
  pickPage: number;
  overlay: 'none' | 'media' | 'note' | 'cover' | 'share' | 'auth';
  noteOrigin?: DOMRect;
  tray: boolean;
  status: string;
  selectedId?: string;
  hydrated: boolean;
  hydrate: () => Promise<void>;
  add: (item: Item, blob?: Blob) => void;
  update: (item: Item) => void;
  remove: (id: string) => void;
  setBook: (patch: Partial<Book>) => void;
  replaceBookId: (newId: string, ownerId?: string) => Promise<void>;
  setBlob: (id: string, blob?: Blob) => void;
  setFlip: (flipped: number, side: 0 | 1) => void;
  setPickPage: (page: number) => void;
  setOverlay: (overlay: BookState['overlay'], selectedId?: string, noteOrigin?: DOMRect) => void;
}

const initialBook: Book = {
  id: 'local-book',
  title: 'Your Photobook',
  tagline: 'Tap to open',
  themeIndex: 0,
  updatedAt: Date.now(),
};

/** Global suppression flag shared between pointer gestures and click handlers (50 ms window). */
let recentlySwiped = false;
let swipeTimer: number | undefined;

export function markGestureEnded() {
  recentlySwiped = true;
  window.clearTimeout(swipeTimer);
  swipeTimer = window.setTimeout(() => {
    recentlySwiped = false;
  }, 50);
}

export function wasRecentlySwiped(): boolean {
  return recentlySwiped;
}

export const useBookState = create<BookState>((set, get) => ({
  book: initialBook,
  items: [],
  blobs: {},
  flipped: 0,
  side: 1,
  single: window.innerWidth < 720,
  pickPage: 1,
  overlay: 'none',
  noteOrigin: undefined,
  tray: false,
  status: 'Saved on this device',
  hydrated: false,
  hydrate: async () => {
    const library = await loadLibrary();
    set({
      book: library.book ?? initialBook,
      items: library.items,
      blobs: library.blobs,
      single: window.innerWidth < 720,
      hydrated: true,
    });
  },
  add: (item, blob) =>
    set(s => {
      const key = item.mediaId ?? item.pairMediaId ?? item.id;
      return {
        items: [...s.items, item],
        blobs: blob ? { ...s.blobs, [key]: blob } : s.blobs,
      };
    }),
  update: item => set(s => ({ items: s.items.map(value => (value.id === item.id ? item : value)) })),
  remove: id => {
    const existing = get().items.find(value => value.id === id);
    set(s => ({ items: s.items.filter(value => value.id !== id) }));
    void deleteStoredItem(id);
    if (existing?.mediaId) void db().then(d => d.delete('media', existing.mediaId!));
    if (existing?.pairMediaId) void db().then(d => d.delete('media', existing.pairMediaId!));
  },
  setBook: patch => set(s => ({ book: { ...s.book, ...patch, updatedAt: Date.now() } })),
  replaceBookId: async (newId, ownerId) => {
    const state = get();
    const oldId = state.book.id;
    const nextBook: Book = {
      ...state.book,
      id: newId,
      ...(ownerId ? { ownerId } : {}),
      updatedAt: Date.now(),
    };
    const nextItems = state.items.map(item =>
      item.bookId === oldId ? { ...item, bookId: newId } : item,
    );
    set({ book: nextBook, items: nextItems });
    const database = await db();
    await database.put('books', nextBook);
    if (oldId !== newId) await database.delete('books', oldId);
    for (const item of nextItems) {
      if (item.bookId === newId) await database.put('items', item);
    }
  },
  setBlob: (id, blob) =>
    set(s => {
      const next = { ...s.blobs };
      if (blob) next[id] = blob;
      else delete next[id];
      return { blobs: next };
    }),
  setFlip: (flipped, side) => set({ flipped, side }),
  setPickPage: pickPage => set({ pickPage }),
  setOverlay: (overlay, selectedId, noteOrigin) => set({ overlay, selectedId, noteOrigin }),
}));

export const getTheme = () => THEMES[useBookState.getState().book.themeIndex] ?? THEMES[0];
