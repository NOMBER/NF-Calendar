/**
 * Layout decisions and idempotent DOM placement for the sidebar Day Counters
 * widget. Pure enough for jsdom tests; no Obsidian API and no timers.
 *
 * Real obsidian-calendar-ui DOM:
 *   .cwt-calendar
 *     #calendar-container.container
 *       .nav (h3.title, .right-nav)
 *       table.calendar
 * Extra wrapper elements are allowed: placement looks up `.calendar` anywhere
 * inside the host and never appends the "above" row as a fallback.
 */
export type CounterPlacement = "header" | "above" | "below";

export interface ICounterPlacementSlot {
  /** Already formatted according to labelFormat (emoji / title / emoji+title). */
  label: string;
  /** True only for labelFormat="emoji" when an actual emoji is present. */
  emojiOnly?: boolean;
  /** Formatted compact/expanded value (used for width estimate). */
  valueText?: string;
}

export interface ICounterPlacementInput {
  panelWidth: number;
  /** Measured width of all nav content except the widget (title + buttons). */
  reservedWidth: number;
  slots: ICounterPlacementSlot[];
  style: "minimal" | "chips" | "cards";
  collapsed?: boolean;
}

export const COUNTER_HEADER_MIN_WIDTH = 180;

function textWidth(text: string, max = 160): number {
  const chars = Array.from(text || "").length;
  return Math.min(max, chars * 6.4 + 4);
}

export function estimateCounterWidgetWidth(input: ICounterPlacementInput): number {
  if (!input.slots.length) return 0;
  // Collapsed state only shows the fixed compact toggle (measured separately).
  if (input.collapsed) return 0;
  const minSlot = input.style === "cards" ? 92 : 58;
  const slotWidths = input.slots.map((slot) => {
    const labelW = slot.emojiOnly ? 24 : textWidth(slot.label, 160);
    const valueW = textWidth(slot.valueText || "5 d", 160);
    const base =
      input.style === "cards"
        ? Math.max(labelW, valueW) + 48
        : labelW + valueW + 46;
    return Math.max(minSlot, Math.ceil(base));
  });
  return (
    slotWidths.reduce((sum, width) => sum + width, 0) +
    4 * Math.max(0, slotWidths.length - 1) +
    4
  );
}

/** Auto mode: header preferred, own row above the grid when there is no room. */
export function chooseCounterPlacement(input: ICounterPlacementInput): CounterPlacement {
  const { panelWidth, reservedWidth } = input;
  if (!Number.isFinite(panelWidth) || panelWidth <= 0) return "above";
  if (panelWidth < COUNTER_HEADER_MIN_WIDTH) return "above";
  const widgetWidth = estimateCounterWidgetWidth(input);
  const needed = Math.max(0, reservedWidth || 0) + widgetWidth + 8;
  return panelWidth >= needed ? "header" : "above";
}

export interface ICompactStripItem {
  label: string;
  emojiOnly?: boolean;
  valueText: string;
}

export const COMPACT_ITEM_GAP = 6;
export const COMPACT_TITLE_MARGIN = 8;
/** Extra breathing room before nav controls; never a heuristic min width. */
export const COMPACT_HEADER_SLACK = 4;

/**
 * Decide header placement from the actual rendered free space and rendered
 * strip width (plus the 8 px gap after the month title and 4 px safety slack).
 */
export function compactHeaderFits(availableWidth: number, stripWidth: number): boolean {
  return (
    Number.isFinite(availableWidth) &&
    Number.isFinite(stripWidth) &&
    availableWidth > 0 &&
    stripWidth > 0 &&
    availableWidth >= stripWidth + COMPACT_TITLE_MARGIN + COMPACT_HEADER_SLACK
  );
}

export function estimateCompactStripWidth(items: ICompactStripItem[]): number {
  if (!items.length) return 0;
  const itemsWidth = items.reduce((sum, item) => {
    const labelW = item.emojiOnly ? 20 : textWidth(item.label, 72);
    const valueW = textWidth(item.valueText, 90);
    return sum + Math.max(24, Math.ceil(labelW + 4 + valueW));
  }, 0);
  return itemsWidth + (items.length - 1) * COMPACT_ITEM_GAP + 2;
}

/** Auto placement for the persistent compact values: header if it fits, else above grid. */
export function chooseCompactPlacement(input: {
  panelWidth: number;
  reservedWidth: number;
  items: ICompactStripItem[];
}): CounterPlacement {
  if (!Number.isFinite(input.panelWidth) || input.panelWidth <= 0) return "above";
  const needed =
    Math.max(0, input.reservedWidth || 0) +
    estimateCompactStripWidth(input.items) +
    COMPACT_TITLE_MARGIN;
  return input.panelWidth >= needed ? "header" : "above";
}

export function resolveCounterPlacement(
  mode: "auto" | "above" | "below",
  input: ICounterPlacementInput,
): CounterPlacement {
  if (mode === "above" || mode === "below") return mode;
  return chooseCounterPlacement(input);
}

function findGrid(calendarEl: HTMLElement): HTMLElement | null {
  return (
    calendarEl.querySelector<HTMLElement>("table.calendar") ??
    calendarEl.querySelector<HTMLElement>(".calendar")
  );
}

function topChild(el: HTMLElement, root: HTMLElement): HTMLElement {
  let current = el;
  while (current.parentElement && current.parentElement !== root) {
    current = current.parentElement;
  }
  return current;
}

function placeHeader(
  widget: HTMLElement,
  row: HTMLElement,
  calendarEl: HTMLElement,
  after?: HTMLElement,
): boolean {
  const nav = calendarEl.querySelector<HTMLElement>(".nav");
  const title = nav?.querySelector<HTMLElement>(".title");
  if (!nav || !title || title.parentElement !== nav) return false;
  const right = nav.querySelector<HTMLElement>(".right-nav");
  if (right && right.parentElement === nav) {
    // Before right-nav: stays between the title/toggle and month controls.
    if (widget.parentElement !== nav || widget.nextElementSibling !== right) {
      nav.insertBefore(widget, right);
    }
  } else if (after && after.parentElement === nav) {
    if (widget.parentElement !== nav || widget.previousElementSibling !== after) {
      after.after(widget);
    }
  } else if (widget.parentElement !== nav || widget.previousElementSibling !== title) {
    title.after(widget);
  }
  if (row.parentElement) row.remove();
  return true;
}

/**
 * Keep the persistent compact strip fixed right after the month title
 * (8px gap in CSS).
 */
export function placeCounterHeaderItem(
  calendarEl: HTMLElement,
  itemEl: HTMLElement,
): boolean {
  const nav = calendarEl.querySelector<HTMLElement>(".nav");
  const title = nav?.querySelector<HTMLElement>(".title");
  if (!nav || !title || title.parentElement !== nav) return false;
  if (itemEl.parentElement !== nav || itemEl.previousElementSibling !== title) {
    title.after(itemEl);
  }
  return true;
}

function placeAbove(
  widget: HTMLElement,
  row: HTMLElement,
  calendarEl: HTMLElement,
): void {
  const grid = findGrid(calendarEl);
  let placed = false;
  if (grid && grid.parentElement && calendarEl.contains(grid.parentElement)) {
    const parent = grid.parentElement;
    if (row.parentElement !== parent || row.nextElementSibling !== grid) {
      parent.insertBefore(row, grid);
    }
    placed = true;
  }
  if (!placed) {
    const container = calendarEl.querySelector<HTMLElement>("#calendar-container, .container");
    const anchor = container && calendarEl.contains(container) ? topChild(container, calendarEl) : null;
    if (anchor && anchor.parentElement) {
      if (row.parentElement !== anchor.parentElement || row.nextElementSibling !== anchor) {
        anchor.parentElement.insertBefore(row, anchor);
      }
    } else if (row.parentElement !== calendarEl || calendarEl.firstElementChild !== row) {
      // Never append for "above": prepend to the calendar host.
      calendarEl.prepend(row);
    }
  }
  if (widget.parentElement !== row) row.append(widget);
}

function placeBelow(
  widget: HTMLElement,
  row: HTMLElement,
  calendarEl: HTMLElement,
): void {
  const grid = findGrid(calendarEl);
  const container = calendarEl.querySelector<HTMLElement>("#calendar-container, .container");
  let anchor: HTMLElement | null = null;
  if (container && calendarEl.contains(container)) {
    anchor = topChild(container, calendarEl);
  } else if (grid && calendarEl.contains(grid)) {
    anchor = topChild(grid, calendarEl);
  }
  if (anchor && anchor.parentElement) {
    if (row.parentElement !== anchor.parentElement || row.previousElementSibling !== anchor) {
      anchor.after(row);
    }
  } else if (row.parentElement !== calendarEl || calendarEl.lastElementChild !== row) {
    // Below is only reached by explicit user choice or as a last resort for
    // an empty host with no calendar structure at all.
    calendarEl.append(row);
  }
  if (widget.parentElement !== row) row.append(widget);
}

/** Idempotent DOM placement: repeated calls never duplicate widget or row. */
export function placeCounterWidget(opts: {
  widget: HTMLElement;
  calendarEl: HTMLElement;
  row: HTMLElement;
  placement: CounterPlacement;
  /** Optional element to insert after when placing in header without right-nav. */
  after?: HTMLElement;
}): void {
  const { widget, calendarEl, row, placement, after } = opts;
  if (placement === "header") {
    if (placeHeader(widget, row, calendarEl, after)) return;
    // No usable nav/title: fall back to the row above the grid, never inside
    // the title and never below the calendar.
    placeAbove(widget, row, calendarEl);
    return;
  }
  if (placement === "below") {
    placeBelow(widget, row, calendarEl);
    return;
  }
  placeAbove(widget, row, calendarEl);
}
