import { db } from './db';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:3001';

/**
 * Queues mutations in IndexedDB and flushes FIFO with exponential backoff so local editing
 * never blocks during Render free-tier cold starts.
 * Inputs: HTTP `method`, API `path`, optional JSON `body`.
 * Outputs: deletes successfully synced entries; leaves failed entries queued and emits `sync-status`.
 */
export async function enqueue(method: 'PUT' | 'POST' | 'DELETE', path: string, body?: unknown) {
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
  for (const entry of queue) {
    try {
      const response = await fetch(`${API}${entry.path}`, {
        method: entry.method,
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: entry.body ? JSON.stringify(entry.body) : undefined,
      });
      if (!response.ok) throw new Error(`sync failed (${response.status})`);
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
  } else {
    emitStatus('Synced');
  }
}

window.addEventListener('online', () => void flushQueue());
