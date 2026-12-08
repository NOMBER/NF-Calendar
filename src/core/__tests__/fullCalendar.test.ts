import moment from "moment";

import { SingletonOpener, defaultFullCalendarSettings, monthGridDates, sanitizeFullCalendar, weekdayOrder } from "../fullCalendar";
import { MENU_ITEM_IDS, sanitizeMenuItems } from "../menuItems";
import { SETTINGS_VERSION, migrateSettings } from "../settings";

afterEach(() => moment.locale("en"));

describe("monthGridDates", () => {
  it("whole weeks from Sunday (en), neighbours included", () => {
    moment.locale("en");
    const days = monthGridDates(moment("2026-12-15"));
    expect(days[0].format("YYYY-MM-DD")).toBe("2026-11-29");
    expect(days[days.length - 1].format("YYYY-MM-DD")).toBe("2027-01-02");
    expect(days.length % 7).toBe(0);
  });
  it("respects a Monday week start", () => {
    moment.defineLocale("x-mon", { parentLocale: "en", week: { dow: 1, doy: 4 } });
    moment.locale("x-mon");
    const days = monthGridDates(moment("2026-02-10"));
    expect(days[0].format("YYYY-MM-DD")).toBe("2026-01-26");
    expect(days.length).toBeLessThanOrEqual(42);
  });
  it("weekday order", () => {
    expect(weekdayOrder(1)).toEqual([1, 2, 3, 4, 5, 6, 0]);
    expect(weekdayOrder(0)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });
});

describe("full calendar settings migration (v13)", () => {
  it("old data gets defaults without losing anything", () => {
    const { settings, migratedFrom } = migrateSettings({ settingsVersion: 12, showUpcoming: false, menuPosition: "toolbar" });
    expect(SETTINGS_VERSION).toBe(14);
    expect(migratedFrom).toBe(12);
    expect(settings.showUpcoming).toBe(false);
    expect(settings.menuPosition).toBe("toolbar");
    expect(settings.fullCalendar).toEqual(defaultFullCalendarSettings());
  });
  it("stored values kept, bad ones fixed", () => {
    expect(
      sanitizeFullCalendar({ showImages: false, coverPick: "last", rememberImages: false, useCoverProperty: false, showOpenButton: true, dimOtherMonths: 10 }),
    ).toEqual({ showImages: false, coverPick: "last", rememberImages: false, useCoverProperty: false, showOpenButton: true, dimOtherMonths: 10 });
    expect(sanitizeFullCalendar({ coverPick: "random", showImages: "yes" })).toEqual(defaultFullCalendarSettings());
    expect(sanitizeFullCalendar(null)).toEqual(defaultFullCalendarSettings());
  });
  it("the ⋯ menu gains the item for older menus", () => {
    expect(MENU_ITEM_IDS).toContain("openFullCalendar");
    const old = sanitizeMenuItems([{ id: "importantList", visible: true }, { id: "settings", visible: true }]);
    expect(old.find((p) => p.id === "openFullCalendar")?.visible).toBe(true);
  });
  it("sidebar calendar stays unchanged by default (no extra button)", () => {
    expect(defaultFullCalendarSettings().showOpenButton).toBe(false);
  });
});

describe("SingletonOpener: no duplicate tabs", () => {
  it("reuses an open view", async () => {
    const create = jest.fn(() => Promise.resolve("new"));
    const o = new SingletonOpener(() => "open", create);
    expect(await o.open()).toEqual({ leaf: "open", created: false });
    expect(create).not.toHaveBeenCalled();
  });
  it("creates once, then reuses", async () => {
    const leaves: string[] = [];
    const o = new SingletonOpener(
      () => leaves[0],
      () => {
        leaves.push("tab");
        return Promise.resolve("tab");
      },
    );
    expect((await o.open()).created).toBe(true);
    expect((await o.open()).created).toBe(false);
    expect(leaves).toHaveLength(1);
  });
  it("concurrent calls share one creation", async () => {
    let n = 0;
    const o = new SingletonOpener<string>(
      () => null,
      () => new Promise((r) => setTimeout(() => r(`tab${++n}`), 5)),
    );
    const [a, b, c] = await Promise.all([o.open(), o.open(), o.open()]);
    expect(n).toBe(1);
    expect([a.leaf, b.leaf, c.leaf]).toEqual(["tab1", "tab1", "tab1"]);
  });
});
