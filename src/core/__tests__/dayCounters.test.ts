import {
  AUTO_VISIBLE_SLOTS,
  COUNTER_STYLES,
  COUNTER_WIDGET_PLACEMENTS,
  MAX_SLOTS,
  addCounterEvent,
  addDaysIso,
  addMonthsClamped,
  addYearsClamped,
  applyCounterPathRename,
  assignSlot,
  calendarBreakdown,
  changeCounterKind,
  clearEventFromSlots,
  counterLabel,
  counterLabelParts,
  countersOfKind,
  defaultDayCountersSettings,
  deleteCounterEvent,
  diffDaysIso,
  effectiveCounterAlign,
  effectiveCounterStyle,
  emptyCounterEvent,
  formatCalendarBreakdown,
  formatCompactSignedDays,
  formatCounterCardValue,
  formatCounterCompact,
  formatCounterDetails,
  formatCounterExpanded,
  formatCounterFor,
  formatDaysCompact,
  formatDaysLong,
  formatWeeksDays,
  formatWidgetCounterValue,
  isAutoArchived,
  isValidIsoDate,
  moveCounterOrder,
  moveSlot,
  nextCountdownOccurrence,
  parseIsoDate,
  reconcileCounters,
  reorderCounterIds,
  reorderSlots,
  repeatDescription,
  resolveCounter,
  sanitizeCounterColor,
  sanitizeCounterEmoji,
  sanitizeCounterEvent,
  sanitizeDayCounters,
  setSlotCount,
  sidebarVisibleSlotLimit,
  slotEvents,
  sortCounters,
  splitGraphemes,
  todayIso,
  updateCounterEvent,
} from "../dayCounters";
import type { ICounterBackupSnapshot } from "../counterBackup";
import type { ICountdownEvent, ICountupEvent, IDayCountersSettings } from "../dayCounters";
import { migrateSettings, SETTINGS_VERSION } from "../settings";

function countdown(over: Partial<ICountdownEvent> = {}): ICountdownEvent {
  return {
    kind: "countdown",
    id: "c1",
    title: "Event",
    date: "2026-05-10",
    emoji: "",
    color: null,
    notePath: null,
    archived: false,
    pinned: false,
    order: 0,
    displayFormat: "inherit",
    repeat: "none",
    repeatEvery: 1,
    afterReach: "archive",
    ...over,
  };
}

function countup(over: Partial<ICountupEvent> = {}): ICountupEvent {
  return {
    kind: "countup",
    id: "u1",
    title: "Start",
    date: "2026-01-01",
    emoji: "",
    color: null,
    notePath: null,
    archived: false,
    pinned: false,
    order: 0,
    displayFormat: "inherit",
    ...over,
  };
}

describe("strict ISO dates and civil day math", () => {
  it("accepts only real YYYY-MM-DD dates", () => {
    expect(isValidIsoDate("2024-02-29")).toBe(true);
    expect(isValidIsoDate("2000-02-29")).toBe(true);
    expect(isValidIsoDate("2023-02-29")).toBe(false);
    expect(isValidIsoDate("1900-02-29")).toBe(false);
    expect(isValidIsoDate("2024-02-30")).toBe(false);
    expect(isValidIsoDate("2024-13-01")).toBe(false);
    expect(isValidIsoDate("2024-00-10")).toBe(false);
    expect(isValidIsoDate("2024-1-1")).toBe(false);
    expect(isValidIsoDate("2024-01-01T00:00:00Z")).toBe(false);
    expect(isValidIsoDate("0999-01-01")).toBe(false);
    expect(isValidIsoDate("")).toBe(false);
    expect(parseIsoDate(42)).toBeNull();
  });

  it("counts calendar days without DST drift", () => {
    expect(diffDaysIso("2024-03-30", "2024-04-01")).toBe(2);
    expect(diffDaysIso("2024-10-26", "2024-10-28")).toBe(2);
    expect(diffDaysIso("2026-05-10", "2026-05-10")).toBe(0);
    expect(diffDaysIso("2026-05-10", "2026-05-09")).toBe(-1);
  });

  it("adds days/months/years with clamped anchor day", () => {
    expect(addDaysIso("2024-02-28", 1)).toBe("2024-02-29");
    expect(addDaysIso("2023-02-28", 1)).toBe("2023-03-01");
    expect(addMonthsClamped("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonthsClamped("2026-01-31", 1) && addMonthsClamped("2026-01-31", 2)).toBe("2026-03-31");
    expect(addMonthsClamped("2024-01-31", 1)).toBe("2024-02-29");
    expect(addYearsClamped("2024-02-29", 1)).toBe("2025-02-28");
    expect(addYearsClamped("2024-02-29", 4)).toBe("2028-02-29");
  });

  it("todayIso uses local date components", () => {
    expect(todayIso(new Date(2026, 11, 29, 23, 59))).toBe("2026-12-29");
    expect(todayIso(new Date(2026, 0, 1, 0, 0))).toBe("2026-01-01");
  });
});

describe("countdown states and recurrence", () => {
  it("today / tomorrow / yesterday", () => {
    const ev = countdown({ date: "2026-05-10" });
    expect(resolveCounter(ev, "2026-05-10")).toMatchObject({ status: "today", days: 0, direction: "countdown" });
    expect(resolveCounter(ev, "2026-05-09")).toMatchObject({ status: "upcoming", days: 1 });
    expect(resolveCounter(ev, "2026-05-11")).toMatchObject({
      status: "archived",
      archived: true,
      days: 1,
    });
  });

  it("afterReach countup shows passed days without negative countdown", () => {
    const ev = countdown({ date: "2026-05-10", afterReach: "countup" });
    const r = resolveCounter(ev, "2026-05-11");
    expect(r).toMatchObject({ direction: "countup", status: "passed", days: 1, archived: false });
    expect(isAutoArchived(ev, "2026-05-11")).toBe(false);
  });

  it("monthly 31 Jan -> end of Feb -> 31 Mar without drift", () => {
    const ev = countdown({ date: "2026-01-31", repeat: "monthly" });
    expect(nextCountdownOccurrence(ev, "2026-01-31")).toBe("2026-01-31");
    expect(nextCountdownOccurrence(ev, "2026-02-01")).toBe("2026-02-28");
    expect(nextCountdownOccurrence(ev, "2026-02-28")).toBe("2026-02-28");
    expect(nextCountdownOccurrence(ev, "2026-03-01")).toBe("2026-03-31");
    expect(nextCountdownOccurrence(ev, "2026-04-01")).toBe("2026-04-30");
    expect(nextCountdownOccurrence(ev, "2026-05-01")).toBe("2026-05-31");
  });

  it("annual 29 Feb returns 28 Feb in non-leap years and 29 Feb in leap years", () => {
    const ev = countdown({ date: "2024-02-29", repeat: "yearly" });
    expect(nextCountdownOccurrence(ev, "2024-02-29")).toBe("2024-02-29");
    expect(nextCountdownOccurrence(ev, "2025-02-28")).toBe("2025-02-28");
    expect(nextCountdownOccurrence(ev, "2025-03-01")).toBe("2026-02-28");
    expect(nextCountdownOccurrence(ev, "2027-03-01")).toBe("2028-02-29");
    expect(nextCountdownOccurrence(ev, "2028-02-29")).toBe("2028-02-29");
  });

  it("future repeating anchor counts to the first event, not earlier cycles", () => {
    const yearly = countdown({ date: "2027-01-10", repeat: "yearly" });
    expect(nextCountdownOccurrence(yearly, "2026-12-01")).toBe("2027-01-10");
    expect(resolveCounter(yearly, "2026-12-01")).toMatchObject({ days: 40, status: "upcoming" });
    const monthly = countdown({ date: "2027-03-15", repeat: "monthly" });
    expect(nextCountdownOccurrence(monthly, "2027-01-01")).toBe("2027-03-15");
  });

  it("weekly and every N days repeat from the anchor", () => {
    const weekly = countdown({ date: "2026-01-01", repeat: "weekly" });
    expect(nextCountdownOccurrence(weekly, "2026-01-01")).toBe("2026-01-01");
    expect(nextCountdownOccurrence(weekly, "2026-01-02")).toBe("2026-01-08");
    const every = countdown({ date: "2026-01-01", repeat: "everyNDays", repeatEvery: 10 });
    expect(nextCountdownOccurrence(every, "2026-01-02")).toBe("2026-01-11");
    expect(nextCountdownOccurrence(every, "2026-01-11")).toBe("2026-01-11");
    expect(nextCountdownOccurrence(every, "2026-01-12")).toBe("2026-01-21");
  });

  it("repeating event today is 0, next calendar day moves to next cycle", () => {
    const ev = countdown({ date: "2020-05-10", repeat: "yearly" });
    expect(resolveCounter(ev, "2026-05-10")).toMatchObject({ status: "today", days: 0, targetDate: "2026-05-10" });
    expect(resolveCounter(ev, "2026-05-11")).toMatchObject({ status: "upcoming", days: 364, targetDate: "2027-05-10" });
  });

  it("auto archive is idempotent and clears slots of archived events", () => {
    const settings: IDayCountersSettings = {
      ...defaultDayCountersSettings(),
      events: [
        countdown({ id: "old", date: "2020-01-01", afterReach: "archive" }),
        countdown({ id: "keep", date: "2020-01-01", afterReach: "countup" }),
      ],
      slotCount: 2,
      slots: ["old", "keep", null],
    };
    const first = reconcileCounters(settings, "2026-05-10");
    expect(first.changed).toBe(true);
    expect(first.settings.events.find((e) => e.id === "old")?.archived).toBe(true);
    expect(first.settings.events.find((e) => e.id === "keep")?.archived).toBe(false);
    expect(first.settings.slots).toEqual([null, "keep", null, null, null]);
    const second = reconcileCounters(first.settings, "2026-05-10");
    expect(second.changed).toBe(false);
    expect(second.settings).toBe(first.settings);
    // Long absence does not need day-by-day iteration.
    expect(reconcileCounters(settings, "2099-12-31").settings.events.find((e) => e.id === "old")?.archived).toBe(true);
  });
});

describe("countup states and formats", () => {
  it("past, today and future dates", () => {
    const ev = countup({ date: "2026-05-10" });
    expect(resolveCounter(ev, "2026-05-10")).toMatchObject({ status: "counting", days: 0 });
    expect(resolveCounter(ev, "2026-05-15")).toMatchObject({ status: "counting", days: 5 });
    expect(resolveCounter(ev, "2026-05-08")).toMatchObject({ status: "notStarted", days: 2 });
  });

  it("RU/EN plural forms for 0, 1, 2, 5, 11, 21, 22, 101", () => {
    expect(formatDaysLong(0, "en")).toBe("0 days");
    expect(formatDaysLong(1, "en")).toBe("1 day");
    expect(formatDaysLong(2, "en")).toBe("2 days");
    expect(formatDaysLong(5, "en")).toBe("5 days");
    expect(formatDaysLong(21, "en")).toBe("21 days");
    expect(formatDaysCompact(5, "en")).toBe("5 d");
    expect(formatDaysCompact(5, "ru")).toBe("5 д.");
    const ru: Array<[number, string]> = [
      [0, "0 дней"],
      [1, "1 день"],
      [2, "2 дня"],
      [5, "5 дней"],
      [11, "11 дней"],
      [21, "21 день"],
      [22, "22 дня"],
      [101, "101 день"],
    ];
    for (const [n, expected] of ru) expect(formatDaysLong(n, "ru")).toBe(expected);
    expect(repeatDescription("everyNDays", 3, "ru")).toBe("каждые 3 дня");
    expect(repeatDescription("yearly", 1, "en")).toBe("yearly");
  });

  it("weeks + remainder and calendar breakdown (not 30-day months)", () => {
    expect(formatWeeksDays(0, "en")).toBe("0 days");
    expect(formatWeeksDays(17, "en")).toBe("2 weeks 3 days");
    expect(formatWeeksDays(17, "ru")).toBe("2 недели 3 дня");
    expect(formatWeeksDays(21, "ru")).toBe("3 недели");
    const b = calendarBreakdown("2024-02-29", "2025-03-01");
    expect(b.totalDays).toBe(366);
    expect(b.years).toBe(1);
    expect(b.days).toBe(1);
    expect(formatCalendarBreakdown(b, "en")).toBe("1 year 1 day");
    const twoMonths = calendarBreakdown("2026-01-31", "2026-03-31");
    expect(twoMonths).toMatchObject({ years: 0, months: 2, days: 0, totalDays: 59 });
    const notYear = calendarBreakdown("2025-01-01", "2025-12-31");
    expect(notYear.months).toBe(11);
    expect(notYear.days).toBe(30);
    expect(notYear.years).toBe(0);
  });

  it("formats compact and expanded values", () => {
    const up = resolveCounter(countup({ date: "2026-01-01" }), "2026-05-10");
    expect(formatCounterCompact(up, "en")).toBe("129 d");
    expect(formatCounterCompact(up, "ru")).toBe("129 д.");
    expect(formatCounterExpanded(up, "ru")).toContain("4 месяца");
    expect(formatCounterFor(up, "inherit", "expanded", "en")).toContain("4 months");
    expect(formatCounterFor(up, "days", "expanded", "en")).toBe("129 d");
    const future = resolveCounter(countup({ date: "2026-05-15" }), "2026-05-10");
    expect(formatCounterCompact(future, "en")).toBe("in 5 d");
    expect(formatCounterCompact(future, "ru")).toBe("через 5 д.");
    const cd = resolveCounter(countdown({ date: "2026-05-10" }), "2026-05-10");
    expect(formatCounterCompact(cd, "en")).toBe("Today");
    expect(formatCounterCompact(cd, "ru")).toBe("Сегодня");
    expect(formatCounterExpanded(cd, "en")).toBe("Today · 2026-05-10");
    const details = formatCounterDetails(up, "en");
    expect(details.days).toBe("129 days");
    expect(details.weeks).toBe("18 weeks 3 days");
    expect(details.calendar).toContain("4 months");
  });
});

describe("CRUD, direction change, order and slots", () => {
  it("allows equal titles/dates with different ids and keeps order", () => {
    const a = countdown({ id: "a", title: "Same", date: "2026-01-01", order: 0 });
    const b = countdown({ id: "b", title: "Same", date: "2026-01-01", order: 1 });
    let events = addCounterEvent(addCounterEvent([], a), b);
    expect(events).toHaveLength(2);
    expect(events.map((e) => e.id)).toEqual(["a", "b"]);
    events = moveCounterOrder(events, "b", -1);
    expect(events.map((e) => e.id)).toEqual(["b", "a"]);
    events = reorderCounterIds(events, ["a", "b"]);
    expect(events.map((e) => e.id)).toEqual(["a", "b"]);
    expect(events.map((e) => e.order)).toEqual([0, 1]);
    expect(deleteCounterEvent(events, "a").map((e) => e.order)).toEqual([0]);
  });

  it("direction switch preserves common fields and resets incompatible ones", () => {
    const original = countdown({
      id: "x",
      title: "T",
      date: "2026-02-03",
      emoji: "🎄",
      color: "blue",
      notePath: "Notes/a.md",
      repeat: "yearly",
      afterReach: "countup",
    });
    const up = changeCounterKind(original, "countup");
    expect(up).toMatchObject({
      kind: "countup",
      id: "x",
      title: "T",
      date: "2026-02-03",
      emoji: "🎄",
      color: "blue",
      notePath: "Notes/a.md",
    });
    expect("repeat" in up).toBe(false);
    const back = changeCounterKind(up, "countdown") as ICountdownEvent;
    expect(back).toMatchObject({ kind: "countdown", id: "x", date: "2026-02-03", repeat: "none", afterReach: "archive" });
  });

  it("mixed slots: max 5, no duplicate ids, invalid/archived cleaned, reorder", () => {
    let s = defaultDayCountersSettings();
    s = {
      ...s,
      events: [countdown({ id: "c1", order: 0 }), countup({ id: "u1", order: 1 }), countdown({ id: "c2", order: 2 })],
    };
    s = setSlotCount(s, 3);
    expect(s.slotCount).toBe(3);
    s = assignSlot(s, 0, "c1");
    s = assignSlot(s, 1, "u1");
    s = assignSlot(s, 2, "c1"); // duplicate moves to slot 3
    expect(s.slots).toEqual([null, "u1", "c1", null, null]);
    s = reorderSlots(s, 1, 2);
    expect(s.slots).toEqual([null, "c1", "u1", null, null]);
    s = moveSlot(s, 2, -1);
    expect(s.slots).toEqual([null, "u1", "c1", null, null]);
    s = assignSlot(s, 0, "c1");
    expect(s.slots).toEqual(["c1", "u1", null, null, null]);
    expect(slotEvents(s).map((x) => x.event.id)).toEqual(["c1", "u1"]);
    s = clearEventFromSlots(s, "c1");
    expect(s.slots).toEqual([null, "u1", null, null, null]);
    s = setSlotCount(s, 1);
    expect(s.slots).toEqual([null, null, null, null, null]);
    const sanitized = sanitizeDayCounters({
      events: [countdown({ id: "c1" }), countup({ id: "u1" })],
      slotCount: 3,
      slots: ["c1", "c1", "missing"],
    });
    expect(sanitized.slots).toEqual(["c1", null, null, null, null]);
  });

  it("sorting does not mutate saved manual order", () => {
    const events = [
      countdown({ id: "b", date: "2026-09-01", order: 0 }),
      countdown({ id: "a", date: "2026-06-01", order: 1 }),
      countup({ id: "u", date: "2026-01-01", order: 2 }),
    ];
    const sortedDate = sortCounters(events, "date", "2026-05-10");
    expect(sortedDate.map((e) => e.id)).toEqual(["u", "a", "b"]);
    expect(events.map((e) => e.id)).toEqual(["b", "a", "u"]);
    expect(sortCounters(events, "manual", "2026-05-10").map((e) => e.id)).toEqual(["b", "a", "u"]);
    expect(sortCounters(events, "days", "2026-05-10").map((e) => e.id)).toEqual(["a", "b", "u"]);
  });

  it("archived/slots/active filtering helpers", () => {
    const s = sanitizeDayCounters({
      events: [
        countdown({ id: "act", date: "2026-09-01" }),
        countdown({ id: "arch", date: "2026-01-01", archived: true }),
        countup({ id: "up", date: "2026-01-01" }),
      ],
      slots: ["arch", "act", "up"],
      slotCount: 3,
    });
    expect(s.slots).toEqual([null, "act", "up", null, null]);
    expect(countersOfKind(s, "all", false).map((e) => e.id)).toEqual(["act", "up"]);
    expect(countersOfKind(s, "all", true).map((e) => e.id)).toEqual(["arch"]);
    expect(countersOfKind(s, "countup", false).map((e) => e.id)).toEqual(["up"]);
  });
});

describe("sanitising untrusted data.json values", () => {
  it("drops invalid events, fixes ids/dates/colors/paths and caps the catalog", () => {
    expect(sanitizeCounterEvent({ kind: "countdown", title: "", date: "2026-01-01" })).toBeNull();
    expect(sanitizeCounterEvent({ kind: "countdown", title: "x", date: "2026-02-30" })).toBeNull();
    expect(sanitizeCounterEvent({ kind: "bogus", title: "x", date: "2026-01-01" })).toBeNull();
    expect(sanitizeCounterEvent({ kind: "countup", title: "x", date: "2026-01-01" })).toMatchObject({
      kind: "countup",
    });
    const fixed = sanitizeCounterEvent({
      kind: "countdown",
      id: "bad id!",
      title: "  T  ",
      date: "2026-01-01",
      color: "#AABBCC",
      notePath: "../secret.md",
      repeat: "nope",
      repeatEvery: 999999,
      afterReach: "nope",
      emoji: "🎄\u0000",
    });
    expect(fixed).toMatchObject({
      title: "T",
      color: "#aabbcc",
      notePath: null,
      repeat: "none",
      repeatEvery: 3660,
      afterReach: "archive",
      emoji: "🎄",
    });
    expect(fixed?.id).toMatch(/^[a-zA-Z0-9_-]{1,40}$/);
    expect(sanitizeCounterColor("blue")).toBe("blue");
    expect(sanitizeCounterColor("#ABC")).toBeNull();
    expect(sanitizeCounterColor("url(x)")).toBeNull();
    expect(sanitizeCounterColor("")).toBeNull();

    const raw = {
      events: Array.from({ length: 60 }, (_, i) => ({
        kind: "countdown",
        id: "dup",
        title: `E${i}`,
        date: "2026-01-01",
        order: 60 - i,
      })),
    };
    const s = sanitizeDayCounters(raw);
    expect(s.events).toHaveLength(60);
    expect(new Set(s.events.map((e) => e.id)).size).toBe(60);
    expect(s.events[0].order).toBe(0);

    // Defensive limit for a damaged/hostile data.json (normal use is far below).
    const huge = sanitizeDayCounters({
      events: Array.from({ length: 1050 }, (_, i) => ({
        kind: "countdown",
        id: `e${i}`,
        title: `T${i}`,
        date: "2026-01-01",
        order: i,
      })),
    });
    expect(huge.events).toHaveLength(1000);
    expect(huge.events[999].id).toBe("e999");
  });

  it("rejects configDir/unsafe mirror paths and defaults widget switches off", () => {
    const d = defaultDayCountersSettings();
    expect(d.showInSidebar).toBe(false);
    expect(d.showInFullCalendar).toBe(false);
    expect(d.mirrorPath).toBe("");
    expect(d.events).toEqual([]);
    const s = sanitizeDayCounters(
      {
        mirrorEnabled: true,
        mirrorPath: ".obsidian/plugins/x.md",
        showInSidebar: "yes",
        slotCount: 99,
        align: "bogus",
      },
      ".obsidian",
    );
    expect(s.mirrorPath).toBe("");
    expect(s.mirrorEnabled).toBe(false);
    expect(s.showInSidebar).toBe(false);
    expect(s.slotCount).toBe(5);
    expect(s.align).toBe("center");
  });
});

describe("v14 -> v15 migration and defaults", () => {
  it("preserves old menu item relative order when adding dayCounters", () => {
    const old = [
      { id: "statistics", visible: true },
      { id: "settings", visible: true },
      { id: "openToday", visible: false },
      { id: "importantList", visible: true },
    ];
    const migrated = migrateSettings({ settingsVersion: 14, menuItems: old }).settings.menuItems;
    const oldOrder = migrated.map((p) => p.id).filter((id) => old.some((o) => o.id === id));
    expect(oldOrder).toEqual(old.map((o) => o.id));
    expect(migrated.find((p) => p.id === "dayCounters")?.visible).toBe(true);
    expect(migrated.find((p) => p.id === "openToday")?.visible).toBe(false);
  });

  it("bumps settings version and adds empty off-by-default dayCounters", () => {
    expect(SETTINGS_VERSION).toBe(15);
    const fresh = migrateSettings(null).settings;
    expect(fresh.settingsVersion).toBe(15);
    expect(fresh.dayCounters).toEqual(defaultDayCountersSettings());
  });

  it("keeps every existing v14 field including menu order, holidays, templates, photos and covers", () => {
    const v14 = {
      settingsVersion: 14,
      language: "ru",
      dotsMode: "words",
      weekStart: "monday",
      shouldConfirmBeforeCreate: false,
      openDailyOnStartup: true,
      startupTabPosition: "right",
      dateFieldFormat: "YYYY-MM-DD",
      missingFromOpenNote: false,
      localeOverride: "ru",
      daily: { enabled: true, folder: "Daily", format: "YYYY/YYYY-MM-DD", template: "T.md", folderLayout: "year-month" },
      weekly: { enabled: true, folder: "W", format: "gggg-[W]ww", template: "TW.md", folderLayout: "year" },
      monthly: { enabled: true, folder: "M", format: "YYYY-MM", template: "TM.md", folderLayout: "flat" },
      useWeekdayTemplates: true,
      weekdayTemplates: {
        monday: "T/Mon.md",
        tuesday: "",
        wednesday: "",
        thursday: "",
        friday: "",
        saturday: "",
        sunday: "",
      },
      templateRules: [
        {
          id: "r1",
          name: "NY",
          enabled: true,
          condition: { type: "annual", monthDay: "01-01" },
          template: "T/NY.md",
          appliesTo: ["day"],
        },
      ],
      importantDays: {
        "2026-11-10": { color: "blue", prepDays: 5, events: [{ id: "e1", title: "Exam" }] },
      },
      dismissedUpcoming: ["i:2026-11-10:e1"],
      upcomingFilter: "important",
      hideUpcomingFilter: true,
      lastOrganize: { at: "x", moves: [{ from: "A/a.md", to: "A/2026/a.md", year: "2026" }] },
      showUpcoming: false,
      showHolidayMarks: false,
      showImportantMarks: false,
      upcomingCollapsed: true,
      upcomingHorizonDays: 30,
      showTemplatePreview: false,
      holidaysFolder: "Holidays",
      holidayDateOrder: "monthFirst",
      holidayPattern: "DD_MM",
      menuPosition: "toolbar",
      menuItems: [
        { id: "settings", visible: true },
        { id: "openToday", visible: false },
        { id: "statistics", visible: true },
      ],
      random: {
        ranges: [{ kind: "year", year: 2026, month: 1, days: 7, from: "", to: "" }],
        skipEmpty: true,
      },
      statsView: { mode: "charts", metric: "tasks", kind: "line" },
      fullCalendar: {
        showImages: false,
        coverPick: "last",
        rememberImages: false,
        useCoverProperty: false,
        showOpenButton: true,
        dimOtherMonths: 25,
      },
    };
    const { settings, migratedFrom } = migrateSettings(v14, {}, ".obsidian");
    expect(migratedFrom).toBe(14);
    expect(settings.settingsVersion).toBe(15);
    for (const key of Object.keys(v14)) {
      if (key === "settingsVersion" || key === "menuItems") continue;
      expect(settings[key as keyof typeof settings]).toEqual(v14[key as keyof typeof v14]);
    }
    // Existing menu order/visibility preserved; the new item is added visibly near openFullCalendar.
    expect(settings.menuItems.find((p) => p.id === "settings")).toEqual({ id: "settings", visible: true });
    expect(settings.menuItems.find((p) => p.id === "openToday")).toEqual({
      id: "openToday",
      visible: false,
    });
    expect(settings.menuItems.find((p) => p.id === "dayCounters")?.visible).toBe(true);
    expect(settings.dayCounters).toEqual(defaultDayCountersSettings());
  });

  it("malformed dayCounters does not break migration", () => {
    const { settings } = migrateSettings({ settingsVersion: 14, dayCounters: "broken" });
    expect(settings.dayCounters).toEqual(defaultDayCountersSettings());
    const damaged = migrateSettings({
      settingsVersion: 14,
      dayCounters: {
        events: [null, 5, { kind: "countdown", title: "", date: "bad" }],
        slots: "x",
        mirrorPath: "../outside.md",
        preRestore: { format: "nf-calendar-day-counters", version: 99 },
      },
    }).settings.dayCounters;
    expect(damaged.events).toEqual([]);
    expect(damaged.slots).toEqual([null, null, null, null, null]);
    expect(damaged.mirrorPath).toBe("");
    expect(damaged.preRestore).toBeNull();
  });

  it("keeps a valid preRestore snapshot and rejects an invalid one", () => {
    const snapshot: ICounterBackupSnapshot = {
      format: "nf-calendar-day-counters",
      version: 1,
      events: [countdown({ id: "old" })],
      slotCount: 1,
      slots: ["old", null, null],
      align: "left",
      style: "cards",
      labelFormat: "title",
      timeFormat: "expanded",
      widgetPlacement: "auto",
      showInSidebar: true,
      showInFullCalendar: false,
      collapsed: false,
      collapsedFull: false,
    };
    const kept = migrateSettings({
      settingsVersion: 14,
      dayCounters: { preRestore: snapshot },
    }).settings.dayCounters.preRestore;
    expect(kept).toEqual({
      ...snapshot,
      // Old 3-slot snapshots load compatibly and are padded to five slots.
      slots: ["old", null, null, null, null],
    });
  });
});

describe("linked note and mirror path rename", () => {
  it("updates file and folder renames for linked notes and the meta note; missing note path stays", () => {
    const dc = sanitizeDayCounters({
      events: [
        countdown({ id: "a", notePath: "Projects/Old.md" }),
        countup({ id: "b", notePath: "Projects/Old/child.md" }),
        countdown({ id: "c", notePath: "Other/Keep.md" }),
        countup({ id: "d", notePath: null }),
      ],
      mirrorEnabled: true,
      mirrorPath: "Meta/Counters.md",
    });
    const fileRename = applyCounterPathRename(dc, "Projects/Old.md", "Projects/New.md");
    expect(fileRename.changed).toBe(true);
    expect(fileRename.settings.events.find((e) => e.id === "a")?.notePath).toBe("Projects/New.md");
    expect(fileRename.settings.events.find((e) => e.id === "c")?.notePath).toBe("Other/Keep.md");
    const folderRename = applyCounterPathRename(dc, "Projects", "Archive");
    expect(folderRename.settings.events.find((e) => e.id === "a")?.notePath).toBe("Archive/Old.md");
    expect(folderRename.settings.events.find((e) => e.id === "b")?.notePath).toBe(
      "Archive/Old/child.md",
    );
    const mirrorRename = applyCounterPathRename(dc, "Meta", "Backup");
    expect(mirrorRename.settings.mirrorPath).toBe("Backup/Counters.md");
    const mirrorFileRename = applyCounterPathRename(dc, "Meta/Counters.md", "Meta/Renamed.md");
    expect(mirrorFileRename.settings.mirrorPath).toBe("Meta/Renamed.md");
    const unrelated = applyCounterPathRename(dc, "Elsewhere/x.md", "Elsewhere/y.md");
    expect(unrelated.changed).toBe(false);
    expect(unrelated.settings).toBe(dc);
    // A deleted linked note does not delete the event or clear its path.
    const kept = sanitizeDayCounters({
      events: [countdown({ id: "missing", notePath: "Deleted/Note.md" })],
    });
    expect(kept.events).toHaveLength(1);
    expect(kept.events[0].notePath).toBe("Deleted/Note.md");
  });
});

describe("1.3.3: signed compact day values", () => {
  it("formats mixed countdown/countup values with minus/plus, d/д and no signed zero", () => {
    const today = "2026-05-10";
    const cdFuture = resolveCounter(countdown({ date: "2026-05-13" }), today);
    const cdToday = resolveCounter(countdown({ date: "2026-05-10" }), today);
    const cdRepeatToday = resolveCounter(
      countdown({ date: "2020-05-10", repeat: "yearly" }),
      today,
    );
    const upPast = resolveCounter(countup({ date: "2025-01-01" }), today);
    const upToday = resolveCounter(countup({ date: "2026-05-10" }), today);
    const upFuture = resolveCounter(countup({ date: "2026-05-15" }), today);
    const passedToCountup = resolveCounter(
      countdown({ date: "2026-05-07", afterReach: "countup" }),
      today,
    );
    expect(formatCompactSignedDays(cdFuture, "en")).toBe("−3d");
    expect(formatCompactSignedDays(cdFuture, "ru")).toBe("−3 д");
    expect(formatCompactSignedDays(cdToday, "en")).toBe("0d");
    expect(formatCompactSignedDays(cdToday, "ru")).toBe("0 д");
    expect(formatCompactSignedDays(cdRepeatToday, "en")).toBe("0d");
    expect(formatCompactSignedDays(upPast, "en")).toBe("+494d");
    expect(formatCompactSignedDays(upPast, "ru")).toBe("+494 д");
    expect(formatCompactSignedDays(upToday, "en")).toBe("0d");
    expect(formatCompactSignedDays(upToday, "ru")).toBe("0 д");
    expect(formatCompactSignedDays(upFuture, "en")).toBe("+5d");
    expect(formatCompactSignedDays(passedToCountup, "en")).toBe("+3d");
    expect(formatCompactSignedDays(passedToCountup, "ru")).toBe("+3 д");
    expect(formatCompactSignedDays(cdFuture, "en")).not.toContain("-");
    expect(formatCompactSignedDays(upPast, "en")).not.toContain("+0");
  });

  it("formats manager card values with direction signs while preserving edge states", () => {
    const today = "2026-05-10";
    const due = resolveCounter(countdown({ date: "2026-05-13" }), today);
    const dueZero = resolveCounter(countdown({ date: "2026-05-10" }), today);
    const repeatToday = resolveCounter(
      countdown({ date: "2020-05-10", repeat: "yearly" }),
      today,
    );
    const repeatUpcoming = resolveCounter(
      countdown({ date: "2025-05-13", repeat: "yearly" }),
      today,
    );
    const up = resolveCounter(countup({ date: "2023-08-22" }), today);
    const upZero = resolveCounter(countup({ date: "2026-05-10" }), today);
    const upFuture = resolveCounter(countup({ date: "2026-05-15" }), today);
    const archived = resolveCounter(
      countdown({ date: "2020-01-01", afterReach: "archive" }),
      today,
    );
    const passedToCountup = resolveCounter(
      countdown({ date: "2026-05-07", afterReach: "countup" }),
      today,
    );
    expect(formatCounterCardValue(due, "inherit", "days", "en")).toBe("−3 d");
    expect(formatCounterCardValue(due, "inherit", "days", "ru")).toBe("−3 д.");
    expect(formatCounterCardValue(up, "inherit", "days", "en")).toBe("+992 d");
    expect(formatCounterCardValue(up, "inherit", "days", "ru")).toBe("+992 д.");
    expect(formatCounterCardValue(passedToCountup, "inherit", "days", "en")).toBe("+3 d");
    expect(formatCounterCardValue(repeatUpcoming, "inherit", "days", "en")).toMatch(/^−\d+ d$/);
    // Zero/today/future countup/archived never get a bogus −0/+0 or sign.
    expect(formatCounterCardValue(dueZero, "inherit", "days", "en")).toBe("Today");
    expect(formatCounterCardValue(repeatToday, "inherit", "days", "en")).toBe("Today");
    expect(formatCounterCardValue(upZero, "inherit", "days", "en")).toBe("0 d");
    expect(formatCounterCardValue(upZero, "inherit", "days", "ru")).toBe("0 д.");
    expect(formatCounterCardValue(upFuture, "inherit", "days", "en")).toBe("in 5 d");
    expect(formatCounterCardValue(upFuture, "inherit", "days", "ru")).toBe("через 5 д.");
    expect(formatCounterCardValue(archived, "inherit", "days", "en")).toBe("Archived");
    expect(formatCounterCardValue(archived, "inherit", "days", "ru")).toBe("В архиве");
    // Expanded time formats and per-event overrides remain intact.
    expect(formatCounterCardValue(due, "inherit", "expanded", "en")).toContain("2026-05-13");
    expect(formatCounterCardValue(up, "inherit", "expanded", "en")).toMatch(/year|month/);
    expect(formatCounterCardValue(due, "days", "expanded", "en")).toBe("−3 d");
    expect(formatCounterCardValue(up, "expanded", "days", "en")).toMatch(/year|month/);
  });

  it("keeps large intervals intact (no abbreviation or rounding)", () => {
    const r = resolveCounter(countup({ date: "2000-01-01" }), "2026-05-10");
    expect(formatCompactSignedDays(r, "en")).toMatch(/^\+\d{4,}d$/);
    expect(formatCompactSignedDays(r, "ru")).toMatch(/^\+\d{4,} д$/);
    const zeroArchive = resolveCounter(countdown({ date: "2020-01-01" }), "2026-05-10");
    expect(formatCompactSignedDays(zeroArchive, "en")).toBe("archive");
  });
});

describe("1.3.1: widget placement, compound emoji and labels", () => {
  it("defaults placement to auto and sanitizes invalid values", () => {
    expect(COUNTER_WIDGET_PLACEMENTS).toEqual(["auto", "above", "below"]);
    expect(defaultDayCountersSettings().widgetPlacement).toBe("auto");
    expect(sanitizeDayCounters({}).widgetPlacement).toBe("auto");
    expect(sanitizeDayCounters({ widgetPlacement: "bogus" }).widgetPlacement).toBe("auto");
    expect(sanitizeDayCounters({ widgetPlacement: "above" }).widgetPlacement).toBe("above");
    expect(sanitizeDayCounters({ widgetPlacement: "below" }).widgetPlacement).toBe("below");
    const migrated = migrateSettings({
      settingsVersion: 14,
      dayCounters: { events: [], showInSidebar: true },
    }).settings.dayCounters;
    expect(migrated.widgetPlacement).toBe("auto");
  });

  it("keeps simple and compound emoji sequences whole and sanitizes a grapheme limit", () => {
    const samples = [
      "🎄",
      "❤️",
      "❤️‍🔥",
      "👨‍👩‍👧‍👦",
      "👍🏽",
      "🏳️‍🌈",
      "🏳️‍⚧️",
      "1️⃣",
      "🇷🇺",
      "🧑‍💻",
      "👩‍❤️‍💋‍👨",
    ];
    for (const sample of samples) {
      expect(splitGraphemes(sample)).toHaveLength(1);
      expect(sanitizeCounterEmoji(sample)).toBe(sample);
    }
    const saved = sanitizeCounterEvent({
      kind: "countdown",
      id: "c",
      title: "Family",
      date: "2026-01-01",
      emoji: "👨‍👩‍👧‍👦",
    });
    expect(saved?.emoji).toBe("👨‍👩‍👧‍👦");
    // 17 compound graphemes -> 16 whole graphemes, never a half sequence.
    const many = Array.from({ length: 17 }, () => "👨‍👩‍👧‍👦").join("");
    const clean = sanitizeCounterEmoji(many);
    expect(splitGraphemes(clean)).toHaveLength(16);
    expect(splitGraphemes(clean).every((g) => g === "👨‍👩‍👧‍👦")).toBe(true);
    expect(sanitizeCounterEmoji("  🎄\u0000 ")).toBe("🎄");
    expect(sanitizeCounterEmoji("")).toBe("");
    expect(sanitizeCounterEmoji(null)).toBe("");
  });

  it("persists compound emoji through settings migration/reload", () => {
    const reloaded = migrateSettings({
      settingsVersion: 15,
      dayCounters: {
        events: [
          {
            kind: "countup",
            id: "family",
            title: "Семья",
            date: "2026-01-01",
            emoji: "👨‍👩‍👧‍👦",
            order: 0,
          },
        ],
        slots: ["family", null, null],
        slotCount: 1,
        showInSidebar: true,
      },
    }).settings.dayCounters;
    expect(reloaded.events[0].emoji).toBe("👨‍👩‍👧‍👦");
    expect(reloaded.slots).toEqual(["family", null, null, null, null]);
  });

  it("formats labels by labelFormat and falls back to the title without emoji", () => {
    const withEmoji = countdown({ title: "Новый год", emoji: "🎄" });
    expect(counterLabel(withEmoji, "emoji")).toBe("🎄");
    expect(counterLabel(withEmoji, "title")).toBe("Новый год");
    expect(counterLabel(withEmoji, "emoji-title")).toBe("🎄 Новый год");
    const noEmoji = countdown({ title: "Запуск", emoji: "" });
    expect(counterLabel(noEmoji, "emoji")).toBe("Запуск");
    expect(counterLabel(noEmoji, "emoji-title")).toBe("Запуск");
    const compound = countdown({ title: "Семья", emoji: "👨‍👩‍👧‍👦" });
    expect(counterLabel(compound, "emoji")).toBe("👨‍👩‍👧‍👦");
    expect(counterLabel(compound, "emoji-title")).toBe("👨‍👩‍👧‍👦 Семья");
    expect(counterLabelParts(withEmoji, "emoji")).toEqual({ emoji: "🎄", title: null });
    expect(counterLabelParts(withEmoji, "emoji-title")).toEqual({
      emoji: "🎄",
      title: "Новый год",
    });
    expect(counterLabelParts(withEmoji, "title")).toEqual({ emoji: null, title: "Новый год" });
    expect(counterLabelParts(noEmoji, "emoji")).toEqual({ emoji: null, title: "Запуск" });
  });

  it("formats widget values from Time format and per-event overrides", () => {
    const due = resolveCounter(countdown({ date: "2026-05-13" }), "2026-05-10");
    const up = resolveCounter(countup({ date: "2025-01-01" }), "2026-05-10");
    // Days keeps the signed compact widget value.
    expect(formatWidgetCounterValue(due, "inherit", "days", "en")).toBe("−3d");
    expect(formatWidgetCounterValue(up, "inherit", "days", "en")).toBe("+494d");
    // Expanded changes the actual representation.
    expect(formatWidgetCounterValue(due, "inherit", "expanded", "en")).toContain("3 days");
    expect(formatWidgetCounterValue(due, "inherit", "expanded", "en")).toContain("2026-05-13");
    expect(formatWidgetCounterValue(up, "inherit", "expanded", "en")).toContain("year");
    // Per-event displayFormat overrides global setting.
    expect(formatWidgetCounterValue(due, "days", "expanded", "en")).toBe("−3d");
    expect(formatWidgetCounterValue(up, "expanded", "days", "en")).toContain("year");
  });

  it("supports five slots and preserves hidden slots across Auto/Above/Below", () => {
    expect(MAX_SLOTS).toBe(5);
    expect(AUTO_VISIBLE_SLOTS).toBe(3);
    expect(COUNTER_STYLES).toEqual(["minimal", "chips", "cards"]);
    expect(defaultDayCountersSettings().style).toBe("minimal");
    const events = Array.from({ length: 5 }, (_, i) =>
      countdown({ id: `s${i + 1}`, title: `S${i + 1}`, date: "2026-06-01", order: i }),
    );
    let s = sanitizeDayCounters({
      events,
      slotCount: 5,
      slots: ["s1", "s2", "s3", "s4", "s5"],
      widgetPlacement: "above",
    });
    expect(s.slots).toEqual(["s1", "s2", "s3", "s4", "s5"]);
    expect(sidebarVisibleSlotLimit(s)).toBe(5);
    expect(slotEvents(s, "2026-05-10").map((x) => x.slot)).toEqual([0, 1, 2, 3, 4]);
    // Switch to Auto: 4th/5th hidden but assignments/order preserved.
    s = { ...s, widgetPlacement: "auto" };
    expect(sidebarVisibleSlotLimit(s)).toBe(3);
    expect(slotEvents(s, "2026-05-10")).toHaveLength(3);
    expect(s.slots).toEqual(["s1", "s2", "s3", "s4", "s5"]);
    // Back to Below: all 5 restored in original order.
    s = { ...s, widgetPlacement: "below" };
    expect(sidebarVisibleSlotLimit(s)).toBe(5);
    expect(slotEvents(s, "2026-05-10").map((x) => x.event.id)).toEqual([
      "s1",
      "s2",
      "s3",
      "s4",
      "s5",
    ]);
    // Reordering/toggling random access over 5 slots keeps hidden data.
    s = { ...s, widgetPlacement: "auto" };
    s = reorderSlots(s, 0, 2);
    expect(s.slots).toEqual(["s3", "s2", "s1", "s4", "s5"]);
    s = assignSlot(s, 4, "s1");
    expect(s.slots).toEqual(["s3", "s2", null, "s4", "s1"]);
    s = clearEventFromSlots(s, "s1");
    expect(s.slots).toEqual(["s3", "s2", null, "s4", null]);
    // Sanitising old 3-slot settings loads compatibly into five slots.
    const old = sanitizeDayCounters({
      events,
      slotCount: 3,
      slots: ["s1", "s2", "s3"],
    });
    expect(old.slots).toEqual(["s1", "s2", "s3", null, null]);
    expect(old.slotCount).toBe(3);
  });

  it("applies effective style and alignment by placement", () => {
    const base = defaultDayCountersSettings();
    expect(effectiveCounterStyle({ style: "cards", widgetPlacement: "auto" })).toBe("minimal");
    expect(effectiveCounterStyle({ style: "cards", widgetPlacement: "above" })).toBe("cards");
    expect(effectiveCounterStyle({ style: "minimal", widgetPlacement: "below" })).toBe("minimal");
    expect(effectiveCounterAlign({ align: "right", widgetPlacement: "auto" })).toBe("left");
    expect(effectiveCounterAlign({ align: "right", widgetPlacement: "above" })).toBe("right");
    expect(effectiveCounterAlign({ align: "center", widgetPlacement: "below" })).toBe("center");
    expect(base.widgetPlacement).toBe("auto");
  });
});

describe("empty event creation and update", () => {
  it("creates defaults and updates in place without changing order", () => {
    const ev = emptyCounterEvent("countdown", "2026-05-10", 3) as ICountdownEvent;
    expect(ev).toMatchObject({
      kind: "countdown",
      title: "",
      date: "2026-05-10",
      repeat: "none",
      afterReach: "archive",
      order: 3,
    });
    const up = emptyCounterEvent("countup", "2026-05-10") as ICountupEvent;
    expect(up.kind).toBe("countup");
    const events = [{ ...ev, title: "A", order: 5 }];
    const updated = updateCounterEvent(events, { ...ev, title: "B", order: 0 });
    expect(updated[0]).toMatchObject({ title: "B", order: 5 });
  });
});
