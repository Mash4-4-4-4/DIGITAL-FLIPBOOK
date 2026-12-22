import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../apps/web/src/storage/db';
import { enqueue, flushQueue } from '../apps/web/src/storage/syncQueue';

describe('offline sync queue', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    const database = await db();
    await database.clear('queue');
  });

  it('removes successful mutations from the queue', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
    await enqueue('PUT', '/books/local', { title: 'Test' });
    await flushQueue();
    expect(await (await db()).count('queue')).toBe(0);
  });

  it('keeps failed requests queued and reports waking status instead of synced', async () => {
    const statuses: string[] = [];
    const listener = (event: Event) => statuses.push((event as CustomEvent<string>).detail);
    window.addEventListener('sync-status', listener);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    await enqueue('PUT', '/books/local', { title: 'Offline' });
    await flushQueue();
    window.removeEventListener('sync-status', listener);
    expect(await (await db()).count('queue')).toBe(1);
    expect(statuses).toContain('Waking the server…');
    expect(statuses).not.toContain('Synced');
  });
});
