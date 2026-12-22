import type { Book, Item } from '@scrapbook/shared';
import { db, saveBook, saveItem, storeMedia } from './db';

export async function loadLibrary() {
  const database = await db();
  const [books, items, media] = await Promise.all([database.getAll('books'), database.getAll('items'), database.getAll('media')]);
  return { book: books[0], items, blobs: Object.fromEntries(media.map(entry => [entry.id, entry.blob])) };
}
export async function persistBook(book: Book) { await saveBook(book); }
export async function persistItem(item: Item, blob?: Blob) { await saveItem(item); if (blob) await storeMedia(item.mediaId ?? item.pairMediaId ?? item.id, blob); }
