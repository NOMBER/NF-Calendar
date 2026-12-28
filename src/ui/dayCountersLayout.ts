/**
 * Pure layout decisions for the sidebar Day Counters widget (tested in jsdom).
 * Keeps the widget as a sibling of `.nav .title` (never inside it) and moves
 * it to its own row above the grid when the panel is narrow or titles are long.
 */
export type CounterPlacement = "header" | "row";

export interface ICounterPlacementInput {
  panelWidth: number;
  titleWidth: number;
  rightWidth: number;
  slots: Array<{ title: string; emoji: string; expanded?: boolean }>;
  style: "chips" | "cards";
}

export const COUNTER_HEADER_MIN_WIDTH = 300;

export function chooseCounterPlacement(input: ICounterPlacementInput): CounterPlacement {
  const { panelWidth, titleWidth, rightWidth, slots, style } = input;
  if (!Number.isFinite(panelWidth) || panelWidth <= 0) return "row";
  if (panelWidth < COUNTER_HEADER_MIN_WIDTH) return "row";
  const minSlot = style === "cards" ? 108 : 70;
  const widgetNeed =
    slots.reduce((sum, ev) => {
      const labelLen = ev.title.length + (ev.emoji ? 2 : 0);
      const base = labelLen * 7 + 55 + (ev.expanded ? 95 : 0);
      const slotWidth = Math.min(260, Math.max(minSlot, base));
      return sum + slotWidth;
    }, 0) + 34;
  const fixed = (titleWidth || 110) + (rightWidth || 110) + 36;
  return panelWidth >= fixed + widgetNeed ? "header" : "row";
}

/** Idempotent DOM placement: repeated calls never duplicate widget or row. */
export function placeCounterWidget(opts: {
  widget: HTMLElement;
  calendarEl: HTMLElement;
  row: HTMLElement;
  placement: CounterPlacement;
}): void {
  const { widget, calendarEl, row, placement } = opts;
  if (placement === "header") {
    const nav = calendarEl.querySelector(".nav");
    const title = nav?.querySelector(".title");
    if (nav && title && title.parentElement === nav) {
      const right = nav.querySelector(".right-nav");
      if (right && right.parentElement === nav) {
        // Before right-nav: keeps a "titleRight" ⋯ button right after the
        // title and stays between the month title and navigation.
        if (widget.parentElement !== nav || widget.nextElementSibling !== right) {
          nav.insertBefore(widget, right);
        }
      } else if (widget.parentElement !== nav || widget.previousElementSibling !== title) {
        title.after(widget);
      }
      if (row.parentElement) row.remove();
      return;
    }
    // No usable nav/title: fall back to the row instead of nesting in title.
  }
  const grid = calendarEl.querySelector(".calendar");
  if (!row.isConnected) {
    if (grid && grid.parentElement === calendarEl) {
      calendarEl.insertBefore(row, grid);
    } else {
      calendarEl.append(row);
    }
  }
  if (widget.parentElement !== row) {
    row.append(widget);
  }
}
