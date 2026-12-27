import { openDB } from 'idb';
import type { DBSchema, IDBPDatabase } from 'idb';
import type { Book, Item } from '@scrapbook/shared';

interface ScrapbookDb extends DBSchema {
  books: { key: string; value: Book };
  items: { key: string; value: Item; indexes: { 'by-book': string } };
  media: { key: string; value: { id: string; blob: Blob } };
  queue: { key: number; value: { id?: number; method: 'PUT' | 'POST' | 'PATCH' | 'DELETE'; path: string; body?: unknown; createdAt: number } };
}
let database: Promise<IDBPDatabase<ScrapbookDb>> | undefined;
export const db = () => database ??= openDB<ScrapbookDb>('scrapbook-local', 1, {
  upgrade(d) { d.createObjectStore('books', { keyPath: 'id' }); const items = d.createObjectStore('items', { keyPath: 'id' }); items.createIndex('by-book', 'bookId'); d.createObjectStore('media', { keyPath: 'id' }); d.createObjectStore('queue', { keyPath: 'id', autoIncrement: true }); },
});
export async function saveBook(book: Book) { (await db()).put('books', book); }
export async function saveItem(item: Item) { (await db()).put('items', item); }
export async function deleteItem(id: string) { (await db()).delete('items', id); }
export async function storeMedia(id: string, blob: Blob) { (await db()).put('media', { id, blob }); }
