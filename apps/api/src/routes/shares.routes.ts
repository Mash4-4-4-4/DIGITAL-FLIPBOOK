import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { getEnv } from '../config/env.js';
import { AppError, asyncHandler, mapDatabaseError } from '../lib/errors.js';
import {
  ITEM_WITH_PAGE_COLUMNS,
  ensureOwnedBook,
  loadMediaMimeMap,
} from '../lib/itemsHelper.js';
import { mapBook, mapItem, mapPage, mapShareLink } from '../lib/mappers.js';
import type { BookRow, ItemRow, MediaAssetRow, PageRow, ShareLinkRow } from '../lib/mappers.js';
import { getSupabaseAdmin } from '../lib/supabase.js';
import { requireAuth } from '../middleware/auth.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { publicRateLimiter } from '../middleware/rateLimit.js';
import { validate } from '../middleware/validate.js';
import {
  createShareBodySchema,
  publicMediaParamsSchema,
  publicMediaQuerySchema,
  shareTokenParamsSchema,
} from '../validation/schemas.js';

export const sharesRouter = Router();

const SHARE_COLUMNS =
  'id, token, book_id, page_id, scope, is_active, expires_at, created_by, created_at';

/** Resolves and validates an active, non-expired share link using the service role key. */
async function resolveActiveShare(token: string): Promise<ShareLinkRow> {
  const admin = getSupabaseAdmin();
  const { data, error } = await admin
    .from('share_links')
    .select(SHARE_COLUMNS)
    .eq('token', token)
    .eq('is_active', true)
    .maybeSingle();

  if (error) throw mapDatabaseError(error, 'Could not verify share link.');
  if (!data) throw new AppError(404, 'not_found', 'Share link not found or revoked.');

  const link = data as ShareLinkRow;
  if (link.expires_at && Date.parse(link.expires_at) <= Date.now()) {
    throw new AppError(410, 'share_expired', 'This share link has expired.');
  }
  return link;
}

/** POST /shares — creates a cryptographically random share link for a book or single page. */
sharesRouter.post(
  '/shares',
  requireAuth,
  validate({ body: createShareBodySchema }),
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const { bookId, scope, pageId, expiresAt } = req.body as {
      bookId: string;
      scope: 'book' | 'page';
      pageId?: string | null;
      expiresAt?: string | null;
    };

    await ensureOwnedBook(authReq, bookId);

    if (scope === 'page' && pageId) {
      const { data: page, error: pageError } = await authReq.supabase
        .from('pages')
        .select('id')
        .eq('id', pageId)
        .eq('book_id', bookId)
        .maybeSingle();
      if (pageError) throw mapDatabaseError(pageError, 'Could not verify shared page.');
      if (!page) throw new AppError(404, 'not_found', 'Page not found in this book.');
    }

    const token = randomBytes(24).toString('base64url');
    const { data, error } = await authReq.supabase
      .from('share_links')
      .insert({
        token,
        book_id: bookId,
        page_id: scope === 'page' ? pageId : null,
        scope,
        expires_at: expiresAt ?? null,
        created_by: authReq.user.id,
      })
      .select(SHARE_COLUMNS)
      .single();

    if (error) throw mapDatabaseError(error, 'Could not create share link.');
    const env = getEnv();
    return res.status(201).json(mapShareLink(data as ShareLinkRow, env.publicWebUrl));
  }),
);

/** GET /shares — lists active share links owned by the authenticated user. */
sharesRouter.get(
  '/shares',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const { data, error } = await authReq.supabase
      .from('share_links')
      .select(SHARE_COLUMNS)
      .eq('created_by', authReq.user.id)
      .eq('is_active', true)
      .order('created_at', { ascending: false });

    if (error) throw mapDatabaseError(error, 'Could not list share links.');
    const env = getEnv();
    const shares = (data as ShareLinkRow[])
      .filter(link => !link.expires_at || Date.parse(link.expires_at) > Date.now())
      .map(link => mapShareLink(link, env.publicWebUrl));
    return res.json({ shares });
  }),
);

/** DELETE /shares/:token — revokes an owned share link. */
sharesRouter.delete(
  '/shares/:token',
  requireAuth,
  validate({ params: shareTokenParamsSchema }),
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const { data, error } = await authReq.supabase
      .from('share_links')
      .update({ is_active: false })
      .eq('token', req.params.token)
      .eq('created_by', authReq.user.id)
      .select('id')
      .maybeSingle();

    if (error) throw mapDatabaseError(error, 'Could not revoke share link.');
    if (!data) throw new AppError(404, 'not_found', 'Share link not found.');
    return res.sendStatus(204);
  }),
);

/**
 * GET /public/:token — public read-only view (service role strictly scoped by verified token).
 * Preserves frontend contract: `{ book, items }` (plus `page` when `scope='page'`).
 */
sharesRouter.get(
  '/public/:token',
  publicRateLimiter,
  validate({ params: shareTokenParamsSchema }),
  asyncHandler(async (req, res) => {
    const { token } = req.params as { token: string };
    const link = await resolveActiveShare(token);
    const admin = getSupabaseAdmin();

    const { data: book, error: bookError } = await admin
      .from('books')
      .select('id, owner_id, title, theme_index, cover_config, created_at, updated_at')
      .eq('id', link.book_id)
      .maybeSingle();
    if (bookError) throw mapDatabaseError(bookError, 'Could not load shared book.');
    if (!book) throw new AppError(404, 'not_found', 'Shared book not found.');

    let pageDto: ReturnType<typeof mapPage> | undefined;
    let itemsQuery = admin
      .from('items')
      .select(ITEM_WITH_PAGE_COLUMNS)
      .eq('book_id', link.book_id)
      .order('z_order', { ascending: true });

    if (link.scope === 'page' && link.page_id) {
      const { data: page, error: pageError } = await admin
        .from('pages')
        .select('id, book_id, page_number, background_style, created_at, updated_at')
        .eq('id', link.page_id)
        .eq('book_id', link.book_id)
        .maybeSingle();
      if (pageError) throw mapDatabaseError(pageError, 'Could not load shared page.');
      if (!page) throw new AppError(404, 'not_found', 'Shared page not found.');
      pageDto = mapPage(page as PageRow);
      itemsQuery = itemsQuery.eq('page_id', link.page_id);
    }

    const { data: items, error: itemsError } = await itemsQuery;
    if (itemsError) throw mapDatabaseError(itemsError, 'Could not load shared items.');

    const rows = items as ItemRow[];
    const mimeMap = await loadMediaMimeMap(admin, rows);
    const mappedItems = rows.map(row => mapItem(row, pageDto?.pageNumber, mimeMap));

    return res.json({
      book: mapBook(book as BookRow),
      items: mappedItems,
      ...(pageDto ? { page: pageDto } : {}),
    });
  }),
);

/**
 * GET /public/:token/media/:mediaId — verifies `mediaId` belongs to an item inside the
 * exact shared book/page before returning a short-lived signed URL (302 redirect by default
 * so `<img>`, `<video>`, and `<audio>` tags work seamlessly; pass `?format=json` for JSON).
 */
sharesRouter.get(
  '/public/:token/media/:mediaId',
  publicRateLimiter,
  validate({ params: publicMediaParamsSchema, query: publicMediaQuerySchema }),
  asyncHandler(async (req, res) => {
    const { token, mediaId } = req.params as { token: string; mediaId: string };
    const link = await resolveActiveShare(token);
    const admin = getSupabaseAdmin();

    let itemCheck = admin
      .from('items')
      .select('id')
      .eq('book_id', link.book_id)
      .or(`media_id.eq.${mediaId},pair_media_id.eq.${mediaId}`)
      .limit(1);

    if (link.scope === 'page' && link.page_id) {
      itemCheck = itemCheck.eq('page_id', link.page_id);
    }

    const { data: matchingItem, error: itemError } = await itemCheck.maybeSingle();
    if (itemError) throw mapDatabaseError(itemError, 'Could not verify shared media.');
    if (!matchingItem) {
      throw new AppError(404, 'not_found', 'Media asset is not part of this shared view.');
    }

    const { data: assetData, error: assetError } = await admin
      .from('media_assets')
      .select('id, owner_id, storage_path, mime_type, size_bytes, created_at')
      .eq('id', mediaId)
      .maybeSingle();
    if (assetError) throw mapDatabaseError(assetError, 'Could not load shared media metadata.');
    if (!assetData) throw new AppError(404, 'not_found', 'Media asset not found.');

    const asset = assetData as MediaAssetRow;
    const env = getEnv();
    const { data: signed, error: signError } = await admin.storage
      .from(env.STORAGE_BUCKET)
      .createSignedUrl(asset.storage_path, env.SIGNED_URL_TTL_SECONDS);

    if (signError || !signed?.signedUrl) {
      throw new AppError(500, 'storage_error', 'Could not create signed media URL.');
    }

    if (req.query.format === 'json') {
      return res.json({
        id: asset.id,
        url: signed.signedUrl,
        mimeType: asset.mime_type,
        expiresIn: env.SIGNED_URL_TTL_SECONDS,
      });
    }

    return res.redirect(302, signed.signedUrl);
  }),
);
