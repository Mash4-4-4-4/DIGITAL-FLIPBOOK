import { Router } from 'express';
import type { Response } from 'express';
import { getEnv } from '../config/env.js';
import { AppError, asyncHandler, mapDatabaseError } from '../lib/errors.js';
import { mapProfile } from '../lib/mappers.js';
import type { ProfileRow } from '../lib/mappers.js';
import { createAnonClient, getSupabaseAdmin } from '../lib/supabase.js';
import { requireAuth } from '../middleware/auth.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { authRateLimiter } from '../middleware/rateLimit.js';
import { validate } from '../middleware/validate.js';
import { loginBodySchema, registerBodySchema } from '../validation/schemas.js';

export const authRouter = Router();

const DUPLICATE_EMAIL_MESSAGE = 'An account with this email already exists. Please sign in.';

function isDuplicateEmailError(error: { message?: string; code?: string; status?: number }): boolean {
  if (error.code === 'email_exists' || error.code === 'user_already_exists') return true;
  const msg = error.message ?? '';
  return /already registered|already exists|already been registered|duplicate/i.test(msg);
}

function isUnconfirmedEmailError(error: { message?: string; code?: string }): boolean {
  if (error.code === 'email_not_confirmed') return true;
  return /email not confirmed|not confirmed/i.test(error.message ?? '');
}

function setSessionCookie(res: Response, accessToken: string, expiresInSeconds?: number) {
  const env = getEnv();
  res.cookie(env.AUTH_COOKIE_NAME, accessToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    path: '/',
    maxAge: (expiresInSeconds ?? 60 * 60) * 1000,
  });
}

function clearSessionCookie(res: Response) {
  const env = getEnv();
  res.clearCookie(env.AUTH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    path: '/',
  });
}

/**
 * POST /auth/register — creates a Supabase Auth user (trigger creates `profiles` row).
 * In development (`NODE_ENV !== 'production'`) or when `SUPABASE_AUTO_CONFIRM_EMAILS=true`,
 * uses the server-side admin client with `email_confirm: true` to bypass Supabase's
 * built-in email rate limit and immediately signs the user in.
 */
authRouter.post(
  '/auth/register',
  authRateLimiter,
  validate({ body: registerBodySchema }),
  asyncHandler(async (req, res) => {
    const { email, password, displayName } = req.body as {
      email: string;
      password: string;
      displayName?: string;
    };
    const env = getEnv();
    const resolvedDisplayName = displayName ?? email.split('@')[0];
    const userMetadata = displayName ? { display_name: displayName } : undefined;

    if (env.autoConfirmEmails) {
      const admin = getSupabaseAdmin();
      const { data: created, error: createError } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        ...(userMetadata ? { user_metadata: userMetadata } : {}),
      });

      if (createError) {
        if (isDuplicateEmailError(createError)) {
          throw new AppError(409, 'account_exists', DUPLICATE_EMAIL_MESSAGE);
        }
        throw new AppError(400, 'auth_error', createError.message);
      }

      const userId = created.user?.id ?? null;
      const anon = createAnonClient();
      const { data: signInData } = await anon.auth.signInWithPassword({ email, password });
      if (signInData.session) {
        setSessionCookie(res, signInData.session.access_token, signInData.session.expires_in);
      }

      return res.status(201).json({
        id: userId,
        email: created.user?.email ?? email,
        displayName: resolvedDisplayName,
        requiresEmailConfirmation: false,
        ...(signInData.session
          ? {
              accessToken: signInData.session.access_token,
              expiresIn: signInData.session.expires_in,
            }
          : {}),
      });
    }

    const anon = createAnonClient();
    const { data, error } = await anon.auth.signUp({
      email,
      password,
      options: userMetadata ? { data: userMetadata } : undefined,
    });
    if (error) {
      if (isDuplicateEmailError(error)) {
        throw new AppError(409, 'account_exists', DUPLICATE_EMAIL_MESSAGE);
      }
      if (/rate limit/i.test(error.message)) {
        throw new AppError(
          429,
          'email_rate_limited',
          'Too many verification emails sent. Please wait a bit before trying again.',
        );
      }
      throw new AppError(400, 'auth_error', error.message);
    }
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      throw new AppError(409, 'account_exists', DUPLICATE_EMAIL_MESSAGE);
    }
    if (data.session) {
      setSessionCookie(res, data.session.access_token, data.session.expires_in);
    }
    return res.status(201).json({
      id: data.user?.id ?? null,
      email: data.user?.email ?? email,
      displayName: resolvedDisplayName,
      requiresEmailConfirmation: !data.session,
      ...(data.session
        ? {
            accessToken: data.session.access_token,
            expiresIn: data.session.expires_in,
          }
        : {}),
    });
  }),
);

/** POST /auth/login — signs in via Supabase Auth and sets an httpOnly session cookie. */
authRouter.post(
  '/auth/login',
  authRateLimiter,
  validate({ body: loginBodySchema }),
  asyncHandler(async (req, res) => {
    const { email, password } = req.body as { email: string; password: string };
    const anon = createAnonClient();
    const { data, error } = await anon.auth.signInWithPassword({ email, password });
    if (error || !data.session || !data.user) {
      if (error && isUnconfirmedEmailError(error)) {
        throw new AppError(403, 'email_not_confirmed', 'Please verify your email before signing in.');
      }
      throw new AppError(401, 'unauthorized', 'Email or password is incorrect.');
    }
    setSessionCookie(res, data.session.access_token, data.session.expires_in);
    return res.json({
      id: data.user.id,
      email: data.user.email ?? email,
      accessToken: data.session.access_token,
      expiresIn: data.session.expires_in,
    });
  }),
);

/** POST /auth/logout — clears the session cookie cleanly. */
authRouter.post('/auth/logout', authRateLimiter, (_req, res) => {
  clearSessionCookie(res);
  return res.sendStatus(204);
});

/** GET /me — returns the authenticated user's profile (preserves frontend contract). */
authRouter.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const { data, error } = await authReq.supabase
      .from('profiles')
      .select('id, display_name, avatar_url, created_at, updated_at')
      .eq('id', authReq.user.id)
      .single();

    if (error) {
      if (error.code === 'PGRST116') {
        const now = new Date().toISOString();
        return res.json({
          id: authReq.user.id,
          email: authReq.user.email ?? null,
          displayName: authReq.user.email?.split('@')[0] ?? '',
          avatarUrl: null,
          createdAt: now,
          updatedAt: now,
        });
      }
      console.error('[api] GET /me profile query failed:', {
        userId: authReq.user.id,
        code: error.code,
        message: error.message,
        details: error.details,
        hint: error.hint,
      });
      throw mapDatabaseError(error, 'Could not load user profile.');
    }
    return res.json(mapProfile(data as ProfileRow, authReq.user.email ?? null));
  }),
);
