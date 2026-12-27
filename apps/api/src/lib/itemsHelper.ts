import type { SupabaseClient } from '@supabase/supabase-js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { AppError, mapDatabaseError } from './errors.js';
import type { ItemRow, PageRow } from './mappers.js';

export const ITEM_COLUMNS =
  'id, book_id, page_id, kind, sticker_id, media_id, pair_media_id, pair_type, x, y, w, angle, z_order, label, note, note_hidden, version, created_at, updated_at';

export const ITEM_WITH_PAGE_COLUMNS = ITEM_COLUMNS;

interface PageNumberRow {
  id: string;
  page_number: number;
}

interface MediaMimeRow {
  id: string;
  mime_type: string;
}

export async function ensureOwnedBook(authReq: AuthenticatedRequest, bookId: string) {
  const { data, error } = await authReq.supabase
    .from('books')
    .select('id')
    .eq('id', bookId)
    .eq('owner_id', authReq.user.id)
    .maybeSingle();

  if (error) {
    console.error('[itemsHelper.ensureOwnedBook]', error);
    throw mapDatabaseError(error, 'Could not verify book ownership.');
  }
  if (!data) {
    throw new AppError(404, 'not_found', 'Book not found.');
  }
}

export async function ensurePageByNumber(
  authReq: AuthenticatedRequest,
  bookId: string,
  pageNumber: number,
) {
  await ensureOwnedBook(authReq, bookId);

  const { data, error } = await authReq.supabase
    .from('pages')
    .upsert(
      { book_id: bookId, page_number: pageNumber },
      { onConflict: 'book_id,page_number' },
    )
    .select('id, book_id, page_number, background_style, created_at, updated_at')
    .single();

  if (error) {
    console.error('[itemsHelper.ensurePageByNumber]', error);
    throw mapDatabaseError(error, 'Could not resolve target page.');
  }

  return data as PageRow;
}

export async function loadPageNumberMap(client: SupabaseClient, bookId: string) {
  const result = new Map<string, number>();

  const { data, error } = await client
    .from('pages')
    .select('id, page_number')
    .eq('book_id', bookId);

  if (error) {
    console.error('[itemsHelper.loadPageNumberMap]', error);
    return result;
  }

  const rows: unknown = data;
  if (!Array.isArray(rows)) {
    return result;
  }

  for (const entry of rows) {
    if (entry && typeof entry === 'object') {
      const row = entry as Partial<PageNumberRow>;
      if (typeof row.id === 'string' && typeof row.page_number === 'number') {
        result.set(row.id, row.page_number);
      }
    }
  }

  return result;
}

export async function loadMediaMimeMap(client: SupabaseClient, items: ItemRow[]) {
  const ids = Array.from(
    new Set(
      items
        .map((item) => item.media_id)
        .filter((id): id is string => typeof id === 'string' && id.length > 0),
    ),
  );

  const result = new Map<string, string>();
  if (ids.length === 0) {
    return result;
  }

  const { data, error } = await client
    .from('media_assets')
    .select('id, mime_type')
    .in('id', ids);

  if (error) {
    console.error('[itemsHelper.loadMediaMimeMap]', error);
    return result;
  }

  const rows: unknown = data;
  if (!Array.isArray(rows)) {
    return result;
  }

  for (const entry of rows) {
    if (entry && typeof entry === 'object') {
      const row = entry as Partial<MediaMimeRow>;
      if (typeof row.id === 'string' && typeof row.mime_type === 'string') {
        result.set(row.id, row.mime_type);
      }
    }
  }

  return result;
}
