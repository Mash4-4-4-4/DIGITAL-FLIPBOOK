import { Router } from 'express';
import { AppError, asyncHandler, mapDatabaseError } from '../lib/errors.js';
import { mapBook } from '../lib/mappers.js';
import type { BookRow } from '../lib/mappers.js';
import { requireAuth } from '../middleware/auth.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  bookIdParamsSchema,
  createBookBodySchema,
  updateBookBodySchema,
} from '../validation/schemas.js';

export const booksRouter = Router();

booksRouter.use('/books', requireAuth);

const BOOK_COLUMNS = 'id, owner_id, title, theme_index, cover_config, created_at, updated_at';

/** GET /books — list all books owned by the authenticated user. */
booksRouter.get(
  '/books',
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const { data, error } = await authReq.supabase
      .from('books')
      .select(BOOK_COLUMNS)
      .eq('owner_id', authReq.user.id)
      .order('updated_at', { ascending: false });
    if (error) throw mapDatabaseError(error, 'Could not list books.');
    return res.json({ books: (data as BookRow[]).map(mapBook) });
  }),
);

/** POST /books — create a new book owned by the authenticated user. */
booksRouter.post(
  '/books',
  validate({ body: createBookBodySchema }),
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const { title, themeIndex, coverConfig } = req.body as {
      title: string;
      themeIndex: number;
      coverConfig: Record<string, unknown>;
    };
    const { data, error } = await authReq.supabase
      .from('books')
      .insert({
        owner_id: authReq.user.id,
        title,
        theme_index: themeIndex,
        cover_config: coverConfig,
      })
      .select(BOOK_COLUMNS)
      .single();
    if (error) throw mapDatabaseError(error, 'Could not create book.');
    return res.status(201).json(mapBook(data as BookRow));
  }),
);

/** GET /books/:bookId — fetch a single owned book. */
booksRouter.get(
  '/books/:bookId',
  validate({ params: bookIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const { data, error } = await authReq.supabase
      .from('books')
      .select(BOOK_COLUMNS)
      .eq('id', req.params.bookId)
      .eq('owner_id', authReq.user.id)
      .maybeSingle();
    if (error) throw mapDatabaseError(error, 'Could not load book.');
    if (!data) throw new AppError(404, 'not_found', 'Book not found.');
    return res.json(mapBook(data as BookRow));
  }),
);

/** PATCH /books/:bookId — update title, themeIndex, and/or coverConfig. */
booksRouter.patch(
  '/books/:bookId',
  validate({ params: bookIdParamsSchema, body: updateBookBodySchema }),
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const body = req.body as {
      title?: string;
      themeIndex?: number;
      coverConfig?: Record<string, unknown>;
    };
    const patch: Record<string, unknown> = {};
    if (body.title !== undefined) patch.title = body.title;
    if (body.themeIndex !== undefined) patch.theme_index = body.themeIndex;
    if (body.coverConfig !== undefined) patch.cover_config = body.coverConfig;

    const { data, error } = await authReq.supabase
      .from('books')
      .update(patch)
      .eq('id', req.params.bookId)
      .eq('owner_id', authReq.user.id)
      .select(BOOK_COLUMNS)
      .maybeSingle();
    if (error) throw mapDatabaseError(error, 'Could not update book.');
    if (!data) throw new AppError(404, 'not_found', 'Book not found.');
    return res.json(mapBook(data as BookRow));
  }),
);

/** DELETE /books/:bookId — delete an owned book (cascades to pages, items, share_links). */
booksRouter.delete(
  '/books/:bookId',
  validate({ params: bookIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const { data, error } = await authReq.supabase
      .from('books')
      .delete()
      .eq('id', req.params.bookId)
      .eq('owner_id', authReq.user.id)
      .select('id')
      .maybeSingle();
    if (error) throw mapDatabaseError(error, 'Could not delete book.');
    if (!data) throw new AppError(404, 'not_found', 'Book not found.');
    return res.sendStatus(204);
  }),
);
