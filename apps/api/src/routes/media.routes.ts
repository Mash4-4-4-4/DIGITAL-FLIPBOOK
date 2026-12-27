import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { getEnv } from '../config/env.js';
import { AppError, asyncHandler, mapDatabaseError } from '../lib/errors.js';
import { mapMediaAsset } from '../lib/mappers.js';
import type { MediaAssetRow } from '../lib/mappers.js';
import { getSupabaseAdmin } from '../lib/supabase.js';
import { requireAuth } from '../middleware/auth.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { uploadRateLimiter } from '../middleware/rateLimit.js';
import { validate } from '../middleware/validate.js';
import { mediaIdParamsSchema, mediaQuerySchema } from '../validation/schemas.js';

export const mediaRouter = Router();

const ALLOWED_MIME_TYPES = new Map<string, string>([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
  ['image/gif', 'gif'],
  ['image/avif', 'avif'],
  ['video/mp4', 'mp4'],
  ['video/webm', 'webm'],
  ['video/quicktime', 'mov'],
  ['audio/mpeg', 'mp3'],
  ['audio/mp4', 'm4a'],
  ['audio/wav', 'wav'],
  ['audio/ogg', 'ogg'],
  ['audio/webm', 'webm'],
  ['audio/aac', 'aac'],
  ['audio/flac', 'flac'],
]);

function createUploadMiddleware() {
  const env = getEnv();
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: env.maxUploadBytes, files: 1 },
    fileFilter: (_req, file, done) => {
      if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
        done(
          new AppError(
            400,
            'invalid_file_type',
            `Unsupported media type "${file.mimetype}". Allowed: image, video, and audio files.`,
          ),
        );
        return;
      }
      done(null, true);
    },
  });
}

/** POST /media — upload image/video/audio to Supabase Storage (`scrapbook-media`) and insert `media_assets`. */
mediaRouter.post(
  '/media',
  requireAuth,
  uploadRateLimiter,
  (req, res, next) => createUploadMiddleware().single('file')(req, res, next),
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const file = req.file;
    if (!file) {
      throw new AppError(400, 'missing_file', 'Attach a file under form field "file".');
    }

    const ext = ALLOWED_MIME_TYPES.get(file.mimetype);
    if (!ext) {
      throw new AppError(400, 'invalid_file_type', 'Unsupported media MIME type.');
    }

    const env = getEnv();
    const assetId = randomUUID();
    const storagePath = `${authReq.user.id}/${assetId}.${ext}`;
    const admin = getSupabaseAdmin();

    const { error: uploadError } = await admin.storage
      .from(env.STORAGE_BUCKET)
      .upload(storagePath, file.buffer, {
        contentType: file.mimetype,
        upsert: false,
      });

    if (uploadError) {
      throw new AppError(500, 'storage_error', 'Failed to upload media to storage.');
    }

    const { data, error } = await authReq.supabase
      .from('media_assets')
      .insert({
        id: assetId,
        owner_id: authReq.user.id,
        storage_path: storagePath,
        mime_type: file.mimetype,
        size_bytes: file.size,
      })
      .select('id, owner_id, storage_path, mime_type, size_bytes, created_at')
      .single();

    if (error) {
      // Best-effort cleanup so failed DB writes do not orphan Storage blobs.
      await admin.storage.from(env.STORAGE_BUCKET).remove([storagePath]);
      throw mapDatabaseError(error, 'Could not record media asset metadata.');
    }

    return res.status(201).json(mapMediaAsset(data as MediaAssetRow));
  }),
);

/** GET /media/:mediaId — returns a short-lived signed URL (or 302 redirects when `?redirect=true`). */
mediaRouter.get(
  '/media/:mediaId',
  requireAuth,
  validate({ params: mediaIdParamsSchema, query: mediaQuerySchema }),
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const { data, error } = await authReq.supabase
      .from('media_assets')
      .select('id, owner_id, storage_path, mime_type, size_bytes, created_at')
      .eq('id', req.params.mediaId)
      .eq('owner_id', authReq.user.id)
      .maybeSingle();

    if (error) throw mapDatabaseError(error, 'Could not look up media asset.');
    if (!data) throw new AppError(404, 'not_found', 'Media asset not found.');

    const asset = data as MediaAssetRow;
    const env = getEnv();
    const { data: signed, error: signError } = await getSupabaseAdmin().storage
      .from(env.STORAGE_BUCKET)
      .createSignedUrl(asset.storage_path, env.SIGNED_URL_TTL_SECONDS);

    if (signError || !signed?.signedUrl) {
      throw new AppError(500, 'storage_error', 'Could not create signed media URL.');
    }

    const redirect = req.query.redirect === 'true' || req.query.redirect === '1';
    if (redirect) {
      return res.redirect(302, signed.signedUrl);
    }

    return res.json({
      id: asset.id,
      url: signed.signedUrl,
      mimeType: asset.mime_type,
      sizeBytes: Number(asset.size_bytes),
      expiresIn: env.SIGNED_URL_TTL_SECONDS,
    });
  }),
);

/** DELETE /media/:mediaId — deletes Storage blob and `media_assets` row (FK sets item refs to NULL). */
mediaRouter.delete(
  '/media/:mediaId',
  requireAuth,
  validate({ params: mediaIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const { data, error } = await authReq.supabase
      .from('media_assets')
      .delete()
      .eq('id', req.params.mediaId)
      .eq('owner_id', authReq.user.id)
      .select('storage_path')
      .maybeSingle();

    if (error) throw mapDatabaseError(error, 'Could not delete media asset.');
    if (!data) throw new AppError(404, 'not_found', 'Media asset not found.');

    const env = getEnv();
    const storagePath = (data as { storage_path: string }).storage_path;
    const { error: removeError } = await getSupabaseAdmin().storage
      .from(env.STORAGE_BUCKET)
      .remove([storagePath]);
    if (removeError) {
      console.error('[api] failed to remove storage object:', storagePath, removeError.message);
    }

    return res.sendStatus(204);
  }),
);
