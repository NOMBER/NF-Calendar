import { getLanguage, t } from "src/core/i18n";
import {
  counterLabelParts,
  effectiveCounterAlign,
  effectiveCounterStyle,
  formatCounterCompact,
  formatWidgetCounterValue,
  isAutoArchived,
  reorderSlots,
  resolveCounter,
  slotEvents,
} from "src/core/dayCounters";
import type { CounterEvent, IDayCountersSettings } from "src/core/dayCounters";
import { setColorAttr } from "src/ui/colors";
import { showExclusiveMenu } from "src/ui/exclusiveMenu";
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
 * Minimal Day Counters widget: persistent plain-text compact values
 * (emoji/title + signed days) in the calendar header / full-calendar host.
 * All controls live in a compact Obsidian popup menu opened by clicking a
 * counter; there is no permanent expanded panel or disclosure button.
 */
export class DayCountersWidget {
  readonly compactEl: HTMLElement;

  constructor(
    private plugin: CalendarPlugin,
    private variant: DayCountersVariant,
  ) {
    this.compactEl = createDiv({
      cls: `cwt-dc-compact cwt-dc-compact-${variant}`,
      attr: { role: "group", "aria-label": t("dc.widget.aria") },
    });
  }

  destroy(): void {
    this.compactEl.detach();
    this.compactEl.empty();
  }

  /** Rebuild compact values with current style, alignment, labels and time format. */
  update(): boolean {
    const dc = this.plugin.options.dayCounters;
    const today = get(counterToday);
    const lang = getLanguage();
    this.compactEl.empty();
    for (const cls of [
      "is-align-left",
      "is-align-center",
      "is-align-right",
      "is-style-minimal",
      "is-style-chips",
      "is-style-cards",
    ]) {
      this.compactEl.removeClass(cls);
    }
    const active = hasVisibleCounterSlots(dc, today, this.variant);
    this.compactEl.toggleClass("is-visible", active);
    if (!active) {
      this.compactEl.remove();
      return false;
    }
    const style = effectiveCounterStyle(dc);
    const align = effectiveCounterAlign(dc);
    this.compactEl.addClass(`is-style-${style}`);
    this.compactEl.addClass(`is-align-${align}`);
    this.compactEl.setAttr("data-style", style);
    const entries = slotEvents(dc, today);
    for (const { slot, event } of entries) {
      this.renderCompactItem(this.compactEl, slot, event, dc, today, lang);
    }
    return true;
  }

  private renderCompactItem(
    parent: HTMLElement,
    slot: number,
    event: CounterEvent,
    dc: IDayCountersSettings,
    today: string,
    lang: "en" | "ru",
  ): void {
    const resolved = resolveCounter(event, today);
    const item = parent.createEl("button", {
      cls: "cwt-dc-compact-item",
      attr: {
        type: "button",
        draggable: "true",
        "data-slot": String(slot),
        "data-id": event.id,
        "data-kind": resolved.direction,
        "aria-haspopup": "menu",
        "aria-label": this.tooltip(event, resolved, today, lang),
      },
    });
    if (event.color) {
      setColorAttr(item, "data-cwt-color", event.color);
    }
    const label = counterLabelParts(event, dc.labelFormat);
    const cards = effectiveCounterStyle(dc) === "cards";
    if (label.emoji) {
      item.createSpan({ cls: "cwt-dc-compact-emoji", text: label.emoji });
    }
    if (label.title) {
      item.createSpan({
        cls: "cwt-dc-compact-label",
        text: label.title,
        title: cards ? label.title : undefined,
      });
    }
    item.createSpan({
      cls: "cwt-dc-compact-value",
      text: formatWidgetCounterValue(resolved, event.displayFormat, dc.timeFormat, lang),
    });
    const openMenu = () => this.openCounterMenu(item, slot, event, today);
    item.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      openMenu();
    });
    item.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
      openMenu();
    });

    // Drag-and-drop order change without any visible handle/icons.
    item.addEventListener("dragstart", (e) => {
      e.dataTransfer?.setData("text/plain", String(slot));
      item.addClass("is-dragging");
    });
    item.addEventListener("dragend", () => item.removeClass("is-dragging"));
    item.addEventListener("dragover", (e) => {
      e.preventDefault();
      item.addClass("is-dragover");
    });
    item.addEventListener("dragleave", () => item.removeClass("is-dragover"));
    item.addEventListener("drop", (e) => {
      e.preventDefault();
      item.removeClass("is-dragover");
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

  private openCounterMenu(
    anchor: HTMLElement,
    slot: number,
    event: CounterEvent,
    today: string,
  ): void {
    const resolved = resolveCounter(event, today);
    const entries = slotEvents(this.plugin.options.dayCounters, today);
    const index = entries.findIndex((x) => x.slot === slot && x.event.id === event.id);
    const rect = anchor.getBoundingClientRect();
    showExclusiveMenu(
      `dc-compact-${slot}-${event.id}`,
      (menu) => {
        menu.addItem((item) => {
          item
            .setTitle(t("dc.widget.choose"))
            .setIcon("repeat")
            .onClick(() => {
              this.plugin.show(new SlotPickerModal(this.plugin.app, this.plugin, slot));
            });
        });
        menu.addItem((item) => {
          item
            .setTitle(t("dc.action.openNote"))
            .setIcon("file-text")
            .onClick(() => {
              launch(() => this.plugin.openCounterNote(event));
            });
        });
        menu.addItem((item) => {
          item
            .setTitle(t("dc.action.goToDate"))
            .setIcon("calendar")
            .onClick(() => {
              launch(() => this.plugin.revealDateInCalendar(resolved.targetDate));
            });
        });
        if (entries.length > 1) {
          menu.addSeparator();
          const prev = index > 0 ? entries[index - 1] : null;
          const next = index >= 0 && index < entries.length - 1 ? entries[index + 1] : null;
          menu.addItem((item) => {
            item
              .setTitle(t("dc.menu.moveLeft"))
              .setIcon("chevron-left")
              .setDisabled(!prev)
              .onClick(() => {
                if (!prev) return;
                launch(() =>
                  this.plugin.writeOptions((old) => ({
                    dayCounters: reorderSlots(old.dayCounters, slot, prev.slot),
                  })),
                );
              });
          });
          menu.addItem((item) => {
            item
              .setTitle(t("dc.menu.moveRight"))
              .setIcon("chevron-right")
              .setDisabled(!next)
              .onClick(() => {
                if (!next) return;
                launch(() =>
                  this.plugin.writeOptions((old) => ({
                    dayCounters: reorderSlots(old.dayCounters, slot, next.slot),
                  })),
                );
              });
          });
        }
        menu.addSeparator();
        menu.addItem((item) => {
          item
            .setTitle(t("dc.widget.manager"))
            .setIcon("list")
            .onClick(() => {
              launch(() => this.plugin.openDayCounters());
            });
        });
      },
      { x: Math.round(rect.left), y: Math.round(rect.bottom + 4) },
    );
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
