/**
 * Photo Memories, vault side: find a note's cover through the metadata cache
 * and make small in-memory thumbnails. Read only: notes and images are never
 * written, nothing is fetched from the network, nothing leaves the vault.
 */
import { TFile, normalizePath } from "obsidian";
import type { App } from "obsidian";

import { COVER_PROPERTY, LruCache, applyCover, collectImages, coverPropertyLink, pickCover, resolveImagePath, thumbSize } from "src/core/photos";
import type { CoverPick, ICoverEntry } from "src/core/photos";

/** Image file in the vault for a link written in `note`, or null. */
export function resolveImageLink(app: App, note: TFile, path: string): TFile | null {
  const asFile = (f: unknown) => (f instanceof TFile ? f : null);
  return resolveImagePath<TFile>(path, note.parent?.path ?? "", {
    byPath: (p) => asFile(app.vault.getAbstractFileByPath(normalizePath(p))),
    byLink: (p) => app.metadataCache.getFirstLinkpathDest(p, note.path),
    ext: (f) => f.extension,
  });
}

/**
 * Cover of a daily note. `pending` = the metadata cache has not indexed the
 * note yet; the caller retries on the cache's "changed" / "resolved" events.
 */
export function findCover(
  app: App,
  note: TFile,
  pick: CoverPick,
  useProperty: boolean,
): ICoverEntry & { pending: boolean } {
  const cache = app.metadataCache.getFileCache(note);
  if (!cache) {
    return { cover: null, broken: false, pending: true };
  }
  const fm: unknown = cache.frontmatter;
  const prop = useProperty && fm && typeof fm === "object" ? (fm as Record<string, unknown>)[COVER_PROPERTY] : null;
  const embeds = (cache.embeds ?? []).map((e) => ({ link: e.link, offset: e.position?.start?.offset }));
  const resolve = (p: string) => resolveImageLink(app, note, p);
  const res = pickCover<TFile>({ embeds, pick, property: coverPropertyLink(prop), resolve });
  const images = collectImages<TFile>({ embeds, resolve, key: (f) => f.path }).map((f) => f.path);
  return {
    cover: res.file?.path ?? null,
    broken: res.broken,
    pending: false,
    images,
    coverSet: res.source === "property",
  };
}

/**
 * Set (`image`) or clear (null) the note's `calendar-cover`. Only on an
 * explicit button press; Obsidian's processFrontMatter changes that one key,
 * the rest of the front matter and the body stay as they are.
 */
export async function setDayCover(app: App, note: TFile, image: TFile | null): Promise<void> {
  await app.fileManager.processFrontMatter(note, (fm: Record<string, unknown>) => {
    applyCover(fm, image ? image.path : null);
  });
}

/**
 * Downscaled copies of images as blob: URLs, kept in memory only (bounded
 * LRU, revoked on eviction / clear). CSS scaling alone would keep every
 * full-size photo decoded in memory. Falls back to the vault resource URL
 * where OffscreenCanvas / createImageBitmap is missing or decoding fails.
 */
export class ThumbnailStore {
  private cache = new LruCache<string>(120, (_k, url) => URL.revokeObjectURL(url));

  constructor(private readonly app: App) {}

  private key(file: TFile, target: number): string {
    return `${file.path}\u0000${file.stat.mtime}\u0000${file.stat.size}\u0000${target}`;
  }

  /** Ready URL without loading, if cached. */
  peek(file: TFile, target: number): string | undefined {
    return this.cache.get(this.key(file, target));
  }

  async get(file: TFile, target: number): Promise<string> {
    const key = this.key(file, target);
    const hit = this.cache.get(key);
    if (hit) return hit;
    const url = await this.make(file, target);
    if (!url) return this.app.vault.getResourcePath(file);
    this.cache.set(key, url);
    return url;
  }

  /** Forget thumbnails of a path (image modified, renamed or deleted). */
  drop(path: string): void {
    this.cache.deleteWhere((k) => k.startsWith(`${path}\u0000`));
  }

  clear(): void {
    this.cache.clear();
  }

  private async make(file: TFile, target: number): Promise<string | null> {
    if (typeof OffscreenCanvas === "undefined" || typeof createImageBitmap === "undefined") {
      return null;
    }
    let bitmap: ImageBitmap | null = null;
    try {
      const data = await this.app.vault.readBinary(file);
      bitmap = await createImageBitmap(new Blob([data]));
      const size = thumbSize(bitmap.width, bitmap.height, target);
      if (!size.w) return null;
      const canvas = new OffscreenCanvas(size.w, size.h);
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bitmap, 0, 0, size.w, size.h);
      const blob = await canvas.convertToBlob({ type: "image/webp", quality: 0.85 });
      return URL.createObjectURL(blob);
    } catch {
      return null;
    } finally {
      bitmap?.close();
    }
  }
}
