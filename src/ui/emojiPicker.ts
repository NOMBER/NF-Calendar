/**
 * Local offline emoji picker popup for the Day Counters editor.
 * Plain DOM (no Obsidian API) so it can be tested in jsdom and positioned
 * above/below the trigger without opening a second Obsidian modal.
 */
import { getLanguage, t } from "src/core/i18n";
import type { I18nKey } from "src/core/i18n";
import {
  EMOJI_CATEGORIES,
  searchEmojis,
} from "src/ui/emojiCatalog";
import type { EmojiCategoryId, IEmojiEntry } from "src/ui/emojiCatalog";

export type EmojiCategoryFilter = EmojiCategoryId | "all";

const CATEGORY_GLYPH: Record<EmojiCategoryFilter, string> = {
  all: "✨",
  smileys: "😊",
  nature: "🌿",
  holidays: "🎉",
  travel: "✈️",
  work: "💼",
  objects: "📦",
  food: "🍕",
  sport: "⚽",
  symbols: "⭐",
  flags: "🏁",
};

export interface IEmojiPickerOpenOptions {
  onSelect: (emoji: string) => void;
  onClose?: () => void;
  /**
   * Optional Obsidian Modal scope (structural, no runtime Obsidian import).
   * Temporarily takes over Escape so the first press closes only the picker.
   */
  parentScope?: unknown;
}

interface IModalScopeLike {
  register(
    modifiers: null,
    key: string,
    func: (evt: KeyboardEvent) => boolean | void,
  ): unknown;
  unregister(handler: unknown): void;
  keys?: unknown[];
}

export function readEmojiInputValue(input: Pick<HTMLInputElement, "value"> | null, fallback = ""): string {
  return input ? input.value : fallback;
}

export class EmojiPicker {
  private pop: HTMLElement | null = null;
  private anchor: HTMLElement | null = null;
  private query = "";
  private category: EmojiCategoryFilter = "smileys";
  private onSelect: ((emoji: string) => void) | null = null;
  private onClose: (() => void) | null = null;
  private searchEl: HTMLInputElement | null = null;
  private gridEl: HTMLElement | null = null;
  private tabsEl: HTMLElement | null = null;
  private outsideHandler: ((e: Event) => void) | null = null;
  private keyHandler: ((e: KeyboardEvent) => void) | null = null;
  private scrollHandler: ((e: Event) => void) | null = null;
  private resizeHandler: (() => void) | null = null;
  private focusTimer: number | null = null;
  private parentScope: IModalScopeLike | null = null;
  private parentEscapeHandler: unknown = null;
  private suppressScope: IModalScopeLike | null = null;
  private suppressHandler: unknown = null;
  private suppressKeyUp: ((e: KeyboardEvent) => void) | null = null;
  private suppressWindow: Window | null = null;

  isOpen(): boolean {
    return this.pop !== null;
  }

  toggle(anchor: HTMLElement, opts: IEmojiPickerOpenOptions): void {
    if (this.pop) {
      this.close();
      return;
    }
    this.open(anchor, opts);
  }

  open(anchor: HTMLElement, opts: IEmojiPickerOpenOptions): void {
    this.close(false);
    this.anchor = anchor;
    this.onSelect = opts.onSelect;
    this.onClose = opts.onClose ?? null;
    this.query = "";
    this.category = "smileys";
    this.parentScope = this.asModalScope(opts.parentScope);
    this.installParentEscape();
    this.releaseEscapeSuppression();

    const doc = anchor.ownerDocument;
    const pop = doc.createElement("div");
    pop.className = "cwt-dc-emoji-pop";
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", t("dc.editor.emojiPick"));
    this.pop = pop;

    const head = doc.createElement("div");
    head.className = "cwt-dc-emoji-head";
    const search = doc.createElement("input");
    search.type = "search";
    search.className = "cwt-dc-emoji-search";
    search.placeholder = t("dc.editor.emojiSearch");
    search.setAttribute("aria-label", t("dc.editor.emojiSearch"));
    let composing = false;
    const refreshResults = () => {
      this.query = search.value;
      this.renderGrid();
    };
    search.addEventListener("compositionstart", () => {
      composing = true;
    });
    search.addEventListener("input", (e) => {
      this.query = search.value;
      // Keep IME composition together; re-render once composition ends.
      if (composing || (e as InputEvent).isComposing) return;
      this.renderGrid();
    });
    search.addEventListener("compositionend", () => {
      composing = false;
      refreshResults();
    });
    head.append(search);
    this.searchEl = search;
    pop.append(head);

    const tabs = doc.createElement("div");
    tabs.className = "cwt-dc-emoji-tabs";
    tabs.setAttribute("role", "tablist");
    const categories: EmojiCategoryFilter[] = ["all", ...EMOJI_CATEGORIES];
    for (const cat of categories) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "cwt-dc-emoji-tab";
      btn.setAttribute("data-category", cat);
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-label", t(`emoji.cat.${cat}` as I18nKey));
      const glyph = doc.createElement("span");
      glyph.className = "cwt-dc-emoji-tab-glyph";
      glyph.textContent = CATEGORY_GLYPH[cat];
      glyph.setAttribute("aria-hidden", "true");
      const label = doc.createElement("span");
      label.className = "cwt-dc-emoji-tab-label";
      label.textContent = t(`emoji.cat.${cat}` as I18nKey);
      btn.append(glyph, label);
      btn.addEventListener("click", () => {
        this.category = cat;
        this.renderTabs();
        this.renderGrid();
      });
      tabs.append(btn);
    }
    this.tabsEl = tabs;
    pop.append(tabs);

    const grid = doc.createElement("div");
    grid.className = "cwt-dc-emoji-grid";
    this.gridEl = grid;
    pop.append(grid);

    const foot = doc.createElement("div");
    foot.className = "cwt-dc-emoji-foot";
    const remove = doc.createElement("button");
    remove.type = "button";
    remove.className = "cwt-dc-emoji-remove";
    remove.textContent = t("dc.editor.emojiRemove");
    remove.addEventListener("click", () => {
      const select = this.onSelect;
      this.close();
      select?.("");
    });
    const closeBtn = doc.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "cwt-dc-emoji-close";
    closeBtn.textContent = t("dc.editor.emojiClose");
    closeBtn.addEventListener("click", () => this.close());
    foot.append(remove, closeBtn);
    pop.append(foot);

    // Obsidian's Modal keeps focus inside its modal container. Rendering the
    // popup outside that container made the modal focus trap pull focus back to
    // the editor (e.g. a select) right after clicking the search field.
    this.resolveHost(anchor).append(pop);
    this.renderTabs();
    this.renderGrid();
    this.position();
    this.focusTimer = window.setTimeout(() => {
      this.focusTimer = null;
      if (this.pop && this.searchEl === search && search.isConnected) search.focus();
    }, 0);

    this.outsideHandler = (e: Event) => {
      const target = e.target as Node | null;
      if (!this.pop) return;
      if (target && (this.pop.contains(target) || anchor.contains(target))) return;
      this.close();
    };
    this.keyHandler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        this.closeFromEscape();
      }
    };
    this.scrollHandler = (e: Event) => {
      const target = e.target as Node | null;
      if (this.pop && target && this.pop.contains(target)) return;
      this.close();
    };
    this.resizeHandler = () => this.close();
    doc.addEventListener("pointerdown", this.outsideHandler, true);
    doc.addEventListener("keydown", this.keyHandler, true);
    doc.defaultView?.addEventListener("scroll", this.scrollHandler, true);
    doc.defaultView?.addEventListener("resize", this.resizeHandler);
  }

  close(notify = true): void {
    if (!this.pop) return;
    if (this.focusTimer !== null) {
      window.clearTimeout(this.focusTimer);
      this.focusTimer = null;
    }
    const doc = this.anchor?.ownerDocument ?? this.pop.ownerDocument;
    this.removeParentEscape();
    this.releaseEscapeSuppression();
    if (this.outsideHandler) doc.removeEventListener("pointerdown", this.outsideHandler, true);
    if (this.keyHandler) doc.removeEventListener("keydown", this.keyHandler, true);
    if (this.scrollHandler) doc.defaultView?.removeEventListener("scroll", this.scrollHandler, true);
    if (this.resizeHandler) doc.defaultView?.removeEventListener("resize", this.resizeHandler);
    this.pop.remove();
    this.pop = null;
    this.anchor = null;
    this.searchEl = null;
    this.gridEl = null;
    this.tabsEl = null;
    this.outsideHandler = null;
    this.keyHandler = null;
    this.scrollHandler = null;
    this.resizeHandler = null;
    const notifyClose = notify ? this.onClose : null;
    this.onSelect = null;
    this.onClose = null;
    notifyClose?.();
  }

  private asModalScope(value: unknown): IModalScopeLike | null {
    if (!value || typeof value !== "object") return null;
    const s = value as Partial<IModalScopeLike>;
    if (typeof s.register !== "function" || typeof s.unregister !== "function") return null;
    return s as IModalScopeLike;
  }

  /** Put a scope handler before Obsidian's own modal Escape handler. */
  private registerScopeEscape(
    scope: IModalScopeLike,
    handler: (evt: KeyboardEvent) => boolean,
  ): unknown {
    const registered = scope.register(null, "Escape", handler);
    const keys = scope.keys;
    if (Array.isArray(keys)) {
      const idx = keys.indexOf(registered);
      if (idx > 0) {
        keys.splice(idx, 1);
        keys.unshift(registered);
      }
    }
    return registered;
  }

  private installParentEscape(): void {
    const scope = this.parentScope;
    if (!scope) return;
    this.parentEscapeHandler = this.registerScopeEscape(scope, (evt) => {
      if (!this.pop) return false;
      evt.preventDefault();
      this.closeFromEscape();
      return false;
    });
  }

  private removeParentEscape(): void {
    const scope = this.parentScope;
    const handler = this.parentEscapeHandler;
    this.parentScope = null;
    this.parentEscapeHandler = null;
    if (scope && handler !== null) {
      try {
        scope.unregister(handler);
      } catch {
        /* scope already disposed */
      }
    }
  }

  /**
   * Escape closes only the picker. While Escape stays held down, key-repeat
   * events are swallowed on the modal scope until keyup so the parent editor
   * does not close unexpectedly; the next distinct press closes the editor.
   */
  private suppressParentEscapeUntilKeyUp(
    scope: IModalScopeLike | null,
    opener: HTMLElement | null,
  ): void {
    if (!scope || this.suppressHandler !== null) return;
    try {
      this.suppressScope = scope;
      this.suppressHandler = this.registerScopeEscape(scope, (evt) => {
        evt.preventDefault();
        return false;
      });
      const win = opener?.ownerDocument?.defaultView ?? window;
      this.suppressWindow = win;
      this.suppressKeyUp = (evt: KeyboardEvent) => {
        if (evt.key === "Escape") this.releaseEscapeSuppression();
      };
      win.addEventListener("keyup", this.suppressKeyUp, true);
      win.addEventListener("blur", this.releaseEscapeSuppression, { once: true });
    } catch {
      this.suppressScope = null;
      this.suppressHandler = null;
      this.suppressWindow = null;
    }
  }

  private releaseEscapeSuppression = (): void => {
    const scope = this.suppressScope;
    const handler = this.suppressHandler;
    const keyUp = this.suppressKeyUp;
    const win = this.suppressWindow;
    this.suppressScope = null;
    this.suppressHandler = null;
    this.suppressKeyUp = null;
    this.suppressWindow = null;
    if (scope && handler !== null) {
      try {
        scope.unregister(handler);
      } catch {
        /* scope already disposed */
      }
    }
    if (win) {
      if (keyUp) win.removeEventListener("keyup", keyUp, true);
      win.removeEventListener("blur", this.releaseEscapeSuppression);
    }
  };

  private closeFromEscape(): void {
    const opener = this.anchor;
    const scope = this.parentScope;
    this.close();
    this.suppressParentEscapeUntilKeyUp(scope, opener);
    if (opener && opener.isConnected) opener.focus();
  }

  private resolveHost(anchor: HTMLElement): HTMLElement {
    const modalContainer = anchor.closest<HTMLElement>(".modal-container");
    if (modalContainer) return modalContainer;
    const modal = anchor.closest<HTMLElement>(".modal");
    if (modal) return modal;
    return anchor.ownerDocument.body;
  }

  private position(): void {
    const pop = this.pop;
    const anchor = this.anchor;
    if (!pop || !anchor) return;
    const rect = anchor.getBoundingClientRect();
    const popRect = pop.getBoundingClientRect();
    const win = pop.ownerDocument.defaultView;
    const vw = win?.innerWidth ?? 1024;
    const vh = win?.innerHeight ?? 768;
    let left = rect.left;
    let top = rect.bottom + 6;
    const width = popRect.width || 320;
    const height = popRect.height || 360;
    if (left + width > vw - 8) left = Math.max(8, vw - 8 - width);
    if (left < 8) left = 8;
    if (top + height > vh - 8) top = Math.max(8, rect.top - 6 - height);
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }

  private renderTabs(): void {
    if (!this.tabsEl) return;
    this.tabsEl.querySelectorAll<HTMLButtonElement>(".cwt-dc-emoji-tab").forEach((btn) => {
      const active = btn.getAttribute("data-category") === this.category;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });
  }

  private renderGrid(): void {
    const grid = this.gridEl;
    if (!grid) return;
    grid.replaceChildren();
    const q = this.query.trim();
    const entries: IEmojiEntry[] = q
      ? searchEmojis(q, "all")
      : searchEmojis("", this.category === "all" ? "all" : this.category);
    if (!entries.length) {
      const empty = grid.ownerDocument.createElement("div");
      empty.className = "cwt-dc-emoji-empty";
      empty.textContent = t("dc.editor.emojiEmpty");
      grid.append(empty);
      return;
    }
    const lang = getLanguage();
    for (const entry of entries) {
      const btn = grid.ownerDocument.createElement("button");
      btn.type = "button";
      btn.className = "cwt-dc-emoji-item";
      btn.textContent = entry.emoji;
      btn.setAttribute("data-emoji", entry.emoji);
      const name = lang === "ru" ? entry.nameRu : entry.nameEn;
      btn.setAttribute("aria-label", `${name} (${entry.nameRu} / ${entry.nameEn})`);
      btn.addEventListener("click", () => {
        const select = this.onSelect;
        this.close();
        select?.(entry.emoji);
      });
      grid.append(btn);
    }
  }
}
