import { z } from 'zod';
export const authBody = z.object({ email: z.string().email().max(254), password: z.string().min(8).max(128) });
export const shareBody = z.object({ scope: z.enum(['book', 'page', 'memory']), bookId: z.string().min(1), page: z.number().int().positive().optional(), itemId: z.string().optional() });
export const bookBody = z.object({ book: z.record(z.unknown()), items: z.array(z.record(z.unknown())).max(10000) });
