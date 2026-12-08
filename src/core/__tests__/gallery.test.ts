import {
  CoverCache,
  DIM_DEFAULT,
  applyCover,
  autoCover,
  clampDim,
  collectImages,
  coverPropertyLink,
  coverValue,
  dimOpacity,
  galleryStep,
  pickCover,
  resolveImagePath,
} from "../photos";
import type { IEmbedRef } from "../photos";
import { defaultFullCalendarSettings, sanitizeFullCalendar } from "../fullCalendar";
import { SETTINGS_VERSION, migrateSettings } from "../settings";

const files = ["Att/a.webp", "Att/b.png", "Att/c d.jpg", "Daily/rel.jpeg", "Att/doc.pdf"];
const resolve = (link: string) =>
  resolveImagePath<string>(link, "Daily", {
    byPath: (p) => (files.includes(p) ? p : null),
    byLink: (l) => files.find((f) => f === l || f.endsWith(`/${l}`)) ?? null,
    ext: (f) => f.slice(f.lastIndexOf(".") + 1),
  });
const refs = (...links: string[]): IEmbedRef[] => links.map((link, i) => ({ link, offset: i * 10 }));
const collect = (...links: string[]) => collectImages({ embeds: refs(...links), resolve, key: (f) => f });

describe("gallery: unique local photos", () => {
  it("collects in note order with | size / caption, folders and relative paths", () => {
    expect(collect("a.webp|300", "Att/b.png|300x200", "c%20d.jpg|Описание", "./rel.jpeg")).toEqual([
      "Att/a.webp",
      "Att/b.png",
      "Att/c d.jpg",
      "Daily/rel.jpeg",
    ]);
  });
  it("the same file twice (different link text) counts once", () => {
    expect(collect("a.webp", "Att/a.webp|100", "a.webp#x")).toEqual(["Att/a.webp"]);
  });
  it("skips external, broken and unsupported", () => {
    expect(collect("https://x.org/a.png", "data:image/png;base64,A", "gone.png", "doc.pdf", "b.png")).toEqual(["Att/b.png"]);
  });
  it("badge only for 2+ photos", () => {
    expect(collect("a.webp").length).toBe(1);
    expect(collect("a.webp", "b.png").length).toBe(2);
  });
});

describe("gallery navigation", () => {
  it("wraps both ways", () => {
    expect(galleryStep(0, 1, 3)).toBe(1);
    expect(galleryStep(2, 1, 3)).toBe(0);
    expect(galleryStep(0, -1, 3)).toBe(2);
    expect(galleryStep(5, 0, 3)).toBe(2);
    expect(galleryStep(0, 1, 0)).toBe(0);
  });
  it("automatic cover follows first / last", () => {
    expect(autoCover(["x", "y", "z"], "first")).toBe("x");
    expect(autoCover(["x", "y", "z"], "last")).toBe("z");
    expect(autoCover([], "first")).toBeNull();
  });
});

describe("set as day cover (processFrontMatter mock)", () => {
  /** Mimics app.fileManager.processFrontMatter: hands a copy of the front matter to the callback. */
  async function processFrontMatter(fm: Record<string, unknown>, fn: (fm: Record<string, unknown>) => void) {
    const copy = JSON.parse(JSON.stringify(fm)) as Record<string, unknown>;
    fn(copy);
    return Promise.resolve(copy);
  }
  const before = { tags: ["daily"], mood: 5, "calendar-cover-note": "keep", aliases: ["x"] };

  it("writes a wikilink the resolver reads back; other keys untouched", async () => {
    const after = await processFrontMatter(before, (fm) => applyCover(fm, "Att/b.png"));
    expect(after["calendar-cover"]).toBe("[[Att/b.png]]");
    const { ["calendar-cover"]: _c, ...rest } = after;
    expect(rest).toEqual(before);
    const res = pickCover({ embeds: refs("a.webp", "b.png"), pick: "first", property: coverPropertyLink(after["calendar-cover"]), resolve });
    expect(res).toMatchObject({ file: "Att/b.png", source: "property" });
  });
  it("paths that cannot sit in [[...]] are stored plain and still resolve", () => {
    expect(coverValue("Att/a#1.png")).toBe("Att/a#1.png");
    expect(coverValue("Att/c d.jpg")).toBe("[[Att/c d.jpg]]");
    expect(coverPropertyLink(coverValue("Att/c d.jpg"))).toBe("Att/c d.jpg");
  });
  it("restore automatic removes only calendar-cover", async () => {
    const withCover = { ...before, "calendar-cover": "[[Att/b.png]]" };
    const after = await processFrontMatter(withCover, (fm) => applyCover(fm, null));
    expect(after).toEqual(before);
    const res = pickCover({ embeds: refs("a.webp", "b.png"), pick: "last", property: coverPropertyLink(after["calendar-cover"]), resolve });
    expect(res).toMatchObject({ file: "Att/b.png", source: "embed" });
  });
  it("card refresh: the day's cache entry is replaced, others kept", () => {
    const c = new CoverCache();
    c.set("D/1.md", { cover: "Att/a.webp", broken: false, images: ["Att/a.webp", "Att/b.png"] });
    c.set("D/2.md", { cover: "Att/c d.jpg", broken: false, images: ["Att/c d.jpg"] });
    c.set("D/1.md", { ...c.get("D/1.md"), cover: "Att/b.png", coverSet: true });
    expect(c.get("D/1.md")).toMatchObject({ cover: "Att/b.png", coverSet: true });
    expect(c.get("D/2.md")?.cover).toBe("Att/c d.jpg");
    // removing a gallery image (not the cover) refreshes that day too
    expect(c.onImageRemoved("Att/a.webp")).toEqual(["D/1.md"]);
  });
});

describe("neighbour-month dimming", () => {
  it("clamps to 0..90, default 65", () => {
    expect(clampDim(-5)).toBe(0);
    expect(clampDim(0)).toBe(0);
    expect(clampDim(42.4)).toBe(42);
    expect(clampDim(120)).toBe(90);
    expect(clampDim(undefined)).toBe(65);
    expect(clampDim("50")).toBe(65);
    expect(clampDim(NaN)).toBe(DIM_DEFAULT);
  });
  it("applied as overlay opacity (0 = none)", () => {
    expect(dimOpacity(0)).toBe("0");
    expect(dimOpacity(65)).toBe("0.65");
    expect(dimOpacity(200)).toBe("0.9");
  });
  it("setting saved and migrated (v14); missing value = 65", () => {
    expect(SETTINGS_VERSION).toBe(14);
    expect(defaultFullCalendarSettings().dimOtherMonths).toBe(65);
    const v13 = migrateSettings({ settingsVersion: 13, fullCalendar: { showImages: false, coverPick: "last" } });
    expect(v13.migratedFrom).toBe(13);
    expect(v13.settings.fullCalendar).toMatchObject({ showImages: false, coverPick: "last", dimOtherMonths: 65 });
    const saved = migrateSettings({ settingsVersion: 14, fullCalendar: { dimOtherMonths: 30 } });
    expect(saved.settings.fullCalendar.dimOtherMonths).toBe(30);
    expect(sanitizeFullCalendar({ dimOtherMonths: 99 }).dimOtherMonths).toBe(90);
    expect(sanitizeFullCalendar({ dimOtherMonths: 0 }).dimOtherMonths).toBe(0);
  });
});
