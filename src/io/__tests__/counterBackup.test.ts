/** @jest-environment jsdom */
import moment from "moment";

jest.mock(
  "obsidian",
  () => {
    class TFile {
      path: string;
      basename: string;
      extension = "md";
      constructor(path: string) {
        this.path = path;
        this.basename = path.split("/").pop()?.replace(/\.md$/, "") ?? path;
      }
    }
    class TFolder {
      path: string;
      constructor(path: string) {
        this.path = path;
      }
    }
    return {
      TFile,
      TFolder,
      normalizePath: (p: string) =>
        p.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/+|\/+$/g, ""),
    };
  },
  { virtual: true },
);

jest.mock("src/io/notes", () => ({
  findNote: jest.fn(() => null),
  getAllNotes: jest.fn(() => ({})),
  getDateFromFile: jest.fn(() => null),
  getNotePath: jest.fn(
    (date: { format: (f: string) => string }) => `Daily/${date.format("YYYY-MM-DD")}.md`,
  ),
  noteFormat: jest.fn((_s: unknown, g: string) =>
    g === "day" ? "YYYY-MM-DD" : g === "week" ? "gggg-[W]ww" : "YYYY-MM",
  ),
}));

import { TFile, TFolder } from "obsidian";
import {
  defaultDayCountersSettings,
  sanitizeDayCounters,
  type IDayCountersSettings,
} from "src/core/dayCounters";
import {
  COUNTER_BACKUP_START,
  extractCounterBackup,
  renderCounterBackupBlock,
  buildCounterSnapshot,
} from "src/core/counterBackup";
import { makeDefaultSettings } from "src/core/settings";
import type { ISettings } from "src/core/settings";
import {
  buildMirrorBlock,
  checkCounterMirrorStatus,
  readCounterBackupFile,
  resolveLinkedCounterNote,
  syncCounterMirror,
  validateMirrorPath,
} from "src/io/counterBackup";
import type { App } from "obsidian";

const MockTFile = TFile as unknown as new (path: string) => TFile;
const MockTFolder = TFolder as unknown as new (path: string) => TFolder;

class FakeVault {
  configDir = ".obsidian";
  files = new Map<string, { file: TFile; content: string }>();
  folders = new Set<string>();
  writes = 0;

  getAbstractFileByPath(path: string): TFile | TFolder | null {
    const f = this.files.get(path);
    if (f) return f.file;
    if (this.folders.has(path)) return new MockTFolder(path);
    return null;
  }
  getMarkdownFiles(): TFile[] {
    return Array.from(this.files.values())
      .map((entry) => entry.file)
      .filter((file) => /\.md$/i.test(file.path));
  }
  async read(file: TFile): Promise<string> {
    const entry = this.files.get(file.path);
    if (!entry) throw new Error(`missing ${file.path}`);
    return entry.content;
  }
  async create(path: string, content: string): Promise<TFile> {
    if (this.files.has(path)) throw new Error(`exists ${path}`);
    const file = new MockTFile(path);
    this.files.set(path, { file, content });
    this.writes++;
    return file;
  }
  async process(file: TFile, fn: (data: string) => string): Promise<string> {
    const entry = this.files.get(file.path);
    if (!entry) throw new Error(`missing ${file.path}`);
    const next = fn(entry.content);
    if (next !== entry.content) {
      entry.content = next;
      this.writes++;
    }
    return next;
  }
  async createFolder(path: string): Promise<void> {
    this.folders.add(path);
  }
}

function makeApp(vault = new FakeVault()): { app: App; vault: FakeVault } {
  const metadataCache = {
    getFirstLinkpathDest(linkpath: string, _sourcePath: string): TFile | null {
      const clean = linkpath.replace(/\\/g, "/").replace(/\.md$/i, "");
      const files = vault.getMarkdownFiles();
      if (clean.includes("/")) {
        return (
          files.find(
            (f) =>
              f.path.replace(/\.md$/i, "").toLowerCase() === clean.toLowerCase() ||
              f.path.toLowerCase() === clean.toLowerCase(),
          ) ?? null
        );
      }
      const matches = files.filter(
        (f) => (f.basename || "").toLowerCase() === clean.toLowerCase(),
      );
      return matches[0] ?? null;
    },
  };
  return {
    app: { vault, metadataCache } as unknown as App,
    vault,
  };
}

function makeSettings(dcOver: Partial<IDayCountersSettings> = {}): ISettings {
  const s = makeDefaultSettings();
  s.dayCounters = sanitizeDayCounters({
    ...defaultDayCountersSettings(),
    events: [
      {
        kind: "countdown",
        id: "c1",
        title: "Новый год 🎄",
        date: "2027-01-01",
        emoji: "🎄",
        order: 0,
      },
      {
        kind: "countup",
        id: "u1",
        title: "Запуск",
        date: "2026-03-04",
        order: 1,
      },
    ],
    slotCount: 2,
    slots: ["c1", "u1", null],
    mirrorEnabled: true,
    mirrorPath: "Meta/NF-Calendar Counters.md",
    ...dcOver,
  });
  return s;
}

const lang = "ru" as const;

beforeAll(() => {
  (window as unknown as { moment: typeof moment }).moment = moment;
});

describe("validateMirrorPath (security and conflicts)", () => {
  it("accepts a dedicated note and rejects unsafe/config/non-md/periodic/holiday/template paths", () => {
    const { app } = makeApp();
    const settings = makeSettings();
    expect(validateMirrorPath(app, settings, "Meta/NF-Calendar Counters.md")).toEqual({
      ok: true,
      path: "Meta/NF-Calendar Counters.md",
    });
    const bad: Array<[string, string]> = [
      ["../outside.md", "unsafe"],
      ["Meta/../../outside.md", "unsafe"],
      [".obsidian/plugins/x.md", "unsafe"],
      ["C:/x.md", "unsafe"],
      ["Meta/note.txt", "ext"],
      ["2026-01-01.md", "periodic"],
      ["Daily/2026/2026-01-01.md", "periodic"],
      ["Weekly/2026-W01.md", "periodic"],
      ["Monthly/2026-01.md", "periodic"],
    ];
    settings.holidaysFolder = "Holidays";
    settings.daily.template = "Templates/Daily.md";
    bad.push(["Holidays/Birthday.md", "holiday"]);
    bad.push(["Templates/Daily.md", "template"]);
    for (const [path, reason] of bad) {
      expect(validateMirrorPath(app, settings, path)).toEqual({ ok: false, reason });
    }
  });
});

describe("meta note sync (vault mock)", () => {
  it("creates folders/note on first auto sync, writes only on change and preserves user text", async () => {
    const { app, vault } = makeApp();
    const settings = makeSettings();
    const dc = settings.dayCounters;
    const first = await syncCounterMirror(app, settings, dc, { mode: "auto", lang });
    expect(first).toMatchObject({ state: "saved", wrote: true, path: "Meta/NF-Calendar Counters.md" });
    expect(vault.folders.has("Meta")).toBe(true);
    const entry = vault.files.get("Meta/NF-Calendar Counters.md")!;
    expect(entry.content).toContain(COUNTER_BACKUP_START);
    expect(entry.content).toContain("[[Daily/2027-01-01|2027-01-01]]");
    expect(entry.content).toContain("[[Daily/2026-03-04|2026-03-04]]");
    const ex = extractCounterBackup(entry.content);
    expect(ex.error).toBeNull();
    expect(ex.snapshot?.events).toHaveLength(2);
    expect(first.hash).toBe(ex.hash);

    // Same snapshot: no write.
    const beforeWrites = vault.writes;
    const dcOwned = { ...dc, mirrorHash: first.hash!, mirrorSavedAt: first.at! };
    const second = await syncCounterMirror(app, settings, dcOwned, { mode: "auto", lang });
    expect(second).toMatchObject({ state: "saved", wrote: false });
    expect(vault.writes).toBe(beforeWrites);

    // User text around the block is kept when the owned block changes.
    entry.content = `My notes\n\n${entry.content.trim()}\n\nFooter`;
    const changedDc: IDayCountersSettings = {
      ...dcOwned,
      events: dcOwned.events.map((e) => (e.id === "c1" ? { ...e, title: "Изменено" } : e)),
    };
    const third = await syncCounterMirror(app, settings, changedDc, { mode: "auto", lang });
    expect(third).toMatchObject({ state: "saved", wrote: true });
    expect(entry.content.startsWith("My notes\n\n")).toBe(true);
    expect(entry.content.endsWith("\n\nFooter")).toBe(true);
    expect(entry.content).toContain("Изменено");
    expect(extractCounterBackup(entry.content).snapshot?.events[0].title).toBe("Изменено");
  });

  it("refuses unowned existing files in auto mode and appends only with confirmation", async () => {
    const { app, vault } = makeApp();
    const path = "Meta/NF-Calendar Counters.md";
    const file = new MockTFile(path);
    vault.files.set(path, { file, content: "My existing text\n" });
    const settings = makeSettings();
    const dc = sanitizeDayCounters({ ...settings.dayCounters, mirrorHash: "" });
    const auto = await syncCounterMirror(app, settings, dc, { mode: "auto", lang });
    expect(auto).toMatchObject({ state: "unowned", wrote: false, needsConfirm: "append" });
    expect(vault.files.get(path)!.content).toBe("My existing text\n");

    const explicit = await syncCounterMirror(app, settings, dc, { mode: "explicit", lang });
    expect(explicit).toMatchObject({ state: "unowned", needsConfirm: "append", wrote: false });
    const appended = await syncCounterMirror(app, settings, dc, {
      mode: "explicit",
      confirmAppend: true,
      lang,
    });
    expect(appended).toMatchObject({ state: "saved", wrote: true });
    const content = vault.files.get(path)!.content;
    expect(content.startsWith("My existing text\n")).toBe(true);
    expect(extractCounterBackup(content).snapshot).not.toBeNull();
  });

  it("detects external block edits as conflict, never overwrites automatically, replaces block only on confirm", async () => {
    const { app, vault } = makeApp();
    const settings = makeSettings();
    const dc = settings.dayCounters;
    const first = await syncCounterMirror(app, settings, dc, { mode: "auto", lang });
    const path = "Meta/NF-Calendar Counters.md";
    const entry = vault.files.get(path)!;
    const original = entry.content;
    // External edit inside the marked block:
    const external = original.replace("Новый год", "Внешняя правка");
    entry.content = `Outside\n${external}\nOutside footer`;
    const owned = { ...dc, mirrorHash: first.hash!, mirrorSavedAt: first.at! };
    const conflict = await syncCounterMirror(app, settings, owned, { mode: "auto", lang });
    expect(conflict).toMatchObject({ state: "conflict", wrote: false, needsConfirm: "overwrite" });
    expect(entry.content).toContain("Внешняя правка");
    expect(entry.content).toContain("Outside footer");

    const status = await checkCounterMirrorStatus(app, settings, owned);
    expect(status.state).toBe("conflict");

    const replace = await syncCounterMirror(app, settings, owned, {
      mode: "explicit",
      confirmOverwrite: true,
      lang,
    });
    expect(replace).toMatchObject({ state: "saved", wrote: true });
    expect(entry.content.startsWith("Outside\n")).toBe(true);
    expect(entry.content.endsWith("\nOutside footer")).toBe(true);
    expect(entry.content).not.toContain("Внешняя правка");
    expect(extractCounterBackup(entry.content).snapshot?.events[0].title).toBe("Новый год 🎄");
  });

  it("does not recreate a deleted meta note automatically; explicit create restores it", async () => {
    const { app, vault } = makeApp();
    const settings = makeSettings();
    const dc = settings.dayCounters;
    const first = await syncCounterMirror(app, settings, dc, { mode: "auto", lang });
    const path = "Meta/NF-Calendar Counters.md";
    vault.files.delete(path);
    const owned = { ...dc, mirrorHash: first.hash!, mirrorSavedAt: first.at! };
    const auto = await syncCounterMirror(app, settings, owned, { mode: "auto", lang });
    expect(auto).toMatchObject({ state: "missing", wrote: false, needsConfirm: "createMissing" });
    expect(vault.files.has(path)).toBe(false);
    const status = await checkCounterMirrorStatus(app, settings, owned);
    expect(status.state).toBe("missing");

    const created = await syncCounterMirror(app, settings, owned, {
      mode: "explicit",
      confirmCreateMissing: true,
      lang,
    });
    expect(created).toMatchObject({ state: "saved", wrote: true });
    expect(vault.files.has(path)).toBe(true);
  });

  it("protects old snapshots when the local model is empty or has no hash yet", async () => {
    const { app, vault } = makeApp();
    const path = "Meta/NF-Calendar Counters.md";
    const oldSettings = makeSettings();
    const oldBlock = buildMirrorBlock(app, oldSettings, oldSettings.dayCounters, lang);
    const file = new MockTFile(path);
    vault.files.set(path, { file, content: oldBlock });
    const emptySettings = makeSettings();
    emptySettings.dayCounters = sanitizeDayCounters({
      mirrorEnabled: true,
      mirrorPath: path,
      events: [],
    });
    const res = await syncCounterMirror(app, emptySettings, emptySettings.dayCounters, {
      mode: "auto",
      lang,
    });
    expect(res).toMatchObject({ state: "conflict", wrote: false, needsConfirm: "overwrite" });
    expect(vault.files.get(path)!.content).toBe(oldBlock);
  });

  it("never overwrites duplicate/corrupt markers and reports errors without throwing", async () => {
    const { app, vault } = makeApp();
    const path = "Meta/NF-Calendar Counters.md";
    const file = new MockTFile(path);
    const bad = `${COUNTER_BACKUP_START}\n${COUNTER_BACKUP_START}\n\`\`\`json\n{}\n\`\`\`\n`;
    vault.files.set(path, { file, content: bad });
    const settings = makeSettings();
    const dc = sanitizeDayCounters({ ...settings.dayCounters, mirrorHash: "abc" });
    const res = await syncCounterMirror(app, settings, dc, { mode: "auto", lang });
    expect(res.state).toBe("conflict");
    expect(res.wrote).toBe(false);
    expect(vault.files.get(path)!.content).toBe(bad);
    const explicit = await syncCounterMirror(app, settings, dc, {
      mode: "explicit",
      confirmOverwrite: true,
      lang,
    });
    expect(explicit.state).toBe("conflict");
    expect(vault.files.get(path)!.content).toBe(bad);
  });

  it("rejects unsafe/periodic mirror paths without writing anything", async () => {
    const { app, vault } = makeApp();
    const settings = makeSettings();
    settings.dayCounters = { ...settings.dayCounters, mirrorPath: "../outside.md" };
    const res = await syncCounterMirror(app, settings, settings.dayCounters, {
      mode: "explicit",
      confirmCreateMissing: true,
      lang,
    });
    expect(res).toMatchObject({ state: "error", reason: "unsafe", wrote: false });
    expect(vault.writes).toBe(0);

    const daily = makeSettings({ mirrorPath: "Daily/2026-01-01.md" });
    const res2 = await syncCounterMirror(app, daily, daily.dayCounters, { mode: "auto", lang });
    expect(res2).toMatchObject({ state: "error", reason: "periodic", wrote: false });
    expect(vault.writes).toBe(0);
  });

  it("readCounterBackupFile returns a validated snapshot and linked note resolver stays safe", async () => {
    const { app, vault } = makeApp();
    const settings = makeSettings();
    const first = await syncCounterMirror(app, settings, settings.dayCounters, {
      mode: "auto",
      lang,
    });
    const owned = {
      ...settings,
      dayCounters: {
        ...settings.dayCounters,
        mirrorHash: first.hash!,
        mirrorSavedAt: first.at!,
      },
    };
    const read = await readCounterBackupFile(app, owned, owned.dayCounters);
    expect(read.ok).toBe(true);
    expect(read.snapshot?.events.map((e) => e.id)).toEqual(["c1", "u1"]);

    // Linked note resolver: existing file yes, missing/traversal null.
    const linked = new MockTFile("Notes/Project.md");
    vault.files.set("Notes/Project.md", { file: linked, content: "" });
    expect(resolveLinkedCounterNote(app, "Notes/Project.md")).toBe(linked);
    expect(resolveLinkedCounterNote(app, "Notes/Deleted.md")).toBeNull();
    expect(resolveLinkedCounterNote(app, "../secret.md")).toBeNull();
    expect(resolveLinkedCounterNote(app, null)).toBeNull();
  });

  it("block output stays deterministic for identical settings (no timestamp)", () => {
    const { app } = makeApp();
    const settings = makeSettings();
    const snap = buildCounterSnapshot(settings.dayCounters);
    const a = renderCounterBackupBlock(snap, {
      lang,
      resolveDaily: (iso) => ({ path: `Daily/${iso}.md`, exists: false }),
    });
    const b = buildMirrorBlock(app, settings, settings.dayCounters, lang);
    expect(a).toBe(b);
  });

  it("uses short unique wikilinks, unambiguous path+alias links on collisions and keeps full notePath", () => {
    const { app, vault } = makeApp();
    for (const path of [
      "Notes/Unique.md",
      "Notes/Alpha.md",
      "Notes/Sub/Alpha.md",
    ]) {
      vault.files.set(path, { file: new MockTFile(path), content: "" });
    }
    const settings = makeSettings();
    const dc = {
      ...settings.dayCounters,
      events: settings.dayCounters.events.map((e) =>
        e.id === "c1"
          ? { ...e, notePath: "Notes/Unique.md" }
          : { ...e, notePath: "Notes/Sub/Alpha.md" },
      ),
    };
    settings.dayCounters = dc;
    const block = buildMirrorBlock(app, settings, dc, lang);
    expect(block).toContain("[[Unique]]");
    expect(block).toContain("[[Notes/Sub/Alpha|Alpha]]");
    expect(block).not.toContain("[[Notes/Unique|Unique]]");
    expect(block).toContain('"notePath":"Notes/Unique.md"');
    expect(block).toContain('"notePath":"Notes/Sub/Alpha.md"');

    // Missing linked note keeps the safe full-path fallback.
    const missing = {
      ...dc,
      events: dc.events.map((e) =>
        e.id === "c1" ? { ...e, notePath: "Notes/Missing.md" } : e,
      ),
    };
    const missingBlock = buildMirrorBlock(app, settings, missing, lang);
    expect(missingBlock).toContain("[[Notes/Missing]]");
  });

  it("does not flag Obsidian's own wikilink rewrite after rename as a backup conflict", async () => {
    const { app, vault } = makeApp();
    const linked = new MockTFile("Notes/Unique.md");
    vault.files.set(linked.path, { file: linked, content: "unique" });
    const settings = makeSettings();
    const initialDc = {
      ...settings.dayCounters,
      events: settings.dayCounters.events.map((e) =>
        e.id === "c1" ? { ...e, notePath: "Notes/Unique.md" } : e,
      ),
    };
    settings.dayCounters = initialDc;
    const first = await syncCounterMirror(app, settings, initialDc, {
      mode: "auto",
      lang,
    });
    expect(first.state).toBe("saved");
    const path = "Meta/NF-Calendar Counters.md";
    const entry = vault.files.get(path)!;
    expect(entry.content).toContain("[[Unique]]");
    const owned = {
      ...initialDc,
      mirrorHash: first.hash!,
      mirrorSavedAt: first.at!,
    };

    // Simulate Obsidian updating the wikilink in the meta note after rename.
    vault.files.delete("Notes/Unique.md");
    const renamed = new MockTFile("Notes/Renamed.md");
    vault.files.set(renamed.path, { file: renamed, content: "unique" });
    entry.content = entry.content.replace("[[Unique]]", "[[Renamed]]");
    const renamedDc = {
      ...owned,
      events: owned.events.map((e) =>
        e.id === "c1" ? { ...e, notePath: "Notes/Renamed.md" } : e,
      ),
    };

    const status = await checkCounterMirrorStatus(app, settings, renamedDc, lang);
    expect(status.state).toBe("saved");
    const synced = await syncCounterMirror(app, settings, renamedDc, {
      mode: "auto",
      lang,
    });
    expect(synced).toMatchObject({ state: "saved", wrote: true });
    expect(entry.content).toContain("[[Renamed]]");
    expect(entry.content).toContain('"notePath":"Notes/Renamed.md"');
    expect(synced.hash).toBe(extractCounterBackup(entry.content).hash);
  });

  it("still treats text or snapshot edits (even self-consistent) as real conflicts", async () => {
    const { app, vault } = makeApp();
    const linked = new MockTFile("Notes/Unique.md");
    vault.files.set(linked.path, { file: linked, content: "" });
    const settings = makeSettings();
    const dc = {
      ...settings.dayCounters,
      events: settings.dayCounters.events.map((e) =>
        e.id === "c1" ? { ...e, notePath: "Notes/Unique.md" } : e,
      ),
    };
    settings.dayCounters = dc;
    const first = await syncCounterMirror(app, settings, dc, { mode: "auto", lang });
    const owned = { ...dc, mirrorHash: first.hash!, mirrorSavedAt: first.at! };
    const entry = vault.files.get("Meta/NF-Calendar Counters.md")!;
    const original = entry.content;

    // External edit only to the JSON snapshot (no rename happened).
    entry.content = original.replace('"title":"Новый год 🎄"', '"title":"Edited only in JSON"');
    expect(extractCounterBackup(entry.content).error).toBeNull();
    expect((await checkCounterMirrorStatus(app, settings, owned, lang)).state).toBe("conflict");
    expect(await syncCounterMirror(app, settings, owned, { mode: "auto", lang })).toMatchObject({
      state: "conflict",
      wrote: false,
    });

    // Consistent human + JSON edit is still not an Obsidian link rewrite.
    entry.content = original
      .replace('"title":"Новый год 🎄"', '"title":"Edited everywhere"')
      .replace("**Новый год 🎄**", "**Edited everywhere**");
    expect(await syncCounterMirror(app, settings, owned, { mode: "auto", lang })).toMatchObject({
      state: "conflict",
      wrote: false,
    });
    expect(entry.content).toContain("Edited everywhere");
  });

  it("still treats an external wikilink edit to another note as a real conflict", async () => {
    const { app, vault } = makeApp();
    const linked = new MockTFile("Notes/Unique.md");
    const other = new MockTFile("Notes/Other.md");
    vault.files.set(linked.path, { file: linked, content: "" });
    vault.files.set(other.path, { file: other, content: "" });
    const settings = makeSettings();
    const dc = {
      ...settings.dayCounters,
      events: settings.dayCounters.events.map((e) =>
        e.id === "c1" ? { ...e, notePath: "Notes/Unique.md" } : e,
      ),
    };
    settings.dayCounters = dc;
    const first = await syncCounterMirror(app, settings, dc, { mode: "auto", lang });
    const owned = { ...dc, mirrorHash: first.hash!, mirrorSavedAt: first.at! };
    const entry = vault.files.get("Meta/NF-Calendar Counters.md")!;
    entry.content = entry.content.replace("[[Unique]]", "[[Other]]");
    const res = await syncCounterMirror(app, settings, owned, { mode: "auto", lang });
    expect(res).toMatchObject({ state: "conflict", wrote: false });
    const status = await checkCounterMirrorStatus(app, settings, owned, lang);
    expect(status.state).toBe("conflict");
  });
});
