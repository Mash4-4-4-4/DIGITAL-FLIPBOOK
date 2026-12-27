import { Router } from 'express';
import { AppError, asyncHandler, mapDatabaseError } from '../lib/errors.js';
import { ensureOwnedBook } from '../lib/itemsHelper.js';
import { mapPage } from '../lib/mappers.js';
import type { PageRow } from '../lib/mappers.js';
import { requireAuth } from '../middleware/auth.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  bookIdParamsSchema,
  createPageBodySchema,
  pageParamsSchema,
  updatePageBodySchema,
} from '../validation/schemas.js';

export const pagesRouter = Router();

pagesRouter.use('/books/:bookId/pages', requireAuth);

const PAGE_COLUMNS = 'id, book_id, page_number, background_style, created_at, updated_at';

/** GET /books/:bookId/pages — list pages ordered by page_number. */
pagesRouter.get(
  '/books/:bookId/pages',
  validate({ params: bookIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const { bookId } = req.params as { bookId: string };
    await ensureOwnedBook(authReq, bookId);
    const { data, error } = await authReq.supabase
      .from('pages')
      .select(PAGE_COLUMNS)
      .eq('book_id', bookId)
      .order('page_number', { ascending: true });
    if (error) throw mapDatabaseError(error, 'Could not list pages.');
    return res.json({ pages: (data as PageRow[]).map(mapPage) });
  }),
);

/** POST /books/:bookId/pages — create a page inside an owned book. */
pagesRouter.post(
  '/books/:bookId/pages',
  validate({ params: bookIdParamsSchema, body: createPageBodySchema }),
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const { bookId } = req.params as { bookId: string };
    await ensureOwnedBook(authReq, bookId);
    const { pageNumber, backgroundStyle } = req.body as {
      pageNumber: number;
      backgroundStyle: string;
    };
    const { data, error } = await authReq.supabase
      .from('pages')
      .insert({
        book_id: bookId,
        page_number: pageNumber,
        background_style: backgroundStyle,
      })
      .select(PAGE_COLUMNS)
      .single();
    if (error) throw mapDatabaseError(error, 'Could not create page.');
    return res.status(201).json(mapPage(data as PageRow));
  }),
);

/** PATCH /books/:bookId/pages/:pageId — update pageNumber or backgroundStyle. */
pagesRouter.patch(
  '/books/:bookId/pages/:pageId',
  validate({ params: pageParamsSchema, body: updatePageBodySchema }),
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const { bookId, pageId } = req.params as { bookId: string; pageId: string };
    await ensureOwnedBook(authReq, bookId);
    const body = req.body as { pageNumber?: number; backgroundStyle?: string };
    const patch: Record<string, unknown> = {};
    if (body.pageNumber !== undefined) patch.page_number = body.pageNumber;
    if (body.backgroundStyle !== undefined) patch.background_style = body.backgroundStyle;

    const { data, error } = await authReq.supabase
      .from('pages')
      .update(patch)
      .eq('id', pageId)
      .eq('book_id', bookId)
      .select(PAGE_COLUMNS)
      .maybeSingle();
    if (error) throw mapDatabaseError(error, 'Could not update page.');
    if (!data) throw new AppError(404, 'not_found', 'Page not found.');
    return res.json(mapPage(data as PageRow));
  }),
);

/** DELETE /books/:bookId/pages/:pageId — delete a page (cascades to its items). */
pagesRouter.delete(
  '/books/:bookId/pages/:pageId',
  validate({ params: pageParamsSchema }),
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const { bookId, pageId } = req.params as { bookId: string; pageId: string };
    await ensureOwnedBook(authReq, bookId);
    const { data, error } = await authReq.supabase
      .from('pages')
      .delete()
      .eq('id', pageId)
      .eq('book_id', bookId)
      .select('id')
      .maybeSingle();
    if (error) throw mapDatabaseError(error, 'Could not delete page.');
    if (!data) throw new AppError(404, 'not_found', 'Page not found.');
    return res.sendStatus(204);
  }),
);
