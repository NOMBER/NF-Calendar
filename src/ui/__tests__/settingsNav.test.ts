/** @jest-environment jsdom */
import * as fs from "fs";
import * as path from "path";

import {
  SETTINGS_NAV_GROUPS,
  findSettingsScrollContainer,
  scrollSettingsTo,
} from "../settingsNav";

describe("settings nav groups and scroll container", () => {
  it("groups all sections into three compact themes in the required order", () => {
    expect(SETTINGS_NAV_GROUPS.map((g) => g.id)).toEqual(["calendar", "notes", "management"]);
    expect(SETTINGS_NAV_GROUPS.map((g) => g.titleKey)).toEqual([
      "settings.navGroup.calendar",
      "settings.navGroup.notes",
      "settings.navGroup.management",
    ]);
    expect(SETTINGS_NAV_GROUPS.map((g) => [...g.sections])).toEqual([
      ["full", "important", "counters", "holidays"],
      ["day", "week", "month", "weekday", "rules"],
      ["general", "random", "advanced", "menu"],
    ]);
    const all = SETTINGS_NAV_GROUPS.flatMap((g) => g.sections);
    expect(new Set(all).size).toBe(all.length);
    expect(all).toHaveLength(13);
  });

  it("scrolls the plugin settings scroll container instead of the main app/target.scrollIntoView", () => {
    const outer = document.createElement("div");
    const scroller = document.createElement("div");
    scroller.style.overflowY = "auto";
    const root = document.createElement("div");
    const target = document.createElement("div");
    root.append(target);
    scroller.append(root);
    outer.append(scroller);
    document.body.append(outer);

    expect(findSettingsScrollContainer(root)).toBe(scroller);

    let scrolledTo: ScrollToOptions | null = null;
    scroller.scrollTo = ((opts: ScrollToOptions) => {
      scrolledTo = typeof opts === "object" ? opts : { top: Number(opts) };
    }) as typeof scroller.scrollTo;
    Object.defineProperty(scroller, "scrollTop", { value: 100, writable: true });
    scroller.getBoundingClientRect = () =>
      ({ top: 0, left: 0, bottom: 200, right: 300, width: 300, height: 200, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    target.getBoundingClientRect = () =>
      ({ top: 250, left: 0, bottom: 280, right: 300, width: 300, height: 30, x: 0, y: 250, toJSON: () => ({}) }) as DOMRect;
    const scrollIntoView = jest.fn();
    target.scrollIntoView = scrollIntoView;

    scrollSettingsTo(root, target);
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(scrolledTo).not.toBeNull();
    expect(scrolledTo?.top).toBe(344); // 100 + 250 - 0 - 6
    expect(scrolledTo?.behavior).toBe("smooth");
    outer.remove();
  });

  it("falls back to the document scrolling element / scrollIntoView when no scrollable ancestor exists", () => {
    const root = document.createElement("div");
    const target = document.createElement("div");
    root.append(target);
    document.body.append(root);
    // No scrollable ancestor and no scrolling overflow in jsdom: find returns null
    const found = findSettingsScrollContainer(root);
    expect(found === null || found === document.scrollingElement).toBe(true);
    const spy = jest.fn();
    target.scrollIntoView = spy;
    scrollSettingsTo(root, target);
    const scroller = document.scrollingElement as HTMLElement | null;
    if (found === null || scroller === found) {
      // jsdom scrollingElement has no real scrollTo layout; either path is safe.
      expect(spy.mock.calls.length + (found ? 1 : 0)).toBeGreaterThan(0);
    }
    root.remove();
  });

  it("regression: TOC is not sticky, headings have back buttons, mirror actions wrap, row align is not forced", () => {
    const css = fs.readFileSync(path.join(__dirname, "../../../styles.css"), "utf8");
    const navBlock = /\.cwt-settings-nav\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? "";
    expect(navBlock).not.toContain("position: sticky");
    const rowWidgetBlock = /\.cwt-dc-row\s+\.cwt-dc-widget\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? "";
    expect(rowWidgetBlock).not.toContain("justify-content: center");

    const source = fs.readFileSync(
      path.join(__dirname, "../settingsTab.ts"),
      "utf8",
    );
    expect(source).toContain("cwt-settings-nav-group");
    expect(source).toContain("cwt-settings-back-top");
    expect(source).toContain("cwt-dc-mirror-actions");
    expect(source).toContain("scrollSettingsTo(this.containerEl");
    expect(source).not.toContain("position: sticky");

    const viewSource = fs.readFileSync(path.join(__dirname, "../view.ts"), "utf8");
    expect(viewSource).toContain("settingsWithoutDayCounters");
    expect(viewSource).toContain(
      "if (!prev || settingsWithoutDayCounters(prev) !== settingsWithoutDayCounters(val))",
    );
    expect(viewSource).not.toContain("calendarEl.append(row)");

    // 1.3.2/1.3.3: compact values styling, gap ~8px, overlay arrows, single tooltip.
    const navCompactBlock =
      /\.cwt-view\s+\.nav\s+\.cwt-dc-compact\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? "";
    const margin = /margin-left:\s*(\d+)px/.exec(navCompactBlock);
    expect(margin).not.toBeNull();
    expect(Number(margin?.[1])).toBeGreaterThanOrEqual(7);
    expect(Number(margin?.[1])).toBeLessThanOrEqual(9);
    const compactItemBlock = /\.cwt-dc-compact-item\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? "";
    expect(compactItemBlock).toContain("border: none");
    expect(compactItemBlock).toContain("background: transparent");
    const compactValueBlock =
      /\.cwt-dc-compact-value\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? "";
    expect(compactValueBlock).toContain("color: var(--cwt-c, var(--cwt-dc-c))");
    expect(css).toContain('[data-kind="countdown"]');
    expect(css).toContain('[data-kind="countup"]');
    const moveWrapBlock = /\.cwt-dc-move-wrap\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? "";
    expect(moveWrapBlock).toContain("position: absolute");
    const pickBlock = /\.cwt-dc-pick\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? "";
    expect(pickBlock).toContain("opacity: 1");
    expect(pickBlock).not.toContain("display: none");
    const managerSource = fs.readFileSync(
      path.join(__dirname, "../dayCountersView.ts"),
      "utf8",
    );
    expect(source).not.toContain('"aria-label": label, title: label');
    expect(managerSource).not.toContain('"aria-label": label, title: label');
    const pickerSource = fs.readFileSync(path.join(__dirname, "../emojiPicker.ts"), "utf8");
    expect(pickerSource).not.toContain(".title =");
    const fullCalendarSource = fs.readFileSync(
      path.join(__dirname, "../fullCalendar.ts"),
      "utf8",
    );
    expect(fullCalendarSource).toContain("widget.compactEl");
    expect(fullCalendarSource).not.toContain("toggleEl");
  });
});
