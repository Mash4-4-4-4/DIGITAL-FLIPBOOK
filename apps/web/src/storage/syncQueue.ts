import { db } from './db';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:3001';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Returns true when `id` is a valid Postgres UUID (rejects placeholders like `'local-book'`). */
export function isValidUuid(id?: string | null): id is string {
  return typeof id === 'string' && UUID_RE.test(id);
}

/** Extracts the book ID segment from `/books/<id>` or `/books/<id>/...` paths, if present. */
export function extractBookIdFromPath(path: string): string | null {
  const match = path.match(/^\/books\/([^/?#]+)/);
  return match ? match[1] : null;
}

function hasInvalidBookId(path: string): boolean {
  const bookId = extractBookIdFromPath(path);
  return bookId !== null && (bookId === 'local-book' || !isValidUuid(bookId));
}

/**
 * Rewrites queued mutations referencing `oldBookId` (e.g. `'local-book'`) to a server-issued UUID.
 * Legacy `PUT /books/<old>` entries are upgraded to `PATCH /books/<new>`.
 */
export async function remapQueuedBookId(oldBookId: string, newBookId: string): Promise<void> {
  if (!isValidUuid(newBookId)) return;
  const database = await db();
  const entries = await database.getAll('queue');
  for (const entry of entries) {
    const bookId = extractBookIdFromPath(entry.path);
    if (bookId !== oldBookId || entry.id === undefined) continue;
    const nextPath = entry.path.replace(`/books/${oldBookId}`, `/books/${newBookId}`);
    const nextMethod = entry.method === 'PUT' && nextPath === `/books/${newBookId}` ? 'PATCH' : entry.method;
    await database.put('queue', { ...entry, method: nextMethod, path: nextPath });
  }
}

/**
 * Queues mutations in IndexedDB and flushes FIFO with exponential backoff so local editing
 * never blocks during cold starts.
 * Skips/quarantines any mutation whose book ID is `'local-book'` or not a valid UUID.
 */
export async function enqueue(
  method: 'PUT' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
) {
  if (hasInvalidBookId(path)) {
    console.warn(`[sync] skipped mutation with non-UUID bookId: ${method} ${path}`);
    return;
  }
  const database = await db();
  await database.add('queue', { method, path, body, createdAt: Date.now() });
  void flushQueue();
}

let flushing: Promise<void> | undefined;
let retryTimer: number | undefined;

export function flushQueue() {
  return (flushing ??= flush().finally(() => {
    flushing = undefined;
  }));
}

function emitStatus(detail: string) {
  window.dispatchEvent(new CustomEvent('sync-status', { detail }));
}

async function flush() {
  const database = await db();
  const queue = await database.getAll('queue');
  if (!queue.length) return;

  let wait = 400;
  let hadFailure = false;
  let droppedInvalid = false;

  for (const entry of queue) {
    // Quarantine stale legacy entries (e.g. `PUT /books/local-book`) already saved in IndexedDB.
    if (hasInvalidBookId(entry.path) || (entry.method === 'PUT' && /^\/books\/[^/]+$/.test(entry.path))) {
      console.warn(`[sync] quarantined stale queue entry: ${entry.method} ${entry.path}`);
      if (entry.id !== undefined) await database.delete('queue', entry.id);
      droppedInvalid = true;
      continue;
    }

    try {
      const response = await fetch(`${API}${entry.path}`, {
        method: entry.method,
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: entry.body ? JSON.stringify(entry.body) : undefined,
      });

      if (!response.ok) {
        // Non-retryable 4xx client errors (400/404/422/409) must not retry-loop forever as "waking server".
        if (response.status >= 400 && response.status < 500 && response.status !== 401 && response.status !== 429) {
          console.warn(`[sync] dropped non-retryable mutation (${response.status}): ${entry.method} ${entry.path}`);
          if (entry.id !== undefined) await database.delete('queue', entry.id);
          droppedInvalid = true;
          continue;
        }
        if (response.status === 401) {
          emitStatus('Saved on this device');
          return;
        }
        throw new Error(`sync failed (${response.status})`);
      }

      if (entry.id !== undefined) await database.delete('queue', entry.id);
      wait = 400;
    } catch {
      hadFailure = true;
      emitStatus('Waking the server…');
      await new Promise(resolve => setTimeout(resolve, wait));
      wait = Math.min(wait * 2, 15000);
      break;
    }
  }

  if (hadFailure) {
    window.clearTimeout(retryTimer);
    retryTimer = window.setTimeout(() => void flushQueue(), wait);
  } else if (droppedInvalid) {
    emitStatus('Saved on this device');
  } else {
    emitStatus('Synced');
  }
}

window.addEventListener('online', () => void flushQueue());
