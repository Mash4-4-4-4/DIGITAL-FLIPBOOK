import { z } from 'zod';

export const uuidSchema = z.string().uuid('Must be a valid UUID');

export const itemKindSchema = z.enum(['sticker', 'image', 'video', 'audio', 'note']);
export const shareScopeSchema = z.enum(['book', 'page']);

// ---------------------------------------------------------------------------
// Auth schemas
// ---------------------------------------------------------------------------
export const registerBodySchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(128),
  displayName: z.string().trim().min(1).max(80).optional(),
});

export const loginBodySchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128),
});

// ---------------------------------------------------------------------------
// Books schemas
// ---------------------------------------------------------------------------
export const coverConfigSchema = z
  .object({
    tagline: z.string().max(120).optional(),
    coverColor: z.string().regex(/^#[0-9a-fA-F]{3,8}$/, 'Must be a hex color').optional(),
    coverPhotoId: uuidSchema.nullable().optional(),
    coverWallId: uuidSchema.nullable().optional(),
  })
  .catchall(z.unknown());

export const createBookBodySchema = z.object({
  title: z.string().trim().min(1).max(120).default('Your Photobook'),
  themeIndex: z.number().int().min(0).default(0),
  coverConfig: coverConfigSchema.default({}),
});

export const updateBookBodySchema = z
  .object({
    title: z.string().trim().min(1).max(120).optional(),
    themeIndex: z.number().int().min(0).optional(),
    coverConfig: coverConfigSchema.optional(),
  })
  .refine(data => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update.',
  });

export const bookIdParamsSchema = z.object({
  bookId: uuidSchema,
});

// ---------------------------------------------------------------------------
// Pages schemas
// ---------------------------------------------------------------------------
export const createPageBodySchema = z.object({
  pageNumber: z.number().int().min(1),
  backgroundStyle: z.string().trim().min(1).max(120).default('paper'),
});

export const updatePageBodySchema = z
  .object({
    pageNumber: z.number().int().min(1).optional(),
    backgroundStyle: z.string().trim().min(1).max(120).optional(),
  })
  .refine(data => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update.',
  });

export const pageParamsSchema = z.object({
  bookId: uuidSchema,
  pageId: uuidSchema,
});

export const bookPageNumberParamsSchema = z.object({
  bookId: uuidSchema,
  pageNumber: z.coerce.number().int().min(1),
});

// ---------------------------------------------------------------------------
// Items schemas
// ---------------------------------------------------------------------------
export const itemsQuerySchema = z.object({
  pageNumber: z.coerce.number().int().min(1).optional(),
});

export const createItemBodySchema = z.object({
  id: uuidSchema.optional(),
  kind: itemKindSchema,
  stickerId: z.string().trim().min(1).max(160).nullable().optional(),
  mediaId: uuidSchema.nullable().optional(),
  pairMediaId: uuidSchema.nullable().optional(),
  pairType: z.string().trim().min(1).max(127).nullable().optional(),
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
  w: z.number().gt(0).max(100),
  angle: z.number().finite().default(0),
  zOrder: z.number().int().default(0),
  label: z.string().max(40).nullable().optional(),
  note: z.string().max(400).nullable().optional(),
  noteHidden: z.boolean().default(false),
});

export const batchUpsertItemsBodySchema = z.object({
  items: z.array(createItemBodySchema).min(1).max(200),
});

export const updateItemBodySchema = z
  .object({
    version: z.number().int().min(1),
    pageId: uuidSchema.optional(),
    stickerId: z.string().trim().min(1).max(160).nullable().optional(),
    mediaId: uuidSchema.nullable().optional(),
    pairMediaId: uuidSchema.nullable().optional(),
    pairType: z.string().trim().min(1).max(127).nullable().optional(),
    x: z.number().min(0).max(100).optional(),
    y: z.number().min(0).max(100).optional(),
    w: z.number().gt(0).max(100).optional(),
    angle: z.number().finite().optional(),
    zOrder: z.number().int().optional(),
    label: z.string().max(40).nullable().optional(),
    note: z.string().max(400).nullable().optional(),
    noteHidden: z.boolean().optional(),
  })
  .refine(data => Object.keys(data).some(key => key !== 'version'), {
    message: 'Provide at least one item field to update alongside version.',
  });

export const itemIdParamsSchema = z.object({
  itemId: uuidSchema,
});

// ---------------------------------------------------------------------------
// Media schemas
// ---------------------------------------------------------------------------
export const mediaIdParamsSchema = z.object({
  mediaId: uuidSchema,
});

export const mediaQuerySchema = z.object({
  redirect: z.enum(['true', 'false', '1', '0']).optional(),
});

export const publicMediaParamsSchema = z.object({
  token: z.string().min(24).max(128),
  mediaId: uuidSchema,
});

export const publicMediaQuerySchema = z.object({
  format: z.enum(['json', 'redirect']).optional(),
});

// ---------------------------------------------------------------------------
// Share schemas
// ---------------------------------------------------------------------------
export const createShareBodySchema = z
  .object({
    bookId: uuidSchema,
    scope: shareScopeSchema,
    pageId: uuidSchema.nullable().optional(),
    expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.scope === 'page' && !data.pageId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['pageId'],
        message: 'pageId is required when scope is "page".',
      });
    }
    if (data.scope === 'book' && data.pageId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['pageId'],
        message: 'pageId must be omitted when scope is "book".',
      });
    }
    if (data.expiresAt && Date.parse(data.expiresAt) <= Date.now()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['expiresAt'],
        message: 'expiresAt must be in the future.',
      });
    }
  });

export const shareTokenParamsSchema = z.object({
  token: z.string().min(24).max(128),
});
