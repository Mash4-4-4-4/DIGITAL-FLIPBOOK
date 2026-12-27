import { describe, expect, it, vi } from 'vitest';
import {
  batchUpsertItemsBodySchema,
  createBookBodySchema,
  createItemBodySchema,
  createShareBodySchema,
  loginBodySchema,
  registerBodySchema,
  updateItemBodySchema,
} from '../apps/api/src/validation/schemas';
import { mapBook, mapItem } from '../apps/api/src/lib/mappers';
import { mapDatabaseError } from '../apps/api/src/lib/errors';

const BOOK_ID = '11111111-1111-4111-8111-111111111111';
const PAGE_ID = '22222222-2222-4222-8222-222222222222';
const ITEM_ID = '33333333-3333-4333-8333-333333333333';

describe('API validation schemas', () => {
  it('validates register and login payloads', () => {
    expect(registerBodySchema.safeParse({ email: 'a@example.com', password: 'password123', displayName: 'Ada' }).success).toBe(true);
    expect(registerBodySchema.safeParse({ email: 'bad', password: 'short' }).success).toBe(false);
    expect(loginBodySchema.safeParse({ email: 'a@example.com', password: 'pw' }).success).toBe(true);
  });

  it('validates books and cover styling config', () => {
    expect(createBookBodySchema.safeParse({ title: 'Summer', themeIndex: 1, coverConfig: { tagline: 'Hello', coverColor: '#ff00aa' } }).success).toBe(true);
    expect(createBookBodySchema.safeParse({ title: '', themeIndex: -1 }).success).toBe(false);
    expect(createBookBodySchema.safeParse({ coverConfig: { coverColor: 'not-a-color' } }).success).toBe(false);
  });

  it('enforces item geometry bounds and optimistic version on PATCH', () => {
    expect(createItemBodySchema.safeParse({ kind: 'sticker', stickerId: 'cd-01', x: 50, y: 50, w: 32, angle: 0, zOrder: 1 }).success).toBe(true);
    expect(createItemBodySchema.safeParse({ kind: 'sticker', x: 101, y: 50, w: 32 }).success).toBe(false);
    expect(createItemBodySchema.safeParse({ kind: 'invalid', x: 50, y: 50, w: 32 }).success).toBe(false);
    expect(createItemBodySchema.safeParse({ kind: 'image', x: 50, y: 50, w: 0 }).success).toBe(false);
    expect(batchUpsertItemsBodySchema.safeParse({ items: [{ kind: 'note', x: 20, y: 30, w: 40, note: 'Hi' }] }).success).toBe(true);
    expect(updateItemBodySchema.safeParse({ version: 1, x: 42 }).success).toBe(true);
    expect(updateItemBodySchema.safeParse({ x: 42 }).success).toBe(false);
    expect(updateItemBodySchema.safeParse({ version: 1 }).success).toBe(false);
  });

  it('enforces share link scope/pageId consistency and future expiresAt', () => {
    expect(createShareBodySchema.safeParse({ bookId: BOOK_ID, scope: 'book' }).success).toBe(true);
    expect(createShareBodySchema.safeParse({ bookId: BOOK_ID, scope: 'book', pageId: PAGE_ID }).success).toBe(false);
    expect(createShareBodySchema.safeParse({ bookId: BOOK_ID, scope: 'page' }).success).toBe(false);
    expect(createShareBodySchema.safeParse({ bookId: BOOK_ID, scope: 'page', pageId: PAGE_ID }).success).toBe(true);
    expect(createShareBodySchema.safeParse({ bookId: BOOK_ID, scope: 'book', expiresAt: '2020-01-01T00:00:00Z' }).success).toBe(false);
  });
});

describe('API row mappers', () => {
  it('maps book and item rows while preserving frontend contract fields', () => {
    const book = mapBook({
      id: BOOK_ID,
      owner_id: ITEM_ID,
      title: 'Trip',
      theme_index: 2,
      cover_config: { tagline: 'Open me', coverColor: '#123456' },
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-02T00:00:00Z',
    });
    expect(book.tagline).toBe('Open me');
    expect(book.coverColor).toBe('#123456');
    expect(book.themeIndex).toBe(2);

    const mediaId = '44444444-4444-4444-8444-444444444444';
    const mimeMap = new Map([[mediaId, 'video/mp4']]);
    const item = mapItem(
      {
        id: ITEM_ID,
        book_id: BOOK_ID,
        page_id: PAGE_ID,
        kind: 'video',
        sticker_id: null,
        media_id: mediaId,
        pair_media_id: null,
        pair_type: null,
        x: '36',
        y: '42',
        w: '56',
        angle: '-3',
        z_order: '100',
        label: null,
        note: 'Memories',
        note_hidden: false,
        version: 3,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-02T00:00:00Z',
        pages: { page_number: 4 },
      },
      undefined,
      mimeMap,
    );
    expect(item.page).toBe(4);
    expect(item.order).toBe(100);
    expect(item.mediaType).toBe('video/mp4');
    expect(item.version).toBe(3);
  });

  it('logs structured details and maps Postgres 42501 to 403 permission_denied', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const err = mapDatabaseError(
      {
        code: '42501',
        message: 'permission denied for table profiles',
        hint: 'GRANT SELECT ON public.profiles TO authenticated;',
      },
      'Could not load user profile.',
    );
    expect(err.status).toBe(403);
    expect(err.code).toBe('permission_denied');
    expect(spy).toHaveBeenCalledWith(
      '[api] database error:',
      expect.objectContaining({ code: '42501', hint: 'GRANT SELECT ON public.profiles TO authenticated;' }),
    );
    spy.mockRestore();
  });
});
