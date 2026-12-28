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
import { chooseCounterPlacement, placeCounterWidget } from "../dayCountersLayout";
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
  proto.addClass = function (this: Element, cls: string) {
    for (const c of cls.split(/\s+/).filter(Boolean)) this.classList.add(c);
    return this;
  };
  proto.removeClass = function (this: Element, cls: string) {
    for (const c of cls.split(/\s+/).filter(Boolean)) this.classList.remove(c);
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
    const slots = w.el.querySelectorAll(".cwt-dc-slot");
    expect(slots).toHaveLength(2);
    expect(slots[0].getAttribute("data-kind")).toBe("countdown");
    expect(slots[1].getAttribute("data-kind")).toBe("countup");
    expect(slots[0].textContent).toContain("🎄 Новый год");
    expect(slots[0].textContent).toContain("1 d");
    expect(slots[1].textContent).toContain("5 d");
    expect(w.el.querySelectorAll(".cwt-dc-dir[data-icon='hourglass']")).toHaveLength(1);
    expect(w.el.querySelectorAll(".cwt-dc-dir[data-icon='history']")).toHaveLength(1);
    expect(w.el.querySelectorAll(".cwt-dc-pick")).toHaveLength(2);
    expect(w.el.querySelectorAll(".cwt-dc-move")).toHaveLength(4);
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
    nav.append(title);
    title.after(w.el);
    expect(title.contains(w.el)).toBe(false);
    w.el.querySelector<HTMLButtonElement>(".cwt-dc-body")?.click();
    await flush();
    expect(p.openCounterNote).toHaveBeenCalledTimes(1);
    expect((p.openCounterNote.mock.calls[0][0] as { id: string }).id).toBe("c1");
    expect(navClick).not.toHaveBeenCalled();
    expect(titleClick).not.toHaveBeenCalled();
    w.el.querySelectorAll<HTMLButtonElement>(".cwt-dc-pick")[1].click();
    await flush();
    expect(p.show).toHaveBeenCalledTimes(1);
    expect(p.openCounterNote).toHaveBeenCalledTimes(1);
    title.click();
    expect(titleClick).toHaveBeenCalledTimes(1);
  });

  it("collapse hides slots and persists per-variant state; expand brings them back", async () => {
    const dc = baseDc();
    const p = makePlugin(dc);
    const w = widget(p);
    w.update();
    w.el.querySelector<HTMLButtonElement>(".cwt-dc-collapse")?.click();
    await flush();
    expect(p.writeOptions).toHaveBeenCalledTimes(1);
    const patch = (p.writeOptions.mock.calls[0][0] as (o: unknown) => unknown)({
      dayCounters: dc,
    }) as { dayCounters: { collapsed: boolean; collapsedFull: boolean } };
    expect(patch.dayCounters.collapsed).toBe(true);
    expect(patch.dayCounters.collapsedFull).toBe(false);

    p.options.dayCounters = { ...dc, collapsed: true };
    w.update();
    expect(w.el.querySelectorAll(".cwt-dc-slot")).toHaveLength(0);
    w.el.querySelector<HTMLButtonElement>(".cwt-dc-expand")?.click();
    await flush();
    const expandPatch = (p.writeOptions.mock.calls[1][0] as (o: unknown) => unknown)({
      dayCounters: { ...dc, collapsed: true },
    }) as { dayCounters: { collapsed: boolean } };
    expect(expandPatch.dayCounters.collapsed).toBe(false);
  });

  it("moves a slot with the accessible up/down buttons and clears empty widget", async () => {
    const dc = baseDc();
    const p = makePlugin(dc);
    const w = widget(p);
    w.update();
    const moveButtons = w.el.querySelectorAll<HTMLButtonElement>(".cwt-dc-move");
    moveButtons[1].click(); // move slot 0 right
    await flush();
    const patch = (p.writeOptions.mock.calls[0][0] as (o: unknown) => unknown)({
      dayCounters: dc,
    }) as { dayCounters: { slots: Array<string | null> } };
    expect(patch.dayCounters.slots.slice(0, 2)).toEqual(["u1", "c1"]);

    // Disabled widget detaches completely (no empty space).
    const host = document.createElement("div");
    host.append(w.el);
    p.options.dayCounters = { ...dc, showInSidebar: false };
    w.update();
    expect(w.el.isConnected).toBe(false);
    expect(host.childElementCount).toBe(0);
  });

  it("supports cards style, label fallbacks and full-calendar toggle", () => {
    const dc = baseDc();
    dc.showInFullCalendar = false;
    dc.style = "cards";
    dc.labelFormat = "emoji";
    dc.events[1].emoji = "";
    const p = makePlugin(dc);
    const full = widget(p, "full");
    full.update();
    expect(full.el.isConnected).toBe(false);
    p.options.dayCounters = {
      ...dc,
      showInFullCalendar: true,
      labelFormat: "emoji",
      events: dc.events.map((e) => (e.id === "u1" ? { ...e, emoji: "" } : e)),
    };
    full.update();
    expect(full.el.classList.contains("is-cards")).toBe(true);
    expect(full.el.querySelectorAll(".cwt-dc-slot")).toHaveLength(2);
    // emoji-only falls back to title when there is no emoji
    expect(full.el.querySelectorAll(".cwt-dc-label")[1].textContent).toBe("Запуск");
  });
});

describe("sidebar placement (jsdom)", () => {
  it("chooses header only when width fits; long names/narrow panel use own row", () => {
    expect(
      chooseCounterPlacement({
        panelWidth: 220,
        titleWidth: 110,
        rightWidth: 100,
        slots: [{ title: "A", emoji: "" }],
        style: "chips",
      }),
    ).toBe("row");
    expect(
      chooseCounterPlacement({
        panelWidth: 640,
        titleWidth: 120,
        rightWidth: 110,
        slots: [{ title: "A", emoji: "🎄" }],
        style: "chips",
      }),
    ).toBe("header");
    expect(
      chooseCounterPlacement({
        panelWidth: 420,
        titleWidth: 120,
        rightWidth: 110,
        slots: [{ title: "Очень длинное название события", emoji: "🎄" }],
        style: "cards",
      }),
    ).toBe("row");
    expect(
      chooseCounterPlacement({
        panelWidth: 0,
        titleWidth: 0,
        rightWidth: 0,
        slots: [],
        style: "chips",
      }),
    ).toBe("row");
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
    expect(title.contains(widgetEl)).toBe(false);
    expect(row.isConnected).toBe(false);
    expect(calendarEl.querySelectorAll(".cwt-dc-row")).toHaveLength(0);

    for (let i = 0; i < 3; i++) {
      placeCounterWidget({ widget: widgetEl, calendarEl, row, placement: "row" });
    }
    expect(calendarEl.querySelectorAll(".cwt-dc-row")).toHaveLength(1);
    expect(row.parentElement).toBe(calendarEl);
    expect(row.nextElementSibling).toBe(grid);
    expect(widgetEl.parentElement).toBe(row);
    expect(calendarEl.querySelectorAll(".cwt-dc-row")).toHaveLength(1);
  });
});
