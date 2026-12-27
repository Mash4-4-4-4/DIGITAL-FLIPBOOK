import 'dotenv/config';
import { z } from 'zod';

const envBoolean = (defaultValue: boolean) =>
  z
    .string()
    .optional()
    .transform(value => {
      if (value === undefined || value === '') return defaultValue;
      return value.toLowerCase() === 'true' || value === '1';
    });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  CORS_ORIGIN: z.string().min(1).default('http://localhost:5173'),
  SUPABASE_URL: z.string().url('SUPABASE_URL must be a valid URL'),
  SUPABASE_ANON_KEY: z.string().min(1, 'SUPABASE_ANON_KEY is required'),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1, 'SUPABASE_SERVICE_ROLE_KEY is required'),
  STORAGE_BUCKET: z.string().min(1).default('scrapbook-media'),
  SIGNED_URL_TTL_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),
  MAX_UPLOAD_MB: z.coerce.number().positive().max(50).default(15),
  AUTH_COOKIE_NAME: z.string().min(1).default('sb_access_token'),
  PUBLIC_WEB_URL: z.string().url().optional(),
  SUPABASE_AUTO_CONFIRM_EMAILS: envBoolean(false),
  DISABLE_RATE_LIMIT: envBoolean(false),
});

export type AppEnv = z.infer<typeof envSchema> & {
  corsOrigins: string[];
  maxUploadBytes: number;
  publicWebUrl: string;
  autoConfirmEmails: boolean;
};

let cachedEnv: AppEnv | undefined;

/**
 * Validates process environment variables once at startup using Zod.
 * Throws a descriptive error listing missing/invalid keys instead of failing later at runtime.
 */
export function getEnv(): AppEnv {
  if (cachedEnv) return cachedEnv;
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map(issue => `${issue.path.join('.')}: ${issue.message}`).join('; ');
    throw new Error(`Invalid API environment configuration: ${issues}`);
  }
  const corsOrigins = parsed.data.CORS_ORIGIN.split(',')
    .map(origin => origin.trim())
    .filter(Boolean);
  cachedEnv = {
    ...parsed.data,
    corsOrigins,
    maxUploadBytes: Math.round(parsed.data.MAX_UPLOAD_MB * 1024 * 1024),
    publicWebUrl: (parsed.data.PUBLIC_WEB_URL ?? corsOrigins[0] ?? 'http://localhost:5173').replace(/\/+$/, ''),
    autoConfirmEmails:
      parsed.data.NODE_ENV !== 'production' || parsed.data.SUPABASE_AUTO_CONFIRM_EMAILS,
  };
  return cachedEnv;
}
