/**
 * Settings table of contents grouping and scroll helpers (pure DOM, jsdom
 * testable). The settings content scrolls in its own ancestor container in
 * Obsidian, not in the main app window.
 */
import type { I18nKey } from "src/core/i18n";

export interface ISettingsNavGroup {
  id: string;
  titleKey: I18nKey;
  sections: readonly string[];
}

export const SETTINGS_NAV_GROUPS: readonly ISettingsNavGroup[] = [
  {
    id: "calendar",
    titleKey: "settings.navGroup.calendar",
    sections: ["full", "important", "counters", "holidays"],
  },
  {
    id: "notes",
    titleKey: "settings.navGroup.notes",
    sections: ["day", "week", "month", "weekday", "rules"],
  },
  {
    id: "management",
    titleKey: "settings.navGroup.management",
    sections: ["general", "random", "advanced", "menu"],
  },
];

const SCROLL_PADDING = 6;

export function findSettingsScrollContainer(root: HTMLElement): HTMLElement | null {
  const view = root.ownerDocument?.defaultView ?? null;
  for (let el: HTMLElement | null = root; el; el = el.parentElement) {
    const style = view?.getComputedStyle ? view.getComputedStyle(el) : null;
    const overflowY = style?.overflowY ?? "";
    if (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") {
      return el;
    }
  }
  const scrolling = root.ownerDocument?.scrollingElement as HTMLElement | null | undefined;
  return scrolling ?? null;
}

/** Scroll the settings container (not the main app) to a section/nav target. */
export function scrollSettingsTo(
  root: HTMLElement,
  target: HTMLElement,
  behavior: ScrollBehavior = "smooth",
): void {
  const scroller = findSettingsScrollContainer(root);
  if (!scroller) {
    target.scrollIntoView?.({ behavior, block: "start" });
    return;
  }
  const rootRect = scroller.getBoundingClientRect();
  const targetRect = target.getBoundingClientRect();
  const top = Math.max(0, scroller.scrollTop + targetRect.top - rootRect.top - SCROLL_PADDING);
  if (typeof scroller.scrollTo === "function") {
    scroller.scrollTo({ top, behavior });
  } else {
    scroller.scrollTop = top;
  }
}
