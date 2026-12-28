import { setIcon } from "obsidian";

import { getLanguage, t } from "src/core/i18n";
import {
  formatCounterCompact,
  formatCounterFor,
  isAutoArchived,
  moveSlot,
  reorderSlots,
  resolveCounter,
  slotEvents,
} from "src/core/dayCounters";
import type { CounterEvent, IDayCountersSettings } from "src/core/dayCounters";
import { setColorAttr } from "src/ui/colors";
import { SlotPickerModal } from "src/ui/modals/slotPicker";
import { counterToday } from "src/ui/counterState";
import { get } from "svelte/store";
import { launch } from "src/ui/launch";
import type CalendarPlugin from "src/main";

export type DayCountersVariant = "sidebar" | "full";

/** True when the widget has at least one active event in a visible slot. */
export function hasVisibleCounterSlots(
  dc: IDayCountersSettings,
  today: string,
  variant: DayCountersVariant = "sidebar",
): boolean {
  const show = variant === "sidebar" ? dc.showInSidebar : dc.showInFullCalendar;
  if (!show) return false;
  return slotEvents(dc, today).length > 0;
}

function displayLabel(event: CounterEvent, format: IDayCountersSettings["labelFormat"]): string {
  if (format === "title") return event.title;
  if (format === "emoji") return event.emoji || event.title;
  return event.emoji ? `${event.emoji} ${event.title}` : event.title;
}

/**
 * Compact Day Counters widget for the sidebar calendar header (with a
 * narrow-panel fallback row) and the full calendar. The root element is
 * created once; views move it between their hosts. update() only touches
 * this widget's own DOM and never re-renders the calendar grid.
 */
export class DayCountersWidget {
  readonly el: HTMLElement;

  constructor(
    private plugin: CalendarPlugin,
    private variant: DayCountersVariant,
  ) {
    this.el = createDiv({
      cls: "cwt-dc-widget",
      attr: { role: "region", "aria-label": t("dc.widget.aria") },
    });
    this.el.addClass(`cwt-dc-${variant}`);
  }

  destroy(): void {
    this.el.detach();
    this.el.empty();
  }

  update(): void {
    const dc = this.plugin.options.dayCounters;
    const today = get(counterToday);
    const lang = getLanguage();
    this.el.empty();
    this.el.toggleClass("is-cards", dc.style === "cards");
    this.el.toggleClass("is-chips", dc.style !== "cards");
    this.el.removeClass("is-align-left");
    this.el.removeClass("is-align-center");
    this.el.removeClass("is-align-right");
    this.el.addClass(`is-align-${dc.align}`);

    const active = hasVisibleCounterSlots(dc, today, this.variant);
    if (!active) {
      this.el.removeClass("is-visible");
      this.el.detach();
      return;
    }
    this.el.addClass("is-visible");
    const collapsed = this.variant === "sidebar" ? dc.collapsed : dc.collapsedFull;

    if (collapsed) {
      const expand = this.el.createEl("button", {
        cls: "cwt-dc-expand clickable-icon",
        attr: {
          type: "button",
          "aria-label": t("dc.widget.expand"),
          title: t("dc.widget.expand"),
        },
      });
      setIcon(expand, "hourglass");
      expand.createSpan({ cls: "cwt-dc-expand-count", text: String(slotEvents(dc, today).length) });
      expand.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        launch(() => this.setCollapsed(false));
      });
      return;
    }

    const bar = this.el.createDiv("cwt-dc-bar");
    const slotsEl = bar.createDiv("cwt-dc-slots");
    const entries = slotEvents(dc, today);
    for (const { slot, event } of entries) {
      this.renderSlot(slotsEl, slot, event, dc, today, lang);
    }

    const collapse = bar.createEl("button", {
      cls: "cwt-dc-collapse clickable-icon",
      attr: {
        type: "button",
        "aria-label": t("dc.widget.collapse"),
        title: t("dc.widget.collapse"),
      },
    });
    setIcon(collapse, "chevron-up");
    collapse.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      launch(() => this.setCollapsed(true));
    });
  }

  private setCollapsed(collapsed: boolean): Promise<void> {
    return this.plugin.writeOptions((old) => ({
      dayCounters:
        this.variant === "sidebar"
          ? { ...old.dayCounters, collapsed }
          : { ...old.dayCounters, collapsedFull: collapsed },
    }));
  }

  private renderSlot(
    parent: HTMLElement,
    slot: number,
    event: CounterEvent,
    dc: IDayCountersSettings,
    today: string,
    lang: "en" | "ru",
  ): void {
    const resolved = resolveCounter(event, today);
    const chip = parent.createDiv({
      cls: "cwt-dc-slot",
      attr: {
        "data-slot": String(slot),
        "data-id": event.id,
        "data-kind": resolved.direction,
        draggable: "true",
      },
    });
    if (event.color) {
      setColorAttr(chip, "data-cwt-color", event.color);
    }
    const tip = this.tooltip(event, resolved, today, lang);
    const body = chip.createEl("button", {
      cls: "cwt-dc-body",
      attr: {
        type: "button",
        "aria-label": tip,
        title: tip,
      },
    });
    const dir = body.createSpan({ cls: "cwt-dc-dir", attr: { "aria-hidden": "true" } });
    setIcon(dir, resolved.direction === "countdown" ? "hourglass" : "history");
    body.createSpan({
      cls: "cwt-dc-label",
      text: displayLabel(event, dc.labelFormat),
    });
    body.createSpan({
      cls: "cwt-dc-value",
      text: formatCounterFor(resolved, event.displayFormat, dc.timeFormat, lang),
    });
    body.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      launch(() => this.plugin.openCounterNote(event));
    });

    const moveWrap = chip.createSpan("cwt-dc-move-wrap");
    const mkMove = (dir: -1 | 1, icon: string, label: string) => {
      const b = moveWrap.createEl("button", {
        cls: "cwt-dc-move clickable-icon",
        attr: { type: "button", "aria-label": label, title: label },
      });
      setIcon(b, icon);
      if (slot + dir < 0 || slot + dir >= dc.slotCount) b.disabled = true;
      b.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        launch(() =>
          this.plugin.writeOptions((old) => ({
            dayCounters: moveSlot(old.dayCounters, slot, dir),
          })),
        );
      });
      return b;
    };
    mkMove(-1, "chevron-left", t("settings.menuUp"));
    mkMove(1, "chevron-right", t("settings.menuDown"));

    const pick = chip.createEl("button", {
      cls: "cwt-dc-pick clickable-icon",
      attr: {
        type: "button",
        "aria-label": t("dc.widget.choose"),
        title: t("dc.widget.choose"),
      },
    });
    setIcon(pick, "chevron-down");
    pick.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.plugin.show(new SlotPickerModal(this.plugin.app, this.plugin, slot));
    });

    // Drag and drop reordering (mouse/desktop); up/down buttons cover touch.
    chip.addEventListener("dragstart", (e) => {
      e.dataTransfer?.setData("text/plain", String(slot));
      chip.addClass("is-dragging");
    });
    chip.addEventListener("dragend", () => chip.removeClass("is-dragging"));
    chip.addEventListener("dragover", (e) => {
      e.preventDefault();
      chip.addClass("is-dragover");
    });
    chip.addEventListener("dragleave", () => chip.removeClass("is-dragover"));
    chip.addEventListener("drop", (e) => {
      e.preventDefault();
      chip.removeClass("is-dragover");
      const raw = e.dataTransfer?.getData("text/plain");
      const from = raw !== undefined && raw !== "" ? Number(raw) : NaN;
      if (!Number.isInteger(from) || from === slot) return;
      launch(() =>
        this.plugin.writeOptions((old) => ({
          dayCounters: reorderSlots(old.dayCounters, from, slot),
        })),
      );
    });
  }

  private tooltip(
    event: CounterEvent,
    resolved: ReturnType<typeof resolveCounter>,
    today: string,
    lang: "en" | "ru",
  ): string {
    void today;
    if (resolved.status === "archived") {
      return `${event.title}: ${t("dc.widget.archived")}`;
    }
    if (resolved.direction === "countdown") {
      if (resolved.status === "today" || resolved.days === 0) {
        return t("dc.tip.today", { title: event.title });
      }
      return t("dc.tip.countdown", {
        title: event.title,
        value: formatCounterCompact(resolved, lang),
        date: resolved.targetDate,
      });
    }
    if (resolved.status === "notStarted") {
      return `${event.title}: ${t("dc.widget.startsIn", {
        value: formatCounterCompact(resolved, lang),
      })} (${resolved.targetDate})`;
    }
    return t("dc.tip.countup", {
      title: event.title,
      value: formatCounterCompact(resolved, lang),
      date: resolved.targetDate,
    });
  }
}

/** True when the event is active and not auto-archived (helper for views). */
export function isActiveCounter(event: CounterEvent, today: string): boolean {
  return !event.archived && !isAutoArchived(event, today);
}
