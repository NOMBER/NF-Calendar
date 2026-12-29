/** @jest-environment jsdom */
import * as fs from "fs";
import * as path from "path";

import {
  DAY_COUNTER_WIDGET_SETTING_ORDER,
  visibleSlotCountFor,
  widgetSettingsCapabilities,
} from "../dayCountersSettings";

const root = path.resolve(__dirname, "../../..");
const css = fs.readFileSync(path.join(root, "styles.css"), "utf8");
const settingsSource = fs.readFileSync(
  path.join(root, "src/ui/settingsTab.ts"),
  "utf8",
);

function dayCounterSection(): string {
  const start = settingsSource.indexOf("private addDayCounters");
  const end = settingsSource.indexOf("private renderCounterSettingRow");
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return settingsSource.slice(start, end);
}

describe("Day Counters widget settings model", () => {
  it("uses the required settings order", () => {
    expect([...DAY_COUNTER_WIDGET_SETTING_ORDER]).toEqual([
      "showSidebar",
      "showFull",
      "placement",
      "align",
      "slots",
      "slotAssignments",
      "style",
      "labelFormat",
      "timeFormat",
    ]);
  });

  it("exposes placement-aware slot limits, alignment and style visibility", () => {
    expect(widgetSettingsCapabilities("auto")).toEqual({
      visibleSlotLimit: 3,
      alignEditable: false,
      showStyle: false,
    });
    expect(widgetSettingsCapabilities("above")).toEqual({
      visibleSlotLimit: 5,
      alignEditable: true,
      showStyle: true,
    });
    expect(widgetSettingsCapabilities("below")).toEqual({
      visibleSlotLimit: 5,
      alignEditable: true,
      showStyle: true,
    });
    expect(visibleSlotCountFor("auto", 5)).toBe(3);
    expect(visibleSlotCountFor("auto", 2)).toBe(2);
    expect(visibleSlotCountFor("above", 5)).toBe(5);
    expect(visibleSlotCountFor("below", 1)).toBe(1);
    expect(visibleSlotCountFor("above", 99)).toBe(5);
  });

  it("renders settings in the new order, removes collapsed toggles and hides inapplicable controls", () => {
    const section = dayCounterSection();
    expect(section).toContain("settings.dcShowSidebar");
    expect(section).toContain("settings.dcShowFull");
    expect(section).not.toContain("dcCollapsed");
    expect(section).not.toContain("collapsedFull");

    const order = [
      "settings.dcShowSidebar",
      "settings.dcShowFull",
      "settings.dcPlacement",
      "settings.dcAlign",
      "settings.dcSlots",
      "settings.dcSlotN",
      "settings.dcStyle",
      "settings.dcLabelFormat",
      "settings.dcTimeFormat",
    ].map((key) => section.indexOf(key));
    expect(order.every((idx) => idx >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);

    expect(section).toContain("widgetSettingsCapabilities");
    expect(section).toContain("visibleSlotCountFor");
    expect(section).toContain("d.setDisabled(!capabilities.alignEditable)");
    expect(section).toContain("if (capabilities.showStyle)");
    expect(section).toContain('"settings.dcAlignAutoDesc"');
    expect(section).not.toContain("for (let n = 1; n <= 3; n++)");
  });

  it("provides CSS for wrapping, chips/cards/minimal styles and the compact emoji field", () => {
    const rowCompact = /\.cwt-dc-row\s+\.cwt-dc-compact\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? "";
    expect(rowCompact).toContain("flex-wrap: wrap");
    const fcCompact =
      /\.cwt-dc-fc-host\s+\.cwt-dc-compact\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? "";
    expect(fcCompact).toContain("flex-wrap: wrap");
    const compactItemReset =
      /\.cwt-dc-fc-host\s+\.cwt-dc-compact\s+\.cwt-dc-compact-item\s*\{([\s\S]*?)\}/.exec(
        css,
      )?.[1] ?? "";
    expect(compactItemReset).toContain("flex: 0 1 auto");
    expect(compactItemReset).toContain("max-width: 100%");
    const compactValue =
      /\.cwt-dc-compact-value\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? "";
    expect(compactValue).toContain("white-space: normal");
    expect(compactValue).toContain("overflow-wrap: anywhere");
    // Header measurement keeps intrinsic widths (no shrink).
    expect(css).toContain(".cwt-view .nav .cwt-dc-compact .cwt-dc-compact-item");

    const chips =
      /\.cwt-dc-compact\.is-style-chips\s+\.cwt-dc-compact-item,[\s\S]*?\{([\s\S]*?)\}/.exec(
        css,
      )?.[1] ?? "";
    expect(chips).toContain("background-color: var(--background-secondary)");
    expect(chips).toContain("border: 1px solid var(--background-modifier-border)");

    const cards =
      /\.cwt-dc-compact\.is-style-cards\s+\.cwt-dc-compact-item,[\s\S]*?\{([\s\S]*?)\}/.exec(
        css,
      )?.[1] ?? "";
    expect(cards).toContain("display: inline-grid");
    expect(cards).toContain("grid-template-columns");
    expect(cards).toContain("background-color: var(--background-primary)");
    expect(cards).toContain("border: 1px solid var(--background-modifier-border)");
    expect(cards).toContain("box-shadow: none");
    expect(cards).not.toContain("--shadow-s");
    const cardsHover =
      /\.cwt-dc-compact\.is-style-cards\s+\.cwt-dc-compact-item:hover,[\s\S]*?\{([\s\S]*?)\}/.exec(
        css,
      )?.[1] ?? "";
    expect(cardsHover).toContain("box-shadow: none");
    expect(cardsHover).not.toContain("--shadow-s");
    // Cards/compact rows are baseline-aligned, theme-driven and have no
    // hard-coded light/dark colors; Minimal rows align to calendar padding.
    const compactItem =
      /\.cwt-dc-compact\s+\.cwt-dc-compact-item\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? "";
    expect(compactItem).toContain("align-items: baseline");
    const cardValue =
      /\.cwt-dc-compact\.is-style-cards\s+\.cwt-dc-compact-value\s*\{([\s\S]*?)\}/.exec(
        css,
      )?.[1] ?? "";
    expect(cardValue).toContain("grid-column: 1 / -1");
    expect(cardValue).toContain("text-align: left");
    const dcRow = /\.cwt-dc-row\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? "";
    expect(dcRow).toContain("padding: 2px 8px 4px");
    const mobileRow =
      /\.cwt-view\s+\.container\.is-mobile\s*>\s*\.cwt-dc-row\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? "";
    expect(mobileRow).toContain("padding-left: 0");
    expect(mobileRow).toContain("padding-right: 0");
    expect(css).toContain(".cwt-dc-action.cwt-dc-action-danger svg");
    expect(css).not.toContain(".cwt-dc-action.mod-warning");

    const emojiField =
      /\.cwt-dc-editor\s+\.cwt-dc-emoji-field\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? "";
    expect(emojiField).toContain("flex: 0 0 auto");
    expect(emojiField).toContain("margin-left: auto");
    const emojiInput =
      /\.cwt-dc-editor\s+\.cwt-dc-emoji-field\s+\.cwt-dc-emoji-input\s*\{([\s\S]*?)\}/.exec(
        css,
      )?.[1] ?? "";
    const width = /(?:^|\s)width:\s*(\d+)px/.exec(emojiInput);
    expect(width).not.toBeNull();
    expect(Number(width?.[1])).toBeGreaterThanOrEqual(36);
    expect(Number(width?.[1])).toBeLessThanOrEqual(48);
    expect(emojiInput).toContain("padding-left");
    expect(emojiInput).toContain("padding-right");
    // Mobile/phone rules must not stretch the compact emoji group back to 100%.
    const phoneEmoji =
      /\.is-phone\s+\.cwt-dc-editor\s+\.cwt-dc-emoji-field\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? "";
    expect(phoneEmoji).toContain("flex: 0 0 auto");
    expect(phoneEmoji).not.toContain("width: 100%");
  });
});
