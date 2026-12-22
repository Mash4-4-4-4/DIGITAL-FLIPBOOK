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
export interface ShareLink { token: string; scope: ShareScope; bookId: Id; page?: number; itemId?: Id; createdAt: number; revokedAt?: number; }
export interface ApiErrorDto { error: { code: string; message: string }; }
export interface AuthDto { email: string; password: string; }
export interface BookResponseDto { book: Book; items: Item[]; }
