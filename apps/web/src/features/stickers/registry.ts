import { useEffect, useState } from 'react';
import type { StickerRef } from '@scrapbook/shared';

export interface StickerPack {
  id: string;
  label: string;
  category: string;
  subCategory: string | null;
  version: number;
  defaultWidth: number;
  items: StickerRef[];
}

export interface PackCategoryGroup {
  id: string;
  label: string;
  packs: StickerPack[];
}

export const PACK_IDS = [
  'cds',
  'cameras',
  'flowers',
  'scraps',
  'alphabets',
  'christmas',
  'jk',
  'coffee',
  'songs',
] as const;

export const PACK_DEFAULTS: Record<string, number> = {
  cds: 32,
  cameras: 48,
  flowers: 26,
  scraps: 22,
  alphabets: 14,
  christmas: 34,
  jk: 40,
  coffee: 22,
  songs: 34,
  moons: 26,
  pages: 22,
  vintagestamps: 26,
  'songs-back-frame-songs': 34,
  accessories: 26,
  artists: 26,
  'artists/taylor': 26,
  cascets: 26,
  'id-cards': 26,
  'meme-pack': 26,
};

const PREFIX_TO_PACK: Record<string, string> = {
  cd: 'cds',
  cam: 'cameras',
  flower: 'flowers',
  scrap: 'scraps',
  abc: 'alphabets',
  xmas: 'christmas',
  jk: 'jk',
  cof: 'coffee',
  song: 'songs',
  moon: 'moons',
  moons: 'moons',
  page: 'pages',
  stamp: 'vintagestamps',
  acc: 'accessories',
  artist: 'artists',
  artists: 'artists',
  taylor: 'artists/taylor',
  cascet: 'cascets',
  id: 'id-cards',
  meme: 'meme-pack',
};

interface IndexEntry {
  id: string;
  label: string;
  category?: string;
  subCategory?: string | null;
  manifest: string;
}

interface ManifestPayload {
  id?: string;
  label?: string;
  category?: string;
  subCategory?: string | null;
  version?: number;
  defaultWidth?: number;
  items: (StickerRef & { w?: number })[];
}

let cache: StickerPack[] | null = null;
let loading: Promise<StickerPack[]> | null = null;
const listeners = new Set<(packs: StickerPack[]) => void>();

/** Normalizes any sticker image path so it always resolves under `/packs/`. */
export function stickerUrl(src?: string): string {
  if (!src) return '';
  const clean = src.replace(/^\/+/, '');
  return clean.startsWith('packs/') ? `/${clean}` : `/packs/${clean}`;
}

/** Resolves the pack directory name for a sticker ID prefix (e.g. `cam-01` -> `cameras`). */
export function packIdForSticker(stickerId?: string): string {
  if (!stickerId) return 'flowers';
  if (stickerId.startsWith('artists-taylor-')) return 'artists/taylor';
  const prefix = stickerId.split('-')[0] ?? '';
  return PREFIX_TO_PACK[prefix] ?? 'flowers';
}

/** Fallback image path derived purely from sticker ID before manifests finish loading. */
export function stickerSrcFallback(stickerId?: string): string {
  if (!stickerId) return '';
  const packId = packIdForSticker(stickerId);
  const ext = packId === 'artists/taylor' ? 'png' : 'webp';
  return `/packs/${packId}/${stickerId}.${ext}`;
}

/** Computes initial sticker width (% of page): manifest `w` wins, then tall strips (> 2.5) get 8%, else pack default. */
export function stickerStartWidth(sticker: StickerRef & { w?: number }, packId: string): number {
  const explicit = sticker.w ?? sticker.width;
  if (explicit != null) return explicit;
  const parts = String(sticker.aspect ?? '1:1').split(':').map(Number);
  const ratio = parts.length === 2 && parts[0] > 0 ? parts[1] / parts[0] : 1;
  if (ratio > 2.5) return 8;
  const topCategory = packId.split('/')[0];
  return PACK_DEFAULTS[packId] ?? PACK_DEFAULTS[topCategory] ?? 26;
}

async function fetchManifest(entry: IndexEntry): Promise<StickerPack> {
  const clean = entry.manifest.replace(/^\/+/, '');
  const url = clean.startsWith('packs/') ? `/${clean}` : `/packs/${clean}`;
  const response = await fetch(url);
  const contentType = response.headers.get('content-type') ?? '';
  const text = await response.text();

  if (
    !response.ok ||
    !contentType.includes('application/json') ||
    text.trimStart().startsWith('<')
  ) {
    throw new Error(`Invalid manifest at ${url} (${response.status})`);
  }

  const data = JSON.parse(text) as ManifestPayload;
  const id = data.id ?? entry.id;
  const category = data.category ?? entry.category ?? id.split('/')[0];
  const subCategory =
    data.subCategory ??
    entry.subCategory ??
    (id.includes('/') ? id.split('/').slice(1).join('/') : null);

  return {
    id,
    label: data.label ?? entry.label,
    category,
    subCategory,
    version: data.version ?? 1,
    defaultWidth: data.defaultWidth ?? PACK_DEFAULTS[id] ?? PACK_DEFAULTS[category] ?? 26,
    items: (data.items ?? []).map(item => ({
      ...item,
      packId: item.packId ?? id,
      width: item.width ?? item.w,
    })),
  };
}

/** Loads flat pack manifests plus any nested packs (like `artists/<name>`) from `/packs/index.json`. */
export function loadStickerPacks(): Promise<StickerPack[]> {
  if (cache) return Promise.resolve(cache);
  if (loading) return loading;

  const baseEntries: IndexEntry[] = PACK_IDS.map(id => ({
    id,
    label: id,
    category: id,
    subCategory: null,
    manifest: `${id}/manifest.json`,
  }));

  loading = (async () => {
    const entriesById = new Map<string, IndexEntry>();

    try {
      const idxRes = await fetch('/packs/index.json');
      const idxType = idxRes.headers.get('content-type') ?? '';
      const idxText = await idxRes.text();
      if (idxRes.ok && idxType.includes('application/json') && !idxText.trimStart().startsWith('<')) {
        const idxJson = JSON.parse(idxText) as { packs?: IndexEntry[] };
        if (Array.isArray(idxJson.packs) && idxJson.packs.length > 0) {
          for (const entry of idxJson.packs) {
            if (!entry?.id || !entry?.manifest) continue;
            entriesById.set(entry.id, entry);
          }
        }
      }
    } catch (err) {
      console.warn('[stickers] index.json fallback:', err);
    }

    // Fall back only to verified core packs when index.json is unavailable or empty.
    if (entriesById.size === 0) {
      for (const entry of baseEntries) {
        entriesById.set(entry.id, entry);
      }
    }

    const results = await Promise.allSettled(
      Array.from(entriesById.values()).map(fetchManifest),
    );

    const packs: StickerPack[] = [];
    for (const res of results) {
      if (res.status === 'fulfilled') packs.push(res.value);
      else console.warn('[stickers]', res.reason);
    }

    if (packs.length > 0) {
      cache = packs;
      listeners.forEach(notify => notify(packs));
    } else {
      loading = null;
    }
    return packs;
  })();

  return loading;
}

/** Groups packs by top-level category so `artists/<name>` subfolders appear under `artists`. */
export function groupPacksByCategory(packs: StickerPack[]): PackCategoryGroup[] {
  const map = new Map<string, StickerPack[]>();
  for (const pack of packs) {
    const key = pack.category || pack.id.split('/')[0];
    const list = map.get(key) ?? [];
    list.push(pack);
    map.set(key, list);
  }

  return Array.from(map.entries()).map(([id, grouped]) => ({
    id,
    label:
      grouped.length === 1 && !grouped[0].subCategory
        ? grouped[0].label
        : id.replace(/[-_]+/g, ' '),
    packs: grouped.sort((a, b) => a.label.localeCompare(b.label)),
  }));
}

/** Finds a loaded sticker reference by ID across all cached packs. */
export function findSticker(id?: string): StickerRef | undefined {
  if (!id || !cache) return undefined;
  for (const pack of cache) {
    const match = pack.items.find(item => item.id === id);
    if (match) return match;
  }
  return undefined;
}

/** React hook returning loaded sticker packs once manifests resolve. */
export function useStickerPacks(): StickerPack[] {
  const [packs, setPacks] = useState<StickerPack[]>(cache ?? []);
  useEffect(() => {
    if (cache) {
      setPacks(cache);
      return;
    }
    const listener = (next: StickerPack[]) => setPacks(next);
    listeners.add(listener);
    void loadStickerPacks();
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return packs;
}
