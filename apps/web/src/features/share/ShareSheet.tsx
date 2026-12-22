import { useState } from 'react';
import { useBookState } from '../book/useBookState';
import { db } from '../../storage/db';
import styles from './ShareSheet.module.css';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:3001';

/**
 * Creates a book, page, or memory share link through the API (uploading only the needed compressed media),
 * copies the returned URL, and supports revoking the created link.
 */
export function ShareSheet() {
  const { book, items, flipped } = useBookState();
  const [message, setMessage] = useState('Choose what to share.');
  const [itemId, setItemId] = useState(items[0]?.id ?? '');
  const [created, setCreated] = useState<{ token: string; url: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const create = async (scope: 'book' | 'page' | 'memory') => {
    setBusy(true);
    setMessage('Preparing share link…');
    try {
      const page = Math.max(1, flipped * 2 - 1);
      const selected =
        scope === 'book'
          ? items
          : scope === 'page'
            ? items.filter(item => item.page === page)
            : items.filter(item => item.id === itemId);
      const remapped = selected.map(item => ({ ...item }));

      for (const item of remapped) {
        for (const field of ['mediaId', 'pairMediaId'] as const) {
          const id = item[field];
          if (!id) continue;
          const entry = await (await db()).get('media', id);
          if (!entry) continue;
          const form = new FormData();
          form.append('file', entry.blob, `${id}.${entry.blob.type.split('/')[1] || 'webp'}`);
          const uploaded = await fetch(`${API}/books/${book.id}/media`, {
            method: 'POST',
            credentials: 'include',
            body: form,
          });
          if (!uploaded.ok) {
            throw new Error(
              uploaded.status === 413
                ? 'Shared media storage is full (40 MB limit).'
                : uploaded.status === 401
                  ? 'Sign in is required to create a share link.'
                  : 'The server is waking up. Try again shortly.',
            );
          }
          const result = (await uploaded.json()) as { id: string };
          item[field] = result.id;
        }
      }

      const mergedItems =
        scope === 'book'
          ? remapped
          : items.map(item => remapped.find(value => value.id === item.id) ?? item);

      const saved = await fetch(`${API}/books/${book.id}`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ book, items: mergedItems }),
      });
      if (!saved.ok) {
        throw new Error(
          saved.status === 401
            ? 'Sign in is required to create a share link.'
            : 'The book has not synced yet. Try again shortly.',
        );
      }

      const response = await fetch(`${API}/share`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scope,
          bookId: book.id,
          page,
          itemId: scope === 'memory' ? itemId : undefined,
        }),
      });
      if (!response.ok) throw new Error('Sign in is required to create a share link.');
      const data = (await response.json()) as { token: string; url: string };
      setCreated(data);
      try {
        await navigator.clipboard.writeText(data.url);
        setMessage('Link copied to clipboard.');
      } catch {
        setMessage('Share link created below.');
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The server is waking up. Try again shortly.');
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    if (!created) return;
    try {
      await fetch(`${API}/share/${created.token}`, { method: 'DELETE', credentials: 'include' });
      setCreated(null);
      setMessage('Share link revoked.');
    } catch {
      setMessage('Could not revoke right now.');
    }
  };

  return (
    <div className={styles.panel}>
      <h2>Share a memory</h2>
      <p>{message}</p>
      {items.length > 0 && (
        <label>
          Memory
          <select value={itemId} onChange={event => setItemId(event.target.value)}>
            {items.map(item => (
              <option key={item.id} value={item.id}>
                {item.label || item.stickerId || `Page ${item.page}`}
              </option>
            ))}
          </select>
        </label>
      )}
      <div>
        {(['book', 'page', 'memory'] as const).map((scope, index) => (
          <button key={scope} disabled={busy} onClick={() => void create(scope)}>
            {['Entire book', 'This page', 'One memory'][index]}
          </button>
        ))}
      </div>
      {created && (
        <div>
          <input type="text" readOnly value={created.url} aria-label="Share URL" />
          <button onClick={() => void revoke()}>Revoke link</button>
        </div>
      )}
    </div>
  );
}
