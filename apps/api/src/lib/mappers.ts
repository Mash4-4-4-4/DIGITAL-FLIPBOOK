import type {
  ApiItemKind,
  ApiShareScope,
  BookDto,
  CoverConfigDto,
  ItemDto,
  MediaAssetDto,
  PageDto,
  ProfileDto,
  ShareLinkDto,
} from '@scrapbook/shared';

export interface ProfileRow {
  id: string;
  display_name: string;
  avatar_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface BookRow {
  id: string;
  owner_id: string;
  title: string;
  theme_index: number;
  cover_config: CoverConfigDto | null;
  created_at: string;
  updated_at: string;
}

export interface PageRow {
  id: string;
  book_id: string;
  page_number: number;
  background_style: string;
  created_at: string;
  updated_at: string;
}

export interface MediaAssetRow {
  id: string;
  owner_id: string;
  storage_path: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
}

export interface ItemRow {
  id: string;
  book_id: string;
  page_id: string;
  kind: ApiItemKind;
  sticker_id: string | null;
  media_id: string | null;
  pair_media_id: string | null;
  pair_type: string | null;
  x: number | string;
  y: number | string;
  w: number | string;
  angle: number | string;
  z_order: number | string;
  label: string | null;
  note: string | null;
  note_hidden: boolean;
  version: number;
  created_at: string;
  updated_at: string;
  pages?: { page_number: number } | { page_number: number }[] | null;
}

export interface ShareLinkRow {
  id: string;
  token: string;
  book_id: string;
  page_id: string | null;
  scope: ApiShareScope;
  is_active: boolean;
  expires_at: string | null;
  created_by: string;
  created_at: string;
}

export function mapProfile(row: ProfileRow, email: string | null): ProfileDto {
  return {
    id: row.id,
    email,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapBook(row: BookRow): BookDto {
  const config = row.cover_config ?? {};
  const tagline = typeof config.tagline === 'string' ? config.tagline : 'Tap to open';
  const coverColor = typeof config.coverColor === 'string' ? config.coverColor : undefined;
  return {
    id: row.id,
    ownerId: row.owner_id,
    title: row.title,
    tagline,
    themeIndex: row.theme_index,
    ...(coverColor ? { coverColor } : {}),
    coverConfig: config,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapPage(row: PageRow): PageDto {
  return {
    id: row.id,
    bookId: row.book_id,
    pageNumber: row.page_number,
    backgroundStyle: row.background_style,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapMediaAsset(row: MediaAssetRow): MediaAssetDto {
  return {
    id: row.id,
    ownerId: row.owner_id,
    storagePath: row.storage_path,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    createdAt: row.created_at,
  };
}

export function mapItem(row: ItemRow, pageNumberOverride?: number, mediaMimeById?: Map<string, string>): ItemDto {
  const joinedPage = Array.isArray(row.pages) ? row.pages[0]?.page_number : row.pages?.page_number;
  const pageNumber = pageNumberOverride ?? joinedPage ?? 1;
  const zOrder = Number(row.z_order);
  const mediaType = row.media_id ? mediaMimeById?.get(row.media_id) : undefined;
  return {
    id: row.id,
    bookId: row.book_id,
    pageId: row.page_id,
    page: pageNumber,
    kind: row.kind,
    stickerId: row.sticker_id,
    mediaId: row.media_id,
    ...(mediaType ? { mediaType } : {}),
    pairMediaId: row.pair_media_id,
    pairType: row.pair_type,
    x: Number(row.x),
    y: Number(row.y),
    w: Number(row.w),
    angle: Number(row.angle),
    zOrder,
    order: zOrder,
    label: row.label,
    note: row.note,
    noteHidden: row.note_hidden,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapShareLink(row: ShareLinkRow, publicWebUrl?: string): ShareLinkDto {
  return {
    id: row.id,
    token: row.token,
    bookId: row.book_id,
    pageId: row.page_id,
    scope: row.scope,
    isActive: row.is_active,
    expiresAt: row.expires_at,
    createdBy: row.created_by,
    createdAt: row.created_at,
    ...(publicWebUrl ? { url: `${publicWebUrl}/share/${row.token}` } : {}),
  };
}
