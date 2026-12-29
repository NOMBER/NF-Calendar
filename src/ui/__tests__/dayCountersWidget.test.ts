/** @jest-environment jsdom */
jest.mock(
  "obsidian",
  () => {
    const menus: Array<Record<string, unknown>> = [];
    class Menu {
      static instances: Array<Record<string, unknown>> = menus;
      items: Array<Record<string, unknown>> = [];
      hidden = false;
      hideCb: (() => void) | null = null;
      constructor() {
        Menu.instances.push(this as unknown as Record<string, unknown>);
      }
      addItem(cb: (item: Record<string, unknown>) => void): this {
        const item: Record<string, unknown> = {
          title: "",
          icon: "",
          disabled: false,
          onClick: null,
        };
        item.setTitle = (v: string) => {
          item.title = v;
          return item;
        };
        item.setIcon = (v: string) => {
          item.icon = v;
          return item;
        };
        item.setDisabled = (v: boolean) => {
          item.disabled = v;
          return item;
        };
        item.onClick = (fn: () => void) => {
          item.onClick = fn;
          return item;
        };
        cb(item);
        this.items.push(item);
        return this;
      }
      addSeparator(): this {
        this.items.push({ separator: true });
        return this;
      }
      showAtPosition(pos: { x: number; y: number }): this {
        (this as unknown as { pos: unknown }).pos = pos;
        return this;
      }
      showAtMouseEvent(): this {
        return this;
      }
      onHide(cb: () => void): this {
        this.hideCb = cb;
        return this;
      }
      hide(): void {
        this.hidden = true;
        this.hideCb?.();
      }
    }
    return {
      setIcon: (el: HTMLElement, icon: string) => {
        el.setAttribute("data-icon", icon);
      },
      Menu,
      Modal: class {},
      Notice: class {},
    };
  },
  { virtual: true },
);

import { Menu } from "obsidian";
import { DayCountersWidget } from "../dayCounters";
import {
  COMPACT_ITEM_GAP,
  COMPACT_TITLE_MARGIN,
  chooseCompactPlacement,
  chooseCounterPlacement,
  compactHeaderFits,
  estimateCompactStripWidth,
  estimateCounterWidgetWidth,
  placeCounterHeaderItem,
  placeCounterWidget,
  resolveCounterPlacement,
} from "../dayCountersLayout";
import { counterToday } from "../counterState";
import { setLanguage, t } from "src/core/i18n";
import { sanitizeDayCounters } from "src/core/dayCounters";
import { resetExclusiveMenuForTests } from "../exclusiveMenu";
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
  resetExclusiveMenuForTests();
  (
    Menu as unknown as { instances: unknown[] }
  ).instances.length = 0;
  setLanguage("en");
});

function makePlugin(dc: ReturnType<typeof sanitizeDayCounters>) {
  return {
    options: { dayCounters: dc },
    writeOptions: jest.fn(
      (_fn: (o: { dayCounters: ReturnType<typeof sanitizeDayCounters> }) => unknown) =>
        Promise.resolve(),
    ),
    openCounterNote: jest.fn((_ev: unknown) => Promise.resolve()),
    revealDateInCalendar: jest.fn((_iso: string) => Promise.resolve()),
    openDayCounters: jest.fn(() => Promise.resolve()),
    show: jest.fn((_modal: unknown) => undefined),
    app: {},
  };
}

interface FakeMenuItem {
  title?: string;
  icon?: string;
  disabled?: boolean;
  onClick?: (() => void) | null;
  separator?: boolean;
}
interface FakeMenu {
  items: FakeMenuItem[];
  pos?: { x: number; y: number };
  hidden: boolean;
}
function lastMenu(): FakeMenu {
  const menus = (Menu as unknown as { instances: FakeMenu[] }).instances;
  return menus[menus.length - 1];
}
function menuByTitle(menu: FakeMenu, title: string): FakeMenuItem | undefined {
  return menu.items.find((i) => i.title === title);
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
    slots: ["c1", "u1", null, null, null],
    align: "center",
    style: "minimal",
    labelFormat: "emoji",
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
  it("renders persistent compact signed values and no permanent expanded panel", () => {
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
    expect(items[0].getAttribute("aria-haspopup")).toBe("menu");
    expect(w.compactEl.classList.contains("is-style-minimal")).toBe(true);
    expect(w.compactEl.getAttribute("data-style")).toBe("minimal");
    expect(w.compactEl.classList.contains("is-align-left")).toBe(true);
    expect(w.compactEl.querySelector('[data-icon="hourglass"]')).toBeNull();
    expect(w.compactEl.querySelector(".cwt-dc-disclosure")).toBeNull();
    expect(w.compactEl.querySelector(".cwt-dc-slot")).toBeNull();
    expect("contentEl" in w).toBe(false);
  });

  it("uses one visual tooltip per compact control (aria-label only, no duplicate title)", () => {
    const p = makePlugin(baseDc());
    const w = widget(p);
    w.update();
    const controls = Array.from(w.compactEl.querySelectorAll<HTMLElement>("button"));
    expect(controls).toHaveLength(2);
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
    let items = w.compactEl.querySelectorAll(".cwt-dc-compact-item");
    expect(items).toHaveLength(3);
    expect(items[0].textContent).toBe("🎄−1d");
    expect(items[1].textContent).toBe("💎+5d");
    // No-emoji fallback uses the compact title, and day 0 is plain 0.
    expect(items[2].textContent).toBe("Сегодня0d");

    setLanguage("ru");
    w.update();
    items = w.compactEl.querySelectorAll(".cwt-dc-compact-item");
    expect(items[0].textContent).toBe("🎄−1 д");
    expect(items[1].textContent).toBe("💎+5 д");
    expect(items[2].textContent).toBe("Сегодня0 д");
    setLanguage("en");
  });

  it("shows no reorder actions for one counter and opens a compact menu on click", async () => {
    const dc = baseDc();
    dc.slotCount = 1;
    dc.slots = ["c1", null, null, null, null];
    const p = makePlugin(dc);
    const w = widget(p);
    w.update();
    expect(w.compactEl.querySelectorAll(".cwt-dc-compact-item")).toHaveLength(1);
    w.compactEl
      .querySelector<HTMLButtonElement>(".cwt-dc-compact-item")!
      .getBoundingClientRect = () =>
      ({
        left: 12,
        top: 4,
        right: 70,
        bottom: 22,
        width: 58,
        height: 18,
        x: 12,
        y: 4,
        toJSON: () => ({}),
      }) as DOMRect;
    w.compactEl.querySelector<HTMLButtonElement>(".cwt-dc-compact-item")!.click();
    const menu = lastMenu();
    expect(menu.pos).toEqual({ x: 12, y: 26 });
    expect(menuByTitle(menu, t("dc.widget.choose"))).toBeTruthy();
    expect(menuByTitle(menu, t("dc.action.openNote"))).toBeTruthy();
    expect(menuByTitle(menu, t("dc.action.goToDate"))).toBeTruthy();
    expect(menuByTitle(menu, t("dc.widget.manager"))).toBeTruthy();
    expect(menuByTitle(menu, t("dc.menu.moveLeft"))).toBeUndefined();
    expect(menuByTitle(menu, t("dc.menu.moveRight"))).toBeUndefined();
    // Clicking a compact value opens the menu, not the note directly.
    await flush();
    expect(p.openCounterNote).not.toHaveBeenCalled();
  });

  it("compact menu actions choose event, open note/date and manager; does not bubble to title/nav", async () => {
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
    nav.append(title, w.compactEl);
    expect(title.contains(w.compactEl)).toBe(false);

    w.compactEl.querySelector<HTMLButtonElement>(".cwt-dc-compact-item")!.click();
    let menu = lastMenu();
    menuByTitle(menu, t("dc.widget.choose"))?.onClick?.();
    expect(p.show).toHaveBeenCalledTimes(1);
    expect(titleClick).not.toHaveBeenCalled();
    expect(navClick).not.toHaveBeenCalled();

    w.compactEl.querySelector<HTMLButtonElement>(".cwt-dc-compact-item")!.click();
    menu = lastMenu();
    menuByTitle(menu, t("dc.action.openNote"))?.onClick?.();
    await flush();
    expect(p.openCounterNote).toHaveBeenCalledTimes(1);
    expect((p.openCounterNote.mock.calls[0][0] as { id: string }).id).toBe("c1");

    w.compactEl.querySelector<HTMLButtonElement>(".cwt-dc-compact-item")!.click();
    menu = lastMenu();
    menuByTitle(menu, t("dc.action.goToDate"))?.onClick?.();
    await flush();
    expect(p.revealDateInCalendar).toHaveBeenCalledWith("2026-05-11");

    w.compactEl.querySelector<HTMLButtonElement>(".cwt-dc-compact-item")!.click();
    menu = lastMenu();
    menuByTitle(menu, t("dc.widget.manager"))?.onClick?.();
    await flush();
    expect(p.openDayCounters).toHaveBeenCalledTimes(1);
  });

  it("menu reorder works on occupied slots and disables edge actions", async () => {
    const dc = baseDc();
    const p = makePlugin(dc);
    const w = widget(p);
    w.update();
    const items = w.compactEl.querySelectorAll<HTMLButtonElement>(".cwt-dc-compact-item");

    items[1].click();
    let menu = lastMenu();
    expect(menuByTitle(menu, t("dc.menu.moveLeft"))?.disabled).toBe(false);
    expect(menuByTitle(menu, t("dc.menu.moveRight"))?.disabled).toBe(true);
    menuByTitle(menu, t("dc.menu.moveLeft"))?.onClick?.();
    await flush();
    const patch = (p.writeOptions.mock.calls[0][0] as (o: unknown) => unknown)({
      dayCounters: dc,
    }) as { dayCounters: { slots: Array<string | null> } };
    expect(patch.dayCounters.slots.slice(0, 2)).toEqual(["u1", "c1"]);

    items[0].click();
    menu = lastMenu();
    expect(menuByTitle(menu, t("dc.menu.moveLeft"))?.disabled).toBe(true);
    expect(menuByTitle(menu, t("dc.menu.moveRight"))?.disabled).toBe(false);
  });

  it("drag-and-drop on compact values reorders slots without visible handles", async () => {
    const dc = baseDc();
    const p = makePlugin(dc);
    const w = widget(p);
    w.update();
    const items = w.compactEl.querySelectorAll<HTMLButtonElement>(".cwt-dc-compact-item");
    const store: Record<string, string> = {};
    const dataTransfer = {
      setData: (k: string, v: string) => {
        store[k] = v;
      },
      getData: (k: string) => store[k] ?? "",
    };
    const dragStart = new Event("dragstart", { bubbles: true });
    Object.defineProperty(dragStart, "dataTransfer", { value: dataTransfer });
    items[0].dispatchEvent(dragStart);
    const drop = new Event("drop", { bubbles: true });
    Object.defineProperty(drop, "dataTransfer", { value: dataTransfer });
    items[1].dispatchEvent(drop);
    await flush();
    const patch = (p.writeOptions.mock.calls[0][0] as (o: unknown) => unknown)({
      dayCounters: dc,
    }) as { dayCounters: { slots: Array<string | null> } };
    expect(patch.dayCounters.slots.slice(0, 2)).toEqual(["u1", "c1"]);
  });

  it("support full-calendar compact values without any permanent panel or discarded values", () => {
    const dc = baseDc();
    dc.collapsedFull = true;
    const p = makePlugin(dc);
    const full = widget(p, "full");
    expect(full.update()).toBe(true);
    expect(full.compactEl.querySelectorAll(".cwt-dc-compact-item")).toHaveLength(2);
    expect(full.compactEl.querySelector(".cwt-dc-slot")).toBeNull();
    expect("contentEl" in full).toBe(false);
    full.compactEl.querySelector<HTMLButtonElement>(".cwt-dc-compact-item")!.click();
    expect(lastMenu().items.length).toBeGreaterThan(0);

    p.options.dayCounters = { ...dc, showInFullCalendar: false };
    full.update();
    expect(full.compactEl.isConnected).toBe(false);
    expect(full.compactEl.classList.contains("is-visible")).toBe(false);
  });

  it("supports alignment classes, compound emoji and custom colours on compact values", () => {
    const base = baseDc();
    base.events = base.events.map((e) =>
      e.id === "c1" ? { ...e, title: "Семья", emoji: "👨‍👩‍👧‍👦", color: "red" } : e,
    );
    for (const align of ["left", "center", "right"] as const) {
      const p = makePlugin({ ...base, widgetPlacement: "above", align });
      const w = widget(p);
      w.update();
      expect(w.compactEl.classList.contains(`is-align-${align}`)).toBe(true);
      const items = w.compactEl.querySelectorAll(".cwt-dc-compact-item");
      expect(items[0].textContent).toBe("👨‍👩‍👧‍👦−1d");
      expect(items[0].getAttribute("data-cwt-color")).toBe("red");
      expect(items[0].querySelector(".cwt-dc-compact-emoji")?.textContent).toBe("👨‍👩‍👧‍👦");
    }
    // Auto always follows the header alignment (left), even if stored align differs.
    const auto = widget(makePlugin({ ...base, widgetPlacement: "auto", align: "right" }));
    auto.update();
    expect(auto.compactEl.classList.contains("is-align-left")).toBe(true);
    expect(auto.compactEl.classList.contains("is-align-right")).toBe(false);
  });

  it("handles long fallback titles and large signed values without replacing values with counts", () => {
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

  it("detaches compact values completely when the widget is disabled", () => {
    const dc = baseDc();
    const p = makePlugin(dc);
    const w = widget(p);
    w.update();
    const host = document.createElement("div");
    document.body.append(host);
    host.append(w.compactEl);
    p.options.dayCounters = { ...dc, showInSidebar: false };
    w.update();
    expect(w.compactEl.isConnected).toBe(false);
    expect(host.childElementCount).toBe(0);
    expect(w.compactEl.classList.contains("is-visible")).toBe(false);
    host.remove();
  });

  it("renders Emoji only, Emoji + title and Title only labels with fallback", () => {
    const p = makePlugin({ ...baseDc(), labelFormat: "emoji" });
    const w = widget(p);
    w.update();
    let first = w.compactEl.querySelectorAll<HTMLElement>(".cwt-dc-compact-item")[0];
    expect(first.querySelector(".cwt-dc-compact-emoji")?.textContent).toBe("🎄");
    expect(first.querySelector(".cwt-dc-compact-label")).toBeNull();
    expect(first.textContent).toBe("🎄−1d");

    p.options.dayCounters = { ...p.options.dayCounters, labelFormat: "emoji-title" };
    w.update();
    first = w.compactEl.querySelectorAll<HTMLElement>(".cwt-dc-compact-item")[0];
    expect(first.querySelector(".cwt-dc-compact-emoji")?.textContent).toBe("🎄");
    expect(first.querySelector(".cwt-dc-compact-label")?.textContent).toBe("Новый год");
    expect(first.textContent).toBe("🎄Новый год−1d");

    p.options.dayCounters = { ...p.options.dayCounters, labelFormat: "title" };
    w.update();
    first = w.compactEl.querySelectorAll<HTMLElement>(".cwt-dc-compact-item")[0];
    expect(first.querySelector(".cwt-dc-compact-emoji")).toBeNull();
    expect(first.querySelector(".cwt-dc-compact-label")?.textContent).toBe("Новый год");
    expect(first.textContent).toBe("Новый год−1d");

    // Emoji-only falls back to the title when the event has no emoji.
    p.options.dayCounters = {
      ...p.options.dayCounters,
      labelFormat: "emoji",
      events: p.options.dayCounters.events.map((e) =>
        e.id === "c1" ? { ...e, emoji: "" } : e,
      ),
    };
    w.update();
    first = w.compactEl.querySelectorAll<HTMLElement>(".cwt-dc-compact-item")[0];
    expect(first.querySelector(".cwt-dc-compact-emoji")).toBeNull();
    expect(first.querySelector(".cwt-dc-compact-label")?.textContent).toBe("Новый год");
    expect(first.textContent).toBe("Новый год−1d");
  });

  it("keeps full-title tooltips on card labels for truncation without touching Minimal/Chips", () => {
    const longTitle = "Очень длинное название события для проверки сокращения";
    const base = baseDc();
    base.events = base.events.map((e) =>
      e.id === "c1" ? { ...e, title: longTitle } : e,
    );
    const p = makePlugin({
      ...base,
      widgetPlacement: "above",
      style: "cards",
      labelFormat: "emoji-title",
    });
    const w = widget(p);
    w.update();
    const item = w.compactEl.querySelector<HTMLElement>(".cwt-dc-compact-item")!;
    const label = item.querySelector<HTMLElement>(".cwt-dc-compact-label")!;
    const value = item.querySelector<HTMLElement>(".cwt-dc-compact-value")!;
    expect(label.textContent).toBe(longTitle);
    expect(label.getAttribute("title")).toBe(longTitle);
    expect(item.hasAttribute("title")).toBe(false);
    expect(value.textContent).toBe("−1d");
    expect(item.querySelectorAll(".cwt-dc-compact-emoji, .cwt-dc-compact-label, .cwt-dc-compact-value")).toHaveLength(3);

    p.options.dayCounters = { ...p.options.dayCounters, style: "minimal" };
    w.update();
    const minimalLabel = w.compactEl.querySelector<HTMLElement>(".cwt-dc-compact-label")!;
    expect(minimalLabel.hasAttribute("title")).toBe(false);
  });

  it("applies Minimal / Chips / Cards styles by placement (Auto always Minimal)", () => {
    for (const style of ["minimal", "chips", "cards"] as const) {
      const auto = widget(makePlugin({ ...baseDc(), style, widgetPlacement: "auto" }));
      auto.update();
      expect(auto.compactEl.classList.contains("is-style-minimal")).toBe(true);
      expect(auto.compactEl.getAttribute("data-style")).toBe("minimal");
      expect(auto.compactEl.classList.contains(`is-style-${style}`)).toBe(style === "minimal");
      for (const placement of ["above", "below"] as const) {
        const p = makePlugin({ ...baseDc(), style, widgetPlacement: placement });
        const w = widget(p);
        w.update();
        expect(w.compactEl.classList.contains(`is-style-${style}`)).toBe(true);
        expect(w.compactEl.getAttribute("data-style")).toBe(style);
        expect(w.compactEl.classList.contains("is-style-minimal")).toBe(style === "minimal");
      }
    }
  });

  it("applies Time format (days vs expanded) and per-event display format immediately", () => {
    const p = makePlugin(baseDc());
    const w = widget(p);
    w.update();
    let values = Array.from(w.compactEl.querySelectorAll(".cwt-dc-compact-value")).map(
      (el) => el.textContent,
    );
    expect(values).toEqual(["−1d", "+5d"]);

    p.options.dayCounters = { ...p.options.dayCounters, timeFormat: "expanded" };
    w.update();
    values = Array.from(w.compactEl.querySelectorAll(".cwt-dc-compact-value")).map(
      (el) => el.textContent,
    );
    expect(values[0]).toContain("1 day");
    expect(values[0]).toContain("2026-05-11");
    expect(values[1]).toContain("5 days");
    expect(values[1]).not.toBe("+5d");

    // Per-event override (days) wins over global expanded and vice versa.
    p.options.dayCounters = {
      ...p.options.dayCounters,
      timeFormat: "days",
      events: p.options.dayCounters.events.map((e) =>
        e.id === "c1" ? { ...e, displayFormat: "expanded" } : e,
      ),
    };
    w.update();
    values = Array.from(w.compactEl.querySelectorAll(".cwt-dc-compact-value")).map(
      (el) => el.textContent,
    );
    expect(values[0]).toContain("2026-05-11");
    expect(values[1]).toBe("+5d");
  });

  it("shows 3 slots in Auto and all 5 in Above/Below without losing hidden assignments", () => {
    const base = baseDc();
    const events = [
      ...base.events,
      { kind: "countdown" as const, id: "c2", title: "Третий", date: "2026-05-12", emoji: "🔥", order: 2 },
      { kind: "countup" as const, id: "u2", title: "Четвёртый", date: "2026-05-04", emoji: "🌊", order: 3 },
      { kind: "countdown" as const, id: "c3", title: "Пятый", date: "2026-05-13", emoji: "⭐", order: 4 },
    ];
    const dc = sanitizeDayCounters({
      ...base,
      events,
      slotCount: 5,
      slots: ["c1", "u1", "c2", "u2", "c3"],
      widgetPlacement: "auto",
    });
    const p = makePlugin(dc);
    const w = widget(p);
    w.update();
    expect(w.compactEl.querySelectorAll(".cwt-dc-compact-item")).toHaveLength(3);
    expect(
      Array.from(w.compactEl.querySelectorAll(".cwt-dc-compact-item")).map((el) =>
        el.getAttribute("data-slot"),
      ),
    ).toEqual(["0", "1", "2"]);

    p.options.dayCounters = { ...dc, widgetPlacement: "below" };
    w.update();
    expect(w.compactEl.querySelectorAll(".cwt-dc-compact-item")).toHaveLength(5);
    expect(
      Array.from(w.compactEl.querySelectorAll(".cwt-dc-compact-item")).map((el) =>
        el.getAttribute("data-id"),
      ),
    ).toEqual(["c1", "u1", "c2", "u2", "c3"]);

    p.options.dayCounters = { ...dc, widgetPlacement: "auto" };
    w.update();
    expect(w.compactEl.querySelectorAll(".cwt-dc-compact-item")).toHaveLength(3);
    // Hidden assignments survived the round-trip.
    expect(p.options.dayCounters.slots).toEqual(["c1", "u1", "c2", "u2", "c3"]);

    p.options.dayCounters = { ...dc, widgetPlacement: "above" };
    w.update();
    expect(w.compactEl.querySelectorAll(".cwt-dc-compact-item")).toHaveLength(5);

    // Full calendar also follows the Auto cap (3 visible), and shows all 5 above/below.
    p.options.dayCounters = dc;
    const full = widget(p, "full");
    full.update();
    expect(full.compactEl.querySelectorAll(".cwt-dc-compact-item")).toHaveLength(3);
    p.options.dayCounters = { ...dc, widgetPlacement: "above" };
    full.update();
    expect(full.compactEl.querySelectorAll(".cwt-dc-compact-item")).toHaveLength(5);
  });

  it("reorders 5-slot menu items and hides actions for hidden Auto slots", async () => {
    const base = baseDc();
    const dc = sanitizeDayCounters({
      ...base,
      events: [
        ...base.events,
        { kind: "countdown", id: "c2", title: "Третий", date: "2026-05-12", emoji: "🔥", order: 2 },
        { kind: "countup", id: "u2", title: "Четвёртый", date: "2026-05-04", emoji: "🌊", order: 3 },
        { kind: "countdown", id: "c3", title: "Пятый", date: "2026-05-13", emoji: "⭐", order: 4 },
      ],
      slotCount: 5,
      slots: ["c1", "u1", "c2", "u2", "c3"],
      widgetPlacement: "below",
    });
    const p = makePlugin(dc);
    const w = widget(p);
    w.update();
    const items = w.compactEl.querySelectorAll<HTMLButtonElement>(".cwt-dc-compact-item");
    expect(items).toHaveLength(5);
    items[4].click();
    let menu = lastMenu();
    expect(menuByTitle(menu, t("dc.menu.moveLeft"))?.disabled).toBe(false);
    expect(menuByTitle(menu, t("dc.menu.moveRight"))?.disabled).toBe(true);
    menuByTitle(menu, t("dc.menu.moveLeft"))?.onClick?.();
    await flush();
    const patch = (p.writeOptions.mock.calls[0][0] as (o: unknown) => unknown)({
      dayCounters: dc,
    }) as { dayCounters: { slots: Array<string | null> } };
    expect(patch.dayCounters.slots).toEqual(["c1", "u1", "c2", "c3", "u2"]);
    expect(patch.dayCounters.slots).toHaveLength(5);

    // In Auto only 3 visible; third visible has no move-right even though slots 4/5 exist.
    p.options.dayCounters = { ...dc, widgetPlacement: "auto" };
    w.update();
    const autoItems = w.compactEl.querySelectorAll<HTMLButtonElement>(".cwt-dc-compact-item");
    expect(autoItems).toHaveLength(3);
    autoItems[2].click();
    menu = lastMenu();
    expect(menuByTitle(menu, t("dc.menu.moveRight"))?.disabled).toBe(true);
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

  it("uses actual free header space (not inflated thresholds) for one short counter", () => {
    // CSS contract: 8 px after title, 6 px between counters, 4 px header slack.
    expect(COMPACT_TITLE_MARGIN).toBe(8);
    expect(COMPACT_ITEM_GAP).toBe(6);
    // Real Obsidian 1.15 measurement at a 360px RU sidebar: free=40,
    // one emoji counter=47 -> row; at 380px sidebar free=60 -> fits header.
    expect(compactHeaderFits(40.1, 46.6)).toBe(false);
    expect(compactHeaderFits(60.1, 46.6)).toBe(true);
    expect(compactHeaderFits(47 + 8 + 4, 47)).toBe(true);
    expect(compactHeaderFits(47 + 8 + 3.9, 47)).toBe(false);
    expect(compactHeaderFits(0, 47)).toBe(false);
    expect(compactHeaderFits(100, 0)).toBe(false);
    expect(compactHeaderFits(NaN, 47)).toBe(false);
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
      chooseCompactPlacement({ panelWidth: 200, reservedWidth: 170, items: one }),
    ).toBe("above");
    expect(
      chooseCompactPlacement({ panelWidth: 420, reservedWidth: 170, items: one }),
    ).toBe("header");
    expect(
      chooseCompactPlacement({ panelWidth: 340, reservedWidth: 170, items: three }),
    ).toBe("above");
    expect(
      chooseCompactPlacement({ panelWidth: 380, reservedWidth: 170, items: three }),
    ).toBe("header");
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
