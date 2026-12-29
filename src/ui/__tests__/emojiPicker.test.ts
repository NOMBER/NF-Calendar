/** @jest-environment jsdom */
import { EmojiPicker, readEmojiInputValue } from "../emojiPicker";
import {
  EMOJI_CATALOG,
  EMOJI_CATEGORIES,
  searchEmojis,
} from "../emojiCatalog";
import {
  counterLabel,
  sanitizeCounterEmoji,
  sanitizeCounterEvent,
  splitGraphemes,
} from "src/core/dayCounters";
import { buildCounterSnapshot, renderCounterBackupBlock } from "src/core/counterBackup";

describe("offline emoji catalog", () => {
  it("contains unique, complete Unicode sequences in all required categories", () => {
    const emojis = EMOJI_CATALOG.map((e) => e.emoji);
    expect(new Set(emojis).size).toBe(emojis.length);
    expect(EMOJI_CATALOG.length).toBeGreaterThan(150);
    for (const cat of ["smileys", "nature", "holidays", "travel", "work", "objects", "symbols", "flags"]) {
      expect(EMOJI_CATALOG.some((e) => e.category === cat)).toBe(true);
    }
    for (const cat of EMOJI_CATEGORIES) {
      expect(EMOJI_CATEGORIES).toContain(cat);
    }
    // Every catalog emoji survives sanitization as a whole sequence.
    for (const entry of EMOJI_CATALOG) {
      expect(sanitizeCounterEmoji(entry.emoji)).toBe(entry.emoji);
      expect(splitGraphemes(entry.emoji).length).toBeGreaterThanOrEqual(1);
    }
    for (const compound of ["👨‍👩‍👧‍👦", "❤️‍🔥", "👍🏽", "🏳️‍🌈", "1️⃣", "🇷🇺"]) {
      expect(emojis).toContain(compound);
    }
  });

  it("searches by RU and EN names/keywords (ё = е) and filters by category", () => {
    expect(searchEmojis("елка").map((e) => e.emoji)).toContain("🎄");
    expect(searchEmojis("ёлка").map((e) => e.emoji)).toContain("🎄");
    expect(searchEmojis("christmas").map((e) => e.emoji)).toContain("🎄");
    expect(searchEmojis("family").map((e) => e.emoji)).toContain("👨‍👩‍👧‍👦");
    expect(searchEmojis("семья").map((e) => e.emoji)).toContain("👨‍👩‍👧‍👦");
    expect(searchEmojis("работа").map((e) => e.emoji)).toContain("💼");
    expect(searchEmojis("work").map((e) => e.emoji)).toContain("💼");
    expect(searchEmojis("россия").map((e) => e.emoji)).toContain("🇷🇺");
    expect(searchEmojis("fire heart").map((e) => e.emoji)).toContain("❤️‍🔥");
    // 1.3.5: added local Unicode entries, including Ninja by RU and EN query.
    expect(searchEmojis("ninja").map((e) => e.emoji)).toContain("🥷");
    expect(searchEmojis("ниндзя").map((e) => e.emoji)).toContain("🥷");
    expect(searchEmojis("Ниндзя").map((e) => e.emoji)).toContain("🥷");
    expect(EMOJI_CATALOG.find((e) => e.emoji === "🥷")).toMatchObject({
      category: "work",
      nameEn: "ninja",
      nameRu: "ниндзя",
    });
    expect(searchEmojis("", "holidays").every((e) => e.category === "holidays")).toBe(true);
    expect(searchEmojis("елка", "holidays").map((e) => e.emoji)).toContain("🎄");
    expect(searchEmojis("елка", "holidays").every((e) => e.category === "holidays")).toBe(true);
  });
});

describe("EmojiPicker DOM", () => {
  let anchor: HTMLButtonElement;
  let picker: EmojiPicker;

  beforeEach(() => {
    document.body.replaceChildren();
    anchor = document.createElement("button");
    anchor.type = "button";
    document.body.append(anchor);
    picker = new EmojiPicker();
  });

  afterEach(() => {
    picker.close(false);
    document.body.replaceChildren();
  });

  it("opens a compact local popup with category tabs, search and selection", () => {
    const onSelect = jest.fn();
    picker.open(anchor, { onSelect });
    const pop = document.querySelector<HTMLElement>(".cwt-dc-emoji-pop");
    expect(pop).not.toBeNull();
    expect(pop?.getAttribute("role")).toBe("dialog");
    expect(document.querySelectorAll(".cwt-dc-emoji-tab")).toHaveLength(EMOJI_CATEGORIES.length + 1);
    expect(document.querySelector(".cwt-dc-emoji-tab.is-active")?.getAttribute("data-category")).toBe(
      "smileys",
    );
    expect(document.querySelectorAll(".cwt-dc-emoji-item").length).toBeGreaterThan(10);
    for (const btn of Array.from(
      document.querySelectorAll<HTMLButtonElement>(".cwt-dc-emoji-tab, .cwt-dc-emoji-item"),
    )) {
      expect(btn.getAttribute("aria-label")).toBeTruthy();
      expect(btn.hasAttribute("title")).toBe(false);
    }

    // Switch category.
    const holidaysTab = document.querySelector<HTMLButtonElement>(
      '.cwt-dc-emoji-tab[data-category="holidays"]',
    );
    holidaysTab?.click();
    expect(document.querySelectorAll(".cwt-dc-emoji-item").length).toBeGreaterThan(5);
    expect(document.querySelector('.cwt-dc-emoji-item[data-emoji="🎄"]')).not.toBeNull();

    // Search across categories by RU keyword.
    const search = document.querySelector<HTMLInputElement>(".cwt-dc-emoji-search")!;
    search.value = "семья";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    const family = document.querySelector<HTMLButtonElement>(
      '.cwt-dc-emoji-item[data-emoji="👨‍👩‍👧‍👦"]',
    );
    expect(family).not.toBeNull();
    family?.click();
    expect(onSelect).toHaveBeenCalledWith("👨‍👩‍👧‍👦");
    expect(document.querySelector(".cwt-dc-emoji-pop")).toBeNull();
  });

  it("keeps focus inside a modal container while typing, clearing, pasting and composing search", () => {
    jest.useFakeTimers();
    document.body.replaceChildren();
    const modalContainer = document.createElement("div");
    modalContainer.className = "modal-container";
    const modal = document.createElement("div");
    modal.className = "modal";
    const fallbackControl = document.createElement("select");
    modal.append(fallbackControl);
    const modalAnchor = document.createElement("button");
    modal.append(modalAnchor);
    modalContainer.append(modal);
    document.body.append(modalContainer);

    // Simulate Obsidian's modal focus trap: focus outside the container is
    // immediately returned to the modal. Before the fix the popup was a body
    // child, so every click on the search field lost focus to this select.
    let trapCalls = 0;
    const trap = (e: FocusEvent) => {
      const target = e.target as Node | null;
      if (target && !modalContainer.contains(target)) {
        trapCalls++;
        fallbackControl.focus();
      }
    };
    document.addEventListener("focusin", trap, true);
    const onSelect = jest.fn();
    const local = new EmojiPicker();
    try {
      local.open(modalAnchor, { onSelect });
      jest.runOnlyPendingTimers();
      const pop = modalContainer.querySelector<HTMLElement>(".cwt-dc-emoji-pop");
      expect(pop).not.toBeNull();
      expect(pop?.parentElement).toBe(modalContainer);
      expect(document.body.querySelector(":scope > .cwt-dc-emoji-pop")).toBeNull();

      const search = pop!.querySelector<HTMLInputElement>(".cwt-dc-emoji-search")!;
      expect(document.activeElement).toBe(search);
      expect(trapCalls).toBe(0);

      // pointerdown/mousedown on the search field must not close or blur it.
      search.dispatchEvent(new Event("pointerdown", { bubbles: true }));
      search.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      search.focus();
      expect(document.activeElement).toBe(search);
      expect(local.isOpen()).toBe(true);

      const type = (value: string) => {
        search.value = value;
        search.dispatchEvent(new Event("input", { bubbles: true }));
      };

      // Character-by-character Russian query: same input node keeps focus.
      for (const partial of ["е", "ел", "елк", "елка"]) {
        type(partial);
        expect(document.activeElement).toBe(search);
        expect(pop!.querySelector(".cwt-dc-emoji-search")).toBe(search);
        expect(local.isOpen()).toBe(true);
      }
      expect(pop!.querySelector('.cwt-dc-emoji-item[data-emoji="🎄"]')).not.toBeNull();

      // English query and paste-like whole value input.
      type("christmas");
      expect(document.activeElement).toBe(search);
      expect(pop!.querySelector('.cwt-dc-emoji-item[data-emoji="🎄"]')).not.toBeNull();

      // No results message does not remove/recreate or blur the input.
      type("zzzz-no-such-emoji");
      expect(document.activeElement).toBe(search);
      expect(pop!.querySelector(".cwt-dc-emoji-empty")?.textContent).toBeTruthy();

      // Clearing restores the category grid and keeps focus.
      type("");
      expect(document.activeElement).toBe(search);
      expect(pop!.querySelectorAll(".cwt-dc-emoji-item").length).toBeGreaterThan(10);

      // Paste of a Russian query, then deletion.
      type("семья");
      expect(document.activeElement).toBe(search);
      expect(pop!.querySelector('.cwt-dc-emoji-item[data-emoji="👨‍👩‍👧‍👦"]')).not.toBeNull();
      type("семь");
      expect(document.activeElement).toBe(search);

      // IME composition: intermediate input is deferred until compositionend.
      search.value = "";
      search.dispatchEvent(new Event("compositionstart", { bubbles: true }));
      search.value = "ел";
      search.dispatchEvent(new Event("input", { bubbles: true }));
      expect(document.activeElement).toBe(search);
      search.value = "елка";
      search.dispatchEvent(new Event("compositionend", { bubbles: true }));
      expect(document.activeElement).toBe(search);
      expect(pop!.querySelector('.cwt-dc-emoji-item[data-emoji="🎄"]')).not.toBeNull();

      // Choosing the found emoji still works and closes the popup.
      pop!.querySelector<HTMLButtonElement>('.cwt-dc-emoji-item[data-emoji="🎄"]')!.click();
      expect(onSelect).toHaveBeenCalledWith("🎄");
      expect(local.isOpen()).toBe(false);
      expect(modalContainer.querySelector(".cwt-dc-emoji-pop")).toBeNull();
    } finally {
      document.removeEventListener("focusin", trap, true);
      local.close(false);
      jest.useRealTimers();
    }
  });

  it("replaces and removes an emoji, closes on Escape/outside click, and stays local", () => {
    const g = globalThis as unknown as { fetch?: unknown };
    const hadFetch = "fetch" in g;
    const originalFetch = g.fetch;
    const fetchMock = jest.fn(() => {
      throw new Error("network should not be used");
    });
    g.fetch = fetchMock;
    const onSelect = jest.fn();
    picker.open(anchor, { onSelect });
    const tree = document.querySelector<HTMLButtonElement>(
      '.cwt-dc-emoji-item[data-emoji="🎄"]',
    );
    if (tree) {
      tree.click();
    } else {
      const search = document.querySelector<HTMLInputElement>(".cwt-dc-emoji-search")!;
      search.value = "christmas";
      search.dispatchEvent(new Event("input", { bubbles: true }));
      document.querySelector<HTMLButtonElement>('.cwt-dc-emoji-item[data-emoji="🎄"]')?.click();
    }
    expect(onSelect).toHaveBeenLastCalledWith("🎄");

    picker.open(anchor, { onSelect });
    document.querySelector<HTMLButtonElement>(".cwt-dc-emoji-remove")?.click();
    expect(onSelect).toHaveBeenLastCalledWith("");
    expect(document.querySelector(".cwt-dc-emoji-pop")).toBeNull();

    picker.open(anchor, { onSelect });
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(picker.isOpen()).toBe(false);

    picker.open(anchor, { onSelect });
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(document.querySelector(".cwt-dc-emoji-pop")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    if (hadFetch) g.fetch = originalFetch;
    else delete g.fetch;
  });

  it("supports manual input, composition, selection and whole-sequence saving", () => {
    const input = document.createElement("input");
    document.body.append(input);
    let draft = "";
    const sync = () => {
      draft = sanitizeCounterEmoji(readEmojiInputValue(input, draft));
    };
    input.addEventListener("input", sync);
    input.addEventListener("compositionend", sync);
    input.addEventListener("change", sync);

    // Simulated IME/system emoji panel completion.
    input.value = "👨‍👩‍👧‍👦";
    input.dispatchEvent(new Event("compositionend", { bubbles: true }));
    expect(draft).toBe("👨‍👩‍👧‍👦");

    // Manual paste of a modifier + variation sequence.
    input.value = "❤️‍🔥";
    input.dispatchEvent(new Event("change", { bubbles: true }));
    expect(draft).toBe("❤️‍🔥");

    // Selecting from the picker updates the same input.
    const onSelect = jest.fn((emoji: string) => {
      input.value = emoji;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    picker.open(anchor, { onSelect });
    const search = document.querySelector<HTMLInputElement>(".cwt-dc-emoji-search")!;
    search.value = "елка";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    document.querySelector<HTMLButtonElement>('.cwt-dc-emoji-item[data-emoji="🎄"]')?.click();
    expect(draft).toBe("🎄");

    const event = sanitizeCounterEvent({
      kind: "countdown",
      id: "saved",
      title: "Семья",
      date: "2027-01-01",
      emoji: "👨‍👩‍👧‍👦",
    });
    expect(event?.emoji).toBe("👨‍👩‍👧‍👦");
    expect(counterLabel(event!, "emoji-title")).toBe("👨‍👩‍👧‍👦 Семья");
    const block = renderCounterBackupBlock(
      buildCounterSnapshot({
        events: [event!],
        slotCount: 1,
        slots: ["saved", null, null],
        align: "center",
        style: "chips",
        labelFormat: "emoji-title",
        timeFormat: "days",
        widgetPlacement: "auto",
        showInSidebar: true,
        showInFullCalendar: false,
        collapsed: false,
        collapsedFull: false,
        mirrorEnabled: false,
        mirrorPath: "",
        mirrorHash: "",
        mirrorSavedAt: "",
        preRestore: null,
      }),
      { lang: "ru", resolveDaily: () => ({ path: "Daily/2027-01-01.md", exists: false }) },
    );
    expect(block).toContain("👨‍👩‍👧‍👦");
    expect(readEmojiInputValue(null, "fallback")).toBe("fallback");
  });

  it("first Escape closes only the picker, returns focus, survives key repeat and keeps editor data", () => {
    const handler = (key: string, fn: (e: KeyboardEvent) => boolean | void) => ({ key, fn });
    type Handler = ReturnType<typeof handler>;
    class FakeScope {
      keys: Handler[] = [];
      register(
        _mods: null,
        key: string,
        fn: (e: KeyboardEvent) => boolean | void,
      ): Handler {
        const h = handler(key, fn);
        this.keys.push(h);
        return h;
      }
      unregister(h: Handler): void {
        const idx = this.keys.indexOf(h);
        if (idx >= 0) this.keys.splice(idx, 1);
      }
      dispatchEscape(evt: KeyboardEvent): boolean {
        for (const h of [...this.keys]) {
          if (h.key !== "Escape") continue;
          const result = h.fn(evt);
          if (result === false) return true;
        }
        return false;
      }
    }

    // Mimic an open Obsidian modal: its own Escape handler is registered
    // first, then the picker temporarily prepends its handler to the scope.
    const scope = new FakeScope();
    let editorClosed = 0;
    const modalEscape = scope.register(null, "Escape", () => {
      editorClosed++;
      return false;
    });
    const editorInput = document.createElement("input");
    editorInput.value = "Unsaved draft title";
    document.body.append(editorInput);
    const onClose = jest.fn();

    picker.open(anchor, { onSelect: jest.fn(), onClose, parentScope: scope });
    expect(scope.keys[0]).not.toBe(modalEscape);
    expect(scope.keys).toHaveLength(2);
    expect(picker.isOpen()).toBe(true);

    // First Escape: picker closes, focus returns to opener button, editor stays.
    const first = new KeyboardEvent("keydown", { key: "Escape", cancelable: true, bubbles: true });
    expect(scope.dispatchEscape(first)).toBe(true);
    expect(first.defaultPrevented).toBe(true);
    expect(picker.isOpen()).toBe(false);
    expect(document.querySelector(".cwt-dc-emoji-pop")).toBeNull();
    expect(editorClosed).toBe(0);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(anchor);
    expect(editorInput.value).toBe("Unsaved draft title");
    // Suppression handler remains while the key is held; keyup releases it.
    expect(scope.keys).toHaveLength(2);
    const repeat = new KeyboardEvent("keydown", { key: "Escape", cancelable: true, bubbles: true });
    expect(scope.dispatchEscape(repeat)).toBe(true);
    expect(repeat.defaultPrevented).toBe(true);
    expect(editorClosed).toBe(0);
    expect(scope.keys).toHaveLength(2);

    window.dispatchEvent(new KeyboardEvent("keyup", { key: "Escape" }));
    expect(scope.keys).toEqual([modalEscape]);

    // The next distinct Escape closes the editor normally.
    const second = new KeyboardEvent("keydown", { key: "Escape", cancelable: true, bubbles: true });
    expect(scope.dispatchEscape(second)).toBe(true);
    expect(editorClosed).toBe(1);

    // Closing the picker normally (outside click/selection) removes its
    // temporary scope handler and does not leave suppression behind.
    picker.open(anchor, { onSelect: jest.fn(), parentScope: scope });
    expect(scope.keys).toHaveLength(2);
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(picker.isOpen()).toBe(false);
    expect(scope.keys).toEqual([modalEscape]);
  });
});
