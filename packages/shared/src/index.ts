export type Id = string;

export interface Book {
  id: Id;
  ownerId?: Id;
  title: string;
  tagline: string;
  themeIndex: number;
  coverColor?: string;
  coverPhotoId?: Id;
  coverWallId?: Id;
  updatedAt: number;
}

export interface Item {
  id: Id;
  bookId: Id;
  page: number;
  kind: 'media' | 'sticker';
  mediaId?: Id;
  mediaType?: string;
  stickerId?: string;
  pairMediaId?: Id;
  pairType?: string;
  label?: string;
  note?: string;
  noteAt?: number;
  noteHidden?: boolean;
  x: number;
  y: number;
  w: number;
  angle: number;
  order: number;
}

export interface StickerRef {
  id: string;
  label: string;
  packId: string;
  src: string;
  aspect: number;
  screen?: readonly [x: number, y: number, width: number, height: number];
  width?: number;
}

export type ShareScope = 'book' | 'page' | 'memory';
export interface ShareLink {
  token: string;
  scope: ShareScope;
  bookId: Id;
  page?: number;
  itemId?: Id;
  createdAt: number;
  revokedAt?: number;
}

export interface ApiErrorDto {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface AuthDto {
  email: string;
  password: string;
}

export interface BookResponseDto {
  book: Book;
  items: Item[];
}

// ---------------------------------------------------------------------------
// Normalized Supabase API DTOs (additive, backwards-compatible)
// ---------------------------------------------------------------------------
export type ApiItemKind = 'sticker' | 'image' | 'video' | 'audio' | 'note';
export type ApiShareScope = 'book' | 'page';

export interface ProfileDto {
  id: Id;
  email: string | null;
  displayName: string;
  avatarUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CoverConfigDto {
  tagline?: string;
  coverColor?: string;
  coverPhotoId?: Id | null;
  coverWallId?: Id | null;
  [key: string]: unknown;
}

export interface BookDto {
  id: Id;
  ownerId: Id;
  title: string;
  tagline: string;
  themeIndex: number;
  coverColor?: string;
  coverConfig: CoverConfigDto;
  createdAt: string;
  updatedAt: string;
}

export interface PageDto {
  id: Id;
  bookId: Id;
  pageNumber: number;
  backgroundStyle: string;
  createdAt: string;
  updatedAt: string;
}

export interface MediaAssetDto {
  id: Id;
  ownerId: Id;
  storagePath: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

export interface ItemDto {
  id: Id;
  bookId: Id;
  pageId: Id;
  page: number;
  kind: ApiItemKind;
  stickerId: string | null;
  mediaId: Id | null;
  mediaType?: string;
  pairMediaId: Id | null;
  pairType: string | null;
  x: number;
  y: number;
  w: number;
  angle: number;
  zOrder: number;
  order: number;
  label: string | null;
  note: string | null;
  noteHidden: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ShareLinkDto {
  id: Id;
  token: string;
  bookId: Id;
  pageId: Id | null;
  scope: ApiShareScope;
  isActive: boolean;
  expiresAt: string | null;
  createdBy: Id;
  createdAt: string;
  url?: string;
}

export interface PublicShareResponseDto {
  book: BookDto;
  items: ItemDto[];
  page?: PageDto;
}
