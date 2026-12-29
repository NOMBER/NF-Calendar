import { setIcon } from "obsidian";

import { getLanguage, t } from "src/core/i18n";
import {
  counterLabel,
  formatCompactSignedDays,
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

/**
 * Day Counters widget with two stable elements:
 *  - compactEl: persistent compact values (emoji/title + signed days) plus a
 *    small disclosure button; always visible when the widget is active;
 *  - contentEl: the existing expanded rich slot controls (picker, reorder,
 *    drag/drop), detached while collapsed so compact values stay visible.
 * Views own placement.
 */
export class DayCountersWidget {
  readonly compactEl: HTMLElement;
  readonly contentEl: HTMLElement;

  constructor(
    private plugin: CalendarPlugin,
    private variant: DayCountersVariant,
  ) {
    this.compactEl = createDiv({
      cls: `cwt-dc-compact cwt-dc-compact-${variant}`,
      attr: { role: "group", "aria-label": t("dc.widget.aria") },
    });
    this.contentEl = createDiv({
      cls: `cwt-dc-widget cwt-dc-content cwt-dc-${variant}`,
      attr: { role: "region", "aria-label": t("dc.widget.aria") },
    });
  }

  destroy(): void {
    this.compactEl.detach();
    this.contentEl.detach();
    this.compactEl.empty();
    this.contentEl.empty();
  }

  private isCollapsed(dc: IDayCountersSettings): boolean {
    return this.variant === "sidebar" ? dc.collapsed : dc.collapsedFull;
  }

  isExpanded(): boolean {
    return !this.isCollapsed(this.plugin.options.dayCounters);
  }

  /** Rebuild compact values and (when expanded) rich slot controls. */
  update(): boolean {
    const dc = this.plugin.options.dayCounters;
    const today = get(counterToday);
    const lang = getLanguage();
    this.compactEl.empty();
    this.contentEl.empty();
    this.compactEl.removeClass("is-align-left");
    this.compactEl.removeClass("is-align-center");
    this.compactEl.removeClass("is-align-right");
    this.contentEl.removeClass("is-align-left");
    this.contentEl.removeClass("is-align-center");
    this.contentEl.removeClass("is-align-right");
    const active = hasVisibleCounterSlots(dc, today, this.variant);
    this.compactEl.toggleClass("is-visible", active);
    this.contentEl.toggleClass("is-visible", active);
    if (!active) {
      this.compactEl.remove();
      this.contentEl.remove();
      return false;
    }

    const entries = slotEvents(dc, today);
    const collapsed = this.isCollapsed(dc);
    this.compactEl.addClass(`is-align-${dc.align}`);
    for (const { event } of entries) {
      this.renderCompactItem(this.compactEl, event, today, lang);
    }

    // Subtle disclosure button: same fixed size in both states and after the
    // compact values, so toggling never moves the compact values.
    const disclosure = this.compactEl.createEl("button", {
      cls: "cwt-dc-disclosure",
      attr: {
        type: "button",
        "aria-label": t(collapsed ? "dc.widget.expand" : "dc.widget.collapse"),
        "aria-expanded": String(!collapsed),
      },
    });
    setIcon(disclosure, collapsed ? "chevron-down" : "chevron-up");
    disclosure.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      launch(() => this.toggleCollapsed());
    });

    this.contentEl.toggleClass("is-cards", dc.style === "cards");
    this.contentEl.toggleClass("is-chips", dc.style !== "cards");
    this.contentEl.addClass(`is-align-${dc.align}`);
    if (collapsed) {
      this.contentEl.remove();
      return true;
    }

    const bar = this.contentEl.createDiv("cwt-dc-bar");
    const slotsEl = bar.createDiv("cwt-dc-slots");
    const showMove = entries.length > 1;
    for (const { slot, event } of entries) {
      this.renderSlot(slotsEl, slot, event, dc, today, lang, showMove);
    }
    return true;
  }

  private renderCompactItem(
    parent: HTMLElement,
    event: CounterEvent,
    today: string,
    lang: "en" | "ru",
  ): void {
    const resolved = resolveCounter(event, today);
    const item = parent.createEl("button", {
      cls: "cwt-dc-compact-item",
      attr: {
        type: "button",
        "data-id": event.id,
        "data-kind": resolved.direction,
        "aria-label": this.tooltip(event, resolved, today, lang),
      },
    });
    if (event.color) {
      setColorAttr(item, "data-cwt-color", event.color);
    }
    if (event.emoji) {
      item.createSpan({ cls: "cwt-dc-compact-emoji", text: event.emoji });
    } else {
      item.createSpan({ cls: "cwt-dc-compact-label", text: event.title });
    }
    item.createSpan({
      cls: "cwt-dc-compact-value",
      text: formatCompactSignedDays(resolved, lang),
    });
    item.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      launch(() => this.plugin.openCounterNote(event));
    });
  }

  private toggleCollapsed(): Promise<void> {
    const collapsed = this.isCollapsed(this.plugin.options.dayCounters);
    const next = !collapsed;
    return this.plugin.writeOptions((old) => ({
      dayCounters:
        this.variant === "sidebar"
          ? { ...old.dayCounters, collapsed: next }
          : { ...old.dayCounters, collapsedFull: next },
    }));
  }

  private renderSlot(
    parent: HTMLElement,
    slot: number,
    event: CounterEvent,
    dc: IDayCountersSettings,
    today: string,
    lang: "en" | "ru",
    showMove: boolean,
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
      },
    });
    const dir = body.createSpan({ cls: "cwt-dc-dir", attr: { "aria-hidden": "true" } });
    setIcon(dir, resolved.direction === "countdown" ? "hourglass" : "history");
    body.createSpan({
      cls: "cwt-dc-label",
      text: counterLabel(event, dc.labelFormat),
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

    // Overlay reorder controls: visible on hover/focus (always on touch via
    // CSS), absolutely positioned so showing them never changes slot width.
    if (showMove) {
      const moveWrap = chip.createSpan("cwt-dc-move-wrap");
      const mkMove = (dir: -1 | 1, icon: string, label: string) => {
        const b = moveWrap.createEl("button", {
          cls: "cwt-dc-move clickable-icon",
          attr: { type: "button", "aria-label": label },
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
    }

    // Primary picker arrow: always visible and prominent, separate from the body click.
    const pick = chip.createEl("button", {
      cls: "cwt-dc-pick clickable-icon",
      attr: {
        type: "button",
        "aria-label": t("dc.widget.choose"),
      },
    });
    setIcon(pick, "chevron-down");
    pick.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.plugin.show(new SlotPickerModal(this.plugin.app, this.plugin, slot));
    });

    // Drag and drop reordering (mouse/desktop); buttons cover keyboard/touch.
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
