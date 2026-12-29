/** @jest-environment jsdom */
jest.mock(
  "obsidian",
  () => ({
    setIcon: (el: HTMLElement, icon: string) => {
      el.setAttribute("data-icon", icon);
    },
    Modal: class {},
    Notice: class {},
  }),
  { virtual: true },
);

import { DayCountersWidget } from "../dayCounters";
import {
  chooseCompactPlacement,
  chooseCounterPlacement,
  estimateCompactStripWidth,
  estimateCounterWidgetWidth,
  placeCounterHeaderItem,
  placeCounterWidget,
  resolveCounterPlacement,
} from "../dayCountersLayout";
import { counterToday } from "../counterState";
import { setLanguage } from "src/core/i18n";
import { sanitizeDayCounters } from "src/core/dayCounters";
import type CalendarPlugin from "src/main";

type CreateOpts = {
  cls?: string | string[];
  text?: string;
  attr?: Record<string, string>;
  title?: string;
  type?: string;
  value?: string;
  placeholder?: string;
};

function applyOpts(el: HTMLElement, o?: string | CreateOpts): void {
  if (!o) return;
  if (typeof o === "string") {
    el.className = `${el.className} ${o}`.trim();
    return;
  }
  if (o.cls) {
    const cls = Array.isArray(o.cls) ? o.cls.join(" ") : o.cls;
    el.className = `${el.className} ${cls}`.trim();
  }
  if (o.text !== undefined) el.textContent = String(o.text);
  if (o.title) el.setAttribute("title", o.title);
  if (o.type) el.setAttribute("type", o.type);
  if (o.placeholder) el.setAttribute("placeholder", o.placeholder);
  if (o.value !== undefined) (el as HTMLInputElement).value = o.value;
  if (o.attr) {
    for (const [k, v] of Object.entries(o.attr)) {
      if (v !== undefined) el.setAttribute(k, String(v));
    }
  }
}

function installDomHelpers(): void {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.createEl = function (this: Element, tag: string, o?: string | CreateOpts, cb?: (el: HTMLElement) => void) {
    const el = document.createElement(tag);
    applyOpts(el, o);
    this.appendChild(el);
    cb?.(el);
    return el;
  };
  proto.createDiv = function (this: Element, o?: string | CreateOpts, cb?: (el: HTMLElement) => void) {
    return (proto.createEl as (this: Element, tag: string, o?: unknown, cb?: unknown) => HTMLElement).call(
      this,
      "div",
      o,
      cb,
    );
  };
  proto.createSpan = function (this: Element, o?: string | CreateOpts, cb?: (el: HTMLElement) => void) {
    return (proto.createEl as (this: Element, tag: string, o?: unknown, cb?: unknown) => HTMLElement).call(
      this,
      "span",
      o,
      cb,
    );
  };
  proto.setText = function (this: Element, text: string) {
    this.textContent = text;
    return this;
  };
  proto.empty = function (this: Element) {
    this.replaceChildren();
    return this;
  };
  proto.detach = function (this: Element) {
    this.remove();
    return this;
  };
  proto.addClass = function (this: Element, ...classes: string[]) {
    // Match Obsidian/DOMTokenList semantics: a token with whitespace throws.
    for (const cls of classes) this.classList.add(cls);
    return this;
  };
  proto.removeClass = function (this: Element, ...classes: string[]) {
    for (const cls of classes) this.classList.remove(cls);
    return this;
  };
  proto.toggleClass = function (this: Element, cls: string, force?: boolean) {
    if (force === undefined) this.classList.toggle(cls);
    else this.classList.toggle(cls, force);
    return this;
  };
  proto.hasClass = function (this: Element, cls: string) {
    return this.classList.contains(cls);
  };
  proto.setAttr = function (this: Element, k: string, v: string | number | boolean) {
    this.setAttribute(k, String(v));
    return this;
  };
  proto.getAttr = function (this: Element, k: string) {
    return this.getAttribute(k);
  };
  proto.instanceOf = function (this: Element, ctor: unknown) {
    return this instanceof (ctor as new () => Element);
  };
  (proto as { appendText?: (text: string) => void }).appendText = function (this: Element, text: string) {
    this.appendChild(document.createTextNode(text));
  };
  const g = globalThis as unknown as Record<string, unknown>;
  g.createEl = (tag: string, o?: string | CreateOpts, cb?: (el: HTMLElement) => void) => {
    const el = document.createElement(tag);
    applyOpts(el, o);
    cb?.(el);
    return el;
  };
  g.createDiv = (o?: string | CreateOpts, cb?: (el: HTMLElement) => void) =>
    (g.createEl as (tag: string, o?: unknown, cb?: unknown) => HTMLElement)("div", o, cb);
  g.createSpan = (o?: string | CreateOpts, cb?: (el: HTMLElement) => void) =>
    (g.createEl as (tag: string, o?: unknown, cb?: unknown) => HTMLElement)("span", o, cb);
}

beforeAll(() => {
  installDomHelpers();
});

beforeEach(() => {
  counterToday.set("2026-05-10");
});

function makePlugin(dc: ReturnType<typeof sanitizeDayCounters>) {
  return {
    options: { dayCounters: dc },
    writeOptions: jest.fn(
      (_fn: (o: { dayCounters: ReturnType<typeof sanitizeDayCounters> }) => unknown) =>
        Promise.resolve(),
    ),
    openCounterNote: jest.fn((_ev: unknown) => Promise.resolve()),
    show: jest.fn((_modal: unknown) => undefined),
    app: {},
  };
}

function widget(t: ReturnType<typeof makePlugin>, variant: "sidebar" | "full" = "sidebar") {
  return new DayCountersWidget(t as unknown as CalendarPlugin, variant);
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

function baseDc() {
  return sanitizeDayCounters({
    showInSidebar: true,
    showInFullCalendar: true,
    slotCount: 2,
    slots: ["c1", "u1", null],
    align: "center",
    style: "chips",
    labelFormat: "emoji-title",
    timeFormat: "days",
    events: [
      {
        kind: "countdown",
        id: "c1",
        title: "Новый год",
        date: "2026-05-11",
        emoji: "🎄",
        order: 0,
      },
      {
        kind: "countup",
        id: "u1",
        title: "Запуск",
        date: "2026-05-05",
        emoji: "💎",
        color: "#aabbcc",
        order: 1,
      },
    ],
  });
}

describe("DayCountersWidget DOM", () => {
  it("renders persistent compact signed values and mixed slots after repeated updates", () => {
    const p = makePlugin(baseDc());
    const w = widget(p);
    for (let i = 0; i < 4; i++) w.update();
    const items = w.compactEl.querySelectorAll(".cwt-dc-compact-item");
    expect(items).toHaveLength(2);
    expect(items[0].getAttribute("data-kind")).toBe("countdown");
    expect(items[1].getAttribute("data-kind")).toBe("countup");
    expect(items[0].textContent).toBe("🎄−1d");
    expect(items[1].textContent).toBe("💎+5d");
    expect(items[1].getAttribute("data-cwt-color")).toBe("#aabbcc");
    expect(w.compactEl.querySelector('[data-icon="hourglass"]')).toBeNull();
    expect(w.compactEl.querySelector(".cwt-dc-disclosure")?.getAttribute("data-icon")).toBe(
      "chevron-up",
    );
    expect(w.compactEl.querySelector(".cwt-dc-disclosure")?.getAttribute("aria-label")).toBe(
      "Collapse day counters",
    );
    expect(w.compactEl.querySelector(".cwt-dc-disclosure")?.getAttribute("aria-expanded")).toBe(
      "true",
    );
    const slots = w.contentEl.querySelectorAll(".cwt-dc-slot");
    expect(slots).toHaveLength(2);
    expect(slots[0].getAttribute("data-kind")).toBe("countdown");
    expect(slots[1].getAttribute("data-kind")).toBe("countup");
    expect(slots[0].textContent).toContain("🎄 Новый год");
    expect(slots[0].textContent).toContain("1 d");
    expect(slots[1].textContent).toContain("5 d");
    expect(w.contentEl.querySelectorAll(".cwt-dc-dir[data-icon='hourglass']")).toHaveLength(1);
    expect(w.contentEl.querySelectorAll(".cwt-dc-dir[data-icon='history']")).toHaveLength(1);
    expect(w.contentEl.querySelectorAll(".cwt-dc-pick")).toHaveLength(2);
    expect(w.contentEl.querySelectorAll(".cwt-dc-move")).toHaveLength(4);
  });

  it("uses one visual tooltip per control (aria-label only, no duplicate title)", () => {
    const p = makePlugin(baseDc());
    const w = widget(p);
    w.update();
    const controls = [
      ...Array.from(w.compactEl.querySelectorAll<HTMLElement>("button")),
      ...Array.from(w.contentEl.querySelectorAll<HTMLElement>("button")),
    ];
    expect(controls.length).toBeGreaterThan(0);
    for (const el of controls) {
      expect(el.getAttribute("aria-label")).toBeTruthy();
      expect(el.hasAttribute("title")).toBe(false);
    }
  });

  it("shows mixed countdown/countup values with RU units and zero-day state", () => {
    const base = baseDc();
    const dc = sanitizeDayCounters({
      ...base,
      slotCount: 3,
      slots: ["c1", "u1", "today"],
      events: [
        ...base.events,
        {
          kind: "countdown",
          id: "today",
          title: "Сегодня",
          date: "2026-05-10",
          emoji: "",
          order: 2,
        },
      ],
    });
    const p = makePlugin(dc);
    const w = widget(p);
    w.update();
    const items = w.compactEl.querySelectorAll(".cwt-dc-compact-item");
    expect(items).toHaveLength(3);
    expect(items[0].textContent).toBe("🎄−1d");
    expect(items[1].textContent).toBe("💎+5d");
    // No-emoji fallback uses the compact title, and day 0 is plain 0.
    expect(items[2].textContent).toBe("Сегодня0d");
    expect(items[0].getAttribute("aria-label")).toBeTruthy();

    // Russian unit.
    setLanguage("ru");
    w.update();
    const ruItems = w.compactEl.querySelectorAll(".cwt-dc-compact-item");
    expect(ruItems[0].textContent).toBe("🎄−1 д");
    expect(ruItems[1].textContent).toBe("💎+5 д");
    expect(ruItems[2].textContent).toBe("Сегодня0 д");
    setLanguage("en");
  });

  it("shows no reorder arrows when only one counter is visible", () => {
    const dc = baseDc();
    dc.slotCount = 1;
    dc.slots = ["c1", null, null];
    const p = makePlugin(dc);
    const w = widget(p);
    w.update();
    expect(w.compactEl.querySelectorAll(".cwt-dc-compact-item")).toHaveLength(1);
    expect(w.compactEl.querySelector(".cwt-dc-disclosure")).not.toBeNull();
    expect(w.contentEl.querySelectorAll(".cwt-dc-slot")).toHaveLength(1);
    expect(w.contentEl.querySelectorAll(".cwt-dc-move")).toHaveLength(0);
    expect(w.contentEl.querySelectorAll(".cwt-dc-move-wrap")).toHaveLength(0);
    // Primary picker arrow stays available.
    expect(w.contentEl.querySelectorAll(".cwt-dc-pick")).toHaveLength(1);
  });

  it("clicking compact values opens notes and does not bubble to title/nav; picker stays in expanded content", async () => {
    const p = makePlugin(baseDc());
    const w = widget(p);
    w.update();
    const nav = document.createElement("div");
    nav.className = "nav";
    const title = document.createElement("div");
    title.className = "title";
    const titleClick = jest.fn();
    title.addEventListener("click", titleClick);
    const navClick = jest.fn();
    nav.addEventListener("click", navClick);
    nav.append(title, w.compactEl, w.contentEl);
    expect(title.contains(w.compactEl)).toBe(false);
    w.compactEl.querySelector<HTMLButtonElement>(".cwt-dc-compact-item")?.click();
    await flush();
    expect(p.openCounterNote).toHaveBeenCalledTimes(1);
    expect((p.openCounterNote.mock.calls[0][0] as { id: string }).id).toBe("c1");
    w.contentEl.querySelector<HTMLButtonElement>(".cwt-dc-body")?.click();
    await flush();
    expect(p.openCounterNote).toHaveBeenCalledTimes(2);
    expect(navClick).not.toHaveBeenCalled();
    expect(titleClick).not.toHaveBeenCalled();
    w.contentEl.querySelectorAll<HTMLButtonElement>(".cwt-dc-pick")[1].click();
    await flush();
    expect(p.show).toHaveBeenCalledTimes(1);
    title.click();
    expect(titleClick).toHaveBeenCalledTimes(1);
  });

  it("disclosure hides only expanded content; compact values stay visible and state persists", async () => {
    const dc = baseDc();
    const p = makePlugin(dc);
    const w = widget(p);
    w.update();
    const compact = w.compactEl;
    w.compactEl.querySelector<HTMLButtonElement>(".cwt-dc-disclosure")!.click();
    await flush();
    expect(p.writeOptions).toHaveBeenCalledTimes(1);
    const patch = (p.writeOptions.mock.calls[0][0] as (o: unknown) => unknown)({
      dayCounters: dc,
    }) as { dayCounters: { collapsed: boolean; collapsedFull: boolean } };
    expect(patch.dayCounters.collapsed).toBe(true);
    expect(patch.dayCounters.collapsedFull).toBe(false);

    p.options.dayCounters = { ...dc, collapsed: true };
    w.update();
    expect(w.compactEl).toBe(compact);
    expect(w.compactEl.querySelectorAll(".cwt-dc-compact-item")).toHaveLength(2);
    expect(w.compactEl.textContent).toContain("🎄−1d");
    expect(w.compactEl.textContent).toContain("💎+5d");
    expect(w.compactEl.querySelector(".cwt-dc-disclosure")?.getAttribute("aria-label")).toBe(
      "Expand day counters",
    );
    expect(w.compactEl.querySelector(".cwt-dc-disclosure")?.getAttribute("aria-expanded")).toBe(
      "false",
    );
    expect(w.contentEl.querySelectorAll(".cwt-dc-slot")).toHaveLength(0);
    expect(w.contentEl.isConnected).toBe(false);

    w.compactEl.querySelector<HTMLButtonElement>(".cwt-dc-disclosure")!.click();
    await flush();
    const expandPatch = (p.writeOptions.mock.calls[1][0] as (o: unknown) => unknown)({
      dayCounters: { ...dc, collapsed: true },
    }) as { dayCounters: { collapsed: boolean } };
    expect(expandPatch.dayCounters.collapsed).toBe(false);
    p.options.dayCounters = { ...dc, ...expandPatch.dayCounters };
    w.update();
    expect(w.contentEl.querySelectorAll(".cwt-dc-slot")).toHaveLength(2);
    expect(w.contentEl.textContent).toContain("🎄 Новый год");
    expect(w.contentEl.textContent).toContain("💎 Запуск");
    expect(w.compactEl.querySelectorAll(".cwt-dc-compact-item")).toHaveLength(2);
  });

  it("moves a slot with the accessible up/down buttons and clears empty widget", async () => {
    const dc = baseDc();
    const p = makePlugin(dc);
    const w = widget(p);
    w.update();
    const moveButtons = w.contentEl.querySelectorAll<HTMLButtonElement>(".cwt-dc-move");
    moveButtons[1].click(); // move slot 0 right
    await flush();
    const patch = (p.writeOptions.mock.calls[0][0] as (o: unknown) => unknown)({
      dayCounters: dc,
    }) as { dayCounters: { slots: Array<string | null> } };
    expect(patch.dayCounters.slots.slice(0, 2)).toEqual(["u1", "c1"]);

    // Disabled widget detaches compact values and content completely.
    const host = document.createElement("div");
    document.body.append(host);
    host.append(w.compactEl, w.contentEl);
    p.options.dayCounters = { ...dc, showInSidebar: false };
    w.update();
    expect(w.compactEl.isConnected).toBe(false);
    expect(w.contentEl.isConnected).toBe(false);
    expect(host.childElementCount).toBe(0);
    expect(w.compactEl.classList.contains("is-visible")).toBe(false);
    host.remove();
  });

  it("supports cards style, label fallbacks and full-calendar compact values", () => {
    const dc = baseDc();
    dc.showInFullCalendar = false;
    dc.style = "cards";
    dc.labelFormat = "emoji";
    dc.events[1].emoji = "";
    const p = makePlugin(dc);
    const full = widget(p, "full");
    expect(full.update()).toBe(false);
    expect(full.compactEl.classList.contains("is-visible")).toBe(false);
    p.options.dayCounters = {
      ...dc,
      showInFullCalendar: true,
      labelFormat: "emoji",
      events: dc.events.map((e) => (e.id === "u1" ? { ...e, emoji: "" } : e)),
    };
    expect(full.update()).toBe(true);
    expect(full.compactEl.querySelectorAll(".cwt-dc-compact-item")).toHaveLength(2);
    // No-emoji fallback uses the compact title in the persistent strip.
    expect(full.compactEl.querySelectorAll(".cwt-dc-compact-item")[1].textContent).toBe(
      "Запуск+5d",
    );
    expect(full.contentEl.classList.contains("is-cards")).toBe(true);
    expect(full.contentEl.querySelectorAll(".cwt-dc-slot")).toHaveLength(2);
    // emoji-only falls back to title when there is no emoji in expanded content
    expect(full.contentEl.querySelectorAll(".cwt-dc-label")[1].textContent).toBe("Запуск");

    // collapsedFull hides only expanded content, keeping compact values.
    p.options.dayCounters = { ...p.options.dayCounters, collapsedFull: true };
    full.update();
    expect(full.contentEl.querySelectorAll(".cwt-dc-slot")).toHaveLength(0);
    expect(full.contentEl.isConnected).toBe(false);
    expect(full.compactEl.querySelectorAll(".cwt-dc-compact-item")).toHaveLength(2);
  });

  it("supports all label formats, alignment classes and compound emoji", () => {
    const base = baseDc();
    base.events = base.events.map((e) =>
      e.id === "c1" ? { ...e, title: "Семья", emoji: "👨‍👩‍👧‍👦" } : e,
    );
    for (const format of ["emoji", "emoji-title", "title"] as const) {
      for (const align of ["left", "center", "right"] as const) {
        const p = makePlugin({ ...base, labelFormat: format, align, style: "chips" });
        const w = widget(p);
        w.update();
        expect(w.contentEl.classList.contains(`is-align-${align}`)).toBe(true);
        expect(w.compactEl.classList.contains(`is-align-${align}`)).toBe(true);
        expect(w.contentEl.classList.contains("is-chips")).toBe(true);
        const label = w.contentEl.querySelectorAll(".cwt-dc-label")[0].textContent;
        if (format === "emoji") expect(label).toBe("👨‍👩‍👧‍👦");
        if (format === "emoji-title") expect(label).toBe("👨‍👩‍👧‍👦 Семья");
        if (format === "title") expect(label).toBe("Семья");
        expect(w.compactEl.querySelectorAll(".cwt-dc-compact-item")[0].textContent).toBe(
          "👨‍👩‍👧‍👦−1d",
        );
      }
    }
  });

  it("handles long compact fallback titles and large signed values without replacing values with counts", () => {
    const dc = sanitizeDayCounters({
      ...baseDc(),
      events: [
        {
          kind: "countdown",
          id: "long",
          title: "Очень длинное название события",
          date: "2026-05-13",
          emoji: "",
          order: 0,
        },
        {
          kind: "countup",
          id: "big",
          title: "Big",
          date: "2025-01-01",
          emoji: "💻",
          order: 1,
        },
      ],
      slots: ["long", "big", null],
    });
    const p = makePlugin(dc);
    const w = widget(p);
    w.update();
    const items = w.compactEl.querySelectorAll(".cwt-dc-compact-item");
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toBe("Очень длинное название события−3d");
    expect(items[0].querySelector(".cwt-dc-compact-label")).not.toBeNull();
    expect(items[1].textContent).toBe("💻+494d");
    expect(w.compactEl.textContent).not.toBe("2");
    expect(w.compactEl.querySelector(".cwt-dc-compact-value")?.textContent).toBe("−3d");
  });
});

describe("sidebar placement (jsdom)", () => {
  it("chooses header only when width fits; uses actual label mode, slots, collapse and reserved nav width", () => {
    expect(
      chooseCounterPlacement({
        panelWidth: 220,
        reservedWidth: 150,
        slots: [{ label: "A", valueText: "1 d" }],
        style: "chips",
      }),
    ).toBe("above");
    expect(
      chooseCounterPlacement({
        panelWidth: 640,
        reservedWidth: 180,
        slots: [{ label: "🎄 A", valueText: "1 d" }],
        style: "chips",
      }),
    ).toBe("header");
    expect(
      chooseCounterPlacement({
        panelWidth: 380,
        reservedWidth: 180,
        slots: [{ label: "Очень длинное название события", valueText: "1 d" }],
        style: "cards",
      }),
    ).toBe("above");
    expect(
      chooseCounterPlacement({
        panelWidth: 0,
        reservedWidth: 0,
        slots: [],
        style: "chips",
      }),
    ).toBe("above");
  });

  it("does not reserve full title width in emoji-only mode and avoids inflated thresholds", () => {
    const emojiOnly = estimateCounterWidgetWidth({
      panelWidth: 290,
      reservedWidth: 160,
      slots: [{ label: "😀", emojiOnly: true, valueText: "5 d" }],
      style: "chips",
    });
    const titleOnly = estimateCounterWidgetWidth({
      panelWidth: 290,
      reservedWidth: 160,
      slots: [{ label: "Очень длинное название события", valueText: "5 d" }],
      style: "chips",
    });
    expect(emojiOnly).toBeLessThan(titleOnly);
    // 290px with 160px reserved still fits a short emoji chip (old 300px
    // threshold would have rejected it incorrectly).
    expect(
      chooseCounterPlacement({
        panelWidth: 290,
        reservedWidth: 160,
        slots: [{ label: "😀", emojiOnly: true, valueText: "5 d" }],
        style: "chips",
      }),
    ).toBe("header");
  });

  it("accounts for collapsed state and the number of occupied slots", () => {
    const threeLong = [1, 2, 3].map(() => ({
      label: "Очень длинное название события",
      valueText: "100 d",
    }));
    const expanded = chooseCounterPlacement({
      panelWidth: 320,
      reservedWidth: 170,
      slots: threeLong,
      style: "chips",
      collapsed: false,
    });
    const collapsed = chooseCounterPlacement({
      panelWidth: 320,
      reservedWidth: 170,
      slots: threeLong,
      style: "chips",
      collapsed: true,
    });
    expect(expanded).toBe("above");
    expect(collapsed).toBe("header");
    const oneSlot = estimateCounterWidgetWidth({
      panelWidth: 320,
      reservedWidth: 170,
      slots: [{ label: "A", valueText: "1 d" }],
      style: "chips",
    });
    const twoSlots = estimateCounterWidgetWidth({
      panelWidth: 320,
      reservedWidth: 170,
      slots: [
        { label: "A", valueText: "1 d" },
        { label: "B", valueText: "2 d" },
      ],
      style: "chips",
    });
    expect(twoSlots).toBeGreaterThan(oneSlot);
  });

  it("honours explicit above/below placement modes", () => {
    const input = {
      panelWidth: 800,
      reservedWidth: 100,
      slots: [{ label: "A", valueText: "1 d" }],
      style: "chips" as const,
    };
    expect(resolveCounterPlacement("auto", input)).toBe("header");
    expect(resolveCounterPlacement("above", input)).toBe("above");
    expect(resolveCounterPlacement("below", input)).toBe("below");
  });

  it("mounts idempotently: no duplicates, widget sibling of title (never inside)", () => {
    const calendarEl = document.createElement("div");
    const nav = document.createElement("div");
    nav.className = "nav";
    const title = document.createElement("div");
    title.className = "title";
    title.textContent = "May 2026";
    const right = document.createElement("div");
    right.className = "right-nav";
    nav.append(title, right);
    const grid = document.createElement("table");
    grid.className = "calendar";
    calendarEl.append(nav, grid);
    const widgetEl = document.createElement("div");
    const row = document.createElement("div");
    row.className = "cwt-dc-row";
    for (let i = 0; i < 3; i++) {
      placeCounterWidget({ widget: widgetEl, calendarEl, row, placement: "header" });
    }
    expect(widgetEl.parentElement).toBe(nav);
    expect(widgetEl.previousElementSibling).toBe(title);
    expect(widgetEl.nextElementSibling).toBe(right);
    expect(title.contains(widgetEl)).toBe(false);
    expect(row.isConnected).toBe(false);
    expect(calendarEl.querySelectorAll(".cwt-dc-row")).toHaveLength(0);

    for (let i = 0; i < 3; i++) {
      placeCounterWidget({ widget: widgetEl, calendarEl, row, placement: "above" });
    }
    expect(calendarEl.querySelectorAll(".cwt-dc-row")).toHaveLength(1);
    expect(row.parentElement).toBe(calendarEl);
    expect(row.nextElementSibling).toBe(grid);
    expect(widgetEl.parentElement).toBe(row);
  });

  it("keeps the compact strip right after the title and still mounts header content idempotently", () => {
    const calendarEl = document.createElement("div");
    const nav = document.createElement("div");
    nav.className = "nav";
    const title = document.createElement("div");
    title.className = "title";
    const menu = document.createElement("button");
    menu.className = "cwt-menu-button";
    const right = document.createElement("div");
    right.className = "right-nav";
    nav.append(title, menu, right);
    const grid = document.createElement("table");
    grid.className = "calendar";
    calendarEl.append(nav, grid);
    const compactEl = document.createElement("div");
    const widgetEl = document.createElement("div");
    const row = document.createElement("div");
    for (let i = 0; i < 3; i++) {
      expect(placeCounterHeaderItem(calendarEl, compactEl)).toBe(true);
      placeCounterWidget({ widget: widgetEl, calendarEl, row, placement: "header", after: compactEl });
    }
    expect(Array.from(nav.children)).toEqual([title, compactEl, menu, widgetEl, right]);
    expect(title.contains(compactEl)).toBe(false);
    expect(widgetEl.parentElement).toBe(nav);
    expect(row.isConnected).toBe(false);
  });

  it("keeps the compact strip fixed in the header while content moves above/below", () => {
    const calendarEl = document.createElement("div");
    const container = document.createElement("div");
    container.id = "calendar-container";
    container.className = "container";
    const nav = document.createElement("div");
    nav.className = "nav";
    const title = document.createElement("div");
    title.className = "title";
    const right = document.createElement("div");
    right.className = "right-nav";
    nav.append(title, right);
    const grid = document.createElement("table");
    grid.className = "calendar";
    container.append(nav, grid);
    calendarEl.append(container);
    const compactEl = document.createElement("div");
    const contentEl = document.createElement("div");
    const row = document.createElement("div");
    row.className = "cwt-dc-row";

    placeCounterHeaderItem(calendarEl, compactEl);
    placeCounterWidget({ widget: contentEl, calendarEl, row, placement: "above" });
    expect(Array.from(nav.children)).toEqual([title, compactEl, right]);
    expect(compactEl.previousElementSibling).toBe(title);
    expect(row.parentElement).toBe(container);
    expect(row.nextElementSibling).toBe(grid);
    expect(contentEl.parentElement).toBe(row);

    placeCounterWidget({ widget: contentEl, calendarEl, row, placement: "below" });
    expect(Array.from(nav.children)).toEqual([title, compactEl, right]);
    expect(compactEl.previousElementSibling).toBe(title);
    expect(row.parentElement).toBe(calendarEl);
    expect(row.previousElementSibling).toBe(container);
    expect(contentEl.parentElement).toBe(row);
    expect(calendarEl.querySelectorAll(".cwt-dc-row")).toHaveLength(1);
  });

  it("keeps compact values in a row with expanded content without duplicating blocks", () => {
    const calendarEl = document.createElement("div");
    const container = document.createElement("div");
    container.id = "calendar-container";
    container.className = "container";
    const nav = document.createElement("div");
    nav.className = "nav";
    const title = document.createElement("div");
    title.className = "title";
    const right = document.createElement("div");
    right.className = "right-nav";
    nav.append(title, right);
    const grid = document.createElement("table");
    grid.className = "calendar";
    container.append(nav, grid);
    calendarEl.append(container);
    const compactEl = document.createElement("div");
    const contentEl = document.createElement("div");
    const row = document.createElement("div");
    row.className = "cwt-dc-row";
    row.prepend(compactEl);
    row.append(contentEl);
    for (let i = 0; i < 3; i++) {
      placeCounterWidget({ widget: compactEl, calendarEl, row, placement: "above" });
    }
    expect(row.parentElement).toBe(container);
    expect(row.nextElementSibling).toBe(grid);
    expect(Array.from(row.children)).toEqual([compactEl, contentEl]);
    expect(calendarEl.querySelectorAll(".cwt-dc-row")).toHaveLength(1);
    expect(Array.from(nav.children)).toEqual([title, right]);
  });

  it("header without right-nav places content after the compact strip", () => {
    const calendarEl = document.createElement("div");
    const nav = document.createElement("div");
    nav.className = "nav";
    const title = document.createElement("div");
    title.className = "title";
    nav.append(title);
    const grid = document.createElement("table");
    grid.className = "calendar";
    calendarEl.append(nav, grid);
    const compactEl = document.createElement("div");
    const widgetEl = document.createElement("div");
    const row = document.createElement("div");
    placeCounterHeaderItem(calendarEl, compactEl);
    placeCounterWidget({ widget: widgetEl, calendarEl, row, placement: "header", after: compactEl });
    expect(Array.from(nav.children)).toEqual([title, compactEl, widgetEl]);
  });

  it("reattaches the compact strip after the calendar header is re-created (month change)", () => {
    const calendarEl = document.createElement("div");
    document.body.append(calendarEl);
    const makeHeader = () => {
      const container = document.createElement("div");
      container.className = "container";
      const nav = document.createElement("div");
      nav.className = "nav";
      const title = document.createElement("div");
      title.className = "title";
      const right = document.createElement("div");
      right.className = "right-nav";
      nav.append(title, right);
      const grid = document.createElement("table");
      grid.className = "calendar";
      container.append(nav, grid);
      return { container, nav, title, right, grid };
    };
    let header = makeHeader();
    calendarEl.append(header.container);
    const compactEl = document.createElement("div");
    compactEl.className = "cwt-dc-compact";
    expect(placeCounterHeaderItem(calendarEl, compactEl)).toBe(true);
    expect(Array.from(header.nav.children)).toEqual([header.title, compactEl, header.right]);

    // Simulate Svelte recreating the whole container/header for a new month.
    header.container.remove();
    header = makeHeader();
    calendarEl.append(header.container);
    expect(placeCounterHeaderItem(calendarEl, compactEl)).toBe(true);
    expect(Array.from(header.nav.children)).toEqual([header.title, compactEl, header.right]);
    expect(calendarEl.querySelectorAll(".cwt-dc-compact")).toHaveLength(1);
    expect(compactEl.isConnected).toBe(true);
    expect(placeCounterHeaderItem(calendarEl, compactEl)).toBe(true);
    expect(Array.from(header.nav.children)).toEqual([header.title, compactEl, header.right]);
    calendarEl.remove();
  });

  it("estimates and places the compact strip from actual labels/values (no count-only replacement)", () => {
    const one = [{ label: "🎄", emojiOnly: true, valueText: "−3d" }];
    const three = [
      { label: "🎄", emojiOnly: true, valueText: "−3d" },
      { label: "🐇", emojiOnly: true, valueText: "+128d" },
      { label: "💻", emojiOnly: true, valueText: "+365d" },
    ];
    const fallbackLong = [{ label: "Очень длинное название", valueText: "−3d" }];
    expect(estimateCompactStripWidth(three)).toBeGreaterThan(
      estimateCompactStripWidth(one),
    );
    expect(estimateCompactStripWidth(one)).toBeLessThan(
      estimateCompactStripWidth(fallbackLong),
    );
    expect(estimateCompactStripWidth(one)).toBeLessThan(
      estimateCompactStripWidth([{ label: "🎄", emojiOnly: true, valueText: "+128d" }]),
    );
    // Narrow sidebar -> above, wide -> header; values themselves affect width.
    expect(
      chooseCompactPlacement({ panelWidth: 240, reservedWidth: 170, items: one }),
    ).toBe("above");
    expect(
      chooseCompactPlacement({ panelWidth: 420, reservedWidth: 170, items: one }),
    ).toBe("header");
    expect(
      chooseCompactPlacement({ panelWidth: 360, reservedWidth: 170, items: three }),
    ).toBe("above");
    expect(
      chooseCompactPlacement({ panelWidth: 0, reservedWidth: 0, items: one }),
    ).toBe("above");
  });

  it("finds the grid inside real nested obsidian-calendar-ui containers (above, never appended)", () => {
    const calendarEl = document.createElement("div");
    const container = document.createElement("div");
    container.id = "calendar-container";
    container.className = "container";
    const nav = document.createElement("div");
    nav.className = "nav";
    const title = document.createElement("div");
    title.className = "title";
    const right = document.createElement("div");
    right.className = "right-nav";
    nav.append(title, right);
    const outer = document.createElement("div");
    outer.className = "calendar-outer-wrapper";
    const inner = document.createElement("div");
    inner.className = "calendar-inner-wrapper";
    const grid = document.createElement("table");
    grid.className = "calendar";
    inner.append(grid);
    outer.append(inner);
    container.append(nav, outer);
    calendarEl.append(container);
    const widgetEl = document.createElement("div");
    const row = document.createElement("div");
    row.className = "cwt-dc-row";
    for (let i = 0; i < 3; i++) {
      placeCounterWidget({ widget: widgetEl, calendarEl, row, placement: "above" });
    }
    expect(calendarEl.querySelectorAll(".cwt-dc-row")).toHaveLength(1);
    expect(row.parentElement).toBe(inner);
    expect(row.nextElementSibling).toBe(grid);
    // Must be before the table in document order and not at the end of host.
    expect(row.compareDocumentPosition(grid) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(calendarEl.lastElementChild).toBe(container);
    expect(widgetEl.parentElement).toBe(row);
  });

  it("never appends above-row as fallback when only a container exists; falls back to above without nav", () => {
    const calendarEl = document.createElement("div");
    const container = document.createElement("div");
    container.id = "calendar-container";
    container.className = "container";
    calendarEl.append(container);
    const widgetEl = document.createElement("div");
    const row = document.createElement("div");
    row.className = "cwt-dc-row";
    placeCounterWidget({ widget: widgetEl, calendarEl, row, placement: "header" });
    expect(calendarEl.firstElementChild).toBe(row);
    expect(calendarEl.lastElementChild).toBe(container);
    expect(widgetEl.parentElement).toBe(row);

    // No nav but a grid: header falls back above the grid, never below.
    const calendarEl2 = document.createElement("div");
    const grid = document.createElement("table");
    grid.className = "calendar";
    calendarEl2.append(grid);
    const widgetEl2 = document.createElement("div");
    const row2 = document.createElement("div");
    placeCounterWidget({ widget: widgetEl2, calendarEl: calendarEl2, row: row2, placement: "header" });
    expect(calendarEl2.firstElementChild).toBe(row2);
    expect(row2.nextElementSibling).toBe(grid);
  });

  it("places below only on explicit choice and is idempotent when switching modes", () => {
    const calendarEl = document.createElement("div");
    const container = document.createElement("div");
    container.id = "calendar-container";
    container.className = "container";
    const nav = document.createElement("div");
    nav.className = "nav";
    const title = document.createElement("div");
    title.className = "title";
    const right = document.createElement("div");
    right.className = "right-nav";
    nav.append(title, right);
    const grid = document.createElement("table");
    grid.className = "calendar";
    container.append(nav, grid);
    calendarEl.append(container);
    const widgetEl = document.createElement("div");
    const row = document.createElement("div");
    row.className = "cwt-dc-row";
    for (let i = 0; i < 3; i++) {
      placeCounterWidget({ widget: widgetEl, calendarEl, row, placement: "below" });
    }
    expect(row.parentElement).toBe(calendarEl);
    expect(row.previousElementSibling).toBe(container);
    expect(calendarEl.lastElementChild).toBe(row);
    expect(calendarEl.querySelectorAll(".cwt-dc-row")).toHaveLength(1);

    // Switch below -> above -> header -> above without duplicating nodes.
    placeCounterWidget({ widget: widgetEl, calendarEl, row, placement: "above" });
    expect(row.parentElement).toBe(container);
    expect(row.nextElementSibling).toBe(grid);
    placeCounterWidget({ widget: widgetEl, calendarEl, row, placement: "header" });
    expect(widgetEl.parentElement).toBe(nav);
    expect(row.isConnected).toBe(false);
    placeCounterWidget({ widget: widgetEl, calendarEl, row, placement: "above" });
    expect(row.parentElement).toBe(container);
    expect(calendarEl.querySelectorAll(".cwt-dc-row")).toHaveLength(1);
    expect(calendarEl.querySelectorAll(".cwt-dc-widget")).toHaveLength(0);
  });
});
