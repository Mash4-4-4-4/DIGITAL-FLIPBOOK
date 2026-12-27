import { Router } from 'express';
import { AppError, asyncHandler, mapDatabaseError } from '../lib/errors.js';
import {
  ITEM_COLUMNS,
  ensureOwnedBook,
  ensurePageByNumber,
  loadMediaMimeMap,
  loadPageNumberMap,
} from '../lib/itemsHelper.js';
import { mapItem } from '../lib/mappers.js';
import type { ItemRow } from '../lib/mappers.js';
import { requireAuth } from '../middleware/auth.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  batchUpsertItemsBodySchema,
  bookIdParamsSchema,
  bookPageNumberParamsSchema,
  createItemBodySchema,
  itemIdParamsSchema,
  itemsQuerySchema,
  updateItemBodySchema,
} from '../validation/schemas.js';

export const itemsRouter = Router();

interface ItemInput {
  id?: string;
  kind: 'sticker' | 'image' | 'video' | 'audio' | 'note';
  stickerId?: string | null;
  mediaId?: string | null;
  pairMediaId?: string | null;
  pairType?: string | null;
  x: number;
  y: number;
  w: number;
  angle: number;
  zOrder: number;
  label?: string | null;
  note?: string | null;
  noteHidden: boolean;
}

function toDbInsert(bookId: string, pageId: string, input: ItemInput) {
  return {
    ...(input.id ? { id: input.id } : {}),
    book_id: bookId,
    page_id: pageId,
    kind: input.kind,
    sticker_id: input.stickerId ?? null,
    media_id: input.mediaId ?? null,
    pair_media_id: input.pairMediaId ?? null,
    pair_type: input.pairType ?? null,
    x: input.x,
    y: input.y,
    w: input.w,
    angle: input.angle,
    z_order: input.zOrder,
    label: input.label ?? null,
    note: input.note ?? null,
    note_hidden: input.noteHidden,
  };
}

/** GET /books/:bookId/items — list items for an owned book (optionally filtered by ?pageNumber=). */
itemsRouter.get(
  '/books/:bookId/items',
  requireAuth,
  validate({ params: bookIdParamsSchema, query: itemsQuerySchema }),
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const { bookId } = req.params as { bookId: string };
    await ensureOwnedBook(authReq, bookId);
    const { pageNumber } = req.query as { pageNumber?: number };

    let targetPageId: string | undefined;
    if (pageNumber !== undefined) {
      const { data: pageRow, error: pageError } = await authReq.supabase
        .from('pages')
        .select('id')
        .eq('book_id', bookId)
        .eq('page_number', pageNumber)
        .maybeSingle();
      if (pageError) {
        console.error('[items.get.page]', pageError);
        throw mapDatabaseError(pageError, 'Could not resolve page.');
      }
      if (!pageRow) return res.json({ items: [] });
      targetPageId = (pageRow as { id: string }).id;
    }

    let query = authReq.supabase
      .from('items')
      .select(ITEM_COLUMNS)
      .eq('book_id', bookId)
      .order('z_order', { ascending: true });

    if (targetPageId !== undefined) {
      query = query.eq('page_id', targetPageId);
    }

    const { data, error } = await query;
    if (error) {
      console.error('[items.get]', error);
      throw mapDatabaseError(error, 'Could not load items.');
    }
    const rows = (data ?? []) as ItemRow[];
    const [mimeMap, pageNumMap] = await Promise.all([
      loadMediaMimeMap(authReq.supabase, rows),
      loadPageNumberMap(authReq.supabase, bookId),
    ]);
    return res.json({
      items: rows.map(row =>
        mapItem(row, pageNumber ?? pageNumMap.get(row.page_id) ?? 1, mimeMap),
      ),
    });
  }),
);

/** POST /books/:bookId/pages/:pageNumber/items — create one item (auto-creates page row if needed). */
itemsRouter.post(
  '/books/:bookId/pages/:pageNumber/items',
  requireAuth,
  validate({ params: bookPageNumberParamsSchema, body: createItemBodySchema }),
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const { bookId, pageNumber: rawPageNumber } = req.params as { bookId: string; pageNumber: string };
    const pageNumber = Number(rawPageNumber);
    const page = await ensurePageByNumber(authReq, bookId, pageNumber);
    const payload = toDbInsert(bookId, page.id, req.body as ItemInput);

    const { data, error } = await authReq.supabase
      .from('items')
      .insert(payload)
      .select(ITEM_COLUMNS)
      .single();
    if (error) {
      console.error('[items.create]', error);
      throw mapDatabaseError(error, 'Could not create item.');
    }
    const row = data as ItemRow;
    const mimeMap = await loadMediaMimeMap(authReq.supabase, [row]);
    return res.status(201).json(mapItem(row, page.page_number, mimeMap));
  }),
);

/**
 * POST /books/:bookId/pages/:pageNumber/items/batch — incremental batch upsert for auto-save.
 * Upserts items by UUID primary key inside the specified page (ensuring the page row exists).
 */
itemsRouter.post(
  '/books/:bookId/pages/:pageNumber/items/batch',
  requireAuth,
  validate({ params: bookPageNumberParamsSchema, body: batchUpsertItemsBodySchema }),
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const { bookId, pageNumber: rawPageNumber } = req.params as { bookId: string; pageNumber: string };
    const pageNumber = Number(rawPageNumber);
    const page = await ensurePageByNumber(authReq, bookId, pageNumber);
    const { items } = req.body as { items: ItemInput[] };
    const rowsToUpsert = items.map(item => toDbInsert(bookId, page.id, item));

    const { data, error } = await authReq.supabase
      .from('items')
      .upsert(rowsToUpsert, { onConflict: 'id' })
      .select(ITEM_COLUMNS);
    if (error) {
      console.error('[items.batch]', error);
      throw mapDatabaseError(error, 'Could not save item batch.');
    }
    const rows = (data ?? []) as ItemRow[];
    const mimeMap = await loadMediaMimeMap(authReq.supabase, rows);
    return res.json({ items: rows.map(row => mapItem(row, page.page_number, mimeMap)) });
  }),
);

/**
 * PATCH /items/:itemId — partial update (move, resize, rotate, note, z_order) with optimistic
 * concurrency control: requires matching `version` and increments it atomically.
 */
itemsRouter.patch(
  '/items/:itemId',
  requireAuth,
  validate({ params: itemIdParamsSchema, body: updateItemBodySchema }),
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const body = req.body as {
      version: number;
      pageId?: string;
      stickerId?: string | null;
      mediaId?: string | null;
      pairMediaId?: string | null;
      pairType?: string | null;
      x?: number;
      y?: number;
      w?: number;
      angle?: number;
      zOrder?: number;
      label?: string | null;
      note?: string | null;
      noteHidden?: boolean;
    };

    const patch: Record<string, unknown> = { version: body.version + 1 };
    if (body.pageId !== undefined) patch.page_id = body.pageId;
    if (body.stickerId !== undefined) patch.sticker_id = body.stickerId;
    if (body.mediaId !== undefined) patch.media_id = body.mediaId;
    if (body.pairMediaId !== undefined) patch.pair_media_id = body.pairMediaId;
    if (body.pairType !== undefined) patch.pair_type = body.pairType;
    if (body.x !== undefined) patch.x = body.x;
    if (body.y !== undefined) patch.y = body.y;
    if (body.w !== undefined) patch.w = body.w;
    if (body.angle !== undefined) patch.angle = body.angle;
    if (body.zOrder !== undefined) patch.z_order = body.zOrder;
    if (body.label !== undefined) patch.label = body.label;
    if (body.note !== undefined) patch.note = body.note;
    if (body.noteHidden !== undefined) patch.note_hidden = body.noteHidden;

    const { data, error } = await authReq.supabase
      .from('items')
      .update(patch)
      .eq('id', req.params.itemId)
      .eq('version', body.version)
      .select(ITEM_COLUMNS)
      .maybeSingle();
    if (error) {
      console.error('[items.patch]', error);
      throw mapDatabaseError(error, 'Could not update item.');
    }

    if (!data) {
      const { data: existing } = await authReq.supabase
        .from('items')
        .select('id, version')
        .eq('id', req.params.itemId)
        .maybeSingle();
      if (!existing) throw new AppError(404, 'not_found', 'Item not found.');
      throw new AppError(409, 'version_conflict', 'Item was modified elsewhere. Refresh and retry.', {
        currentVersion: (existing as { version: number }).version,
      });
    }

    const row = data as ItemRow;
    const [mimeMap, pageNumMap] = await Promise.all([
      loadMediaMimeMap(authReq.supabase, [row]),
      loadPageNumberMap(authReq.supabase, row.book_id),
    ]);
    return res.json(mapItem(row, pageNumMap.get(row.page_id) ?? 1, mimeMap));
  }),
);

/** DELETE /items/:itemId — remove an item from an owned book. */
itemsRouter.delete(
  '/items/:itemId',
  requireAuth,
  validate({ params: itemIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const { data, error } = await authReq.supabase
      .from('items')
      .delete()
      .eq('id', req.params.itemId)
      .select('id')
      .maybeSingle();
    if (error) {
      console.error('[items.delete]', error);
      throw mapDatabaseError(error, 'Could not delete item.');
    }
    if (!data) throw new AppError(404, 'not_found', 'Item not found.');
    return res.sendStatus(204);
  }),
);
