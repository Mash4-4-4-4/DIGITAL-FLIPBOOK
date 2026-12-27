import type { NextFunction, Request, Response } from 'express';
import type { ZodTypeAny } from 'zod';
import { sendError } from '../lib/errors.js';

interface ValidationTargets {
  body?: ZodTypeAny;
  params?: ZodTypeAny;
  query?: ZodTypeAny;
}

/** Validates request `body`, `params`, and/or `query` against Zod schemas and replaces with parsed output. */
export function validate(schemas: ValidationTargets) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (schemas.params) {
      const parsed = schemas.params.safeParse(req.params);
      if (!parsed.success) {
        return sendError(res, 400, 'validation_error', 'Invalid route parameters.', parsed.error.flatten());
      }
      req.params = parsed.data;
    }
    if (schemas.query) {
      const parsed = schemas.query.safeParse(req.query);
      if (!parsed.success) {
        return sendError(res, 400, 'validation_error', 'Invalid query parameters.', parsed.error.flatten());
      }
      req.query = parsed.data;
    }
    if (schemas.body) {
      const parsed = schemas.body.safeParse(req.body);
      if (!parsed.success) {
        return sendError(res, 400, 'validation_error', 'Invalid request body.', parsed.error.flatten());
      }
      req.body = parsed.data;
    }
    return next();
  };
}
