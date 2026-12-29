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
  chooseCounterPlacement,
  estimateCounterWidgetWidth,
  placeCounterToggle,
  placeCounterWidget,
  resolveCounterPlacement,
} from "../dayCountersLayout";
import { counterToday } from "../counterState";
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
        order: 1,
      },
    ],
  });
}

describe("DayCountersWidget DOM", () => {
  it("renders mixed slots once even after repeated updates", () => {
    const p = makePlugin(baseDc());
    const w = widget(p);
    for (let i = 0; i < 4; i++) w.update();
    expect(w.toggleEl.querySelector(".cwt-dc-toggle-count")?.textContent).toBe("2");
    expect(w.toggleEl.getAttribute("aria-label")).toBe("Collapse day counters");
    expect(w.toggleEl.getAttribute("aria-expanded")).toBe("true");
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
      w.toggleEl,
      ...Array.from(w.contentEl.querySelectorAll<HTMLElement>("button")),
    ];
    for (const el of controls) {
      expect(el.getAttribute("aria-label")).toBeTruthy();
      expect(el.hasAttribute("title")).toBe(false);
    }
  });

  it("shows no reorder arrows when only one counter is visible", () => {
    const dc = baseDc();
    dc.slotCount = 1;
    dc.slots = ["c1", null, null];
    const p = makePlugin(dc);
    const w = widget(p);
    w.update();
    expect(w.contentEl.querySelectorAll(".cwt-dc-slot")).toHaveLength(1);
    expect(w.contentEl.querySelectorAll(".cwt-dc-move")).toHaveLength(0);
    expect(w.contentEl.querySelectorAll(".cwt-dc-move-wrap")).toHaveLength(0);
    // Primary picker arrow stays available.
    expect(w.contentEl.querySelectorAll(".cwt-dc-pick")).toHaveLength(1);
  });

  it("body click opens the note/date and does not bubble to title/nav; picker is separate", async () => {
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
    nav.append(title, w.toggleEl, w.contentEl);
    expect(title.contains(w.contentEl)).toBe(false);
    w.contentEl.querySelector<HTMLButtonElement>(".cwt-dc-body")?.click();
    await flush();
    expect(p.openCounterNote).toHaveBeenCalledTimes(1);
    expect((p.openCounterNote.mock.calls[0][0] as { id: string }).id).toBe("c1");
    expect(navClick).not.toHaveBeenCalled();
    expect(titleClick).not.toHaveBeenCalled();
    w.contentEl.querySelectorAll<HTMLButtonElement>(".cwt-dc-pick")[1].click();
    await flush();
    expect(p.show).toHaveBeenCalledTimes(1);
    expect(p.openCounterNote).toHaveBeenCalledTimes(1);
    title.click();
    expect(titleClick).toHaveBeenCalledTimes(1);
  });

  it("toggle stays the same compact element while content is hidden/restored; state persists per variant", async () => {
    const dc = baseDc();
    const p = makePlugin(dc);
    const w = widget(p);
    w.update();
    const toggle = w.toggleEl;
    toggle.click();
    await flush();
    expect(p.writeOptions).toHaveBeenCalledTimes(1);
    const patch = (p.writeOptions.mock.calls[0][0] as (o: unknown) => unknown)({
      dayCounters: dc,
    }) as { dayCounters: { collapsed: boolean; collapsedFull: boolean } };
    expect(patch.dayCounters.collapsed).toBe(true);
    expect(patch.dayCounters.collapsedFull).toBe(false);

    p.options.dayCounters = { ...dc, collapsed: true };
    w.update();
    expect(w.toggleEl).toBe(toggle);
    expect(w.toggleEl.getAttribute("aria-label")).toBe("Expand day counters");
    expect(w.toggleEl.getAttribute("aria-expanded")).toBe("false");
    expect(w.toggleEl.querySelector(".cwt-dc-toggle-count")?.textContent).toBe("2");
    expect(w.contentEl.querySelectorAll(".cwt-dc-slot")).toHaveLength(0);
    expect(w.contentEl.isConnected).toBe(false);
    expect(w.contentEl.textContent).not.toContain("Новый год");

    w.toggleEl.click();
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

    // Disabled widget detaches toggle and content completely (no empty space).
    const host = document.createElement("div");
    host.append(w.toggleEl, w.contentEl);
    p.options.dayCounters = { ...dc, showInSidebar: false };
    w.update();
    expect(w.toggleEl.isConnected).toBe(false);
    expect(w.contentEl.isConnected).toBe(false);
    expect(w.toggleEl.classList.contains("is-visible")).toBe(false);
  });

  it("supports cards style, label fallbacks and full-calendar toggle", () => {
    const dc = baseDc();
    dc.showInFullCalendar = false;
    dc.style = "cards";
    dc.labelFormat = "emoji";
    dc.events[1].emoji = "";
    const p = makePlugin(dc);
    const full = widget(p, "full");
    expect(full.update()).toBe(false);
    expect(full.toggleEl.classList.contains("is-visible")).toBe(false);
    p.options.dayCounters = {
      ...dc,
      showInFullCalendar: true,
      labelFormat: "emoji",
      events: dc.events.map((e) => (e.id === "u1" ? { ...e, emoji: "" } : e)),
    };
    expect(full.update()).toBe(true);
    expect(full.contentEl.classList.contains("is-cards")).toBe(true);
    expect(full.contentEl.querySelectorAll(".cwt-dc-slot")).toHaveLength(2);
    // emoji-only falls back to title when there is no emoji
    expect(full.contentEl.querySelectorAll(".cwt-dc-label")[1].textContent).toBe("Запуск");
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
        expect(w.contentEl.classList.contains("is-chips")).toBe(true);
        const label = w.contentEl.querySelectorAll(".cwt-dc-label")[0].textContent;
        if (format === "emoji") expect(label).toBe("👨‍👩‍👧‍👦");
        if (format === "emoji-title") expect(label).toBe("👨‍👩‍👧‍👦 Семья");
        if (format === "title") expect(label).toBe("Семья");
      }
    }
  });

  it("collapsed mode hides slot contents and expands cleanly with persisted state", async () => {
    const dc = baseDc();
    const p = makePlugin({ ...dc, collapsed: true });
    const w = widget(p);
    w.update();
    expect(w.toggleEl.getAttribute("aria-label")).toBe("Expand day counters");
    expect(w.contentEl.querySelectorAll(".cwt-dc-slot")).toHaveLength(0);
    expect(w.contentEl.textContent).not.toContain("Новый год");
    expect(w.toggleEl.querySelector(".cwt-dc-toggle-count")?.textContent).toBe("2");
    w.toggleEl.click();
    await flush();
    const patch = (p.writeOptions.mock.calls[0][0] as (o: unknown) => unknown)({
      dayCounters: { ...dc, collapsed: true },
    }) as { dayCounters: { collapsed: boolean } };
    expect(patch.dayCounters.collapsed).toBe(false);
    p.options.dayCounters = { ...dc, ...patch.dayCounters };
    w.update();
    expect(w.contentEl.querySelectorAll(".cwt-dc-slot")).toHaveLength(2);
    expect(w.contentEl.textContent).toContain("🎄 Новый год");
    expect(w.contentEl.textContent).toContain("💎 Запуск");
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

  it("keeps the compact toggle right after the title and still mounts header content idempotently", () => {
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
    const toggleEl = document.createElement("button");
    const widgetEl = document.createElement("div");
    const row = document.createElement("div");
    for (let i = 0; i < 3; i++) {
      expect(placeCounterToggle(calendarEl, toggleEl)).toBe(true);
      placeCounterWidget({ widget: widgetEl, calendarEl, row, placement: "header", after: toggleEl });
    }
    expect(Array.from(nav.children)).toEqual([title, toggleEl, menu, widgetEl, right]);
    expect(title.contains(toggleEl)).toBe(false);
    expect(widgetEl.parentElement).toBe(nav);
    expect(row.isConnected).toBe(false);
  });

  it("keeps the compact toggle fixed in the header while content moves above/below", () => {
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
    const toggleEl = document.createElement("button");
    const contentEl = document.createElement("div");
    const row = document.createElement("div");
    row.className = "cwt-dc-row";

    placeCounterToggle(calendarEl, toggleEl);
    placeCounterWidget({ widget: contentEl, calendarEl, row, placement: "above" });
    expect(Array.from(nav.children)).toEqual([title, toggleEl, right]);
    expect(toggleEl.previousElementSibling).toBe(title);
    expect(row.parentElement).toBe(container);
    expect(row.nextElementSibling).toBe(grid);
    expect(contentEl.parentElement).toBe(row);

    placeCounterWidget({ widget: contentEl, calendarEl, row, placement: "below" });
    expect(Array.from(nav.children)).toEqual([title, toggleEl, right]);
    expect(toggleEl.previousElementSibling).toBe(title);
    expect(row.parentElement).toBe(calendarEl);
    expect(row.previousElementSibling).toBe(container);
    expect(contentEl.parentElement).toBe(row);
    expect(calendarEl.querySelectorAll(".cwt-dc-row")).toHaveLength(1);
  });

  it("header without right-nav places content after the compact toggle", () => {
    const calendarEl = document.createElement("div");
    const nav = document.createElement("div");
    nav.className = "nav";
    const title = document.createElement("div");
    title.className = "title";
    nav.append(title);
    const grid = document.createElement("table");
    grid.className = "calendar";
    calendarEl.append(nav, grid);
    const toggleEl = document.createElement("button");
    const widgetEl = document.createElement("div");
    const row = document.createElement("div");
    placeCounterToggle(calendarEl, toggleEl);
    placeCounterWidget({ widget: widgetEl, calendarEl, row, placement: "header", after: toggleEl });
    expect(Array.from(nav.children)).toEqual([title, toggleEl, widgetEl]);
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
