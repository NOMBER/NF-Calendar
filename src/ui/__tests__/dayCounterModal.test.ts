/** @jest-environment jsdom */
jest.mock(
  "obsidian",
  () => {
    class TFile {
      path = "";
      basename = "";
      extension = "md";
    }
    class AbstractInputSuggest {
      app: unknown;
      inputEl: HTMLInputElement;
      constructor(app: unknown, inputEl: HTMLInputElement) {
        this.app = app;
        this.inputEl = inputEl;
      }
      close(): void {}
    }
    class Modal {
      app: unknown;
      modalEl: HTMLElement;
      titleEl: HTMLElement;
      contentEl: HTMLElement;
      constructor(app: unknown) {
        this.app = app;
        this.modalEl = document.createElement("div");
        this.titleEl = document.createElement("div");
        this.contentEl = document.createElement("div");
        this.modalEl.append(this.titleEl, this.contentEl);
        document.body.append(this.modalEl);
      }
      onClose(): void {}
      close(): void {
        this.onClose();
        this.modalEl.remove();
      }
    }
    const setIcon = (el: HTMLElement, icon: string) => {
      el.setAttribute("data-icon", icon);
    };
    class Setting {
      settingEl: HTMLElement;
      infoEl: HTMLElement;
      nameEl: HTMLElement;
      descEl: HTMLElement;
      controlEl: HTMLElement;
      constructor(parent: HTMLElement) {
        this.settingEl = document.createElement("div");
        this.settingEl.className = "setting-item";
        this.infoEl = document.createElement("div");
        this.infoEl.className = "setting-item-info";
        this.nameEl = document.createElement("div");
        this.nameEl.className = "setting-item-name";
        this.descEl = document.createElement("div");
        this.descEl.className = "setting-item-description";
        this.controlEl = document.createElement("div");
        this.controlEl.className = "setting-item-control";
        this.infoEl.append(this.nameEl, this.descEl);
        this.settingEl.append(this.infoEl, this.controlEl);
        parent.append(this.settingEl);
      }
      setName(text: string): this {
        this.nameEl.textContent = text;
        return this;
      }
      setDesc(text: string): this {
        this.descEl.textContent = text;
        return this;
      }
      setHeading(): this {
        this.settingEl.classList.add("setting-item-heading");
        return this;
      }
      addText(cb: (c: unknown) => void): this {
        const input = document.createElement("input");
        this.controlEl.append(input);
        const comp = {
          inputEl: input,
          setPlaceholder: (t: string) => {
            input.placeholder = t;
            return comp;
          },
          setValue: (v: string) => {
            input.value = v;
            return comp;
          },
          onChange: (fn: (v: string) => void) => {
            input.addEventListener("input", () => fn(input.value));
            return comp;
          },
        };
        cb(comp);
        return this;
      }
      addSearch(cb: (c: unknown) => void): this {
        const wrap = document.createElement("div");
        wrap.className = "search-input-container";
        const input = document.createElement("input");
        wrap.append(input);
        this.controlEl.append(wrap);
        const comp = {
          inputEl: input,
          setPlaceholder: (t: string) => {
            input.placeholder = t;
            return comp;
          },
          setValue: (v: string) => {
            input.value = v;
            return comp;
          },
          onChange: (fn: (v: string) => void) => {
            input.addEventListener("input", () => fn(input.value));
            return comp;
          },
        };
        cb(comp);
        return this;
      }
      addDropdown(cb: (c: unknown) => void): this {
        const select = document.createElement("select");
        this.controlEl.append(select);
        const comp = {
          selectEl: select,
          addOption: (value: string, text?: string) => {
            const opt = document.createElement("option");
            opt.value = value;
            opt.textContent = text ?? value;
            select.append(opt);
            return comp;
          },
          setValue: (v: string) => {
            select.value = v;
            return comp;
          },
          onChange: (fn: (v: string) => void) => {
            select.addEventListener("change", () => fn(select.value));
            return comp;
          },
        };
        cb(comp);
        return this;
      }
      addToggle(cb: (c: unknown) => void): this {
        const input = document.createElement("input");
        input.type = "checkbox";
        this.controlEl.append(input);
        const comp = {
          setValue: (v: boolean) => {
            input.checked = v;
            return comp;
          },
          onChange: (fn: (v: boolean) => void) => {
            input.addEventListener("change", () => fn(input.checked));
            return comp;
          },
        };
        cb(comp);
        return this;
      }
      addExtraButton(cb: (c: unknown) => void): this {
        const btn = document.createElement("button");
        this.controlEl.append(btn);
        const comp = {
          setIcon: (icon: string) => {
            setIcon(btn, icon);
            return comp;
          },
          setTooltip: (tip: string) => {
            btn.title = tip;
            return comp;
          },
          onClick: (fn: () => void) => {
            btn.addEventListener("click", fn);
            return comp;
          },
        };
        cb(comp);
        return this;
      }
    }
    return { Modal, Setting, TFile, AbstractInputSuggest, setIcon };
  },
  { virtual: true },
);

import { setLanguage, t } from "src/core/i18n";
import { createDateField } from "src/ui/dateField";
import { DayCounterModal } from "src/ui/modals/dayCounter";
import type { CounterEvent, CounterKind, ICountdownEvent } from "src/core/dayCounters";
import type { App } from "obsidian";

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
    // Real Obsidian forwards each argument to DOMTokenList.add(); spaces throw.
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
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

function makeApp(): App {
  return {
    vault: {
      configDir: ".obsidian",
      getAbstractFileByPath: () => null,
    },
  } as unknown as App;
}

function findSetting(root: HTMLElement, name: string): HTMLElement {
  const items = Array.from(root.querySelectorAll<HTMLElement>(".setting-item"));
  const item = items.find((el) => el.querySelector(".setting-item-name")?.textContent === name);
  if (!item) throw new Error(`setting not found: ${name}`);
  return item;
}

function openModal(existing: CounterEvent | null = null, kind: CounterKind = "countdown") {
  const saved: CounterEvent[] = [];
  const onSave = jest.fn((ev: CounterEvent) => {
    saved.push(ev);
  });
  const modal = new DayCounterModal(
    makeApp(),
    { dateFormat: "DD.MM.YYYY", configDir: ".obsidian", today: "2026-05-10", onSave },
    existing,
    kind,
  );
  modal.onOpen();
  return { modal, onSave, saved };
}

beforeAll(() => {
  installDomHelpers();
  setLanguage("en");
});

beforeEach(() => {
  document.body.replaceChildren();
});

describe("DayCounterModal emoji field and saving", () => {
  it("P0 regression: multi-token className does not throw DOMException in createDateField", () => {
    // Prove the test polyfill matches real DOMTokenList semantics.
    const probe = document.createElement("div") as unknown as {
      addClass: (...c: string[]) => void;
    };
    expect(() => probe.addClass("a b")).toThrow();
    const parent = document.createElement("div");
    const field = createDateField(parent, {
      value: "2026-05-10",
      format: "DD.MM.YYYY",
      label: "Date",
      className: "cwt-dc-field-group cwt-dc-date-field",
      iconLeading: true,
    });
    const wrap = parent.querySelector(".cwt-date-field")!;
    expect(wrap.classList.contains("cwt-dc-field-group")).toBe(true);
    expect(wrap.classList.contains("cwt-dc-date-field")).toBe(true);
    expect(wrap.firstElementChild?.classList.contains("cwt-date-picker-btn")).toBe(true);
    expect(field.getValue()).toBe("2026-05-10");
  });

  it("placeholder is distinct from the value; picker selection is saved", async () => {
    const { modal, onSave } = openModal();
    const emojiInput = modal.contentEl.querySelector<HTMLInputElement>(".cwt-dc-emoji-input")!;
    expect(emojiInput.value).toBe("");
    expect(emojiInput.placeholder).toBe(t("dc.editor.emojiPlaceholder"));
    expect(emojiInput.placeholder).not.toBe("🎄");
    expect(emojiInput.hasAttribute("maxlength")).toBe(false);

    const titleInput = findSetting(modal.contentEl, t("dc.editor.title")).querySelector("input")!;
    titleInput.value = "Новый год";
    titleInput.dispatchEvent(new Event("input", { bubbles: true }));

    // Picker button sits on the left of the input inside the same field group.
    const group = modal.contentEl.querySelector(".cwt-dc-emoji-field")!;
    const children = Array.from(group.children);
    expect(children[0].classList.contains("cwt-dc-emoji-btn")).toBe(true);
    expect(children[1]).toBe(emojiInput);

    group.querySelector<HTMLButtonElement>(".cwt-dc-emoji-btn")!.click();
    expect(document.querySelector(".cwt-dc-emoji-pop")).not.toBeNull();
    const search = document.querySelector<HTMLInputElement>(".cwt-dc-emoji-search")!;
    search.value = "елка";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    document.querySelector<HTMLButtonElement>('.cwt-dc-emoji-item[data-emoji="🎄"]')?.click();
    expect(emojiInput.value).toBe("🎄");
    expect(modal.contentEl.querySelector(".cwt-dc-emoji-pop")).toBeNull();

    modal.contentEl.querySelector<HTMLButtonElement>(".mod-cta")?.click();
    await flush();
    expect(onSave).toHaveBeenCalledTimes(1);
    const saved = onSave.mock.calls[0][0];
    expect(saved.title).toBe("Новый год");
    expect(saved.emoji).toBe("🎄");
    expect(saved.date).toBe("2026-05-10");
    expect(saved.kind).toBe("countdown");
  });

  it("reads manual IME/composition input at save time and survives direction switch", async () => {
    const { modal, onSave } = openModal();
    const titleInput = findSetting(modal.contentEl, t("dc.editor.title")).querySelector("input")!;
    titleInput.value = "Семья";
    titleInput.dispatchEvent(new Event("input", { bubbles: true }));

    let emojiInput = modal.contentEl.querySelector<HTMLInputElement>(".cwt-dc-emoji-input")!;
    emojiInput.value = "👨‍👩‍👧‍👦";
    emojiInput.dispatchEvent(new Event("compositionend", { bubbles: true }));

    // Direction switch re-renders the modal but preserves the live emoji value.
    const kindSelect = findSetting(modal.contentEl, t("dc.editor.kind")).querySelector("select")!;
    kindSelect.value = "countup";
    kindSelect.dispatchEvent(new Event("change", { bubbles: true }));
    emojiInput = modal.contentEl.querySelector<HTMLInputElement>(".cwt-dc-emoji-input")!;
    expect(emojiInput.value).toBe("👨‍👩‍👧‍👦");

    // Edit manually after switching (system panel style input event).
    emojiInput.value = "❤️‍🔥";
    emojiInput.dispatchEvent(new Event("input", { bubbles: true }));
    modal.contentEl.querySelector<HTMLButtonElement>(".mod-cta")?.click();
    await flush();
    expect(onSave).toHaveBeenCalledTimes(1);
    const saved = onSave.mock.calls[0][0];
    expect(saved.kind).toBe("countup");
    expect(saved.emoji).toBe("❤️‍🔥");
    expect("repeat" in saved).toBe(false);
  });

  it("edits and clears an existing compound emoji without losing it on unrelated edits", async () => {
    const existing: ICountdownEvent = {
      kind: "countdown",
      id: "saved-id",
      title: "Старое",
      date: "2026-06-01",
      emoji: "👨‍👩‍👧‍👦",
      color: null,
      notePath: null,
      archived: false,
      pinned: false,
      order: 2,
      displayFormat: "inherit",
      repeat: "none",
      repeatEvery: 1,
      afterReach: "archive",
    };
    const first = openModal(existing);
    const input = first.modal.contentEl.querySelector<HTMLInputElement>(".cwt-dc-emoji-input")!;
    expect(input.value).toBe("👨‍👩‍👧‍👦");
    first.modal.contentEl.querySelector<HTMLButtonElement>(".mod-cta")?.click();
    await flush();
    expect(first.onSave.mock.calls[0][0].emoji).toBe("👨‍👩‍👧‍👦");
    expect(first.onSave.mock.calls[0][0].id).toBe("saved-id");

    document.body.replaceChildren();
    const second = openModal(existing);
    const input2 = second.modal.contentEl.querySelector<HTMLInputElement>(".cwt-dc-emoji-input")!;
    input2.value = "";
    input2.dispatchEvent(new Event("input", { bubbles: true }));
    second.modal.contentEl.querySelector<HTMLButtonElement>(".mod-cta")?.click();
    await flush();
    expect(second.onSave.mock.calls[0][0].emoji).toBe("");
  });

  it("creates countdown and countup, changes the date, cancels without saving and reopens", async () => {
    // New countdown + manual date field change (with the calendar icon on the left).
    const first = openModal(null, "countdown");
    const dateInput = first.modal.contentEl.querySelector<HTMLInputElement>(".cwt-date-input")!;
    expect(dateInput.value).toBe("10.05.2026");
    dateInput.value = "01.06.2026";
    dateInput.dispatchEvent(new Event("change", { bubbles: true }));
    const titleInput = findSetting(first.modal.contentEl, t("dc.editor.title")).querySelector("input")!;
    titleInput.value = "Дата";
    titleInput.dispatchEvent(new Event("input", { bubbles: true }));
    const emojiBtn = first.modal.contentEl.querySelector<HTMLButtonElement>(".cwt-dc-emoji-btn")!;
    expect(emojiBtn.getAttribute("aria-label")).toBe(t("dc.editor.emojiPick"));
    expect(emojiBtn.hasAttribute("title")).toBe(false);
    first.modal.contentEl.querySelector<HTMLButtonElement>(".mod-cta")?.click();
    await flush();
    expect(first.onSave).toHaveBeenCalledTimes(1);
    expect(first.onSave.mock.calls[0][0]).toMatchObject({
      kind: "countdown",
      title: "Дата",
      date: "2026-06-01",
      emoji: "",
    });

    // New countup: repeat/after settings are not shown; cancel does not save.
    const second = openModal(null, "countup");
    expect(
      second.modal.contentEl.querySelectorAll(".setting-item-name").length,
    ).toBeGreaterThan(0);
    const cancelBtn = second.modal.contentEl.querySelector<HTMLButtonElement>(
      ".modal-button-container button",
    );
    expect(cancelBtn?.textContent).toBe(t("important.cancel"));
    cancelBtn?.click();
    expect(second.onSave).not.toHaveBeenCalled();
    expect(second.modal.contentEl.childElementCount).toBe(0);

    // Reopen editor after close and create a countup.
    const third = openModal(null, "countup");
    const title3 = findSetting(third.modal.contentEl, t("dc.editor.title")).querySelector("input")!;
    title3.value = "Старт";
    title3.dispatchEvent(new Event("input", { bubbles: true }));
    third.modal.contentEl.querySelector<HTMLButtonElement>(".mod-cta")?.click();
    await flush();
    expect(third.onSave).toHaveBeenCalledTimes(1);
    expect(third.onSave.mock.calls[0][0]).toMatchObject({
      kind: "countup",
      title: "Старт",
      emoji: "",
    });
    expect("repeat" in third.onSave.mock.calls[0][0]).toBe(false);
  });

  it("puts the date calendar icon on the left and wraps palette/note controls in adaptive groups", () => {
    const { modal } = openModal();
    const dateGroup = modal.contentEl.querySelector(".cwt-dc-date-field")!;
    expect(dateGroup.classList.contains("cwt-dc-field-group")).toBe(true);
    const children = Array.from(dateGroup.children);
    expect(children[0].classList.contains("cwt-date-picker-btn")).toBe(true);
    const emojiGroup = modal.contentEl.querySelector(".cwt-dc-emoji-field")!;
    expect(emojiGroup.classList.contains("cwt-dc-field-group")).toBe(true);
    expect(modal.contentEl.querySelector(".cwt-dc-palette")).not.toBeNull();
    expect(modal.contentEl.querySelector(".search-input-container")).not.toBeNull();
  });
});
