import type { NextFunction, Request, Response } from 'express';
import { MulterError } from 'multer';
import { ZodError } from 'zod';

/** Typed application error serialized as `{ error: { code, message, details? } }`. */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export function sendError(
  res: Response,
  status: number,
  code: string,
  message: string,
  details?: unknown,
): Response {
  const error: { code: string; message: string; details?: unknown } = { code, message };
  if (details !== undefined) error.details = details;
  return res.status(status).json({ error });
}

/** Async route wrapper that forwards rejected promises to Express error middleware. */
export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    void Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export interface DatabaseErrorLike {
  code?: string;
  message?: string;
  details?: string | null;
  hint?: string | null;
}

/** Maps PostgREST / Postgres error codes to safe HTTP status codes and AppErrors, logging structured details. */
export function mapDatabaseError(error: DatabaseErrorLike, fallbackMessage: string): AppError {
  console.error('[api] database error:', {
    code: error.code,
    message: error.message,
    details: error.details,
    hint: error.hint,
    fallbackMessage,
  });

  switch (error.code) {
    case '23505':
      return new AppError(409, 'conflict', 'A record with that unique value already exists.');
    case '23503':
      return new AppError(400, 'invalid_reference', 'Referenced record does not exist.');
    case '23514':
    case '22P02':
      return new AppError(400, 'invalid_input', fallbackMessage);
    case '42501':
      return new AppError(
        403,
        'permission_denied',
        fallbackMessage,
        process.env.NODE_ENV === 'production'
          ? undefined
          : { dbCode: error.code, message: error.message, hint: error.hint },
      );
    case 'PGRST116':
      return new AppError(404, 'not_found', 'Requested resource was not found.');
    default:
      return new AppError(500, 'database_error', fallbackMessage);
  }
}

export function notFoundHandler(_req: Request, res: Response): Response {
  return sendError(res, 404, 'not_found', 'Route not found.');
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): Response {
  if (err instanceof AppError) {
    return sendError(res, err.status, err.code, err.message, err.details);
  }
  if (err instanceof ZodError) {
    return sendError(res, 400, 'validation_error', 'Request validation failed.', err.flatten());
  }
  if (err instanceof MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return sendError(res, 413, 'file_too_large', 'Uploaded file exceeds the maximum allowed size.');
    }
    return sendError(res, 400, 'upload_error', err.message);
  }
  console.error('[api] unhandled error:', err);
  return sendError(res, 500, 'internal_error', 'An unexpected server error occurred.');
}
