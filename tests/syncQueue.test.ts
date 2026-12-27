import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../apps/web/src/storage/db';
import { enqueue, flushQueue, isValidUuid, remapQueuedBookId } from '../apps/web/src/storage/syncQueue';

const VALID_BOOK_ID = '11111111-1111-4111-8111-111111111111';

describe('offline sync queue', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    const database = await db();
    await database.clear('queue');
  });

  it('validates server UUID book IDs and rejects local placeholders', () => {
    expect(isValidUuid(VALID_BOOK_ID)).toBe(true);
    expect(isValidUuid('local-book')).toBe(false);
    expect(isValidUuid('')).toBe(false);
  });

  it('removes successful mutations from the queue', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200 }));
    await enqueue('PATCH', `/books/${VALID_BOOK_ID}`, { title: 'Test' });
    await flushQueue();
    expect(await (await db()).count('queue')).toBe(0);
  });

  it('skips enqueueing PUT /books/local-book without calling fetch', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await enqueue('PUT', '/books/local-book', { title: 'Local' });
    await flushQueue();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await (await db()).count('queue')).toBe(0);
    warnSpy.mockRestore();
  });

  it('quarantines pre-existing stale PUT /books/local-book entries on flush', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const database = await db();
    await database.add('queue', {
      method: 'PUT',
      path: '/books/local-book',
      body: { title: 'Legacy' },
      createdAt: Date.now(),
    });
    await flushQueue();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await database.count('queue')).toBe(0);
    warnSpy.mockRestore();
  });

  it('remaps queued mutations from local-book to a server UUID and upgrades PUT to PATCH', async () => {
    const database = await db();
    await database.add('queue', {
      method: 'PUT',
      path: '/books/local-book',
      body: { title: 'Promoted' },
      createdAt: Date.now(),
    });
    await remapQueuedBookId('local-book', VALID_BOOK_ID);
    const entries = await database.getAll('queue');
    expect(entries).toHaveLength(1);
    expect(entries[0].method).toBe('PATCH');
    expect(entries[0].path).toBe(`/books/${VALID_BOOK_ID}`);
  });

  it('keeps failed requests queued and reports waking status instead of synced', async () => {
    const statuses: string[] = [];
    const listener = (event: Event) => statuses.push((event as CustomEvent<string>).detail);
    window.addEventListener('sync-status', listener);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    await enqueue('PATCH', `/books/${VALID_BOOK_ID}`, { title: 'Offline' });
    await flushQueue();
    window.removeEventListener('sync-status', listener);
    expect(await (await db()).count('queue')).toBe(1);
    expect(statuses).toContain('Waking the server…');
    expect(statuses).not.toContain('Synced');
  });
});
