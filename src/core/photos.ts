/**
 * Photo Memories: picking a day's cover image and the small caches around it.
 * Pure logic, no Obsidian imports: link resolution is passed in by src/io/photos.ts.
 */

export const IMAGE_EXTENSIONS = ["webp", "png", "jpg", "jpeg", "gif"] as const;

/** Front matter property with a manual cover; wins over the automatic choice. */
export const COVER_PROPERTY = "calendar-cover";

export type CoverPick = "first" | "last";
export const COVER_PICKS: readonly CoverPick[] = ["first", "last"];

export function extOf(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

export function isImageExtension(ext: string | null | undefined): boolean {
  return !!ext && (IMAGE_EXTENSIONS as readonly string[]).includes(ext.toLowerCase());
}

/** Web, data:, file:, app: and protocol-relative links: never loaded (no network, nothing outside the vault). */
export function isExternalLink(link: string): boolean {
  const s = link.trim();
  return /^[a-z][a-z0-9+.-]*:/i.test(s) || s.startsWith("//") || s.startsWith("\\\\");
}

/**
 * Target path of an embed, without what follows "|" (size "300", "300x200"
 * or a caption) or "#" (heading / block). Obsidian's cache already splits
 * "|" off wiki embeds; doing it again keeps `calendar-cover` values such as
 * "[[photo.webp|300]]" right. Markdown targets may be URL-encoded
 * ("my%20photo.png"), wrapped in <...> or followed by a "title".
 */
export function embedLinkPath(raw: string): string {
  let s = raw.trim();
  const md = /^!?\[[^\]]*\]\((.+)\)$/.exec(s);
  if (md) {
    s = md[1].trim();
  } else {
    if (s.startsWith("!")) s = s.slice(1);
    if (s.startsWith("[[") && s.endsWith("]]")) s = s.slice(2, -2);
  }
  s = s.replace(/\s+"[^"]*"$/, "");
  if (s.startsWith("<") && s.endsWith(">")) s = s.slice(1, -1);
  const bar = s.indexOf("|");
  if (bar >= 0) s = s.slice(0, bar);
  const hash = s.indexOf("#");
  if (hash >= 0) s = s.slice(0, hash);
  if (/%[0-9a-f]{2}/i.test(s)) {
    try {
      s = decodeURIComponent(s);
    } catch {
      // not valid percent-encoding: keep the text as written
    }
  }
  return s.trim();
}

/**
 * Vault path of "./x" / "../x" relative to the note's folder. Null when the
 * link is not relative or climbs above the vault root (never outside the vault).
 */
export function resolveRelative(noteFolder: string, link: string): string | null {
  if (!link.startsWith("./") && !link.startsWith("../")) return null;
  const parts = noteFolder.split("/").filter((p) => p && p !== "/");
  for (const seg of link.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      if (!parts.length) return null;
      parts.pop();
      continue;
    }
    parts.push(seg);
  }
  return parts.length ? parts.join("/") : null;
}

/**
 * Image a link points to, via injected vault lookups: "./" and "../" are
 * relative to the note's folder, anything else goes through Obsidian's link
 * resolution (shortest path, attachments moved, same names in other
 * folders), then an exact vault path. Only images are returned.
 */
export function resolveImagePath<T>(
  path: string,
  noteFolder: string,
  lookup: { byPath: (p: string) => T | null; byLink: (p: string) => T | null; ext: (f: T) => string },
): T | null {
  const rel = resolveRelative(noteFolder, path);
  const found = (rel ? lookup.byPath(rel) : null) ?? lookup.byLink(path) ?? lookup.byPath(path);
  return found && isImageExtension(lookup.ext(found)) ? found : null;
}

/** Link from a `calendar-cover` value: a path, [[wiki]], ![[embed|300]], ![](md) or a one-item list. */
export function coverPropertyLink(value: unknown): string | null {
  const v: unknown = Array.isArray(value) ? (value as unknown[])[0] : value;
  if (typeof v !== "string" || v.length > 1024) return null;
  const p = embedLinkPath(v);
  return p ? p : null;
}

export interface IEmbedRef {
  link: string;
  /** Position in the note (cache `position.start.offset`), used for order. */
  offset?: number;
}

export interface ICoverResult<T> {
  file: T | null;
  source: "property" | "embed" | null;
  /** An image link checked before the chosen one did not resolve (a new file may fix it). */
  broken: boolean;
}

/**
 * Cover of a note: the `calendar-cover` property when it resolves to an
 * image, else the first / last embedded image. `resolve` maps a link path
 * to a vault image (or null: missing / not an image).
 */
export function pickCover<T>(opts: {
  embeds: readonly IEmbedRef[] | null | undefined;
  pick: CoverPick;
  property?: string | null;
  resolve: (path: string) => T | null;
}): ICoverResult<T> {
  let broken = false;
  const tryLink = (raw: string): T | null => {
    if (isExternalLink(raw)) return null;
    const path = embedLinkPath(raw);
    if (!path || isExternalLink(path) || !isImageExtension(extOf(path))) return null;
    const file = opts.resolve(path);
    if (!file) broken = true;
    return file;
  };
  if (opts.property) {
    const file = tryLink(opts.property);
    if (file) return { file, source: "property", broken };
  }
  const list = (opts.embeds ?? [])
    .map((e, i) => ({ e, i }))
    .sort((a, b) => (a.e.offset ?? a.i) - (b.e.offset ?? b.i) || a.i - b.i)
    .map((x) => x.e);
  if (opts.pick === "last") list.reverse();
  for (const e of list) {
    const file = tryLink(e.link);
    if (file) return { file, source: "embed", broken };
  }
  return { file: null, source: null, broken };
}

export interface ICoverEntry {
  /** Vault path of the cover image, or null (no image). */
  cover: string | null;
  broken: boolean;
  /** 1.2.0 gallery: every unique image of the note, in note order. */
  images?: string[];
  /** `calendar-cover` is set and resolves (the gallery offers "restore automatic"). */
  coverSet?: boolean;
}

/** Cover per daily note path. Only the visible grid is kept (see retain). */
export class CoverCache<E extends ICoverEntry = ICoverEntry> {
  private map = new Map<string, E>();

  get(notePath: string): E | undefined {
    return this.map.get(notePath);
  }

  set(notePath: string, entry: E): void {
    this.map.set(notePath, entry);
  }

  get size(): number {
    return this.map.size;
  }

  /** The note changed, was renamed or deleted. */
  invalidateNote(notePath: string): boolean {
    return this.map.delete(notePath);
  }

  /** An image appeared (create / rename target): notes with an unresolved image link may resolve now. */
  onImageAdded(): string[] {
    return this.dropWhere((e) => e.broken);
  }

  /** An image was deleted, renamed away or modified: drop the notes that show or list it. */
  onImageRemoved(imagePath: string): string[] {
    return this.dropWhere((e) => e.cover === imagePath || !!e.images?.includes(imagePath));
  }

  /** Keep only these notes (the displayed month); the rest is freed. */
  retain(notePaths: Iterable<string>): void {
    const keep = new Set(notePaths);
    for (const k of Array.from(this.map.keys())) {
      if (!keep.has(k)) this.map.delete(k);
    }
  }

  clear(): void {
    this.map.clear();
  }

  private dropWhere(pred: (e: E) => boolean): string[] {
    const out: string[] = [];
    for (const [k, e] of Array.from(this.map.entries())) {
      if (pred(e)) {
        this.map.delete(k);
        out.push(k);
      }
    }
    return out;
  }
}

/** Least-recently-used map with a size limit; `onEvict` frees what an entry holds (e.g. blob URLs). */
export class LruCache<V> {
  private map = new Map<string, V>();

  constructor(
    private readonly max: number,
    private readonly onEvict: (key: string, value: V) => void = () => undefined,
  ) {}

  get(key: string): V | undefined {
    const v = this.map.get(key);
    if (v !== undefined) {
      this.map.delete(key);
      this.map.set(key, v);
    }
    return v;
  }

  set(key: string, value: V): void {
    const old = this.map.get(key);
    if (old !== undefined) {
      this.map.delete(key);
      if (old !== value) this.onEvict(key, old);
    }
    this.map.set(key, value);
    while (this.map.size > this.max) {
      const oldest = this.map.keys().next().value as string;
      const v = this.map.get(oldest);
      this.map.delete(oldest);
      this.onEvict(oldest, v);
    }
  }

  deleteWhere(pred: (key: string) => boolean): void {
    for (const [k, v] of Array.from(this.map.entries())) {
      if (pred(k)) {
        this.map.delete(k);
        this.onEvict(k, v);
      }
    }
  }

  clear(): void {
    this.deleteWhere(() => true);
  }

  get size(): number {
    return this.map.size;
  }
}

/** Token for async work: a result whose token is no longer current is dropped (fast month flipping). */
export class Generation {
  private n = 0;

  next(): number {
    return ++this.n;
  }

  isCurrent(token: number): boolean {
    return token === this.n;
  }
}

/** Runs at most `limit` jobs at once; `cancelPending` drops jobs not started yet. */
export class TaskQueue {
  private running = 0;
  private pending: Array<() => Promise<void>> = [];

  constructor(private readonly limit: number) {}

  push(job: () => Promise<void>): void {
    this.pending.push(job);
    this.pump();
  }

  cancelPending(): void {
    this.pending = [];
  }

  get active(): number {
    return this.running;
  }

  get queued(): number {
    return this.pending.length;
  }

  private pump(): void {
    while (this.running < this.limit && this.pending.length) {
      const job = this.pending.shift();
      this.running++;
      void job()
        .catch(() => undefined)
        .finally(() => {
          this.running--;
          this.pump();
        });
    }
  }
}

/** Thumbnail width in device pixels for a cell, in 128px steps between 256 and 1024. */
export function thumbTarget(cellCssPx: number, dpr: number): number {
  const px = Math.ceil((Math.max(1, cellCssPx) * Math.max(1, dpr || 1)) / 128) * 128;
  return Math.min(1024, Math.max(256, px));
}

/** Scaled size so the shorter side is `target` (never upscaled, long side capped at 3×target). */
export function thumbSize(w: number, h: number, target: number): { w: number; h: number } {
  if (w <= 0 || h <= 0) return { w: 0, h: 0 };
  let scale = Math.min(1, target / Math.min(w, h));
  if (Math.max(w, h) * scale > target * 3) scale = (target * 3) / Math.max(w, h);
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) };
}

/**
 * Every unique local image embedded in a note, in note order (gallery).
 * Same rules as pickCover: `|size` / captions / "#" stripped, relative
 * paths, no external links, supported formats only; duplicates (the same
 * file embedded twice, even via different link texts) are listed once.
 */
export function collectImages<T>(opts: {
  embeds: readonly IEmbedRef[] | null | undefined;
  resolve: (path: string) => T | null;
  key: (file: T) => string;
}): T[] {
  const list = (opts.embeds ?? [])
    .map((e, i) => ({ e, i }))
    .sort((a, b) => (a.e.offset ?? a.i) - (b.e.offset ?? b.i) || a.i - b.i);
  const seen = new Set<string>();
  const out: T[] = [];
  for (const { e } of list) {
    if (isExternalLink(e.link)) continue;
    const path = embedLinkPath(e.link);
    if (!path || isExternalLink(path) || !isImageExtension(extOf(path))) continue;
    const file = opts.resolve(path);
    if (!file) continue;
    const k = opts.key(file);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(file);
  }
  return out;
}

/** Gallery index after a step, wrapping around both ends. */
export function galleryStep(index: number, delta: number, count: number): number {
  if (count <= 0) return 0;
  return (((index + delta) % count) + count) % count;
}

/** Automatic cover among the gallery images (first / last), as without `calendar-cover`. */
export function autoCover<T>(images: readonly T[], pick: CoverPick): T | null {
  if (!images.length) return null;
  return pick === "last" ? images[images.length - 1] : images[0];
}

/**
 * Value written to `calendar-cover` for a vault image: a wikilink to the full
 * path (Obsidian keeps it right when the file is renamed). A path with
 * characters that cannot sit inside [[...]] is stored as a plain path.
 * Both forms are read back by coverPropertyLink.
 */
export function coverValue(imagePath: string): string {
  return /[[\]|#^]/.test(imagePath) ? imagePath : `[[${imagePath}]]`;
}

/**
 * Change only `calendar-cover` in a front matter object (the callback of
 * fileManager.processFrontMatter); `null` removes it. Other keys untouched.
 */
export function applyCover(frontmatter: Record<string, unknown>, imagePath: string | null): void {
  if (imagePath === null) {
    delete frontmatter[COVER_PROPERTY];
  } else {
    frontmatter[COVER_PROPERTY] = coverValue(imagePath);
  }
}

/** Neighbour-month dimming in percent, clamped to 0..90 (missing / invalid: 65). */
export const DIM_DEFAULT = 65;
export const DIM_MAX = 90;
export function clampDim(v: unknown): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return DIM_DEFAULT;
  return Math.min(DIM_MAX, Math.max(0, Math.round(v)));
}

/** CSS opacity of the overlay that fades neighbour-month days ("0.65"). */
export function dimOpacity(percent: unknown): string {
  return String(clampDim(percent) / 100);
}
