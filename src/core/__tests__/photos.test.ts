import {
  CoverCache,
  Generation,
  LruCache,
  TaskQueue,
  coverPropertyLink,
  embedLinkPath,
  isExternalLink,
  isImageExtension,
  pickCover,
  resolveImagePath,
  resolveRelative,
  thumbSize,
  thumbTarget,
} from "../photos";
import type { CoverPick, IEmbedRef } from "../photos";

/** Tiny vault: lookups behave like Obsidian's (exact path, link by name / path suffix, shortest first). */
function vault(paths: string[]) {
  const byPath = (p: string) => (paths.includes(p) ? p : null);
  const byLink = (noteFolder: string) => (link: string) => {
    const hits = paths.filter((p) => p === link || p.endsWith(`/${link}`));
    if (!hits.length) return null;
    const local = hits.find((p) => p === (noteFolder ? `${noteFolder}/${link}` : link));
    return local ?? hits.sort((a, b) => a.length - b.length)[0];
  };
  return (notePath: string) => {
    const folder = notePath.includes("/") ? notePath.slice(0, notePath.lastIndexOf("/")) : "";
    return (link: string) =>
      resolveImagePath<string>(link, folder, {
        byPath,
        byLink: byLink(folder),
        ext: (f) => f.slice(f.lastIndexOf(".") + 1),
      });
  };
}

/**
 * What a note's cache `embeds` looks like. Obsidian already splits "|..."
 * off wiki embeds; here the raw text is kept on purpose (worst case), so the
 * plugin's own splitting is tested too.
 */
function embedsOf(md: string): IEmbedRef[] {
  const out: IEmbedRef[] = [];
  const re = /!\[\[([^\]]+)\]\]|!\[[^\]]*\]\(([^)]+)\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(md))) out.push({ link: m[1] ?? m[2], offset: m.index });
  return out;
}

const files = [
  "Attachments/photo.webp",
  "Attachments/photo.png",
  "Attachments/photo.jpg",
  "Attachments/My Photo (1) — ёж.jpeg",
  "Media/Images/photo.jpg",
  "Daily/2026/beach.gif",
  "Daily/2026/notes.pdf",
  "Archive/Other/photo.webp",
  "pic.svg",
];
const resolverFor = vault(files);
const NOTE = "Daily/2026/2026-12-01.md";

function cover(md: string, pick: CoverPick = "first", property?: unknown, note = NOTE) {
  return pickCover({
    embeds: embedsOf(md),
    pick,
    property: coverPropertyLink(property),
    resolve: resolverFor(note),
  });
}

describe("embed syntax with | parameters", () => {
  it.each([
    ["photo.webp|300", "photo.webp"],
    ["photo.webp|300x200", "photo.webp"],
    ["Attachments/photo.png|500", "Attachments/photo.png"],
    ["photo.jpg|Описание", "photo.jpg"],
    ["photo.jpg|Описание с | чертой", "photo.jpg"],
    ["![[photo.webp|300]]", "photo.webp"],
    ["[[Attachments/photo.png|500]]", "Attachments/photo.png"],
    ["photo.webp#section", "photo.webp"],
    ["![d](../Images/photo.jpg)", "../Images/photo.jpg"],
    ["My%20Photo.png", "My Photo.png"],
    ["<My Photo.png>", "My Photo.png"],
    ['photo.jpg "Title"', "photo.jpg"],
    ["%E0%A4%A", "%E0%A4%A"], // broken encoding kept as is
  ])("%j -> %j", (raw, expected) => {
    expect(embedLinkPath(raw)).toBe(expected);
  });

  it("each wiki variant resolves to the image without its size / caption", () => {
    expect(cover("![[photo.webp|300]]").file).toBe("Attachments/photo.webp");
    expect(cover("![[photo.webp|300x200]]").file).toBe("Attachments/photo.webp");
    expect(cover("![[Attachments/photo.png|500]]").file).toBe("Attachments/photo.png");
    expect(cover("![[photo.jpg|Описание]]").file).toBe("Attachments/photo.jpg");
    expect(cover("![[photo.webp]]").file).toBe("Attachments/photo.webp");
  });

  it("cache-shaped links (Obsidian already split the |) work the same", () => {
    const res = pickCover({
      embeds: [{ link: "photo.webp", offset: 0 }],
      pick: "first",
      resolve: resolverFor(NOTE),
    });
    expect(res.file).toBe("Attachments/photo.webp");
  });
});

describe("markdown embeds, folders and relative paths", () => {
  it("markdown image", () => {
    expect(cover("![description](photo.jpg)").file).toBe("Attachments/photo.jpg");
  });
  it("relative to the note folder", () => {
    expect(cover("![d](../../Media/Images/photo.jpg)").file).toBe("Media/Images/photo.jpg");
    expect(cover("![d](./beach.gif)").file).toBe("Daily/2026/beach.gif");
    expect(cover("![d](../Media/Images/photo.jpg)", "first", undefined, "Daily/2026-12-01.md").file).toBe("Media/Images/photo.jpg");
  });
  it("never climbs out of the vault", () => {
    expect(resolveRelative("Daily", "../../etc/passwd.png")).toBeNull();
    expect(cover("![d](../../../x/photo.jpg)").file).toBeNull();
  });
  it("spaces, special characters, encoded names", () => {
    expect(cover("![[My Photo (1) — ёж.jpeg|200]]").file).toBe("Attachments/My Photo (1) — ёж.jpeg");
    expect(cover("![x](Attachments/My%20Photo%20%281%29%20%E2%80%94%20%D1%91%D0%B6.jpeg)").file).toBe(
      "Attachments/My Photo (1) — ёж.jpeg",
    );
  });
  it("same file name in several folders: full path picks the exact one", () => {
    expect(cover("![[Other/photo.webp]]").file).toBe("Archive/Other/photo.webp");
    expect(cover("![[Archive/Other/photo.webp|300]]").file).toBe("Archive/Other/photo.webp");
  });
});

describe("pickCover", () => {
  const md = "text ![[photo.png]] more ![](Media/Images/photo.jpg) end ![[photo.webp|100]]";
  it("first / last by position", () => {
    expect(cover(md, "first").file).toBe("Attachments/photo.png");
    expect(cover(md, "last").file).toBe("Attachments/photo.webp");
  });
  it("order comes from offsets, not array order", () => {
    const res = pickCover({
      embeds: [
        { link: "photo.webp", offset: 50 },
        { link: "photo.png", offset: 5 },
      ],
      pick: "first",
      resolve: resolverFor(NOTE),
    });
    expect(res.file).toBe("Attachments/photo.png");
  });
  it("calendar-cover property wins", () => {
    const res = cover(md, "first", "Attachments/photo.jpg");
    expect(res).toMatchObject({ file: "Attachments/photo.jpg", source: "property" });
    expect(cover(md, "first", "[[photo.webp|300]]").file).toBe("Attachments/photo.webp");
    expect(cover(md, "first", ["Media/Images/photo.jpg"]).file).toBe("Media/Images/photo.jpg");
  });
  it("missing or invalid calendar-cover falls back to embeds", () => {
    const res = cover(md, "first", "Attachments/missing.webp");
    expect(res).toMatchObject({ file: "Attachments/photo.png", source: "embed", broken: true });
    expect(cover(md, "first", 42).file).toBe("Attachments/photo.png");
    expect(cover(md, "first", "notes.pdf").file).toBe("Attachments/photo.png");
  });
  it("no images, no note content, nothing to show", () => {
    expect(cover("just text")).toEqual({ file: null, source: null, broken: false });
    expect(pickCover({ embeds: undefined, pick: "first", resolve: () => "x" }).file).toBeNull();
  });
  it("broken links and unsupported formats are skipped", () => {
    const res = cover("![[gone.png]] ![[notes.pdf]] ![[pic.svg]] ![[Note]] ![[beach.gif]]");
    expect(res).toMatchObject({ file: "Daily/2026/beach.gif", broken: true });
  });
  it("external images are never used", () => {
    expect(cover("![](https://example.com/a.png) ![](data:image/png;base64,AAA) ![](file:///C:/a.jpg)").file).toBeNull();
    expect(isExternalLink("//cdn/x.png")).toBe(true);
    expect(isExternalLink("Attachments/x.png")).toBe(false);
  });
  it("supported formats", () => {
    expect(["webp", "png", "jpg", "jpeg", "gif", "JPG"].every(isImageExtension)).toBe(true);
    expect(["svg", "pdf", "bmp", "", null].some((e) => isImageExtension(e))).toBe(false);
  });
});

describe("CoverCache invalidation", () => {
  const make = () => {
    const c = new CoverCache();
    c.set("D/1.md", { cover: "A/x.png", broken: false });
    c.set("D/2.md", { cover: null, broken: true });
    c.set("D/3.md", { cover: "A/y.png", broken: false });
    return c;
  };
  it("note change drops only that note", () => {
    const c = make();
    expect(c.invalidateNote("D/1.md")).toBe(true);
    expect(c.size).toBe(2);
  });
  it("new image retries only notes with unresolved links", () => {
    const c = make();
    expect(c.onImageAdded()).toEqual(["D/2.md"]);
    expect(c.get("D/1.md")).toBeDefined();
  });
  it("deleted / renamed / modified image drops the notes showing it", () => {
    const c = make();
    expect(c.onImageRemoved("A/y.png")).toEqual(["D/3.md"]);
    expect(c.size).toBe(2);
  });
  it("month change keeps only the visible notes", () => {
    const c = make();
    c.retain(["D/3.md"]);
    expect(c.size).toBe(1);
  });
});

describe("LruCache", () => {
  it("evicts least recently used and frees it", () => {
    const freed: string[] = [];
    const c = new LruCache<string>(2, (k) => freed.push(k));
    c.set("a", "1");
    c.set("b", "2");
    c.get("a");
    c.set("c", "3");
    expect(freed).toEqual(["b"]);
    c.deleteWhere((k) => k === "a");
    c.clear();
    expect(freed).toEqual(["b", "a", "c"]);
    expect(c.size).toBe(0);
  });
});

describe("stale async results", () => {
  it("only the latest generation is current", () => {
    const g = new Generation();
    const t1 = g.next();
    const t2 = g.next();
    expect(g.isCurrent(t1)).toBe(false);
    expect(g.isCurrent(t2)).toBe(true);
  });

  it("fast month flipping: results of the old month are dropped", async () => {
    const g = new Generation();
    const shown: string[] = [];
    const load = async (month: string) => {
      const token = g.next();
      await new Promise((r) => setTimeout(r, month === "Jan" ? 20 : 1));
      if (g.isCurrent(token)) shown.push(month);
    };
    await Promise.all([load("Jan"), load("Feb")]);
    expect(shown).toEqual(["Feb"]);
  });
});

describe("TaskQueue", () => {
  it("never runs more than the limit; cancelPending drops queued jobs", async () => {
    const q = new TaskQueue(2);
    let running = 0;
    let peak = 0;
    let done = 0;
    const job = () => async () => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
      done++;
    };
    for (let i = 0; i < 6; i++) q.push(job());
    expect(q.active).toBe(2);
    await new Promise((r) => setTimeout(r, 8));
    q.cancelPending();
    await new Promise((r) => setTimeout(r, 30));
    expect(peak).toBe(2);
    expect(done).toBeLessThan(6);
    expect(q.active).toBe(0);
  });

  it("a failing job does not stop the queue", async () => {
    const q = new TaskQueue(1);
    let ok = false;
    q.push(() => Promise.reject(new Error("decode failed")));
    q.push(() => {
      ok = true;
      return Promise.resolve();
    });
    await new Promise((r) => setTimeout(r, 5));
    expect(ok).toBe(true);
  });
});

describe("thumbnails for large images", () => {
  it("target grows with the cell and pixel ratio, within bounds", () => {
    expect(thumbTarget(100, 1)).toBe(256);
    expect(thumbTarget(200, 2)).toBe(512);
    expect(thumbTarget(2000, 3)).toBe(1024);
  });
  it("a 6000×4000 photo becomes small, aspect kept, never upscaled", () => {
    expect(thumbSize(6000, 4000, 512)).toEqual({ w: 768, h: 512 });
    expect(thumbSize(300, 200, 512)).toEqual({ w: 300, h: 200 });
    expect(thumbSize(12000, 1000, 512)).toEqual({ w: 1536, h: 128 });
    expect(thumbSize(0, 10, 512)).toEqual({ w: 0, h: 0 });
  });
  it("covers for a big month stay fast (42 cells × 50 embeds)", () => {
    const many = Array.from({ length: 50 }, (_, i) => `![[img${i}.png|300]]`).join("\n");
    const big = Array.from({ length: 5000 }, (_, i) => `Attachments/img${i}.png`);
    const r = vault(big)(NOTE);
    const t0 = Date.now();
    for (let d = 0; d < 42; d++) pickCover({ embeds: embedsOf(many), pick: "last", resolve: r });
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});
