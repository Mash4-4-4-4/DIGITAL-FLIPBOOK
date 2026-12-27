import rateLimit from 'express-rate-limit';
import { getEnv } from '../config/env.js';

const rateLimitBody = (code: string, message: string) => ({
  error: { code, message },
});

const shouldSkip = () => getEnv().DISABLE_RATE_LIMIT;

/**
 * Rate limiter for authentication endpoints.
 * Keeps a tight limit in production (20 / 15 min / IP) and relaxes to 200 / 15 min / IP
 * in non-production environments (or skips entirely when `DISABLE_RATE_LIMIT=true`).
 */
export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: () => (getEnv().NODE_ENV === 'production' ? 20 : 200),
  skip: shouldSkip,
  standardHeaders: true,
  legacyHeaders: false,
  message: rateLimitBody('rate_limited', 'Too many authentication attempts. Please try again later.'),
});

/** Rate limiter for public share viewer endpoints (120 requests / 15 min / IP in production). */
export const publicRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: () => (getEnv().NODE_ENV === 'production' ? 120 : 500),
  skip: shouldSkip,
  standardHeaders: true,
  legacyHeaders: false,
  message: rateLimitBody('rate_limited', 'Too many requests to shared content. Please slow down.'),
});

/** Rate limiter for media uploads (30 uploads / hour / IP in production). */
export const uploadRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: () => (getEnv().NODE_ENV === 'production' ? 30 : 200),
  skip: shouldSkip,
  standardHeaders: true,
  legacyHeaders: false,
  message: rateLimitBody('rate_limited', 'Upload rate limit reached. Please try again later.'),
});
