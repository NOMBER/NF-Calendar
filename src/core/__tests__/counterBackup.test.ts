import {
  COUNTER_BACKUP_END,
  COUNTER_BACKUP_START,
  appendCounterBackupBlock,
  applyCounterRestore,
  buildCounterSnapshot,
  counterBlockHash,
  dailyWikiLink,
  extractCounterBackup,
  formatCounterNoteWikiLink,
  newCounterBackupFileContent,
  previewCounterRestore,
  renderCounterBackupBlock,
  replaceCounterBackupBlock,
  serializeCounterSnapshot,
  validateCounterSnapshot,
} from "../counterBackup";
import {
  defaultDayCountersSettings,
  sanitizeDayCounters,
} from "../dayCounters";
import type { ICountdownEvent, ICountupEvent } from "../dayCounters";

function countdown(over: Partial<ICountdownEvent> = {}): ICountdownEvent {
  return {
    kind: "countdown",
    id: "c1",
    title: "Новый год 🎄",
    date: "2027-01-01",
    emoji: "🎄",
    color: "green",
    notePath: "Projects/Мой проект.md",
    archived: false,
    pinned: true,
    order: 0,
    displayFormat: "inherit",
    repeat: "yearly",
    repeatEvery: 1,
    afterReach: "archive",
    ...over,
  };
}

function countup(over: Partial<ICountupEvent> = {}): ICountupEvent {
  return {
    kind: "countup",
    id: "u1",
    title: "Запуск | [проекта] <b>",
    date: "2026-03-04",
    emoji: "💎",
    color: "#aabbcc",
    notePath: null,
    archived: false,
    pinned: false,
    order: 1,
    displayFormat: "days",
    ...over,
  };
}

function settingsWith(events = [countdown(), countup()]) {
  return sanitizeDayCounters({
    events,
    slotCount: 2,
    slots: ["c1", "u1", null],
    align: "left",
    style: "cards",
    labelFormat: "title",
    timeFormat: "expanded",
    showInSidebar: true,
    showInFullCalendar: true,
    collapsed: true,
    collapsedFull: false,
    mirrorEnabled: true,
    mirrorPath: "Meta/NF-Calendar Counters.md",
    mirrorHash: "abc",
    mirrorSavedAt: "2026-12-29T10:00:00Z",
  });
}

const resolveDaily = (iso: string) => ({
  path: `Daily/${iso.slice(0, 4)}/${iso}.md`,
  exists: false,
});

describe("snapshot round-trip and safe rendering", () => {
  it("builds, serializes and extracts a full snapshot including Cyrillic/emoji/special chars", () => {
    const settings = settingsWith();
    const snap = buildCounterSnapshot(settings);
    const block = renderCounterBackupBlock(snap, { lang: "ru", resolveDaily });
    expect(block.startsWith(COUNTER_BACKUP_START)).toBe(true);
    expect(block.endsWith(COUNTER_BACKUP_END)).toBe(true);
    expect(block).toContain("## До события");
    expect(block).toContain("## С момента события");
    expect(block).toContain("## Архив");
    expect(block).toContain("[[Daily/2027/2027-01-01|2027-01-01]]");
    expect(block).toContain("[[Projects/Мой проект]]");
    expect(block).toContain("повтор: ежегодно");
    const extracted = extractCounterBackup(block);
    expect(extracted.found).toBe(true);
    expect(extracted.error).toBeNull();
    expect(extracted.snapshot).toEqual(snap);
    expect(extracted.hash).toBe(counterBlockHash(block));
    expect(extracted.countdownCount).toBe(1);
    expect(extracted.countupCount).toBe(1);
    expect(extracted.archivedCount).toBe(0);
  });

  it("renders short unique wikilinks and unambiguous path+alias links from a resolver", () => {
    expect(formatCounterNoteWikiLink("Notes/Unique.md")).toBe("[[Notes/Unique]]");
    expect(
      formatCounterNoteWikiLink("Notes/Unique.md", () => ({ target: "Unique" })),
    ).toBe("[[Unique]]");
    expect(
      formatCounterNoteWikiLink("Notes/Sub/Alpha.md", () => ({
        target: "Notes/Sub/Alpha",
        alias: "Alpha",
      })),
    ).toBe("[[Notes/Sub/Alpha|Alpha]]");
    expect(formatCounterNoteWikiLink("Notes/Unique.md", () => null)).toBe(
      "[[Notes/Unique]]",
    );

    const settings = settingsWith();
    const snap = buildCounterSnapshot(settings);
    const block = renderCounterBackupBlock(snap, {
      lang: "en",
      resolveDaily,
      resolveNoteLink: (path) =>
        path === "Projects/Мой проект.md"
          ? { target: "Projects/Мой проект", alias: "Мой проект" }
          : null,
    });
    expect(block).toContain("[[Projects/Мой проект|Мой проект]]");
    // Machine-readable snapshot keeps the full notePath for exact restore.
    expect(block).toContain('"notePath":"Projects/Мой проект.md"');
    expect(extractCounterBackup(block).snapshot?.events[0].notePath).toBe(
      "Projects/Мой проект.md",
    );
  });

  it("is deterministic (no timestamps) and includes archived events with full data", () => {
    const settings = settingsWith([
      countdown(),
      countup(),
      countdown({ id: "old", title: "Old", archived: true, repeat: "none" }),
    ]);
    const snap = buildCounterSnapshot(settings);
    const a = renderCounterBackupBlock(snap, { lang: "en", resolveDaily });
    const b = renderCounterBackupBlock(snap, { lang: "en", resolveDaily });
    expect(a).toBe(b);
    const ex = extractCounterBackup(a);
    expect(ex.archivedCount).toBe(1);
    expect(ex.snapshot?.events.find((e) => e.id === "old")?.archived).toBe(true);
    const empty = renderCounterBackupBlock(buildCounterSnapshot(settingsWith([])), {
      lang: "en",
      resolveDaily,
    });
    expect(empty).toContain("_No events._");
  });

  it("escapes JSON markers/HTML and human text so titles cannot forge block boundaries", () => {
    const evil = countdown({
      id: "evil",
      title: `${COUNTER_BACKUP_END} <script>alert(1)</script> [x](y)`,
      emoji: "😀",
      repeat: "none",
    });
    const snap = buildCounterSnapshot(settingsWith([evil]));
    const json = serializeCounterSnapshot(snap);
    expect(json).not.toContain("<");
    expect(json).not.toContain(">");
    expect(json).not.toContain(COUNTER_BACKUP_END);
    const block = renderCounterBackupBlock(snap, { lang: "en", resolveDaily });
    expect(block.split(COUNTER_BACKUP_START)).toHaveLength(2);
    expect(block.split(COUNTER_BACKUP_END)).toHaveLength(2);
    // Human line escapes markdown/html punctuation and collapses newlines.
    expect(block).not.toContain("<script>");
    const ex = extractCounterBackup(block);
    expect(ex.error).toBeNull();
    expect(ex.snapshot?.events[0].title).toContain(COUNTER_BACKUP_END);
  });

  it("preserves user text before/after the block and appends without deleting text", () => {
    const block = renderCounterBackupBlock(buildCounterSnapshot(settingsWith()), {
      lang: "en",
      resolveDaily,
    });
    const withText = `# My own note\n\nCustom text\n\n${block}\n\nFooter stays`;
    const newBlock = renderCounterBackupBlock(buildCounterSnapshot(settingsWith([countup({ id: "u2" })])), {
      lang: "en",
      resolveDaily,
    });
    const replaced = replaceCounterBackupBlock(withText, newBlock);
    expect(replaced).toContain("# My own note");
    expect(replaced).toContain("Custom text");
    expect(replaced).toContain("Footer stays");
    expect(replaced).toContain(newBlock);
    expect(replaced).not.toContain(block);
    const appended = appendCounterBackupBlock("User content", block);
    expect(appended.startsWith("User content\n\n")).toBe(true);
    expect(extractCounterBackup(appended).snapshot).not.toBeNull();
    expect(newCounterBackupFileContent(block)).toBe(`${block}\n`);
    expect(replaceCounterBackupBlock("no markers", block)).toBeNull();
  });

  it("uses expected daily path wikilinks and warns instead of bad links for unsafe paths", () => {
    expect(dailyWikiLink({ path: "Daily/2027-01-01.md", exists: false }, "2027-01-01", "en")).toBe(
      "[[Daily/2027-01-01|2027-01-01]]",
    );
    expect(dailyWikiLink({ path: null, exists: false }, "2027-01-01", "ru")).toContain("небезопасен");
    const block = renderCounterBackupBlock(buildCounterSnapshot(settingsWith()), {
      lang: "en",
      resolveDaily: () => ({ path: null, exists: false }),
    });
    expect(block).toContain("⚠️");
    expect(block).not.toContain("[[null");
  });
});

describe("validation and parser robustness", () => {
  const good = buildCounterSnapshot(settingsWith());

  it("rejects missing markers, duplicate markers, broken JSON and wrong format/version", () => {
    expect(extractCounterBackup("plain text").found).toBe(false);
    expect(extractCounterBackup(`${COUNTER_BACKUP_START} x`).error).toBe("marker");
    expect(
      extractCounterBackup(`${COUNTER_BACKUP_START}\n${COUNTER_BACKUP_START}\n${COUNTER_BACKUP_END}`).error,
    ).toBe("duplicate");
    const block = renderCounterBackupBlock(good, { lang: "en", resolveDaily });
    expect(extractCounterBackup(block.replace("```json", "```js")).error).toBe("json");
    expect(
      validateCounterSnapshot({ ...good, format: "other" }).ok,
    ).toBe(false);
    expect(validateCounterSnapshot({ ...good, version: 99 })).toEqual({ ok: false, error: "version" });
    expect(
      validateCounterSnapshot({ ...good, version: 0 }),
    ).toEqual({ ok: false, error: "version" });
  });

  it("rejects invalid dates, duplicate ids, unsafe paths, oversized data and limits", () => {
    const badDate = { ...good, events: [{ ...good.events[0], date: "2026-02-30" }] };
    expect(validateCounterSnapshot(badDate)).toEqual({ ok: false, error: "invalid" });
    const dup = { ...good, events: [good.events[0], { ...good.events[1], id: good.events[0].id }] };
    expect(validateCounterSnapshot(dup)).toEqual({ ok: false, error: "invalid" });
    const traversal = {
      ...good,
      events: [{ ...good.events[0], notePath: "../outside.md" }],
    };
    expect(validateCounterSnapshot(traversal)).toEqual({ ok: false, error: "invalid" });
    const config = {
      ...good,
      events: [{ ...good.events[0], notePath: ".obsidian/x.md" }],
    };
    expect(validateCounterSnapshot(config, ".obsidian")).toEqual({ ok: false, error: "invalid" });
    const tooMany = {
      ...good,
      events: Array.from({ length: 1001 }, (_, i) => ({ ...good.events[0], id: `x${i}` })),
    };
    expect(validateCounterSnapshot(tooMany)).toEqual({ ok: false, error: "limit" });
    const emptyTitle = { ...good, events: [{ ...good.events[0], title: "  " }] };
    expect(validateCounterSnapshot(emptyTitle)).toEqual({ ok: false, error: "invalid" });
    expect(validateCounterSnapshot(null)).toEqual({ ok: false, error: "format" });
  });

  it("rejects oversized blocks before JSON parsing", () => {
    const big = `${COUNTER_BACKUP_START}\n\`\`\`json\n{"x":"${"a".repeat(600 * 1024)}"}\n\`\`\`\n${COUNTER_BACKUP_END}`;
    expect(extractCounterBackup(big).error).toBe("limit");
  });

  it("allows merging existing valid snapshot at version 1 and preserves settings", () => {
    const extracted = extractCounterBackup(
      renderCounterBackupBlock(good, { lang: "en", resolveDaily }),
    );
    expect(extracted.error).toBeNull();
    expect(extracted.snapshot?.version).toBe(1);
  });
});

describe("1.3.0 / 1.3.1 snapshot compatibility and emoji", () => {
  it("extracts old 1.3.0 snapshots without widgetPlacement as auto", () => {
    const snap = buildCounterSnapshot(settingsWith());
    const { widgetPlacement: _drop, ...old } = snap;
    void _drop;
    expect("widgetPlacement" in old).toBe(false);
    const block = `${COUNTER_BACKUP_START}\n## Legasy\n\`\`\`json\n${JSON.stringify(old)}\n\`\`\`\n${COUNTER_BACKUP_END}`;
    const ex = extractCounterBackup(block);
    expect(ex.error).toBeNull();
    expect(ex.snapshot?.widgetPlacement).toBe("auto");
    expect(ex.snapshot?.events.map((e) => e.id)).toEqual(["c1", "u1"]);
  });

  it("includes widgetPlacement in new snapshots and restores it on replace, keeping it on merge", () => {
    const current = settingsWith([countdown({ id: "c1", title: "Current" })]);
    expect(current.widgetPlacement).toBe("auto");
    const backupSettings = sanitizeDayCounters({
      ...settingsWith([
        countdown({ id: "c1", title: "Backup" }),
        countup({ id: "u2", title: "New" }),
      ]),
      widgetPlacement: "below",
    });
    const backup = buildCounterSnapshot(backupSettings);
    expect(backup.widgetPlacement).toBe("below");
    const block = renderCounterBackupBlock(backup, { lang: "en", resolveDaily });
    const ex = extractCounterBackup(block);
    expect(ex.error).toBeNull();
    expect(ex.snapshot?.widgetPlacement).toBe("below");

    const merge = applyCounterRestore(current, backup, "merge", "2026-12-29");
    expect(merge.settings.widgetPlacement).toBe("auto");
    const replace = applyCounterRestore(current, backup, "replace", "2026-12-29");
    expect(replace.settings.widgetPlacement).toBe("below");
    expect(replace.settings.events.map((e) => e.id)).toEqual(["c1", "u2"]);
  });

  it("rejects invalid widgetPlacement values in snapshots", () => {
    const snap = buildCounterSnapshot(settingsWith());
    expect(validateCounterSnapshot({ ...snap, widgetPlacement: "sideways" })).toEqual({
      ok: false,
      error: "invalid",
    });
  });

  it("keeps compound emoji intact in human and machine backup parts", () => {
    const settings = settingsWith([
      countdown({ id: "family", title: "Семья", emoji: "👨‍👩‍👧‍👦" }),
      countup({ id: "fire", title: "Fire", emoji: "❤️‍🔥" }),
    ]);
    const snap = buildCounterSnapshot(settings);
    const block = renderCounterBackupBlock(snap, { lang: "ru", resolveDaily });
    expect(block).toContain("👨‍👩‍👧‍👦");
    expect(block).toContain("❤️‍🔥");
    const ex = extractCounterBackup(block);
    expect(ex.error).toBeNull();
    expect(ex.snapshot?.events.find((e) => e.id === "family")?.emoji).toBe("👨‍👩‍👧‍👦");
    expect(ex.snapshot?.events.find((e) => e.id === "fire")?.emoji).toBe("❤️‍🔥");
  });
});

describe("restore preview and strategies", () => {
  it("previews counts, additions and ID conflicts", () => {
    const current = [countdown({ id: "c1", title: "Changed" }), countdown({ id: "old", title: "Old" })];
    const incoming = [countdown({ id: "c1", title: "From backup" }), countup({ id: "new" }), countdown({ id: "arch", archived: true })];
    const preview = previewCounterRestore(current, incoming);
    expect(preview).toMatchObject({
      countdownCount: 1,
      countupCount: 1,
      archivedCount: 1,
      added: ["new", "arch"],
      conflicts: ["c1"],
    });
  });

  it("safe merge keeps current conflicts and adds new events/slots", () => {
    const current = settingsWith([countdown({ id: "c1", title: "Current" })]);
    const backup = buildCounterSnapshot(
      settingsWith([
        countdown({ id: "c1", title: "Backup" }),
        countup({ id: "new", title: "New" }),
      ]),
    );
    const res = applyCounterRestore(current, backup, "merge", "2026-12-29");
    expect(res.settings.events.map((e) => e.id)).toEqual(["c1", "new"]);
    expect(res.settings.events.find((e) => e.id === "c1")?.title).toBe("Current");
    expect(res.settings.mirrorPath).toBe(current.mirrorPath);
    expect(res.settings.mirrorEnabled).toBe(current.mirrorEnabled);
    expect(res.settings.slots).toEqual(current.slots);
    expect(res.settings.preRestore).toBeNull();
  });

  it("merge fills empty slots from backup without overwriting current assignments or duplicating", () => {
    const current = sanitizeDayCounters({
      events: [countdown({ id: "c1" }), countdown({ id: "cur", order: 1 })],
      slotCount: 3,
      slots: ["cur", null, null],
    });
    const backup = buildCounterSnapshot(
      sanitizeDayCounters({
        events: [countdown({ id: "c1" }), countup({ id: "u1", order: 1 })],
        slotCount: 3,
        slots: ["cur", "c1", "u1"],
      }),
    );
    const res = applyCounterRestore(current, backup, "merge", "2026-12-29");
    expect(res.settings.slots).toEqual(["cur", "c1", "u1", null, null]);
  });

  it("preferIncoming replaces conflicting events; replace swaps catalog and stores preRestore", () => {
    const current = settingsWith([countdown({ id: "c1", title: "Current" })]);
    const backup = buildCounterSnapshot(
      settingsWith([
        countdown({ id: "c1", title: "Backup", repeat: "none" }),
        countup({ id: "new", title: "New" }),
      ]),
    );
    const prefer = applyCounterRestore(current, backup, "preferIncoming", "2026-12-29");
    expect(prefer.settings.events.find((e) => e.id === "c1")?.title).toBe("Backup");
    expect(prefer.settings.events).toHaveLength(2);

    const replaced = applyCounterRestore(current, backup, "replace", "2026-12-29");
    expect(replaced.settings.events.map((e) => e.id)).toEqual(["c1", "new"]);
    expect(replaced.settings.events.find((e) => e.id === "c1")?.title).toBe("Backup");
    expect(replaced.settings.slotCount).toBe(backup.slotCount);
    expect(replaced.settings.align).toBe(backup.align);
    expect(replaced.settings).toMatchObject({
      mirrorEnabled: current.mirrorEnabled,
      mirrorPath: current.mirrorPath,
      mirrorHash: current.mirrorHash,
    });
    expect(replaced.settings.preRestore?.events.map((e) => e.title)).toEqual(["Current"]);
    expect(replaced.preRestore?.events.map((e) => e.title)).toEqual(["Current"]);
  });

  it("restores five slots, preserves hidden Auto assignments and accepts legacy 3-slot snapshots", () => {
    const fiveEvents = Array.from({ length: 5 }, (_, i) =>
      countdown({ id: `s${i + 1}`, title: `Slot ${i + 1}`, repeat: "none", order: i }),
    );
    const settings = sanitizeDayCounters({
      events: fiveEvents,
      slotCount: 5,
      slots: ["s1", "s2", "s3", "s4", "s5"],
      widgetPlacement: "above",
      showInSidebar: true,
    });
    const snap = buildCounterSnapshot(settings);
    expect(snap.slots).toEqual(["s1", "s2", "s3", "s4", "s5"]);
    const block = renderCounterBackupBlock(snap, { lang: "en", resolveDaily });
    expect(block).toContain("slot 5");
    const extracted = extractCounterBackup(block);
    expect(extracted.snapshot?.slots).toEqual(["s1", "s2", "s3", "s4", "s5"]);
    const restored = applyCounterRestore(settings, extracted.snapshot!, "replace", "2026-12-29");
    expect(restored.settings.slots).toEqual(["s1", "s2", "s3", "s4", "s5"]);
    expect(restored.settings.slotCount).toBe(5);

    // Legacy snapshot with three slots still validates and pads to five.
    const legacy = {
      ...snap,
      events: snap.events.slice(0, 3),
      slotCount: 3,
      slots: ["s1", "s2", "s3"],
    };
    const checked = validateCounterSnapshot(legacy);
    expect(checked.ok).toBe(true);
    if (checked.ok) {
      expect(checked.snapshot.slots).toEqual(["s1", "s2", "s3", null, null]);
      expect(checked.snapshot.slotCount).toBe(3);
    }
  });

  it("restores a five-slot snapshot, stores preRestore and Undo brings back the previous five slots", () => {
    const previousEvents = Array.from({ length: 5 }, (_, i) =>
      countdown({
        id: `cur${i + 1}`,
        title: `Current ${i + 1}`,
        repeat: i === 0 ? "yearly" : "none",
        order: i,
      }),
    );
    const previous = sanitizeDayCounters({
      events: previousEvents,
      slotCount: 5,
      slots: ["cur1", "cur2", "cur3", "cur4", "cur5"],
      widgetPlacement: "above",
    });
    const backupEvents = [
      countdown({
        id: "b1",
        title: "Repeating",
        date: "2020-05-10",
        repeat: "yearly",
        order: 0,
      }),
      countdown({
        id: "b2",
        title: "Archived",
        date: "2020-01-01",
        archived: true,
        order: 1,
      }),
      countup({ id: "b3", title: "Countup", date: "2024-01-01", order: 2 }),
      countdown({ id: "b4", title: "Fourth", date: "2027-01-01", order: 3 }),
      countdown({ id: "b5", title: "Fifth", date: "2027-02-01", order: 4 }),
    ];
    const backup = buildCounterSnapshot(
      sanitizeDayCounters({
        events: backupEvents,
        slotCount: 5,
        slots: ["b1", null, "b3", "b4", "b5"],
        widgetPlacement: "below",
        align: "center",
        style: "minimal",
      }),
    );
    const restored = applyCounterRestore(previous, backup, "replace", "2026-12-29");
    expect(restored.settings.slotCount).toBe(5);
    expect(restored.settings.slots).toEqual(["b1", null, "b3", "b4", "b5"]);
    expect(restored.settings.events.map((e) => e.id)).toEqual([
      "b1",
      "b2",
      "b3",
      "b4",
      "b5",
    ]);
    expect(restored.settings.events.find((e) => e.id === "b1")).toMatchObject({
      repeat: "yearly",
    });
    expect(restored.settings.events.find((e) => e.id === "b2")?.archived).toBe(true);
    expect(restored.settings.preRestore?.slots).toEqual([
      "cur1",
      "cur2",
      "cur3",
      "cur4",
      "cur5",
    ]);

    // Undo (same core operation used by main.undoLastCounterRestore).
    const undone = applyCounterRestore(
      restored.settings,
      restored.settings.preRestore!,
      "replace",
      "2026-12-29",
    );
    expect(undone.settings.events.map((e) => e.id)).toEqual([
      "cur1",
      "cur2",
      "cur3",
      "cur4",
      "cur5",
    ]);
    expect(undone.settings.slots).toEqual(["cur1", "cur2", "cur3", "cur4", "cur5"]);
    expect(undone.settings.events.find((e) => e.id === "cur1")).toMatchObject({
      repeat: "yearly",
    });
  });

  it("restore into empty settings does not create unsupported slot references", () => {
    const current = defaultDayCountersSettings();
    const backup = buildCounterSnapshot(
      settingsWith([countdown({ id: "c1" }), countup({ id: "u1" })]),
    );
    const res = applyCounterRestore(current, backup, "replace", "2026-12-29");
    expect(res.settings.slots).toEqual(["c1", "u1", null, null, null]);
    expect(res.settings.events).toHaveLength(2);
  });
});
