import type { NextFunction, Request, Response } from 'express';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { getEnv } from '../config/env.js';
import { sendError } from '../lib/errors.js';
import { createUserClient, getSupabaseAdmin } from '../lib/supabase.js';

export interface AuthenticatedRequest extends Request {
  user: User;
  accessToken: string;
  supabase: SupabaseClient;
}

function extractAccessToken(req: Request): string | undefined {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const env = getEnv();
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const fromNamedCookie = cookies?.[env.AUTH_COOKIE_NAME];
  if (typeof fromNamedCookie === 'string' && fromNamedCookie.length > 0) return fromNamedCookie;
  const fromLegacyCookie = cookies?.session;
  if (typeof fromLegacyCookie === 'string' && fromLegacyCookie.length > 0) return fromLegacyCookie;
  return undefined;
}

/**
 * Verifies the Supabase JWT from `Authorization: Bearer <token>` or the httpOnly session cookie,
 * then attaches `req.user`, `req.accessToken`, and a user-scoped RLS Supabase client.
 */
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = extractAccessToken(req);
  if (!token) {
    return sendError(res, 401, 'unauthorized', 'Authentication required.');
  }
  try {
    const admin = getSupabaseAdmin();
    const { data, error } = await admin.auth.getUser(token);
    if (error || !data.user) {
      return sendError(res, 401, 'unauthorized', 'Invalid or expired session token.');
    }
    const authReq = req as AuthenticatedRequest;
    authReq.user = data.user;
    authReq.accessToken = token;
    authReq.supabase = createUserClient(token);
    return next();
  } catch {
    return sendError(res, 401, 'unauthorized', 'Could not verify authentication token.');
  }
}
